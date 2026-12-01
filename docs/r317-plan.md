# r317 方案：装备实例属性接入战斗（防御）+ 穿脱回包收口 + 门禁补洞

> 基线：`HEAD fe172bc`（r316 封版：四样本零差异 / MuMu 复核 / `168/168` 全绿）。
> 前序：`docs/HANDOVER-20261201.md` §六.1（「装备实例属性接入战斗」列为**单独决策项**，r316 未做）；
> `docs/r316-plan.md` §2.10（装备实例模型，`rollEquipInstance` 已落盘但**没有消费方**）。
> 本轮三步：**S0 基线固化 → S1 防御接入 + 回包修正 → D6 门禁/文档收口**，全部由 2026-12-01 拍板（见 §五）。

---

## 一、范围与红线

**本轮做**

1. **S0**：新增 `tools/check-equipstat.mjs --unit`，把「等级基础 + 装备聚合」的当前数值钉成回归基线（离线、不起服）；
2. **S1**：`combatStatsOf` 的**防御**改为实例属性优先（`ItemRecord.random.mainAttr` → `ItemRecord.mainAttr` → `EquipsData.mainAttr` → 本地设计兜底）；
3. **S1**：`C2S_52` 穿戴 / `C2S_51` 脱装 / 换下的旧件，三处 `S2C_10` 回包全部改走 `bagItemInfoOf`，不再把实例刷成「Lv.1 / 战力 0 / 无属性」空壳；
4. **D6**：4 处过期的 1902 托管参数订正为 `--hosting-age 2376 --hosting-seed 1570,10857,1551,0`；
5. **D6**：新增 `tools/check-tuoguan407.mjs --unit`（速率**数值**校验），补上 `compare-official` 只比字段集不比值的盲区；
6. **D6**：`tools/acceptance.sh` 挂 6 项自包含门禁（`equipstat_unit` / `equipstat_e2e` / `tuoguan407_unit` / `qshuanhua_unit` / `hjx_unit` / `mainmanager_unit`，168 → **174**）。

**本轮不动（拍板押后）**

- **攻击不接实例属性**（D1 选 B 档）：`minAttackVal/maxAttackVal` 仍只读配置表 + 本地设计兜底，`progress.ts` 的 `attack` 基准值一个字不改；
- **不重标定基础攻击曲线**（D2 押后）：等 C5 补录里的官服 `S2C_11` 脱穿差值到手再定；
- **不给回放加 `setatk`**（D3 押后，随 D2）；
- **`specificAttr` / `appAttr` 不参与聚合**（D5 押后）：官服 `defense=418` 与 `ΣdefenseVal 257` 的 161 缺口只有 1 个样本，两种假设都能凑上，属过拟合；
- 无实例装备的兜底策略不变（D4 选 A），`zhanli` 计算、掉落池、强化、幻化均不动。

**红线**

- **`captures/traffic-*.jsonl`（840 个）是本方服务端流量日志，不是官服实录，严禁作为 parity 锚**（证据见 `docs/gap-traffic-evidence.md:16`）；唯一保真锚只有 `captures/official/` 4 个样本；
- 门禁口径不许放宽：`tools/check-official-parity.mjs` 的 `HURT_MIN/HURT_MAX/SKILL_HURT_TOL`、`actors ≥ 0.75`、四态 ±8pp 一律不动；
- 任何夹具/调试开关必须显式 env，默认关；
- 攻击侧**一行不改**：本轮任何 `git diff` 里出现 `minAtk` 的算法变化即为越界。

---

## 二、取证结论（承接只读复核，全部已独立复算）

### 2.1 现状数值（`node --experimental-strip-types` 直读 `combatStatsOf` 实测）

