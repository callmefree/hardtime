# 发奖与扣费路径及道具类型判定审计（grant-paths）

> 由 `tools/audit/grant-paths.mjs` 自动生成 | 服务端目录: `server/src` | 客户端目录: `client-hot-486` | 生成时间: 2026-12-10T12:51:22.320Z

## 1. 摘要

- **扫描发奖/扣费入口数**：94
- **使用危险正则 `/^\d+$/` (isVirtualItem) 判货币的入口数**：0 ✅
- **使用 `grantKindOf` 白名单的入口数**：1
- **ItemData 纯数字背包道具（isinBag=1 且无 B_Resource）**：3 个（若走 `/^\d+$/` 会被误折成货币）
- **ItemData 双重语义数字货币（mainType=1 + isinBag=1 + B_Resource）**：20 个（客户端部分走 NET_ATT、部分走背包；服务端未进白名单的走背包）

## 2. 服务端发奖/扣费入口清单

| 函数名 | 类型 | 位置 | 调用点数 | 货币/道具区分方式 | 硬编码引用 ID |
|---|---|---|---:|---|---|
| `grantSignItems` | 发奖 | `index.ts:1139` | 70 | grantKindOf白名单(core/grant.ts) | — |
| `consumeItems` | 扣费 | `index.ts:717` | 69 | 辅助/委托调用 | — |
| `addItemToBag` | 发奖 | `index.ts:1305` | 42 | 直写背包 | — |
| `grantFwItem` | 发奖 | `index.ts:1264` | 34 | 直写钱包/属性 + 直写背包 | 10002, 10004, 10201, 10202, 11002 |
| `applyExp` | 发奖 | `core/progress.ts:164` | 30 | 辅助/委托调用 | — |
| `springGrantAwards` | 发奖 | `index.ts:953` | 13 | 直写钱包/属性 + 直写背包 | — |
| `bsSpend` | 扣费 | `modules/bag_equip/index.ts:205` | 10 | 直写钱包/属性 | 10001, 10002, 10003, 10004 |
| `rcSplitAwards` | 发奖 | `modules/shared/recharge/recharge.ts:322` | 7 | 直写背包 | 10001, 10002, 10003, 10004 |
| `gmParseRewards` | 发奖 | `modules/shared/misc/gmisc.ts:208` | 6 | 辅助/委托调用 | — |
| `fwRewardItems` | 发奖 | `modules/fuben_room/fubenewai.ts:145` | 5 | 辅助/委托调用 | — |
| `springPushBag0Spend` | 扣费 | `index.ts:935` | 5 | 直写背包 | — |
| `consume` | 扣费 | `modules/bag_equip/qshuanhua.ts:151` | 4 | 辅助/委托调用 | — |
| `consumeN` | 扣费 | `modules/shop/magicbox.ts:186` | 4 | 辅助/委托调用 | — |
| `fubenRewards` | 发奖 | `modules/combat_scene/index.ts:899` | 4 | 辅助/委托调用 | I0050001 |
| `fubenRewards` | 发奖 | `modules/social/zhushou.ts:125` | 4 | 辅助/委托调用 | — |
| `sfBagSpend` | 扣费 | `modules/shared/activity/springfest.ts:115` | 4 | 直写背包 | — |
| `xbAwards` | 发奖 | `modules/gm/xbtrain.ts:57` | 4 | 辅助/委托调用 | — |
| `dmjParseRewards` | 发奖 | `modules/fuben_room/damijing.ts:125` | 3 | 辅助/委托调用 | — |
| `dspAwardsOf` | 发奖 | `modules/shared/misc/fwdsp.ts:268` | 3 | 辅助/委托调用 | — |
| `grantDropRows` | 发奖 | `modules/fuben_room/index.ts:315` | 3 | 直写钱包/属性 + 直写背包 | 10010, 10011, 10002, 10003, 10004 |
| `sfAwardsOf` | 发奖 | `modules/shared/activity/springfest.ts:74` | 3 | 辅助/委托调用 | — |
| `spendCurrency` | 扣费 | `modules/shop/magicbox.ts:206` | 3 | 辅助/委托调用 | — |
| `xbConsumeRows` | 扣费 | `modules/gm/xbtrain.ts:71` | 3 | 辅助/委托调用 | — |
| `arenaRewardList` | 发奖 | `modules/arena/arenapvp.ts:75` | 2 | 辅助/委托调用 | — |
| `fbFreeConsume` | 扣费 | `modules/shared/fuben/fbfree.ts:108` | 2 | 辅助/委托调用 | — |
| `hcRewardRows` | 发奖 | `modules/activity/halfyearcangpin.ts:110` | 2 | 辅助/委托调用 | — |
| `hySignedAwardRows` | 发奖 | `modules/activity/halfyear.ts:153` | 2 | 辅助/委托调用 | — |
| `krRewardRowOf` | 发奖 | `modules/misc/kaorou.ts:487` | 2 | 辅助/委托调用 | — |
| `mtAwardRows` | 发奖 | `modules/shared/activity/mt.ts:170` | 2 | 辅助/委托调用 | — |
| `mtSignAwardRows` | 发奖 | `modules/shared/activity/mt.ts:159` | 2 | 辅助/委托调用 | — |
| `nyClaimReward` | 发奖 | `modules/recharge_gift/index.ts:187` | 2 | 直写钱包/属性 + 直写背包 | 10003, 10023 |
| `springParseAwards` | 发奖 | `modules/activity/springpeak.ts:116` | 2 | 辅助/委托调用 | — |
| `springPeakGiftGrant` | 发奖 | `modules/activity/springharm.ts:131` | 2 | 辅助/委托调用 | — |
| `tbcSignAwardRows` | 发奖 | `modules/tbc/tbc.ts:144` | 2 | 辅助/委托调用 | — |
| `tbSignAwardRows` | 发奖 | `modules/fuben_room/tuanben.ts:283` | 2 | 辅助/委托调用 | — |
| `wbAwards` | 发奖 | `modules/shared/combat/worldboss.ts:185` | 2 | 辅助/委托调用 | — |
| `wbAwardsOf` | 发奖 | `modules/shared/combat/worldboss.ts:197` | 2 | 辅助/委托调用 | — |
| `xbConsumePayload` | 扣费 | `modules/gm/xbtrain.ts:138` | 2 | 辅助/委托调用 | — |
| `ybRewardPayload` | 发奖 | `modules/skill_talent/yongbing.ts:364` | 2 | 辅助/委托调用 | — |
| `zhRewardItems` | 发奖 | `modules/shared/activity/zhaohui.ts:46` | 2 | 辅助/委托调用 | — |
| `ztRewardPayload` | 发奖 | `modules/guild/zhantuan.ts:208` | 2 | 辅助/委托调用 | — |
| `acClaimReward` | 发奖 | `modules/arena/arenacross.ts:453` | 1 | 辅助/委托调用 | — |
| `acParseRewards` | 发奖 | `modules/arena/arenacross.ts:466` | 1 | 辅助/委托调用 | — |
| `addItemToBag0` | 发奖 | `index.ts:1315` | 1 | 查ItemData表(getItem) + 直写背包 | — |
| `alipayPcRewardPayload` | 发奖 | `modules/activity/platformactivities.ts:103` | 1 | 辅助/委托调用 | — |
| `bfJunXianRewardPayload` | 发奖 | `modules/shared/activity/battlefront.ts:470` | 1 | 辅助/委托调用 | — |
| `bsGrant` | 发奖 | `modules/shared/equip/baoshi.ts:627` | 1 | 直写背包 | — |
| `consumeItemsAll` | 扣费 | `modules/skill_talent/zhanlu.ts:511` | 1 | 辅助/委托调用 | — |
| `consumeLoginTicket` | 扣费 | `core/accounts.ts:254` | 1 | 辅助/委托调用 | — |
| `consumeReconnectTicket` | 扣费 | `core/accounts.ts:265` | 1 | 辅助/委托调用 | — |
| `elevenPassRewardPayload` | 发奖 | `modules/activity/elevenactivity.ts:58` | 1 | 辅助/委托调用 | — |
| `elevenSignedRewardPayload` | 发奖 | `modules/activity/elevenactivity.ts:46` | 1 | 辅助/委托调用 | — |
| `fbFreeGrant` | 发奖 | `modules/shared/fuben/fbfree.ts:126` | 1 | 辅助/委托调用 | — |
| `ffConsumeFubenTickets` | 扣费 | `modules/fuben_room/fubenflow.ts:614` | 1 | 辅助/委托调用 | — |
| `ffSweepReward` | 发奖 | `modules/fuben_room/fubenflow.ts:1021` | 1 | 辅助/委托调用 | — |
| `fpAllocationRewards` | 发奖 | `modules/fuben_room/fubenpush.ts:270` | 1 | 直写背包 | — |
| `fwOtherRewardPayload` | 发奖 | `modules/fuben_room/fubenewai.ts:118` | 1 | 辅助/委托调用 | — |
| `gbAward` | 发奖 | `modules/guild/guildboss.ts:395` | 1 | 辅助/委托调用 | — |
| `gmHofReward` | 发奖 | `modules/guild/guildmine.ts:110` | 1 | 辅助/委托调用 | — |
| `gmSignReward` | 发奖 | `modules/guild/guildmine.ts:87` | 1 | 辅助/委托调用 | — |
| `grantCoins` | 发奖 | `modules/activity/lunzhi.ts:205` | 1 | 辅助/委托调用 | — |
| `grantKindOf` | 发奖 | `core/grant.ts:29` | 1 | 查ItemData表(getItem) | — |
| `grantLhzqShield` | 发奖 | `modules/skill_talent/lhzq.ts:39` | 1 | 辅助/委托调用 | — |
| `grantReward` | 发奖 | `modules/task/index.ts:110` | 1 | 直写钱包/属性 + 直写背包 | 10010, 10011, 10002, 10003, 10004 |
| `hcSpend` | 扣费 | `modules/shop/hecheng.ts:149` | 1 | 辅助/委托调用 | — |
| `hgCJRewardItemsPayload` | 发奖 | `modules/shared/activity/returnactivity.ts:310` | 1 | 辅助/委托调用 | I0120020 |
| `hgDhAwards` | 发奖 | `modules/shared/activity/returnactivity.ts:365` | 1 | 辅助/委托调用 | — |
| `hyCangPinRewardRows` | 发奖 | `modules/activity/halfyear.ts:183` | 1 | 辅助/委托调用 | — |
| `hzRewardOf` | 发奖 | `modules/blacksmith/huozhan.ts:430` | 1 | 辅助/委托调用 | — |
| `krRewardRows` | 发奖 | `modules/misc/kaorou.ts:103` | 1 | 辅助/委托调用 | — |
| `krSpendStamina` | 扣费 | `modules/misc/kaorou.ts:322` | 1 | 辅助/委托调用 | — |
| `lmFishReward` | 发奖 | `modules/tbc/tbcminigame.ts:50` | 1 | 直写背包 | 10044 |
| `lmRewards` | 发奖 | `modules/tbc/tbcminigame.ts:44` | 1 | 辅助/委托调用 | — |
| `mhParseReward` | 发奖 | `modules/shared/misc/mainuihand.ts:154` | 1 | 辅助/委托调用 | — |
| `missRewardsPayload` | 发奖 | `modules/shop/treasure.ts:61` | 1 | 辅助/委托调用 | 1008, 1000, 1001 |
| `mrConsume` | 扣费 | `modules/shared/mount/mountride.ts:35` | 1 | 辅助/委托调用 | — |
| `mtDrawAwardClaim` | 发奖 | `modules/shared/activity/mt.ts:539` | 1 | 辅助/委托调用 | — |
| `mxAwardList` | 发奖 | `modules/shared/activity/miscact.ts:350` | 1 | 辅助/委托调用 | — |
| `pickAward` | 发奖 | `modules/shared/activity/mt.ts:473` | 1 | 辅助/委托调用 | — |
| `qqAwardPayload` | 发奖 | `modules/gm/mainmanager.ts:55` | 1 | 辅助/委托调用 | — |
| `scGrant` | 发奖 | `modules/skill_talent/sandclock.ts:416` | 1 | 直写钱包/属性 | 10004, 10002 |
| `scRewards` | 发奖 | `modules/skill_talent/sandclock.ts:357` | 1 | 辅助/委托调用 | — |
| `sfGrantKind` | 发奖 | `modules/shared/activity/springfest.ts:91` | 1 | 辅助/委托调用 | 10010, 10001, 10002, 10011, 10003, 10004… |
| `spendItems` | 扣费 | `modules/shop/zhanlingshop.ts:151` | 1 | 直写背包 | — |
| `springPeakGiftGrants` | 发奖 | `modules/activity/springpeak.ts:227` | 1 | 辅助/委托调用 | — |
| `tbSignAwardClaim` | 发奖 | `modules/fuben_room/tuanben.ts:334` | 1 | 辅助/委托调用 | — |
| `yjAwardsOf` | 发奖 | `modules/shared/recharge/yuanjing.ts:254` | 1 | 辅助/委托调用 | — |
| `zhReward` | 发奖 | `modules/shared/activity/zhaohui.ts:108` | 1 | 辅助/委托调用 | — |
| `zlRewards` | 发奖 | `modules/skill_talent/zhanlu.ts:653` | 1 | 辅助/委托调用 | — |
| `dmjRankRewardRows` | 发奖 | `modules/fuben_room/damijing.ts:175` | 0 | 辅助/委托调用 | — |
| `ffFundRewards` | 发奖 | `modules/fuben_room/fubenflow.ts:770` | 0 | 辅助/委托调用 | — |
| `haiWaiClaimRewards` | 发奖 | `modules/activity/haiwaiactive.ts:57` | 0 | 辅助/委托调用 | — |
| `hjySignedRewardPayload` | 发奖 | `modules/misc/herojiyuan.ts:185` | 0 | 辅助/委托调用 | — |
| `sjAwards` | 发奖 | `modules/shared/combat/worldboss.ts:642` | 0 | 辅助/委托调用 | — |

