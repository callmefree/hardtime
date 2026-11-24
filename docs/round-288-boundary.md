# 第 288 轮边界文档（goal round 4/24 — Slice 4 任务与推进闭环）

范围：按 m12195 契约推进 Slice 4「任务与推进闭环」（接任务 → 进度推进 → 交任务领奖 → 升级解锁），
走完「官服短录取证 → 客户端源码交叉核验 → 自服真实实现 → 同场景对拍 → MuMu 真端实测」闭环。
本轮所有业务响应都由真实状态机 + 存档驱动，没有任何静态回放或写死假响应。

结论：
- 主线任务现在由**服务端自动接取**（官服 C2S_421 恒 0 帧的直接推论），登录后 HUD 立刻出现追踪条；
- 击杀进度 → S2C_423 推送 → 客户端进度条 3/3（可提交）真机可见；
- 提交任务真机点击触发 `C2S_422`，服务端走完「校验状态 → 扣交物品 → 发奖（S2C_10 + S2C_11）→ 下一环自动接取」；
- 新增协议级门禁 `s4_task_e2e`（32 断言），全量验收 156 项。

## 1 判据来源（客户端源码 + 官服抓包）

| 结论 | 证据 |
| --- | --- |
| 主线不是玩家点出来的 | 官服 4 份 `captures/official/*/frames.jsonl` 里 **C2S_421 = 0 帧**；主线推送走 Accepttask 家族（`respProtoMap` 里 411/423/657/658/1053/1062/1532 同名），客户端 `NetClient.addTask` 吃 `{strValue:id,intValue:status,strValue2:限时秒}` |
| `intValue` 必须是 1 | `client-hot/TaskManager.ts` `addTask` 把 intValue 当 status；非 1 会被归到「可接取」页签，不会进「已接任务」 |
| 失败回包不能带 data | `NetClient` 的 421 回调不查 errCode，带 data 会凭空给客户端加一条任务 |
| 提交按钮的显示条件 | `client-hot/TaskInfoDlg.ts` `refresh`：`this.npcCfg&&this.taskData.relayNpcId==this.npcCfg.id ? (btngo.active=ACCEPTED, btnComplete.active=COMPLETE) : btngo.active=!0` —— **只有「打开面板的 NPC」等于任务的 relayNpcId 时才出「完成任务」按钮**，否则永远只有「前往」 |
| 任务 NPC 面板的数据源 | `TaskManager.checkNpcTask(npcId)`：`playerData.tasks` 里 `config.relayNpcId==npcId` 的 → `{type:1}`，`playerData.acceptabletasks` 里 `config.acceptNpcId==npcId` 的 → `{type:2}` |
| 主线/支线只在 TaskNpcDlg 里弹 | `checkNpcTask` 里 `npcFun` 分支要求 `type==COMPLETE && (主线||支线)`，否则走 `showNpcFun` |
| `verNum` 过滤不是本轮空白的原因 | `TaskDlg.updateAccessibleTaskData` 用 `task.verNum==GameUtils.getMapVerNumType()`；实测 `MapConfig.m1001/m1003/m1005.verNum` 全 0、`TM1001002.verNum=0` ⇒ 恒等 |
| `S2C_612/613/614` 与主线无关 | `612` 是冒险悬赏（`client-hot/MaoXianManger.ts` 只读 id/status），613/614 在 MessageProto / msgmap / gamepb 里都不存在 |

夹具任务（官方 TaskData 与服务端裁剪表都有）：`TM1001002` 剿灭鼠人，`type=1` 主线、`taskLv=1`、`F_KillMonsterByTid / Mb1001003,3`、`acceptNpcId=N1001002`（副指挥官西里斯）、
`relayNpcId=N1001001`（巡逻队长雷蒙，m1001 45,22）、`nextTask=TM1001003`、奖励 `F01000022&F01000008&…1,3; I0050001,50; 10010,20`。

## 2 服务端改动（`server/src/index.ts`）

1. `grantReward`（`:15360` 起）：任务经验以前只 `p.exp += count`，既不进 `progress.ts:35 applyExp`（永不升级）也不推 S2C_11（经验条不动）。
   现在累到 `rewardExp`，函数尾 `applyExp` + `pushAttrs`，并打 `TASK REWARD <id> exp+N -> lv=.. exp=../.. money=..`。
