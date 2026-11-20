# 战斗回放族（1113 / 1908）产品决策建议（第 214 轮）

> 归类：**条件在仓库内、后续可做（deferred-internal）**。本文只做产品决策分析，不改产品代码；结论是「要接这两号，必须先有战斗内核」，而战斗内核是独立里程碑，需用户拍板是否投入。

## 一、协议形态（事实）

- `CombatLog` 有 **18 个字段**（`proto/hot/gamepb.proto:2751-2770`）：`timestamp` / `move:MoveReq` / `skill:ReleaseSkillResp` / `buff:BuffResp` / `trap:AroundTrap` / `removeObj:IdsMsg` / `player:AroundPlayer` / `type` / `mp` / `lianji` / `hp` / `currX` / `currY` / `state:IntStrMsg` / `follower:AroundMonster` / `soulFragment` / `druidShape` / `soulFragmentSS`。
- 容器：`CombatLogPlayer { string playerId = 1; repeated CombatLog list = 2; }`（`:2772-2775`）、`CombatLogList { repeated CombatLogPlayer list = 1; }`（`:2777-2779`）、`GuildCombatLogList { repeated GuildCombatLogInfo logInfo = 1; }` 且 `GuildCombatLogInfo { int32 teamId; CombatLogList combatLogList; }`（`:2178-2185`）。
- 这不是「战报摘要」，而是**逐帧操作带**：一条 `CombatLog` 就是客户端回放器的一帧（谁在哪个坐标、放了什么技能、身上什么 Buff、HP/MP 多少、连击几段）。
- `proto/hot/msgmap.json` 里与回放相关的 5 个号，方向全部是「客户端要日志」：`637→CombatLogList`、`967→CombatLogList`、`1113→GuildCombatLogList`、`1908→CombatLogList`、`2006→MineWarCombatLog`。**协议表里没有任何「上传战斗日志」的号。**

## 二、客户端怎么用（事实）

- `client-hot/GuildManager.ts`：`dealMsg_1113(t,e){0==t&&(E.guildPKComList=e.logInfo, D.getInstance().initCombatLit(e.logInfo[0].combatLogList))}` —— 收到 1113 直接拿第一场的 `combatLogList` 开始播。
- `client-hot/NetClient.ts`：`netFun[S2C_1908]=function(n,t){0==n&&P.getInstance().initCombatLit(t)}` —— 1908 同样进回放器。
- `client-hot/ArenaPkManager.ts`：`set CombatList(e){this.combatList=e}`、`initCombatLit(e){this.CombatList=e.list}`、`onFrame` 里每 3 帧按 zIndex 排序、每 20 帧做一次清理 —— **是一个真正的逐帧播放器**，`CombatList` 为空就直接关界面。
- `client-hot/GuildBattleView.ts`：逐场播放 `guildPKComList`，播完一场 `shift()` 播下一场，全部播完后 `onReqResultInfo()` 发 `C2S_1110{str:logId}` + `C2S_1108` 拉结果；还有 `skipCombat()`（用 `guildCombatTime` 快进）。
- 客户端**没有上传点**：全 `client-hot` 里 `C2S_1113`/`C2S_637`/`C2S_967`/`C2S_1908` 只出现在 `MessageProto.ts` 的枚举表里（`sendMsg` 发送点为 0）；只有 `C2S_2006` 有真实发送点（`HexRiZhiXiangQingDlg` 发 `{str:id}` 请求某个 id 的回放）。

## 三、服务端现状（事实）

- `server/src/index.ts:11114`（637）：`ctx.send(637, { list: [ { playerId, list: [] } ] })` —— 外层非空、内层空，客户端 `initCombatLit` 拿到空 `list` 后只能关界面。
- `server/src/actpush.ts:466-493`（1908）：`apCombatLogListPush()` 只做「形状 + 唯一性」校验，函数头明确写「本仓库没有战斗回放存储，推空记录只会把客户端已有 combatList 覆盖成空，收益 0、风险非 0」，**故意不接线**。
- `server/src/index.ts:11130`（竞技场 638）：`const r = resolveDuel(p, defenderRec, isHot())` —— **按属性/战力直接算胜负**，不产生任何逐帧事件。全仓没有 tick、没有回合循环、没有伤害逐段结算。
- 结论：缺的不是「存储」，是**生成帧序列的战斗内核**。存储只是最后一步。

