# 第 285 轮边界文档（r285 · Slice 1 进图与刷怪闭环）

日期：2026-11-25　设备：MuMu 192.168.1.223:5555（720x1280）　自服：9100（HOT 表 + GM=1）

## 1. 本轮范围

用户 m12670 重申 goal 契约后，本轮目标是把 Slice 1 的「进图（切图）→ 视野内刷怪 → 退出重登状态一致」在真机上闭环。

## 2. 代码改动

### 2.1 修 `tasks.ts` 假任务 bug（P0）

- `server/src/tasks.ts` 的 `splitRows` 循环 `for (let i = 1; ...)` → `i = 2`，并补注释：第 1 行列名、第 2 行类型声明、数据从第 3 行起（与 `items.ts:30`/`equips.ts:73`/`maps.ts:26`/`monsters.ts:85`/`shop.ts:51` 一致）。
- 验证：`loadTasks()` 返回 995 条，`has('string')===false`，`TH001.name==='签到1次'`（脚本 `/workspace/.tmp/r285/check-tasks.mjs`）。
- 影响：此前每张任务表都会多出一条 `id="string"` 的假任务，任务列表与完成判定都可能命中它。

## 3. 真机闭环证据（本轮核心）

### 3.1 切图链路全链路打通（首次在真机上跑通）

服务端日志（时间戳比真实时钟早 8 小时，2026-11-25 00:03 实测）：

```
C2S_13  MoveReq   {"id":"pmwur6ftbfx","mapId":"m1001","points":[(24,38),(23,45)]}
C2S_211 Str2Msg   {"strValue2":"1","strValue":"m1001"}        # 10B
S2C_201 MapChangeRes code=0                                        # 12B
ENTER MAP m1003 曙光森林 res=1003 at 158,7
SPAWN m1003 33 monsters
```

客户端随即将画面切到「曙光森林」，小地图 `(158,7)`，NPC（巡逻队长格伦/莱恩/威尔·达克/旅店掌柜哈克/阿尔法/声望商人）正常渲染。

### 3.2 可复现的触发配方（关键）

1. 点小地图 **(600,175)** 打开大地图（区域地图，标题为当前地图名）。
2. 点大地图上的**传送阵图标**（门/蓝色漩涡，m1001 处标「曙光森林」，屏幕约 (325,880)）⇒ 客户端自动寻路到传送格。
3. 必须让**自动寻路的终点格正好落在传送格**：m1001 传送格是 `(23,45)`（`MapTransferData` 行 3，`id=1`，`type=0`，目标 m1003 (158,7)）。

源码依据（`client-hot/MapManager.ts` `checkTransfer`）：`a = curMapId + '_' + x + '_' + y` 精确查表，命中且 `type==0` 才 `sendMapTran(id)`；调用点只有 `PlayerControl.ts` 的 `onAutoMoveEnd` ⇒ **摇杆走上去不触发，只有点地/大地图寻路结束在那一格才触发**。

踩坑：先点地面让角色停在 `(23,46)`（差一格）⇒ 不触发；用大地图点传送阵图标才稳稳落在 `(23,45)`。

### 3.3 退出重登状态一致（DoD ③）

- `am force-stop` 后服务端 `SAVE on close player=pmwur6ftbfx map=m1003 at 147,41`（r284 加的 close 落档生效）。
- `world.json`：`mapId=m1003, mapX=147, mapY=41`。
- 重登后客户端小地图 `(147,41)`、地图名「曙光森林」、HUD 等级/血量正确 ⇒ 新地图内的位置与地图 id 都被持久化并正确回填。

### 3.4 等级/属性下发链路验证（测试夹具）

- 停服后改 `world.json`：`lv=15`、`hp=380`（**必须先停服再改**，否则下一次 `world.save()` 会把改动覆盖回去；SIGTERM 本身不落档，但客户端断线会落档）。
- 重登后 `S2C_3.attrs`：`net_lv(20000)=15`、`maxHp(18)=380`；客户端 HUD 显示 `Lv.15`、血蓝条 380/380、190/190。
⇒ 等级→属性→客户端展示这条路是通的；后续战斗数值测试可以用同一个夹具提级。

