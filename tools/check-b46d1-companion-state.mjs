// batch46D1：f1012 援助伙伴 S2C_16 skillQuick 对齐 + 治疗回血 S2C_11 端到端探针（隔离服）。
// 断言：
//  1) 洛瑞安/塞勒纳斯 S2C_16 带 skillQuick，index/skillId 顺序与抓包逐格一致；skills 顺序/type 一致；
//  2) S2C_16 面板初始 HP/MP 对齐官服（1654/1000、1609/1000）；
//  3) 用 GM companionHp 把洛瑞安打到 1000 后，60005001 神光术治疗：S2C_111 actor.curHp 上涨，
//     随后收到 S2C_11 {id=伙伴, attrs:[{key:24,currHp},{key:25,currMp}]}（形状对齐抓包）。
// 用法：PORT=9399 WORLD_FILE=/workspace/.tmp/batch46d1/world-probe.json node tools/check-b46d1-companion-state.mjs
import WebSocket from 'ws';
import protobuf from 'protobufjs';
import { readFileSync } from 'node:fs';

const HOST = process.env.HOST ?? '127.0.0.1';
const PORT = Number(process.env.PORT ?? 9399);
const WORLD = process.env.WORLD_FILE ?? 'server/data/world.json';
const DIR = 'proto/hot/';
const root = protobuf.loadSync(DIR + 'gamepb.proto');
const msgmap = JSON.parse(readFileSync(DIR + 'msgmap.json', 'utf8'));
const world = JSON.parse(readFileSync(WORLD, 'utf8'));
const p1 = world.players.find((x) => x.accountId === 'test1');
if (!p1) { console.log('FAIL b46d1 missing test1'); process.exit(1); }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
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
const ws = new WebSocket('ws://' + HOST + ':' + PORT);
const got = [];
let seq = 9400;
ws.on('message', (raw) => {
  const b = Buffer.from(raw);
  const len = b.readInt32LE(0), id = b.readUInt16LE(6), uuid = b.readUInt16LE(8);
  let d = null;
  if (len > 6) { try { d = dec(id, b.subarray(14)); } catch { /* ignore */ } }
  got.push({ id, uuid, d, at: Date.now() });
});
const send = async (id, o, ms = 150) => { ws.send(frame(id, seq++, enc(id, o))); if (ms) await sleep(ms); };
const checks = [];
const ck = (name, ok, extra = '') => { checks.push([name, !!ok]); console.log((ok ? 'PASS ' : 'FAIL ') + name + (extra ? ' | ' + extra : '')); };
const cast = (skillId, targetId, targetList, px = 5670, py = 870) => send(111, {
  skillId, targetId, targetList, selfX: px, selfY: py, releaseX: px, releaseY: py, dir: 2, startSing: -1, transient: 0,
}, 200);
const LR_QUICK = ['60003', '60004', '60005', '60002', '60008', '60009', '60011', '60012', '60001', '60017'];
const LR_SKILLS = [['60009', 1], ['60008', 1], ['60017', 1], ['60005', 1], ['60004', 1], ['60003', 1], ['60002', 1], ['60012', 1], ['60001', 1], ['60000', 0], ['60011', 1]];
const SL_QUICK = ['20007', '20005', '20004', '20022', '20018', '20016'];
const SL_SKILLS = [['20005', 1], ['20016', 1], ['20004', 1], ['20001', 0], ['20022', 1], ['20007', 1], ['20018', 1]];

await new Promise((res, rej) => { ws.once('open', res); ws.once('error', rej); });
await send(1, { accId: 'test1' });
await send(3, { str: String(p1.id) });
await sleep(600);
await send(201, { strValue: 'f1012', intValue: 94, intValue2: 14 });
await sleep(2400);
const rows = [];
for (const f of got.filter((x) => x.id === 16)) {
  for (const row of f.d?.players ?? []) {
    const pm = row?.playerMsg;
    if (pm && (pm.name === '洛瑞安' || pm.name === '塞勒纳斯')) rows.push(row);
  }
}
const lrRow = rows.find((r) => r.playerMsg.name === '洛瑞安');
const slRow = rows.find((r) => r.playerMsg.name === '塞勒纳斯');
const lr = lrRow?.playerMsg;
const sl = slRow?.playerMsg;
ck('f1012 刷出两名援助伙伴', !!lr && !!sl, rows.map((r) => r.playerMsg.name + '@' + r.playerMsg.x + ',' + r.playerMsg.y).join(' '));
ck('洛瑞安 S2C_16 skillQuick 10 格逐格对齐抓包', JSON.stringify((lrRow?.skillQuick ?? []).map((q) => q.skillId)) === JSON.stringify(LR_QUICK),
  JSON.stringify(lrRow?.skillQuick ?? null));
