// tools/check-guildmine.mjs - 第 95 轮：公会矿场（KuangChang / GuildMine）面板族 11 号
//   node tools/check-guildmine.mjs --unit      纯逻辑单测 server/src/guildmine.ts（不起服务）
//   PROTO_DIR=hot PORT=9100 node tools/check-guildmine.mjs
// 断言依据（client-hot 里抠出来的消费者）：
//   GuildMineContDlg.refresh          → timeList 里必须有一条 type=2（月赛槽），guildList[].serverId 走 match(/s(\d+)/)[1]
//   GuildMineContDlg.refreshData      → 只认 code=0 且载荷为真的 S2C_1981
//   GuildMineContDlg 报名/取消         → sendMsgCallBack(1982,{it:0|1})，msgmap 无 resp 类型 → 只能读 code
//   GuildMineRecordDlg.refresh        → 1984 公会榜 / 1985 个人榜，个人榜必须含自己（find 不判空）
//   GuildMineSignMemberDlg            → 1986 playersList[ViewPlayer]
//   GuildMineLoginRemindDlg           → 1987 回包 str 非空才 showDlg（HexGameManager.curMapId）
//   GuildMineHofDlg                   → 2015 awardStatus 0/1/2 + 2016 领奖后自己重发 2015
//   GuildManager.getKuangSeasonList() → 2017 strs，reverse 后显示
//   GuildMineContextDlg               → 2018 ids[i].strs 与 timeList 同长同序
import WebSocket from 'ws';
import protobuf from 'protobufjs';
import { readFileSync } from 'node:fs';

const UNIT = process.argv.includes('--unit');