## 3. 客户端 vs 服务端道具类型判定冲突排查

### 3.2 纯数字背包道具（ItemData: isinBag=1 且无 B_Resource）

共 3 个（示例前 20 个）：

| tempId | 名称 | mainType | isinBag | 服务端归类 |
|---|---|---|---|---|
| 11006 | 柯尼斯甲壳 | 1 (虚拟道具) | 1 | item (背包) |
| 11007 | 柯尼斯结晶 | 1 (虚拟道具) | 1 | item (背包) |
| 11009 | 燃烧之石 | 1 (虚拟道具) | 1 | item (背包) |

### 3.3 双重语义数字资源（ItemData: mainType=1, isinBag=1, basicMP1Id=B_Resource，未在 core/grant.ts 白名单）

这类道具在 ItemData 同时标了 `isinBag=1` 与 `B_Resource`，客户端 `MoneyTopView.ts` 常从 `NET_ATT` 读取，而服务端 `grantKindOf` 目前将其归入 `item`（背包），需在 Phase 2 逐项核对官服路径：

| tempId | 名称 | basicMP1Par | 服务端归类 |
|---|---|---|---|
| 10017 | 公会装备积分 | 10017,1 | item (未进白名单) |
| 10023 | 幻化币 | 10023,1 | item (未进白名单) |
| 10034 | 勇气纹章 | 10034,1 | item (未进白名单) |
| 10035 | 友情币 | 10035,1 | item (未进白名单) |
| 10036 | 黑龙纹章 | 10036,1 | item (未进白名单) |
| 10037 | 秘境币 | 10037,1 | item (未进白名单) |
| 10039 | 柯尼斯领主徽记 | 10039,1 | item (未进白名单) |
| 10040 | 灾厄徽记 | 10040,1 | item (未进白名单) |
| 10060 | 先知纹章 | 10060,1 | item (未进白名单) |
| 10061 | 试炼纹章 | 10061,1 | item (未进白名单) |
| 10062 | 蛇风纹章 | 10062,1 | item (未进白名单) |
| 10063 | 金票 | 10063,1 | item (未进白名单) |
| 10064 | 勋章 | 10064,1 | item (未进白名单) |
| 10065 | 圣战纹章 | 10065,1 | item (未进白名单) |
| 10066 | 太阳井纹章 | 10066,1 | item (未进白名单) |
| 11001 | 荣誉值 | 11001,1 | item (未进白名单) |
| 11004 | 征服点 | 11004,1 | item (未进白名单) |
| 11005 | 战场荣誉 | 11005,1 | item (未进白名单) |
| 10203 | 愿力之石 | 10203,1 | item (未进白名单) |
| 10204 | 魔能晶石 | 10204,1 | item (未进白名单) |

### 3.4 客户端 FAKE_ITEM 但未在 core/grant.ts 白名单

- `10033` (PASSPOINTS / 通行证积分, isinBag=空)
- `11003` (YUANJING / 源晶, isinBag=空)
- `I0030041` (ZHANLING_COIN / 勇气之证, isinBag=空)
