# P1 任务系统（接取 → 击杀推进 → 提交 → 奖励 → 后续链）

> 状态：**已端到端跑通**（2026-11-14）。实测链：`TM1001002 剿灭鼠人` 接取 → 击杀 3 只疲倦鼠人 → 3/3（可提交）→ 雷蒙处「完成任务」→ 奖励结算 → `TM1001003 伊索尔` 进入可接列表。

## 1. 数据来源

配置表 `TaskData.txt`（697 KB / 997 行）由 `cfg_294b7bb9813db945eba59d94c138c6ac.bin` 解出，放在 `server/data/config/`。
列顺序：

```
id lv nextTask finishCondition finishConditionPars finishResult finishResultPars finishResultCount
acceptNpcId relayNpcId haveCondition relayRelation type quality typeName taskLv name desc other2
completeDesc relayDesc relayDialogue docmd commitcmd order subType resIds flag monsterPoint
reTaksTimes cmd weekReTaks zidong verNum
```

- `type`：1 主线 / 2 支线 / 3 活跃度。
- `acceptNpcId` 接任务的 NPC，`relayNpcId` 交任务的 NPC（同一个任务可以接交不同人）。
- `nextTask` 是提交后解锁的下一个任务 id。
- `finishCondition`：`F_KillMonsterByTid`（单 tid）、`F_KillMonsterRandomByTid`（`#` 分隔多个 tid）、空（=对话类）。
- `finishConditionPars`：`<tid 或 tid#tid>,<需要的数量>,<是否随机>`。
- `finishResult` / `finishResultPars`：用 `;` 逐项对齐。`addItem`、`addItem_Vocation`（按职业分支，`&` 分隔）、`addVocationItem`（`#` 分隔）。
- 奖励 id 语义：`I00xxxxx` 普通道具进背包；`F01xxxxxx` **装备**（走 EquipData，不在 ItemData）；`10010` 经验；`10002` 绑金；`10003` 金币；`10011` 声望。

初始主线（`m1001`，type 1「勇士归来」）：

| id | 名称 | 接 | 交 | 条件 |
|---|---|---|---|---|
| TM1001002 | 剿灭鼠人 | N1001002 副指挥官西里斯 | N1001001 巡逻队长雷蒙 | `Mb1001003,3` |
| TM1001003 | 伊索尔 | N1001001 | — | 无（对话） |
| TM1001004 | 林中的群狼 | — | — | `Mb1001001#Mb1001002,3,1` |
| TM1001005 | 鼠人调查行动 | — | — | `Mb1001004,3` |

`m1001` 的 NPC 坐标（`NpcData.txt`）：`N1000001` 训练场入口 39,41；`N1001001` 雷蒙 45,22；`N1001002` 西里斯 47,24；`N1001003` 伊索尔 52,22；`N1001004` 米瑞娅 54,20；`N1001005` 高阶祭司诺尔弗 46,27；`N1001006` 兽栏管理员 40,24。

## 2. 协议

| 方向 | 号 | 结构 | 用途 |
|---|---|---|---|
| C2S | 421 | `IdMsg{str:taskId}` | 接取 |
| S2C | 421 | `IntStr2Msg` | 下发任务（`strValue`=id, `intValue`=status） |
| C2S | 422 | `IdMsg{str:taskId}` | 提交 |
| S2C | 422 | `IdStrs{id, strs}` | 提交回调 |
| S2C | 423 | `Accepttask{list:[{it1,it2}], status, id}` | 进度/状态变更 |
| S2C | 428 | `IdMsg{str:taskId}` | 新增可接任务 |
| C2S | 424 | — | 每日任务面板（客户端进图主动发，可不处理） |

状态：`0 可接 / 1 已接 / 2 完成待提交 / 3 已提交`。

**初始状态靠 `S2C_4` 一次性下发**，不需要逐条推 421/428：

- `repeated string canAcceptTasks = 17`
- `repeated Accepttask acceptTasks = 18`
- `repeated string finishTasks = 19`

## 3. 服务端实现（`server/src/`）

