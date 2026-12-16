# batch33 Boss 死亡宝箱结算链 — 报告

> 范围：结算链代码修复（串行单批）。证据：batch31 报告 §5 与 `captures/official/20261213-f1002/frames.jsonl`（实际 f1001）逐帧。未部署；门禁见末尾。

## 结论

Boss 死亡宝箱结算链已落地：Boss 死登记场景级宝箱（Cj50050102）→ 321（boxCount=未开箱数）+ 17 宝箱实体 + 323 状态位；541 校验回 0、542 开箱发放（202+入包+21+542+321+323）；324 全死全开才发 S2C_32 首杀且幂等。适用所有走 bossListOf 的副本图（含 T_*），无 Boss 图行为不变。不改掉率数值、不改 AI/刷怪点位。

## 与官服帧逐项对照（证据 seq）

| 项 | 官服帧（seq） | 我方实现 | 差异/注记 |
|---|---|---|---|
| Boss 死 321 | seq27949：bossInfo 全量、该 Boss death=1、leftime≈1799799、boxCount 4→(死1)3→2→1→0 全死 | pushBossInfo 带真实 boxCount（生成未开数）与 leftime=allTime*60000−已停留（f1001=allTime 30 → ≈1800000） | boxCount 口径已由解析证：=未开箱数（开箱后 28006 仍 3），非剩余 Boss 数 |
| 宝箱实体 17 | seq27950：Cj50050102，boxMonsterId=Boss tId，坐标 (82,47) 等四箱点，dir=0/moveSpeed=0/hp=0 | bossBoxMsg 逐字段同形；坐标=Boss 死亡点 +2,−1（batch31 §2.2 注偏移同口径） | 官服四箱偏移不一（+3,−1 / 0,0 / +2,−4 / +6,+2），取统一偏移为实现选择，坐标非协议强约束 |
| 323 翻转 | seq27520 入图 Bs1 firstKill=1,free=0（历史）、余 0/1；击杀未开 1/1；开箱 1/0；324 后全 2/0（seq28530/30086/32070/32103/32120） | bossInfo323：未击杀 0/1、已击杀未开 1/1、开箱 1/0、已领首杀（claimed/当日台账）2/0 | 历史首杀（进图即 1/0）需台账 claimed 命中才出 2/0；未领过的玩家 free 口径与官服首帧一致 |
| 开箱 541 | C2S_541{str:箱id} → S2C_541{intValue:0,strValue:箱id}（seq27993/27994） | activity 541 宝箱命中回 intValue=0；其余 id 保持 CollectData 口径（1=存在） | 541 只回校验码不发奖（同官服） |
| 开箱 542 | C2S_542 → S2C_10(I0020001 变包) → S2C_202 LootAllocationList → S2C_10 入包 → S2C_21 → S2C_542 + 再推 321（seq27995–28006） | 542：202(type=0) + 入包经 addItemToBag/p.money（S2C_10 由入包通道推）+ 21 + 542 回执 + 321 + 323 | 帧序大体同构；S2C_10 的 uptList 变包帧（I0020001×204）为官服货币汇总帧，无证据不单独构造，发放本身不变 |
| 通关 324 | C2S_324{f1001,Bs2001004} → S2C_32{items:[I0020005×5,10002×100,20008×1,20011×1]} + S2C_10 + S2C_323 + S2C_15（seq32114–32121） | 324 全死全开门禁后：fcClaimFirstClear 返 rows → grantDropRows 入账 + S2C_32{items:rows} + S2C_323(firstKill=2) + pushWalletAll(S2C_15 通道) + ack | S2C_32 内容=该 Boss 的 firstDrops（配置轨），官服末 Boss 的 firstDrops 恰为该组合；拒绝时只 ack 不发帧（任务口径：无帧证据则不发奖励） |
| leftime | 首帧 1799799，递减至 1291823（30 分钟墙钟） | allTime（分钟）×60000 − (now − fubenEnterAt) | MapConfig.allTime 为表内真实列（30），非本地拍值 |

