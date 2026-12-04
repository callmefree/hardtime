# 服务端模块化拆分清单（Stage 0 交付）

> 状态：**Stage 0 完成** —— 只搭脚手架、升级扫描门禁、做完整清点；**未搬运任何业务逻辑**，未改任何协议字段/发包顺序/数值。
> 机读清单：[docs/refactor-module-map.json](</workspace/hardtime/docs/refactor-module-map.json>)（1065 个 handler 逐号归属，`node tools/check-refactor-map.mjs` 校验）。
> 生成日期：2026-12-03

## 0. 结论速览

- `server/src/index.ts` 现况：**19,974 行 / 1065 个 handler**（handler 表约 14,069 行 + 顶层辅助函数约 5,500 行 + 启动样板约 400 行）。
- 拆分目标：13 个 `server/src/modules/*.ts` + 3 个 `server/src/core/*.ts`，`index.ts` 收敛为 **≤400 行纯启动入口**（env/世界/连接/分发/信号）。
- 迁移顺序按「从最独立到最核心」排：先叶子功能（gm/misc/social），最后 auth（登录批与 enterRole 是所有人的入口）。

| 模块 | 责任 | handler 数 | handler 行数 | 预估搬迁总行数 | C2S 主号段 | 批次 |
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
- 探针：`check-s4-task` 族（`run-s4-task-e2e.sh`）、`check-daily-task.mjs` / `run-daily-task-e2e.sh`、`check-hytask.mjs` / `check-hytask-e2e`、`check-plot.mjs`、`check-plot1395.mjs`、`check-xinshou.mjs`、`check-taskconditions.mjs`。
- 注意：`grantReward` 同时被 activity 用，先留在 index 由 deps 暴露；建议在 task 批次把它搬进 `task.ts` 后，activity 改调 deps（单独一个小 commit 验证）。

### 3.11 `modules/fuben_room.ts`（批次 4）

- 职责：副本列表/房间创建加入踢出、准备/开始/结算、组队与团本匹配、秘境/幻境/魔塔/年兽/大秘境、奖励领取（324/325/326/339）、视野与房间广播。
- 体量：165 handler / 1,956 行 + `fb* / fuben* / room* / broadcastCopyView* / maybeFubenClear(120)` ≈373 行 → ≈2,450 行。
- 依赖：`world`(27)、`send/push/ack`(101/13/70)、`liveCtxs`(5)、`enterMapAt`(1)、`addItems`(4)、`pushBag0`(1)、`broadcastRoom`(18)。
- 探针：`check-fuben-room.mjs`、`check-room-sync.mjs`、`check-team-fuben.mjs` / `check-teamfb.mjs` / `check-teamfbactivity.mjs` / `check-teamfuben721.mjs`、`run-teamfuben-unlock-e2e.sh`、`check-fubenflow.mjs`、`check-fubenclaim.mjs`、`check-fubenpush.mjs`、`check-fubenewai.mjs`、`check-actfuben.mjs`、`check-damijing.mjs`、`check-hjzc.mjs`、`check-huanjing.mjs`、`check-mota.mjs`、`check-copy-scene.mjs`、`check-coop-room.mjs`、`check-coop-fuben.mjs`、`check-muzhuang.mjs`、`check-fbfree-e2e`。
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

## 16. Batch 6B 执行记录（P3 归位第二批：tbc / arena / hex / tuoguan + 入口目录化，r332）

**范围与决定**：P3「平铺文件按玩法归位」第二批，纯搬家零行为变更。用户已拍板：`backups/` 不移出 git、不改写历史（留 P6）；
冻结边界（§4 / AGENTS §6）一律不动；不 force-push、不改历史、不动真机、不动 hardtime-v01 容器。

**一域一 commit**

| commit | 领域 | 搬迁 | 引用改写 |
|---|---|---|---|
| `7cfd56b` | tbc | `server/src/{tbc,tbcgate,tbclunzhi,tbcminigame,tbcrank,tbcrelive}.ts` → `modules/tbc/` | `server/src` 内 5 文件（index/activity/recharge_gift/combat_scene/guild）+ 6 探针 |
| `9468b5e` | arena | `server/src/{arenacross,arenapvp,arenarank,arenasignup}.ts` → `modules/arena/` | `server/src` 内 4 文件（index/combat_scene/activity·springharm）+ 6 探针 |
| `7c369cd` | hex | `server/src/{hexfield,hexmove,hexpush}.ts` → `modules/hex/` | `server/src` 内 3 文件（index/store/guild·index）+ 3 探针 |
| `42d2f69` | tuoguan | `server/src/{tuoguan,tuoguanex,tuoguanstate}.ts` → `modules/tuoguan/` | `server/src` 内 6 处（index×3/core·deps/bag_equip/combat_scene×3/gm）+ 4 探针 |
| `e2b4adf` | 入口目录化 | `modules/activity.ts` → `modules/activity/index.ts`；`modules/recharge_gift.ts` → `modules/recharge_gift/index.ts` | `index.ts` 2 行 + 两个入口内 66 行深度 |

**归属判定（按 import 图，同 6A）**：四族都是「族内自洽、族外只由模块入口消费」的玩法簇，整族进 `modules/<域>/`；
族内互相 import 的 specifier 因同目录而**逐字节不变**（tbc 族 6 个文件互不 import；arena 族 arenacross→arenapvp/arenarank/arenasignup 保持原样）。
本批没有「多模块共用且无域归属」的文件，`modules/shared/` 未新增成员；没有归属不清的文件，故无「不搬」项。

**非 import 改动（必做）**：`new URL('../data/config/…', import.meta.url)` 下沉两层后指向 `server/src/data/…`（ENOENT）。
tbc 4 处、arena 2 处、tuoguan 2 处共 8 处深度 +2；hex 3 个文件无路径字面量。

**逐字校验**：脚本对比 `HEAD:<旧路径>` 与迁移后文件，差异只允许「import 行 + `import.meta.url` 行」：
tbc import 8 / url 4、arena import 6 / url 2、hex import 10 / url 0、tuoguan import 2 / url 2、入口 import 66 / url 0，**其它差异 0**。

**门禁（每域 commit 后各跑一遍，数值全未变）**：`STRIP_TYPES_OK 211/211`、`MODULE_WIRING_OK modules=14`、
`REFACTOR_MAP_OK handlers=1065 modules=14`、`NEGCODE_EMPTY pass=162 fail=0`、`PROTO_COMPAT_FULL_OK blocked_signals=0`、
`COVERAGE c2s=1002/1007 s2c=822/846 handlers=1065 sends=1201` + `VERDICT=COVERAGE_GATE_GREEN`、`SLOT_SYNC OK pass=41 fail=0`。

**专项探针**：tbc 109/39/24/36/10/26、arena 44/21/16/13/38/65、hex 58/47/57/15、
tuoguan 78/41/14/19/57（`check-tuoguan404` 是 e2e-only，需 9331 活服，未起服即 ECONNREFUSED，非本批回归）、入口 67/17/17/84/23/66/75。

**未搬 / 保持原样**：`server/src` 根目录 `.ts` 165 → **149**（本批搬走 16 个）；`registerHandlers(handlers, 'modules/activity.ts')` 这类注册标签串保持原样
（只用于日志/报错定位，改它等于改非 import 字节）；`tools/roadmap.mjs` 与 `docs/` 里的历史路径叙述保持原文（文档文本，不是 import 路径）。

**踩坑（补进 AGENTS §2.10 的执行口径）**：路径字面量不止 `'../data/config/'` 一种写法 —— `'../../server/data/config/' + name`
（6A 的 `guildboss` 唯一一处）与 `new URL('../data/config/' + name, import.meta.url)` 这种「目录字面量 + 字符串拼接」，
都要按「解析后的绝对路径不变」重算深度，不能按字面量里 `../` 的个数机械 +1；另外「目录字面量带尾斜杠」在重算时必须保留，否则会拼出 `…/configXXX`。

### 16.1 批次关口（r332，全新隔离 HOT 9100 / OLD 19100，各自独立 world 副本）

- 全量验收：`SUMMARY pass=189 fail=0` → **`ACCEPTANCE_ALL_GREEN`**（189 项全 OK，日志 `/workspace/.tmp/b6b/acc`，
  验收服 world 副本 `/workspace/.tmp/b6b/acc/world-hot.json` / `world-old.json`）。
- 四样本回放：**`OFFICIAL_REPLAY_ALL_GREEN pass=4 fail=0`**（s1 75s / 1948 76s / relogin 86s / 1902 110s，
  日志 `/workspace/.tmp/b6b/replay`，各自隔离端口 9320–9323）。
- WARN 逐行对比 `/workspace/.tmp/b6a/replay`（6A 基线）：基线 **8** 行 / 本次 **8** 行，**新增 0、消失 0**
  （s1 / 1948 / 1902 各 1 条 `official-s2c missing in ours`，relogin 1 条同名 + 4 条 `skill … samples in ours n=0`）。
- 收尾：9100/19100 验收服按 `/proc/<pid>/environ` 的 `PORT=` 精确停掉，无残留 `server/src/index.ts` 进程；`git status` 干净。

## 17. Batch 6P 执行记录（验收 / 回放并行化，计划 P4 提前落地）

**范围与决定**：只改 `tools/` 与文档，不动 `server/src`、不改任何探针断言；用户照旧：`backups/` 留到 P6、冻结边界不动、不 force-push、不动真机与 hardtime-v01。
目标：把 189 项全量验收（串行实测 ~20 min）与四样本回放（串行 347s）改成可并行，且**逐项结论与串行一致**。

**新增入口（5 个文件）**

| 文件 | 作用 |
|---|---|
| `tools/acceptance-parallel.sh` | 并行验收入口：默认 4 分片（`SHARDS=N` 可调），每分片自起 92x0/192x0 独立 HOT/OLD 对；汇总同格式 `SUMMARY`/`ACCEPTANCE_ALL_GREEN`；任一分片 FAIL 快停其余分片并退出 1；无论成败回收进程与端口 |
| `tools/acceptance-shard.sh` | 单分片驱动：独立 world 副本 + 独立 TRAFFIC_LOG + 独立 RES 缓存（全在 `LOG_DIR/shard-N/`，不写 captures/）；按 TSV 顺序串行跑；SIGTERM→SIGKILL 整组回收 + `/proc` environ 兜底 |
| `tools/plan-parallel-acceptance.json` | 189 项 → 分片 / 旋钮的单一真源（A/B/C 三类 + 分组依据 + `dependsOn` 登记） |
| `tools/parallel-acceptance.mjs` | 计划守卫（与 `acceptance.sh` 逐项对拍，漂移即红）/ 分片命令发射 / 串行顺序汇总 |
| `tools/run-official-replay-parallel.sh` | 四样本回放并行（各自 profile 端口 9320–9323 + 独立 `REPLAY_DIR`），输出布局与串行版一致 |

**分组方案（189 = A 25 + B 160 + C 4）**

- **A 自起服 25 项**：脚本自带端口/目录旋钮（`TEAMFUBEN_PORT`/`FORGE_PORT`/`REPLAY_PORT`/`RD_ITEMS_E2E_PORT`/`TUOGUAN404_PORT` 等，另有 `*_DIR`），
  驱动按分片注入 `9360+S*10+i` 端口与 `<LOG>/shard-S/acc/<name>` 目录；`sweep_e2e`/`quickbar_e2e` 的 TMP 目录写死（无旋钮），靠「同名探针全局唯一 + 同分片顺序执行」保证不并发。
- **B 共享服 160 项**：只读 `env.PORT/TABLE/WORLD` 的联机探针；各分片自起服彻底隔离（独立 world 副本、TRAFFIC_LOG、RES 缓存），分片内保持串行原顺序 ⇒ 不存在跨分片共享状态。
- **C 双表对比 4 项**：`hot_client`/`hot_table`/`hot_login_extend`/`proto_compat` 读 `HOT_PORT+OLD_PORT`，固定 shard0 尾部。
- **负载均衡**：按串行实测逐项耗时做 LPT，理论 293s/分片（实测见下）。

**隐式依赖（实测发现 → 修分组、不改断言）**：`coop_drop` 在 shard1 单跑红（`A=false B=true`）。最小序列实验（独立 9210 服）：
`T1` 单跑 **FAIL**、`T2` tbcrelive 前缀 FAIL、`T3` tbcgate+tbcrelive 前缀 FAIL、`T4` coop_combat 前缀 **PASS** ——
串行里 `coop_combat` 恰是它的紧邻前驱（m1003 场景预热），故把 `coop_drop` 绑回 shard0 **紧跟 `coop_combat`（同分片原序）**，
plan 里用 `dependsOn: "coop_combat"` 显式登记，守卫会校验其与 `coop_combat` 同分片。

**对照验证（当前 HEAD `0ba505e`，2026-12-04）**

首次并行 run1 暴露 12 FAIL（coop_drop 真红 + 快停连带 11 项）→ 最小序列实验定位 → 修分组 → run2 起 4 轮全绿：

- 串行原版 1 次：`SUMMARY pass=189 fail=0`，**wall 1175s**（探针净耗时 1171s），日志 `/workspace/.tmp/b6p/serial/acc`；
- 并行 4 次（全部 189/189）：run2 **315s** / run3 **314s**（coop_drop 修分组后），run4 **314s** / run5 **315s**（TRAFFIC_LOG 修复后终版文本），日志 `/workspace/.tmp/b6p/run2..run5`；
- 逐项 pass/fail 集合：**串行 1 次 × 并行 4 次全部 189/189 完全相同，diffs=[]**（`compare.mjs` 逐项对拍、串行顺序对齐）；首轮 run1（177/12）即发现 coop_drop 依赖并按任务书流程修分组后连续 4 轮全绿；
- 回放并行 2 次：`OFFICIAL_REPLAY_ALL_GREEN pass=4 fail=0`，**wall 112s / 111s**（串行 347s，加速 ~3.1×），日志 `/workspace/.tmp/b6p/replay-par-1|2`；
  WARN 与 `/workspace/.tmp/b6a/replay` **逐行一致**（s1/1948/1902 各 1 条 `official-s2c missing in ours`，relogin 1 条同名 + 4 条 `skill … n=0`；新增 0、消失 0）；
- 每次运行后：8 个分片端口 + A 类端口全无监听、无 `server/src/index.ts` 残留（端口级复检 + `/proc` environ 扫描）。

**踩坑（供后续批次）**

1. **快停广播正则**：`SHARD_SUMMARY pass=[1-9][0-9]*` 在 pass<10 的分片会漏判 → 改 `pass=[0-9]+ fail=[1-9]`。
2. **coop_drop 的固定 sleep 对前驱预热敏感**：不是并发冲突，是探针隐式依赖（串行靠紧邻前驱满足）；修分组（同分片原序）即绿，**勿改断言**。
3. **并行分片目录必须避开 `acc-*` 命名**：串行版 `official_parity` 用 `ls -t /workspace/.tmp/acc-*/hot-traffic.jsonl | head -1` 取最新流量；
   并行版固定 `--in /dev/null`（分片目录不匹配 → 恒空），两者 verdict 相同（OK），仅 OBSERVE 行不同。
4. **缺省端口撞号**：`s4_task_e2e`/`magicbox1304_e2e`（9114）、`gift2133_e2e`/`chathist_e2e`（9115）、`herojiyuan_e2e`/`daily_task_e2e`（9117）、`rd_items_e2e`/`sweep_e2e`（9119）——并行必须用旋钮重定向，不能依赖缺省值。
5. **分片清理要按 `/proc/<pid>/environ` 的 `WORLD_FILE` 精确匹配**（AGENTS §1.5 的 cmdline 匹配会把别的分片/别的任务的服一起算进来）。

6. **TRAFFIC_LOG 缺省回退**：`index.ts:611` 起服未给 `TRAFFIC_LOG` 会写 `captures/traffic-<ts>.jsonl` —— 5 个 A 类脚本
   （teamfuben_unlock/forge_unit/talent/equipstat_e2e/tuoguan404_e2e）与 `check-tuoguanpersist.mjs` 的 spawn 都漏了（串行时代即存在，
   是 acceptance.sh 那条 WARN 的根因；并行 4 服把它放大到 48 个文件/轮）。本批已全部补显式 `TRAFFIC_LOG=<各自目录>`，
   误写的 48 个文件移到 `/workspace/.tmp/b6p/captures-stray/` 备查（captures/ 本就 gitignore，仓库无污染），run4/run5 实测零新增。

## 18. Batch 6C 执行记录（P3 归位第三批：8 组候选 + 入口目录化，r334）

**范围与决定**：P3「平铺文件按玩法归位」第三批（加大批次 8 组 + 并行门禁）。纯搬家零行为变更；冻结边界不动、不 force-push、不动真机与 hardtime-v01。
入口目录化先行（`e40c96f`：`social/`、`skill_talent/`、`shop/` 三个入口转 `index.ts`，61 行深度改写），再按 import 实际消费者归位 24 个文件。

**一域一 commit（9 个）**

| commit | 领域 | 搬迁 | 归属依据（import 实际消费者） | URL 深度处数 |
|---|---|---|---|---|
| `e40c96f` | 入口目录化 | `modules/{social,skill_talent,shop}.ts` → `*/index.ts` | 本批 helper 按归属落进这三个目录，入口先行目录化（同 6B `e2b4adf` 做法） | 0 |
| `f957ef4` | 坐骑 | `mounts/mountride` → `modules/shared/` | 双消费者：bag_equip（682 面板+上下骑）+ blacksmith（activate/upgrade），无单一归属 → shared | 1 |
| `b566e57` | 组队副本 | `teamfb/tuanben` → `modules/fuben_room/` | fuben_room 入口消费 tfb*/tb* 全部载荷 + fubenewai 同目录兄弟 | 3 |
| `312257c` | 房间 | `rooms/roomsync` → `modules/shared/` | 6 个模块入口 + 8 个平铺 helper 共用（fuben_room 303/311/703、arena、hex、guildlong），无单一归属 → shared | 0 |
| `04422f4` | 拍卖 | `auction/auctionsync` → `modules/shop/` | 161-171 PaiMai handler 全在 shop 入口；auctionPeers 喂 shop 登录载荷 | 1（here/resolve 锚） |
| `bf8af5d` | 聊天 | `chat/chathist/liaotian` → `modules/social/` | 仅 social 入口运行时消费（25 发送 + 264/351-356/373-378 + 366-372 liaotian handler 都在那）；socialstate 仅类型 | 0 |
| `67f40e1` | 战令 | `zhanling` → `modules/recharge_gift/`；`zhanlingshop` → `modules/shop/` | 426/427/430 在 recharge_gift 入口；228/229 ZhanlingShopView 在 shop 入口 + smshopinfo 消费 | 2 |
| `b33fff4` | 技能 | `skillcd/skillpreset/skillup/talent` → `modules/skill_talent/` | skill_talent 入口（196/198/190-192/27）+ combat_scene（scOnCast）+ gm（scReset/scSet）+ progress | 5 |
| `c13ed24` | 节日活动 | halfyear/halfyearcangpin/aprilfools/labourday/elevenactivity/elevenxunbao → `activity/`；newyearactivity → `recharge_gift/`；aprilremain → `shared/` | activity 入口宿主其 C2S handler；672/673/675/676 在 recharge_gift；aprilremain 被 activity+recharge_gift+shop 三入口共用（无归属）→ shared（镜像 6A springdaily/springfest） | 8 |

**未搬（1 个，归属不清）**：`teamfbactivity.ts` —— 全仓 grep 零 import 消费者（唯一引用是 activity 入口一行**注释**），自身也无 handler 表（纯导出模块，探针直连 import）。按任务书口径「归属不清就不搬」，保持原位。

**引用改写统计**：server/src 内 60 文件 ±178 行（import 行 + URL 深度行，逐字校验脚本 `non-import/non-url changed lines: 0`）；tools 内 31 文件 ±36 行（探针 import/路径引用）；数据表路径 `new URL('../data/config/…', import.meta.url)` 深度 +2 共 22 处（mounts1 + teamfb3 + auction here/resolve 锚1 + zhanling2 + skills5 + festival8 + 入口0），配对验证旧解析目标 === 新解析目标且文件存在；`registerHandlers` 的 label 串（`'modules/social.ts'` 等）保持原样（日志用途，非 import 字节）。

**门禁（每 commit 后各跑一遍，数值全未变）**：STRIP 211/211、MODULE_WIRING_OK 14、REFACTOR_MAP_OK 1065/14、NEGCODE 162、PROTO_COMPAT_FULL_OK、COVERAGE handlers=1065 sends=1201 + VERDICT=COVERAGE_GATE_GREEN、SLOT_SYNC 41/41。专项 unit 探针（34 项全绿）：mountride 36、teamfb/tuanben/team-fuben/coop-room 14、room-sync、partner、guild-long、muzhuang、likedao、chathist 17、chat-routing、liaotian 31、social 20、socialstate 15、auction-sync 9、zhanling r188、zhanlingshop r189、redpoint 23、talent 25、skillpreset、m1a 44、halfyear、halfyearcangpin、aprilfools、april-remain、labourday、newyear-activity、eleven-activity、elevenxunbao、gift3、tantan、hytask 72、springfest、recharge-unit 109、a3social、quickbar 12。

### 18.1 批次关口（并行入口，r334）

