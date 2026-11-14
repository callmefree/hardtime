# P2 · 藏品（图鉴）系统

## 配置表（`server/data/config/`）
从 `cfg_294b7bb9813db945eba59d94c138c6ac.bin` 抽出：

| 文件 | 大小 | 内容 |
|---|---|---|
| `CangPinData.txt` | 198 KB | **1038 张卡**。列：`id Equipid name quality playerLv iconId source index magicAttrs1 magicAttrsPars1 seniorAttr_0 seniorAttr_0Pars type star effectDesc maxVal …` |
| `CangPinLvData.txt` | 764 KB | 升级消耗与成长（`index id name lv playerLv costItem costCurrency mainMagic …`） |
| `CangPinXingData.txt` | 383 KB | 升星数据 |
| `CangPinShouJiData.txt` | 15 KB | 收集套装（313 条，`type` 分组） |
| `CangPinTaoZhuangData.txt` | 16 KB | 图鉴套装与套装属性 |
| `CangPinLaiYuanData.txt` | 2.2 KB | 来源说明 |

`CangPinData.type` 只有两种：**9 = 868 张、10 = 170 张**（对应两个图鉴分页）。
`magicAttrs1` 是词条 key（`;` 分隔，如 `quanNengVal;hpVal`），`magicAttrsPars1` 是对应数值。

## 协议
- **下发**：`S2C_4 LoginPlayerExtendRes.cards` = `repeated CardInfo`。`CardInfo{uuid, status, lv, star, num, sum}`，**`uuid` 实际是 `CangPinData.id`**（`CangPinJihuoDlg.refresh` 里 `getData(CangPinData, cardData.uuid)` 可证）。
  服务端把全部 1038 张都发下去（`status 0` = 未获得），`S2C_4` 因此从 2 KB 涨到 ~24 KB。
- **激活**：`C2S_81 IdMsg{str: cardId}`，**无配对响应**；结果靠 `S2C_84 CardInfo` 回流（`NetClient.netFun[S2C_84]` → `playerData.Cards.set(t.uuid, t)` + `CANGPIN_CHANGE`）。
- **升级 / 升星**：`C2S_82` / `C2S_83`（同样 `IdMsg{str}`，同样靠 `S2C_84` 回流）。
- 收集套装进度：`S2C_85 CardSjResp{id, num, status}` → `Cardsj`；登录时由 `S2C_4.cardsj` 全量下发（313 条，见 `server/src/cang.ts`）。

## 服务端实现
- `server/src/cards.ts`：`loadCards()` 解析 `CangPinData.txt` → `CardDef{id,name,type,quality,playerLv,iconId,equipId,attrs[],attrPars[],maxVal}`；`cardsPayload(state)` 生成全量 `CardInfo`。
- `server/src/store.ts`：`PlayerRecord.cards?: Record<string, {status,lv,star,num}>`。
- `server/src/index.ts`：
  - `S2C_4` 增 `cards: cardsPayload(p.cards ?? {})`；
  - handler `81`：校验 `playerLv` → `status=2` → `world.save()` → `S2C_84`；
  - handler `82/83`：已激活才允许 `lv+1` / `star+1` → `S2C_84`。

## 验证（`tools/probe-card.mjs`）
```
-> C2S_81 IdMsg {"str":"1"}
<- S2C_84 CardInfo code=0 {"uuid":"1","status":2,"lv":0,"star":0,"num":"0","sum":"1"}
存档 cards[1] = {"status":2,"lv":0,"star":0,"num":0}
```

## 附带修掉的一个 TypeError
`ZiDongJinShiBtnView` 的血量告急自动进食：`f.useItemById(p.playerData.zidongjinshiId)` → `getCfgById('')` 返回 undefined → `e.packageType` 抛
`Cannot read properties of undefined (reading 'packageType')`。
修法：`S2C_4.zidongjinshiId = 'I0050001'`（硬肉干）。修后进图 `[PAT]dispatch` 计数 = 0。

## 入口位置
底部第 4 个页签（x≈630, y≈1524）= `CangPinView`，但受 `SysOpenManager` 的 `so_cangpin` 限制，**角色 5 级才开**。

