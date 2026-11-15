# M4 长尾 · 公会全局共享与入会流转（M3 公会）跨连接实时同步（第 71 轮，2026-11-15）

> 自动 goal_round 8/50（goal-03baa055… active armed），用户 m02589 已授权 M1→M2→M3→M4 全量自主推进。按「日常联调全走多并发虚拟客户端探针、不频繁操作真机」纪律离线推进 M4 长尾，全程零设备写入；收尾恢复 9100 `PROTO_DIR=hot` 新代码验收服务。本文档只销账「公会全局共享 + 入会流转 + 跨连接扇出」这一块，不等于完整公会还原。

## 1. 范围与选增量理由（更正第 70 轮判断）

- M3 明确列「组队 / 公会 / 聊天 / 排行榜 / 交易 / PvP」。前几轮已做：多人 AOI（multiplayer.ts）、聊天分流（chat.ts）、组队房间（roomsync.ts）、拍卖行交易（auctionsync.ts）、竞技场榜单（arenarank.ts）五个跨连接扇出。
- **第 70 轮 `docs/arena-rank-m4.md:8` 曾判定「公会 `p.guild` 是每玩家独立单机态、跨连接同步无真实语义，本轮放弃改它」**——这是对实现成本的误判，不是语义否定：公会天然是多名玩家共享的可变状态，恰恰是「前后端完整复现（含多人联机）」里最该补的一块。本轮正面攻克并更正该判断。
- GAP 本质不是「漏了一个推送」，而是**共享可变状态**：`test1` 建会后 `test2` 的 `p.guild` 仍是 `undefined`、在不同 ws 连接里各自持有一份互不相同的对象副本，`world.save()` 把每份副本各自序列化、重启后更无法收敛。前五轮扇出都是「无状态广播」，公会必须引入进程内共享注册表 + 引用重链。

## 2. 客户端消费者级复核（决定推什么）

- `client-hot/` 是压缩打包文件（2 行），用 `grep -oE` 字符窗口取内容，不能用 `read offset`（会 offset out of range）。
- `client-hot/GuildManager.ts` `initEvent` 监听 `S2C_233/dealMsg_233`（读 `e.count/e.list` 后 `setGuildInfo`、首次进界面触发 `C2S_1101/1401`）、`S2C_234/dealMsg_234`（`setGuildInfo`）、`S2C_250/dealMsg_250`（读 `e.list` 刷申请列表）、`S2C_242/S2C_248/S2C_279`。`setGuildInfo(t)` 遍历字段写 `this.guildInfo`；`net_guild_id` 来自 `c.getPlayerValue`。
- `client-hot/GuildListView.ts`：`C2S_232` 申请/取消 `{strValue:帮派id,intValue:0取消/1申请}`、`sendMsgCallBack` 以 code=0 判成功；`C2S_253` 搜索 `{intValue:autoOnly,strValue:帮派名}`、`onCallBack` 读 `i.list` 赋 `this.datas`（**必须回 `BangPaiListResp{list}` 且行字段含 `lv/count`**）；`C2S_267` 一键申请 `sendMsg`（非 CallBack，ack 即可）。
- `client-hot/GuildApplyListDlg.ts`：`C2S_251` `{id:0同意/1拒绝,strs:[申请者id]}`，回调 code=0 判成功；批量同意后再发 `C2S_250` 刷新。
- `client-hot/NetClient.ts` 对 233–279 无 `netFun` 注册 → 以 msgId 为事件名 emit 到 EventCenter；`uuid=0` 主动推送同样触发（与 352 聊天 / 631 榜单同机制）→ 服务端可主动扇出 233/240/250 刷新同会其它连接。`respProtoMap.set(240,MemberListResp)`、`set(253,BangPaiListResp)`、`set(250,BangPaiApplyResp)`、`set(233,ShowBangPaiInfoResp)`。

## 3. 消息表 OLD/HOT 交叉（统一字段即可双表）

