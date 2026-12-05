服务端 44 行 / 官方 38 行，官方删 id 39..51（13 行）、新增 9,10,34..38（7 行）：涉及玩家持有物/兑换进度，world.json 对服务端多出的行 0 引用，但换表后旧行消失会影响潜在旧存档。按任务书只诊断不换，等 Muse 裁定。 | 模块 | 责任 | handler 数 | handler 行数 | 预估搬迁总行数 | C2S 主号段 | 批次 |
|---|---|---:|---:|---:|---|---:|
| `core/types.ts` | Ctx / Handler / ReqBody 与实体类型转发 | — | — | 143 | — | 0（已完成） |
| `core/router.ts` | msgId → handler 注册表（重复注册抛错） | — | — | 72 | — | 0（已完成） |
| `core/deps.ts` | ServerDeps 共享能力接口（纯类型） | — | — | 45 | — | 0（已完成） |
| `modules/auth.ts` | 登录/建角/重连/心跳/登录批/托管登录推 | 11 | 153 | ≈1,250 | 1-3,5,7,23,35,38-39,41,1344 | 5 |
| `modules/gm.ts` | GM 指令/调试/属性统计/主界面运维口 | 24 | 709 | ≈770 | 9,12,29-30,40,56-57,71,86-87,123,172,215,338,591,941,990,1051-1053,1364,1366,1368,1428 | 1 |
| `modules/social.ts` | 聊天/私聊/好友/黑名单/排行/名人堂/查看他人/邮件 | 50 | 722 | ≈750 | 25,151-155,251,264,351,355-356,359-360,362-363,371,373-378,380,391,413,621-622,624,1193,1771-1772,1851-1853,1866-1873,2121-2128 | 1 |
| `modules/activity.ts` | 节日/轮值/签到/战令/回归/基金/累充回执/平台活动 | 245 | 2,339 | ≈2,840 | 162,426-427,430,451-453,481-483,491-492,495-496,498,541,543,571,581-582,603-604,611,651-652,662-666,669-670,672-673,675-676,731-732,734-738,740-744,746,748-750,756-757,761,773,777,824,828,901-914,916-924,926-927,942-943,949,995,1011,1311,1313-1325,1328-1333,1335-1341,1343,1345-1350,1363,1371-1373,1431-1439,1441-1445,1450,1461,1471-1473,1481-1494,1513-1514,1521-1530,1533-1538,1571-1574,1576-1579,1581-1583,1585,1588,1651-1670,1689,1751-1755,1763,1857-1859,1861-1862,1881-1883,1886,1941-1942,2042,2044,2046-2047,2062-2064,2141-2149 | 3 |
| `modules/shop.ts` | 商店/拍卖/充值/礼包/基金/合成/宝箱/特权 | 91 | 1,180 | ≈1,470 | 102,161,163-164,166,169-171,221-224,226-229,474,476-477,493-494,739,771-772,775,778,811-812,821-823,825,829,931-932,991-992,994,996-997,1054,1061,1091-1093,1131-1132,1281-1289,1293-1299,1301-1302,1304,1361,1365,1367,1369,1381-1382,1415,1447-1448,1587,1611,1704,1762,1856,1863,1865,1969,2031-2032,2131-2134,2137-2138 | 2 |
| `modules/blacksmith.ts` | 铁匠铺：强化/锻造/分解/装备升级洗练/自动分解/货栈 | 27 | 864 | ≈900 | 51-54,58-64,66-69,72,501-504,561-562,564-565,681,685,688 | 2 |
| `modules/skill_talent.ts` | 技能/天赋/圣主/星图/沙漏/伙伴技能方案/佣兵/职业皮肤 | 52 | 647 | ≈670 | 27,124,182,190-192,196,198-199,934-936,944-948,974-975,1001-1007,1009-1010,1261-1265,1267-1269,1271-1272,1300,1591-1594,1601,1603-1606,1839-1841,2097 | 2 |
| `modules/bag_equip.ts` | 背包/银行/装备穿脱/坐骑/外观/幻化/圣痕/卡片/符文/宝石/神器 | 80 | 1,408 | ≈1,650 | 6,8,55,70,81-83,89,101,103,188-189,268,461,521,523,525-526,551-555,566-569,682-684,686-687,691-700,981-988,1961-1968,1970-1977,2071-2075,2077-2079,2081,2085-2089 | 3 |
| `modules/guild.ts` | 公会/公会战/矿场/长队/终极 BOSS/金帖/旗帜/跨服矿场 Hex | 148 | 1,615 | ≈2,000 | 187,209,231-233,237-241,243,245,247-250,253-254,256,258-259,262-263,265-267,269-277,279,281-285,1101-1112,1114-1123,1194,1405-1408,1410,1425,1427,1561-1565,1621-1622,1624-1634,1637-1639,1641,1773,1801-1802,1804-1814,1817-1819,1821,1823-1824,1951-1955,1981-1987,1992-1997,2000,2002,2006,2009-2010,2012-2021,2025-2026 | 3 |
| `modules/task.ts` | 任务/主线/支线/每日/新手/剧情推进 | 32 | 477 | ≈830 | 319,421-422,424-425,497,1171-1188,1312,1326-1327,1391,1393,1884,1887-1888 | 4 |
| `modules/fuben_room.ts` | 副本/房间/组队/团本/秘境/幻境/魔塔/年兽/奖励领取 | 165 | 1,956 | ≈2,450 | 200,203,214,217-218,301-314,316-317,320,322,324-332,334,337,339,341-343,346-348,431,701-707,709-710,712-721,723,726-727,730,752,781-787,789-798,801-805,950-951,1012-1013,1063,1071-1078,1080-1081,1164,1201-1203,1205-1213,1215-1216,1394,1401-1404,1413,1417-1418,1420,1422-1424,1426,1496-1500,1502,1512,1623,1642,1698,1786,1788-1790,1792,1803,1822,1833,1843,2051-2053,2091,2093-2096,2098-2102,2104-2105 | 4 |
| `modules/combat_scene.ts` | 场景/AI/移动/技能/复活/击杀/掉落/AOI/竞技场/战场/世界 BOSS/托管 C2S | 78 | 1,319 | ≈3,240 | 13-14,22,111,201,210-211,321,323,336,401-404,409-410,412,471-472,500,542,631-645,961-966,968-969,971-973,1141,1143,1145-1149,1151-1156,1159,1161,1163,1191-1192,1782,1784,1787,1793-1794,1831-1832,1834-1838,1842 | 4 |
| `modules/misc.ts` | 英雄羁绊/魔塔烤肉小游戏/MT/残差系统 | 62 | 663 | ≈720 | 1541-1553,1556,1681-1688,1690,1692,1694-1696,1699-1700,1702,1705,1711-1713,1721-1722,1724-1728,1901-1903,1905-1907,1909-1918,1920-1924 | 1 |

数字口径：`handler 行数` 按 handler 表项「本项起点 → 下一项起点」切片统计；`预估搬迁总行数` = handler 切片 + 该模块对应顶层辅助函数（含常量）+ 约 50 行模块样板（imports/register/表头）。全部 1065 个 handler 的行号与归属见 `docs/refactor-module-map.json` 的 `handlers[]`。

## 1. 全程铁律

1. **零行为变更**：只做代码搬运。禁止顺手修 Bug、禁止改协议字段名/号/顺序、禁止改数值与随机数、禁止改日志文案（日志顺序也尽量保持）。
2. **单模块独立提交**：一次只搬 1 个模块；搬完立刻跑该模块探针 + `check-coverage-hot` + `check-refactor-map`，全绿后独立 `git commit`，出错可单点回滚。
3. **防重复注册**：`router.on(msgId, fn)` 遇到重复 msgId **直接抛错**；`index.ts` 启动时还校验「router 与旧 handlers 表互斥」，同一号两边都有也抛错终止启动。
4. **分发路径唯一**：迁移期 `index.ts` 的 `ws.on(message)` 先查 router、未命中回退旧表；同一 msgId 永远不会走两条路。
5. **每 3 个模块**跑一次全量 `tools/acceptance.sh`（189 项）+ 四样本官服回放；不在中间批次跳过。

## 2. Stage 0 已完成的三件事

### 2.1 静态扫描门禁升级（server/src/**/*.ts）

新增 `tools/lib/server-src.mjs` 作为**唯一源码入口**：

- `serverSrcFiles()`：递归列出 `server/src/**/*.ts`（稳定排序）；
- `readServerSource()`：按文件拼接全文，不插入额外标记行，保持原有正则/needle 口径；
- `scanHandlerTable()` / `scanHandlerIds()`：只扫描声明了 `Record<number, Handler>` 的文件里「缩进 2 空格 + `123: (`」的表项——迁移后的 `modules/*.ts` 必须保留同一字面量布局，否则覆盖率会掉（棘轮会立刻红）；
- 下发点（`ctx.send(` / `sendAs(` / `ctx.push(` / `<x>.send(<id>,` / `<x>.push(<id>,` / `ackCode(ctx, <id>` / `ctx.ack(<id>`）正则与 `tools/coverage-hot.mjs` 原实现逐字一致。

改造清单（所有硬编码只读 `server/src/index.ts` 的位置）：

| 脚本 | 用途 |
|---|---|
| `tools/coverage-hot.mjs` | 热更表覆盖率测绘（handler 表 + 下发点） |
| `tools/check-coverage-hot.mjs` | 覆盖率棘轮门禁（captures 交叉校验也走同一 handler 集合） |
| `tools/coverage.mjs` / `tools/backlog.mjs` | 旧表覆盖度 / 待办清单 |
| `tools/check-proto-compat-full.mjs` | 协议差分（SECTION 3/4 读服务端 handler 与 send 字面量） |
| `tools/check-negcode-empty.mjs` / `check-empty-payload.mjs` / `check-r184-literals.mjs` / `check-cross42-guard.mjs` | 负码/空载荷/字面量/42 守卫的静态断言 |
| `tools/check-chathist.mjs` / `check-spring-donate.mjs` / `check-springreal.mjs` / `check-tantan.mjs` / `check-sweep.mjs` / `check-quickbar.mjs` / `check-tbcgate.mjs` / `check-gift3.mjs` / `check-yuanjing.mjs` | 各玩法「源码守卫」切片 |
| `tools/check-combatlog.mjs` / `check-coop-combat.mjs` / `check-coop-fuben.mjs` / `check-killreward.mjs` | 战斗/协作/击杀静态断言 |
| `tools/check-wallet-attrs.mjs` / `check-m4-tail-adapter.mjs` / `check-recharge-unit.mjs` / `check-gift2133-unit.mjs` / `check-tuoguanpersist.mjs` | 钱包属性/尾部适配/充值/礼盒/托管持久化 |

补充：`readHandlerTables()` 只拼接「声明了 handler 表」的文件（index.ts + modules/*.ts），供「handler 接线」类断言使用（`check-killreward` / `check-recharge-unit` / `check-wallet-attrs` 的接线与四键对称计数）。这样既能在迁移后看到模块文件，又不会把 `progress.ts / store.ts / recharge.ts` 里的同名函数定义或字面量算进来、改变原有口径。

改造前后口径对照（同一份代码、只换扫描入口）：

| 指标 | 改造前（index.ts only） | 改造后（server/src/**/*.ts） | 是否参与门禁 |
|---|---:|---:|---|
| handlers | 1065 | 1065 | 是（棘轮/表外号） |
| C2S handled | 1002 / 1007 | 1002 / 1007 | 是 |
| S2C sent | 822 / 846 | 822 / 846 | 是 |
| SEND_LITERAL_IDS | 1201 | 1201 | 否 |
| 带 body 下发号 | 1027 | 1028 | 否 |

唯一差异是 `paymisc.ts` 注释里出现了一次 `ctx.send(41, …)` 的文案，被判成「带 body 下发点」（41 不在任何 S2C 消费者集合里，不参与 s2cSent）。已在脚本注释与本文件记录；`VERDICT=COVERAGE_GATE_GREEN` 保持绿。

### 2.2 核心骨架（拆分的落点）

- `server/src/core/types.ts`（143 行）：`Ctx` 接口从 index.ts **原样**抽出，`Handler` / `ReqBody` 一并收口，并转发 `PlayerRecord / SceneInstance / SceneDrop / MonsterState / SceneTier` 类型；纯类型文件，Node type-stripping 后为空模块。
- `server/src/core/router.ts`（72 行）：`registerHandler(msgId, fn, origin)`、`registerHandlers(table, origin)`、`resolveHandler(msgId)`、`router.on/onAll/get`。重复 msgId、非法 msgId、非函数 handler 一律 `throw`（模块求值期即退出，杜绝新旧并存）。
- `server/src/core/deps.ts`（45 行）：`ServerDeps` 接口，收纳 `world / liveCtxs / send / push / ack / pushAttrs / enterMapAt / addItems / addItemsBag0 / pushMoney / broadcastRoom / broadcast / save`；纯类型，不 import 任何实现文件，从根上避免循环依赖。
- `index.ts` 接线（约 12 行）：分发改为 `resolveHandler(f.msgId) ?? handlers[f.msgId]`；`wss.on(connection)` 之前校验 router 与旧表互斥。router 当前为空，行为与改造前逐字节一致（已用 9381 端口启动验证 `listening`）。

### 2.3 清点结论与一处已知隐患

- 1065 个 handler 全部有唯一模块归属；每模块的号段、行号、行数在 `docs/refactor-module-map.json`。
- **重复键发现**：`1833` 在 handlers 表出现两次（第 9338 行 WorldBoss 红点、第 11775 行主界面 WorldBoss 红点）。JS 对象字面量 last-wins，**9338 那一段是死代码**。Stage 0 遵守「零行为变更」不删除；迁移 `combat_scene` 批次时必须只搬生效项（11775），并在 commit message 里注明。迁移后若两份都被搬进 router，启动会因重复注册直接失败——这正是防重复注册要拦住的事故。
- 其余 `7 / 23 / 248 / 265 / 633 / 997 / 1107 / 1154 / 1161 / 1348 / 1393 / 1394 / 1492 / 1502 / 1699 / 1755 / 1792 / 1836 / 1913 / 1969 / 1992` 的无包体白名单与表外下发白名单维持原样，不在本轮改动。

## 3. 各模块明细

依赖列来自 handler 体的实际调用统计（数字=命中 handler 数）；探针列只列真实存在的脚本。

### 3.1 `modules/gm.ts`（批次 1，最独立）

- 职责：GM 指令（发货币/道具）、GM 权限网段判定、属性统计、主界面运维口、死亡/强化版本查询等调试面。
- 体量：24 handler / 709 行；辅助面主要在 `gmisc.ts / charstate.ts / attrstat.ts / mainmanager.ts / mainuihand.ts`（index 侧样板很少）→ 预估 ≈770 行。
- 依赖：`world`(7)、`send/push/ack`(21/2/18)、`pushAttrs`(1)、`addItems`(1)、`pushBag0`(1)、`pushMoney`(2)。
- 探针：`node tools/check-gmisc.mjs`、`check-charstate.mjs`、`check-mainmanager.mjs`、`check-mainuihand.mjs`、`node tools/realdevice/rdcases/p2-gm.mjs`（真机 GM 侧）。
- 注意：handler 9 是 438 行巨型项，先原样切片；不要顺手整理其中的命令分支。

### 3.2 `modules/misc.ts`（批次 1）

- 职责：英雄羁绊、魔塔/烤肉/MT 小游戏、`hjx / adlw / zgzl` 等残差系统。
- 体量：62 handler / 663 行 + 少量 index 侧 helper → 预估 ≈720 行。
- 依赖：`world`(31)、`send/push/ack`(49/20/30)、`addItems`(1)。
- 探针：`check-herojiyuan.mjs`、`check-hjz` 族（`check-hjzc.mjs`）、`check-hjx.mjs`、`check-adlw.mjs`、`check-zgzl.mjs`、`check-kaorou.mjs`、`check-mt.mjs`、`check-mt-favor.mjs`、`check-tantan.mjs`。

### 3.3 `modules/social.ts`（批次 1）

- 职责：世界/私聊/公会频道聊天、历史会话、好友申请与删除、黑名单、在线状态、排行榜、名人堂、查看他人、邮件列表/详情/领取。
- 体量：50 handler / 722 行 + 聊天环 `chatHist*`、`lookupRows` 等 ≈19 行 → ≈750 行。
- 依赖：`world`(25)、`liveCtxs`(5)、`send/push/ack`(41/2/16)、`addItems`(2)。
- 探针：`check-a3social.mjs`、`check-social.mjs`、`check-socialstate.mjs`、`check-liaotian.mjs`、`check-chathist.mjs`、`check-chat-integrated.mjs`、`check-chat-routing.mjs`、`check-friend-apply.mjs`、`check-rank.mjs`、`check-hof.mjs`、`check-lookup.mjs`、`check-likedao.mjs`。
- 注意：邮件 151-155 与好友共用大量 Ctx 字段；聊天广播依赖 `liveCtxs`，需从 deps 注入，禁止直接 import index。

### 3.4 `modules/shop.ts`（批次 2）

- 职责：普通/神秘/战令商店、拍卖行、充值回执、礼包、累充/基金、合成、宝箱/藏宝、特权/尊享。
- 体量：91 handler / 1,180 行 + `auction* / rc* / bs* / pushCurrencyPack / pushMoneyAll` 等 ≈290 行 → ≈1,470 行。
- 依赖：`world`(52)、`send/push/ack`(83/10/57)、`addItems`(12)、`pushMoney`(1)、`pushAttrs`(1)。
- 探针：`check-auction-sync.mjs`、`check-recharge-unit.mjs` + `run-recharge-e2e.sh`、`check-gift2133-unit.mjs` + `run-gift2133-e2e.sh`、`check-gift3.mjs`、`check-zhanlingshop.mjs`、`check-magicbox.mjs` / `check-magicbox-1304.mjs`、`check-hecheng-e2e`、`check-treasure.mjs`、`check-smshopinfo.mjs`、`check-careerleichong.mjs`、`check-b4misc.mjs`、`check-paymisc.mjs`、`check-platad.mjs`、`check-fwdsp.mjs`。
- 注意：`rc*/bs*` 是充值与货币账本，迁移时保持函数体逐字不动；`pushMoneyAll/pushGoldAll` 会被其他模块调用，后续通过 deps 暴露而不是反向 import。

### 3.5 `modules/blacksmith.ts`（批次 2）

- 职责：装备升级/洗练/强化/锻造/重铸/分解/自动分解设置/货栈（huozhan）/沉山衬衣等装备养成入口。
- 体量：27 handler / 864 行 + `strengthLvOf / strengthVerPayload` 等 ≈33 行 → ≈900 行。
- 依赖：`world`(22)、`send/push/ack`(26/2/12)、`pushAttrs`(6)、`addItems`(2)、`pushBag0`(1)、`pushMoney`(5)。
- 探针：`check-strengthen.mjs`、`check-forge.mjs`、`check-forge-unit.mjs` + `run-forge-unit-e2e.sh`、`check-decompose.mjs`、`check-equiprandom.mjs`、`check-equipstat.mjs`、`check-huozhan.mjs`、`check-chenshan.mjs`、`check-zidongjinshi-unit.mjs`。

### 3.6 `modules/skill_talent.ts`（批次 2）

- 职责：技能升级/技能方案/天赋加点与重置/圣主（zhanlu）/星图/时空沙漏/伙伴技能方案/佣兵/职业皮肤引导。
- 体量：52 handler / 647 行 + `talent*/skill*` 等 ≈24 行 → ≈670 行。
- 依赖：`world`(33)、`send/push/ack`(47/7/30)、`pushAttrs`(1)、`addItems`(1)、`pushMoney`(4)。
- 探针：`check-talent.mjs`、`check-talent-echo.mjs`、`check-skillpreset.mjs`、`check-zhanlu.mjs`、`check-xingtu-sandclock.mjs`、`check-partner.mjs`、`check-partnerslot.mjs`、`check-yongbing.mjs`、`check-jobskin.mjs`。
- 注意：命运 Fate 16 个号（1521-1538）按实际依赖被归到 `activity`；若后续想跟技能侧合并，必须整族一次性搬，不能拆半。

### 3.7 `modules/bag_equip.ts`（批次 3）

- 职责：背包/银行、装备穿脱与对比、自动进食、坐骑、外观/幻化/全身幻化、圣痕、卡牌、符文、宝石、神器、藏宝。
- 体量：80 handler / 1,408 行 + `addItemToBag*/bagItemInfoOf/pushBag0/grantFwItem/pushMountInfo/CURRENCY_KEYS` ≈213 行 → ≈1,650 行。
- 依赖：`world`(61)、`send/push/ack`(79/21/42)、`pushAttrs`(6)、`addItems`(2)、`liveCtxs`(3)。
- 探针：`check-bank.mjs`、`check-wallet-attrs.mjs`、`check-slot-sync.mjs` + `run-slot-sync-e2e.sh`、`check-equip-slot.mjs` / `run-equip-slot-e2e.sh`、`check-equipcompare.mjs`、`check-baoshi.mjs` / `check-baoshi-e2e.mjs`、`check-shenqi.mjs` / `check-shenqicore.mjs`、`check-fuwen.mjs`、`check-huanhua.mjs`、`check-qshuanhua.mjs`、`check-waiguan.mjs`、`check-mounts.mjs`、`check-mountride.mjs`、`check-shenghen.mjs`。
- 注意：`addItemToBag*` 是全局入包口，被 task/activity/shop 复用；本批先搬 handler，入包函数留在 index 由 deps 暴露，等 `task` 批次再收口，避免一次跨模块改调用点。

### 3.8 `modules/activity.ts`（批次 3）

- 职责：春节/国庆/半周年/愚人节/劳动节/元旦新春/回流召回/周年寻宝、轮值活动（XunHuan/TBCLunZhi）、七日签到、战令、职业基金、累充、平台活动（QQ/微信/支付宝）、外域 WYHD、海归首杀、活动小游戏（钓鱼/整理）。
- 体量：245 handler / 2,339 行 + `zhanLingBody`(265)、`springGrantAwards`(44)、`nyClaimReward`(48)、`fishShopBuy`(45)、`afExchangeBuyHandler`(43)、签到/红点推送 ≈498 行 → ≈2,840 行。
- 依赖：`world`(98)、`send/push/ack`(222/25/130)、`pushAttrs`(4)、`addItems`(9)、`pushBag0`(3)、`pushMoney`(1)、`liveCtxs`(1)、`enterMapAt`(1)。
- 探针（按子族分批跑）：`check-activities.mjs`、`check-actpush.mjs` + `check-actpush-e2e.mjs`、`check-actpush7.mjs` + `check-actpush7-e2e.mjs`、`check-springfest.mjs` / `check-springdaily.mjs` / `check-springprize.mjs` / `check-springharm.mjs` / `check-springpeak.mjs`、`check-newyear-activity.mjs`、`check-labourday.mjs`、`check-eleven-activity.mjs`、`check-halfyear.mjs` / `check-halfyearcangpin.mjs`、`check-returnactivity.mjs` / `check-returnactivity2.mjs`、`check-zhaohui.mjs`、`check-aprilfools.mjs` / `check-april-remain.mjs`、`check-hgact.mjs` / `check-hgact-e2e.mjs`、`check-wyhd.mjs` / `check-wyhd2.mjs`、`check-dashiguan.mjs`、`check-haiwai.mjs`、`check-qiriqiandao.mjs`、`check-timegift.mjs`、`check-tbc.mjs` / `check-tbcgate.mjs` / `check-tbcminigame.mjs` / `check-tbcrank.mjs`、`check-tbclunzhi.mjs`、`check-lunzhi.mjs`、`check-xunlianying.mjs`、`check-fate.mjs`、`check-zhanqian.mjs` / `run-zhanqian-e2e`、`check-miscact.mjs`、`check-zhanling.mjs`、`check-careerleichong.mjs`、`check-platformactivities.mjs`、`check-qqhall.mjs`。
- 注意：这是最大模块。迁移时按「handler 号段整段切」而不是按活动名重排；`zhanLingBody` 265 行随战令 426/427/430 一起搬。

### 3.9 `modules/guild.ts`（批次 3）

- 职责：公会创建/申请/职位/捐献/技能/仓库/旗帜/日志、公会战（1101-1122）、跨服矿场与 Hex 战场（1981-2026）、公会长队（1621-1641）、终极 BOSS（1801-1824）、金帖、组队公会副本、公会 BOSS 与伤害榜。
- 体量：148 handler / 1,615 行 + `guildViews/mota*/broadcastGuild*/gl*Req/changeGuildRank` ≈379 行 → ≈2,000 行。
- 依赖：`world`(57)、`send/push/ack`(112/12/65)、`liveCtxs`(4)、`pushAttrs`(3)、`enterMapAt`(1)。
- 探针：`check-guild-war.mjs`、`check-guildboss.mjs`、`check-guildbossharm.mjs`、`check-guildmine.mjs`、`check-guildminehex.mjs`、`check-hexfield.mjs` / `check-hexmove.mjs` / `check-hexpush.mjs`、`check-guild-long.mjs` / `check-guildlong2.mjs` / `check-guildlongdmg.mjs`、`check-guildult.mjs`、`check-guildjintie.mjs` / `check-jintie.mjs`、`check-guildskill.mjs`、`check-guildsync.mjs` / `check-guild-sync.mjs`、`check-guildact.mjs`、`check-guildroompush.mjs`、`check-guilddonate.mjs`、`check-guild-evidence.mjs`、`check-guildmotarank.mjs` / `check-guildmotamore.mjs`、`check-zhantuan.mjs`。
- 注意：`guildViews` 与 `roomPayload` 存在互引，必须经 deps 注入；广播函数保留在 guild 模块内部，index 只在登录/断线时调用。

### 3.10 `modules/task.ts`（批次 4）

- 职责：任务接取/提交/放弃、每日任务、新手引导链、主线自动接取、剧情战斗推进（1391/1393）、任务奖励发放。
- 体量：32 handler / 477 行 + `grantReward(83) / acceptTaskCore(53) / autoAcceptMainlineTasks / pushProgressTasks / taskEnvOf / plot*` ≈324 行 → ≈830 行。
- 依赖：`world`(19)、`send/push/ack`(28/4/26)、`grantReward`(1)、`enterMapAt`(2)。
- 探针：`check-s4-task` 族（`run-s4-task-e2e.sh`）、`check-daily-task.mjs` / `run-daily-task-e2e.sh`、`check-hytask.mjs`、`check-plot.mjs`、`check-plot1395.mjs`、`check-xinshou.mjs`、`check-taskconditions.mjs`。
- 注意：`grantReward` 同时被 activity 用，先留在 index 由 deps 暴露；建议在 task 批次把它搬进 `task.ts` 后，activity 改调 deps（单独一个小 commit 验证）。

### 3.11 `modules/fuben_room.ts`（批次 4）

