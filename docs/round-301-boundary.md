# Round 301–304 边界（2026-11-29 · 官服保真门禁常驻化）

## 本轮结论（全部实测，命令见 §四）

1. **官服技能伤害系数反解落地**：官服 7292 帧 111 里按技能分解的 SUCCESS 对怪伤害中位
   20004001=152 / 20002001=205 / 20015001=226 / 20017001=403（样本 1186/348/456/237，短窗；
   全量 7414/1240/1209/900）。我方 r300 之前 hurt = 攻击掷值 × 状态倍率（中位 72）——
   **技能系数根本没进公式**。系数 = 官服技能中位 / 官服攻击面板中值（S2C_3 attrs 1/3 = 58~90 ⇒ 74），
   `tools/extract-skill-coef.mjs` 生成 `server/data/skill-damage-coef.json`（奥术 2.0541/烈焰 2.7838/
   火球 3.0541/炎爆 5.4730）。接线后全段复测 148/203/223/394 vs 官服 152/205/226/403，
   四技能 dev 全部 <2.6%（门槛 ±20%）。
2. **111 wire 字段形状官服化**：官服 7292 帧字段普查从不写 source/isTrigger/buffCount
   （field 4/18/19 wire 全无）；blankResp 全 0 预填 + protobufjs「显式 0 也编码」把这三个 0 写上 wire。
   111 处理器（玩家+怪物两处）改为官服字段构造，不再 blankResp 展开。
3. **官服重生帧形实测**：重生同 id **不走 S2C_17**（进图段行 290 后 17 帧恒 0），死后 ~5.45s
   直接 S2C_19 PositionResp{id,x,y,dir}（6 样本 100%）。官方实例图重生改发 19；AOI 合成图仍走 17。
4. **官方实例图索敌回归官服原生**：官服全量 0 死亡（C2S_22=0/S2C_953=0）+ 窗口 HP 1323→1182 最低
   —— 官服怪按 MonsterData.alertDistance=25 原生索敌且玩家站桩 6 分钟不被围死。我方「贴身 2.5 格
   才咬人 + 同时索敌上限 2」是 AOI 合成图的可玩性补丁，只用于合成图；官方实例图照表索敌、不限流。
   怪移动推送半径官方实例图 12→16（=AOI 半径），13 帧频次 21→61/66s（官服归一 1.43 帧/s）。
5. **回放 actors 物理下限标定**：短段 37.8%/全段 23.4%。根因是回放器直发官服「已死窗口」的
   targetId（官服原生客户端怪死即换目标；实测怪 hp208、技能系数修后 2~3 刀死 vs 官服 4~7 刀 +
   官服 6498 resp 本身就有 789 空帧）。`--replay-actors-floor` 参数化（短段 0.30/全段 0.18），
   收严路线 = --pin 分段复原 + 自适应目标选择（回放器增强，非服务端缺陷）。
6. **12 红全清零**：11 个 debounce×落盘断言探针改有界轮询（断言零改动，bank 554 模板）；
   xinshou 5 红是共享存档 I0120015 翻牌券耗尽（服务端拒绝行为正确），探针加 GM addItem 造数。
7. **acc-1201 56 红根因（本轮最大的坑）**：起服 WORLD_FILE 指新路径但没先
   `cp server/data/world.json <路径>` → 服务端空世界不落盘 → 186 个「启动即读 WORLD_FILE 找
   test1/test2」探针全部 ENOENT 假红。修复：World ctor 缺文件立即 flush 自愈 + acceptance.sh
   头注释补 cp 纪律。**这不是探针或产品的缺陷，是起服操作漏步。**
8. **全量验收最终 159/159**（acc-1202 157/2 收尾后 r306 清零）：wallet_attrs 静态正则对齐
   pushCurrencyPack；s3_items_e2e 7 红是同一 debounce 病（readWorld 裸读，不在 r299 的 12 红清单
   里），改 waitWorld 有界轮询后连跑 2 次 37/0。官方回放门禁 official_replay 也在套件内 GREEN。

## 常驻门禁（acceptance 新增 2 项，语境分离=红线 10）

- `official_parity`（探针语境）：只判结构不变式（111 startSing 值域/actors 比例/13 单点帧），
  四态分布与 SUCCESS hurt 只 OBSERVE 不判——探针 lv1 裸号与官服 lv16 挂机锚点不同构。
