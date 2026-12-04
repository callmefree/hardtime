// tools/check-teamfb.mjs — 第 144 轮 组队副本 TeamFuben 族 710 / 715 / 718 / 723 / 730 验证（可复跑、幂等）
// 用法：
//   node --experimental-strip-types tools/check-teamfb.mjs --unit
//   TABLE=hot PORT=9106 WORLD_FILE=/workspace/.tmp/r144/world.json node tools/check-teamfb.mjs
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

if (UNIT) {
  const m = await import('../server/src/modules/fuben_room/teamfb.ts');
  const checks = [];
  const ck = (n, c) => checks.push([n, !!c]);
  const mk = (over = {}) => ({
    id: 'p1', accountId: 'acc1', name: '测试', lv: 51, vocation: 1, sex: 0, money: 999999, gold: 5000,
    race: 1, exp: 0, mapId: 'f1001', mapX: 0, mapY: 0, createdAt: 0,
    items: [], tasks: [], acceptable: [], doneTasks: [],
    ...over,
  });

  // —— 团本判定：与客户端 isTeamFuBenMap（FubenConfig.mainType 非 0）同口径 ——
  ck('T_f1001 是团本图', m.tfbIsTeamMap('T_f1001') === true);
  ck('T_f1006 是团本图（mainType=3）', m.tfbIsTeamMap('T_f1006') === true);
  ck('f1001 不是团本图', m.tfbIsTeamMap('f1001') === false);
  ck('fmt1001 不是团本图', m.tfbIsTeamMap('fmt1001') === false);
  ck('未知图不是团本图', m.tfbIsTeamMap('nope') === false);

  // —— 715 准备倒计时毫秒（ConstantData.FubenReadyTime） ——
  const ready = m.tfbReadyMs();
  ck('tfbReadyMs 为正数', ready > 0);
  ck('tfbReadyMs 等于 ConstantData.FubenReadyTime(20000)', ready === Number(m.tfbConst('FubenReadyTime', '20000')));
  ck('tfbReadyMs 是整秒毫秒', ready % 1000 === 0);

  // —— 方案条数（SkillOrderData 行数） ——
  const pc = m.tfbProgramCount();
  ck('tfbProgramCount = 24（SkillOrderData 行数）', pc === 24);

  // —— 718 / 723 方案序号落档 ——
  const p = mk();
  const s1 = m.tfbSetProgram(p, 's2', 1);
  ck('设置 s2 方案 1 成功', s1.ok === true && s1.idx === 1);
  ck('读回 s2 = 1', m.tfbProgramOf(p, 's2') === 1);
  const s2 = m.tfbSetProgram(p, 's3', 2);
  ck('设置 s3 方案 2 成功', s2.ok === true && s2.idx === 2);
  ck('s2 不受 s3 影响', m.tfbProgramOf(p, 's2') === 1);
  ck('s3 读回 2', m.tfbProgramOf(p, 's3') === 2);
  ck('空目标拒绝 no-target', m.tfbSetProgram(p, '', 0).reason === 'no-target');
  ck('非数字序号拒绝 bad-idx', m.tfbSetProgram(p, 's2', Number.NaN).reason === 'bad-idx');
  ck('越界序号拒绝 out-of-range', m.tfbSetProgram(p, 's2', pc).reason === 'out-of-range');
  ck('负数序号拒绝 out-of-range', m.tfbSetProgram(p, 's2', -1).reason === 'out-of-range');
  ck('越界失败不改原值', m.tfbProgramOf(p, 's2') === 1);
  ck('未设置过的队员回落 1（fubenroom 默认口径）', m.tfbProgramOf(p, 's9') === 1);

  // —— 710 匹配态 ——
  const q = mk();
  ck('初始无匹配态', m.tfbMatchState(q) === null);
  const st = m.tfbMatchStart(q, 'T_f1001', [0, 1]);
  ck('开始匹配成功', st.ok === true && !!st.state);
  ck('匹配态记录 mapId', m.tfbMatchState(q)?.mapId === 'T_f1001');
  ck('匹配态记录 types 深等 [0,1]', JSON.stringify(m.tfbMatchState(q)?.types) === '[0,1]');
  ck('非团本图拒绝 not-team', m.tfbMatchStart(mk(), 'f1001', []).reason === 'not-team');
  ck('空 mapId 拒绝 no-map', m.tfbMatchStart(mk(), '  ', []).reason === 'no-map');
  const q2 = mk();
  ck('非法 types 被清洗（负数与非数字丢弃）', m.tfbMatchStart(q2, 'T_f1001', [-1, 'x', 2])?.state?.types.join(',') === '2');
  ck('取消匹配返回真实清理（首次 true）', m.tfbMatchCancel(q) === true);
  ck('取消后匹配态为空', m.tfbMatchState(q) === null);
  ck('重复取消返回 false', m.tfbMatchCancel(q) === false);

  // —— 730 状态载荷两字段均为字符串 ——
  const pay = m.tfbStatusPayload();
  ck('730 str1 是字符串', typeof pay.str1 === 'string');
  ck('730 str2 是字符串', typeof pay.str2 === 'string');
  ck('730 空压阵表下两字段为空串', pay.str1 === '' && pay.str2 === '');

  let pass = 0;
  for (const [n, v] of checks) { if (v) pass++; }
  for (const [n, v] of checks) console.log((v ? '  ok ' : 'FAIL ') + n);
  console.log('unit ' + pass + '/' + checks.length);
  console.log(pass === checks.length ? 'PASS teamfb-unit' : 'FAIL teamfb-unit');
  process.exit(pass === checks.length ? 0 : 1);
}