- `tasks.ts`：`TaskData.txt` 解析器 + `goalOf(def)`（kill / talk 两态）+ 状态常量。
- `store.ts`：`PlayerRecord` 增加 `tasks: TaskState[]`（`{id,status,count[]}`）、`acceptable: string[]`、`doneTasks: string[]`；新角色默认 `acceptable: ['TM1001002']`。
- `index.ts`：
  - S2C_4 带三个任务字段；
  - `421` 接取：移出 acceptable、push TaskState、回 S2C_421；
  - `422` 提交：状态置 3、移入 doneTasks、`grantReward()`、回 S2C_422、`nextTask` 进 acceptable 并推 S2C_428；
  - `onMonsterDead()` 里按 `goalOf(def).tids` 匹配击杀 tid 累加 `count[idx]`，达标置 2 并推 S2C_423；
  - `grantReward(def)`：解析 `finishResult` / `finishResultPars`，`I` 前缀进背包、`10010` 经验、`10002/10003` 钱、`10011` 声望。

## 4. 实测证据

```
02:28:45.420 [#4] <- C2S_421 IdMsg bytes=11 {"str":"TM1001002"}
02:28:45.442 [#4] TASK ACCEPT TM1001002 剿灭鼠人
02:32:29.789 [#5] TASK PROGRESS TM1001002 1/3
02:35:27.332 [#2] TASK PROGRESS TM1001002 3/3 COMPLETE
02:39:08.255 [#2] <- C2S_422 IdMsg bytes=11 {"str":"TM1001002"}
02:39:08.256 [#2] TASK SUBMIT TM1001002 剿灭鼠人
02:39:08.283 [#2] -> S2C_428 IdMsg bytes=11
```

存档变化（`server/data/world.json`）：

```
lv 2  exp 76
items: I0050001 x62 (含奖励 50), I0060001 x3, I0020133 x1
tasks: []   acceptable: ['TM1001003']   doneTasks: ['TM1001002']
```

客户端界面：主线面板从「剿灭鼠人 干掉疲倦鼠人 3/3」→ 提交后变「伊索尔 / 点击前往接取新的主线任务」，NPC 头顶感叹号/问号随之切换。

## 5. 装备奖励（已落地）

装备 id 形如 `E0xxxxxxx` / `F01xxxxxx`，配置在 **EquipsData.txt**（不在 ItemData），下发仍走 `ItemInfo`，但要多带 `mainAttr`（`Str2Msg{strValue=属性名, intValue=数值}`）与 `itemLv` / `zhanli`。

实现：

- `server/src/equips.ts`：解析 `EquipsData.txt`，`getEquip(id)` 取 `mainAttr_0..2` 与 `mainAttr_0..2Pars` 组成属性对；`isEquipId()` 判 `E` / `F` 前缀。
- `ItemRecord` 增 `bag?: number`（0 主背包 / 1 仓库 / 2 bodyEquip1 / 3 bodyEquip2 / **4 装备包** / 5 食物包 / 6 银行 / 7 托管），`C2S_8` 按 `weidu` 过滤。
- `grantReward()` 遇装备 id：进 bag 4，并立刻推 `S2C_10 ItemsChangeResp.addList`（带 mainAttr）。

实测：

```
02:56:32.336 [#2] -> S2C_10 ItemsChangeResp bytes=64
02:56:32.336 [#2] GRANT EQUIP F01000022 新兵链甲外套 -> bag4#0
02:56:32.363 [#2] TASK SUBMIT TM1001002 剿灭鼠人
```

存档：`items` 里出现 `{"tempId":"F01000022","count":1,"bag":4}`。

## 6. 已知缺口
2. **升级经验来源**：`maxExpOf(lv)=floor(50*lv^1.35)` 为自拟（配置表里没有玩家经验表）。
3. 客户端进图/升级时会报 `Y.checkStrengthen (index.js:795:17566)` 读 undefined.length —— 强化红点路径，无害，待补 `zbStrengLvs/zbStrengSuits` 类字段。
4. `S2C_423` 只在击杀推进与达标时发；`Accepttask.status` 的 2 状态需要客户端刷新对话框（目前靠重新打开 NPC 对话）。

## 6. 真机验证循环