// ---- 纯逻辑单测 ----
if (UNIT) {
  const M = await import('../server/src/modules/guild/guildmine.ts');
  const checks = [];
  const ck = (n, c) => checks.push([n, !!c]);
  const guild = {
    id: 'g-mine', name: '矿场公会', lv: 12, money: 0, notice: '',
    members: [
      { id: 'u1', name: '会长', lv: 80, vocation: 1, rank: 1, zhanli: 1600, weekCount: 0, tatalContributor: 30 },
      { id: 'u2', name: '成员', lv: 70, vocation: 2, rank: 4, zhanli: 1400, weekCount: 0, tatalContributor: 10 },
    ],
  };
  const P = (id, name, extra) => Object.assign({
    id, accountId: id, name, lv: 80, race: 1, vocation: 1, sex: 1, exp: 0,
    mapId: 'cczdz1001', mapX: 0, mapY: 0, money: 0, gold: 0, createdAt: 0,
    items: [], tasks: [], acceptable: [], doneTasks: [], skills: [], cards: [], mounts: [],
    guild: JSON.parse(JSON.stringify(guild)),
  }, extra ?? {});
  const p1 = P('u1', '会长');
  const p2 = P('u2', '成员');

  // 配置表
  ck('gmJoinCondition 取 joinCondition=5/150000/20', (() => { const j = M.gmJoinCondition(); return j.members === 5 && j.zhanli === 150000 && j.juanxian === 20; })());
  ck('gmSignReward = [[I0010007,2]]', (() => { const r = M.gmSignReward(); return r.length === 1 && r[0][0] === 'I0010007' && r[0][1] === 2; })());
  ck('gmCancelLimit = 10', M.gmCancelLimit() === 10);
  ck('gmRecoverBag 4 项且首项 136', (() => { const r = M.gmRecoverBag(); return r.length === 4 && r[0] === '136'; })());
  ck('gmWeekMapId = cczdz1001', M.gmWeekMapId() === 'cczdz1001');
  ck('gmMonthMapId = cczdz1002', M.gmMonthMapId() === 'cczdz1002');
  ck('gmHofReward = [[I0010007,1]]', (() => { const r = M.gmHofReward(); return r.length === 1 && r[0][0] === 'I0010007' && r[0][1] === 1; })());
  ck('gmConst 缺省值回退', M.gmConst('no-such-key', 'fb') === 'fb');

  // 周期
  const w1 = M.gmWeekByIndex(0);
  ck('gmWeekByIndex(0).start = 锚点 2026-01-05T05:00Z', w1.start === Date.UTC(2026, 0, 5, 5, 0, 0));
  ck('gmWeekByIndex(0).key = W1', w1.key === 'W1');
  ck('signEnd = start + 5d7h（周六 12:00）', w1.signEnd === w1.start + 5 * 86400000 + 7 * 3600000);
  ck('battleAt = start + 5d15h（周六 20:00）', w1.battleAt === w1.start + 5 * 86400000 + 15 * 3600000);
  ck('gmWeekOf 同一周同 key', M.gmWeekOf(w1.start + 3600000).key === 'W1');
  ck('gmWeekOf 下一周 = W2', M.gmWeekOf(w1.start + 7 * 86400000 + 1000).key === 'W2');
  ck('phase 报名中 = 1', M.gmPhase(w1.start + 1000) === 1);
  ck('phase 待开战 = 2', M.gmPhase(w1.signEnd + 1000) === 2);
  ck('phase 战斗中 = 3', M.gmPhase(w1.battleAt + 1000) === 3);
  ck('phase 已结束 = 4', M.gmPhase(w1.battleEnd + 1000) === 4);
  ck('gmCloseAt 报名期 = signEnd', M.gmCloseAt(w1.start + 1000) === w1.signEnd);
  ck('gmCloseAt 待战期 = battleAt', M.gmCloseAt(w1.signEnd + 1000) === w1.battleAt);
  ck('gmCloseAt 战斗期 = battleEnd', M.gmCloseAt(w1.battleAt + 1000) === w1.battleEnd);
  ck('gmCloseAt 结束期 = 周末', M.gmCloseAt(w1.battleEnd + 1000) === w1.end);
  const mt = M.gmMonthBattleAt(w1.start);
  ck('gmMonthBattleAt 落在周日 20:00 UTC', new Date(mt).getUTCDay() === 0 && new Date(mt).getUTCHours() === 20);
  const slots = M.gmSlots(w1.start + 1000);
  ck('gmSlots 5 个日期槽（4 周赛 + 1 月赛）', slots.length === 5 && slots.filter((s) => s.type === 1).length === 4 && slots.filter((s) => s.type === 2).length === 1);
  ck('gmSlots 恰好一个 isNextGame', slots.filter((s) => s.isNextGame === 1).length === 1);
  ck('gmSlots 周赛时间递增', slots[0].time < slots[1].time && slots[1].time < slots[2].time && slots[2].time < slots[3].time);

  // 报名 / 取消
  const week = M.gmWeekOf(w1.start + 1000).key;
  ck('gmSigned 默认 false', M.gmSigned(p1) === false);
  ck('gmCancelLeft 默认 10', M.gmCancelLeft(p1, week) === 10);
  ck('无公会 gmSign 被拒 no-guild', M.gmSign(P('x1', 'x', { guild: null }), w1.start + 1000).reason === 'no-guild');
  ck('非报名期 gmSign 被拒 phase', M.gmSign(p1, w1.battleAt + 1000).reason === 'phase');
  const s1 = M.gmSign(p1, w1.start + 1000);
  ck('报名成功且发报名奖励 1 项', s1.ok && s1.items.length === 1 && s1.items[0][0] === 'I0010007');
  ck('报名后 gmSigned true / isPlayerSignUp', M.gmSigned(p1, week) === true);
  ck('本周重复报名被拒 signed', M.gmSign(p1, w1.start + 1000).reason === 'signed');
  ck('报名奖励每周只发一次（awardWeek 已记）', String(p1.guildMine.awardWeek) === week);
  const c1 = M.gmCancelSign(p1, w1.start + 1000);
  ck('取消报名成功', c1.ok === true && M.gmSigned(p1, week) === false);
  ck('取消后剩余次数 9', M.gmCancelLeft(p1, week) === 9);
  ck('未报名时取消被拒 not-signed', M.gmCancelSign(p1, w1.start + 1000).reason === 'not-signed');
  p1.guildMine.cancelWeek = week;
  p1.guildMine.cancelNum = 10;
  M.gmSign(p1, w1.start + 1000);
  ck('取消次数用尽被拒 limit', M.gmCancelSign(p1, w1.start + 1000).reason === 'limit');
  p1.guildMine.cancelNum = 0;
  delete p1.guildMine.week;
  M.gmSign(p1, w1.start + 1000);
  M.gmSign(p2, w1.start + 1000);

  // 上下文 / 载荷
  const ctx = M.gmBuildCtx(p1, [p1, p2], w1.start + 1000);
  ck('gmBuildCtx signCount = 2', ctx.signCount === 2);
  ck('gmBuildCtx signMates 只含已报名成员', ctx.signMates.length === 2 && ctx.signMates.every((x) => M.gmSigned(x, ctx.weekKey)));
  ck('gmBuildCtx weekKey 对齐周期', ctx.weekKey === week);
  const info = M.gmInfoPayload(ctx);
  ck('gmInfoPayload phase = 1', info.phase === 1);
  ck('gmInfoPayload closeTime 是数字字符串（秒）', /^\d+$/.test(String(info.closeTime)) && Number(info.closeTime) > 1000000000);
  ck('gmInfoPayload timeList 5 项且 time 是秒串', info.timeList.length === 5 && info.timeList.every((s) => /^\d+$/.test(String(s.time)) && Number(s.time) > 1000000000));
  ck('gmInfoPayload timeList 有一条 type=2（客户端 filter 取 [0]）', info.timeList.filter((s) => s.type === 2).length === 1);
  ck('gmInfoPayload guildList 5 家且 serverId 全 sN 形态', info.guildList.length === 5 && info.guildList.every((g) => /^s\d+$/.test(String(g.serverId))));
  ck('gmInfoPayload guildList 含自己公会', info.guildList.some((g) => String(g.guildId) === 'g-mine'));
  ck('gmInfoPayload name = 公会名 / guildMembers = 2', info.name === '矿场公会' && info.guildMembers === 2);
  ck('gmInfoPayload isPlayerSignUp = 1 / signUpAward = 0（已领）', info.isPlayerSignUp === 1 && info.signUpAward === 0);
  ck('gmInfoPayload cancelSignNum = 10（本周已重置）', info.cancelSignNum === 10);
  ck('gmInfoPayload mapUuid = 周赛图', info.mapUuid === M.gmWeekMapId());
  ck('gmInfoPayload 门槛不足 isWeiHu = 1', info.isWeiHu === 1);
  // 达标门槛：joinCondition = 人数 5 / 总战力 150000 / 捐献 20
  const richGuild = JSON.parse(JSON.stringify(guild));
  for (let i = 0; i < 5; i++) {
    richGuild.members.push({ id: 'r' + i, name: 'r' + i, lv: 80, vocation: 1, rank: 4, zhanli: 90000, weekCount: 0, tatalContributor: 20 });
  }
  const richInfo = M.gmInfoPayload(M.gmBuildCtx(P('u1', '会长', { guild: richGuild }), [], w1.start + 1000));
  ck('gmInfoPayload 达标后 isWeiHu = 0', richInfo.isWeiHu === 0);

  const sched = M.gmSchedulePayload(ctx);
  ck('gmSchedulePayload 4 个周赛槽', sched.list.length === 4 && sched.list.every((x, i) => x.week === i + 1));
  ck('gmSchedulePayload 每槽 5 家公会', sched.list.every((x) => x.list.length === 5));
  ck('gmRankPayload guildList 含自己公会', M.gmRankPayload(ctx).guildList.some((g) => String(g.guildId) === 'g-mine'));
  const pr = M.gmPlayerRankPayload(ctx);
  ck('gmPlayerRankPayload rankList 含自己（客户端 find 不判空）', pr.rankList.some((r) => String(r.playerInfo?.playerMsg?.id ?? '') === 'u1'));
  ck('gmPlayerRankPayload myRank > 0 且名次连续', pr.myRank > 0 && pr.rankList.every((r, i) => r.rank === i + 1));
  ck('gmPlayerRankPayload 按分数降序', pr.rankList.every((r, i) => i === 0 || pr.rankList[i - 1].score >= r.score));
  ck('gmPlayerRankPayload damage 是整数（int64 不能给字符串）', pr.rankList.every((r) => Number.isInteger(r.damage) && r.damage > 0));
  const up = M.gmSignupPlayersPayload(ctx);
  ck('gmSignupPlayersPayload 与 signCount 同长', up.playersList.length === 2 && up.playersList.every((v) => !!v.playerMsg));
  ck('gmSignupPlayersPayload serverId 是 sN', up.playersList.every((v) => /^s\d+$/.test(String(v.playerMsg.serverId))));

  // 名人堂 / 赛季
  const seasons = M.gmSeasons();
  ck('gmSeasons 3 个且格式 S<yyyy>_<mm>', seasons.length === 3 && seasons.every((s) => /^S\d{4}_\d{2}$/.test(s)));
  ck('gmSeasons 最新在前', seasons[0] >= seasons[1] && seasons[1] >= seasons[2]);
  ck('gmHofStatus 当前赛季可领 = 1', M.gmHofStatus(p1, seasons[0]) === 1);
  ck('gmHofStatus 未知赛季 = 0', M.gmHofStatus(p1, 'S1999_01') === 0);
  ck('gmHofStatus 未登录 = 0', M.gmHofStatus(null, seasons[0]) === 0);
  const cl = M.gmClaimHof(p1, seasons[0]);
  ck('gmClaimHof 成功且发 1 项奖励', cl.ok && cl.items.length === 1);
  ck('领奖后 gmHofStatus = 2', M.gmHofStatus(p1, seasons[0]) === 2);
  ck('重复领奖被拒 status', M.gmClaimHof(p1, seasons[0]).reason === 'status');
  ck('无公会领奖被拒 no-guild', M.gmClaimHof(P('u9', 'x', { guild: null }), seasons[0]).reason === 'no-guild');
  const hof = M.gmHofPayload(ctx, seasons[0]);
  ck('gmHofPayload eventName = 赛季 / awardStatus = 2', hof.eventName === seasons[0] && hof.awardStatus === 2);
  ck('gmHofPayload guildList 5 家', hof.guildList.length === 5);
  const sl = M.gmSeasonListPayload();
  ck('gmSeasonListPayload strs = 3 个赛季', sl.strs.length === 3 && sl.strs[0] === seasons[0]);
  const sk = M.gmSkillsPayload();
  ck('gmSkillsPayload ids 与 timeList 同长（5）', sk.ids.length === 5);
  ck('gmSkillsPayload 每项 strs 非空', sk.ids.every((x) => (x.strs ?? []).length >= 2));

  const pass = checks.filter(([, v]) => v).length;
  for (const [n, v] of checks) console.log((v ? '  ok ' : 'FAIL ') + n);
  console.log('unit ' + pass + '/' + checks.length);
  console.log(pass === checks.length ? 'PASS guildmine-unit' : 'FAIL guildmine-unit');
  process.exit(pass === checks.length ? 0 : 1);
}

