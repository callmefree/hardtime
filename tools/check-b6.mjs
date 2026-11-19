// tools/check-b6.mjs — 第 189 轮 Batch-B6：41 跨服握手 / 474 下单 / 476 确认 / 739 春节大奖 / 775·821·822·825 平台
// 用法：TABLE=hot PORT=9106 WORLD_FILE=/workspace/.tmp/r189/world.json node tools/check-b6.mjs
import WebSocket from 'ws';
import protobuf from 'protobufjs';
import { readFileSync } from 'node:fs';

const TABLE = process.env.TABLE === 'hot' ? 'hot' : 'old';
const DIR = TABLE === 'hot' ? 'proto/hot/' : 'proto/';
const PORT = Number(process.env.PORT ?? 9100);
const HOST = process.env.HOST ?? '127.0.0.1';
const WORLD = process.env.WORLD_FILE ?? 'server/data/world.json';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const root = protobuf.loadSync(DIR + 'gamepb.proto');
const msgmap = JSON.parse(readFileSync(DIR + 'msgmap.json', 'utf8'));
const world = JSON.parse(readFileSync(WORLD, 'utf8'));
const ME = world.players.find((p) => p.accountId === 'test1');
if (!ME) { console.log('FAIL b6 (missing test1 in ' + WORLD + ')'); process.exit(1); }

const WATCH = new Set([1, 3, 4, 41, 474, 476, 739, 775, 821, 822, 825]);
const frame = (id, uuid, body) => {
  const b = Buffer.alloc(8 + body.length);
  b.writeInt16LE(body.length + 6, 0); b.writeInt16LE(3, 2); b.writeInt16LE(id, 4); b.writeInt16LE(uuid, 6);
  Buffer.from(body).copy(b, 8); return b;
};
const enc = (id, o) => {
  const n = msgmap.req[String(id)];
  if (!n || o === null) return Buffer.alloc(0);
  const t = root.lookupType(n);
  try { return Buffer.from(t.encode(t.fromObject(o)).finish()); } catch { return Buffer.alloc(0); }
};
const dec = (id, buf) => {
  const n = msgmap.resp[String(id)];
  if (!n) return null;
  const t = root.lookupType(n);
  try { return t.toObject(t.decode(buf), { longs: Number, defaults: false }); } catch { return null; }
};

const ws = new WebSocket('ws://' + HOST + ':' + PORT);
let seq = 1300;
const got = [];
let resolveOpen; const opened = new Promise((r) => { resolveOpen = r; });
ws.on('open', () => resolveOpen());
ws.on('error', () => resolveOpen());
ws.on('message', (raw) => {
  const b = Buffer.from(raw); const id = b.readUInt16LE(6);
  if (!WATCH.has(id)) return;
  let d = null; try { d = b.length > 14 ? dec(id, b.subarray(14)) : null; } catch { d = null; }
  got.push({ id, uuid: b.readUInt16LE(8), code: b.readInt32LE(10), d, at: Date.now() });
});
await opened;
const send = async (id, o) => { ws.send(frame(id, seq++, enc(id, o))); await sleep(90); };
const clear = () => { got.length = 0; };
const frames = (id) => got.filter((x) => x.id === id);
const waitFrame = async (id, ms = 4000) => {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) { const f = frames(id); if (f.length) return f[f.length - 1]; await sleep(40); }
  return null;
};
const checks = [];
const ck = (n, v) => checks.push([n, !!v]);

await send(1, { accId: 'test1' });
await send(3, { str: ME.id });
await sleep(1200);

// ---- 41 跨服登录握手：两表都没有 resp 类型，只能 ack ----
clear();
await send(41, TABLE === 'hot'
  ? { accId: 'acc-cross', token: 'tok-should-not-persist', svrId: 's1', pid: 'p1', id: ME.id }
  : { strValue: 'acc-cross', strValue2: 'tok-should-not-persist', strValue3: 's1', intValue: 1, intValue2: 1, intValue3: 0 });
const f41 = await waitFrame(41);
ck('41 合法握手 code=0 且无载荷帧（两表无 resp）', f41?.code === 0 && f41?.d == null);
clear();
await send(41, TABLE === 'hot' ? { accId: '', token: '', svrId: '', pid: '', id: '' } : { strValue: '', intValue: 0 });
ck('41 非法握手被拒 code=-1', (await waitFrame(41))?.code === -1);

