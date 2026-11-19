<!-- GitHub Issue 草稿（由 tools/roadmap.mjs 生成，勿手改）。
     标题：三个号按纪律不可做（36 / 42 / 45）（3 号）
     建议标签：blocked, protocol, family:forbidden
-->

# 三个号按纪律不可做（36 / 42 / 45）（3 号）

## 缺的号（3 = C2S 0 + S2C 3）

```
36 42 45
```

## 为什么现在做不了

36 是踢下线（需跨连接强制断线语义，与单机验证冲突）；42 是跨服请求（本服无跨服链路）；45 只在 isLocalTest 下有效。三者不是「没写」，是设计上不该在本服实现。

## 解锁条件

若将来做跨服/多进程架构再评估；否则长期保持沉默。

## 解锁后要做什么

无（保持现状即正确）。

## 验收

- 3 号全部从 `node tools/coverage-hot.mjs` 的缺口清单消失（C2S 进 handlers、S2C 进字面量下发点）。
- `node tools/check-proto-compat-full.mjs` 保持 PROTO_COMPAT_FULL_OK。
- 该族有独立 e2e 探针，HOT/OLD 双表各跑 2 轮全绿。
- `docs/ROADMAP.md` 再生后该族应自动从硬阻塞表消失。

## 关闭条件

上面四条全部满足，且 ROADMAP 的硬阻塞族表里不再出现本族。