| 场景 | minAtk | maxAtk | defense | eqDef | 说明 |
| --- | --- | --- | --- | --- | --- |
| `statsOf(16)`（裸号） | 55 | 55 | 17 | 0 | `server/src/progress.ts:16` |
| 官服 8 件夹具（回放默认，无 override）· **本轮前** | 66 | 77 | 98 | 81 | 8 件全走**本地设计兜底**（表 `mainAttr` 空：4088 行 `random=1` 全部为空） |
| 官服 8 件夹具 · **本轮后** | 66 | 77 | **274** | **257** | 夹具的 `ItemRecord.mainAttr` 就是官服 lv16 实例真值（5×35+2×41），防御开始吃实例 |
| 同上 + `setstat` 418（回放实跑路径） | 66 | 77 | **418** | 257 | `combatstat.ts` 的 override **短路** `s.defense + eqDef` ⇒ parity 与装备防御无关 |
| 真掉落实例（lv9，7 件防具 `defenseVal=41` + 法杖 60/90）·**本轮前** | 67 | 79 | 103 | 86 | 实例属性**完全没进聚合**（`it.mainAttr`/`it.random` 都没读） |
| 同上 · **本轮后** | 67 | 79 | **304** | **287** | 防御吃 7×41；攻击不变（D1=B） |

### 2.2 为什么本轮只接防御（数值链，已复算）

- 官服 lv16 面板攻击 `58~90`（`server/data/skill-damage-coef.json` 的 `atkPanel`，mid 74），恰等于「法杖 53~80 + 基础 5~10」；
- 我方基础攻击 `statsOf(16).attack = 55` 是**本地拟合值**，不是官服值。若把实例攻击硬接进来且不动 base ⇒ `55 + 53~80 = 108~135`（mid 121.5），
  对官服面板 **+64%**；按 `skillDmgCoef 2.0541` 折算 `hurt ≈ 249` vs 官服中位 `152` ⇒ **四个技能的 ±20% 门禁全破**；
- 若同时给回放加 `setatk` 钉死面板，门禁确实能绿，但那是**把失真盖住**：真机玩家凭空强 +64%，刷怪刀数从 ~4 刀降到 ~2.4 刀，会连带打乱 18/406/407 的产出频率。
  ⇒ 这正是 D1 选 B 档的理由，本轮不接攻击；
- 防御侧相反：`combatStatsOf().defense` 只在 `mitigate()` 与面板 `net_defense` 两个消费点，且回放里**被 `statOverride.defense=418` 短路** ⇒ 接实例防御对 `OFFICIAL_REPLAY_GREEN` **结构性零影响**（§4.2 有断言）。

### 2.3 52/51 回包为什么算真机缺陷（不是洁癖）

`server/src/index.ts` 原 `infoOut`（`C2S_52`）用 `info?.needLv || 1` / `info?.zhanli || 0` / `info?.mainAttr ?? []` 全部取**配置表值**。
而 `F02000005/F02000008/F03000012` 实测 `needLv=1 / itemLv=1 / zhanli="" / mainAttr=[]`（4088 行 `random=1` 行**全部**如此）⇒ 穿上一件 lv9、战力 40 的掉落实例，
客户端收到的 `S2C_10.addList` 会把它写成 **Lv.1 / 战力 0 / 无属性**；`C2S_51` 与「换下的旧件」更只有 `mainAttr: []`。
同文件 `bagItemInfoOf`（`index.ts:15702`，r313 引入）**已经**实现了正确优先级（`random.mainAttr` → `it.mainAttr` → 表），只是 52/51 没用它 —— 所以这是接线遗漏，不是模型缺口。

### 2.4 为什么 `sync-huanhua-tables.py --verify` 不能直接挂进 acceptance

该脚本 `--src` 必填且指向 `/workspace/.tmp/v115-tables`（v316 Stage 3 的临时提取目录，**已不存在**；`backups/` 被 `.gitignore` 忽略）。
挂进 `acceptance.sh` ⇒ 换机或清理 `/workspace/.tmp` 后必红。**改挂自包含的 `--unit` 三项**（实测离线 40/40、53/53、17/17 全绿）。
顺带补掉一个更大的洞：`check-qshuanhua` / `check-hjx` / `check-mainmanager` 此前**一条都不在 acceptance 里**，r316 Stage 3 的 699/941 成果没有常驻门禁。