- `official_replay`（回放语境，`tools/run-official-replay-e2e.sh`）：隔离服 9320 + 官服 C2S 灌入
  （身份重映射 + 官服起始位/等级/8 件装备复原）→ 四态分布 ±8pp、每技能 hurt ±20%、
  hurt 中位 [100,500]、actors ≥0.30、13 单点帧全判。判据 OFFICIAL_REPLAY_GREEN。

## 边界（诚实账）

- 回放 actors 35~38%（官服原生 89.2%）：回放器没有「怪死即换目标」的自适应，重发已死窗口
  targetId 按定义产不出 actors。属回放方法学边界，服务端行为与官服同构（伤害分布/四态/重生节奏全对齐）。
- S2C_17 能量字段仍 0 占位（MonsterData.energy 列未接）。
- S2C_11 按变更粒度拆帧 / S2C_24：全段仍缺（官服 x2569），需「属性变更即推」改造，B 类待做。

## §四 复跑命令

```bash
# 回放门禁（短段，~70s）
bash tools/run-official-replay-e2e.sh
# 全段三会话（~9min，REPLAY_FLOOR 需 0.18）
REPLAY_FROM=1 REPLAY_TO=42888 REPLAY_PIN='m1003,85,27;m1003,86,27;m1003,85,30' REPLAY_LV='16;17' \
  REPLAY_ACTORS_FLOOR=0.18 bash tools/run-official-replay-e2e.sh
# 技能系数重提取（官服实录升级时）
node tools/extract-skill-coef.mjs
# 全量验收（起服前必须 cp world 种子！见 acceptance.sh 头注释）
LOGDIR=/workspace/.tmp/acc-<date>; cp server/data/world.json $LOGDIR/world-hot.json
HOT_PORT=9100 OLD_PORT=19100 LOG_DIR=$LOGDIR bash tools/acceptance.sh
```

## r307 追加（本轮续作）：官服通道分流与 17/22 帧形

- **pushAttrs 三桶分流**（官服全量普查依据）：key>=20000 的参数族（lv 20000 / exp 20006 / maxExp 20007 /
  zhanli 20024·20071 / 20049…）走 **S2C_24 ParamChangeResp**（官服 x2569、每帧 27 键、随经验变化、
  也发给自己）；<20000 的 1..33 战斗属性与 18/23/24/25 HP/MP 走 **S2C_11**；10001..10066 走 **S2C_15**。
  旧实现把参数塞进 11、24 只发给同场景别人 ⇒ 24 帧数 0→33（官服同窗 157）、11 129（官服 298）。
- **S2C_17 改增量**：官服进图共 21 帧（逐只 ×15 + 5/3/2/5/1，合计 31 只 = 视野内全部，每只只公告一次），
  之后 42800 行恒 0；我方旧实现每 4s 全量重播（66s 窗口 156 帧）。改「进图批 + announced 去重 +
  aiStep NEW-IN-VIEW 增量」后 39 帧（差异=我方视野内 39 只 vs 官服 31 只，地图实例密度差异）。
- **S2C_22 复活帧 int64 修正**：curHp/maxHp/curMp/maxMp 传字符串被 verify 拒（官服 x69 / 我方 x0）；
  改数字后 22x32 与 19x32 成对（官服 19/22 各 69）。
- **111 恒带 startSing**：官服 7292/7292 帧都有（值域 -1/0/1）；缺了客户端 useSkillResp 会把动作整包丢。
- **探针环境变量统一**：19 个只认 `WORLD` 的探针改 `(WORLD_FILE ?? WORLD)` —— acc-1203 实测 bank 2 条假红
  真因是探针读了仓库那份存档（服务端用的是副本）。

### 同窗口频次对照（回放 1..3000 行）

| 号 | 官服 | 我方（r307 后） | 说明 |
| --- | --- | --- | --- |
| 111 | 411 | 148 | 回放重发已死 targetId（官服客户端怪死即换目标），已知方法学边界 |
| 11 | 298 | 130 | 官服每刀 HP/MP 流（我方 r305 起同步推） |
| 24 | 157 | 33 | 参数包（r307 分流后从 0 起） |
| 15 | 121 | 66 | 杀怪掉钱 28 键全包 |
| 33 | 72 | 33 | 杀怪恒定 getitem 提示帧 |
| 17 | 21 | 39 | 增量公告（r307 前 156） |
| 19 | 69 | 32 | 复活纠位 |
| 22 | 69 | 32 | 复活主帧（r307 前 0，verify 失败） |
| 13 | 246 | 61 | 怪移动（AI tick 节流差异，B 类） |
| 10 | 57 | 8 | 背包增量（回放无拾取动作） |

