# P1 · 道具使用（C2S_6 UseItemReq）

## 协议
- `C2S_6 UseItemReq{tid, count, uuid, indexNum}`，**没有配对响应**（`msgmap` 里 `resp[6]` 为空）。
- 结果全靠两条推送回流：
  - `S2C_10 ItemsChangeResp{uptList|delList, operate:1}`：数量变化（`uptList` 带新的 `count`）或用完删除（`delList`）。
  - `S2C_11 AttributeChangeResp{id, attrs[]}`：治疗类道具改 `currHp(24)`。
- 客户端发起：`ItemManager.sendUseItem(t, e, n)` → `{tid: tempId, count, uuid, indexNum}`；有 `useCDPars` 时走 `sendMsgCallBack(C2S_6, ...)`，回调码 0 时本地起 CD。

## 效果字段（ItemData.txt）
`cmd` 列在绝大多数道具里是空的，**真正的命令名在 `basicMP1Id`，参数在 `basicMP1Par`**：

| 道具 | mainType | cmd | par | 语义 |
|---|---|---|---|---|
| `I0060001 初级治疗药水` | 10 药水 | `ItemRecoveryHp` | `48,80` | 立即回复 48~80 点生命 |
| `I0050001 硬肉干` | 9 食物 | `ItemRecoveryHpBuff` | `6000,1000,0,25` | 6 秒内每秒回 25（当前折算为即时 150） |
| `I0020133 复苏药剂` | 6 消耗品 | — | — | 死亡后原地复活用 |

## 服务端实现（`server/src/items.ts` + `index.ts` handler 6）
1. 按 `uuid`（优先）或 `tid` 找 `ItemRecord`；`needLv > p.lv` 直接 `S2C_20 ErrorMsg`。
2. `it.count -= n`，归零则从 `p.items` 删除。
3. 效果：`healOf(def)`（`ItemRecoveryHp` 取区间随机）+ `buffHealOf(def)`（`ItemRecoveryHpBuff` 按 `duration/interval*per` 折成立即回复），`ctx.hp = min(maxHp, hp + heal)`，落盘。
4. 推送：有治疗量先发 `S2C_11`（含 `currHp/currMp`），再发 `S2C_10`（`uptList` 或 `delList`）。

## 验证（`tools/probe-item.mjs`，假客户端）
```
-> C2S_6 UseItemReq {"tid":"I0060001","count":1,"uuid":"it-2","indexNum":0}
<- S2C_11 AttributeChangeResp {"attrs":[{"key":20000,"value":"3"},...,{"key":20006,"value":"62"},...]}
<- S2C_10 ItemsChangeResp {"uptList":[{"tempId":"I0060001","uuid":"it-2","count":1,...}],"operate":1}
存档: hp = 120（从 60 回复），该道具 count 2 -> 1
```
服务端日志：`ITEM USE I0060001 初级治疗药水 x1 heal=61 hp=120/140`。
