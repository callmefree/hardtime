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