- 全量验收：`LOG_DIR=/workspace/.tmp/acceptance-parallel-20261204-172523 bash tools/acceptance-parallel.sh` → **`SUMMARY pass=189 fail=0` + `ACCEPTANCE_ALL_GREEN`**，wall **314s** / 4 分片（shard0 100 + shard1 28 + shard2 32 + shard3 29，全部 SHARD_GREEN）。
- 四样本回放：`REPLAY_LOG_DIR=/workspace/.tmp/b6c/replay-r2 bash tools/run-official-replay-parallel.sh` → **`OFFICIAL_REPLAY_ALL_GREEN pass=4 fail=0`**，wall **112s**；WARN 与 `/workspace/.tmp/b6a/replay` 逐行一致：基线 8 行 / 本次 8 行，**新增 0、消失 0**。
- 过程说明：本批曾按「新目录」方案先做完 9 个 commit 并跑绿 189/189 + 4/4（日志 `/workspace/.tmp/acceptance-parallel-20261204-170949`、`/workspace/.tmp/b6c/replay`），随后按任务书「import 消费者归属」口径复核，发现 mounts/rooms/teamfb/auction/zhanling 落点不符（应为 shared / fuben_room / shop / recharge_gift），**本地未 push 即 reset 重做**，最终落点见上表；两次关口均全绿，以重做后为准。

## 19. Batch 6D 执行记录（P3 归位第四批：8 组候选 + 7 入口目录化，r335）

**范围与决定**：P3 第四批（8 组候选 46 文件 + 入口目录化），纯搬家零行为变更；冻结边界不动、不 force-push、不动真机与 hardtime-v01。
**先做归属盘点再动手**：对每个候选文件列出全部 import 消费者（`server/src/**/*.ts` + tools 探针），按「谁的模块入口 import 它就归谁」定落点：
单入口 → 该模块目录；≥2 入口 → `modules/shared/`；无模块入口 → 归属不清不搬。

**一域一 commit（9 个）**

| commit | 领域 | 搬迁 | 归属依据 | URL 深度处数 |
|---|---|---|---|---|
| `c5c9527` | 入口目录化 | bag_equip/blacksmith/misc/task/combat_scene/gm/auth 7 个平铺入口 → `<module>/index.ts` | 本批 helper 落进这 7 个目录（同 6B `e2b4adf` / 6C `e40c96f`） | 0（160 行 import 深度） |
| `143eeac` | 装备养成 | equips/strengthen/baoshi → shared；forge/decompose/upgrade → blacksmith；fuwen → bag_equip；starup → gm；hecheng → shop | 3/4/2 入口共用 → shared；单入口 → 对应模块 | 12 |
| `d9768dc` | 伙伴/佣兵 | partner/yongbing → skill_talent；partnerslot → shared；herojiyuan → misc | skill_talent 入口；partnerslot 被 skill_talent+fuben_room 双入口 → shared | 2 |
| `75b3cf1` | 外观 | waiguan/huanhua/qshuanhua → bag_equip；jobskin → skill_talent | 单入口 | 4 |
| `b339e2c` | 战场 | battlefront/bfscene/zhanqian → shared；huozhan → blacksmith | 多入口共用 → shared | 4 |
| `0cebdaa` | 战团 | zhantuan → guild | 单入口 | 1 |
| `63a18e8` | 充值/基金 | recharge/careerfund/paymisc → shared；leichong → shop；timegift → recharge_gift | 多入口 → shared；单入口 → 模块 | 4 |
| `b0b2edf` | 签到/日常 | signin/qiriqiandao → activity；dailytask/tasks/hytask → shared | task 入口 + shared/springdaily 共用 → shared | 4 |
| `d26d4cf` | 活动与推送 | actfuben/actplay/actpush/actpush7/activities/returnactivity/miscact/hgact → shared；platformactivities/haiwaiactive → activity | 多入口共用 → shared | 9 |

**未搬（4 个，归属不清/基础设施）**：`equiprandom.ts`（唯一消费者是平铺 `drops.ts`，无模块入口）；`frame.ts`（协议分帧层 parseC2S/buildS2C，唯一消费者 `index.ts`，不是外观头像框）；`fund.ts`（消费者 careerfund/redpoint/index，无模块入口）；`a4push.ts`（唯一消费者 `index.ts` 登录/推送管线）。`teamfbactivity.ts` 按任务书继续留原位。

**逐字校验**：脚本按「解析后绝对路径不变」改写 specifier；每个 commit 非 import/非 URL 行差异 0（9 个 commit 共 42 文件 + 7 入口 + 消费者）。URL 深度 +2 共 **40 处**（S2 12 / S3 2 / S4 4 / S5 4 / S6 1 / S7 4 / S8 4 / S9 9），逐处解析目标与旧目标一致且存在（含模板字符串 URL 用真实表名验证）。

**门禁（每 commit）**：STRIP 211/211、MODULE_WIRING_OK 14、REFACTOR_MAP_OK 1065/14、NEGCODE 162、PROTO_COMPAT_FULL_OK、COVERAGE handlers=1065 sends=1201、SLOT_SYNC 41/41；专项 unit 探针逐 commit 跑（equiprandom、hecheng、baoshi、magicbox-1304、worldview 11/11、strengthen 42/42、daily-task、hytask 72/72、s4-task、taskconditions 2787/2787、redpoint 23/23、guilddonate 34/34、zhanqian 97/97、zqt 75/75、recharge 109/109、gift2133 65、paymisc 40/40、miscact 70/70、hgact 61/61 等）。

**批次关口（并行入口，r335）**

- 全量验收：`LOG_DIR=/workspace/.tmp/b6d/acc bash tools/acceptance-parallel.sh` → **`SUMMARY pass=189 fail=0` + `ACCEPTANCE_ALL_GREEN`**，wall **314s** / 4 分片（100/28/32/29 全 SHARD_GREEN）。
- 四样本回放：`REPLAY_LOG_DIR=/workspace/.tmp/b6d/replay bash tools/run-official-replay-parallel.sh` → **`OFFICIAL_REPLAY_ALL_GREEN pass=4 fail=0`**，wall **112s**；WARN 与 `/workspace/.tmp/b6a/replay` **逐行一致 8/8，新增 0、消失 0**。

**踩坑（供后续批次）**

1. root → `modules/<dir>/` 的 URL 深度是 **+2 层**（不是 +1）：必须按 `path.relative(oldDir, newDir)` 重算，机械 +1 会静默指向 `server/src/data`（本轮脚本首跑即抓到 12 处 drift）。
2. 探针引用有三种机械替换会漏的形态：模板字符串 URL（反引号）、`T('server/src/x.ts')`、`new URL('../server/src/x.ts', import.meta.url)`；本轮已补进搬迁器。
3. 源码守卫 `check-actpush.mjs` 直接读 actpush.ts 原文并按旧 import 深度断言：路径同步 + L02 正则改深度无关（模块集合不变）；基线 9a25d3f 本就红 115/120（J01/J03/J10/J11），本批 116/120，J 红不变。
4. 探针 import 改完后 e2e 探针到 `connect` 阶段即证明 import 解析 OK；离线 unit 探针须逐个真跑，不能只看静态门禁。


## 20. Batch 6E 执行记录（P3 第五批：根目录 81 文件四类归属盘点 + A/B/C 搬迁，r336）

**范围**：`server/src` 根目录除 `index.ts` 外的 **81** 个 `.ts`（起点 HEAD `5b7f0b7`）。先全量盘点归属（本节 20.1–20.7），再按类搬家；纯搬家零行为变更，冻结边界不动、不 force-push、不动真机与 hardtime-v01。

### 20.1 盘点口径与判据

消费者统计：脚本递归扫 `server/src/**/*.ts`，解析所有 `from '…'` / `import('…')` / `require('…')` 的相对 specifier，解析失败 0 条（81 个文件全覆盖）。**`index.ts` 与 `core/` 不计入「模块入口数」**，`modules/shared/` 视为通用落点（只有一个真实模块 + shared 的仍算单入口）。

- **A 领域文件（41）**：除 `index.ts` 外消费者集中在**一个**模块入口 → 搬进该模块目录。仅 `index.ts` 消费但领域明确（`a4push`/`redpoint`/`cang`，对应 handler 尚未迁移）也归 A，按领域落位；
- **B 共用领域文件（24）**：**≥2** 个模块入口共用、且明显属于玩法 → `modules/shared/`（遵守 §2.8「模块之间不互相 import」，跨模块玩法只能走 shared）；
- **C 基础设施（15）**：数据表底层 / 世界态 / 分帧 / 视图拼装 / 进程接线，被 `index.ts` 或大量文件直接用 → `server/src/core/`；
- **D 不清（1）**：留原位，理由见 20.6。

**与 6D 的衔接**：6D 判为「不清」的 4 个文件本轮全部落地 —— `frame`/`resproxy`/`savefix` 有 `core/` 可去（进程接线层）；`drops`/`equiprandom` 是纯数据表（`drops.json` / `EquipRandomData.txt`）→ C；`a4push` 领域明确（671/674 红点 + 754 春节版本号推送）→ activity。

### 20.2 汇总

| 类 | 个数 | 落点分布 |
|---|---|---|
| A | 41 | modules/activity 8 / modules/shop 6 / modules/bag_equip 5 / modules/gm 5 / modules/fuben_room 4 / modules/social 5 / modules/skill_talent 3 / modules/combat_scene 2 / modules/blacksmith 1 / modules/task 1 / modules/misc 1 |
| B | 24 | modules/shared 24 |
| C | 15 | core/proto.ts 1 / core/store.ts 1 / core/items.ts 1 / core/maps.ts 1 / core/monsters.ts 1 / core/drops.ts 1 / core/equiprandom.ts 1 / core/progress.ts 1 / core/bagslot.ts 1 / core/scene.ts 1 / core/multiplayer.ts 1 / core/playerview.ts 1 / core/frame.ts 1 / core/resproxy.ts 1 / core/savefix.ts 1 |
| D | 1 | 原位 |

### 20.3 A 类明细（41）

| 文件 | 落点 | 主题 | 归属依据（非 index 消费者） |
|---|---|---|---|
| `a4push.ts` | `modules/activity/a4push.ts` | 671/674 红点状态 + 754 春节版本号推送 | index 671/674/754 handler 的活动推送载荷 |
| `dashiguan.ts` | `modules/activity/dashiguan.ts` | 大使馆 481/482/483 | activity 入口 |
| `jiheyuanzheng.ts` | `modules/activity/jiheyuanzheng.ts` | 集结远征 1461 | activity 入口 |
| `lunzhi.ts` | `modules/activity/lunzhi.ts` | 轮制活动 651/652/662/665 | activity 入口 |
| `qqhall.ts` | `modules/activity/qqhall.ts` | QQ 大厅坐骑/宠物 1363/1371-1373 | activity 入口 |
| `redpoint.ts` | `modules/activity/redpoint.ts` | 531 活动红点聚合 | index 531 handler 的活动红点载荷 |
| `hunter.ts` | `modules/activity/hunter.ts` | 429 猎人补给横幅 | 唯一消费者 redpoint.ts（同域） |
| `xunlianying.ts` | `modules/activity/xunlianying.ts` | 训练营 581/582 | activity 入口 |
| `boxes.ts` | `modules/shop/boxes.ts` | 宝箱 13 种定义 | shop 入口 |
| `magicbox.ts` | `modules/shop/magicbox.ts` | 魔盒九号 1291-1304 | shop 入口 |
| `platad.ts` | `modules/shop/platad.ts` | 平台推广 771/772/778/811/812/823/829 | shop 入口 |
| `smbz.ts` | `modules/shop/smbz.ts` | 神秘宝藏 9 号 | shop 入口 |
| `smshopinfo.ts` | `modules/shop/smshopinfo.ts` | 商店信息 228/994/2031 | shop 入口 |
| `treasure.ts` | `modules/shop/treasure.ts` | 遗失的宝藏 1381/1382 | shop 入口 |
| `bank.ts` | `modules/bag_equip/bank.ts` | 银行 551-555 | bag_equip 入口 |
| `cang.ts` | `modules/bag_equip/cang.ts` | 藏品收集进度表（CangPinShouJiData） | index 下发；与 cards.ts（藏品）同域 |
| `cards.ts` | `modules/bag_equip/cards.ts` | 藏品卡表 CangPinData/CangPinLvData | bag_equip 入口 |
| `shenghen.ts` | `modules/bag_equip/shenghen.ts` | 英雄圣痕 566-569 | bag_equip 入口 |
| `shenqi.ts` | `modules/bag_equip/shenqi.ts` | 神器 2071-2086 | bag_equip 入口 |
| `attrstat.ts` | `modules/gm/attrstat.ts` | 990 符文属性统计 | gm 入口 |
| `charstate.ts` | `modules/gm/charstate.ts` | 角色/技能状态 15 个 S2C 载荷 | gm 入口 |
| `mainmanager.ts` | `modules/gm/mainmanager.ts` | 登录态查询 699/941/1364/1366/1368 | gm 入口 |
| `shengwang.ts` | `modules/gm/shengwang.ts` | ShengWangData + 声望台账 | gm 入口 |
| `xbtrain.ts` | `modules/gm/xbtrain.ts` | 新兵训练营 591-597 | gm 入口 |
| `damijing.ts` | `modules/fuben_room/damijing.ts` | 大秘境 13 号族 | fuben_room 入口 |
| `hjzc.ts` | `modules/fuben_room/hjzc.ts` | 幻境战场 HJZC 九号 | fuben_room 入口 |
| `huanjing.ts` | `modules/fuben_room/huanjing.ts` | 幻境副本 950/951 | fuben_room 入口 |
| `mzstat.ts` | `modules/fuben_room/mzstat.ts` | 1080 木桩伤害统计 | fuben_room 入口 |
| `hof.ts` | `modules/social/hof.ts` | 名人堂 621/622/624 | social 入口 |
| `lookup.ts` | `modules/social/lookup.ts` | 355/378/391 查找/排行 | social 入口（core/deps 只取类型） |
| `rank.ts` | `modules/social/rank.ts` | 巅峰排行 1866-1873 / 活动排行 2121-2128 | social 入口 |
| `social.ts` | `modules/social/logic.ts` | 好友/黑名单主逻辑 | social 入口；与 modules/social 同名 → 改名 logic.ts |
| `zhushou.ts` | `modules/social/zhushou.ts` | 一键助手 1771/1772/413 | social 入口 |
| `sandclock.ts` | `modules/skill_talent/sandclock.ts` | 时空沙漏 1601-1606 | skill_talent 入口（按 import 归属） |
| `xingtu.ts` | `modules/skill_talent/xingtu.ts` | 星图 1591-1594 | skill_talent 入口 |
| `zhanlu.ts` | `modules/skill_talent/zhanlu.ts` | 圣主整族 1261-1272 | skill_talent 入口 |
| `boss.ts` | `modules/combat_scene/boss.ts` | 稀有 Boss 面板数据源 | combat_scene 入口 |
| `trappush.ts` | `modules/combat_scene/trappush.ts` | 31 AroundTrap 陷阱台账 | combat_scene 入口 |
| `chenshan.ts` | `modules/blacksmith/chenshan.ts` | 沉山·衬衣 561-565 | blacksmith 入口 |
| `xinshou.ts` | `modules/task/xinshou.ts` | 新手活动 1171-1188 | task 入口 |
| `kaorou.ts` | `modules/misc/kaorou.ts` | 烤肉 1901-1924 | misc 入口 |

### 20.4 B 类明细（24）

| 文件 | 落点 | 主题 | 归属依据（非 index 消费者） |
|---|---|---|---|
| `hjx.ts` | `modules/shared/hjx.ts` | 幻境/团本分层 942/943/949/1513/1514 | activity + gm（mainmanager）双入口共用 |
| `shop.ts` | `modules/shared/shop.ts` | ShopData.txt 商店主逻辑 | activity/fuben_room/gm/shared/shop 五入口共用（与 modules/shop 同名但落 shared，不改名） |
| `adlw.ts` | `modules/shared/adlw.ts` | 广告福利白送化 | activity + task + redpoint 三处共用 |
| `fate.ts` | `modules/shared/fate.ts` | 命运序章 16 号族 | activity + recharge_gift |
| `fund.ts` | `modules/shared/fund.ts` | fundData.txt 基金表 | shared/careerfund + redpoint + index |
| `wyhd.ts` | `modules/shared/wyhd.ts` | 外域活动 1571-1587 | activity + recharge_gift + shared + shop |
| `yuanjing.ts` | `modules/shared/yuanjing.ts` | 源晶累充礼包四族 | activity + gm + shop |
| `zgzl.ts` | `modules/shared/zgzl.ts` | 追赶助力 2061-2064 | activity + gm |
| `zhaohui.ts` | `modules/shared/zhaohui.ts` | 回流/召回 1751-1755 | activity + recharge_gift |
| `tantan.ts` | `modules/shared/tantan.ts` | 弹珠小游戏 1852/1853 | gm + social |
| `combatlog.ts` | `modules/shared/combatlog.ts` | 967 战报逐帧载荷 | arena + combat_scene + guild |
| `combatstat.ts` | `modules/shared/combatstat.ts` | 战斗属性聚合 | combat_scene + gm |
| `copyscene.ts` | `modules/shared/copyscene.ts` | 副本内视野/宝箱 | core/deps + combat_scene + fuben_room |
| `worldboss.ts` | `modules/shared/worldboss.ts` | 世界 Boss 双族 1831-1844/1782-1794 | combat_scene + tbc |
| `worldview.ts` | `modules/shared/worldview.ts` | 世界视图 11 个 S2C | auth + bag_equip + combat_scene |
| `socialstate.ts` | `modules/shared/socialstate.ts` | 社交/邮件/公会 15 个 S2C | combat_scene + guild + social |
| `fbfree.ts` | `modules/shared/fbfree.ts` | 副本次数 + GM 授予 | fuben_room + gm + guild |
| `mota.ts` | `modules/shared/mota.ts` | 纷争魔塔 GuildMoTa | core/deps + 4 个模块入口 |
| `b4misc.ts` | `modules/shared/b4misc.ts` | 14 个 HOT-only 号纯逻辑 | 7 个模块入口 + shared |
| `fwdsp.ts` | `modules/shared/fwdsp.ts` | 991/992/1061/1131/1132 纯逻辑 | auth + shop |
| `gmisc.ts` | `modules/shared/gmisc.ts` | 13 个缺失号纯逻辑 | bag_equip + fuben_room + gm + shared |
| `mainuihand.ts` | `modules/shared/mainuihand.ts` | 主界面握手族 338/1051-1054/1145/1428/1833 | fuben_room + gm |
| `mt.ts` | `modules/shared/mt.ts` | MT 联动活动 22 号 | misc + shared + tbc |
| `plot.ts` | `modules/shared/plot.ts` | 主线剧情战斗 jq1001 | auth + combat_scene + task |

### 20.5 C 类明细（15）

| 文件 | 落点 | 主题 | 归属依据（非 index 消费者） |
|---|---|---|---|
| `proto.ts` | `core/proto.ts` | protobuf 编解码（msgmap id→类型） | 13 个模块入口 + index 直接编解码，最底层 |
| `store.ts` | `core/store.ts` | world.json 持久化世界态 | 17 个模块入口 + index，全库最大共用面 |
| `items.ts` | `core/items.ts` | ItemData.txt 道具表解析 | bag_equip/fuben_room/gm + bagslot 共用，纯数据表 |
| `maps.ts` | `core/maps.ts` | MapConfig/MapTransferData 地图表 | 6 个模块入口 + copyscene/damijing 共用 |
| `monsters.ts` | `core/monsters.ts` | MonsterData.txt 怪物模板 | 3 个模块入口 + 6 个根文件共用 |
| `drops.ts` | `core/drops.ts` | 掉落表（drops.json 私有表） | 唯一消费者 index（掉落出口），6D 判为不清；本轮按『数据表底层』归 C |
| `equiprandom.ts` | `core/equiprandom.ts` | EquipRandomData.txt 随机属性池 | 唯一消费者 drops.ts（同为数据表底层） |
| `progress.ts` | `core/progress.ts` | 等级/经验成长曲线 | 5 个模块入口 + 3 个根文件共用 |
| `bagslot.ts` | `core/bagslot.ts` | 背包格子号分配 + S2C_10 增量帧口径 | 6 个模块入口共用，属背包底层 |
| `scene.ts` | `core/scene.ts` | 场景实体表 SceneInstance | core/deps + core/types + combat_scene + gm |
| `multiplayer.ts` | `core/multiplayer.ts` | 按 mapId 的场景实例在线表 + AOI | combat_scene/fuben_room/skill_talent 共用 |
| `playerview.ts` | `core/playerview.ts` | ViewPlayer(25) 拼装 | 12 个模块入口 + 16 个根文件，最广共用 |
| `frame.ts` | `core/frame.ts` | WS 分帧 parseC2S/buildS2C | 唯一消费者 index（接线层）；6D 因无 core/ 判不清，本轮归 C |
| `resproxy.ts` | `core/resproxy.ts` | 真机资源就地代理（HTTP+WS 同端口） | 唯一消费者 index（进程级接线） |
| `savefix.ts` | `core/savefix.ts` | world.json 存档自愈 auditWorld/repairWorld | 唯一消费者 index（启动/落盘钩子） |

### 20.6 D 类（1 个，留原位）

| 文件 | 留原位理由 |
|---|---|
| `teamfbactivity.ts` | server/src 零消费者（仅 tools/check-teamfbactivity.mjs + activity/index.ts 注释引用），可能是历史死代码；删除/归位需单独确认，本批不动 |

