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

## 8. 唯一暂停门禁 → 《人工验收清单》（部署已完成·环境就绪·现停门禁）

> 本联机里程碑全部自动化探针绿灯（`tools/probe-multi.mjs` 7/7 + 全量 40/0），真机 `--keep` 部署已按 m03102 授权执行 PASS·补丁已保留（第 64 轮，见 `docs/hotpatch-deploy-m4.md` 第 9 节与 `docs/evidence/hotpatch-m4-deploy-20261115/`）。**以下环境已就绪，无需用户再起服务或部署；现停在唯一暂停门禁，等待用户人工双开实测。**

> **第 65 轮切表前置修复（必读）**：第 64 轮部署后 9100 曾跑旧表 226/303，而设备是 1.0.482 热更客户端（727/1064），登录进游戏 `S2C_4` 用新表解码必崩（`index out of range: 9 + 1 > 9`）。本轮已将 9100 验收服务切到 `PROTO_DIR=hot`，经 loopback 与宿主 relay（设备同入口）的 `tools/check-hot-client.mjs` 均 7/7、`VERDICT=HOT_TABLE_SWITCH_FIXES_HOT_CLIENT`，`tools/check-talent-echo.mjs`（hot）5/5；详见 `docs/hot-table-switch-m4.md`。**现才具备按下列步骤人工双开验收的前提。**

> **第 69 轮补记**：9100 验收服务已重启为 `PROTO_DIR=hot` 新代码（job `bash-e3819de2890a4bcb`），新增 `server/src/auctionsync.ts` 拍卖行交易跨连接实时同步（164/161/162 后 `S2C_163` 扇出给其他在线连接、按连接个性化过滤自己挂牌）；`TABLE=hot PORT=9100` 的 `check-auction-sync.mjs` 22/22、`check-hot-client.mjs` 7/7、`check-talent-echo.mjs` 5/5、`check-relay-chain.mjs` PASS 全绿，切表结论与验收步骤不变。详见 `docs/auction-sync-m4.md`。

> **第 66 轮补记**：9100 验收服务已重启为 `PROTO_DIR=hot` 新代码（job `bash-e3819de2890a4bcb`），补齐 `resp:53/54/266/621` 四处 `isHot()` 双表适配（详见 `docs/hot-table-switch-m4.md` 第 10 节）；loopback 与 relay 的 `check-hot-client.mjs` 各 7/7、`check-m4-tail-adapter.mjs` 4/4、`check-talent-echo.mjs` 5/5、`check-relay-chain.mjs` PASS 全绿，切表结论不变、验收步骤不变。

> **第 70 轮补记**：9100 验收服务已重启为 `PROTO_DIR=hot` 新代码（job `bash-97c7a1531f2847eb`），新增 `server/src/arenarank.ts` 竞技场排行榜跨连接实时榜单（聚合 `liveCtxs` 在线真人 + 登录 / 离场扇出 `S2C_631` + 逐连接 myRank/myScore + 双表 maxRank）；`TABLE=hot PORT=9100` 的 `check-arena-rank.mjs` 18/18 与全套 9 项验收 EXIT=0 全绿，切表结论与验收步骤不变。详见 `docs/arena-rank-m4.md`。

> **第 71 轮补记**：9100 验收服务已重启为 `PROTO_DIR=hot` 新代码（job `bash-f9b45bae52ab44eb`），新增 `server/src/guildsync.ts` 公会全局共享与入会流转（进程内共享 GuildRegistry + 按 `guild.id` 引用重链 + `232`申请/`251`审批/`248`退出 + `253`列表发现 + `267`一键申请 + `233/240/250` 跨连接扇出）；`TABLE=hot PORT=9100` 的 `check-guild-sync.mjs` 29/29、`--unit` 19/19 与全套 11 项验收 EXIT=0 全绿，切表结论不变、验收步骤不变。**据此更正 8.3 第 5 步与 8.4 的旧口径**：组队（第 68 轮）/ 公会（第 71 轮）/ 交易（第 69 轮）/ 排行榜（第 70 轮）已接入 `liveCtxs` 跨连接同步，**仍缺实时 PvP 与多场景实例**；真机双端同屏仍须用户实测。详见 `docs/guild-sync-m4.md`。

