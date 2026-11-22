# 魔塔联动（MT，HOT 表 1681–1725）第 92 轮交付

> 客户端：`client-hot/MTManager.ts` / `MTSignedDlg` / `MTShopDlg` / `MTTaskDlg` / `MTChouJiangDlg` / `MTGiftDlg` / `MTPassDlg` / `MTFubenView`。
> 服务端：`server/src/mt.ts`（配置解析 + 存档 + 载荷 + 动作），`server/src/index.ts` 里 21 个 handler。
> 探针：`tools/check-mt.mjs`（`--unit` 120 断言 / 端到端 54 或 53 断言，两分支幂等）。

## 消息表

| 号 | 方向 | 类型 | 语义 |
| --- | --- | --- | --- |
| 1702 | C2S→S2C | 无 req → IntMsg | 活动开关。**只有 `it==1` 客户端才会批量拉 1681/1683/1687/1692/1721/1695/1685** |
| 1700 | S2C 推送 | IntMsg | `openVerNum`（本轮恒 0），决定 MTSignedData/MTPassData/MTAwardData 的 `verNum` 过滤 |
| 1681 | C2S→S2C | 无 req → QDInfo | 签到面板：`awards[].qdIndex=MTSignedData.day`，state 1 未开启 / 2 可领 / 3 已领 |
| 1682 | C2S→S2C | IntStrMsg → IntStrs | 领签到（intValue 0 每日 / 1 累计），回 `strs` 让客户端反查 item，服务端再补推 1681 |
| 1683 | C2S→S2C | 无 req → ZhanLingPanel | 战令面板：`list[].it1=MTPassData.id`、it2 免费档、it3 超级档、`zlHyd` 活跃度 |
| 1684 | C2S→S2C | Int2Msg → IntStrs | 领战令；**客户端只传 `it1=-1, it2=0/1`（档位）**，服务端自选第一个可领档 |
| 1685 | C2S→S2C | IntMsg → IntStrMsgList | 礼包红点：`list[]={strValue:MTGift1/2Data.id, intValue:已购次数}` |
| 1686 | C2S→S2C | IntStrMsg → IntMsg | 领免费礼包（`currPrice==0`）；付费档客户端走 `sendRechargeById` |
| 1687 | C2S→S2C | 无 req → MtGayDuiHuanInfo | 兑换面板；`ydAllcount` 必须是**背包兑换币实时数量** |
| 1688 | C2S 无 resp | IntStrMsg → — | 兑换（intValue 数量），成功后推 1687；**无 resp 类型，只能从原始帧读 code** |
| 1689 | C2S→S2C | IntMsg → IntMsg | 客户端无消费者（空转刷新信号），恒回 `it:0` |
| 1690 | C2S→S2C | IntMsg → ZhanLingPanel | 买活跃度（`it` = 缺口点数）；单价取 `MTConstData.buyHuoYueDu` 第一段（5），货币 10004 = 绑钻（`p.gold`） |
| 1692 | C2S→S2C | 无 req → RobotAccepttask | 任务列表；`id` 是字符串（`TH0010` 系），status 1 进行/2 可领/3 已领 |
| 1693 | S2C 推送 | Accepttask | 单条任务刷新（领奖后推） |
| 1694 | C2S 无 resp | IdMsg → — | 领任务奖 |
| 1695 | C2S→S2C | IdMsg → MtDayChouJiangInfo | 抽奖面板；`zhongJiangCount` **必须覆盖该池每一行**（客户端 `filter()[0].intValue` 不判空） |
| 1696 | C2S→S2C | Int2StrMsg → FuWenChouJiangRes | 单抽/十连（intValue 0/1）；成功后再推 1695 |
| 1697 | S2C 推送 | IdMsg | **门图广播**：`str` = `MTConstData.huodongfuben`（S_f1022）。`MTManager.dealMsg_1697` 播 `mt_chuansongmen` toast，`FubenView` 直接把它当 `menId` 并点亮 `menNode`（第 263 轮接通：魔塔 MATCH→REST 跃迁按公会扇出） |
| 1699 | C2S 无 resp | 无 req → — | 领累抽大奖（`drawCount` 门槛，默认 500） |
| 1704 | C2S→S2C | IntStrMsg → IntStrMsg | 累充礼包领取；**没有充值系统，恒 `code=-1`**（回真值不冒充成功） |
| 1705 | C2S→S2C | 无 req → RobotAccepttask | 累充礼包列表（表名 `MTLeiChongData`，仓库里是 `LeiChongData.txt`） |
| 1721 | C2S→S2C | 无 req → MTSearchForData | 机缘角色列表，**必须 3 条**（`MTFubenView` 直接读 `e[0..2].isSearchFor`） |
| 1725 | C2S→S2C | IdMsg → MTHgdInfo | 机缘面板；`xiansuoId` 必须是 `MTJiJieClueData.id`（'1'..'3'），`awards` 4 档 |

