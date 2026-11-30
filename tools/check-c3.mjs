// tools/check-c3.mjs - 第 189 轮 Batch-C3：1011/2095/2097/571/611/612/543 端到端探针
// 用法：TABLE=hot PORT=9106 WORLD_FILE=... node tools/check-c3.mjs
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
if (!ME) { console.log('FAIL c3 (missing test1 in ' + WORLD + ')'); process.exit(1); }

const WATCH = new Set([1, 3, 4, 10, 15, 20, 49, 199, 543, 571, 574, 611, 612, 1010, 1011, 2095, 2097]);
const frame = (id, uuid, body) => {
  const b = Buffer.alloc(8 + body.length);
  b.writeInt16LE(body.length + 6, 0); b.writeInt16LE(3, 2); b.writeInt16LE(id, 4); b.writeInt16LE(uuid, 6);
  Buffer.from(body).copy(b, 8); return b;
};
const enc = (id, o) => { const n = msgmap.req[String(id)]; if (!n || o === null) return Buffer.alloc(0); const t = root.lookupType(n); return Buffer.from(t.encode(t.fromObject(o)).finish()); };
const dec = (id, buf) => { const n = msgmap.resp[String(id)]; if (!n) return null; const t = root.lookupType(n); try { return t.toObject(t.decode(buf), { longs: Number, defaults: false }); } catch { return null; } };
function client() {
  const ws = new WebSocket('ws://' + HOST + ':' + PORT);
  let seq = 830; let netError = false; const got = [];
  let resolveOpen; const opened = new Promise((r) => { resolveOpen = r; });
  ws.on('open', () => resolveOpen());
  ws.on('error', () => { netError = true; resolveOpen(); });
  ws.on('message', (raw) => {
    const b = Buffer.from(raw); const id = b.readUInt16LE(6);
    if (!WATCH.has(id)) return;
    let d = null; try { d = b.length > 14 ? dec(id, b.subarray(14)) : null; } catch { d = null; }
    got.push({ id, uuid: b.readUInt16LE(8), code: b.readInt32LE(10), d, at: Date.now() });
  });
  const send = async (id, o) => { ws.send(frame(id, seq++, enc(id, o))); await sleep(45); };
  const clear = () => { got.length = 0; };
  const close = () => { try { ws.close(); } catch {} };
  return { ws, send, clear, got, opened, netError: () => netError, close };
}
const checks = [];
const ck = (n, v) => checks.push([n, !!v]);
const frames = (c, id) => c.got.filter((x) => x.id === id);
const lastOf = (c, id) => { const f = frames(c, id); return f.length ? f[f.length - 1] : null; };
const waitFrame = async (c, id, ms = 3500) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { const f = lastOf(c, id); if (f) return f; await sleep(40); } return null; };
const waitAck = async (c, id, code, ms = 3500) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { const f = frames(c, id).find((x) => x.code === code); if (f) return f; await sleep(40); } return null; };

const c = client();
await c.opened;
if (c.netError()) { console.log('FAIL c3 (ws connect error ' + HOST + ':' + PORT + ')'); process.exit(1); }
await c.send(1, { accId: 'test1' });
await c.send(3, { str: ME.id });
// r314 Stage 1：S2C_49 改为冷启动门控 —— 探针需先模拟客户端冷启动标记（C2S_1344）再取 49 帧。
if (TABLE === 'hot') await c.send(1344, null);
await sleep(2100); // 612 snapshot timer at +1500ms

// 篝火随 S2C_49 VersionInfo 下发（两个 verNum 条目都要有 gouhuoSkill），不是 S2C_4。
// 必须在任何 c.clear() 之前取，否则登录期帧已被清空。
const bons = frames(c, 49).flatMap((f) => (f.d?.versionDataList ?? []).map((v) => v?.verDataInfo?.gouHuoInfo)).filter(Boolean);

// 612 login snapshot (both tables have resp only)
const snap = frames(c, 612);
ck('612 登录快照非空', snap.length > 0);
ck('612 每行 id 非空且 list 恒 1 行', snap.length > 0 && snap.every((x) => x.d?.id && Array.isArray(x.d?.list) && x.d.list.length === 1));

// 611 claim: fixture has no progress -> reject code -2
c.clear();
const taskId = snap[0]?.d?.id ?? 'MX00001';
await c.send(611, { str: taskId });
const claim = await waitFrame(c, 611);
ck('611 未达可领态返回 code=-2', claim?.code === -2);
ck('611 未知任务返回 code=-1', await (async () => { c.clear(); await c.send(611, { str: 'MX-NOT-EXIST' }); return (await waitFrame(c, 611))?.code === -1; })());