### 3.5 视野内怪物渲染（客户端侧确认）

截图 `/workspace/.tmp/r285/clean1.png`：玩家 `Lv.15 135/380` 站在 `(147,41)`，**正下方渲染出「黑斑狼 Lv.5 128/128」怪物贴图 + 名称血条**，左上角目标条同步，小地图有红点，画面提示「再次点击取消自动战斗」，服务端每 4s 一帧 `S2C_17 AroundMonster`（2,052B，33 只）。

## 4. 本轮新发现的缺陷（分级；两项 P1 已在 §7 补修）

| 级别 | 现象 | 证据 | 初步定位 |
| --- | --- | --- | --- |
| ~~P1~~ | ~~死亡弹窗击杀者显示 `m1003[0级] 击杀了您`~~（§7.2 已修，真机确认） | 截图 `/workspace/.tmp/r285/scene4.png`、`fight1.png` | 同一弹窗的「伤害来源」能正确显示「黑斑狼」，说明是服务端死亡广播里 killer 名称/等级字段没带（客户端回落 curMapId + lv 0） |
| P1 | 自动战斗不发攻击包，怪物血量恒 128/128（§7.3 根因已修 `type=1`+栏位落盘，真机仍未出手） | 战斗 30s 内客户端只发 `C2S_123`/`C2S_22`，无任何攻击/技能包 | `S2C_4.skillTalentSet[0].skillQuick[].auto = 0` 且顶层 `skillQuick = []`（已下发 skills 10000/10004 lv1）⇒ 自动战斗不触发技能；需核对官服 auto 默认值 |
| P1 | Lv.1 玩家在曙光森林 2 击必死（单次 41 伤害 vs maxHp 100） | 服务端 `PLAYER DEAD` 每 18s 一次 | `progress.ts:16 statsOf` 是本地公式（官方无等级/属性表），数值口径未对齐 |
| P2 | `S2C_201` 12B 缺 `dir`（官服 13B） | protodiff 报告 §4 | `enterMapAt` 组装 201 时未带朝向 |
| P2 | 刷怪一次性全塞（m1003 33 只一帧 2,052B，每 4s 重推） | `S2C_17` 2052B | `aoiEnabledFor` 对有 OFFICIAL_POINTS 的图返回 false |
| P2 | 大地图返回按钮实际命中区在 (55,1225)（不在图标可见中心） | 多次点击 (48,1168) 无效 | 与 r279 的触控命中区偏移同源，属客户端 UI 缩放 |

## 5. 遗留边界（诚实记录）

1. **官服对拍仍未做**：`captures/official/20261124-s1/frames.jsonl` 全片 0 条 S2C_201 / 0 条 211；唯一带切图的抓包是 `captures/official/20261123-1902/frames.jsonl` 行 1372-1412，而 `tools/proto-diff.mjs` 会把首个 C2S 之前的 14,129 帧整段当 orphan 丢弃 ⇒ 对拍工具必须先修分段器（`/workspace/.tmp/r285/p285-lite.mjs` 已验证可绕过分段按行号取帧）。
2. **元旦限时礼包弹窗**每次登录几乎必弹，且会盖住新手对白，必须先点 (670,349) 关闭；它同时也是「点不动」假象的主要来源（弹窗全屏遮罩吞触摸）。
3. **死亡循环**：原地复活会把角色放回怪物脚下，Lv.15 夹具下仍会被 41/击打死；测试时优先点「安全复活」(225,1090)。
4. 传送表 `transferId`/`transferIdLimit` 两列服务端未使用；`MapChuanSongData` 41 行仍未接入。
5. `S2C_201` 之后官服会补发 S2C_11×2 / S2C_24×2 / S2C_493 / S2C_13，自服仍缺（客户端能容忍，但属性面板切图后不刷新）。

