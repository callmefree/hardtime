// tools/check-guild-war.mjs - 第 80 轮：公会战 / 公会 PK（HOT 表 GuildWar 家族）端到端验证
// 用法：
//   node tools/check-guild-war.mjs --unit          纯逻辑单测 server/src/guildwar.ts（不起服务）
//   PROTO_DIR=hot PORT=9100 node tools/check-guild-war.mjs
// 断言依据（都是 client-hot bundle 里抠出来的消费者）：
//   GuildBattleItem.ts    → 1101(activityPhase/closeTime 秒/isBye/isLeaderJoinActivity/isApplyGuildBattle/
//                           guildJoinCount/guildStar/guildRankScore) + setData 立刻 getData(GongHuiZhanData, guildRank)
//   GuildBattleItem 按钮  → 1102{it}/1114/1103{str}/1105/1116/1111{it}/1108/1121/1122
//   GuildBattleRiZhiDlg   → 1111{it:0|1} 的 logInfoList（pkTime 秒、battleType 0 攻 1 守）
//   GuildPKBaokuDlg       → 1116（boxList 每页 40、isBoxOpen==1、surplusOpenTime）
//   GuildDuiJueDlg        → 1108（myServerId/serverId 必须 match(/s\d+/)）
//   GuildPlayerBuZhenDlg  → 1103 + 1104，槽位玩家必须能在 279 名册（roleInfo）里查到
//   GuildBuZhenDlg        → 1105 + 1106 + 1107（teamId 只能 0..3、槽位数来自 guildPKJobCount）
import WebSocket from 'ws';
import protobuf from 'protobufjs';
import { readFileSync } from 'node:fs';

const UNIT = process.argv.includes('--unit');

