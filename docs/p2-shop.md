# P2 · 商店（ShopData / C2S_221 / C2S_222）

## 为什么要服务端
`client-js/ShopManager.ts` 的 `initShopData()` **直接从配置表 `ShopData`（189 行）构建商品列表**，
所以商品本身、价格、图标都不需要服务端下发。服务端只负责两件事：

1. 限购次数（`S2C_221 SCInfoList.limitlist`）
2. 购买结算（`C2S_222 SImap` → 扣钱、入包、回 `S2C_222`）

## 消息

| 方向 | 消息 | 结构 | 说明 |
|---|---|---|---|
| C2S | `221` | 空包 | 打开商店时客户端主动发（无 req 类型，`bytes=0`） |
| S2C | `221` | `SCInfoList{repeated SImap itemlist; repeated SCInfo limitlist}` | 只填 `limitlist` |
| C2S | `222` | `SImap{string key=1; int32 value=2}` | **`key` = shopId**（如 `S1_I0020102`），**`value` = 购买数量** |
| S2C | `222` | `Int4StrMsg{intValue,intValue2,intValue3,intValue4,strValue}` | `strValue`=shopId，`intValue`=剩余个人限购 |

`SCInfo{itemId,count,counter,type,countweek,openStatus}` —— 客户端 `refreshDatas()` 把
`itemId` 当作 **shopId** 去 `dataMap.get()`，名字是历史遗留，必须填 shopId。

## 两个必须知道的坑

### 1. `SImap` 的 key/value 方向

`ShopBuyDlg.onBuyClick()` 实际发的是：

```js
c.sendMsg(C2S_222, { key: this.shopId, value: Math.max(this.count,1) })
```

而 `ShopManager.quickBuy()` 里写的是 `{key: count, value: shopId}` —— 后者与 `SImap{string key; int32 value}`
的类型对不上，`value`（int32）放字符串 shopId 会被编码成 0。**以 `ShopBuyDlg` 为准**。

### 2. `counter` / `type` 不能是 0

`ShopDlg.selectItem()` 里：

```js
if (0 == i.personLimitCount) return;   // 已售罄
```

`ShengWangShopDlg` 更明确：`personLimitCount`、`lifeCount`、`serverLimitCount` **任意一个为 0**
就显示「限购次数已达上限」并盖「已售罄」。

`setShopData(key, personLimitCount, serverLimitCount, lifeCount, WeekLimitCount)`，
即 `SCInfo.type` 会落到 `lifeCount`。所以三者要么给正数（剩余次数），要么给 `-1`（不限），**不能给 0**。

## ShopData.txt 列（真实表头，29 列）

```
shopId itemId itemId1 itemCount itemName moneyType oldPrice currPrice discount
personLimitMaxCount lifeMaxCount buyDay buylv maxBuyCount defaultcount showDay
index type isShow iconType serverLimitMaxCount jingjiLv WeekLimitMaxCount
monthLimitMaxCount updateLun isShare crossJingjiLv battlefieldLv verNum
```

- `currPrice` 是**实际价格**（`oldPrice` 是划线价；界面上「150」就是 `currPrice`）。
- `buylv` 形如 `0,1` / `0,20`：第二段是解锁等级，未达等级时商品格显示**锁图标**且点不开。
- `type` 是商店页签（金币/钻石…），`index` 是页内排序。
- `moneyType`：`10001/10002` → 金币侧（我们存 `money`），`10003/10004` → 钻石侧（存 `gold`），
  其余 `10035/11001/11004/11005/10061/3` 属其它商店（竞技场/声望/钓鱼等），当前直接回 `S2C_20`。

## 服务端实现

- `server/src/shop.ts`：`loadShop()/getShop()/allShop()/purseOf()/isVirtualItem()`，字段已按真实表头映射。
- `server/data/config/ShopData.txt`：从 `cfg_294b7bb9813db945eba59d94c138c6ac.bin` 抽出（189 行）。
- `PlayerRecord.shopBought?: Record<string, number>`：按 shopId 记已购次数，`world.json` 持久化。
- handler `221`：`allShop()` → 每行算 `count = personLimit<0 ? -1 : personLimit-bought`，
  `counter: -1`，`type: lifeMaxCount<0 ? -1 : lifeMaxCount-bought`，`countweek` 同理。
- handler `222`：校验限购 → 校验货币 → 扣款 → `addItemToBag()`（材料堆叠/装备进装备包）→
  `S2C_11`（10001/10003 刷新 HUD 货币）→ `S2C_222`（**回显请求 uuid**，`sendMsgCallBack` 靠它关对话框）。

## 验证

探针 `tools/probe-shop.mjs`：

```bash
node tools/probe-shop.mjs S1_I0020102 1     # 限购列表 + 买 1 个
```

真机（主城点「商店」建筑 ≈(830,1250)）：

```
<- C2S_222 SImap uuid=136 bytes=15 {"key":"S1_I0020102","value":1}
-> S2C_10 ItemsChangeResp bytes=34
SHOP BUY S1_I0020102 重生十字勛章 x1 cost=150money
-> S2C_222 Int4StrMsg uuid=136 bytes=39
```

客户端弹「恭喜获得 重生十字勋章 → 确定」，商品格限购计数同步递增。

