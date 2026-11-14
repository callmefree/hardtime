# P2 · 副本（进入 / 首领信息 / 退出）

## 消息

| 方向 | 消息 | 结构 | 说明 |
|---|---|---|---|
| C2S | `209` | `IdMsg{str:dungeonId}` | 副本大厅「免费进入」/「进入」，`dungeonId` 就是地图 id（`f1007`） |
| S2C | `201` | `MapChangeRes{intValue? …}` 实为 `{mapId,x,y}` | **换图**：客户端 `netFun[S2C_201]` → `MapManager.doEnterMap(t.mapId,t.x,t.y)` |
| C2S | `201` | `Int2StrMsg{intValue:x, intValue2:y, strValue:mapId}` | 客户端自己发起的传送（`MapManager.fly2Pos`），服务端同样回 `S2C_201` |
| C2S | `323` | `IdMsg{str:mapId}` | 请求副本首领信息 |
| S2C | `323` | `MapBossInfo{string mapId; repeated BossInfo bossInfo}`，`BossInfo{bossId,firstKill,free}` | 客户端 `updateBossInfo` + `FUBEN_BOSSINFO_UP` |
| C2S | `214` | `IdMsg{str:dungeonId}` | 副本内「退出」按钮 |
| C2S | `210` | `TransferResp{currMapId,transferId,bossId}` | 传送点/NPC 传送（尚未接） |

## 客户端流程

`FubenMeetingView.onBtnClick()` → `case "btnEnter": sendMsg(C2S_209, {str: mapData.id})`。
所以**「免费进入」只是把副本 id 发过来**，没有任何房间/匹配握手（组队模式另走 301/302/304…）。

服务端收到后把玩家挪到对应地图并回 `S2C_201`，客户端就会 `doEnterMap`。
`doEnterMap` 里 `R.getData(k.MapConfig, mapId)` 拿不到行会直接崩在 `o.resId`，
**所以地图 id 必须在 `MapConfig.txt` 里**（`f1001…f1007` 都在，`resId` 是资源号）。

## 服务端实现

- `server/src/maps.ts`：`loadMaps()/getMap()/isDungeonMap()`，解析 `MapConfig.txt`（168 行，
  `inPoints` 取第一组 `x,y` 作出生点）。
- `server/src/index.ts`
  - `enterMapAt(ctx, mapId, x, y, uuid)`：查 MapConfig → 缺行回 `S2C_20`；否则写 `p.mapId/mapX/mapY`、
    清 `ctx.monsters`、发 `S2C_201`，1.6 s 后 `spawnForMap()`。进副本时把**进入前的野外地图**记进
    `p.returnMapId`。
  - handler `209` / `201` 都走 `enterMapAt`。
  - handler `323`：从 `FubenConfig.txt` 的 `boss` 列（`;` 分隔的 `Bs…`）生成 `bossInfo`。
  - handler `214`：`FUBEN LEAVE` → 回到 `p.returnMapId`（默认 `m1001`）。
- `server/src/store.ts`：`PlayerRecord.returnMapId?: string`。
- 刷怪：`server/data/spawns.json` 加了 `f1001`/`f1002` 手配点；**没手配的副本**由 `spawnForMap()`
  用 `FubenConfig.boss` 列表在出生点附近按 3 格间距自动摆位（`respawnSec 30`）。

## FubenConfig.txt 关键列

`id name conditionMagicList conditionMagicPars isShow zhanli dropRate boss lootId lootIdPerson
bossItemDrop dropsGoods reward clearanceRewardRate clearanceReward vipReward soloReward freeTimes
tickets … ReqLv Automatic`

- `boss` = `Bs2001001;Bs2001002;…`，对应 `MonsterData` 的首领行（`Bs2001001 萨尔兰 lv10 4100hp exp97 atk 202-209`）。
- `conditionMagicList/Pars` = 进入条件（`checkLv` + 等级）。
- 副本地图 id 与 FubenConfig 的 `id` 一致（`f1007` → `MapConfig` 里 `绯红布道院 res 2007`）。

## 实测

```
<- C2S_209 IdMsg bytes=7 {"str":"f1007"}
-> S2C_201 MapChangeRes bytes=11
ENTER MAP f1007 绯红布道院 res=2007 at 8,16
<- C2S_323 IdMsg {"str":"f1007"}     BOSS INFO f1007 4 bosses
SPAWN f1007 4 monsters               ← 剑舞者艾倫斯 / 缚尸土狼 / …（首领血条 169094）
<- C2S_214 IdMsg {"str":"f1007"}     FUBEN LEAVE f1007 -> m1001
ENTER MAP m1001 森林小教堂 res=1001 at 50,29
```

真机截图：进副本后能看见石砌地牢、蓝色传送门、右上副本名 + 计时、左侧「副本目标」与「退出」；
退出后回到森林小教堂，地图与 NPC 均正常。

## 待办
- 副本目标/通关结算（`clearanceReward`、`reward`）与 `C2S_203 FubenRewardDlg`、`C2S_324 FubenDropsDlg`。
- 组队副本（301/302/304/305/309/310、701…）与「集合石」`C2S_326 QinJiaoInfo`（当前被空载荷 guard 跳过）。
- 副本内「退出」是否需要二次确认弹窗（当前直接换图，UI 上没有确认框）。
