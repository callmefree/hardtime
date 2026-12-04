// tools/check-arenacross.mjs — 第 127 轮 跨服三人竞技场 961/964/965/966/968/969/972 + 970 验证（只读、可复跑）
// 用法：
//   node --experimental-strip-types tools/check-arenacross.mjs --unit
//   TABLE=hot PORT=9106 WORLD_FILE=/workspace/.tmp/r127/world.json node tools/check-arenacross.mjs
import WebSocket from 'ws';
import protobuf from 'protobufjs';
import { readFileSync } from 'node:fs';

const UNIT = process.argv.includes('--unit');
const TABLE = process.env.TABLE === 'old' ? 'old' : 'hot';
const DIR = TABLE === 'hot' ? 'proto/hot/' : 'proto/';
const PORT = Number(process.env.PORT ?? 9106);
const HOST = process.env.HOST ?? '127.0.0.1';
const WORLD = process.env.WORLD_FILE ?? 'server/data/world.json';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const peer = (id, lv, vocation) => ({
  connId: id.length, player: { id, name: '玩家' + id, lv, vocation }, send() {}, push() {}, log() {},
});

if (UNIT) {
  const m = await import('../server/src/modules/arena/arenacross.ts');
  const su = await import('../server/src/modules/arena/arenasignup.ts');
  const checks = [];
  const ck = (n, c) => checks.push([n, !!c]);

  ck('arenaConstData tiaoZhanMax=5', m.acConst('tiaoZhanMax') === '5');
  ck('arenaConstData TzrefreshTime=120', m.acConst('TzrefreshTime') === '120');
  const ms = m.acMilestones();
  ck('里程碑表 >=4 档', ms.length >= 4);
  ck('首档 5 胜', ms[0].count === 5 && ms[0].rewards.indexOf('11001') >= 0);
  ck('未报名 -> 0/0', (() => { const s = m.acSignState('nobody'); return s.isBaoMing === 0 && s.baomingCount === 0; })());

  const team = m.acTeamOf('p1', { id: 'p1', name: '甲', lv: 51, vocation: 1 });
  ck('小队恰 3 人', team.length === 3);
  ck('首位是玩家自己', team[0].id === 'p1' && team[0].fight > 0);
  ck('补齐项来自佣兵表', ['rb-tf-1', 'rb-tf-2', 'rb-tf-3'].indexOf(String(team[1].id)) >= 0);
  ck('未报名也有 3 人（机器人兜底）', m.acTeamOf('nobody2', null).length === 3);

  const peers = [peer('p1', 51, 1), peer('p2', 40, 2), peer('p3', 30, 3)];
  const rows = m.acRankRows(peers);
  ck('榜单 >=3 行', rows.length >= 3);
  ck('rank 从 1 连续', rows[0].rank === 1 && rows[1].rank === 2 && rows[2].rank === 3);
  ck('按分数降序', rows[0].score >= rows[1].score && rows[1].score >= rows[2].score);
  ck('真人优先于机器人', rows.filter((r) => r.isRobot === 1).every((r) => r.rank > 3 || rows.filter((x) => x.isRobot === 0).length >= 3));

  const body = m.acRankPayload(peers[0], peers);
  ck('961 载荷 >=3 行', body.crossArenaRankPlayer.length >= 3);
  ck('每行恰 3 人', body.crossArenaRankPlayer.every((r) => r.arenaPlayerInfo.length === 3));
  ck('行字段齐全', body.crossArenaRankPlayer.every((r) => typeof r.accountId === 'string' && r.accountId.length > 0 && typeof r.serverId === 'string' && typeof r.ascriptSerId === 'string' && r.group === 0));
  ck('myRank/myScore 命中自己', body.myRank === 1 && body.myScore > 0);
  ck('zhanliSum > 0 且 teamId=1', body.zhanliSum > 0 && body.teamId === 1);
  ck('logId 为空串（榜单不带回放）', body.logId === '');

  su.asReset();
  ck('报名三人 -> isBaoMing=1/3', (() => {
    su.asSignUp('p1', 1, [{ id: 'rb-tf-1', program: 1 }, { id: 'rb-tf-2', program: 2 }, { id: 'rb-tf-3', program: 3 }]);
    const s = m.acSignState('p1');
    return s.isBaoMing === 1 && s.baomingCount === 3;
  })());
  const signedTeam = m.acTeamOf('p1', { id: 'p1', name: '甲', lv: 51, vocation: 1 });
  ck('报名后小队含所选佣兵（自己+2 名）', signedTeam.length === 3 && String(signedTeam[1].id) === 'rb-tf-1' && String(signedTeam[2].id) === 'rb-tf-2');
  ck('970 type=1 且 reward 档位齐全', (() => {
    const st = m.acStatusPayload('p1', true);
    return st.type === 1 && st.arenaReward.length === ms.length && st.arenaReward[0].count === 5 && st.isBaoMing === 1 && st.baomingCount === 3;
  })());
  ck('970 leftTime 可 Number 且有 canBuyCount', (() => {
    const st = m.acStatusPayload('p1', true);
    return Number(st.leftTime) > Date.now() - 1000 && st.canBuyCount >= 1 && st.tiaozhanCount >= 0;
  })());

  m.acReset();
  const tgt = { id: 'p2', name: '乙', lv: 40, vocation: 2 };
  const log = m.acSettle('p1', 51, team, tgt, m.acTeamOf('p2', tgt), 1);
  ck('结算 res 1/2 且分数变化 ±10/-5', (log.res === 1 || log.res === 2) && (log.scoreChange === 10 || log.scoreChange === -5));
  ck('结算双方积分变化互为镜像', log.scoreChange + log.scoreChangetarget === 5);
  ck('结算 logId 非空、timestamp 可 Number', log.id.length > 0 && Number(log.timestamp) > 0);
  ck('结算双方阵容各 3 人', log.playerInfo.length === 3 && log.playerInfotarget.length === 3);
  ck('按 logId 幂等取回', (m.acResultPayload('p1', log.id) || {}).id === log.id);
  ck('无 logId 时回最近一场', (m.acResultPayload('p1') || {}).id === log.id);

  const start = m.acBattleStartPayload(peers[0], 'p2', peers);
  const groups = start.body.crossArenaRankPlayer.map((r) => r.group);
  ck('965 恰两行 group 1/2', start.body.crossArenaRankPlayer.length === 2 && groups[0] === 1 && groups[1] === 2);
  ck('965 每行恰 3 人', start.body.crossArenaRankPlayer.every((r) => r.arenaPlayerInfo.length === 3));
  ck('965 logId 与结算一致', start.body.logId === start.log.id);
  ck('965 我方 accountId 是自己', String(start.body.crossArenaRankPlayer[0].accountId) === 'p1');

  const quick = m.acQuickChallenge(peers[0], peers);
  ck('快速挑战返回完整结算', quick.playerInfo.length === 3 && quick.playerInfotarget.length === 3 && Number(quick.timestamp) > 0);

  const lg = m.acLogPayload('p1');
  ck('966 有战报时按时间倒序', lg.singleLog.length >= 1 && lg.singleLog.every((r) => r.id && Number(r.timestamp) > 0));
  const emptyLog = m.acLogPayload('fresh-owner');
  ck('966 无战报仍给 >=1 行且阵容满 3', emptyLog.singleLog.length >= 1 && emptyLog.singleLog.every((r) => r.playerInfo.length === 3 && r.playerInfotarget.length === 3));

  ck('972 空 id 兜底非空', m.acReplayPayload('').str.length > 0);
  ck('972 原样回传 id', m.acReplayPayload('aclog-1').str === 'aclog-1');

  ck('领奖未达标被拒', m.acClaimReward('fresh-claim', 5).ok === false);
  ck('领奖非里程碑被拒', m.acClaimReward('fresh-claim', 7).ok === false);
  for (let i = 0; i < 5; i++) m.acSettle('claim5', 51, team, tgt, m.acTeamOf('p2', tgt), 1);
  const c1 = m.acClaimReward('claim5', 5);
  ck('达标后领奖成功并给奖励串', c1.ok === true && c1.rewards.length > 0);
  ck('重复领奖被拒', m.acClaimReward('claim5', 5).ok === false);
  ck('已领状态 rewardstate=2', (() => {
    const st = m.acStatusPayload('claim5', true);
    const row = st.arenaReward.find((r) => r.count === 5);
    return row && row.rewardstate === 2;
  })());

  const rs = m.acParseRewards('I0030010,3;10002,2000;bad;11001,100');
  ck('奖励串解析容错', rs.length === 3 && rs[1].id === '10002' && rs[1].count === 2000);
  m.acReset();

  const pass = checks.filter(([, v]) => v).length;
  for (const [n, v] of checks) console.log((v ? '  ok ' : 'FAIL ') + n);
  console.log('unit ' + pass + '/' + checks.length);
  console.log(pass === checks.length ? 'PASS arenacross-unit' : 'FAIL arenacross-unit');
  process.exit(pass === checks.length ? 0 : 1);
}

