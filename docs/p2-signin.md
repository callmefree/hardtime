# 签到系统（两套）

游戏里有**两套**签到，配置和消息都不一样，容易混：

| | 福利→签到 | 春节→签到 |
|---|---|---|
| 客户端 | `QianDaoView.ts`（福利面板「签到」tab） | `SpringSignedDlg.ts` |
| 消息 | `C2S_451` / `452` / `453` | `C2S_731` / `732` |
| 配置 | `QianDaoDayRewardData.txt`（31 天，按 `qi` 期数过滤）+ `LeiJiRewardData.txt`（3/6/10/20/30 天累计） | `SpringSignedData.txt`（7 天×2 套 verNum）+ `SpringSignedAwardData.txt` |
| qdIndex 语义 | **day**（第几天） | **day** |

## 协议

```
C2S_451（空包）        → S2C_451 QDInfo{loginDays, difday, awards[{qdIndex,state}], leiJiAwards[{id,state}]}
C2S_452 IntStrMsg{strValue:每日id, intValue:0 正常/1 补签} → S2C_452 IdsMsg{strs:[id]}
C2S_453 IdMsg{str:累计id}  → S2C_453 IdsMsg{strs:[id]}
```

春节那套：

```
C2S_731（空包）→ S2C_731 QDInfo
C2S_732 IntStrMsg{strValue:id, intValue:0 每日 / 1 累计} → S2C_732 IntStrs{id:0|1, strs:[id]}
```

`state`：**3 已领 / 2 可领 / 1 未到**。客户端 `getStatus()` 找不到就返回 1，所以漏发条目不会崩，只是永远灰着。

## 服务端实现

`server/src/signin.ts`：
- `parse(file)` 统一解析 `id\`day\`item\`...`，`item` 列按 `;` 拆、每段 `tempId,count`。
- `signDaily()/signTotal()/maxSignDay()`（春节），`qdDailyRows(qi=1)/qdTotalRows()`（福利）。
- `dailyState(row, loginDays, claimed)` / `totalState(...)`。

`index.ts`：
- 登录时按自然日累加 `loginDays`（`lastLoginDay` 同日不重复计），日志 `SIGN LOGIN day=N`。
- `451 / 452 / 453 / 731 / 732` 五个 handler；领奖走 `grantSignItems(ctx,p,row)`（`10002/10003/10004` 进钱包，`I…`/`F…` 走 `addItemToBag`），领完补推一帧 451/731 刷新红点。

## 踩坑

- **`verNum` 双份行**：`SpringSignedData` 里 `1..7` 是 `verNum=0`、`1001..1007` 是 `verNum=1`，同一 day 出现两次。客户端 `getAllData()` 全量读，所以两套都会渲染（14 格）。我们按 id 领取，两套互不影响；`LeiJiRewardData` 没有这个问题。
- **`ErrorMsg.param` 是 `repeated string`**：`param: ''` 会 verify 失败、整帧被丢，表现是「点了没反应」。已把全仓 30 处改成 `param: []`。
- **福利签到和春节签到的响应类型不同**：452/453 是 `IdsMsg{strs}`，732 是 `IntStrs{id,strs}`，写反了客户端读 `e.strs` 还算能跑，但 `id` 会缺。
- `net_qiandaolunshu`（期数）决定每日那 31 条配置取哪一套；我们没发这个属性，客户端默认 1，正好对上 `qi=1` 的行。

## 验证

```
QD INFO days=4 daily=4 total=1
QD CLAIM id=meiri_reward_1 day=1 items=10002x300
QD TOTAL id=1 day=3 items=10002x2000
QD INFO days=4 daily=3 total=0        ← 领完红点消失

SIGN INFO days=4 daily=7 total=2      ← 春节那套（14 格 + 4 个累计）
SIGN CLAIM kind=0 id=2 day=2 items=I0120058x50,I0020001x20,10004x20
SIGN CLAIM kind=1 id=1 day=3 items=...
```

真机（福利 → 签到 tab，`(731,1534)`）：标题「签到」、`累计签到 4天`、第 1–4 天打绿勾、第 5 天起灰、底部累计进度条走到 3 日且打勾，金币 9.8万 → 10万。探针 `tools/probe-qd.mjs`、`tools/probe-sign.mjs`、`tools/probe-sign2.mjs`。