### 2.5 1902 参数为什么必须订正，以及现有门禁为何抓不到

- `tools/replay-official.mjs:45-51` 支持 `--hosting-age/--hosting-seed`，但 `tools/run-official-replay-e2e.sh` **根本不传**这两个参数 ⇒ 1902 样本一直是手工跑，仓库脚本里没有承载点；
- 过期值只散落在文档/注释 4 处：`docs/HANDOVER-20261201.md:36`、`docs/HANDOVER-20261130.md:116`、`docs/r314-plan.md:108`、`server/src/index.ts:14889`；
- 速率是 **per-minute**（`server/src/tuoguanstate.ts:372`）：`age=2376s` + `seed 1570/10857` ⇒ `moneyRate=39 / expRate=274`（官服窗口首帧 39/274）；
  换回旧的 `age=158905` + `seed 1774/12264` ⇒ `moneyRate=0 / expRate=4`（实测），塌 39~68 倍；
- `tools/compare-official.mjs` **只比字段路径集合、不比数值**，所以「406/407 零差异」从未证明过速率对 —— 这就是 `check-tuoguan407.mjs` 要补的盲区。

---

## 三、实施明细

### 3.1 S0：`tools/check-equipstat.mjs --unit`（离线）

钉 8 组不变式（全部来自实表与实算，不手写常量以外的期望）：

| # | 断言 | 用途 |
| --- | --- | --- |
| 1 | `statsOf(16) = {maxHp 400, maxMp 200, attack 55, defense 17}` | 基础曲线没被动过 |
| 2 | 8 件官服夹具（`run-official-replay-e2e.sh:35` 同串）⇒ `minAtk 66 / maxAtk 77 / eqDef 81 / equips 8` | 回放攻击口径回归钉 |
| 3 | 同上 + `statOverride={defense:418}` ⇒ `defense=418` 且 `eqDef` 仍 `81` | 证明 override 是短路，不是装备防御 |
| 4 | 官服 lv16 实例真值（5×`defenseVal35` + 2×`defenseVal41`，写 `it.mainAttr`）⇒ `eqDef 257 / defense 274` | 防御接入生效 |
| 5 | 掉落实例（`it.random.mainAttr`，7×41）⇒ `eqDef 287 / defense 304` | `random` 路径生效（与 4 分属两条来源） |
| 6 | 老档（`random`/`mainAttr`/`itemLv` 全缺）⇒ 与改动前**逐字段相同** | 老存档零迁移 |
| 7 | 给武器 `random.mainAttr = minAttackVal 60 / maxAttackVal 90` ⇒ `minAtk/maxAtk` **不变** | 机械钉死「本轮未接攻击」（D1=B），防将来误判 |
| 8 | 固定属性行（`E00000001`：`mainAttr` 有真值、`random≠1`）⇒ 仍按表取值 | 632 行固定属性装备无回归 |

### 3.2 S1：`server/src/combatstat.ts` 防御侧

**取值优先级（每件装备独立判定）**

```
攻击：EquipsData.mainAttr（不变）→ 无值则设计兜底（不变）
防御：it.random.mainAttr.defenseVal
      → it.mainAttr.defenseVal
      → EquipsData.mainAttr.defenseVal
      → 设计兜底 1+itemLv+quality（不变）
```

**实现要点**

1. 每件装备先算出 `instMain = it.random?.mainAttr?.length ? it.random.mainAttr : (it.mainAttr?.length ? it.mainAttr : null)`；
2. 攻击循环严格保持原样（只遍历 `def.mainAttr`），**不改任何攻击来源**；
3. 防御循环遍历 `instMain ?? def.mainAttr`，只累加 `defenseVal`；
4. `touched` 拆成 `atkTouched` / `defTouched`，`atkTouched || defTouched` 才跳兜底 —— 保证「表里已有攻击值的武器」不再走兜底（旧行为），
   而「表里空、但有实例防御的防具」不再被兜底覆盖（新行为）；
