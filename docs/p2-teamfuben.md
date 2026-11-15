# 组队副本：房间协议（301–316 / 701）

> 热更表（`PROTO_DIR=hot`）下组队副本走的是 **702–720 / 1012–1013 这一族**，与本文件的 301–316 是两套消息号、共用同一份 `server/src/rooms.ts` 房间内存态。热更表侧的完整说明见 `docs/team-fuben-hot.md`。

## 消息表（`client-js/TeamFubenManager.ts`、`FubenRoomDlg.ts`、`FubenApplyDlg.ts`、`FubenMeetingView.ts`）

| msgId | 请求 → 响应 | 发送方式 | 说明 |
|---|---|---|---|
| 301 | `RoomConditions{mapId}` → `RoomList{mapId, room[]}` | `sendMsg`（靠 S2C 事件渲染） | 普通副本房间列表 |
| 701 | 同上 | `sendMsg` | 团队副本列表，**结构与 301 完全相同**，所以响应 id 必须跟着请求走 |
| 302 | `CreateRoom{mapId,zhanli,pwd,allocationType,join}` → `Room` | `sendMsgCallBack` | 必须回显 uuid；客户端 `myRoomData=t` 后直接开房间界面 |
| 303 | `IdMsg{str:roomId}` → `Room` | `sendMsgCallBack` | 查房间 / 服务端推送刷新都用它 |
| 304 | `JoinRoom{mapId,roomId,pwd,type}` → **无配对响应** | `sendMsgCallBack` | 只能推 `S2C_303` 让界面刷新 |
| 305 | `JoinRoom`（准备/取消） | `sendMsgCallBack` | 同上，推 `S2C_303` |
| 306/307 | `KickRoom{mapId,roomId,playerId}` | `sendMsg` | 推 `S2C_308` + `S2C_303` |
| 308 | — → `KickRoom` | 服务端推送 | 被踢通知 |
| 309 | `StartGame{mapId,roomId}` | `sendMsg` | 房间置 `join=1` 后推 `S2C_303` |
| 310 | `RoomMatch{mapId,types,type}` → 无配对响应 | `sendMsgCallBack` | 单机直接建一个房间当匹配成功 |
| 311 | 无请求体 → `Room` | — | 当前房间 |
| 312 | `IntStrMsg{intValue:0 申请/1 取消, strValue:目标玩家}` | `sendMsgCallBack` | 无响应类型，回一帧同结构空包免得回调悬着 |
| 313 | `IdMsg{str:roomId}` → `ApplyRoom{playerInfo[]}` | `sendMsg` | 房主看申请列表 |
| 316 | `IntStrMsg` → `IntStrMsg` | `sendMsgCallBack` | 同意/拒绝，`intValue` 回写 `join` |

## 结构

`Room{roomId, roomName, zhanli, mapId, allocationType, join, playerInfo[ViewPlayer], leaderId, playersNum, ready[], pwd, canReady, myApplyStatus, ginfoList[]}`。

`ViewPlayer` 里真正被渲染的是 `playerMsg{lv,race,vocation,sex,id,name,zhanli,serverId,group}`，其余 `attrs/equipList/skillList` 给空的即可（与名人堂 621 的写法一致）。

## 实现（`server/src/rooms.ts` + `server/src/index.ts`）

- 房间是**内存态**（`Map<roomId, RoomState>`），不写 world.json——单机下重启即清空，符合「房间是临时态」的语义；
- `createRoom(mapId, member, {pwd, allocationType, join})` 生成 `r<seq><时间戳后4位>` 的房间 id，房名 `${leader.name}的队伍`，`playersNum` 固定 5；
- `roomPayload(room)` 生成协议对象；`memberOf(p)` 从玩家存档取快照（`zhanli = 1000 + lv*20`）；
- 301 与 701 共用一个 helper `sendRoomList(ctx, uuid, mapId)`，靠新加的 `Ctx.lastMsgId`（分发前赋值）决定回哪个 id；
- 304/305/306/309/312 这些「无配对响应」的请求，一律以 `S2C_303 Room` 推给发起者，客户端房间界面靠它刷新成员/准备状态。

## 验证

探针 `tools/probe-room.mjs`：

```
301 -> rooms=0
302 -> roomId=r1m8b4 name=定心丸千雁的队伍 members=1
303 -> leader=pmwfpcy8646b join=0
305 -> ready=1
309 -> join=1
311 -> roomId=r1m8b4
301 after -> rooms=1
PASS room
```

真机：进 `f1001 烈焰裂隙` 后客户端发 `<- C2S_301 RoomConditions {"mapId":"f1001"}`，服务端 `ROOM LIST 301 map=f1001 n=1`，`[PAT]dispatch` 计数 0。