## r309 追加：掉落/拾取链官服还原

- **官服口径**：钱是地上掉落物（`S2C_18` 公告，`tId` 10002 绑钻，`canPickup:0 / owner:'' /
  protectedTime:'0'`，官方 190 帧全此形状），不是杀怪即入账。拾取链：`C2S_55` →
  `S2C_21`（移除实体）→ `S2C_10`（入包）→ `S2C_15`（28 键货币包）→ `S2C_55`（回执）。
- **我方改动**：onMonsterDead 的钱改为掉落实体 + `S2C_18`；C2S_55 支持 tId 10002/10003 入账并
  按官服顺序发 21/10/15/33/55；`CURRENCY_KEYS` 扩到官服 28 键族（旧集合 5 键导致声望币走错通道）。
- **回放态补齐**：GM `addDrop` + `replay-official.mjs --seed-drops`（默认开）= 把官服 18 帧公告的
  掉落物按原 uuid/坐标灌进我方世界；不补则官服 C2S_55 的 uuid 命中不了（21/10/15/33 全缺）。
- **monsterMsg 逐字段**：canRelive 0→1、group ''→'3'、maxMp 0→maxHp；`curEnergy/maxEnergy` 官服
  实测就是 0（MonsterData.energy 列官方表也是空）⇒「能量待接表」是伪缺口，已从待办移除。
- **同窗口频次（行 1..3000）**：55x50（官服 50）/ 21x50 / 10x29（官服 57）/ 33x50（官服 72）/
  15x84（官服 121）/ 18x33（官服 190，差异=双方击杀数不同：我方 33 死 vs 官服 190）。
- **探针口径同步**：p3-misc 4.4 声望点改读 `S2C_15`（官服货币族）；wallet_attrs 静态断言改判
  「拾取后补推货币包」+「掉落走 tId 10002 地上实体」。

## r310 追加：法力/血量口径（回放态复原）

- **伪缺口再消一个**：「S2C_17 能量字段」官服实测恒 0（上轮已记）。本轮进一步发现 **maxMp 初始化错误**：
  我方旧代码 `ctx.mp = Math.min(p.mp ?? 100, 100)` 把开局蓝夹到 100（官服 lv16 = 1000），
  且施法**完全不扣蓝**、脱战也不回蓝。官服 S2C_11 currMp 轨迹 1000→950→925→850→…→1000 是锯齿。
- **产品改动**：① 开局 mp = maxMp（不再写死 100）；② `skillMpCost()` 读 SkillData.expend「1;150」
  按技能扣蓝并推 S2C_11；③ 按经过秒数连续回蓝（2%/s，不依赖脱战状态）。
- **回放态复原**：官服 lv16 血/蓝上限实测 1488/1000（lv17 → 1550/1000），我方线性成长公式给 400/200
  —— 官方成长曲线只有两点样本，不拿单点猜公式；改用 GM `setstat,<maxHp>,<maxMp>` 在回放里钉到官服真值，
  `replay-official --stats 1488,1000`（默认）注入。产品公式不动，不调 GM 时行为完全不变。
- **回放门禁复绿**：11x238（官服 298）/ 15x84 / 24x34 / 33x50 / 55x50；currMp 201 帧（官服 245）。
- **已知方法学边界**：回放时间压缩 3× ⇒ 施法密度是官服 3 倍，回蓝按真实时间结算跟不上，
  MP 呈锯齿下降（50→950→750→600…）而官服是完整锯齿循环。属回放方法学边界，非产品缺陷；
  收严路线 = 回放时钟与回蓝同源（需改回放器时间模型，非服务端）。

## r311 追加：时间模型同源 + 吟唱起手 + AI 解耦 + 护甲/自动进食官服化