5. `statOverride.defense` 的短路位置**保持原样**（回放安全性来源）。

**不变式（由 S0 断言 2/3/7 机械化）**：回放四样本的 `minAtk/maxAtk` 与 `defense` 三个值必须与 r316 完全一致。

### 3.3 S1：`server/src/index.ts` 回包三处

| 位置 | 改动 |
| --- | --- |
| `C2S_52` 穿戴回包 | `infoOut` → `bagItemInfoOf(it, tx, ty, p.createdAt, { withTar: true })`（带 `itemLv/zhanli/mainAttr/specificAttr/appAttr/isRandomAttr`） |
| `C2S_52` 换下的旧件 | 裸对象 → `bagItemInfoOf(occupied, 4, occupiedSlot, p.createdAt, { withTar: true })` |
| `C2S_51` 脱装回包 | 裸对象 → `bagItemInfoOf(it, 4, slot4, p.createdAt, { withTar: true })` |

不改动：`bag`/`slot` 语义、`firstFreeSlot` 分配、`S2C_11` 补推时机、`EQUIP PUTON/TAKEOFF` 日志。

### 3.4 D6：文档订正 + 407 数值门禁 + acceptance

| 项 | 改动 |
| --- | --- |
| 1902 参数 | 4 处统一为 `--hosting-age 2376 --hosting-seed 1570,10857,1551,0`，并注明「旧值 158905 是 per-hour 时代产物，r315 已证伪」 |
| 新增 `tools/check-tuoguan407.mjs --unit` | 断言 `gjStatsBody` 在官服夹具下 `moneyRate=39 / expRate=274`；旧 value 下 `0/4`（回归锁）；`+60s` 后单调下降（per-minute 而非 per-hour 的单位锁）；`state=2` 用 `endMs` 冻结 |
| `acceptance.sh` | 追加 6 项（168 → **174**）：`equipstat_unit`（S0 离线基线）、`equipstat_e2e`（S1 穿脱回包+护甲闭环）、`tuoguan407_unit`、`qshuanhua_unit`、`hjx_unit`、`mainmanager_unit` |
| `docs/gap-traffic-evidence.md` | 补一句「840 个 `traffic-*.jsonl` 仅作客户端流程参考，严禁作 parity 锚」 |

---

## 四、验收总表

| 阶段 | 判据 | 复跑命令 |
| --- | --- | --- |
| **S0** | `check-equipstat --unit` 8 组全绿；其中断言 2 与 r316 实测值逐字段相同 | `node --experimental-strip-types tools/check-equipstat.mjs --unit` |
| **S1（离线）** | S0 全绿 + 断言 4/5/6 覆盖新路径 | 同上 |
| **S1（e2e）** | 隔离服穿 1 件带 `random` 的实例 → `S2C_10.addList` 带全 `itemLv/zhanli/mainAttr/specificAttr/appAttr`；`S2C_11` 护甲**恰好 +41** 且脱装**精确回落**，并与落盘重算值一致（19 项） | `bash tools/run-equipstat-e2e.sh` |
| **D6** | 407 数值门禁绿；acceptance `SUMMARY pass=174 fail=0` | `node --experimental-strip-types tools/check-tuoguan407.mjs --unit` / `bash tools/acceptance.sh` |
| **回放** | 四样本 `fail=0`（`skill * dev` 四条都打印且 <20%，不是 WARN 跳过） | `bash tools/run-official-replay-e2e.sh` + §4.2 三条 |
| **真机** | MuMu 单开：穿掉落实例后详情显示 `Lv.9`/真实战力/属性非空；`net_defense` 与面板护甲同步；脱装后回落 | **本轮未完成（blocked，§7.4）**：客户端已连上我方服但 MuMu adbd 掉线，视觉项缺截图 |

### 4.2 四样本回放（逐样本独立端口 + world 副本）

```bash
bash tools/run-official-replay-e2e.sh                                     # s1 1..3000
REPLAY_FROM=1 REPLAY_TO=49283 bash tools/run-official-replay-e2e.sh       # s1 全段
```