## 6. 下轮计划（Slice 2 入口）

1. 修「击杀者名称/等级」：死亡广播里补 killer 的 name/lv（对照官服帧字段名）。
2. 修「自动战斗不出手」：核对 `skillTalentSet.skillQuick.auto` 的官服默认值，并让服务端在登录初始化时下发正确值。
3. 修 `tools/proto-diff.mjs` 分段器：首个 C2S 之前的帧不再整段丢弃，改用协议方向序列切包（官服 20261123-1902 的 1372-1412 是现成回归样本）。
4. 数值口径：拿官方战斗短录推怪物对玩家伤害与玩家 maxHp 的量级（官方表无玩家属性表，只能从录包反推）。

## 7. r285b 补修（验收门禁转绿 + 两个 P1 的后半程）

### 7.1 全量验收首次全绿：`SUMMARY pass=154 fail=0` → `ACCEPTANCE_ALL_GREEN`

跑出全绿的过程中修了三类东西，都不是产品逻辑回归：

1. **覆盖度门禁假红**：仓库里有一份未跟踪的 168MB 运行期日志 `captures/traffic-1795522067034.jsonl`（早前轮次把 `TRAFFIC_LOG` 指进了 `captures/`），里面只有一条 `{"kind":"c2s","msgId":0,"hex":""}` 的解码噪声帧；`tools/check-coverage-hot.mjs` 把它当成「未处理的 C2S msgId=0」计入 unhandled，而 detail 里 `join(',')||'0'` 又把它打印成 `0`，看起来像空。
   处理：文件移到 `/workspace/.tmp/captures-archive/`（`captures/` 本就是 gitignore 的运行期产物）；`scanCapture` 增加噪声守卫 `Number.isInteger(id) && id > 0` 才入集合，非数字 msgId 单列 `noise=<n>`。**没有放松任何真实断言**。修后 `files=703 distinct=880 unhandled=0`。
2. **探针读异步推送的竞态**（`tantan` / `tbcrelive` 各红过一次，单跑都全过）：服务端是「回包 → 推送」连发，探针在 `await send()` 返回后**立即读**推送就会踩空。
   `tools/check-tantan.mjs`：读 `S2C_44` 与 1851 主动推送前各加有界等待（≤2000ms，50ms 轮询）；`tools/check-tbcrelive.mjs`：`S2C_11 dead=1` 落地后等 `S2C_1501`（≤2000ms）。语义不变，只是把「立即读」换成「等到」。
3. **`skillQuick` 兜底的位置放错**：先写成「只在登录载荷里补 8 格」→ `quickbar_unit` 的静态断言（`SRC.includes('skillQuick: p.skillQuick ?? []')`）与 `quickbar_e2e` 的「载荷 == 存档值」双红。
   改为**落盘预置**：登录载荷仍是 `skillQuick: p.skillQuick ?? []`，在 `S2C_4` 组装之前，若存档栏位为空则按已学技能写 8 格并 `world.save()`（日志 `SKILLQUICK seed quick=N player=...`）。重登前后一致，两条断言自然成立。

### 7.2 P1「死亡弹窗击杀者显示 m1003[0级]」→ 已修，真机确认

- 客户端 `buildDisplayText(t)` = `E.getText('SCRIPTFANYI001209', t.strValue, t.intValue2)`，模板「`%s[%s级]` 击杀了您」⇒ **strValue=击杀者名、intValue2=击杀者等级**；我们原来发 `strValue=p.mapId, intValue2=0`。
- 改为 `ctx.push(953, { intValue: 0, intValue2: Number(mdef?.lv ?? 0), strValue: String(mdef?.name ?? m.id) }, 0, 0)`（`intValue`=复活等待秒数，0=走表配置）。
- 真机证据：`/workspace/.tmp/r286/d4.png` —— 死亡弹窗显示「**黑斑狼[5级] 击杀了您**」（修前为「m1003[0级] 击杀了您」）。