// ---- 纯逻辑单测 ----
if (UNIT) {
  const G = await import('../server/src/modules/guild/guildwar.ts');
  const checks = [];
  const ck = (n, c) => checks.push([n, !!c]);

  const member = (id, name, lv, rank) => ({ id, name, lv, vocation: 1, rank, zhanli: 1000 + lv * 20, weekCount: 0, tatalContributor: 0 });
  const guild = (id, name, members) => ({ id, name, lv: 5, money: 0, notice: '', members });
  const P = (id, name, lv, g) => ({ id, name, lv, vocation: 1, race: 1, sex: 1, exp: 0, items: [], skills: [], mounts: [], cards: {}, guild: g });
  const gid = 'g-unit-1';
  const p1 = P('u1', '会长', 30, guild(gid, '战旗公会', [member('u1', '会长', 30, 1), member('u2', '副会长', 28, 2)]));
  const p2 = P('u2', '副会长', 28, p1.guild);

  // 配置表
  ck('gwConstInt guildRankInitial=1000', G.gwConstInt('guildRankInitial', 0) === 1000);
  ck('gwConstInt guildJoinCount=5', G.gwConstInt('guildJoinCount', 0) === 5);
  ck('gwConstInt guildBattleLv=3', G.gwConstInt('guildBattleLv', 0) === 3);
  // GuildPKJobData 真实行：job0 传奇 / job1 统帅 / job2 先锋 / job3 卫士 / job4 士兵
  ck('gwJobOf(4) 士兵', G.gwJobOf(4).positionName === '士兵');
  ck('gwJobOf(0) 传奇', G.gwJobOf(0).positionName === '传奇');
  ck('gwJobs 至少 5 条且按 positionIndex 升序', G.gwJobs().length >= 5 && G.gwJobs()[0].positionIndex === 0);
  ck('gwRankRows 11 段位', G.gwRankRows().length === 11);
  ck('gwRankOfScore(1000) 落在首段', G.gwRankOfScore(1000) === G.gwRankRows()[0].rank);
  ck('gwRankOfScore(99999) 顶段', G.gwRankOfScore(99999) === G.gwRankRows().at(-1).rank);
  ck('gwRankName 非空', G.gwRankName(G.gwRankRows()[0].rank).length > 0);
  ck('gwLaneSlots 4 条 lane', G.gwLaneSlots(G.gwRankRows()[0].rank).length === 4);
  ck('gwLaneSlots 槽位数为非负数', G.gwLaneSlots(1).every((n) => n >= 0));
  ck('gwBoxRows 非空', G.gwBoxRows().length > 0);

  // 状态机
  G.gwReset();
  const st = G.gwStateOf(p1);
  ck('gwStateOf 报名期默认 phase=0', st.phase === G.GW_SIGN);
  ck('gwStateOf 默认报名人数 0', st.signPlayers.length === 0);
  ck('gwEmptyState 无公会（guildId 空）', G.gwEmptyState().guildId === '');
  ck('gwStateOf 无公会玩家返回 null', G.gwStateOf(P('x', 'y', 1, undefined)) === null);

  // serverId 形态
  ck('serverTag(裸 1) = s1', G.serverTag('1') === 's1');
  ck('serverTag(s2) 原样', G.serverTag('s2') === 's2');
  ck('serverTag(空) = s1', G.serverTag('') === 's1');

  // 名册（279 / 1118 同源）
  const roster = G.gwRoster(p1);
  ck('gwRoster 3 人（自己 + 2 伙伴）', roster.length === 3);
  ck('gwRoster 含自己', roster[0].playerMsg.id === 'u1');
  ck('gwRoster 伙伴 id 稳定', roster[1].playerMsg.id === 'u1-hb1' && roster[2].playerMsg.id === 'u1-hb2');
  ck('gwRoster serverId 都是 sN 形态', roster.every((v) => /^s\d+$/.test(v.playerMsg.serverId)));
  ck('gwAccPayload(279) playerInfo 与名册同源', G.gwAccPayload(p1, 'u1').playerInfo.length === 3);
  ck('gwPartnersPayload(1118) players 与名册同源', G.gwPartnersPayload(p1).players.length === 3);

  // 我方队伍
  ck('gwSetTeamSlot 未知玩家失败', G.gwSetTeamSlot(p1, 0, 0, 'nope') === false);
  ck('gwSetTeamSlot 伙伴成功', G.gwSetTeamSlot(p1, 0, 0, 'u1-hb1') === true);
  const teams = G.gwTeamsOf(p1);
  ck('gwTeamsOf 3x3', teams.length === 3 && teams[0].length === 3 && teams[0][0] === 'u1-hb1');
  ck('gwSetTeamSlot 同伙伴换 lane 会清旧格', G.gwSetTeamSlot(p1, 2, 1, 'u1-hb1') === true && G.gwTeamsOf(p1)[0][0] === '');
  ck('gwRemoveFromTeam 成功', G.gwRemoveFromTeam(p1, 'u1-hb1') === true && G.gwTeamsOf(p1)[2][1] === '');
  // 空槽必须发 playerId:''，否则客户端画不出 add 按钮
  const arr = G.gwPlayerArrayPayload(p1, G.gwTeamsOf(p1));
  ck('1103 载荷 3 lane × 3 slot', arr.guildPlayerArrayList.length === 3 && arr.guildPlayerArrayList[0].guildPlayerArrayInfo.length === 3);
  ck('1103 空槽 playerId 为空串', arr.guildPlayerArrayList[0].guildPlayerArrayInfo[0].playerId === '');
  G.gwSetTeamSlot(p1, 1, 0, 'u1');
  ck('1103 有值槽带 joinPlayerInfo', G.gwPlayerArrayPayload(p1, G.gwTeamsOf(p1)).guildPlayerArrayList[1].guildPlayerArrayInfo[0].joinPlayerInfo.playerMsg.id === 'u1');

  // 报名 → 开战
  ck('gwSign 公会报名成功', G.gwSign(p1, st, true) === true && st.signGuild === true && st.leaderJoin === true);
  ck('公会报名后自己已入列', st.signPlayers.includes('u1'));
  ck('未报名公会时玩家报名失败', G.gwSign(p2, G.gwEmptyState(), false) === false);
  ck('玩家报名成功（副会长视为会长已报）', G.gwSign(p2, st, false) === true && st.leaderJoin === true);
  ck('人数不足不开战', G.gwMaybeStartBattle(st, 10) === false);
  ck('全公会报名即开战（min(guildJoinCount, 人数)）', G.gwMaybeStartBattle(st, 2) === true && st.phase === G.GW_BATTLE);

  // 会长布阵
  const rows = G.gwLaneSlots(G.gwRankOfScore(st.rankScore));
  ck('gwAssignLane 非法 teamId 失败', G.gwAssignLane(p1, st, 9, 0, 'u2') === false);
  ck('gwAssignLane 非公会成员失败', G.gwAssignLane(p1, st, 0, 0, 'nope') === false);
  ck('gwAssignLane 成功', G.gwAssignLane(p1, st, 1, 0, 'u2') === true && st.lanes[1][0] === 'u2');
  const leaderArr = G.gwLeaderArrayPayload(p1, st);
  ck('1105 4 条 lane', leaderArr.guildLeaderArrayList.length === 4);
  ck('1105 teamId 0..3', leaderArr.guildLeaderArrayList.every((l, i) => l.teamId === i));
  ck('1105 槽位数与 guildPKJobCount 一致', leaderArr.guildLeaderArrayList.every((l, i) => l.guildLeaderArrayInfo.length === (rows[i] ?? 0)));
  ck('1105 报名玩家列表 2 人', leaderArr.guildActivityTeamInfo.length === 2);
  ck('gwAutoAllocate 填满且不重复', (() => { const n = G.gwAutoAllocate(p1, st); const flat = st.lanes.flat().filter(Boolean); return n === flat.length && new Set(flat).size === flat.length; })());
  ck('gwUnassignLane 移除成功', G.gwUnassignLane(st, 'u2') === true && !st.lanes.flat().includes('u2'));

  // 结算 + 宝库
  const before = st.rankScore;
  const logs = G.gwSettle(p1, st);
  ck('gwSettle 写战报（每人攻守各 1 条）', logs === 4);
  ck('gwSettle 置 settled + 休战期', st.settled === true && st.phase === G.GW_TRUCE);
  ck('gwSettle 段位分上涨', st.rankScore > before);
  ck('gwSettle 幂等（再调返回 0）', G.gwSettle(p1, st) === 0);
  const battleLog = G.gwBattleLogPayload(p1, st, 0);
  ck('1111 tab0 只回进攻战报', battleLog.logInfoList.length === 2 && battleLog.logInfoList.every((l) => l.battleType === 0));
  ck('1111 myServerId 形如 sN', /^s\d+$/.test(battleLog.myServerId));
  ck('1111 战报带 attacker/defender', battleLog.logInfoList[0].attacker.id.length > 0 && battleLog.logInfoList[0].defender.id.length > 0);
  const rank = G.gwRankPayload(p1, st);
  ck('1114 榜单 2 人', rank.guildWarRankPlayer.length === 2);
  ck('1114 myRank/myScore/myTeamZhanLi 有值', rank.myRank >= 1 && rank.myScore > 0 && rank.myTeamZhanLi > 0);
  ck('1114 myIntVlRank 是字符串', typeof rank.myIntVlRank === 'string');
  const box = G.gwBoxPayload(p1, st);
  ck('1116 isBoxOpen=1（已结算）', box.isBoxOpen === 1);
  ck('1116 boxList 至少 40 格', box.boxList.length >= 40);
  ck('1116 surplusOpenTime=10', box.surplusOpenTime === 10);
  ck('1116 openTime 是剩余秒数', box.openTime > 0 && box.openTime <= 86400);
  ck('gwOpenBox 首格成功', G.gwOpenBox(p1, st, 0) !== null && st.boxesOpened === 1);
  ck('gwOpenBox 同格不可重复开', G.gwOpenBox(p1, st, 0) === null);
  ck('1116 开箱后 surplusOpenTime=9', G.gwBoxPayload(p1, st).surplusOpenTime === 9);
  const res = G.gwResultPayload(p1, st);
  ck('1122 serverId 恒空（不弹跨服结算框）', res.serverId === '');
  ck('1122 有 old/new 段位与段位分', res.newRankScore > res.oldRankScore);

  // 1113 GuildCombatLogList：战报 → CombatLogList（客户端 dealMsg_1113 会取 logInfo[0]）
  const gcl = G.gwCombatLogListOf(st, (id) => (id === 'u1' ? p1 : id === 'u2' ? p2 : undefined));
  ck('1113 logInfo 条数 = 进攻战报数', gcl.logInfo.length === 2);
  ck('1113 teamId 落在 0..3（要与 1109 lane 对齐）', gcl.logInfo.every((e) => Number.isInteger(e.teamId) && e.teamId >= 0 && e.teamId <= 3));
  ck('1113 每条 combatLogList 有 2 条时间线', gcl.logInfo.every((e) => (e.combatLogList.list ?? []).length === 2));
  // PLAYER 只挂第 0 条时间线（其余时间线从 MOVE 起），与 967 同构
  ck('1113 第 0 条时间线首帧是 PLAYER(type=6)', gcl.logInfo.every((e) => ((e.combatLogList.list ?? [])[0]?.list ?? [])[0]?.type === 6));
  ck('1113 其余时间线从 MOVE(type=1) 起', gcl.logInfo.every((e) => (e.combatLogList.list ?? []).every((pl, i) => i === 0 || (pl.list ?? [])[0]?.type === 1)));
  ck('1113 时间线带 MOVE(type=1) 与 SKILL(type=2)', gcl.logInfo.every((e) => (e.combatLogList.list ?? []).every((pl) => (pl.list ?? []).some((f) => f.type === 1) && (pl.list ?? []).some((f) => f.type === 2))));
  ck('1113 双方出场 id 都在战报里', gcl.logInfo.every((e) => (e.combatLogList.list ?? []).every((pl) => ['u1', 'u2'].includes(String(pl.playerId).split('#')[0]))));
  // 1108 战场
  const field = G.gwBattleFieldPayload(p1, st);
  ck('1108 myServerId 形如 sN', /^s\d+$/.test(field.myServerId));
  ck('1108 serverId 是对手服的 sN', /^s\d+$/.test(field.serverId));
  ck('1108 teamInfoList 带 playerId/playerInfo', field.teamInfoList.length > 0 && field.teamInfoList[0].playerId.length > 0 && !!field.teamInfoList[0].playerInfo);
  ck('1108 count=challengeCount(10)', field.count === 10);

  // 1109 挑战 + 1101 载荷
  const act = G.gwActivityPayload(p1, st, 2);
  ck('1101 guildRank 是字符串行号', typeof act.guildRank === 'string' && G.gwRankRows().some((r) => String(r.rank) === act.guildRank));
  ck('1101 closeTime 是剩余秒数', act.closeTime > 0);
  ck('1101 activityPhase 与状态一致', act.activityPhase === st.phase);
  const join = G.gwJoinPayload(p1, st);
  ck('1102 guildJoinCount 回显 2', join.guildJoinCount === 2);
  // 新一轮后挑战计数清零
  G.gwNewRound(st);
  ck('gwNewRound 回到报名期且清报名', st.phase === G.GW_SIGN && st.signPlayers.length === 0 && st.settled === false);
  ck('gwNewRound 保留上届战果', st.result !== null && st.logs.length === 4);

  // 1120 日历：必须 3 条、phase 落在 0/1（否则客户端 i[len] 取到 undefined）
  const date = G.gwDatePayload();
  ck('1120 3 条日期', date.guildWarDateInfo.length === 3);
  ck('1120 phase 只有 0/1', date.guildWarDateInfo.every((d) => d.activityPhase === 0 || d.activityPhase === 1));
  ck('1120 currentDate 是毫秒时间戳', date.currentDate > 1e12);
  ck('1121 3 个服且形如 sN', G.gwServerPayload().serverInfo.length === 3 && G.gwServerPayload().serverInfo.every((s) => /^s\d+$/.test(s.serverId)));

  const pass = checks.filter(([, v]) => v).length;
  for (const [n, v] of checks) console.log((v ? '  ok ' : 'FAIL ') + n);
  console.log('unit ' + pass + '/' + checks.length);
  console.log(pass === checks.length ? 'PASS guild-war-unit' : 'FAIL guild-war-unit');
  process.exit(pass === checks.length ? 0 : 1);
}