```bash
bash tools/build.sh install                 # 只在改了客户端补丁时
bash tools/restart-server.sh <备注>         # 改服务端后
ADB=/home/dsh/.dsh/plugins/rea-bundle/vendor/platform-tools/adb
$ADB shell am force-stop com.yxmxt.hardtime.tt
$ADB shell am start -n com.yxmxt.hardtime.tt/com.hd.gamesdk.common.utils_ui.activity.SplashActivity
sleep 28 && $ADB shell input tap 450 1420   # 进入游戏
sleep 13
$ADB shell input tap 270 1268               # 技能 1（间隔 ≥1.6 s）
```

坐标速查（900×1600）：技能 1 `(270,1268)`；进入游戏 `(450,1420)`；主线面板 y≈1050–1200；NPC 任务行 `y≈673`；「完成任务」`(450,1090)`；「接取任务」`(439,1181)`。

**坑**：虚拟摇杆触摸会话卡住会吞掉所有 UI 点击（表现为服务端刷 `C2S_14`），`am force-stop` 重开即可；BACK 键会弹「需要退出游戏吗？」模态框，同样吞点击。

## 7. 装备穿戴协议（C2S_51 / C2S_52）

客户端装备相关消息（`client-js/MessageProto.ts` 的 reqProtoMap）：

| msgId | 类型 | 用途 |
|---|---|---|
| 51 | `EquipTakeOffReq{uuid, currIndexX, currIndexY}` | 脱下 |
| 52 | `EquipPutOnReq{uuid, currIndexX, currIndexY, tarIndexX, tarIndexY}` | 穿上 |
| 57 | `MoveItemReq` | 背包内移动 |
| 268 | `MoveEquipReq{Id, type}` | 装备栏整体移动 |

服务端实现（`server/src/index.ts`）：

- 51/52 都只改 `ItemRecord.bag`（+ `slot`）并回 `S2C_10 ItemsChangeResp`：`delList` 是来源格，`addList` 是目标格，`operate:1`。
- 52 再补一帧 `S2C_11 AttributeChangeResp` 刷新属性（战力/攻防等后续接）。
- 目标格已有装备时，把旧装备 `bag` 置回 4 并在 `addList` 里一并下发（交换）。

验证：`node tools/probe-equip.mjs`（假客户端直连 9100，不依赖 UI 点击）

```
-> C2S_52 EquipPutOnReq {"uuid":"eq-...","currIndexX":4,"currIndexY":0,"tarIndexX":2,"tarIndexY":0}
<- S2C_10 ItemsChangeResp {"addList":[{... "currIndexX":2,"currIndexY":0}],"delList":[{... "currIndexX":4}]}
<- S2C_11 AttributeChangeResp {"attrs":[{"key":20000,"value":"3"},{"key":18,"value":"140"}...]}
存档里该装备 bag/slot = 2 0
-> C2S_51 EquipTakeOffReq {"uuid":"eq-...","currIndexX":2,"currIndexY":0}
脱后 bag = 4
```

注意：`tools/probe-equip.mjs` 里**不能按 uuid 等回包**——服务端响应 uuid 常为 0，靠固定 sleep 推进。

## 8. 任务链自动推进 + 纯对话任务（talk 型）

### 问题
主线链里 `TM1001003 伊索尔` 这类任务 `finishCondition` 为空（不是 `F_KillMonsterByTid`），客户端会把它显示在「可接任务」里，接取后没有任何击杀可以推进计数，于是永远停在 `0/0`，永远交不了，链条断在第二个任务上。

### 实现
- `handler 421`（接任务）里加：`goalOf(def).kind === 'talk'` 时立即 `t.status = TASK_COMPLETE; t.count = [1]`，并主动推 `S2C_423 Accepttask{id, status:2, list:[{it1:0,it2:1}]}`，日志 `TASK READY(talk) <id>`。这样它一被接取就是「可提交」状态，走到 relay NPC 交掉即可。
- `handler 422`（交任务）不校验完成态（单机版信任客户端），直接发奖、进 `doneTasks`、把 `nextTask` 塞进 `acceptable` 并推 `S2C_428`。