- 职责：副本列表/房间创建加入踢出、准备/开始/结算、组队与团本匹配、秘境/幻境/魔塔/年兽/大秘境、奖励领取（324/325/326/339）、视野与房间广播。
- 体量：165 handler / 1,956 行 + `fb* / fuben* / room* / broadcastCopyView* / maybeFubenClear(120)` ≈373 行 → ≈2,450 行。
- 依赖：`world`(27)、`send/push/ack`(101/13/70)、`liveCtxs`(5)、`enterMapAt`(1)、`addItems`(4)、`pushBag0`(1)、`broadcastRoom`(18)。
- 探针：`check-fuben-room.mjs`、`check-room-sync.mjs`、`check-team-fuben.mjs` / `check-teamfb.mjs` / `check-teamfuben721.mjs`、`run-teamfuben-unlock-e2e.sh`、`check-fubenflow.mjs`、`check-fubenclaim.mjs`、`check-fubenpush.mjs`、`check-fubenewai.mjs`、`check-actfuben.mjs`、`check-damijing.mjs`、`check-hjzc.mjs`、`check-huanjing.mjs`、`check-mota.mjs`、`check-copy-scene.mjs`、`check-coop-room.mjs`、`check-coop-fuben.mjs`、`check-muzhuang.mjs`、`check-fbfree-e2e`。
- 注意：`broadcastRoom` 被大厅/副本/公会多处调用，保留在 index 并由 deps 暴露，fuben 模块只调用不实现。

### 3.12 `modules/combat_scene.ts`（批次 4）

- 职责：移动/施法/复活/死亡、场景实例与 AOI、怪物 AI 与巡逻、击杀/掉落/归属、竞技场 PVP/跨服/排行、前线战场、世界 BOSS、托管 C2S（401-412）。
- 体量：78 handler / 1,319 行 + `sceneStep(276) / onMonsterDead(280) / playerTick(144) / spawnForMap(183) / enterMapAt(105) / aoiTopUp(104) / pushBuff(82)` 等 ≈1,771 行 → ≈3,240 行（最大模块）。
- 依赖：`world`(32)、`send/push/ack`(61/11/23)、`liveCtxs`(13)、`pushAttrs`(1)、`enterMapAt`(2)、`addItems`(1)、`pushMoney`(1)、`scene`。
- 探针：`check-combatlog.mjs`、`check-coop-combat.mjs`、`check-coop-drop.mjs`、`check-killreward.mjs` + `run-killreward-e2e.sh`、`check-arena-pvp.mjs` / `check-arena-rank.mjs` / `check-arena-signup.mjs`、`check-arenacross.mjs`、`check-battlefront.mjs`、`check-bfscene.mjs`、`check-worldboss.mjs`、`check-tuoguan404.mjs` / `check-tuoguan407.mjs` / `check-tuoguanex.mjs` / `check-tuoguanstate.mjs` / `check-tuoguanpersist.mjs`、`check-scene-instance.mjs`、`check-m1a.mjs` / `check-m1a-e2e`、`check-transferinfo.mjs`。
- 注意：**本模块是死重复键 1833 的所在地**：只搬生效的 11775 版本，死代码在迁移 commit 中一并删除并说明（删除的是不可达分支，行为不变）；若保留两份，router 会拒绝启动。`sceneStep/onMonsterDead` 等大函数建议先整函数平移、不做拆分。

### 3.13 `modules/auth.ts`（批次 5，最后搬）

- 职责：登录校验/建角/重连握手/心跳、C2S_3 进角色、登录批推送（S2C_49/货币/背包/技能/红点等）、托管登录态补推、冷启动 1344 标记。
- 体量：11 handler / 153 行 + `enterRole(228) / pushExtend(281) / noteEmpty0(215) / pushVersionInfo(54) / scheduleLoginBatch(49) / pushSkills(45)` 等 ≈1,095 行 → ≈1,250 行。
- 依赖：`world`(4)、`send/push/ack`(7/—/2)；实际还会调用 `enterMapAt` 与大部分 push*（通过 deps 注入）。
- 探针：`check-hot-client.mjs`、`check-hot-login-extend.mjs`、`check-versioninfo-evidence.mjs`、`check-savefix.mjs`、`node tools/realdevice/rdcases/p1-basic.mjs`。
- 注意：auth 放最后，因为 `enterRole` 里的登录批会调用各模块的 push*；等其它模块的 deps 面稳定后再搬，可避免反复改签名。`pushExtend(281)` 与 `noteEmpty0(215)` 也随这一批走。

## 4. 迁移节奏（Stage 1+）

| 批次 | 模块（顺序） | 批次后必跑 |
|---|---|---|
| 1 | gm → misc → social | 全量 `tools/acceptance.sh` + 四样本回放 |
| 2 | shop → blacksmith → skill_talent | 全量 + 回放 |
| 3 | bag_equip → activity → guild | 全量 + 回放 |
| 4 | task → fuben_room → combat_scene | 全量 + 回放 |
| 5 | auth（收口） | 全量 + 回放 + index.ts ≤400 行检查 |

单个模块的标准动作（每一步都可单独回滚）：

1. `mkdir modules` 后新建 `modules/<name>.ts`，导出 `register<Name>(deps: ServerDeps)`，内部保留**同样的字面量表布局**：
   ```ts
   const handlers: Record<number, Handler> = {
     123: (d, ctx, uuid) => { /* 原样切片 */ },
   };
   export function registerGm(deps: ServerDeps): void { registerHandlers(handlers, "modules/gm.ts"); }
   ```
   `Record<number, Handler>` 这行注解不能省：覆盖率扫描器靠它识别 handler 表。
