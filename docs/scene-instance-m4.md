# 第 73 轮：M4 长尾 多场景实例（副本按组队分实例隔离）

> 状态：✅ 已交付并提交（2026-11-15）。全程零设备写入；日常联调走多并发虚拟客户端探针，不频繁操作真机。
> 关联：`docs/multiplayer-m3.md`（AOI 骨架 / 人工验收清单）、`server/src/multiplayer.ts`、`server/src/roomsync.ts`、`docs/next-phase-plan.md`（总目标「多场景实例」）。

## 1. 背景与真实缺口

- 自动 `goal_round 10/50`（`goal-03baa055-8e3e-4180-911f-c5d0344cd493` active armed），用户 m02589 已授权 M1→M2→M3→M4 全量自主推进、日常联调走多并发虚拟客户端探针、唯一暂停门禁＝真机 `--keep` 供人工双开验收（round 1/50 已达成并出清单）。
- 前九轮已交付 AOI(`multiplayer.ts`) / 聊天(`chat.ts`) / 组队房间(`roomsync.ts`) / 拍卖(`auctionsync.ts`) / 竞技榜(`arenarank.ts`) / 公会(`guildsync.ts`) / 竞技场 PvP(`arenapvp.ts`) 七类跨连接同步；本轮攻克 M3 总目标最后一个未销账核心项「多场景实例」。
- **GAP**：`server/src/multiplayer.ts` 的 `byMap` 只用 `mapId` 作 key（`:18 const byMap = new Map<string, Set<MpPeer>>();`）。同一副本（如 `f1001`）的所有连接挤进同一个 Set，不同队伍互相看见（`S2C_16` 互见 / `S2C_19` 位置扇出），没有按队伍 / 副本实例隔离。房间 `server/src/rooms.ts` 虽然按 `roomId` 分房，但 AOI 视野层对此无感知。
- `docs/multiplayer-m3.md:112` 未实现项仍列「多场景实例」；`docs/final-acceptance.md:14` 总目标含「多场景实例与 AOI 视野广播」。

## 2. 客户端消费者语义（只读复核）

- AOI 消息 OLD / HOT 同名同号、无需双表适配：`13/14` req=`MoveReq` resp=`MoveReq`；`16` resp=`AroundPlayer{repeated ViewPlayer players=1}`；`19` resp=`PositionResp{id,x,y,dir}`；`21` resp=`IdsMsg{repeated string strs=1}`；`27` req=`IdMsg` resp=`PlayersRes{repeated AuthPlayer players=3}`；`201` resp=`MapChangeRes`。
- 房间消息：`302` req=`CreateRoom` resp=`Room`（`roomId` 形如 `r` + 36 进制序号 + 时间戳后 4 位）；`304` req=`JoinRoom` resp=`None`；`309` req=`StartGame` resp=`None`；`303` 房间状态扇出。`304` handler 按 `d.roomId` 取房、成员去重 push、置 `ctx.roomId=room.roomId`。
- **客户端无实例协议字段**：`client-hot/`（MapManager / FubenManager / NetClient）全库 instance 类字段 distinct 仅 `getInstance/instance/destroyInstance`，无 `instanceId/copyId/sceneId/lineId`。故复合 key 只能是**服务端内部视角**，不改协议、不改客户端。
- `MapManager.doEnterMap` 靠 `S2C_201` 触发；`server/src/maps.ts:52` `isDungeonMap(id)` 用字符类匹配 `f` 前缀副本（`f1001` 等，主城 `m1001` 不算）。

## 3. 设计：复合 sceneKey

- `sceneKeyOf(mapId, roomId)`：`roomId` 非空且 `mapId` 以 `f` 前缀 + 数字开头时返回 `mapId#roomId`（按队伍分实例），否则返回纯 `mapId`。
- **默认退化保持不变**：无组队 / 主城 / 单人副本（`roomId` 空）时 `sceneKeyOf` == 原 `mapOf` 返回值，逐字节等价旧行为。40 个 `probe-*.mjs` 无一发 `302/304/309/310`，`roomId` 恒空 → 复合键退化为纯 `mapId`，`probe-multi.mjs` 的 16/19/21/27 断言零影响。
- 迁移触发点：建房 `302` / 加入 `304` / 匹配 `310` 后 `ctx.roomId` 被赋值，随即 `mpJoin(ctx)` 用新复合 key 重算场景 → `announceLeave` 向旧实例同伴发 `S2C_21`、加入新实例 Set、双向发 `S2C_16`。进副本 `209` / 退出 `214` 清 `ctx.roomId` 避免残留把主城连接错误分实例。
- `mpPeers(mapId)` 汇总纯 key 与所有 `mapId#...` 分实例之和；新增 `mpInstanceKeys()` 返回全部在线 sceneKey 便于诊断 / 探针断言。

## 4. 实现（OLD / 默认路径逐字节语义不变）

- `server/src/multiplayer.ts` 3 处：① `MpPeer` 接口加 `roomId?: string`；② `mapOf` 改为 `sceneKeyOf` 组合（导出 `sceneKeyOf` 供单测）；③ `mpPeers` 按前缀聚合分实例 + 新增 `mpInstanceKeys()`。
- `server/src/index.ts` 5 处累积编辑（base64 编码 old/new、`cur=cur.replace(old,new,1)` 一次性写，各锚点 `count=1`）：`302` 建房后插 `mpJoin(ctx)`；`304` 加入后插 `mpJoin(ctx)`；`310` 匹配后插 `mpJoin(ctx)`；`209` 改为先 `ctx.roomId = undefined` 再 `enterMapAt`；`214` 退出 `enterMapAt` 前插 `ctx.roomId = undefined`。
- `node --check server/src/index.ts server/src/multiplayer.ts` 均 OK。