### 20.7 改名清单

- `shop.ts` → **`modules/shared/shop.ts`**：5 个模块入口共用（activity / fuben_room / gm / shop / shared）→ 按判据归 B，落 `shared/`，与 `modules/shop/` **不同目录**，**不需要改名**；
- `social.ts` → **`modules/social/logic.ts`**：单入口（social）→ A，落进 `modules/social/`，与目录同名 → 改名为 `logic.ts`（内容零变化，仅 import 路径变化）。

> 任务书预判的两个同名文件，实际只有 `social.ts` 需要改名：`shop.ts` 按消费者判据属 B，落 `modules/shared/` 天然不撞名。

### 20.8 `modules/shared/` 按主题拆子目录方案（**本批不执行**）

现状：`modules/shared/` 28 个文件，活动 / 装备 / 任务 / 充值 / 房间 / 坐骑混在一起；本批再进 24 个 → 52 个。方案是按**玩法主题**拆 13 个子目录（保留 `shared/` 作为桶，子目录内不设 `index.ts`，故 `check-modules-wiring` 口径不变）：

| 子目录 | 文件数 | 文件 |
|---|---|---|
| `shared/activity/` | 22 | `actfuben.ts` `activities.ts` `actplay.ts` `actpush.ts` `actpush7.ts` `aprilremain.ts` `battlefront.ts` `bfscene.ts` `hgact.ts` `miscact.ts` `returnactivity.ts` `springdaily.ts` `springfest.ts` `zhanqian.ts` `adlw.ts` `fate.ts` `hjx.ts` `mt.ts` `tantan.ts` `wyhd.ts` `zgzl.ts` `zhaohui.ts` |
| `shared/equip/` | 3 | `baoshi.ts` `equips.ts` `strengthen.ts` |
| `shared/task/` | 4 | `dailytask.ts` `hytask.ts` `tasks.ts` `plot.ts` |
| `shared/recharge/` | 5 | `careerfund.ts` `paymisc.ts` `recharge.ts` `fund.ts` `yuanjing.ts` |
| `shared/room/` | 2 | `rooms.ts` `roomsync.ts` |
| `shared/mount/` | 2 | `mounts.ts` `mountride.ts` |
| `shared/partner/` | 1 | `partnerslot.ts` |
| `shared/combat/` | 4 | `combatlog.ts` `combatstat.ts` `worldboss.ts` `worldview.ts` |
| `shared/fuben/` | 2 | `copyscene.ts` `fbfree.ts` |
| `shared/guild/` | 1 | `mota.ts` |
| `shared/social/` | 1 | `socialstate.ts` |
| `shared/shop/` | 1 | `shop.ts` |
| `shared/misc/` | 4 | `b4misc.ts` `fwdsp.ts` `gmisc.ts` `mainuihand.ts` |
| **合计** | **52** | 28 存量 + 24 本批新增 |

拆分顺序建议（下批执行）：`misc` → `activity` → `recharge` → `combat` → 余下；每组一个 commit，**消费者侧 import 前缀不变、只多一段 `<主题>/`**（`./modules/shared/x.ts` → `./modules/shared/<主题>/x.ts`、`../shared/x.ts` → `../shared/<主题>/x.ts`；写成 `../../shared/…` 会解析到不存在的 `server/src/shared/`），真正的 **+1 层只发生在被搬文件自身的出边**（`../../../data/config/` → `../../../../data/config/`、`../../core/x.ts` → `../../../core/x.ts`）；探针引用同步（`server/src/modules/shared/x.ts` → `…/shared/<主题>/x.ts`）。执行前复核见 §20.11。
### 20.9 执行记录（14 个 commit，r336）

| commit | 内容 | 规模 |
|---|---|---|
| `2f3ccd5` | 本盘点结论（§20.1–20.8） | docs |
| `3608b9b` | C1 基础设施 → `core/`：proto / store / items / maps / monsters / drops / equiprandom / progress / bagslot / scene | 10 |
| `0ccc66b` | C2 接线与视图 → `core/`：multiplayer / playerview / frame / resproxy / savefix | 5 |
| `b9e0260` | A1 activity：a4push / dashiguan / jiheyuanzheng / lunzhi / qqhall / redpoint / hunter / xunlianying | 8 |
| `9cc503c` | A2 shop：boxes / magicbox / platad / smbz / smshopinfo / treasure | 6 |
| `4e0c15e` | A3 bag_equip：bank / cang / cards / shenghen / shenqi | 5 |
| `b06c8f0` | A4 gm：attrstat / charstate / mainmanager / shengwang / xbtrain | 5 |
| `a716eeb` | A5 fuben_room：damijing / hjzc / huanjing / mzstat | 4 |
| `3582192` | A6 social：hof / lookup / rank / zhushou + `social.ts`→`logic.ts` | 5 |
| `c7a409c` | A7 skill_talent：sandclock / xingtu / zhanlu | 3 |
| `55bbeea` | A8 小域：boss / trappush → combat_scene，chenshan → blacksmith，xinshou → task，kaorou → misc | 5 |
| `785e15d` | B1 shared：adlw / fate / fund / hjx / shop / tantan / wyhd / yuanjing / zgzl / zhaohui | 10 |
| `dc762cb` | B2 shared：combatlog / combatstat / copyscene / fbfree / mota / socialstate / worldboss / worldview | 8 |
| `dca9f25` | B3 shared：b4misc / fwdsp / gmisc / mainuihand / mt / plot | 6 |

**逐字校验（自动化）**：每个 commit 跑 `verify.mjs`，按「解析后绝对路径不变」判据逐行对拍 `HEAD:<旧路径>` —— 改动行只允许 import/export specifier 与 URL/join 深度；所有被改写的路径字面量 `resolve()` 后与旧目标同一绝对路径且存在；`server/src` 全量 import 解析失败 **0**。

**路径深度改动**：root → `core/` 为 **+1 层**（`../data` → `../../data`），root → `modules/<域>/` 与 `modules/shared/` 为 **+2 层**；`proto.ts`/`savefix.ts` 的 `join(here,'..','..')` 段数按 `path.relative(repoRoot, fileDir)` 深度校验（core 下为 3 段），并用 `fileURLToPath` 实跑验证：`protoRoot` 存在、`savefix` root 指回仓库根。

**探针引用**：113 个 `tools/*.mjs` 共 170 行改动，全部是 `server/src/<旧路径>` → 新路径的字符串替换（含 `../server/src/…`、`T('server/src/…')`、`new URL('../server/src/…', import.meta.url)`、模板串内提示文案），**非路径改动 0 处**（归一化后多重集逐文件相等）。

### 20.10 门禁与批次关口

**每个 commit（14 个全跑）**：`STRIP_TYPES_OK 211/211`、`MODULE_WIRING_OK modules=14`、`COVERAGE_GATE_GREEN handlers=1065 sends=1201`、`REFACTOR_MAP_OK handlers=1065`、`PROTO_COMPAT_FULL_OK`、`NEGCODE_EMPTY pass=162 fail=0`、`npm run gate:static` 全绿（每 commit 日志 `/workspace/.tmp/b6e/gate-<组>.log`）。

**逐 commit 专项 unit 探针**（按被搬文件自动检出，全部 PASS，既有红未变差）：transferinfo 9/9、motapply 34/34、droploot 36/36、equipstat 14/14、killreward 21/21、savefix 47、equipcompare 8/8、coop_combat 14/14、a4 24/24、dashiguan 27/27、lunzhi 51/51、qqhall 14/14、redpoint 23/23、xunlianying 34/34、starstat 33/33、m1a 44/44、magicbox 107/107、b3b4 17/17、platad 69/69、smbz 78/78、r186 16/16、smshopinfo 15/15、treasure 14/14、shenghen 20/20、shenqi 26/26、shenqicore 31/31、mainmanager 17/17、shengwang 46/46、xbtrain 31/31、cs-unit 15/15、damijing 56/56、hjzc 88/88、actpush7 124/124、huanjing 27/27、hof 27/27、lookup 66/66、rank 76/76、tuoguanzhushou 57/57、xingtu-sandclock 75/75、zhanlu 57/57、chenshan 36/36、xinshou 69/69、kaorou 90/90、hjx 53/53、adlw 35/35、fate 95/95、wyhd 20/20、wyhd2 40/40、activities 67/67、gift3 40/40、yuanjing 49/49、zgzl 66/66、zhaohui 28/28、tantan 60/60、combatlog 65/65、strengthen 42/42、coop_room 14/14、copy-scene 46/46、partner 43/43、worldboss 127/127、a1 12/12、a3social 30/30、fbfree 21/21、sweep 23/23、mota-promote 18/18、mota 55/55、motaprehurt 34/34、tbcgate 39/39、fwdsp 110、batch189b 25/25、gmisc 78/78、mainuihand 31/31、mt-favor 78/78、mt 122/122、plot1395 35/35。

> **既有红（与基线一致，非本轮引入）**：`tools/check-b4misc.mjs --unit` 在 `5b7f0b7` 与本批 HEAD 上**同点同错**（`r1888.ledger` undefined，第 106 行 TypeError），已用 `5b7f0b7` worktree + 真实 `server/data` 复现确认；该探针不在 189 项验收计划内。

**批次关口（并行入口）**

- 全量验收：`LOG_DIR=/workspace/.tmp/b6e/acc bash tools/acceptance-parallel.sh` → **`SUMMARY pass=189 fail=0` + `ACCEPTANCE_ALL_GREEN`**，wall **313s**，4 分片 100/28/32/29 全绿。
- 四样本回放（并行）：`REPLAY_LOG_DIR=/workspace/.tmp/b6e/replay bash tools/run-official-replay-parallel.sh` → **`OFFICIAL_REPLAY_ALL_GREEN pass=4 fail=0`**，wall **112s**。
- 回放串行仲裁：`REPLAY_LOG_DIR=/workspace/.tmp/b6e/replay-serial bash tools/run-official-replay-all.sh` → **4/4 GREEN**（75+76+86+110s）。
- **WARN 对拍**：`s1` / `1948` / `1902` 与 `/workspace/.tmp/b6a/replay` **逐行一致**；`relogin` 多出 5 个「official-s2c missing in ours」边缘号（`18` AroundItem / `19` PositionResp / `22` ReliveResp / `423` Accepttask / `572` Int2StrMsg，官服各 1.4k~10k 帧，我方常态只有 1~3 帧）。
  归因为**回放抖动，非回归**：① 同批代码单跑 relogin（`replay-relogin2`）这 5 号齐全（3/1/1/1/2）；② 基线 `5b7f0b7` 在独立 worktree 单跑两次，**第二次同样全 0**（`replay-base` 3/1/1/1/1、`base-relogin-2` 0/0/0/0/0）。即该 WARN 行在基线自身就不稳定，`fail=0` 不变。

### 20.11 Batch 6G 执行前复核（r337，§20.8 方案的独立消费者普查）

**复核方式**：6E 收尾后代码零变化，仍按任务书要求重核归属——由一个只读子代理独立重做「52 文件 × 全仓引用」普查（`git archive bfa638d` 快照，扫描 `server/src/**/*.ts` + `tools/*.mjs|*.sh`），主线程另跑脚本比对磁盘清单（52/52，无遗漏、无多余）。

**归属结论**：45/52 无争议；7 条可争议（「按消费者归属」与「按玩法主题」两种口径的差异，非错误）：`worldview.ts`（消费者是 `core/multiplayer`+auth+bag_equip，偏 misc/core）、`battlefront.ts`/`bfscene.ts`（唯一模块消费者 combat_scene，零 activity 消费者，偏 combat）、`paymisc.ts`（41/775/821/822/825 与充值无关，偏 misc）、`actfuben.ts`（活动副本实质是副本刷怪，偏 fuben）、`socialstate.ts`（15 号覆盖社交/公会/成长/Boss，social 只占 1/3，偏 misc）、`springdaily.ts`（424 面板依赖 dailytask，偏 task）。

**决定：保持 §20.8 表不变**。理由：① 6E 后代码零变化，方案已是消费者普查产物，两种口径都成立；② 13 个主题目录在 S1–S4 已落地并全绿，按审计建议再改要二次搬迁 + 二次改行，违背「一次只做一件事」并放大风险；③ 主题纯度是启发式而非正确性判据——决定正确性的是路径改写（见下）。7 条可争议项记此备查，后续若重划单独开一批。

**4 个单文件主题**（`shared/guild/mota.ts`、`shared/social/socialstate.ts`、`shared/shop/shop.ts`、`shared/partner/partnerslot.ts`）**保留独立子目录、不合并**：与既有 `modules/<同名>/` 是不同目录（`shared/shop/` ≠ `modules/shop/`），并进 `misc/` 只会把「按主题可预测」变成「按杂项可预测」，收益为负，且更易与 `modules/social/` 等被 grep 混淆。

**§20.8 深度表述勘误（已就地修正）**：原文「import 深度 +1 层（`../shared/x.ts` → `../../shared/<主题>/x.ts`）」是错的——**消费者侧前缀不变，只多一段 `<主题>/`**（`../shared/x.ts` → `../shared/<主题>/x.ts`），写成 `../../shared/` 会解析到不存在的 `server/src/shared/`；**+1 层只发生在被搬文件自身的出边**。

**改写规模（普查实测，供后续批次复用）**：

- 锚点 `new URL('../../../data/config/…', import.meta.url)`：**43 文件 / 48 行** → `../../../../data/config/`（漏改=静态门禁全绿、运行时 ENOENT，同 r331 事故）；无锚点的 9 个：actplay / careerfund / combatstat / dailytask / mountride / partnerslot / rooms / roomsync / tantan。
- 自身出边 `../../core/*.ts`：**41 处 / 26 文件** → `../../../core/*`；`../<域>/*.ts`：**8 处** → `../../<域>/*`。
- 主题切分切断的同目录 `./x.ts`：**14 条**（b4misc→shop、battlefront/bfscene/worldboss/partnerslot→rooms、combatstat→equips/strengthen、mainuihand→mota/worldboss、mt→yuanjing、recharge→gmisc/b4misc、springdaily→dailytask、worldview→equips），必须同步改成 `../<主题>/x.ts`；另 15 条同主题 `./` 保持。
- 按源码路径读文件的探针 5 处（`check-actpush:213`、`check-combatlog:184`、`check-sweep:63`、`check-gift3:142`、`check-spring-donate:21`）+ `roadmap.mjs` 路径文案，随对应 commit 同步，属路径改动、非逻辑改动。

**新增踩坑**：`tools/check-forge-unit.mjs` 无 `--unit` 模式、默认即连 `127.0.0.1:9353`（ECONNREFUSED），逐 commit 门禁跳过、由批次关口覆盖；`check-gift2133-unit`/`check-recharge-unit`/`check-hgact`/`check-zqt`/`check-spring-donate`/`check-worldview` 属「默认即 unit，`--unit` 无效」，裸跑判定。

**顺序副作用（已知并接受）**：跨主题边在依赖方先搬时会先写成 `../<平铺文件>.ts`，等目标主题再搬时二次改为 `../<主题>/x.ts`（如 `misc/b4misc.ts` 的 `../shop.ts` → `../shop/shop.ts`）。每步自洽且逐字校验覆盖，属可接受的重复改行。

### 20.12 Batch 6G 执行记录（r337，11 个 commit：10 个搬迁 + 1 个 docs）

| commit | 内容 | 文件 |
|---|---|---|
| `edffad5` | S1 `shared/misc/`：b4misc / fwdsp / gmisc / mainuihand | 4 |
| `9932d72` | S2 `shared/activity/`：actfuben / activities / actplay / actpush / actpush7 / aprilremain / battlefront / bfscene / hgact / miscact / returnactivity / springdaily / springfest / zhanqian / adlw / fate / hjx / mt / tantan / wyhd / zgzl / zhaohui | 22 |
| `e4332bf` | S3 `shared/recharge/`：careerfund / paymisc / recharge / fund / yuanjing | 5 |
| `c96f0cf` | S4 `shared/combat/`：combatlog / combatstat / worldboss / worldview | 4 |
| `c0b5b84` | docs：§20.11 执行前复核 + §20.8 深度表述勘误 | 0 |
| `9886fb0` | S5 `shared/equip/`：baoshi / equips / strengthen | 3 |
| `7eedf44` | S6 `shared/task/`：dailytask / hytask / tasks / plot | 4 |
| `478790a` | S7 `shared/room/`：rooms / roomsync | 2 |
| `08acd09` | S8 `shared/mount/`：mounts / mountride | 2 |
| `746a874` | S9 `shared/fuben/`：copyscene / fbfree | 2 |
| `e21c360` | S10 单文件主题：`shared/guild/mota`、`shared/social/socialstate`、`shared/shop/shop`、`shared/partner/partnerslot` | 4 |

**结果**：`server/src/modules/shared/` 平铺 `.ts` **52 → 0**，13 个主题子目录合计 52 个文件（activity 22 / recharge 5 / combat 4 / task 4 / misc 4 / equip 3 / room 2 / mount 2 / fuben 2 / guild 1 / social 1 / shop 1 / partner 1）；子目录内无 `index.ts`，`check-modules-wiring` 口径不变（modules=14）。

**每 commit 门禁（10 个全跑）**：`STRIP_TYPES_OK 211/211`、`MODULE_WIRING_OK modules=14`、`COVERAGE_GATE_GREEN handlers=1065 sends=1201`、`REFACTOR_MAP_OK handlers=1065`、`PROTO_COMPAT_FULL_OK blocked_signals=0`、`NEGCODE_EMPTY pass=162 fail=0`、`npm run gate:static` 全绿（日志 `/workspace/.tmp/b6g/gate-<组>.log`）；逐字校验 `verify.mjs` 每 commit `VERBATIM_OK`（`UNRESOLVED 0`）。

**逐 commit 专项 unit 探针**（按被搬文件自动检出，全 PASS，既有红未变差）：actfuben 17/17、activities 67/67、actpush7 124/124、adlw 35/35、april-remain 31/31、b3b4 17/17、battlefront 114/114、bfscene 60/60、fate 95/95、gift3 40/40、guildbossharm 61/61、hjx 53/53、mainmanager 17/17、miscact 70/70、mt-favor 78/78、mt 122/122、redpoint 23/23、returnactivity 31/31、springreal 37/37、tantan 60/60、tbcgate 39/39、wyhd 20/20、wyhd2 40/40、zgzl 66/66、zhanqian 97/97、zhaohui 28/28、careerleichong 24/24、paymisc 40/40、yuanjing 49/49、gift2133 65、recharge-unit 109、a1 12/12、combatlog 65/65、equipstat 14/14、partner 43/43、strengthen 42/42、worldboss 127/127、worldview 11/11、forge 40/40、baoshi 84、forge-unit 40/40、coop-room 14/14、copy-scene 46/46、damijing 56/56、fbfree 21/21、huanjing 27/27、sweep 23/23、guild-long 53/53、likedao 12/12、muzhuang 19/19、room-sync 8/8、team-fuben 36/36、mountride 36/36、a3social 30/30、mota 55/55、mota-promote 18/18、motapply 34/34、motaprehurt 34/34、mota-notice 29/29、partnerslot 23/23、socialstate 15/15、hytask 72、taskconditions 2787/2787、guilddonate 34/34、plot1395 35/35、gmisc 78/78、mainuihand 31/31、batch189b 25/25、fwdsp 110、b3b4。

> **既有红（与基线同点同错，非本轮引入）**：`check-b4misc`（第 106 行 `r1888.ledger` TypeError）、`check-actpush 116/120`、`check-springdaily 22/34`、`check-returnactivity2 24/25`——四条在 `bfa638d` 基线上先跑一遍存档（`/workspace/.tmp/b6g/base/`）后逐条比对，结论一致。

**批次关口（并行入口）**

- 全量验收：`LOG_DIR=/workspace/.tmp/b6g/acc bash tools/acceptance-parallel.sh` → **`SUMMARY pass=189 fail=0` + `ACCEPTANCE_ALL_GREEN`**，wall **315s**（分片 100/28/32/29）。
- 四样本回放（并行）：`REPLAY_LOG_DIR=/workspace/.tmp/b6g/replay bash tools/run-official-replay-parallel.sh` → **`OFFICIAL_REPLAY_ALL_GREEN pass=4 fail=0`**，wall **112s**。
- **WARN 对拍**：`s1` / `1948` / `1902` / `relogin` 四份的 `official-s2c missing in ours` 行与 `/workspace/.tmp/b6a/replay` **逐行完全一致**（`relogin` 本轮未出现 6E 那 5 个边缘号抖动，无需重跑仲裁）。

**独立核查（子代理，只读）**：S1/S2、S3/S4/S6、S7–S10 三批分别由独立子代理自写脚本复核——文件行数一致、遮蔽字面量后逐行相同、非路径改动 0、路径目标漂移 0、全量 import 解析失败 0、`import.meta.url` 深度实跑全部落 `server/data/config`。

**一处过程事故（已修，未 push）**：S5 首次提交时，equip 三个文件的 `git mv` 被误并入夹在中间的 docs commit（`3080ab7`），导致该 commit 树有 33 处 import 断裂、S5 自身 0 rename——由子代理独立核查发现。因尚未 push，按「不改写已发布历史」原则在本地重建提交链（`commit-tree` 逐条复用原 tree/消息/时间，仅把 3 个 rename 归回 S5、docs commit 改为纯 docs），最终树哈希 `633fd59e` 与重建前**完全一致**，故各 commit 的门禁与探针结论全部沿用有效；新哈希见上表。