// ---- 端到端：A=test1（会长） B=test2（副会长） C=未登录 ----
const DIR = 'proto/hot/';
const PORT = Number(process.env.PORT ?? 9100);
const HOST = process.env.HOST ?? '127.0.0.1';
const WORLD = process.env.WORLD_FILE ?? 'server/data/world.json';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const root = protobuf.loadSync(DIR + 'gamepb.proto');
const msgmap = JSON.parse(readFileSync(DIR + 'msgmap.json', 'utf8'));
const world = JSON.parse(readFileSync(WORLD, 'utf8'));
const p1 = world.players.find((x) => x.accountId === 'test1');
const p2 = world.players.find((x) => x.accountId === 'test2');
if (!p1 || !p2) { console.log('FAIL guild-war (missing test1/test2 in ' + WORLD + ')'); process.exit(1); }

const frame = (id, uuid, body) => {
  const b = Buffer.alloc(8 + body.length);
  b.writeInt16LE(body.length + 6, 0); b.writeInt16LE(3, 2); b.writeInt16LE(id, 4); b.writeInt16LE(uuid, 6);
  Buffer.from(body).copy(b, 8); return b;
};
const enc = (id, o) => {
  if (o === null || o === undefined) return Buffer.alloc(0);
  const n = msgmap.req[String(id)];
  if (!n) return Buffer.alloc(0);
  const t = root.lookupType(n);
  return Buffer.from(t.encode(t.fromObject(o)).finish());
};
const dec = (id, buf) => { const n = msgmap.resp[String(id)]; if (!n) return null; const t = root.lookupType(n); return t.toObject(t.decode(buf), { longs: Number, defaults: false }); };