## 真机 UI 验收（2026-11-14）
- 入口：底部第 4 页签（`x≈632, y≈1524`），`so_cangpin` 需 **角色 5 级**，否则弹「当角色到达5级开启」。
- 首屏两张大卡：**怪物藏品 0/170**（`type 10`）、**装备藏品 1/868**（`type 9`）—— 分母来自 `CangPinData` 全量，分子来自 `CardInfo.status == 2` 的数量，说明下发链路正确。
- 点「装备藏品」→ `CangPinListView`：`全部 / 副本 / 特殊` 三个筛选页签，卡片按 `source` 分组；格子显示名字（黯淡勇士之戒、公主的鏃牙、萨尔兰之牙、夜影编织护腕、狱炎魔刃、拉格玛法典…）。
- 点卡片 → `CangPinJihuoDlg` 详情：5 星、`基础属性 全能 5 / 生命 5`、`高级属性 攻击强度 25`、`特殊属性 无`、`等级要求 5`；未激活时底部提示「获得对应物品后即可激活藏品」。
- 截图：`docs/shots/cangpin-entry.jpg`、`cangpin-detail.jpg`、`cangpin-progress.jpg`。

## 下一步（本系统未完成部分）
- `status == 1`（可激活）尚未下发：客户端只有在拿到 `status 1` 时才显示「激活」按钮。规则应是「背包/装备里拥有 `CangPinData.Equipid` 对应物品」，需要在 `cardsPayload` 里按玩家物品集合推断。
- `C2S_82/83` 的升级/升星没有校验 `CangPinLvData` 的消耗（当前只判断已激活就 +1）。
- 套装（`CangPinTaoZhuangData`）与收集奖励（`CangPinShouJiData` → `Cardsj`）只有空壳，没有真实进度。

## status 1（可激活）与激活消耗（2026-11-14 第二轮）
- 藏品道具是 **ItemData 里 `mainType 13「藏品」`、id 形如 `IE…`** 的条目（全库 757 个，如 `IE02000001 黯淡勇士之戒`，`needLv 15`）。`CangPinData.Equipid` 指向它。
- `cardsPayload(state, owned)` 推断状态：`已激活(2)` > `背包持有对应 IE 道具(1 可激活)` > `0`。
- `C2S_81` 现在要求背包里确有该 IE 道具，激活即**消耗 1 个**并推 `S2C_10.delList` 更新背包。
- 真机验证（角色 5 级、背包塞 1 个 `IE02000001`）：
  - 卡片详情底部出现 **「激活」按钮 + 材料 `1/1`**；
  - 点激活 → `<- C2S_81 {"str":"1"}` → `CARD ACTIVATE 1 黯淡勇士之戒 consume=IE02000001` → `-> S2C_84`；
  - 卡片立即变为已激活态（蓝框），无需重登。
  - 截图：`docs/shots/cangpin-activate-ready.jpg`、`cangpin-activated.jpg`。

## 来源：宝箱
`CangPinLaiYuanData` 的 `type 0` = `青铜宝箱 / 钢铁宝箱 / 瑟银宝箱` —— 藏品道具来自宝箱（宝库系统 `BaoKuDlg`），不是普通怪物掉落。宝箱协议尚未实现。

## 升级消耗（C2S_82）
`CangPinLvData.txt` 的 `(id, lv)` 行给出该级升下一级的消耗：`costItem`（`I0030001,20`）、`costCurrency`（`10002,300`）。
- 服务端 `lvCostOf(cardId, lv)` 解析成 `{items[], currencies[], attrs[]}`；
- handler `82` 先校验材料与货币（`10002/10001` → `money`、`10003` → `gold`），不足回 `S2C_20`，够则扣掉再 `lv+1` 并推 `S2C_84`。
- 验证（`tools/probe-card-uplevel.mjs`）：`C2S_82 {"str":"1"}` → 材料 25→5、money 400→100 → `S2C_84 {"uuid":"1","status":2,"lv":1}`；未给材料时只回 `S2C_20`，`lv` 不变。