## 四、三条路线与淘汰理由

### R1 合成假帧（服务端按战力编一段 hp/技能序列）→ **淘汰**
- 客户端会真的播起来，但播的是编造的战斗过程。
- 违反用户口径③「不为覆盖率编造数据/假状态」，也违反项目一贯的「推空优于推假」。

### R2 客户端上传回放（新增私有 C2S）→ **淘汰（除非明确授权改客户端）**
- 省算力：客户端本来就在跑真实战斗，录像最真。
- 但官方客户端**没有上传逻辑**（见第二节：4 个回放号在客户端里全是收，没有发），要它上传就得改 `client-hot` 并重新打包/热更；同时新增的私有 C2S 号不在官方协议表里，属于「协议不可下发」边界，须先得到用户授权。
- 结论：路线本身可行，但成本落在客户端侧，且破坏「官方客户端零改动」这条基线。

### R3 服务端战斗内核（tick 级模拟产出真实 CombatLog）→ **唯一零客户端改动路线**
- 输入：玩家属性（`charstate.ts` 已有）、技能表、Buff 表、怪物表；输出：每帧的 `move/skill/buff/hp/mp/currX/currY`。
- 收益不止回放：PVE 结算、竞技场、公会 PK、跨服对战、世界 Boss 都能复用同一个内核 —— 这是「完整复现」目标里绕不开的核心系统。
- 成本：按里程碑拆至少 3 段 —— ①属性与伤害公式（命中/暴击/减免）②技能与 Buff 时序（施法、冷却、增益叠加）③帧序列输出与存储（每场限长 + 最近 N 场索引）。

## 五、建议

1. **建议把 1113/1908 保持 `deferred-internal`**，但把 ROADMAP 的阻塞原因从「缺存储」改写为「缺战斗内核」——存储是低成本部分，内核才是瓶颈。
2. **建议单独立项「战斗内核 v0」**，最小验收：单场景、单目标、5 个技能，能产出可被 `ArenaPkManager` 播放的 `CombatLogList`（hp 单调、技能 id 合法、坐标在场景内），并让 637 返回真实回放。
3. **不建议**在战斗内核之前单独接 1113/1908：没有帧源时任何下发都是空帧或假帧。

## 六、需要用户拍板的三件事

- **D1 是否投入战斗内核**：投 → 单独立项（3 个里程碑，跨多轮）；不投 → 1113/1908 应从 `deferred-internal` 改判 `out-of-scope`（写明「不起战斗内核就不做回放」）。
- **D2 回放保真度**：完整帧序列（内存/带宽大、最像官方）还是事件摘要（hp/技能/暴击，体积小、够看点）—— 建议摘要优先，客户端播放器只要 `list` 非空就能播。
- **D3 存储位置与上限**：世界存档内嵌（`world.json`，简单、随存档备份）还是独立文件（大、需清理）—— 建议世界存档 + 每玩家最近 50 场、每场最多 600 帧。

## 七、如果 D1 选择「不投入」

- `tools/roadmap.mjs` 里把 `combat-replay` 的 `status` 改成 `out-of-scope`，`basis` 写明「回放依赖战斗内核，用户决定不投入」。
- 覆盖率上这两个号永久计为缺口（S2C gap 仍含 1113/1908），不做任何伪造下发。

## 八、验收门槛（若立项）

- 轻量门禁：`roadmap --check` / `check-coverage-hot` / `check-proto-compat-full` + 战斗内核单测（同种子同结果、hp 不回升、技能 id 合法、帧数上限）。
- 完整八步：隔离服 HOT 表 e2e 播放（`ArenaPkManager` 不崩、播放完触发 `onReqResultInfo`）+ 真机验收（用户授权后）。
- 反例保护：`CombatList` 为空时必须**不发** 637/1908 帧（保持当前「不覆盖」策略），而不是发空列表。
