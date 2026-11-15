# 魔盒（MagicBox）—— 9 号热更消息落地

本轮（第 91 轮）落地魔盒的魔能淬升列表 / 激活 / 升级 / 方案（4 槽）切换 / 方案改名 / 属性统计 / 方案列表，共 9 个消息号。
服务端实现：`server/src/magicbox.ts`；handler：`server/src/index.ts`（`1293`–`1302` 段）；探针：`tools/check-magicbox.mjs`（`--unit` 107 断言 + e2e 69 断言）。

> 1291/1292（转化）与 1303/1304（腐化/洗练）**本轮不实现**，原因是它们依赖随机属性装备模型，见第五节。

## 一、消息表

| 号 | 请求类型 | 响应类型 | 客户端调用点 | 服务端语义 |
| --- | --- | --- | --- | --- |
| 1293 | 无 | MoHeCuiShengInfo | MagicBoxManager.initData / MagicEnergyView.refresh / MagicCuiShengView 监听后刷新 | `list[]` = moNengData 全表 119 行（activation==1）逐条 `CuiShengItemInfo`；`status` 1 未激活 / 2 可激活 / 3 已激活 / 4 可升级 |
| 1294 | IntStrMsg{intValue:1 升一级 / 2 一键升满, strValue:monengId} | CuiShengItemInfo | MagicEquipTipDlg.button_up / button_allup | 按**当前等级行**的 `upgradeCost` 扣材料（详见不变量 3），回该魔能的最新 `CuiShengItemInfo` |
| 1295 | Id2Msg{str1:monengId, str2:suitActiveId} | CuiShengItemInfo | MagicEquipTipDlg.button_active | 扣 `costEquip` 装备 + `costBase` 货币后置为 lv1/status3；**套装（monengType 4）每调一次只吃一件部件** |
| 1296 | IntMsg{it:方案序号 0..5} | MoHeMoNengInfo{id, list, name} | MagicEnergyView.onSelectTab / btnLeft / btnRight | `list` = 请求方案的 4 槽（下标 i ↔ monengType i+1，空槽空串）、`id` = **使用中**方案序号、`name` = 该方案名 |
| 1297 | 无 | AttrStatisticsResp | MagicEnergyView.refresh | 把**使用中方案** 4 槽的 moNengUpData `attr/attrVal` 聚合成 `{attrName, attrNum}`，`verNum` 恒 0 |
| 1298 | IntMsg{it:方案序号} | IntMsg{it:使用中方案} | MagicEnergyView.btn_change / MagicOptionsView.onItemClick | 切换使用中方案；越界回 -1 且回包仍带当前 `it` |
| 1299 | Int2StrMsg{intValue:方案, intValue2:魔能类型 1..4, strValue:monengId} | IdMsg{str:该槽现值} | MagicBoxEnergySelectView 设置/取消魔能 | 成功或失败都回显该槽**现值**（空串表示已清空）；类型不符/未激活回 -1 |
| 1301 | IntStrMsg{intValue:方案, strValue:新名字} | IntStrMsg{intValue, strValue} | MagicEnergyView.onEditEndCb | 改名；空名/非法页回 -1 并回显 `{intValue:page, strValue:''}` |
| 1302 | 无 | MoHeFangAnInfo{curFangAn, fangAnList} | MagicBoxManager.initData / MagicOptionsView.onSystomOpen | `curFangAn` = 使用中方案、`fangAnList[]` = moNengFangAnDaTa 6 条 `{intValue:order, strValue:defName}` |

## 二、载荷不变量（客户端不判空，破一条就空面板或整行不画）

1. **1293 的 `lv` 必须 ≥ 1**：`MagicCuiShengView.rendlistItem` 先 `getData(moNengUpData, monengId + '00' + info.lv)`，取不到就 `return` —— 整行不画，玩家看到的是空列表。
2. **1293 必须覆盖全表 119 行**（含未拥有的），客户端靠 status 自己排序（2→4→3→其他）；少行就是少卡。
3. **1294/1295 失败也必须回真值**：`MagicEquipTipDlg` 收到回包会 `monengCfg.info = e` 直接重绘，回空包等于把已升级的魔能显示回 1 级。服务端统一回 `mbCuiShengItem(p, id) ?? 兜底字面量` 且 `code=-1`。
4. **1296 的 `list` 恒 4 项**，下标 i ↔ monengType i+1；空槽必须是空串（客户端 `getData(moNengUpData, '' + '00' + lv)` 靠假值跳过）。
5. **1299 回包 `str` 是该槽现值而不是请求值**：`MagicBoxEnergySelectView` 收到就 `this.setId = e.str`，回错的号会让同一方案里两个槽显示同一个魔能。
6. **1302 必须回真载荷**：`MagicBoxManager.dealMsg_1302` 直接 `e.fangAnList.forEach(...)`，空对象会抛 TypeError。
7. **套装 `suitlist`**：`{strValue: 部件 itemId, intValue: 3 已激活 / 2 待激活}`；`MagicEquipTipDlg` 用 `suitlist.find(x => x.intValue == 2).strValue` 当 1295 的 `str2`。
8. **`upgradeCost` 读的是当前等级行**：客户端 `MagicEquipTipDlg.showUpCost()` 用 `this.monengUpCfg.upgradeCost`，而 `monengUpCfg = getData(moNengUpData, monengId+'00'+lv)`；`lv+1` 行只用来判断「是否满级」。服务端同样先用 `mbUpRow(id, lv+1)` 判满级，再从 `mbUpRow(id, lv)` 取 `upgradeCost`。

