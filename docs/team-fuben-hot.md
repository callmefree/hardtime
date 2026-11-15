# 组队副本（热更表）：TeamFuben 十六号协议

热更表 `PROTO_DIR=hot` 下，组队副本房间走的是 702–720 / 1012–1013 这一族，**不是** OLD 表的 301–316。OLD 表的实现（见 `docs/p2-teamfuben.md`）保留不动，两条路径共用 `server/src/rooms.ts` 的同一份房间内存态与同一套 `roomPayload()`，只是推送号由 `roomPushId()` 按当前表选（HOT → 703，OLD → 303）。

## 消息表（`proto/hot/msgmap.json` + `proto/hot/gamepb.proto`）

| msgId | 请求 → 响应 | 客户端调用点 | 说明 |
|---|---|---|---|
| 702 | `CreateRoom` → `Room` | `TeamFubenCreateRoomDlg` `sendMsgCallBack` | 建房成功回调里 `myRoomData=t` 并开房间界面，**必须回显 uuid** |
| 703 | `IdMsg{str:roomId}` → `Room` | `TeamFubenManager.openFBRoom` | 查房；同时也是**全量房间推送号**（服务端主动 `uuid=0` 扇出） |
| 704 | `JoinRoom{roomId,pwd,iszhuzhan,magnificationCount}` → 无 resp 类型 | `TeamFubenRoomDlg` btn4/btn7/btn8/btn9 | 申请/加入；`pwd` 非空时客户端先弹 `FubenPwdDlg`；`iszhuzhan=1` 表示助战 |
| 705 | `JoinRoom{mapId,roomId,type}` → 无 resp 类型 | btn1（`type:0`）/ btn5（`type:1`） | 准备 / 取消准备 |
| 706 | `KickRoom{mapId,roomId,playerId}` → 无 resp 类型 | btn2（`playerId=selfId`） | 自己退出房间 |
| 707 | `KickRoom{mapId,roomId[,playerId]}` → 无 resp 类型 | btn0（无 playerId）/ btnTi / btnHuobanTi | 无 playerId = 房主解散；带 playerId = 踢人 |
| 708 | — → `KickRoom` | 服务端推送 | 被踢 / 解散通知，客户端弹提示并 `myRoomData=null` |
| 709 | `StartGame{mapId,roomId}` → 无 resp 类型 | btn3 | 开始；同时是服务端推给全房的「已开始」帧，`code=0` 时房主界面关窗 |
| 712 | `IntStrMsg{[strValue:playerId],intValue:0 同意/1 拒绝}` → 无 resp 类型 | `TeamFubenApplyDlg` btn0/btn1/btnOk/btnNo | 空 `strValue` = 全部同意 / 全部拒绝 |
| 713 | `IdMsg{str:roomId}` → `ApplyRoom{playerInfo[]}` | `TeamFubenApplyDlg` 进入时 + 服务端红点推送 | 申请列表 |
| 714 | `IntStrMsg{strValue:roomId,intValue:1 自由加入/0 需申请}` → `IntStrMsg` | `autoAgreeTog` 开关 | 回包 `intValue` 写回 `roomData.join` |
| 716 | `IdMsg{str:roomId}` → 无 resp 类型 | btn6 | 取消申请 |
| 717 | 无请求体 → `Partners{players[],skillPrograms[],skillDefPrograms[],moNengDefPrograms[]}` | btnHuoban → `FubenHuobanView.refresh(t)` | 伙伴 / 佣兵面板；`players` 就是 `ViewPlayer[]` |
| 719 | `IdMsg{str:playerId}` → 无 resp 类型 | btnHuobanTi（非佣兵时） | 邀请玩家入队 |
| 720 | `Str2Msg{strValue:gid,strValue2:roomId}` → `AroundPlayer{players[]}` | `onlist1Selected` | 取某个组（`ginfoList` 一行）的成员 |
| 1012 | `IntStr3Msg{strValue:gid,intValue:1 入队/0 离队}` → `IdMsg` | btnTi / btnHuobanTi（该组 `isrobot==1` 时） | 佣兵加入 / 移除，仅房主 |
| 1013 | `Str2Msg{strValue:gid,strValue2:followGid}` → 无 resp 类型 | 跟随弹层点选 | 设置佣兵跟随目标 |

## 必须守住的三条载荷不变量（读 `client-hot` 源码定下来的）

