<!-- GitHub Issue 草稿（由 tools/roadmap.mjs 生成，勿手改）。
     标题：两个领取函数恒失败（1703 / 1761）（2 号）
     建议标签：blocked, protocol, family:dead-functions
     归类：条件在仓库内、后续可做
-->

# 两个领取函数恒失败（1703 / 1761）（2 号）

## 缺的号（2 = C2S 0 + S2C 2）

```
1703 1761
```

## 归类（第 213 轮复审）

**条件在仓库内、后续可做**。**第 264 轮复核改判（原 out-of-scope 依据已失效）**：1703/1761 的条件表都在仓库里（server/data/config/MTLeiChongData.txt / LabourDayGift3Data.txt，各 16 数据行，列 id|finishCondition|finishConditionPars|whetherCirculate|awards|describe，阈值单位=元，与 RechargeData.rmb 同单位），台账 RcState.total 也是真源 —— 恒 false 的根因不是「缺支付流水」，而是没人接线：server/src/mt.ts:175 mtGift3Rows 读错表（LeiChongData 而非 MTLeiChongData）、:547 用 row.awardId 而非 row.id 且 list 为空、:566 mtGift3Claim 无条件 return {ok:false}；server/src/labourday.ts:476-477 list 为空、:488 labourGift3Claim 无条件失败、LabourState 无 gift3 字段。**当前还会让客户端崩**：1705 面板渲染 list[0].it2（四个 gift3 面板均如此、it1 不被读），空 list 会 TypeError。按 R5 可分轮实现（照 r264 的 yjClaim→b4Commit→world.save→回执→push 模板），故归 deferred-internal。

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

