// tools/check-battlefront.mjs - 第 102 轮：前线战场（魔墟战场 Battlefront 1141–1193）
//   node tools/check-battlefront.mjs --unit      纯逻辑单测 server/src/battlefront.ts（不起服务）
//   PORT=9100 WORLD_FILE=... node tools/check-battlefront.mjs
// 断言依据（client-hot 抠出来的消费者）：
//   BattlefrontMainView   -> 1146；currJunXian 必须是 junXianCfgData 行 id（拿它查 lianmengName/buluoName）
//   BattlefrontTaskDlg    -> 1141（robotTask 按 id 覆盖配置表行，status 2 才能领）；领 1143{str:id}；S2C_1142 改 status=3
//   BattlefrontSignDlg    -> 1148（players[0] 是自己，skillPrograms 同长同序）；1147 设置出战伙伴，收 S2C_1147 关窗
//   BattlefrontMatchDlg   -> 由 S2C_1150 弹出；准备 1151{mapId,roomId,type}；S2C_1151 的 strs 是已准备 id
//   BattlefrontRiZhiDlg   -> 1152：logInfoList 不能空（空 repeated 不落键，客户端读 length 会崩）
//   BattlefrontRankDlg    -> 1153：rankPlayerInfo 至少 3 条，plane 可 replace(/[^0-9]/g)
//   BattlefrontMilitaryRankDlg -> 1191（endTime 毫秒时间戳）；1192 升变；1193{str:playerId} 看玩家
import WebSocket from 'ws';
import protobuf from 'protobufjs';
import { readFileSync } from 'node:fs';

const UNIT = process.argv.includes('--unit');
const checks = [];
const ck = (name, cond) => checks.push([name, !!cond]);
const mk = (id, lv = 80, gold = 0, items = []) => ({
  id, accountId: id, name: id, lv, race: 1, vocation: 1, sex: 1, exp: 0,
  mapId: 'm1001', mapX: 0, mapY: 0, money: 0, gold, createdAt: 0,
  items: items.map((pair, i) => ({ uuid: pair[0] + '-' + i, tempId: pair[0], count: pair[1], bag: 0, slot: i })),
  tasks: [], acceptable: [], doneTasks: [], skills: [],
});

