# 第 72 轮：竞技场实时 PvP 跨连接对战（M4 长尾）

> 自动 goal_round 9/50 交付。用户 m02589 已授权 M1–M4 全量自主推进；本轮按「日常开发联调全部走多并发虚拟客户端探针、不频繁操作真机」纪律离线推进，**全程零设备写入**，不停（收尾恢复）9100 `PROTO_DIR=hot` 验收服务。

## 1. 背景与本轮增量

- 前八轮已交付 AOI（`multiplayer.ts`）/ 聊天（`chat.ts`）/ 组队副本房间（`roomsync.ts`）/ 拍卖（`auctionsync.ts`）/ 竞技榜（`arenarank.ts`）/ 公会（`guildsync.ts`）六类跨连接实时同步。M3 目标里**唯一仍未销账的核心项＝实时 PvP**；本轮选竞技场 631–643 闭环攻克它。
- GAP：服务端 handlers=148 时，600–690 区间仅 `652/621/631/642/682/684/683/681` 有 handler。`632 / 634 / 635 / 636 / 637 / 638 / 640 / 643` 全部无 handler，走 GENERIC 兜底；其 `blankResp` 编码均为 0 字节（repeated 空 + 标量 0），`server/src/index.ts` 兜底分支 `encodeResp(...).length===0` 直接 skip 不发 → 客户端 `sendMsgCallBack` 一直转圈，且**没有任何跨连接对战结算**。

## 2. 客户端消费者语义（只读测绘 `client-hot/`）

- `NetClient.ts` 分发主体：`this.netFun[n] ? this.netFun[n].call(this,e,o) : c.instance.emit(n,e,o,l)`。有 `netFun` 注册走回调，无注册以 `msgId` 发 EventCenter，`uuid=0` 主动推送同样触发。
- **`S2C_635` / `S2C_637` 有 netFun 注册**：`netFun[ln.S2C_635]=function(n,t){0==n&&P.getInstance().onTZSuccess(t)}`（`ArenaPkManager` → `showDlg(ArenaBattleView,e)`）、`netFun[ln.S2C_637]=function(n,t){0==n&&(P.getInstance().initCombatLit(t),P.getInstance().onQuickChallenge())}`（读 `CombatLogList.list`）。故 635 响应体按消息表必须是 `ArenaRankInfo` 合法非空帧、637 必须非空 `CombatLogList.list`，否则客户端解引用空帧可能异常。
- `ArenaManager.ts` `_init()` 用 `EventProxy.addEvent` 监听 631（榜单 `e.arenaRankPlayer/myRank/myScore/maxRank`）、635（关闭 `ArenaFightDlg`）、638（`huifangId` 清空 + `showDlg(ArenaResultDlg,n)`）、640（`ArenaRankStatus` 次数/胜场/奖励/报名/leftTime/canBuyCount/type）、642（`huifangId=n.str`）、643（`ArenaShengYaStatus`）。`ArenaFightDlg.ts`：`C2S_635 {str1:对手id}`（仅 `isRobot!=1` 可点）、`C2S_634` 刷新/切换、读 `S2C_634.myScore + arenaRankPlayer`。`ArenaBattleView.ts` `finish()`：`C2S_638 {str:huifangId}` + `C2S_634` + `onGetArenaRankMsg()`。`ArenaResultDlg.ts` `refresh(e)` 读 `res/score/scoreChange/rank/rankChange/name/lv/fight/curTouxinag/vocation/serverId`。`ArenaRiZhiDlg.ts`：`C2S_636` 取日志、`S2C_636.singleLog`、`C2S_642` 回放、`dealData` 读 `isattack/res/id`。`ArenaSignUpDlg.ts`：`C2S_632`、读 `S2C_632`。

## 3. 消息表与 proto 字段（OLD / HOT 交叉）

- 630–646 精确：631 resp `ArenaRankInfo`、632 resp `ArenaRankInfo`、633 无、634 req `Int2Msg`/resp `ArenaRankInfo`、635 req `Id2Msg`/resp `ArenaRankInfo`、636 resp `ChallengeLog`、637 resp `CombatLogList`、638 req `IdMsg`/resp `FightResult`、639 req `IntMsg`、640 resp `ArenaRankStatus`、641 req `IntMsg`、642 req `IdMsg`/resp `IdMsg`（已有 handler 原样回显）、643 resp `ArenaShengYaStatus`、644 req `IdMsg`、645 req(HOT only) `IntStrMsg`。632/640/643 无 req（纯主动推送型 S2C，本轮仍补了请求回显 handler 便于探针显式触发）。
- OLD/HOT 基础字段同名同号，HOT 仅追加可选字段。`FightResult{isattack=1,res=2,score=3,scoreChange=4,rank=5,rankChange=6,name=7,lv=8,fight=9,curTouxinag=10,vocation=11,scoretarget=12,scoreChangetarget=13,ranktarget=14,rankChangetarget=15,nametarget=16,lvtarget=17,fighttarget=18,curTouxinagtarget=19,vocationtarget=20,itemList=21(repeated ItemInfo),serverId=22,serverIdtarget=23,id=24,timestamp=25; +tbcLv=26 +curTouXiangKuang=27 +curTouXiangKuangTarget=28 (HOT)}`。
- `ArenaRankStatus{tiaozhanCount=1,arenaReward=2(repeated ArenaReward{count,rewardstate}),winCount=3,isBaoMing=4,baomingCount=5,leftTime=6,canBuyCount=7,+type=8(HOT)}`；`ArenaShengYaStatus{shengyaList=1(repeated IntStrMsg),historyScore=2}`；`ChallengeLog{singleLog=1(repeated FightResult)}`；`CombatLogList{list=1(repeated CombatLogPlayer)}`。`server/src/proto.ts` `coerce` 按字段名匹配静默丢未知键 → 统一写字段名即可双表都对，HOT 追加字段在 OLD 表被静默丢弃。

