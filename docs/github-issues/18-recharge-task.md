<!-- GitHub Issue 草稿（由 tools/roadmap.mjs 生成，勿手改）。
     标题：充值类任务缺支付流水（1446、1864）（2 号）
     建议标签：blocked, protocol, family:recharge-task, out-of-scope
     归类：用户明确不做
-->

# 充值类任务缺支付流水（1446、1864）（2 号）

## 缺的号（2 = C2S 0 + S2C 2）

```
1446 1864
```

## 归类（第 213 轮复审）

**用户明确不做**。用户口径①：1446/1864 条件为 F_YuanjingRecharge / F_YuanjingLoopRecharge 等充值口径，全仓无充值流水。

## 为什么现在做不了

十一活动礼包 3（ElevenGift3Data.txt 16 条）与愚人节礼包 3（1864 同构）的条件全部是 F_YuanjingRecharge / F_YuanjingLoopRecharge；而本仓库**没有任何充值流水**：store.ts:556 的 leiChong109.recharge 只是字段占位、springfest.ts 的 SfState.recharge 注释写明「本仓库没有任何充值流水」、labourday.ts:484 同边界；AprilFoolsGift3Data.txt 甚至不存在（只有 Gift1Data 13 行 / Gift2Data 19 行）。

## 解锁条件

可信的充值到账来源（与 pay-callback 族同源：平台服务端回调或仅测试环境的模拟到账开关，且必须标注非生产）。

## 解锁后要做什么

解锁 1446/1864 的充值任务面板与领取；与 pay-callback 族一起解除。

## 验收

- 2 号全部从 `node tools/coverage-hot.mjs` 的缺口清单消失（C2S 进 handlers、S2C 进字面量下发点）。
- `node tools/check-proto-compat-full.mjs` 保持 PROTO_COMPAT_FULL_OK。
- 该族有独立 e2e 探针，HOT/OLD 双表各跑 2 轮全绿。
- `docs/ROADMAP.md` 再生后该族应自动从硬阻塞表消失。

## 关闭条件

本族按用户口径长期不做；只有口径变化（例如接入充值、跨服或拿到新协议表）才重开评估，届时按上面四条走。