> **第 72 轮补记**：9100 验收服务已重启为 `PROTO_DIR=hot` 新代码（job `bash-310f091acefd4702`），新增 `server/src/arenapvp.ts` 竞技场实时 PvP 跨连接结算（`632/634/635/636/637/638/640/643` 八个 handler + 双视角 `FightResult` + 双端 638/640/643/631 扇出 + 共享 636 战报）；`TABLE=hot PORT=9100` 的 `check-arena-pvp.mjs` 26/26、`--unit` 18/18 与全套 13 项验收 EXIT=0 全绿，切表结论不变。**据此更正 8.3 第 5 步与 8.4 的旧口径**：实时 PvP 已接入 `liveCtxs` 跨连接结算（自动化探针层销账），**仍缺多场景实例**；真机双端同屏仍须用户实测。详见 `docs/arena-pvp-m4.md`。

### 8.1 环境现状（可独立复核）

| 项 | 现状 | 复核命令 |
| --- | --- | --- |
| 容器多人服 | **PROTO_DIR=hot**（热更表 727/1064，含第 66 轮 53/54/266/621 双表适配、第 71 轮公会全局共享与第 72 轮竞技场实时 PvP、第 73 轮多场景实例分实例隔离）PORT=9100 绑 0.0.0.0，job `bash-386043b16da94218` running | `curl -s -o /dev/null -w "%{http_code}" http://127.0.0.1:9100/` → 426 |
| 宿主 relay | relay9100.py pid 2080390，0.0.0.0:9100 → 172.27.0.2:9100 | `curl -s -o /dev/null -w "%{http_code}" http://192.168.1.36:9100/` → 426 |
| relay 链路探针 | `tools/check-relay-chain.mjs` 经设备同入口握手+登录+进游戏 | `node tools/check-relay-chain.mjs` → PASS |
| 设备补丁 | js=616309…/man=ff4fe…、进程 15231 存活、update_res_temp ABSENT | `adb shell md5sum /data/data/com.yxmxt.hardtime.tt/files/update_res/{assets/script/index.js,project.manifest}` |
| 设备画面 | 停在 **loginTest 本地登录界面**（tap 测试1/测试2、参数、账号框、登录按钮） | 见归档 `login-screen.png` |
| 双角色存档 | test1(pmwfpcy8646b) / test2(pm3test2) 同图 f1001 | 备份 `/workspace/.tmp/m4/world-predeploy-backup.json` |

### 8.2 测试账号

- 主端：`test1` → 角色 `pmwfpcy8646b`；副端：`test2` → 角色 `pm3test2`（密码 `pm3test2`），均预置、同地图 `f1001`。
- 本地登录框当前预填 `UIFANYI000005`，**需清空后手输** `test1` / `test2`（M4 五补丁只做「直连本地服 + 跳过 SDK + 引导短路 + 双通道标记」，**不含自动进游戏**，故设备停在登录界面属预期，见 9.4 诚实边界）。

### 8.3 触发步骤（用户侧）

1. 在设备 loginTest 界面账号框手输 `test1` → 登录，确认能连本地服、正常进游戏、无 `[PAT]dispatch` / FATAL 异常（补 M2 契约里「单开 ADB 完整单人循环」一项）。
2. 备好**第二客户端实例**（另一台 Android 设备 / 应用分身 / 模拟器，装同款 APK 并同样让 ws 指向 `192.168.1.36:9100`）：Agent 侧经 `adb devices` 确认仅一台真机（192.168.1.221:5555），**单实例无法真双开，第二端由用户自备**，不伪造双端真机互见。
3. 主端 `test1`、副端 `test2` 同时在线、同图 f1001，主端移动 → 观察副端是否出现主端角色并跟随（S2C_16 进视野 / S2C_19 位置广播）。
4. 主端断线 / 退到登录 → 观察副端主端角色消失（S2C_21 离场移除）。
5. 手动核对组队 / 公会 / 交易 / PvP 入口：组队 / 公会 / 交易 / 排行榜已由第 68–71 轮接入 `liveCtxs` 跨连接同步（见 8 节各轮补记与对应专题文档），PvP 已由第 72 轮接入 `liveCtxs` 跨连接实时结算（`docs/arena-pvp-m4.md`），手输双端账号后进竞技场挑战对手，观察双方是否各收到结算界面（S2C_638 双视角 FightResult）与状态刷新（640/643/631）；**真机双端同屏对战仍须用户实测**，Agent 不代填通过，如实记录实测结果。