2. 从 index.ts 的 handlers 表删除同一批 msgId（用 `docs/refactor-module-map.json` 的 ids 清单对照）。清单**不需要改**：这些 id 只是换了文件，`check-refactor-map` 会自动从 modules/*.ts 扫到；如果它报 missing，说明切片没贴进模块的 handler 表（或忘了 `Record<number, Handler>` 注解）。
3. 跑该模块探针（见 3.x）+ `node tools/check-coverage-hot.mjs` + `node tools/check-refactor-map.mjs` + `node tools/check-proto-compat-full.mjs`。
4. `git add -A && git commit -m "r324 S0: move <name> module (N handlers) out of index.ts, zero behavior change"`。

回滚：每个模块一个独立 commit，`git revert <sha>` 即可；不要在同一 commit 里混两个模块。

## 5. 验收命令（Stage 0 已执行）

```bash
# 启动（HOT 9100 / OLD 19100，世界副本独立，TRAFFIC_LOG 必须在 /workspace/.tmp 下）
PORT=9100 PROTO_DIR=hot PROTO_DROP_AUDIT=1 WORLD_FILE=/workspace/.tmp/<dir>/world-hot.json \
  TRAFFIC_LOG=/workspace/.tmp/<dir>/hot-traffic.jsonl node server/src/index.ts
PORT=19100 WORLD_FILE=/workspace/.tmp/<dir>/world-old.json \
  TRAFFIC_LOG=/workspace/.tmp/<dir>/old-traffic.jsonl node server/src/index.ts

node tools/check-coverage-hot.mjs          # 覆盖率棘轮 → COVERAGE_GATE_GREEN
node tools/check-proto-compat-full.mjs     # 协议差分 → PROTO_COMPAT_FULL_OK
node tools/check-refactor-map.mjs          # 拆分清单一致性 → REFACTOR_MAP_OK
bash tools/acceptance.sh                   # 189 项全量 → ACCEPTANCE_ALL_GREEN
bash tools/run-official-replay-all.sh      # 四样本官服回放（acceptance 已单列 official_replay）
```

Stage 0 结果记录：

- 启动：`PORT=9381` 冷启动日志出现 `listening 0.0.0.0:9381`（无 router 注册时行为不变）。
- `check-coverage-hot`：`PASS TABLE_SIZE / DEAD_SENDS / C2S_RATCHET 1002>=998 / S2C_RATCHET 822>=807 / BODYLESS_HANDLERS / CAPTURED_C2S_HANDLED` → `VERDICT=COVERAGE_GATE_GREEN`。
- `check-refactor-map`：`REFACTOR_MAP_OK handlers=1065 modules=13`。
- `check-proto-compat-full`：`VERDICT=PROTO_COMPAT_FULL_OK blocked_signals=0`。
- TS 校验：`stripTypeScriptTypes` 覆盖 `server/src/**/*.ts` 196/196 通过；`tsc --noEmit` 对 `core/*.ts` 零错误（仅 `playerview.ts` 4 处历史错误）。
- `acceptance.sh`：`SUMMARY pass=189 fail=0` → `ACCEPTANCE_ALL_GREEN`（日志 `/workspace/.tmp/r-stage0/acc2/acceptance.out`）。首轮 `acc/` 曾因扫描口径把 `progress.ts/recharge.ts` 的定义算进「handler 接线」断言而红 3 项（killreward/recharge/wallet），修正为 `readHandlerTables()` 后全绿。
- `relay_chain` 环境说明：该探针默认连宿主 relay（`ws://192.168.1.36:9100`）。本轮实测宿主 relay 的转发目标已漂移——连接没有到达本容器 9100（服务端日志里没有对应的 C2S_1），属环境问题而非代码回归；用 `RELAY_URL=ws://127.0.0.1:9100` 直连本服复跑为 `PASS relay-chain`。全量验收因此以 `RELAY_URL=ws://127.0.0.1:9100` 运行，其余 188 项不受影响。

## 6. 风险与边界

1. **扫描器识别规则**：模块里的 handler 表必须继续用「缩进 2 空格 + `123: (`」且文件含 `Record<number, Handler>`；换成 `router.on(123, …)` 逐个注册虽然更清晰，但会让覆盖率扫描看不见这批号（棘轮掉 = 立刻红）。若确需 `router.on`，必须先把扫描器扩展为识别该调用形态，再迁移。
2. **注释误命中**：静态下发点扫描按字面量匹配，源码注释里写 `ctx.send(123, …)` 会被计入。拆分时不要在模块注释里写完整的 `ctx.send(<数字>,` 片段（已有 `paymisc.ts:191` 一处历史命中，只影响 body 统计，不影响门禁）。
3. **重复键**：迁移后 router 会拒绝重复号。1833 的双份定义必须在 combat_scene 批次处理（删除不可达的一份），不能带进新模块。
4. **依赖方向**：只允许 `modules -> core <- index`；模块之间不得互相 import。共享行为一律进 `ServerDeps`，由 index 在启动时构造一次。
5. **大模块**：activity ≈2,840 行、combat_scene ≈3,240 行仍偏大；Stage 1 完成后如仍难维护，可再按「节日活动 / 常驻活动」「战斗 / 场景」二次拆分，但不在本轮范围。
6. **TypeScript 校验口径**：仓库没有 tsconfig、也没有 tsc 依赖，运行期靠 Node type-stripping。Stage 0 实际执行了两层校验：
   - `node:module` 的 `stripTypeScriptTypes` 对 `server/src/**/*.ts` 全部 196 个文件通过（0 个不可擦除语法）；
   - `npx -p typescript@5.7.3 tsc --noEmit --allowImportingTsExtensions --module nodenext --moduleResolution nodenext --target es2022 --skipLibCheck --types node` 对新增的 `core/types.ts / core/router.ts / core/deps.ts` 零错误（输出里仅剩 `playerview.ts` 的 4 处历史错误，与本次改动无关）。
   后续模块继续遵守「只写可擦除语法」，不引入 enum/namespace；若要上 tsc 门禁，应另起一轮先修 `playerview.ts` 的历史错误。

## 7. 附：机读清单结构

`docs/refactor-module-map.json`：

- `modules.<name>.{handlerCount, handlerLines, ids[], ranges[]}`：13 个模块的汇总与完整号表；
- `handlers[]`：`{ id, module, line, lines }`，按 msgId 升序，`line` 为当前 index.ts 行号（迁移后应更新）；
- `duplicateHandlerIds[]`：当前发现的重复键（1833：9338 死代码 / 11775 生效）。

`tools/check-refactor-map.mjs` 保证清单与代码双向一致：清单里不能有源码不存在的号，源码里的 handler 也不能漏登记。

## 8. Batch 1 执行记录（gm / misc / social，2026-12-04）

| 模块 | commit | handler | 模块行数 | 迁移后 index.ts |
|---|---|---:|---:|---:|
| `modules/gm.ts` | `5d0bdf8` | 24 | 798 | 19,293 |
| `modules/misc.ts` | `0fa3542` | 62 | 703 | 18,635 |
| `modules/social.ts` | `5194671` | 50 | 779 | 17,920 |
| README 刷新 / 接线门禁 | `f5d8ffc` / `3f34748` | — | — | — |

- 验收：`stripTypeScriptTypes` 200/200；`COVERAGE_GATE_GREEN`（c2s 1002/1007、s2c 822/846、handlers 1065、sends 1201）；`REFACTOR_MAP_OK handlers=1065 modules=13`；`PROTO_COMPAT_FULL_OK blocked_signals=0`；`acceptance.sh` **189/189**；四样本回放 **4/4**（s1 / 1948 / relogin / 1902）。
- `1833` 重复键按计划未动，仍留到 `combat_scene` 批次处理。

### 8.1 本批定型的两条手法

1. **处理器体逐字搬运**：按行切片搬运，搬完逐行与迁移前 `index.ts` 比对（gm 709 / misc 663 / social 722 行，差异 0）。
2. **共享能力注入，不改写调用点**：模块顶部声明 `let world = null as unknown as ServerDeps['world'];` 一类绑定，`register(deps)` 里统一赋值；处理器体保持 `world.xxx()` / `ackCode(...)` 原样。
   - 不用 `D.` 前缀改写的原因：会改到处理器体，且打红两条源码守卫探针（`check-negcode-empty` 的 1917、`check-chathist` 的 351）。

### 8.2 新增门禁 `tools/check-modules-wiring.mjs`

`index.ts` 顶层符号 ∩ 模块体（去注释/字符串）引用 → 必须已 import 或已注入绑定，否则红。

本批它抓到的真实事故：`social` 154 的 `...mailClaimItems(ctx, m)` 属**展开调用**，被切片脚本的 `(?<![\w.$])` 正则当成属性访问漏掉，启动与静态门禁都不报，只有真跑到「一键领取」才 `ReferenceError`（`s3_items_e2e` 首轮因此红）。修法是补绑定，防法是本门禁（已验证「删绑定→红、还原→绿」）。

### 8.3 `core/deps.ts` 扩容

新增 22 个字段：gm 14 个（`ackCode countItem consumeItems pushItemStock bagItemInfoOf pushBag0 grantFwItem addItemToBag pushMoneyAll pushGoldAll equipLvOf revivePlayer armGuaJiStop motaTickNotice`）、misc 3 个（`grantSignItems springGrantAwards krChallengeReqOf`）、social 5 个（`broadcastGuildState claimMail ctxsOfPlayer lookupRows mailClaimItems`）。

### 8.4 后续批次的注意

- **可变 `let` 状态不能按值绑定**：注入绑定是 `register` 时的快照；像 `lastRawIds` 这种会被 index 重新赋值的变量，模块里必须经 deps 访问器读取，不能直接绑定（本批三个模块未用到）。
- 每个模块搬完跑：`check-modules-wiring` + 模块专项探针 + `check-coverage-hot` + `check-refactor-map` + `check-proto-compat-full`；满 3 个模块再跑全量 `acceptance.sh` + 四样本回放。

## 9. Batch 2 执行记录（shop / blacksmith / skill_talent，2026-12-04）

| 模块 | commit | handler | 模块行数 | 迁移后 index.ts | deps.ts 行数 |
|---|---|---:|---:|---:|---:|
| `modules/shop.ts` | `63bf1b2` | 91 | 1,342 | 16,772 | 135 |
| `modules/blacksmith.ts` | `103d91d` | 27 | 1,024 | 15,867 | 146 |
| `modules/skill_talent.ts` | `5a9f569` | 52 | 754 | 15,237 | 153 |

- `index.ts`：17,920 → **15,237**（本批 -2,683）；从 Stage 0 算起 **19,974 → 15,237（-4,737）**。
- `core/deps.ts`：104 → 153 行（本批 +22 个显式字段，全部带类型、无 `any`）：shop 14（`addCangPinItem auctionAll auctionMine auctionPage broadcastAuction b4Commit dailyPush pushRedPoint pushWalletAll rcCountOf rcPushRechargeOk rcWalletCommit zunXiangIds takeLastRawIds`）、blacksmith 5（`noteColdStart pushForgeEcho pushMountInfo strengthLvOf strengthVerPayload`）、skill_talent 3（`hjViewPlayer loginSkillList scenePeersOf`）。
- 逐字校验（模块内 handler 文本 vs 迁移前 `HEAD:index.ts`）：shop 1,066 行、blacksmith 822 行、skill_talent 570 行，差异 **0**，唯一例外见 9.1。
- 注册集核对：shop 91/91、blacksmith 27/27、skill_talent 52/52，无漏号无串号；`MODULE_WIRING_OK modules=6`。

### 9.1 唯一一处两行的等价改写（997）

`997`（福文福利领取）读的是 `index.ts` 帧解析器维护的 `lastRawIds`，原实现两行：`const id = lastRawIds[0] ?? '';` / `lastRawIds = [];`。

- 不能按值绑定：`lastRawIds` 是被 index **重新赋值**的 `let`，模块绑定只是 register 时刻的快照 —— 之后永远读到注册时那份空数组，997 会恒 `-1`（功能坏，但不报错）。
- 模块也改不到 index 的变量（跨文件无可变引用），所以抽成 deps 访问器 `takeLastRawIds(): string[]`（实现 `() => { const v = lastRawIds; lastRawIds = []; return v; }`）。
- 模块里只改一行：`const id = takeLastRawIds()[0] ?? '';`（原「取首元素 + 清空」合并成一次原子调用，语义等价），其余行逐字不动。
- 已登记在 `modules/shop.ts` 头部注释、本节与提交说明，便于复核。

### 9.2 本批踩到的三个真实坑

1. **import 别名不能丢**：`index.ts` 用 `import { zunxiangPayload as zunxiangListPayload } from './platad.ts'`。生成器起初按本地名直写 `import { zunxiangListPayload }`，服务端**启动即死**（`does not provide an export named`），验收第一项就红。现在按「原始名 as 本地名」生成。
2. **导出名要 PascalCase 转写**：`skill_talent` 直拼成 `registerSkill_talent` 时，`run-talent-e2e.sh` 报「服务端启动失败」——`static import` 阶段就失败，报错点离真因很远。
3. **容器里 `pgrep -x node` 查不到服务进程**（进程 comm 是 `MainThread`），要扫 `/proc/*/cmdline`；且 kill 循环里的匹配串会出现在自己的 `bash -c` 命令行里，必须先排除 `$$`，否则把自己杀掉（本轮实测两次：一次返回 null、一次被 SIGTERM 直接中断）。

### 9.3 探针口径（别把「裸跑红」当回归）

- **权威跑法是 acceptance 里的包装脚本**：`run-forge-unit-e2e.sh`（内含 strengthen 42 项 + decompose 25 项 + forge unit/e2e，**27/27**）、`run-equipstat-e2e.sh`（**19/19**）、`run-talent-e2e.sh`（unit 25 + e2e 16 全绿）、`run-recharge-e2e.sh`、`run-magicbox1304-e2e.sh`。它们自己造夹具、自己起隔离端口。
- 裸跑 `check-forge.mjs` / `check-forge-unit.mjs --unit` / `check-equipstat.mjs` / `check-decompose.mjs`（e2e） 在现存 `server/data/world.json` 上本就是红的（36/38、13/27、`slot` 空指针、7/14）。已在基线 worktree（`207df3d`）复跑同一批命令，**结果逐项一致** —— 与搬迁无关。
- 同为基线既有红、且不在 acceptance 内：`check-b4misc.mjs`（`HalfYearTaskData.txt` 已随数据更新存在，「缺表放行」前置不成立）、`check-actpush.mjs`（J11）、`check-guildskill.mjs`（默认按 OLD 表连 9100，需自备 OLD 服）。
- **验收期间不要手动跑探针**：本轮第一次 acceptance 的 `player_menu` 红，就是并发跑了 `check-guild-sync` / `check-fuben-room` 把共享 HOT 服的公会态搅了；`tuoguanpersist` 那次红是同机负载下的定时器竞态（单独复跑 19/19 绿）。

### 9.4 本批新增的门禁修正

`tools/check-slot-sync.mjs` 的两条源码守卫原先只读 `index.ts`；`51/52` 搬到 `modules/blacksmith.ts` 后随即假红（`slot_sync_unit` / `slot_sync_e2e` 2 项）。修法：源码守卫把 `server/src/modules/*.ts` 一并纳入扫描（守卫用的源码文本改成「index.ts + modules/*.ts」拼接），语义不变、覆盖面反而更全。`SLOT_SYNC OK pass=40 fail=0`。

### 9.5 本批门禁结果

- `stripTypeScriptTypes`：203/203（含 6 个模块）。
- `COVERAGE_GATE_GREEN`：c2s 1002/1007 gap 5、s2c 822/846 gap 24、handlers **1065**、sends 1201 —— 与 Batch 1 完全一致。
- `REFACTOR_MAP_OK handlers=1065 modules=13`（`gm=24 social=50 shop=91 blacksmith=27 skill_talent=52`）；`PROTO_COMPAT_FULL_OK blocked_signals=0`；`NEGCODE_EMPTY 162/162`；`EMPTY_PAYLOAD 20/20`；`MODULE_WIRING_OK modules=6`。
- `acceptance.sh`：**189/189 `ACCEPTANCE_ALL_GREEN`**。前两次全量分别红在 2 项：第一次是并发手动探针搅动共享 HOT 服公会态（player_menu）+ 同机负载下的 tuoguanpersist 定时器竞态（单独复跑 19/19 绿），第二次是 slot-sync 源码守卫未覆盖 modules/，均已定位并修正。
- 四样本官服回放：**`OFFICIAL_REPLAY_ALL_GREEN pass=4 fail=0 profiles=s1 1948 relogin 1902`**。
- `1833` 重复键仍未动，留给 `combat_scene` 批次。

## 10. activity 拆分（recharge_gift 61 + activity 184，r324 Batch 3A 前置）

245 个 handler 一次搬会让单模块过大，且把两类完全不同的东西混在一起：**付费面**（充值/首充/累充/VIP/尊享/限时礼包/战令/基金/购买次数）与**玩法面**（日常、签到、节日兑换/排行/抽奖/寻宝）。

拆分判据（可复核、可重跑）：按**客户端消费模块名**分类 —— 一个号只要被下列任一模块引用就归 `recharge_gift`：

`Recharge|ChongZhi|ShouChong|LeiChong|ZunXiang|Vip|LiBao|Gift|Pass|JiJin|Fund|ZhanLing|BuyCount|YueKa|TeQuan|LimitGift|LimitTimeGift|FirstCharg|TotalCharg|Shop`

其余归 `activity`。落地前抽查过语义：736（春节战令）落 `p.springPass` 购买态、491（基金）落 `boughtFund`、603（限时礼包）走 HOT 付费路径、666（鱼店）注释写「真实化只在 HOT 付费路径生效」——与规则一致。

| 模块 | handler | 号段（ranges） |
|---|---:|---|
| `recharge_gift` | 61 | 426-427 430 491-492 498 603-604 666 672-673 675-676 734-737 744 756-757 903-906 918-919 921-922 995 1313-1316 1318 1433-1434 1436-1437 1439 1483-1484 1486-1487 1489 1527-1530 1573-1574 1576-1577 1588 1666 1751-1752 1763 2145-2148 |
| `activity` | 184 | 余下 184 个（162/451-453/481-483/495-496/541/543/571/581-582/611/651-652/662-665/669-670/731-732/738-743/746-750/761/773-777/824-828/901-902/907-913/923-924/942-943/949/1011/1311/1317/1319-1330/1335-1350/1363/1371-1373/1431-1432/1435/1438/1441-1445/1450/1461/1471-1473/1481-1482/1485/1488/1490-1494/1513-1514/1521-1526/1531-1538/1571-1572/1578-1585/1651-1670/1689/1753-1755/1861-1862/1881-1886/1941/2042-2047/2062-2064/2141-2144） |

同步改动：`docs/refactor-module-map.json`（modules 13 → 14、handlers[].module 逐号改挂）、`tools/check-refactor-map.mjs` 的 `MODULES` 常量、`docs/STATUS.md` 的进度表。门禁 `REFACTOR_MAP_OK handlers=1065 modules=14`。

## 11. Batch 3A 执行记录（bag_equip / guild，r324）

前置：`activity`（245）已按「客户端消费面」拆成 `recharge_gift`（61）+ `activity`（184），模块数 13 → 14（见 §10）。

| 模块 | commit | handler | 模块行数 | 迁移后 index.ts | deps.ts 行数 |
|---|---|---:|---:|---:|---:|
| `modules/bag_equip.ts` | `35c70d9` | 80 | 1,559 | 13,863 | 184 |
| `modules/guild.ts` | `f7a7c90` | 148 | 1,890 | 12,274 | 212 |

- `index.ts`：15,237 → **12,274**（本批 -2,963）；Stage 0 起 **19,974 → 12,274（-7,700，-38.5%）**。
- `core/deps.ts`：153 → 212 行（本批 +28 个字段：bag_equip 15、guild 13，全部显式类型、无 `any`）。
- 逐字校验（对上一提交的 `HEAD:index.ts`）：bag_equip 1,300 行（唯一例外 89，见下）、guild 1,423 行（差异 0）。
- 模块进度：**8 / 14**（534 / 1065 handler，50.1%）。

### 11.1 第二处 `lastRawIds` 例外（89 批量分解）

`89` 与 997 同源：原实现 `const rawIds = lastRawIds; lastRawIds = [];`。同样不能按值绑定，改成 `const rawIds = takeLastRawIds();`（取整个数组后清空，语义等价）。这是全仓最后一处直接读 `lastRawIds` 的 handler，其余号不受影响。

### 11.2 新增坑：导出名与既有导出冲突

`guild` 模块按规范导出 `registerGuild`，但 `index.ts` 已经从 `guildsync.ts` 引入了同名函数 ⇒ 启动即 `Identifier 'registerGuild' has already been declared`（`node --check` 也拦不住跨文件重名，只有真启动才炸）。修法：模块导出改 `registerGuildHandlers`，并在文件头写明原因；该条已写进 `AGENTS.md §2.6`。

### 11.3 探针口径补充

- `check-bank`：本树 35/39，**基线（`0c9c324`）同样 35/39**，红在「551 存入 bag=6 / slot 全局序号」「555 清空页 del+add」四项 —— 依赖 `world.json` 里的仓库页解锁态，属夹具既有红，非回归。
- `check-guildskill`：默认按 OLD 表连 9100，需自备 OLD 服（`TABLE=old PORT=19100`）；不在 acceptance 套件内。
- 其余 guild/bag 专项全绿：`check-guild` / `check-guildmine` / `check-guildboss` / `check-guildwar` / `check-guild-long` / `check-guildlong2` / `check-guildlongdmg`(37/37) / `check-guildroompush` / `check-guildjintie` / `check-guilddonate`(34/34) / `check-baoshi-e2e`(59/59) / `check-slot-sync`(71/71) / `check-equip-slot`(24/24) / `check-equiprandom`(16/16) / `check-equipcompare` / `check-quickbar` / `check-decompose` / `check-baoshi`(84/84)。

### 11.4 本批门禁结果

- `stripTypeScriptTypes`：205/205（含 8 个模块）。
- `COVERAGE_GATE_GREEN`：c2s 1002/1007、s2c 822/846、handlers **1065**、sends 1201。
- `REFACTOR_MAP_OK handlers=1065 modules=14`；`PROTO_COMPAT_FULL_OK blocked_signals=0`；`MODULE_WIRING_OK modules=8`。
- `acceptance.sh`：**189/189 `ACCEPTANCE_ALL_GREEN`**。
- 四样本回放：**`OFFICIAL_REPLAY_ALL_GREEN pass=4 fail=0 profiles=s1 1948 relogin 1902`**。
## 12. Batch 3B 执行记录（recharge_gift / activity，r325）

前置：`activity`(245) 已按「客户端消费面」拆成 `recharge_gift`(61) + `activity`(184)（见 §10）。

| 模块 | commit | handler | 模块行数 | 迁移后 index.ts | deps.ts 行数 |
|---|---|---:|---:|---:|---:|
| `modules/recharge_gift.ts` | `0db90dc` | 61 | 755 | 11,644 | 235 |
| `modules/activity.ts` | `ec067d5` | 184 | 2,002 | 9,948 | 242 |

- `index.ts`：12,274 → **9,948**（本批 -2,326）；Stage 0 起 **19,974 → 9,948（-10,026，-50.2%）**。
- `core/deps.ts`：212 → 242 行（本批 +10 个字段，全部显式类型、无 `any`）。
- 逐字校验（模块内 handler 文本 vs 上一提交的 `HEAD:index.ts`）：recharge_gift 640 行、activity 1,702 行，差异 **0**（无例外；本批没有第三处 `lastRawIds`）。
- 注册集核对：recharge_gift 61/61、activity 184/184，无漏号无串号；`MODULE_WIRING_OK modules=10`。
- 模块进度：**10 / 14**（779 / 1065 handler，73.1%）。

### 12.1 deps 扩容（10 个字段）

- recharge_gift 7：`fundRows boughtFund zhanLingBody fishShopBuy nyClaimReward springBag0Snapshot springPushBag0Spend`
- activity 3：`afExchangeBuyHandler pushHgReady pushQdInfo`

### 12.2 新坑：嵌套模板字符串让标识符扫描失真

生成器靠「去注释/去字面量」后的文本扫标识符来定 deps。原实现一遇反引号就整段跳到下一个反引号，嵌套模板（如 `` `${t}x${c}` ``）里的 `${t}` 会以代码片段形式露出来，`t`/`c` 被误判成 index.ts 顶层符号，生成器直接报 `UNKNOWN IDENTIFIERS: t x3`。

修法：改成「保长度空白化」扫描器 —— 模板里的 `${…}` 递归按表达式处理（内部字符串/注释照样清空），字面量内容不再泄进代码区；另补一条 `([a, b]) => …` 数组解构形参的声明规则。判据是生成结果里 import/deps 清单与 `check-modules-wiring` 一致。

### 12.3 探针口径（基线既有红，非回归）

基线用 `6aeaf9f` 的独立 worktree（补 `node_modules` 软链 + `server/data` 副本，否则服务起不来）同命令复跑，结果逐项一致：

| 探针 | 当前树 | 基线 `6aeaf9f` |
|---|---|---|
| `check-april-remain` | 24/28 | 24/28 |
| `check-wyhd` | 12/13 | 12/13 |
| `check-springpeak` | 19/22 | 19/22 |
| `check-haiwai` | 12/13 | 12/13 |
| `check-xunlianying` | 21/35 | 21/35 |
| `check-returnactivity2` | 27/28 | 27/28 |
| `check-daily-task` | 抛错（`dailytask.ts:56 dailyHydOf`） | 同错 |

- `check-actpush`（J11）、`check-b4misc`、`check-bank` 35/39 等既有红沿用 §9.3 / §11.3 的结论，本批未动。
- `coop_combat` / `coop_fuben` 属**共享服状态 + RNG 抖动**：全量首轮各红 1 项（掉落 S2C_18 双方可见 / 清光 Boss 结算 202+318+728），新起干净服单跑 6/6、13/13 全绿；同一轮里并发跑两次 `coop_fuben` 会退化成 10/13（互相抢同一只 Boss）。验收期间严禁并发探针这条（AGENTS §1.3）对它尤其成立。

### 12.4 本批门禁结果

- `stripTypeScriptTypes`：207/207（含 10 个模块）。
- `COVERAGE_GATE_GREEN`：c2s 1002/1007、s2c 822/846、handlers **1065**、sends 1201。
- `REFACTOR_MAP_OK handlers=1065 modules=14`；`PROTO_COMPAT_FULL_OK blocked_signals=0`；`MODULE_WIRING_OK modules=10`。
- `acceptance.sh`：**189/189 `ACCEPTANCE_ALL_GREEN`**（第二轮干净服；首轮 187/189 的两项见 §12.3）。
- 四样本回放：**`OFFICIAL_REPLAY_ALL_GREEN pass=4 fail=0 profiles=s1 1948 relogin 1902`**。

### 12.5 全量验收两轮记录

| 轮次 | 结果 | 红项 | 处置 |
|---|---|---|---|
| 第 1 轮（`/workspace/.tmp/b3b/acc`） | 187/189 | `coop_combat`（掉落 S2C_18 双方可见）、`coop_fuben`（清光 Boss 结算 202+318+728） | 新起干净服单跑 6/6、13/13 全绿 → 判「共享服状态 + RNG 抖动」，非回归 |
| 第 2 轮（`/workspace/.tmp/b3b/acc3`，全新 HOT/OLD + 全新 world 副本） | **189/189 `ACCEPTANCE_ALL_GREEN`** | 无 | 收尾基准 |

复跑命令（本轮实跑）：`RELAY_URL=ws://127.0.0.1:9100 HOT_PORT=9100 OLD_PORT=19100 LOG_DIR=/workspace/.tmp/b3b/acc3 bash tools/acceptance.sh`；回放 `REPLAY_LOG_DIR=/workspace/.tmp/b3b/replay bash tools/run-official-replay-all.sh`。
## 13. Batch 4A 执行记录（task / fuben_room，r326–r327）

| 模块 | commit | handler | 模块行数 | 迁移后 index.ts | deps.ts 行数 |
|---|---|---:|---:|---:|---:|
| `modules/task.ts` | `9377228` | 32 | 582 | 9,470 | 254 |
| `modules/fuben_room.ts` | `ed07da3` | 165 | 2,244 | 7,545 | 316 |

- `index.ts`：9,948 → **7,545**（本批 -2,403）；Stage 0 起 **19,974 → 7,545（-12,429，-62.2%）**。
- `core/deps.ts`：242 → 316 行（+34 字段：task 5、fuben_room 29，全部显式类型、无 `any`）。
- `core/types.ts`：143 → 152 行（`SpawnPoint` 从 index.ts 移入，纯类型；index.ts 改为 import type）。
- 逐字校验：task 484 行、fuben_room 1,950 行，差异 **0**（fuben_room 的 1833 见 13.2）。
- 注册集核对：task 32/32、fuben_room 165/165；`MODULE_WIRING_OK modules=12`。
- 模块进度：**12 / 14**（976 / 1065 handler，91.6%）。

### 13.1 fuben_room ↔ combat_scene 边界（搬迁前梳理）

两个模块的 handler 依赖集合（生成器实测）交集 **13 个**，全部经 `core/deps.ts` 注入，两边都不 import 对方：


### 22.7 r342 Batch 9A 实际执行（P5-1 = 22.1.4 S1）

- **结果**：`ServerDeps` 153 → **113** 字段（−40 = 8 死 dep + 32 单模块字段）；`core/deps.ts` 367 → **276** 行（−91）；`server/src/index.ts` 6,061 → **5,351** 行（−710）；`modules/**` +776/−73。`node tools/check-deps-surface.mjs --expect-fields=113 --expect-dead=0 --max-lines=285` → `fields=113 dead=0 one_use=65 multi=48 refs=566 deps_lines=276`。
- **12 个 commit**（每模块一组）：`b4e88e4` 死 dep+探针、`5b49204` misc、`ff2aef9` shop、`19bf6b9` blacksmith、`d437176` skill_talent、`a4a8a06` bag_equip、`78830cb` recharge_gift、`c8a677c` activity、`a74be2d` fuben_room、`2e9837d` combat_scene、`8806054` auth、`9689f1a` 模块末尾 export 修复。
- **逐字**：`/workspace/.tmp/b9a/check-move.mjs` 以 `56f1b7d:index.ts` 为基线逐块比对 **37** 个函数/常量/私有 helper，全部 0 差异；被删行（除 import / serverDeps 注入行）全部在新位置出现；handler 表体 vs 基线 `VERBATIM_OK handlers=1065 diff=0`。
- **与 22.1.4 的偏差（实测修正）**：设计称 32 个字段「函数体对 index 顶层符号 0 引用」，实测不成立——`steps.mjs` 的 span 把多行签名截成 1 行；`enterRole`（225 行）实际引用 8 个 deps + `clearLoginTimers/socialBroadcastOnline`，`skillBuffInfo` 引用 3 个模块级缓存，`bsSpend/bsRefund` 引用 `bsCurrencyOf/bsPushMoney`，fuben/activity/combat 的多个函数在 index 内部还有调用点。处理：私有 helper 随函数下沉；index 仍需调用的函数由 index 从模块 import；模块新增绑定全部是既有 deps 字段（`liveCtxs/equipLvOf/pushBuff/pushExtend/pushRedPoint/pushFullPlayerSnapshot/broadcastArenaRank/pushWalletAll`），**不新增字段**，所以最终仍是 113。
- **路径重算**（AGENTS §2.10）：`fubenIds` 的 `../data/fuben.json` → `../../../data/fuben.json`；`SKILL_DMG_COEF` 的 `../data/skill-damage-coef.json` → `../../../data/…`；`skillBuffInfo` 的 `../data/config/{BuffData,SkillData}.txt` → `../../../data/config/…`。
- **探针适配（非放宽）**：`tools/lib/recharge-flows.mjs` 原靠 deps 覆盖层计 `rcWalletCommit/rcPushRechargeOk` 调用次数；下沉后改为断言真实副作用（475 帧 `body.intValue`、`setWalletPushAttrs` 四键）。1611/2134 的 `r.wallet` 为空，旧「调用 1 次」无可观测副作用，改为「0 次四键推送 + 钱包不变」；其余 476/477/2132/2137 仍断言恰好 1 次。
- **门禁**：每 commit §4.1 七项 + `gate:static` + `npm test`；批次并行验收 **189/189 ACCEPTANCE_ALL_GREEN**（wall 315s，`/workspace/.tmp/b9a/acc-parallel`）、回放 **4/4 OFFICIAL_REPLAY_ALL_GREEN**（seed 42，wall 112s，`/workspace/.tmp/b9a/replay`）；WARN 行与 `/workspace/.tmp/b6a/replay` **逐行相同**（2/2/6/2，md5 `1b949c56`/`1b949c56`/`4424ce0c`/`467bb8a7`）。
- **踩坑（已写入 AGENTS §2.11）**：strip / wiring / coverage 都不解析 ESM 命名导出；index 反向 import 的下沉函数若未在模块末尾 `export`，启动即 `SyntaxError: does not provide an export named`，而静态门禁全绿。acceptance 首跑 4 shard 全 boot 失败，`9689f1a` 修复。此后 commit 前必须做一次启动烟测（`WORLD_FILE` 用副本）。

### 22.8 r343 Batch 9B 实际执行（P5-2 = 22.2 G1 + 适配层）

- **适配层**：新建 `server/src/core/proto-adapter.ts`（86 行）：`ProtoAdapter` 七项 API（`isHot/hasReq/hasResp/hasMsg/hasField/fieldsOf/flow`）+ `FLOW_NAMES` 11 条封闭白名单 + `P` 别名；内部 `import { isHot, reqType, respType } from './proto.ts'`，node 实测 `protoAdapter.isHot === isHot` 为 true。OLD 模式下 `hasReq/hasResp` 退化为「号不存在」，与 `isHot()===false` 逐字节一致；`flow()` 未登记名字运行期 throw。
- **3 个 commit**：`dd94eab` 适配层；`a9cc9b9` G1 65 处 `isHot()`→`P.isHot()`（8 文件，+74/−69）；`5ffeec8` 探针 + `gate:static`。
- **G1 分布（替换后实测）**：`index.ts` 47 / `auth` 8 / `fubenpush` 4 / `fuben_room` 2 / `activity` 1 / `recharge_gift` 1 / `playerview` 1 / `wallet` 1 = **65**；handler 体内 **0** 处（4 个含 `Record<number, Handler>` 的文件共 421 条 handler 括号配平自检）。
- **ratchet**：`ISHOT_RATCHET direct=394 baseline=394`（总 460 代码点 = 1 定义 + 459 使用；459−65=394）。`tools/check-proto-adapter.mjs` 五段实测：`ANCHOR_SELFTEST ok importers=8` / `ADAPTER_TABLE_CONSISTENT pass=2596 fail=0` / `ADAPTER_FIELD_CONSISTENT pass=5192 fail=0` / `FLOW_REGISTRY_CLOSED registry=11 refs=0 unknown_throws=1` / `ISHOT_RATCHET`。反证三组：多一处裸 `isHot()` ⇒ 395 红；`hasResp` 恒 true ⇒ `fail=2` 红；删 `P` 导出 ⇒ 打印 `anchor missing` 并红。
- **门禁**：每 commit §4.1 七项 + `gate:static` + `npm test` **473/473** + 启动烟测（OLD/HOT 双模式均 `listening`，world 用 `/workspace/.tmp/b9b/` 副本）；批次并行验收 **189/189 ACCEPTANCE_ALL_GREEN**（wall 315s，`/workspace/.tmp/b9b/acc-parallel`）、回放 **4/4 OFFICIAL_REPLAY_ALL_GREEN**（seed 42，wall 112s，`/workspace/.tmp/b9b/replay`）；WARN 行与 `/workspace/.tmp/b6a/replay` 逐行相同（1/1/5/1，md5 `4d338fe9`/`4d338fe9`/`6e4d3c80`/`549eceef`）。
- **协议数字逐项不变**：`PROTO_COMPAT_FULL_OK blocked_signals=0`；`SEND_SITES=1471` / `LITERAL_SITES=591` / `KEYS_CHECKED=1253` / `SEND_KEY_DROP_HOT=0/3` / `SEND_KEY_DROP_OLD=2/3`；coverage `c2s=1002/1007 s2c=822/846 handlers=1065 sends=1201`；strip `213/213`。
- **独立核查**：subagent `g1-audit` 只读复核——65 处全在 handler 体外、逐 hunk 反变换后与 `dd94eab` 逐字节相同、421 条 handler 体跨 commit 0 差异、无 `P` 遮蔽 / 无 proto.ts↔adapter 循环；结论 **EQUIVALENT_OK**。
- **未做**：handler 体内 394 处（G2）、C 类 `flow()` 站点（G5）、D 类死分支删除、OLD 路径删除/简化（用户未裁定）；`FLOW_NAMES` 已登记 11 条但 `refs=0`，等 G5 才接站点。

#### 22.8.1 G1 逐处对照表（原表达式 → 新表达式，65 处）

| 位置 | 原表达式 | 新表达式 |
|---|---|---|
| `server/src/core/playerview.ts:180` | `if (!isHot()) return base;` | `if (!P.isHot()) return base;` |
| `server/src/index.ts:718` | `if (!isHot()) return;` | `if (!P.isHot()) return;` |
| `server/src/index.ts:745` | `if (isHot()) {` | `if (P.isHot()) {` |
| `server/src/index.ts:853` | `const body = arenaRankOfficialBody(world.allPlayers(), isHot());` | `const body = arenaRankOfficialBody(world.allPlayers(), P.isHot());` |
| `server/src/index.ts:978` | `if (!isHot() \|\| !guildId) return;` | `if (!P.isHot() \|\| !guildId) return;` |
| `server/src/index.ts:992` | `if (!isHot() \|\| !sid) return;` | `if (!P.isHot() \|\| !sid) return;` |
| `server/src/index.ts:1007` | `if (isHot() && before === MOTA_MATCH && st.phase === MOTA_REST && st.ceng >= 2) {` | `if (P.isHot() && before === MOTA_MATCH && st.phase === MOTA_REST && st.ceng >= 2) {` |
| `server/src/index.ts:1018` | `if (isHot() && before === MOTA_MATCH && st.phase === MOTA_REST) {` | `if (P.isHot() && before === MOTA_MATCH && st.phase === MOTA_REST) {` |
| `server/src/index.ts:1058` | `if (!guildId \|\| !isHot()) return;` | `if (!guildId \|\| !P.isHot()) return;` |
| `server/src/index.ts:1110` | `if (!isHot()) return ackCode(ctx, msgId, 0, uuid);` | `if (!P.isHot()) return ackCode(ctx, msgId, 0, uuid);` |
| `server/src/index.ts:1556` | `if (!isHot()) return ackCode(ctx, 908, 0, uuid);` | `if (!P.isHot()) return ackCode(ctx, 908, 0, uuid);` |
| `server/src/index.ts:1816` | `if (!isHot()) return;` | `if (!P.isHot()) return;` |
| `server/src/index.ts:1870` | `if (body && isHot()) ctx.push(1889, body, 0, 0);` | `if (body && P.isHot()) ctx.push(1889, body, 0, 0);` |
| `server/src/index.ts:2261` | `if (isHot()) {` | `if (P.isHot()) {` |
| `server/src/index.ts:2267` | `if (lvChanged && isHot()) {` | `if (lvChanged && P.isHot()) {` |
| `server/src/index.ts:2271` | `if (zlChanged && isHot()) {` | `if (zlChanged && P.isHot()) {` |
| `server/src/index.ts:2633` | `if (isHot() && tbKind === 'tbceve') {` | `if (P.isHot() && tbKind === 'tbceve') {` |
| `server/src/index.ts:2636` | `} else if (isHot() && tbKind === 'worldboss') {` | `} else if (P.isHot() && tbKind === 'worldboss') {` |
| `server/src/index.ts:2642` | `} else if (isHot()) {` | `} else if (P.isHot()) {` |
| `server/src/index.ts:3026` | `if (body && isHot()) qc.push(1889, body, 0, 0);` | `if (body && P.isHot()) qc.push(1889, body, 0, 0);` |
| `server/src/index.ts:3080` | `if (isHot() && !isCopyMap(dmjMap) && !isActFuBen(dmjMap) && dmjMap !== PLOT_MAP) {` | `if (P.isHot() && !isCopyMap(dmjMap) && !isActFuBen(dmjMap) && dmjMap !== PLOT_MAP) {` |
| `server/src/index.ts:3597` | `if (isHot() && isMoTaMap(mapId) && /^fzmtzs/i.test(mapId)) {` | `if (P.isHot() && isMoTaMap(mapId) && /^fzmtzs/i.test(mapId)) {` |
| `server/src/index.ts:3925` | `if (isHot()) {` | `if (P.isHot()) {` |
| `server/src/index.ts:4019` | `if (!isHot() \|\| ctx.versionInfoPushed \|\| ctx.viaReconnect \|\| !ctx.coldStartSeen) return;` | `if (!P.isHot() \|\| ctx.versionInfoPushed \|\| ctx.viaReconnect \|\| !ctx.coldStartSeen) return;` |
| `server/src/index.ts:4098` | `if (!p \|\| !isHot() \|\| ctx.versionInfoPushed) return;` | `if (!p \|\| !P.isHot() \|\| ctx.versionInfoPushed) return;` |
| `server/src/index.ts:4133` | `if (isHot()) {` | `if (P.isHot()) {` |
| `server/src/index.ts:4207` | `if (!isHot() \|\| !ctx.player \|\| gjState(ctx.player) === 0) return;` | `if (!P.isHot() \|\| !ctx.player \|\| gjState(ctx.player) === 0) return;` |
| `server/src/index.ts:4226` | `if (!isHot() \|\| !ctx.player \|\| run.state !== 1) return;` | `if (!P.isHot() \|\| !ctx.player \|\| run.state !== 1) return;` |
| `server/src/index.ts:4322` | `const hgLogin = isHot() ? hgLoginPanel(p, Date.now()) : null;` | `const hgLogin = P.isHot() ? hgLoginPanel(p, Date.now()) : null;` |
| `server/src/index.ts:4325` | `if (isHot()) ctx.send(429, htBanner(p), 0, 0);` | `if (P.isHot()) ctx.send(429, htBanner(p), 0, 0);` |
| `server/src/index.ts:4330` | `if (isHot()) ctx.send(933, cfEndNotice(), 0, 0);` | `if (P.isHot()) ctx.send(933, cfEndNotice(), 0, 0);` |
| `server/src/index.ts:4334` | `if (isHot()) ctx.send(1781, wb1781Notice(), 0, 0);` | `if (P.isHot()) ctx.send(1781, wb1781Notice(), 0, 0);` |
| `server/src/index.ts:4419` | `...(isHot() ? {} : {` | `...(P.isHot() ? {} : {` |
| `server/src/index.ts:4435` | `...(isHot() ? { zhanluData: zlPayload(p), sjList: zlLoginCardsj(p) } : {}),` | `...(P.isHot() ? { zhanluData: zlPayload(p), sjList: zlLoginCardsj(p) } : {}),` |
| `server/src/index.ts:4439` | `...(isHot() ? { xingTuInfo: xtInitPayload(p), shiKongShaLouInfo: scLoginRows(p) } : {}),` | `...(P.isHot() ? { xingTuInfo: xtInitPayload(p), shiKongShaLouInfo: scLoginRows(p) } : {}),` |
| `server/src/index.ts:4454` | `...(isHot() && apShouChong.ok ? { tbcShouChongStatus: apShouChong.payload.tbcShouChongStatus } : {}),` | `...(P.isHot() && apShouChong.ok ? { tbcShouChongStatus: apShouChong.payload.tbcShouChongStatus } : {}),` |
| `server/src/index.ts:4496` | `if (isHot()) setTimeout(() => ctx.send(2135, { it: RC_GIFT_VER }, 0, 0), 850);` | `if (P.isHot()) setTimeout(() => ctx.send(2135, { it: RC_GIFT_VER }, 0, 0), 850);` |
| `server/src/index.ts:4499` | `setTimeout(() => { if (isHot()) ctx.send(1461, jhzPayload(), 0, 0); }, 1000);` | `setTimeout(() => { if (P.isHot()) ctx.send(1461, jhzPayload(), 0, 0); }, 1000);` |
| `server/src/index.ts:4500` | `if (isHot()) {` | `if (P.isHot()) {` |
| `server/src/index.ts:4516` | `if (isHot()) {` | `if (P.isHot()) {` |
| `server/src/index.ts:4535` | `if (isHot()) {` | `if (P.isHot()) {` |
| `server/src/index.ts:4586` | `if (isHot()) {` | `if (P.isHot()) {` |
| `server/src/index.ts:5157` | `if (!isHot()) {` | `if (!P.isHot()) {` |
| `server/src/index.ts:5265` | `if (body && isHot()) qc.push(1889, body, 0, 0);` | `if (body && P.isHot()) qc.push(1889, body, 0, 0);` |
| `server/src/index.ts:5287` | `const settle = fwSettlePayload(mapId, isHot(), fresh);` | `const settle = fwSettlePayload(mapId, P.isHot(), fresh);` |
| `server/src/index.ts:5290` | `if (isHot()) {` | `if (P.isHot()) {` |
| `server/src/index.ts:5327` | `const rw = fpAllocationRewards(av, fbPlayerOf, isHot());` | `const rw = fpAllocationRewards(av, fbPlayerOf, P.isHot());` |
| `server/src/index.ts:5334` | `if (isHot()) {` | `if (P.isHot()) {` |
| `server/src/modules/activity/index.ts:273` | `if (!p \|\| !isHot() \|\| !ids.length) return;` | `if (!p \|\| !P.isHot() \|\| !ids.length) return;` |
| `server/src/modules/auth/index.ts:218` | `if (isHot()) ctx.push(46, csEyePets([]), 0, 0);` | `if (P.isHot()) ctx.push(46, csEyePets([]), 0, 0);` |
| `server/src/modules/auth/index.ts:234` | `if (isHot()) ctx.send(1362, daTingRolePayload(), 0, 0);` | `if (P.isHot()) ctx.send(1362, daTingRolePayload(), 0, 0);` |
| `server/src/modules/auth/index.ts:236` | `if (isHot()) ctx.send(570, shengHenListPayload(p), 0, 0);` | `if (P.isHot()) ctx.send(570, shengHenListPayload(p), 0, 0);` |
| `server/src/modules/auth/index.ts:240` | `if (isHot()) ctx.send(674, a4RedInt4(p, true), 0, 0);` | `if (P.isHot()) ctx.send(674, a4RedInt4(p, true), 0, 0);` |
| `server/src/modules/auth/index.ts:242` | `if (isHot()) ctx.send(754, a4SpringVer(), 0, 0);` | `if (P.isHot()) ctx.send(754, a4SpringVer(), 0, 0);` |
| `server/src/modules/auth/index.ts:248` | `if (isHot()) {` | `if (P.isHot()) {` |
| `server/src/modules/auth/index.ts:250` | `ctx.send(970, acStatusPayload(p.id, isHot()), 0, 0);` | `ctx.send(970, acStatusPayload(p.id, P.isHot()), 0, 0);` |
| `server/src/modules/auth/index.ts:261` | `if (isHot()) ctx.send(699, qsPayload(p), 0, 0);` | `if (P.isHot()) ctx.send(699, qsPayload(p), 0, 0);` |
| `server/src/modules/fuben_room/fubenpush.ts:270` | `export function fpAllocationRewards(view: FpAllocView, playerOf?: (id: string) => PlayerRecord \| null, hot = isHot()): FpResult {` | `export function fpAllocationRewards(view: FpAllocView, playerOf?: (id: string) => PlayerRecord \| null, hot = P.isHot()): FpResult {` |
| `server/src/modules/fuben_room/fubenpush.ts:312` | `export function fpHeroDWLoot(view: FpAllocView, leftimeSec = 0, allocType = 0, playerOf?: (id: string) => PlayerRecord \| null, hot = isHot()): FpResult {` | `export function fpHeroDWLoot(view: FpAllocView, leftimeSec = 0, allocType = 0, playerOf?: (id: string) => PlayerRecord \| null, hot = P.isHot()): FpResult {` |
| `server/src/modules/fuben_room/fubenpush.ts:371` | `export function fpCopyMapSettle(mapId: string, hot = isHot()): FpResult {` | `export function fpCopyMapSettle(mapId: string, hot = P.isHot()): FpResult {` |
| `server/src/modules/fuben_room/fubenpush.ts:413` | `hot = isHot(),` | `hot = P.isHot(),` |
| `server/src/modules/fuben_room/index.ts:330` | `if (isHot()) {` | `if (P.isHot()) {` |
| `server/src/modules/fuben_room/index.ts:344` | `return isHot() ? 703 : 303;` | `return P.isHot() ? 703 : 303;` |
| `server/src/modules/recharge_gift/index.ts:114` | `if (!isHot()) delete body.period;` | `if (!P.isHot()) delete body.period;` |
| `server/src/modules/shared/recharge/wallet.ts:55` | `if (!(tbc && !isHot())) {` | `if (!(tbc && !P.isHot())) {` |

### 22.9 r343 Batch 9C 实际执行（P5-3 = 写盘可观测化 + 懒加载缓存下沉）

- **写盘可观测化**（`core/store.ts`）：新增 `StoreStatsSnapshot` 与 `formatStoreStats()`，在 `markDirty()` / `flush()` / `flushSync()` 内累计 `saveCount`、`flushCount`、`flushFailCount`、`flushSyncCount`、`pendingSaves/lastQueueDepth/maxQueueDepth`、`lastBytes/totalBytes`、`lastStringifyMs/totalStringifyMs`、`lastWriteMs/totalWriteMs`、`lastRenameMs/totalRenameMs`、`lastFlushMs/totalFlushMs`、`avgFlushMs/p50FlushMs/p95FlushMs/maxFlushMs`（环形样本 512）。默认只在内存累计，**不打印、不加定时器、不加 exit 钩子**；仅 `STORE_STATS=1` 时构造器挂 `setInterval`（默认 60s，可用 `STORE_STATS_INTERVAL_MS` 覆盖）并在 `process.once('exit')` 补一行。写盘策略、`save()` 调用点、debounce 1000ms、tmp→rename 全未改。
- **测试**：`test/unit/store-stats.test.mjs` 4 条（S1 save 只累计不落盘 / S2 flushSync 的字节与三段耗时 + p50/p95 / S3 异步 flush 合并比 3:1 / S4 子进程证明 `STORE_STATS=1` 输出且默认零输出）。`npm test` **477/477**。
- **缓存下沉**（§22.3.1 的 7 个）：P5-1 已随 `skillBuffInfo` 下沉 `SKILL_BUFF_CACHE` / `buffBySkillCache` / `skillDurCache` 到 `modules/combat_scene/index.ts`；本批下沉剩余 4 个，均逐字搬运、路径按 §2.10 重算：

| 缓存 | 新位置 | 路径重算 | 消费方 |
|---|---|---|---|
| `_zunXiangIds` + `zunXiangIds()` | `modules/shop/zunxiang.ts` | `../data` → `../../../data` | shop（原 deps 字段删除，改直接 import） |
| `SKILL_MP_CACHE` + `skillMpCost()` | `modules/combat_scene/skillmp.ts` | 同上 | combat_scene（原 deps 字段删除，改直接 import） |
| `fubenCache` + `bossListOf()` | `modules/fuben_room/fubenconfig.ts` | 同上 | index 刷怪 + combat_scene（经 deps 注入，跨模块保留） |
| `fubenBossCache` + `bossListFromBossTable()` | 同上 | 同上 | index 刷怪 |

- **规模**：`server/src/index.ts` 5,352 → **5,258**（−94）；`core/deps.ts` 276 → **272** 行 / 113 → **111** 字段；新增 3 个模块文件（`zunxiang.ts` 16 行、`skillmp.ts` 34 行、`fubenconfig.ts` 52 行）。
- **逐字校验**：`/workspace/.tmp/b9c/check-cache-move.mjs` 以 `HEAD:index.ts` 为基线，对 4 个函数体 + 4 个缓存声明做括号配平比对（仅 `../../../data` 路径按 §2.10 归一化），**8/8 差异 0**；`INDEX_RESIDUE=0`，并确认 7 个缓存名全部不在 `index.ts` 顶层。
- **门禁**：每 commit §4.1 七项 + `gate:static` + `npm test`；`STRIP_TYPES_OK 216/216`、`MODULE_WIRING_OK modules=14`、`COVERAGE_GATE_GREEN handlers=1065 sends=1201`、`REFACTOR_MAP_OK`、`PROTO_COMPAT_FULL_OK blocked_signals=0`、`PROTO_ADAPTER_OK`（ratchet 394）、`DEP_SURFACE fields=111 dead=0 deps_lines=272`；启动烟测 OLD 模式 `listening 0.0.0.0:9199`（world 副本 `/workspace/.tmp/b9c/world-smoke.json`）。
- **批次关口**：并行验收 **189/189 ACCEPTANCE_ALL_GREEN**（`/workspace/.tmp/b9c/acc-parallel`，wall 320s）、回放 **4/4 OFFICIAL_REPLAY_ALL_GREEN**（seed 42，wall 112s，`/workspace/.tmp/b9c/replay`）；WARN 行与 `/workspace/.tmp/b6a/replay` **逐行相同**（1/1/5/1 条，md5 `1b949c56`/`1b949c56`/`4424ce0c`/`467bb8a7`）。
- **`STORE_STATS=1` 并行验收采样**（`/workspace/.tmp/b9c/acc-stats`，189/189 全绿，wall 316s；4 分片 8 个主服进程的末行快照聚合）：save **575** / flush **215**（合并比 **2.67:1**；≈**1.82 save/s**、**0.68 flush/s**），fail **0** / sync 1；写盘总字节 **53,367,518 B**，平均 **248,221 B/次**（热服 247,028–253,974 B）；flush 加权平均 **18.91 ms**、p95 最高 **56.49 ms**、max **102.42 ms**；分解 stringify 平均 **3.60–3.76 ms**、write 平均 **2.14–3.44 ms**、rename 平均 **7.78–17.02 ms**（rename 抖动仍是尾部主因）。单热服最快/最慢：shard-0 avg 17.28ms / max 55.99ms；shard-1 avg 24.06ms / max 62.87ms；shard-2 avg 18.89ms / max 41.02ms；shard-3 avg 18.36ms / max 102.42ms。

### 22.10 r344 Batch 9D 实际执行（P5-4 = 22.1.4 S2 + S3）

- **结果**：`ServerDeps` 111 → **92** 字段（−19）；`core/deps.ts` 272 → **231** 行（−41）；`server/src/index.ts` 5,258 → **4,770** 行（−488）；`modules/**` +614/−606（含新增 `shared/task/taskenv.ts`）。
- **10 个 commit**（同一目标模块/服务一组）：

| 组 | commit | 字段 | 下沉内容 / 新绑定 |
|---|---|---:|---|
| social | `60f86f9` | 3 | claimMail / lookupRows / mailClaimItems |
| blacksmith | `b21b5cb` | 2 | pushForgeEcho / strengthVerPayload（index 反向 import 后者） |
| shop | `1490ca3` | 1 | auctionMine；auctionInfo/auctionItemName 一并进 `modules/shop/auction.ts`，index 的 auctionPage 反向 import |
| activity | `b505687` | 1 | afExchangeBuyHandler |
| recharge_gift | `576cab8` | 2 | fishShopBuy / nyClaimReward（新增既有字段 pushMoneyAll 绑定） |
| shared/task | `aab865d` | 0 | taskEnvOf → `modules/shared/task/taskenv.ts`（index/task/bag_equip 三处共用） |
| bag_equip | `05bd945` | 7 | BAG_IDS / broadcastDropRemoval / pushCardItemCount / pushCurrencyPack / pushFw989 / pushWaiGuan / refreshStateTasks（新增既有字段 ctxsOfPlayer、sceneOthers 绑定；3 个函数 index 反向 import） |
| task | `ee8b86c` | 3 | grantReward / acceptTaskCore / autoAcceptMainlineTasks（新增既有字段 pushAttrs/pushBag0/equipLvOf 绑定；后两个 index 反向 import） |
| fix | `31eddf5` | — | 补模块 import（csStrengthVerList / afExchange* / nyFish* / lzFishShopPayload / join / Ctx），无逻辑改动 |
| fix | `8ffb227` | — | check-tuoguanpersist P5 尾锚点 taskEnvOf → pushExtend；deps.ts 删空段头 |

- **逐字校验**：`/workspace/.tmp/b9a/check-move.mjs` 以每组 `HEAD:index.ts` 为基线，22 个函数/常量块（social 3、blacksmith 2、shop 3、activity 1、recharge 2、taskenv 1、bag 7、task 3）全部 `VERBATIM_OK`，差异 0；`REMOVED_LINES_ALL_PRESENT`（除 import / deps 注入 / 注册赋值外全部出现在新位置）。
- **与 22.1.4 的偏差（实测修正）**：
  - S2 设计 10 字段，实测只剩 9：S1 已提前搬走 `rcCountOf / rcPushRechargeOk / rcWalletCommit / strengthLvOf / pushHgReady / pushQdInfo`（§22.7 的 32 字段集合与本表重叠）⇒ S2 段 111 → 102。
  - S3 设计 bag_equip 8 + task 3；本批 bag_equip 搬 7（不含 pushExtend）、task 3 + 共享 taskEnvOf，102 → **92**，与设计终点 92 一致。
  - **pushExtend 未搬**（280 行 / 16 个未解析符号）：同时被 auth 与 bag_equip 使用，依赖链含 auth 的 scheduleVersionInfo/scheduleLoginBatch 与 index 登录批（rcLoginLedger/ensureVocationSkills/joinScene/spawnForMap/startPlayerTick…）。搬它要么让 bag_equip↔auth 交叉 import，要么按 §22.1.4 S6 建 shared 登录批服务对象；留 P5-5。
- **踩坑（已写入 AGENTS §2.12）**：① 搬迁审计只比「index 顶层声明」，漏了 index 从别处 import 的符号 → 首轮 acceptance 4 片全崩（173/189；`strengthVerPayload` 运行期 `csStrengthVerList is not defined`）。新增 `/workspace/.tmp/b9d/check-imports.mjs` 对 22 块做自由标识符审计，`IMPORT_AUDIT_OK` 后才复跑。② 搬走 `taskEnvOf` 打断了 `check-tuoguanpersist` 的切片尾锚点（2.2MB 假红），改锚点后 20/20。③ `check-move.mjs` 的 commentStart 会把插入段头并进函数块 ⇒ 段头后必须留空行。
- **门禁**：每 commit §4.1 七项 + `gate:static` + `npm test` 477/477 + 启动烟测（HOT，world 副本 `/workspace/.tmp/b9d/world-smoke.json`，`listening 0.0.0.0:9399`）。批次并行验收 **189/189 ACCEPTANCE_ALL_GREEN**（`/workspace/.tmp/b9d/acc-parallel3`，wall 315s）；回放 **4/4 OFFICIAL_REPLAY_ALL_GREEN**（seed 42，`/workspace/.tmp/b9d/replay`）；WARN 行与 `/workspace/.tmp/b6a/replay` 逐行相同（1/1/5/1 条，WARN 段 md5 `4d338fe9`/`4d338fe9`/`6e4d3c80`/`549eceef`，diff 为空）。
- **数字**：`STRIP_TYPES_OK 217/217`、`MODULE_WIRING_OK modules=14`、`COVERAGE_GATE_GREEN handlers=1065 sends=1201`、`REFACTOR_MAP_OK handlers=1065 modules=14`、`PROTO_COMPAT_FULL_OK blocked_signals=0`、`PROTO_ADAPTER_OK ISHOT_RATCHET direct=394 baseline=394`、`DEP_SURFACE fields=92 dead=0 one_use=43 multi=49 refs=536 deps_lines=231`。

### 22.11 r344 Batch 9E 实际执行（P5-4 续 = S4 + pushExtend 服务化）

- **结果**：`ServerDeps` 92 → **80** 字段（S4 −12；S6 `pushExtend` → `loginBatch` 净 0）；`core/deps.ts` 231 → **209** 行；`server/src/index.ts` 4,770 → **4,200** 行（−570）；`modules/guild/index.ts` 1,890 → **2,123** 行；新增 `modules/shared/auth/loginbatch.ts` **439** 行；`npm test` 477 → **481**。
- **5 个 commit**（一组一个 commit）：

| 组 | commit | 内容 | 规模 |
|---|---|---|---|
| S4 公会 | `4bf7ada` | 12 个公会域 dep 下沉 `modules/guild/index.ts`：broadcastGuildLong / broadcastGuildMine / broadcastGuildRoomDetail / broadcastGuildWar / changeGuildRank / glAroundReq / glJoinReq / glKickReq / glPartnerReq / glQuitReq / glRoomReq / glStartReq；逐字搬，deps 92→80 | index 4,770→4,456（−314），guild +233 |
| S6 登录批 | `bfafe63` | `pushExtend` + `scheduleLoginBatch` 下沉 `modules/shared/auth/loginbatch.ts`，导出 `loginBatch` 服务对象；`registerLoginBatch(api)` 注入 21 个 index 私有 helper；auth/bag_equip 改调 `deps.loginBatch.pushExtend`；新增 4 条 node:test + 改前基线 fixture | index 4,456→4,200（−256），deps 209 行，loginbatch 439 行 |
| 探针适配 | `eacf95c` | `check-tuoguanpersist` P5 尾锚点 `pushExtend` → `const wss = new WebSocketServer`（pushExtend 已不在 index） | 3 行 |
| 探针/测试适配 | `7dcc264` | `check-recharge-unit` 登录首充台账守卫从 handler 表扩到全 `server/src`（`apShouChongLogin(rcLoginLedger(p))` 已进 loginbatch）；login-batch 测试在无 `server/data` 的干净树 skip | 17+/10− |

- **逐字校验**：`/workspace/.tmp/b9e/check-guild-move.mjs` 以 `1fba80b:index.ts` 为基线，12 个公会函数 **12/12 VERBATIM_OK**；`/workspace/.tmp/b9e/check-login-verbatim.mjs` 以 `4bf7ada:index.ts` 为基线，`scheduleLoginBatch`（39 行）/`pushExtend`（280 行）**2/2 VERBATIM_OK**。
- **自由标识符审计（§2.12）**：`/workspace/.tmp/b9e/audit-guild.mjs` → `GUILD_AUDIT_OK 12/12`；`/workspace/.tmp/b9e/audit-loginbatch.mjs` → `LOGINBATCH_AUDIT_OK 2/2`。审计把属性名、对象字面量键、TS 类型关键字、箭头/解构参数剔除后，未解析标识符为 0。
- **S4 边界**：`guildViews` 与 `broadcastGuildState` 仍留 deps（fuben_room/social 也在用）；12 个函数改住 `guild/index.ts` 末尾，直接使用模块内既有 dep 绑定（ackCode/liveCtxs/world/enterMapAt/guildViews/broadcastGuildState），不新增字段。index 侧只保留 `glSceneOfMap` 一个 guildlong import。
- **S6 帧不变**：`pushExtend` 的 280 行函数体逐字搬运；`scheduleLoginBatch` 的 4 个定时器（1200/1400/1800/1800ms）与 5 帧（72 / 482 / 1336×2 / 1867）逐字保留。`test/unit/login-batch.test.mjs` 以改前录制的 `test/fixtures/login-batch-baseline.json` 为基线，断言 msgId/body/code/uuid/delay 全等，并覆盖「请求已覆盖的号/type 跳过」「无 player 不排批」「重排先清 pendingBatch」；干净树 4 条自动 skip（与 behavior 测试同口径）。
- **门禁**：每 commit §4.1 七项 + `gate:static` + `npm test` + 启动烟测（HOT/OLD 均 `listening`，world 副本 `/workspace/.tmp/b9e/world-smoke*.json`）。最终数字：`STRIP_TYPES_OK 218/218`、`MODULE_WIRING_OK modules=14`、`COVERAGE_GATE_GREEN handlers=1065 sends=1201`、`REFACTOR_MAP_OK handlers=1065 modules=14`、`PROTO_COMPAT_FULL_OK blocked_signals=0`、`PROTO_ADAPTER_OK ISHOT_RATCHET direct=394 baseline=394`、`DEP_SURFACE fields=80 dead=0 one_use=31 multi=49 refs=512 deps_lines=209`、`npm test 481/481`（干净树 346 pass / 9 skip / 0 fail）。
- **专项**：`check-hot-login-extend` → `HOT_VERSIONINFO_CHANNEL_OK`（HOT/OLD 双表登录、S2C_49 在 S2C_4 后、1867 登录批帧存在）；`check-guild-sync` / `check-guild-war` / `check-guild-long` / `check-guildmine` / `check-guildroompush` 全绿；`check-tuoguanpersist` 20/20；`check-recharge-unit` 132/132。
- **批次关口**：并行验收 **189/189 ACCEPTANCE_ALL_GREEN**（`/workspace/.tmp/b9e/acc-parallel`，wall 317s / 4 分片）；回放 **4/4 OFFICIAL_REPLAY_ALL_GREEN**（seed 42，`/workspace/.tmp/b9e/replay`，wall 112s）；WARN 行与 `/workspace/.tmp/b6a/replay` **逐行相同**（1/1/5/1 条，WARN 段 md5 `4d338fe9`/`4d338fe9`/`6e4d3c80`/`549eceef`，diff 为空）。
- **首轮不是一次绿（如实记录）**：① 第一轮并行验收 `tuoguanpersist` 红——`check-tuoguanpersist` 的 P5 尾锚点仍指向已下沉的 `pushExtend`，`sliceBetween` 吃到文件尾；改锚点 `eacf95c` 后 20/20。② 第二轮 `recharge_unit` 红——源守卫只搜 handler 表（index+模块 handler 表），`apShouChongLogin(rcLoginLedger(p))` 已搬进 loginbatch；改搜全 `server/src` 后 132/132。两项都是探针锚点/口径适配，不改产品逻辑；第三轮 189/189。
- **与 22.1.4 的偏差**：S4 设计预计 `index.ts` −207 行，实测 −314（12 个函数含注释共 230 行 + 12 条 deps 字面量 + 旧 import 清理 + 空行）；S6 `pushExtend` 280 行不在原 S1–S8 表内，是 9D 遗留的 P5-5，本次按「shared 登录批服务对象」落地，deps 字段净 0。
- **剩余 P5**：S5 副本房间 18 / S6 战斗场景 16 已随 9F 完成；S7 域接口纯类型拆分已随 9G 完成（见 §22.13）；**只剩 S8 窄接口下发**（下一批，机械搬迁，不需用户拍板）。P5-2 的 G2（handler 体内 394 处）与 G3–G5 需用户先定 OLD 协议表/口径。

### 22.12 r344 Batch 9F 实际执行（P5-4 续 2 = 22.1.4 S5 + S6）

- **结果**：`ServerDeps` 80 → **46** 字段（S5 −18、S6 −16，正好落到 22.1.4 设计终点）；`core/deps.ts` 209 → **136** 行；`server/src/index.ts` 4,200 → **3,113** 行（−1,087）；`modules/fuben_room/index.ts` 2,123 → **2,589** 行；`modules/combat_scene/index.ts` 1,567 → **2,432** 行；新增 `core/combat-consts.ts` 55 行、`core/spawn-official.ts` 36 行、`modules/shared/fuben/copyview.ts` 86 行、`test/unit/spawn-official.test.mjs` 21 行；`npm test` 481 → **482**。
- **8 个 commit**（5 个搬迁组 + 3 个 fix，均未 push）：

| 组 | commit | 字段 | 内容 / 新绑定 |
|---|---|---:|---|
| S5 副本房间 | `41d2ac8` | 18 | broadcastRoom / broadcastMota / copyViewPayloadFor / fbAllocLedger(+FB_ALLOC_TTL_MS) / fbAllocStateFresh / fbPlayerOf / fubenDissolve / fubenExit / fubenJoin / fubenStart / hjTeamBody / maybeLaunchRoom / motaNoticeOne / motaPeerList / motaViewsByIds / pushApplyList / pushFubenApply / tbReliveExit → `modules/fuben_room/index.ts`；新增既有字段 `revivePlayer` 绑定；index 反向 import broadcastRoom/maybeLaunchRoom/fbAllocStateFresh/fbPlayerOf |
| S6 常量簇 | `e95ee94` | 4 | CRIT_RATE / CRIT_MUL / HATE_MS / TIME_SCALE + 同簇 18 个 AI/AOI 常量 → `core/combat-consts.ts`（声明行逐字，末尾统一 export） |
| S6 战斗场景 | `506d7fa` | 8 | bfScenePeers / bossListOf / doTransfer / gateSummon / hjHarvestTick / monsterMsg / plotPushOnHp / pvpCombatPreview → `modules/combat_scene/index.ts`；index 反向 import monsterMsg/plotPushOnHp |
| S6 共用视野 | `7558207` | 3 | broadcastCopyViewAt / broadcastCopyView / isCopyMap / leaveRoomInstanceOnExit → `modules/shared/fuben/copyview.ts`，`registerCopyView({ liveCtxs, sceneKeyFor, sceneTierOf, copyViewOptsOf, broadcastRoom })` 注入 index 私有能力；fuben_room 与 combat_scene 直接 import（两模块仍互不 import） |
| S6 击杀链 | `22058a5` | 1 | onMonsterDead（278 行）+ killContributors / pushProgressTasks / tuoguanKillReport / aoiEnabledFor / aoiRingPos / fubenRewards / maybeFubenClear → `modules/combat_scene/index.ts`；OFFICIAL_SPAWNS / OFFICIAL_POINTS / OFFICIAL_RESPAWN_SEC / OFFICIAL_AOI_RADIUS → `core/spawn-official.ts`（仅 `../data` → `../../data` 深度 +1，§2.10）；新增既有字段 `equipLvOf` 绑定；index 反向 import onMonsterDead/aoiEnabledFor/aoiRingPos/pushProgressTasks |
| fix | `206b01f` | — | `core/spawn-official.ts` 补 `import { readFileSync } from 'node:fs'`：漏了它 → 两个 `readFileSync` 被 try/catch 吞掉 → 官服表全空 → 回放 s2c111 actors 0.20/0.12（<0.6）红；新增 `test/unit/spawn-official.test.mjs` 钉住「表非空」（干净树 skip），反证：删 import ⇒ 单测红 |
| fix | `191a4ab` | — | `modules/combat_scene/index.ts` 补 `fullParamAttrsOf` import：onMonsterDead 的 `pushAttrs` 展开用它，缺失 ⇒ C2S_111 每次 `ReferenceError`（掉落/绑金/托管统计全 0；killreward 4/8、droploot 5/8、coop_combat 5/6、tuoguanpersist 17/20 红） |
| fix | `9f9c0c4` | — | `pushHgReady` / `refreshStateTasks` 改为直接 import（二者已在 9D/9E 从 deps 移除，不是字段）+ 两模块头注释同步 |

- **逐字校验**：`/workspace/.tmp/b9f/check-verbatim.mjs` 以各组 `HEAD:index.ts` 为基线，S5 19 块（18 函数 + FB_ALLOC_TTL_MS）**19/19 VERBATIM_OK**；S6 三组 **8/8 + 4/4 + 8/8 VERBATIM_OK**（合计 39 块，差异 0）。`core/spawn-official.ts` 两个数据表只有 `new URL('../data/…')` → `new URL('../../data/…')` 两处变化（脚本规范化后 `normalized_equal=true`），两个常量逐字相同。
- **骰点块不变**：`modules/combat_scene/index.ts` 的 r338 回放播种块（`REPLAY_RNG_SEED` / mulberry32 `rng()`）搬前（`97c0e33`）与搬后 md5 **`495cc19f5cf9a99952976d835ee935ab`**（627 字节，`IDENTICAL=true`），`rng()` 调用点 4 → 4。
- **自由标识符审计（§2.12）**：`/workspace/.tmp/b9f/audit2.mjs` 对每块做「函数体标识符 − 目标文件 import/顶层声明/deps 绑定/参数」，S5 **19/19 OK**、S6 **16/16 OK**、copyview **4/4 OK**。审计脚本本轮修掉一个假绿：属性访问正则把展开 `...foo(...)` 当成 `.foo` 剥掉，导致 `fullParamAttrsOf` 漏检（改为 `(?<!\.)\.` 后立刻报红）。
- **探针适配（非放宽）**：`check-tuoguanpersist` 的 P5 战报体原用 `sliceBetween(src, 'function tuoguanKillReport', 'const wss = new WebSocketServer')`，函数下沉后切片长度 0（负向断言会假红）⇒ 改为 `sourceBySuffix('modules/combat_scene/index.ts') + functionBody(src,'tuoguanKillReport')`，断言（长度>100 / ctx.log / TUOGUAN 指纹 / 不含 world.save|flush）一条未删；反证：把后缀改成不存在的文件 ⇒ 两条断言红并打印 `file missing`，恢复后 20/20。**本批没有需要扩大扫描范围的探针**（`check-coop-fuben` 的三条正则走 `readServerSource()` 全 server/src 拼接，`check-combatlog`/`test/unit/combatlog.test.mjs` 用 `sourceDefining('function pvpCombatPreview')` 本就位置无关）。
- **门禁**：每 commit §4.1 七项 + `gate:static` + `npm test` + 启动烟测（`WORLD_FILE=/workspace/.tmp/b9f/world-smoke.json`，`listening 0.0.0.0:9100`）。最终数字：`STRIP_TYPES_OK 221/221`、`MODULE_WIRING_OK modules=14`、`COVERAGE_GATE_GREEN handlers=1065 sends=1201`、`REFACTOR_MAP_OK handlers=1065 modules=14`、`PROTO_COMPAT_FULL_OK blocked_signals=0`、`PROTO_ADAPTER_OK ISHOT_RATCHET direct=394 baseline=394`、`DEP_SURFACE fields=46 dead=0 one_use=0 multi=46 refs=443 deps_lines=136`、`npm test 482/482`。
- **批次关口**：并行验收 **189/189 ACCEPTANCE_ALL_GREEN**（`/workspace/.tmp/b9f/acc-parallel3`，wall 315s / 4 分片，无红项）；回放 **4/4 OFFICIAL_REPLAY_ALL_GREEN**（seed 42，`/workspace/.tmp/b9f/replay`）。
- **踩坑（本批全部由运行期/回放暴露，静态门禁与单测全绿）**：① 漏 `node:fs` ⇒ 官服表静默为空，只有回放 actors 比例能看出；② 漏 `fullParamAttrsOf` ⇒ 只有 e2e 击杀结算能看出；③ `pushHgReady`/`refreshStateTasks` 误当 deps 字段（9D/9E 已移除）；④ `roomPeers` 在 `shared/room/roomsync.ts` 而非 `rooms.ts`。结论：§2.12 审计要配合「启动烟测 + 至少一条击杀 e2e + 回放」，纯静态不够。
### 22.13 r344 Batch 9G 实际执行（P5-6 = 22.1.4 S7 域接口纯类型拆分 + 漏引用静态门禁）

背景：9A/9D/9E/9F 四批第一轮验收全部大面积红，根因清一色是「搬家后漏 import / 漏 export」；
而 strip / wiring / coverage 三个静态门禁都只做语法与表结构对账，不做名字解析——wiring 甚至按反引号
整段跳过模板串（模板里的引用看不见），且只对账 index.ts 顶层声明。所以每批都要拿 5 分钟全量验收兜底。

#### 22.13.1 新门禁：`tools/check-unresolved-symbols.mjs`（`gate:static` 第 7 项）

- **方案**：`tsc --noEmit`（typescript 5.9.3，devDependency）+ `tsconfig.gate.json`（只 include `server/src/**/*.ts`），
  只取五类诊断：`TS2304`（找不到名字）/ `TS2305` + `TS2614`（目标模块没有该命名导出）/ `TS2724`（导出改名）/
  `TS2307`（模块路径解析不到），外加一条窄口径 `TS2339 Property 'x' does not exist on type 'ServerDeps'`
  （deps 字段删了但模块还按字段取，9f9c0c4 那一类）。其余类型诊断（TS2345/2339 等）不参与，避免历史类型噪音变假红。
- **为什么不写轻量扫描器**：漏 import 的判定需要完整作用域语义（形参/解构/catch/块级 let）、模板串 `${}` 递归、
  对象字面量键 vs 引用、标签、可选链；手写一遍就是把 wiring 的假绿风险再抄一遍。tsc 是唯一同时给出
  「自由标识符」与「命名导出是否存在」的成熟实现，且不需要 `server/data`（干净检出可跑）。
- **成本**：typescript 5.9.3 = 132 文件 / 23.6MB 解包（tarball ~4MB），`npm ci` 多 1 个包；
  本地 `gate:static` **4.0s → 10.6s**（tsc 本体 5.9s）；CI 同一 job，不新增步骤（`ci.yml` 只加注释说明）。
- **误报 0**：HEAD 首跑 11 条命中全部人工确认为真漏引用（见 22.13.2），修完后 `UNRESOLVED_SYMBOLS_OK files=222`。
- **反证（自检必须能红）**：注入 `notImportedAnywhere(1)` ⇒ `TS2304` 红；`import { ts, tsMissingExport }` ⇒ `TS2305` 红；
  tsc 退出码非 0 且解析不到任何诊断（配置错/编译器崩）⇒ 直接红，不把「0 命中」当绿；`server/src` 下 `.ts` 数为 0 ⇒ 红（锚点失效）。

#### 22.13.2 历史坏点反证（临时 worktree + `--root`，五个全部 RED）

| 修复 commit | 还原到的坏点 | 新门禁命中 |
|---|---|---|
| `206b01f` | `22058a5` | `core/spawn-official.ts:8/20 TS2304 readFileSync`（漏 `node:fs`） |
| `191a4ab` | `206b01f` | `modules/combat_scene/index.ts:508 TS2304 fullParamAttrsOf` |
| `31eddf5` | `ee8b86c` | `csStrengthVerList` / `Ctx` / `afExchangeCoinId` / `afExchangeBuy` / `nyFishCostIds` / `nyFishBuy` / `lzFishShopPayload` / `nyCoinId`（25 条） |
| `9689f1a` | `8806054` | `modules/activity/index.ts:270/280/296 TS2304 Ctx`（模块末尾漏 export） |
| `9f9c0c4` | `191a4ab` | `combat_scene/index.ts:209/210/2408/2409 TS2339 ServerDeps 无 pushHgReady/refreshStateTasks` |

#### 22.13.3 首跑在 HEAD 上抓到的 11 处真漏引用（commit `6399c32` 全部修复）

| 类 | 位置 | 缺失符号 | 影响 |
|---|---|---|---|
| 运行期 | `modules/bag_equip/index.ts:1134` | `allShop`（定义在 `shared/shop/shop.ts`） | 命中即 `ReferenceError`（拍卖/商店合法性判定） |
| 运行期 | `modules/blacksmith/index.ts:1014`（688 坐骑进阶） | `getMount`（`shared/mount/mounts.ts`） | `world.save()` 之后、`send(688)` 之前抛错 ⇒ 客户端收不到进阶回包 |
| 运行期 | `modules/blacksmith/index.ts:871`（强化日志） | `ts`（index.ts 私有 const） | 模板串里 `${ts()}`，命中即抛错；按 §2.8 不能 import index ⇒ 原样下沉 `core/time.ts` |
| 类型位 | `index.ts` ×4、`blacksmith`、`gm` | `ItemRecord` / `MonsterDef` | strip 后擦除，运行期无影响；但类型保护失效 |
| 类型位 | `modules/arena/arenacross.ts:349` | `AcRankRow`（全仓无定义） | 真实类型是同文件 `AcRow` ⇒ 改用它 |
| 类型位 | `modules/task/index.ts:51` | `type TaskState`（`tasks.ts` 只导出 TaskDef/TaskGoal） | 改从 `core/store.ts` 取（与 index.ts 同一份） |

#### 22.13.4 S7 域接口纯类型拆分（5 组，一组一 commit）

判据：`core/deps.ts`（以及 `core/store.ts`）里 `import type ... from '../modules/**'` 的每一处 = 一个「域接口」。
搬完后 **core 对 modules 的类型依赖全部指向各域 `types.ts`**；实现文件保留 `import type` + `export type` 两行 re-export，
既有 import 点零改动。

| 组 | commit | 新增类型文件 | 搬走的声明 |
|---|---|---|---|
| 1 tuoguan | `784fdae` | `modules/tuoguan/types.ts` | `GjState` / `GjLog` / `GjStats` / `GjBeforeMap` / `GjRun` |
| 2 guild/mota | `11beb9e` | `modules/shared/guild/types.ts` | `MotaState` |
| 3 shop | `baed5d5` | `modules/shop/types.ts` | `Listing` |
| 4 shared/misc | `b7d90b7` | `modules/shared/misc/types.ts` | `B4Spend` / `B4Grant` / `B4Result` |
| 5 hex | `c4e5116` | `modules/hex/types.ts` | `HexMark` / `HexSave`（`core/store.ts` 的那处） |

- **零运行时证明（逐字节）**：Node 的 `stripTypeScriptTypes` 是「保长度空白化」，类型擦除会留下等长空白，
  所以「strip 后逐字节」按 **tsc `--removeComments` 编译产物** 比对（编译产物是纯代码，格式化由编译器统一）：
  每组都把 HEAD 与工作区各编译一次（`/workspace/.tmp/b9g/proof-emit.sh`），**既有 222/223/224/225/226 个 `.js` 逐字节一致**，
  唯一差异是每组新增的 `types.js`，内容只有 `export {};`（无任何运行时语句）。
- `HexPhase` 不跨域，留在 `hexfield.ts`；`core/{playerview,progress,equiprandom,multiplayer,savefix}.ts` 对 modules 的**运行期函数**依赖不在 S7 范围（属 S8/后续）。

- **门禁（每 commit 真跑）**：§4.1 七项 + `gate:static`（含新门禁）+ `npm test` + 启动烟测（`WORLD_FILE=/workspace/.tmp/b9g/smoke/world-smoke.json`，`listening 0.0.0.0:9391`）。
  最终数字：`STRIP_TYPES_OK 227/227`、`UNRESOLVED_SYMBOLS_OK files=227`、`MODULE_WIRING_OK modules=14`、
  `COVERAGE_GATE_GREEN handlers=1065 sends=1201`、`REFACTOR_MAP_OK handlers=1065 modules=14`、`PROTO_COMPAT_FULL_OK blocked_signals=0`、
  `PROTO_ADAPTER_OK ISHOT_RATCHET direct=394 baseline=394`、`npm test 482/482`。
- **批次关口**：并行验收 **189/189 `ACCEPTANCE_ALL_GREEN`**（`/workspace/.tmp/b9g/acc-parallel`，wall **317s** / 4 分片，**首轮即绿**、无红项）；
  官服回放 **4/4 `OFFICIAL_REPLAY_ALL_GREEN`**（`REPLAY_RNG_SEED=42`，`/workspace/.tmp/b9g/replay`，wall **112s**）；
  四个 profile 的 WARN 行与 `/workspace/.tmp/b6a/replay` **逐行相同**（1/1/5/1 行，md5 `4d338fe9`/`4d338fe9`/`6e4d3c80`/`549eceef`，逐行 diff 为空）。
- **首轮一次绿**：是。9A/9D/9E/9F 那种「静态全绿、5 分钟全量才红」的漏引用本批没有复现——新门禁在 commit 前就红了 11 处并当场修完。
- **踩坑（本批三条，全部关于「零运行时」怎么证）**：
  ① Node 的 `stripTypeScriptTypes` 是**保长度空白化**，类型搬走 / `import type` 增删都会改变 strip 输出的空白，
     「strip 后逐字节一致」按字面不可能成立；正确口径是 **tsc `--removeComments` 的编译产物**（纯代码 + 编译器统一格式化），
     本批每组都用它证明「既有 .js 逐字节一致，只多一个 `export {};`」。
  ② `check-modules-wiring` 的 `stripLiterals` 按反引号整段跳过，模板串里的 `${ts()}` / `${getMount(id)}` 对它是不可见的——
     这正是 9A~9F 假绿的直接原因之一（`ts` 还是 index.ts 顶层声明，wiring 本该对账到却看不见）。
  ③ 类型搬运必须写 `import type` / `export type`：strip 会把它们擦成空白；写成普通 `import { SomeType }` 则保留成运行期 import，
     目标文件是纯类型文件时启动即 `does not provide an export named`。
- **剩余 P5**：S8 窄接口已随 9H 完成（见 §22.14）；P5-2 的 G2（handler 体内 394 处）与 G3–G5 待用户裁定。

### 22.14 r344 Batch 9H 实际执行（3 处潜伏崩溃补测试 + S8 窄接口）

#### 22.14.1 3 处运行期 ReferenceError 的引入 commit（git log -S / blame 实证）

| 位置 | 缺失符号 | 引入 commit（哪一批） | 机制 |
|---|---|---|---|
| `modules/bag_equip/index.ts:1134`（461 自动进食） | `allShop` | `35c70d9` r324 S1（bag_equip 80 handler 搬出 index.ts） | index 当时有 `import { allShop, … } from './shop.ts'`（`35c70d9:server/src/index.ts:19`）；handler 461 搬进模块时没带这行 import |
| `modules/blacksmith/index.ts:1014`（688 坐骑进阶） | `getMount` | `103d91d` r324 S1（blacksmith 27 handler 搬出 index.ts） | index 当时有 `import { getMount, loadMaJiuLv } from './mounts.ts'`（`103d91d:server/src/index.ts:97`）；模块只 import 了 `loadMaJiuLv` |
| `modules/blacksmith/index.ts:871`（53 强化日志） | `ts` | `103d91d` r324 S1（同上） | `ts` 是 index.ts 私有 `const`（`103d91d:server/src/index.ts:693`），模块不得 import index（§2.8），搬函数时模板串 `${ts()}` 原样留下 |

- `c5c9527` r335 S1 只是把 7 个模块文件改名为 `index.ts`，不是引入点；三处都在 `6399c32` r344 S26 修复（前两处补 import，`ts` 原样下沉 `core/time.ts`）。
- **新测试**（`npm test` 485/485，干净树 346 pass / 13 skip / 0 fail）：
  - `test/behavior/bag-461-zidongjinshi.test.mjs`：registerBagEquip → resolveHandler(461) → 用 ShopData 的 type=4 普通商城行驱动，断言 code=0 / 回显 / `p.zidongjinshiId` 落库 / `world.save()` 一次；
  - `test/behavior/blacksmith-mount688.test.mjs`：registerBlacksmith → 688，用 MountSystemData 真坐骑驱动，断言 `{strValue:id,intValue:2}` / 等级落库 / 进阶日志；
  - `test/behavior/blacksmith-stren-log.test.mjs`：registerBlacksmith → 53，用 StrenExpendLvData 的 0 级行驱动，断言 53 回包 lv=1、部位等级落库、日志带 `ts()` 时间戳前缀。
  三条都按 `test/behavior` 口径在无 `server/data` 的干净树 skip。
- **回退反证**：临时 worktree（`/workspace/.tmp/b9h/wt-revert`）`git revert --no-commit 6399c32` 后，三条测试 **3/3 红**，异常正是 `ReferenceError: allShop / getMount / ts is not defined`，栈顶行号 1134 / 1014 / 871；HEAD 3/3 绿。证据 `/workspace/.tmp/b9h/revert-proof.log`。

#### 22.14.2 P3/P5 搬迁后「无任何验收或测试覆盖」的 handler 路径普查（只登记，不补）

- **口径**：handler 表 1065 条（`tools/lib/server-src.mjs` 的 `scanHandlerTable`，全部位于 P3 拆出的 `modules/**`；P5 下沉的辅助函数由这些 handler 调用）。
  - 验收覆盖 = 本批 189/189 验收（4 分片 + 自起服 e2e）在 `/workspace/.tmp/b9h/acc-start` 之后写入 `/workspace/.tmp/**/*.jsonl` 的全部 c2s `msgId`（共 63 个 traffic 文件，含隔离端口 e2e 的固定目录）；
  - 测试覆盖 = `test/**/*.mjs` 里 `resolveHandler(<id>)` / `handler<id>(…)` / `send(<id>,…)` 直接驱动的号。
- **结果**：验收流量踩到 **579 / 1065**；测试额外覆盖 **4** 条（71 / 461 / 688 / 1788，其中 461、688 正是本批新增测试）；并集 **583**；**482 条（45.3%）没有任何验收或测试覆盖**。
- **按模块**：activity 108、guild 75、bag_equip 57、fuben_room 53、shop 43、skill_talent 34、recharge_gift 34、combat_scene 21、gm 17、blacksmith 15、social 15、task 5、auth 3、misc 2。完整 482 行清单：`/workspace/.tmp/b9h/uncovered-handlers.txt`。
- **前 20 个**（升序；req 列取自 `proto/hot/msgmap.json`）：

| # | msgId | 模块 | req | 路径 |
|---:|---:|---|---|---|
| 1 | 2 | auth | CreatePlayerReq | 建号 |
| 2 | 12 | gm | IntMsg | GM 子命令 |
| 3 | 22 | combat_scene | ReliveReq | 复活 |
| 4 | 29 | gm | IntStrMsg | GM 装备页签 |
| 5 | 30 | gm | IdMsg | GM 子命令 |
| 6 | 39 | auth | IdMsg | 原样回显 |
| 7 | 40 | gm | IntStrMsg | GM 礼包兑换码 |
| 8 | 41 | auth | CrossLoginMsg | 跨登录 |
| 9 | 56 | gm | Int2StrMsg | GM 道具锁 |
| 10 | 57 | gm | MoveItemReq | GM 移动道具 |
| 11 | 60 | blacksmith | DecomposeSet | 自动分解设置 |
| 12 | 63 | blacksmith | IntStrMsg | 装备升级 |
| 13 | 64 | blacksmith | IntStrMsg | 装备洗练 |
| 14 | 66 | blacksmith | DecomposeReq | 分解材料预览 |
| 15 | 67 | blacksmith | ReforgeReq | 重铸 |
| 16 | 69 | blacksmith | IdMsg | 精造重置 |
| 17 | 70 | bag_equip | IdMsg | 装备对比 |
| 18 | 81 | bag_equip | IdMsgVer | 藏品激活 |
| 19 | 82 | bag_equip | IdMsgVer | 藏品升级 |
| 20 | 83 | bag_equip | IdMsgVer | 藏品升星 |

> 边界：只统计「客户端实际发出 c2s」的 handler 路径；服务端内部调用/纯推送路径不在口径内。本批按任务要求**不补**这 482 条，只登记。

#### 22.14.3 S8 窄接口下发（4 组，一组一 commit）

判据：14 个模块入口原来统一 `registerXxx(deps: ServerDeps)`，模块实际只用到 46 个字段中的 8–24 个。改为模块本地 `type XxxDeps = Pick<ServerDeps, …>`，register 参数与模块级 `let` 绑定都改用该类型；字段集由 `register()` 里的 `x = deps.x` 赋值块自动抽取，并与模块内 `ServerDeps['x']` 引用逐一核对（assignedNotRef=[]、refNotAssigned=[]）。

| 组 | commit | 模块（字段数） | 合计 |
|---|---|---|---:|
| 1 | `863ec86` | misc 8 / gm 16 / social 9 / skill_talent 11 | 44 |
| 2 | `dd3243c` | shop 17 / blacksmith 14 / recharge_gift 15 | 46 |
| 3 | `a86fbe4` | bag_equip 20 / activity 24 / task 14 | 58 |
| 4 | `1214229` | combat_scene 23 / fuben_room 21 / guild 15 / auth 13 | 72 |

- **覆盖**：`deps: ServerDeps` 残留 **0**，`Pick<ServerDeps` **14** 个模块入口；共享子模块 `loginbatch` / `copyview` / `wallet` 原本就是本地 api 类型。`core/deps.ts` 仍 136 行 / 46 字段，`index.ts` 仍 3,114 行。
- **零运行时证明（逐字节）**：每组都把 HEAD 与工作区各 `tsc --removeComments` 编译一次（`/workspace/.tmp/b9h/proof-emit.sh`），**227 / 227 个 `.js` 逐字节一致，`diff` 0 行**（四组均打印 `EMIT_JS_IDENTICAL`）。
- **类型耦合数字**：`check-deps-surface` 的 `refs`（模块内 `ServerDeps['x']` 引用）**443 → 223**；fields=46 / dead=0 / deps_lines=136 不变。
- **每 commit 门禁**：§4.1 七项 + `gate:static` + `npm test` + 启动烟测（`listening 0.0.0.0:9391`）。最终数字：`STRIP_TYPES_OK 227/227`、`MODULE_WIRING_OK modules=14`、`COVERAGE_GATE_GREEN handlers=1065 sends=1201`、`REFACTOR_MAP_OK handlers=1065 modules=14`、`PROTO_COMPAT_FULL_OK blocked_signals=0`、`PROTO_ADAPTER_OK ISHOT_RATCHET direct=394 baseline=394`、`UNRESOLVED_SYMBOLS_OK files=227`、`npm test 485/485`。
- **批次关口（首轮即绿）**：并行验收 **189/189 `ACCEPTANCE_ALL_GREEN`**（`/workspace/.tmp/b9h/acc-parallel`，wall **316s** / 4 分片）；官服回放 **4/4 `OFFICIAL_REPLAY_ALL_GREEN`**（`REPLAY_RNG_SEED=42`，`/workspace/.tmp/b9h/replay`，wall **112s**）；四个 profile 的 WARN 行与 `/workspace/.tmp/b6a/replay` **逐行相同**（2/2/6/2 行，逐行 diff 为空）。
- **本批未改产品逻辑**：S34 只加测试；S35–S38 只改类型（编译产物逐字节一致）。无协议号/字段/发包顺序/数值变更。
- **剩余 P5**：S8 已完成，P5-4 全部收官；P5-2 的 G2（handler 体内 394 处）与 G3–G5 仍待用户裁定（本批未动）。

### 22.15 r345 Batch 10A：全 handler「能跑不崩」冒烟（1065 × 2 载荷变体）

#### 22.15.1 口径与实现

- **目的**：把 §22.14.2 的 482 条零覆盖路径纳入一张最小网——每个 handler 至少被真实调用一次，崩就红。**本批不改 `server/src`**。
- **文件**：`test/smoke/_harness.mjs`（夹具）+ `test/smoke/handlers.test.mjs`（用例），只进 `npm test`。
- **覆盖**：`router.ids()` **1065** 条 × 2 个载荷变体 = 2130 次调用；另有 2 条结构对账用例：① 源码 handler 表（`tools/lib/server-src.mjs` 的 `scanHandlerTable`，1065）与 router 注册表**双向逐号**一致（少注册/多注册都红）；② 冒烟注册的 14 个模块集合与 `index.ts` 的 `MODULE_REGISTRY` 原文一致（冒烟自己调 `registerXxx`，不查这条就看不见「index.ts 里删掉一行注册」；锚点取不到同样红）。
- **载荷**：变体一 `defaults` = 该号 req 类型的 protobuf 默认值（`core/proto.ts` 的 `blank`：全 0 / 空串 / [] / {}）；变体二 `common` = 把载荷里所有 string 字段（嵌套 ≤3 层）填成真实 id `5000001`（MountSystemData 坐骑）。370 个号在 msgmap 里没有 req 类型（纯推送 / 无表号），按空帧 `null` 调用（等价于客户端发空载荷）。
- **断言三条**：① 调用不抛异常（ReferenceError / TypeError / 其它）；② 下发帧能按 resp 类型编码（`encodeResp`，与 `index.ts` 的 `send` 同一条路径）并能解码回读（push 帧允许回退 req 类型，与 `encodePush` 同口径）；③ 结构对账（源码表 ↔ router ↔ `MODULE_REGISTRY`）。业务拒绝（负码 / 空状态 / 直接 return）算通过——本用例测的是「能跑不崩」，不是业务正确性。注意：解码回读是**同类型编解码的往返自检**（证明帧字节能被客户端同款 decoder 读出），真正有判别力的是「`encodeResp` 是否抛错」。
- **环境**：独立 world 副本（`server/data/world.json` → `mkdtemp` 临时目录后 `new World`，真实存档零写入，用完删除）；**不起网络服务**（只 import `modules/*` 的 `registerXxx` + `core/router`，绝不 import `index.ts`）；`PROTO_DIR=hot`（与 9100 验收服一致，688 的 `isHot()` 分支才可达）。
- **deps**：46 个字段全部显式给「类型正确的空实现」（数组/布尔/对象形状必须对，否则会把桩返回的 `undefined` 误报成 handler 的 TypeError）；`consumeItems` / `addItemToBag` 恒 `true`，只为让「材料/背包充足」的成功分支可达。未列字段由 Proxy 直接抛错（`core/deps.ts` 扩字段而夹具没跟 ⇒ 当场红，不静默 undefined）。
- **夹具玩家**：存档副本里等级最高的角色（lv149，真实 2059 件道具 / 坐骑 / 技能 / 任务状态），`money` / `gold` 抬到 ≥1e9、`mounts` 补 `5000001`；每个变体前用 `structuredClone` 快照原地还原（保持 `world.byId` 的对象身份）。
- **干净树**（无 `server/data`）：整个文件 skip（2 条 skip），与 `test/behavior` 同口径；CI 走的正是这条路。

#### 22.15.2 结果：崩溃 0（如实登记）

- 本批起点 HEAD（`f0446e3`）全量跑：**1068 用例全绿、1065/1065 号调用、2130 次变体调用、崩溃 0**（`ReferenceError` / `TypeError` / 未捕获异常均为 0）。按任务要求「崩 0 也如实写」。
- 唯一**非崩溃**缺陷（只登记，不修）：**310 / 312 的 `ctx.send` 帧在 msgmap 里没有 resp 类型**（`proto/hot` 与 APK 表都只有 req），生产环境 `index.ts` 的 `send` 会 `encodeResp` 抛错后**吞掉整帧**（只打 `!! encode S2C_310 failed` 日志）：
  - `310`（fuben_room，RoomMatch）建好房间后 `send(310, roomPayload(room))`；
  - `312`（fuben_room，IntStrMsg）在 `uuid != 0` 时 `send(312, { intValue: 0, strValue })`。
  - 两者都在 §22.14.2 的 482 条零覆盖清单里（该清单第 73 / 75 行），所以 189 项验收从未暴露。严重程度：**中**（客户端收不到房间匹配/申请回包，但不崩、不影响存档）。冒烟把这两个号冻结成 `KNOWN_NO_RESP`，新增同类号会让用例红（强制登记）。

#### 22.15.3 回退反证（证明能抓真崩）

- 临时 worktree（`/workspace/.tmp/b10a/wt-revert`，`git revert --no-commit 6399c32`）跑**同一个测试文件**：**3 红**，正是 §22.14.1 那三处：

| 号 | 模块 | 栈顶（回退树） | 异常 | 命中的变体 |
|---:|---|---|---|---|
| 53 | blacksmith | `modules/blacksmith/index.ts:889` | `ReferenceError: ts is not defined` | defaults + common |
| 461 | bag_equip | `modules/bag_equip/index.ts:1158` | `ReferenceError: allShop is not defined` | 仅 common |
| 688 | blacksmith | `modules/blacksmith/index.ts:1032` | `ReferenceError: getMount is not defined` | 仅 common |

- 461 / 688 只有 `common` 变体能抓到：`defaults` 的 `str=''` 会停在 `if (!want)` / `no-cfg` 早退——这正是「一组默认值不够、必须加一组常见值」的实测依据。
- **基线对照（56f1b7d 搬迁前）**：`index.ts` 同时有 `allShop` / `getMount` 的 import（26 / 108 行）与 `const ts`（701 行）⇒ 三处都是**搬迁引入**（`35c70d9` / `103d91d`），不是旧代码自带；HEAD 上崩溃 0，故本批无「旧代码就有」的项。
- 证据：`/workspace/.tmp/b10a/revert-smoke-final2.log`（3 红 + 三条 ReferenceError 原文），HEAD 同文件 **1068/1068** 绿。
- **锚点自检**：新增的 `MODULE_REGISTRY` 对账第一版正则写错（类型里的 `=>` 吞掉了锚点），测试当场红并打印 `anchor missing`，改正后绿——符合 §4.1.8「锚点失败必须红」。

#### 22.15.4 运行时长

- 单文件：**10.4s**（**1068** 用例 = 1065 号 + 3 条结构对账，2130 次调用，Node 24 `node --test`）。
- `npm test` 总时长：**1.8s → 11.1s**（+9.3s；用例 485 → 1553），远低于「总时长 +60s」上限，**无需分片**。
- 干净树：`npm test` **361 用例 / 346 pass / 15 skip / 0 fail**（新增 2 条 skip；CI 走的正是这条路，故 CI 侧冒烟覆盖为 0，属任务要求的口径）。

#### 22.15.5 局限（下一批可补）

- **deps 是桩**：不复制 `index.ts` 的业务逻辑——`consumeItems` / `addItemToBag` 恒 true（「材料不足 / 背包满」分支不覆盖）、`hjViewPlayer` 只返回浅拷贝（与 `index.ts:3053` 的真实 ViewPlayer 形状不同）、`takeLastRawIds` 恒 `[]`（依赖原始 id 的 89 / 997 会提前返回）。
- **载荷比生产更「满」**：`blank()` 给全量默认值（`list: []`、嵌套 `{}`），而生产 `decodeReq` 用 `{ defaults: false }` 返回**稀疏对象**（客户端没设的键根本不存在）⇒ `d.list.map(...)` 这类「没判空」的崩溃测不到。下一批可加 `null` / 稀疏变体（本轮未加，避免把「非法载荷」误判成崩溃）。
- **帧统计**（2130 次调用）：**2383 帧 / 772 帧空载荷**（空帧只验「不发坏帧」，不做解码回读）；**20 个号两个变体都不回帧**：7 / 8 / 13 / 14 / 22 / 23 / 64 / 182 / 201 / 209 / 214 / 250 / 304 / 310 / 312 / 321 / 1502 / 1792 / 1821 / 2025——其中 310 / 312 是「有 send 但无 resp 类型」，其余是业务拒绝走 `ack` 或不回。
- **解码回读是往返自检**（同类型编解码），不是独立 schema 校验；`coerce()` 会静默丢响应类型没有的键，而 `PROTO_DROP_AUDIT` 默认关闭 ⇒ 「服务端算了却发不出去」的**字段级**丢弃本冒烟不查（只查「整帧发不出去」）。
- **状态边界**：只还原 `player`（`structuredClone` 原地回填）；`world.auction` 活引用、房间 Map、登录批定时器等 world/模块级状态跨用例累积，等价于「一台已经处理完全部请求的服务器」；用例顺序固定为 msgId 升序，结果可复现。
- **干净树整文件 skip** ⇒ CI 侧冒烟覆盖 0（与 `test/behavior` 同口径，任务要求）。
- 只测「不崩 + 帧可编码」，不测业务正确性——业务覆盖仍以 189 项验收为准；§22.14.2 的 482 条现在是「至少被调用一次」，不等于「有验收」。

#### 22.15.6 踩坑（三条，第 1 条已回写 AGENTS.md）

1. **验收期间并发跑 `npm test` = 假红**：首轮并行验收与 `npm test` 撞车，`fate` 探针的 1524 断言读帧**没有等待窗口**（`await send` 后立刻 `last()`），CPU 抢占下拿到空帧 ⇒ `FAIL A 1524 定制骰` ⇒ 4 分片 faststop（189 项只剩 104 pass / 85 fail，其余 85 条全是「没跑就被标 FAIL」）。清场单跑同一分片 `fate` 12s 绿、整套复跑 **189/189**。已补进 `AGENTS.md` §1.3：验收期间 `npm test` 也不许并发。
2. **`World.save()` 是 1s debounce**：测试收尾若先 `rmSync` 临时目录，那次 flush 会 ENOENT 失败并**重新排队重试**（无限重试 ⇒ 进程不退出）；改为在 `process.once('exit')` 里删临时目录，正常退出前不碰它。
3. **faststop 后必须清端口再复跑**：首轮分片 faststop 后残留的 92x0 HOT 服没被回收，第二轮 shard-1 启动即 `EADDRINUSE: 9210`（新服死、旧服应答），`wait_port` 仍判 READY，直到旧服被上一轮清理杀掉才集体 `ECONNREFUSED` ⇒ 假红。复跑前按 `/proc/*/cmdline` 清干净并确认 92x0 / 192x0 无监听。

#### 22.15.7 r346 Batch 10B：稀疏/边界变体 + 编码层丢帧审计（补 10A 的两条局限）

##### 口径与实现

- **载荷变体 2 → 4**：`defaults`（全量默认值）/ `common`（string 填真实 id `5000001`）/ `sparse`（每层只保留偶数下标字段、repeated/map 置空，模拟 `decodeReq({defaults:false})` 的稀疏对象）/ `boundary`（有符号整型 `-1`、uint32 `2^31-1`、uint64 `Number.MAX_SAFE_INTEGER`、string `''`、bool `false`、enum `0`）。1065 号 × 4 = **4260 次调用**；695 个有 req 类型的号，sparse 顶层字段合计 893，对照 blank 的 1346（约 66%）。
- **边界取值只取客户端能发的值**：uint32/uint64 不给负数（`verify` 会拒），避免把非法载荷误判成服务端崩溃；0/空串已由 `defaults` 覆盖。
- **89/997 真实值路径**：`takeLastRawIds` 不再是 `() => []`。`primeRawIds(id)` 按号预置真实值——89 = 存档背包前 3 个真实 uuid，997 = `FuWenFuliData` 第一行真实 id（`10001`，角色 `fuwen.total=2674` 足够过门槛）；取后清空，与 `index.ts:2978-2987` 的帧解析器语义一致。实测 89 下发 `S2C_89{list:[I0050001×204, I0020133×1, I0020102×928]}`（`resp=IntStrMsgList`），997 `ack code=0` 走到领取成功分支。
- **编码层丢帧审计**：`_harness.mjs` 在 `proto.ts` 求值前设 `PROTO_DROP_AUDIT=1`；每个号每个变体调用后 `takeDrops()` 排空（handler 抛错也排空，防串号）。冻结清单 `test/fixtures/proto-drop-baseline.json` 分两段：`noResp`（整帧发不出去）+ `fieldDrops`（`coerce()` 静默丢键）。**新增 `(msgId,kind,type,keys)` 或新增 noResp 号 ⇒ 当场红**；清单条目本批未复现也红（强制同步，不养僵尸条目）。

##### 结果：崩溃 0，字段丢弃 2 号（均为旧代码已有，只登记不修）

- **崩溃 0**：4260 次调用中 `ReferenceError` / `TypeError` / 未捕获异常均为 0；`npm test` 1069 条冒烟用例全绿。
- **整帧吞**：仍只有 **310 / 312**（fuben_room，`send` 无 resp 类型，`encodeResp` 抛错后生产 `index.ts` 吞帧）；4 个变体各命中 1 次。10A 已登记，`56f1b7d` 已有（`server/src/modules/fuben_room/index.ts` 310/312 与 `proto/hot/msgmap.json` 当时就无 resp）。严重度**中**。
- **字段丢**（`PROTO_DROP_AUDIT` 首次接入冒烟后暴露）：

| 严重度 | 号 | 模块 | 丢弃键 | 来源（栈顶/函数） | 56f1b7d 是否已有 |
|---|---:|---|---|---|---|
| 低 | 951 | fuben_room | `CopyMapMonster.time` | `dmjBossInfoPayload()`（`damijing.ts:379` 回 `time`）→ `hjMonsterPayload()` → `ctx.send(951)` | **是**（`huanjing.ts`/`damijing.ts` 自 56f1b7d 起零 diff） |
| 低 | 1831 | combat_scene | `DreamRankResp.maxRank,myScore` | `wbRankPayload()`（`worldboss.ts:431-432` 回 `myScore/maxRank`）→ `ctx.send(1831)` | **是**（`worldboss.ts` 自 56f1b7d 起零 diff） |

- 两条都只是「服务端算了但响应类型没有该字段」，整帧仍可编码/解码；客户端契约里 951 用 `leftime`/`boxCount`、1831 用 `myRank`/`sllyHurt`，故判**低**，本批不动 `server/src`。
- **冻结清单**：`noResp` 2 条（310/312）+ `fieldDrops` 2 条（951/1831）；新增即红，已在 `test/fixtures/proto-drop-baseline.json` 固化。

##### 回退反证（两条都实测红）

- **丢帧审计**：临时删掉 baseline 的 951 条目，`node --test --test-name-pattern 'C2S_951 '` ⇒ **红**，四个变体各打印 `编码层丢弃未登记 S2C_951 resp CopyMapMonster keys=time`；恢复 baseline 后绿。证据 `/workspace/.tmp/b10b/revert-drop.log`。
- **稀疏变体抓崩溃**：临时 worktree 把 164（shop）改成 `const __proof = d.count.length;`（`count` 是 sparse 丢掉的第 2 个字段）。`C2S_164` 只 **sparse 变体红**：`TypeError: Cannot read properties of undefined (reading 'length')`；defaults/common/boundary 绿（`count=0/-1` 时 `0.length` 不抛）。证明 sparse 确实比 blank 多抓一类「没判空」崩溃。证据 `/workspace/.tmp/b10b/revert-crash.log`。

##### 时长与干净树

- 冒烟单文件：**18.1s**（1069 用例，4260 次调用，4743 帧 / 1557 空帧）。
- `npm test`：**19.2s**（基线 11.1s，**+8.1s**；用例 1553 → 1554，冒烟 1068 → 1069）。远低于本批「+30s」上限，无需分片。
- 干净树（无 `server/data`）：`npm test` **363 用例 / 346 pass / 17 skip / 0 fail**（冒烟 4 条 skip）；CI 走的正是这条路。

##### 仍存的局限

- 仍是「直接调 handler + 同类型编解码往返」，不是真实客户端 wire 解码；`coerce()` 的字段丢弃现在能抓，但「字段值语义不对」仍不查。
- 370 个无 req 类型的号仍按空帧 `null` 调用；sparse/boundary 对它们没有增量。
- 只还原 `player`，world/模块级状态跨用例累积（与 10A 同口径）；用例顺序仍按 msgId 升序，可复现。
- 业务正确性仍以 189 项验收为准；本批只是把「能跑不崩 + 帧能发出去」的网织密。


### 22.16 r348 Batch 11B：OLD 协议表摘除 + isHot 全量收敛（§22.2 路线收官）

#### 22.16.1 先验回放（3a/3b 判定）

- **4 段官服回放零 OLD 依赖，实证而非静态推断**：临时把 `proto/gamepb.proto`/`proto/msgmap.json` 改名 `.off` 后跑
  `run-official-replay-parallel.sh` ⇒ **4/4 GREEN**（`/workspace/.tmp/b11b/replay-nold.log`）。链路证据：回放起服 env 写死
  `PROTO_DIR=hot`（run-official-replay-e2e.sh:68）；replay-official.mjs / check-official-parity.mjs 只读 proto/hot；
  判据锚点 official-rules.json 的 `table=hot`；服务端 hot 模式只加载一张表、无 fallback。
- **189 项里依赖 OLD 的 20 项（去重后）**：①连 19100 的 3 个（hot_client/hot_table/hot_login_extend）+ 3 个「起服忘给
  PROTO_DIR」的 e2e（slot_sync_e2e/equip_slot_e2e/s3_items_e2e，删表后 ENOENT 硬红）；②静态读旧表的 13 个 unit；
  ③专测双表的 C 类 4 个（hot_client / hot_table / hot_login_extend / proto_compat）。C 类的 HOT 侧断言
  （hot_client :80-91 + hot_login_extend :136-159 共 14 项 + proto_compat SECTION3）**一条未删**，随 22.16.3 收敛保留；
  hot_table 的交叉矩阵无 HOT 侧断言（纯对照工具），按判据退役重写。验收没有「只测 OLD」丢 HOT 断言的项。
- **回放不依赖 OLD ⇒ 3b 判定通过**，3c 执行。

#### 22.16.2 摘除步骤（6 个 commit，每步 gate:static + npm test）

| 步 | commit | 内容 |
|---|---|---|
| 保底 | `pre-drop-old`（tag） | 摘除前全绿点（1dc92c8→858c9be），已 push |
| S4 | `b8abd17` | 加载层单表：core/proto.ts 删 PROTO_DIR 分支（protoRoot 固定 proto/hot），isHot() 恒真兼容名；check-proto-adapter 重写 HOT-only（删 OLD 对拍与跨表差异断言，HOT 表项 1298/字段 2596 保留） |
| S5 | `69f17d2` | 13 模块删 394 处裸 isHot() + 66 处 P.isHot（fubenpush 4 个默认参数 `hot = true`）；顺带清 3 处 B 类键名回退（603 `d?.str ?? d?.strValue`→`d?.str`、624 `d?.str2 ?? d?.str`→`d?.str2`）；探针先改：gift2133-unit 2133 反向断言、negcode-empty 565 反向断言 |
| S6 | `7478b02` | `git rm proto/gamepb.proto proto/msgmap.json proto/schema.json`；49 个探针路径机械切换 proto→proto/hot；gen_proto 默认输出改 proto/hot；yuanjing/tantan/tbcrelive/gift3/tbcgate 的「老表全缺」断言退役（HOT 断言保留） |
| S7 | `6af9fea` | 双表对照探针 5 个收敛单表（hot-client/hot-table/hot-login-extend/proto-compat/m4-tail-adapter，HOT 断言一条不减）；**修复 equipListOf 机器人崩溃**：`p.items.filter` → `(p.items ?? []).filter`（partnerCatalog 条目无 items，旧表分支删后裸暴露——acceptance 首跑 fuben_room 1073 假红根因） |

#### 22.16.3 结果与数字

- **isHot**：总 460（裸 394 + P.isHot 66）→ **0**；`ISHOT_RATCHET` baseline 394 → 0（只数裸调用）。
- **OLD 表三文件删除**：gamepb.proto 32,406B + msgmap.json 11,453B + schema.json 145,768B（-189,627B；行数计约 -1,390）。
- **§21.15 X 类**：16 → 2（退役 14 个 `0558abc`；保留 check-batch189b——`bag_equip/index.ts:1712` 注释引用，
  roadmap——README:14 活引用但 14 处死路径待修）。
- **teamfbactivity.ts**（57 行）+ check-teamfbactivity.mjs（137 行）删除（`858c9be`）：判「孤儿占位」——
  导出 4 个 payload 函数无 handler 无 register、server/src 零 import（唯一 import 是它自己的探针 --unit）；
  客户端确发 2141/2143/2145/2147（TeamFbActivityManager.ts:1 + 四个 View），但服务端真表实现早已接线
  （activity/index.ts:800-857、recharge_gift/index.ts:325-375、shared/activity/zhanqian.ts）⇒ 非「待接线核心」。
- **AGENTS.md 凭证红线**（`3b53d0c`）：禁检索/列出/读取任何本地凭证文件；CI 状态一律 GitHub 公开 API；
  已配置好的 git push 不受影响。
- **门禁**：gate:static 全绿（STRIP 226/226、WIRING 14、MAP 1065、PROTO_COMPAT_FULL_OK blocked=0、
  PROTO_ADAPTER_OK direct=0、UNRESOLVED files=226）+ npm test 1554/1554 + 并行验收 **189/189**
  （`ACCEPTANCE_ALL_GREEN`，wall 303s，`/workspace/.tmp/b11b/acc2`）+ 回放 **4/4**（wall 112s，
  `/workspace/.tmp/b11b/replay`；WARN/VERDICT md5 与 b6a 逐行一致 1b949c56/1b949c56/4424ce0c/467bb8a7）。

#### 22.16.4 踩坑（两条，均已回写探针）

1. **「删死分支」会暴露被它挡住的崩溃**：playerview.equipListOf 直取 `p.items.filter`，佣兵条目（无 items）此前
   靠 `if (!isHot()) return` 提前返回挡住。S5 删分支后，**同号 1073 的 code=-1 应答会把上一帧的机器人队态原样回发**
   （服务器日志 925/926 两帧 bytes=1594 完全相同）⇒ fuben_room e2e 3 条假红。教训：删门控前先审「恒假分支是否
   在替正常路径挡 NPE」——单跑隔离服 84/84 全绿也会漏（触发条件是分片满载下的 392ms 应答延迟）。
2. **同号 -1 应答复用上一帧 payload**：`ctx.send(1073, mzTeamPayload(p), ok ? 0 : -1, uuid)` 在 mzAdd 失败时
   仍发全量 MzTeam（含已成功加入的伙伴）——是既有行为，验收口径靠「code 判定 + 后续 1074 重复移出 -1」兜住，
   本批不改（零行为变更红线）。

#### 22.16.5 遗留（下一批）

- `tools/roadmap.mjs` 14 处 `server/src/*.ts` 死路径待修（README:14 仍把它当生成器，重跑会把死路径写进 ROADMAP.md）。
- `tools/check-coverage-hot.mjs` 大量 prose 注释仍写「handler 都先判 isHot()」（约 26 行，不影响断言，纯文档漂移）。
- `acceptance-shard.sh:113` 每分片仍起 192x0 OLD 服（现起服即读 proto/hot，等于第二个 HOT 服，可省资源）。
- 各模块/共享文件头「OLD 表全缺 ⇒ isHot 门控」类历史注释（约 30 行）未清，纯叙述。
- 310/312/951/1831（PROTO_DROP_AUDIT 冻结清单）按用户指示不动，下一批处理。
### 22.17 r349 Batch 11C：5 人可玩性 P0/P1 修复（310/312、拍卖、公会权限、273、结算路径、字段丢弃、1073、竞技场）

#### 22.17.1 关键取证结论（踩坑，先看这条）

- **官服帧头 offset8 不是 msgId，是 uuid 回显位**：S2C 头 = `len32@0 | type@4 | msgId@6 | uuid@8 | code@10`，
  客户端 `SocketManager.onMessage` 也是按 `@6` 路由、`@8` 查 `_msgCallBackMap`。把 `@8` 当 msgId 扫描会把
  心跳 `C2S_5`（uuid 自增）误认成 310/312/161/162/951/1831/1073 的回包——四段官服样本里**这些号一条都没有**。
  教训：抓包统计先对齐 `core/frame.ts` 的 `buildS2C` 布局；uuid 巧合不是证据。
- **`ctx.send(310, ...)` 的「吞帧」不是客户端问题**：单表 msgmap 的 resp 没有 310/312 ⇒ `encodeResp` 抛错整帧丢弃。
  客户端对无 resp 类型的号（`ProtoUtil.decode` 返回 null）只判 code ⇒ 正确 ack 是 `ackCode` 空体帧；
  匹配成功后客户端真正的 UI 入口是 `S2C_311`（FubenManager → emit FB_ROOM → 关匹配框），必须补推。
- **GuildBossData 第 13 列 awardsCondition=10/15 是「本周捐献次数」**；7500 是第 17 列 `box` 的伤害档位首段
  （`7500,I0040025;...`）。11A 报告把 7500 当门槛是列错位。真问题是 `weekJXNum` 读历史累计（永不重置）⇒
  第二周起门槛恒真，改为 `donateWeek{key,times}` 按 `gmWeekOf` 周键重置。
- **客户端本地计数器 ≠ 服务端台账**：`GuildJuanXianUI` 每次捐献成功本地 `weekJXNum+=1`（仅面板显示），
  判定链路以 `S2C_233` 下发的服务端值为准——所以服务端改口径不会被客户端本地递增带偏。

#### 22.17.2 逐项修复（9 commits）

| 项 | commit | 改动 | 依据 |
|---|---|---|---|
| 310/312 ack | `3101cae` | 310 改 `ackCode(310,0)` + 补推 S2C_311；312 改空体 ack | client FubenMatchDlg.ts:3078/3896、FubenApplyDlg.ts onCheckApply、FubenManager S2C_311 |
| 161/162/169 | `8c51865` | 161 校验 sellerId；162 卖家入账+双方记录+卖家邮件/156；169 读台账 | MailTitleAndBodyData market_title/body3/4、AuctionRecordInfoItem type 语义 |
| 251/238/249 | `e0aa5d6` | rank>2 拒绝（251 回 S2C_20，238/249 回 -1） | FamilyPurviewData rank1/2 行、GuildInfoView refreshJob |
| 273 周界 | `9baef05` | `donateWeek` 周键次数台账；233 weekJXNum=本周次数；GM gbJx 对齐 | GuildBossData 第 13 列、GuildBossDlg weekJXNum 判定 |
| 队长转移 | `ffc4a8d` | 客户端无 UI/协议号 ⇒ 冻结性登记（不发明号） | client-hot 全量无「转让/移交队长」关键词 |
| f1001 结算 | `db9939a` | `../data` → `../../data`（下沉两层） | server/data/fuben.json 真表 |
| 951/1831 字段 | `c07756b` | 951 不回 time、1831 不回 myScore/maxRank；PROTO_DROP 清零 | 1.0.486 gamepb.js CopyMapMonster/DreamRankResp 字段表 |
| 1073 失败应答 | `7e47cc9` | 失败回空体 -1 帧，不再复用全量 MzTeam | FubenRoomDlg S2C_1073 `0==t` 才消费载荷 |
| 竞技场 ② | `c787e2e` | 防守不扣挑战次数；其余 8 项逐项登记 | tiaoZhanMax=主动挑战资源（inferred） |

#### 22.17.3 探针/清单同步

- `test/fixtures/proto-drop-baseline.json`：noResp 310/312 + fieldDrops 951(time)/1831(myScore,maxRank) **四条全删，清单清零**。
- `tools/check-empty-payload.mjs`：169 已回真实记录（不再发 `{recordsList: []}`），ALLOW 从 2 条降到 1 条（55），
  标题 16 处 → 15 处。
- `tools/check-arena-pvp.mjs`：`arenaStatusFor tiaozhanCount` 期望 3 → 4（防守不再计数）。
- `tools/mp5/scenarios/{s4,s6,s8}.mjs`：队长转移改登记语义、273 改周界口径断言、⑪ 改「防守不扣次数」。

### 22.18 r350 Batch 12A：玩家交易 + 寄信（客户端取证与可落地边界）

#### 22.18.1 口径与证据来源

- 客户端：`client-hot/`（1.0.486 解包 System.register 单行文件，行号恒为 1，本文按**字节 offset** 标注）；
  对照 `client-js/`（1.0.482 解包）与两版 `gamepb.js`。
- 协议表：`proto/hot/msgmap.json`（HOT：req 727 / resp 1064）与 482 基线（`msgmap-diff.json` 的
  `anti_fool.rebuilt_*`：req 226 / resp 303；diff 记录 **removed 0**）；`proto/hot/gamepb.proto`（562 messages）
  与 482 `gamepb.js`（237 types）。
- 官服帧：`captures/official/` 四样本（s1 / 1948 / relogin / 1902）+ `20261202-c1`；按帧头 `msgId@6`（LE）统计，
  不用 `offset8`（那是 uuid 回显位，§22.17.1 已证）。
- 配置：`server/data/config/MailTitleAndBodyData.txt`（309 行）。

#### 22.18.2 玩家交易：客户端**没有**任何入口（交易/摆摊/赠送均无）

| 证据点 | 位置 | 结论 |
|---|---|---|
| `PlayerMenu` 枚举含 `Trade=3` | `client-hot/PlayerMenuManager.ts` offset 1314 | 只是枚举值，不代表有 UI |
| `doMenu` 的 `case S.Trade:` 直接 `break` | 同文件 offset 4699 | 点击后**无任何行为** |
| `PlayerMenuTips.btn_fun[Trade]` 有标题 `Player_Tips_Trad` | `client-hot/PlayerMenuTips.ts` offset 1451 | 只有文案配置；菜单实际 `btn_tab` 从不含 3 |
| 所有 `btn_tab` 取值 | 例：`ChatItem.ts` offset 4212 `[1,2,4,11]`、`FubenRoomDlg.ts` 5161 `[1,2,4,6]`、`GuildInfoView` `[1,2,4,…]` | 没有任何界面把 Trade 放进菜单 |
| 无交易窗口/管理器文件 | `client-hot` 1425 个文件无 `Trade*`/`JiaoYi*`；`grep 交易` 仅命中 `XieYiConst`（用户协议正文） | 无面对面交易 UI |
| 无摆摊/赠送好友 | 全量无「摆摊」「摊位」「个人商店」；`C2S_2133` 仅 `ChongZhiManager`/`RechargeLiBaoView`（充值礼包领取） | 无摆摊、无好友赠送 |
| 协议面 | `msgmap.json` req/resp 名称匹配 `trade|jiaoyi` = 0；482 基线同样 0；两版 gamepb 无 `Trade*`/`Deal*` 类型（`HaoYouDealResp` 是 375/376 好友申请回包） | 无协议号可对接 |
| 官服帧 | 四样本 + c1 的 C2S/S2C 151-160 帧数全 0 | 无真实帧可还原 |

**登记（冻结，不发明协议号）**：玩家对玩家交易（含面对面/摆摊/赠送）在 1.0.486 客户端不存在 UI 与 C2S；
服务端按 AGENTS §0.3 不做猜测性实现。玩家之间现有可用的物品流转只有**拍卖行**（164/163/171/162/161/169），
以及**公会仓库**（已有客户端入口）；两者均不在本批改动范围。

#### 22.18.3 邮件寄送：客户端是**只读收件箱**，没有写信/附件入口

协议面（HOT 表；482 基线同号同义，removed 0）：

| 号 | req 类型 | resp 类型 | 客户端调用（client-hot offset） | 语义 |
|---|---|---|---|---|
| 151 | `IntMsg{it=mailType}` | `YJListInfo` | `SocialManager.ts` 6809 `reqAllMail` | 列表；`MailDlg` 登录 `_init` 各拉一次 0/1 |
| 152 | `IntStrMsg{intValue=mailType,strValue=id}` | `ItemsResp` | `SocialManager.ts` `getAttach`；`MailComDlg.ts` 3750 `extractBtn` | 领单封附件 |
| 153 | `IntStrMsg` | `IntMsg` | `SocialManager.ts` 7207 `deleteMail`；`MailDlg.ts` 1529 `deleteReadBtn` | 删除单封；`strValue="-1"`=删除已读 |
| 154 | `IntMsg{it=mailType}` | `ItemsResp` | `SocialManager.ts` `getAllAttach` | 一键领取 |
| 155 | `IntStrMsg{intValue=mailType,strValue=id}` | `YJInfo2` | `MailDlg.ts` 3433 `sendMsgCallBack(C2S_155)` | 详情（顺带置已读） |
| 156 | —（无 req） | `YJListInfo` | `SocialManager.ts` `handleNewMailData` | 新邮件推送/登录推送 |

- 客户端**前置校验**（照抄即可，不猜）：`MailComDlg.ts` 3750 `extractBtn.node.active = 1==isHaveAttach`、
  3796 `delectBtn.node.active = 0==isHaveAttach`（有未领附件不显示删除）；`MailDlg.ts` 2343/2402
  `txtShu = getMailCount()+"/100"`（**每分页上限 100**）；`getAllAttach/getAttach/deleteMail` 回调只在 `code==0` 时改本地列表。
- 客户端**没有**收件人/标题/正文/附件选择控件：`MailDlg` 只有 list/tab/`getAllBtn`/`deleteReadBtn`；
  `MailComDlg` 只有 title/正文/附件列表/`extractBtn`/`delectBtn`。`MailComDlg` 的 `sender` 标签在 `YJInfo2`
  里**没有对应字段**（YJInfo2: id/status/isHaveAttach/type/title/msg/resList/itemList），服务端无法下发寄件人。
- `GetMail`/`InfoMail`/`MailResource` 三个类型在 482+486 两版 gamepb 都存在（`proto/hot/gamepb.proto:958/1004/1015`），
  但**没有 msgmap 映射、客户端 0 引用**（`grep -l GetMail client-hot/*.ts` 为空）⇒ 历史遗留死类型，不是寄信协议。
- 配置 `MailTitleAndBodyData.txt` 309 行全是系统/拍卖/公会/活动模板，**没有玩家互寄模板**；
  `type=0 personal` 分页（`SocialManager.ts` offset 1183 `MailType{personal=0,sys=1}`）只由服务端造信填充。
- 官服四样本 + c1：C2S/S2C 151-160 = 0 帧 ⇒ 官服会话里玩家没打开过邮箱，也没有寄信帧可对照。

**登记（冻结，不发明协议号）**：玩家写信/附件/寄给指定玩家在 1.0.486 客户端不存在入口与 C2S；
服务端不新增 msgId、不改 proto 表。可复用的是同一套 `MailRecord` 邮件模型：系统邮件（type=1，拍卖 156 已在用）
与个人邮件（type=0）共用 151/152/153/154/155/156 读写路径。

#### 22.18.4 邮件读侧已修复（本批唯一落地项，commit `4a87b88`）

对着上面的客户端契约，HEAD 有 4 处不一致（先用 `test/behavior/mail-readers.test.mjs` 证明 5/8 红）：

1. **153 删除已读**：客户端发 `{intValue:mailType,strValue:"-1"}`；HEAD 只按 `id==="-1"` 过滤 ⇒ 一封都删不掉，
   客户端回调再重拉列表，表现为「删除已读没反应」。现按 `type+status==1+无未领附件` 过滤。
2. **153 未领附件可被删**：客户端隐藏按钮只是 UI 约束；协议层 HEAD 会直接删掉带附件邮件（附件永久丢失）。
   现拒绝并回 `S2C_20{errorNum:-1,param:['附件未领取']}`。
3. **152/154 道具包满**：`firstFreeSlot` 满时返回 `max+1`（cap 之外），HEAD 仍写背包并置 `claimed` ⇒ 客户端只渲染
   `[0,cap)`，物品等于消失。现先对 **bag0 道具**做容量模拟（同 tempId 可叠加不占新格），不足则不写、不置 claimed、回
   `S2C_20{errorNum:-1,param:['背包已满']}`；154 逐封跳过，其余照领。
   **装备包（bag4）不做拒绝**：`s3_items_e2e` 夹具的装备包已有 1670 件（> bagMax=320），沿用 `firstFreeSlot`
   的越界续排，否则既有验收红；这是夹具口径，不是真实玩家可达状态（真实满包仍显示不可见，留待后续统一处理）。
4. **100 上限**：客户端显示 `/100`；HEAD 只对拍卖邮件 `slice(-100)`（且是跨类型合计）。新增
   `mailboxAppend`（`shared/social/socialstate.ts`，`MAIL_BOX_CAP=100`，按 type 分桶丢最旧），拍卖 156 改用它。

以上均无新协议号、无字段增删、无发包顺序变化；`handlers=1065` 不变。

#### 22.18.5 本批未做/需用户裁定

- 玩家交易与玩家寄信：按任务书「客户端没有 UI/协议入口 ⇒ 登记，不发明协议号」，本批**不实现**。
- 用户 2026-12-05 决定：**选 2「严格登记冻结，不实现」** —— 玩家交易、玩家写信/附件都不做，不新增 msgId，
  也不做聊天指令或 GM 入口。mp5 中这两项改标 `frozen`（客户端不支持·冻结），**不计入 broken**，单列。
- 5 人小群现在能互给物品的现成客户端入口只有**拍卖行**（低价挂给指定朋友）与**公会仓库**，两者本批未改。
- 冻结边界（魔盒随机属性、年兽 751、跨服 42/43、技能 114-122、i18n 1795、客服码 779、团本许愿 724/725、
  天赋树空白、集合石 303、1833）本批**未触碰**。
#### 22.18.6 门禁与体检结果（r350）

- 红→绿：`test/behavior/mail-readers.test.mjs` 在 HEAD 上 **5/8 红**（153 删除已读、153 附件保护、152 满包、154 满包、100 上限），
  实现后 8/8 绿；`npm test` **1582/1582**。
- `gate:static` 全绿（strip 226/226、wiring 14、refactor 1065、proto-compat、proto-adapter、unresolved 0）；
  `check-coverage-hot` `VERDICT=COVERAGE_GATE_GREEN`（handlers 1065 / sends 1197）。
- 并行验收 **189/189** `ACCEPTANCE_ALL_GREEN`（303s，`/workspace/.tmp/b12a/acc5`，四片 SHARD_GREEN）；
  官服回放 **4/4**（112s，`/workspace/.tmp/b12a/replay2`，`REPLAY_RNG_SEED=42`，WARN 与 `/workspace/.tmp/b6a/replay` 逐行 diff 为空）。
- mp5 全量 **130 项 119 ok / 9 partial / 0 broken / 2 frozen**（`/workspace/.tmp/b12a/mp5`）：新增 2 项 ok
  （153 删除已读、152 满包拒绝）；交易/寄信两项按用户决定改标 `frozen`（客户端不支持·冻结），单列、不计 broken。
- 踩坑：`coop_combat` 的掉落是概率掷点（Mb1003001 合计约 31%/杀），单杀断言天然 ~69% 翻车；
  12A 三次并行验收中 acc3 命中一次（后 acc4 绿）。下一批把该探针改「多杀至多 N 刀，任一 18 帧即可」，不删断言。


### 22.19 r351 Batch 13A：协议基线升到官方 1.0.486（proto/hot 补齐 + 新增号 handler）

#### 22.19.1 任务 0：delta 核对（只读，逐项实测）

对照 [`docs/refs/client-1.0.486-delta.md`](refs/client-1.0.486-delta.md) 与 `/workspace/.tmp/r274/` 下的 486 产物：

| 项 | delta 记载 | 实测 | 结论 |
| --- | --- | --- | --- |
| `backups/official-full-20261123/.../index.js` | 9,958,722 B / md5 `6c83ee61…` | 9,958,722 B / md5 `6c83ee6121b435d7813dea5e5e08ed44` | 一致 |
| `proto486` / `msgmap-486` | delta §2 生成物 | 均在（2026-11-23 19:08），msgmap req **748** / resp **1099** | 可用，未重生成 |
| 新增 message | 5 | **5**：TbCopyJindu / ChallengeInfo / ChuanChengChallengeInfo / ZhanTuanZhuanChang / ZhanTuanZhuanChangInfo | 一致 |
| 追加字段 | 3 | **3**：PlayerMsg.pifuLv=43、CopyMapResultResp.copyJindu=9、TbCopyMapStatus.tbJindu=10（另有 5 条新 message 自身 14 个字段） | 一致 |
| C2S 新增 | 21 | **21**（req 727→748），删除 **0**，同号改类型 **0** | 一致 |
| S2C 新增 | 35 | **35**（resp 1064→1099），删除 **0**，同号改类型 **0** | 一致 |
| 同号字段改类型 | 0 | 按字段号比对 **0** | 一致 |

**没有任何出入**，无需 Muse 裁定。附带发现（不影响本批）：delta §4 把新号归到「伙伴/新年/年兽/战团/传承挑战」,
但 486 全量源码里真实消费者集中在 **战团 ZhanTuan**、**万圣夜 WYWEve**、**暗阴 NPC AnYinNpc**；
`Partners(2177)` 在 486 客户端零引用，`NianShouInfo(2161)` 被万圣夜入侵面板复用。

#### 22.19.2 任务 1：proto/hot 切到 1.0.486（commit `4f824e2`）

- 用 `/workspace/.tmp/r274/proto486/{gamepb.proto,schema.json}` + `msgmap-486/{msgmap.json,msgmap-diff.json}` 覆盖 `proto/hot/`；
  旧表是新表的严格子集（只加不删不改号），`proto/hot` 规模 **C2S 727→748 / S2C 1064→1099 / message 562→567**。
- `tools/check-coverage-hot.mjs` 的 `TABLE_SIZE` 断言抬到 748/1099；`BASELINE` 棘轮抬到 **1002 / 822**（本批实测）。
- 口径说明（重要）：`C2S_REACHABLE=1007` 与 `S2C_CONSUMED=846` 由 **client-hot/（仍是 1.0.482 热更脚本）的源码引用**决定，
  不会因为表变大而变；任务书预期的「1002/1007 +21、822/846 +35」不成立。真实变化是表规模 +21/+35、
  服务端 handler 数 +30、字面量下发号 +31。要让新增号进入可达面，需把 client-hot 升到 1.0.486（另批）。
- 切表后 189 项验收与回放 4/4 均不受影响（纯增量，旧样本解码路径不变），见 22.19.6。

#### 22.19.3 12A「一次掉 73 项」根因（已修）

- **根因**：`tools/acceptance-parallel.sh` 的 `broadcast_fail` 用正则 `FAIL ` 匹配**任意单条探针**的失败行，
  命中后 `kill -TERM` 的是**出现失败的那个分片**；分片 `on_signal` 直接 `exit`、不写 `SHARD_SUMMARY`，
  而 `parallel-acceptance.mjs summarize` 把「计划内但 `probes.tsv` 没有行」的探针一律记 `FAIL (0s)`。
  12A acc3 的真实失败只有 `coop_combat` 一项（rc=1），shard-0 跑到第 28/100 项被 TERM，后 72 项全部记假红 ⇒ 116/73。
  11B 的 125/115、acc-pre 的同形态事故同理（真实失败 1/3 项，放大成 73/61 项）。
- **排除项**：四片端口/世界副本相互独立（READY 9200/9210/9220/9230），日志无 `EADDRINUSE`/`ECONNREFUSED`；
  shard-0 退出时其余三片仍在跑并 GREEN ⇒ 不是共享状态/端口，是级联中止。
- **修复**（本批）：`acceptance-parallel.sh` 快停只认「分片自身致命信号」——
  `SIGNAL_RECEIVED | SHARD_SUMMARY … fail=[1-9] | FAIL shard-server | FAIL emit-shard`；
  单探针失败与串行同口径：继续跑完本片、汇总记 1 红。头注释同步改。
- **遗留改进（未做）**：分片被信号打断时把未执行项标 `NOTRUN` 单独统计；把 100/28/32/29 的偏载重平衡。
  两者都不影响本批结论，登记待后续。

#### 22.19.4 任务 2：新增号 handler（一处一测）

21 个新增 C2S 全部落地，另补 8 个 486 客户端实际会发的「无请求体/表外」号（1569/2151/2153/2158/2161/2162/2164/2166）：

| 系统 | 文件 | 号 | commit |
| --- | --- | --- | --- |
| 战团·传承挑战/历程碑/转场天赋 | `server/src/modules/guild/zhantuan.ts` + `guild/index.ts` | 1567 / 1568 / 1569 / 1570 / 2191 / 2192 / 2193 | `13875df` |
| 万圣夜活动面板 | `server/src/modules/activity/wyweve.ts` | 2151 / 2152 / 2153 / 2154 / 2155 / 2156 / 2157 / 2158 / 2159 / 2161 / 2162 / 2163 / 2181 | `448ab9e` |
| 万圣夜入侵/伙伴镜像 | `server/src/modules/activity/wywecombat.ts` | 2164 / 2166 / 2167 / 2168 / 2169 / 2170 | `448ab9e` |
| 暗阴 NPC + 表内保留号 | `server/src/modules/misc/anyin.ts` | 2178 / 2179 / 1217 / 1218 | `448ab9e` |

- 证据全部来自 `/workspace/.tmp/r274/client-486`（1.0.486 单行 System.register，文件头按字符 offset 标注）；
  关键字段语义：`QDInfo.awards[].state` 用 TBSignState(0–3)、`2152` 的 `IntStrs.id` 是表选择器(0 日签/1 累签)、
  `2161.timeType` 直接索引 6 个时段、`2167` 的 mapId 由客户端自写（协议 MzTeam 无此字段，服务端附了会被 coerce 丢弃）。
- **配置缺表**：`WYW*`（Sign/Pass/Gift/Exchange/Const/BossWave）与 `ZhanTuanChallenge/LichengBei/ZhuanChang/Constant`
  在 `server/data/config`（585 张）里都没有；`activityOpenTimeData` 也没有 `wlkqianxi_huodong`。
  因此这些系统只做「协议 + 状态机」，档位/价格/任务目标/天赋上限全部标 **本地设计值·非官方还原**，
  领取类不发官方奖励物品（无配置可发），客户端面板列表为空（缺配置渲染行会早退），帧字段自洽。
- **冻结边界**：年兽 751、跨服 42/43、魔盒、技能 114-122 等一律未触碰；`2165 NianShouSettleMsg` 只有枚举无消费者，
  仅导出 `wywCombatPushSettle` 供后续接线，不注册空 handler。

#### 22.19.5 coop_combat flake 修复

- 12A 记录的「掉落 31%/杀」实为**两条独立概率**：物品池 ≈30.7%/杀 + 闪避/招架（Mb1003001 shanBi=0.02）。
  acc3 的失败帧是 `S2C_111 hurt=0 attackResult=3 death=0`（闪避），整轮没有 18 帧——**没打死，不是掉落空**。
- 修复：`tools/check-coop-combat.mjs` 单杀改「最多 8 杀，任一次 A/B 都收到带 itemList 的 S2C_18 即通过」，
  不清帧导致误判、不删/不放宽断言；注释写明概率依据。隔离服 3 次干净 world 实跑 6/6 PASS。

#### 22.19.6 门禁与体检（r351）

- `gate:static` 全绿：strip **229/229**、wiring `MODULE_WIRING_OK modules=14`、refactor `REFACTOR_MAP_OK handlers=1095`、
  proto-compat `PROTO_COMPAT_FULL_OK`、proto-adapter `PROTO_ADAPTER_OK`（ISHOT 0）、unresolved `UNRESOLVED_SYMBOLS_OK files=229`。
- `check-coverage-hot` `VERDICT=COVERAGE_GATE_GREEN`：**C2S 1002/1007、S2C 822/846、handlers 1095、sends 1228**（+30/+31）。
  分母仍是 client-hot 1.0.482 的可达面（1007/846），不随表升级变化；表规模断言 748/1099 已抬。
- `npm test` **1643/1643**（1582 + 新增 31 条行为用例 + smoke 对 30 个新 handler 的逐号「不崩且回帧可解码」）。
- 并行验收 **189/189** `ACCEPTANCE_ALL_GREEN`（`/workspace/.tmp/b13a/acc2`，wall 302s，四片 `SHARD_GREEN`）。
  首轮 `/workspace/.tmp/b13a/acc` 188/189：`coop_fuben` 红（`a=23 b=39`，B 的 17 帧里混入上一场景残留），
  属 plan §22.12 已登记的「共享服状态 + RNG 抖动」既有 flake；干净隔离服单跑 **13/13 COOP_FUBEN_OK**，复跑全量 189/189。
- 官服回放 **4/4** `OFFICIAL_REPLAY_ALL_GREEN`（112s，`/workspace/.tmp/b13a/replay`，`REPLAY_RNG_SEED=42`）。
  WARN 与 `/workspace/.tmp/b6a/replay` 对比：relogin / 1902 **逐行一致**；s1 / 1948 仅少 9 个号
  （1567/1569/1570/2151/2153/2156/2158/2161/2181）——这些 1.0.486 新号此前记为「official-s2c missing in ours」，
  本批 handler 落地后我方已会下发，属**预期改善**，不是帧序回归；其余行逐字相同。
- mp5 全量 **130 项 119 ok / 9 partial / 0 broken / 2 frozen**（`/workspace/.tmp/b13a/mp5`，与 12A 持平；
  新系统不在 mp5 的 5 人主线场景里，故无新增标记）。

#### 22.19.7 未做（按任务书）

- backups/ 取消跟踪 + .gitignore + 发版工具改指 official-full-20261123（P6-2）。
- 主循环场景测试与 STATUS 新指标（P6-3）、P6 真机验收、跨服/hardtime-v01/OLD 表。

### 22.20 r352 Batch 13B：官方 1.0.486 配置表落地 + 热更补齐 + backups/ 取消跟踪

#### 22.20.1 素材核对（只读）

- `update_res-1.0.486-missing30/` 30 个文件逐个算 md5，与 `manifest-1.0.486/project.manifest` 的 2084 项**全部一致**（30/30，0 不符）。
- `remote_data/tables-config/` 601 张表；WYW* 12 张 + ZhanTuan* 4 张均为「列名/类型/数据」三行格式，能正常解析。
- `config-compare.txt`：服务端 585 vs 官方 601；官方独有 16 张（WYW 12 + ZhanTuan 4）；差异 161 张。

#### 22.20.2 任务 1：16 张官方表进服务端，13A 本地设计值改读真表

- 入库（`server/data/config/`，该目录 `.gitignore` 不跟踪，与其他 585 张同口径）：
  WYWBannerData / WYWBossWaveData / WYWConstData / WYWExchangeData / WYWGift1Data / WYWGift2Data /
  WYWNPCData / WYWPassData / WYWPlotData / WYWRankData / WYWSignedAwardData / WYWSignedData +
  ZhanTuanChallengeData / ZhanTuanConstantData / ZhanTuanLichengBeiData / ZhanTuanZhuanChangData。
- 新增 `server/src/core/configtable.ts`：统一按列名读表（缺表回空，干净树不抛），模块侧不再手写切片。
- 万圣夜 `wyweve.ts`：2181 回 `it=1`（官方 verNum=1 一套）；签到 20 天、累签 3/6/10/15/20、通行证 1001..1012（阈值
  100..2500）、礼包两页、兑换 48 行、兑币 I0120074、捐献 I0120073、买活跃度 2/点、年兽次数 1 全部来自表；
  领奖仍只推进本地台账（奖励写背包不在本批范围）。
- 战团 `zhantuan.ts`：`challengeType/zhuanchangType` 来自 ZhanTuanConstantData；挑战 id/目标（conditionPars 第 2 段，
  z1000=61/100/180）与历程碑 id/目标（lcb1000..1002=20/50/80）来自官方表；天赋 id/类型/maxLv/preTelent 来自
  ZhanTuanZhuanChangData（zc1000 maxLv=3）。
- 表里查不到、仍按本地设计并在 STATUS 列名：`WYWEVE_TODAY_MAX=100`（WYWConstData 无 banzhounianTodayMax）、
  活动结束时间 now+7d（本批未采用 activityOpenTimeData 的 wlkqianxi_huodong，见 22.20.3 回退）、战团进度
  `ztProgressOf=lv*2` 与天赋点数扣减（缺运行时账本）。
- 测试：`test/behavior/wyweve.test.mjs` 15 例、`zhantuan-486.test.mjs` 8 例，均新增「常量逐项等于官方表」用例；
  commit `f7edd4d`。

#### 22.20.3 任务 2：161 张差异表分类与分批替换（谨慎）

- 机器分类（同列名/同类型行/无删行/服务端行数≤官方）：**UPGRADE 118 / STRUCT 33 / DELROW 10**；服务端更大的 5 张
  兑换表：AprilFoolsExchange 44→38、HalfYearExchange 50→39、HalfYearGift1 14→10、HalfYearGift2 18→16、
  HalfYearSigned 28→14。
- 首轮替换 117 张（UPGRADE 去掉 FubenBossConfig）。随后按「换表导致验收红 ⇒ 回退该表并登记」回退 **49 张**：
  - `acc1`：HalfYear 6 + MT 20 + FuWen 6（halfyear/mt/fuwen 三个探针的「配置事实」断言变红）；
  - `acc3`：EquipsData（equipstat 断言 random=1 行数 4088）；
  - `acc4`：MapConfig（teamfuben_unlock 的 T_f1029「无 MapConfig 行」判据被官方新增行破坏）；
  - 另按同组探针红回退：activityOpenTimeData、AprilFools 7、GameData、CangPinData/Lv/Xing、limitSpecialGifData、
    TuanBenBossCengData、EquipRandomData。
- **最终保留官方 94730 版本 68 张**：BaoShiShouXing、CangPinLaiYuan、ChuanShuoPFAttr/Data、ConstantData、
  CreateRoleConfigData、DaoShi* 3、DruidShape、EquipsStage/Suit/TuPoCost、ErrorData、FunBtn、Guyongbing、HeroQiAnim、
  HuanHuaPlan、ItemNotEnough、KuangChangAward/Const、MailTitleAndBody、NpcFun/Par、PiFuAdven、QingRenJingXi、
  RaceSkill、RechargeData、RuleData、SandClockTask、ScriptFanYi、ShenMiShop/Tab、ShengHen、ShengWang/Shop、ShopData、
  SpringConst、StrenLv/StrenExpendLv、SystemOpen、TBCTalent、TalentOpen、TbTask、TuiJianGuaJi、TuoGuanNotice、UIFanYi、
  VocationTalent/Skill、VotLimitGift、WYHDAdventure/Pass、XinShouTask2、XingTuJiaCheng、ZhanlingShop、ZhaoHuanWu、
  damiJing、fund、gongnengzhiyin、gouHuo2、maJiuLv、maoXian/maoXianBuLuo、mingRenTang、shengZhuUpLv、worldBoss、
  ziDongRiChang、zunXiang。
- 待 Muse 裁定（**93 张**）：33 张改结构（Buff/Monster/Skill/ItemAtt/ItemData/TaskData/FubenConfig/Hecheng/Huanhua/
  Huozhan/Jingzao/Jingzao/Trap/TuanBenBossCeng 等）、10 张删行、FubenBossConfig（556 vs 695，+139 行/29 改，先不换）、
  5 张服务端更大兑换表、49 张因探针配置事实红而回退的表（清单见上）。逐表差异明细可用
  `/workspace/.tmp/b13b/classify.json` 复现。
- 结论：本批只换「不改变探针既有配置事实」的 68 张；其余不动，避免用改断言的方式硬绿（AGENTS §3.4）。

#### 22.20.4 任务 3：backups/ 取消跟踪 + 发版工具改指 1.0.486

- `git rm -r --cached backups/`（**2024 个已跟踪文件**），`.gitignore` 增加 `backups/`；不 filter-branch、不改历史、
  不 force-push，本地文件一个未删。
- `backups/official-full-20261123/files/update_res/` 原本缺 missing30；补齐后 2084 项 **miss=0 / md5+size 全对**。
- 发版工具全量 grep 后改指该目录（`backups/cache-20261114-after/update_res` → `backups/official-full-20261123/files/update_res`）：
  deliver.sh、check-delivery.mjs、build-hotpatch.py、extract_msgmap.py、hotpatch-patches{,-m4}.json、
  deploy-m4-prepare.py、deploy-m4.sh、hotpatch-preflight.sh、hotpatch-verify{,-dryrun}.sh、rebuild-hotpatch.py；
  基线常量升 486（index.js 9,958,722 / `6c83ee61…`，manifest 416,139 / `ff230bc4…`）。
- 486 里 AIManager 变量名由 `p` 变 `d`：`rd-build-bundle.mjs` 的守卫锚点改 `d.player.node.on(`（命中恰 1 处），
  `check-delivery.mjs` 同步。
- 回归：`node tools/check-delivery.mjs` → `DELIVERY_CHECKS pass=42/42` / `DELIVERY_OK`；
  `deliver.sh preflight --offline` → fails=0（4 个 warn 是设备侧备份缺失，dry-run 本就不碰设备）；
  `deliver.sh prepare` → `BUILD_OK`，产物 manifest 2084 项与 1.0.486 manifest 比 **仅 index.js 一项**变化
  （`6c83ee61…/9958722` → `355acf79…/9959015`），version/packageUrl/其余资产逐项不变。

#### 22.20.5 门禁与体检（r352）

- `gate:static` 全绿（strip 230/230、wiring 14、refactor 1095、proto-compat、proto-adapter、unresolved 0）。
- `npm test` **1645/1645**（+2 条「常量=官方表」用例）。
- 并行验收 **189/189** `ACCEPTANCE_ALL_GREEN`（`/workspace/.tmp/b13b/acc5`，wall 303s，四片 SHARD_GREEN）。
  首轮并非一次绿：acc1 171/189、acc2 端口残留（EADDRINUSE）作废、acc3 红 equipstat、acc4 188/189 红 teamfuben_unlock；
  每次红都回退对应表而非改断言，最终 acc5 全绿。
- 官服回放 4/4、mp5 见 STATUS（本文件不重复贴数字）。

#### 22.20.6 未做 / 待裁定

- 93 张差异表已在 §22.21 逐张结论：87 张换入官方 1.0.486；余 6 张 C 类由 Muse 在 13D 裁定「换 1.0.486，存档旧 id 不删只忽略」，见 §22.22。
- 万圣夜奖励写背包、活动结束时间接 `wlkqianxi_huodong`、战团点数扣减/条件运行时判定：缺账本或不在本批范围。
- P6-3 主循环场景与真机验收、跨服 42/43、年兽 751 等冻结项未触碰。


### 22.21 P6-2 Batch 13C：93 张暂留配置表逐张结论（r353）

13B 把 117 张表换成官方 1.0.486 后回退 49 张、暂留 93 张。本批对 93 张逐张做「隔离单表换入 + 全套相关探针」诊断（4 片硬链接隔离仓 /workspace/.tmp/b13c/repo-s{0..3}），
再按 A/B/C 分类处置。服务端源码提交 7 个（0f11e01 1c5085b e532d81 b9259ef b0a76a3 cb3784a e54142e），server/data/config 下的表本身不受 git 跟踪，表交换记录在此。

| 表 | 类别 | 改了什么 / 结论 | commit |
| --- | --- | --- | --- |
| AprilFoolsBannerData.txt | A | 升级/常规差异，隔离诊断无 FAIL，直接换表 | — |
| AprilFoolsConstData.txt | A | 探针写死 1.0.482 配置事实（旧 id / 行数 / 窗口）；改为从当前表读/算 + 钉 1.0.486 官方值，判据不删不放松 | 1c5085b e532d81 b9259ef b0a76a3 cb3784a e54142e |
| AprilFoolsEggsData.txt | B | 结构差异（列名/列序变化），隔离诊断按列名读的服务端读法无 FAIL，直接换表 | — |
| AprilFoolsExchangeData.txt | C | 44→38 行，官方删 id 39..51、新增 9,10,34..38。13D 换表：旧 `ny:april:*` 限购键保留，908 请求被删 id 39 回 code=-1、现存 id 正常成交。 | r354 S1 |
| AprilFoolsGift1Data.txt | A | 升级/常规差异，隔离诊断无 FAIL，直接换表 | — |
| AprilFoolsGift2Data.txt | A | 升级/常规差异，隔离诊断无 FAIL，直接换表 | — |
| AprilFoolsPassData.txt | A | 升级/常规差异，隔离诊断无 FAIL，直接换表 | — |
| AprilFoolsSignedData.txt | A | 升级/常规差异，隔离诊断无 FAIL，直接换表 | — |
| AprilFoolsXunBaoData.txt | B | 结构差异（列名/列序变化），隔离诊断按列名读的服务端读法无 FAIL，直接换表 | — |
| AprilFoolsZuoJiData.txt | A | 升级/常规差异，隔离诊断无 FAIL，直接换表 | — |
| BuffData.txt | B | 结构差异（列名/列序变化），隔离诊断按列名读的服务端读法无 FAIL，直接换表 | — |
| CangPinData.txt | A | 探针写死 1.0.482 配置事实（旧 id / 行数 / 窗口）；改为从当前表读/算 + 钉 1.0.486 官方值，判据不删不放松 | 1c5085b e532d81 b9259ef b0a76a3 cb3784a e54142e |
| CangPinLvData.txt | A | 升级/常规差异，隔离诊断无 FAIL，直接换表 | — |
| CangPinXingData.txt | A | 升级/常规差异，隔离诊断无 FAIL，直接换表 | — |
| ChengHaoData.txt | B | 结构差异（列名/列序变化），隔离诊断按列名读的服务端读法无 FAIL，直接换表 | — |
| CollectData.txt | A | 探针写死 1.0.482 配置事实（旧 id / 行数 / 窗口）；改为从当前表读/算 + 钉 1.0.486 官方值，判据不删不放松 | 1c5085b e532d81 b9259ef b0a76a3 cb3784a e54142e |
| CorralData.txt | B | 结构差异（列名/列序变化），隔离诊断按列名读的服务端读法无 FAIL，直接换表 | — |
| CreatePlayerData.txt | B | 结构差异（列名/列序变化），隔离诊断按列名读的服务端读法无 FAIL，直接换表 | — |
| DiJingShopData.txt | B | 结构差异（列名/列序变化），隔离诊断按列名读的服务端读法无 FAIL，直接换表 | — |
| EquipRandomData.txt | A | 升级/常规差异，隔离诊断无 FAIL，直接换表 | — |
| EquipsData.txt | A | 探针写死 1.0.482 配置事实（旧 id / 行数 / 窗口）；改为从当前表读/算 + 钉 1.0.486 官方值，判据不删不放松 | 1c5085b e532d81 b9259ef b0a76a3 cb3784a e54142e |
| FuWenAwardData.txt | A | 升级/常规差异，隔离诊断无 FAIL，直接换表（13B 回退表） | — |
| FuWenChooseData.txt | A | 升级/常规差异，隔离诊断无 FAIL，直接换表（13B 回退表） | — |
| FuWenChouQuData.txt | A | 探针写死 1.0.482 配置事实（旧 id / 行数 / 窗口）；改为从当前表读/算 + 钉 1.0.486 官方值，判据不删不放松（13B 回退表） | 1c5085b e532d81 b9259ef b0a76a3 cb3784a e54142e |
| FuWenData.txt | A | 升级/常规差异，隔离诊断无 FAIL，直接换表（13B 回退表） | — |
| FuWenDuihuanData.txt | A | 升级/常规差异，隔离诊断无 FAIL，直接换表（13B 回退表） | — |
| FuWenRankUpData.txt | A | 升级/常规差异，隔离诊断无 FAIL，直接换表（13B 回退表） | — |
| FubenBossConfig.txt | C | PK=id，服务端 556 / 官方 695（del=0 add=139 chg=29）。13D Muse 裁定：官方 1.0.486 MapConfig 已有全部 22 张新增图（本服 MapConfig 与官方逐字节相同、194 行），client-hot/ConfigManager.ts:1 数据文件名含 MapConfig、client-hot/MapManager.ts:1 changeMap(e,g.resId,…) 按表加载；486 资源包 10 个 resId 全命中。故换表，探针去 556 硬编码改为从表读 + 钉 695，并断言 104 张图 0 缺；不登记「客户端无地图」清单。 | r354 S2 |
| FubenConfig.txt | B | 结构差异（列名/列序变化），隔离诊断按列名读的服务端读法无 FAIL，直接换表 | — |
| GameData.txt | A | 探针写死 1.0.482 配置事实（旧 id / 行数 / 窗口）；改为从当前表读/算 + 钉 1.0.486 官方值，判据不删不放松 | 1c5085b e532d81 b9259ef b0a76a3 cb3784a e54142e |
| GiftData.txt | A | 探针写死 1.0.482 配置事实（旧 id / 行数 / 窗口）；改为从当前表读/算 + 钉 1.0.486 官方值，判据不删不放松 | 1c5085b e532d81 b9259ef b0a76a3 cb3784a e54142e |
| HalfYearBannerData.txt | A | 升级/常规差异，隔离诊断无 FAIL，直接换表（13B 回退表） | — |
| HalfYearConstData.txt | A | 探针写死 1.0.482 配置事实（旧 id / 行数 / 窗口）；改为从当前表读/算 + 钉 1.0.486 官方值，判据不删不放松（13B 回退表） | 1c5085b e532d81 b9259ef b0a76a3 cb3784a e54142e |
| HalfYearExchangeData.txt | C | 50→39 行，官方删 id 40..50。13D Muse 裁定换表：存档旧键不删保留，面板按当前表投影（25 行、旧 id 不出现），请求被删 id 回 code=-1。 | r354 S1 |
| HalfYearGift1Data.txt | C | 14→10 行，官方删 id 6,7,1006,1007。13D 换表：旧 id 存档保留、请求回失败码，1317/1318 面板与失败路径一处一测。 | r354 S1 |
| HalfYearGift2Data.txt | C | 18→16 行，官方删 id 9,1009。13D 换表：旧 id 存档保留、请求回失败码。 | r354 S1 |
| HalfYearJackpotData.txt | A | 升级/常规差异，隔离诊断无 FAIL，直接换表（13B 回退表） | — |
| HalfYearPassData.txt | A | 探针写死 1.0.482 配置事实（旧 id / 行数 / 窗口）；改为从当前表读/算 + 钉 1.0.486 官方值，判据不删不放松（13B 回退表） | 1c5085b e532d81 b9259ef b0a76a3 cb3784a e54142e |
| HalfYearSignedData.txt | C | 28→14 行，官方删第 8..14 天（含 1008..1014）。13D 换表：1311 面板只 7 天、旧 signed 键保留，1312 请求旧 id 回 -1。 | r354 S1 |
| HalfYearXunBaoData.txt | A | 升级/常规差异，隔离诊断无 FAIL，直接换表（13B 回退表） | — |
| HalfYearZuoJiData.txt | A | 升级/常规差异，隔离诊断无 FAIL，直接换表（13B 回退表） | — |
| HechengData.txt | B | 结构差异（列名/列序变化），隔离诊断按列名读的服务端读法无 FAIL，直接换表 | — |
| HuanhuaData.txt | B | 结构差异（列名/列序变化），隔离诊断按列名读的服务端读法无 FAIL，直接换表 | — |
| HuozhanData.txt | B | 结构差异（列名/列序变化），隔离诊断按列名读的服务端读法无 FAIL，直接换表 | — |
| ItemAttData.txt | A | 删行表：隔离诊断相关探针无 FAIL、world.json 对删除键 0 引用，直接换表 | — |
| ItemData.txt | A | 探针写死 1.0.482 配置事实（旧 id / 行数 / 窗口）；改为从当前表读/算 + 钉 1.0.486 官方值，判据不删不放松 | 1c5085b e532d81 b9259ef b0a76a3 cb3784a e54142e |
| JiheyuanzhengTuijianData.txt | B | 结构差异（列名/列序变化），隔离诊断按列名读的服务端读法无 FAIL，直接换表 | — |
| JingzaoData.txt | B | 结构差异（列名/列序变化），隔离诊断按列名读的服务端读法无 FAIL，直接换表 | — |
| MTAwardData.txt | A | 升级/常规差异，隔离诊断无 FAIL，直接换表（13B 回退表） | — |
| MTConstData.txt | A | 探针写死 1.0.482 配置事实（旧 id / 行数 / 窗口）；改为从当前表读/算 + 钉 1.0.486 官方值，判据不删不放松（13B 回退表） | 1c5085b e532d81 b9259ef b0a76a3 cb3784a e54142e |
| MTExchangeData.txt | A | 探针写死 1.0.482 配置事实（旧 id / 行数 / 窗口）；改为从当前表读/算 + 钉 1.0.486 官方值，判据不删不放松 | 1c5085b e532d81 b9259ef b0a76a3 cb3784a e54142e |
| MTGame1CfgData.txt | A | 升级/常规差异，隔离诊断无 FAIL，直接换表（13B 回退表） | — |
| MTGame2CfgData.txt | A | 升级/常规差异，隔离诊断无 FAIL，直接换表（13B 回退表） | — |
| MTGameMainData.txt | A | 升级/常规差异，隔离诊断无 FAIL，直接换表（13B 回退表） | — |
| MTGift1Data.txt | A | 升级/常规差异，隔离诊断无 FAIL，直接换表（13B 回退表） | — |
| MTGift2Data.txt | A | 升级/常规差异，隔离诊断无 FAIL，直接换表（13B 回退表） | — |
| MTJiJieConstantData.txt | A | 探针写死 1.0.482 配置事实（旧 id / 行数 / 窗口）；改为从当前表读/算 + 钉 1.0.486 官方值，判据不删不放松（13B 回退表） | 1c5085b e532d81 b9259ef b0a76a3 cb3784a e54142e |
| MTJiJieFavorabilityData.txt | A | 升级/常规差异，隔离诊断无 FAIL，直接换表（13B 回退表） | — |
| MTJiJieFavorabilityRankData.txt | A | 升级/常规差异，隔离诊断无 FAIL，直接换表（13B 回退表） | — |
| MTJiJieSearchForCluesData.txt | A | 升级/常规差异，隔离诊断无 FAIL，直接换表（13B 回退表） | — |
| MTLongConstData.txt | A | 升级/常规差异，隔离诊断无 FAIL，直接换表（13B 回退表） | — |
| MTLongRnakData.txt | A | 升级/常规差异，隔离诊断无 FAIL，直接换表（13B 回退表） | — |
| MTPassData.txt | A | 升级/常规差异，隔离诊断无 FAIL，直接换表（13B 回退表） | — |
| MTPoolConstData.txt | A | 探针写死 1.0.482 配置事实（旧 id / 行数 / 窗口）；改为从当前表读/算 + 钉 1.0.486 官方值，判据不删不放松（13B 回退表） | 1c5085b e532d81 b9259ef b0a76a3 cb3784a e54142e |
| MTPoolData.txt | A | 升级/常规差异，隔离诊断无 FAIL，直接换表（13B 回退表） | — |
| MTRecallConstData.txt | A | 升级/常规差异，隔离诊断无 FAIL，直接换表（13B 回退表） | — |
| MTSignedAwardData.txt | A | 升级/常规差异，隔离诊断无 FAIL，直接换表（13B 回退表） | — |
| MTSignedData.txt | A | 升级/常规差异，隔离诊断无 FAIL，直接换表（13B 回退表） | — |
| MTTaskData.txt | A | 升级/常规差异，隔离诊断无 FAIL，直接换表（13B 回退表） | — |
| MapConfig.txt | A | 探针写死 1.0.482 配置事实（旧 id / 行数 / 窗口）；改为从当前表读/算 + 钉 1.0.486 官方值，判据不删不放松 | 1c5085b e532d81 b9259ef b0a76a3 cb3784a e54142e |
| MonsterData.txt | B | 结构差异（列名/列序变化），隔离诊断按列名读的服务端读法无 FAIL，直接换表 | — |
| MountSystemData.txt | B | 结构差异（列名/列序变化），隔离诊断按列名读的服务端读法无 FAIL，直接换表 | — |
| NpcData.txt | B | 结构差异（列名/列序变化），隔离诊断按列名读的服务端读法无 FAIL，直接换表 | — |
| PiFuData.txt | B | 结构差异（列名/列序变化），隔离诊断按列名读的服务端读法无 FAIL，直接换表 | — |
| SMBZExchangeData.txt | A | 探针写死 1.0.482 配置事实（旧 id / 行数 / 窗口）；改为从当前表读/算 + 钉 1.0.486 官方值，判据不删不放松 | 1c5085b e532d81 b9259ef b0a76a3 cb3784a e54142e |
| SkillData.txt | B | 结构差异（列名/列序变化），隔离诊断按列名读的服务端读法无 FAIL，直接换表 | — |
| SkillEffectData.txt | B | 结构差异（列名/列序变化），隔离诊断按列名读的服务端读法无 FAIL，直接换表 | — |
| SkillOrderData.txt | A | 删行表：隔离诊断相关探针无 FAIL、world.json 对删除键 0 引用，直接换表 | — |
| TaskData.txt | A | 探针写死 1.0.482 配置事实（旧 id / 行数 / 窗口）；改为从当前表读/算 + 钉 1.0.486 官方值，判据不删不放松 | 1c5085b e532d81 b9259ef b0a76a3 cb3784a e54142e |
| TouXiangData.txt | B | 结构差异（列名/列序变化），隔离诊断按列名读的服务端读法无 FAIL，直接换表 | — |
| TouXiangKuangData.txt | B | 结构差异（列名/列序变化），隔离诊断按列名读的服务端读法无 FAIL，直接换表 | — |
| TrapData.txt | B | 结构差异（列名/列序变化），隔离诊断按列名读的服务端读法无 FAIL，直接换表 | — |
| TuanBenBossCengData.txt | A | 升级/常规差异，隔离诊断无 FAIL，直接换表 | — |
| TuanBenCengData.txt | B | 结构差异（列名/列序变化），隔离诊断按列名读的服务端读法无 FAIL，直接换表 | — |
| UserNameHaiwaiData.txt | B | 结构差异（列名/列序变化），隔离诊断按列名读的服务端读法无 FAIL，直接换表 | — |
| XingTuData.txt | B | 结构差异（列名/列序变化），隔离诊断按列名读的服务端读法无 FAIL，直接换表 | — |
| activityOpenTimeData.txt | A | 探针写死 1.0.482 配置事实（旧 id / 行数 / 窗口）；改为从当前表读/算 + 钉 1.0.486 官方值，判据不删不放松 | 1c5085b e532d81 b9259ef b0a76a3 cb3784a e54142e |
| chuanJiaBaoData.txt | B | 结构差异（列名/列序变化），隔离诊断按列名读的服务端读法无 FAIL，直接换表 | — |
| chuanJiaBaoUplvData.txt | B | 结构差异（列名/列序变化），隔离诊断按列名读的服务端读法无 FAIL，直接换表 | — |
| limitNormalGifData.txt | A | 探针写死 1.0.482 配置事实（旧 id / 行数 / 窗口）；改为从当前表读/算 + 钉 1.0.486 官方值，判据不删不放松 | 1c5085b e532d81 b9259ef b0a76a3 cb3784a e54142e |
| limitSpecialGifData.txt | A | 探针写死 1.0.482 配置事实（旧 id / 行数 / 窗口）；改为从当前表读/算 + 钉 1.0.486 官方值，判据不删不放松 | 1c5085b e532d81 b9259ef b0a76a3 cb3784a e54142e |
| moNengData.txt | A | 探针写死 1.0.482 配置事实（旧 id / 行数 / 窗口）；改为从当前表读/算 + 钉 1.0.486 官方值，判据不删不放松 | 1c5085b e532d81 b9259ef b0a76a3 cb3784a e54142e |
| moNengUpData.txt | B | 结构差异（列名/列序变化），隔离诊断按列名读的服务端读法无 FAIL，直接换表 | — |

汇总（截至 r353）：87 张换入官方 1.0.486，6 张 C 类只诊断不换；r354 Batch 13D 按 Muse 裁定全部换入 1.0.486，见 §22.22。

#### 22.21.1 门禁

- `gate:static` 全绿（strip 230/230、wiring 14、refactor 1095、proto-compat、proto-adapter、unresolved 0）。
- `npm test` **1645/1645**。
- 并行验收（189 项）：首轮 187/189（teamfuben_unlock / savefix_unit，S2 修）；
  次轮 181/189（task_conditions / magicbox / halfyear / smbz / activities / mt / daily_task_e2e 等 e2e 夹具与钉值，S4–S7 修）；
  再轮 187/189（C 类恢复后 halfyear 钉值回 482，S8 修）；末轮 188/189（mt e2e 单抽币，S10/S12 种币修复）；
  最终 **189/189 ACCEPTANCE_ALL_GREEN**（`/workspace/.tmp/b13c/acc-v3`，wall 303s，四片 SHARD_GREEN）。
- 官服回放 **4/4**（`OFFICIAL_REPLAY_ALL_GREEN`，s1/1948/relogin/1902，WARN 与 b13b 逐行一致、数量不变）。
- mp5 **119 ok / 9 partial / 0 broken / 2 frozen**（9 场景，与 13B 基线一致，`/workspace/.tmp/b13c/mp5`）。

### 22.22 P6-3 Batch 13D：Muse 裁定 6 张 C 类 + 主循环场景（r354）

**Muse 裁定口径**：客户端 1.0.486 读官方 94730 表，服务端与客户端看到的表必须一致；暂无真人存档，兼容只要求「不崩、不丢」。据此 6 张 C 类全部换入官方 1.0.486。

**5 张兑换表**（server/data/config，gitignored；换表前原档 `/workspace/.tmp/b13d/tables-before/`）：HalfYearExchangeData 50→39、HalfYearGift1Data 14→10、HalfYearGift2Data 18→16、HalfYearSignedData 28→14、AprilFoolsExchangeData 44→38。换表后：

- 面板按当前表行投影：1317 = 25 行（verNum=-1）、1311 = 7 天、1315/1316 礼包与 907/908 愚人节面板同理，被删 id 不出现；
- 请求被删 id 走各模块既有失败写法：1318/908 回 code=-1（无 resp 类型，读原始帧），1316 回 `IntMsg.it` + -1，1312 回 `IntStrs` + -1；
- 存档中指向被删 id 的进度/持有物一律**不删**：1317 读面板、1318/908 失败/成功后旧键都原样保留，换回旧客户端仍能看到旧进度。
- 一处一测：`test/behavior/legacy-exchange.test.mjs` 9/9（handler 级）+ `tools/check-legacy-exchange-e2e.mjs` 13/13（隔离服 9381，存档带旧 id 能登录、能打开 1317/1311、旧键不丢）；`tools/check-halfyear.mjs --unit` 钉值改 486 后 93/93。

**FubenBossConfig**：556→695 行（+139 行 / 22 张新图 / 0 删行）。先查新增图：官方 1.0.486 `MapConfig.txt` 已含全部 22 张 id（f2001/S_f*/T_f10*/T_syf10*/fhjzc100*），服务端 MapConfig 与官方逐字节相同（194 行）；client-hot/ConfigManager.ts:1 声明 MapConfig 为数据文件名、client-hot/MapManager.ts:1 `changeMap(e,g.resId,…)` 按表加载，486 资源包 10 个 resId（5015/5026..5031/10001..10003）全命中。结论：**地图存在 → 换表**，不登记「客户端无地图·不可进入」清单。`tools/check-fubenclaim.mjs` 行号从表读 + 钉 695，并新增「104 张 boss 图 0 缺」断言（124/124）；`tools/check-fubenpush.mjs` 同口径 59/59。

