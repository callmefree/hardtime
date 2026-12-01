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

## 仇恨（被打就追）

`C2S_111` 里只要命中就把 `m.hateUntil = now + HATE_MS`（30 s）；**怪出手打玩家时同样续期**，即「进入战斗状态」双向生效。`aiStep` 的索敌判定改成：

```ts
const hostile = dist <= aggro || (m.hateUntil ?? 0) > now;
```

即「索敌半径内」或「30 秒内交过手」都会进入追击/攻击分支，跑出 5 格也不会立刻脱战。超过 `AGGRO_VISION=12` 仍然不动（避免全图怪一起追）。

实测（`tools/probe-hate.mjs`）：贴身 5 s 挨 1 次打 → 瞬移到 10 格外（116）→ 11 s 内怪从 106 追到 **113**，5 帧 `S2C_13`，仇恨生效。

调试开关：`AI_DEBUG=1 bash tools/restart-server.sh <n>` 会打 `HIT <怪id> hp=… hate=…` 与 `CHASE <id> x,y -> nx,ny dist=… px=…`。

## 经验曲线

519 张配置表里**没有玩家经验表**（`CangPinLvData`/`StrenLvData` 等都是子系统），所以曲线自拟，但涨落按原版直觉：

```ts
// server/src/progress.ts
export function expGain(playerLv, monsterLv, baseExp) {
  const factor = Math.min(2, Math.max(0.25, 1 + (monsterLv - playerLv) / 15));
  return Math.max(1, Math.round(baseExp * factor));
}
```

`baseExp` 取 `MonsterData.exp`。升级门槛 `maxExpOf(lv) = floor(50 * lv^1.35)`。

实测：lv50 打 lv1 的疲倦鼠人（exp 3）→ `2171 -> 2172 (+1)`，即 3 × 0.25 取整后夹到下限 1。

> r316 Stage 1 更新：上面这条「按等级差缩放」的公式**已被删除**（`0.25` 惩罚与 2 倍越级加成都没有官服证据，
> 官服四样本 3021 次击杀单杀经验恒等于表值、不随玩家等级变化）。现在 `expGain` 直接返回
> `max(1, MonsterData.exp)`：上面那只怪现在给 `+3` 而非 `+1`。详见 `docs/r316-plan.md` §2.2/§三 Stage 1。

## 战斗手感：暴击与击退

客户端 `SkillControl.useSkillResp` 里两个分支决定了表现：

```js
if (g.dispX > 0 && g.dispY > 0 && this.playHitBack(I, g.dispX, -g.dispY))   // 击退：两个都要 >0
case y.CRIT: g = "b" + t.toString();                                        // 暴击：伤害前加 b，走暴击字效
```

服务端因此这样填 `S2C_111.actors[]`：

```ts
const crit = Math.random() < CRIT_RATE;                       // 默认 0.2，怪打玩家 0.1
const hurt = Math.max(1, Math.round(atk * (crit ? CRIT_MUL : 1)));   // CRIT_MUL = 1.6
attackResult: crit ? 2 : 1,
dispX: crit ? KNOCK_DISP : 0, dispY: crit ? KNOCK_DISP : 0,   // KNOCK_DISP = 60
```

`CRIT_RATE` / `CRIT_RATE_MONSTER` 可用环境变量覆盖，自测用 `CRIT_RATE=1 bash tools/restart-server.sh <n>` 强制全暴击：

```
Mb1001003 attackResult=2 hurt=309 curHp=0 disp=60,60 death=1   # 普通 193，暴击 309 = ×1.6
普通 0 次 / 暴击 3 次 / 暴击带击退 3 次
PASS crit          # tools/probe-crit.mjs
```

技能 CD 与吟唱**不用服务端做**：`SkillControl.doUseSkill` 自己 `t.cdEndTime = svrCurTime + getFinalCD(id)`，吟唱时长取 `getCastingTime(player, realId)`（配置），`S2C_111` 只是把 `startSing`/`castingTime` 原样回给客户端播动作。