**未动**：`server/src/index.ts` 只改 import 行（4 组 `./modules/shared/x.ts` → `…/misc/x.ts` 等），无结构/逻辑改动；`teamfbactivity.ts`、冻结边界、`backups/` 零改动。
## 21. Batch 7A 执行记录（P4 第一片：tools/ 测试体系盘点 + node:test 起步 + 回放可播种，r338）

**范围**：`tools/` 根目录 **394** 个脚本（`.mjs` 340 / `.sh` 39 / `.py` 15）。子目录 7 个共 42 个文件不计入（`lib/` 是共享库，`bin/` `deliver/` `release/` `realdevice/` `legacy/` 是工具簇）。本片**只读盘点**，不改任何脚本；随后才做 node:test 起步与回放播种。三个 commit 依次落：21.1–21.5 盘点 → 21.6 node:test 起步 + 21.7 S 类方案 → 21.8 回放可播种。

### 21.1 判据

| 类 | 定义 | 判定信号 |
|---|---|---|
| **U** 纯单元 | 不起服、不连网，`--unit` 或直接 `import` 服务端导出函数做断言 | `process.argv.includes('--unit')` / `import('../server/src/…')` 且无 socket |
| **S** 源码文本守卫 | 读 `server/src/**.ts` **文本**做正则/字符串断言 | `readServerSource()` / `readHandlerTables()` / `readFileSync(*.ts)` / 路径常量指向 `.ts` |
| **E** 端到端探针 | 要起服/连服（189 验收成员的主体） | `new WebSocket(` / `bash tools/run-*-e2e.sh` / 脚本内 spawn 服务 |
| **R** 回放/对拍 | 官服帧序列回放、parity、分段、样本抽取 | 文件名含 replay/parity/segment/official 或读 `frames.jsonl` |
| **T** 发版/生成/一次性 | 构建、热更、交付、seed 夹具、抽表/同步表、一次性调试 | 文件名前缀 build-/deliver-/hotpatch-/gen-/seed-/sync-/extract- |
| **X** 疑似废弃 | 仓库内零引用，且被后续批次取代或纯一次性调试 | `git grep -F <basename>` 在自身之外 0 命中 |

**判定顺序**：R → 验收调用形态（`--unit` → U；`bash run-*-e2e.sh` → E）→ E → S → U → T → X。**混合型按 acceptance 的实际调用形态归类**（例：`check-combatlog.mjs` 同时有 unit 半截与 e2e 半截，189 里 `combatlog_unit` 记 U、`combatlog_e2e` 记 E）。

**数据来源**：静态扫描全部 394 个脚本（import 解析、`new WebSocket(`、`readServerSource/readHandlerTables`、`readFileSync(*.ts)`）+ 解析 `tools/acceptance.sh` 的 189 条 `run` 行 + 对争议项逐个读源码复核（`check-strengthen`/`check-fubenflow`/`check-tuoguanex`/`check-refactor-map` 等 7 个）。

### 21.2 汇总

| 类 | 个数 | 说明 |
|---|---|---|
| U 纯单元 | **105** | 189 里有 81 项；其中只有 **19** 个能在「无 `server/data`」的干净树里跑通（实测），其余 import 即读配置表 |
| S 源码文本守卫 | **11** | 189 里有 6 项（`coverage_gate` 是结构扫描，另 5 个是字面量断言）|
| E 端到端探针 | **195** | 189 里有 90 项；全量串行一次 ~30 分钟的主因 |
| R 回放/对拍 | **22** | 189 里有 5 项（4 个样本 + parity + segment）|
| T 发版/生成/一次性 | **45** | 构建/热更/交付/seed 夹具/抽表，不进测试体系 |
| X 疑似废弃 | **16** | 11 个早期批次 e2e 探针（b3b4/b6/c1/c2/c3/batch189b/b1push/adlw/motaprehurt/redpoint/hytask-）+ 5 个一次性调试（pb*/gh-issues/roadmap）|
| **合计** | **394** | — |

**另一个更关键的计数**：**含「源码文本断言」的脚本共 31 个**（跨 U/S/E）。搬家易碎面 = 这 31 个，而不是 S 类的 11 个 —— 另外 20 个是 U/E 探针里夹带的源码守卫（`check-killreward` / `check-combatlog` / `check-quickbar` / `check-wallet-attrs` / `check-m4-tail-adapter` 等），它们平时跑 unit 绿，一改被守卫那行字面量就红。

### 21.3 各类明细

#### S 类（11，全表）

```
check-actpush.mjs
check-cross42-guard.mjs
check-gift2133-unit.mjs
check-modules-wiring.mjs
check-negcode-empty.mjs
check-proto-compat-full.mjs
check-recharge-unit.mjs
check-springfest.mjs
check-strip-types.mjs
coverage-hot.mjs
coverage.mjs```

`coverage.mjs` / `coverage-hot.mjs` 是覆盖度扫描（结构不变量，应长期保留）；其余 9 个按字面量/正则断言，是 6D 的 `check-actpush` L02 同类。

#### R 类（22，全表）

```
acceptance.sh
analyze-official.mjs
check-daily-task.mjs
check-official-parity.mjs
check-official-replay.mjs
check-official-segment.mjs
check-s4-task.mjs
check-teamfuben721.mjs
compare-official.mjs
compare-traffic.mjs
extract-official-spawns.mjs
extract-skill-coef.mjs
gen-official-rules.mjs
official-kill-stats.mjs
official-replay-profile.mjs
proto-diff.mjs
rec-decode.mjs
replay-official.mjs
run-official-replay-all.sh
run-official-replay-e2e.sh
run-official-replay-parallel.sh
segment-official.mjs```

#### T 类（45，全表）

```
acceptance-parallel.sh
acceptance-shard.sh
audit-evidence.py
backlog.mjs
build-hotpatch.py
build.sh
check-refactor-map.mjs
deliver.sh
deploy-m4-prepare.py
deploy-m4.sh
extract-cache-tables.py
extract_modules.py
extract_msgmap.py
gen-points.mjs
gen_proto.mjs
gen_spawns.mjs
hotpatch-preflight.sh
hotpatch-verify-dryrun.sh
hotpatch-verify.sh
into-game.sh
parallel-acceptance.mjs
pb.mjs
play.sh
rebuild-hotpatch.py
rec-patch.py
regress-topup.mjs
regress.sh
repack.py
restart-server.sh
scan-s2c-consumers.py
seed-acceptance-e2e.mjs
seed-daily-task.mjs
seed-magicbox1304-e2e.mjs
seed-multiplayer.py
seed-recharge-e2e.mjs
seed-s3-items.mjs
seed-s4-task.mjs
seed-spring-donate-e2e.mjs
seed-springreal-e2e.mjs
seed-tantan-const.mjs
sync-fuben-tables.py
sync-huanhua-tables.py
sync-waiguan-tables.py
systemjs-lite.mjs
verify_proto.mjs```

#### X 类（16，全表 + 理由）

```
check-adlw-e2e.mjs
check-b1push-e2e.mjs
check-b3b4.mjs
check-b6.mjs
check-batch189b.mjs
check-c1.mjs
check-c2.mjs
check-c3.mjs
check-hytask-e2e.mjs
check-motaprehurt-e2e.mjs
check-redpoint-e2e.mjs
gh-issues.mjs
pb-debug.mjs
pb-debug2.mjs
pb-probe.mjs
roadmap.mjs```

- 早期批次一次性 e2e（已被后续批次探针取代）：`check-b3b4` `check-b6` `check-batch189b` `check-c1` `check-c2` `check-c3` `check-b1push-e2e` `check-adlw-e2e` `check-motaprehurt-e2e` `check-redpoint-e2e` `check-hytask-e2e`（11 个，全部零引用、无 acceptance 成员）；

- 一次性调试/私有脚本：`pb-debug` `pb-debug2` `pb-probe` `gh-issues` `roadmap`（5 个，零引用）。

- **本批不删**：删除属破坏性操作，需单独确认；仅登记为 X，P4 后续片再决定去留。

#### U 类（105）与 E 类（195）代表

U 代表：`check-killreward.mjs --unit`（纯函数+表+静态接线三判据）、`check-droploot.mjs`、`check-equipstat.mjs`、`check-combatlog.mjs`、`check-tuoguan407.mjs`、`check-mota-notice.mjs`、`check-quickbar.mjs`、`check-baoshi.mjs`、`check-team-fuben.mjs`、`check-coop-drop.mjs`、`check-tuoguanstate.mjs`、`check-proto-compat.mjs`。

E 代表：`check-bank.mjs`、`check-guild-sync.mjs`、`check-scene-instance.mjs`、`check-chat-routing.mjs`、`check-player-menu.mjs`、`probe-friend.mjs`、`check-hot-client.mjs`、`check-relay-chain.mjs`、`check-empty-payload.mjs`、`check-m4-tail-adapter.mjs`、`run-*-e2e.sh` 38 个。

> 完整 394 行清单不入库：判据可复算（静态扫描 + `acceptance.sh` 调用形态），本节的 S/R/T/X 已是全表，U/E 只差枚举。

### 21.4 189 验收项分类（逐项）

| 类 | 个数 | 项 |
|---|---|---|
| S | 6 | coverage_gate(check-coverage-hot)、proto_compat_full(check-proto-compat-full)、negcode_empty(check-negcode-empty)、recharge_unit(check-recharge-unit)、gift2133_unit(check-gift2133-unit)、cross42_guard(check-cross42-guard) |
| R | 5 | teamfuben721(check-teamfuben721)、official_parity(check-official-parity)、official_replay(run-official-replay-e2e.sh)、official_replay_1902(run-official-replay-e2e.sh)、official_segment(check-official-segment) |
| T | 7 | configfit(fit-config.py)、delivery(check-delivery)、proto_compat(check-proto-compat)、arena_evidence(check-arena-pvp-evidence)、chat_evidence(check-chat-integrated-evidence)、guild_evidence(check-guild-evidence)、versioninfo_ev(check-versioninfo-evidence) |
| U | 81 | killreward_unit(check-killreward)、droploot_unit(check-droploot)、equipstat_unit(check-equipstat)、task_conditions(check-task-conditions)、tuoguanstate_unit(check-tuoguanstate)、tuoguan407_unit(check-tuoguan407)、qshuanhua_unit(check-qshuanhua)、hjx_unit(check-hjx)、mainmanager_unit(check-mainmanager)、waiguan_unit(check-waiguan)、combatlog_unit(check-combatlog)、coop_combat_unit(check-coop-combat)、coop_drop_unit(check-coop-drop)、coop_room_unit(check-coop-room)、coop_fuben_unit(check-coop-fuben)、team_fuben_unit(check-team-fuben)、guild_war_unit(check-guild-war)、mota_unit(check-mota)、fuben_room_unit(check-fuben-room)、copy_scene_unit(check-copy-scene)、guild_long_unit(check-guild-long)、activities_unit(check-activities)、herojiyuan_unit(check-herojiyuan)、fate_unit(check-fate)、tuanben_unit(check-tuanben)、tbc_unit(check-tbc)、smbz_unit(check-smbz)、magicbox_unit(check-magicbox)、magicbox1304_unit(check-magicbox-1304-unit)、mt_unit(check-mt)、mt_favor_unit(check-mt-favor)、labourday_unit(check-labourday)、xinshou_unit(check-xinshou)、halfyear_unit(check-halfyear)、guild_mine_unit(check-guildmine)、guildboss_unit(check-guildboss)、actfuben_unit(check-actfuben)、tbcgate_unit(check-tbcgate)、plot1395_unit(check-plot1395)、tbcrelive_unit(check-tbcrelive)、tantan_unit(check-tantan)、yuanjing_unit(check-yuanjing)、gift3_unit(check-gift3)、fuwen_unit(check-fuwen)、kaorou_unit(check-kaorou)、rank_unit(check-rank)、worldboss_unit(check-worldboss)、battlefront_unit(check-battlefront)、bfscene_unit(check-bfscene)、hjzc_unit(check-hjzc)、partner_unit(check-partner)、adlw_unit(check-adlw)、fbfree_unit(check-fbfree)、shengwang_unit(check-shengwang)、zgzl_unit(check-zgzl)、zhanqian_unit(check-zhanqian)、zqt_unit(check-zqt)、mota_notice_unit(check-mota-notice)、mota_promote_unit(check-mota-promote)、mota_prehurt_unit(check-motaprehurt)、fubenstat_unit(check-fubenstat)、redpoint_unit(check-redpoint)、aprilfools_unit(check-aprilfools)、m1a_unit(check-m1a)、gmisc_unit(check-gmisc)、hytask_unit(check-hytask)、hgact_unit(check-hgact)、baoshi_unit(check-baoshi)、careerleichong_unit(check-careerleichong)、equiprandom_unit(check-equiprandom)、hecheng_unit(check-hecheng)、zidongjinshi_unit(check-zidongjinshi-unit)、timegift_unit(check-timegift)、savefix_unit(check-savefix)、kick36_unit(check-kick36-unit)、springreal_unit(check-springreal)、sweep_unit(check-sweep)、quickbar_unit(check-quickbar)、guilddonate_unit(check-guilddonate)、rd_worldjudge(realdevice/rd-worldjudge)、rd_pinpos(realdevice/rd-pinpos) |
| E | 90 | teamfuben_unlock(run-teamfuben-unlock-e2e.sh)、forge_unit(run-forge-unit-e2e.sh)、talent(run-talent-e2e.sh)、equipstat_e2e(run-equipstat-e2e.sh)、tuoguan404_e2e(run-tuoguan404-e2e.sh)、killreward_e2e(run-killreward-e2e.sh)、droploot_e2e(run-droploot-e2e.sh)、tuoguanpersist(check-tuoguanpersist)、arena_pvp(check-arena-pvp)、arena_rank(check-arena-rank)、combatlog_e2e(check-combatlog)、s2c_addevent(probe-s2c-addevent)、friend(probe-friend)、friend_apply(check-friend-apply)、empty_payload(check-empty-payload)、activities(check-activities)、herojiyuan(check-herojiyuan)、fate(check-fate)、tuanben(check-tuanben)、tbc(check-tbc)、smbz(check-smbz)、magicbox(check-magicbox)、mt(check-mt)、mt_favor(check-mt-favor)、labourday(check-labourday)、xinshou(check-xinshou)、halfyear(check-halfyear)、guild_mine(check-guildmine)、fuwen(check-fuwen)、kaorou(check-kaorou)、rank(check-rank)、worldboss(check-worldboss)、careerleichong(check-careerleichong)、battlefront(check-battlefront)、bfscene(check-bfscene)、hjzc(check-hjzc)、partner(check-partner)、auction_sync(check-auction-sync)、bank(check-bank)、chat_integrated(check-chat-integrated)、chat_routing(check-chat-routing)、copy_scene(check-copy-scene)、fuben_room(check-fuben-room)、guild_long(check-guild-long)、guild_sync(check-guild-sync)、guild_war(check-guild-war)、guild_boss(check-guildboss)、act_fuben(check-actfuben)、tbcgate(check-tbcgate)、plot1395(check-plot1395)、tbcrelive(check-tbcrelive)、tantan(check-tantan)、yuanjing(check-yuanjing)、gift3(check-gift3)、mota(check-mota)、player_menu(check-player-menu)、room_sync(check-room-sync)、team_fuben(check-team-fuben)、scene_instance(check-scene-instance)、coop_combat(check-coop-combat)、coop_drop(check-coop-drop)、coop_room(check-coop-room)、coop_fuben(check-coop-fuben)、m4_tail(check-m4-tail-adapter)、talent_echo(check-talent-echo)、herojiyuan_e2e(run-herojiyuan-e2e.sh)、slot_sync_unit(check-slot-sync)、slot_sync_e2e(run-slot-sync-e2e.sh)、equip_slot_e2e(run-equip-slot-e2e.sh)、recharge_e2e(run-recharge-e2e.sh)、gift2133_e2e(run-gift2133-e2e.sh)、magicbox1304_e2e(run-magicbox1304-e2e.sh)、wallet_attrs(check-wallet-attrs)、chathist_unit(check-chathist)、chathist_e2e(run-chathist-e2e.sh)、spring_donate_unit(check-spring-donate)、spring_donate_e2e(run-spring-donate-e2e.sh)、springreal_e2e(run-springreal-e2e.sh)、sweep_e2e(run-sweep-e2e.sh)、quickbar_e2e(run-quickbar-e2e.sh)、rd_items_e2e(run-rd-items-e2e.sh)、s3_items_e2e(run-s3-items-e2e.sh)、s4_task_e2e(run-s4-task-e2e.sh)、daily_task_e2e(run-daily-task-e2e.sh)、rd_revcheck(realdevice/rd-revcheck.sh)、rd_tagtest(realdevice/rd-tagtest.sh)、hot_client(check-hot-client)、hot_table(check-hot-table)、hot_login_extend(check-hot-login-extend)、relay_chain(check-relay-chain) |

（U 81 + S 6 + R 5 + T 7 + E 90 = 189）

### 21.5 盘点结论

1. **S 类是搬家高危面**：189 里有 6 项，全量 394 里有 11 个主职 S + 20 个夹带源码守卫。6D 的 `check-actpush` L02 就属这类；本片给其中 3 个最易碎者写了改造方案（21.7），不实施。

2. **E 类是时间大头**：90 项要起服，串行全量 ~30 分钟；6P 的并行分片已按 4 片切好，本片不动。

3. **U 类并不都能进 CI**：105 个 U 里只有 19 个在无 `server/data` 的干净树里跑通 —— 其余 import 时就 `ENOENT` 读配置表。CI 只能收这 19 个的子集（21.6）。

4. **命名误导 3 项**：`slot_sync_unit` / `chathist_unit` / `spring_donate_unit` 在 `acceptance.sh` 里是**裸调用**（不带 `--unit`），实际跑的是 e2e 半截。建议 P4 下一片把名字改对（改名会动 `plan-parallel-acceptance.json`，需同步）。→ **Batch 7B 已改**：`slot_sync_offline` / `chathist_probe` / `spring_donate_probe`（见 §21.11）。

5. **X 类 16 个**零引用：先登记不删（删除需单独审批）。
### 21.6 node:test 起步（r338 S2）

**入口**：`package.json` 加 `"test": "node --test \"test/**/*.test.mjs\""` —— 用 Node 24 内置 `node:test`，**不引第三方框架**（`dependencies` 仍只有 protobufjs + ws）。

**外壳**：`test/unit/_harness.mjs` 提供 `reportUnit(checks,label)` / `reportNames(fails,label)`，把原探针自建 `ck/eq` 收集的断言行**逐条注册成 node:test 用例**（`[name, ok]` / `[name, ok, extra]` / `{tag,name,ok}` 三种行格式都支持）。断言逻辑逐字不动，只换外壳。

**已迁移 11 个（312 条断言 → 312 个用例）**：

| 原探针（保留不删） | 新测试 | 用例数 |
|---|---|---|
| `tools/check-combatlog.mjs` | `test/unit/combatlog.test.mjs` | 65 |
| `tools/check-lookup.mjs` | `test/unit/lookup.test.mjs` | 66 |
| `tools/check-team-fuben.mjs` | `test/unit/team-fuben.test.mjs` | 36 |
| `tools/check-motaprehurt.mjs` | `test/unit/motaprehurt.test.mjs` | 34 |
| `tools/check-mota-notice.mjs` | `test/unit/mota-notice.test.mjs` | 29 |
| `tools/check-social.mjs` | `test/unit/social.test.mjs` | 20 |
| `tools/check-mota-promote.mjs` | `test/unit/mota-promote.test.mjs` | 18 |
| `tools/check-tuoguan407.mjs` | `test/unit/tuoguan407.test.mjs` | 14 |
| `tools/check-coop-combat.mjs` | `test/unit/coop-combat.test.mjs` | 14 |
| `tools/check-quickbar.mjs` | `test/unit/quickbar.test.mjs` | 12 |
| `tools/check-coop-drop.mjs` | `test/unit/coop-drop.test.mjs` | 4 |

迁移口径：①只改 import 路径（`../server/src` → `../../server/src`、`./lib` → `../../tools/lib`、`../proto` → `../../proto`）；②去掉 e2e 半截与 `process.exit`，尾部改 `reportUnit(...)`；③每条断言原文命中（脚本核对 0 差异）。

**为什么只有 11 个**：105 个 U 类里，只有 **19 个**能在「无 `server/data`」的干净树里跑通（实测：其余 import 即 `ENOENT` 读配置表）。这 19 个中：11 个进 `test/unit/`；4 个（`check-strip-types` / `check-modules-wiring` / `check-proto-compat` / `check-proto-compat-full`）**已在 `gate:static`**，重复收无收益；2 个是 S 类（`check-negcode-empty` / `check-cross42-guard`）进 21.7 方案；`check-delivery` 属发版交付（T）；`check-kick36-unit` 留作下一片补迁。

**CI**：`.github/workflows/ci.yml` 在 static gates 后加一步 `npm test`（不需要游戏数据；实测无 `server/data` 的干净树 312/312 全绿）。

### 21.7 S 类最易碎 3 个：改行为测试的方案（只写方案，未实施）

判据：①断言对源码字面量/行文/文件位置的依赖度；②最近搬迁轮次的实际打红史；③行为是否可离线驱动。三个当前都全绿 —— 它们不是坏探针，是**会因无关改动变红**的探针。