if (UNIT) {
  const M = await import('../server/src/modules/shared/activity/battlefront.ts');
  const R = await import('../server/src/modules/shared/room/rooms.ts');
  // batch62：伙伴池 = 同一账号其他真实角色；单测注入 3 个角色夹具。
  const alt = (id) => mk(id);
  R.setPartnerPoolProvider(() => [alt('alt-1'), alt('alt-2'), alt('alt-3')]);

  // 1) 配置表
  const info = M.bfInfo();
  ck('moxiZhanChangInfoData.mapId = fmxzc10001', info.mapId === 'fmxzc10001');
  ck('openWeek = [3,5]', info.openWeek.join(',') === '3,5');
  ck('duration = 600', info.duration === 600);
  ck('winningValue = 2000', info.winningValue === 2000);
  ck('peopleNumber = 20', info.peopleNumber === 20);
  ck('partnerNumber = 2', info.partnerNumber === 2);
  ck('honorLimit = 2500', M.bfConstInt('honorLimit') === 2500);
  ck('logNumber = 20', M.bfConstInt('logNumber') === 20);
  ck('zhanchangReadyTime = 5000', M.bfConstInt('zhanchangReadyTime') === 5000);
  ck('openTimeDes 含「开启」', M.bfConst('openTimeDes').includes('开启'));
  ck('bfConstInt 缺键回退', M.bfConstInt('no-such-key', 9) === 9);
  ck('basicHonors 3 档', M.bfConstNums('basicHonors').length === 3);
  ck('basicPoints 3 档', M.bfConstNums('basicPoints').length === 3);

  const tasks = M.bfTasks();
  ck('moxiZhanChangTaskData 3 条', tasks.length === 3);
  ck('任务 id = MX00001..MX00003', tasks.map((t) => t.id).join(',') === 'MX00001,MX00002,MX00003');
  ck('任务1 F_CompleteBattle pars 3', tasks[0].condition === 'F_CompleteBattle' && tasks[0].pars[0] === 3);
  ck('任务2 F_KillPlayer pars 1', tasks[1].condition === 'F_KillPlayer' && tasks[1].pars[0] === 1);
  ck('任务3 F_CompleteBattleAndWin pars 1', tasks[2].condition === 'F_CompleteBattleAndWin' && tasks[2].pars[0] === 1);
  ck('任务均有奖励', tasks.every((t) => t.awards.length > 0));

  // 2) 军衔（range 是按荣誉从高到低的百分位）
  const jx = M.bfJunXianRows();
  ck('junXianCfgData 14 段', jx.length === 14);
  ck('顶端 junxian_ts order 1', jx.find((r) => r.id === 'junxian_ts')?.order === 1);
  ck('底端 junxian_lb order 14', jx.find((r) => r.id === 'junxian_lb')?.order === 14);
  ck('荣誉满 -> junxian_ts', M.bfJunXianOf(2500) === 'junxian_ts');
  ck('荣誉 0 -> junxian_lb', M.bfJunXianOf(0) === 'junxian_lb');
  ck('荣誉 1250（百分位 50）-> junxian_xs', M.bfJunXianOf(1250) === 'junxian_xs');
  ck('荣誉 2495（百分位 0.2）-> junxian_ys', M.bfJunXianOf(2495) === 'junxian_ys');
  ck('荣誉 2400（百分位 4）-> junxian_qsdz', M.bfJunXianOf(2400) === 'junxian_qsdz');
  ck('bfJunXianRows 返回副本', M.bfJunXianRows() !== jx);

  // 3) 阶段机
  const ph0 = M.bfPhase();
  ck('bfPhase 返回 {phase,left}', typeof ph0.phase === 'number' && typeof ph0.left === 'number');
  ck('bfPhase phase 只 0/1', ph0.phase === 0 || ph0.phase === 1);
  ck('bfPhase left >= 0', ph0.left >= 0);
  M.bfSetPhaseOverride(2);
  ck('bfSetPhaseOverride(2) 生效', M.bfPhase().phase === 2);
  M.bfSetPhaseOverride(0);
  const savedForce = process.env.BF_FORCE_OPEN;
  process.env.BF_FORCE_OPEN = '1';
  ck('BF_FORCE_OPEN=1 -> 报名期', M.bfPhase().phase === 1);
  if (savedForce === undefined) delete process.env.BF_FORCE_OPEN;
  else process.env.BF_FORCE_OPEN = savedForce;

  // 4) 存档 / 任务
  const pa = mk('ua');
  const s0 = M.bfStateOf(pa);
  ck('新存档 honor=0', s0.honor === 0 && s0.score === 0);
  ck('新存档 battles/wins/kills=0', s0.battles === 0 && s0.wins === 0 && s0.kills === 0);
  ck('新存档 team 空', s0.team.length === 0);
  const tp0 = M.bfTaskPayload(pa);
  ck('1141 三条任务', tp0.robotTask.length === 3);
  ck('1141 初始 status 全 1', tp0.robotTask.every((t) => t.status === 1));
  ck('1141 每项带 list[0].it2 进度', tp0.robotTask.every((t) => t.list?.[0]?.it2 === 0));
  ck('未达标领奖失败', M.bfClaimTask(pa, 'MX00002').ok === false);
  ck('未知任务领奖失败', M.bfClaimTask(pa, 'nope').ok === false);
  s0.kills = 1;
  ck('击杀 1 -> MX00002 status 2', M.bfTaskPayload(pa).robotTask[1].status === 2);
  const cl = M.bfClaimTask(pa, 'MX00002');
  ck('达标领奖成功', cl.ok === true && (cl.awards ?? []).length > 0);
  ck('领奖后 status 3', M.bfTaskPayload(pa).robotTask[1].status === 3);
  ck('重复领奖失败', M.bfClaimTask(pa, 'MX00002').ok === false);
  ck('进度封顶（kills 1 / need 1 -> it2=1）', M.bfTaskPayload(pa).robotTask[1].list[0].it2 === 1);
  s0.battles = 5;
  s0.wins = 1;
  ck('参战 5 场 -> 任务1 达标', M.bfTaskPayload(pa).robotTask[0].status === 2);
  ck('胜利 1 场 -> 任务3 达标', M.bfTaskPayload(pa).robotTask[2].status === 2);

  // 5) 大厅载荷
  const ip = M.bfInfoPayload(pa);
  ck('1146 currJunXian = junxian_lb（honor 0）', ip.currJunXian === 'junxian_lb');
  ck('1146 match=0（未报名）', ip.match === 0);
  ck('1146 字段齐全', ['honorValue', 'weekHonor', 'score', 'lastWeekHonor'].every((k) => typeof ip[k] === 'number'));
  const sp = M.bfStatePayload();
  ck('1145 leftTime 是秒数字符串', /^\d+$/.test(sp.leftTime));
  ck('1162 荣誉提示正文落 intValue', typeof M.bfHonorPayload(240).intValue === 'number');
  const kf = M.bfKillFlagPayload('u1', 1);
  ck('1160 strValue=playerId intValue=open', kf.strValue === 'u1' && kf.intValue === 1);
  const nt = M.bfNoticePayload(2, 'n1', 1);
  ck('1144 公告三字段', nt.type === 2 && nt.tempId === 'n1' && nt.team === 1);

  // 6) 出战伙伴
  const pp = M.bfPartnersPayload(pa);
  ck('1148 players 首位是自己', String(pp.players[0].playerMsg.id) === 'ua');
  ck('1148 players = 自己 + 3 佣兵', pp.players.length === 4);
  ck('1148 skillPrograms 与 players 同长', pp.skillPrograms.length === pp.players.length);
  const partnerId = String(pp.players[1].playerMsg.id);
  const st2 = M.bfSetTeam(pa, [{ intValue: 0, intValue2: -1, strValue: partnerId }]);
  ck('1147 设置出战伙伴成功', st2.ok === true);
  ck('1147 队伍 1 人', M.bfTeamPayload(pa).partnerIds.length === 1);
  ck('1147 队伍 id 正确', M.bfTeamPayload(pa).partnerIds[0].strValue === partnerId);
  M.bfSetTeam(pa, [{ strValue: partnerId }, { strValue: partnerId }]);
  ck('1147 去重后仍 1 人', M.bfTeamPayload(pa).partnerIds.length === 1);
  M.bfSetTeam(pa, [{ strValue: 'nope-id' }]);
  ck('1147 未知 id 被忽略', M.bfTeamPayload(pa).partnerIds.length === 0);
  M.bfSetTeam(pa, [{ strValue: partnerId }, { strValue: String(pp.players[2].playerMsg.id) }, { strValue: String(pp.players[3].playerMsg.id) }]);
  ck('1147 上限 = partnerNumber(2)', M.bfTeamPayload(pa).partnerIds.length === 2);

  // 7) 排行榜
  const rk = M.bfRankPayload(pa);
  ck('1153 榜 >= 3 条', rk.rankPlayerInfo.length >= 3);
  ck('1153 plane 是数字串', /^\d+$/.test(rk.plane));
  ck('1153 myRank >= 1', rk.myRank >= 1);
  ck('1153 myScore 是数字', typeof rk.myScore === 'number');
  ck('1153 myRankPercent 是百分数串', Number(rk.myRankPercent) > 0 && Number(rk.myRankPercent) <= 100);
  ck('1153 每条都有 playerInfo/playerOtherInfo', rk.rankPlayerInfo.every((r) => (r.playerInfo ?? []).length === 1 && (r.playerOtherInfo ?? []).length === 1));
  ck('1153 rank 连续递增', rk.rankPlayerInfo.every((r, i) => r.rank === i + 1));
  ck('1153 分数降序', rk.rankPlayerInfo.every((r, i, a) => i === 0 || a[i - 1].hurt >= r.hurt));

  // 8) 战报
  const pb2 = mk('ub2');
  const lg0 = M.bfLogPayload(pb2);
  ck('1152 未参战也发 1 条占位', lg0.logInfoList.length === 1);
  const sa0 = lg0.logInfoList[0];
  ck('1152 占位 SA 字段齐全', ['type', 'points', 'honor', 'pvpStartTime', 'initialPoints', 'initialHonor'].every((k) => sa0[k] !== undefined));
  ck('1152 占位 SA 有 battlefieldData', (sa0.battlefieldData?.battlefieldInfoList ?? []).length >= 1);
  ck('1152 pvpStartTime 是毫秒串', /^\d+$/.test(sa0.pvpStartTime));
  const s3 = M.bfStateOf(pb2);
  s3.battles = 3;
  s3.honor = 600;
  const lg3 = M.bfLogPayload(pb2);
  ck('1152 参战 3 场 -> 3 条', lg3.logInfoList.length === 3);
  ck('1152 每条 pvpStartTime 非 0', lg3.logInfoList.every((x) => Number(x.pvpStartTime) > 0));
  ck('1152 每条 teamData 非空', lg3.logInfoList.every((x) => (x.battlefieldData?.battlefieldInfoList ?? []).every((t) => (t.teamData ?? []).length >= 1)));

  // 9) 军衔载荷
  const jp = M.bfJunXianPayload(pa);
  ck('1191 currJunXian 是行 id', M.bfJunXianRows().some((r) => r.id === jp.currJunXian));
  ck('1191 endTime 是毫秒时间戳', jp.endTime > Date.now());
  ck('1191 playerInfo 有 playerMsg', !!jp.playerInfo?.playerMsg);
  ck('1191 buluoOrLianmeng 是数字', typeof jp.buluoOrLianmeng === 'number');
  const jr = M.bfJunXianRewardPayload(pa);
  ck('1192 strValue 是军衔行 id', M.bfJunXianRows().some((r) => r.id === jr.strValue));
  ck('1192 intValue 在 0..2', jr.intValue >= 0 && jr.intValue <= 2);

  // 10) 结算
  const ps = mk('us');
  const win = M.bfSettleOne(ps, true);
  ck('胜方 honor = basicHonors[1]', win.honor === M.bfConstNums('basicHonors')[1]);
  ck('胜方 points = basicPoints[1]', win.points === M.bfConstNums('basicPoints')[1]);
  ck('胜方 kills=1', win.kills === 1);
  const ss = M.bfStateOf(ps);
  ck('结算后 battles=1 wins=1 kills=1', ss.battles === 1 && ss.wins === 1 && ss.kills === 1);
  ck('结算后 honor 累加', ss.honor === win.honor);
  ck('结算后 weekHonor 累加', ss.weekHonor === win.honor);
  const lose = M.bfSettleOne(ps, false);
  ck('负方 honor = basicHonors[2]', lose.honor === M.bfConstNums('basicHonors')[2]);
  ck('负方 kills=0', lose.kills === 0);
  ck('负方 wins 不变', M.bfStateOf(ps).wins === 1);
  ck('负方 score 不低于 0', M.bfStateOf(ps).score >= 0);

  // 11) 匹配（跨连接共享）
  M.bfResetMatch();
  ck('bfResetMatch 清空报名', M.bfSignedIds().length === 0);
  const q1 = mk('q1'), q2 = mk('q2');
  ck('单人报名不开房', M.bfSign(q1).started === false);
  ck('报名后 signed=1', M.bfSignedIds().length === 1);
  ck('重复报名幂等', M.bfSign(q1).ok === true && M.bfSignedIds().length === 1);
  ck('1146 match=1（已报名）', M.bfInfoPayload(q1).match === 1);
  ck('第二人报名即开房', M.bfSign(q2).started === true);
  const mp = M.bfMatchPayload(q1);
  ck('1150 roomId 非空', typeof mp.roomId === 'string' && mp.roomId.length > 0);
  ck('1150 closeTime 是未来时间戳', mp.closeTime > Date.now());
  ck('1150 红蓝各 3 人', mp.redlist.length === 3 && mp.bluelist.length === 3);
  ck('1150 readyPlayers 初始空', mp.readyPlayers.length === 0);
  const rd1 = M.bfReady(q1, mp.roomId);
  ck('1151 单人准备 ok', rd1.ok === true && rd1.allReady === false);
  ck('1151 ready 含自己', rd1.ready.includes('q1'));
  ck('1151 房间号不符 -> 失败', M.bfReady(q2, 'wrong-room').ok === false);
  const rd2 = M.bfReady(q2, mp.roomId);
  ck('1151 全员准备', rd2.allReady === true);
  ck('全员准备后 startedAt > 0', M.bfStartedAt() > 0);
  M.bfCloseMatch();
  ck('bfCloseMatch 清空匹配', M.bfSignedIds().length === 0 && M.bfMatchPayload(q1).roomId === '');
  M.bfResetMatch();
  M.bfSign(q1);
  M.bfSign(q2);
  const cn = M.bfCancel(q2);
  ck('1154 取消报名成功', cn.ok === true && cn.cancelled === true);
  ck('1154 取消后 signed=1', M.bfSignedIds().length === 1);
  ck('1154 人数不足 -> 房间解散', M.bfMatchPayload(q1).roomId === '');
  M.bfResetMatch();

  const bad = checks.filter((c) => !c[1]);
  for (const [n, ok] of checks) if (!ok) console.log('  x ' + n);
  console.log('unit ' + (checks.length - bad.length) + '/' + checks.length);
  if (bad.length) { console.log('FAIL battlefront-unit'); process.exit(1); }
  console.log('PASS battlefront-unit');
  process.exit(0);
}