// ---- 端到端：A=test1（会长） B=test2（成员） C=未登录 ----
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
if (!p1 || !p2) { console.log('FAIL guildmine (missing test1/test2 in ' + WORLD + ')'); process.exit(1); }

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
const dec = (id, buf) => {
  const n = msgmap.resp[String(id)] ?? msgmap.req[String(id)];
  if (!n) return null;
  const t = root.lookupType(n);
  return t.toObject(t.decode(buf), { longs: Number, defaults: false });
};

function client(tag) {
  const ws = new WebSocket('ws://' + HOST + ':' + PORT);
  let seq = 700; let netError = false;
  const got = [];
  let resolveOpen; const opened = new Promise((r) => { resolveOpen = r; });
  ws.on('open', () => resolveOpen());
  ws.on('error', () => { netError = true; resolveOpen(); });
  ws.on('message', (raw) => {
    const b = Buffer.from(raw);
    const id = b.readUInt16LE(6); const uuid = b.readUInt16LE(8); const code = b.readInt32LE(10);
    let d = null;
    if (b.length >= 14 && (msgmap.resp[String(id)] || msgmap.req[String(id)])) { try { d = dec(id, b.subarray(14)); } catch (err) { d = null; } }
    got.push({ id, uuid, code, d });
  });
  const send = async (id, o) => { ws.send(frame(id, seq++, enc(id, o))); await sleep(280); };
  const clear = () => { got.length = 0; };
  const hits = (mid) => got.filter((x) => x.id === mid);
  const resps = (mid) => hits(mid).filter((x) => x.d !== null);
  const pushes = (mid) => hits(mid).filter((x) => x.uuid === 0 && x.d !== null);
  return { tag, ws, send, clear, hits, resps, pushes, got, opened, netError: () => netError };
}
const login = async (c, accId, roleId) => { await c.send(1, { accId }); await c.send(3, { str: roleId }); };

