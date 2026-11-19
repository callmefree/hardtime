<!-- GitHub Issue 草稿（由 tools/roadmap.mjs 生成，勿手改）。
     标题：两个领取函数恒失败（1703 / 1761）（2 号）
     建议标签：blocked, protocol, family:dead-functions, out-of-scope
     归类：用户明确不做
-->

# 两个领取函数恒失败（1703 / 1761）（2 号）

## 缺的号（2 = C2S 0 + S2C 2）

```
1703 1761
```

## 归类（第 213 轮复审）

**用户明确不做**。用户口径①：1703/1761 的达成条件走 LeiChongData / LabourDayGift3Data 的累计充值（f_NewYuanjingRecharge），无充值流水只能恒 ok:false；不伪造状态。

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

本族按用户口径长期不做；只有口径变化（例如接入充值、跨服或拿到新协议表）才重开评估，届时按上面四条走。

