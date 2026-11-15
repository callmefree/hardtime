# 第 68 轮：M4 长尾 组队副本房间跨连接实时同步（2026-11-15）

> goal_round 5/50（goal-03baa055… active armed），用户 m02589 已授权 M1–M4 全量自主推进；按「日常联调全走多并发虚拟客户端探针、不频繁操作真机」纪律离线推进 M4 长尾，全程**零设备写入**，收尾恢复 9100 `PROTO_DIR=hot` 新代码验收服务。

## 1 背景与定位

- 文档 `docs/final-acceptance.md` / `docs/multiplayer-m3.md` 反复标注「组队 / 公会 / 交易 / PvP 仍是单机内存模拟、未接 `liveCtxs` 实时同步」。本轮把其中「组队副本房间」这一块做实：房间状态变更不再只推给触发者，而是扇出给同房间所有在线连接。
- 房间系统全部集中在 `server/src/rooms.ts`（模块级 `rooms: Map<string, RoomState>`、`createRoom / getRoom / removeRoom / roomPayload / memberOf`）与 `server/src/index.ts` 的 301/302/303/304/305/306/307/308/309/310/311/312/313/316/701 handler。
- 客户端消费者（1.0.482 热更包 `client-hot/`，只读测绘）：`FubenRoomDlg.ts` 的 `initEvent()` 监听 `S2C_303` 调 `updateRoomData(t,i)`，用 `i.playerInfo` / `i.ready` / `i.leaderId` / `i.join` 刷新房间列表与按钮；`FubenManager.ts` 也监听 `S2C_303` 刷新 `myRoomData`。**S2C_303 就是房间 UI 的真实数据源**。

## 2 决定性 GAP（修复前）

- `server/src/index.ts` 的 `304`(加入) / `305`(准备) / `309`(开始) / `kickRoom()`(踢人) 在改完 `RoomState` 后统一 `ctx.send(303, roomPayload(room), 0, 0);` —— 只发给**触发动作的那一个连接**。`liveCtxs` 里 `ctx.roomId` 相同的其他房间成员完全收不到，界面不刷新。
- 该行全局 4 处：`:634`(304) / `:645`(305) / `:658`(309) / `:3133`(kickRoom)。`303` 查询请求 `:624` 带 `uuid` 回显、属请求-响应，**保留单发不扇出**（正确）。
- `308`(被踢) 客户端用 `e.playerId == selfId` 判「我被踢」，其定向 / 广播语义属另一套；本轮**不改 308**（避免范围蔓延），诚实标注为遗留行为。

## 3 实现

### 3.1 `server/src/roomsync.ts`（新建，纯逻辑，零循环依赖）

- 仿 `server/src/multiplayer.ts` / `server/src/chat.ts`：只依赖 `Ctx` 结构子集，不与 `index.ts` 循环 import。
- `export interface RoomPeer { connId:number; roomId?:string; send(msgId,body,code?,uuid?):void; log(...args):void; }`。
- `export function roomPeers<T extends RoomPeer>(all:Iterable<T>, roomId:string, extra:Iterable<T> = []):T[]`：`rid=String(roomId??'').trim()`；`rid` 非空时收 `all` 中 `roomId` 相等者；`extra`（触发动作连接）强制入选；按 `connId` 去重；`rid` 为空只投 `extra`，**绝不误广播给全体在线连接**。

### 3.2 `server/src/index.ts`（6 处原子编辑）

- `:19` import 补 `type RoomState`；`:32` 后加 `import { roomPeers } from './roomsync.ts';`；Ctx 注释 `:127` 改「多连接广播按它筛选同房间成员」。
- 3 处 4 空格 `ctx.send(303, roomPayload(room), 0, 0);` 与 kickRoom 内 2 空格版本统一替换为 `broadcastRoom(room, ctx);`。
- `:3120` 新增 helper：`function broadcastRoom(room: RoomState, trigger: Ctx): void { const payload = roomPayload(room); const peers = roomPeers(liveCtxs, room.roomId, [trigger]); for (const c of peers) c.send(303, payload, 0, 0); trigger.log(`ROOM SYNC ${room.roomId} -> ${peers.length} peer(s)`); }`。
- **默认 OLD 表路径逐字节不变**：房间 `Room` / `RoomList` / `JoinRoom` 等在 `proto/msgmap.json` 与 `proto/hot/msgmap.json` 完全一致（HOT 仅追加新字段），本轮无双表适配需求，但仍 `TABLE=old|hot` 双跑留证。

## 4 探针 `tools/check-room-sync.mjs`（`check-*` 前缀不被 `regress.sh` 收录）

- `--unit`：纯逻辑 8 断言（同房间 / 空 rid / extra 强制 / connId 去重 / trim 空白容错）。
- 端到端：`TABLE=old|hot` / `PORT` / `HOST` / `WORLD_FILE`；**3 个 ws 多并发**：A=test1(pmwfpcy8646b)、B=test2(pm3test2)、C=只 open 不进游戏的无房间旁观连接。
- 17 断言：302 建房(B/C 静默)、304 加入(A 房主 + B 申请者都收 303 且 `playerInfo=2`、C 静默)、305 A/B 双向准备跨连接扇出、309 开始(B 收 303 且 `join=1`)、所有扇出帧 `uuid=0` 且 `code=0`；末行 `PASS|FAIL room-sync`。

