# r320 实施计划：多人核心底座（场景级实体表 + 同屏共斗 + 共享掉落 + 公会 Boss 联机共享）

> 基线：`HEAD == 93761e8`（r319 Phase 1 封版，**178/178** `ACCEPTANCE_ALL_GREEN`，MuMu 单开六项真机验收通过）。
> 拍板：四项决策已确认（见 §7），本计划按 **Stage 1 → Stage 2 → Stage 3** 独立验证、独立提交。
> 纪律：只改本仓产品代码与探针；日志/中间产物落 `/workspace/.tmp/r320/`。

---

## 一、基线核对（只读，2026-12-02）

| 项 | 结论 |
| --- | --- |
| 工作区 | `git status --short` 空 |
| HEAD | `93761e8`（`r319: 补齐 MuMu 六项真机验收、178/178 门禁与交接文档封版`） |
| 远端 | 与 `origin/master` 同步（`0 0`） |
| 残留进程 | 无 `server/src/index.ts` 进程 |
| 文档对齐 | `docs/HANDOVER-20261202.md` + `docs/r319-plan.md` 与工作区一致 |
| 唯一未闭环阻塞 | `ctx.monsters` / `ctx.drops` 仍是 **per-connection**（每连接一份），多人同屏看不到彼此的战斗与掉落 |

---

## 二、现网耦合点（只读实测，逐条可反查）

### 2.1 `Ctx.monsters`（per-connection `Map<string, MonsterState>`）