### 7.3 P1「自动战斗零出手」→ 根因已定位并修了两处，但真机仍未出手（诚实记录）

- 官服取证（`/workspace/.tmp/r285/dec4.mjs` 解 `captures/official/20261124-s1/frames.jsonl` 的 `S2C_4`，36,196B）：`skills` 10 条**全部 `type:1`**；顶层 `skillQuick` 7 格真栏位（index 0..6）；`skillTalentSet[0].skillQuick` 是 `undefined`。
- 客户端判据：`SkillManager.updateAutoSkillList()` 遍历快捷栏 → `checkSKillIsAuto(id)` = `skillInfo[id].type == 1`。我们一直发 `type:0` ⇒ `autoSkillList` 恒空。
- 已修：`server/src/playerview.ts` 的 `skillListOf` 改发 `type: 1`（保留原字段可覆盖）；快捷栏按上面 7.1-3 落盘预置。真机可见**技能栏从 1 格变成 2 格**（`/workspace/.tmp/r286/f3.png`），说明预置确实到了客户端。
- **仍未解决**：站到黑斑狼旁边（lv15/lv40 夹具各试一次，共 60s+）客户端依旧零攻击包，怪血量恒 `128/128`；同期只有 `C2S_123`（死亡钩子）与 `C2S_22`（复活）。⇒ `type`/栏位不是唯一闸门，下一入口在客户端 target/auto-fight 态（提示条始终显示「自动寻路中…」而无「再次点击取消自动战斗」，疑为寻路态未退导致 `PlayerControl` 不进入战斗态）。

### 7.4 本轮不做的项（记录判断，避免下轮重复论证）

- `S2C_201` 的 `dir`：`MapChangeRes` 确实有 `int32 dir = 4`（官服 13B 带 dir=5），但 `MoveReq` 只有 `id/mapId/points`，**客户端不上报朝向** ⇒ 服务端无从推导，不臆造常量（P2 保持）。
- 数值口径（Lv15 380HP 被 Lv5 黑斑狼 41/击、18s 一轮死亡）：官方无玩家属性表，只能从录包反推，留到 Slice 2 用战斗短录标定。

## 8. 自动战斗闸门取证（r285b 两只只读子代理，报告在 `/workspace/.tmp/r286/`）

### 8.1 协议面（`capture-atk.md`）

- **攻击唯一通道是 `C2S_111 ReleaseSkill`**：官服 A 包（20261123-1902）3,347 帧、S1 包 2,534 帧；**没有独立的普攻帧**，4 个伤害技（20002001/20004001/20015001/20017001）全部走 ReleaseSkill。C2S 其余高频只有 `5`（心跳 IdMsg，约 3.0s）、`13/14`（移动）、`55`（拾取）、`6`（喝药）。
- 字段实测（`proto/hot/gamepb.proto:746-766`）：`attackSpeed` 恒 3；`selfX/selfY = 格 × 60`；`startSing` −1=瞬发 / 1=吟唱开始 / 0=吟唱释放（**吟唱技是两帧，按帧计数会翻倍**）；`targetList` 1–5 个 `M*`；`castingTime` 0/2000/2500 与 SkillData 一致。
- 一次完整击杀链（S1 行号）：`215` S2C_17 刷怪 → `496` S2C_111 掉血 hurt=143 → `507` C2S_111 → **`514/515` S2C_18 掉落（同掉落连发 2 帧）** → `516` S2C_572 击杀计数 → `517` S2C_111 death=1 monsterExp=13 → `548` C2S_55 拾取 → `551` S2C_10 / `553` S2C_55 回执 → `599/600` 怪物 5.06s 后复活。
- **Slice 2 两条硬要求**：掉落帧必须排在死亡帧**之前**（同一 tick，实测中位 −6ms）且同 uuId 连发 2 次；死亡→复活间隔 5,062ms（p10 4,982 / p90 5,178）。
- 攻击节奏：S1 相邻攻击中位 1,225ms，但按 skillId 自身间隔 6.1–10.9s ⇒ **是按技能 CD 轮转，不存在 1s 级普攻循环**。