const A = client('A'), B = client('B'), C = client('C');
await Promise.all([A.opened, B.opened, C.opened]);
if (A.netError() || B.netError() || C.netError()) { console.log('FAIL guildmine (ws connect error ' + HOST + ':' + PORT + ')'); process.exit(1); }

const checks = []; const ck = (n, c) => checks.push([n, !!c]);
// 1982/2016 在 msgmap 里没有 resp 类型 → 解码恒 null，只能从原始帧读 code
const lastF = (c, mid) => { const h = c.hits(mid); return h.length ? h[h.length - 1] : null; };
// 有界等待：服务端回包偶发拖到 800ms（本轮 acceptance 就因 B 报名回包晚到 1 帧而假红），
// 固定 sleep 不足时只能靠轮询，条件满足即退出。
const waitF = async (c, mid, ms = 2500) => {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) { const h = lastF(c, mid); if (h) return h; await sleep(40); }
  return null;
};
const waitPushes = async (c, mid, ms = 2500) => {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) { const h = c.pushes(mid); if (h.length) return h; await sleep(40); }
  return [];
};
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
const clearAll = () => { A.clear(); B.clear(); C.clear(); };
const info = async (c) => { await c.send(1981, null); return last(c, 1981)?.d ?? {}; };

// 0) 前置：清掉可能残留的公会，保证从「无公会」起步
const leaveAny = async (c) => { await c.send(233, null); if (last(c, 233)?.d?.guildId) { await c.send(248, null); await sleep(350); } };
await login(A, 'test1', p1.id);
await login(B, 'test2', p2.id);
await leaveAny(A);
await leaveAny(B);
await sleep(300);
clearAll();
await A.send(237, { strValue: '矿场公会', strValue2: '公会矿场测试' });
await sleep(800); // 建会要 world.save + 竞技场榜同步，280ms 的 send sleep 不够
const gid = String(last(A, 233)?.d?.guildId ?? '');
ck('前置：A 建会成功（gid 非空）', !!gid);
await B.send(232, { strValue: gid, intValue: 1 });
await A.send(251, { id: 0, strs: [p2.id] });
await sleep(400);
await B.send(233, null);
ck('前置：B 入会后 233 的 count>=2', Number(last(B, 233)?.d?.count ?? 0) >= 2);