- `proto/msgmap.json` 与 `proto/hot/msgmap.json` 公会区间**完全一致**：`232 IntStrMsg→None`、`233 None→ShowBangPaiInfoResp`、`234 None→BangPaiInfoChangeResp`、`237 Str2Msg→None`、`240 IntStrMsg→MemberListResp`、`248 None→None`、`250 None→BangPaiApplyResp`、`251 IntStrs→None`、`253 IntStrMsg→BangPaiListResp`、`267 IdsMsg→None`。仅 `266/493` 类型不同（第 66 轮已适配）。
- `251/232/237/248/257/267` **无 resp 类型** → `ctx.send(251,…)` 会 `encodeResp` 抛 `no response type for msgId X` 被 `try/catch` 吞（不放帧、不写 traffic log）→ 必须用 `ctx.ack`。第 71 轮前 `251` 正是这么一个坏帧。
- `proto/gamepb.proto` 与 `proto/hot/gamepb.proto` 公会消息字段 1–N 同名同号，HOT 仅追加可选字段（`BangPaiApplyList.junxianId=7/touxiangKuangId=8`、`BangPaiMemberBuilder.junxianId=12/race=13/tbcLv=14/touxiangKuangId=15`、`BangPaiInfoChangeResp.flagId=5/flagCount=6`）；`server/src/proto.ts` `coerce` 按字段名匹配静默丢未知键 → 统一写公共字段即可双表，无需 `isHot()` 分支。
- `BangPaiList{id,name,lv,bangPaiName,count,status,lastTime,limitLv,invitername,auto,vocation}`、`ShowBangPaiInfoResp{lv,bangpaiName,name,count,rank,auto,limitLv,money,info,otherCount,guildId,list[BangPaiApplyList],moneyJXNum,goldJXNum,weekJXNum}`、`MemberListResp{time,list[BangPaiMemberBuilder],Information}`、`BangPaiApplyResp{list[BangPaiApplyList]}`。注意 `guildListBody` 行字段用 `bangPaiName`（大写 P）才能匹配 proto。

## 4. GAP 精确落点（改动前）

- `server/src/guild.ts`：`p.guild` 由 `newGuild()` 直接挂到单个 `PlayerRecord`；`guildInfoPayload(p)` 只读 `p.guild`。`server/src/store.ts` `WorldFile{version,players,auction?}` **无 `guilds` 字段**、无 `allPlayers()`；`world.byId(id)` 返回 `players` 数组里同一对象引用（是共享改造的关键）。
- `server/src/index.ts:351-623` 公会 handler 全部读写 `p.guild`/`ctx.player.guild`：`237` 建会 `p.guild = newGuild(p,a,b)`、`248` 退出 `p.guild = undefined`、`251` 审批往 `g.members.push` 一个**伪造 lv8 占位成员**（不链接真玩家）、`250` 申请材料恒 `[DEMO_APPLY]`。无 `232/253` handler（落 GENERIC 全零包），`267` 仅 ack no-op。
- 结果：`test1` 建会 → `test2` 发 253 看不到该会、发 232 申请无人收、251 审批后 `test2` 的 `p.guild` 仍为空、双开看不到同一公会成员/资金。

## 5. 实现（OLD / 默认路径逐字节语义不变，仅新增挂接）

### 5.1 `server/src/guildsync.ts`（新建，101 行，纯逻辑零循环依赖）

- 只 `import type { PlayerRecord } from './store.ts'` + `import { memberOfPlayer, type GuildMember } from './guild.ts'`，不 import index.ts。`type PGuild = NonNullable<PlayerRecord['guild']>`；模块级 `const registry = new Map<string, PGuild>()`（照 `rooms.ts` 模块级状态）。
- `rechainGuilds(players): number`：load 后按 `p.guild.id` 把各玩家 `p.guild` 重链到 registry 同一 canon 对象引用（首份入册为 canon）；`world.save()` 会把 canon 序列化进每个成员，重启再 rechain 再收敛，共享引用故恒等。`registerGuild/dropGuild/findGuild/allGuilds/registrySize/resetRegistry`。
- `guildPeers<T extends GuildPeer>(all, guildId, extra=[]): T[]`：`player.guild?.id===guildId` 筛选 + extra + 按 connId 去重 + 排除 `!player`。`interface GuildPeer{connId:number;player:PlayerRecord|null;send(msgId:number,body:Record<string,unknown>|null,code?:number,uuid?:number):void;log(...args:unknown[]):void}` 结构化满足 `Ctx`、无需 extends。
- `applyToGuild(g,applicant):boolean`：去重、已是成员或已有 guild 返 false，push 真实 `p.id/name/lv/vocation` 到 `applies`；`cancelApply(g,id)`；`approveIntoGuild(g,applicant):boolean`（从 applies 移除、members 去重后 push `memberOfPlayer(applicant)`、**`applicant.guild = g` 是跨连接共享关键**）；`quitGuild(g,player):boolean`（members 过滤 + `player.guild=undefined` + 返回 `members.length===0`）；`guildListBody(guilds,nameFilter='',autoOnly=false)` → `BangPaiListResp{list}`。

### 5.2 `server/src/store.ts`

- `byId` 块后新增 `allPlayers(): PlayerRecord[] { return this.data.players; }`（返回活引用供 rechain 重链），其余不动。