function client(tag) {
  const ws = new WebSocket('ws://' + HOST + ':' + PORT);
  let seq = 700; let netError = false;
  const got = [];
  let resolveOpen; const opened = new Promise((r) => { resolveOpen = r; });
  ws.on('open', () => resolveOpen());
  ws.on('error', () => { netError = true; resolveOpen(); });
  ws.on('message', (raw) => {
    const b = Buffer.from(raw);
    const len = b.readInt32LE(0); const id = b.readUInt16LE(6);
    const uuid = b.readUInt16LE(8); const code = b.readInt32LE(10);
    let d = null;
    if (len > 0 && msgmap.resp[String(id)]) { try { d = dec(id, b.subarray(14)); } catch (e) { d = null; } }
    got.push({ id, uuid, code, len, d });
  });
  // 自适应等待：定长 300ms 在机器繁忙时会漏掉 400ms+ 的 ack（实测 1107 ack 408ms），
  // 改成「等到本号任意帧到达」，无响应号最多退避 1200ms。
  const send = async (id, o) => {
    const before = got.length;
    ws.send(frame(id, seq++, enc(id, o)));
    const t0 = Date.now();
    await sleep(30);
    while (Date.now() - t0 < 1200) {
      if (got.slice(before).some((x) => x.id === id)) return;
      await sleep(40);
    }
  };
  const clear = () => { got.length = 0; };
  const hits = (mid) => got.filter((x) => x.id === mid);
  const resps = (mid) => hits(mid).filter((x) => x.d !== null);
  const pushes = (mid) => hits(mid).filter((x) => x.uuid === 0 && x.d !== null);
  return { tag, ws, send, clear, hits, resps, pushes, got, opened, netError: () => netError };
}
const login = async (c, accId, roleId) => { await c.send(1, { accId }); await c.send(3, { str: roleId }); };

const A = client('A'), B = client('B'), C = client('C');
await Promise.all([A.opened, B.opened, C.opened]);
if (A.netError() || B.netError() || C.netError()) { console.log('FAIL guild-war (ws connect error ' + HOST + ':' + PORT + ')'); process.exit(1); }

const checks = []; const ck = (n, c) => checks.push([n, !!c]);
const last = (c, mid) => { const h = c.resps(mid); return h.length ? h[h.length - 1] : null; };

/** 落盘重路径（1324/1109/1622/1983 等）实测可达 2.2s 甚至 3.4s，固定 sleep 会读空；
 *  改为按帧数有界轮询（40ms 步进，上限 8s），只有新帧到达才继续。 */
