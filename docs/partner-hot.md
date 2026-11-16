# 伙伴（助战）名单 —— HOT 944 / 945 / 946 / 947 / 948 + 1839 / 1840 / 1841

第 105 轮落地。这一族是「幻境战场」与「世界 Boss 试炼」**共用同一套 UI** 的助战面板：
客户端 HuanJingHuobanItem 按 `isWorldBoss` 决定发哪一组号，服务端的区别只是**队伍键**
（幻境按类型分 `hj:<幻境类型>`，世界 Boss 固定 `wb:0`）。

## 消息表

| 号 | 请求类型 | 响应类型 | 客户端调用点 | 服务端语义 |
| --- | --- | --- | --- | --- |
| 944 | Int2Msg{it1,it2} | Partners | HuanJingTiaoZhanDlg.refresh（it1=幻境类型, it2=层） | 回该类型的当前队伍（`pkTeamPayload`） |
| 945 | IdMsg{str} | Partners | HuanJingTiaoZhanDlg 点「伙伴」按钮（str=mapId） | 回候选名单（三名佣兵，与 1838 同构） |
| 946 | Int2Str2Msg | Partners | HuanJingHuobanItem 加入（strValue=伙伴 id, intValue=方案, intValue2=幻境类型, strValue2=mapId） | 入队并回该类型队伍；超上限 code=-1 |
| 947 | IntStrMsg | Partners | HuanJingHuobanItem 移出（strValue=伙伴 id, intValue=幻境类型） | 移出并回队伍；不在队里 code=-1 |
| 948 | Int2StrMsg | 无 resp | HuanJingHuobanItem 换方案（strValue=伙伴 id, intValue2=方案, intValue=幻境类型） | 只回 code；成功后推 199（场景 3） |
| 1839 | IntStrMsg | 无 resp | 同上，世界 Boss 分支（strValue=伙伴 id, intValue=方案） | 只回 code；成功后推 199（场景 4） |
| 1840 | IntStrMsg | 无 resp | WorldBoss 助战加入（strValue=伙伴 id, intValue=方案） | 入 `wb:0`；超上限（2）code=-1 |
| 1841 | IdMsg{str} | 无 resp | WorldBoss 助战移出（str=伙伴 id） | 移出 `wb:0`；不在队里 code=-1 |

配套读取方（不是本轮新增，但同一条链）：

- **1837** IdMsg{str=怪物 id} → Partners：参战队伍。**本轮起**若玩家用 1840 配过战灵队伍，就回
  `[自己, ...战灵队伍]`；没配过则沿用第 99 轮的按难度自动配人（`worldBossRoleNum`）。
- **1838** → Partners：候选名单，永远是全量佣兵（不受队伍影响），客户端 code=0 后才弹助战面板。
- **199** Int2StrMsg{intValue=方案序号, intValue2=场景, strValue=伙伴 id}：`PARTNER_SCENE` 幻境 3 /
  试炼 4，两个面板各自监听它刷新标签。

## 三条载荷不变量

1. **`skillPrograms` 必须与 `players` 同长同序** —— 客户端 `renderListItem` 直接按同一下标取
   `skillPrograms[i]`，长度不一致会读到 undefined 再 `.list` 抛异常。
2. **伙伴 id 只认 `rooms.partnerCatalog()` 里的三个**（rb-tf-1 铁卫 / rb-tf-2 游侠 / rb-tf-3 术士）。
   非法 id 一律 code=-1，不要静默入队：客户端拿到 id 会去 `roleInfo` 反查，查不到就崩。
3. **方案序号 1 基**（方案一 / 方案二），0 或 >9 一律 code=-1。

## 队伍模型

- 存档：`PlayerRecord.partnerTeams?: Record<string, string[]>`，键 = `hj:<幻境类型>` 或 `wb:0`，值 = 伙伴 id 数组。
  幻境**按类型分键**（类型 1 的队伍不会出现在类型 2 的面板里），世界 Boss 只有一个键。
- 上限：幻境 `PK_MAX_HJ=2`（HuanjingConst 没有伙伴上限字段，取与战灵一致的 2）；
  世界 Boss `PK_MAX_WB=2`（`shiJieBossData.txt` 的 `partnerNum=2`）。
- 重复加入同一个伙伴是**幂等成功**（顺手更新方案序号），不占第二个名额。
- 队伍里若是失效 id（未来换佣兵表），`pkTeamPayload` 直接跳过，不会发出读不到的 ViewPlayer。

## 一个实现坑（写给后来的轮次）

伙伴的 ViewPlayer **只能**走 `rooms.partnerPlayers()`：它给机器人补了 items / skills 等空壳。
用 `playerview.viewPlayerOf(partnerCatalog()[i], true)` 会直接崩在
`server/src/playerview.ts:67` 的 `p.items.filter(...)`（TypeError: Cannot read properties of undefined）。

## 诚实边界

- 伙伴是**固定三个合成佣兵**，不是真实玩家或真实宠物；战力 300/280/260 由 `partnerCatalog()` 写死。
- 方案（方案一 / 方案二）只保存序号，服务端**没有**真正的技能预设数据；200 SkillYuSheList 仍由第 81 轮的
  `fubenroom.skillYuShePayload` 提供固定内容。
- 队伍不参与实际战斗结算（世界 Boss 的伤害仍按玩家自己算），只影响面板展示与 1837 的参战列表。
- 幻境 / 世界 Boss 之外的场景（副本、组队副本、烤肉、竞技场）各有自己的伙伴号，本轮没有改动。

## 复现

- 单测：`node tools/check-partner.mjs --unit` → 43/43。
- 端到端：`PORT=9106 WORLD_FILE=... node tools/check-partner.mjs` → 51/51（连跑三遍幂等）。
- 覆盖门禁：`node tools/check-coverage-hot.mjs` → c2s 取值 526 / s2c 337（BASELINE 已上调到 526/337）。
- - 默认表 9100：`TALENT_STRICT=1 bash tools/regress.sh` → **regress: 40 passed, 0 failed**（日志 /workspace/.tmp/r48/regress2.log，docs/p2-regress.md 已重生成）。
- - 9100 HOT + 19100 OLD：`LOG_DIR=/workspace/.tmp/r48/logs2 bash tools/acceptance.sh` → **pass=77 fail=0 / ACCEPTANCE_ALL_GREEN**（日志 /workspace/.tmp/r48/acc2.log）。