const root = protobuf.loadSync(DIR + 'gamepb.proto');
const msgmap = JSON.parse(readFileSync(DIR + 'msgmap.json', 'utf8'));
const worldData = JSON.parse(readFileSync(WORLD, 'utf8'));
const hero = worldData.players.find((p) => p.accountId === 'test1');
const frame = (id, uuid, body) => {
  const b = Buffer.alloc(8 + body.length);
  b.writeInt16LE(body.length + 6, 0); b.writeInt16LE(3, 2); b.writeInt16LE(id, 4); b.writeInt16LE(uuid, 6);
  Buffer.from(body).copy(b, 8); return b;
};
const enc = (id, o) => { const n = msgmap.req[String(id)]; if (!n || o === null) return Buffer.alloc(0); const t = root.lookupType(n); return Buffer.from(t.encode(t.fromObject(o)).finish()); };
const dec = (id, buf) => { const n = msgmap.resp[String(id)]; if (!n) return null; const t = root.lookupType(n); return t.toObject(t.decode(buf), { longs: Number, defaults: false }); };
const ROOM_PUSH = TABLE === 'hot' ? 703 : 303;
const WATCH = new Set([3, 10, 11, 15, 20, 308, ROOM_PUSH, 710, 715, 718, 723, 730]);

function client(startSeq) {
  const ws = new WebSocket('ws://' + HOST + ':' + PORT);
  let seq = startSeq; let netError = false;
  const got = [];
  let resolveOpen; const opened = new Promise((r) => { resolveOpen = r; });
  ws.on('open', () => resolveOpen());
  ws.on('error', () => { netError = true; resolveOpen(); });
  ws.on('message', (raw) => {
    const b = Buffer.from(raw); const id = b.readUInt16LE(6);
    if (!WATCH.has(id)) return;
    let d = null; try { d = b.length > 14 ? dec(id, b.subarray(14)) : null; } catch (e) { d = null; }
    got.push({ id, uuid: b.readUInt16LE(8), code: b.readInt32LE(10), d });
  });
  const send = async (id, o) => { const u = seq++; ws.send(frame(id, u, enc(id, o))); return u; };
  const clear = () => { got.length = 0; };
  return { ws, send, clear, got, opened, netError: () => netError };
}
const waitF = async (fn, ms = 4000) => {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) { const r = fn(); if (r) return r; await sleep(40); }
  return null;
};
const resp = (c, id, uuid) => c.got.find((f) => f.id === id && f.uuid === uuid && f.code === 0);
const ackAny = (c, id) => c.got.find((f) => f.id === id && f.code === 0);
const push = (c, id) => c.got.find((f) => f.id === id && f.uuid === 0);
// ackCode 口径：成功 = ctx.ack（同 msgId 空帧 code 0），失败 = ctx.push（同 msgId 帧 code<0）
const outcome = async (c, id, uuid, ms = 3000) => {
  const f = await waitF(() => c.got.find((x) => (x.id === id && x.uuid === uuid) || (x.id === 20 && x.code !== 0)), ms);
  if (!f) return null;
  if (f.id === id && f.code === 0) return 'ok';
  return 'err';
};

const a = client(6500);
await a.opened;
if (a.netError()) { console.log('FAIL teamfb (ws connect error ' + HOST + ':' + PORT + ')'); process.exit(1); }
const checks = [];
const ck = (n, v) => checks.push([n, !!v]);

await a.send(1, { accId: 'test1' });
const uLogin = await a.send(3, { str: hero.id });
await waitF(() => a.got.length > 0);
await sleep(250);
ck('登录包 code=0', !!a.got.find((f) => f.id === 3 && f.uuid === uLogin && f.code === 0));