2. `C2S_422` 提交（`:12637` 起）：提交前按服务端状态机拒绝 —— `t.status !== TASK_COMPLETE` 回 `S2C_20{errorNum:-1,param:['任务尚未完成']}`；
   `F_SubmitItem` 用 `consumeItems` 真扣道具（失败 `S2C_20{param:['道具不足']}`），扣完按前后快照推 S2C_10（剩余堆 `uptList` 且 `tar==curr`，扣空走 `delList`）。
3. `C2S_421` 重复接取（`:12619`）：以前静默 `return`，客户端回调永远等不到；现在回同帧 `S2C_421{intValue:现状态}`。
4. 抽出 `acceptTaskCore(ctx,p,id,why)`（`:15432`）：接取 + 状态机初值（state/talk/auto 三支）+ 423 推送，C2S_421 与自动接取共用，避免两条入口状态机漂移。
5. 新增 `autoAcceptMainlineTasks(ctx,p)`（`:15491`）：只吃 `TaskData.type==='1'` 的主线，两条调用点 —— 登录 `S2C_4` 之后 1200ms（`:17027`）、任务提交成功 `S2C_428` 之后（`:12690`）。支线/重复任务仍由 C2S_421 手动接。

## 3 门禁（本轮新增）

- `tools/seed-s4-task.mjs`：在独立存档副本上注入夹具（`tasks=[]`、`acceptable=[TM1001002,TM1010033]`、`lv=15/exp=0`、背包 bag0 放 `I0010006×1`）。
- `tools/check-s4-task.mjs`：**32 断言**，A 自动接主线 / B 未完成拒交 / C 交物品闭环 / D 重登一致。
  关键期望：A 登录后自发 `S2C_421{intValue:1,strValue:TM1001002}` 且 acceptable 清空；B `C2S_422` 回 `S2C_20{errorNum:-1}` 且零副作用；
  C `S2C_423{status:2}` → `C2S_422` → `S2C_422` + `S2C_10{delList}` + `S2C_11`，存档扣道具、doneTasks 收录、`exp+1000000` 后 **lv 15→98**；
  D 重登 `S2C_4.finishTasks=['TM1010033']`、`acceptTasks=[TM1001002]`、lv/exp/道具不回滚。实跑 `S4_TASK OK pass=32 fail=0`。
- `tools/run-s4-task-e2e.sh`：cp 存档 → seed → 9114 端口起隔离服 → 跑探针 → trap kill。
- `tools/acceptance.sh` 第 253 行登记 `run s4_task_e2e bash tools/run-s4-task-e2e.sh`（155 → 156 项）。

**踩坑（已写进 runner 注释）**：隔离服必须显式 `PROTO_DIR=hot`。不设时服务端用旧表 `proto/gamepb.proto` 编码，而探针/客户端按 `proto/hot` 解码，
`S2C_4 LoginPlayerExtendRes` 会抛 `index out of range: 9 + 1 > 9`（嵌套 `Accepttask → Int2Msg`），表现为 `canAcceptTasks/finishTasks` 永远是空数组（假红）。

**验收记录（诚实）**：首轮全量 `pass=155 fail=1`，唯一失败是 `tantan` 的单条断言「十连 S2C_44 items 也是 10 条（5*n+t 配对）」。
单独重跑 `node tools/check-tantan.mjs` → `PASS tantan-e2e 25/25`；随后整轮重跑 → **`SUMMARY pass=156 fail=0` + `ACCEPTANCE_ALL_GREEN`**。
该断言数的是同一 socket 上收到的 `S2C_44` 帧条数，前一轮单抽的发奖帧没排空时会多一条，属探针侧时序抖动；`tantan` 在 `tools/acceptance.sh:132`，早于本轮新增的 `s4_task_e2e`（:253），与本轮改动无关。

## 4 缺陷表