## 三、状态与数值模型

- 状态枚举：1 未激活 / 2 可激活（材料与 roleLv 都够）/ 3 已激活 / 4 可升级（已激活且存在下一级行）；**2 与 4 才是红点**（`MagicBoxManager.dealMsg_1293` 只认这两种）。
- `moNengData.txt` 119 行分四类：monengType 1 武器 24 / 2 24 件防具 14 / 3 饰品 46 / 4 套装 35；`activation` 全为 1。
- `moNengUpData.txt` 1190 行，主键 = `monengId + '00' + lv`（lv10 是 `100010010`，拼接必须按字符串），每个魔能 lv 1..10。
- 升级材料链（以 10001 为例）：lv1→9 的 `upgradeCost` 依次 I0030057 20/40/80/120/200/300/450/550/800 + 金币 20/40/60/80/100/150/200/250/300，升满合计 2560 个 I0030057 + 1200 金币；lv8 起属性变成双属性 `attackStrenVal;hpVal`。
- 激活消耗 = `costEquip`（成对 `[[装备,数量]]`，从背包扣）+ `costBase`（`[[10004],[150]]` = 货币 10004 数量 150；10001/10002 → money、10003/10004 → gold）。
- **`moNengData.roleLv` 全表都是 60**（`[...new Set(rows.map(r => r.roleLv))]` = [60]），而默认世界 test1/test2 都是 lv 50 —— 所以默认世界**只能走「等级不足」分支**，成功路径要用隔离服把等级抬到 80。

## 四、客户端语义定案

- `MagicBoxManager.initData()` 当 `isOpenById(so_magicbox)` 时连发 1293 + 1302；`MagicEnergyView.refresh` 再发 1293 + 1297 + 1296，缺一路界面就停在半成品态。
- `MagicEnergyView.refreshMainData` 里 `useIndex = e.id`（使用中方案）与 `monengList = e.list`（当前浏览方案）是**两个不同的方案**，首次打开才 `onSelectTab(useIndex)`；把 `id` 当成请求方案号会让首次进界面跳错页。
- 1299 的 `intValue2` 是**魔能类型**（1..4）而不是方案号，方案号在 `intValue`；两者写反只会得到 -1。
- 套装（type 4）重复 1295 是合法操作：每次激活下一件部件，`suitlist` 里对应项从 2 变 3；非套装重复激活才是 -1。

## 五、诚实边界

- **1291/1292（转化）与 1303/1304（腐化/洗练）未实现**：`MagicZhuanHuaView.updateNextBaseAttrs` 读 `itemInfo.mainAttr[s].strValue2` / `specificAttr`，而服务端的 ItemInfo 恒发 `isRandomAttr: 1, mainAttr: []` 且从不发 `specificAttr/appAttr`（`server/src/playerview.ts:49-60`），`parseInt(undefined.strValue2)` 必抛 TypeError；`ItemRecord` 也没有随机属性字段（`server/src/store.ts:163`）。要做这两族必须先补「随机属性装备模型」，属于独立议题。
- 1300（伙伴方案 Int2StrMsg）未接；1297 只聚合**使用中方案** 4 槽的属性，不含套装被动与技能加成。
- 魔能状态与方案存在 `PlayerRecord.magicbox`（随 world.json 持久化），但**属性只做展示统计**，不参与战斗结算。

## 六、复现

```bash
# 逻辑自测
node tools/check-magicbox.mjs --unit
# 端到端（隔离服；干净世界首跑 69/69，重复跑 69/69 或 64/64）
PORT=9108 WORLD_FILE=/workspace/.tmp/mb91/world.json node tools/check-magicbox.mjs
```