// ---- 端到端：A=test1、B=test2、C=未登录 ----
const DIR = 'proto/hot/';
const PORT = Number(process.env.PORT ?? 9100);
const HOST = process.env.HOST ?? '127.0.0.1';
const WORLD = process.env.WORLD_FILE ?? 'server/data/world.json';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const root = protobuf.loadSync(DIR + 'gamepb.proto');
const msgmap = JSON.parse(readFileSync(DIR + 'msgmap.json', 'utf8'));
const worldFile = JSON.parse(readFileSync(WORLD, 'utf8'));
const p1 = worldFile.players.find((x) => x.accountId === 'test1');
const p2 = worldFile.players.find((x) => x.accountId === 'test2');
if (!p1 || !p2) { console.log('FAIL battlefront (missing test1/test2 in ' + WORLD + ')'); process.exit(1); }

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
  let seq = 900; let netError = false;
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
  const send = async (id, o) => { ws.send(frame(id, seq++, enc(id, o))); await sleep(300); };
  const waitF = async (mid, ms = 1500) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { const h = hits(mid); if (h.length) return h[h.length - 1]; await sleep(40); } return null; };
  const sendWait = async (id, o) => { await send(id, o); await waitF(id, 1500); };
  const clear = () => { got.length = 0; };
  const hits = (mid) => got.filter((x) => x.id === mid);
  const resps = (mid) => hits(mid).filter((x) => x.d !== null);
  const last = (mid) => { const h = resps(mid); return h.length ? h[h.length - 1].d : null; };
  const lastF = (mid) => { const h = hits(mid); return h.length ? h[h.length - 1] : null; };
  const pushes = (mid) => hits(mid).filter((x) => x.uuid === 0);
  const pushD = (mid) => { const h = pushes(mid).filter((x) => x.d !== null); return h.length ? h[h.length - 1].d : null; };
  return { tag, ws, send, sendWait, waitF, clear, hits, resps, last, lastF, pushes, pushD, got, opened, netError: () => netError };
}
const login = async (c, accId, roleId) => { await c.send(1, { accId }); await c.send(3, { str: roleId }); };