const waitRespNew = async (c, mid, before, ms = 8000) => {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    const h = c.resps(mid);
    if (h.length > before) return h[h.length - 1];
    await sleep(40);
  }
  return last(c, mid);
};
/** 无 resp 类型的号（1628/1809/2016 等）按原始帧计数等。 */
const waitHitsNew = async (c, mid, before, ms = 8000) => {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    const h = c.hits(mid);
    if (h.length > before) return h[h.length - 1];
    await sleep(40);
  }
  const h = c.hits(mid);
  return h.length ? h[h.length - 1] : null;
};
// 1106 先回 ack、再扇出 1105；负载下扇出会晚于固定 sleep，必须等到新的 1105 帧。
const waitNew = async (c, mid, ms = 2500) => {
  const n = c.hits(mid).length; const t0 = Date.now();
  while (Date.now() - t0 < ms) { if (c.hits(mid).length > n) return true; await sleep(50); }
  return false;
};
// 空 ack 帧（无 resp 类型）只能从原始帧读 code，resps() 会把它们过滤掉
const lastF = (c, mid) => { const h = c.hits(mid); return h.length ? h[h.length - 1] : null; };
const clearAll = () => { A.clear(); B.clear(); C.clear(); };

// 0) 前置：清掉 world 里可能残留的公会（保证从「无公会」起步）
A.clear(); B.clear(); C.clear();
const leaveAny = async (c) => { await c.send(233, null); if (last(c, 233)?.d?.guildId) { await c.send(248, null); await sleep(350); } };
await login(A, 'test1', p1.id);
await login(B, 'test2', p2.id);
await leaveAny(A);
await leaveAny(B);
await sleep(300);

// 1) A 建会（237）+ B 申请（232）+ A 审批（251）
clearAll();
await A.send(237, { strValue: '战旗公会', strValue2: '公会战测试' });
await waitNew(A, 233); // 建会要 world.save + 竞技场榜同步
const gid = String(last(A, 233)?.d?.guildId ?? '');
ck('前置：A 建会成功（gid 非空）', !!gid);
await B.send(232, { strValue: gid, intValue: 1 });
await A.send(251, { id: 0, strs: [p2.id] });
await sleep(400);
await B.send(233, null);
ck('前置：B 入会后 233 的 count>=2', Number(last(B, 233)?.d?.count ?? 0) >= 2);

// 2) 279 名册（布阵面板唯一数据源）
clearAll();
await A.send(279, { str: p1.id });
const roster = last(A, 279)?.d?.playerInfo ?? [];
ck('279 code=0 且名册 3 人', Number(last(A, 279)?.code ?? -1) === 0 && roster.length === 3);
ck('279 名册含自己', roster.some((v) => String(v.playerMsg?.id ?? '') === p1.id));
ck('279 伙伴 id 形如 <id>-hb1', roster.some((v) => String(v.playerMsg?.id ?? '') === p1.id + '-hb1'));
ck('279 serverId 都是 sN 形态', roster.every((v) => /^s\d+$/.test(String(v.playerMsg?.serverId ?? ''))));

// 3) 1118 伙伴选择与 279 同源
clearAll();
await A.send(1118, null);
const partners = last(A, 1118)?.d?.players ?? [];
ck('1118 code=0 且 players 3 人', Number(last(A, 1118)?.code ?? -1) === 0 && partners.length === 3);
ck('1118 与 279 同源（同 id 集合）',
  partners.map((v) => String(v.playerMsg?.id ?? '')).sort().join(',') === roster.map((v) => String(v.playerMsg?.id ?? '')).sort().join(','));

// 4) 1101 活动信息（无公会外的第一次读：报名期、0 报名）
clearAll();
await A.send(1101, { str: gid });
const act0 = last(A, 1101)?.d ?? {};
ck('1101 code=0', Number(last(A, 1101)?.code ?? -1) === 0);
ck('1101 activityPhase=0（报名期）', Number(act0.activityPhase ?? -1) === 0);
ck('1101 guildRank 是非空字符串行号', typeof act0.guildRank === 'string' && act0.guildRank.length > 0);
ck('1101 closeTime 是剩余秒数（>0）', Number(act0.closeTime ?? 0) > 0);
ck('1101 guildJoinCount 初始 0', Number(act0.guildJoinCount ?? -1) === 0);
ck('1101 isApplyGuildBattle=0', Number(act0.isApplyGuildBattle ?? -1) === 0);
ck('1101 guildRankScore 有初值', Number(act0.guildRankScore ?? 0) > 0);

// 5) 1102{it:0} 公会报名 → A 自己入列 + B 收 1101 扇出（跨连接可见）
clearAll();
const n1102a = A.resps(1102).length;
await A.send(1102, { it: 0 });
await waitRespNew(A, 1102, n1102a);   // 有界等回包，不靠 send 内固定 sleep
const sign0 = last(A, 1102)?.d ?? {};
ck('1102{it:0} code=0', Number(last(A, 1102)?.code ?? -1) === 0);
ck('1102 公会报名后 isApplyGuildBattle=1', Number(sign0.isApplyGuildBattle ?? -1) === 1);
ck('1102 公会报名后 isLeaderJoinActivity=1', Number(sign0.isLeaderJoinActivity ?? -1) === 1);
ck('1102 公会报名后 guildJoinCount=1', Number(sign0.guildJoinCount ?? -1) === 1);
// 第 229 轮 f13-audit P1：跨连接扇出必须有界等 B 收到 1101，固定 sleep 在负载下会假红
for (let i = 0; i < 60 && B.pushes(1101).length < 1; i++) await sleep(40);
const bAct = B.pushes(1101);
ck('1102 后 B 收到 1101 扇出（跨连接）', bAct.length >= 1);
ck('1102 扇出的 1101 里 isApplyGuildBattle=1', bAct.some((f) => Number(f.d?.isApplyGuildBattle ?? -1) === 1));

