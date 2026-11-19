<!-- GitHub Issue 草稿（由 tools/roadmap.mjs 生成，勿手改）。
     标题：热更表缺 resp 类型，这些 S2C 帧物理上发不出去（21 号）
     建议标签：blocked, protocol, family:no-resp-type, out-of-scope
     归类：用户明确不做
-->

# 热更表缺 resp 类型，这些 S2C 帧物理上发不出去（21 号）

## 缺的号（21 = C2S 1 + S2C 21）

```
239 309 332 683 685 1054 1117 1304 1630 1631 1794 1811 1869 1870 1873 1955 1982 2016 2124 2125 2128
```

## 归类（第 213 轮复审）

**用户明确不做**。用户口径②：协议不可下发默认不投入。21 号在 proto/hot/msgmap.json 的 resp 侧全部无类型（本轮逐号核对），encodeResp 会抛 no response type。

## 为什么现在做不了

server/src/proto.ts 的 encodeResp 在 resp 缺失时抛 no response type for msgId，丢帧且客户端回调永远等不到。不是「还没写」，是「写了也发不出去」。

## 解锁条件

新版热更表补齐这些号的 S2C 类型定义，或从客户端 bundle 反解字段结构后本地补 proto/hot/msgmap.json。

## 解锁后要做什么

解锁后可按客户端消费者的字段需求实现下发；在此之前只能 ack（无 body）或保持沉默。

## 验收

- 21 号全部从 `node tools/coverage-hot.mjs` 的缺口清单消失（C2S 进 handlers、S2C 进字面量下发点）。
- `node tools/check-proto-compat-full.mjs` 保持 PROTO_COMPAT_FULL_OK。
- 该族有独立 e2e 探针，HOT/OLD 双表各跑 2 轮全绿。
- `docs/ROADMAP.md` 再生后该族应自动从硬阻塞表消失。

## 关闭条件

本族按用户口径长期不做；只有口径变化（例如接入充值、跨服或拿到新协议表）才重开评估，届时按上面四条走。

