// tools/check-wyhd.mjs - 第 116 轮 外域活动 WYHD 族 1571/1576/1579/1587 验证（只读、可复跑）
// 用法：
//   node tools/check-wyhd.mjs --unit                              纯逻辑单测（无需服务）
//   TABLE=hot PORT=9106 WORLD_FILE=/workspace/.tmp/.../world.json node tools/check-wyhd.mjs
// 客户端消费者：client-hot/WYHDSignDlg.ts / WYHDPassDlg.ts / WYHDDailyDlg.ts / WYHDZunXiangDlg.ts
//   四个纯读查询；time/endTime/hdEndTime 为绝对毫秒；所有重复字段非空且红点不亮。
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
  const { signPayload, passPayload, dailyPayload, zunxiangPayload } = await import('../server/src/modules/shared/activity/wyhd.ts');
  const checks = [];
  const ck = (n, c) => checks.push([n, !!c]);
  const s = signPayload(), p = passPayload(), d = dailyPayload(), z = zunxiangPayload(1);
  ck('sign.loginDays>=1', Number(s.loginDays) >= 1);
  ck('sign.difday 配 WYHDSignData.id', Number(s.difday) >= 1);
  ck('sign.awards 非空', (s.awards ?? []).length >= 1);
  ck('sign.awards state!=2', (s.awards ?? []).every((x) => x.state !== 2));
  ck('sign.leiJiAwards 非空', (s.leiJiAwards ?? []).length >= 1);
  ck('sign.leiJiAwards state!=2', (s.leiJiAwards ?? []).every((x) => x.state !== 2));
  ck('sign.hdEndTime 绝对毫秒', Number(s.hdEndTime) > 1e12);
  ck('pass.status=0', p.status === 0);
  ck('pass.list 非空', (p.list ?? []).length >= 1);
  ck('pass.list it2!=1', (p.list ?? []).every((x) => x.it2 !== 1));
  ck('pass.period=1', p.period === 1);
  ck('pass.time 绝对毫秒', Number(p.time) > 1e12);
  ck('daily.list 非空', (d.list ?? []).length >= 1);
  ck('daily.list id 非空', (d.list ?? []).every((x) => String(x.id ?? '') !== ''));
  ck('daily.list status!=2', (d.list ?? []).every((x) => x.status !== 2));
  ck('daily.endTime 绝对毫秒', Number(d.endTime) > 1e12);
  ck('daily.poolNum=0', d.poolNum === 0);
  ck('zun.list 非空', (z.list ?? []).length >= 1);
  ck('zun.intValue=1', z.list[0].intValue === 1);
  ck('zun.intValue2=-1 未购', z.list[0].intValue2 === -1);
  const pass = checks.filter(([, v]) => v).length;
  for (const [n, v] of checks) console.log((v ? '  ok ' : 'FAIL ') + n);
  console.log('unit ' + pass + '/' + checks.length);
  console.log(pass === checks.length ? 'PASS wyhd-unit' : 'FAIL wyhd-unit');
  process.exit(pass === checks.length ? 0 : 1);
}

const root = protobuf.loadSync(DIR + 'gamepb.proto');
const msgmap = JSON.parse(readFileSync(DIR + 'msgmap.json', 'utf8'));
const world = JSON.parse(readFileSync(WORLD, 'utf8'));
const hero = world.players.find((p) => p.accountId === 'test1');
if (!hero) { console.log('FAIL wyhd (missing test1 in ' + WORLD + ')'); process.exit(1); }

const frame = (id, uuid, body) => {
  const b = Buffer.alloc(8 + body.length);
  b.writeInt16LE(body.length + 6, 0); b.writeInt16LE(3, 2); b.writeInt16LE(id, 4); b.writeInt16LE(uuid, 6);
  Buffer.from(body).copy(b, 8); return b;
};
const enc = (id, o) => { const n = msgmap.req[String(id)]; if (!n || o === null) return Buffer.alloc(0); const t = root.lookupType(n); return Buffer.from(t.encode(t.fromObject(o)).finish()); };
const dec = (id, buf) => { const n = msgmap.resp[String(id)]; if (!n) return null; const t = root.lookupType(n); return t.toObject(t.decode(buf), { longs: Number, defaults: false }); };
const WATCH = new Set([1571, 1576, 1579, 1587]);
function client() {
  const ws = new WebSocket('ws://' + HOST + ':' + PORT);
  let seq = 1570; let netError = false;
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
const resp = (c, id, uuid) => c.got.find((f) => f.id === id && f.uuid === uuid && f.code === 0);

const a = client();
await a.opened;
if (a.netError()) { console.log('FAIL wyhd (ws connect error ' + HOST + ':' + PORT + ')'); process.exit(1); }
const checks = [];
const ck = (n, v) => checks.push([n, !!v]);

await a.send(1, { accId: 'test1' });
await a.send(3, { str: hero.id });
await waitF(() => a.got.length > 0);
await sleep(150);

// 1571 签到面板
a.clear(); let u = await a.send(1571, null); let f = await waitF(() => resp(a, 1571, u));
ck('1571 QDInfo.loginDays', Number(f?.d?.loginDays) >= 1);
ck('1571 awards 非空', (f?.d?.awards ?? []).length >= 1);
ck('1571 leiJiAwards 非空', (f?.d?.leiJiAwards ?? []).length >= 1);
ck('1571 hdEndTime 毫秒', Number(f?.d?.hdEndTime) > 1e12);
// 1576 战令
a.clear(); u = await a.send(1576, null); f = await waitF(() => resp(a, 1576, u));
ck('1576 list 非空', (f?.d?.list ?? []).length >= 1);
ck('1576 status=0', f?.d?.status === 0);
ck('1576 time 毫秒', Number(f?.d?.time) > 1e12);
// 1579 每日试炼
a.clear(); u = await a.send(1579, null); f = await waitF(() => resp(a, 1579, u));
ck('1579 list 非空', (f?.d?.list ?? []).length >= 1);
ck('1579 endTime 毫秒', Number(f?.d?.endTime) > 1e12);
ck('1579 poolNum=0', f?.d?.poolNum === 0);
// 1587 尊享
a.clear(); u = await a.send(1587, { it: 1 }); f = await waitF(() => resp(a, 1587, u));
ck('1587 list 非空', (f?.d?.list ?? []).length >= 1);
ck('1587 intValue=1', f?.d?.list?.[0]?.intValue === 1);
ck('1587 intValue2=-1', f?.d?.list?.[0]?.intValue2 === -1);

const pass = checks.filter(([, v]) => v).length;
for (const [n, v] of checks) console.log((v ? '  ok ' : 'FAIL ') + n);
console.log('TABLE=' + TABLE + ' HOST=' + HOST + ':' + PORT + ' checks ' + pass + '/' + checks.length);
const ok = pass === checks.length && !a.netError();
console.log(ok ? 'PASS wyhd' : 'FAIL wyhd');
a.ws.close();
process.exit(ok ? 0 : 1);
