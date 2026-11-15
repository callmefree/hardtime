# M4 长尾 · 竞技场排行榜（M3 排行榜）跨连接实时榜单（第 70 轮，2026-11-15）

> 自动 goal_round 7/50（goal-03baa055… active armed），用户 m02589 已授权 M1→M2→M3→M4 全量自主推进。按「日常联调全走多并发虚拟客户端探针、不频繁操作真机」纪律离线推进 M4 长尾，全程零设备写入；收尾恢复 9100 `PROTO_DIR=hot` 新代码验收服务（job `bash-97c7a1531f2847eb`）。本文档只销账「631 排行榜跨连接实时榜单」这一块，不等于完整竞技场 / PvP 还原。

## 1. 范围与选增量理由

- M3 明确列「组队 / 公会 / 聊天 / 排行榜 / 交易 / PvP」。前几轮已做：多人 AOI（multiplayer.ts）、聊天分流（chat.ts）、组队房间（roomsync.ts）、拍卖行交易（auctionsync.ts）四个跨连接扇出。
- 公会状态 `p.guild` 是每玩家独立单机态，跨连接同步无真实语义，本轮放弃改它；`631` 竞技场排行榜旧实现写死「自己 + 两名机器人陪跑」、不聚合在线真人，且天然可聚合 `liveCtxs` 在线玩家 → 选它作为本轮增量，对应 M3「排行榜」。
- `275` 帮派 Boss 伤害排行同用 `ArenaRankInfo` 但属公会玩法，本轮不动（如实标注）。

## 2. 客户端消费者级复核（决定推什么）

- `client-hot/` 是压缩打包文件（2 行），用 `grep -oE` 字符窗口取内容，不能用 `read offset`（会 offset out of range）。
- `client-hot/ArenaManager.ts` `initData(e){rankListData=e.arenaRankPlayer, myRank=e.myRank, myScore=e.myScore, maxScore=e.maxRank}`、监听 `S2C_631` 经 EventProxy 触发 ARENA_UPDATE；`onGetArenaRankMsg()` 发 `C2S_631`（空包请求）。
- `client-hot/ArenaSignUpDlg.ts` `onRefreshView` 要求 `arenaRankPlayer.length>=3`（取前三名展示）→ 榜单必须补齐到至少 3 行，否则客户端取下标会崩。这就是机器人陪跑的硬约束。
- `client-hot/ArenaThisSeverView.ts` 读 `myRank/myScore`；`client-hot/ArenaFightDlg.ts` `setData(t.arenaRankPlayer)`；`client-hot/ArenaDlg.ts` 打开面板即调 `onGetArenaRankMsg`。
- `NetClient.ts` dispatch：netFun 121 注册里无 631，故以 msgId 为事件名 emit 到 EventCenter；`uuid=0` 主动推送同样触发（与 352 聊天同机制）→ 服务端可主动扇出 631 刷新所有在线连接榜单。

## 3. 消息表 OLD/HOT 交叉（统一字段即可双表）

- `proto/msgmap.json` 与 `proto/hot/msgmap.json` 均 `req631=None`（空包）、`resp631=ArenaRankInfo`。
- `proto/gamepb.proto:1478` OLD `ArenaRankInfo{arenaRankPlayer=1, myRank=2, myScore=3}`；`proto/hot/gamepb.proto:1872` HOT 多 `maxRank=4`。
- `ArenaRankPlayer` OLD 字段 1-12（id/name/lv/fight/score/isRobot/rank/curTouxinag/curChenghao/playerInfo/vocation/serverId），HOT 追加 13-22（fan/skillPrograms/tbcLv/…），字段 1-12 同名。
- `server/src/proto.ts:73-84` `coerce` 按字段名匹配静默丢未知键 → 双表统一写 `maxRank` 即可：HOT 表编码、OLD 表静默丢弃，`isHot()` 只在 body 构造层加该字段，OLD / 默认路径逐字节不变。

## 4. GAP 精确落点（改动前）

- `server/src/index.ts:1042-1057` 631 handler：`me`（自己，score 恒 1200、rank 恒 1）+ `robots`（rb-1 见习骑士 / rb-2 流浪法师）两行，`myRank` 恒 1、`myScore` 恒 1200，完全不读 `liveCtxs`。
- 全库无 `632/633/634/638/640` handler、无 `arenaScore` 字段 → 无官方竞技场积分表可查，积分只能拟合且必须如实标注。
- 既有探针：`tools/probe-rank.mjs`(29 行) 单连接只 log 631/743/746 不断言；`tools/probe-guild.mjs:146` 仅断言 275 的 `arenaRankPlayer.length`。改 631 形状不破坏 40 探针基线（单连接时 = 1 真人 + 2 机器人 = 3 行，与旧行为等价）。
- 挂点：`index.ts` `enterRole` 尾部 `pushExtend(ctx)+mpJoin(ctx)`（:2910-2912）、`ws.on(close)` 只 `liveCtxs.delete+mpLeave`（:3042）、`liveCtxs = new Set<Ctx>()`（:3009）。helper 沿用 auctionsync.ts / roomsync.ts 纯逻辑独立文件避免循环 import。

