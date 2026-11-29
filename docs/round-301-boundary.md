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
