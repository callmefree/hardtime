# 怪物 AI（索敌 / 巡逻 / 出手节奏）

## 数值全部来自配置

`MonsterData.txt` 里和 AI 相关的列：`alertDistance`（警觉距离）、`moveSpeed`、`attackSpeed`、`minAttack`/`maxAttack`、`maxHp`、`exp`。lv1 怪样例：

| tId | 名字 | alertDistance | moveSpeed | attackSpeed | 攻击 |
|---|---|---|---|---|---|
| Mb1001003 | 疲倦鼠人 | 10 | 0.25 | 2 | 13~14 |
| Mb1101001 | 鬃尾猪 | 10 | 0.25 | 2 | 13~14 |
| Mb1001001 | 幼年青鬃狼 | 10 | 0.3 | 2 | 15~17 |

## 三个换算

1. **索敌半径**：`alertDistance` 的单位比格子大（lv1 都是 10，直接照搬会让全图怪一起冲过来）。取 `alertDistance / 2` 再夹到 `2.5~5` 格。原来写死的 3.5 就是这个结果，现在改成按怪取值。
2. **出手节奏**：`cd = max(600, attackSpeed * 1000)` ms，逐怪记 `nextAttackAt`。之前是全局 2 s tick 里每 tick 打一次，快慢怪都一样。
3. **移动步长**：`max(1, round(moveSpeed * 1.2))`，上限 2 格。0.25 的怪一步 1 格，快的怪一步 2 格。

## 巡逻

没索敌时以出生点 `homeX/homeY` 为圆心、半径 `PATROL_RADIUS=3` 格随机游走；走出半径就往回走一步。每只怪 4~8 s 才动一次（`nextAttackAt` 兼作巡逻节流器）。

**视野节流**：玩家距离 > `AGGRO_VISION=12` 格时完全不动、也不推 `S2C_13`——否则每次 tick 都给全图怪发寻路包。

死亡重生会回到出生点并清 `nextAttackAt`，避免死在哪就在哪复活。

## 验证

`tools/probe-ai.mjs`（假客户端登录 → 站在 30 格外 5 s → 走到怪 2 格内 9 s）：

```
target = Mb1001003 @106,17
远处 5s 内怪物移动帧 = 0 (应为 0，视野外不推送)
近身 9s 内移动帧 = 6  攻击帧 = 6  伤害 = 14,13,14,13,13,14
存档 hp = 1080 (受到攻击后应下降)
PASS ai
```

伤害落在 `minAttack~maxAttack`（13~14）区间内，说明 `rollAttack` 生效；9 s 内 6 次伤害来自两只相邻的怪（各按 2 s 节奏出手）。
