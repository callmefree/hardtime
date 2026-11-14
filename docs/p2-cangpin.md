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