| 探针 | 行数 | 文本类断言 | 脆点 | 行为可离线驱动 | 成本 |
|---|---|---|---|---|---|
| `check-negcode-empty.mjs` | 90 | 162/162（100%） | 逐字 `ctx.send(...)` 全文，连局部变量名 `p`/`body`/`items` 都在断言里 | 是（实测 51 个号里 44 个空状态即产出 `{code:-1,body:null}`）| 高（~180 行 + 7 个夹具）|
| `check-recharge-unit.mjs` §9 | §9 21 行 | 18/109 | 调用形态、`rcWalletCommit` 计数 == 6（实现快照）、四键镜像的单行格式 | 接线层是；函数体需 1 处下沉 | 中（~140 行）|
| `check-cross42-guard.mjs` | 57 | 10/10（100%） | 断 `docs/status.md` 的 prose；顺序断言靠 `indexOf`，改名后 `iLeave<0` **恒真（静默失效）** | 是（`mpSetEmit` 已存在，零新接缝）| 低（~40 行）|

**共同改法**：不再读源码文本，改成「注册模块 → 从路由表取 handler → 假 deps/假 ctx 驱动 → 断言帧」：
1. `check-negcode-empty`：用 `registerXxx(deps)`（如 `modules/bag_equip/index.ts:1528`）+ `core/router.ts:48 resolveHandler`，Proxy 假 deps + 空状态 ctx，断言 ①该 id 负码帧 `body === null`；②**全局不变量**「任何 `code<0` 帧都不得带 body」（比逐点字面量强）；③成功路径仍发 `code=0`。保留 51 个号的**号集合**与全部**负向** `!includes` 断言（负向不脆）。
2. `check-recharge-unit` §9：`registerShop`（`modules/shop/index.ts:1318`）+ 记录器版 deps，逐流程断言 477→478、1611→1612、476→2131/2138，并把「计数 6」换成「每条流水线各落一次钱包」。函数体（`rcWalletCommit`/`rcPushRechargeOk`）需 1 处下沉到 `core/wallet.ts`（纯函数逐字搬，属零行为变更）。
3. `check-cross42-guard`：42/43 的「不得注册」改成注册表级 `!scanHandlerIds().has(42)`；`emit(q,36,{it:2})` 与顺序断言改成 `mpSetEmit` 记录器 + 两个假 peer，断言 36 出现在所有 21 之前；**删掉** `docs/status.md` 的 prose 断言（文档职责不归探针）。

**不建议动的**：`check-modules-wiring` / `check-proto-compat-full` / `coverage-hot` 是结构不变量（规模、注册表、覆盖棘轮），行为化收益为负，继续做静态守卫。

### 21.8 回放可播种（r338 S3，6F 建议①）

**问题**：relogin 的 5 个缺号（18/19/22/423/572）是**同一次击杀的下游级联**；唯一那一刀 `mdice` 落在 `[0, 0.065)`（闪避 0.02 + 招架 0.1×0.45）就打不死怪 ⇒ 5 号整串缺（6F REPORT §3，理论 6.5%/次）。

**server/src 改动（全部在此，逐行）** —— `server/src/modules/combat_scene/index.ts`：

| # | 位置 | 改动 |
|---|---|---|
| 1 | `:146-160`（新增 16 行，插在 `register()` 注入变量之前）| `const RNG_SEED = process.env.REPLAY_RNG_SEED ?? '';` + `let rngState` + `function rng()`（mulberry32）。**未设置时 `rng()` 第一行就 `return Math.random()`**，调用点与调用次数不变 |
| 2 | `:1382` | `const mdice = Math.random();` → `const mdice = rng();` |
| 3 | `:1387` | `const crit = attackResult === 1 && Math.random() < CRIT_RATE;` → `const crit = attackResult === 1 && rng() < CRIT_RATE;` |

其余 `server/src` 一行未动。**未设置 `REPLAY_RNG_SEED` 时走原 `Math.random()` 路径**（不是「等价改写」，是同一个函数调用），线上与验收路径逐字节一致。

**回放脚本** `tools/run-official-replay-e2e.sh`：
- `:52-56` 新增 `RNG_SEED="${REPLAY_RNG_SEED-42}"` —— 未设置取 **42**；显式传空串（`REPLAY_RNG_SEED= bash …`）关闭播种，用于对照；头部 echo 打印 `rng-seed=`。
- `:68` 起服的 `SRV_ENV` 追加 `REPLAY_RNG_SEED="$RNG_SEED"`（`env` 本就全继承，显式写是为了让日志可审计）。

**验证**：
1. **种子 42 连跑 5 次**（`/workspace/.tmp/b7a/det-{1..5}.log`）：5/5 `VERDICT=OFFICIAL_PARITY_WARN fail=0 warn=5`；`WARN official-s2c missing in ours` 行 **md5 全同** `543ebf3e…`；`18x7946` 缺号计数 **0/5** ⇒ 5 号齐全。
2. **与 6A 基线逐行一致**：四个 profile 的 WARN 行与 `/workspace/.tmp/b6a/replay/{s1,1948,relogin,1902}.log` **md5 全等**（s1/1948 `4d338fe9…`、relogin `543ebf3e…`、1902 `549eceef…`），verdict 同为 `fail=0 warn=1/1/5/1`。
3. **对照（种子确实接管了骰点）**：把种子设成 7 时，缺号表恰好出现 `18x7946 19x9677 22x9675 423x1464 572x10086`（与 6F 的 dodge 对照实验逐字一致，日志 `/workspace/.tmp/b7a/seed7-relogin.log`）；改成 42 后同位置不再缺号。
4. **不设种子对照**：`REPLAY_RNG_SEED=` 显式关闭播种后跑 s1 / 1902 / relogin，3/3 `OFFICIAL_REPLAY_GREEN`，verdict 与种子路径完全相同（`warn=1/1/5`）⇒ 未设种子时行为与改动前一致。
5. **帧总数仍会抖**（7554–7738，±1.2%）：来自时间驱动的 AI tick 与**未播种**的巡逻/掉落，不进入 parity 判据；判据（verdict / 缺号表 / 四态分布 / hurt 中位）逐次一致。**因此「结果一致」的口径 = 门禁结论逐字节一致，而不是帧数相等**。

**为什么只播种 mdice/crit**：另外 47 处 `Math.random`（巡逻 2782/2792/2802/2809/2810、掉落、洗练、uuid）都不影响「这一刀是否击杀」这个判决点；全部播种只会扩大 `server/src` 改动面而收益为零（parity 判据不看帧数）。

### 21.9 本批门禁（r338 Batch 7A 实跑）

| 项 | 命令 | 结果 | 日志 |
|---|---|---|---|
| 静态七项 | `npm run gate:static` | `MODULE_WIRING_OK modules=14` / `REFACTOR_MAP_OK handlers=1065` / `PROTO_COMPAT_FULL_OK blocked_signals=0` / `NEGCODE 162/162` / strip 全过 | — |
| 单元测试 | `npm test` | **312/312**（11 文件，无游戏数据） | — |
| 并行验收 | `LOG_DIR=… bash tools/acceptance-parallel.sh` | **189/189 `ACCEPTANCE_ALL_GREEN`**，wall **314s**（分片 100+28+32+29） | `/workspace/.tmp/b7a/acc-parallel` |
| 并行回放 | `REPLAY_LOG_DIR=… bash tools/run-official-replay-parallel.sh` | **4/4 `OFFICIAL_REPLAY_ALL_GREEN`**，wall **112s** | `/workspace/.tmp/b7a/replay` |
| 种子确定性 | 种子 42 连跑 5 次 | 5/5 verdict + WARN 全同、5 号齐全 | `/workspace/.tmp/b7a/det-{1..5}.log` |
| 不设种子对照 | `REPLAY_RNG_SEED=` 跑 s1 / 1902 / relogin | 3/3 GREEN，verdict 与种子路径相同（warn 1/1/5） | `/workspace/.tmp/b7a/unseeded-*.log` |
| 骰点接管对照 | 种子 7 跑 relogin | 复现 6F 的 dodge 缺号表 `18x7946 19x9677 22x9675 423x1464 572x10086` | `/workspace/.tmp/b7a/seed7-relogin.log` |

**WARN 逐行**：四 profile 与 `/workspace/.tmp/b6a/replay` 的 `WARN official-s2c missing in ours` 行 md5 全等（`4d338fe9…` / `4d338fe9…` / `543ebf3e…` / `549eceef…`），verdict 同为 `fail=0 warn=1/1/5/1`。

**遗留（不属本片范围，登记待下一片）**：
1. X 类 16 个只登记不删（删除属破坏性操作，需单独确认）；
2. ~~`slot_sync_unit` / `chathist_unit` / `spring_donate_unit` 三项名字与实跑模式不符~~ → **Batch 7B 已改**（`slot_sync_offline` / `chathist_probe` / `spring_donate_probe`，计划真源同步，仍 189，见 §21.11）；
3. 回放帧总数仍有 ±1.2% 抖动（时间驱动 AI tick + 未播种的巡逻/掉落）；判据不受影响，但**逐帧对拍**（若有此需求）需把 `index.ts:2782/2792/2802/2809/2810` 的巡逻与掉落一并纳入播种 —— 本批刻意不做，避免扩大 `server/src` 改动面；
4. ~~`check-kick36-unit` 是 19 个「无数据可跑」U 探针里唯一还没迁的一个~~ → **Batch 7B 已迁**（`test/unit/kick36.test.mjs` 7 例，见 §21.10）。
## 21.10 Batch 7B S1：check-kick36-unit 迁入 node:test（r339）

**范围**：只动 `test/`，原探针 `tools/check-kick36-unit.mjs` 保留（仍 7/7 绿，acceptance 项 `kick36_unit` 不变）。

| 原探针 | 新测试 | 用例数 | 迁移口径 |
|---|---|---:|---|
| `tools/check-kick36-unit.mjs` | `test/unit/kick36.test.mjs` | **7** | 断言逐字搬（mpSetEmit 记帧器 + 3 个假 peer）；只把自建 `ck` 收集换成 `reportUnit`，去掉 `process.exit` |

- 断言内容未改：顶号恰好一帧 36、目标是旧连接、载荷 it=2、it 只能是 1/2、36 在 21 之前、异角色不误发、同连接重复进场不自踢。
- 干净树（无 `server/data`）实跑 7/7：`core/multiplayer.ts` 求值期不读配置表。
- 门禁：strip 211/211、wiring 14、coverage handlers 1065/sends 1201、refactor-map 1065、proto-compat-full blocked_signals=0、`npm test` 374/374（312 → 374 = +7 kick36 + 55 negcode）。

## 21.11 Batch 7B S2：3 个名不副实的验收项改名（r339）

**问题**（§21.5 遗留 2）：三个 `*_unit` 在 `acceptance.sh` 里不是 `--unit` 调用，名字与实跑模式不符。

| 旧名 | 新名 | 实跑模式（证据） |
|---|---|---|
| `slot_sync_unit` | **`slot_sync_offline`** | `env SLOT_SYNC_E2E=0 node tools/check-slot-sync.mjs` —— e2e 分支被显式关闭（`check-slot-sync.mjs:140`），跑的是离线纯函数 + 源码守卫 + 真实存档只读不变量；叫 unit 会**高估**它的纯度（它读 `world.json`） |
| `chathist_unit` | **`chathist_probe`** | 裸调用，脚本内 `new WebSocket(...)`（`check-chathist.mjs:84`）⇒ 离线半截 + 在线 e2e 两段都跑，不是 unit |
| `spring_donate_unit` | **`spring_donate_probe`** | 同上（`check-spring-donate.mjs:98`） |

**同步面**：`tools/acceptance.sh` 3 行（命令本体不变，只改 `run` 的名字）；`tools/plan-parallel-acceptance.json` 3 个 `name` 字段。`parallel-acceptance.mjs check` → `PARALLEL_PLAN_GATE_OK shards=4 probes=189 A=25 B=160 C=4 perShard=100/28/32/29`（**项数仍 189**，分片归属不变）。`bash -n tools/acceptance.sh` 通过。

**副作用（如实）**：acceptance 日志文件名随名字变（`$LOG_DIR/<name>.log`）；历史文档 `docs/status.md` / `docs/manual-acceptance.md` 里的旧名属于当时记录，不改写。

## 21.12 Batch 7B S3：check-negcode-empty 的行为版（r339）

**原探针的问题**（§21.7 方案 1 落地）：162 条断言 100% 是「源码整帧字面量」，连局部变量名 `p`/`body`/`items` 都在断言里 —— 搬家/改名/换行就红，但真正的行为（负码帧是否带体）反而没被直接验证。

**新测试** `test/behavior/negcode-empty.test.mjs`（**55 例**）：

1. 注册 14 个模块（顺序同 `index.ts` 的 `MODULE_REGISTRY`）→ `core/router.ts resolveHandler(id)` → 假 ctx 驱动；
2. 51 个号（与原探针 `WAVES` 逐号对应）各 1 例：空状态（`ctx.player=null`）必须**恰好一帧**该 id 的拒绝帧，且 `code<0`、`body===null`；
3. **全局不变量**（比逐点字面量更强）：本次驱动产生的任何 `code<0` 帧都不得带 body —— 逐点断言只能守住已知的 51 个号，这条能守住同一 handler 里的次级负码分支；
4. 4 个成功路径（566/974/1912/200）：空状态仍发 `code=0` 且带真实载荷，防「一律空帧化」的过度修正。

**夹具**：`test/behavior/_harness.mjs`（`makeCtx`/`makeDeps`/`makeWorld`/`makePlayer`；`ackCode` 与 `index.ts:5930` 语义逐字等价）、`test/behavior/_env.mjs`（`PROTO_DIR=hot`，与 9100 验收服同表）。

**结论一致性**：当前代码上旧探针 `NEGCODE_EMPTY pass=162 fail=0`，新测试 55/55 —— 两者都绿。**断样本验证**（只在临时 worktree `/workspace/.tmp/b7b/break`，已删）：把 566 的拒绝帧改成 `ctx.send(566, { list: [] }, -1, uuid)` 后，新测试精确红 566 一例（54/55），旧探针红 2 条（`566 拒绝帧 body=null`、`566 旧空壳串不复现`，160/162）⇒ 新测试确实能抓到同一类回归。

**干净树（CI）行为**：`activity/battlefront.ts:59` 在求值期读 `moxiZhanChangConstData`，无 `server/data` 时 import 即 ENOENT ⇒ 本文件整文件 skip（1 条 skip 用例，写明原因），**不是删断言**。CI 的 `npm test` 因此显示 1 skipped；本地/验收（有数据）跑满 55。
## 21.13 Batch 7B S4：check-recharge-unit §9 逐流程行为化 + 2 个纯函数零行为下沉（r339）

**原 §9 的问题**：21 行 / 18 条全是源码字面量 —— `rcWalletCommit` 计数 == 6（实现快照）、`ctx.send(478, push.payload, 0, 0)` 整串、`attrs.push({ key: 10001 … })` 单行格式。搬家/下沉立刻假红；本轮实测：钱包函数一下沉，3 条当场假红 + 1 条转恒真（见 §21.14 附录的只读复算）。

### 21.13.1 server/src 改动（全部在此，逐行）

> 行号口径：**新增行按改动后的新文件、删除行按改动前的旧文件**（`git show a69595f:server/src/index.ts`）；旧文件即 Batch 7A 的 HEAD 6d432f1 + 本批 S1–S3。

| # | 位置 | 改动 |
|---|---|---|
| 1 | 新增 `server/src/modules/shared/recharge/wallet.ts`（58 行） | `rcWalletCommit` / `rcPushRechargeOk` 连 JSDoc 逐字搬入；`pushAttrs` 改为模块级注入变量（**符号名不变**，函数体因此 0 改动）+ `setWalletPushAttrs()`；末尾 `export { rcPushRechargeOk, rcWalletCommit };`（避免改声明行） |
| 2 | `index.ts:99-100` | 新增注释 + `import { rcPushRechargeOk, rcWalletCommit, setWalletPushAttrs } from './modules/shared/recharge/wallet.ts';` |
| 3 | `index.ts:1560-1577` | 删除 `rcWalletCommit` + JSDoc（18 行） |
| 4 | `index.ts:1586-1609` | 删除 `rcPushRechargeOk` + JSDoc（24 行） |
| 5 | `index.ts:2404-2406` | 新增 `setWalletPushAttrs(pushAttrs);`（pushAttrs 定义之后、module 求值期、任何 handler 之前） |
| 6 | `index.ts:146` | recharge.ts 的 import 去掉搬走后成死引用的 `rcGiftRow` / `rcSlotsOf` / `rcUsedIds` |
| 7 | `index.ts:373` 起 | actpush 的 import 去掉 `apRechargeOkPush` / `apShouChongSlotPush` / `apRechargeGiftStatePush` |

其余 `server/src` 一行未动；`serverDeps` 字面量里的 `rcPushRechargeOk` / `rcWalletCommit` 两行未动。**逐字校验**：`git show HEAD~1:server/src/index.ts` 的 1560-1577 / 1586-1609 与 wallet.ts 两段 `diff` 为空（18 + 24 行 IDENTICAL）。

### 21.13.2 行为断言（39 条）

实现放 `tools/lib/recharge-flows.mjs`，**两个入口共用同一份断言**：`tools/check-recharge-unit.mjs` §9（验收项 `recharge_unit`）与 `test/behavior/recharge-flows.test.mjs`（node:test）。做法：注册 shop 模块 → `resolveHandler(id)` → 假 deps/假 ctx 驱动 → 断言真实帧 + 钱包落账。

| 流程 | 断言要点 |
|---|---|
| 476 本地模拟充值 | 恰好 1 帧 476 code=0 且 body.str 是 orderId（正则形状）；有 478 / 2131 / 2138；钱包落账**恰好 1 次**且 w.gold=60；成功推送恰好 1 次（giftId=201） |
| 477 领首充槽 | ack 477 code=0（body=null）；有 478；钱包落账 1 次 |
| 1611 TBC 首充 | ack 1611 code=0；有 1612；钱包落账 1 次 |
| 2132 充值签到 | 2132 code=0；body.strs 只含本次领到的档（[2]）；有 2131；钱包落账 1 次 |
| 2134 礼包购买 | 2134 code=0；有 2133 列表刷新；钱包落账 1 次 |
| 2137 累计充值 | 2137 code=0；有 2138；钱包落账 1 次 |
| 474 下单 | **没有 code=0 回执**、只有 code<0 拒绝帧（无平台订单号就不进支付路径） |
| rcWalletCommit 四键镜像 | p.money/p.gold 真加；attrs 恰好 4 键 10001/10002 同值、10003/10004 同值；w 为空时钱包不动且不发 attrs |
| rcPushRechargeOk 空载荷守卫 | giftId=0 不发 475；无已用折扣不发 479；**有已用折扣时发 479**（正控，证明守卫不是空断言） |

> 「计数 == 6」换成「每条流水线各落一次钱包」：逐流程各断言 1 次，新增第 7 条入口若忘了落账，对应流程的 1 次断言会红；反过来把落账搬进 `core/` 也不会假红。

### 21.13.3 用例数与门禁

- `check-recharge-unit`：**109 → 132**（§1–§8 的 91 条一字未动；§9 由 18 条字面量换成 39 条行为；§10 保留 2 条残余静态守卫：登录 S2C_4 台账接线、`store.PlayerRecord.recharge` 字段 —— 这两条离线行为层驱动不到，且不属于搬家脆点）。
- `npm test`：**374 → 413**（+39 流程用例）。
- 干净树（无 `server/data`）：**319 pass / 2 skip / 0 fail**（recharge-flows 与 negcode 各 skip 1，原因写明）。
- 变异测试（证明断言不空）：10002 的值 +1 → 红 1 条；`478` 改 `1612` → 红 2 条；复原后 sha256 与改前一致。

## 21.14 Batch 7B：31 个含源码文本断言脚本的搬家脆性排序（只写，未改）

**复算口径**（可重跑）：`readServerSource()` / `readHandlerTables()` / `serverSources()` / `scanHandlerTable()`；`readFileSync` 或 `new URL` 指向 `server/src/**/*.ts`；`path.join(..., server, src, ...)` 常量；`readdirSync` 全树 walk。命中 **31**，与 §21.2 的「S 类 11 + 夹带 20」逐名相等（差异 0）。

两个口径事实决定脆性：
1. `readServerSource()` 是**全树 .ts 按路径排序拼接、不插文件标记** ⇒ 路径/行号依赖消失（搬家安全），但跨文件顺序断言变成「按文件名排序」；同一字面量在别的文件出现即算命中（假绿）。
2. `readHandlerTables()` 只拼「声明了 `Record<number, Handler>` 的文件 + 所有 index.ts」 ⇒ 辅助函数一旦下沉进 `modules/shared/**` 或 `core/**` 就**掉出扫描口径**：正向断言假红、负向/计数断言假绿。本轮 wallet.ts 下沉就是活样本。

### 21.14.1 全表（31 行，按风险降序）

风险分档：**高 12 / 中 13 / 低 6**（以逐行表为准）。「会绿」比「会红」危险：切片/锚点/口径失效后负向断言恒真，门禁静默放行。

