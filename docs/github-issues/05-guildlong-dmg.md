<!-- GitHub Issue 草稿（由 tools/roadmap.mjs 生成，勿手改）。
     标题：公会龙（GuildLong）缺伤害台账（2 号）
     建议标签：blocked, protocol, family:guildlong-dmg
-->

# 公会龙（GuildLong）缺伤害台账（2 号）

## 缺的号（2 = C2S 0 + S2C 0）

```
1640 1820
```

## 为什么现在做不了

server/src/guildlong.ts 的 GlRoom 只有 teams/ready/starts/startedAt，没有伤害记录；1640/1820 要下发本场伤害与排行，没有台账只能用战力合成假数据（已明令禁止）。

## 解锁条件

GlRoom 增加 dmg?: Record<string, number>，在战斗结算处累加，并提供 glRoomDmgOf(scene, playerId) 只读访问器。

## 解锁后要做什么

解锁 1640/1820 的真实伤害与排行下发；可顺带清理 index.ts 里「无伤害台账」的旧注释。

## 验收

- 2 号全部从 `node tools/coverage-hot.mjs` 的缺口清单消失（C2S 进 handlers、S2C 进字面量下发点）。
- `node tools/check-proto-compat-full.mjs` 保持 PROTO_COMPAT_FULL_OK。
- 该族有独立 e2e 探针，HOT/OLD 双表各跑 2 轮全绿。
- `docs/ROADMAP.md` 再生后该族应自动从硬阻塞表消失。

## 关闭条件

上面四条全部满足，且 ROADMAP 的硬阻塞族表里不再出现本族。