ck('洛瑞安 S2C_16 skills 顺序/type 对齐抓包', JSON.stringify((lrRow?.skillList ?? []).map((s) => [s.id, s.type])) === JSON.stringify(LR_SKILLS),
  JSON.stringify((lrRow?.skillList ?? []).map((s) => [s.id, s.type])));
ck('洛瑞安 skillQuick index=0..9 连续且 auto 缺省/0', (lrRow?.skillQuick ?? []).every((q, i) => q.index === i && (q.auto === undefined || q.auto === 0)),
  'indices=' + JSON.stringify((lrRow?.skillQuick ?? []).map((q) => q.index)));
ck('塞勒纳斯 S2C_16 skillQuick 6 格逐格对齐抓包', JSON.stringify((slRow?.skillQuick ?? []).map((q) => q.skillId)) === JSON.stringify(SL_QUICK),
  JSON.stringify(slRow?.skillQuick ?? null));
ck('塞勒纳斯 S2C_16 skills 顺序/type 对齐抓包', JSON.stringify((slRow?.skillList ?? []).map((s) => [s.id, s.type])) === JSON.stringify(SL_SKILLS),
  JSON.stringify((slRow?.skillList ?? []).map((s) => [s.id, s.type])));
ck('S2C_16 初始 HP/MP 对齐官服面板（1654/1000、1609/1000）',
  lr && sl && lr.currHp === 1654 && lr.maxHp === 1654 && lr.currMp === 1000 && lr.maxMp === 1000
  && sl.currHp === 1609 && sl.maxHp === 1609 && sl.currMp === 1000 && sl.maxMp === 1000,
  'lr=' + (lr ? lr.currHp + '/' + lr.maxHp + ' mp=' + lr.currMp + '/' + lr.maxMp : '-') + ' sl=' + (sl ? sl.currHp + '/' + sl.maxHp + ' mp=' + sl.currMp + '/' + sl.maxMp : '-'));
if (!lr || !sl) { console.log('B46D1_COMPANION_STATE RED ' + checks.filter((c) => c[1]).length + '/' + checks.length); process.exit(1); }
const pid = String(p1.id);
const lrId = String(lr.id);
const slId = String(sl.id);

// 造一个受伤伙伴（GM companionHp），确认状态通道确实推送 S2C_11 key24/key25。
got.length = 0;
await send(9, { str: 'companionHp,洛瑞安,1000' }, 300);
const wound11 = got.find((f) => f.id === 11 && String(f.d?.id) === lrId);
const woundAttrs = wound11 ? (wound11.d.attrs ?? []).map((a) => [a.key, a.value]) : null;
ck('GM companionHp 后伙伴收到 S2C_11（key24=1000 / key25=1000）',
  JSON.stringify(woundAttrs) === JSON.stringify([[24, '1000'], [25, '1000']]), JSON.stringify(woundAttrs));

// 60005001 神光术治疗受伤的洛瑞安：S2C_111 actor.curHp 上涨，随后 S2C_11 同步。
got.length = 0;
await cast('60005001', lrId, [lrId]);
await sleep(500);
const healFrame = got.find((f) => f.id === 111 && f.d?.skillId === '60005001');
const healActor = healFrame ? (healFrame.d.actors ?? []).find((a) => String(a.id) === lrId) : null;
const healHp = Number(healActor?.curHp ?? 0);
ck('治疗伙伴：S2C_111 actor.curHp 从 1000 上涨且 attackResult=1',
  !!healActor && healActor.attackResult === 1 && healHp > 1000, healActor ? JSON.stringify(healActor) : 'no actor');
const heal11 = got.find((f) => f.id === 11 && String(f.d?.id) === lrId && (f.d.attrs ?? []).some((a) => a.key === 24));
const healAttrs = heal11 ? (heal11.d.attrs ?? []).map((a) => [a.key, a.value]) : null;
const i111 = got.findIndex((f) => f.id === 111 && f.d?.skillId === '60005001');
const i11 = got.findIndex((f) => f.id === 11 && String(f.d?.id) === lrId && (f.d.attrs ?? []).some((a) => a.key === 24));
ck('治疗伙伴后收到 S2C_11 {id=伙伴, key24=新HP, key25=currMp} 且晚于 S2C_111',
  !!heal11 && JSON.stringify(healAttrs) === JSON.stringify([[24, String(healHp)], [25, '1000']]) && i11 > i111,
  'i111=' + i111 + ' i11=' + i11 + ' attrs=' + JSON.stringify(healAttrs));
if (healFrame) console.log('RAW_HEAL_111 ' + JSON.stringify(healFrame.d));
if (heal11) console.log('RAW_HEAL_11 ' + JSON.stringify(heal11.d));
const pass = checks.filter((c) => c[1]).length;
console.log('B46D1_COMPANION_STATE ' + (pass === checks.length ? 'GREEN' : 'RED') + ' ' + pass + '/' + checks.length);
process.exit(pass === checks.length ? 0 : 1);