## 4. 实现（OLD / 默认路径逐字节语义不变）

### 4.1 `server/src/arenapvp.ts`（139 行纯逻辑，新增）

- 模块级共享 `states Map<pid,PvpRecord{challengeCount,winCount,score,logs}>` + `pending Map<attackerId,defenderId>` + `duelSeq`。`import { fitScore } from './arenarank.ts'`。导出 `resetPvp/setChallenge/takeChallenge/resolveDuel/challengeLogFor/arenaStatusFor/shengyaFor`。
- `resolveDuel(attacker,defender,hot)`：胜负按 `fitScore`（`fa>fb` 或相等时 `a.id<=b.id`）；`aChange=胜?10:-5`、`bChange=胜?-5:10`；**一次产出攻守双视角 `FightResult`**（`isattack` 1/0 互补、`res` 1/2 互补、`name*/target*` 交叉、共享 `id=duel-<seq>-<Date.now()>` 与 `timestamp`），并各写一份进 `states` 的 `logs` 供 636 共享查询。HOT 追加 `tbcLv/curTouXiangKuang/curTouXiangKuangTarget`。
- `challengeLogFor` 无战报时下发 `singleLog:[{id:pvp-empty,...}]` 系统占位保非空帧，避免客户端解引用空帧。`arenaStatusFor` 读共享次数/胜场、`tiaozhanCount=max(0,5-challengeCount)`、`leftTime=0`、HOT 加 `type=0`。`shengyaFor` 返回 `shengyaList`/`historyScore`。全部为本地拟合值，不宣称官方一致。

### 4.2 `server/src/index.ts`（累积式编辑，2 锚点各 count==1 一次写入）

- `:37` 新增 import；631 handler 后插 8 个 handler：`632@1131 / 634@1135 / 635@1139 / 636@1145 / 637@1149 / 638@1153 / 640@1178 / 643@1182`。累积 `cur=cur.replace(old,new,1)` 后一次写盘（沿用第 71 轮 `apply71.py` 覆盖丢失的教训，本轮 `apply72.py` 用 base64 编码 old/new 零转义）。
- `632/634` 回 `arenaRankBody`；`635` `setChallenge(p.id,str1)` 后回 `arenaRankBody`（合法非空帧触发 `netFun onTZSuccess` 进战斗界面）；`636` `challengeLogFor`；`637` `{list:[{playerId,list:[]}]}` 非空；`640/643` 回显状态。
- **`638` 核心（跨连接结算）**：`takeChallenge(p.id)` → 遍历 `liveCtxs` 找 `defenderCtx`（`c!==ctx && c.player && c.player.id===targetId`）+ `world.allPlayers().find` 兜底 → `resolveDuel(p,defenderRec,isHot())` → `ctx.send(638,attackerBody,0,uuid)`（uuid 回显给发起者）；`defenderCtx` 存在则 `send(638,defenderBody,0,0)` + `send(640,status,0,0)` + `send(643,shengya,0,0)`（uuid=0 主动推送给对手）；再给发起者 push `640/643`、`broadcastArenaRank()` 刷新 631 榜单、`ctx.log('ARENA PVP duel ...')`。
- **设计硬约束**：PvP 积分**不回写 631 榜单**，否则破坏第 70 轮 `tools/check-arena-rank.mjs` 断言 `A myScore==1000+p1.lv*20` / `A/B myRank differ`；631 仍用 `arenarank.ts` 等级拟合分。新增 8 handler 只对主动发 632–643 的连接生效，对既有 40 探针零影响（regress 探针无一发 632–643）。

## 5. 探针 `tools/check-arena-pvp.mjs`（新增，check-* 前缀不被 regress.sh 收录）