声明 [index.ts:726](file:///workspace/hardtime/server/src/index.ts#L726) / 初始化 [index.ts:18584](file:///workspace/hardtime/server/src/index.ts#L18584)，读写点 14 处：

- 协议查询/战斗：`C2S_319` 寻路 [index.ts:3883](file:///workspace/hardtime/server/src/index.ts#L3883)、[index.ts:3892](file:///workspace/hardtime/server/src/index.ts#L3892)；`C2S_798` 大秘境 Boss [index.ts:4219](file:///workspace/hardtime/server/src/index.ts#L4219)；`C2S_321` 副本 Boss [index.ts:10435](file:///workspace/hardtime/server/src/index.ts#L10435)；`C2S_111` 结算 [index.ts:14527](file:///workspace/hardtime/server/src/index.ts#L14527)、[index.ts:14631](file:///workspace/hardtime/server/src/index.ts#L14631)、[index.ts:14636](file:///workspace/hardtime/server/src/index.ts#L14636)。
- AI / 刷怪 / 重生 / 结算：`startMonsterAI` [index.ts:16360-16369](file:///workspace/hardtime/server/src/index.ts#L16360-L16369)、`aiStep` [index.ts:16501](file:///workspace/hardtime/server/src/index.ts#L16501)、[index.ts:16762](file:///workspace/hardtime/server/src/index.ts#L16762)、[index.ts:16773](file:///workspace/hardtime/server/src/index.ts#L16773)；`onMonsterDead` + 重生 [index.ts:16784](file:///workspace/hardtime/server/src/index.ts#L16784)、[index.ts:16942-16998](file:///workspace/hardtime/server/src/index.ts#L16942-L16998)；`aoiTopUp` [index.ts:17124](file:///workspace/hardtime/server/src/index.ts#L17124)、[index.ts:17160](file:///workspace/hardtime/server/src/index.ts#L17160)；`enterMapAt` 清表 [index.ts:17304](file:///workspace/hardtime/server/src/index.ts#L17304)；`gateSummon` [index.ts:17397](file:///workspace/hardtime/server/src/index.ts#L17397)、[index.ts:17412](file:///workspace/hardtime/server/src/index.ts#L17412)；`spawnForMap` [index.ts:17420](file:///workspace/hardtime/server/src/index.ts#L17420)、[index.ts:17527](file:///workspace/hardtime/server/src/index.ts#L17527)；`revivePlayer` 清仇恨 [index.ts:17793](file:///workspace/hardtime/server/src/index.ts#L17793)；`copyViewOptsOf` [index.ts:18809](file:///workspace/hardtime/server/src/index.ts#L18809)；`plotScriptStep` [index.ts:18996](file:///workspace/hardtime/server/src/index.ts#L18996)；`maybeFubenClear` [index.ts:19094](file:///workspace/hardtime/server/src/index.ts#L19094)。

### 2.2 单连接假设（三条硬耦合）

1. **仇恨隐式绑定连接**：[index.ts:806-830](file:///workspace/hardtime/server/src/index.ts#L806-L830) 的 `MonsterState` **没有 `hateTargetId`**，只有 `hateUntil`；`aiStep` 里怪永远追「持有该 `ctx` 的那个玩家」。
2. **玩家 Tick 与怪物 Tick 混在一个定时器**：`startMonsterAI(ctx)` 的 `ctx.aiTimer` 里既跑回蓝/自动进食/脱战回血/任务复核/剧情时间轴/属性指纹/红点，也跑全图怪物 AI。
3. **未登记的裸 `setTimeout`**：`enterMapAt` [index.ts:17349](file:///workspace/hardtime/server/src/index.ts#L17349)、`enterRole` [index.ts:18442-18443](file:///workspace/hardtime/server/src/index.ts#L18442-L18443)、`onMonsterDead` 重生 [index.ts:16942](file:///workspace/hardtime/server/src/index.ts#L16942)、死亡兜底复活 [index.ts:16659](file:///workspace/hardtime/server/src/index.ts#L16659) —— 断线/切图无法统一取消。

### 2.3 `sceneKeyOf` 的三处隔离漏洞（[multiplayer.ts:33-37](file:///workspace/hardtime/server/src/multiplayer.ts#L33-L37)）

现规则：`r && /^f[0-9]+/.test(m) ? m + '#' + r : m`。

| 场景 | 现 `sceneKey` | 后果 |
| --- | --- | --- |
| 帮派 Boss `fbp001..005` | 裸 `mapId` | `C2S_209` 会清空 `ctx.roomId`（[index.ts:13257](file:///workspace/hardtime/server/src/index.ts#L13257)），公会 A/B 在 `byMap` 里互见；而 Boss 实体在各自 `ctx.monsters` 里又是「各打各的」 |
| 公会龙 `fns003/004`、终极 `fbp006` | 裸 `mapId` | 同上，跨公会互见 |
| 大秘境 `fmj1001..1025` | 裸 `mapId` | `fmj` 不匹配 `/^f[0-9]+/`，组队大秘境不按 `roomId` 隔离 |
| 单人副本 `f1001` / 剧情 `jq1001` / 魔塔 `fzmtzs_*` | 裸 `mapId` | 两个单开玩家在同一张单人副本里互相可见（`S2C_16` / `S2C_320`），抢怪、串剧情 |

### 2.4 `Ctx.drops`（per-connection，无 TTL）

声明 [index.ts:737](file:///workspace/hardtime/server/src/index.ts#L737) / 初始化 [index.ts:18585](file:///workspace/hardtime/server/src/index.ts#L18585)；`C2S_55` 拾取 [index.ts:12973-12975](file:///workspace/hardtime/server/src/index.ts#L12973-L12975)、GM `addDrop` [index.ts:14989](file:///workspace/hardtime/server/src/index.ts#L14989)、`onMonsterDead` 掷落 [index.ts:16902](file:///workspace/hardtime/server/src/index.ts#L16902)、[index.ts:16911](file:///workspace/hardtime/server/src/index.ts#L16911)。**没有过期清理**，长挂机会内存泄漏。

### 2.5 `client-hot` 协议实证（勘误 + 约束）

- **`S2C_46` 不是战斗伤害帧**：`NetClient.ts` 里 `netFun[S2C_46]` 调 `MapManager.addEyePets`（召唤物/跟随宠 `AroundMonster`），与战斗无关。
- 战斗动作/伤害走 **`S2C_111`**（`SkillNetworkManager.useSkillResp`）；HP/倒地走 **`S2C_11`/`S2C_24`**（`PlayerAttrChangeManager.setPlayerAttr`）；复活走 **`S2C_22`**（`MapManager.thingReliveResp`）；地面实体移除**只认 `S2C_21`**（`MapManager.removeThings`）。
- `S2C_111` **绝不能给施法者发两帧**：`doRequestSkill` 不在本地预播动作，单帧即驱动自己 + 旁观者；重复帧会重播 VFX/CD/音效，普攻还会重播动作。
- `S2C_111` 保持 `source=0`（`source=2|3` 且 `skillId` 未知时客户端 `.subSkillType` 空指针），`cMagicAttr` 不得为空数组。
- `S2C_953`/`1501`/`1791` **严禁扇出**：三者都无条件把收到者的 `GlobalData.player.net_dead` 置 `true` 并弹复活框。
- `S2C_18`（`FellItemMsg`）虽有 `owner`/`canPickup`/`protectedTime` 字段，但 `MapManager.addDropItem` **不把它们写进 `NetData`**；`ThingItem` 落地 2s 后无条件飞包并发 `C2S_55`；`S2C_55` 只把未拾取 id 放回队列，**不会**主动重发。⇒ 归属保护在客户端无落点（见 §7 决策 3）。

---

## 三、Stage 1：场景级实体表 + 同屏共斗 + 公会 Boss 联机共享

### 3.1 新增 `server/src/scene.ts`（纯状态，**不发包**）

> 硬约束：`tools/coverage-hot.mjs` 只认 [index.ts](file:///workspace/hardtime/server/src/index.ts) 里的字面量 `ctx.send(<id>)` / `<recv>.send(<id>`。所以 `scene.ts` 只做「状态 + 收件人选择」，**所有帧的构造与下发留在 index.ts 并写字面量协议号**（沿用 [multiplayer.ts](file:///workspace/hardtime/server/src/multiplayer.ts) 的 `mpSetEmit` 模式）。

- 迁入 `MonsterState`（原 [index.ts:806](file:///workspace/hardtime/server/src/index.ts#L806)），新增 `attackers: Set<string>`（受击记入，重生清空）与 `hateTargetId?: string`。
- 新增 `SceneDrop`：`{ tId, count, x, y, itemLv?, random?, ownerId?, protectUntil?, expireAt }`（`ownerId`/`protectUntil` 默认关闭，见决策 3）。
- 新增 `SceneInstance`：`{ key, mapId, tier, monsters, drops, peers, aiTimer, timers, spawned, fubenCleared, dmjKills, fubenEnterAt, dmjCeng, createdAt }`。
- 注册表 `scenes: Map<string, SceneInstance>` + `sceneEnsure/sceneGet/sceneDrop/sceneKeys/sceneCount/sceneReset`、`sceneAddTimer/sceneClearTimers`、`sceneExpireDrops(scene, now)`。
- `SCENE_DROP_TTL_MS`（默认 `120000`，`SCENE_DROP_TTL_MS` 可覆盖）。

### 3.2 场景键分层（`sceneKeyFor`，实现在 index.ts，注入 multiplayer.ts）

| 层级 `tier` | 地图 | `sceneKey` | 生命周期 |
| --- | --- | --- | --- |
| `public` | 主城/野外（`m1001`…，非副本/活动/剧情/魔塔/公会图） | `mapId` | 进程内共享；首个 peer 刷怪；`peers.size === 0` **立即**停 `aiTimer` + 销毁实例（决策 1） |
| `guild` | `gbRowOfMap(mapId)`（`fbp001..005`）与 `glSceneOfMap(mapId)`（`fns003/004`、`fbp006`） | `${mapId}#g:${guildId}`（无公会退 `#p:${playerId}`） | 同公会共享 Boss 实体/血量/仇恨；真源仍是 `guild.boss[row.id]`；无人即销毁（血量在存档，重进续接） |
| `room` | `roomId` 非空且 `isCopyMap || isActFuBen || isMoTaMap` | `${mapId}#r:${roomId}` | 补齐 `fmj*`、`S_f1019..21`；`fubenCleared`/`dmjKills` 升格场景级 |
| `solo` | 无 `roomId` 的 `isCopyMap`/`isActFuBen`/`PLOT_MAP`/`isMoTaMap` | `${mapId}#p:${playerId}` | 彻底隔绝单人副本互见；离图/断线立即销毁 |

实现方式：`multiplayer.ts` 新增 `mpSetKeyResolver(fn)`（默认仍是原 `sceneKeyOf`，`--unit` 单测零影响），index.ts 模块加载时注入 `sceneKeyFor`。

### 3.3 Tick 拆分

- `ctx.playerTimer`（原 `ctx.aiTimer` 改名）：只跑玩家自身（任务复核 / 回蓝 / 自动进食 / 脱战回血 / 剧情时间轴 / 红点 / 战斗属性指纹 / `aoiTopUp(ctx)` / 官方图 `S2C_17` 增量视野）。
- `scene.aiTimer`：`sceneStep(scene)` 只跑怪物 AI（巡逻 / 索敌 / 追击 / 出招），并按 `scene.timers` 收编延迟刷怪与重生。
- 目标选择：`hateTargetId` 命中本场景存活 peer 则追它；否则取最近的在索敌半径内的 peer；都不满足则巡逻。
- `AGGRO_MAX_HOSTILE` 改为**按目标玩家**计数（单连接等价）。
- 巡逻/追击的 `S2C_13`、出招的 `S2C_111` 从「只发 ctx」改为「发本场景视野内 peer」（单连接时集合恰为 `{ctx}`，帧序与字节不变）。

### 3.4 连接生命周期与引用计数

- `joinScene(ctx)`：先 `leaveScene(ctx)` → `sceneEnsure` → `peers.add` → 场景无人时置 `spawned=false`；新场景立即 `startSceneTick`。
- `leaveScene(ctx)`：`peers.delete` → 清掉指向该玩家的 `hateTargetId` → 取消该连接排定的定时器 → `peers.size === 0` 时 `clearInterval(scene.aiTimer)`、清 `scene.timers`、从注册表删除。
- `onClose` / `kickSameRole` 走同一 `leaveScene`。
- 后进已激活场景：`spawnForMap` 走「已刷怪」分支，按官方图 `ctx.announced` 去重补发 `S2C_17`，并补发未拾取的 `S2C_18`。

### 3.5 状态扇出清单（逐条对齐 `client-hot`）

| 事件 | 帧 | 收件人 | 备注 |
| --- | --- | --- | --- |
| 玩家放技能/打怪 | `S2C_111` | 施法者（带 uuid）+ 同场景视野内 peer（uuid=0） | 施法者只收一帧 |
| 怪物攻击玩家 | `S2C_111` | 目标玩家 + 同场景视野内 peer | `startSing=-1`、`dir` 按目标方向 |
| 怪物移动 | `S2C_13` | 同场景视野内 peer | 多点路径，`points.length >= 2` |
| 怪物重生 | `S2C_19` + `S2C_22`（`homeKey`）/ `S2C_17` | 同场景 peer | 官方实例图按官服双帧序 |
| 玩家掉血/倒地 | `S2C_11` | 自己 + 同场景 peer | 旁观者刷头顶血条 |
| 玩家死亡弹窗 | `S2C_953`/`1501`/`1791`、`S2C_123` | **仅自己** | 严禁扇出 |
| 玩家复活 | `S2C_22`（自己带 uuid）+ `S2C_11(dead=0)` | 自己 + 同场景 peer | 旁观者清 `ReliveWaitEff` |
| 公会 Boss 进度 | `S2C_274` | 同公会在线成员 | 跨档/击杀时推 |
| 地面掉落 | `S2C_18` | 同场景 peer | 后进场补发 |
| 掉落消失 | `S2C_21` | 同场景 peer（含拾取者，保持原四连帧序 `21→10→15/33→55`） | 唯一能移除地面实体的帧 |

### 3.6 公会 Boss 共享与两处修复

- `fbp001#g:${guildId}` 内只有一只 `MonsterState`；`C2S_111` 命中时 `gbAddDamage` 原子累加 `dmg`/`weekDmg` 并回写共享 `m.hp = max(0, hp - dmg)`，仅 `hr.killed` 那一刀触发 `onMonsterDead`。
- `S2C_274` 在 `hr.unlocked > prevUnlocked || hr.killed` 时向**同公会在线成员**广播（原来只推击杀者自己）。
- **修复 1（跨公会串扰）**：[copyscene.ts:266-283](file:///workspace/hardtime/server/src/copyscene.ts#L266-L283) 的 `eventDeadlines` 用全局 `'gboss:' + row.id`，公会 A 的场次窗口被公会 B 复用。改为 `guildboss.ts` 内按 `guildId:rowId` 记账（`gbMapState(p, now)`），`277` 改读真实 slot。
- **修复 2（`C2S_277` 读假数据）**：[index.ts:4152-4157](file:///workspace/hardtime/server/src/index.ts#L4152-L4157) 现用 `guildBossMapBody(lv)` 返回**满血 + 满宝箱 + 按等级推算的倒计时**。改为 `gbMapState(p)`：`currHp = hp - slot.dmg`、`surplusBoxNum = maxChest - slot.box`、`lefttime` 取本公会该 Boss 的场次窗口。`guildBossMapBody` 保留（`check-copy-scene --unit` 仍在用），标注为兜底。

### 3.7 Stage 1 验收

1. 受影响探针：`check-scene-instance`、`check-copy-scene`、`check-fuben-room`、`check-team-fuben`、`check-room-sync`、`check-guildboss`、`check-guild-long`、`check-guildult`、`check-guildroompush`、`check-guildlongpop-e2e`、`check-damijing`、`check-actfuben`、`check-plot1395`、`check-tbcgate`、`check-tbcrelive`、`check-motaprehurt-e2e`、`check-fubenpush-e2e`、`check-killreward`、`check-droploot`。
2. `node tools/check-coverage-hot.mjs`、`node tools/check-proto-compat-full.mjs`。
3. 快速官服回放：`REPLAY_PROFILES="s1 relogin" bash tools/run-official-replay-all.sh`（重点看 `relogin` 断线重连零漂移）。
4. 双连接探针语义变更：单人副本改 `#p:` 后，「两个裸号同时 209 进 `f1001` 应互不可见」成为新基线，`check-scene-instance` / `check-copy-scene` 的相应断言同步改写（并在探针注释里写清为什么改）。
5. 独立提交推送后进 Stage 2。

---

## 四、Stage 2：场景级掉落 + 拾取防并发复制

- `Ctx.drops` → `SceneInstance.drops`（`SceneDrop` 带 `expireAt`）。
- `onMonsterDead` 掷落一次 → 写 `scene.drops` → `S2C_18` 扇出同场景 peer；后进场补发。
- `C2S_55`：单线程同步 `get` + `delete` 原子摘除；未摘到的连接直接跳过（不入包），从根上杜绝复制。
- 成功拾取后向同场景 peer 广播 `S2C_21 {strs: removed}`（拾取者保持 `21→10→15/33→55` 原序）。
- `sceneStep` 内每 5 秒扫一次 `expireAt`，过期即广播 `S2C_21` 回收。
- 归属策略：`canPickup: 1, owner: ''`（先到先得），`ownerId`/`protectUntil` 字段预留但默认不启用。
- 验收：新增 `tools/check-coop-drop.mjs`（双 WS 并发拾取同一 `uuid`，断言仅一方入包 + 双方都收到 `S2C_21`），并跑 `check-droploot` / `check-killreward` / `run-droploot-e2e.sh`。

---

## 五、Stage 3：双 WS 自动化门禁 + 全量验收 + 真机复验

- 新增 `tools/check-coop-combat.mjs`：
  - `--unit`：`SceneInstance` 隔离矩阵（四层 tier）、`hateTargetId` 切换、贡献者经验分摊、并发拾取原子性。
  - e2e：双 WS 同进 `m1003` → A 打怪 B 收到 `S2C_111`/`S2C_13` → B 打同一只怪 A 看到掉血 → 击杀后双方各得经验（贡献者口径）→ 掉落 `S2C_18` 双方可见 → 并发 `C2S_55` 只一方入包 → 双方收到 `S2C_21`。
  - e2e：公会 A 的 `fbp001` 与公会 B 的 `fbp001` 互不可见、血量互不影响；同公会 A+B 合力打同一只 Boss，`274` 同步。
- 挂入 [acceptance.sh](file:///workspace/hardtime/tools/acceptance.sh)（全量 **179+**）。
- 全量 `bash tools/acceptance.sh` + `bash tools/run-official-replay-all.sh`（四样本）。
- MuMu 单开 ADB 复验（`192.168.1.223:5555`，`PORT=9100 PROTO_DIR=hot`）。
- 输出《人工双开 MuMu 联机验收操作单》。

---

## 六、零回归防线

| 防线 | 风险 | 保障 |
| --- | --- | --- |
| 178/178 `acceptance.sh` | `coverage-hot` 只认 index.ts 字面量；多探针串行共用 `:9100` | 所有广播留在 index.ts 且写字面量；场景按 tier 隔离后互不干扰 |
| 四样本 `run-official-replay-all.sh` | `relogin` 断线重连；若场景残留会漂移 | 决策 1：`peers.size === 0` **立即**销毁 ⇒ 单连接回放/重连与重构前同构 |
| r315 托管状态机 | 共享怪后误把杀怪算给旁观者 | `tuoguanKillReport(killerCtx, …)` 只由击杀连接触发，`ctx.tuoGuanOn` 门控不变 |
| r318 公会 Boss 统计 | 多人共斗时 `m.hp` 与 `guild.boss.dmg` 漂移 | 共享 `MonsterState` + `gbAddDamage` 原子累加 + 单次击杀判据 |
| 单人副本 `#p:` 变更 | 既有双连接探针 | Stage 1 §3.7.4 显式改写并复跑 |

---

## 七、已拍板决策（2026-12-02）

1. **公共场景无人清理 = A**：`peers.size === 0` 立即停 `scene.aiTimer` 并销毁公共场景内存实例。
2. **合击经验/击杀任务归属 = 同场景存活伤害贡献者共享**：`MonsterState.attackers: Set<string>`（受击记入、重生清空）；击杀时对同场景存活且造成过伤害的玩家共享击杀任务计数、各自按等级结算经验；单人场景与原逻辑完全等价。`tuoguanKillReport` 仍只由击杀连接 `killerCtx` 触发。
3. **地面掉落 = A**：先到先得（`canPickup: 1, owner: ''`）+ `C2S_55` 同步原子 `delete` + 全场景广播 `S2C_21` + 120s TTL；`SceneDrop` 预留默认关闭的 `ownerId` / `protectUntil`。
4. **公会 Boss 口径**：`guild.boss[row.id]` 为全公会共享真源，跨档/击杀向同公会在线成员广播 `S2C_274`；Stage 1 一并修 `eventDeadlines` 跨公会串扰与 `C2S_277` 读真实 slot。

---

## 八、`inferred` 标注（仓内无官服样本，按最稳默认实现）

| 项 | 口径 | 依据 |
| --- | --- | --- |
| 掉落归属 | 先到先得 | `client-hot` `ThingItem` 落地 2s 无条件飞包发 `C2S_55`，不校验 `owner`（`MapManager.addDropItem` 不落该字段） |
| 掉落 TTL | 120s | 本地设计值；官服无样本 |
| 贡献者经验 | 每人按自身等级 `expGain` 独立结算 | 单人路径 `expGain(p.lv, monLv, def.exp)` 原样复用 |
| 怪物索敌目标 | `hateTargetId` → 最近在半径内 peer → 巡逻 | 单连接时与旧逻辑逐字节等价 |