## 5. 实现

### 5.1 `server/src/arenarank.ts`（新建，102 行，纯逻辑零循环依赖）

- `ArenaPlayer{id,name,lv,vocation}` / `ArenaPeer{connId,player,send,log}`（index.ts 的 Ctx 结构上满足）/ `ArenaRow`。
- `ROBOTS` 三条（rb-1/rb-2/rb-3，score 500/400/300 压到最低保证真人优先），沿用旧 631 名字 / 等级 / 战力。
- `fitScore(p)=1000+lv*20`（拟合，只保证排序稳定可测）。
- `arenaRankRows(all)`：只取 `player` 非空、按 `player.id` 去重（同角色多连接算一次）、`need=max(0,3-rows)` 补机器人、`score` 降序 + `id` 升序稳定排序、`rank` 从 1。
- `arenaRankBody(self,all,hot)`：逐连接按 self 在榜中位置算 `myRank/myScore`（无 player 则 0），`hot` 时加 `maxRank=rows.length`。
- `arenaRankPeers(all)`：排除未进游戏 `player=null` 连接、按 `connId` 去重（含触发者）。

### 5.2 `server/src/index.ts` 5 处原子编辑（OLD / 默认路径逐字节不变）

- import 加 `arenaRankBody/arenaRankPeers`；631 handler 改 `ctx.send(631, arenaRankBody(ctx, liveCtxs, isHot()), 0, uuid)`。
- handlers 表前插 `broadcastArenaRank()`：对 `arenaRankPeers(liveCtxs)` 逐连接 `send(631, arenaRankBody(c, liveCtxs, isHot()), 0, 0)`（逐连接单独算 myRank/myScore）。
- `enterRole` 尾部 `mpJoin(ctx)` 后加 `broadcastArenaRank()`（新连接进游戏，roster 变化刷新全员）。
- `ws.on(close)` 改 `wasPlayer=!!ctx.player` 后 delete + mpLeave，仅已进游戏连接离场才广播（未登录连接关闭不误推）。

## 6. 多并发探针 `tools/check-arena-rank.mjs`（新建，check-* 前缀不被 regress.sh 收录）

- `--unit` 纯逻辑 16 断言：fitScore / 3 真人无机器人 / score 降序 / rank 连续 / 去重 / 2 真人补机器人 / 1 真人补 / 0 真人 3 机器人 / bodyA myRank=1 / bodyC myRank=3 / 无 player 归 0 / OLD 无 maxRank / HOT 有 maxRank / peers 排除无 player / peers 去重 / peers 计数。
- 端到端 3 ws（A=test1/pmwfpcy8646b、B=test2/pm3test2、C 只 open 不登录）4 步 18 断言：登录推送（A 收含 p1、不含 p2、C 静默、>=3 行）→ B 登录扇出（A/B 都含 p1+p2、C 静默）→ A/B 各请求 631（uuid 回显、逐连接 myRank/myScore、HOT maxRank/OLD 无 maxRank、A/B myRank 不同）→ A 离场 B 收刷新（去掉 p1 保留 p2）。
- `TABLE=old|hot`、`HOST/PORT/WORLD_FILE` 可覆盖，末行 `PASS|FAIL arena-rank`。

## 7. 验证（全绿）

