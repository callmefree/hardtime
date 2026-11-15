# M3 多人 AOI 视野广播与状态隔离（2026-11-15）

> 阶段：M1 ✅ 84fd1a8 → M2 ✅ 738c504 → **M3 本轮** → M4 待推进。全程零设备写入；日常联调只走多并发虚拟客户端探针。唯一暂停门禁＝联机里程碑全自动化探针绿灯后、须真机 `--keep` 部署供用户人工双开验收时，输出《人工验收清单》并申请设备写入 + 冷启动授权。

## 1. 本轮交付清单

| 交付物 | 路径 | 作用 |
|---|---|---|
| 多人世界模块 | `server/src/multiplayer.ts` | 在线表 / 场景实例 / AOI 视野扇出 / 连接间状态隔离 |
| 服务端挂接 | `server/src/index.ts`（6 处 + 27 handler） | 进角色 / 切场景 / 移动 / 离场 挂 mpJoin·mpMove·mpLeave·mpRoster |
| 双角色预置 | `tools/seed-multiplayer.py` | 幂等生成 `test2`（`pm3test2`）角色存档 |
| 多并发探针 | `tools/probe-multi.mjs` | 双 ws 连接 7 项断言（扇出 / 名册 / 隔离 / 离场移除） |
| 取证 | `captures/traffic-multi-m3.jsonl` | 7 帧真实值（16=2 / 19=3 / 21=1 / 27=1），decode 口径等价 + roundtrip 双校验 |
| 依据文档 | `docs/multiplayer-m3.md`（本文） | 架构 / 消费者复核 / 销账 / 诚实边界 / 人工验收清单 |

## 2. 架构：在线表 + 场景实例 + AOI 扇出

- `server/src/multiplayer.ts` 用两个模块级表：`byMap: Map<mapId, Set<MpPeer>>`（按场景分实例）与 `loc: Map<connId, mapId>`（连接当前场景）。`MpPeer` 是结构化接口（`connId/player/px/py/send/log`），不 `extends Ctx`，避免与 `index.ts` 循环 import。
- `AOI_RADIUS = Number(process.env.AOI_RADIUS ?? 400)`；`inRange(a,b)` 用平方距离比较，视野外的移动不扇出。
- `mpJoin(peer)`：先离旧场景 → `kickSameRole` 顶掉同 `roleId` 的旧连接（防止两个 Ctx 共享同一 `PlayerRecord` 引用互相污染）→ 入新场景 → 对同场景每个 `q` 双向 `peer.send(16,{players:[viewOf(q)]})` 与 `q.send(16,{players:[viewOf(peer)]})`。
- `mpMove(peer)`：对同场景视野内 `q` 发 `q.send(19,{id,x,y,dir:0})`。
- `mpLeave(peer)` / 切场景：对同场景其余 peer 发 `q.send(21,{strs:[peer.player.id]})`（移除实体）。
- `mpRoster(peer)`：返回同场景其他在线玩家的 `AuthPlayer` 名册（供 `C2S_27`）。
- `viewOf(peer)` 组 `ViewPlayer`：`playerMsg` 带 `lv/race/vocation/sex/id/name/x/y/px/py/speed:200/currHp/maxHp/currMp/maxMp/death:0/group/serverId`，`attrs` 为数组（`{key:20000,value:lv}`、`{key:20024,value:0}`），`equipList/skillList/cpEquipList` 为空数组，`currEquipUse:0`、`masterName` 空串。

## 3. 客户端消费者级复核（决定下发什么字段）

| 消息 | 客户端真实消费者 | 结论 |
|---|---|---|
| `S2C_16` AroundPlayer | `NetClient.ts` `netFun[S2C_16]` → `MapManager.addUsers(t)` | 必须带 `playerMsg`（尤其 `id/name/x/y`）与 `attrs` 数组 |
| `S2C_19` PositionResp | `netFun[S2C_19]` → `recorrectPos(dir,x,y)` | 扇出 `{id,x,y,dir}` |
| `S2C_21` IdsMsg | `netFun[S2C_21]` → `ThingManager.removeThings(t)` | **移除实体的真实语义是 21**（`strs:[id]`） |
| `S2C_27` PlayersRes | `netFun` **无注册**（registered=False） | 名册已下发但客户端无消费者，按硬限制如实标注 |

