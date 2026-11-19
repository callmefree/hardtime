<!-- GitHub Issue 草稿（由 tools/roadmap.mjs 生成，勿手改）。
     标题：两个领取函数恒失败（1703 / 1761）（2 号）
     建议标签：blocked, protocol, family:dead-functions
-->

# 两个领取函数恒失败（1703 / 1761）（2 号）

## 缺的号（2 = C2S 0 + S2C 2）

```
1703 1761
```

## 为什么现在做不了

server/src/mt.ts 的 mtGift3Claim 与 server/src/labourday.ts 的 labourGift3Claim 恒 return ok:false, items:[]，状态永不迁移，S2C 1703/1761 没有可下发的真实状态。

## 解锁条件

实现两个领取函数（校验档位-扣条件-发物品-落状态），或明确该礼包不开放。

## 解锁后要做什么

解锁 1703/1761 的下发与对应 C2S 领取动作。

## 验收

- 2 号全部从 `node tools/coverage-hot.mjs` 的缺口清单消失（C2S 进 handlers、S2C 进字面量下发点）。
- `node tools/check-proto-compat-full.mjs` 保持 PROTO_COMPAT_FULL_OK。
- 该族有独立 e2e 探针，HOT/OLD 双表各跑 2 轮全绿。
- `docs/ROADMAP.md` 再生后该族应自动从硬阻塞表消失。

## 关闭条件

上面四条全部满足，且 ROADMAP 的硬阻塞族表里不再出现本族。