**为什么防御改动不可能影响它**：回放全程 `REPLAY_STATS=1488,1000,418` ⇒ `combatStatsOf().defense ≡ 418`（`combatstat.ts:85` 短路），
`mitigate()` 入参恒定；攻击侧按 D1=B 一行未改。门禁跑绿后仍要求三项实测复核：
① `COMBAT ATTR ... eqDef=` 日志里 `eqDef` 与 r316 相同；② `minAtk/maxAtk` 相同；③ `SUCCESS hurt` 中位与 r316 同量级。

---

## 五、决策记录（2026-12-01 拍板）

| # | 决策项 | 结论 |
| --- | --- | --- |
| **D1** | 本轮范围 | **B 档**：只做防御接入 + 穿脱回包，**不做攻击硬接**。理由：`base=55` 未重标定时硬接武器攻击，未钉死面板会飙到 108~135（+64%），加 `setatk` 只是把失真盖住 |
| **D2** | 基础攻击曲线 | **押后**：等 C5 补录的官服 `S2C_11` 脱穿差值到手，一次性解 base 与 specific/app 换算后再接 |
| **D3** | 回放 `setatk` | **押后**（随 D2）；本轮回放参数一个字不改 |
| **D4** | 无实例装备兜底 | **A**：老档/商店/GM/邮件装备保持设计值兜底，不掉战力 |
| **D5** | `specificAttr`/`appAttr` | **押后**：官服 `418` 与 `257` 的 161 缺口 n=1，两种假设都能凑，过拟合 |
| **D6** | 门禁与文档收尾 | **修正版 B**：不挂依赖已删目录的 `sync-huanhua-tables.py --verify`；改挂自包含 unit（`equipstat` + `qshuanhua` + `hjx` + `mainmanager`，另加 `equipstat` 的 e2e 一条）；订正 4 处 1902 参数；新增 `check-tuoguan407.mjs` |
| **D7** | r318 方向 | C1（单人副本普通首通）+ C5（铁匠铺强化闭环，含「脱武器/防具看 `S2C_11` 差值」）→ 补录后开工 |

---

## 六、已知边界与风险（如实记账）

1. **产品侧 lv16 防御仍低于官服**：官服 `418` vs 我方 274（官服实例真值口径）/ 304（lv9 掉落实例口径）。缺口 = `418 − 257 = 161`，
   候选解释 `ΣnaiLi×1.3` 或 `257+124+40`，**均只有 1 个样本**，D5 押后前不做任何拟合（写死数值即为越界）。
2. **攻击口径与官服结构性不符**（D1=B 的直接后果）：我方 lv16 面板 66~77 ≈ 官服 58~90 的 −3.4%，属「碰巧接近」——
   因为基础 55 高、兜底装备值低，两者互相抵消。接入真装备攻击（108~135）会分叉 +64%，重标定 base 会分叉全等级曲线。**两条都不能在本轮动**。
3. **52 回包改动的真机影响面未证**：客户端是否用 `S2C_10` 覆盖本地 `itemInfo` 属**推断**（代码路径 `client-hot/*` 未逐行核）；由 MuMu 实机验。
4. **`ItemRecord` 类型缺 `itemLv/mainAttr` 字段声明**：`store.ts:744` 的接口没有这两个键，但 `combatstat.ts:69`、`index.ts:15702` 早在读。
   仓库无 `tsc` 门禁（`node server/src/index.ts` 走原生类型擦除），故实测无碍；本轮**不顺手改 schema**（避免把类型债混进行为改动）。
5. **`--hosting-age` 仍无脚本承载**：`run-official-replay-e2e.sh` 不传该参数，1902 样本只能手工复跑；`check-tuoguan407.mjs` 只锁公式与数值，不替代端到端。
6. **840 流量包禁止当锚**：已在文档标注；若后续有人用 `captures/traffic-*` 做 parity，结论一律无效。