- **契约笔误更正**：`docs/next-phase-plan.md` M3 交付项写「A 离场 → 校验 `27` 移除」，实测 `client-hot/NetClient.ts` 中 `S2C_27` 无 `netFun` 注册，真实移除是 `S2C_21 removeThings`；本轮按客户端真实消费实现 `21`、`27` 作为名册 handler 保留。
- **16 崩溃风险复核**：1423 模块热更版 `NetDataManager.createByEyeUser(e)` 对主/副手装备槽已用可选链 `i=(null==(y=e.equipList)||null==(y=y[n.ZHUSHOU])?void 0:y.tempId)??''` 兜底；`MapManager.addUsers` 只解引用 `e.playerMsg.*` 与 `e.attrs`。故下发 `ViewPlayer` 的空 `equipList` 不会触发旧 `client-js` 观察到的空槽崩溃，但字段必带齐全（见第 2 节）。

## 4. 服务端挂接（6 处 + 27 handler）

| 位置 | 挂接 | 触发 |
|---|---|---|
| `:31` import | `import { mpJoin, mpLeave, mpMove, mpRoster }` | 引入多人模块 |
| `13`/`14` handler 内 | `mpMove(ctx);`（在改 px/py 的 if 块外） | 客户端移动 → 扇出 19 |
| `:2009` 新增 | `27: (_d, ctx, uuid) => { const r = mpRoster(ctx); if (!r.length) return ctx.ack(27, uuid); ctx.send(27,{players:r},0,uuid); }` | 请求同场景名册 |
| `enterMapAt` 内 `ctx.send(201,...)` 后 | `mpJoin(ctx);` | 切场景 → 重算 AOI / 离旧场景 |
| `enterRole` 末尾 `pushExtend(ctx);` 后 | `mpJoin(ctx);` | 进角色 → 推 16 互见 |
| `ws.on(close)` | `liveCtxs.delete(ctx); mpLeave(ctx);` | 断线 → 推 21 移除 |

- 状态隔离：`World` 本就按 `accountId` 隔离（`listByAccount`）；`kickSameRole` 额外防同角色双连接共享引用。聊天 `351/352` 既有逻辑已 `for (const c of liveCtxs)` 跨连接广播。

## 5. 双角色预置与多并发探针

- `tools/seed-multiplayer.py`（幂等、`WORLD_FILE` 可覆盖、`--check-only`、atomic `.tmp`+`os.replace`）：缺 `test2` 时 `copy.deepcopy(test1)`，设 `accountId=test2` / `id=pm3test2` / `name=联机测试二号` / 同 `mapId` / `money=12345`。连跑三次 `created=true/false` 收敛；`world.json` 被 `.gitignore:9` 忽略，本工具为权威复现入口。
- `tools/probe-multi.mjs`：test1/test2 双账号双 ws 连接，摆位法让 A/B 坐标确定且邻近，7 项断言：① A 收到含 B 的 `S2C_16` ② B 收到含 A 的 `S2C_16` ③ `S2C_27` 名册含 B ④ A 移动 → B 收到 `S2C_19` 扇出 ⑤ A 强化后 test2 存档不变（隔离） ⑥ A 强化后 test1 存档变化（断言非空洞） ⑦ A 断线 → B 收到 `S2C_21` 移除。

## 6. 取证、覆盖度与回归

- `captures/traffic-multi-m3.jsonl`：从隔离服务 traffic 按 `(msgId,hex)` 去重、只取 `kind=s2c`，写 7 帧（16=2 / 19=3 / 21=1 / 27=1）。取证文件命中 `.gitignore:7 captures/*.jsonl`，不进 git（与既有纪律一致）。
- 严谨校验：`toObject(defaults:false)` 会省略嵌套 message 显式 0 值与空 repeated，故不能用原始 `data` 直接 `JSON.stringify` 比；改用 **decode 口径对等**（fromWire 与 fromData 都经同一 `toObject`）+ roundtrip hex 双校验 → `DECODE_EQUIVALENT 7/7`、`ROUNDTRIP_HEX 7/7`、`VERDICT EVIDENCE_OK`。
- `node tools/coverage.mjs` → `handlers=146 / seen=114 / seenTodo=0 / S2C 未下发 181/303`，即 **已下发 122/303**（较 M2 的 118/303 净增 `16/19/21/27` 四条；handler 145→146 因新增 27）。
- 全量回归 `TALENT_STRICT=1 bash tools/regress.sh` → **40 passed, 0 failed**（M3 新增 `probe-multi.mjs`，40 个探针全绿），结果见 `docs/p2-regress.md`。