## 三条载荷不变量

1. **1702 必须回 `it:1`**：客户端 `MTManager.dealMsg_1702` 只有回 1 才批量拉后续 8 个号；回 0 会让整个活动面板停在未开启态。
2. **`hdEndTime` 是秒级时间戳字符串**（`activityOpenTimeData` 里 `mtliandong_all` 的 endtime，1778169600 量级）。客户端 MT 各面板不读这个字段，倒计时用 `SystemOpenData`，所以这里只保证「不是 0、不是毫秒」。
3. **`zhongJiangCount` 覆盖全池**：`MTChouJiangDlg` 对每行奖品做 `awardNumList.filter(t=>t.strValue==e.id)[0].intValue`，缺行即 TypeError，所以 1695 一律下发该池全部 28 行（ver0）。

## 存档与状态机

- 存档在 `PlayerRecord.mt`（`server/src/store.ts`），字段见 `server/src/mt.ts` 顶部 `MtState`：签到/累签/礼包购买次数/兑换次数/任务已领/战令已购与已领/活跃度/各池抽奖次数/中奖计数/累抽已领。
- 抽奖用确定性 LCG（`seed = draws*7919+12345`）按 `MTAwardData.weight` 加权，`changeCount` 限制单件可中次数 → 同一次抽奖结果可复算，探针能断言。
- 活跃度来源：签到 +50、兑换 +20/件、任务 +10、抽奖 +5/次；`1690` 用绑钻买。

## 诚实边界

- 抽奖不落「保底 / 罗马盘」等 `MTPoolData` 里的高级规则，只有 weight + changeCount；`luckyNum` 直接下发已抽次数（客户端会乘 `luckValue`）。
- 累充礼包（1703/1704/1705）没有充值流水支撑，`status` 恒 1、领取恒失败；`1703` 单条推送也没接（没有可推的状态变化）。
- 机缘段只做了结构性桩：1721 恒回 3 条 `isSearchFor=1`，1725 恒回 `haogandu=0` + 4 档 `state=0`。**1722 / 1724 / 1726 / 1727 / 1728 与 1711–1713 未接**，下一轮补齐（1727 还缺 `MTConstData.jieBangShiJian` 这一行，客户端不判空）。
- `1689` 恒空转；`1697` 已于第 263 轮接通真实业务（魔塔 `MATCH→REST` 跃迁按公会扇出 `{str: S_f1022}`，不要求 `ceng>=2`；1421 晋级弹窗才排它），老协议表无该号类型 ⇒ `isHot()` 门控。
- 活动时间窗口在本地已过期（`activityOpenTimeData` 到 1778169599），与神秘宝藏一致：**照常服务面板，不做时间闸**。

## 复现

```bash
node tools/check-mt.mjs --unit
PORT=9106 PROTO_DIR=hot PROTO_DROP_AUDIT=1 WORLD_FILE=<独立世界> node --experimental-strip-types server/src/index.ts &
PORT=9106 WORLD_FILE=<独立世界> node tools/check-mt.mjs
```
