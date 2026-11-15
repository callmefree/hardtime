# 英雄纪元 heroJiYuan（第 86 轮，14 号 C2S + 2 号推送）

## 这一族为什么能一次吃完

client-hot 里英雄纪元是**一个 Manager + 六个界面**的结构：heroJiYuanManager.initData 一次性连发
1541/1545/1547 + 1543{it:0} + 1543{it:1} + 1550{it:1} + 1550{it:2}，其余号都由具体界面点出来。
所有载荷都是「配置表直读 + 只读状态」，没有棋盘/回合状态机，所以 14 个 C2S 号一次建模即可
（对比：同样在 1525–1549 桶里的 Fate 命运棋盘有骰子路径/秘宝自选/回合数，留下一轮）。

## 消息表（HOT 表类型已核对 proto/hot/msgmap.json）

| 号 | 请求 → 响应 | 客户端调用点 | 服务端语义 |
| --- | --- | --- | --- |
| 1541 | 无 → QDInfo | Manager.initData / 签到界面刷新 | 签到表 7 档，state=1 未达成，hdEndTime 毫秒字符串 |
| 1542 | IntStrMsg{strValue:id} → IntStrs | SignedView 领奖 / 看广告路径 intValue:0 | strs = 该档在 HeroJiYuanSignedData 里的 id |
| 1543 | IntMsg{it} → IntStrMsgList | GiftView / Manager.initData 各一次 | it=0 Gift1Data(6 行)、it=1 Gift2Data(9 行) |
| 1544 | IntStrMsg{intValue:type,strValue:giftId} → **IntMsg** | GiftView 购买 | 响应只有 it，客户端只判 code |
| 1545 | 无 → SCInfoList | ShopDlg 打开 | limitlist = 15 个 shopId，type 当已购数 |
| 1546 | IntStrMsg{intValue,strValue} → Int4StrMsg | ShopDlg / BuyView 购买 | intValue = 买到的数量，0 = 商品不存在 |
| 1547 | 无 → HeroJiYuanGoldInfo | GoldView.getNewData(0) | 奖池 + 4 条每日任务（status=1） |
| 1548 | 无 → HeroJiYuanRankInfo | GoldView.getNewData(1) | 3 名机器人 + 自己，myRank=4 |
| 1549 | IntMsg{it} → IdsMsg | EggsView 抽奖（it=1 牛蛋 / 2 龙蛋） | strs = 每组第一颗蛋，去重后 3 颗 |
| 1550 | IntMsg{it} → HeroJiYuanCollectInfo | EggsView 打开 / 抽奖后重拉 | 牛蛋 6 组、龙蛋 8 组，每组 status=1 |
| 1551 | IdMsg{str:组id} → （无） | EggsView 领取 | 空 ack（msgmap 里没有 resp 类型） |
| 1552 | 无 → NewYearInfo | ExchangeView 打开 | huodongdata = 27 个兑换 id + 已购 0 |
| 1553 | IntStrMsg{intValue,strValue} → （无） | ExchangeView / BuyView 兑换 | 空 ack |
| 1556 | IdMsg{str:taskId} → （无） | GoldView 领任务 | 空 ack + 补推 1555 |
| 1554 | （只推）→ Int2Msg{it1,it2} | Manager.dealMsg_1554 存 actOpenState/exOpenState | 1547 里补推，it1=it2=1 打开兑换页 |
| 1555 | （只推）→ Accepttask | Manager.dealMsg_1555，status==2 才置 taskRedPoint | 1556 里补推，status=3（不亮红点） |

## 三条载荷不变量（客户端不判空，缺字段直接 TypeError）

1. **QDInfo.awards[].qdIndex 必须等于 HeroJiYuanSignedData 的 id**：SignedView 用
   getStatus(i.id) 反查 awards，返回 undefined 时才兜 ?? 1。
2. **时间字段单位看 proto 类型**：QDInfo.hdEndTime / IntStrMsgList.hdEndTime / NewYearInfo.hdEndTime
   是 **string**（回毫秒字符串，客户端 Number(x)/1e3）；HeroJiYuanGoldInfo.endTime /
   HeroJiYuanRankInfo.endTime 是 **int64**（回数字，回字符串会在编码期 verify 失败）。
3. **扭蛋的蛋 id 在 HeroEggGroupData 的 iconId 列**（值是 "蛋id,权重;" 串），comb 列只是箱子归属
   （comb=1 六组牛蛋 / comb=2 八组龙蛋）。EggsCollectList.id 必须是**组 id 字符串**，
   list 里每项是 IntStrMsg{strValue: 蛋 id, intValue: 可抽数}。

## 与上一轮（活动中心）的差异

活动中心的三套换皮活动是「state 恒 1、不写存档」，英雄纪元多了一层**推送**：1547 里补推 1554、
1556 里补推 1555，这样客户端的兑换页签与任务红点在单连接下也能走完整流程。这两条推送是
msgmap 里只有 resp 类型的号，服务端用 ctx.push 走 encodePush 编码。

## 诚实边界

- **只读**：签到领取（1542）、礼包购买（1544）、商店购买（1546）、扭蛋领取（1551）、兑换（1553）、
  任务领取（1556）都只回 code 0，不扣钱、不发道具、不写玩家存档，重启无副作用。
- 签到 state 恒 1（未达成）→ 签到界面不亮红点；礼包/商店已购数恒 0 → 全部可买；
  扭蛋可抽数恒 1、抽奖结果是确定性的「每组第一颗蛋」。
- **活动结束时间是合成的**：activityOpenTimeData 里没有英雄纪元的活动 key，进程内固定
  now + 7 天（毫秒），重启会重新计时。
- 1548 只有 3 名写死机器人 + 自己，不跨连接排名；1549 不扣扭蛋券。
- 同桶的 Fate 命运棋盘（1521–1538，16 号：棋盘/骰子/秘宝自选/回合）留下一轮。

## 复现

```bash
node tools/check-herojiyuan.mjs --unit
PORT=9100 PROTO_DIR=hot WORLD_FILE=server/data/world.json node --experimental-strip-types server/src/index.ts
PORT=9100 WORLD_FILE=server/data/world.json node tools/check-herojiyuan.mjs
node tools/check-coverage-hot.mjs && node tools/check-proto-compat-full.mjs
```