const root = protobuf.loadSync(DIR + 'gamepb.proto');
const msgmap = JSON.parse(readFileSync(DIR + 'msgmap.json', 'utf8'));
const world = JSON.parse(readFileSync(WORLD, 'utf8'));
const hero = world.players.find((p) => p.accountId === 'test1');
if (!hero) { console.log('FAIL arenacross (missing test1 in ' + WORLD + ')'); process.exit(1); }

const frame = (id, uuid, body) => {
  const b = Buffer.alloc(8 + body.length);
  b.writeInt16LE(body.length + 6, 0); b.writeInt16LE(3, 2); b.writeInt16LE(id, 4); b.writeInt16LE(uuid, 6);
  Buffer.from(body).copy(b, 8); return b;
};
const enc = (id, o) => { const n = msgmap.req[String(id)]; if (!n || o === null) return Buffer.alloc(0); const t = root.lookupType(n); return Buffer.from(t.encode(t.fromObject(o)).finish()); };
const dec = (id, buf) => { const n = msgmap.resp[String(id)]; if (!n) return null; const t = root.lookupType(n); return t.toObject(t.decode(buf), { longs: Number, defaults: false }); };
const WATCH = new Set([3, 961, 964, 965, 966, 968, 970, 972]);

function client() {
  const ws = new WebSocket('ws://' + HOST + ':' + PORT);
  let seq = 961; let netError = false;
  const got = [];
  let resolveOpen; const opened = new Promise((r) => { resolveOpen = r; });
  ws.on('open', () => resolveOpen());
  ws.on('error', () => { netError = true; resolveOpen(); });
  ws.on('message', (raw) => {
    const b = Buffer.from(raw);
    const id = b.readUInt16LE(6); const uuid = b.readUInt16LE(8);
    const code = b.length >= 14 ? b.readInt32LE(10) : 0;
    const body = b.length > 14 ? b.subarray(14) : Buffer.alloc(0);
    let obj = null;
    if (WATCH.has(id) && body.length) { try { obj = dec(id, body); } catch (e) { obj = { __decodeError: String(e) }; } }
    got.push({ id, uuid, code, obj, len: b.length });
  });
  return {
    ws, got,
    open: opened,
    get error() { return netError; },
    send(id, o) { const u = seq++; ws.send(frame(id, u, enc(id, o))); return u; },
    close() { try { ws.close(); } catch (e) {} },
  };
}