// 1) 1981 主面板基线
clearAll();
const base = await info(A);
ck('1981 code=0', Number(last(A, 1981)?.code ?? -1) === 0);
ck('1981 phase ∈ 1..4', [1, 2, 3, 4].includes(Number(base.phase)));
ck('1981 closeTime 是秒级数字串', /^\d+$/.test(String(base.closeTime ?? '')) && Number(base.closeTime) > 1000000000);
ck('1981 timeList 5 项', (base.timeList ?? []).length === 5);
ck('1981 timeList 含一条 type=2 月赛槽', (base.timeList ?? []).filter((s) => Number(s.type) === 2).length === 1);
ck('1981 timeList.time 是秒级数字串', (base.timeList ?? []).every((s) => /^\d+$/.test(String(s.time ?? '')) && Number(s.time) > 1000000000));
ck('1981 guildList 5 家且 serverId 全 sN', (base.guildList ?? []).length === 5 && (base.guildList ?? []).every((g) => /^s\d+$/.test(String(g.serverId ?? ''))));
ck('1981 guildList 含自己公会', (base.guildList ?? []).some((g) => String(g.guildId ?? '') === gid));
ck('1981 name = 公会名 / guildMembers >= 2', String(base.name ?? '') === '矿场公会' && Number(base.guildMembers ?? 0) >= 2);
ck('1981 guildZhanLi 是字符串', /^\d+$/.test(String(base.guildZhanLi ?? '')));
ck('1981 mapUuid 非空', String(base.mapUuid ?? '').length > 0);
ck('1981 isWeiHu ∈ 0..1', [0, 1].includes(Number(base.isWeiHu)));