---

## 七、实施结果（2026-12-01 收口）

### 7.1 交付文件

| 文件 | 类型 | 说明 |
| --- | --- | --- |
| `server/src/combatstat.ts` | 改 | 防御取值链加实例层（`random.mainAttr` → `ItemRecord.mainAttr` → 表 → 设计兜底）；攻击循环原样保留 |
| `server/src/index.ts` | 改 | `C2S_52` 穿戴 / 换下旧件 / `C2S_51` 脱装三处 `S2C_10` 改走 `bagItemInfoOf`；`tuoguanSeed` 注释订正 |
| `tools/check-equipstat.mjs` | 新 | S0/S1 门禁（`--unit` 14 项 + e2e 19 项） |
| `tools/run-equipstat-e2e.sh` | 新 | 隔离服 9347 + world 副本注入两件夹具（带 `random` 实例 / 老档形状） |
| `tools/check-tuoguan407.mjs` | 新 | 407 速率**数值**门禁（14 项，含旧参数回归锁与单位锁） |
| `tools/check-slot-sync.mjs` | 改 | 52 的「换下旧件」源码守卫适配 `bagItemInfoOf` 形态（语义要求不变） |
| `tools/acceptance.sh` | 改 | 挂 6 项（168 → **174**） |
| `docs/{r317-plan, gap-traffic-evidence, r314-plan, HANDOVER-20261130, HANDOVER-20261201, r315-plan}.md` | 改/新 | 本轮方案 + 840 流量包纪律 + 1902 参数订正（4 处）+ r315 命令补 `--equip` |

### 7.2 门禁结果

| 门禁 | 结果 |
| --- | --- |
| `check-equipstat --unit` | **14/14** PASS |
| `run-equipstat-e2e.sh` | **19/19** PASS（`EQUIPSTAT_GREEN`；穿上护甲 **32 → 73（恰好 +41）**，脱下 **73 → 32（精确回落）**，下发值与落盘重算值一致） |
| `check-tuoguan407 --unit` | **14/14** PASS（官服 39/274 命中；旧夹具 0/4 回归锁） |
| `check-qshuanhua / check-hjx / check-mainmanager --unit` | **40/40 · 53/53 · 17/17** |
| `bash tools/acceptance.sh` | **`SUMMARY pass=174 fail=0` / `ACCEPTANCE_ALL_GREEN`** |

### 7.3 四样本官服回放（本轮最终代码，逐样本独立端口 + world 副本）

| 样本 | 窗口 | actors | 四技能 hurt dev | r316 对照 | 结论 |
| --- | --- | --- | --- | --- | --- |
| `20261124-s1` | `1..49283`（全段） | **89.2%**（6821） | 9.8 / 9.2 / 9.3 / 9.9% | 89.0% / 同量级 | `VERDICT=OFFICIAL_PARITY_WARN fail=0` |
| `20261124-1948-session` | `1..3000` | **92.8%**（581） | 3.4 / 3.9 / 2.7 / 0.5% | 92.9% | 同上 `fail=0` |
| `20261123-1920-relogin` | `17694..18575`（纯重连窗） | **99.8%**（1598） | 官服窗口 `C2S_111=0` ⇒ 四项 WARN | 99.9% | 同上 `fail=0`（WARN 结构性，非回归） |
| `20261123-1902` | `48163..52000`（托管窗） | **98.7%**（2342） | 2.4 / 2.6 / 2.7 / 6.2% | 98.7% | 同上 `fail=0`；407 首帧 **39/273**（官服 39/274）、406 `type=15` |

**本轮最关键的一行日志**（1902 回放里的攻击/防御不变式）：

```
COMBAT ATTR min=66 max=77 def=418 equips=8 eqAtk=11~22 eqDef=257
```

`min/max/eqAtk` 与 r316 **逐字节相同**（攻击一行未改，D1=B 落地）；`def` 仍是 418（override 短路），
而 `eqDef` 从 r316 的设计兜底 81 变成实例真值 257 —— 正是本轮要变的那个数，且**不进 parity**。