| # | 风险 | 脚本 | 类 | 脆点 | 会红（搬家/改名） | 会绿（恒真） |
|---|---|---|---|---|---|---|
| 1 | 高 | check-negcode-empty | S | 整帧字面量 100% + 局部变量名 | 任一处 ctx.send 帧变量名/排版/换行变化 | 反向 `!includes(旧串)` 在帧被删后恒真 |
| 2 | 高 | check-actpush | S | 硬路径 + 白名单正则 + 逐字 import | 6E 实红：读死 `shared/activity/actpush.ts`、断旧 import 深度；多行 import 首行不匹配白名单 | L02 的 `.every` 在匹配 0 行时恒真 |
| 3 | 高 | check-chathist | E | 整句字面量 + 跨文件 indexOf 顺序 | 6C/6D 实红（351）；`D.` 前缀改写打红 | 两串跨文件时顺序由路径排序决定；`SRC`/`CODE` 混用 |
| 4 | 高 | check-combatlog | U+E | 硬路径 + 表项缩进/形参名 + 定长切片 | 6E 实红：`new URL(../server/src/…/combatlog.ts)`；`965: (d, ctx, uuid) =>` | `slice(i965, i965+2600)` 定长窗口：handler 变长后尾部负向断言恒真 |
| 5 | 高 | check-recharge-unit | S | 计数快照 + 整帧字面量 | §9 的 `rcWalletCommit` 计数==6、`ctx.send(478…)` 全串（本轮已行为化，见 §21.13） | `pmRechargeConfirm476` 负向在 handler 搬走/口径外后恒真 |
| 6 | 高 | check-cross42-guard | S | 表项缩进 + 文档 prose + indexOf 顺序 | 改 `docs/status.md` 散文即红；`42: (` 缩进依赖 | `iLeave<0` 时 `a<b` 恒真（静默失效） |
| 7 | 高 | check-wallet-attrs | E | 调用点计数 + 切片锚点 + 口径 | `pushGoldAll(` ≥10 / `pushMoneyAll(` ≥11 是计数快照，下沉即假红 | 负向 `!regex` 恒真；`helper()` 取体截断 |
| 8 | 高 | check-sweep | U+E | 硬路径 + 表项缩进 + 切片终点 | 6E 实红：`shared/fuben/fbfree.ts`；`314: (d, ctx, uuid) =>`；以单个 `},` 行作切片终点 | 切片失败 ⇒ body 空 ⇒ 7 条负向断言恒真 |
| 9 | 高 | check-gift3 | U+E | 硬路径 + 整帧串 | 6E 实红：`shared/activity/mt.ts` / `labourday.ts` | 负向在文件搬走后 readFileSync 直接抛（不静默，但红） |
| 10 | 高 | check-spring-donate | E | 硬路径 + 整行 | 6E 实红：`springfest.ts`；整行 `if (st.nianDonate !== undefined) …` | 剥注释后 includes 整句：重排即红；handler 帧搬走后恒真 |
| 11 | 高 | check-modules-wiring | S | 只读 index.ts + 只认 14 个入口 | 模块把表搬进 `modules/x/handlers.ts` | **设计性假绿**：`start<0` ⇒ body 空 ⇒ 0 problem ⇒ OK；新目录无 index.ts 静默跳过 |
| 12 | 高 | check-gift2133-unit | S | 表项缩进 + 形参名 + 参数表达式 | `
  2133: (d, ctx, uuid) => {` 同时钉缩进/形参/箭头体 | `2135:` 负向在表项形态变化后恒真 |
| 13 | 中 | check-tuoguanpersist | E | 函数体切片锚点 | `function taskEnvOf` 改名/搬走即锚点失配 | 锚点 -1 且顺序在前 ⇒ 空串 ⇒ `!/world.(save|flush)/` 恒真 |
| 14 | 中 | check-quickbar | U+E | 表项缩进 + 硬路径 + 切片终点 | `188: (d, ctx, uuid) => {`、`core/store.ts` 硬路径 | 有自检（`body.split` 行数）兜底，不静默 |
| 15 | 中 | check-yuanjing | U+E | 整帧 includes ×8 | 1448 等帧写法变化 | 负向在实现改写后恒真 |
| 16 | 中 | check-springreal | U | 正则起手式 + 定长窗口 | `1341: (d, ctx, uuid) => {` 改名/缩进 | `[sS]{0,900}` 窗口：handler 变长后后半段看不到 |
| 17 | 中 | check-tbcgate | U+E | 注释原文 + 整句 | `MOTA 1697 gate` 注释改动 | 定位失败后切片为空 ⇒ 负向恒真 |
| 18 | 中 | check-coop-combat | U+E | 形参名 + 实参名 + 窗口 | `q.send(111, castBody, 0, 0)` 等 8 条正则 | 全树拼接 + 120 字符窗口可能命中别的文件（假绿） |
| 19 | 中 | check-coop-fuben | U+E | 条件表达式 + 函数锚点 | 5 条正则断具体条件 | `maybeFubenClear` 锚点未命中 ⇒ slice 异常 ⇒ 负向恒真 |
| 20 | 中 | check-empty-payload | E | 整帧正则成对 | 帧被删时正向红 | 纯负向条（`!/ctx.send(425…)/`）恒真 |
| 21 | 中 | check-killreward | U+E | 计数唯一性 + 口径 + 硬路径 | 调用点搬进 core/shared ⇒ 计数 0 假红 | 口径外新增第二处调用 ⇒ 计数仍 1（假绿） |
| 22 | 中 | check-springfest | S | import 逐字排版（仅 1 条） | 合并 import / 加 type 前缀即红 | 负向 `!/from…(index|store)/` 路径加深后恒真 |
| 23 | 中 | check-proto-compat-full | S | 表项识别 + 体边界 | 表项缩进/形态变化 | 体被 `};` 提前截断 ⇒ 后半段读键不被检查 |
| 24 | 中 | coverage-hot | S | 表项识别 + 数字棘轮 | 表项形态变化 ⇒ 少算 ⇒ 棘轮红 | `coverage-hot` 自身从不 exit 1（纯报告） |
| 25 | 中 | check-m4-tail-adapter | E | 表项正则 | `^  <id>:` 找不到 | **从不失败**：AUDIT 分支只打印后 exit 0，NO_HANDLER 也 0 退出 |
| 26 | 低 | check-r184-literals | U | 2 条正向 + 15 条负向 | 701 双分支整句变化 | 15 条负向在实现改写后恒真（不在 189） |
| 27 | 低 | check-refactor-map | T | scanHandlerTable 口径 | 换表形态 ⇒ 清单号找不到 | 双向核对（map⊆real 且 real⊆map），不静默 |
| 28 | 低 | check-tantan | U+E | 函数体锚点 | `function pushBag0(` 改名 | 有自检（`push0.length > 100`），锚点未命中即红 |
| 29 | 低 | coverage | S | 2 空格口径 | 表项形态变化 ⇒ 少算 | 纯报告，无退出码 |
| 30 | 低 | backlog | T | 2 空格口径 | 同上 | 纯报告，少算会把已实现号列成未实现 |
| 31 | 低 | check-strip-types | S | 无（全树 walk） | — | `files` 为空会打印 0/0 并 0 退出（server/src 不可能为空） |

### 21.14.2 结论

1. **真正危险的是「会绿」**（7 个）：`check-modules-wiring`（`start<0 → OK`）、`check-sweep` / `check-quickbar` / `check-tuoguanpersist` / `check-wallet-attrs`（切片失败 ⇒ 负向恒真）、`check-killreward`（「只有 1 个调用点」只扫部分文件）、`check-proto-compat-full`（体被 `};` 截断）。它们能在无关改动后**静默通过**。
2. **实证打红史 7 个**：硬路径 5 个（actpush / combatlog / sweep / gift3 / spring-donate，6E 根目录下沉）+ 整帧字面量 2 个（negcode-empty 的 1917、chathist 的 351，6C/6D）。
3. **口径型脆点是系统性的**：`readHandlerTables()` 天生装不下被下沉的辅助函数。**下一片的硬规则**：凡是断言「某 handler / 某函数体里有什么」的探针，一律用 `serverSources()` 按文件定位，不要用 `readHandlerTables()` 的拼接文本。

### 21.14.3 下一片改造顺序（7 项，只写不改）

| # | 目标 | 改法 | 方式 | 验收 |
|---|---|---|---|---|
| 1 | check-modules-wiring | 加空集自检：任一模块 `start<0` 直接红并列出模块名；`used.size===0` 也红；新目录无 index.ts 从静默跳过改 `problems.push` | 静态 + 自检 | 注释掉某模块表 ⇒ 必须红 |
| 2 | check-cross42-guard | 42/43 改 `!scanHandlerIds().has(42)`；顺序断言改 `mpSetEmit` 记录器 + 两假 peer；删 `docs/status.md` prose 断言 | 行为化（§21.7 方案 3） | 新用例 + `cross42_guard` 仍绿（**需用户先解除冻结**，见 §21.16） |
| 3 | check-negcode-empty | 本轮已给行为版（`test/behavior/negcode-empty.test.mjs`）；下一片可把原脚本的 162 条缩到「号集合 + 负向」并由行为版接管正向 | 行为化收尾 | 新旧同结论 |
| 4 | check-wallet-attrs | 计数阈值改结构不变量；`sliceBetween` 换按函数名取体 + `!found ⇒ 红`；口径换 `serverSources()` 全树 | 结构不变量 + 自检 | 把一处 pushGoldAll 搬进 core 后仍绿 |
| 5 | check-sweep + quickbar + tuoguanpersist | 切片统一改「锚点必中」（`at<0 || end<0 ⇒ 红`），再逐步换 `makeDeps` 驱动 314/188 与 tuoguanKillReport（world.save 计数） | 自检 → 行为化 | 改 handler 结尾形态必须红 |
| 6 | check-actpush + check-gift2133-unit | 去形参名/缩进依赖：表项存在性改 `scanHandlerIds().has(2133)`；L02 白名单改允许清单 + `imports.length===0 ⇒ 红` | 结构不变量 + 自检 | 6E 旧 import 深度场景不再红 |
| 7 | check-combatlog + chathist + gift3 + spring-donate | 硬路径改 `serverSources()` 按 `rel` 后缀查找（找不到即红）；定长窗口改「到下一个表项」；顺序断言改同文件内相对顺序 | 结构不变量 | 搬家后无需改探针 |

**不建议动**：check-refactor-map / check-strip-types / coverage / backlog / coverage-hot（结构不变量或报告）；check-proto-compat-full 建议单独加「体被 `};` 截断」自检（下一片可选项）。
## 21.15 Batch 7B：X 类 16 个疑似废弃脚本的证据（只登记，未删除）

**共同事实**：16 个 basename 在 `tools/acceptance.sh`、`tools/plan-parallel-acceptance.json`、全部 `tools/*.sh` 中 `grep -F` 命中 **0**；静态依赖（`../server/src/**`、`server/data/config/*.txt`、`proto/**`）**逐个存在**，没有一个是因为「import 断了」失效 —— 失效原因是「没人调用 + 默认 9100 端口族已废弃」。

| # | 脚本 | 引用 | 依赖缺失 | 最后改动 | 结论 |
|---|---|---|---|---|---|
| 1 | check-adlw-e2e | 0 | 无（缺 9100 活服） | 832de8f 2026-11-19 第190轮 | 可删（待审批） |
| 2 | check-b1push-e2e | 0 | 无（缺 9100 活服） | 5b5ddd1 2026-11-19 第191轮 | 可删（待审批） |
| 3 | check-b3b4 | 0 | 无 | 9932d72 2026-12-04 r337（仅路径同步） | 可删（待审批） |
| 4 | check-b6 | 0 | 无（缺 9100 活服） | 4a045eb 2026-11-19 第189轮 | 可删（待审批） |
| 5 | check-batch189b | 1（`bag_equip/index.ts:1515` 注释） | 无 | edffad5 2026-12-04 r337（仅路径同步） | 可删（唯一引用是注释） |
| 6 | check-c1 | 0 | 无（缺 9100 活服） | f96996f 2026-11-19 第189轮 | 可删（待审批） |
| 7 | check-c2 | 0 | 无（缺 9100 活服） | e75149b 2026-11-19 第189轮 | 可删（待审批） |
| 8 | check-c3 | 0 | 无（缺 9100 活服） | 474e892 2026-11-30 r314 | 可删（待审批） |
| 9 | check-hytask-e2e | 0 | 无（缺 9100 活服） | 7eedf44 2026-12-04 r337（仅路径同步） | 可删（待审批；文件名含字面占位符，见下） |
| 10 | check-motaprehurt-e2e | 0 | 无（缺 9100 活服） | 0cce64e 2026-11-19 第204轮 | 可删（待审批） |
| 11 | check-redpoint-e2e | 0 | 无（缺 9100 活服） | 4c3e8bf 2026-11-30 r313 | 可删（待审批） |
| 12 | gh-issues | 0 | 缺 `$GITHUB_TOKEN` / 凭证文件 | 96cfb8a 2026-11-19 | 暂留（一次性，已完成使命） |
| 13 | pb-debug | 0 | 读仓外 `/workspace/.tmp/yxmxt/.../bundle.js` | aac416e 2026-11-14 | 暂留（建议 `tools/legacy/`） |
| 14 | pb-debug2 | 0 | 同上 | aac416e 2026-11-14 | 暂留（同上） |
| 15 | pb-probe | 0 | 同上（经 `tools/pb.mjs`） | aac416e 2026-11-14 | 暂留（同上） |
| 16 | roadmap | 3（README:14 + 2 处注释） | **14 个 `server/src/*.ts` 路径已失效** | 7eedf44 2026-12-04 r337（仅路径文案） | 暂留但需修（README 仍把它当 `docs/ROADMAP.md` 生成器） |

**三个附带发现**：
1. **11 个 e2e 全部无启动器**：没有 `spawn()`、没有配套 `run-*-e2e.sh`，只连 `ws://127.0.0.1:${PORT}` 且默认 9100；当前验收已用 92x0/192x0 端口族 ⇒ 要跑必须手工起服 + 手工给端口，等同不可执行。
2. **4 个探针的最后改动是 r337 的纯路径同步**（b3b4 / batch189b / hytask-e2e / roadmap）：它们唯一还在被动维护的理由就是「路径别断」，维护成本零收益。
3. **`roadmap.mjs` 比「零引用脚本」更值得先处理**：README:14 把它作为 `docs/ROADMAP.md` 的唯一生成入口，但生成正文里 14 处 `server/src/*.ts` 已搬走 ⇒ 重跑会把死路径重新写进文档。要么修 14 处路径，要么在 README 标「已退役」。

**删除建议（仅登记，未执行）**：可删 11 个（11 个早期 e2e）；暂留 4 个（pb-debug / pb-debug2 / pb-probe / gh-issues）；暂留但需修 1 个（roadmap）。删除属破坏性操作，需用户单独批准。

## 21.16 冻结边界：跨服 42/43 与 check-cross42-guard（本批不动）

- **本批零改动**：`tools/check-cross42-guard.mjs` 未修改，当前实跑 `CROSS42_GUARD OK pass=10 fail=0`；`server/src` 里与 42/43 相关的注册表/多人层一行未动。
- **冻结依据**：AGENTS.md §6.1（跨服 42/43 条件在仓库外）与 `docs/STATUS.md` §4 冻结边界；42/43 需要第二进程/跨服网关，本仓库单进程无法自证。
- **已知脆点已登记**（§21.14 第 6 行）：它断 `docs/status.md` 的散文、42/43 靠 `/^  42: (/m` 缩进、顺序断言 `iLeave<0` 时恒真（静默失效）。§21.7 方案 3 的改法（注册表级 `!scanHandlerIds().has(42)` + `mpSetEmit` 记录器 + 删 prose 断言）**留待用户解除冻结后**再实施；本批只写不做的原因不是成本，是边界。

## 21.17 Batch 7B 门禁（r339 实跑）

| 项 | 命令 | 结果 | 日志 |
|---|---|---|---|
| 静态七项 | `npm run gate:static` | `STRIP_TYPES_OK 212/212` / `MODULE_WIRING_OK modules=14` / `REFACTOR_MAP_OK handlers=1065` / `NEGCODE_EMPTY 162/162` / `PROTO_COMPAT_FULL_OK blocked_signals=0` | — |
| 覆盖度 | `node tools/check-coverage-hot.mjs` | `VERDICT=COVERAGE_GATE_GREEN` handlers 1065 / sends 1201 | — |
| 单元测试 | `npm test` | **413/413**（14 文件：12 个 `test/unit` + 2 个 `test/behavior`） | — |
| 干净树 | 无 `server/data` 的 worktree `npm test` | **319 pass / 2 skip / 0 fail** | `/workspace/.tmp/b7b/clean` |
| 专项探针 | recharge / kick36 / negcode / cross42 | `132` / `7` / `162` / `10`，全 fail=0 | — |
| 并行验收 | `LOG_DIR=… bash tools/acceptance-parallel.sh` | **189/189 `ACCEPTANCE_ALL_GREEN`**，wall **314s**（分片 100+28+32+29） | `/workspace/.tmp/b7b/acc-parallel` |
| 并行回放 | `REPLAY_LOG_DIR=… bash tools/run-official-replay-parallel.sh` | **4/4 `OFFICIAL_REPLAY_ALL_GREEN`**，wall **111s**（默认种子 42） | `/workspace/.tmp/b7b/replay` |
| WARN 对拍 | 逐 profile `grep WARN` + diff | s1 / 1948 / relogin / 1902 与 `/workspace/.tmp/b6a/replay` **逐行相同**（2/2/6/2 行；`missing in ours` 行 md5 `4d338fe9` / `4d338fe9` / `543ebf3e` / `549eceef`） | — |
| 断样本 | 临时 worktree 改坏 566 的拒绝帧 | 新测试 54/55（精确红 566），旧探针 160/162（红 2 条） | `/workspace/.tmp/b7b/break`（已删） |

**commit 链**：S1 kick36 迁移 `15c4c23` → S2 三项改名 `e81981a` → S3 negcode 行为版 `a69595f` → S4 recharge 下沉 + 行为化 `a24127c` → S5 本文档。

**未动（边界）**：`backups/`、`teamfbactivity.ts`、`tools/check-cross42-guard.mjs`、跨服 42/43 相关代码**零改动**；`server/src` 只有 S4 的 7 处零行为改动（§21.13.1），逐字校验 42/42 行 IDENTICAL。

**遗留（下一片）**：①31 个源码断言脚本的改造顺序（§21.14.3，7 项）；②X 类 16 个待用户批准删除（§21.15）；③`roadmap.mjs` 的 14 处死路径需修或退役；④跨服 42/43 解冻后再按 §21.7 方案 3 改 `check-cross42-guard`。

## 21.18 Batch 7C：P4 第三片 —— 7 个「会假绿」探针的行为化/自检化（r340 实跑）

**范围**：§21.14.3 的 7 项，按顺序做成 6 组（第 2 项 `check-cross42-guard` 按 §21.16 冻结，跳过）：
modules-wiring → negcode 收尾 → wallet-attrs → sweep 组（sweep+quickbar+tuoguanpersist）→ actpush 组（actpush+gift2133）→ 硬路径组（combatlog+chathist+gift3+spring-donate）。

**统一判据**（每组证据落 `/workspace/.tmp/b7c/<组>/`）：
1. 先在临时 worktree 里**故意改坏**被守护代码：旧探针仍绿（假绿证据）、新探针/新测试必须红；
2. 复原后旧探针与新测试都绿；
3. 再做**反证自检**：把新探针的锚点/期望值改坏，必须红（否则等于换了一种恒真）。

### 21.18.1 逐组结果

| # | 探针 | 坏样本（旧探针仍绿 = 假绿） | 新版抓到 | 断言数（前→后） |
|---|---|---|---|---|
| 1 | check-modules-wiring | ①gm 的 handler 表清空成 `{}`；②表搬进 `gm/handlers.ts` 且 `world/grantFwItem/…` 16 个符号漏绑；③新目录 `newmod/` 有表无 `index.ts`；④注释掉 `let ackCode = …` 绑定 | ①「表里解析不到任何表项」②逐符号「既没 import 也没注入绑定」③「目录里有 handler 表但缺 index.ts」④「ackCode 既没 import 也没注入绑定」（旧版把注释里的声明也算已绑定） | 67→96 行（新增 4 条自检） |
| 2 | check-negcode-empty | 566 的 handler 加第二条拒绝帧 `ctx.send(566, {list:[],total:0}, -1, uuid)`（旧空壳的**变体**，原字面量负向抓不到） | 行为版「拒绝帧应恰好一帧且 body=null」（实际 2 帧） | 162→56（号集合 + 51 条带前置的负向 + 4 条自检；8 个保留点搬进行为版 +8 用例） |
| 3 | check-wallet-attrs | ①`pushGoldAll` 的 10003←`p.money`；②`attrsOf` 的 10003←`extra.money`；③`grantSignItems` 删 `touched=true` | ①按名取体后「10003 取值来自 gold」红；②行为测试「10003 取 gold」「10004==10003」红；③「money 变更同分支置 touched」红。另：3 处 pushGoldAll 合并成 pushWalletAll（语义等价）旧探针**假红**、新探针绿 | 30→44 静态（验收里带 PORT 跑 53 条）；+13 行为用例 |
| 4 | check-sweep / check-quickbar / check-tuoguanpersist | ①314 的 `if (!gate.ok)` 短路 + 188 的 `if (rows.length===0)` 短路；②315 的 `Math.max(0,left)`→`gate.left`；③`tuoguanKillReport` 改名（P5 锚点失配） | ①Q3「gate 的 no-count 分支」、QB Q5/Q6「空列表 code=-1 且零落盘」红；②Q8「315 应下发扣减后剩余次数」红；③P5「两锚点必中 + 长度>100 + 指纹」红 | sweep 25→25（新增 3 条锚点自检，负向全部 anchor-missing 即红）、quickbar 12→12、tuoguanpersist 19→20；+16 行为用例（314 十四例 / 188 八例） |
| 5 | check-actpush / check-gift2133-unit | ①`actpush.ts` 改成 re-export 空壳（0 条 import）⇒ L02 的 `.every` 恒真；②2133 删 `!p` 拒绝分支 + tab 写死 0 | ①新增 L02a「至少 1 条 import」红、L01/L02 红；②「2133 有拒绝分支」红 + 行为测试（无 player 负码、tab1/tab2 负载）红 | actpush 120→121（另修 4 条**预存假红**：J01/J03 用了 `LeiChongData` 的 a001，1703 实际读 `MTLeiChongData`；基线实为 116/120）、gift2133 65→69；+9 行为用例 |
| 6 | check-combatlog / chathist / gift3 / spring-donate | ①965 体内加 3000 字符 padding 后再 `c.send(968)`（定长 2600 窗口看不到）；②351 删记历史、字面量死副本留在排序更早的 chathist.ts；③1704 的 `push(1703)` 搬进 1762；④746 帧搬进 helper 且 `donate:0` | ①行为测试报「965:send,967:push,970:send,968:send」红；②同文件内顺序断言红；③按 1704 体取 push 点红；④「746 donate 读 nianDonate」红 | combatlog 65→72、chathist 17→21、gift3 40→43、spring-donate 23→26；+6 行为用例 |