### 5.3 `server/src/index.ts` 10 处原子编辑

1. `:35` 后 import `rechainGuilds/registerGuild/findGuild/allGuilds/dropGuild/guildPeers/guildListBody/applyToGuild/cancelApply/approveIntoGuild/quitGuild from './guildsync.ts'`。
2. `const world = new World(WORLDFILE);` 后 `rechainGuilds(world.allPlayers());`。
3. `broadcastArenaRank()` 后新增 `function broadcastGuildState(guildId: string, trigger: Ctx): void`：`guildPeers(liveCtxs, guildId).filter(c=>c.connId!==trigger.connId)` 逐连接 `c.send(233,guildInfoPayload(c.player!),0,0)` + `250{list:g.applies?.length?g.applies:[DEMO_APPLY]}` + `240{time,list:g.members.map(memberBuilder),Information:[]}`。
4. `237` 改公告分支 `return` 前 `broadcastGuildState(p.guild.id, ctx)`。
5. `237` 创建分支 `p.guild = newGuild(p, a, b);` 后 `registerGuild(p.guild);`。
6. 新增 `232`(`gid=String(d?.strValue??'')`、`apply=Number(d?.intValue??0)===1`、`applyToGuild/cancelApply`、`ack(232,uuid)`、broadcast) 与 `253`(`guildListBody(allGuilds(), strValue, intValue===1)` 回 `BangPaiListResp`) 两个 handler。
7. `251` 整块替换：approve 时 `const real = world.byId(id); if (real && !real.guild) approveIntoGuild(g, real)`（真玩家链接共享 canon），否则 `id===DEMO_APPLY.id` 保留旧占位成员（保 `probe-guild.mjs` 的 `members.length>=2` 基线）；`ctx.ack(251, uuid)` 替换坏 `ctx.send(251,…)`；保留 `send(250)/send(240)`；末尾 `broadcastGuildState(g.id, ctx)`。
8. `248` 整块替换：`const g=p.guild; const gid=g.id; const empty=quitGuild(g,p); if(empty)dropGuild(gid); world.save(); if(!empty)broadcastGuildState(gid,ctx);` 保留原 `233/11`。
9. `239` 捐献 log 前 `broadcastGuildState(g.id, ctx)`（资金变化扇出）。
10. `267` ack 前 `allGuilds().find(x=>(x.auto??1)===1 && !x.members.some(m=>m.id===p.id))` + `applyToGuild` + broadcast（单连接 p 已是成员 → 行为不变）。

## 6. 多并发探针 `tools/check-guild-sync.mjs`（新建，check-* 前缀不被 regress.sh 收录）

- `--unit` 段 `import ../server/src/guildsync.ts` 纯逻辑 **19 断言**：register/find、applyToGuild 去重、guildPeers 排除无 player + connId 去重、`approveIntoGuild` 后 `B.guild===canon`、rechainGuilds 收敛副本、quitGuild 末位判空、guildListBody `bangPaiName`/nameFilter、dropGuild。
- 端到端：三 ws `A=test1/pmwfpcy8646b`（会长）/`B=test2/pm3test2`（申请者）/`C` 只 open 不登录；`WATCH=new Set([233,234,240,250,253,11,20,232,251,248,267])`。**8 步 29 断言**：①`237` 建会取 gid ②`253` 列表发现（含 `bangPaiName+count`）③`232` 申请→A 收 `250` 含 `B.id` ④`251` 审批→B 收 `233(guildId)`+`240`(双成员)、A 收 `240` 双成员、A 收 `251` uuid-echo ack ⑤B 直接 `233` 看同一 gid ⑥`239` 捐献扇出（B 收 `233` money>0+`240`、B 无 `11` 帧＝A 金钱隔离）⑦A `248` 退出（非末位、会不 drop）⑧B `248` 退出（末位 drop）+`253` 不再含 gid。C 全程零帧。
- `TABLE=old|hot` 选 `proto/`|`proto/hot/`，`PORT/HOST/WORLD_FILE` 可覆盖；末行 `PASS|FAIL guild-sync` + `process.exit`。

## 7. 验证（全绿）

