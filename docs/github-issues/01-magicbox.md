<!-- GitHub Issue 草稿（由 tools/roadmap.mjs 生成，勿手改）。
     标题：魔盒转化/腐化（MagicBox 族）无存储模型（4 号）
     建议标签：blocked, protocol, family:magicbox
     归类：条件在仓库内、后续可做
-->

# 魔盒转化/腐化（MagicBox 族）无存储模型（4 号）

## 缺的号（4 = C2S 4 + S2C 4）

```
1291 1292 1303 1304
```

## 归类（第 213 轮复审）

**条件在仓库内、后续可做**。数据在仓库：EquipRandomData.txt 4089 行随机池（mainAttrName_0..3 / specificName / appAttrName）与 moHeZhuanHuaData.txt 15 行成本；阻塞点是 ItemInfo 恒发 mainAttr:[]、ItemRecord 无随机属性字段，需先建随机属性装备实例模型（ItemInfo 编码面广，属多轮工程），1304 另缺 resp 类型；第 213 轮产出实现建议文档：docs/magicbox-implementation-proposal.md（分两期：实例模型 → 四号接线）；第 214 轮第一期地基已落地（server/src/equiprandom.ts 加载器 + ItemRecord.random/fuhua + itemInfoOf 实例优先，覆盖率不变），四号仍未接线，卡在随机属性数值基准未定。

## 为什么现在做不了

1291/1292 是装备转化、1303/1304 是腐化，都需要「转化产物表 + 玩家转化记录」；服务端两者都没有，§6 既定阻塞项。

## 解锁条件

确认转化/腐化的产物规则表是否在配置表内；建立玩家转化记录字段（一次性产出与冷却）。

## 解锁后要做什么

解锁 4 个 C2S + 3 个可编码 S2C（1304 无 resp 类型，仍需热更表补类型）。

## 验收

- 4 号全部从 `node tools/coverage-hot.mjs` 的缺口清单消失（C2S 进 handlers、S2C 进字面量下发点）。
- `node tools/check-proto-compat-full.mjs` 保持 PROTO_COMPAT_FULL_OK。
- 该族有独立 e2e 探针，HOT/OLD 双表各跑 2 轮全绿。
- `docs/ROADMAP.md` 再生后该族应自动从硬阻塞表消失。

## 关闭条件

上面四条全部满足，且 ROADMAP 的硬阻塞族表里不再出现本族。

