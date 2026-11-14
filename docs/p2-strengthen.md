# 装备强化（53/54）与装备升级/洗练（63/64）

角色面板 →「强化」页签（二级 tab `(349,1432)`）对应两套不同的系统，别混：

| 界面 | 消息 | 语义 |
|---|---|---|
| 角色 → 强化 | `C2S_53 StrengthReq{weidu,buwei}` → `S2C_53 StrengthResp{weidu,buwei,lv}` | 单件强化，按「装备页(2/3) : 槽位」记等级 |
| 强化连锁弹窗 | `C2S_54 IntMsg{it:weidu}` → `S2C_54 Int2Msg{it1,it2}` | 一键强化该页全部槽位，`it2` = 变化件数 |
| 铁匠铺 → 装备升级 | `C2S_63 IntStrMsg{strValue:uuid,intValue:currIndexX}` → `S2C_63 UpgradeResp` | 消耗金币提升装备 `upLv` |
| 铁匠铺 → 洗练 | `C2S_64 IntStrMsg` → `S2C_64 RefineResp` | 目前只回空结果 |

## 实现

- `PlayerRecord.strengLvs?: Record<string, number>`，键 `${weidu}:${buwei}`，上限 15。
- `ItemRecord.upLv?: number`，上限取 `EquipsUpgradeData.txt` 的行数；成本取该行 `upgradeCostBindMoney`（`lv=1` 是 2000），`upgradeCostspirit`（40）只在响应里回显，暂不扣。
- `63` 成功后回 `S2C_63{upgradeEquipLv, jieji:1, spirit, equipUUID, mainAttr:[], specificAttr:[]}` + 一帧 `S2C_11` 刷新金币。

## 踩坑

- **`C2S_54` 的响应是 `Int2Msg{it1,it2}`**，我第一版按 `{weidu,buwei,lv}` 发，protobufjs 直接忽略未知字段 → 编码 0 字节 → 客户端收到 `null`。凡是响应类型只有 `it1/it2` 的，必须用 `it1/it2`。
- 服务端日志每次 `tools/restart-server.sh` 会**截断**，查「刚才那次点击发没发包」要先确认日志没被重启冲掉（真机上强化点了 6 次，日志里 0 条，是因为重启后旧日志没了）。

## 验证

探针：`53 {weidu:2,buwei:0}` → `{"weidu":2,"buwei":0,"lv":6}`；`54 {it:2}` → 之后 `strengLvs = {"2:0":7,"2:1":1,…,"2:9":1}`（0..9 全 +1）。

真机：角色 → 强化页签完整渲染——「强化连锁 全身强化 +20（0/10）」、主手剑「攻击强度 5→6、法术强度 5→6」、材料 `8/8` 与 `11/1`、按钮「强化 / 自动强化」。连续点「强化」后 `world.json` 的 `strengLvs` 从 0 涨到 6。

**未做**：强化材料是否够、金币是否够，服务端没校验（客户端自己有置灰逻辑）；`S2C_4.zbStrengLvs` 目前仍发 `[1..7].map(weidu => ({weidu, lvs: []}))` 的空数组，所以属性面板不显示强化加成。
