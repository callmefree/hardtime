<!-- GitHub Issue 草稿（由 tools/roadmap.mjs 生成，勿手改）。
     标题：充值类任务缺支付流水（1446、1864）（2 号）
     建议标签：blocked, protocol, family:recharge-task
     归类：条件在仓库内、后续可做
-->

# 充值类任务缺支付流水（1446、1864）（2 号）

## 缺的号（2 = C2S 0 + S2C 2）

```
1446 1864
```

## 归类（第 213 轮复审）

**条件在仓库内、后续可做**。第 259 轮复核：server/src/recharge.ts 已有 rcStateOf/orders 充值台账（约 :233/:417），「全仓无充值流水」不成立；1864 的真实条件表是 server/data/config/AprilFoolsYuanJingData.txt（实测存在），原写的 AprilFoolsGift3Data 属张冠李戴。按第 225 轮 P7 口径本族应属 deferred-internal，现回改。

## 为什么现在做不了

十一活动礼包 3（ElevenGift3Data.txt 16 条）与愚人节礼包 3（1864 同构）的条件全部是 F_YuanjingRecharge / F_YuanjingLoopRecharge；台账本身存在（recharge.ts 的 orders 记录 + rcStateOf 累计），但单机口径下流水只由 GM/模拟到账写入 ⇒ 条件目前恒 0，面板能开、领取不可达。

## 解锁条件

把两族的条件判定接到 recharge 台账的累计值，并提供非生产口径的模拟到账入口（GM），统一标注「本地设计值·非官方还原」。

## 解锁后要做什么

解锁 1446/1864 的充值任务面板与领取；与 pay-callback 族一起解除。

## 验收

- 2 号全部从 `node tools/coverage-hot.mjs` 的缺口清单消失（C2S 进 handlers、S2C 进字面量下发点）。
- `node tools/check-proto-compat-full.mjs` 保持 PROTO_COMPAT_FULL_OK。
- 该族有独立 e2e 探针，HOT/OLD 双表各跑 2 轮全绿。
- `docs/ROADMAP.md` 再生后该族应自动从硬阻塞表消失。

## 关闭条件

上面四条全部满足，且 ROADMAP 的硬阻塞族表里不再出现本族。

