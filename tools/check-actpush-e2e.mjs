// tools/check-actpush-e2e.mjs — 第 189 轮 Batch-A6 的端到端探针（真服、真帧、真解码）。
// 用法：TABLE=hot PORT=9106 WORLD_FILE=/workspace/.tmp/r189/w-a6-hot.json node tools/check-actpush-e2e.mjs
// 口径：只走真实 C2S 触发（登录握手 / 1581 领日常 / 1583 领探险），断言服务端在真实事件点推上来的
// S2C 帧能被 defaults:false 解出客户端直读字段；不造帧、不 mock。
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
if (!ME) { console.log('FAIL a6 (missing test1 in ' + WORLD + ')'); process.exit(1); }

const WATCH = new Set([4, 49, 1575, 1580, 1584, 1586, 1581, 1583]);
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
let seq = 5400;
const got = [];
let resolveOpen; const opened = new Promise((r) => { resolveOpen = r; });
ws.on('open', () => resolveOpen());
ws.on('error', () => resolveOpen());
ws.on('message', (raw) => {
  const b = Buffer.from(raw); const id = b.readUInt16LE(6);
  if (!WATCH.has(id)) return;
  let d = null; try { d = b.length > 14 ? dec(id, b.subarray(14)) : null; } catch { d = null; }
  got.push({ id, code: b.readInt32LE(10), d });
});
await opened;
const send = async (id, o, wait = 160) => { ws.send(frame(id, seq++, enc(id, o))); await sleep(wait); };
const clear = () => { got.length = 0; };
const frames = (id) => got.filter((x) => x.id === id);
const waitFrame = async (id, ms = 4000) => {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) { const f = frames(id); if (f.length) return f[f.length - 1]; await sleep(40); }
  return null;
};
const checks = [];
const ck = (n, v) => { checks.push([n, !!v]); console.log((v ? 'ok   ' : 'FAIL ') + n); };

/* ---------------------------------------------------------------- ① 登录 → S2C_4 首充状态（修死值） */
await send(1, { accId: 'test1' });
await send(3, { str: ME.id });
await sleep(900);
const f4 = await waitFrame(4, 3000);
const ext = f4 && f4.d ? f4.d : null;
ck('S2C_4 登录载荷到达', !!ext);
const scs = ext && Array.isArray(ext.shouChongStatus) ? ext.shouChongStatus : null;
ck('shouChongStatus 是 3 行（3 个页签，原死值只有 2 行）', !!scs && scs.length === 3);
ck('shouChongStatus 每行 str 非空且命中 GiftData type=4（201/202/203）',
  !!scs && scs.length === 3 && scs.every((r) => String(r.str) === '201' || String(r.str) === '202' || String(r.str) === '203'));
ck('shouChongStatus 每行 ints 是 3 槽（原死值只有 1 槽）',
  !!scs && scs.every((r) => Array.isArray(r.ints) && r.ints.length === 3));
ck('shouChongStatus 未购买时 ints 全 -1（客户端据此隐藏按钮，不读 price）',
  !!scs && scs.every((r) => (r.ints || []).every((v) => Number(v) === -1)));
if (TABLE === 'hot') {
  const tbc = ext && Array.isArray(ext.tbcShouChongStatus) ? ext.tbcShouChongStatus : null;
  ck('HOT: tbcShouChongStatus 3 行且 str 命中 303000/303001/303002',
    !!tbc && tbc.length === 3 && tbc.every((r) => /^30300[0-2]$/.test(String(r.str))));
} else {
  ck('OLD: tbcShouChongStatus 不存在（旧表无该 tag）', !ext || ext.tbcShouChongStatus === undefined);
}