// ---- 474 充值下单：没有真实订单源时必须失败，绝不伪造订单号 ----
clear();
await send(474, { intValue: 2001, intValue2: 0, strValue: 'info-1', strValue2: 'sub-1', strValue3: 'pf-1' });
const f474 = await waitFrame(474);
ck('474 无订单源 code=-1（不伪造 orderId）', f474?.code === -1 && f474?.d == null);

// ---- 476 充值确认：两表 resp 都是 IdMsg，回执串必须非空 ----
clear();
await send(476, TABLE === 'hot'
  ? { intValue: 2001, intValue2: 0, intValue3: 1, strValue: 'info-1', strValue2: 'sub-1' }
  : { intValue: 2001, intValue2: 0, strValue: 'info-1', strValue2: 'sub-1' });
const f476 = await waitFrame(476);
ck('476 回 non-empty IdMsg.str code=0', f476?.code === 0 && String(f476?.d?.str ?? '').length > 0);
if (TABLE === 'hot') {
  clear();
  await send(476, { intValue: 2001, intValue2: 0, intValue3: 2, strValue: 'x', strValue2: 'y' });
  ck('476 HOT intValue3=2 被拒 code=-1', (await waitFrame(476))?.code === -1);
}

// ---- 739 春节大奖：list 必须非空且每行 strValue 非空 ----
clear();
await send(739, null);
const f739 = await waitFrame(739);
const list739 = f739?.d?.list ?? [];
ck('739 list 非空（真表 SpringZhuanPanPrizeData）', f739?.code === 0 && list739.length >= 1);
ck('739 每行 strValue 非空（客户端建 Map 用）', list739.length >= 1 && list739.every((r) => String(r.strValue ?? '').length > 0));
ck('739 hdEndTime 只在真实配置存在时出现', TABLE === 'hot' ? true : f739?.d?.hdEndTime === undefined);

// ---- 775 微信游戏圈：无解密器 ⇒ 必须失败而不是回空 str ----
clear();
await send(775, { encryptedData: 'ZW5j', iv: 'aXY=', sessionKey: 'c2s=' });
const f775 = await waitFrame(775);
ck(TABLE === 'hot' ? '775 无解密器 code=-1（不回空 str 让客户端 JSON.parse 崩）' : '775 OLD 空 ack code=0', TABLE === 'hot' ? f775?.code === -1 : f775?.code === 0);

// ---- 821 微信签名：无签名源 ⇒ 必须失败 ----
clear();
await send(821, {});
const f821 = await waitFrame(821);
ck(TABLE === 'hot' ? '821 无签名源 code=-1' : '821 OLD 空 ack code=0', TABLE === 'hot' ? f821?.code === -1 : f821?.code === 0);

// ---- 822 华为支付验签：只回执 it=1，不发奖扣费 ----
clear();
await send(822, { str1: 'sign', str2: 'purchase' });
const f822 = await waitFrame(822);
ck(TABLE === 'hot' ? '822 回执 it=1 code=0' : '822 OLD 空 ack code=0', TABLE === 'hot' ? (f822?.code === 0 && Number(f822?.d?.it ?? 0) === 1) : f822?.code === 0);
if (TABLE === 'hot') {
  clear();
  await send(822, { str1: '', str2: '' });
  ck('822 缺字段被拒 code=-1', (await waitFrame(822))?.code === -1);
}

// ---- 825 支付宝游戏圈：两表无 resp，只 ack ----
clear();
await send(825, { str: JSON.stringify({ a: 1 }) });
const f825 = await waitFrame(825);
ck('825 合法上报 code=0 且无载荷帧', f825?.code === 0 && f825?.d == null);

let pass = 0; let fail = 0;
for (const [n, v] of checks) { if (v) { pass++; console.log('  ok ' + n); } else { fail++; console.log('  FAIL ' + n); } }
console.log('checks ' + pass + '/' + checks.length);
ws.close();
console.log(fail === 0 ? 'PASS b6 (' + TABLE + ')' : 'FAIL b6 (' + TABLE + ')');
process.exit(fail === 0 ? 0 : 1);