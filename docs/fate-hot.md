# 命运序章 Fate（第 87 轮，16 号 C2S + 2 号只推）

## 这一族的形状

client-hot 里命运序章是**一个 Manager + 五个界面**：FateActManager.initData 连发 1521/1523/1533，
其余号都由界面点出来（签到 FateSigninView、棋盘 FateChessboardView、商店 FateShopView、
礼包 FateGiftView、秘宝 FateTreasureView、任务 FateDiceRewardDlg）。与上一轮英雄纪元最大的区别是
**本轮写真实存档**：签到天数、棋盘落点与次数、礼包/兑换已购数、任务状态、秘宝自选与已开箱都落在
server/src/store.ts 的 `PlayerRecord.fate` 上，重启后仍然成立（不再是一轮就忘的只读壳）。

## 消息表（HOT 表类型已核对 proto/hot/msgmap.json）

| 号 | 请求 → 响应 | 客户端调用点 | 服务端语义 |
| --- | --- | --- | --- |
| 1521 | 无 → QDInfo | FateActManager.initData / 签到界面 refresh | 7 档签到，awards[].state：1 未到 / 2 今日可领 / 3 已领 / 6 漏签可补（官服 20261123-1902 实测 6/6/2/1…）；loginDays = 已签天数；累计档在 leiJiAwards |
| 1522 | IntStrMsg{strValue:id,intValue:0 看广告} → IntStrs | 签到界面领取 / 看广告补签 | strs = 该档 FateSingInData.item 里拆出的奖励 id 列表；**同一天只能正常签一次**（signinLastDay），漏签档可补签但不占当日名额 |
| 1523 | 无 → QipanInfo | 棋盘 refresh | curIndex 1 基；list 每项 Int2Strs{id=棋盘格 id, type=已落该格次数} |
| 1524 | IntMsg{it} → IntMsg | 骰子按钮 it=1 普通骰 / it=2 定制骰面板 | **永远 code 0**，回 it=diceType；材料够才扣 I0120029 / I0120030 |
| 1525 | Int3Msg{it1:diceType,it2:落点 1 基,it3:是否绕圈} → （无） | 走格动画结束 | 落点写存档，回推 S2C_1525{it1,it2,it3}，绕圈 loops+1 |
| 1526 | Int2Msg{it1:惊喜格,it2:惊喜步数} → （无） | 惊喜格二次移动 | 位置再前进 it2，回空 ack |
| 1527 | 无 → NewYearInfo | 商店打开（FateShopView） | huodongdata = 22 档兑换 {strValue:档 id,intValue:已购}；ydcount=代币数 |
| 1528 | IntStrMsg{intValue:数量,strValue:档 id} → （无） | 免费档购买 / FateBuyDlg 付费档 | 扣代币 I0120032、发 awards、累加已购；空 ack |
| 1529 | IntStrMsg{it:1/2} → IntStrMsgList | 礼包页签 | 礼包1 6 档 / 礼包2 9 档，list={strValue:礼包 id,intValue:已购数} |
| 1530 | IntStrMsg{intValue:type,strValue:giftId} → （无） | 礼包购买 | 免费档（currPrice=0，限购 1）真发奖；付费档只置位不扣钱（客户端走充值） |
| 1531 | （只推）→ Int2Msg{it1,it2} | FateActManager 存 actOpenState/exOpenState | 1521 里补推，it1=it2=1 |
| 1532 | （只推）→ Accepttask | FateDiceRewardDlg 收到后重拉 1533 | 1534 领取成功时推，status=3（不亮红点） |
| 1533 | 无 → RobotAccepttask | 任务面板 refresh | 7 条 FateChessboardRwData 任务，status 1 未达成 / 2 可领 / 3 已领 |
| 1534 | IntStrMsg{strValue:taskId} → IntStrMsg | 任务面板领取 | 回 {strValue:id,intValue:status}，status=3；并推 1532 |
| 1535 | 无 → MibaoInfo | 秘宝界面 refreshView1/view2 | status 0 自选 / 1 开箱；mibaoZixuanId 已选清单、boxOpenIndex 已开箱号 |
| 1536 | IntsStrsMsg{strValue1..4,intValue1:轮次} → （无） | 自选四件后 next | **成功只推 S2C_1536 不回包**（客户端靠这条切界面并重拉 1535） |
| 1537 | IntMsg{it:轮次} → （无） | 重置按钮 | 清空自选回到 status 0，空 ack |
| 1538 | Int2Msg{it1:轮次,it2:箱号 1..16} → IdMsg{str:道具 id} | 点第 e 格开箱 | 扣 I0120031（按 singleRaffleCost 查该箱钥匙数）、记账、回所开道具 id |

