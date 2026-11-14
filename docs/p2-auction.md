# 拍卖行（163/171/164/166/161/162/169/170）

## 协议（`client-js/AuctionManager.ts` + `client-js/AuctionBuyItem.ts`）

| 客户端动作 | C2S | 请求体 | 响应 | 说明 |
|---|---|---|---|---|
| 打开「购买」页 | 163 | `PMSearch` | `PaiMaiList` | 客户端只用 `pmList` + `totalCount` |
| 单件详情 | 171 | `PMSearch{itemId}` | `PaiMaiList` | 弹 `AuctionBuyDlgUI` |
| 上架 | 164 | `AuctionShelvesReq` | `PaiMaiList`（我的出售） | 结果用「我的出售」列表回 |
| 我的出售 | 166 | `IntMsg{it:1}` | `PaiMaiList` | |
| 下架 | 161 | `IdMsg{str:挂牌id}` | `PaiMaiList` | 物品退回背包 |
| 购买 | 162 | `AuctionBuyReq{str:挂牌id}` | **无配对响应** | 靠 `S2C_10` + 重拉列表刷新 |
| 成交记录 | 169 | 空 | `RecordsList` | |
| 上架建议价 | 170 | `IdMsg{str:tempId}` | `SJShowReq` | `sendMsgCallBack`，**必须回显 uuid** |

`AuctionInfoRes{id,type(0金币/1钻石),buy(单价),date,GSdate(>0=公示期只能看),sellerId,item(ItemInfo),count,ItemId}`。

## 实现

- `server/src/auction.ts`：`loadAuctionSeeds()` 读 `server/data/auction.json`（6 件种子：新兵链甲外套 1200 金 / 新兵大剑 900 金 / 初级治疗药水×5 300 金 / 黑铁残片×20 200 金 / 黯淡勇士之戒 50 钻 / 团本券×3 80 钻）；`listingInfo()` 把挂牌转成 `AuctionInfoRes`。
- 挂牌表落 `world.json` 顶层 `auction`（`store.ts` 新增 `auction()/setAuction()`），玩家自己的挂牌 id 记在 `PlayerRecord.auctions`。
- handler：
  - `163/171` 浏览：排除自己的挂牌，按 `itemId` 过滤、每页 6 条。
  - `164` 上架：按 `uuid` 或 `(itemX,itemY)` 找背包物品 → 扣数量 → 推送 `S2C_10.delList` → 写挂牌 → 回「我的出售」。
  - `161` 下架：移除挂牌 → `addItemToBag` 退回 → 回「我的出售」。
  - `162` 购买：校验货币（`currency` 0→`money`、1→`gold`）→ 扣款 → `addItemToBag` → 推 `S2C_11` + 重推 `S2C_163`。
  - `170` 建议价：`{moneyPrice:1000, goldPrice:100, GSdate:0}`。

## 验证

`tools/probe-auction.mjs`（假客户端全链路）：

```
-> C2S_163 ...                                <- S2C_163 total=6 first=F01000022@1200
-> C2S_170 {"str":"F01000022"}                <- S2C_170 {"moneyPrice":1000,"goldPrice":100,"GSdate":0}
-> C2S_164 {"id":"it-1","count":1,"ykPrice":100,...}  <- S2C_164 pmList=[我的挂牌]
-> C2S_162 {"str":"au-seed-3"}                <- S2C_10 uptList I0060001 count=10（药水 5→10）
存档 money 95413 -> 93913                     （300 金币成交）
-> C2S_161 {"str":"au-..."}                   <- S2C_161 totalCount=0，物品退回背包
```

## 缺口

- 成交记录（169）目前回空列表 —— `BSRecords` 只有 id/currencyType/type/bindMoney/pmDate/nobindMoney，真实成交历史没有可参照数据。
- 建议价是固定值，不是按品类均价算的。
- 真机 UI（主城「拍卖行」建筑 ≈(360,1070)）**未验收**：本轮验证时角色正在副本里死亡读条，没能走到主城。协议侧已由探针证明。