- `--unit` 纯逻辑 18 断言：占位 / one-shot / 双视角 `isattack` 互补 / 同 `duelId` / `nametarget` 交叉 / `scoreChange +10 -5` / OLD 无 HOT 字段 / HOT 有 `tbcLv` / 共享日志 / 状态计数 / `resetPvp`。
- 端到端 A/B/C 三 ws（A=`test1/pmwfpcy8646b`、B=`test2/pm3test2`、C 只 open 不登录），`WATCH={631,632,634,635,636,637,638,640,643}`，7 步 26 断言：`635` 挑战→`638` **双端结算**（A `isattack=1` uuid 回显 / B `isattack=0` uuid=0 推送、同 `duelId`、名字交叉）+ 双方 `640/643/631` 推送 + C 无帧 → A/B 各 `636` 共享战报 → A `637` 非空 `CombatLogList.list` → `632/634` 回 `ArenaRankInfo` → `640/643` 请求回显 + OLD/HOT 字段差异断言。`TABLE=old|hot` 双跑。

## 6. 验证结果（全绿）

- `--unit` **18/18**；隔离 `TABLE=old PORT=19101`（OLD 默认表）**26/26**、`TABLE=hot PORT=19102` **26/26**；默认 OLD 表全量 `TALENT_STRICT=1 bash tools/regress.sh` → **40 passed, 0 failed**；`node tools/coverage.mjs` → **handlers=156 / seen=114 / seenTodo=0 / S2C 已下发 127/303**（未下发 176/303）；`node --check` 三文件全过。
- 收尾 9100 `PROTO_DIR=hot` 新代码（job `bash-310f091acefd4702`）**13 项全套验收 EXIT 全 0 → `ACCEPTANCE_ALL_GREEN`**：`pvp_unit` 18/18 + `pvp_hot_9100` 26/26 + `guild_sync` 29/29 + `guild_unit` 19/19 + `arena_rank` 18/18 + `auction_sync` 22/22 + `room_sync` 17/17 + `chat_routing` 9/9 + `m4_tail` 4/4 + `talent_echo` 5/5 + `hot_client_loop`/`hot_client_relay` 双 7/7 `VERDICT=HOT_TABLE_SWITCH_FIXES_HOT_CLIENT` + `relay_chain` PASS。设备零写入复核：`JS=61630948858302b8041853cf08ac77dc` / `MAN=ff4fe57925e5358fa8808732ffdccb36` / `PID=15231` / `update_res_temp ABSENT`，M4 `--keep` 补丁保持原状。

## 7. 决定性取证

- `captures/traffic-arena-pvp-m4.jsonl` 8 帧（按 `(msgId,hex)` 去重自 HOT 19102）：`636`×2（A/B 共享同一 `duelId` 的 `ChallengeLog`）、`638`×2（同 `duel-1-<ts>` 的攻守双视角 `FightResult`，`isattack` 1/0）、`640`×2（`winCount` 0/1 两态）、`643`×2。独立 `tools/check-arena-pvp-evidence.mjs` `DECODE_MATCH 8/8`（`t.encode(t.fromObject(data))` roundtrip hex 逐字节相等 + 递归键序规范化后字段对等；`toObject(defaults:false)` 的键序陷阱已规避）。受 `.gitignore:7` 的 `**captures/*.jsonl` 忽略、由隔离 HOT 服务复现。

## 8. 诚实边界

- 只销账「竞技场 632–643 的跨连接 PvP 结算闭环」这一块：模块级共享 `pending`/`states`、双视角 `FightResult`、双端 638/640/643/631 扇出、共享 636 战报、非空 637/635/632/634。**不等于完整 PvP 还原**：胜负/积分/名次变化均为本地拟合（按 `fitScore` 比较），无实时战斗过程同步（只有结算双端下发）、无战斗回放帧（`CombatLog.list` 为空）、无跨服/持久化、631 榜单仍是等级拟合分未接 PvP 积分、机器人陪练为兜底。`arenaReward`/`leftTime`/`type` 等为拟合值，不宣称官方一致。
- C2S 727 / S2C 1064 全协议、长尾 S2C 清零、`update_res` 前端交互修复、多场景实例仍受 `docs/final-acceptance.md` 硬限制约束。扇出正确性由多并发虚拟客户端探针验证，**真机双端同屏仍须用户人工双开验收**，Agent 不代填通过。《人工验收清单》见 `docs/multiplayer-m3.md` 第 8 节。

## 9. 复现

```bash
cd /workspace/hardtime
# 1) 纯逻辑单测
node tools/check-arena-pvp.mjs --unit
# 2) 隔离双表端到端（各自独立 WORLD_FILE 副本、不碰 9100）
PORT=19101 WORLD_FILE=/workspace/.tmp/<...>/world-old.json TABLE=old node tools/check-arena-pvp.mjs
PROTO_DIR=hot PORT=19102 WORLD_FILE=/workspace/.tmp/<...>/world-hot.json TABLE=hot node tools/check-arena-pvp.mjs
# 3) 全量回归（OLD 默认表 9100）
TALENT_STRICT=1 bash tools/regress.sh
# 4) 取证解码自检
node tools/check-arena-pvp-evidence.mjs      # DECODE_MATCH 8/8
```

> 注：取证复核脚本为 `tools/check-arena-pvp-evidence.mjs`，正式端到端入口是 `tools/check-arena-pvp.mjs`。设备写入 / 冷启动须显式人工审批，本轮未执行。