// —— 715 准备倒计时（空包 → IntMsg{it 毫秒}） ——
a.clear();
let u = await a.send(715, null);
const readyF = await waitF(() => resp(a, 715, u), 5000);
ck('715 回包 code=0', !!readyF);
const itMs = Number(readyF?.d?.it ?? -1);
ck('715 it 为毫秒且 > 0', itMs > 0);
ck('715 it 是整秒（%1000==0）', itMs % 1000 === 0);
ck('715 it 等于 FubenReadyTime(20000)', itMs === 20000);

// —— 710 开始匹配：本地建单人大厅并推房态 ——
a.clear();
u = await a.send(710, { mapId: 'T_f1001', types: [0, 1], type: 0 });
ck('710 开始匹配 code=0', (await outcome(a, 710, u, 4000)) === 'ok');
const roomF = await waitF(() => push(a, ROOM_PUSH), 4000);
ck('710 之后推房态 S2C_' + ROOM_PUSH, !!roomF);
ck('房态 mapId = T_f1001', String(roomF?.d?.mapId ?? '') === 'T_f1001');
ck('房态 roomId 非空', String(roomF?.d?.roomId ?? '').length > 0);
ck('房主是自己', String(roomF?.d?.leaderId ?? '') === String(hero.id));

// —— 718 队员方案设定（HOT IntStrMsg / 旧表 IdMsg） ——
a.clear();
u = await a.send(718, TABLE === 'hot' ? { strValue: 's2', intValue: 3 } : { str: 's2' });
ck('718 设定方案 code=0', (await outcome(a, 718, u, 4000)) === 'ok');

if (TABLE === 'hot') {
  // —— 723 方案切换 ——
  a.clear();
  u = await a.send(723, { strValue: 's2', intValue: 5 });
  ck('723 切换方案 code=0', (await outcome(a, 723, u, 4000)) === 'ok');
  // —— 730 副本状态 ——
  a.clear();
  u = await a.send(730, null);
  const stF = await waitF(() => resp(a, 730, u), 5000);
  ck('730 回包 code=0', !!stF);
  ck('730 str1 为字符串字段存在', typeof (stF?.d?.str1 ?? '') === 'string');
  ck('730 str2 为字符串字段存在', typeof (stF?.d?.str2 ?? '') === 'string');
  // —— 失败分支：越界方案序号 ——
  a.clear();
  u = await a.send(718, { strValue: 's2', intValue: 999 });
  ck('718 越界序号回 S2C_20 code=-1', (await outcome(a, 718, u)) === 'err');
} else {
  a.clear();
  u = await a.send(723, { strValue: 's2', intValue: 0 });
  ck('旧表 723 不存在 ⇒ ack 早退 code=0', (await outcome(a, 723, u)) === 'ok');
  a.clear();
  u = await a.send(730, null);
  ck('旧表 730 不存在 ⇒ ack 早退 code=0', (await outcome(a, 730, u)) === 'ok');
}

// —— 710 非团本图 / 空图 拒绝 ——
a.clear();
u = await a.send(710, { mapId: 'f1001', types: [], type: 0 });
ck('710 非团本图回 S2C_20 code=-1', (await outcome(a, 710, u)) === 'err');
a.clear();
u = await a.send(710, { mapId: '', types: [], type: 0 });
ck('710 空 mapId 回 S2C_20 code=-1', (await outcome(a, 710, u)) === 'err');

// —— 710 取消匹配：单人独占大厅被解散 ——
a.clear();
u = await a.send(710, { mapId: 'T_f1001', type: 1 });
ck('710 取消匹配 code=0', (await outcome(a, 710, u, 4000)) === 'ok');
const goneF = await waitF(() => push(a, 308), 3000);
ck('取消后推 S2C_308 关面板', !!goneF);

// —— 幂等：再次开始 + 取消同样成立 ——
a.clear();
u = await a.send(710, { mapId: 'T_f1006', types: [2], type: 0 });
ck('710 二次开始匹配 code=0', (await outcome(a, 710, u, 4000)) === 'ok');
a.clear();
u = await a.send(710, { mapId: 'T_f1006', type: 1 });
ck('710 二次取消 code=0', (await outcome(a, 710, u, 4000)) === 'ok');

const pass = checks.filter(([, v]) => v).length;
for (const [n, v] of checks) console.log((v ? '  ok ' : 'FAIL ') + n);
console.log('e2e ' + pass + '/' + checks.length);
console.log(pass === checks.length ? 'PASS teamfb' : 'FAIL teamfb');
process.exit(pass === checks.length ? 0 : 1);