**P6-3 主循环**：入口 `npm run loops` → `tools/loops/run.mjs`，11 条端到端场景（L1 新号/主线/升级、L2 日常、L3 单人副本、L4 组队匹配进本、L5 竞技场、L6 公会、L7 拍卖、L8 邮件、L9 商店兑换、L10 装备、L11 重登），每条独立端口（9390+）+ 独立 world 副本 + 独立 traffic log，产物落 `/workspace/.tmp/b13d/loops-final/`。断言只用客户端可见回包（S2C_x 的 id/code/字段）与存档字段；失败打印「卡在哪一步」。最终 **11/11 条主循环完整玩通**，无新增 P7 卡点；既有 mp5 体检的 9 partial + 2 frozen 维持原登记，本批只测不修。

**门禁**：`gate:static` 全绿；`npm test` 1654/1654（+9 条旧 id 兼容用例）；并行验收 189/189（`/workspace/.tmp/b13d/acc1`，wall 303s）；回放 4/4；mp5 全量见 STATUS；loops 11/11。


### 22.23 r354 Batch 13E：主循环 11 条断言审计（弱断言 → 差值/新帧/新 uuid）

**起因**：Muse 抽查 `tools/loops/scenarios/l11-persist.mjs:30` 发现「GM 增物品后存档计数上升」只断言 `beforeCount >= 37`，
而 test1 基线背包本来就有 204 个 `I0050001`（GM 之后 241）⇒ GM 完全没生效这一步也会绿。全量审计 11 条循环 82 个 `tr.step` 后，
同类问题共 **19 处**（详见下表），全部改成「这一步的动作造成了这个结果」的口径。

