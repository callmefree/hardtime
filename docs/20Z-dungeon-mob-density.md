# r398 Batch 20Z：副本小怪「每个 Boss 一只手」→ 按依据成群（全副本排查）

> 用户 2026-12-08 18:36 真机（v01=683109e）：「副本小怪梳理不对，一个 boss 身边就一只」；日志 10:36 UTC
> 在 f1002 打 M300002 / M300010 / M300003，Boss 附近只有 1 只小怪。
> 证据优先级：官服抓包 > 客户端表 > 推断。**本批先用 6 份官服抓包重新取证，再逐图实测，最后改口径。**

## 1. 依据：官服没有副本样本，表里也没有「每 Boss 几只」

| 证据面 | 结论 | 锚点 |
|---|---|---|
| 官服抓包 6 份 | **没有一张副本地图**。逐帧解 S2C_201 `MapChangeRes.mapId` 只有 m1003 / m1005（野外），0 条 C2S_209；f1001/S_f/T_f/fmj 只出现在 S2C_721 `TeamFuBenStatus` 等面板消息 | `/workspace/.tmp/20z/official/analysis.md`（scan.mjs 可复跑） |
| 官服 boss 周边样本 | S2C_17 解出的 tId 只有 Mb1003xxx/Mb1005xxx/Xy1003xxx 野外怪族，含 Bs 的 boss 族 0 命中 ⇒ 无样本可依 | 同上 §2 |
| 官方怪物死亡→重刷 | 野外实证：死亡后同 tId 以**新 id** 重现，间隔 3.69 / 10.54 / 14.20 / 15.64s（`S2C_111 death` → `S2C_17` 新 id）。**副本无样本** | 同上 §3 |
| 客户端表「每 Boss 只数」 | **不存在**。61 张点位/刷新类表逐表核查：`TuiJianGuaJiData` 对 f 图 490 行**全是 Boss**（Bs/S_Bs/T_Bs/T_SyBs/Dmj_Bs/Mt_Bs），0 行小怪、无数量列；`MonsterPointData`(17)/`TuijianGuajiMonster`(62)/`TbcMonsterPointData`(8) 对 f 图 0 行 | `/workspace/.tmp/20z/tables/tables.md`、`TuiJianGuaJiData.txt:35-38` |
| 客户端逻辑 | `NetClient.ts` S2C_17 → `MapManager.addMonster` 只按 `monsterMsgList` 建实体，**不查任何刷怪点表**；`FubenView.onUpdateMiJingKillCOunt` 用 806 的 `it2` 比 `FubenConfig.monsterCount` 染色 | `client-hot/NetClient.ts:1`、`client-hot/MapManager.ts:1`、`client-hot/FubenView.ts:1` |
| 唯一的官方数量列 | `FubenConfig.monsterCount`：**只有 23 张秘境（fmj*）有值**（25~65），普通/英雄/团本全为 0 | `FubenConfig.txt`（fmj1001=30 / fmj1002=35 / fmj1003=40 …） |

⇒ 「每个 Boss 周边几只」**没有官服样本、也没有表列**。20L 的「每类 1 只 = 官方条目数」是把**怪种数**当成了**只数**：
f1002 有 8 个 Boss、8 种小怪，round-robin 一轮 ⇒ 每个 Boss 恰好 1 只（用户看到的就是这个）。

## 2. 依据分层（每层都写进 COPY MOBS 日志，可逐条核对）

| 层 | 适用图 | 值 | 出处 |
|---|---|---|---|
| ① `table` | 秘境 fmj*（21 张有怪组） | `FubenConfig.monsterCount`（25~65） | 官方表值 |
| ② `table-twin` | 与秘境**同 `MapConfig.resId`（同一张物理地图）**的普通/英雄本（36 张） | 该秘境的 `monsterCount` | 例：f1001 = S_f1001 = fmj1001，resId 2001，Boss 官方点逐一相同（79,48 / 88,25 / 52,23 / 26,44） |
| ③ `inferred` | 没有同 resId 秘境的图（团本 T_f*/T_syf*，resId 5001+ 独立一族） | ①② 的**每 Boss 平均密度 6.85**（由表实时算）× Boss 数 | 标 inferred，非官方还原 |

分配：`total` 按 Boss 数均分（余数从第一个 Boss 起各 +1）；总量若小于官方怪组条目数则抬到怪组数（保证每种怪都出现）。
刷新：副本小怪 `respawnSec=0`（一次性）。依据：无副本重刷样本 + 秘境 806 阈值就是 `monsterCount`（会复刷则阈值失去意义）。

## 3. 全量实测（隔离服 PORT=9361 / WORLD_FILE 副本，不进 v01）

改前 `TOTAL=158 ENTERED=152 NO_ENTER=6 ZERO_BOSS=23`；每个 Boss 周边（半径 15）只数分布
`{0:52, 1:31, 2:24, 3:1, 4:5, 5:4, 6:3, 7:4, 9:2, 10:3}` ⇒ **107 张图的 Boss 身边 ≤2 只**（52 张 0 只）。
改后分布见报告 `/workspace/.tmp/20z/report.md` 与 `probe-after.json`。

典型对照：

| 地图 | Boss 数 | 怪种 | 改前每 Boss | 改后每 Boss | 依据 |
|---|---|---|---|---|---|
| f1001 | 4 | 7 | 2/2/2/1 | 8/8/7/7 | 同 resId 秘境 fmj1001 = 30 |
| f1002 | 8 | 8 | 1×8 | 5/5/5/4/4/4/4/4 | 同 resId 秘境 fmj1002 = 35 |
| f1003 | 7 | 14 | 2×7 | 6/6/6/6/6/5/5 | 同 resId 秘境 fmj1003 = 40 |
| fmj1001 | 4 | 7 | 8/8/7/7 | 8/8/7/7 | 表值（不变） |
| T_f1001 | 4 | 6 | 2/2/1/1 | 7/7/7/6 | inferred 6.85×4 |

## 4. 改动文件

- `server/src/core/dungeon-mobs.ts`：新增 `dungeonMobBasis`（三层依据）/`dungeonMobPlan`（按 Boss 分组铺点）/
  `dungeonMobMeanDensity`；铺点改为「每个 Boss 各自一圈」（3~5 格外环、等角距），同格唯一、不压 Boss 格、入口净空 8→6→4 渐进。
- `server/src/index.ts`：副本分支改调 `dungeonMobPlan`，`COPY MOBS` 日志增 `perBoss=` 与 `basis=tier(source)`、`respawn=0`。
- `test/unit/b20z-dungeon-mob-density.test.mjs`（新，6 条）：坏样本 f1002、全量 85 图门禁、依据分层、分布品质、刷新规则、源码守卫。
- `test/unit/b20l-dungeon-mobs-skills.test.mjs`：只数口径断言按 20Z 依据更新（旧值 7 就是 bug 本身）。
- `tools/check-b20z-dungeon-mobs.mjs`（新）：全量清单 + 门禁，已接入 `gate:static`。

## 5. 诚实边界

- ①② 是**表值**（官方 `monsterCount`），但「同 resId 秘境的值能否直接用于普通本」是**推断**：同图同 Boss 点，容量相同。
- ③ 是**推断**（表推导平均密度 6.85），团本的官方小怪密度没有样本。
- 43 张副本地图在 `MonsterData` 里**没有怪组**（resId 无 Fb/S_Fb/Dmj_Fb/T_Fb 行），本批保持只刷 Boss —— 不加没有怪种的怪。
- 官服没有副本片段，本批无法做「副本回放 parity」；只做隔离服实测 + 全量门禁。
