<!-- GitHub Issue 草稿（由 tools/roadmap.mjs 生成，勿手改）。
     标题：跨服 3v3 快速挑战战斗日志（967）（1 号）
     建议标签：blocked, protocol, family:quick3v3, out-of-scope
     归类：用户明确不做
-->

# 跨服 3v3 快速挑战战斗日志（967）（1 号）

## 缺的号（1 = C2S 0 + S2C 1）

```
967
```

## 归类（第 213 轮复审）

**用户明确不做**。用户口径②：967 依赖跨服 3v3 匹配与对局，本服无跨服链路。

## 为什么现在做不了

client-hot/NetClient.ts 的 S2C_967 处理是 P.initCombatLit(t) + P.onQuick3V3Challenge()，后者立刻发 C2S_968/C2S_964 并拉跨服排名；本服没有跨服 3v3 匹配与对局，CombatLogList 里的对局没有任何真实产生地。

## 解锁条件

实现（跨服或本服）3v3 快速挑战匹配与对局结算，才有真实 CombatLog 可下发。

## 解锁后要做什么

解锁 967 与同族 968/964 的对局日志链路。

## 验收

- 1 号全部从 `node tools/coverage-hot.mjs` 的缺口清单消失（C2S 进 handlers、S2C 进字面量下发点）。
- `node tools/check-proto-compat-full.mjs` 保持 PROTO_COMPAT_FULL_OK。
- 该族有独立 e2e 探针，HOT/OLD 双表各跑 2 轮全绿。
- `docs/ROADMAP.md` 再生后该族应自动从硬阻塞表消失。

## 关闭条件

本族按用户口径长期不做；只有口径变化（例如接入充值、跨服或拿到新协议表）才重开评估，届时按上面四条走。

