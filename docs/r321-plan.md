# r321 实施计划：多人组队与联机副本闭环（路线 A）

> 基线：`HEAD == 0b5dbf5`（r320 封版，**182/182** `ACCEPTANCE_ALL_GREEN`，四样本官服回放全绿，223+228 双开真机补验通过）。
> 拍板：三项决策与三条执行约束已确认（见 §七），本计划按 **Stage 0 → Stage 1 → Stage 2 → Stage 3** 独立验证、独立提交推送。
> 纪律：只改本仓产品代码、探针与文档；日志/临时 `world.json`/截图统一落 `/workspace/.tmp/r321/`。

---

## 一、基线与双开实测缺陷汇总（只读核查，2026-12-02）

| 项 | 结论 |
| --- | --- |
| 仓库基线 | `git status --short` 空，`HEAD == 0b5dbf5`；`acceptance.sh` 已含 **182** 项（`docs/status.md` 与 `docs/HANDOVER-20261202.md` 仍停在 r318/r319，留 Stage 3 一并刷新） |
| 双 MuMu 基线 | `192.168.1.223:5555`（`test1`）与 `192.168.1.228:5555`（`test2`）同为 `720x1280`、`1.0.486` 私服热更（`index.js` md5 `20c193457a92d01c0c8905e60a4d473c`） |
| r320 双开复核 | `m1001`/`m1003` 同图互见与 `S2C_13` 移动同步 PASS；同屏共斗 PASS（双机 logcat 零新增非下载 JS 异常）；并发 `C2S_55` 原子拾取 + `S2C_21` 广播 PASS；`fbp001#g:` 共享 Boss 血条与 `S2C_274` 同步 PASS |
| 野外组队边界 | 核实 `1.0.486` `index.js`、`proto/hot/msgmap.json`、`gamepb.proto`：**官服客户端无野外组队 UI/管理器/协议**（`PlayerMenuManager` 仅余 `JoinTeam/Leader/OutTeam` 空桩）。移出 r321 范围 |

### 1.1 r320 双开真机暴露的 3 处实机缺陷（Stage 0 清零）