## 5 验证（全绿）

- `--unit` 8/8 `PASS room-sync-unit`；`check-chat-routing --unit` 10/10；`check-m4-tail-adapter --audit` `AUDIT_NOTE` 全适配。
- **HOT 19101 隔离服务**（`PROTO_DIR=hot`，独立 `WORLD_FILE` 副本）：`TABLE=hot` 17/17 `PASS room-sync`，`roomId=r1se86 fanoutFrames=8`。
- **OLD 9100 新代码**（默认表）：`TABLE=old` room-sync 17/17、chat-routing 6/6、talent-echo 5/5、m4-tail-adapter 4/4；全量 `TALENT_STRICT=1 bash tools/regress.sh` → **40 passed, 0 failed**（默认路径不回退）。
- 收尾从 `/workspace/.tmp/m4-r68/world-prebackup.json`（md5 `b789f2c3bd0e06e83a30f1986a579b1e`，双角色齐全）恢复干净 world，重启 9100 `PROTO_DIR=hot` 新代码验收服务，复核 4/4 与 curl loopback / relay 均 426。
- `node --check server/src/index.ts`、`node --check server/src/roomsync.ts`、`node --check tools/check-room-sync.mjs` 全过。

## 6 决定性取证帧

- `captures/traffic-room-sync-m4.jsonl` 4 帧（按 `roomId + playerInfo 数量 + ready + join + hex` 去重）：来自 HOT 19101 服务 `traffic-hot.jsonl` 的 8 帧 303 —— **每个房间状态恰好出现 2 次**（A 房主 + B 加入者），证明扇出到同房间全部连接而非只发触发者。
- 状态演进：`members=2 / ready=[] / join=0` → `ready=[pmwfpcy8646b]` → `ready=[pmwfpcy8646b,pm3test2]` → `join=1`；每帧 `name=Room`、`uuid=0`、`code=0`、`hexlen 185/199/209/209`，`roomId=r1se86`。
- 受 `.gitignore` 的 `**captures/*.jsonl` 忽略、由隔离 HOT 服务复现（复现命令见第 9 节）。`node tools/coverage.mjs` 不新增 `msgId`（303 原本已下发）。

## 7 诚实边界

- 只销账「304/305/309/kickRoom 状态变更后 `S2C_303` 扇出给同房间全部在线连接」这一块，**不等于完整组队系统还原**：房间仍是进程内 `Map`、无跨服 / 断线重连回房 / 房间持久化；`308` 被踢推送仍只发触发者（另一套语义，本轮未改）；副本战斗、匹配、奖励结算未做。
- 公会 / 交易 / PvP 仍是单机内存模拟、未接 `liveCtxs` 实时同步；C2S 727 / S2C 1064 全协议、长尾 S2C 清零、`update_res` 前端交互修复、多场景实例仍受 `docs/final-acceptance.md` 硬限制约束。
- 扇出正确性由**多并发虚拟客户端探针**验证（3 个 ws）；**真机双端同屏仍须用户人工双开验收**，Agent 不代填通过。第 65 / 66 / 67 轮把「组队未接 `liveCtxs`」列为未完成是当时快照，本轮已在自动化探针层就组队房间部分销账（按纪律保留原文不删改）。

## 8 设备零写入复核

- `JS=61630948858302b8041853cf08ac77dc` / `MAN=ff4fe57925e5358fa8808732ffdccb36` / `PID=15231` / `update_res_temp ABSENT`，M4 `--keep` 补丁保持原状；本轮未做任何 adb 写入 / 冷启动 / 改 APK 内 assets。

## 9 复现命令

```bash
cd /workspace/hardtime
node tools/check-room-sync.mjs --unit
# 隔离 HOT 服务
PROTO_DIR=hot PORT=19101 WORLD_FILE=/workspace/.tmp/m4-r68/world-hot.json \
  TRAFFIC_LOG=/workspace/.tmp/m4-r68/acceptance/traffic-hot.jsonl node server/src/index.ts &
TABLE=hot PORT=19101 node tools/check-room-sync.mjs
# 默认 OLD 表新代码 + 全量回归
PORT=9100 WORLD_FILE=server/data/world.json node server/src/index.ts &
TABLE=old PORT=9100 node tools/check-room-sync.mjs
TALENT_STRICT=1 bash tools/regress.sh
```

> 注：全量回归服务必须用 `WORLD_FILE=server/data/world.json`（正本）。`probe-drops.mjs` / `probe-multi.mjs` 直接读 `server/data/world.json` 判断存档变化；若服务指向 `/workspace/.tmp/` 下的副本，服务写副本、探针读正本，这两条断言会假失败（第 68 轮实测 38/2 → 改正本后 40/0）。

## 10 纪律

- 「读客户端消费者 → 定字段语义 → 实现 handler/推送 → `check-*` 多并发探针 → `regress.sh` 全量 → 补 docs」固定动作链；改 `server/src/*.ts` 后 `node --check`。
- 临时 / 中间产物一律 `/workspace/.tmp/m4-r68/`（vol2），收尾清理；每个里程碑合理粒度 git commit；`docs/status.md` / `docs/p2-progress.md` / `docs/HANDOVER-next.md` / `docs/final-acceptance.md` 追加第 68 轮段（第 65/66/67 轮原文按纪律保留不删改）。