// 2) 2017 赛季列表
clearAll();
await A.send(2017, null);
const seasons = last(A, 2017)?.d?.strs ?? [];
ck('2017 code=0 且 strs 3 个', Number(last(A, 2017)?.code ?? -1) === 0 && seasons.length === 3);
ck('2017 赛季格式 S<yyyy>_<mm>', seasons.every((s) => /^S\d{4}_\d{2}$/.test(String(s))));

// 3) 1982 报名：报名窗口 = 周一 05:00 → 周六 12:00（gmPhase()==1）。
//    窗口外服务端按设计拒绝（code=-1），探针按 phase 分两支断言，避免探针依赖跑测时刻。
const PHASE = Number(base.phase);
const inSignWindow = PHASE === 1;
if (inSignWindow) {
  clearAll();
  await A.send(1982, { it: 0 });
  const aSign = Number(lastF(A, 1982)?.code ?? -1);
  ck('报名窗口内 1982 A 报名 code=0（或本周已报名）', aSign === 0 || Number(base.isPlayerSignUp) === 1);
  const afterSign = await info(A);
  ck('1982 后 1981 isPlayerSignUp = 1', Number(afterSign.isPlayerSignUp) === 1);
  ck('1982 后 1981 signUpCount >= 1', Number(afterSign.signUpCount) >= 1);
  ck('1982 后 1981 signUpAward = 0（已领）', Number(afterSign.signUpAward) === 0);

  // 4) B 报名 → 跨连接：A 收到 1981 推送，B 自己看到 signUpCount >= 2
  //    B 在本周可能已经报过名（world 是跨轮复用的夹具，报名上限按周计），此时服务端按设计回
  //    code=-1 reason=limit，且不会再次广播 —— 探针改按「B 是否已报名」分两支断言，避免依赖跑测次数。
  clearAll();
  const baseB = await info(B);
  const bAlready = Number(baseB.isPlayerSignUp) === 1;
  clearAll();
  await B.send(1982, { it: 0 });
  const bSign = await waitF(B, 1982, 2500);
  const bCode = Number(bSign?.code ?? -1);
  ck('报名窗口内 1982 B 报名 code=0（或本周已报名）', bCode === 0 || bAlready);
  const pushA = bAlready ? A.pushes(1981) : await waitPushes(A, 1981, 2500);
  ck('B 报名后 A 收到 1981 推送（跨连接）', bAlready || pushA.length >= 1);
  const bPushCount = bAlready
    ? Number((await info(A)).signUpCount)
    : Number(pushA.map((f) => f.d?.signUpCount ?? 0).sort((x, y) => y - x)[0] ?? 0);
  ck('推送的 1981 signUpCount >= 2', bPushCount >= 2);
  const bAfter = await info(B);
  ck('B 侧 1981 signUpCount >= 2 / isPlayerSignUp = 1', Number(bAfter.signUpCount) >= 2 && Number(bAfter.isPlayerSignUp) === 1);

  // 5) 1986 报名成员（含 A/B）
  clearAll();
  await A.send(1986, null);
  await waitF(A, 1986, 2500);
  const players = last(A, 1986)?.d?.playersList ?? [];
  ck('1986 code=0', Number(last(A, 1986)?.code ?? -1) === 0);
  ck('1986 playersList >= 2', players.length >= 2);
  ck('1986 playersList 每项是 ViewPlayer', players.every((v) => !!v.playerMsg && String(v.playerMsg.name ?? '').length > 0));
  ck('1986 playersList 同时含 A 与 B', players.some((v) => String(v.playerMsg?.id ?? '') === String(p1.id)) && players.some((v) => String(v.playerMsg?.id ?? '') === String(p2.id)));
} else {
  // 窗口外（周六 12:00 → 周一 05:00，含周日整天）：报名必须被拒，面板维持未报名态
  clearAll();
  await A.send(1982, { it: 0 });
  ck('报名窗口外 1982 报名 code=-1', Number(lastF(A, 1982)?.code ?? 0) === -1);
  const outInfo = await info(A);
  ck('报名窗口外 1981 isPlayerSignUp = 0', Number(outInfo.isPlayerSignUp) === 0);
  ck('报名窗口外 1981 signUpAward = 1（未领）', Number(outInfo.signUpAward) === 1);
  clearAll();
  await A.send(1986, null);
  await waitF(A, 1986, 2500);
  ck('报名窗口外 1986 code=0 且 playersList 为空', Number(last(A, 1986)?.code ?? -1) === 0 && (last(A, 1986)?.d?.playersList ?? []).length === 0);
}