- `node --check` 三文件（`index.ts`/`store.ts`/`guildsync.ts`）+ 探针全过；`check-guild-sync.mjs --unit` **19/19**。
- 隔离服务（独立 `WORLD_FILE` 副本、不扰动 9100）：默认 OLD 表 19101 新代码 `TABLE=old` **29/29**；`PROTO_DIR=hot` 19102 新代码 `TABLE=hot` **29/29**。
- 默认 OLD 表 9100 新代码全量 `TALENT_STRICT=1 bash tools/regress.sh` → **40 passed, 0 failed**（`docs/p2-regress.md`；含 `probe-guild.mjs` 单连接基线 PASS，DEMO_APPLY 占位成员保 members>=2）。
- 收尾恢复干净 world 后重启 9100 `PROTO_DIR=hot` 新代码，跑 **11 项全套验收**（guild-sync 端到端 + unit + arena 18/18 + auction 22/22 + room 17/17 + chat 9/9 + m4-tail 4/4 + talent 5/5 + hot-client loopback/relay 双 7/7 `VERDICT=HOT_TABLE_SWITCH_FIXES_HOT_CLIENT` + relay-chain PASS）→ EXIT 全 0。
- `node tools/coverage.mjs` → **handlers=148 / seen=114 / seenTodo=0 / S2C 已下发 123/303**（新增 `232/253` 两个 handler + `253` 真实下发取证帧；未下发 180/303）。

## 8. 决定性取证 `captures/traffic-guild-sync-m4.jsonl`

- 14 帧（去重自 HOT 19102 端到端 `kind=s2c && msgId∈{233,240,250,253}`，按 `(msgId,hex)` 去重）：`233`×6（`uuid=902` 占位 + `uuid=903` 建会 + `uuid=0` 扇出含共享 gid / 双成员 / 退出清空）、`253`×2（列表发现含 gid + 末位退出后空列表）、`250`×2（申请材料含 `pm3test2` 扇出）、`240`×4（1→2→2→1 成员演进）。`ids` 序列直接证明「建会→B 申请→审批链接真玩家→A 退出→B 退出」全生命周期。
- 独立解码 `check-guild-evidence.mjs`（`proto/hot/` 表）`DECODE_MATCH 14/14`（roundtrip hex 相等 + `guildId/count` 与 `list[].id` 关键字段对等）。受 `.gitignore:7` 的 `**captures/*.jsonl` 忽略、由隔离 HOT 服务复现。

## 9. 设备零写入复核

- `JS=61630948858302b8041853cf08ac77dc` / `MAN=ff4fe57925e5358fa8808732ffdccb36` / `PID=15231` / `update_res_temp ABSENT`，M4 `--keep` 补丁保持原状；本轮未做任何 adb 写入 / 冷启动 / 改 APK 内 assets。

## 10. 诚实边界

- 只销账「进程内共享 GuildRegistry + 按 `guild.id` 引用重链 + `232`申请/`251`审批/`248`退出流转 + `253`列表发现 + `267`一键申请 + `233/240/250` 跨连接扇出」这一块。
- **不等于完整公会还原**：registry 仍是单进程内 `Map`（无跨服/持久化 guilds 表，`world.save()` 把 canon 序列化进每个成员、靠重启 rechain 收敛）；无帮派 Boss 真实战斗/结算、无公会战/领地、无离线申请持久化、无审批权限分级（rank 恒 1/4）、`auto/limitLv` 为拟合值；`275` 帮派 Boss 伤害榜仍单机模拟。
- `C2S 727 / S2C 1064` 全协议、长尾 S2C 清零、`resp:352` 之外的推送、`update_res` 前端交互修复、实时 PvP、多场景实例仍受 `docs/final-acceptance.md` 硬限制约束；拟合配置值不宣称与官方一致。扇出正确性由多并发虚拟客户端探针验证，**真机双端同屏仍须用户人工双开验收**（唯一暂停门禁，《人工验收清单》见 `docs/multiplayer-m3.md` 第 8 节），Agent 不代填通过。第 70 轮把「公会放弃」列为结论是当时快照，本轮已在自动化探针层就公会共享状态部分销账（按纪律保留原文不删改）。

## 11. 复现命令

```bash
cd /workspace/hardtime
# 纯逻辑单测（无需服务）
node tools/check-guild-sync.mjs --unit
# 隔离双表端到端（独立 WORLD_FILE 副本）
PORT=19101 WORLD_FILE=/workspace/.tmp/m4-r71/world-old.json node server/src/index.ts &
TABLE=old PORT=19101 WORLD_FILE=/workspace/.tmp/m4-r71/world-old.json node tools/check-guild-sync.mjs
PROTO_DIR=hot PORT=19102 WORLD_FILE=/workspace/.tmp/m4-r71/world-hot.json node server/src/index.ts &
TABLE=hot PORT=19102 WORLD_FILE=/workspace/.tmp/m4-r71/world-hot.json node tools/check-guild-sync.mjs
# 默认旧表全量回归（9100 须起默认旧表新代码服务）
TALENT_STRICT=1 bash tools/regress.sh
node tools/coverage.mjs
# 取证解码
node tools/check-guild-evidence.mjs
```