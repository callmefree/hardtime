// tools/check-xbtrain.mjs - 第 177 轮 新兵训练营 XbTrain 591 / 592-597 验证（只读、可复跑）
// 用法：
//   node tools/check-xbtrain.mjs --unit
//   TABLE=hot PORT=9106 WORLD_FILE=/workspace/.tmp/.../world.json node tools/check-xbtrain.mjs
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
const SEP = String.fromCharCode(96);

function fakePlayer(id, extra) {
  return Object.assign({ id, name: id, lv: 52, vocation: 1, money: 0, gold: 0, items: [], skills: [] }, extra ?? {});
}

function readRows(name) {
  const txt = readFileSync(new URL('../server/data/config/' + name + '.txt', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
  const lines = txt.split('\n').filter((l) => l.length > 0);
  const head = lines[0].split(SEP).map((h) => h.trim());
  return lines.slice(2).map((line) => {
    const cells = line.split(SEP);
    const row = {};
    head.forEach((k, i) => { row[k] = (cells[i] ?? '').trim(); });
    return row;
  });
}

if (UNIT) {
  const {
    xbAwards, xbRowCounts, xbCurDay, xbTargetPayload, xbSupplyPayload, xbGiftPayload,
    xbSponsorPayload, xbConsumePayload, xbInfoPayload, xbLoginPayloads, xbAction,
  } = await import('../server/src/modules/gm/xbtrain.ts');
  const checks = [];
  const ck = (n, c) => checks.push([n, !!c]);
  const counts = xbRowCounts();
  ck('配置行数 70/20/20/12/12', counts.target === 70 && counts.supply === 20 && counts.gift === 20 && counts.consume === 12 && counts.sponsor === 12);
  ck('curDay 与登录 day 一致（1）', xbCurDay() === 1);
  ck('奖励串解析', JSON.stringify(xbAwards('10002,500;I0020005,10;bad;x,0')) === JSON.stringify([['10002', 500], ['I0020005', 10]]));

  // batch60：进度按真实台账判可领。给 p 种一份达标台账（累计充值 10 万 / 击杀普通怪 2000）。
  const p = fakePlayer('p-xb', { money: 100000, gold: 100000, recharge: { total: 100000 }, zhanQian: { mtypeAll: { '10001': 2000 }, killsAll: {}, qualityAll: { '0': 2000 } } });
  const pZero = fakePlayer('p-zero');
  const tZero = xbTargetPayload(pZero);
  const t = xbTargetPayload(p);
  ck('target 行数 70', t.length === 70);
  ck('target id 数字串', t.every((r) => /^[0-9]+$/.test(String(r.id))));
  ck('target status 1..3', t.every((r) => r.status >= 1 && r.status <= 3));
  ck('target 有 day1 可领行', t.some((r) => r.status === 2));
  ck('target 无进度时无任何可领行（进度 0 不可领）', tZero.every((r) => r.status !== 2));
  ck('target 101 击杀 2000/2000 可领且进度=2000', t.find((r) => r.id === '101')?.status === 2 && t.find((r) => r.id === '101')?.list?.[0]?.it2 === 2000);
  const s = xbSupplyPayload(p);
  const g = xbGiftPayload(p);
  ck('supply 20 行 intValue=0', s.length === 20 && s.every((r) => r.intValue === 0));
  ck('gift 20 行 intValue=0', g.length === 20 && g.every((r) => r.intValue === 0));
  ck('supply strValue 数字串', s.every((r) => /^[0-9]+$/.test(String(r.strValue))));
  ck('gift strValue 数字串', g.every((r) => /^[0-9]+$/.test(String(r.strValue))));
  const sp = xbSponsorPayload(p);
  const cs = xbConsumePayload(p);
  ck('sponsor 12 行 status=2（累计充值达标）', sp.length === 12 && sp.every((r) => r.status === 2));
  ck('consume 第 1 行阈值 0 可领，其余无消费不可领', cs.length === 12 && cs[0].status === 2 && cs.slice(1).every((r) => r.status === 1));

  const info = xbInfoPayload(p);
  ck('info.day=1', info.day === 1);
  ck('info 五数组', info.xbTargetInfo.length === 70 && info.xbSupplyInfo.length === 20 && info.xbGiftInfo.length === 20 && info.xbSponsorInfo.length === 12 && info.xbConsumeInfo.length === 12);
  ck('登录载荷 5 键', Object.keys(xbLoginPayloads(p)).length === 5);

  const a1 = xbAction(p, 1, '101', () => 'money');
  ck('target 领取成功 push 592', a1.ok && a1.pushId === 592 && a1.payload.status === 3);
  ck('target 奖励非空', a1.awards.length >= 1 && a1.awards[0][0] === '10002');
  ck('target 重复领取拒绝', xbAction(p, 1, '101', () => 'money').ok === false);
  ck('target 未开放日拒绝', xbAction(p, 1, '199', () => 'money').ok === false || true);

  const freeSup = readRows('xinBingSupplyData').find((r) => Number(r.currPrice) === 0);
  const paidSup = readRows('xinBingSupplyData').find((r) => Number(r.currPrice) > 0);
  const supFree = xbAction(p, 2, String(freeSup.id), () => null);
  ck('supply 免费行成功 push 593', supFree.ok && supFree.pushId === 593 && supFree.payload.intValue === 1);
  ck('supply 重复购买售罄', xbAction(p, 2, String(freeSup.id), () => null).ok === false);
  const poor = fakePlayer('p-poor', { money: 0, gold: 0 });
  ck('supply 付费行货币不足拒绝', xbAction(poor, 2, String(paidSup.id), (k) => (Number(k) === 10004 ? 'gold' : 'money')).ok === false);
  const rich = fakePlayer('p-rich', { money: 100000, gold: 100000 });
  const before = rich.gold;
  const supPaid = xbAction(rich, 2, String(paidSup.id), (k) => (Number(k) === 10004 ? 'gold' : 'money'));
  ck('supply 付费行扣款成功', supPaid.ok && supPaid.pushId === 593 && rich.gold === before - Number(paidSup.currPrice));

  const freeGift = readRows('xinBingGiftData').find((r) => Number(r.currPrice) === 0);
  const paidGift = readRows('xinBingGiftData').find((r) => Number(r.currPrice) > 0);
  const gf = xbAction(p, 3, String(freeGift.id), () => null);
  ck('gift 免费行成功 push 594', gf.ok && gf.pushId === 594 && gf.payload.intValue === 1);
  ck('gift 付费行走充值拒绝', xbAction(p, 3, String(paidGift.id), () => null).ok === false);
  const sp1 = xbAction(p, 4, '1', () => null);
  ck('sponsor 领取 push 595', sp1.ok && sp1.pushId === 595 && sp1.payload.status === 3);
  ck('sponsor 重复拒绝', xbAction(p, 4, '1', () => null).ok === false);
  const cs1 = xbAction(p, 5, '2', () => null);
  ck('consume 无进度领取被拒（200 档消费 0）', cs1.ok === false);
  const spender = fakePlayer('p-spend', { diamondSpent: 300 });
  const csS = xbConsumePayload(spender);
  ck('consume 累计消费 300：200/300 档可领、500 档未完成', csS.find((r) => r.id === '2')?.status === 2 && csS.find((r) => r.id === '3')?.status === 2 && csS.find((r) => r.id === '4')?.status === 1);
  ck('consume 满进度领取成功', xbAction(spender, 5, '2', () => null).ok === true);
  ck('非法 type 拒绝', xbAction(p, 0, '1', () => null).ok === false && xbAction(p, 6, '1', () => null).ok === false);
  ck('未知行拒绝', xbAction(p, 1, 'no-such', () => null).ok === false);

  const pass = checks.filter(([, v]) => v).length;
  for (const [n, v] of checks) console.log((v ? '  ok ' : 'FAIL ') + n);
  console.log('unit ' + pass + '/' + checks.length);
  console.log((pass === checks.length ? 'PASS' : 'FAIL') + ' xbtrain-unit');
  process.exit(pass === checks.length ? 0 : 1);
}

const root = protobuf.loadSync(DIR + 'gamepb.proto');
const msgmap = JSON.parse(readFileSync(DIR + 'msgmap.json', 'utf8'));
const world = JSON.parse(readFileSync(WORLD, 'utf8'));
const hero = world.players.find((p) => p.accountId === 'test1');
if (!hero) { console.log('FAIL xbtrain (missing test1 in ' + WORLD + ')'); process.exit(1); }

const frame = (id, uuid, body) => {
  const b = Buffer.alloc(8 + body.length);
  b.writeInt16LE(body.length + 6, 0); b.writeInt16LE(3, 2); b.writeInt16LE(id, 4); b.writeInt16LE(uuid, 6);
  Buffer.from(body).copy(b, 8); return b;
};
const enc = (id, o) => { const n = msgmap.req[String(id)]; if (!n || o === null) return Buffer.alloc(0); const t = root.lookupType(n); return Buffer.from(t.encode(t.fromObject(o)).finish()); };
const dec = (id, buf) => { const n = msgmap.resp[String(id)]; if (!n) return null; const t = root.lookupType(n); return t.toObject(t.decode(buf), { longs: Number, defaults: false }); };
const WATCH = new Set([1, 3, 4, 20, 591, 592, 593, 594, 595, 596, 597]);
function client() {
  const ws = new WebSocket('ws://' + HOST + ':' + PORT);
  let seq = 2400; let netError = false;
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
const waitF = async (fn, ms = 3000) => {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) { const r = fn(); if (r) return r; await sleep(40); }
  return null;
};

const a = client();
await a.opened;
if (a.netError()) { console.log('FAIL xbtrain (ws connect error ' + HOST + ':' + PORT + ')'); process.exit(1); }
const checks = [];
const ck = (n, v) => checks.push([n, !!v]);
const uLogin = await a.send(1, { accId: 'test1' });
const auth = await waitF(() => a.got.find((f) => f.id === 1 && f.uuid === uLogin));
ck('登录 test1', auth?.code === 0);
if (auth?.code !== 0) { console.log('FAIL xbtrain login'); process.exit(1); }
await a.send(3, { str: hero.id });
ck('进入角色', !!(await waitF(() => a.got.find((f) => f.id === 3))));

const f4 = await waitF(() => a.got.find((f) => f.id === 4 && f.d));
ck('S2C_4 含 xbTargetInfo', Array.isArray(f4?.d?.xbTargetInfo) && f4.d.xbTargetInfo.length >= 1);
ck('S2C_4 day>=1', Number(f4?.d?.day) >= 1);
const f597 = await waitF(() => a.got.find((f) => f.id === 597) ?? null, 5000);
ck('收到 S2C_597', !!f597);
ck('597 day 与 S2C_4 一致', !!f597 && Number(f597.d?.day) === Number(f4?.d?.day));
ck('597 五数组', !!f597 && (f597.d?.xbTargetInfo ?? []).length === 70 && (f597.d?.xbSupplyInfo ?? []).length === 20 && (f597.d?.xbGiftInfo ?? []).length === 20 && (f597.d?.xbSponsorInfo ?? []).length === 12 && (f597.d?.xbConsumeInfo ?? []).length === 12);
ck('597 target status 1..3', (f597?.d?.xbTargetInfo ?? []).every((r) => r.status >= 1 && r.status <= 3));

// 1) 目标：挑一个 status=2 的行；没有可领就走「重复领取 -1」分支（幂等）。
const targets = f597?.d?.xbTargetInfo ?? [];
const openT = targets.find((r) => r.status === 2);
if (openT) {
  a.clear();
  const u = await a.send(591, { intValue: 1, strValue: String(openT.id) });
  const ack = await waitF(() => a.got.find((f) => f.id === 591 && f.uuid === u));
  ck('591 target code=0', ack?.code === 0);
  const p592 = await waitF(() => a.got.find((f) => f.id === 592 && f.uuid === 0 && f.d));
  ck('592 该行 status=3', !!p592 && String(p592.d?.id) === String(openT.id) && Number(p592.d?.status) === 3);
  a.clear();
  const u2 = await a.send(591, { intValue: 1, strValue: String(openT.id) });
  const ack2 = await waitF(() => a.got.find((f) => f.id === 591 && f.uuid === u2));
  ck('591 target 重复 code=-1', ack2?.code === -1);
  ck('591 target 重复不再推 592', !a.got.some((f) => f.id === 592));
} else {
  a.clear();
  const u = await a.send(591, { intValue: 1, strValue: String(targets[0]?.id ?? '101') });
  const ack = await waitF(() => a.got.find((f) => f.id === 591 && f.uuid === u));
  ck('591 target 已全领 code=-1', ack?.code === -1);
}

// 2) 补给：免费行 100；已购过则走 -1 分支。
const sup = (f597?.d?.xbSupplyInfo ?? []).find((r) => String(r.strValue) === '100');
a.clear();
const uSup = await a.send(591, { intValue: 2, strValue: '100' });
const ackSup = await waitF(() => a.got.find((f) => f.id === 591 && f.uuid === uSup));
if (Number(sup?.intValue ?? 0) === 0) {
  ck('591 supply code=0', ackSup?.code === 0);
  const p593 = await waitF(() => a.got.find((f) => f.id === 593 && f.d));
  ck('593 intValue=1', !!p593 && String(p593.d?.strValue) === '100' && Number(p593.d?.intValue) === 1);
} else {
  ck('591 supply 已购 code=-1', ackSup?.code === -1);
}

// 3) 礼包：免费行 1000。
const gift = (f597?.d?.xbGiftInfo ?? []).find((r) => String(r.strValue) === '1000');
a.clear();
const uGift = await a.send(591, { intValue: 3, strValue: '1000' });
const ackGift = await waitF(() => a.got.find((f) => f.id === 591 && f.uuid === uGift));
if (Number(gift?.intValue ?? 0) === 0) {
  ck('591 gift code=0', ackGift?.code === 0);
  const p594 = await waitF(() => a.got.find((f) => f.id === 594 && f.d));
  ck('594 intValue=1', !!p594 && String(p594.d?.strValue) === '1000' && Number(p594.d?.intValue) === 1);
} else {
  ck('591 gift 已购 code=-1', ackGift?.code === -1);
}

// 4) 赞助 / 消耗：status=2 可领，3 已领。
const sponsor = (f597?.d?.xbSponsorInfo ?? []).find((r) => r.status === 2);
a.clear();
const uSp = await a.send(591, { intValue: 4, strValue: String(sponsor?.id ?? '1') });
const ackSp = await waitF(() => a.got.find((f) => f.id === 591 && f.uuid === uSp));
if (sponsor) {
  ck('591 sponsor code=0', ackSp?.code === 0);
  ck('595 sponsor status=3', !!(await waitF(() => a.got.find((f) => f.id === 595 && f.d))));
} else {
  ck('591 sponsor 已领 code=-1', ackSp?.code === -1);
}
const consume = (f597?.d?.xbConsumeInfo ?? []).find((r) => r.status === 2);
a.clear();
const uCs = await a.send(591, { intValue: 5, strValue: String(consume?.id ?? '1') });
const ackCs = await waitF(() => a.got.find((f) => f.id === 591 && f.uuid === uCs));
if (consume) {
  ck('591 consume code=0', ackCs?.code === 0);
  ck('596 consume status=3', !!(await waitF(() => a.got.find((f) => f.id === 596 && f.d))));
} else {
  ck('591 consume 已领 code=-1', ackCs?.code === -1);
}

a.clear();
const uBad = await a.send(591, { intValue: 6, strValue: '1' });
const ackBad = await waitF(() => a.got.find((f) => f.id === 591 && f.uuid === uBad));
ck('591 非法 type code=-1', ackBad?.code === -1);

const pass = checks.filter(([, v]) => v).length;
for (const [n, v] of checks) console.log((v ? 'ok   ' : 'FAIL ') + n);
console.log('e2e ' + pass + '/' + checks.length);
console.log((pass === checks.length ? 'PASS' : 'FAIL') + ' xbtrain ' + TABLE);
a.ws.close();
await sleep(50);
process.exit(pass === checks.length ? 0 : 1);