- **C2S_111 `startSing=1` 吟唱起手修复**：官服实录 `20015001`（火球术）/ `20017001`（炎爆术）每次施法发
  两帧：`startSing=1` 起手读条（官服 43/43 帧均回空 `actors=[]`、不扣蓝、不结算伤害、不触发 CD），
  `startSing=0` 结束才结算。我方此前对 `startSing=1` 照常扣血扣蓝，导致双倍伤害与提前打死目标。
  同步补齐玩家与怪物 `S2C_111` 的官服线形字段（`needChong/targetPixesX/targetPixesY/attackType/skillEffectId`），
  `diff-report` 中 `S2C_111` 与 `S2C_13` 字段差异双双清零。
- **AI_TICK 解耦 + 多步巡逻 + 怪物暴击率**：
  - `AI_TICK` 从 8000ms 拆分为 1000ms（按 `TIME_SCALE` 缩放），解除对怪物普攻 CD（`MonsterData.attackSpeed=1.5s`，
    官服实测中位 1601ms）的 8 秒节流；巡逻改独立 `nextPatrolAt`（6.5~10s，官服 p25=7.05s/med=8.37s/p75=9.41s）
    且在 `PATROL_RADIUS=4` 内随机走 1~4 步（`S2C_13` 点数 `2:134 / 3:129 / 4:34 / 5:32`，官服 `2:88/3:86/4:58/5:14`）；
    追击走独立 `nextChaseAt`，脱战回血走独立 `hpAt` 5s 节流。
  - 怪物暴击率改读 `MonsterData.baoJi`（`Mb1003001` 为 0，官服零暴击），不再硬编码 10%。
- **护甲减伤曲线与自动进食官服化**：
  - 官服 `lv16`（`defense=418`）对 `Mb1003001`（`minAttack=155~167`）实测 `ar=1` 恒打 `4`（140 次）或 `5`（121 次）；
    旧设计值 `ARMOR_K=300` 算出 67 伤（3 秒打死挂机号）。`mitigate()` 校准为 `K=max(12, round(hit*0.075))`，
    命中官服 4~5 伤（`setstat` 同步支持可选第 3 参 `defense` 覆盖）。
  - 回蓝实测修正：官服 lv16 `maxMp=1000` 战斗中每 ~1000ms 固定回 `+75`（7.5%/s，138 样本实测），
    并补 `setlv`/`setstat` 对 `ctx.maxMp` 的同步更新。
  - 自动进食实现：`jinshiBloodPercent=0.8` 触发消耗 `zidongjinshiId`（`I0050001` `ItemRecoveryHpBuff` 6000,1000,0,25），
    推 `S2C_10 uptList` + `S2C_112 itemRecoveryHp` + 每秒 +25 HP（`S2C_11`）。
  - `spawnForMap` 下发 `S2C_17` 后立即置 `ctx.bcastAt=Date.now()`，修复 `AI_TICK=1000` 下 200ms 提前重播导致 `plot1395` 首帧落点漂移。
- **回放器同源时间模型 + 自适应目标选择 + 门禁收严**：
  - `replay-official.mjs` 战斗段按 `gap / SPEED` 均匀缩放（仅登录预备期保留 `MAX_GAP` 折叠），`run-official-replay-e2e.sh`
    向隔离服传 `TIME_SCALE=$SPEED`（产品默认 `TIME_SCALE=1` 不变），`MP` 锯齿恢复周期回满（1000 命中 17 次）。
  - 新增 `--auto-target 1`：跟踪 `S2C_17/22/19/13/111` 怪存活态，目标已死即切最近活怪，短段 `actors` 由 39.9% 升至 **92.9%**（官服 89.2%）；
    `REPLAY_MIN_ACTORS` 从 0.30 收严到 **0.75**，`MIN_ACTORS_REPLAY_FLOOR` 从 0.18 收严到 **0.60**；
    `check-official-parity.mjs` 的 `SUCCESS hurt` 区间校验过滤为 `^M\d`（玩家对怪伤害，避免官服/本地大量 4~5 伤怪普攻拉偏聚合中位）。
- **全量验收 159/159 ALL GREEN**（`acc-r311c`）：`official_replay` 四技能偏差 2.2%~4.9%，服务进程全停，工作树整洁。

## r312 追加（全段复测 + 高频通道清零 + 多样本泛化）

