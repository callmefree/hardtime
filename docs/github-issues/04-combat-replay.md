<!-- GitHub Issue 草稿（由 tools/roadmap.mjs 生成，勿手改）。
     标题：缺战斗回放/战报存储（1113、1908）（2 号）
     建议标签：blocked, protocol, family:combat-replay
     归类：条件在仓库内、后续可做
-->

# 缺战斗回放/战报存储（1113、1908）（2 号）

## 缺的号（2 = C2S 0 + S2C 2）

```
1113 1908
```

## 归类（第 213 轮复审）

**条件在仓库内、后续可做**。本服无逐场 CombatLogList 存储；且需先定回放由谁生成（客户端上传 vs 服务端模拟），属产品决策 + 多轮工程，本轮暂缓。

## 为什么现在做不了

1908 下发战斗回放/战报列表，推空数组会覆盖客户端 combatList（等于删数据）。1113 是公会 PK 战报：GuildManager.dealMsg_1113 把 e.logInfo 存进 guildPKComList 并调 initCombatLit(e.logInfo[0].combatLogList)，同样要求逐场战斗日志（CombatLogList），本服没有该存储。

## 解锁条件

一个最小回放存储：每场战斗记录（帧序列或摘要）+ 玩家维度最近 N 场索引。

## 解锁后要做什么

解锁 1908，并为战报分享/复盘打底。

## 验收

- 2 号全部从 `node tools/coverage-hot.mjs` 的缺口清单消失（C2S 进 handlers、S2C 进字面量下发点）。
- `node tools/check-proto-compat-full.mjs` 保持 PROTO_COMPAT_FULL_OK。
- 该族有独立 e2e 探针，HOT/OLD 双表各跑 2 轮全绿。
- `docs/ROADMAP.md` 再生后该族应自动从硬阻塞表消失。

## 关闭条件

上面四条全部满足，且 ROADMAP 的硬阻塞族表里不再出现本族。

