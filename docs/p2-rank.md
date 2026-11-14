# 春节余项（743/746）与排行榜（621/631）

这三条都**没有请求体**（`ClientProtoMap` 里没有对应 `C2S` 类型），客户端在登录时直接 `sendMsg(id, null)`，所以服务端只要按响应 id 回包即可。

## 743 NewYearInfo

```
NewYearInfo{ repeated IntStrMsg huodongdata = 1; int32 ydcount = 2; int32 ydAllcount = 3 }
```

`ydcount` / `ydAllcount` 是元旦（摇签）次数与总次数，春节活动面板用。**必须让编码结果非空**，否则客户端把载荷当 `null`（见 `docs/protocol.md` 的「空载荷陷阱」），所以这里塞了一条 `huodongdata`。

## 746 NianShouInfo

```
NianShouInfo{ ArenaRankInfo ranklist=1; int32 myRank=2; int32 timeType=3; int32 time=4;
              int32 nianshouHp=5; int32 donate=6; int32 enterCount=7 }
```

年兽世界 Boss 的排行血量面板。单机没有世界 Boss，`nianshouHp` 给 100 占位、其余全 0，保证编码非空。

## 621 名人堂 MingRenTangRes

```
MingRenTangRes{ repeated MingRenTangInfo list = 1 }
MingRenTangInfo{ int64 time=1; string id=2; repeated ViewPlayer playerInfo=3; int32 state=4; string leaderId=5 }
ViewPlayer{ PlayerMsg playerMsg=1; repeated Pmap attrs=2; repeated ItemInfo equipList=3; ... }
```

客户端登录时会带 **uuid** 发 621（`uuid=109`，在等回调），此前走通用兜底被 `GENERIC_SKIP` 跳掉 → 回调永不到达。现在返回一条自己的记录（`state:1`、`leaderId` = 自己），`playerInfo[0].playerMsg` 带 `lv/race/vocation/sex/id/name/zhanli/serverId`。

## 631 竞技场排名 ArenaRankInfo

```
ArenaRankInfo{ repeated ArenaRankPlayer arenaRankPlayer = 1; int32 myRank = 2; int32 myScore = 3 }
ArenaRankPlayer{ id,name,lv,fight,score,isRobot,rank,curTouxinag,curChenghao,playerInfo,vocation,serverId }
```

单机没有真实对手，返回「自己 + 两名机器人」（`isRobot:1`，名字「见习骑士」「流浪法师」），`myRank=1`。

## 验证

探针 `tools/probe-rank.mjs`：

```
743 {"huodongdata":[{"intValue":1,"strValue":"newyear"}],"ydcount":0,"ydAllcount":0}
746 {"ranklist":{"myRank":0,"myScore":0},"nianshouHp":100,...}
631 {"arenaRankPlayer":[{"id":"pmwfpcy8646b","name":"定心丸千雁","lv":50,"fight":2000,"score":1200,"rank":1},...],"myRank":1,"myScore":1200}
```

真机登录日志：

```
<- C2S_621 uuid=109 bytes=0
-> S2C_621 MingRenTangRes code=0 uuid=109 bytes=96
```

`[PAT]dispatch` 计数 **0**。名人堂 / 竞技场面板的 UI 还没在真机上打开验证（入口在砂城，需先进城再点「排行榜」建筑 `(290,315)`）。
