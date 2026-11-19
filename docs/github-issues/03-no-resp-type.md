<!-- GitHub Issue 草稿（由 tools/roadmap.mjs 生成，勿手改）。
     标题：热更表缺 resp 类型，这些 S2C 帧物理上发不出去（21 号）
     建议标签：blocked, protocol, family:no-resp-type
-->

# 热更表缺 resp 类型，这些 S2C 帧物理上发不出去（21 号）

## 缺的号（21 = C2S 1 + S2C 21）

```
239 309 332 683 685 1054 1117 1304 1630 1631 1794 1811 1869 1870 1873 1955 1982 2016 2124 2125 2128
```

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

上面四条全部满足，且 ROADMAP 的硬阻塞族表里不再出现本族。