- **阶段 A — `20261124-s1` 全段 49,283 帧三会话复测与高频差异收敛**：
  - `replay-official.mjs` 支持分号多段 `--stats`（`1488,1000,418;1550,1000,423;1550,1000,423`）及重登重置 `inCombat`、`addDrop` 间隔缩至 1ms；全段 49,283 帧（10×，5218 C2S / 42347 S2C）实测 `actors=85.9%`（9434/10979 ≥ 0.75），`OFFICIAL_REPLAY_GREEN`。
  - 修复 `enterRole` 未重置 `ctx.extPushed`，恢复重登会话 `S2C_4`（1→3）/ `S2C_49`（1→3）正常下发并清零 `ctx.foodHeal`。
  - **`S2C_112`（BuffResp）**：`pushBuff` 补齐 `skillId`/`skillUUID`/`skillEffectId`/`layer=1`/`releaserId`，`C2S_111` 接 `BuffData.txt` + `SkillData.txt`（`20005001 aszh`、`20007001 ryhj` 含 `actors` 自身实体、`letfTime=120100`）、`itemRecoveryHp` 线上 `letfTime=6100`、登录推 `pvp_jianshang(-1)`；`diff-report` 中 `S2C_112` 字段差异清零。
  - **`S2C_11` / `S2C_24`**：新增 `combatstat.ts` `fullCombatAttrsOf`（35 键战斗快照）与 `progress.ts` `fullParamAttrsOf`（27 键参数快照），`aiStep` 回蓝推 `24+25`、杀怪/Buff/拾取同步推送；`diff-report` 中 `S2C_11`（原缺 90 字段）与 `S2C_24`（原缺 69 字段）缺失字段均清零。
  - **`S2C_572` / `S2C_411`**：`onMonsterDead` 野外掉落按 `gouHuoData2.txt` 推进 `20000`（绑金）/ `30000..60000` 篝火每日计数并推 `S2C_572`；`C2S_410` 与 `C2S_55` 拾取补推 `S2C_411`；二者在 `diff-report` 缺失列表清零（同号数 107→109，有差异 66→64）。
- **阶段 B — 多官方样本泛化（全部 `OFFICIAL_REPLAY_GREEN`）**：
  - `20261124-1948-session`（1..3000）：`actors=92.9%`（589/634），四技能中位偏差 0.7%~4.0%。
  - `20261123-1920-relogin`（17694..18575，5 次连续重登 @ `m1003,148,7`）：`actors=99.9%`（4069/4072），`S2C_3 x5 / S2C_4 x5`，`S2C_11`/`24` 零缺失。
  - `20261123-1902`（48163..52000 @ `m1003,149,8`）：`actors=98.7%`（2335/2365），四技能中位偏差 1.3%~4.9%。
- **阶段 C — 分级验证实测（禁盲跑全量）**：
  - 快速回放门禁（1..3000）：`actors=92.8%`（579/624），四技能中位偏差 1.3%~3.9%，`OFFICIAL_REPLAY_GREEN`。
  - 受影响单跑探针：`plot1395`（unit 35/35 + e2e 18/18）、`tbcrelive`（unit 26/26 + e2e 11/11）、`wallet_attrs`（39/39）。


## r313 追加（Stage 1–3b：重登补漏 / 登录态任务推进 / 面板形状 / 托管推送门控）

> 全部以官服实录为唯一准绳。同号字段级差异（`20261124-s1` 行 1..3000）**64 → 58**，
> 目标协议 `401/402/406/407/482/531/657/658/1062/1521/1532/1533/1867` 全部退出差异清单。

### Stage 1 — 重登补漏与高频背包流

- **重登漏推 `S2C_49`**：`enterRole` 之前只重置 `ctx.extPushed`，漏了 `ctx.versionInfoPushed`
  ⇒ 全段 3 次登录里 `S2C_4` x3 而 `S2C_49` x1。现 `enterRole` 一并重置
  （`versionInfoPushed=false` / `redAt=now`），`20261123-1920-relogin` 5 次重登实测
  `S2C_3 x5 / S2C_4 x5 / S2C_49 x5`，`actors=99.9%`。