// 571 bonfire upgrade: fresh state lacks exp -> reject; payload always non-empty in login
c.clear();
await c.send(571, { it: TABLE === 'hot' ? 0 : 0 });
const bon = await waitFrame(c, 571);
ck('571 经验不足返回 code=-1', bon?.code === -1);
// pushVersionInfo 带 !isHot() 早退，OLD 表根本没有 S2C_49，只能在 HOT 分支断言。
if (TABLE === 'hot') {
  ck('登录 S2C_49.gouHuoInfo 两个版本条目均带非空 gouhuoSkill', bons.length >= 2 && bons.every((b) => Array.isArray(b.gouhuoSkill) && b.gouhuoSkill.length > 0));
}

// 543 ack only (never ctx.send 543)
c.clear();
await c.send(543, { str: 'men-c3-test' });
const brk = await waitFrame(c, 543);
// ack 帧总长恰好 14 字节（buildS2C 空载荷），d 恒 null，只能按 code 断言。
ck('543 打断采集 code=0 且无业务体', brk?.code === 0 && brk?.d == null);
ck('543 空 id 被拒 code=-1', await (async () => { c.clear(); await c.send(543, { str: '' }); return (await waitFrame(c, 543))?.code === -1; })());

if (TABLE === 'hot') {
  // 1011 collect and 1010 isCollect backfill
  c.clear();
  await c.send(1011, { intValue: 1, strValue: 'yb-mt-1', strValue2: 's1', strValue3: 'yb-1' });
  const collect = await waitFrame(c, 1011);
  ck('1011 收藏回包 strValue/intValue 正确', collect?.code === 0 && collect.d?.strValue === 'yb-mt-1' && collect.d?.intValue === 1);
  c.clear();
  await c.send(1010, { strValue: '', intValue: 0, intValue2: 0, intValue3: 0 });
  const recruit = await waitFrame(c, 1010);
  const row = recruit?.d?.list?.find((r) => r.teamId === 'yb-mt-1');
  ck('1010 对已收藏队回显 isCollect=1', row?.isCollect === 1);
  c.clear();
  await c.send(1011, { intValue: 0, strValue: 'yb-mt-1' });
  ck('1011 取消收藏回包 intValue=0', (await waitFrame(c, 1011))?.d?.intValue === 0);
  ck('1011 非法 intValue 被拒 code=-1', await (async () => { c.clear(); await c.send(1011, { intValue: 9, strValue: 'yb-mt-1' }); return (await waitFrame(c, 1011))?.code === -1; })());
  // 2097 status + S2C_199 follow-up
  c.clear();
  await c.send(2097, { intValue: 2, strValue: 'rb-tf-1' });
  const sw = await waitAck(c, 2097, 0);
  const p199 = await waitFrame(c, 199);
  ck('2097 code=0 且补推 199', !!sw && !!p199 && p199.d?.strValue === 'rb-tf-1' && p199.d?.intValue === 2);
  ck('2097 非法方案被拒 code=-1', await (async () => { c.clear(); await c.send(2097, { intValue: 99, strValue: 'rb-tf-1' }); return (await waitFrame(c, 2097))?.code === -1; })());
  // 2095 ack only
  c.clear();
  await c.send(2095, { intValue: 1, strValue: 'rb-tf-2', strValue2: 'fhjzc10001' });
  ck('2095 正常入队 code=0', !!(await waitAck(c, 2095, 0)));
  ck('2095 非法副本被拒 code=-1', await (async () => { c.clear(); await c.send(2095, { intValue: 1, strValue: 'rb-tf-2', strValue2: 'bad-map' }); return (await waitFrame(c, 2095))?.code === -1; })());
} else {
  // OLD table has no HOT-only req types; handlers must answer with empty ack
  for (const id of [1011, 2095, 2097]) {
    c.clear();
    await c.send(id, {});
    ck('OLD ' + id + ' 空 ack', (await waitFrame(c, id))?.code === 0);
  }
}

c.close();
const pass = checks.filter(([, v]) => v).length;
for (const [n, v] of checks) console.log((v ? '  ok ' : 'FAIL ') + n);
console.log('e2e ' + pass + '/' + checks.length);
console.log(pass === checks.length ? 'PASS c3' : 'FAIL c3');
process.exit(pass === checks.length ? 0 : 1);