> **第 73 轮补记（多场景实例）**：服务端 AOI 在线表已升级为 `sceneKeyOf(mapId, roomId)=mapId#roomId`（仅 f 前缀副本 + 非空 roomId 分实例），`302/304/310` 建房/加入/匹配触发 `mpJoin(ctx)` 实例迁移、`209/214` 进出副本清 `ctx.roomId`；隔离期不同队伍同 `f1001` 不互见不扇出（`S2C_16/19`），合并后双向互见。`tools/check-scene-instance.mjs` `--unit` 21/21 + 双表端到端各 13/13、全量 40/0、9100 HOT 15 项全套验收 EXIT 全 0；取证 `captures/traffic-scene-instance-m4.jsonl` 11 帧 `DECODE_MATCH 11/11`。8.4 未实现项中的「多场景实例」据此收窄，详见 `docs/scene-instance-m4.md`。

> **第 74 轮补记（聊天 / 公会 / 组队三系统集成正向验证）**：`tools/check-chat-integrated.mjs` 用 A / B / C 三 ws 端到端跑通「237 建会 → 232 申请 → 251 审批 → 同公会 GUILD 聊天双向」与「302 建房 → 304 加入 → 同房间 GROUP 聊天双向」，双表各 22/22、9100 HOT 16 项全套 `ACCEPTANCE_ALL_GREEN`、取证 `captures/traffic-chat-integrated-m4.jsonl` 15 帧 `DECODE_MATCH 15/15`。据此销账 `docs/chat-routing-m4.md:57` 的「GROUP / GUILD 正向仅 --unit 验证」诚实边界（第 67 轮原文按纪律保留，见其第 11 节导航注记），详见 `docs/chat-integrated-m4.md`。本轮零 `server/src/*.ts` 改动，真机双端同屏仍须用户实测。

### 8.4 预期现象与诚实边界

- 虚拟客户端已验证：`tools/probe-multi.mjs` 7/7（A/B 互收 16、27 名册含 B、A 移动→B 收 19、53 强化状态隔离、A close→B 收 21），取证 `captures/traffic-multi-m3.jsonl`。真机双端同屏须用户按 8.3 实测，Agent 不代填通过。
- 未实现项（多场景实例〔第 73 轮已交付按队伍/副本分实例隔离，仍缺跨服/分线/副本战斗结算按实例隔离〕、私有掉落/刷怪/经验表、长尾 S2C 清零）如实保留；实时 PvP 已于第 72 轮在自动化探针层销账（详见 `docs/arena-pvp-m4.md`，仅结算双端下发、无实时战斗过程同步、无战斗回放帧）；组队 / 公会 / 交易 / 排行榜跨连接同步已于第 68–71 轮在自动化探针层销账（详见对应专题文档），见 `docs/final-acceptance.md`；**热更 727/1064 切换已由第 65 轮 `PROTO_DIR=hot` 完成**（长尾 33 改类型中 17 个零重叠字段仍保留，见 `docs/hot-table-switch-m4.md` 第 7 节）。
- 验收会写 `server/data/world.json`（存档变化），属预期；如需回到验收前，从 `/workspace/.tmp/m4/world-predeploy-backup.json` 恢复；切表前的干净基线另存 `/workspace/.tmp/m4-hot-switch/world-r65-acceptance-baseline.json`。

### 8.5 回滚（验收后恢复官方基线）

- `bash tools/deploy-m4.sh`（无参）→ 跑一次带 restore() 的验证并恢复官方基线 `6ade9a4b07f993932999ed00fe6f1d85` / `3c6fa5c0157ad8087b32d30f48538a6b`；M4 派生版 verify 保留 EXIT-trap 全路径兜底。
- 仅需恢复文件、不重跑部署：用 `bash tools/hotpatch-verify.sh`（默认模式自带 restore()）；复核用 `bash tools/deploy-m4.sh --check-only`（离线 6/6 dryrun、零设备写入）。

## 9. 复现命令

```bash
cd /workspace/hardtime
python3 tools/seed-multiplayer.py                 # 幂等预置 test2
PORT=9100 TRAFFIC_LOG=/workspace/.tmp/m3/t.jsonl node server/src/index.ts &
node tools/probe-multi.mjs                        # 7/7 PASS multi
TALENT_STRICT=1 bash tools/regress.sh             # 全量探针
node tools/coverage.mjs                           # 146 / 122-of-303（历史快照；第 72 轮为 156 / 127-of-303）
```

## 10. 全局纪律

- 改 `server/src/*.ts` 后 `node --check`；隔离端口起服务、不写真机（除已授权里程碑）。
- 临时 / 中间产物一律 `/workspace/.tmp/`；取证 `.jsonl` 不进 git；`present` 用绝对路径。
- 历次覆盖度 / 探针数快照一律保留原文 + 导航注记，不删改旧数据。