### 实测（`tools/probe-task.mjs TM1001003`，假客户端）
```
-> C2S_421 IdMsg {str:TM1001003}
<- S2C_421 IntStr2Msg {"intValue":1,"strValue":"TM1001003"}     ← status=1 ACCEPTED
<- S2C_423 Accepttask {"list":[{"it1":0,"it2":1}],"status":2,"id":"TM1001003"}  ← 立刻 COMPLETE
-> C2S_422 IdMsg {str:TM1001003}
<- S2C_422 IdStrs {"id":"TM1001003"}
<- S2C_428 IdMsg {"str":"TM1001004"}                             ← 下一个任务进可接
```
服务端日志：`TASK ACCEPT TM1001003 伊索尔` → `TASK READY(talk) TM1001003` → `TASK SUBMIT TM1001003 伊索尔`。
存档：`doneTasks ['TM1001002','TM1001003']`、`acceptable ['TM1001004']`。
真机：进图后左侧主线面板直接变成「林中的群狼 / 点击前往接取新的主线任务」，伊索尔头顶出现 `!`。

## 9. 战士蓝球 Infinity% 的根因

`MainQuickCellUI.updateMp()` 按职业取不同的分母：

```js
S.playerData.vocation==k.WARRIOR ? t=S.playerData.getNetNumber(g.net_nuQi)   // 战士用「怒气上限」
 : (MAGE||PRIEST) ? t=...net_maxMp : ROGUE ? t=...net_nengLiang : t=0
const i=S.playerData.getNetNumber(g.net_currMp); const e=w.GetPreciseDecimal(i/t,2)
```

我们只发了 `currMp(25)` 与 `maxMp(23)`，没发 `net_nuQi(19)` → 分母 0 → `Infinity%`。
修法：登录 attrs 里补 `{key:19, value:'100'}` 并把 `currMp` 发成 `ctx.mp`（`Math.min(p.mp ?? 100, 100)`）。真机验证：蓝球从 `Infinity% 70` 变成 `70% 70`。

## 10. 角色/装备面板真机验收 + 战力 NaN（未解）

### 能用了
底部第一个页签是「角色」：`input tap 255 1520` 打开 `RoleInfoView`（不是背包独立入口）。面板结构：
- 左右各 8 个装备槽（灰格），中间角色模型（自绘，装备不换模型），下方「装备: X / 详细属性」。
- 底部三个标签页：`装备 / 共享道具 / 个人道具`，右侧 `剩余空间: 2/48`、整理/回收按钮。
- 最下方二级页签：`装备 / 强化 / 技能 / 天赋`。
- 装备格实测坐标：第一个格子 `(110, 965)`。

实测数据正确：任务链拿到的 `F01000022 新兵链甲外套` 与 `F01000015 新兵外衣` 都在「装备」页里，显示 `Lv.1` 角标，`剩余空间: 2/48` 与存档一致（说明 S2C_8 按 bag 维度过滤正确）。

### 「装备: NaN」已修（真凶是 net_EquipLv=3016）

`RoleZhuangBeiView.showEquipLv()`：

```js
showEquipLv(){ this.txt_zd.string = x.GetPreciseDecimal(D.playerData.getNetValue(b.net_EquipLv)) + "" }
```

`net_EquipLv` = **3016**（`client-js/NetAttConst.ts`），服务端从来没发过这个 key → `getNetValue` 返回 `undefined` → `GetPreciseDecimal(undefined)` = `NaN`。

修法：`server/src/progress.ts` 的 `attrsOf` 里补 `{ key: 3016, value: String(extra.equipLv ?? 0) }`。真机验证：「装备: NaN」→ **「装备: 0」**。

顺带排查掉的两个错误候选（保留，语义是对的，但不是这个标签的来源）：
- 随机属性装备的 `zhanli`：ItemInfo 补 `isRandomAttr: 1`、`zhanli: 0`。
- `net_zhanli(20024)`：`attrsOf` 补 `{key:20024, value:'0'}`。

### 仍未打通：合成点击穿戴
装备格 `(110,965)` / `(188,965)` 用 `input tap` 与 90ms 短滑都打不开 `EquipTips`（点不动，服务端无任何消息）。协议侧已由 `tools/probe-equip.mjs` 验证（C2S_52 → S2C_10 + S2C_11，存档 bag 4→2 正确），差的只是 UI 点击路径。