const A = client('A'), B = client('B'), C = client('C');
await Promise.all([A.opened, B.opened, C.opened]);
if (A.netError()) { console.log('FAIL battlefront (cannot connect ' + HOST + ':' + PORT + ')'); process.exit(1); }
await login(A, 'test1', p1.id);
await login(B, 'test2', p2.id);

// 0) 幂等前置：先把两人的报名都取消掉（上一轮残留的匹配会干扰 1150 的触发）
A.clear(); await A.sendWait(1154, null);
B.clear(); await B.sendWait(1154, null);

// 1) 1146 大厅信息
A.clear();
await A.sendWait(1146, null);
const info = A.last(1146);
ck('1146 有回包', !!info);
ck('1146 currJunXian 是军衔行 id', typeof info?.currJunXian === 'string' && info.currJunXian.startsWith('junxian_'));
ck('1146 honorValue 是数字', typeof info?.honorValue === 'number');
ck('1146 match 是 0/1', info?.match === 0 || info?.match === 1);
ck('1146 四个数值字段齐全', ['weekHonor', 'score', 'lastWeekHonor'].every((k) => typeof info?.[k] === 'number'));

// 2) 1141 任务列表
A.clear();
await A.sendWait(1141, null);
const tasks = A.last(1141);
ck('1141 有回包', !!tasks);
ck('1141 三条任务', (tasks?.robotTask ?? []).length === 3);
ck('1141 任务 id 是 MX00001..3', (tasks?.robotTask ?? []).map((t) => t.id).join(',') === 'MX00001,MX00002,MX00003');
ck('1141 status 只 1/2/3', (tasks?.robotTask ?? []).every((t) => [1, 2, 3].includes(t.status)));
ck('1141 每项带 list[0].it2 进度', (tasks?.robotTask ?? []).every((t) => typeof t.list?.[0]?.it2 === 'number'));
const unclaimed = (tasks?.robotTask ?? []).find((t) => t.status === 1);
const claimable = (tasks?.robotTask ?? []).find((t) => t.status === 2);

