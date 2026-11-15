# TBC 前夕活动（tbcqianxi）—— 17 号热更消息落地

本轮（第 89 轮）落地 TBC 前夕活动的签到 / 庆典通行证 / 礼包 / 兑换 / 年兽入侵 / 年兽排行 / 年兽木桩房，共 17 个消息号。
服务端实现：`server/src/tbc.ts`；handler：`server/src/index.ts`（`1481`–`1499` 段）；探针：`tools/check-tbc.mjs`（`--unit` 109 断言 + e2e 80 断言）。

## 一、消息表

| 号 | 请求类型 | 响应类型 | 客户端调用点 | 服务端语义 |
| --- | --- | --- | --- | --- |
| 1481 | 无 | QDInfo | TBCEveManager.initData / TBCEveSignView | 签到面板：`awards[].qdIndex` = TBCSignedData.day、`state` 1 未领 / 2 可领 / 3 已领 |
| 1482 | IntStrMsg{strValue:id, intValue:0/1} | IntStrs{id:int, strs} | TBCEveSignView 领取 | intValue 0 = 每日档（回 `id: 0`）、1 = 累计档（回该档数字 id） |
| 1483 | 无 | FundInfo | TBCEvePassDlg / TBCEveManager | `list[].it1` = TBCPassData.id、it2 普通档 / it3 高级档，0 未达成 / 1 可领 / 2 已领 |
| 1484 | Int2Msg{it1:-1, it2:0/1} | IntStrs | TBCEvePassDlg 一键领取 | 一次领完该档所有达标未领档位，`id` = 档位序号（int） |
| 1485 | IntMsg{it:补的点数} | FundInfo | SpringBuyVitDlg | 按 TBCConstData.buyHuoYueDu 首位（2 绑金/点）扣费后回新面板 |
| 1486 | IntMsg{it:0 普通/1 付费} | IntStrMsgList | TBCEveGiftDlg / TBCEveManager 红点 | `list[].strValue` = 礼包 id、`intValue` = 已购次数 |
| 1487 | IntStrMsg{intValue:type, strValue:giftId} | IntMsg{it:已购次数} | TBCEveGiftDlg 领取 | 只结算 `currPrice == 0` 的免费档，其余回 -1（付费走充值） |
| 1488 | 无 | NewYearInfo | TBCEveExchangeDlg / TBCEveRevelryView | `ydAllcount` = 背包庆典币（I0120026）、`ydcount` = 今日已换、`huodongdata[].strValue` = 兑换 id |
| 1489 | IntStrMsg{intValue:数量, strValue:id} | 无（空 ack） | TBCEveExchangeDlg / TBCEveBuyCountDlg | 数量 <= 0 视为 1，按 buyNum 与今日上限双向截断，扣庆典币 |
| 1490 | 无 | IntMsg | 客户端未直接发（年兽结算推号） | 回 `{it:0}` 空壳，避免客户端取 null |
| 1491 | 无 | NianShouInfo | TBCEveRuQinDlg / LikeDaoYingMapManager | `donate` / `nianshouHp` 是百分比、`remainingTime` 与 `time` 是毫秒、`timeType` 由活动第几天推阶段 |
| 1492 | 无 | 无 | TBCEveRuQinDlg 进副本 | 只回空 ack（计入 enterCount） |
| 1493 | IntMsg{it:道具个数} | IntMsg{it:新百分比} | TBCEveRuQinDlg 捐献 | 1 个 = 1%，消耗 I0120025×1 回 I0090111 |
| 1494 | 无 | ArenaRankInfo | TBCEveRankDlg / TBCEveRuQinDlg 排行 | 9 条确定性合成榜 + myRank，`maxRank` = 100 |
| 1497 | IntMsg{it:3} | MzTeam | TBCEveRuQinDlg 木桩房 | 复用 `fubenroom.ts` 的木桩队伍内存态，客户端本地补 mapId=fns002 |
| 1498 | Int2StrMsg{intValue:3, intValue2:技能序号, strValue:伙伴 id} | MzTeam | LikeDaoYingMapManager / FubenHuobanItem | 加伙伴，未知伙伴回 -1 |
| 1499 | IntStrMsg{intValue:3, strValue:伙伴 id} | MzTeam | LikeDaoYingMapManager / FubenHuobanItem | 移除伙伴 |

## 二、载荷不变量（客户端不判空，破一条就崩或错位）