## 5. 探针 `tools/check-scene-instance.mjs`

- `check-*` 前缀不被 `tools/regress.sh` 收录，避免污染 40 探针全量回归计数。
- `--unit` 21 断言：`sceneKeyOf` 矩阵 11 项（主城不拆 / 副本无 room 纯 key / `f1001#r1` / roomId trim / 两队不同 / 组队 vs 单人不同 / 不同副本 / null 容错 / 非 f 前缀不拆）+ 假 peer `mpJoin` 实例隔离 10 项（A/C 同 r1 互见、B 在 r2 不互见、`mpInstanceKeys` 含两个复合 key 且无纯 `f1001`、`mpPeers('f1001')=3` / `mpPeers('f1001#r1')=2` / `mpOnlineCount=3`）。
- 端到端 13 断言（双 ws 双账号，OLD/HOT 双表各跑）：基线 `f1001` 互见 16 → 各建一队 `302` 拿到不同 `rA/rB` → `S2C_21` 迁移离场 → 清屏发 `27/13` 验证名册无对端、A 移动不扇出 `19`、无 `16` 跨实例 → B 发 `304` 带 `rA` 合并 → 双向 `16` 互见、`27` 名册含 B、A 移动扇出 `19`。末行 `PASS|FAIL scene-instance`。

## 6. 验证（全绿）

- `--unit` **21/21** `PASS scene-instance-unit`；隔离 `TABLE=old PORT=19101` **13/13**、`TABLE=hot PORT=19102` **13/13**（`rA/rB` 均不同）。
- 默认 OLD 表全量 `TALENT_STRICT=1 bash tools/regress.sh` → **40 passed, 0 failed**（`docs/p2-regress.md`）。
- `node tools/coverage.mjs` → `handlers=156 / seen=114 / seenTodo=0 / S2C 已下发 127-of-303`（未下发 176/303）。复合键是内部视角、不新增 msgId，符合预期。
- 收尾 9100 `PROTO_DIR=hot` 新代码 **15 项全套验收 EXIT 全 0 / `ACCEPTANCE_ALL_GREEN`**（含新增 `scene_unit` 21/21、`scene_hot_9100` 13/13，详见 `docs/status.md` 第 73 轮段）。
- `node --check` / `bash -n` / `py_compile` 全过；设备零写入：`JS=61630948858302b8041853cf08ac77dc` / `MAN=ff4fe57925e5358fa8808732ffdccb36` / `PID=15231` / `update_res_temp ABSENT`，M4 `--keep` 补丁保持原状。

## 7. 决定性取证

- `captures/traffic-scene-instance-m4.jsonl` 11 帧 / 6575 B / md5 `2c5129ed2a1c19938ebb9d4eafc3ed79`，筛自 HOT 19102 端到端 traffic 的 `kind=s2c && msgId∈(16,19,21,27,302,303)`、按 `(msgId,hex,data)` 去重：`byMsg {16:3, 19:3, 21:1, 27:1, 302:2, 303:1}`。
- 关键帧：迁移 `21 strs=['pmwfpcy8646b']`（建队离场）、合并 `16` 双向互见、`19` 扇出 `id=pmwfpcy8646b`/`pm3test2`、`27 roster=['pm3test2']`；隔离期无对端 `16/19`。
- 独立解码 `DECODE_MATCH 11/11` / `EVIDENCE_OK`（roundtrip hex 相等 + decodable + 关键字段非空）。受 `.gitignore:7` 的 `**captures/*.jsonl` 忽略，由隔离 HOT 服务复现。

## 8. 诚实边界

- 只销账「服务端 AOI 在线表按 `mapId#roomId` 分副本实例 + 建房/加入/匹配/进出副本触发实例迁移 + 跨实例不互见不扇出」这一块。
- **不等于完整多场景还原**：实例仍在单进程内存 `byMap` Map、无持久化 / 跨服 / 分线、无真实副本战斗与结算按实例隔离（怪物 / 掉落仍按 `ctx` 连接）、`309` 只置 `room.join=1` 不切客户端场景、客户端本身无实例字段（复合 key 纯服务端内部视角）。
- C2S 727 / S2C 1064 全协议、长尾 S2C 清零、`update_res` 前端交互修复仍未达成；拟合配置值不宣称与官方一致。扇出正确性由多并发虚拟客户端探针验证，**真机双端同屏仍须用户人工双开验收**（唯一暂停门禁，《人工验收清单》见 `docs/multiplayer-m3.md` 第 8 节），Agent 不代填通过。
- 第 62 轮把 `byMap` 分场景记为「多场景实例已实现」是当时快照（仅按 mapId），本轮补上按队伍 / 副本实例隔离（按纪律保留原文不删改）。

## 9. 复现命令

```bash
cd /workspace/hardtime
node tools/check-scene-instance.mjs --unit
TABLE=old PORT=19101 node tools/check-scene-instance.mjs
TABLE=hot  PORT=19102 node tools/check-scene-instance.mjs
TALENT_STRICT=1 bash tools/regress.sh
node tools/coverage.mjs
```

详见 `docs/status.md` / `docs/p2-progress.md` / `docs/HANDOVER-next.md` / `docs/final-acceptance.md` 第 73 轮段。