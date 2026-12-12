// tools/check-april-remain.mjs — 第 149 轮 愚人节剩余族 902/904/906/908/911/1862/1863/1865
// 用法：
//   node --experimental-strip-types tools/check-april-remain.mjs --unit
//   TABLE=hot PORT=9106 node tools/check-april-remain.mjs
//   TABLE=old PORT=9107 node tools/check-april-remain.mjs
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

if (UNIT) {
  const m = await import('../server/src/modules/shared/activity/aprilremain.ts');
  const checks = [];
  const ck = (n, c) => checks.push([n, !!c]);
  const cfgIds = (name) => readFileSync('server/data/config/' + name + '.txt', 'utf8')
    .split(String.fromCharCode(10)).slice(2).map((l) => l.split(SEP)[0]).filter(Boolean);
  const signed = cfgIds('AprilFoolsSignedData');
  const pass = cfgIds('AprilFoolsPassData');
  const eggs = cfgIds('AprilFoolsEggsData');
  const ex = cfgIds('AprilFoolsExchangeData');

  const s1 = m.afSignedStrs('1');
  ck('902 strs 非空', s1.strs.length >= 1);
  ck('902 strs 真配置 id', s1.strs.every((x) => signed.includes(x)));
  ck('902 指定 id 命中', s1.strs[0] === '1');
  const sBad = m.afSignedStrs('999999');
  ck('902 未知 id 兜底非空', sBad.strs.length >= 1 && sBad.strs.every((x) => signed.includes(x)));

  const p0 = m.afPassStrs(-1, 0);
  const p1 = m.afPassStrs(-1, 1);
  ck('904 普通档 id=0', p0.id === 0);
  ck('904 超级档 id=1', p1.id === 1);
  ck('904 strs 非空', p0.strs.length >= 1);
  ck('904 strs 真配置 id', p0.strs.every((x) => pass.includes(x)));

  ck('906 回执 it=0', m.afGiftAck(0, '1').it === 0);
  ck('908 真 id 合法', m.afExchangeValid(ex[0]) === true);
  ck('908 未知 id 拒绝', m.afExchangeValid('999999') === false);
  // 第 241 轮：908 兑换真实化闭环（支付币 id=配置 duihuanItemId，id=1 currPrice=1 buyNum=-1 awards=10002,80）
  const coinId = m.afExchangeCoinId();
  // P6-2：官方 1.0.486 把 duihuanItemId 从 I0120056 改成 I0120070（翠枝徽章），改为与表一致 + 钉 486 值。
  const coinCfg = (readFileSync('server/data/config/AprilFoolsConstData.txt', 'utf8').replace(/\r/g, '')
    .split(String.fromCharCode(10)).find((l) => l.startsWith('duihuanItemId'))?.split(SEP)[1] ?? '').trim();
  ck('afExchangeCoinId = AprilFoolsConstData.duihuanItemId', coinId === coinCfg);
  ck('afExchangeCoinId = I0120070（1.0.486 官方）', coinId === 'I0120070', coinId);
  const eb = () => ({ id: 'p1', items: [{ uuid: 'u1', tempId: coinId, count: 5, bag: 0, slot: 1 }], money: 0, gold: 0, newyear: {} });
  const e1b = m.afExchangeBuy(eb(), '1', 1);
  ck('afExchangeBuy 成功', e1b.ok === true && e1b.cost === 1);
  ck('afExchangeBuy awards 取配置', e1b.awards.length === 1 && e1b.awards[0].tempId === '10002' && e1b.awards[0].count === 80);
  const eb2 = eb(); const b1 = m.afExchangeBuy(eb2, '1', 1);
  ck('afExchangeBuy 扣支付币 5→4', eb2.items[0].count === 4);
  ck('afExchangeBuy 同 id 累计台账', b1.used === 1);
  const eb3 = eb(); eb3.items[0].count = 0;
  ck('afExchangeBuy 支付币不足拒绝', m.afExchangeBuy(eb3, '1', 1).reason === 'not-enough');
  ck('afExchangeBuy 未知 id 拒绝', m.afExchangeBuy(eb(), '999999', 1).reason === 'no-config');
  const eb4 = eb(); const b2 = m.afExchangeBuy(eb4, '1', 2);
  ck('afExchangeBuy 数量倍数 cost/awards/扣币', b2.ok === true && b2.cost === 2 && b2.awards[0].count === 160 && eb4.items[0].count === 3);

  const e1 = m.afEggsDraw(1);
  const e5 = m.afEggsDraw(5);
  const e10 = m.afEggsDraw(10);
  ck('1862 一次 strs=1', e1.strs.length === 1);
  ck('1862 五次 strs=5', e5.strs.length === 5);
  ck('1862 十次 strs=10', e10.strs.length === 10);
  ck('1862 strs 真配置 id', e10.strs.every((x) => eggs.includes(x)));
  ck('1862 确定性', JSON.stringify(m.afEggsDraw(3)) === JSON.stringify(m.afEggsDraw(3)));
  const rec = m.afEggsRecord();
  ck('1863 list 非空', rec.list.length >= 1);
  ck('1863 list 真配置 id', rec.list.every((x) => eggs.includes(x.strValue)));
  ck('1863 intValue 非负整数', rec.list.every((x) => Number.isInteger(x.intValue) && x.intValue >= 0));
  ck('1863 str=累计和', Number(rec.str) === rec.list.reduce((n, x) => n + x.intValue, 0));
  const g1 = m.afYuanJingGift('1', 1);
  const g0 = m.afYuanJingGift('1', 0);
  ck('1865 回显 id', g1.strValue === '1');
  ck('1865 流通标记 1', g1.intValue === 1);
  ck('1865 流通标记 0', g0.intValue === 0);

  let passN = 0;
  for (const [n, v] of checks) { if (v) passN++; }
  for (const [n, v] of checks) console.log((v ? '  ok ' : 'FAIL ') + n);
  console.log('unit ' + passN + '/' + checks.length);
  console.log(passN === checks.length ? 'PASS april-remain-unit' : 'FAIL april-remain-unit');
  process.exit(passN === checks.length ? 0 : 1);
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
const WATCH = new Set([3, 20, 902, 904, 906, 908, 911, 1862, 1863, 1865, 10, 11, 15, 33]); // 第241轮：908 产物帧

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
    got.push({ id, uuid: b.readUInt16LE(8), code: b.readInt32LE(10), bodyLen: b.length - 14, d });
  });
  const send = async (id, o) => { const u = seq++; ws.send(frame(id, u, enc(id, o))); return u; };
  const clear = () => { got.length = 0; };
  return { ws, send, clear, got, opened, netError: () => netError };
}
const waitF = async (fn, ms = 5000) => {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) { const r = fn(); if (r) return r; await sleep(40); }
  return null;
};
const anyResp = (c, id, uuid) => c.got.find((f) => f.id === id && f.uuid === uuid);