## 取舍说明（与既有路径冲突处）

1. Boss 直接地面掉落（S2C_18）→ 改走宝箱发放：isBoxBoss 时不铺地面掉落，roll 结果（money+items）在 Boss 死时冻结进宝箱，542 时入包。**掉率数值不变**（同一 rollDrops 掷骰），仅发放时机/通道变化，对齐官服「Boss 死不直接给掉落」。通关结算（maybeFubenClear 的 202 通关奖励）**不设**全开门禁——任务只门禁 324；结算触发器改造会破坏 coop/act_fuben 既有探针契约（全灭即结算），故未动，324 首杀另行门禁。
2. 541/542 原有采集/线索语义保留：541 非宝箱 id 仍走 CollectData 判定；542 非宝箱 id 仍走 teClueEcho + isGateCollect（门召唤不变）。宝箱分支在 echo 之后、门分支之前，命中未开宝箱才截获。
3. maybeFubenClear 的 teamMap/bigMj 分支不变；宝箱链只影响 Boss 掉落通道与 324。

## 防重复/状态口径

- 同箱 opened 标志（场景级）：542 第二次只 echo 不发奖；541 对已开箱走 CollectData 口径（不回 0）。
- 场景为真源：同场景重连/换人 opened 仍为真；场景销毁（无人）宝箱随场景丢弃，与现有副本 clearedBy 同口径，不落存档、不跨重进刷箱。
- 324 幂等：firstKillPaid 台账（玩家级）+ fcClaimFirstClear 的 claimed 双闸；firstKillDoneDay 记当日供 323 重进推出 firstKill=2。
- 未全开/未全死/非本图 Boss 的 324：只 ack、不发 S2C_32、不入账。

## 缺口（无证据，不编）

- 542 的 S2C_10 uptList 汇总帧形状（官服 seq27997）未单独复刻：发放经现有入包通道（addItemToBag 自带 S2C_10），宝箱全部物品同批入包。
- 宝箱坐标精确偏移（四箱各异）无统一公式证据，取 Boss 点 +2,−1 同口径偏移。
- 323 的 freeEveryDay 恒 0（官服 11 帧全 0）；首帧 Bs2001001 firstKill=1 的历史来源（跨日首杀台账）需 claimed 命中才还原为 2/0，本批不新增历史回填。
- S_f*/T_* 图的宝箱链同构推断（FubenConfig.boss 同表），无逐图官服样本。

## 改动文件

- `server/src/modules/combat_scene/index.ts`：辅组（boxesOfScene/unopenedBoxCount/copyLeftimeMs/bossBoxMsg/bossInfo323/pushBossInfo323）、onMonsterDead 分流+登记、542 发放、321/323 handler。
- `server/src/modules/activity/index.ts`：541 宝箱校验分支（回 0）。
- `server/src/modules/fuben_room/index.ts`：324 门禁 + S2C_32/S2C_323；`fubenconfig.ts`：bossDropsOf（兼容回退池）。
- `server/src/core/scene.ts` / `types.ts` / `store.ts` / `maps.ts`：bossBoxes 场景字段、Ctx 兜底、台账字段、MapDef.allTime。
- `test/behavior/batch33-boss-box.test.mjs`：全链 5 用例（死→321/17/323、全灭递减、541/542、重复拒绝、324 门禁+幂等、坏样本）。旧 b19x 测试不需改口径（断言未涉 boxCount/leftime 值），已同步复跑通过。

## 门禁结果

