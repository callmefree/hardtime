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

## 7. 通关结算（`S2C_202`，已真机验证）

副本没有「请求结算」的 C2S —— 结算由**服务端在最后一只怪倒下时主动推**。客户端 `client-js/FubenManager.ts`：
```js
this._eventProxy.addEvent(d.S2C_202, ((t, e) => {
  0 == t && e && (0 == e.msg.length && 0 == e.items.length
    ? s.instance.showDlg(D.FubenNotRewardDlg)
    : e.items.length > 0 ? F.showRewardPanel(e.items)
    : s.instance.showDlg(D.FubenRewardDlg, e))
}), this)
```
所以「有奖励」这条路径就是 `items` 非空 → `showRewardPanel`（「恭喜获得」面板）。

协议：`S2C_202 LootAllocationList{repeated AllocationMsg msg=1; int32 type=2; int32 curIndex=3; repeated ItemInfo items=4; string monsterId=5; repeated PlayerMsg playerMsg=6}`。
`C2S_203 AllocationChoose{currIndex,itemIndex,num}` 是组队副本的分配选择，单机不发。

### 服务端实现
- `server/data/fuben.json`：每个副本的 `exp / money / rewards[]`（官方 `FubenConfig.reward` 指向服务端私有掉落表 `nuyanliegu_js_0`，客户端配置里查不到，所以自建）。
- `maybeFubenClear(ctx)`（`server/src/index.ts`）：当前地图是副本、且 `ctx.monsters` 里没有活怪 → 发 `S2C_11`（经验/金币）、`addItemToBag` 发奖、`S2C_202{items,type:1}`，日志 `FUBEN CLEAR <mapId> exp= money= items= time=`；`ctx.fubenCleared` 防重复。
- 结算后**不再重生**：重生定时器里 `if (ctx.fubenCleared && isDungeonMap(...)) return;`，否则通关后场上又冒怪。

### 实测
```
06:14:19.888 [#2] FUBEN CLEAR f1001 exp=60 money=300 items=I0050001x5,I0030001x8 time=0s
06:14:19.891 [#2] -> S2C_202 LootAllocationList code=0 uuid=0 bytes=120
```
真机：击杀最后一只疲倦鼠人 → 弹「恭喜获得」面板，三格奖励分别是**硬肉干 x5 / 黑铁残片 x8 / 金币 300**，与 `fuben.json` 完全一致。

### 注意
`f1001` 的刷怪点被改成门口 3 只低血怪（`Mb1001003/Mb1001004`），方便反复验证通关；正式玩法要让首领（`Bs2001001 萨尔兰` 4100hp）上场时，删掉 `server/data/spawns.json` 里的 `f1001` 条目即可回落到「按 `FubenConfig.boss` 自动摆位」。
