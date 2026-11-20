# 帮派 BOSS 族审计：已下发、但不真实（第 217 轮）

> 口径来源：用户 R5「不为覆盖率编造数据：没有真实来源的状态、流水、客服码、运营文案一律不发」。
> 本文只做证据与方案，不改产品代码；结论落到三个选项，等用户拍板。

## 一、结论摘要

| 号 | 客户端语义 | 服务端现状 | 后果 |
| --- | --- | --- | --- |
| 274 | 打开帮派 BOSS 面板（`GuildBossDlg.onGetBossListData` 发 `C2S_274`，回调 `onShowBossList(t.bossInfo)`） | `server/src/index.ts:2224` 硬编码一条 `{ enable:1, myFreeCount:1, canQuick:0, sumDamage:0, myAwardStatus:0, mapId:'m1003', lefttimeBox:0 }` | 客户端每行 `ConfigManager.getData(GuildBossData, i.mapId)` 按 mapId 查表，而 `GuildBossData.txt` 的真实 mapId 是 `fbp001..fbp004`，`m1003` 查不到行 ⇒ 名称/等级/奖励等字段读空；配置里 4 个 BOSS 只显示 1 个假条目 |
| 271 | 面板里的两个付费入口：`button_costZijin` → `onOpenBossItem(1, mapId)`（帮派资金，cost1），`button_Diamond` → `onOpenBossItem(0, mapId)`（钻石，cost2），成功后 `onGetBossListData()` 重刷 | `server/src/index.ts:2225` 只把请求回显：`ctx.send(271, { intValue: d.intValue, strValue: d.strValue })`，日志写 `GUILD BOSS AWARD` | 不扣帮派资金、不扣钻石、不写任何台账，但回 code 0 ⇒ 客户端认为已开启挑战并重刷面板 |
| 272 | 点宝箱（`AwardNode` 激活时）发 `C2S_272{str:mapId}`，回调只判 code | `server/src/index.ts:1963` 调 `ssGuildBossRefresh(mapId)`，只校验 mapId 在 `MonsterPointData`（`m1003` 确实在）然后回 `{ str: mapId }` | 回显地图 id、不发箱子、不扣宝箱进度，但回 code 0 ⇒ 客户端认为领取成功 |
| 273 | 领奖：`1==myAwardStatus` 且 `weekJXNum >= awardsCondition` 时发 `C2S_273{str:mapId}`，否则 `showAward(B, s.awards)` | `server/src/index.ts:2229` 回显 `ctx.send(273, { str: mapId })` | 服务端既不校验 `weekJXNum`/`awardsCondition`，也不发 `GuildBossData.awards`，不写 `myAwardStatus` 台账 ⇒ 可无限「领取成功」 |
| 275/276/281 | 伤害榜 / 战报 / 角色详情 | `server/src/guildbossharm.ts:16-19` 明写诚实边界：伤害由「战力 + 公会等级 + 按 mapId/玩家 id 确定性抖动」合成，三处共用 `gbHarmFor()` | 数值非真实战斗结果（已在文件头标注，但协议上是真数据） |
| 277 | BOSS 地图页（`BangPaiBossMap{currHp, surplusBoxNum, boxNum, lefttime}`） | `server/src/copyscene.ts:312-334` 真读 `GuildBossData`，按帮派等级取 `<=` 等级的最高档（`guildBossRowFor`） | 本族里唯一有真实配置来源的号 |

一句话：**帮派 BOSS 面板能打开、能点、能「成功」，但服务端没有一处扣费、发奖或台账**；除 277 外全部是回显/硬编码/合成。

## 二、配置证据（数据其实在仓库里）

`server/data/config/GuildBossData.txt`：6 行 = 2 行表头 + 4 行数据，列顺序：

`id` `name` `level` `mapId` `url` `bossTid` `bossRid` `bossHp` `maxChest` `needDamage` `maxDamage` `maxDamageBuff` `awardsCondition` `awards` `cost1` `cost2` `box`

真实行样例（反引号分隔，节选）：

- `fbp001` 呼唤者拉格玛 level 2 mapId `fbp001` bossTid `G_bp001001` bossHp `1050000` maxChest `60` needDamage `4200000` awardsCondition `10` awards `11002,500;10002,10000;I0020005,20` cost1 `10000` cost2 `500`
- `fbp002` 猎食者阿尔加尔 level 2 bossHp `4500000` awardsCondition `15` cost1 `30000` cost2 `1000`
- `fbp003` 萨德亚·卡弗克 level 3 bossHp `7875000` awardsCondition `20` cost1 `40000` cost2 `1500`
- `fbp004` 鲁迪 level 4 bossHp `18000000` awardsCondition `25` cost1 `50000` cost2 `2000`

`box` 列是逐档宝箱内容（`7500,I0040025;…`，与 `maxChest` 60/80 对应）。

现成的真实读取点（说明表被正确解析过，不是坏表）：