1. **`ginfoList` 必须一玩家一组、`gid = 玩家 id`**（佣兵则 `gid = 佣兵 id`，`isrobot=1`）。`TeamFubenManager` 的 S2C_703 处理器先扫 `e.ginfoList`，找不到 `gid==selfId && !isrobot` 且 `e.zzIds` 也没有 selfId 时**整帧丢弃**——这是「房间明明建了但界面不刷新」的唯一根因类别。
2. **`Room.playersNum` = 当前人数，不是人数上限**。上限 5 是客户端 `${playersNum}/5` 里硬编码的字面量（`TeamFubenManager` 漂浮按钮与 `FubenRoomDlg.updateReadyState` 都这么拼），服务端若回上限，界面会一直显示 5/5。
3. **`myApplyStatus` 必须按查看者算**：同一次广播对房主是 0、对已申请者是 1；`roomPayload(room, viewerId)` 因此是按连接生成，不能缓存成一份。

## 服务端实现

- `server/src/rooms.ts`（389 行）持有内存态房间：`RoomState{roomId,roomName,mapId,leaderId,pwd,join,allocationType,playersNum,members[],robots[],ready[],applies,rejects[],invites[],teamMode,magnificationCount,autoAgree,startedAt}`；房间满 = `members.length + robots.length >= playersNum`（`playersNum` 固定 5）。
- `applyToRoom()` 的校验顺序固定为：**已成员 → 已开始 → 被拒名单 → 密码 → 满员 → 自由加入/进申请列表**。顺序写错的直接后果是「密码错误时明明房满了却回密码错」，探针的 36 个单测里有 5 个专压这个顺序。
- `server/src/index.ts` 的 16 个 handler 落在 `// ---- 组队副本（HOT 表 TeamFuben 家族）----` 段。推送统一走 `broadcastRoom(room, trigger)`：对 `roomPeers()` 里每条连接单独 `roomPayload(room, conn.player.id)`，用 `roomPushId()` 选号，`uuid=0`。
- 无响应类型的号（704/705/706/707/709/712/716/719/1013）成功一律回**空 ack 帧**（`ackCode()`），失败回同号 `code=-1` + 空体；客户端只判 `code`。
- 709 开始后必须额外 `broadcastRoom()` 刷一次房间，否则 `canReady` 恒为 1，客户端还显示「准备」按钮。
- 706 / 707 对被踢/退出者单独推 `708`（`ctxsOfPlayer`，多开时每条连接都推），并清该连接的 `roomId`；房主离开 = 解散（全房 708 + `removeRoom`）。
- 佣兵：`partnerCatalog()` 固定三个（`rb-tf-1 佣兵·铁卫` / `rb-tf-2 佣兵·游侠` / `rb-tf-3 佣兵·术士`），`1012` 只允许房主操作，`1013` 只允许指向佣兵组。

## 验证

- `node tools/check-team-fuben.mjs --unit` → **36/36 PASS**（纯逻辑，直接 import `server/src/rooms.ts`，Node 原生跑 .ts）。
- `PROTO_DIR=hot PORT=9104 WORLD_FILE=/workspace/.tmp/tf79/world.json node tools/check-team-fuben.mjs` → **66/66 PASS team-fuben（fanout=25）**。三连接：A=`test1` 房主、B=`test2` 队员、C 只连接不登录；覆盖建房 → 错密码 -1 → 申请 → 申请列表 → 同意 → 准备/取消 → 伙伴面板 → 组内玩家 → 佣兵入队/跟随/离队 → 查房 → 改自由加入 → 邀请 → **开始（A/B 都收 709、canReady=0）** → 退出（B 收 708）→ 已开始再申请 -1 → 拒绝路径 → 解散；并断言 `S2C_703` 扇出**全部 `uuid=0`、`code=0`、且从不发给 C**。
- OLD 表未被破坏：`TABLE=old PORT=19100 ... node tools/check-room-sync.mjs` → 17/17。
- 覆盖度门禁：`node tools/check-coverage-hot.mjs` → `VERDICT=COVERAGE_GATE_GREEN`（C2S 170/1007、S2C 115/846）。

## 诚实边界

- 房间是**内存态**，进程重启即清空；不落 world.json（符合「房间是临时态」的语义，但也意味着重启后 `ctx.roomId` 全部失效）。
- 副本内战斗/掉落/结算不在本轮范围：709 只把房间标记为已开始，没有真正下发副本场景实例（那是 `scene-instance-m4` 那条线）。
- 客户端 `FubenHuobanItem` 的加人/技能入口（1073/1081/334/328）仍是兜底空包。
- 助战（`iszhuzhan=1`）只记录在 `zzIds` 并据此放行 `ginfoList` 校验，没有独立的席位/增益逻辑。
- 真机双开验收仍是唯一暂停门禁。