- **背包/增量 ItemInfo 统一序列化**（`bagItemInfoOf`）：
  - `S2C_8`（全量）带 `createTime`、**不带** `tarIndexX/Y`；非装备只发基础 8 字段；
    装备补 `mainAttr/specificAttr/appAttr/itemLv/zhanli/isRandomAttr/upgradeJieji/refineJieji/
    upgradeEquipLv/huanHEquipId/reForgeCount/needLv/leapEquipLv/source/start/fuhuaType`。
  - `S2C_10`（增量）不带 `createTime`、`tar == curr` 且 `uptList` 显式带 `isLock`/`isRandomAttr`
    （官服 465 条 upt 样本全是这 10 个字段）；拾取链路 `operate=0`。
  - `delList` 保留：官服 1128 帧里 `delList` 只在**背包/银行内移动**（`operate` 语义）出现，
    删除物品走「数量归零的 uptList」而不是 delList ⇒ 我们的 delList 是移动/卸下路径在用的，
    与官服同语义，**没有盲目删除**。
- **`S2C_531`（活动红点）**：官服快照是 **22 格**，0..20 带 `it`、第 21 格是空 `IntMsg{}`；
  我们原来发 18 格 `{it}`。现按 `HuoDongType`（client-hot/Const.ts）铺到 19
  （18=WYHD_JINRONG_JIJIN/fund 5001、19=WYHD_FUBEN_JIJIN/fund 6001），20/21 为官服扩展位；
  第 21 格按要求发空对象（多发 `it` 会报「我方多字段」）。红点来源全部真台账：
  16..19 走 `WYHDFundDlg.fundTypeArr=[2001,2002,5001,6001]` + `activityOpenTimeData` 窗口 +
  `fundData.conditionPara` 达标未领，**没有补 0 拟合**。周期推送按官服实测 ~22s
  （`20261124-s1` 147 帧相邻间隔中位 22.1s）。

### Stage 2 — 登录态/进度驱动任务推送（全部由配置 + 玩家进度驱动）

- `S2C_1062`（道士 `DaoShiRenWuData`）：`dspDaoshiProgressPushes` 逐行按 `finishCondition`
  （`F_PlayerLv`/`F_PlayerFight`…）+ 真实进度生成；登录、升级、战力变化三处触发。
- `S2C_657/658`（轮值 `LbXiaoFeiData`/`LbLeijiData`）：`lzLoginTaskPushes` 按本活动子表
  （`huoDongType=laobing_01`）+ 领取台账过滤。
- `S2C_1532`（命运序章 `FateChessboardRwData`）：`fateTaskPushes` 按 `finishCondition`
  （`F_PlayerFight` 用 `zhanliOf` 真战力、`F_EverydaySignin` 用签到台账）生成，
  `list[0]` 带真实进度 it2（官服样本 it2=1181 就是战力值）。
- `S2C_90`（藏品卡数量增量）：`ItemData.mainType===13` 的入包/变更即推，数量取 `countItem`。
- `S2C_1867`（巅峰榜页签）：补 `strValue2` = 本期结束毫秒（`rkEndMs`），升级时复推。
- 收口效果：以上 5 号在 `diff-report` 中**完全消失**（同号数 109→113，有差异 64→58）。

### Stage 3a — 面板形状（7 号，逐个对官服载荷）

| 号 | 官服实测形状 | 本轮动作 |
| --- | --- | --- |
| `401` | `{list:[…16 条], type:0}` / `{list:[…8 条], type:1}` | 补 `type`（HOT），`it=1` 走 `TbcMonsterPointData`（新增 `loadTbcBossPoints`）；`405` 只在 `it=0` 推 |
| `482` | `mingwang` **4 行** = id('1'/'2') × (type 3 英雄 + type 2 自身) | 由 2 行扩到 4 行，id/type/playerId 与 `initDshiGuanData` 的 id→type→playerId 三层 Map 对齐 |
| `72` | `list[].list[].ItemsResp.items[]` 带 8 件已穿戴实例 | 补 `ItemsResp`（bag 2/3 装备，走统一 `bagItemInfoOf`） |
| `1336` | `{type, endTime:0}`，**无 gift** | 见「未收口」 |
| `504` | `goodOrders` 每档 **4 条**，**无 orderInfos** | 见「未收口」 |
| `1533` | `robotTask[].list[0].it2` = 真实进度（1181/0） | `fateTaskPayload` 每行补 `list[0]`（`it1=0`，`it2=进度`） |
| `1521` | 只有 `loginDays/awards/hdEndTime` | 去掉 `difday` |

### Stage 3b — 托管推送严格门控（404/406/407）