// 3) 1143 领任务奖励（未达标必须 -1）
// 幂等：验收会在同一个 world 上反复跑，任务可能已全部领取（没有 status=1 的样本）。
// 此时绝不能用可领的当样本（会真把它领走，后续断言连锁假红），而是拿一条已领取的验「重复领取失败」。
if (unclaimed) {
  A.clear();
  await A.sendWait(1143, { str: unclaimed.id });
  ck('1143 未达标 -> code=-1', A.lastF(1143)?.code === -1);
  ck('1143 失败也回显任务 id', (A.last(1143)?.str ?? '') === unclaimed.id);
} else if (!claimable) {
  const done = (tasks?.robotTask ?? [])[0];
  A.clear();
  await A.sendWait(1143, { str: done ? done.id : 'MX00001' });
  ck('1143 已领取再领 -> code=-1', A.lastF(1143)?.code === -1);
  ck('1143 失败也回显任务 id', (A.last(1143)?.str ?? '') === (done ? done.id : 'MX00001'));
} else {
  ck('1143 无未达标任务（幂等分支）', !unclaimed);
}
if (claimable) {
  A.clear();
  await A.sendWait(1143, { str: claimable.id });
  ck('1143 达标 -> code=0', A.lastF(1143)?.code === 0);
  ck('1143 成功后补推 1142', A.pushes(1142).length >= 1);
  ck('1142 status=3', A.pushD(1142)?.status === 3);
  A.clear();
  await A.sendWait(1143, { str: claimable.id });
  ck('1143 重复领取 -> code=-1', A.lastF(1143)?.code === -1);
} else {
  ck('1143 无可领取任务（首跑/幂等两分支均可）', !claimable);
}