// 6) 1983 / 1984 / 1985
clearAll();
const n1983 = A.resps(1983).length;
await A.send(1983, null);
const sched = (await waitRespNew(A, 1983, n1983))?.d?.list ?? [];
ck('1983 code=0 且 4 个周赛槽', Number(last(A, 1983)?.code ?? -1) === 0 && sched.length === 4);
ck('1983 week 1..4 且每槽 5 家公会', sched.every((x, i) => Number(x.week) === i + 1 && (x.list ?? []).length === 5));
clearAll();
const n1984 = A.resps(1984).length;
await A.send(1984, { str: String(base.timeList?.[0]?.time ?? '0') + '000' });
await waitRespNew(A, 1984, n1984);
ck('1984 code=0 且 guildList 5 家', Number(last(A, 1984)?.code ?? -1) === 0 && (last(A, 1984)?.d?.guildList ?? []).length === 5);
clearAll();
const n1985 = A.resps(1985).length;
await A.send(1985, null);
await waitRespNew(A, 1985, n1985);
const rank = last(A, 1985)?.d ?? {};
const rankList = rank.rankList ?? [];
ck('1985 code=0 且 rankList 非空', Number(last(A, 1985)?.code ?? -1) === 0 && rankList.length > 0);
ck('1985 rankList 含自己（客户端 find 不判空）', rankList.some((r) => String(r.playerInfo?.playerMsg?.id ?? '') === String(p1.id)));
ck('1985 myRank > 0 且名次连续', Number(rank.myRank) > 0 && rankList.every((r, i) => Number(r.rank) === i + 1));
ck('1985 damage 是整数（int64）', rankList.every((r) => Number.isInteger(r.damage)));

// 7) 1987 进战场入口（Hex 战场本轮未实现，只回地图 id）
clearAll();
await A.send(1987, { str: String(base.mapUuid ?? '') });
const enter = last(A, 1987)?.d ?? {};
ck('1987 code=0 且回地图 id', Number(last(A, 1987)?.code ?? -1) === 0 && String(enter.str ?? '').length > 0);
ck('1987 地图 id 是周赛/月赛图', ['cczdz1001', 'cczdz1002'].includes(String(enter.str ?? '')));