1. **双号同图互相锁敌普攻（P0）**：[index.ts:18062](file:///workspace/hardtime/server/src/index.ts#L18062) 在 `S2C_3` 发 `group: 0`（经 `coerce` 转成 `"0"`），而 [playerview.ts:50](file:///workspace/hardtime/server/src/playerview.ts#L50) 在 `S2C_16` 发 `group: ''`。客户端 `MapManager.getPkRelation` 见 `isNotEmpty("0") && "0" != ""` 将其他玩家判成 `PK_RELATION.ENEMY(1)`，导致在 `m1001`/`m1003`/`fbp001` 自动互相攻击。核查官服 `captures/official/` 五份样本：`S2C_16.playerMsg.group` 为 `""`；`check-official-parity.mjs` 不校验 `S2C_3.group`。
2. **世界地图点击「传送」无效（P1）**：`MapWorldDlg` 发 `C2S_210 { currMapId, transferId: targetMapId, bossId: "" }`，[doTransfer](file:///workspace/hardtime/server/src/index.ts#L17652-L17681) 只查 `MapTransferData` `(mapId, id)`，未兼容 `transferId` 直接是目标 `mapId`（需限制仅限 `MapConfig` 中 `special === 2` 的常规公共图）。
3. **公会 Boss 地图右上角倒计时恒显示 `00:00`（P1）**：客户端 `TimerComp.startTimer(t)`（`index.js`）以 **毫秒**（`c.clientTime = Date.now()`）倒计。`FubenView.showGuildBossInfo` 直接传 `Number(t.lefttime)`（`S2C_277`），[guildboss.ts:537](file:///workspace/hardtime/server/src/guildboss.ts#L537) 发秒数 `1800` 导致 1.8 秒归零；同类 `S2C_321`（[index.ts:10450](file:///workspace/hardtime/server/src/index.ts#L10450) 给 `'600'`）与 `S2C_798`（[damijing.ts:377](file:///workspace/hardtime/server/src/damijing.ts#L377) 给 `'600'`）在 `FubenView` / `TeamMapFubenView` 同样直接喂给 `startTimer`。

### 1.2 联机副本闭环架构缺口（Stage 1–2 修复）

1. **准备态 `0/1` 反转与缺失统一切图**：`1.0.486` 客户端 `C2S_705` / `C2S_305` / `C2S_793` / `C2S_348` 均是 `type: 0` 准备、`type: 1` 取消/拒绝；[rooms.ts:355-360](file:///workspace/hardtime/server/src/rooms.ts#L355-L360) `setReadyOf` 与 [check-team-fuben.mjs:219-224](file:///workspace/hardtime/tools/check-team-fuben.mjs#L219-L224) 写成了 `1=准备 / 0=取消`。且 `309`/`709`/`797` 开本推 `*EnterDlg` 后，全员准备（`305`/`705`/`793`/`348`）未触发 `enterMapAt` 将 `roomPeers` 统一切入 `${mapId}#r:${roomId}`；`C2S_209` 还会无条件清掉 `ctx.roomId`。
2. **团本/大秘境场景分层与刷怪断层**：[sceneTierOf](file:///workspace/hardtime/server/src/index.ts#L17478-L17494) 的 `copyLike` 漏了 `fwIsTeamMap`（`T_f*`/`T_syf*` 落进 `public`）；[scenePeersOf](file:///workspace/hardtime/server/src/index.ts#L19172-L19178) 与 [broadcastCopyViewAt](file:///workspace/hardtime/server/src/index.ts#L19205-L19216) 仍调用只认 `/^f\d+/` 的旧 `sceneKeyOf`，导致 `fmj*` 跨房串人、`T_f*` 不推 `S2C_330`；[teamFubenBody](file:///workspace/hardtime/server/src/copyscene.ts#L201-L226) 把队友 `dis` 硬编码成 `2`；[spawnForMap](file:///workspace/hardtime/server/src/index.ts#L17813-L17825) 漏了 `fwIsTeamMap` 且副本 Boss `respawnSec: 30` 会提前复活卡死通关。
3. **通关独立结算与大秘境/团本计数**：[maybeFubenClear](file:///workspace/hardtime/server/src/index.ts#L19461-L19542) 仅结算最后一击 `ctx`，在线队友收不到 `202`/`800`/`799`/`952`，且漏了 `fwIsTeamMap`；`ctx.dmjKills` 为 per-connection，未共享也不推 `S2C_806`。
4. **掉线 / 重连 / 房态回收**：[ws.on('close')](file:///workspace/hardtime/server/src/index.ts#L18997-L19101) 未清理或移交房间；[enterRole](file:///workspace/hardtime/server/src/index.ts#L12570-L12574) 与 [tbReliveExit](file:///workspace/hardtime/server/src/index.ts#L18191) 无条件清空 `ctx.roomId`；无人房间未自动销毁；局中掉线不能阻塞在线队友继续推进与通关结算。

---

## 二、Stage 0：双开真机缺陷清零

- **改动范围**：
  1. `S2C_3.group`（[index.ts:18062](file:///workspace/hardtime/server/src/index.ts#L18062)）：改为 `''` 与 `S2C_16` 对齐，消除公共图与公会 Boss 图误判 `PK_RELATION.ENEMY` 互打。
  2. `doTransfer`（[index.ts:17652-L17681](file:///workspace/hardtime/server/src/index.ts#L17652-L17681)）：`C2S_210` 当 `getTransfer(mapId, transferId)` 未命中时，若 `transferId` 命中 `getMap(transferId)` 且属于常规公共图（`def.special === 2`，排除副本/团本/公会 Boss/竞技场/战场/活动受限图），按 `MapConfig.inPoints`（`def.x, def.y`）执行 `enterMapAt`；若已在目标图出生点则防回环 skip；`C2S_211` 踩点传送与非公共图 `transferId` 保持拒绝/静默 `ack`。
  3. 副本与公会 Boss 倒计时单位统一毫秒：
     - `gbMapState`（[guildboss.ts:519,537](file:///workspace/hardtime/server/src/guildboss.ts#L519)）与 `guildBossMapBody`（[copyscene.ts:344](file:///workspace/hardtime/server/src/copyscene.ts#L344)）`lefttime` 改为毫秒（`leftMs`，未召唤满窗 `GB_MAP_WINDOW_MS = 1800000`）；
     - `C2S_321`（[index.ts:10450](file:///workspace/hardtime/server/src/index.ts#L10450)）与 `dmjBossInfoPayload`（[damijing.ts:377](file:///workspace/hardtime/server/src/damijing.ts#L377)）`leftime` 默认从 `'600'` 改为 `'600000'`（同步核对并更新 [check-copy-scene.mjs:83,290](file:///workspace/hardtime/tools/check-copy-scene.mjs#L83) 与 [check-damijing.mjs](file:///workspace/hardtime/tools/check-damijing.mjs) 相关断言，核实 `check-fubenflow` / `check-tuanben` 无秒数硬编码依赖）。
- **验证门禁**：
  - `node --experimental-strip-types tools/check-guildboss.mjs --unit` & `PORT=9100 PROTO_DIR=hot`
  - `node --experimental-strip-types tools/check-copy-scene.mjs --unit` & e2e
  - `node --experimental-strip-types tools/check-damijing.mjs --unit` & e2e
  - `node --experimental-strip-types tools/check-fubenflow.mjs --unit`
  - `node --experimental-strip-types tools/check-tuanben.mjs --unit`
  - 新增/扩充断言覆盖：`S2C_3.group === ''`、`C2S_210` `m1001->m1003` 成功换图、`C2S_210` 企图直传 `f1001`/`fbp001` 被拒、`277`/`321`/`798` 毫秒倒计时。
  - 跑四样本官服回放 `bash tools/run-official-replay-all.sh` 确认 `S2C_3.group` 零回归。
- **提交**：独立提交 `r321 Stage 0: ...` 并推送。

---

## 三、Stage 1：组队准备 → 统一切图 & 房态生命周期

- **改动范围**：
  1. **修正 `setReadyOf` 契约**（[rooms.ts:355-360](file:///workspace/hardtime/server/src/rooms.ts#L355-L360)）：`type === 0` 置为准备、`type === 1` 取消准备、`type === undefined` 取反；`C2S_305` / `C2S_793` / `C2S_348` 统一走同一 `setReadyOf` 契约（消除 [index.ts:4074-4076](file:///workspace/hardtime/server/src/index.ts#L4074-L4076) 与 [index.ts:2836](file:///workspace/hardtime/server/src/index.ts#L2836) / [4208](file:///workspace/hardtime/server/src/index.ts#L4208) 的语义分叉）。同步更新 [check-team-fuben.mjs](file:///workspace/hardtime/tools/check-team-fuben.mjs) 中 `705`/`setReadyOf` 的断言（与 `1.0.486` 客户端对齐）。
  2. **开本倒计时 + 全员就绪统一切图**：
     - `309` / `709` / `797` 开本时清空 `room.ready = []`、`room.startedAt = Date.now()`、`room.join = 1` 并广播房间状态；
     - 在 `305` / `705` / `793` / `348` 处理准备后，若 `room.startedAt > 0 && !room.launchedAt`（新增防重入字段，或退出回大厅重置），且房间内所有**当前在线人类成员**均在 `room.ready` 中，统一对所有在房间连接执行 `enterMapAt(c, room.mapId, def.x, def.y, 0)`（保留 `c.roomId = room.roomId`；`C2S_209` 仅在单人裸进时清空 `ctx.roomId`）；
     - 兼容单人建房直接点「开始」（1 人在房直接置 `startedAt` 后客户端发 `type:0` 即进本；或允许已在线单人同步进本）。
  3. **场景分层与视野全覆盖**：
     - [sceneTierOf](file:///workspace/hardtime/server/src/index.ts#L17478-L17494) 的 `copyLike` 纳入 `fwIsTeamMap(mid)`（`T_f*` / `T_syf*`）；
     - [scenePeersOf](file:///workspace/hardtime/server/src/index.ts#L19172-L19178) 与 [broadcastCopyViewAt](file:///workspace/hardtime/server/src/index.ts#L19205-L19216) 统一改用 `sceneTierOf` / `ctx.scene`（修复 `fmj*` 跨房串人、`T_f*` 不推 `S2C_330`）；
     - [teamFubenBody](file:///workspace/hardtime/server/src/copyscene.ts#L201-L226) 的 `dis` 按 `COPY_VIEW_RANGE` 真实距离计算。
  4. **掉线 / 重连 / 房态回收（防卡死约束）**：
     - 合并/补齐 `ws.on('close')` 房间清理：
       - 若在大厅（`!room.startedAt`）掉线：移除离线成员、移交房主（若房主掉线且仍有其他成员）或解散空房，并 `broadcastRoom` 通知剩余成员；若正处于开本准备窗口（`room.startedAt > 0 && !room.launchedAt`），剔除离线成员后立即复检剩余在线成员是否全员就绪，**避免等掉线者准备而卡死**；
       - 若已进本（`room.launchedAt > 0`）掉线：标记成员离线（从 `room.ready` 与当前就绪阻塞移除，保留重连恢复或成员列表展示），**在线队友正常继续战斗与结算**；重连 `C2S_38` 时若玩家处于活跃已开本房间（且房间场景仍存在或可恢复），恢复 `ctx.roomId`；
     - 全部成员退出场景/离房后自动清理空房 `removeRoom(room.roomId)`。
- **验证门禁**：
  - `check-team-fuben --unit` & e2e、`check-room-sync --unit` & e2e、`check-fuben-room --unit` & e2e、`check-scene-instance`、`check-copy-scene`；
  - 新增 `tools/check-coop-room.mjs`（`--unit` + 双 WS E2E）：覆盖 `f1001`/`fmj1001`/`T_f1001` 建房→入房→`309`/`709`/`797` 开本→`type=0` 准备→双端同收 `S2C_201` 落入 `${mapId}#r:${roomId}` 互见（`320`/`789`/`330`）；大厅掉线移交/防卡死、局中重连恢复与空房销毁。
- **提交**：独立提交 `r321 Stage 1: ...` 并推送。

---

## 四、Stage 2：副本共斗、Boss 推进与全员独立结算

- **改动范围**：
  1. **团本刷怪与 Boss 不提前重生**：
     - [spawnForMap](file:///workspace/hardtime/server/src/index.ts#L17813-L17825) 纳入 `fwIsTeamMap(mapId)`（按 `FubenConfig.boss` / `SPAWNS` 刷怪）；
     - 副本类图（`isCopyMap` / `isActFuBen` / `fwIsTeamMap`）Boss `respawnSec` 设为 `0`（防止多 Boss 副本超过 30s 后 1 号 Boss 复活导致 `maybeFubenClear` 永远不触发）。
  2. **团本视野与大秘境场景击杀计数**：
     - 副本进图/离图/玩家死亡时同步推送 `S2C_330`（`fwIsTeamMap`）；
     - 大秘境 `dmjKills` 从 `ctx.dmjKills` 上提到场景级（`sc.dmjKills`），任一队友击杀小怪/Boss 均向 `sc.peers` 全员推送 `S2C_806`。
  3. **全员独立结算（幂等防重 + 掉线容错）**：
     - 重构 `maybeFubenClear(ctx)`：触发时遍历当前 `sc.peers` 内**所有在线队友**，对 `!sc.clearedBy.has(playerId)` 的成员逐一独立发放经验、金币、掉落道具、`fubenClears` 计数、任务刷新、`202` / `213` / `952` / `800` / `799` / `806`（`bigMj`）以及 `fwIsTeamMap` 团本结算（`202` / `1511` / `728` / `318` 等）；
     - 严格通过 `sc.clearedBy` 保证同一角色在同一副本实例内**至多结算一次**（退出重进同一房间或重连不可重复领取）；
     - `C2S_214` 退出团本不再无条件白领通关奖（需 `sc?.clearedBy.has(p.id)` 或已完成通关）；
     - 局中有队友掉线时，剩余在线队友击杀剩余怪物即可正常触发 `maybeFubenClear` 完成结算，不被掉线者阻塞；若掉线者在同实例未销毁前重连且场景已通关（或先离场后重开），状态干净可继续。
- **验证门禁**：
  - 新增 `tools/check-coop-fuben.mjs`（`--unit` + 双 WS E2E）：覆盖 `f1001`、`fmj1001`、`T_f1001` 三线：
    - 双 WS 同房进图→共斗击杀 Boss（含 `TIME_SCALE` 超过 30s 验证 Boss 不重生）→ **A 与 B 均各自收到唯一一次**结算帧与奖励入包；
    - 退出重进同房间不重复结算；B 局中掉线不卡死 A 推进与结算；全员退房后房间销毁、可重新建房开本。
  - 复跑 `check-damijing`、`check-tuanben`、`check-fubenflow`、`check-coop-combat`、`check-coop-drop`。
- **提交**：独立提交 `r321 Stage 2: ...` 并推送。

---

## 五、Stage 3：全量门禁、四样本与双开真机闭环验收

- 挂入 `tools/acceptance.sh`：`coop_room`、`coop_room_unit`、`coop_fuben`、`coop_fuben_unit`。
- 全量执行：
  - `bash tools/acceptance.sh`（预期 186/186 全绿）
  - `bash tools/run-official-replay-all.sh`（四样本全绿）
- 双 MuMu 真机闭环验收（隔离服 `PORT=9100 PROTO_DIR=hot`，临时 `WORLD_FILE=/workspace/.tmp/r321/world.json`）：
  1. Stage 0 复核：`m1003`/`fbp001` 双号不再互打、世界地图「传送」换图生效、`fbp001` 倒计时正常递减；
  2. 组队副本真机闭环（`f1001` / `fmj1001`，并视 `test2` 临时存档门槛补充 `T_f1001`）：建房→加房→开本→双端准备→同步切图互见→共斗击杀 Boss→双端同时弹结算奖→`214` 退回主城；双机 `logcat` 零新增 JS 异常；
  3. 停止临时服务与双机 `logcat` 进程，清理 `/workspace/.tmp/r321` 外无残留。
- 刷新 [docs/status.md](file:///workspace/hardtime/docs/status.md) 与最新交接文档（`docs/HANDOVER-20261202.md` 或新交接节）至最终全绿门禁数。
- **提交**：独立提交 `r321 Stage 3: ...` 并推送。

## 五·补、Stage 3 实测记录（2026-12-02 封版）

| 门禁 | 实测 | 证据 |
| --- | --- | --- |
| 全量验收 | **186/186 `ACCEPTANCE_ALL_GREEN`**（HOT 9100 + OLD 19100 全新起服，含新增 4 项 coop 门禁） | `/workspace/.tmp/r321/acc-stage2b.out`、`acc-stage2/logs/` |
| 覆盖率 | `c2s=1002/1007`、`s2c=822/846`、`handlers=1065 sends=1201`，`COVERAGE_GATE_GREEN` | `node tools/check-coverage-hot.mjs` |
| 协议兼容 | `blocked_signals=0`、`PROTO_COMPAT_FULL_OK`（Stage 2 曾因 C2S_305 读旧键 `d.str/d.it` 触发 READ_KEY_MISSING_HOT=1，已改为只读 HOT JoinRoom 的 `roomId/type`，见提交 `1c1122b`） | `node tools/check-proto-compat-full.mjs` |
| 四样本回放 | `OFFICIAL_REPLAY_ALL_GREEN pass=4 fail=0`（s1 75s / 1948 75s / relogin 86s / 1902 110s） | `/workspace/.tmp/r321/replay-all.out` |
| 双 WS 副本闭环 | `check-coop-fuben` e2e 13/13 + unit 10/10；`check-coop-room` e2e 8/8 + unit 14/14 | 工具输出及 `acc-stage2b.out` |
| 双 MuMu 真机 | `192.168.1.223` / `192.168.1.228` 同服 `9100` 登录 test1/test2 → 剧情跳过 → `m1001` 同图**互见**（双方屏幕各显示对方角色与血条）；自动战斗帧在服务端 `S2C_111` `uuid=0` 广播，双端 logcat 各 827 行、**JS 异常 0** | `/workspace/.tmp/r321/rd/mutual-223.png`、`mutual-228.png`、`logcat-223.txt`、`logcat-228.txt` |

**真机诚实边界**：`m1001` 双端互见与帧广播已验证；团本「创建队伍」按钮在真机 `test1`（装等 3980 < 门槛 18000/30000）不触发 C2S_702，属客户端装等门槛，链路本体由双 WS 探针在 `f1001`/`fmj1001`/`T_f1001` 三图完整覆盖（含全员准备、统一切图、击杀→双端 202/318/728/799/800、退图幂等、掉线不阻塞）。FB 倒计时真机复核被装等门槛挡住，在 `check-guildboss` e2e 34/34 与 `check-huanjing` 15/15 中已覆盖毫秒口径。

**提交**：`2fcbce0`（Stage 0）、`aee0462`（Stage 1）、`f51ad29`（Stage 2）、`1c1122b`（Stage 2 proto 修复）；Stage 3 文档与门禁登记随本文件同提交推送。

---

## 六、`inferred` 口径说明（仓内无官服对应抓包）

| 项 | 实现口径 | 依据 |
| --- | --- | --- |
| `S2C_3.group` | `''`（与 `S2C_16` 一致） | `MapManager.getPkRelation` 空串走 `NEUTRAL`；切磋/战场再按阵营发 `group` |
| `C2S_210` 世界地图传送 | 仅限 `MapConfig.special === 2` 常规公共图，按 `inPoints` 落点 | `MapWorldDlg.sendMapFly` 传目标 `mapId`；防止越权直传受限副本/Boss 图 |
| 副本 Boss 重生与波次 | `respawnSec: 0`；`T_f*` 按 `FubenConfig.boss` 一次全刷 | 仓内无官方分波触发点表，防多 Boss 图 30s 复活卡死通关 |
| `*EnterDlg` 20s 准备窗口 | 全员在线就绪触发切图 + 掉线立即移除防阻塞 | 避免强踢加载慢真机，超时由客户端弹窗返回房间 |

---

## 七、已拍板决策与执行约束（2026-12-02）

1. **决策 1**：`S2C_3.group` 改为 `''` 与 `S2C_16` 对齐，消除公共图与公会 Boss 图误锁敌互打；
2. **决策 2**：`setReadyOf` 以 `1.0.486` 真客户端为准修正为 `type=0` 准备、`type=1` 取消，同步更新 `check-team-fuben.mjs` 反向断言；
3. **决策 3**：野外组队移出 r321 范围；双 WS 覆盖 `f1001`/`fmj1001`/`T_f1001`，双 MuMu 主测 `f1001`（或 `fmj1001`）并视临时存档门槛顺带过 `T_f1001`；
4. **约束补充**：`C2S_210` 直传校验公共图白名单；`321`/`798` 改毫秒前先核对现有单测断言并同步更新；`maybeFubenClear` 对 `sc.peers` 全体在线队友严格幂等独立结算，大厅/局中掉线绝不阻塞在线队友推进与结算。