> **踩坑记录（已修文档）**：`docs/r315-plan.md` §11.3 的 1902 复跑命令**漏了 `--equip`**。
> 照抄它跑出来 `equips=0`、攻击退化成平砍 55，四个技能 dev 一致偏 **−25%**（153/113/168/301），看起来像「r317 打坏了伤害」。
> 补上 8 件官服夹具后立刻回到 2.4~6.2%。本轮已在该节补上 `--equip` 与说明 —— 这正是「文档里的命令必须能原样复现门禁」的价值。

### 7.4 MuMu 实机：**仍未完成（第二轮尝试，blocked 原因已换）**

#### 7.4.1 第一次（2026-12-01 20:20，结论：adbd 掉线）

设备 `192.168.1.223:5555`（**720×1280**，`docs/real-device-acceptance.md` 记的 `192.168.1.221` / 900×1600 已过期，
`rd-common.sh` 里那套点按坐标整体偏 20%）。装上 private-playable 包、起隔离服 `:9100` 后，客户端**确实连上我方服**：
`C2S_1 LoginAuthReq{accId:"test1"}` → `S2C_1 code=0 bytes=1158` → 59 次 `C2S_5` 心跳 → 无 `C2S_3` → `CLOSE`。
随后 MuMu adbd 掉线（`adb devices` 空），点按与截图全断。

#### 7.4.2 第二次（2026-12-01 22:00–23:20，设备恢复后）

| 项 | 实测 |
| --- | --- |
| 设备 | 已恢复：`adb connect` 成功、`wm size` = `Physical size: 720x1280`、adbd root 可用（`DR_MODE=adbd-root`） |
| 隔离服 | `RD_BASE=/workspace/.tmp/r317-mumu/serve RD_SRC_WORLD=<注入 mumu-rnd-1 的副本> PORT=9100 bash tools/realdevice/rd-serve.sh start` → `RD_SERVE_OK`，`PINPOS match=1` |
| 夹具 | world 副本注入 `mumu-rnd-1`：`F02000010` / `bag0` / `itemLv 9` / `random.mainAttr=[defenseVal:41]` / `specificAttr×2` / `appAttr×2` / `zhanli 37`（三个角色各一份） |
| 登录链 | **成功**：`C2S_1` → `S2C_1`（3 个角色）→ 点「进入游戏」→ `C2S_3{str:"pmwfpcy8646b"}` → `M3 join map=m1001` → `SPAWN m1001 5 monsters`；换 lv1 角色 `pmwoe916243a` 同样进得去 |
| **卡点** | 客户端进不去世界：**永久停在加载页**（Tips 轮播 + 进度条），3 次冷启动 × 2 个角色 × 2 个世界副本（pre-seeded / 原生 private 存档）全部复现；logcat 里 `总共初始化了新怪：5` 只在 22:39 出现过 1 次，其余全 0 |

**卡死的两个客户端异常（都不是 r317 引入的，见 7.4.3 的 A/B 证据）**

```
E Cocos  JS: [PAT]dispatch 4 code 0  invalid wire type 6 at offset 2858
E Cocos  JS: [PAT]stack TypeError: Cannot read properties of null (reading 'length')
           at y.getShowCfgByType      (assets/script/index.js:1143:3967)
           at Y.checkWaiguan          (assets/script/index.js:795:29992)
           at Y.checkTouXiang         (assets/script/index.js:795:29562)
           at Y.dealWaiGuanChange     (assets/script/index.js:795:30646)
           at Y.dealItemChange        (assets/script/index.js:795:14959)
           at e.emit → fn.onDealMessage → t.onMessage      ← 由 S2C_8(ItemsResp) 触发
```