// 4) 1148 / 1147 / 1149 出战伙伴
A.clear();
await A.sendWait(1148, null);
const partners = A.last(1148);
ck('1148 有候选', !!partners && (partners.players ?? []).length >= 2);
ck('1148 首位是自己', !!partners && String(partners.players[0].playerMsg.id) === p1.id);
ck('1148 skillPrograms 与 players 同长', !!partners && (partners.skillPrograms ?? []).length === (partners.players ?? []).length);
const pickId = String(partners?.players?.[1]?.playerMsg?.id ?? '');
ck('1148 第二位是佣兵', pickId.length > 0);
A.clear();
await A.sendWait(1147, { partnerIds: [{ intValue: 1, intValue2: -1, strValue: pickId }] });
ck('1147 code=0', A.lastF(1147)?.code === 0);
ck('1147 回推 1147 载荷', A.pushes(1147).length >= 1);
ck('1147 partnerIds 含所选伙伴', (A.pushD(1147)?.partnerIds ?? []).some((x) => String(x.strValue) === pickId));
// batch26j TC-024：1149 是死帧（486 客户端双零、官服双零），探针发送应无应答帧（队伍同步走 1147/1148）。
A.clear();
await A.send(1149, null);
ck('1149 死帧无业务回包（无 handler，通用兜底全零包不带队伍）', A.last(1149) === null || (A.last(1149)?.partnerIds ?? []).length === 0);