const waitF = async (c, id, uuid, ms) => {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    const f = c.got.find((x) => x.id === id && (uuid === undefined || x.uuid === uuid));
    if (f) return f;
    if (c.error) return null;
    await sleep(40);
  }
  return null;
};

const checks = [];
const ck = (n, c) => checks.push([n, !!c]);
const c = client();
await c.open;
if (c.error) { console.log('FAIL arenacross (connect ' + HOST + ':' + PORT + ')'); process.exit(1); }
c.send(1, { accId: 'test1' });
const auth = await waitF(c, 1, undefined, 8000);
ck('登录鉴权 S2C_1 code=0', auth && auth.code === 0);
c.send(3, { str: hero.id });
const login = await waitF(c, 3, undefined, 8000);
ck('进入角色 S2C_3 code=0', login && login.code === 0);
let b961 = await waitF(c, 961, undefined, 8000);
let b970 = await waitF(c, 970, undefined, 8000);
ck('登录补推 961', !!b961 && b961.code === 0);
ck('登录补推 970 且 isBaoMing != -1', !!b970 && b970.code === 0 && b970.obj && b970.obj.isBaoMing !== undefined && Number(b970.obj.isBaoMing) >= 0);
ck('登录 970 type=1', b970 && b970.obj && Number(b970.obj.type) === 1);

const u961 = c.send(961, null);
const r961 = await waitF(c, 961, u961, 6000);
ck('961 回包 code=0', r961 && r961.code === 0);
const rows961 = (r961 && r961.obj && r961.obj.crossArenaRankPlayer) || [];
ck('961 >=3 行', rows961.length >= 3);
ck('961 每行 3 人', rows961.length > 0 && rows961.every((r) => (r.arenaPlayerInfo || []).length === 3));
ck('961 行字段齐全', rows961.every((r) => typeof r.accountId === 'string' && r.accountId.length > 0 && typeof r.serverId === 'string' && r.serverId.length > 0 && typeof r.ascriptSerId === 'string'));
ck('961 myRank>=1 / myScore>0', r961 && r961.obj && Number(r961.obj.myRank) >= 1 && Number(r961.obj.myScore) > 0);
ck('961 zhanliSum>0', r961 && r961.obj && Number(r961.obj.zhanliSum) > 0);