## 待办
- 其余商店（声望 `ShengWangShopDlg` 用 223/224、神秘商店 226/227）尚未接。
- 商店每日刷新（界面「10:38 后刷新」）目前跟着服务器时间走，没有真正重置 `shopBought`。

## 7. 声望商店（C2S_223 / C2S_224）

配置 `ShengWangShopData.txt`（133 条，`shopId` 形如 `R10011_I0020004`），客户端同样自建商品列表，服务端只给限购 + 结算。

| 方向 | 消息 | 说明 |
|---|---|---|
| 查询 | `C2S_223`（无请求体）→ `S2C_223 SCInfoList` | `limitlist[].itemId` = **shopId**；`count`=个人剩余、`counter`=单次上限、`type`=终生剩余 |
| 购买 | `C2S_224 SImap` → `S2C_224 Int3StrMsg` | `intValue`=个人剩余、`intValue2`=单次上限、`intValue3`=终生剩余、`strValue`=shopId |

**SImap 的坑（必读）**：`SImap{string key=1; int32 value=2}`。普通商店 `ShopBuyDlg` 发 `{key:shopId, value:count}`（能工作）；而声望商店 `ShengWangShopManager.quickBuy` 发的是 `{key:count, value:shopId}` —— shopId 塞进 int32 字段，**编码后变成 `0`**：

```
<- C2S_224 SImap uuid=11 bytes=5 {"key":"1","value":0}
```

服务端两种顺序都认（`value` 能当 shopId 就用 value，否则把 `key` 当 shopId），实测 `key=shopId` 的顺序可以正常购买：
```
<- C2S_224 SImap {"key":"R10011_I0020004","value":2}
SW BUY R10011_I0020004 黑铁残片 x2 cost=200money
<- S2C_224 {"strValue":"R10011_I0020004","intValue":-1,"intValue2":10,"intValue3":3}
```
（终生限购 5，买 2 后剩 3。）探针：`node tools/probe-swshop.mjs R10011_I0020004 2`。

## 8. 神秘商店（C2S_226 / C2S_227）

配置 `ShenMiShopData.txt`（110 条，`shopId` 形如 `Fb_1_I00200025`，`Maintype/subtype` 是页签，`index` 是排序）。

| 方向 | 消息 | 说明 |
|---|---|---|
| 查询 | `C2S_226 Int2Msg{it1:Maintype, it2:subtype}` → `S2C_226 SMshopInfo` | `buyCount`=本周剩余、`buyCount2`=本周总量（客户端显示「n/m 次」）、`limitlist[].itemId`=shopId |
| 购买 | `C2S_227 SImap{key:shopId, value:1}` → `S2C_227 Int4StrMsg` | 这条 **key 才是 shopId**（和 224 相反），`intValue`=剩余 |

- 客户端买完直接 `showRewardPanel([{tempId:itemShowId, count:itemCount}])`，不需要额外推送。
- 货币：`moneyType` 是 `10203 / 10037 / 10204 / 10034 / 10040` 这类**神秘商店专用代币**，配置里没有对应钱包；服务端统一回落到金币（`purse = purseOf(moneyType) ?? 'money'`），日志里带 `(moneyType=10203)` 便于以后换真货币。

实测：
```
SM LIST 1/1 rows=39 rest=173/173
SM BUY Fb_1_I00200025 团本券 x1 cost=600money (moneyType=10203)
<- S2C_227 {"strValue":"Fb_1_I00200025","intValue":4,"intValue2":10,"intValue3":-1,"intValue4":0}
```
存档：金币 98570、背包新增 `I0020002 团本券 x10`。探针：`node tools/probe-sm.mjs 1 1`。

**配置表已全量落地**：`python3` 把 `cfg_294b7bb9813db945eba59d94c138c6ac.bin` 里的 519 张表全解压到了 `server/data/config/`，后续任何系统都不用再单独抽表。

## 9. 主城「商店」建筑（真机坐标）

主城砂城里的建筑布局（MuMu 900×1600，坐标是建筑招牌中心）：

| 建筑 | 坐标 | 说明 |
|---|---|---|
| 商店 | **(845,1165)** | 打开 `商店` 面板：顶部 `金币 / 钻石` 两个页签，六格商品带「剩余可购买 n/m」 |
| 拍卖行 | (360,1070) | |
| 邮件 | (540,1000) | 已验证（mail 系统） |
| 货栈 | (280,770) | |
| 银行 | (735,600) | |
| 大使馆 | (300,560) | |
| 排行榜 | (290,315) | |
| 荣誉殿堂 | (130,470) | |
| 试炼塔 | (600,450) | |
| 篝火 | (430,1180) | |

真机打开商店后，商品格的「剩余可购买 2/5、25/25、50/50、3/3、100/100」直接来自 `S2C_221.limitlist`，说明 221 的限购下发在真实 UI 上是对的。

**仍未定位**：声望商店（`ShengWangShopDlg`，由 `ShengWangShopManager.quickBuy` 从声望奖励界面拉起）与神秘商店（`MainCityShopDlg` 里引用了 `ShenMiShopView`，但当前商店面板只有「金币/钻石」两个页签，可能是等级/系统开放条件没满足，或走活动入口）。