// 5) 1152 战报 / 1153 排行 / 1191 军衔 / 1192 升变 / 1193 看玩家
A.clear();
await A.sendWait(1152, null);
const log0 = A.last(1152);
ck('1152 logInfoList 至少 1 条', (log0?.logInfoList ?? []).length >= 1);
ck('1152 SA 有 pvpStartTime 与 battlefieldData', !!log0 && log0.logInfoList[0].pvpStartTime !== undefined && !!log0.logInfoList[0].battlefieldData);
A.clear();
await A.sendWait(1153, null);
const rk = A.last(1153);
ck('1153 榜 >= 3 条', (rk?.rankPlayerInfo ?? []).length >= 3);
ck('1153 myRank >= 1', (rk?.myRank ?? 0) >= 1);
ck('1153 plane 是数字串', /^\d+$/.test(String(rk?.plane ?? '')));
ck('1153 myRankPercent 可解析', Number(rk?.myRankPercent ?? 0) > 0);
A.clear();
await A.sendWait(1191, null);
const jx = A.last(1191);
ck('1191 currJunXian 是军衔行 id', typeof jx?.currJunXian === 'string' && jx.currJunXian.startsWith('junxian_'));
ck('1191 endTime 是未来毫秒时间戳', (jx?.endTime ?? 0) > Date.now());
ck('1191 playerInfo 带 playerMsg', !!jx?.playerInfo?.playerMsg);
A.clear();
await A.sendWait(1192, null);
const up = A.last(1192);
ck('1192 strValue 是军衔行 id', typeof up?.strValue === 'string' && up.strValue.startsWith('junxian_'));
ck('1192 intValue 在 0..2', (up?.intValue ?? -1) >= 0 && (up?.intValue ?? 9) <= 2);
A.clear();
await A.sendWait(1193, { str: p1.id });
const acc = A.last(1193);
ck('1193 playerInfo 1 条', (acc?.playerInfo ?? []).length === 1);
ck('1193 回的玩家是自己', String(acc?.playerInfo?.[0]?.playerMsg?.id ?? '') === p1.id);
ck('1193 id 字段回显', String(acc?.id ?? '') === p1.id);

// 6) 1161 报名 -> 两人报名即开房 -> 1150 匹配成功（跨连接）
const honor0 = Number(info?.honorValue ?? 0);
A.clear(); B.clear();
await A.sendWait(1161, { mapId: 'fmxzc10001' });
ck('1161 A 报名 code=0', A.lastF(1161)?.code === 0);
ck('1161 后推 1146', A.pushes(1146).length >= 1);
ck('1161 后 A 的 match=1', A.pushD(1146)?.match === 1);
await B.sendWait(1161, { mapId: 'fmxzc10001' });
let matchA = A.pushD(1150), matchB = B.pushD(1150);
if (!matchA || !matchB) {
  // 全量验收里前面的探针可能让同一给玩家的匹配帧排到队列后面：再等一小会儿重取一次
  await sleep(800);
  matchA = A.pushD(1150);
  matchB = B.pushD(1150);
}
ck('1150 A 收到匹配成功', !!matchA);
ck('1150 B 收到匹配成功', !!matchB);
ck('1150 两端同一房间号', !!(matchA && matchB) && matchA.roomId === matchB.roomId && matchA.roomId.length > 0);
ck('1150 红蓝各 3 人', (matchA?.redlist ?? []).length === 3 && (matchA?.bluelist ?? []).length === 3);
ck('1150 closeTime 是未来时间戳', (matchA?.closeTime ?? 0) > Date.now());
const room = matchA?.roomId ?? '';