- `server/src/copyscene.ts:312` 读 `GuildBossData.txt`，`guildBossRowFor(guildLv)` 按等级选档；
- `server/src/fubenpush.ts:466` `fpIsGuildBossMap(mapId)` 用第 4 列判断「是不是帮派 BOSS 图」（`server/src/index.ts:12004` 用它决定发不发 280）。

## 三、客户端契约（272/273 都只判 code）

- 274 回包字段：`bossInfo[]{ enable, myFreeCount, canQuick, sumDamage, myAwardStatus, mapId, lefttimeBox }`；面板 `renderItem` 用 `getData(GuildBossData, i.mapId)` 取 `name/lv/level/bossHp/awards/awardsCondition/cost1/cost2`，`myAwardStatus>=1` 切宝箱底图（`guild_boss_box4/box5`），`0==lefttimeBox` 时显示可领。
- 271 的 `intValue`：`1`=帮派资金（`setGuildZiJinlb(t, s.cost1)` 已把 cost1 显示出来），`0`=钻石（`cost2`）。回调 `0==e` 立刻 `onGetBossListData()`。
- 273：`1==myAwardStatus` 分支里先查 `weekJXNum >= awardsCondition`（不满足就 `showText(SCRIPTFANYI001612, awardsCondition)` 并 return），满足才发 `C2S_273`；`0==myAwardStatus` 分支直接 `showAward(B, s.awards)` 展示奖励预览。**条件校验只在客户端**，服务端目前不校验。
- `weekJXNum` 是真实数据：`server/src/guild.ts:107` `weekJXNum = (g.donate?.money ?? 0) + (g.donate?.gold ?? 0)`，即本周帮派捐献总额，不是编造值。

## 四、与 1054（装备合成）的区别：为什么这族没在上一轮直接修

1054 能当轮闭环，是因为三件事都在仓库内：合成表（`HechengData.txt`）、材料扣减口径、产物发放口径。帮派 BOSS 缺的是**状态**，不是表：

1. **伤害台账**：`sumDamage` 需要真实累计伤害，而服务端没有帮派 BOSS 战（竞技场 638 走 `resolveDuel` 只算胜负，不出逐段伤害；见 `docs/combat-replay-decision.md`）。合成伤害（275/276/281 现状）再拿去发奖，等于用编造数值换真奖励。
2. **开启/挑战扣费口径**：`cost1`（帮派资金）与 `cost2`（钻石）该扣哪一方、扣了之后 boss 状态怎么变（`maxChest` 60 档宝箱、`needDamage` 4200000 阶段伤害），仓库里没有第二处印证，属产品决策。
3. **领奖台账**：`myAwardStatus` 要落成「每个帮派 × 每档 BOSS 的领取记录」，`GuildRecord` 现在没有这个字段（`server/src/store.ts` 帮派结构只有 money/donate/lv 等）。

## 五、三个选项（等拍板）

**A. 最小真实化（不含伤害来源）**：274 改成读 `GuildBossData` 的 4 行（key 用真实 `mapId`）、271 真扣 `cost1/cost2` 并写开启台账、273 服务端复算 `weekJXNum >= awardsCondition` 后发 `awards`、`myAwardStatus` 入档；`sumDamage` 继续用 `gbHarmFor`（文档已声明的合成口径）并保留标注。改动面：`GuildRecord` 增字段 + 4 个 handler + 探针，属完整八步门禁的工作量。风险：奖励按合成伤害发放，仍需用户接受「伤害非真实」。

**B. 只对齐配置（零经济改动）**：只把 274 改成配置驱动的 4 行（真实 mapId/等级/BOSS 名），`sumDamage/myAwardStatus` 保持 0，271/273 暂维持现状。收益：面板能显示真实 BOSS 列表（当前 `m1003` 查不到配置行）；代价：271/273 的假成功仍在。

**C. 归档等战斗内核**：本族整体记为「已下发但不真实」，与 `question-10`（是否投入战斗内核）合并决策；内核落地后一次做全（真实伤害 → 宝箱 → 领奖）。收益：不产生半真半假的经济路径；代价：面板继续保持硬编码。

建议：**C 为默认**（与 R5 一致，避免用合成伤害发真奖励），若希望面板先正确显示，则先做 **B**，A 留到战斗内核之后再谈。

## 六、诚实边界

- 「274 让客户端读空配置」的结论来自代码路径（客户端 `getData(GuildBossData, i.mapId)` + 服务端硬编码 `m1003`），**未做真机/无头客户端截图验证**；客户端 `getData` 返回 null 时的具体表现（报错 or 空字段）未实测。
- 271/272/273 的「回显」判断来自 handler 全文（无扣减、无 `world.save()`、无发奖调用）；未做端到端抓帧验证。
- `GuildBossData.awards` 里的 `10002` 是否与「绑定钻石」同 id 语义、`11002` 为何种货币，未在其它表交叉印证，A 选项落地前需要再核。
- 本族 6 个号都**不在** ROADMAP 缺口里（都在下发集合内），所以不会影响覆盖率数字；这是质量问题而不是缺口问题。