## 7. 硬限制销账与诚实边界

- `docs/final-acceptance.md` 未达成项 #7 原写「`16/19/21/27` 多人世界不实现 / 其他玩家实体仍未做」：M3 已实现 `16`（周围玩家互见）、`19`（位置纠正扇出）、`21`（离场移除）的 **AOI 视野广播骨架**并经 7/7 多并发虚拟客户端探针验证；`27` 名册已下发但客户端 `S2C_27` 无消费者（如实标注）。
- **仍未做 / 不在本轮**：组队房 `rooms.ts`、公会 `guild.ts`、交易 / 拍卖、PvP 目前是单机内存模拟 + 已注册 handler，**尚未接入 `liveCtxs` 做实时多连接同步**；真实「多端同屏、实时组队/PvP/交易」体验须用户人工双开验收（唯一暂停门禁）。`181 SkillMsg` / `183 TalentMsg` 仍按原硬限制（无消费者 / 空回调）不实现。
- 拟合值只保证协议合法与客户端不崩，不宣称与官方数值一致；掉落池概率 / 刷怪坐标 / 玩家经验曲线仍私有（见 `docs/config-fit-m2.md`）。

## 8. 唯一暂停门禁 → 《人工验收清单》（已授权，部署产物前置中）

> 触发条件：本联机里程碑全部自动化探针绿灯后，须真机 `--keep` 部署供用户人工双开验收时停下申请。**授权已于 m03102 到达（批准部署并保留（--keep）（推荐））**；写设备私有目录 + 冷启动先备份。当前离线产物（M4 五补丁）已全绿，待起容器 9100 多人服并预置双角色后执行已授权部署。

- 测试账号：`test1`（角色 `pmwfpcy8646b`，主端）/ `test2`（角色 `pm3test2`，副端），均已预置、同地图 `f1001`。
- 触发步骤：① 先起容器多人服（PORT=9100 绑 0.0.0.0，宿主 relay9100.py 转发到 172.27.0.2:9100）并 `seed-multiplayer.py` 预置 test1/test2；② 以 `bash tools/deploy-m4.sh --keep` 部署 **M4 五补丁产物**（含直连本地服 / 跳过 SDK / 自动进游戏，见 `docs/hotpatch-deploy-m4.md`）并冷启动；③ 双端分别登录 `test1` / `test2`（本地 loginTest 界面，账号手输）；④ 主端移动，观察副端是否出现主端角色并跟随（16/19）；⑤ 主端断线，观察副端角色消失（21）；⑥ 手动核对组队 / 公会 / 交易 / PvP 入口（本轮标注为单机模拟，未做实时同步）。
- 预期现象：双端互见 + 位置跟随 + 离场移除；未实现项（实时组队/PvP/交易）如实记录，不伪造通过。
- 回滚：验收后按 `bash tools/deploy-m4.sh`（无参，部署后自动回滚）或 `bash tools/deploy-m4.sh --check-only` 复核；M4 派生版 verify 保留 EXIT-trap 全路径兜底，恢复官方基线 `6ade…/3c6f…`。

## 9. 复现命令

```bash
cd /workspace/hardtime
python3 tools/seed-multiplayer.py                 # 幂等预置 test2
PORT=9100 TRAFFIC_LOG=/workspace/.tmp/m3/t.jsonl node server/src/index.ts &
node tools/probe-multi.mjs                        # 7/7 PASS multi
TALENT_STRICT=1 bash tools/regress.sh             # 全量探针
node tools/coverage.mjs                           # 146 / 122-of-303
```

## 10. 全局纪律

- 改 `server/src/*.ts` 后 `node --check`；隔离端口起服务、不写真机（除已授权里程碑）。
- 临时 / 中间产物一律 `/workspace/.tmp/`；取证 `.jsonl` 不进 git；`present` 用绝对路径。
- 历次覆盖度 / 探针数快照一律保留原文 + 导航注记，不删改旧数据。