**审计口径**（写死在每条 `tr.step` 的 name/evidence 里）：
1. 动作类断言必须给**前后差值**（落盘字段 `== 开局值+Δ`），不许用「本来就成立」的绝对阈值；
2. 无 resp 类型的号（162/222/908/1318/52/51/635…）必须给**新帧**或**新 uuid**，不能只看「曾经出现过」；
3. `waitFor/waitWorld` 谓词必须是**真条件**（`length>=0` 这类恒真谓词只允许用来等帧到达，且后面必须有真断言）；
4. 夹具（预置 world 字段、GM 补资金/攻击、预置装备/邮件/挂牌）在 `meta.fixtures` 与文件头注释里写明，与被测动作分开。

| 循环 | 弱断言数 | 修法（改后断言） |
|---|---:|---|
| L1 新号 | 3 | ①`S2C_4` 谓词 `length>=0`→`Array.isArray`（只为等帧）；②「收到一帧 11」→ **S2C_24 的 20006 经验 > 提交前值**（r301 通道分流：≥20000 归 24）；③存档 `exp>0 || lv>1` → 只留 `exp>0`（新号 exp 起点 0，是真增量） |
| L2 日常 | 3 | ①`dayHyd>0` → `== TH001 的 finishResultPars(10)`；②`dayHyd>=20` → `== 两条日常之和`；③`!!huoYue` → `day==20 && claimedDay 含 '1'`；新增 425 领档后 424 回推 `dayIndex>=1` |
| L3 单人副本 | 2 | `fubenClears>=1` → **`== 开局+1`**（基线 3）；同时要求 money/exp 至少一项增长 |
| L4 组队副本 | 1 | 两人 `fubenClears>=1` → **各自 `== 开局+1`** |
| L5 竞技场 | 2 | ①635 榜「行数>=3」→ **榜里真含被挑战方 id**；②640/643「帧存在」→ 追加 **uuid==0**（主动推不得吃回调 uuid） |
| L6 公会 | 4 | ①239「资金>0」→ **比捐之前多**；②`lv>=2` → `==2`；③272「code=0」→ **274 lefttimeBox 减 1**；④存档 `damage>=0`（恒真）→ `guild.boss[GID]` 的 on=1/dmg>0/weekDmg>0/box≥1，并把 waitWorld 谓词改成同一真条件（旧谓词 `members>=3` 立刻成立 ⇒ 读到 debounce 前旧快照） |
| L7 拍卖 | 5 | ①163「有该物品组」→ **该组 lessCost==100**（本场挂牌价）；②「买家 >=1」→ 买家 `204→205` 且卖家剩 2；③「卖家 money 涨」→ **卖家 +100 且买家 -100**；④156「有帧」→ 含 `au-sold-<本场挂牌 id>` 且 title=market_title；⑤169「records>=1」→ 含本场 `type=1/nobindMoney=100` |
| L8 邮件 | 1 | 154「claimed=true」→ 追加附件真入包（`I0020133` 1→3） |
| L9 商店兑换 | 3 | ①222「货币减少」→ 追加**限购次数 -1**；②1318 后「intValue>=1」→ **== 兑换前+1**；③存档 `ex>=206` → **== 兑换前+1** 且愚人节限购 ==1 |
| L10 装备 | 2 | ①强化「lv>=1」（基线 199 恒真）→ **回包 lv == 强化前+1 且绑金下降**；②「强化等级>=1」→ **== 强化后那一级** |
| L11 重登 | 3 | ①GM「count>=37」→ **先读 c0，加 37 后落盘 == c0+37**（本次 Muse 抽查点）；②「8 页回包」→ 追加 **S2C_8 收到的 uuid 集合与落盘 uuid 集合对账**（旧版收集了 seen 却没用）；③「重启后 >= 重启前」→ **完全相等** |
| 合计 | **19 处**（82 个 step 里） | |