/* ---------------------------------------------------------------- ② 1575 入口 + 1586/1580 不发 */
const f1575 = await waitFrame(1575, 2000);
if (TABLE === 'hot') {
  ck('HOT: S2C_1575 到达且 it1 是 0/1 整数', !!f1575 && f1575.d && (Number(f1575.d.it1) === 0 || Number(f1575.d.it1) === 1));
  ck('当前活动窗口外 ⇒ it1=0（2026-11 晚于 endtime 1781539199）', !!f1575 && Number(f1575.d?.it1 ?? -1) === 0);
  ck('it1=0 时绝不发 1586 全量（客户端 initMaoXian 会 clear 掉空图）', frames(1586).length === 0);
  ck('it1=0 时绝不发 1580（避免点亮外域红点）', frames(1580).length === 0);
} else {
  ck('OLD: 无 1575（旧表 resp 缺失 ⇒ 一发就抛 no response type）', frames(1575).length === 0);
  ck('OLD: 无 1586 / 1580', frames(1586).length === 0 && frames(1580).length === 0);
}

/* ---------------------------------------------------------------- ③ 1581 领日常 → 1580 红点重算 */
clear();
await send(1581, { str: 'WY001' }, 500);
const f1581 = await waitFrame(1581, 2000);
ck('C2S_1581 有回帧（空 ack，客户端只判 code）', !!f1581);
if (TABLE === 'hot') {
  const f1580 = await waitFrame(1580, 2000);
  ck('HOT: 1581 领取后推 1580，id 是 WYHDDailyDayData 真实任务 id', !!f1580 && !!f1580.d && /^WY\d+$/.test(String(f1580.d.id ?? '')));
  ck('HOT: 1580.status ∈ {0 全领完, 2 还可领}（禁止其他值）',
    !!f1580 && (Number(f1580.d?.status) === 0 || Number(f1580.d?.status) === 2));
  ck('HOT: 1580.list 是空 repeated（客户端不读，不造进度）', !!f1580 && (!f1580.d.list || f1580.d.list.length === 0));
} else {
  ck('OLD: 无 1580（旧表无 resp）', frames(1580).length === 0);
}

/* ---------------------------------------------------------------- ④ 1583 领探险 → 1584 单行（顺序敏感） */
clear();
await send(1583, { str: 'WY00001' }, 500);
const f1583 = await waitFrame(1583, 2000);
if (TABLE === 'hot') {
  ck('C2S_1583 回 IdMsg{str:WY00001}', !!f1583 && !!f1583.d && String(f1583.d.str) === 'WY00001');
  const f1584 = await waitFrame(1584, 2000);
  ck('HOT: 1583 领取后推 1584，id == WY00001（必须已在 1586 全量里，否则客户端静默丢弃）',
    !!f1584 && String(f1584.d?.id) === 'WY00001');
  ck('HOT: 1584.status=3 已领（领取台账 p.wyhd.adv 真实写入）', !!f1584 && Number(f1584.d?.status) === 3);
  ck('HOT: 1584.list[0].it2 有值（renderBottomItem 无守卫读 list[0].it2）',
    !!f1584 && Array.isArray(f1584.d?.list) && f1584.d.list.length >= 1 && f1584.d.list[0].it2 !== undefined);
  // 反例：ignore=1 的行客户端 getMapData 直接跳过，不得为其推 1584
  clear();
  await send(1583, { str: 'WY00007a' }, 500);
  ck('HOT: ignore=1 行（WY00007a）不推 1584', (await waitFrame(1584, 1200)) === null);
} else {
  // 旧表 1583 连 req/resp 类型都没有：必须回 14 字节空 ack（code=0、无 body），否则客户端回调永远等不到。
  ck('OLD: C2S_1583 回空 ack（旧表无 1583 类型，send 会丢帧）', !!f1583 && f1583.code === 0 && !f1583.d);
  ck('OLD: 无 1584（旧表无 resp）', frames(1584).length === 0);
}

const bad = checks.filter(([, v]) => !v);
console.log('---');
console.log('A6 e2e[' + TABLE + '] ' + (checks.length - bad.length) + '/' + checks.length + ' PASS');
try { ws.close(); } catch { /* ignore */ }
process.exit(bad.length ? 1 : 0);