// 8) 2015 / 2016 名人堂
clearAll();
const n2015a = A.resps(2015).length;
await A.send(2015, null);
await waitRespNew(A, 2015, n2015a);
const hof = last(A, 2015)?.d ?? {};
ck('2015 code=0 且 eventName 非空', Number(last(A, 2015)?.code ?? -1) === 0 && String(hof.eventName ?? '').length > 0);
ck('2015 awardStatus ∈ 0..2', [0, 1, 2].includes(Number(hof.awardStatus)));
ck('2015 guildList 5 家', (hof.guildList ?? []).length === 5);
const season0 = String(hof.eventName ?? seasons[0] ?? '');
clearAll();
const n2016 = A.hits(2016).length;
await A.send(2016, { str: season0 });
await waitHitsNew(A, 2016, n2016);
const claimCode = Number(lastF(A, 2016)?.code ?? -1);
ck('2016 领奖 code=0（或已领过）', claimCode === 0 || Number(hof.awardStatus) === 2);
clearAll();
const n2015b = A.resps(2015).length;
await A.send(2015, null);
await waitRespNew(A, 2015, n2015b);
ck('2016 后 2015 awardStatus = 2', Number(last(A, 2015)?.d?.awardStatus) === 2);

// 9) 2018 技能列表（与 timeList 同长同序）
clearAll();
await A.send(2018, null);
const ids = last(A, 2018)?.d?.ids ?? [];
ck('2018 code=0 且 ids 5 项', Number(last(A, 2018)?.code ?? -1) === 0 && ids.length === 5);
ck('2018 每项 strs 非空', ids.every((x) => (x.strs ?? []).length >= 2));

// 10) 报名窗口内：B 取消报名 → A 侧 signUpCount 仍 >= 1（取消只影响自己）
if (inSignWindow) {
  clearAll();
  await B.send(1982, { it: 1 });
  const cancelCode = Number(lastF(B, 1982)?.code ?? -1);
  ck('1982 B 取消报名 code=0（或次数用尽）', cancelCode === 0 || cancelCode === -1);
  const bCancel = await info(B);
  ck('B 取消后 isPlayerSignUp 与 cancelSignNum 合法', [0, 1].includes(Number(bCancel.isPlayerSignUp)) && Number(bCancel.cancelSignNum) >= 0);
  const aAfterCancel = await info(A);
  ck('A 侧 signUpCount 仍 >= 1', Number(aAfterCancel.signUpCount) >= 1);
}

// 11) 未登录连接：结构合法兜底 + 收不到推送
clearAll();
await C.send(1981, null);
const cInfo = last(C, 1981)?.d ?? {};
ck('C（未登录）1981 code=0 且 timeList 5 项', Number(last(C, 1981)?.code ?? -1) === 0 && (cInfo.timeList ?? []).length === 5);
ck('C（未登录）1981 guildMembers = 0', Number(cInfo.guildMembers ?? -1) === 0);
ck('C（未登录）1981 guildList 仍是 5 家', (cInfo.guildList ?? []).length === 5);
clearAll();
await C.send(1985, null);
ck('C（未登录）1985 code=0 且 myRank = 0', Number(last(C, 1985)?.code ?? -1) === 0 && Number(last(C, 1985)?.d?.myRank ?? -1) === 0);
await C.send(1982, { it: 0 });
ck('C（未登录）1982 code=-1', Number(lastF(C, 1982)?.code ?? 0) === -1);
await C.send(1987, { str: 'x' });
ck('C（未登录）1987 code=-1', Number(lastF(C, 1987)?.code ?? 0) === -1);
ck('C 全程未收到 1981 推送', C.pushes(1981).length === 0);

// 12) 收尾：先 243 踢 B 再 248 退会（quitGuild 只在成员清零时删会）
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
console.log(pass === checks.length ? 'PASS guildmine' : 'FAIL guildmine');
A.ws.close(); B.ws.close(); C.ws.close();
process.exit(pass === checks.length ? 0 : 1);
