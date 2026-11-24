# round-289 边界文档（Slice 4 收口 + Slice 5 静态清点）

日期：2026-11-25（goal round 5/24）｜起点 HEAD `3ea01f9`｜仓库：`/workspace/hardtime`

## 1. 本轮范围

1. 把 r288 遗留的两个 P1 定案：`TaskNpcDlg` 的 listTask 恒 0 行、「前往」按钮不产生移动（`C2S_13`）。
2. 服务端补两处「任务进度即时复核」，消掉 0~2 秒的进度延迟。
3. Slice 5（外围系统）静态表就绪度清点，作为下一轮的入口。

本轮不新增协议实现、不改任何验收门禁断言。

## 2. 结论 A：TaskNpcDlg 的 listTask 恒 0 行 = 客户端行为（P2，服务端不可影响）

### 2.1 真机注桩证据链（每版都由基线包 `/workspace/.tmp/r282/index.patched.js`（md5 `9ce72108e2b94a2e58dc19eb719c2332`）尾部追加 IIFE 生成）

| 版本 | 注桩做了什么 | 关键输出 | 结论 |
| --- | --- | --- | --- |
| v17/v18 `patch-diag.py`/`patch-diag2.py` | 每 tick 重新 `showDlg(TaskNpcDlg)` 并 dump 组件字段 | `V18 tick=5 reopen op=true`；`tick=6 listShowData=0 handleTask=0 active=false kids=1 data=0` | 面板实例存在，list 数据源为空 |
| v20 `patch-diag3.py` | 枚举同名节点 + `activeInHierarchy`，同时打印 `playerData.tasks.size` | `V20 tick=7 0:act=true ls=0 ht=0 op=true pdTasks=0` → `tick=8 n=0 op=false pdTasks=1` | 面板是在 `playerData.tasks` 还没加载（pdTasks=0）时被打开的 ⇒ 本来就该是空 |
| v21 `patch-diag4.py` | 包装 `LayerManager.showDlg/closeDlg` 打印入参 | `V21 showDlg TaskNpcDlg keys=cfg,list list=1`，约 1.2s 后即 `closeDlg TaskNpcDlg` | 面板被「自动寻路中」状态自动关闭 ⇒ r288 的 dump 永远抓到空/隐藏实例 |
| v22 `patch-diag5.py` | 开面板后 300ms 内 dump | `V22 act=true ls=1 active=true kids=1 txt=[taskContent=盗贼兄弟会]` | **有数据时列表正常渲染出行** ⇒ 渲染链路没有问题 |

### 2.2 客户端源码判据（`npcdlg` 只读子代理，报告 `/workspace/.tmp/r289/npcdlg.md` 24,945 B / 9 章）

- `TaskNpcDlg.refresh@1671`：`t.list&&(this.listShowData=t.list)` —— **空数组是 truthy**，挡不住空列表。
- `TaskManager.checkNpcTask` 尾段：`else if(s.npcDialogue&&s.npcDialogue.length>0||o.length>0){...showDlg(A.TaskNpcDlg,{cfg:s,list:o})}` ⇒ NPC 只配了 `npcDialogue`、但可交任务集合 `o` 为空时，照样开面板并传 `list:[]`：面板正常、0 行、不打任何日志。
- `TaskNpcDlg.updateTask@3472`：`this.listShowData=m.getNpcTask(this.npcCfg.id)` 无条件覆盖（`onLoad@1368` 把 `TASK_ADD/TASK_COMPLETE/TASK_CHANGE/TASK_ADD_ACCEPT` 全绑到它）⇒ 任意一次 TASK_* 推送都能把列表刷空。
- 已排除：`List._createOrUpdateItem@19176` 的 addChild 在 renderCallback 之前（抛错也会留下行节点）；设备 prefab md5 `2f486bf98fbe1a350d0579c68ffa1c55` 与官方备份逐字节相同；八个相关模块 md5 与 `client-hot` 参考源码全等。
- **打开这个面板不产生任何 C2S/S2C 帧**（`checkNpcTask` 纯客户端），所以不存在「服务端补一帧就能让它出行」的字段。

### 2.3 处置

定案为 **P2 客户端行为**，不在服务端做规避（可以规避的唯一手段是「让该 NPC 的任务 status≠2 或改 relayNpcId」，那是为了迁就客户端 bug 去污染任务数据，不做）。真机取证继续走 r288 已验证的程序化入口（`TaskManager.checkNpcTask` / `LayerManager.showDlg(TaskInfoDlg)`）。

## 3. 结论 B：「前往」不移动 = 客户端寻路闩锁 + 自动任务循环（P2）

### 3.1 派发链（`autopath` 只读子代理逐字核对，报告 `/workspace/.tmp/r289/autopath.md` 234 行）