const a = client(14900);
await a.opened;
if (a.netError()) { console.log('FAIL april-remain (ws connect error ' + HOST + ':' + PORT + ')'); process.exit(1); }
const checks = [];
const ck = (n, v) => checks.push([n, !!v]);

await a.send(1, { accId: 'test1' });
const uLogin = await a.send(3, { str: hero.id });
await waitF(() => a.got.length > 0);
await sleep(200);
ck('登录包 code=0', !!a.got.find((f) => f.id === 3 && f.uuid === uLogin && f.code === 0));

const IDs = [902, 904, 906, 908, 911, 1862, 1863, 1865];
const BODY = {
  902: { strValue: '1', intValue: 0 },
  904: { it1: -1, it2: 0 },
  906: { intValue: 0, strValue: '1' },
  908: { intValue: 1, strValue: '1' },
  911: null,
  1862: { it: 3 },
  1863: null,
  1865: { intValue: 1, strValue: '1' },
};
for (const id of IDs) {
  a.clear();
  const u = await a.send(id, BODY[id]);
  const f = await waitF(() => anyResp(a, id, u));
  ck(id + ' 有回帧', !!f);
  if (!f) continue;
  ck(id + ' code=0', f.code === 0);
  if (TABLE === 'old') { ck(id + ' OLD 空 ack', f.bodyLen === 0); continue; }
  if (id === 902) ck('902 strs 非空', Array.isArray(f.d?.strs) && f.d.strs.length >= 1);
  if (id === 904) ck('904 strs 非空', Array.isArray(f.d?.strs) && f.d.strs.length >= 1);
  if (id === 906) ck('906 it=0', Number(f.d?.it) === 0);
  // 第241轮：908 真实化——ack 仍是空帧，产物走货币/背包帧（备料副本下应成功）
  if (id === 908) ck('908 产物货币帧', await waitF(() => a.got.some((g) => g.id === 15 || g.id === 11 || g.id === 10 || g.id === 33), 2000) !== null);
  if (id === 911) ck('911 FundInfo.list 非空', Array.isArray(f.d?.list) && f.d.list.length >= 1);
  if (id === 1862) ck('1862 strs=3（batch28c AC-009：无币回负码帧也算有回帧，strs 只在 code=0 时断言）', f.code < 0 || (Array.isArray(f.d?.strs) && f.d.strs.length === 3));
  if (id === 1863) ck('1863 list 非空', Array.isArray(f.d?.list) && f.d.list.length >= 1);
  if (id === 1865) ck('1865 strValue 回显', String(f.d?.strValue) === '1');
}

// 反例：908 未知 id 必须 code<0（HOT）
if (TABLE === 'hot') {
  a.clear();
  const u = await a.send(908, { intValue: 1, strValue: '999999' });
  const f = await waitF(() => anyResp(a, 908, u));
  ck('908 未知 id 失败', !!f && f.code < 0);
  a.clear();
  const u2 = await a.send(1862, { it: 10 });
  const f2 = await waitF(() => anyResp(a, 1862, u2));
  ck('1862 十连 strs=10（batch28c AC-009：无币回负码即真拒绝，不再假成功回 10 条）', !!f2 && (f2.code < 0 || (Array.isArray(f2.d?.strs) && f2.d.strs.length === 10)));
}

ck('全程无 S2C_20 错误帧', !a.got.some((f) => f.id === 20 && f.code !== 0));

let passN = 0;
for (const [n, v] of checks) { if (v) passN++; }
for (const [n, v] of checks) console.log((v ? '  ok ' : 'FAIL ') + n);
console.log('e2e ' + passN + '/' + checks.length + ' (' + TABLE + ')');
console.log(passN === checks.length ? 'PASS april-remain-' + TABLE : 'FAIL april-remain-' + TABLE);
a.ws.close();
process.exit(passN === checks.length ? 0 : 1);