### 21.18.2 口径结论（本片新增的公共件）

- `tools/lib/probe-anchor.mjs`（新）：`handlerBody` / `sliceBetween` / `functionBody` / `guarded` —— 取体失败一律 `{ok:false, reason}`，调用方必须把**所有依赖该体的断言**判 fail。
- `tools/lib/server-src.mjs`（+5 只读助手）：`sourceBySuffix`（按 rel 后缀唯一定位，0/多 ⇒ null）、`sourceDefining`、`stripComments`（保留字符串/正则）、`handlerBodyOf` / `findHandlerBody`（按号定位 + 括号配平取体）。
- **新硬规则**（已写入 AGENTS.md §4.1）：凡断言「某 handler/函数体里有什么」的探针，必须按 rel 后缀定位文件 + 括号配平取体；锚点/切片失败必须红，禁止把空串喂给负向断言。

### 21.18.3 门禁（r340 实跑）

| 项 | 命令 | 结果 | 日志 |
|---|---|---|---|
| 静态五项 | `npm run gate:static` | `STRIP_TYPES_OK 212/212` / `MODULE_WIRING_OK modules=14` / `REFACTOR_MAP_OK handlers=1065` / `NEGCODE_EMPTY 56/56` / `PROTO_COMPAT_FULL_OK blocked_signals=0` | — |
| 单元测试 | `npm test` | **473/473**（13 个 `test/unit` + 6 个 `test/behavior`；413→473，+60 用例） | — |
| 干净树 | 无 `server/data` 的 worktree `npm test` | **342 pass / 5 skip / 0 fail**（347 tests） | `/workspace/.tmp/b7c/clean` |
| 并行验收 | `LOG_DIR=… bash tools/acceptance-parallel.sh` | **189/189 `ACCEPTANCE_ALL_GREEN`**，wall **315s**（分片 100+28+32+29） | `/workspace/.tmp/b7c/acc-parallel` |
| 并行回放 | `REPLAY_LOG_DIR=… bash tools/run-official-replay-parallel.sh` | **4/4 `OFFICIAL_REPLAY_ALL_GREEN`**，wall **112s**（种子 42） | `/workspace/.tmp/b7c/replay` |
| WARN 对拍 | 逐 profile `grep WARN` + diff | s1/1948/relogin/1902 与 `/workspace/.tmp/b6a/replay` **逐行相同**（2/2/6/2 行；行 md5 `4d338fe9`/`4d338fe9`/`543ebf3e`/`549eceef`） | — |

**改动探针在验收里的实跑**：`wallet_attrs 53/0`（含 9 条运行时镜像断言）、`tuoguanpersist 20/20`、`negcode_empty 56/0`、`sweep_unit 25/0`、`quickbar_unit 12/0`、`gift2133_unit 69/0`、`chathist_probe 21/0`、`spring_donate_probe 26/0`、`combatlog_unit 72/72`。

**commit 链**：S1 modules-wiring `112daec` → S2 negcode `b8e189b` → S3 wallet-attrs `e206844` → S4 sweep 组 `81f0213` → S5 actpush 组 `a6ac3ba` → S6 硬路径组 `6471fb9` → S7 本文档。

**未动（边界）**：`server/src` **零改动**（无零行为导出，行为测试全部用现有导出/路由驱动）；`backups/`、`teamfbactivity.ts`、`tools/check-cross42-guard.mjs`、跨服 42/43 代码零改动；未删除任何探针；X 类 16 个未动。

**遗留**：①X 类 16 个待用户批准删除（§21.15）；②`roadmap.mjs` 的 14 处死路径需修或退役；③跨服 42/43 解冻后再按 §21.7 方案 3 改 `check-cross42-guard`；④`check-actpush` 的 tab 实参只有行为测试覆盖（已登记）。

## 22. P5 设计（只出方案，不改 server/src）—— r341 Batch 8A

> 本节是**方案**，不是施工记录：r341 只修了 `tools/roadmap.mjs` 的 14 处死路径（§21.18 遗留②）并新增本文档，`server/src` 零改动。
> 数据来源：三只**只读**子代理并行实测（`deps-audit` / `ishot-audit` / `state-store-audit`），脚本与原始 JSON 全在 `/workspace/.tmp/r341-p5/`（untracked，可重跑）；基线 `64920aa`，审计期间 HEAD 前进到 `afa5cfc`（只动 `tools/roadmap.mjs` + `docs/`，`git diff --stat 64920aa..afa5cfc -- server/src` 为空）。

### 22.0 口径与结论速览

| 主题 | 一句话结论 | 关键数字 |
|---|---|---|
| deps 瘦身 | 头部只有两个原语，肥肉是 66% 的单模块长尾 | 367 行 / 153 字段；99 个单模块字段；8 个死 dep；目标 46 字段 / ≤120 行 |
| isHot 收敛 | 68% 是同一句「OLD 没这个号 ⇒ 只回空 ack」的模板 | 460 代码点 / 45 文件；A 390 / B 56 / C 11 / D 2 |
| 全局状态 | index.ts 已不是状态集中地 | 顶层状态 22 条；模块级 `let` 497 条（index 仅 9） |
| 写盘 | 全量 stringify 248KB，flush 6.4ms（空闲）/ 25ms（压测排队） | save 508 处；合并比 3.4:1；sqlite 可用但当前规模不划算 |

**口径提醒**（三份草稿的原始 grep 与代码点计数不一致处，以本表为准）：

| 指标 | 原始 grep | 本文采用 | 差异原因 |
|---|---|---|---|
| `ServerDeps` 字段 | 150 | **153** | 150 自有 + `SendApi` 3 个继承（`send/push/ack`） |
| `isHot()` 出现 | 497 行（server/src） | **460 代码点** | 537 行含 60 行纯注释 + 17 行 import；tools 另 78 行 / test 1 行 |
| `save()` 调用点 | 528 行（`.save()` 原始命中） | **508** | 20 行是注释；另有 1 处 `this.save()` 在 store 内部 |
| `index.ts` 顶层 `let` | 9 | **9**（状态条目 22） | 59 个 `const` 里只有 13 条承载运行期状态 |

### 22.1 core/deps.ts 瘦身

#### 22.1.1 规模（实测）

`ServerDeps` 在 `server/src/core/deps.ts:35`（`extends SendApi`，`:28-32`），全文件 367 行。

| 指标 | 值 |
|---|---|
| 字段总数 | **153**（150 自有 + 3 继承） |
| 模块侧绑定面 | **612** 次 = 307 个 `ServerDeps['x']` 注解 + 305 个 `x = deps.x` 赋值 |
| 别名真实引用 | **2465** 次（模块内没有一处 `deps.x(...)` 直接调用，305 次全是注册期绑定） |
| 引用该文件的模块 | **15**（14 个注册模块入口 + `modules/shared/recharge/wallet.ts`） |
| `modules/**` 下 `.ts` 文件 | 191（14 个注册模块 + `shared` + `arena/hex/tbc/tuoguan` 4 个纯逻辑目录） |

#### 22.1.2 三类清单

**(a) 只被 1 个模块使用：99 个（自有字段的 66%）**——应下沉到该模块，对应 `index.ts` 里 **2110 行**函数体；97 个可搬函数里 **73 个搬迁 0 新增绑定**（依赖的符号该模块早已绑过）。

| 模块 | 单模块字段 | `index.ts` 可减行 | 字段 |
|---|---:|---:|---|
| combat_scene | 22 | 767 | CRIT_RATE CRIT_MUL HATE_MS TIME_SCALE SKILL_DMG_COEF bfScenePeers bossListOf broadcastArenaRank clearGuaJiInfo clearGuaJiStop doTransfer gateSummon guaJiInfoBody hjHarvestTick monsterMsg onMonsterDead plotPushOnHp pvpCombatPreview pvpReplayCombat sceneOthers skillBuffInfo skillMpCost |
| fuben_room | 27 | 317 | broadcastRoom broadcastMota claimStateOf copyViewOptsOf copyViewPayloadFor fbAlloc* fbPlayerOf fbRoomSlim fubenDissolve fubenExit fubenIds fubenJoin fubenStart grantDropRows hjTeamBody maybeLaunchRoom motaNoticeOne motaPeerList motaViewsByIds pushApplyList pushFubenApply replyNianShou roomPushId sendRoomList tbReliveExit |
| bag_equip | 13 | 389 | BAG_IDS EQUIP_COMPARE_PLACEHOLDER broadcastDropRemoval bsRefund bsSnap bsRestore bsSpend pushCardItemCount pushCurrencyPack pushExtend pushFw989 pushWaiGuan refreshStateTasks |
| guild | 12 | 207 | broadcastGuildLong broadcastGuildMine broadcastGuildRoomDetail broadcastGuildWar changeGuildRank glAroundReq glJoinReq glKickReq glPartnerReq glQuitReq glRoomReq glStartReq |
| shop | 5 | 20 | auctionMine rcCountOf rcPushRechargeOk rcWalletCommit zunXiangIds |
| recharge_gift | 4 | 108 | fundRows zhanLingBody fishShopBuy nyClaimReward |
| task / activity / social / blacksmith / auth / misc / skill_talent | 3/3/3/3/2/1/1 | 133/60/51/21/14/12/11 | grantReward acceptTaskCore autoAcceptMainlineTasks；afExchangeBuyHandler pushHgReady pushQdInfo；claimMail lookupRows mailClaimItems；pushForgeEcho strengthLvOf strengthVerPayload；authPlayer enterRole；krChallengeReqOf；loginSkillList |

**(b) 0 个模块使用：8 个（死 dep，可删）**——`addItems / addItemsBag0 / pushMoney / broadcast / save / send / push / ack`（`modules/**` 0 命中；模块直接用 `ctx.send/push/ack` 与 `world.save()`）。

**(c) 其实是共享状态读写：5 个（不能按值下沉）**

| 字段 | 锚点 | 使用面 | 为什么不能按值下沉 |
|---|---|---|---|
| `world` | `index.ts:690` | 14 模块 / 562 引用 | 存档单例，拷贝 = 两份 store，落盘/回档分叉 |
| `liveCtxs` | `index.ts:5126` | 6 / 32 | 增删由 index 连接生命周期管，拷贝 = 广播漏发 |
| `takeLastRawIds` | `index.ts:692/5273` | 2 / 4 | 每次调用清空 index 侧副本（AGENTS §2.4 点名的唯一例外） |
| `fbAllocLedger` | `index.ts:5149` | 1 / 1 | 进程内可变台账 + 30min TTL，拷贝 = 分账分裂 |
| `auctionAll` | `index.ts:801` | 2 / 3 | 返回 `world.auction()` **活引用**，按值缓存会丢写 |

附带 9 个只读共享常量（`SPAWNS / BAG_IDS / EQUIP_COMPARE_PLACEHOLDER / SKILL_DMG_COEF / CRIT_RATE / CRIT_MUL / HATE_MS / TIME_SCALE / PLOT_HOME_MAP`）下沉时应移到 `core/` 并 `Object.freeze`，避免模块就地改常量污染全局。

#### 22.1.3 使用面 Top 15 与「按域接口」

| 字段 | 模块数 | 引用次数 | 占比 |
|---|---:|---:|---:|
| ackCode | 14 | 1062 | 43.1% |
| world | 14 | 562 | 22.8% |
| grantSignItems | 9 | 65 | 2.6% |
| consumeItems | 13 | 56 | 2.3% |
| countItem | 11 | 48 | 1.9% |
| addItemToBag | 11 | 37 | 1.5% |
| pushAttrs | 10 | 35 | 1.4% |
| liveCtxs / pushItemStock | 6 / 10 | 32 / 32 | 1.3% |
| grantFwItem | 9 | 30 | 1.2% |
| ctxsOfPlayer | 6 | 27 | 1.1% |
| b4Commit / broadcastRoom / equipLvOf / guildViews | 3/1/4/2 | 25/18/15/15 | 1.0/0.7/0.6/0.6% |

解读：**头部没有大对象，只有两个原语**（`ackCode` 43.1% + `world` 22.8%），任何按域拆分都不该复制它们；真正的收益在长尾——99 个单模块字段合计仅 259 次引用（平均 2.6 次/字段），却占了 66% 的字段数。现成的域边界就是文件里的 Batch 注释段，实测与「谁在用」高度吻合（`fuben_room` 段 29 个字段里 27 个只有它在用，`combat_scene` 段 22 个里 22 个）。

清理后的目标形态（**46 字段**）与拆法：`core/deps.ts` 退化为 barrel，`ServerDeps` 符号名不变 ⇒ 15 个模块的 import 一行不改。

| 拟拆文件 | 清理后字段 | 引用次数 |
|---|---:|---:|
| core/send.ts | 1（ackCode） | 1062 |
| core/state.ts | 2（world liveCtxs） | 594 |
| core/item.ts | 18 | 317 |
| core/common.ts | 15 | 161 |
| core/shop.ts | 5 | 37 |
| core/guild.ts / core/room.ts / core/social.ts | 1 / 3 / 1 | 15 / 12 / 8 |

```ts
// core/deps.ts（路径保留，15 个模块 import 不动）
export type { SendApi } from './deps/send.ts';
export type { StateApi } from './deps/state.ts';
import type { StateApi } from './deps/state.ts';
export interface ServerDeps extends StateApi, SendApi, ItemApi, CommonApi, RoomApi, GuildApi, ShopApi, SocialApi {}
```

#### 22.1.4 分步拆法（每步可单独验收）

每步都跑 §4.1 七项（G1 strip 212/212、G2 wiring modules=14、G3 coverage handlers=1065/sends=1201 不变、G4 refactor-map、G5 proto-compat、G6 本步专项、G7 逐字 0 差异），外加新的面探针 `tools/check-deps-surface.mjs`（草案已可跑：`DEP_SURFACE fields=153 dead=8 one_use=99 multi=46 refs=612 deps_lines=367`，带反证——把死字段加回必红）。

| 步 | 范围 | 规模（预计） | 验收增量 |
|---|---|---|---|
| **S1** | 删 8 个死 dep + 下沉 32 个「函数体对 index 顶层符号 0 引用」的单模块字段 | deps 153→113 字段、367→≈278 行；`index.ts` −233 行；模块侧 +230 行 | `--expect-fields=113 --expect-dead=0 --max-lines=285` |
| S2 | 小模块收口（social/blacksmith/shop/activity/recharge_gift，10 字段） | `index.ts` −214 行；字段 113→103 | `--expect-fields=103` |
| S3 | 背包域（bag_equip 8 + task 3） | `index.ts` −514 行；103→92 | `--expect-fields=92`；`pushExtend`（280 行/19 依赖）单独 commit |
| S4 | 公会域 12 个同构 req 转发 | `index.ts` −207 行；92→80 | `--expect-fields=80` |
| S5 | 副本房间域 18 | `index.ts` −235 行；80→62 | `fbAllocLedger` 不搬，改访问器 `fbLedger()` |
| S6 | 战斗场景域 16（最大一批） | `index.ts` −720 行；62→46 | 常量簇先抽 `core/combat-consts.ts` |
| S7 | 剩余 46 字段拆 8 个域接口文件（纯类型） | 1 文件 → 9 文件，净行数持平 | 七项里 G3/G5 完全不受影响；`tsc --noEmit` 零新增错误 |
| S8 | 窄接口下发（`registerX(deps: GuildApi & …)`） | 14 个 register 签名 | `tsc --noEmit` 漏字段即暴露 |

S1 的 32 个字段（每个函数体对 index 顶层符号引用数 = 0，实测）：`krChallengeReqOf rcCountOf rcPushRechargeOk rcWalletCommit strengthLvOf loginSkillList EQUIP_COMPARE_PLACEHOLDER bsRefund bsSnap bsRestore bsSpend fundRows zhanLingBody pushHgReady pushQdInfo claimStateOf copyViewOptsOf fbAllocBattleKey fbRoomSlim fubenIds grantDropRows replyNianShou roomPushId sendRoomList SKILL_DMG_COEF clearGuaJiInfo clearGuaJiStop guaJiInfoBody pvpReplayCombat skillBuffInfo authPlayer enterRole`。
### 22.2 isHot() 收敛

#### 22.2.1 现状实测

| 区域 | 行数 | 文件数 | 说明 |
|---|---:|---:|---|
| `server/src/**` | 537 | 45 | 去掉 60 行纯注释 + 17 行 import ⇒ **460 代码点**（459 使用 + 1 定义） |
| `tools/**` | 78 | 20 | 探针；其中 **4 个按「原文含 isHot()」断言** |
| `test/**` | 1 | 1 | 仅注释（`test/unit/gift2133.test.mjs:8`） |
| `docs/**` + README | 303 | 23 | 文档叙述，不计入 |

定义在 `server/src/core/proto.ts:16`：`export function isHot(): boolean { return PROTO_DIR === 'hot'; }`——**只读环境变量 `PROTO_DIR`**，不读协议表；同一变量同时决定 `protoRoot`（`:18-19`），所以「表」与「开关」天然一致，不存在半开状态。模块一律直接 `import`，**不经 `core/deps.ts` 注入**（原因见 22.2.6）。

门控形状（460 处）：`if (!isHot()) return …` **313 处（68%）**；复合条件 44；`if (isHot()) {…}` 块 40；实参/默认参数 33；三元 12；赋值 11；`else if` 3；其它 4。

**两表是严格包含**：HOT req 727 / resp 1064，OLD req 226 / resp 303；`only-in-OLD = 0`，`only-in-HOT = 911 个号`。这是 A 类可机械判定的根基。

每文件 Top（代码点）：activity 74、index.ts 59、guild 52、fuben_room 51、shop 49、bag_equip 41、combat_scene 31、skill_talent 28、recharge_gift 22，其余 ≤13。

#### 22.2.2 按用途分类（459 处使用）

| 类 | 处数 | 占比 | 判据 |
|---|---:|---:|---|
| **A 协议号差异** | **390** | 85.0% | 被门控的号在 OLD 表 req∪resp 皆无 ⇒ 去掉门控 `encodeResp` 会抛 `no response type for msgId`（`core/proto.ts:159`） |
| **B 字段差异** | **56** | 12.2% | 同号两侧都发，但载荷键/类型不同（287 个两表都有的号存在字段差异） |
| **C 流程差异** | **11** | 2.4% | 同号但帧的有无/时序/条数/业务分支不同 |
| **D 死分支** | **2** | 0.4% | 门控对线上字节无影响（两侧等价，或 hot 只进日志/flags） |
| 未分类 | 0 | — | 79 处 B/C/D 候选全部人工判读过 |

另一维度：**394 处在 handler 体内**（其中 **330 处所在 handler 的请求号在 OLD 表连 req 类型都没有** = 「准死分支」，属推断，依据 `proto/msgmap.json` 的 req 集合），**65 处在 handler 体外**（helper / payload 构造器 / 默认参数）。

判定方法可复现（写进文档免得下次重造）：①逐文件抽 `\bisHot\b`，剔注释与 import；②定位「决定性 msgId」——门控行上的 `ackCode(ctx, N` / `ctx.ack(N`，否则 `ctx.send/push(N`，再否则向后 ≤14 行取第一条 send/push（用 ±15 行窗口会把无关的 20/10 号算进来，噪声 118 → 49）；③按号状态定 A；④剩 79 处人工判读 B/C/D（结论存 `verdicts.json`）。

样例（各类 3 条，完整表在 `/workspace/.tmp/r341-p5/B-ishot.md` §3.4）：A 类 `modules/activity/index.ts:349`（572/573 热更独有号）、`modules/guild/index.ts:1691`（1992 进场帧族）；B 类 `core/playerview.ts:180`（`itemInfoOf` 按表裁字段）、`modules/combat_scene/index.ts` 的 18 处属性/技能字段差异；C 类 `index.ts:4719/4746`（托管 402/404 定时器与推送时序）、`modules/shop/index.ts:652/1245`（997 真领取 / 476 走 yuanjing）；D 类 `modules/auth/index.ts` 与 `modules/shop/index.ts` 各 1 处。