### 8.2 客户端面（`client-auto.md`）——零发包的闸门链

1. 三条攻击路径（普攻 / 手动技能 / 自动技能）都收敛到 `SkillControl.useSkill` 最后一行的 `SkillNetworkManager.doRequestSkill`（即 C2S_111）。
2. `onFrame` 的 **50ms 段总闸**：`this.selectTarget(), this.CanAutoFight || this.NeedCheckTarget`；非副本野外图 `CanAutoFight == isAutoFighting`、`NeedCheckTarget == 有 targetId`，两者皆假 ⇒ 整段跳过，连 `checkUseBaseAttack` 都不进。
3. `isAutoFighting` 只有两个入口：① `mapChanged` 读 `MapConfig.isAuto==1`（**全表 165 行 isAuto 全空，0 行 =1**，m1001/m1003 都空 ⇒ 恒不触发）；② `onFrame` 600ms 段（要求 `!isMoving && !isSprint` 且 `selectNearestTarget` 找到 `net_pk_relation==ENEMY` 的怪）。
4. 有 targetId 也还有硬闸：`checkUseBaseAttack` 第二/三行 `if (a.isMoving() || !a.canAttack()) return;`（targetId 空时静默跳过、无日志）。
5. **自动寻路异常态**：`startAutoMove2Pos` 终点被 `getLogicBlock` 判阻挡时直接 `return false`；`doNextPath` 失败仍保持 `mAutoMove=true` ⇒ 反复「doStand + 重下同一寻路」，`AUTOMOVE_END` 永不 emit，`isMoving` 在 STAND/WALK 抖动 ⇒ 攻击窗口被反复吃掉（抓包 378 帧 C2S_14 + 163 帧 C2S_13、C2S_111 为 0，与此吻合）。界面上一直显示「自动寻路中…」正是这一态。
6. 技能栏顺序也有影响：`skillQuick[0]=10000`（默认技）时 `getAutoUseSkillId` 返回它、`checkAutoAttack` 里 `isDefaultSkill` 直接 return，10004 永远不被尝试 ⇒ **自动技能要把非默认技排到首位**；`autoSkillList` 为空只哑火自动技能，不影响普攻。
7. 客户端 release 包 `MyLog.FORCE_SHOW=!1`，`v.log/log1` 全静音（含 `doNextPath` 失败那句），只能靠 repack 注入的 console.log。

### 8.3 下轮最小实验（分钟级，按序定死闸门）

- **A（0 重打包）**：站怪旁不动，`input swipe X Y X Y 150` 点怪 → `grep '<- C2S_111' hot.log`。出包 ⇒ 闸门 100% 在「自动战斗态/目标获取」；仍 0 ⇒ 在 `checkUseBaseAttack` 之后（`isMoving` / `canAttack` / `net_dead`）。**本轮已实测该路径：手点黑斑狼两次，仍然 0 帧 ⇒ 落在后者，与 8.2-5 的寻路卡死相互印证。**
- **B**：`DBG_ATK=1 python3 tools/repack.py` 重装，看 `[ATKDBG] mov= ... have= ing= pre= nxt=` 与 `[ATKSK]`；`have=1` 却无日志 ⇒ 没进 `checkUseBaseAttack`；`mov=true` 反复 ⇒ 移动未收尾。
- **C**：把野外图 `MapConfig.isAuto` 置 1（需覆盖客户端配置包，属本地设计值）⇒ 若立刻出包，说明修法就是「野外图进图即挂机」。
- 另有服务端可做的一条：让客户端**别进**自动寻路（不推会让它自动寻路接主线的那条任务/目标），从而 `isMoving` 稳定为 false，600ms 段的「最近敌人」自动战斗才有机会接管。