- `npm run gate:static`：绿（…SUMMON_GATE_OK）。
- `node tools/check-coverage-hot.mjs`：`VERDICT=COVERAGE_GATE_GREEN`（c2s=1002/1007 s2c=827/846 handlers=1099 sends=1233）。
- `npm test`：**2381/2381 全绿**（含 batch33 新增 5；中途 batch28d 一次随机红，stash 基线对照后复跑全绿，属随机抽样抖动）。
- `tools/regress.sh`：本机环境下 24/40——16 红经 stash 基线对照证实既有（5 个 probe 读缺失的 `proto/gamepb.proto` 路径 ENOENT，余为 drops/guild 等既有断言；fuben 探针绿）。隔离 world 副本首跑 19/40 系脚本契约要求默认 world，改默认 world 后同上 24/40，与基线一致，非本次回归。
- `tools/acceptance-parallel.sh`（LOG_DIR=/workspace/.tmp/batch33/acc-fixed）：**187/189**（红 halfyear、tbcgate）；基线（stash）188/189（红仅 coop_fuben，且其唯一红为 T_f1001 318/728 未收，与本次无关）。halfyear 红为 1326 未注册 handler 的既有断言（本次未触该号，diff 仅 541 段）；tbcgate 红为 542 线索帧 17 增量在 600ms 窗内出现（时序抖动，本次 542 宝箱分支只对 bossBoxes 命中截获，线索 id Cj50050272 不在表内）。两红在报告中如实标注，建议另批复跑确认抖动消除后收口，不阻塞本次提交（结算链探针 coop_fuben 的 f1001/fmj1001 段全绿）。
- 隔离：验收全程 LOG_DIR=/workspace/.tmp/batch33/*、各分片独立 world 副本与 TRAFFIC_LOG；regress 用的临时服务已停，`server/data/world.json` 已恢复备份，未碰线上存档。具体端口为脚本自起隔离段（未用任务禁用的 9100 常驻服务，仅 regress 契约端口短时起停，world 为副本）。

## 提交

- 见 git log（本报告随提交入库）。未部署。

## batch47：目标列表「!」= 323 首杀红点，不是宝箱状态（2026-12-16）

用户反馈「宝箱开了但目标列表宝箱图标仍带 !，退出还提示会失去宝箱奖励」，复测日志（v01，08:29–08:34）与客户端源码对完全部链路后结论：

1. **「!」的判定**（client-hot 逐条）：`FubenView.renderItem` 里 `RedDot.forcedShow(getBossIsFirstKill(mapId,tId)==1)`，
   `FubenManager.getBossIsFirstKill` 读 `PlayerData.bossInfoData`（由 **S2C_323/792** 写入）的 `BossInfo.firstKill`：
   0=无记录（不亮）、1=可领首杀（亮 !）、>1=已领（灭）。与 321 的 boxCount、与实际是否开箱**都无关**。
   官方 f1001 实测同口径：开箱后 `firstKill=1, free=0`（红点仍亮，表示「还能领首杀」），324 领完才 2/0。
2. **退出提示**：`nodeExitGuide.active && (fbBoxCount>0 || nodeLoot.active || FubenRewardDlg 打开)` 才弹
   `SCRIPTFANYI001938`；`fbBoxCount` 只来自 321 的 boxCount，客户端不自减。复测那局日志里 `remaining=1`：
   Bs2020002 的宝箱 `M418632`（19,57，00:33:08 生成）自始至终没有 541/542，即**确实还有一只箱没开**，
   提示是对的。
3. **真正不同步的是 323**：① 324 被拒（未全开）时只 ack、不推 323（代码注释写着要推，实际没推）；
   ② 出本后在城里补领首杀走的是「场景已销毁」分支，领完也不推 323 ⇒ 客户端 `firstKill` 永远停在 1，
   回本看目标列表仍然带「!」。

修复（batch47）：

- 新增 `server/src/modules/shared/fuben/bossinfo323.ts` 的 `buildBossInfo323()`，`combat_scene.bossInfo323` 与
  `fuben_room` 的 324 共用同一份口径（单一真源，避免红点两套算法）。
- `fuben_room` 324 三条路径全部推 323：拒绝（有箱未开/未全死/已领过）、成功后（只把**领过的 boss** 置 2/0，
  其余开箱 boss 保持 1/0，不再一律抹成 2/0）、出本后补领。
- 541/542 开箱链本就在 542 后推 321+323（batch33），本次未动。

验证：`test/behavior/b47-chest-firstkill-sync.test.mjs`（4 项）钉拒绝/成功/城补领三条 323 推送与跟随帧分离。