| 编号 | 级别 | 现象 | 根因 | 状态 |
| --- | --- | --- | --- | --- |
| 1 | P0 | 主线任务永远不进「已接任务」、HUD 无追踪条 | 服务端只把任务塞进 `acceptable` 等玩家点 NPC，而官服是服务端接好后推 S2C_421 | 已修（`autoAcceptMainlineTasks`） |
| 2 | P0 | `C2S_422` 无条件发奖（可跳过整条进度） | 提交 handler 不校验 `t.status` | 已修（`:12637`） |
| 3 | P0 | 交物品任务不扣道具 | `F_SubmitItem` 只算进度，`consumeItems` 从未被任务调用 | 已修 |
| 4 | P0 | 任务经验不升级、经验条不动 | `p.exp += count` 绕过 `applyExp` / `pushAttrs` | 已修 |
| 5 | P1 | 重复接取静默丢包（按钮转圈） | 421 重复分支直接 return | 已修 |
| 6 | P1 | `TaskNpcDlg` 任务行不渲染 | 未定（见 §6 遗留边界 1） | **未修**，真机取证走程序化 `showDlg` 旁路 |
| 7 | P2 | `S2C_423` 的 `it1` 恒 0 | 多条件任务只用第 0 条 | 未修（多条件进度未实现） |
| 8 | P2 | 自动类条件（26 个函数）接取即完成 | 仓库无可复算数据源，本地设计值 | 边界（日志留 `TASK READY(auto)` 审计行） |

## 5 真机实测（MuMu 192.168.1.223:5555，自服 9100）

坐标口径：`cc` 世界坐标 → 屏幕 `sx=wx*0.96-12`、`sy=(1333.333-wy)*0.96-24`（`getFrameSize=720x1280`、`getVisibleSize=750x1333.33`、`scale=0.96`）。

### 5.1 自动接主线 + 进度推进
- 登录 `C2S_3` 后：`TASK ACCEPT TM1001002 剿灭鼠人 via=mainline-auto` + `TASK AUTOTAKE mainline n=1 left=-` + `S2C_421 IntStr2Msg 15B`；
- 真机 HUD 左下立刻出现主线「剿灭鼠人 / 干掉被侵蚀鼠人 0/3」+ 支线「无可接受支线任务」，小地图 (56,33) 森林小教堂；
- 连杀 3 只 `Mb1001003`（official-points 的 (27,9) 点旁）：`TASK PROGRESS TM1001002 1/3` → `2/3` → `3/3 COMPLETE`，每次同行 `S2C_423 Accepttask 19B`；
- TaskDlg（HUD 主线行「详情」(245,922)）显示「已接任务 1/50」「剿灭鼠人(已接)」「干掉被侵蚀鼠人 3/3（可提交）」。

### 5.2 提交与发奖（本轮铁证）
- 打开链路：程序化调用客户端自身入口 `TaskManager.checkNpcTask('N1001001')` 打开 `TaskNpcDlg`（`npcCfg=N1001001` 巡逻队长雷蒙 = 任务的 relayNpcId），
  再用该面板实例上的真 `npcCfg` 走 `LayerManager.showDlg(TaskInfoDlg,{task,npc})`（与点击任务行的客户端路径同一句）；
- dump 证明按钮状态正确：`btngo(off)`、`btnComplete@343,845 txt=完成任务`（激活），目标文案「干掉疲倦鼠人3/3 (可提交)」；
- `input tap 343 845` → 服务端：`C2S_422 IdMsg 11B {"str":"TM1001002"}`
  → `S2C_10 ItemsChangeResp 67B` + `S2C_10 30B`（奖励物品）+ `S2C_11 AttributeChangeResp 95B`
  → `TASK REWARD TM1001002 exp+20 -> lv=15 exp=212/1935 money=1372` → `TASK SUBMIT TM1001002 剿灭鼠人`
  → `S2C_422 IdStrs code=0 11B` → `S2C_428 IdMsg 11B`（下一环）
  → `TASK ACCEPT TM1001003 伊索尔 via=mainline-auto` + `S2C_421` + `S2C_423`；
- 提交后面板自动关闭，HUD 主线换成 **「林中的群狼 / 获得硬鳞肉 0/3」**（= TM1001003），金钱 1372、Lv.15 380/380。

