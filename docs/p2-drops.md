# 掉落表

## 为什么是自拟的

`MonsterData.txt` 有 `lootId` 列（`Mb1001003 → monster_1`），但把 519 张配置表全量 `grep monster_1`，**只有 `MonsterData.txt` 自己那一行**——没有任何掉落表引用它。也就是说掉落表在服务端私有，客户端配置里查不到。同类证据：`TaskData.monsterPoint = 100104` 也指向一张客户端不存在的表。

所以掉落按怪物分级自拟，落在 `server/data/drops.json`，改数值不用动代码。

## 表结构

```json
{
  "default":     { "money": [3, 9],  "rolls": 1, "pool": [{ "tempId": "I0050001", "count": [1, 2], "chance": 0.85 }] },
  "byMonster": {
    "Mb1001003": { "money": [5, 11], "rolls": 1, "pool": [ ... ] },
    "Mb1001004": { "money": [10, 20], "rolls": 2, "pool": [ ... ] }
  }
}
```

- `money`：金币区间，击杀必给；
- `rolls`：掷几次（每次最多掉一件，避免一次击杀刷一堆）；
- `pool[].chance`：0..1 概率，命中后 `count` 在 `[min,max]` 内随机。

## 实现

- `server/src/drops.ts`：`rollDrops(tId)` → `{ items: [{tempId, count}], money }`，读不到该 tid 时回落 `default`。
- `server/src/index.ts` 的 `onMonsterDead`：先掷金币（`p.money += roll.money`），再对每件掉落建一条 `ctx.drops` 记录 + 一起塞进一帧 `S2C_18 AroundItem.itemList`（多件掉落时坐标按 `+i` 错开），日志 `DROP <tId> money=N items=I..xN,I..xM`。

## 验证

`tools/probe-drops.mjs`（假客户端登录 → 进图 → 连点技能打死第一只怪 → 校验掉落与金币）：

```
S2C_17 monsters = 3 Mb1001003#Mb1001003-s0 Mb1001004#Mb1001004-s1 Mb1001003#Mb1001003-s2
killed = true target = Mb1001003
S2C_18 items = I0050001x2
money 80865 -> 80870 (+5)
PASS drops
```

金币 +5 落在 `Mb1001003` 的 `[5,11]` 区间内，掉落 `I0050001x2` 落在 `[1,2]` 内，说明表被正确读取（改 `drops.json` 后无需改代码即可生效）。

> r316 Stage 1 更新：money 全表已收敛为官服口径恒 1/杀（四样本实测 1.009~1.0139，与怪物等级无关），
> 上面的 `+5` 是 r2xx 当时 `[3,9]` 分级值下的记录，留作文档；当前跑同一只怪会是 `+1`。