1. **`IntStrs.id` 是 int32 不是字符串**：`{id:'0'}` 会让 `encode S2C_1482 failed: verify IntStrs: id: integer expected` 整帧丢失，表现为「领取无回包」。每日档回 `0`、累计档回该档数字 id、通行证回档位序号。
2. **`FundInfo.list[]` 的 it1 必须是 TBCPassData.id 原值**：客户端的 `p.getData(TBCPassData, t.it1)` 用来取奖励串，写序号会取错档。
3. **`NewYearInfo.ydAllcount` 是从背包实时数出来的庆典币**，不是存档余额；客户端拿它直接做「够不够换」判断。
4. **`NianShouInfo.remainingTime` / `time` 是毫秒**（客户端 `startTimer(remainingTime)`），而 `activityOpenTimeData.txt` 里的 endtime 是秒——两者不能混用。
5. **`MzTeam` 只带队伍视图（`playerInfo[]` / `leaderId` / `time` / `mzId`）**，房号、地图、是否已开打全由客户端本地补齐；服务端 1497/1498/1499 三个号必须回同一份 `mzTeamPayload(p)`，否则界面在加/删伙伴后跳回旧状态。

## 三、阶段与时间模型

`TBC_ANCHOR_MS = Date.UTC(2025,0,1)`，`TBC_WINDOW_DAYS = 14`：以固定锚点切 14 天一轮，`tbcWindow(now)` 给出 `{start,end,day,left,endSec}`，活动期内的存档随周期滚动重置（`tbcStateOf` 检测 `anchor` 变化即清空）。
`tbcStageOf(day)` 把 14 天映射到 6 个 `TimelineType`：1–3 天 → 0（首次捐献）、4 天 → 1（首杀年兽）、5–6 天 → 2（年兽休整一）、7–9 天 → 3（二次捐献）、10 天 → 4（二次击杀）、11–14 天 → 5（休整二）。客户端在 `timeType == 2 || == 5` 时不显示血量条。

## 四、客户端语义定案

- `TBCEveSignView.refreshPro` 用 QDInfo.loginDays 显示「已签到 N 天」；`getStatus(day)` 按键 `qdIndex` 精确匹配，`getStatus1(id)` 走宽松 `id == t`，缺省都返回 1（未领）。
- `TBCEvePassDlg` 的普通/高级两列读取同一份 list 的 it2 / it3，`1484` 只申请一列（it2 0/1），服务端一次把该列所有达标档位发完，客户端靠 `strs.length` 播领奖动效。
- `TBCEveGiftDlg` 购买前会判断 `currPrice > 0`，付费档走充值回调（不发 1487），所以服务端把 1487 严格限制在免费档。
- `TBCEveExchangeDlg` 的状态是自己算的：`buyNum == -1` → 1（不限购）、`intValue < buyNum` → 2（免费）或 1（付费）、否则 3（售罄）。服务端只需保证 `intValue` 是「已购次数」且不超过 `buyNum`。
- `TBCEveRuQinDlg` 的捐献进度条 `progress = donate / 100`，文字拼 `donate + '%'`；`enterCount` 只用于红点。
- 木桩房伙伴 id 必须是 `partnerCatalog()` 里的 `rb-tf-1/2/3`，客户端按 id 去本地伙伴表取头像与技能。

## 五、诚实边界

- 活动窗口是**固定锚点滚动 14 天**，不是读 `activityOpenTimeData.txt` 的真实开闭时间（表里 tbcqianxi 的 opentime/endtime 只用于客户端入口倒计时）。
- 年兽 BOSS 本体未做：1491 的 `nianshouHp` 是「已扣血量百分比」的确定性推演（每次进入 -25），没有真实战斗结算。
- 排行榜是确定性合成榜（自己 + 8 个假玩家，按 score 降序重排），没有跨连接真实排名。
- `1490` 是客户端未直接调用的结算推号，服务端只回空壳；真实结算帧留给后续轮次。
- 木桩房复用 `fubenroom.ts` 的木桩队伍，**不占**大秘境房间表，因此两个活动同时开木桩会共享同一支队伍。

## 六、复现

```bash
# 单测（纯逻辑，不需要服务端）
node tools/check-tbc.mjs --unit
# 端到端（隔离服，world 需给 test1 种入 I0120026:500 / I0120025:50）
PORT=9108 PROTO_DIR=hot PROTO_DROP_AUDIT=1 WORLD_FILE=/workspace/.tmp/tbc89/world.json \
  node --experimental-strip-types server/src/index.ts
PORT=9108 WORLD_FILE=/workspace/.tmp/tbc89/world.json node tools/check-tbc.mjs
```

验收口径见 `tools/acceptance.sh` 的 `tbc` / `tbc_unit` 两项。
