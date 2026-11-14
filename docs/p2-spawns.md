# P2 · 野外刷怪点（全地图生成）

## 背景
官方刷怪表不在客户端配置里：`MonsterPointData.txt` 只有 17 行 boss 点、`TuijianGuajiMonster.txt`
是挂机推荐（`zuobiao` 形如 `m1003,126,73`，且不含 `m1001`），`MapConfig.txt` 只有 `inPoints` 出生点。
`TaskData.monsterPoint = 100104` 指向的表在两份 config 包里都不存在 → **刷怪点由服务端自己定义**。

## 数据
`server/data/spawns.json`：

```json
{
  "m1001": [{ "tId": "Mb1001003", "x": 56, "y": 32, "respawnSec": 8 }],
  "m1003": [{ "tId": "Mb1003005", "x": 143, "y": 19, "respawnSec": 12 }]
}
```

- 键 = 地图 id，`f*` 是副本（副本没手配时由 `FubenConfig.boss` 自动摆位）。
- `respawnSec` 缺省 8 秒。

## 生成器 `tools/gen_spawns.mjs`

```
node tools/gen_spawns.mjs            # 只补没配过的野外图
node tools/gen_spawns.mjs --force    # 全部重写（会覆盖手配）
```

规则：
- 只处理 `m*` 野外图；
- 候选怪 = `MonsterData.txt` 里 `/^Mb\d+$/`（普通野怪，排除首领 `Bs`、副本 `Fb`、召唤 `S_`、特殊 `BL`）
  且 `0 < maxHP < 200000`，等级落在 `[mapLv, mapLv+4]`；
- 每图 6 只，绕 `inPoints` 按 3 列 × 2 行的 4 格间距铺开，`respawnSec 12`。

`m1001`（新手图，任务链在这）保留手配的 5 只：`Mb1001003 疲倦鼠人`、`Mb1101001 鬃尾猪`、
`Mb1001001 幼年青鬃狼`、`Mb1001004 年长鼠人`，因为它们**紧邻出生点**，方便引导与任务验证。

## 当前覆盖
23 张地图有刷怪配置（20 张野外自动生成 + `m1001` 手配 + `f1001/f1002` 副本手配）。

## 实测

```
05:43:25.446 [#1] ENTER MAP m1003 曙光森林 res=1003 at 147,22
05:43:26.132 [#1] SPAWN m1003 6 monsters
05:43:28.236 [#1] ENTER MAP m1001 森林小教堂 res=1001 at 50,29
05:43:29.837 [#1] SPAWN m1001 5 monsters
```

（`C2S_201 Int2StrMsg{x,y,mapId}` 假客户端传送验证；换图后 `spawnForMap` 按新地图配置重刷。）

## 已知
- 换图时 `spawnForMap` 会被 `enterMapAt` 与 `pushExtend` 各触发一次（`m1003` 出现两行
  `SPAWN`），因为 `ctx.monsters.clear()` 先跑，不会重复生成，但会多发一帧 `S2C_17`。
- 生成器只用等级匹配，没有处理「同一张图该刷什么怪」的策划意图；后续可用
  `TuijianGuajiMonster.txt` 的 `zuobiao` 反推推荐怪的精确位置。
