# P2 · 宝库/宝箱（C2S_102）

## 配置
- `baoXiangData.txt`：13 行，列 `id name grade quality iconId resId lootId lootId1 common`。
  - `grade` 0=木质 / 1=青铜 / 2=钢铁，`quality` 1..4（绿/蓝/紫/橙）。
  - `lootId` 形如 `muzhibaoxiang_1` —— **全库只有它自己引用**（两份 config 包里都 grep 过），说明掉落表在服务端，客户端拿不到。
- `baoXiangLvData.txt`：`index grade lv score lootId resId`（宝箱等级与积分档）。
- `baoXiangScoreData.txt`：`quality score`（1→1、2→10…）。

## 协议
| 方向 | id | 类型 | 说明 |
|---|---|---|---|
| C2S | 102 | `IdMsg{str: boxId}` | 开一个宝箱，`boxId` = `baoXiangData.id` |
| S2C | 102 | `BoxOpenResp{string id; int32 count; repeated SImap boxRewards}` | `count` = 剩余数量，`boxRewards` = `{key: tempId, value: count}` |
| C2S | 101 | `IntMsg{it}` | 领取宝箱积分奖励（`S2C_101 Boxjf{uuid,status,num,index}`） |
| S2C | 4 | `LoginPlayerExtendRes.boxs = repeated SImap` | 宝箱库存（`key` = boxId，`value` = 数量）；`boxjf = repeated Boxjf` 是积分档 |

客户端 `client-js/baoKuDlg.ts`：
- `onOpenBoxBtn()` → `sendMsgCallBack(C2S_102,{str:String(selectId)})`，`code==0` 时播放开箱动画并 `showDlg(BaoKuReward, resp)`。
- `baoKuRewardDlg.renderBoxRewardItem(node,_,i)` → `ItemCell.init({tempId:i.key, count:i.value})`。
- `refreshBox()` 用 `playerData.boxs` 里同 `id` 的 `value` 显示「打开 N 个宝箱」，`N==0` 时按钮隐藏。

## 服务端实现
- `server/data/boxes.json`：自定义奖励池（官方掉落表不可得）。当前 3 种：
  - `1 木质宝箱` rolls 2 / `4 青铜宝箱` rolls 2 / `7 钢铁宝箱` rolls 3，池里同时有 `IE…` 藏品道具、`I…` 材料、`F…` 装备。
- `server/src/boxes.ts`：`loadBoxes()/getBox(id)/rollBox(def)`（可重复抽取、按 tempId 合并）。
- `PlayerRecord.boxes?: Record<string, number>`（boxId → 数量），`S2C_4.boxs` 下发。
- handler `102`：校验库存 → 扣 1 → `rollBox` → 入包（材料按 tempId 堆叠、装备单独占格）→ `S2C_102` + `S2C_10.addList`；剩 0 时补一帧 `count:0`。

## 验证
`tools/probe-box.mjs`（假客户端）：

```
-> C2S_102 {"str":"1"}
<- S2C_102 BoxOpenResp code=0 {"id":"1","count":4,"boxRewards":[{"key":"I0030001","value":5},{"key":"I0060001","value":2}]}
<- S2C_10 ItemsChangeResp {"addList":[{"tempId":"I0030001","uuid":"it-mat1","count":10,...},...]}
存档 boxes = {"1":4}
```

## 待办
- 真机 UI 入口未定位：`BaoKuDlg` 的 prefab 路径是 `baoku/BaoKuDlgUI`，`LayerManager.dlgInfo` 里注册了，但 `showDlg(BaoKuDlg)` 的调用点是 prefab 上的按钮（客户端 JS 里搜不到 `BaoKuDlg` 的显式调用）。下一步在主城/活动面板里逐个建筑点，或从 `RedPointManager.checkBaoxiang()` 的 `q.baoxiang` 红点 id 反查按钮。
- `C2S_101` 宝箱积分奖励只回了空 `Boxjf`，没有真实积分累计。

## 入口定位进展（2026-11-14）
- `SystemOpenData.txt` 里 `so_baoku` 宝库：`openType 1`、`open F_PlayerLv`、`openPars 10`、`desc1 当角色到达10级开启`、**`cmd = show,BaoKu`**。
- 也就是说宝库入口是**等级 10 解锁后由系统开启表动态生成的按钮**（不是固定 prefab 按钮），这解释了为什么在 5 级时全场景搜不到入口。
- 已把角色改到 10 级重登验证：主界面右侧多出「福利 / 推荐挂机 / 托管挂机」等按钮，但**宝库按钮仍未出现**，需要继续确认 `show,BaoKu` 这个 cmd 的渲染容器（可能在「福利」或「系统」面板里的图标网格）。

## 副本大厅与「查看奖励」（2026-11-14）
底部左起第 1 个图标（≈(73,1520)）打开的是 **副本大厅 `FubenMeetingView`**（`MainBottom.viewArr[0]`，`sysOpenIds[0]='so_fuben'`）：
- 子页签 `固本 / 副本 / 捆合石`，列表按等级排：狱火裂隙(10级)、蛇沼虫窟、无光矿坑、黑月城堡、切尔诺瑞根，每行 `推荐能力 +NNN`、`免费进入`。
- 每行的宝箱图标「查看奖励」展开的是**该副本的 Boss 掉落预览**（萨尔兰/玛尔尼/堕落者玛拉卡尔/召唤者拉格玛 各带「查看」），不是宝库。
- 结论：`so_baoku`（`cmd show,BaoKu`）对应的 `BaoKuDlg` 仍未在任何可达 UI 里出现；`SysOpenManager.getDatasByAreaidAndRowId()` 说明解锁项是按 `areaid/rowid` 塞进某个图标网格的，下一步要找那张网格配置。