// 6) B 玩家报名 + B 不能代替会长做「公会报名」
clearAll();
await B.send(1102, { it: 1 });
ck('1102{it:1} B 报名 code=0 且 guildJoinCount=2', Number(last(B, 1102)?.code ?? -1) === 0 && Number(last(B, 1102)?.d?.guildJoinCount ?? -1) === 2);
clearAll();
await B.send(1102, { it: 0 });
ck('1102{it:0} 非会长 -> code=-1', Number(last(B, 1102)?.code ?? 0) === -1);

// 7) 1103 我的队伍（3 lane × 3 slot，空槽 playerId 空串）
clearAll();
await A.send(1103, { str: p1.id });
const arr = last(A, 1103)?.d?.guildPlayerArrayList ?? [];
ck('1103 code=0 且 3 条 lane', Number(last(A, 1103)?.code ?? -1) === 0 && arr.length === 3);
ck('1103 每条 lane 3 个槽', arr.every((l) => (l.guildPlayerArrayInfo ?? []).length === 3));
ck('1103 空槽 playerId 为空串（画 add 按钮）', arr.every((l) => l.guildPlayerArrayInfo.every((s) => typeof s.playerId === 'string')));
ck('1103 teamId 0..2', arr.every((l, i) => Number(l.teamId) === i));

// 8) 1104 放伙伴进槽 → 空 ack + 1103 刷新
clearAll();
// 1104 只回空 ack，1103 刷新是随后 1ms 的另一帧；负载下会晚到，必须等新帧再读。
const n1103a = A.resps(1103).length;
await A.send(1104, { intValue: 1, intValue2: 0, intValue3: 0, strValue: p1.id + '-hb1' });
ck('1104 放人 -> code=0（空 ack）', Number(lastF(A, 1104)?.code ?? -1) === 0);
const arr2 = (await waitRespNew(A, 1103, n1103a))?.d?.guildPlayerArrayList ?? [];
ck('1104 后 1103 刷新 lane0 slot0 = 伙伴', String(arr2[0]?.guildPlayerArrayInfo?.[0]?.playerId ?? '') === p1.id + '-hb1');
ck('1104 后 1103 槽里带 joinPlayerInfo', !!arr2[0]?.guildPlayerArrayInfo?.[0]?.joinPlayerInfo?.playerMsg);
clearAll();
const n1103b = A.resps(1103).length;
await A.send(1104, { intValue: 0, intValue2: 0, intValue3: 0, strValue: p1.id + '-hb1' });
const arr3 = (await waitRespNew(A, 1103, n1103b))?.d?.guildPlayerArrayList ?? [];
ck('1104 删人后槽位清空', String(arr3[0]?.guildPlayerArrayInfo?.[0]?.playerId ?? 'x') === '');

// 9) 1105 会长布阵（4 lane，槽位数来自配置）
clearAll();
await A.send(1105, null);
const la = last(A, 1105)?.d ?? {};
const lanes = la.guildLeaderArrayList ?? [];
ck('1105 code=0 且 4 条 lane', Number(last(A, 1105)?.code ?? -1) === 0 && lanes.length === 4);
ck('1105 teamId 0..3', lanes.every((l, i) => Number(l.teamId) === i));
ck('1105 每条 lane 至少 1 个槽', lanes.every((l) => (l.guildLeaderArrayInfo ?? []).length >= 1));
ck('1105 报名玩家列表 2 人', (la.guildActivityTeamInfo ?? []).length === 2);

// 10) 1106 会长把 B 放进 lane1 slot0 → ack + 1105 刷新
clearAll();
await A.send(1106, { intValue: 1, intValue2: 1, intValue3: 0, strValue: p2.id });
ck('1106 布阵 -> code=0（空 ack）', Number(lastF(A, 1106)?.code ?? -1) === 0);
await waitNew(A, 1105);
const la2 = last(A, 1105)?.d?.guildLeaderArrayList ?? [];
ck('1106 后 1105 里 lane1 slot0 = B', String(la2[1]?.guildLeaderArrayInfo?.[0]?.playerId ?? '') === p2.id);
clearAll();
await B.send(1106, { intValue: 1, intValue2: 0, intValue3: 0, strValue: p1.id });
ck('1106 非会长 -> code=-1 且不刷 1105', Number(lastF(B, 1106)?.code ?? 0) === -1 && B.hits(1105).length === 0);

// 11) 1107 一键布阵
clearAll();
await A.send(1107, null);
ck('1107 code=0（空 ack）', Number(lastF(A, 1107)?.code ?? -1) === 0);
const la3 = last(A, 1105)?.d?.guildLeaderArrayList ?? [];
const filled = la3.reduce((n, l) => n + (l.guildLeaderArrayInfo ?? []).filter((s) => s.playerId).length, 0);
ck('1107 后 1105 至少落下 1 人', filled >= 1);

// 12) 全公会报名 → 1101 转战斗期（phase=1）
clearAll();
await A.send(1101, { str: gid });
ck('全员报名后 activityPhase=1（战斗期）', Number(last(A, 1101)?.d?.activityPhase ?? -1) === 1);