- **异常 2（外观点）**：`dealItemChange`（S2C_8 背包/物品变更）→ `dealWaiGuanChange` → `checkTouXiang` → `checkWaiguan` →
  `getShowCfgByType` 对 null 取 `length`。`docs/protocol.md:86` 记的正是这条契约（「`waiGuans` 必须按 type 分桶给齐，
  缺桶 → `getShowCfgByType` 里对 null 取 `length` 崩溃，背包初始化时触发」）。我方 `S2C_4.waiGuans` **六个桶齐全**
  （实测 `0(90) 1(122) 2(81) 3(6) 4(5) 5(11)`），但官服同帧是 `0(104) 1(157) 2(99) 3(11) 4(10) 5(18)` ——
  我方行数**系统性偏少**，且本地 `TouXiangData.txt` 只有 90 行。⇒ 疑点在**配置表行数与客户端期望不一致**，不在桶是否缺。
- **异常 1（协议点）**：`dispatch 4` = `S2C_4`，客户端解到 `offset 2858` 报 `invalid wire type 6`。
  同一条 body 用我方 `proto/hot` 解**完全正常**（`bodyLen 20805`、64 个字段、`hgHuoDongTask×162`/`shiKongShaLouInfo×169`/
  `maoxianInfo×224`/`s2c_611 xbTargetInfo×70`…）；官服同帧（`20261124-s1` 3 帧）用同一份 proto 也是 `decode-ok=3/3`。
  ⇒ 客户端手里的 proto 与我方 `proto/hot` 在某个字段类型上**分叉**（编号相同、wire type 不同），不是载荷拼错。

#### 7.4.3 为什么可以断定「不是 r317 打坏的」

1. **A/B 逐字节对照**：同一份 world 副本，分别起 r316（`git archive fe172bc` 解出的基线树，`:9348`）与 r317（`:9349`），
   用同一段假客户端只做 `C2S_1`+`C2S_3`，抓 `S2C_4`：
   `r316: len 20805 md5 b5d9ba01b506` / `r317: len 20805 md5 b5d9ba01b506` —— **完全相同**。
2. **r317 的 diff 只碰三处**：`combatStatsOf` 的防御取值链、`C2S_52/51` 的 `S2C_10` 回包、`tuoguanSeed` 注释；
   上面两个异常一个在 `S2C_4`、一个在 `S2C_8` 的**外观点**，都不在改动面内。
3. 失败栈里没有任何 `S2C_10` / `S2C_11` / 装备相关帧。

#### 7.4.4 结论与复验清单

- **视觉项仍未验证**：装备详情是否显示 `Lv.9`+实例属性、面板护甲是否 `+41`、脱下是否回落 —— **没有截到**。
  服务端侧同一链路已由 `equipstat_e2e` **19/19** 证明（回包带全实例字段 / 护甲恰好 +41 / 精确回落 / 下发==落盘重算）。
- **本轮新增的两个真机缺陷（独立于 r317，建议单独立项修）**：
  ① `S2C_4` 在客户端 `offset 2858` 处 wire-type 分叉（proto 版本口径要重新对齐）；
  ② `waiGuans` 行数与客户端配置期望不一致导致 `getShowCfgByType` 空指针（`TouXiangData` 90 行 vs 官服 104 行级）。
  这两条任一不修，**r318 的 C1/C5 补录在私服侧同样进不去世界**（官服侧不受影响，可直接录）。
- **设备当前状态**：`rd-mode.sh official` 已切回官服包（`versionName=115`），停在官方登录弹窗（手机号/验证码/游客登录）。
### 7.5 收口后的已知边界（更新 §六）

1. 攻击仍未接实例（D1=B），lv16 面板 66~77 属「基础偏高 + 兜底偏低」的巧合对齐，**接真装备会 +64%**，重标定 base 前不动；
2. 产品侧 lv16 防御 274（官服 418），缺口 161 待 C5 补录后用官服 `S2C_11` 脱穿差值解（D5）；
3. ~~`status.md` 仍停在「第 265 轮 / 153 项」~~ → **r318 Stage 1 已刷新到「第 318 轮 / 176 项」**（只改滚动摘要头与轮次条目，历史小节不动）；
4. MuMu 视觉项仍开（见 §7.4）。

