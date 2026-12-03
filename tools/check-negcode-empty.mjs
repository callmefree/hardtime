import { readServerSource } from './lib/server-src.mjs';
// tools/check-negcode-empty.mjs — 负 code 带体帧空帧化防回归守门（第246轮 Wave1 + 第247轮 Wave2）。
// 背景：verify-proto §8 item3 —— 9,327 帧 code<0 带自身响应体，客户端一律按 S2C_20=ErrorMsg
// 解、errorNum 缺省 0、showErrorByCode(0) 立即 return ⇒ 载荷静默丢弃；F91 已立样板（1210）。
// 每处 -1 帧的 body 从「空壳对象」改成 null，code=-1 与成功帧不动。
// 静态字面量锁住：①每处 -1 帧 body=null；②该 id 的旧空壳串不复现；③同 id 成功帧仍在。
import { readFileSync } from 'node:fs';
const SRC = readServerSource();
let pass = 0, fail = 0;
const t = (name, cond) => { if (cond) pass++; else { fail++; console.log('FAIL ' + name); } };

// id -> [新 -1 帧字面量, 该 id 禁止复现的旧空壳字面量(含 id 前缀), code=0 成功帧必须存在的字面量]
const WAVES = [
  // ---- 第246轮 Wave1：8 id / 9 处 ----
  [566, 'ctx.send(566, null, -1, uuid)', 'ctx.send(566, { list: [] }, -1, uuid)', 'ctx.send(566, shengHenListPayload(p), 0, uuid)'],
  [568, 'ctx.send(568, null, -1, uuid)', 'ctx.send(568, { items: [] }, -1, uuid)', 'ctx.send(568, { items }, 0, uuid)'],
  [565, 'ctx.send(565, null, -1, uuid)', 'ctx.send(565, { items: [] }, -1, uuid)', 'ctx.send(565, { items }, 0, uuid)'],
  [504, 'ctx.send(504, null, -1, uuid)', 'ctx.send(504, { goodOrders: [], orderInfos: [], leftRefreshCount: [] }, -1, uuid)', 'ctx.send(504, body, 0, uuid)'],
  [1910, 'ctx.send(1910, null, -1, uuid)', 'ctx.send(1910, { singleLog: [] }, -1, uuid)', 'ctx.send(1910, body, 0, uuid)'],
  [1917, 'ctx.send(1917, null, -1, uuid)', 'ctx.send(1917, { items: [] }, -1, uuid)', "ctx.send(1917, krPreviewPayload(p, String(d?.str ?? ''), world.allPlayers()), 0, uuid)"],
  [1789, "ctx.send(1789, null, -1, uuid)", "ctx.send(1789, { playerInfo: [], leaderId: '', time: '0', mzId: '' }, -1, uuid)", 'ctx.send(1789, mzTeamPayload(p), ok ? 0 : -1, uuid)'],
  [974, 'ctx.send(974, null, -1, uuid)', 'ctx.send(974, { players: [] }, -1, uuid)', 'ctx.send(974, pkRosterPayload(), 0, uuid)'],
  // ---- 第247轮 Wave2：8 id / 8 处纯守卫空壳 ----
  [303, "ctx.send(303, null, -1, uuid)", "ctx.send(303, { roomId: '', mapId: '', playerInfo: [], leaderId: '', ready: [], ginfoList: [] }, -1, uuid)", 'ctx.send(303, roomPayload(room), 0, uuid)'],
  [311, "ctx.send(311, null, -1, uuid)", "ctx.send(311, { roomId: '', mapId: '', playerInfo: [], leaderId: '', ready: [], ginfoList: [] }, -1, uuid)", 'ctx.send(311, roomPayload(room), 0, uuid)'],
  [703, "ctx.send(703, null, -1, uuid)", "ctx.send(703, { roomId: '', mapId: '', playerInfo: [], leaderId: '', ready: [], ginfoList: [] }, -1, uuid)", "ctx.send(703, roomPayload(room, String(ctx.player?.id ?? '')), 0, uuid)"],
  [720, 'ctx.send(720, null, -1, uuid)', 'ctx.send(720, { players: [] }, -1, uuid)', 'ctx.send(720, { players }, 0, uuid)'],
  [1073, "ctx.send(1073, null, -1, uuid)", "ctx.send(1073, { playerInfo: [], leaderId: '', time: '0', mzId: '' }, -1, uuid)", 'ctx.send(1073, mzTeamPayload(p), ok ? 0 : -1, uuid)'],
  [1074, "ctx.send(1074, null, -1, uuid)", "ctx.send(1074, { playerInfo: [], leaderId: '', time: '0', mzId: '' }, -1, uuid)", 'ctx.send(1074, mzTeamPayload(p), ok ? 0 : -1, uuid)'],
  [945, 'ctx.send(945, null, -1, uuid)', 'ctx.send(945, { players: [] }, -1, uuid)', 'ctx.send(945, pkRosterPayload(), 0, uuid)'],
  [946, 'ctx.send(946, null, -1, uuid)', 'ctx.send(946, { players: [] }, -1, uuid)', 'ctx.send(946, pkTeamPayload(p, pkHjKey(type)), r.ok ? 0 : -1, uuid)'],
  // ---- 第248轮 Wave3：6 处纯守卫早退空壳（1912 deferred：探针 -1 读 body） ----
  [713, 'ctx.send(713, null, -1, uuid)', 'ctx.send(713, { playerInfo: [] }, -1, uuid)', 'ctx.send(713, { playerInfo: applicantsOf(room) }, 0, uuid)'],
  [786, 'ctx.send(786, null, -1, uuid)', 'ctx.send(786, { playerInfo: [] }, -1, uuid)', 'ctx.send(786, { playerInfo: applicantsOf(room) }, 0, uuid)'],
  [796, `ctx.send(796, null, -1, uuid)`, `ctx.send(796, { strValue: '', intValue: 0 }, -1, uuid)`, `ctx.send(796, { strValue: room.roomId, intValue: room.join }, 0, uuid)`],
  [1071, `ctx.send(1071, null, -1, uuid)`, `ctx.send(1071, { playerInfo: [], leaderId: '', time: '0', mzId: '' }, -1, uuid)`, `ctx.send(1071, body, 0, uuid)`],
  [1078, `ctx.send(1078, null, -1, uuid)`, `ctx.send(1078, { playerInfo: [], leaderId: '', time: '0', mzId: '' }, -1, uuid)`, `ctx.send(1078, body, 0, uuid)`],
  [1918, `ctx.send(1918, null, -1, uuid)`, `ctx.send(1918, { str: '' }, -1, uuid)`, `ctx.send(1918, { str: body ? logId : '' }, body ? 0 : -1, uuid)`],
  // ---- 第249轮 Wave4：6 处纯守卫早退空壳（1912 经 r249-client 修正为可改） ----
  [200, "ctx.send(200, null, -1, uuid)", "ctx.send(200, { skillSetInfo: [] }, -1, uuid)", "ctx.send(200, skillYuShePayload(p.id, ids, scene || 1), 0, uuid)"],
  [1103, "ctx.send(1103, null, -1, uuid)", "ctx.send(1103, { guildPlayerArrayList: [] }, -1, uuid)", "ctx.send(1103, gwPlayerArrayPayload(p, teams), 0, uuid)"],
  [1109, "ctx.send(1109, null, -1, uuid)", "ctx.send(1109, { guildCrossRankInfo: [] }, -1, uuid)", "ctx.send(1109, gwCrossRankPayload(p, st), r.ok ? 0 : -1, uuid)"],
  [1111, "ctx.send(1111, null, -1, uuid)", "ctx.send(1111, { logInfoList: [] }, -1, uuid)", "ctx.send(1111, gwBattleLogPayload(p, st, tab), 0, uuid)"],
  [1115, "ctx.send(1115, null, -1, uuid)", "ctx.send(1115, { guildWarRank: [] }, -1, uuid)", "ctx.send(1115, body, 0, uuid)"],
  [1912, "ctx.send(1912, null, -1, uuid)", "ctx.send(1912, { items: [] }, -1, uuid)", "ctx.send(1912, krBagPayload(p), 0, uuid)"],
  // ---- 第250轮 Wave5：14 号 / 20 处纯守卫早退空壳（r250 独立探针交叉，-1 路径只读 code） ----
  [1105, "ctx.send(1105, null, -1, uuid)", "ctx.send(1105, { guildLeaderArrayList: [], guildActivityTeamInfo: [] }, -1, uuid)", "ctx.send(1105, gwLeaderArrayPayload(p, st), 0, uuid)"],
  [1118, "ctx.send(1118, null, -1, uuid)", "ctx.send(1118, { players: [], skillPrograms: [] }, -1, uuid)", "ctx.send(1118, body, 0, uuid)"],
  [1422, "ctx.send(1422, null, -1, uuid)", "ctx.send(1422, { players: [], leaderId: '', daoshi: [] }, -1, uuid)", "ctx.send(1422, motaTeamPayload(p, views), 0, uuid)"],
  [1202, "ctx.send(1202, null, -1, uuid)", "ctx.send(1202, { strs: [] }, -1, uuid)", "ctx.send(1202, { strs: r.strs }, 0, uuid)"],
  [1203, "ctx.send(1203, null, -1, uuid)", "ctx.send(1203, { strs: [] }, -1, uuid)", "ctx.send(1203, { strs: r.strs }, 0, uuid)"],
  [917, "ctx.send(917, null, -1, uuid)", "ctx.send(917, { id: 0, strs: [] }, -1, uuid)", "ctx.send(917, { id: 1, strs: r.strs }, 0, uuid)"],
  [919, "ctx.send(919, null, -1, uuid)", "ctx.send(919, { id: 0, strs: [] }, -1, uuid)", "ctx.send(919, { id: r.id, strs: r.strs }, 0, uuid)"],
  [1549, "ctx.send(1549, null, -1, uuid)", "ctx.send(1549, { strs: [] }, -1, uuid)", "ctx.send(1549, { strs: r.strs }, 0, uuid)"],
  [1324, "ctx.send(1324, null, -1, uuid)", "ctx.send(1324, { str: '' }, -1, uuid)", "ctx.send(1324, { str: r.awardId }, 0, uuid)"],
  [1182, "ctx.send(1182, null, -1, uuid)", "ctx.send(1182, { str: '' }, -1, uuid)", "ctx.send(1182, { str: r.awardId }, 0, uuid)"],
  [1684, "ctx.send(1684, null, -1, uuid)", "ctx.send(1684, { id: 0, strs: [] }, -1, uuid)", "ctx.send(1684, { id: r.id, strs: r.strs }, 0, uuid)"],
  [1696, "ctx.send(1696, null, -1, uuid)", `ctx.send(1696, { prizeId: "", itemList: [], totalCount: 0, todayCount: 0 }, -1, uuid)`, "ctx.send(1696, { prizeId: r.prizeId, itemList, totalCount: draws, todayCount: r.prizes.length }, 0, uuid)"],
  [1907, "ctx.send(1907, null, -1, uuid)", "ctx.send(1907, { crossArenaRankPlayer: [], myRank: 0, myScore: 0, isHuiFang: 0, zhanliSum: 0, logId: '', teamId: 0 }, -1, uuid)", "ctx.send(1907, r.rankPayload, 0, uuid)"],
  [71, "ctx.send(71, null, -1, uuid)", "ctx.send(71, { it1: 0, it2: 0 }, -1, uuid)", "ctx.send(71, { it1: target.star, it2: target.starProgress }, 0, uuid)"],
  // ---- 第251轮 Wave6：8 号 / 8 处（r251-wave6-sites/client 双审计 SAFE，非零值占位帧，errorNum字段号非2故解0静默） ----
  [276, "ctx.send(276, null, -1, uuid)", "ctx.send(276, { logs: [{ name: '', intValue: 0, int2Value: 0 }] }, -1, uuid)", "ctx.send(276, body, 0, uuid)"],
  [343, "ctx.send(343, null, -1, uuid)", "ctx.send(343, { boxes: [], playerId: '', magnificationCount: 0, teamMode: 0, allocationType: 4 }, -1, uuid)", "ctx.send(343, body, 0, uuid)"],
  [727, "ctx.send(727, null, -1, uuid)", "ctx.send(727, { boxes: [], playerId: '', magnificationCount: 0, teamMode: 1, allocationType: 0 }, -1, uuid)", "ctx.send(727, body, 0, uuid)"],
  [981, "ctx.send(981, null, -1, uuid)", "ctx.send(981, { freeCount: 0, adCount: 0, prizeList: [], bindGoldCount: 0, leiJiAwards: { list: [], str: '' }, bindDrillCount: 0 }, -1, uuid)", "ctx.send(981, fwInfoPayload(p, (id) => countItem(p, id)), 0, uuid)"],
  [1108, "ctx.send(1108, null, -1, uuid)", "ctx.send(1108, {", "ctx.send(1108, gwBattleFieldPayload(p, st), 0, uuid)"],
  [1116, "ctx.send(1116, null, -1, uuid)", "ctx.send(1116, { openTime: 86400, surplusOpenTime: 0, allOpenTime: 0, boxList: [], isBoxOpen: 0 }, -1, uuid)", "ctx.send(1116, gwBoxPayload(p, st), 0, uuid)"],
  [1122, "ctx.send(1122, null, -1, uuid)", 'ctx.send(1122, { resultType: 0, guildStar: 0, serverId: "", oldRankScore: 0, newRankScore: 0, oldguildRank: 1, newguildRank: 1 }, -1, uuid)', "ctx.send(1122, body, 0, uuid)"],
  [1905, "ctx.send(1905, null, -1, uuid)", "ctx.send(1905, { linJuInfo: [], isLeftPage: 0, isRightPage: 0, maxPage: 1 }, -1, uuid)", "ctx.send(1905, body, 0, uuid)"],
  // ---- 第253轮补漏：1114 个人战功榜拒绝帧（r253-final-sweep 发现，r252 误判陷阱已推翻） ----
  [1114, "ctx.send(1114, null, -1, uuid)", 'ctx.send(1114, { guildWarRankPlayer: [], myRank: 0, myScore: 0, myTeamZhanLi: 0, myIntVlRank: "0" }, -1, uuid)', "ctx.send(1114, body, 0, uuid)"],
];
for (const [id, neu, old, okFrame] of WAVES) {
  t(id + ' 拒绝帧 body=null', SRC.includes(neu));
  t(id + ' 旧空壳串不复现', !SRC.includes(old));
  t(id + ' 成功帧字面量仍在', SRC.includes(okFrame));
}
// 568 两处拒绝帧都已改（旧串计数 0 已覆盖），565 OLD 分支 ackCode 不动
t('565 OLD 分支仍走 ackCode', SRC.includes('else ackCode(ctx, 565, -1, uuid);'));
// 保留点：1788 失败回包仍是完整 MzTeam（探针 check-likedao 钉死），944/947 降级发送被 F81 钉死
t('1788 失败帧原样保留（客户端解引用安全）', SRC.includes("ctx.send(1788, { playerInfo: [], leaderId: '', time: '0', mzId: '' }, -1, uuid)"));
t('944 降级发送字面量仍在（F81）', /const body944 = pkTeamPayload\(p, pkHjKey\(type\)\);\s*ctx\.send\(944, body944, body944\.players\.length > 0 \? 0 : -1, uuid\)/.test(SRC));
t('947 降级发送字面量仍在（F81）', /const body947 = pkTeamPayload\(p, pkHjKey\(type\)\);\s*ctx\.send\(947, body947, ok && body947\.players\.length > 0 \? 0 : -1, uuid\)/.test(SRC));
t('F91 样板 1210 未被波及', SRC.includes('ctx.send(1210, null, -1, uuid)'));
t('1918 次级带体分支原样保留（check-kaorou:336 钉死）', SRC.includes(`ctx.send(1918, { str: body ? logId : '' }, body ? 0 : -1, uuid)`));
t('1109 次级带体帧原样保留（r.ok=false 仍带体）', SRC.includes("ctx.send(1109, gwCrossRankPayload(p, st), r.ok ? 0 : -1, uuid)"));
t('1912 推送帧原样保留（krBagPayload）', SRC.includes('ctx.push(1912, krBagPayload(p))'));
t('71 满星/缺钱次级带体分支原样保留', SRC.includes('ctx.send(71, { it1: cur.star, it2: cur.progress }, -1, uuid)'));
console.log('NEGCODE_EMPTY pass=' + pass + ' fail=' + fail);
process.exit(fail === 0 ? 0 : 1);