**坏样本证明**（临时让服务端动作失效 → 该步必须变红 → 还原，脚本 `/workspace/.tmp/b13e/sabotage.mjs`，产物 `sabotage-<L>/`）：

| 循环 | 注入的失效 | 结果 | 变红的步骤 |
|---|---|---|---|
| L11 | `gm/index.ts` `grantFwItem` 恒 false | **RED-OK** | `GM addItem 37 后落盘计数 == c0+37（204→204）` |
| L10 | `blacksmith/index.ts` 53 把 `lv` 写回 `cur` | **RED-OK** | `存档：装备回到装备包 bag=4 且强化等级仍为 200 — lv=199` |
| L3 | `combat_scene/index.ts` fubenClears 不自增 | **RED-OK** | `存档：fubenClears.f1001 == 开局+1（3→3）` |
| L6 | `guildboss.ts` `slot.box = idx`（不推进） | **RED-OK** | `C2S_272 开宝箱回 code=0 且 274 lefttimeBox 减 1（60→-1）` |
| L7 | `activity/index.ts` 162 卖家不入账 | **RED-OK** | `卖家货款到账（+100）且买家扣款（-100）— 319916→319916` |

五处全部由绿转红，还原后复跑全绿 ⇒ 断言确实挂在「服务端动作」上，不是挂在「状态本来就成立」上。

