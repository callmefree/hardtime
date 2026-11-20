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

**条件在仓库内、后续可做**。本服无逐场 CombatLogList 存储；且需先定回放由谁生成（客户端上传 vs 服务端模拟），属产品决策 + 多轮工程，本轮暂缓。第 214 轮已完成产品决策分析并落盘 docs/combat-replay-decision.md：CombatLog 是 18 字段的逐帧操作带（proto/hot/gamepb.proto:2751-2770），协议里 5 个回放号（637/967/1113/1908/2006）全是「客户端要日志」、没有任何上传号，客户端侧也没有发送点；服务端 resolveDuel 只按属性算胜负、无 tick 级战斗。因此真正阻塞的是「战斗内核缺失」（合成假帧违反不编造数据、客户端上传需改客户端），三条路线评估后建议单独立项「战斗内核 v0」，未拍板前 1113/1908 保持本归类。

## 为什么现在做不了

1908 下发战斗回放/战报列表，推空数组会覆盖客户端 combatList（等于删数据）。1113 是公会 PK 战报：GuildManager.dealMsg_1113 把 e.logInfo 存进 guildPKComList 并调 initCombatLit(e.logInfo[0].combatLogList)，同样要求逐场战斗日志（CombatLogList），本服没有该存储；更根本的是没有 tick 级战斗内核（竞技场 638 走 resolveDuel，只按属性算胜负，不产出逐帧事件），因此存储只是末端问题。

## 解锁条件

先有战斗内核（tick 级模拟产出 CombatLog 帧序列），再谈存储：每场限长 600 帧、每玩家最近 50 场、索引进世界存档。

## 解锁后要做什么

解锁 1113/1908 真实回放；同一内核可复用到 PVE 结算、竞技场 638、公会 PK、跨服对战（见 docs/combat-replay-decision.md）。

## 验收

- 2 号全部从 `node tools/coverage-hot.mjs` 的缺口清单消失（C2S 进 handlers、S2C 进字面量下发点）。
- `node tools/check-proto-compat-full.mjs` 保持 PROTO_COMPAT_FULL_OK。
- 该族有独立 e2e 探针，HOT/OLD 双表各跑 2 轮全绿。
- `docs/ROADMAP.md` 再生后该族应自动从硬阻塞表消失。

## 关闭条件

上面四条全部满足，且 ROADMAP 的硬阻塞族表里不再出现本族。