#### 22.2.3 协议适配层接口（建议 `server/src/core/proto-adapter.ts`）

四条设计约束：①不改 handler 体（AGENTS §2.2/§2.3）；②不依赖删 OLD——OLD 模式下所有查询退化成「不存在」，与今天逐字节一致；③查询结果必须能由 `proto/*/msgmap.json` 复算，禁止手写常量表；④**保留 `isHot` 这个名字**：`check-proto-compat-full.mjs:261/294`、`check-m4-tail-adapter.mjs:40`、`check-tbcgate.mjs:94` 都按子串 `isHot()` 判「已适配」。

```ts
// server/src/core/proto-adapter.ts
import { isHot, reqType, respType } from './proto.ts';
export interface ProtoAdapter {
  isHot(): boolean;                       // 同义；保留名字让原文匹配探针继续命中
  hasReq(id: number): boolean;            // ① 号是否存在（req 方向）
  hasResp(id: number): boolean;           // ① 号是否存在（resp 方向）
  hasMsg(id: number): boolean;            // ① 任一方向
  hasField(id: number, dir: Dir, f: string): boolean;  // ② 字段是否存在
  fieldsOf(id: number, dir: Dir): readonly string[];   // ② 该号该方向全部键
  flow<T>(name: FlowName, hot: T, old: T): T;          // ③ 流程变体（11 条白名单）
}
export const P = protoAdapter; // handler 侧少写前缀
```

| API | 替换掉的用法 | 处数 |
|---|---|---:|
| `P.isHot()` | 同义替换（G1/G2 两步都用） | 459（分批） |
| `P.hasResp(N)` / `P.hasMsg(N)` | A 类 handler 桩：把「按表名分支」写成「按号能力分支」 | 390 |
| `P.hasReq(N)` | A 类里「OLD 客户端根本不会发这个号」的守卫 | 330（子集） |
| `P.hasField(N,'resp',k)` / `P.fieldsOf(N,'resp')` | B 类载荷裁剪 | 56 |
| `P.flow('name', hotVal, oldVal)` | C 类 11 处（含 3 处「号选择」） | 11 |

`flow()` 的名字是**封闭白名单**（新增必须登记，否则运行期 throw + 探针红），当前 11 条：`recharge.673.real-grant`、`recharge.666.real-grant`、`tuoguan.cap-timer`、`tuoguan.info-push`、`bonfire.wild-drop-count`、`bonfire.572-573-push`、`recharge.476.via-yuanjing`、`hex.1992-enter-frames`、`shop.997.real-claim`、`activity.1755.real-reward`、`gui.login-batch`。

配套探针 `tools/check-proto-adapter.mjs`（5 条，全部带反证）：`ADAPTER_TABLE_CONSISTENT`（911+529 号逐个对 msgmap）、`ADAPTER_FIELD_CONSISTENT`（287 个有字段差异的号）、`FLOW_REGISTRY_CLOSED`（每个名字恰好被引用 1 次）、`ISHOT_RATCHET`（裸 `isHot()` 调用数只降不升，基线 459）、`ANCHOR_SELFTEST`（按 §4.1-8 锚点缺失必红）。

#### 22.2.4 第一步可收敛的低风险组（G1）

只动 **handler 体外 65 处**、只做 `isHot()` → `P.isHot()` 的同义替换（`isHot` 直接引用，非包装，布尔值恒等）。

| 文件 | 处数 | 性质 |
|---|---:|---|
| `server/src/index.ts` | 59 | 全部 helper：载荷裁剪、`pushMountInfo`、`broadcastArenaRank`、`glRoomReq`、`pushVersionInfo`、`plotPushOnHp` 等 |
| `modules/fuben_room/fubenpush.ts` | 4 | 默认参数 `hot = isHot()`（:270/:312/:371/:413） |
| `core/playerview.ts` | 1 | `itemInfoOf` 字段裁剪 |
| `modules/shared/recharge/wallet.ts` | 1 | `rcPushGiftSlots` 的 TBC 分支 |

**预计改动行数：新增 37（adapter 文件）/ 删 0 / 改 69**（65 处调用 + 4 个 import 行），一个 commit。

兜底：`npm test`（473 例）、`check-proto-compat-full`（`SEND_KEY_DROP_HOT=0/3`、`SEND_KEY_DROP_OLD=3/2` 逐项不变）、**4/4 回放**（index.ts 里 17 处落在登录帧序路径：`:4497 :4576 :4611 :4842-4854 :4939-4974 :5016-5055 :5106`，文本替换不改帧序但仍须跑）、189/189 验收。

#### 22.2.5 沙箱反证：机械替换真的零风险吗

在副本上（`/workspace/.tmp/r341-p5/sim/`，未触碰工作树）做全树替换 37 文件 / 496 处，结果：

| 探针 | 正树 | 沙箱 | 结论 |
|---|---|---|---|
| check-proto-compat-full | 六项数字 | **逐项相同**（仅行号漂移） | 子串判定对 `X.isHot()` 免疫 |
| check-modules-wiring | MODULE_WIRING_OK | 同 | ✅ |
| check-gift2133-unit | pass=69 | **pass=68 fail=1** | 正则 `if\s*\(\s*!isHot\(\)` 不认 `!P.isHot()` ⇒ 必须先改探针（AGENTS §3.4） |

结论：静态门禁安全（除 2133 一条正则），但**不等于可以一次改 459 处**——handler 体改动会打破 §4.1-7「逐字 0 差异」口径，所以仍按 G1 起步。

#### 22.2.6 路线与「不做的事」

| 步 | 内容 | 处数 | 风险 | 前置 |
|---|---|---:|---|---|
| G1 | 非 handler 体 → `P.isHot()` | 65 | 极低 | 4/4 回放 + 189/189 |
| G1.5 | 落库 `check-proto-adapter.mjs` + `ISHOT_RATCHET` 基线 459 | — | 低 | 无 |
| G2 | handler 体内 → `P.isHot()` | 394 | 中（撞逐字口径） | 用户裁定 + 4 探针改造 |
| G3 | A 类 → `hasResp/hasReq` 语义化 | 390 | 中高（`NO-isHot` 翻红） | G2 + 探针改造 |
| G4 | B 类 → `hasField/fieldsOf` | 56 | 中（coerce 静默丢键） | G3 + `SEND_KEY_DROP_*` 逐项对照 |
| G5 | C 类 → `flow('name', …)` | 11 | 高（业务分支） | 每处单独 commit + 专项探针 |

**不做**：用「注册期门控」（`registerHotOnly(msgId, handler)`）替代 330 处 handler 桩——它把空 ack 的发出时机从 handler 挪到 router 层，直接改登录期帧序，撞 22.4.3 的锚点风险。

**也不做**：把 `isHot` 改成 deps 注入。理由：`fubenpush.ts` 的 4 个默认参数在 `registerXxx` 之前就求值，注入会拿到 `undefined`；表开关是进程常量，直接 import 反而更安全。
### 22.3 全局状态与 store 写盘

#### 22.3.1 index.ts 顶层状态清单（6,061 行）

顶层绑定 68 条（9 `let` + 59 `const`），承载运行期状态 **22 条**：可写 16 + 只读/一次性 6。

| 域 | 条数 | 名单 |
|---|---:|---|
| 会话/连接 | 3 | `nextConnId`(614)、`liveCtxs`(5126)、`playerBuffs`(2410 WeakMap) |
| 场景与刷怪 | 1 | `aoiSeq`(2581) |
| 副本 | 3 | `fubenCache`(3635)、`fubenBossCache`(3661)、`fbAllocLedger`(5149，TTL 30min 不落盘) |
| 公会 / 活动计时 / 聊天 / GM | **0 / 0 / 0 / 0** | 状态都在存档与 `modules/*`；全服只有 2 个 `setInterval`（2588 ctx.playerTimer、2603 scene.aiTimer） |
| 其它/基础设施 | 15 | `world`(690)、`lastRawIds`(692)、`_zunXiangIds`(780)、`SKILL_MP_CACHE`(2353)、`SKILL_BUFF_CACHE`(2411)、`buffBySkillCache`(2412)、`skillDurCache`(2413)、`EMPTY0_SEEN`(5191)、`genericLogged`(598)、`flushOnExit`(5205，从未重赋值可降 const)、`wss`(5114)、`serverDeps`(5219)、`MODULE_REGISTRY`(5390)、`DISABLED_MODULES`(5408)、`EQUIP_COMPARE_PLACEHOLDER`(5120，**未 freeze**) |

**跨请求可变的共享状态 9 条**（并发/重登风险面）：`world`、`liveCtxs`、`fbAllocLedger`、`lastRawIds`（单槽跨连接：任何连接的 89/997 帧都会覆盖它，当前安全是因为「解析 → handler 首行 takeLastRawIds()」在同一同步 tick 内，一旦引入 await 就串号）、`nextConnId`、`aoiSeq`、`genericLogged`、`EMPTY0_SEEN`、`playerBuffs`。

**只写一次的配置缓存 7 条**（`_zunXiangIds`、`SKILL_MP_CACHE`、`SKILL_BUFF_CACHE`、`buffBySkillCache`、`skillDurCache`、`fubenCache`、`fubenBossCache`，合计约 40 行）：全是「读 data/config/*.txt → 建 Map → 命中即返回」，与 `core/items.ts:24`、`core/equiprandom.ts:25` 同构 ⇒ 可平移到 `core/` 做成同一套 lazyTable()，index 侧只剩 import。

#### 22.3.2 主战场不在 index.ts

`grep -rc '^let ' server/src` = **497 条模块级 `let`**，`grep -rn '^const .*new (Map|Set|WeakMap)'` = **134 条模块级容器**；分布前列：fuben_room 64、shared 54、combat_scene 50、bag_equip 48、guild 42、activity 37、shop 28、blacksmith 28；**index.ts 只剩 9 条**。

⇒ 结论：P5 若以「清理全局状态」为目标，index.ts 顶层只覆盖约 4% 的可变状态，96%（479/488）在 `modules/*` 里；治并发/重登脏值的主战场是模块级 `let`，不是 index.ts。

#### 22.3.3 store.ts 写盘实测

实现事实（`core/store.ts`，1024 行）：`DEBOUNCE_MS=1000`（`:835`）；`save()` 只调 `markDirty()`（`:922`）；`markDirty()` **若已有定时器直接返回** ⇒ 是「首个脏写起算的 1s 固定节流」，不是尾随 debounce；`flush()` = 全量 `JSON.stringify(this.data)`（`:958`，无缩进）→ `writeAsync(tmp)` → `renameAsync`，成功才清 dirty；失败保持 dirty 并重起 1s 重试；`flushSync()` 更新 `flushCount/lastFlushAt` 但**不更新 `lastFlushMs`**；`saveStats()`（`:1009`）**全仓无消费者**（故用 `--import` 打桩包 `World.prototype.flush` 取数）。

| 指标 | 实测 |
|---|---|
| `save()` 代码调用点 | **508 处 / 17 文件**（activity 73、bag_equip 62、shop 50、guild 49、gm 47、skill_talent 33、index.ts 27、fuben_room 27、blacksmith 26、misc 26、recharge_gift 24、combat_scene 22、social 18、task 18、auth 4、store 内部 1、savefix 1）；注释里的「506」已过期 |
| 存档规模 | 248,416 B；players 99.3%；**单角色 test1 228,903 B = 92.5%（2058 件道具）** |
| `JSON.stringify` 248KB | median **2.82 ms** / p95 2.94 / max 3.14（n=30）；`JSON.parse` 2.57 ms |
| 一次 flush（脚本等价，独立进程） | median **6.39 ms** / p95 66.4 / max 105.2（n=30）；分解：stringify 3.77 + writeFile 1.37 + rename 0.31 |
| 一次 flush（隔离服进程内压测） | median **24.7~25.2 ms** / p95 41.6~75.2（n=16/34）；**空闲单次 6.54 ms** |
| flush 次数 / save 次数 / 合并比 | 34 / 115 = **3.4:1**（另一轮 16 / 49 = 3.1:1） |
| 每次写盘字节 | 247,044 ~ 249,488 B |
| 尾部抖动来源 | rename 中位 0.31ms 但 p95 60~88ms（与数据量无关，是 fs 抖动） |

口径提醒：进程内的 25ms **包含 libuv/fs 排队**（同进程还在写 24MB TRAFFIC_LOG；事件循环 lag p50 仅 0.22ms），不能当 CPU 成本；CPU 成本看 stringify 3.8ms。`flushSync()` 不更新 `lastFlushMs`，量退出路径必须自己包一层。

#### 22.3.4 可选方向利弊（只分析，不选定）

| 方向 | 改动面 | 存档兼容风险 | 实测支撑的收益 |
|---|---|---|---|
| **a) 分片写**（按 PlayerRecord/Guild/Scene 拆多文件） | 4-6 文件 + 1 次格式迁移 | 高（多文件非原子；rechainGuilds 依赖 `allPlayers()` 活引用） | **低**：全量 2.82ms vs 单大角色 2.59ms（−8%）——大角色本身就是 92.5% 的体积；只有「改小角色」才从 2.82→0.17ms |
| **b) 脏标记 + 增量写**（现状已有 1s 节流） | 1-2 文件 | 中（漏标脏 = 静默丢档，比慢更严重） | **中**：①按角色脏集合只 stringify 脏子树（CPU 3.8→0.2ms，仍全量落盘）；②节流改「尾随 1s + 上限 5s」可降 flush 次数（当前 0.17 次/秒）；③压缩不划算（I/O 只占 1.4ms） |
| **c) node:sqlite** | 数据层重写（byId/allPlayers/auction 返回活引用 → 查询/缓存层） | 最高（迁移 + 双写验证 + identity map，否则等于重写 479 处模块直接改 `p.xxx` 的代码） | 当前规模**不成立**：Node 24.22 可用无需 flag，整世界单 blob 事务写 median 1.80ms，但**单角色行写反而 5.78ms**（commit/fsync 固定开销主导），端到端不会低于现状 6.4ms |

三者都不是本轮结论；选择取决于后续是否出现「多人 + 大背包」的真实规模数据（本机夹具 92.5% 体积集中在单角色，外推需重测）。

### 22.4 风险与门禁

#### 22.4.1 现有测试能兜住哪一类

| 改动类 | 现有兜底 | 强度 |
|---|---|---|
| deps 字段删除 / 下沉 | §4.1 G1-G5（strip 212/212、wiring modules=14、coverage 1065/1201 不变、refactor-map、proto-compat）+ G7 逐字 0 差异 + 各模块专项探针 | **强**：handler 表体逐字比对，任何「顺手改写」立刻红 |
| isHot 同义替换 | `check-proto-compat-full`（六项数字逐项对照）+ 4/4 回放 + 189/189 验收 + `npm test` 473 | **中强**：静态数字不变 + 帧序锚点；但「门控语义写错」只能靠 4/4 与探针 |
| isHot 语义化（A/B/C） | 同上 + `SEND_KEY_DROP_HOT/OLD` 逐项 | **中**：B 类错键会被 `coerce()` 静默吞掉，只有探针能看见 |
| store / 写盘 | 189/189（508 处 save 遍布所有模块）+ 各探针读 `WORLD_FILE` 对账 | **中**：只覆盖「写进去了」，不覆盖「写得多慢/丢没丢」 |
| 全局状态搬迁 | 189/189 + `tuoguanpersist`（重登持久）+ `check-*` 重登断言 | **中**：单连接场景强，并发场景无覆盖 |

#### 22.4.2 测试不足，必须先补（与 §21 对齐）

§21.18 已确立两条硬规则：探针切片必须 `anchor missing` 即红；新探针必须附「改坏锚点 ⇒ 必红」的反证。下面 5 项按同一纪律补：

| # | 缺什么 | 建议形态 | 反证 |
|---|---|---|---|
| 1 | 没有 deps 面探针（字段数/死字段/单模块字段） | `tools/check-deps-surface.mjs`（草案已跑通：`fields=153 dead=8 one_use=99 multi=46 refs=612`） | 把死字段加回 ⇒ `DEP_SURFACE_RED` |
| 2 | 没有适配层探针 | `tools/check-proto-adapter.mjs`（22.2.3 的 5 条 + `ISHOT_RATCHET` 459） | `hasResp` 恒 true ⇒ 红 |
| 3 | `saveStats()` 零消费者，写盘无回归网 | `tools/check-world-save.mjs`（行为测试：markDirty 合并、dirtyDuringFlush 补写、写失败重试、flushSync 计时）+ 验收里输出 flush p95 预算 | 把节流改 0 ⇒ 合并比断言红 |
| 4 | `lastRawIds` 单槽跨连接无测试 | `test/unit/rawids.test.mjs`：两个连接交错 89/997 帧，断言不串号 | 把 take 改成不清空 ⇒ 红 |
| 5 | 多连接并发写同一 PlayerRecord 无测试 | 行为测试：两条连接并发扣同一道具，断言总量守恒 | 去掉校验 ⇒ 红 |

#### 22.4.3 绝对不能动的锚点（改文本也要先跑 4/4 回放）

`index.ts:4497/4576`（S2C_49 版本信息，官服 +0.47~0.51s 锚点）、`:5106`（登录批/托管入口，relogin #7-#12 与 1902 #13 的帧位）、`:4719/4746`（托管 402/404 定时器 arm 点，先落盘 state=2 再推 402）、`:4939/4955/4959/4974`（S2C_4 扩展字段裁剪，缺键客户端直接 TypeError）、`modules/guild/index.ts:1691`（1992 进场帧族顺序）、`modules/fuben_room/index.ts:1905`（721 后逐行 722 的同源 4 个 int）。

另：`tools/check-gift2133-unit.mjs:166` 的正则必须先改（`/if\s*\(\s*!\s*(?:[\w.]+\.)?isHot\(\)\s*\)/`）再动 2133；**不许删断言**。跨服 42/43（`check-cross42-guard`）、1833 重复 handler、冻结族（魔盒/年兽/114-122/1795/779/724-725）本轮与 P5 均不碰。

### 22.5 P5 前三批拆分建议

| 批 | 范围 | 预计规模 | 验收口径 |
|---|---|---|---|
| **P5-1** deps 零风险清理（= 22.1.4 的 S1） | 删 8 个死 dep + 下沉 32 个零依赖单模块字段；落库 `check-deps-surface.mjs` | deps 153→113 字段 / 367→≈278 行；`index.ts` −233 行；模块侧 +230 行；1-2 个 commit | §4.1 七项全绿（G3 handlers 1065 / sends 1201 不变、G7 逐字 diff=0）+ `--expect-fields=113 --expect-dead=0` + `npm test` 473 + 189/189 + 4/4 回放 |
| **P5-2** isHot G1 + 适配层落地 | 新建 `core/proto-adapter.ts`（37 行）+ 65 处 `P.isHot()` 同义替换 + `check-proto-adapter.mjs`（含 ratchet 459） | 4 文件、+37 / 改 69 行、1 commit（探针 1 commit） | §4.1 七项 + `PROTO_COMPAT_FULL` 六项数字**逐项不变** + **4/4 回放**（登录帧序 17 处）+ 189/189 + `ISHOT_RATCHET 459` |
| **P5-3** 写盘可观测化 + 7 个配置缓存下沉 | `saveStats()` 接一个消费者（验收汇总行 / 退出日志）+ `tools/check-world-save.mjs` + 7 个懒加载缓存平移到 `core/lazyTable` | 约 6 文件、−40 行 index.ts、+1 探针、2 commit | §4.1 七项 + `npm test`（新增写盘行为用例）+ 189/189 + 4/4 回放 + 验收日志出现 `flush p50/p95` 实测值 |

后续（不在前三批）：P5-4 = deps S2/S3（小模块 + 背包域收口，`index.ts` 再 −700 行）；P5-5 = deps S4-S6（公会/副本/战斗域）；P5-6 = S7/S8 域接口与窄接口（纯类型）；isHot 的 G2-G5 需用户先裁定「是否允许改 handler 体」（会撞 §4.1-7 逐字口径）。

**P5 全程不依赖删除 OLD 分支**：适配层的 OLD 侧语义与今天 `isHot()===false` 逐字节一致，OLD 表冻结或删除都只是「A 类站点退化成恒定分支」，不需要重写方案。

### 22.6 r341 本批实际改动（只记录，不含设计）

- `tools/roadmap.mjs`：14 个已搬走文件的路径改到新位置，共 **21 处**（recharge 3、tbcgate 3、labourday 2、tbcrelive 2、actfuben 2，其余各 1）；随后重生成 `docs/ROADMAP.md` + `docs/github-issues/*.md`（32 行改动，逐行比对「只差路径与生成时间」）。
- 断言改动：**0 处**（roadmap 无测试断言，`--check` 仅比对生成物）。
- 门禁：`STRIP_TYPES_OK 212/212`、`MODULE_WIRING_OK modules=14`、`COVERAGE_GATE_GREEN handlers=1065 sends=1201`、`REFACTOR_MAP_OK`、`PROTO_COMPAT_FULL_OK blocked_signals=0`、`npm test 473/473`、`roadmap.mjs --check` = `ROADMAP_UP_TO_DATE`。