const u964 = c.send(964, { it1: 0, it2: 0 });
const r964 = await waitF(c, 964, u964, 6000);
ck('964 回包 code=0', r964 && r964.code === 0);
ck('964 行数 >=3 且 3 人', r964 && (r964.obj.crossArenaRankPlayer || []).length >= 3 && r964.obj.crossArenaRankPlayer.every((r) => (r.arenaPlayerInfo || []).length === 3));

const u963 = c.send(963, { strValue: 'rb-tf-1', intValue: 1, strValue2: 'rb-tf-2', intValue2: 2, strValue3: 'rb-tf-3', intValue3: 3 });
const r963 = await waitF(c, 963, u963, 6000);
ck('963 跨服报名 code=0', r963 && r963.code === 0);

const u969 = c.send(969, { it: 5 });
const r969 = await waitF(c, 969, u969, 6000);
ck('969 未达标回 code != 0', r969 && r969.code !== 0);

const u965 = c.send(965, { strValue1: 'rb-1', strValue2: 's1', strValue3: 's1' });
const r965 = await waitF(c, 965, u965, 6000);
const rows965 = (r965 && r965.obj && r965.obj.crossArenaRankPlayer) || [];
ck('965 回包 code=0', r965 && r965.code === 0);
ck('965 恰两行', rows965.length === 2);
ck('965 group 1/2', rows965.length === 2 && Number(rows965[0].group) === 1 && Number(rows965[1].group) === 2);
ck('965 每行 3 人', rows965.length === 2 && rows965.every((r) => (r.arenaPlayerInfo || []).length === 3));
ck('965 logId 非空', r965 && r965.obj && String(r965.obj.logId || '').length > 0);

// 第 229 轮 P1-1：965 只发名单 + 967，不再主动推 968；结果由客户端播完后发 968{str:""} 取回
const push968 = await waitF(c, 968, undefined, 1200);
ck('965 不再主动推 968', !push968);

const u968 = c.send(968, { str: '' });
const r968 = await waitF(c, 968, u968, 6000);
ck('968{str:""} 回包 code=0', r968 && r968.code === 0);
const res968 = (r968 && r968.obj) || {};
ck('968 取回 965 那一场（pending 幂等）', String(res968.id || '') === String((r965.obj || {}).logId || ''));
ck('968 playerInfo/playerInfotarget 各 3 人', (res968.playerInfo || []).length === 3 && (res968.playerInfotarget || []).length === 3);
ck('968 res 1/2 且分数变化非零', (Number(res968.res) === 1 || Number(res968.res) === 2) && (Number(res968.scoreChange) !== 0));
ck('968 rank/ranktarget 可用', Number(res968.rank) >= 1 && Number(res968.ranktarget) >= 1);

const logId = String(res968.id || '');
const u968a = c.send(968, { str: logId });
const r968a = await waitF(c, 968, u968a, 6000);
ck('968 按 logId 幂等回放', r968a && r968a.code === 0 && String(r968a.obj.id) === logId);

const u968b = c.send(968, { str: '' });
const r968b = await waitF(c, 968, u968b, 6000);
ck('968 空 str 快速挑战', r968b && r968b.code === 0 && (r968b.obj.playerInfo || []).length === 3);

const u966 = c.send(966, null);
const r966 = await waitF(c, 966, u966, 6000);
const logs966 = (r966 && r966.obj && r966.obj.singleLog) || [];
ck('966 回包 code=0', r966 && r966.code === 0);
ck('966 有战报且每行 3v3', logs966.length >= 1 && logs966.every((r) => (r.playerInfo || []).length === 3 && (r.playerInfotarget || []).length === 3));
ck('966 行 id/time 可用', logs966.every((r) => String(r.id || '').length > 0 && Number(r.timestamp) > 0));

const u972 = c.send(972, { str: String((logs966[0] || {}).id || 'aclog-x') });
const r972 = await waitF(c, 972, u972, 6000);
ck('972 回包 code=0 且 str 非空', r972 && r972.code === 0 && String(r972.obj.str || '').length > 0);

const r970 = await waitF(c, 970, undefined, 6000);
ck('961/964 期间推过 970', !!r970 && r970.code === 0 && Number(r970.obj.type) === 1);

c.close();
const pass = checks.filter(([, v]) => v).length;
for (const [n, v] of checks) console.log((v ? '  ok ' : 'FAIL ') + n);
console.log('e2e ' + pass + '/' + checks.length);
console.log(pass === checks.length ? 'PASS arenacross' : 'FAIL arenacross');
process.exit(pass === checks.length ? 0 : 1);