**首轮加强后真红 3 条（如实记录，未为了绿放回）**：
1. L1「S2C_11 带经验增量」——**断言写错了通道**：`pushAttrs`（`server/src/index.ts:1319`）按 r301 官服分流把 `key>=20000` 送 S2C_24、`<20000` 送 S2C_11，经验 20006 只在 24 上；改为验 24 后绿。
2. L2「425 领档后 dayHyd 归 0」——**断言写错了语义**：`hyClaim` 只把档位 id 记进 `claimedDay`，不消耗 dayHyd（活跃度是累计值，客户端进度条也读它）；改为只钉 `dayIndex>=1` 后绿。
3. L6「存档 boss 台账」——**waitWorld 谓词太弱**（`members>=3` 登录后立刻成立）⇒ 读到 debounce 前的旧快照 `{on:1,dmg:0,box:0}`；把谓词改成真条件后绿。这三条都是「加强后才暴露的弱/错断言」，不是回归。

**复跑结果**：`LOOPS_TMP=/workspace/.tmp/b13e/loops-final node tools/loops/run.mjs` → **11/11 主循环完整玩通**（`LOOPS_SUMMARY /workspace/.tmp/b13e/loops-final/summary.json`）。
审计前基线同为 11/11（`/workspace/.tmp/b13e/loops-base`），但其中 19 个 step 当时是假绿。