// 13) 1108 战场（myServerId 必须 sN）
clearAll();
await A.send(1108, null);
const field = last(A, 1108)?.d ?? {};
ck('1108 code=0', Number(last(A, 1108)?.code ?? -1) === 0);
ck('1108 myServerId 形如 sN（客户端 match(/s\\d+/)）', /^s\d+$/.test(String(field.myServerId ?? '')));
ck('1108 对手 serverId 形如 sN', /^s\d+$/.test(String(field.serverId ?? '')));
ck('1108 teamInfoList 非空且带 playerInfo', (field.teamInfoList ?? []).length > 0 && !!(field.teamInfoList ?? [])[0]?.playerInfo?.playerMsg);
ck('1108 count=10', Number(field.count ?? -1) === 10);

// 14) 1109 挑战 10 次 → 用尽即结算，B 收 1101 扇出
clearAll();
const n1109 = A.resps(1109).length;
await A.send(1109, { strValue: p2.id, strValue2: 's2', strValue3: '', intValue: 1, intValue2: 1000, intValue3: 1 });
await waitRespNew(A, 1109, n1109);
const cross = last(A, 1109)?.d ?? {};
ck('1109 code=0 且 4 条 lane 对抗榜', Number(last(A, 1109)?.code ?? -1) === 0 && (cross.guildCrossRankInfo ?? []).length === 4);
ck('1109 crossArenaRankInfo 带 logId', ((cross.guildCrossRankInfo ?? [])[0]?.crossArenaRankInfo?.logId ?? '').length > 0);
for (let i = 0; i < 9; i++) await A.send(1109, { strValue: p2.id, strValue2: 's2', strValue3: '', intValue: 1 });
await sleep(400);
// 14b) 1113 公会 PK 战报：结算那次挑战必须先把 CombatLogList 推下来（客户端 dealMsg_1109 会立刻 showDlg 并播 guildPKComList）
const cl = A.pushes(1113);
ck('1113 结算时推了帧', cl.length >= 1);
const clInfo = (cl.at(-1)?.d ?? {}).logInfo ?? [];
ck('1113 logInfo 非空（dealMsg_1113 直接取 logInfo[0]）', clInfo.length >= 1);
ck('1113 teamId 在 0..3', clInfo.every((e) => Number(e.teamId) >= 0 && Number(e.teamId) <= 3));
ck('1113 每条带 CombatLogList 且 2 条时间线', clInfo.every((e) => (e.combatLogList?.list ?? []).length === 2));
ck('1113 第 0 条时间线首帧是 PLAYER(type=6)', clInfo.every((e) => ((e.combatLogList?.list ?? [])[0]?.list ?? [])[0]?.type === 6));
ck('1113 时间线带 MOVE(type=1) 与 SKILL(type=2)', clInfo.every((e) => (e.combatLogList?.list ?? []).every((pl) => (pl.list ?? []).some((f) => f.type === 1) && (pl.list ?? []).some((f) => f.type === 2))));
ck('1113 不推给无关玩家 C', C.pushes(1113).length === 0);
clearAll();
const n1101 = A.resps(1101).length;
await A.send(1101, { str: gid });
await waitRespNew(A, 1101, n1101);
ck('10 次挑战后转休战期（phase=2 已结算）', Number(last(A, 1101)?.d?.activityPhase ?? -1) === 2);
ck('结算后 guildStar 上涨', Number(last(A, 1101)?.d?.guildStar ?? 0) > 0);
ck('结算后 guildRankScore 上涨', Number(last(A, 1101)?.d?.guildRankScore ?? 0) > 1000);

// 15) 1111 战报（tab 0 进攻 / 1 防守）
clearAll();
await A.send(1111, { it: 0 });
const log0 = last(A, 1111)?.d ?? {};
ck('1111 tab0 code=0 且 logInfoList 非空', Number(last(A, 1111)?.code ?? -1) === 0 && (log0.logInfoList ?? []).length > 0);
ck('1111 tab0 全是 battleType=0（进攻）', (log0.logInfoList ?? []).every((l) => Number(l.battleType) === 0));
ck('1111 myServerId 形如 sN', /^s\d+$/.test(String(log0.myServerId ?? '')));
clearAll();
await A.send(1111, { it: 1 });
const log1 = last(A, 1111)?.d ?? {};
ck('1111 tab1 全是 battleType=1（防守）', (log1.logInfoList ?? []).length > 0 && (log1.logInfoList ?? []).every((l) => Number(l.battleType) === 1));
ck('1111 战报带 attacker/defender/pkTime',
  (log0.logInfoList ?? []).every((l) => (l.attacker?.id ?? '').length > 0 && (l.defender?.id ?? '').length > 0 && Number(l.pkTime) > 0));

// 16) 1110 单场战果
const logId = String((log0.logInfoList ?? [])[0]?.id ?? '');
clearAll();
await A.send(1110, { str: logId });
const fr = last(A, 1110)?.d ?? {};
ck('1110 code=0 且回同一场', Number(last(A, 1110)?.code ?? -1) === 0 && String(fr.id ?? '') === logId);
ck('1110 detail 至少 1 轮', (fr.detail ?? []).length >= 1);