- `node tools/check-arena-rank.mjs --unit` → **16/16** `PASS arena-rank-unit`。
- `PROTO_DIR=hot PORT=19101` 隔离服务（独立 WORLD_FILE 副本）`TABLE=hot` → **18/18** `PASS arena-rank`；默认 OLD 表 9100 新代码 `TABLE=old` → **18/18**。
- 默认 OLD 表全量 `TALENT_STRICT=1 bash tools/regress.sh` → **40 passed, 0 failed**（默认路径不回退，docs/p2-regress.md）。
- `node tools/coverage.mjs` → `handlers=146 / seen=114 / seenTodo=0 / S2C 未下发 181/303`，即 **已下发 122/303**（631 原本已下发、本轮不新增 msgId）。
- 9100 `PROTO_DIR=hot` 新代码验收服务全套 **9 项 EXIT=0**：`check-arena-rank` 18/18、`check-hot-client` loopback + relay 双 7/7 `VERDICT=HOT_TABLE_SWITCH_FIXES_HOT_CLIENT`、`check-talent-echo` 5/5、`check-relay-chain` PASS、`check-chat-routing` 9/9、`check-room-sync` 17/17、`check-m4-tail-adapter` 4/4、`check-auction-sync` 22/22。
- `node --check` 三文件（index.ts / arenarank.ts / check-arena-rank.mjs）全过。
- 收尾从 `/workspace/.tmp/m4-r70/world-prebackup.json`（md5 `8ba94ee568f0e0cc31131bbb9c81418b`，test1/test2 双角色齐全）恢复 `server/data/world.json`，重启 9100 `PROTO_DIR=hot` 验收服务（job `bash-97c7a1531f2847eb`），loopback 与 relay `192.168.1.36:9100` 均 426。

## 8. 决定性取证 `captures/traffic-arena-rank-m4.jsonl`

- 从 HOT 19101 隔离服务 traffic 筛 `kind=s2c && msgId=631`（共 6 帧），按 `(uuid,hex)` 去重写 6 帧；全部 `name=ArenaRankInfo / code=0`，`uuid=0` 主动推送 4 帧 + `uuid=902` 请求响应 2 帧。
- `hexlen=140/141/151` 三种与 `myRank=1/2` 两种 → 证明载荷按连接个性化（逐连接视角 myRank），不是一份榜单广播给所有人。榜单恒 3 行（2 真人在线时 rb-1 补齐；单真人时 rb-1/rb-2 补齐），`rank` 连续 1/2/3。
- 独立解码 `DECODE_MATCH 6/6`（roundtrip hex 一致 + rank 连续 + ids 唯一 + `data` 字段对等 + HOT 表 `maxRank=3`）。教训：`toObject(defaults:false)` 会省略嵌套显式 0 值，不能用 `JSON.stringify` 直比，须走 decode 口径对等 + roundtrip 双校验。
- 受 `.gitignore:7` 的 `**captures/*.jsonl` 忽略、不进 git，由隔离 HOT 服务复现（见第 11 节）。

## 9. 设备零写入复核

- `JS=61630948858302b8041853cf08ac77dc` / `MAN=ff4fe57925e5358fa8808732ffdccb36` / `PID=15231` / `update_res_temp ABSENT` → M4 `--keep` 补丁保持原状；本轮未做任何 adb 写入 / 冷启动 / 改 APK 内 assets / 改 jsb.sqlite。

## 10. 诚实边界

- 只销账「聚合 `liveCtxs` 在线真人 + roster 变化（登录 / 离场）扇出 631 + 逐连接 myRank/myScore + 双表 maxRank」这一块，**不等于完整竞技场 / PvP 还原**：无官方竞技场积分表（全库无 `arenaScore` / `632-640` handler），`score/fight` 为按等级拟合值不宣称与官方一致、机器人陪跑只保证 `>=3` 行不崩客户端、无真实 PvP 结算 / 赛季 / 跨服 / 离线积分持久化。
- 公会仍是 `p.guild` 单机态、`update_res` 前端交互修复、C2S 727 / S2C 1064 全协议、长尾 S2C 清零、多场景实例仍受 `docs/final-acceptance.md` 硬限制约束。
- 扇出正确性由多并发虚拟客户端探针验证，**真机双端同屏仍须用户人工双开验收**（唯一暂停门禁，《人工验收清单》见 `docs/multiplayer-m3.md` 第 8 节），Agent 不代填通过。第 65/66/67/68/69 轮把「排行榜未接 liveCtxs」列为未完成是当时快照，本轮已在自动化探针层就竞技场榜单部分销账（按纪律保留原文不删改）。

## 11. 复现命令

```bash
cd /workspace/hardtime
node tools/check-arena-rank.mjs --unit                 # 16/16 纯逻辑
PROTO_DIR=hot PORT=19101 WORLD_FILE=/workspace/.tmp/m4-r70/world-hot.json TRAFFIC_LOG=/workspace/.tmp/m4-r70/traffic-hot19101.jsonl node server/src/index.ts &
TABLE=hot PORT=19101 WORLD_FILE=/workspace/.tmp/m4-r70/world-hot.json node tools/check-arena-rank.mjs   # 18/18
TALENT_STRICT=1 bash tools/regress.sh                 # 40/0 默认 OLD 表
node tools/coverage.mjs                               # 146 / 122-of-303
TABLE=hot PORT=9100 node tools/check-arena-rank.mjs  # 9100 HOT 验收服务 18/18
```