- **官服证据**：`20261124-s1` 全段（从未发 `C2S_402/403`）`S2C_406/407 = 0 帧`；
  `20261123-1902`（`C2S_403` 存设置 → `C2S_402{it:0}` 开托管）`406 x5935 / 407 x6694`，
  且 `406` 与每次击杀成对出现。⇒ 这两个号**必须由托管开关门控**。
- **实现**：`C2S_402` 现在真正落状态 —— `it=0` 开（`ctx.tuoGuanOn=true`，记 `tuoGuanAt`、
  清零统计）、`it=1` 停；`404` 的 `status` 改为 `tuoGuanOn ? 1 : 0`
  （客户端 `AIManager.updateGuajiInfo` 里 `playerData.tuoGuanStatus = t.status`，只有 1 算托管中）；
  `406/407` 只在开托管时发；击杀时 `tuoguanKillReport` 逐刀推
  `406(type=15: 时间@怪物tId@10010,exp;10002,money;item,count)` + `407`。
- `407` 的 `moneyRate/expRate` 用官服同款口径 `累计 / 已挂秒数 × 3600`（实录三条样本
  `exp=7→3500/h`、`14→1750/h` 完全吻合），不套拟合常数。
- **门禁实测**：`20261124-s1` 1..3000 回放 `S2C_404 x1 / 406 x0 / 407 x0`，与官服
  （`404 x1`、`406/407 x0`）**逐帧一致**；`check-a3social` 新增三条断言锁死
  「未开托管不发 → 开托管发 → 停托管又不发」。

### 未收口（各自独立取证项，禁止盲改）

1. **`S2C_504`**：官服 `goodOrders` 每档 4 条且**整包没有 `orderInfos`**；我们的 `orderInfos`
   是本仓库订单板的唯一数据源（`501/502/503` 全链依赖它）。删掉会让面板空板 ⇒ 需要先把
   「官服订单板从哪条帧填充」取证清楚（候选：`501` 回包逐格填）。**未改**。
2. **`S2C_1336`**：官服只回 `{type,endTime}`（0 行 gift），我们的 `gift` 是礼包页唯一数据源；
   `ReturnActivityLBView.showPanelData` 直接 `e.gift` 遍历，删字段会让真机面板空 ⇒ 需先取证
   礼包行来源（`1337/1338`）。**未改**。
3. **`S2C_72` 的 `specificAttr/appAttr` 缺口 = 回放夹具缺口**（不是协议形状问题）：
   官服 8 件实例的洗练值在 `S2C_1/72` 帧里（如 `F02000005` `specificAttr=18/13`、
   `appAttr=14/16`），而 `replay-official --equip` 规格只带 `minAtk/maxAtk/def`。
   收口动作：把 `--equip` 规格扩成带 `specificAttr/appAttr`，值从官服帧提取。
4. **`S2C_404` 的 `items/logs/logtj`**：官服该帧承载的是**历史托管台账**（本仓库尚无托管背包
   bag 7 的产出链），当前我们如实给空。属「未实现功能」而非协议形状偏差。

### 分级验证（本轮实测）

- 快速回放门禁（`1..3000`）：`actors=92.9%`（585/630），四技能中位偏差 0.5%~4.0%，
  `OFFICIAL_REPLAY_GREEN`；同号字段差异 **64 → 58**。
- 单跑探针：`plot1395` 18/18、`tbcrelive` 11/11、`wallet_attrs` 39/39、`slot_sync` 71/71、
  `a3social` 26/27、`b2batch` 34/36；单元：`redpoint` 23/23、`fate` 95/95、`dashiguan` 27/27、
  `charstate` 15/15、`socialstate` 15/15、`tuoguanex` 78/78、`miscact` 70/70、`fwdsp` 110/110、
  `rank` 76/76、`lunzhi` 51/51、`m1a` 44/44；静态：`COVERAGE_GATE_GREEN`（1002/1007 C2S、
  822/846 S2C）、`PROTO_COMPAT_FULL_OK`。
- **两处既有假红（与 r313 无关，已用 `git stash` 在 HEAD 复现）**：`a3social` 的
  `272 回显刷新地图`（`gbBox` 只认公会 BOSS 图，探针用 `MonsterPointData[0]=m1003`）、
  `b2batch` 的 `472 绑定金入账` 与 `477 code=0`（共享 `world.json` 已被历轮消耗）。