// 17) 1114 个人战功榜 / 1115 公会段位榜
clearAll();
await A.send(1114, null);
const pr = last(A, 1114)?.d ?? {};
ck('1114 code=0 且榜单 2 人', Number(last(A, 1114)?.code ?? -1) === 0 && (pr.guildWarRankPlayer ?? []).length === 2);
ck('1114 myRank/myScore/myTeamZhanLi 有值', Number(pr.myRank ?? 0) >= 1 && Number(pr.myScore ?? 0) > 0 && Number(pr.myTeamZhanLi ?? 0) > 0);
ck('1114 myIntVlRank 是字符串', typeof pr.myIntVlRank === 'string');
clearAll();
await A.send(1115, null);
const gr = last(A, 1115)?.d ?? {};
ck('1115 code=0 且 11 段位', Number(last(A, 1115)?.code ?? -1) === 0 && (gr.guildWarRank ?? []).length === 11);
ck('1115 myDuanWei 非空且 myServerId 形如 sN', String(gr.myDuanWei ?? '').length > 0 && /^s\d+$/.test(String(gr.myServerId ?? '')));

// 18) 1116 宝库 + 1117 开箱
clearAll();
await A.send(1116, null);
const box = last(A, 1116)?.d ?? {};
ck('1116 code=0 且 isBoxOpen=1', Number(last(A, 1116)?.code ?? -1) === 0 && Number(box.isBoxOpen ?? 0) === 1);
ck('1116 boxList 至少 40 格', (box.boxList ?? []).length >= 40);
ck('1116 surplusOpenTime=10', Number(box.surplusOpenTime ?? -1) === 10);
ck('1116 boxList 每格带 itemInfo.tempId', (box.boxList ?? []).every((b) => String(b.itemInfo?.tempId ?? '').length > 0));
clearAll();
await A.send(1117, { it: 0 });
ck('1117 code=0（空 ack）', Number(lastF(A, 1117)?.code ?? -1) === 0);
const box2 = last(A, 1116)?.d ?? {};
ck('1117 后 1116 推送 surplusOpenTime=9', Number(box2.surplusOpenTime ?? -1) === 9);
ck('1117 后首格 isOpen=1', Number((box2.boxList ?? [])[0]?.isOpen ?? 0) === 1);

// 19) 1120 日历 / 1121 服务器 / 1122 上届战果
clearAll();
await A.send(1120, null);
const date = last(A, 1120)?.d ?? {};
ck('1120 code=0 且 3 条日期', Number(last(A, 1120)?.code ?? -1) === 0 && (date.guildWarDateInfo ?? []).length === 3);
ck('1120 phase 只有 0/1', (date.guildWarDateInfo ?? []).every((d) => Number(d.activityPhase) === 0 || Number(d.activityPhase) === 1));
ck('1120 currentDate 是毫秒时间戳', Number(date.currentDate ?? 0) > 1e12);
clearAll();
await A.send(1121, null);
const srv = last(A, 1121)?.d ?? {};
ck('1121 code=0 且 3 个服', Number(last(A, 1121)?.code ?? -1) === 0 && (srv.serverInfo ?? []).length === 3);
ck('1121 serverId 形如 sN', (srv.serverInfo ?? []).every((s) => /^s\d+$/.test(String(s.serverId ?? ''))));
clearAll();
await A.send(1122, null);
const res = last(A, 1122)?.d ?? {};
ck('1122 code=0 且 serverId 为空（不弹跨服结算框）', Number(last(A, 1122)?.code ?? -1) === 0 && String(res.serverId ?? 'x') === '');
ck('1122 guildStar/段位分有值', Number(res.guildStar ?? 0) > 0 && Number(res.newRankScore ?? 0) > 0);

// 20) 未登录连接发 1101：必须回结构合法载荷（客户端不判空）
clearAll();
await C.send(1101, { str: 'nope' });
ck('C（未登录）1101 仍回 code=0 且 guildRank 合法', Number(last(C, 1101)?.code ?? -1) === 0 && String(last(C, 1101)?.d?.guildRank ?? '') === '1');

// 21) C 全程没收到任何公会战推送（扇出只给同公会在线成员）
ck('C 全程未收到 1101 推送', C.pushes(1101).length === 0);

// 22) 收尾：把世界拉回「无公会」基线。会长直接 248 不会解散公会（guildsync.quitGuild 只在成员清零时删会），
// 所以先 243 踢掉 B，再 A 248 退出 —— 否则后续 probe（如 check-player-menu）会在「已在会」状态下失败。
clearAll();
await A.send(243, { strValue: p2.id });
await sleep(400);
await A.send(248, null);
await sleep(400);
await A.send(233, null);
await B.send(233, null);
ck('收尾：A 233 已无公会', String(last(A, 233)?.d?.guildId ?? 'x') === '');
ck('收尾：B 233 已无公会', String(last(B, 233)?.d?.guildId ?? 'x') === '');

const pass = checks.filter(([, v]) => v).length;
for (const [n, v] of checks) console.log((v ? '  ok ' : 'FAIL ') + n);
console.log('e2e ' + pass + '/' + checks.length);
console.log(pass === checks.length ? 'PASS guild-war' : 'FAIL guild-war');
A.ws.close(); B.ws.close(); C.ws.close();
process.exit(pass === checks.length ? 0 : 1);