`TaskInfoDlg.ts` btngo → `TaskManager.doTaskAction@13297` → `getTaskCmd@15843` → `CmdUtils.doCmdOption@1166`/`doCmd@1276`（`killmonster` 分支 → `startAutoMoveToMap(map,x,y,move_to_pos,{cmd:'autofight'})`）→ `PlayerControl._startAutoMoveToMap@5905` → `startAutoMove@6313` → `_doAutoMove@6689` → `ThingPlayer.startAutoMove2Pos@2699` → `doAutoMove@6811` → `doNextPath` → `doMoveAction` → `C2S_13`。

命令按任务状态分叉：`COMPLETE(2)` → `commitcmd`，否则 `["npc", relayNpcId]`；进行中 `(1)` → `config.docmd`；可接取 → `["npc", acceptNpcId]`。目标坐标只来自本地 `NpcData.txt`/`docmd`，与 `finishConditionPars` 无关。

### 3.2 反证：链路本身是通的

真机探针 diag10/diag11 直接调 `TaskManager.doTaskAction(...)`，逐跳全绿：远端目标（76,14→70,13）真走动、构造 COMPLETE 态走 npc 分支（目标 45,22）也真走动，`hot.log` 的 `C2S_13` 从 21 涨到 34（+13 包）。⇒ 「前往」的实现没有坏，「零包」是某个**前置状态**造成的。

### 3.3 静默出口（按可能性排序）

1. `ThingPlayer.ts:2699` 的同目标闩锁：`mAutoMove && 目标相同 → return !1`。一旦上一次以隐式 false 收场，同一目标的后续请求就永久锁死。
2. `ThingPlayer.ts:6811 doAutoMove` 在「无路径」分支**隐式返回 undefined 且 `mAutoMove` 仍为 true**（既不解锁也不发 `AUTOMOVE_END`）。
3. `TaskManager.tryAutoTask/beginNextMainTask` 约每 3 秒自己发起同一目标寻路，抢走 `mAutoMove`（与我们在 22:45 抓到的 `C2S_13 (70,13)→(67,12)` / `(67,12)→(70,13)` 每 5 秒反向一次完全吻合）。
4. `canMove()`（ConstantData key 5050）、`tuoGuanStatus==1`（`CmdUtils.ts:1618` 直接 return）、UI 遮挡/引导锁。

HUD 的「自动寻路中…」灯在**寻路之前**点亮（`PlayerControl.ts:6482` 的 `emit(GUAJI_XUNLU,u.autoMove,…)` 先于 `_doAutoMove`），所以链上任何一处静默 return 都会稳定产出「灯常亮 + 人不动 + 零 C2S_13」。

### 3.4 客户端修复建议（本轮不实施，记入下轮选项）

- P0-A：`doAutoMove` 失败分支补 `mAutoMove=false` + `emit(AUTOMOVE_END)`。
- P0-B：闩锁条件补 `&& hasNextStep()`。
- P0-C：HUD 灯后移到 `_doAutoMove` 返回 true 之后。

### 3.5 顺带复核：402（托管开关）语义——子代理判断有误，服务端不改

子代理称 `server/src/index.ts:13937-13940` 的 `it:cancel` 语义与客户端相反。逐字重读客户端 `AIManager.ts` 的 `S2C_402` handler：`0==t` 之后 `1==e.it → tuoGuanStatus=0`（取消），**否则 `tuoGuanStatus=1` + `startGuaJi()`（开启托管）**；服务端 `const cancel = v === 1 ? 1 : 0` 与之一致（客户端发 1 取消 → 回 1；发 0 开启 → 回 0）。故**不改**。另：本轮 `hot-traffic.jsonl` 里 `C2S_402` 为 **0 帧**（`C2S_404` 146 帧），本轮现象与托管无关。

## 4. 服务端改动（本轮唯一的代码变更，`server/src/index.ts` +6 行）

| 位置 | 改动 | 理由 |
| --- | --- | --- |
| `server/src/index.ts:12780` | `C2S_55` 拾取后 `if (addList.length) refreshStateTasks(ctx, 'pickup');` | 交物品类任务（`F_SubmitItem`）以前只能等 `aiStep` 的 2 秒节流 tick 复核，拾取后进度条延迟 0~2 秒 |
| `server/src/index.ts:15990` | 击杀经验 `if (r.leveled)` 块内 `refreshStateTasks(ctx, 'levelup');` | `F_PlayerLevel` 任务（TaskData 里只有 `TH015`，pars=34）升级后同样要等 tick；升级当帧立刻算一次 |

两处都只推「真的有变化」的帧（`refreshStateTasks` 内部有 status/count 双比对），不会增加空帧。

## 5. 门禁与全量验收

- 首轮全量：`SUMMARY pass=155 fail=1 failed: gift2133_e2e`（断言「2133 tab1 list = Gift2 verNum=0 八行」拿到 5 行）。
- 单跑 `bash tools/run-gift2133-e2e.sh` → `GIFT2133_E2E OK pass=30` ⇒ 与本轮改动无关的抖动（该断言读的是 `S2C_2135.list` 的行数，与任务/背包路径无交集）。
- 二次全量（同一份代码、无改动）：**`SUMMARY pass=156 fail=0` + `ACCEPTANCE_ALL_GREEN`** ⇒ 判定 `gift2133_e2e` 首轮是探针抖动，不是回归。