// 7) 1151 准备（B 先准备，A 后准备 -> 全员准备即结算）
B.clear();
await B.sendWait(1151, { mapId: 'fmxzc10001', roomId: room, type: 0 });
ck('1151 B 准备 code=0', B.lastF(1151)?.code === 0);
ck('1151 回 strs 含 B', (B.last(1151)?.strs ?? []).includes(p2.id));
ck('1151 单人准备未结算', B.pushes(1152).length === 0);
A.clear(); B.clear();
await A.sendWait(1151, { mapId: 'fmxzc10001', roomId: room, type: 0 });
ck('1151 A 准备 code=0', A.lastF(1151)?.code === 0);
ck('1151 全员准备 -> A 收到 1152 战报', A.pushes(1152).length >= 1);
ck('1151 全员准备 -> B 收到 1152 战报', B.pushes(1152).length >= 1);
ck('结算后 A 收到 1162 荣誉提示', (A.pushD(1162)?.intValue ?? 0) > 0);
ck('结算后 B 收到 1162 荣誉提示', (B.pushD(1162)?.intValue ?? 0) > 0);
ck('结算后推 1160 击杀最多旗标', (A.pushD(1160)?.strValue ?? '').length > 0 && A.pushD(1160)?.intValue === 1);
ck('结算后推 1145 阶段', typeof A.pushD(1145)?.phase === 'number');
ck('战报新增 1 条', (A.pushD(1152)?.logInfoList ?? []).length >= 1);

// 8) 结算后状态推进（荣誉增长 / 任务可领）
A.clear();
await A.sendWait(1146, null);
const info2 = A.last(1146);
ck('结算后 honorValue 增长', Number(info2?.honorValue ?? 0) > honor0);
ck('结算后 match 归 0', info2?.match === 0);
A.clear();
await A.sendWait(1141, null);
const tasks2 = A.last(1141);
ck('结算后有任务变成可领取/已领取', (tasks2?.robotTask ?? []).some((t) => t.status >= 2));
const claim2 = (tasks2?.robotTask ?? []).find((t) => t.status === 2);
if (claim2) {
  A.clear();
  await A.sendWait(1143, { str: claim2.id });
  ck('结算后可领任务领取成功', A.lastF(1143)?.code === 0);
} else {
  ck('结算后无待领取任务（幂等分支）', (tasks2?.robotTask ?? []).every((t) => t.status !== 2));
}

// 9) 1154 取消报名（再开一次房后取消）
A.clear(); B.clear();
await A.sendWait(1161, { mapId: 'fmxzc10001' });
await B.sendWait(1161, { mapId: 'fmxzc10001' });
ck('二次报名又开房', B.pushD(1150)?.roomId !== undefined);
B.clear();
await B.sendWait(1154, null);
ck('1154 取消 code=0', B.lastF(1154)?.code === 0);
ck('1154 回包 code=0 且推 1146', B.pushes(1146).length >= 1);
ck('1154 后推 1146 match=0', B.pushD(1146)?.match === 0);
A.clear();
await A.sendWait(1154, null);
ck('A 也取消报名', A.lastF(1154)?.code === 0);

// 10) C 未登录：结构合法、不崩、无推送
C.clear();
await C.sendWait(1146, null);
ck('C 未登录 1146 结构合法', (C.last(1146)?.currJunXian ?? '').startsWith('junxian_'));
await C.sendWait(1141, null);
ck('C 未登录 1141 回空列表', (C.last(1141)?.robotTask ?? []).length === 0);
await C.sendWait(1151, { roomId: 'x', type: 0 });
ck('C 未登录 1151 -> code=-1', C.lastF(1151)?.code === -1);
await C.sendWait(1161, { mapId: 'fmxzc10001' });
ck('C 未登录 1161 -> code=-1', C.lastF(1161)?.code === -1);
await C.sendWait(1193, { str: 'nobody' });
ck('C 未登录 1193 不崩', (C.last(1193)?.playerInfo ?? []).length === 0);
ck('C 未收到 1150 推送', C.pushes(1150).length === 0);

const bad = checks.filter((c) => !c[1]);
for (const [n, ok] of checks) if (!ok) console.log('  x ' + n);
console.log('e2e ' + (checks.length - bad.length) + '/' + checks.length);
A.ws.close(); B.ws.close(); C.ws.close();
if (bad.length) { console.log('FAIL battlefront'); process.exit(1); }
console.log('PASS battlefront');
process.exit(0);