### 22.24 r355 Batch 13E：P7 竞技场 8 项 partial 逐项判定与 6 项修复

**取证口径**：`client-hot/`（单行 System.register，用 `indexOf` 字符偏移定位）+ `proto/hot/msgmap.json` +
`captures/official/` 四样本 + `docs/mp5-playability.md` / 13D P7 清单；1.0.486 客户端源码逐字对照。
完整取证表由只读子代理落在 `/workspace/.tmp/arena-recon/`（未改源码）。

| 项 | 判定 | 依据与落点 |
|---|---|---|
| ① 635 阶段被挑战方 0 帧 | **客户端限制（登记）** | `NetClient.ts`@20579 `S2C_635` 只 `0==n&&onTZSuccess(t)` → `ArenaPkManager.ts`@3162 直接 `showDlg(ArenaBattleView)`；635 resp 是 `ArenaRankInfo`（榜单），无「被挑战通知」语义。强行推给防守方会打开空战斗界面后闪退 |
| ③ 638 rank 恒 1/2 | **已修** | `ArenaResultDlg.ts`@3290 把 `rank` 拼成「排名:」+数字（无 ≤0 分支）；`resolveDuel` 加可选 `ranks`，638 handler 用 `officialArenaRows(world.allPlayers())` 的真榜位。缺省仍 1/2 保纯逻辑单测。`rankChange=0` 是 fitScore 未统一前的诚实值 |
| ④ 631 榜分 vs 643 historyScore | **不可改（登记）** | relogin 回放窗 17694..18575 内含 S2C_631（17787/18004）；官服 631 = 200 行 / -1 哨兵 / 真人与机器人混排（score 39..867）。动 631 即破坏回放锚点，登记为「两套分并存·本地设计值」 |
| ⑤ PvP 态只在内存 | **已修** | `ArenaManager.ts`@1160/@1180 的 640/643 是客户端唯一真源（不缓存）⇒ 落盘对客户端透明。`PlayerRecord.pvp` + `pvpLoad`（进角登录水合）+ `pvpStore`（633/638/639/641/644 写回）；`claimedMilestones/claimedShengya` 同存 ⇒ 重启后不能重复领 639/644 |
| ⑥ 同分按 id 字序 | **无样本（inferred，登记）** | `RuleData.txt:24` 只有「血量先到 0 判负 / 3 分钟比剩余血量」，无同分规则；客户端无平局 UI。保持原规则不动，标 inferred |
| ⑦ 635 不校验 targetId | **已修** | `ArenaFightDlg.ts`@4234 每行都激活挑战按钮；code!=0 时 `0==e` 守卫不执行、无回调等待 ⇒ 界面停留不卡死。白名单 = `''` / `world.byId` 命中 / 20 位数字+`robotNN`；否则 `push(635,null,-1,uuid)` + `S2C_20{errorNum:10365}`（ErrorData「请选择对手」）。堵住假 id 恒胜刷分 |
| ⑧ 可挑战离线角色并改分 | **已修（口径 a：拒绝）** | `ArenaBattleView.ts`@4189 3s 自关、`ArenaManager.ts`@1045 只在 code=0 弹结算 ⇒ 拒绝必须补 `20/10195`（ErrorData「对方不在线」）。`defenderRec` 只取 `liveCtxs` 在线玩家，离线目标不再被偷改分 |
| ⑨ 对局不落 world.json | **已修（与⑤同批）** | 客户端不读存档，只读 636/637/638；`pvpStore` 写次数/胜场/积分/领奖/最近 10 条战报；`DUEL_KEEP=64` 双视角回放档案仍只在内存（重启后 642 继续 code=-1 诚实拒绝，s8 ㉖ 保持 ok） |

**一处一测**：`test/behavior/arena-p7-13e.test.mjs` 3 条（真榜位、水合+防重复领奖、坏档容错）；
mp5 s8 的 ⑨/⑫/⑮/㉓/㉔/㉕ 六条原 partial 改按修复后行为断言（不是删断言：坏样本 = 把实现改回写死 1/2 / 不落盘 / 不校验，六条必须红）。
`tools/check-arena-pvp.mjs` e2e 42/42、`check-arena-rank.mjs` 21/21、`check-combatlog.mjs` 23/23、`check-negcode-empty.mjs` 56/56 全绿；
`npm test` 1657/1657，`gate:static` 全绿，启动烟测 `listening`。

**mp5 新数字**：130 项 = **124 ok / 4 partial / 0 broken / 2 frozen**（`/workspace/.tmp/b13e/mp5-final/summary.json`）；
13D 的 119/9/0/2 → 修复 5 条 partial（⑨⑫⑮㉓㉔㉕ 里 6 项断言归并计数，净 +5 ok），余 4 partial = ① 635 客户端限制、④ 两套分、⑥ 同分无样本、s4 队长转移冻结。