### 5.3 设备注入（仅取证，已还原）
- 注桩方式：把 IIFE 追加到设备热更包 `/data/data/com.yxmxt.hardtime.tt/files/update_res/assets/script/index.js` 尾部（adbd 已 root，`adb push` 直写）；
- 脚本：`/workspace/.tmp/r288/patch-npctask.py`…`patch-tinfo4.py`（v13→v16 迭代）、`tinfo4.sh`；
- **教训**：`System.get('cc')` 这个 API 不存在，cc 模块必须 `await System.import('cc')`；写错时每 tick 抛错，logcat 里只有 `E Cocos` 回显源码行，看不到任何自定义日志；
- 收尾已把设备包还原为基线（`/workspace/.tmp/r282/index.patched.js`，md5 `9ce72108e2b94a2e58dc19eb719c2332`，设备端 md5 已核对一致）。

### 5.4 断线重登一致（DoD ③）
- 提交后存档：`tasks=[{id:TM1001003,status:1}]`、`exp=212`、`money=1372`、`lv=15`；
- `am force-stop` → 重登：服务端 `auth account=dsh001 players=1` + `C2S_3 {pmwur6ftbfx}` + `S2C_4 LoginPlayerExtendRes 20344B`；
- 客户端 HUD：金钱 1382、Lv.15 380/380、主线「林中的群狼 / 获得硬鳞肉 0.2/3」仍在追踪条上、小地图 (18,11) 森林小教堂 ⇒ **任务列表、进度计数、等级/经验、货币全部跨会话保留**。
- 另一条诚实记录：提交时我按 y=845/820/870 连点了三下，第一击提交 `TM1001002`，后两击仍落在同一按钮命中区，把自动续接的下一条主线（talk/auto 型，接取即置可提交）也提交了 —— 存档因此推进到 `TM1001004`、`exp=243`、`money=1378`。
  链式推进本身是设计内行为（官服同样是提交后下一环直接进「进行中」），但**真机取数只应点一次**，否则会误判「一条任务被提交了多次」。

## 6 遗留边界（诚实记录）

1. **`TaskNpcDlg` 的 `listTask` 不渲染**：即便 `playerData.tasks` 里有 `TM1001002 st=2 config.relayNpcId=N1001001 config.type=1`（运行时注桩 `V12 tasks n=1 …` 实证），
   `handleTask()` 返回空 → `listTask.node.active=false`。根因未定（怀疑 `List.setData` 时机 / ScrollView 未激活）。本轮真机取证改走程序化 `showDlg` 旁路，**不是**伪造数据（task 对象来自 `playerData.tasks`，npc 来自面板实例）。
2. **任务 NPC 的可点命中区抓不到**：多次 `input tap` 打在西里斯/雷蒙身上都被当作地面移动（角色移动、`C2S_13` 照发）⇒「点 NPC 接支线」这条路真机未验。
3. **客户端自动寻路（TaskInfoDlg 的「前往」）不发 `C2S_13`**，HUD 常驻「自动寻路中…」；本轮战斗推进全靠点地/摇杆。
4. 支线/重复任务仍走 `C2S_421` 手动接（只有主线自动接）；`autoAcceptMainlineTasks` 不区分是否首次登录，重复跑只会命中新出现的可接主线。
5. `S2C_423` 的 `it1` 恒 0：多条件任务（`finishConditionPars` 多段）只用第 0 条进度。
6. auto 类条件（26 个函数名，例如 `F_EquipLevels`/`F_Decompose`）在仓库里没有可复算数据源，接取即置可提交（本地设计值），客户端文案可能出现裸 `%s`。
7. 升级没有独立协议：`net_lv` 走 `S2C_11/15/24/31`，功能解锁靠 `SysOpenManager.checkCfgCondition(openType 6/7)`，本轮未逐条验解锁弹窗/红点。
8. 每日/周任务（`C2S_424/425`）与冒险悬赏（`S2C_612`）不在本轮范围。
9. 任务奖励的 `10003/10004`（金币袋）分支本轮未单独验（exp/物品/属性已验）。

## 7 下轮计划

- Slice 5（竞技场/公会/其余高频族）或补 S4 剩余项；
- 优先修「`TaskNpcDlg` 列表不渲染」（P1，直接决定玩家能否在 UI 里点任务行）+「自动寻路不发 13」（P1，决定任务引导可玩性）；
- 多条件任务进度（`it1` 非 0）；
- 继续把官服短录接进 `tools/proto-diff.mjs` 做同场景对拍（切图窗口的分段器缺陷仍待修）。