## 四条载荷不变量（客户端不判空，缺字段直接 TypeError）

1. **1536 的成功回包不存在**：msgmap 里 1536 只有 req 类型，客户端 sendMsg 不等回包，只监听
   S2C_1536 且判 `0==code` 才清空自选并重拉 1535 —— 服务端必须 ctx.push(1536, ...)，只 ack 会让界面卡在自选页。
2. **1522 与 1538 的回调签名相反**：1522 是 `getPanelReward(t,e)`（t=code，e.strs 才是奖励），
   1538 是 `(t,e)` 里 t 读正文 t.str、e 才是 code。服务端正文错位会静默丢奖励面板。
3. **1523.list[].id 必须等于 FateChessboardData.id**：棋盘界面用 `i.list[t].id==config.id` 匹配，
   给别的 id 等于把该格的「已踩次数」文本丢掉。
4. **hdEndTime 一律字符串毫秒**（QDInfo/QipanInfo/NewYearInfo/MibaoInfo 都是 string），客户端统一 Number(x)/1e3。

## 与客户端一致的三条规则

- **骰子点数由客户端决定**：1524 只回 `it=diceType`，走格与落点由客户端算好后用 1525 上报，
  服务端只做「材料够不够 + 记账 + 位置推进」。所以 1524 永远 code 0，否则客户端不播动画。
- **秘宝自选的稀有度上限**：FateTreasureData.type 4/3/2/1 分别最多选 1/2/3/4 件（实现 `perType[t] > max(1,5-t)`），
  且 `lun > 当前轮次` 的档位锁死；轮次 1 时 1005/1009/1013/1014 是合法的一组。
- **单抽钥匙数按箱号阶梯**：FateConstantData.singleRaffleCost = 1,1;2,1;…;16,5（箱 1–4 各 1，5–8 各 2，9–12 各 3，13–16 各 5）。

## 诚实边界

- 棋盘只推进位置与踩格次数，**不发格子奖励**（FateChessboardData.awards 未结算）；惊喜格只加步数。
- 任务条件（每日签到 / 每日通关 2 次英雄副本 / 战力 / 累计充值）**不真实校验**：
  只有任务 1「每日签到」跟着 1522 置为可领，其余三条按战力阈值 0 判可领，充值类恒未达成。
- 礼包付费档（FateGift1 2–6 / FateGift2 2–9）只置已购、不扣钱不发奖；付费走客户端充值回调。
- 秘宝开箱只从已选自选里按 `sel[(idx-1)%4]` 发一件，不按 FateTreasureData 权重抽；开箱记录不跨轮次累积。
- 活动结束时间是进程内 now+14 天（FateConstantData 无活动 key），重启重新计时。
- 兑换/礼包/任务的已购与状态存 PlayerRecord.fate，是**单档**的；跨连接（同账号多连接）共享同一份存档。

## 复现

```bash
node tools/check-fate.mjs --unit
PORT=9100 PROTO_DIR=hot WORLD_FILE=server/data/world.json node --experimental-strip-types server/src/index.ts
PORT=9100 WORLD_FILE=server/data/world.json node tools/check-fate.mjs
node tools/check-coverage-hot.mjs && node tools/check-proto-compat-full.mjs
```
