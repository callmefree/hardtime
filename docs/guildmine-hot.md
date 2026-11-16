# 公会矿场（KuangChang / GuildMine）HOT 表契约 — 第 95 轮

客户端入口：`GuildBossDlg.onReqKuangInfo`（1981 + 2017）→ `GuildMineContDlg`（主面板）→ 报名 / 排行 / 赛程 / 名人堂 / 战场入口。
服务端实现：`server/src/guildmine.ts`（配置、周期、存档、11 个载荷构造器）+ `server/src/index.ts` 的 11 个 handler。

## 十一号消息表

| C2S | 请求类型 | S2C | 响应类型 | 服务端语义 | 客户端消费者 |
|---|---|---|---|---|---|
| 1981 | 无 | 1981 | GuildMineInfo | 主面板：phase / closeTime / 报名态 / 5 个日期槽 / 公会榜 / 战场地图 id | GuildMineContDlg.refresh、GuildBossDlg.onShowGuildKuang |
| 1982 | IntMsg{it} | 无 | — | it:0 报名（发 weekSignupReward，每周一次）/ it:1 取消报名（限 cancelSignupCount 次） | GuildMineContDlg 报名 / 取消按钮 |
| 1983 | 无 | 1983 | GuildMineScheduleInfo | 4 个周赛各一份公会榜 | GuildMineScheduleDlg |
| 1984 | IdMsg{str} | 1984 | GuildMineRankList | 公会榜（str 是日期槽毫秒串，仅回显） | GuildMineRecordDlg type=1 |
| 1985 | IdMsg{str} | 1985 | GuildMinePlayerRankList | 个人榜 + myRank（榜内必含自己） | GuildMineRecordDlg type=2 |
| 1986 | 无 | 1986 | GuildmineSignUpPlayerInfo | 本周已报名成员的 ViewPlayer | GuildMineSignMemberDlg |
| 1987 | IdMsg{str} | 1987 | IdMsg{str} | 战场入口：回战地地图 id（周赛 cczdz1001 / 月赛 cczdz1002） | GuildMineLoginRemindDlg → HexGameManager.showDlg |
| 2015 | 无 | 2015 | GuildMineHofInfo | 赛季名人堂：eventName / awardStatus(0 未达成、1 可领、2 已领) / guildList | GuildMineHofDlg |
| 2016 | IdMsg{str} | 无 | — | 领赛季奖励（mingrentang）→ 客户端收 code 0 后自己重发 2015 | GuildMineHofDlg |
| 2017 | 无 | 2017 | IdsMsg | 赛季列表（S<yyyy>_<mm>，最新在前） | GuildManager.getKuangSeasonList() |
| 2018 | 无 | 2018 | IdsListMsg | 与 1981.timeList 同长同序的技能 id 列表 | GuildMineContextDlg |

## 三条载荷不变量（违反即崩或静默失效）

1. **时间字段一律是「秒」**：`closeTime` 与 `timeList[].time` 都按秒下发。客户端 `new Date(1e3*t.time)` 与 `startTimer(1e3*(Number(t)-getSvrTimeSecond()))` 直接换算，毫秒会让倒计时变成数万年。
2. **`guildList[].serverId` 必须是 `sN` 形态**：`GuildMineContDlg` 走 `i.serverId.match(/s(\d+)/)[1]` 且不判空，裸 `1` 会抛 TypeError（与第 80 轮公会战同一条坑，`normView()` 统一处理）。
3. **名次表与公会榜必须含自己**：`GuildMineRecordDlg.refresh` 对 `rankList.find(selfId)` 与 `guildList.find(selfGuildId)` 都不判空；公会榜挤不进前 5 时由服务端顶掉最后一名（不撑长榜单），个人榜保证自己那一行存在。

## 周期模型（本地确定性）

官方排期表缺失，用固定锚点推算：

- 锚点 `CYCLE_EPOCH = Date.UTC(2026, 0, 5, 5, 0, 0)`（周一 05:00）。
- 每周：周一 05:00 开报名 → 周六 12:00 报名截止（`phase=1`）→ 周六 12:00-20:00 待开战（`phase=2`）→ 周六 20:00 开战 30 分钟（`phase=3`）→ 周结束前 `phase=4`。
- 报名窗口只有 `phase=1`；窗口外的 1982 按设计回 `code=-1`。
- 月赛槽：当月最后一个周日 20:00（已过则取下月），`timeList` 里 `type=2` 的那一条；客户端 `timeList.filter(2==type)[0]` 不判空，所以**必须永远有且只有一条**。
- `timeList` = 未来 4 个周赛（`type=1`）+ 1 个月赛，`isNextGame=1` 标第一个未结束的槽。

## 配置表

- `KuangChangConst`：`joinCondition=5,150000,20`（人数 / 总战力 / 捐献）、`weekSignupReward=I0010007,2`、`cancelSignupCount=10`、`weekMapId=cczdz1001`、`monthMapId=cczdz1002`、`recoverBag=136;137;138;139`、`mingrentang=I0010007,1`。
- 数组类型串约定：`array;,` 先按分号切、再按逗号切（实现 `gmNested()`）。
- `KuangChangTime` / `KuangChangSkillData` 在仓库与客户端缓存里都**没有数据行** —— 见「诚实边界」。

## 诚实边界（本轮明确不做）

1. **Hex 矿场战场未实现**：`1988/1989/1990`（GuildmineBuilding / GuildMineMapTypeMsg）、`2012/2013/2014`（HexJieSuanDlg 结算、HexRankDlg）、`2019/2020/2021`（HexSkillSelectDlg）、`2022` 与六边形地图渲染（HexGameManager / HexBattleView / HexRenderer / HexMapLoader 等 60+ 模块 + 地图数据）本轮不承载；1987 只做入口回显，进战场后没有服务端对局。
2. **`KuangChangTime` 缺表**：`GuildMineScheduleDlg.initEvent` 的 `getAllData(KuangChangTime).filter(...)` 与 `GuildMineHofDlg` 的 `.find(...)` 都不判空，客户端打开这两个子面板会抛 TypeError；属上游配置数据缺陷（与第 89 轮宝石头饰同类），服务端无法绕过，1983 / 2015 仍按契约下发。
3. **对手是合成数据**：公会榜 / 个人榜用 FNV-1a 哈希按 `id|weekKey` 生成确定性分数，跨连接、跨重启稳定，但不是真实跨服对局结果。
4. **报名奖励与取消次数有存档**：写进 `PlayerRecord.guildMine`（`week` / `cancelWeek` / `cancelNum` / `awardWeek` / `hof`），奖励走 `grantSignItems`，跨重启保留。

## 复现

    node tools/check-guildmine.mjs --unit                       # 76 断言，不起服务
    PORT=9106 WORLD_FILE=/workspace/.tmp/gm95/world.json \
      PROTO_DIR=hot node tools/check-guildmine.mjs              # e2e，45 或 56 断言（按 phase 分支）
    node tools/check-coverage-hot.mjs                           # BASELINE 415 / 262
    bash tools/acceptance.sh                                    # 57 项