## 6. 缺陷表

| # | 现象 | 分级 | 归属 | 状态 |
| --- | --- | --- | --- | --- |
| 1 | `TaskNpcDlg` 的 listTask 恒 0 行 | P2 | 客户端（`refresh@1671` 空数组 truthy + `updateTask@3472` 无条件覆盖） | 定案，不改 |
| 2 | 「前往」不产生 `C2S_13` / (70,13)↔(67,12) 震荡 | P2（可绕过：点地面/摇杆） | 客户端（同目标闩锁 + `doAutoMove` 隐式 false + 自动任务 3 秒抢跑） | 定案，不改；修复建议见 §3.4 |
| 3 | 拾取/升级后任务进度延迟 0~2 秒 | P1 | 服务端 | **本轮已修**（§4） |
| 4 | `TaskData.finishResult` 的 `deductItem`（68 条）在 `grantReward` 里被忽略 | — | 服务端 | **不需要改**：这 68 条全是 `F_SubmitItem` 任务，扣道具已经在 `C2S_422` 的 `consumeItems` 分支做过，再实现一次会双扣 |
| 5 | `hyd`（活跃度，16 条每日任务）/`addBuffWithTask`（1 条）/`noticeVerNum`（1 条）未实现 | P2 | 服务端 | 记边界：活跃度体系属 S5 日常任务面 |
| 6 | `gift2133_e2e` 偶发 5/8 行 | 探针抖动 | 门禁 | 单跑绿，二次全量复核 |

## 7. Slice 5 静态表清点（下一轮入口）

`server/data/config` 里与 S5 相关的 24 张表全部就位（行数为去掉列名行与类型行后的数据行）：

| 域 | 表（行数） |
| --- | --- |
| 竞技场 | `arenaChallengeData` 5 / `arenaConstData` 7 / `arenaDayRankData` 9 / `arenaKuaFuWeekRankData` 9 / `arenaShengYaData` 30 / `arenaWeekRankData` 9 |
| 公会 | `FamilyData` 10 / `FamilyConstData` 44 / `FamilyPurviewData` 4 / `FamilySkillCfg` **1,510** / `FamilyUpLv` 10 / `FamilyActiveCfg` 1 / `Familydonateitem` 2 |
| 帮派 BOSS/战备 | `GuildBossData` 5 / `GuildFlagData` 17 / `GuildJinTieAttData` 104 / `GuildJinTieSourceData` 100 / `GuildPKBaokuData` 319 / `GuildPKJobData` 5 / `GuildPKPersonRankData` 6 / `GuildSkillUpGradeData` 15 / `GuildUltAwardData` 34 / `GuildUltBuffData` 126 / `GuildUltConstantData` 13 |

服务端已有对应模块（`server/src/` 下 `arenapvp.ts`/`arenasignup.ts`/`arenacross.ts`/`arenarank.ts`/`guild.ts`/`guildskill.ts`/`guildboss.ts`/`guildwar.ts`/`guildmine*.ts` 等 20+ 个），S5 的工作主要是**逐一验证这些模块的协议口径与真机入口**，而不是从零实现。

## 8. 遗留边界

1. `TaskNpcDlg` 0 行、`前往` 闩锁都是客户端行为：本仓库不改客户端行为逻辑（设备上的包只用于免 SDK 登录 + 取证注桩，收尾一律还原基线 md5）。
2. 真机取证依赖程序化入口（`LayerManager.showDlg` / `TaskManager.checkNpcTask`），这属于**观察手段**，不是伪造业务数据：帧仍由服务端真实状态机产生。
3. 元旦限时礼包（`LimitGiftDlg`）约每 60 秒重开、全屏遮罩吞点击，仍然是每次真机验收的固定干扰项。
4. 设备 `LoginTest` 页在冷启动后需要等页面完整渲染才能输入（本版参数框 y≈978、账号框 y≈1023，触控 y 比视觉 y 偏下约 43px）。
5. S4 未覆盖：`TaskNpcDlg` 真机点选任务行（只能程序化）、`acceptNpcId` 交任务的 NPC 可点命中区未找到。
6. 活跃度（`hyd`）与每日任务刷新（type=3）尚未实现，S5 一并处理。

## 9. 收尾记录

- 全量验收：`ACCEPTANCE_ALL_GREEN`，`pass=156 fail=0`（首轮 155/1 的 `gift2133_e2e` 为抖动，单跑 30/30 绿、二次全量绿）。
- 设备包：还原为基线 md5 `9ce72108e2b94a2e58dc19eb719c2332`。
- 自服：轮末停掉 9100/19100。