## 11. 登录期必发的「空壳字段」（红点/收藏/冒险）

客户端有一批 UI 在初始化时直接对 `playerData.*` 的 Map/数组取下标再读属性，服务端少发一项就抛 `TypeError`，而且**抛错会中断该 UI 的 init**（按钮绑定不上、面板点不动）。已修的三处：

| 字段 | 消费点 | 缺了会怎样 | 现在发什么 |
|---|---|---|---|
| `zbStrengLvs` | `RedPointManager.checkStrengthen()` → `zbStrengLvMap.get(bodyEquip1).length` | 每次属性变更报 `undefined (reading 'length')` | `[1..7].map(weidu => ({weidu, lvs: []}))` |
| `cardsj` | `CangManager.sortCardjItem()` → `Cardsj.get(id).status` | 进游戏报 `undefined (reading 'status')`，收藏初始化中断 | `server/data/config/CangPinShouJiData.txt` 的 313 个 id 全量下发 `{uuid, status:0, num:0}` |
| `shouChongStatus` | `MainBtnActivityView.isShowChongTip` / `ReliveBianQiangDlg.isCheckShouChong` | 死亡时抛错 → 死亡面板按钮永不绑定 | `[{ints:[0],str:''},{ints:[0],str:''}]`（必须两项） |

另有两处选择用**客户端补丁**兜底（数据结构属于 P2 的藏品/冒险系统，暂时不值得为它造一份假进度）：

- 补丁 8（`CARDSJ_ANCHOR`）：`sortCardjItem` 里 `Cardsj.get(id)||{status:0}`。
- 补丁 9（`MAOXIAN_ANCHOR`）：`MaoXianManger.isRedPoint` 改成 `t.some(t => 2 === (t && t.status))`，缺项不再抛。
- 两处加上后进图 logcat 的 `TypeError` / `[PAT]dispatch` 计数为 **0**。


## 12. 装备穿戴打通（C2S_52 真机验证）

### 「穿戴」按钮一直不发包的两个原因
1. **坐标**：装备格第一格中心是 **(70,1032)**（不是 963/990）。点对了弹出 `EquipTips`，物品名/品质/需求等级都正常渲染。
2. **`isBind`**：`ItemManager.putOnEquip` 里 `1 != t.isBind ? U.showPop("装备后将与你绑定…", () => sendMsg(C2S_52)) : sendMsg(C2S_52)`。我们之前给装备发 `isBind: 0`，于是每次都要过确认框。改成装备一律 `isBind: 1`（单机没有交易），点「穿戴」直接发包。

### 目标槽要服务端自己算
从 tips 点「穿戴」时客户端发的是 `tarIndexX:-1, tarIndexY:-1`，必须用装备表解：
`EquipsData.txt` 的 `pType`（装备页：2=bodyEquip1 / 3=bodyEquip2）与 `place`（格子序号，ints 列）。
`F01000022 新兵链甲外套` → `pType 3, place 5`；`F01000001 新兵大剑` → `pType 3, place 0`。

服务端 handler 52 现在的逻辑：
```ts
if (tx < 0 || ty < 0) { tx = info?.pType ?? 2; ty = info?.place?.[0] ?? 0; }
```
实测：
```
<- C2S_52 EquipPutOnReq {"uuid":"eq-mwfvdxqg384","currIndexX":4,"currIndexY":0,"tarIndexX":-1,"tarIndexY":-1}
EQUIP PUTON F01000001 新兵大剑 bag 4#0 -> 3#0
-> S2C_10 ItemsChangeResp bytes=102
-> S2C_11 AttributeChangeResp bytes=94
```
存档随之变成 `F01000001 bag 3 slot 0`，重登后角色面板「装等: 1」（按已穿装备的 `itemLv` 取平均算出，`net_EquipLv=3016`）。

### 已知未渲染
已穿装备**没有出现在角色面板的 16 个槽位上**（服务端 `bag 3 slot 0` 是对的、装等也反映了）。估计 `EquipManager` 需要 `S2C_10` 的其它 `operate` 语义或初始化时机，留待后续。
