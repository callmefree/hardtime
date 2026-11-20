<!-- GitHub Issue 草稿（由 tools/roadmap.mjs 生成，勿手改）。
     标题：魔盒转化/腐化（MagicBox 族）无存储模型（4 号）
     建议标签：blocked, protocol, family:magicbox
     归类：条件在仓库外
-->

# 魔盒转化/腐化（MagicBox 族）无存储模型（4 号）

## 缺的号（4 = C2S 4 + S2C 4）

```
1291 1292 1303 1304
```

## 归类（第 213 轮复审）

**条件在仓库外**。第 220 轮 R7 授权自决 q7 魔盒数值口径 → 归档 deferred-external：EquipRandomData.txt 4089 行只有属性名+权重（mainAttrName_0..3 / specificName / appAttrName，无任何数值），EquipsData.txt 的 random=1 模板 4088 行属性列全空，677 个抓包文件 4.7GB 扫到 0 个随机实例样本——数值规则既不在仓库也不在线上流量，自造数值撞 R5。第 213 轮产出实现建议文档 docs/magicbox-implementation-proposal.md；第 214 轮落地第一期地基（server/src/equiprandom.ts 加载器 + ItemRecord.random/fuhua + itemInfoOf 实例优先，覆盖率数字不变），但四号接线无真实数值可算，维持归档。1304 另缺 resp 类型，与 no-resp-type 族同源。

## 为什么现在做不了

1291/1292 是装备转化、1303/1304 是腐化，都需要「转化产物表 + 玩家转化记录」；服务端两者都没有，§6 既定阻塞项。

## 解锁条件

等官方随机属性数值规则（或含随机实例的服务端抓包样本）到位；在此之前不为覆盖率编造数值。解锁后按 docs/magicbox-implementation-proposal.md 分两期：实例模型 → 四号接线。

## 解锁后要做什么

解锁 4 个 C2S + 3 个可编码 S2C（1304 无 resp 类型，仍需热更表补类型）。

## 验收

- 4 号全部从 `node tools/coverage-hot.mjs` 的缺口清单消失（C2S 进 handlers、S2C 进字面量下发点）。
- `node tools/check-proto-compat-full.mjs` 保持 PROTO_COMPAT_FULL_OK。
- 该族有独立 e2e 探针，HOT/OLD 双表各跑 2 轮全绿。
- `docs/ROADMAP.md` 再生后该族应自动从硬阻塞表消失。

## 关闭条件

上面四条全部满足，且 ROADMAP 的硬阻塞族表里不再出现本族。

