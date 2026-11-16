// tools/check-teamfbactivity.mjs - 第 108 轮 TeamFbActivityManager 族 2141/2143/2145/2147 验证（只读红点、可复跑）
// 用法：
//   node tools/check-teamfbactivity.mjs --unit                          纯逻辑单测（无需服务）
//   TABLE=hot PORT=9106 WORLD_FILE=/workspace/.tmp/.../world.json node tools/check-teamfbactivity.mjs
// 客户端消费者：client-hot/TeamFbActivityManager.ts（addEvent 2141/2143/2147；sendMsgCallBack 2145）
//   2141 -> QDInfo{awards:[{qdIndex,state}]}       state!=2 -> 签到红点灭
//   2143 -> RobotAccepttask{robotTask:[{status}]}  status!=2 -> 任务红点灭
//   2145 {it:0|1} -> IntStrMsgList{list:[{strValue,intValue}]} 必须 code 0
//   2147 -> FundInfo{list:[{it1,it2,it3}]}         it2!=1 -> 通行证红点灭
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

// ---- 纯逻辑单测 ----
if (UNIT) {
  const { teamFbSignPayload, teamFbTaskPayload, teamFbGiftPayload, teamFbFundPayload } = await import('../server/src/teamfbactivity.ts');
  const checks = [];
  const ck = (n, c) => checks.push([n, !!c]);
  const sg = teamFbSignPayload();
  ck('2141 awards 非空', sg.awards.length > 0);
  ck('2141 awards[].state!=2 红点灭', sg.awards.every((x) => x.state !== 2));
  ck('2141 awards qdIndex/state 字段齐', sg.awards.every((x) => Number.isInteger(x.qdIndex) && Number.isInteger(x.state)));
  ck('2141 hdEndTime 毫秒', Number(sg.hdEndTime) > 1e12);
  const tk = teamFbTaskPayload();
  ck('2143 robotTask 非空', tk.robotTask.length > 0);
  ck('2143 robotTask[].status!=2 红点灭', tk.robotTask.every((x) => x.status !== 2));
  ck('2143 robotTask[].list 非空(Int2Msg)', tk.robotTask.every((x) => x.list.length > 0 && x.list.every((y) => Number.isInteger(y.it1) && Number.isInteger(y.it2))));
  const g0 = teamFbGiftPayload(0), g1 = teamFbGiftPayload(1);
  ck('2145 list 非空', g0.list.length > 0 && g1.list.length > 0);
  ck('2145 list[].strValue/intValue 字段齐', g0.list.every((x) => String(x.strValue) !== '' && Number.isInteger(x.intValue)));
  ck('2145 hdEndTime 毫秒', Number(g0.hdEndTime) > 1e12);
  const fd = teamFbFundPayload();
  ck('2147 list 非空', fd.list.length > 0);
  ck('2147 list[].it2!=1 红点灭', fd.list.every((x) => x.it2 !== 1));
  ck('2147 list it1/it2/it3 字段齐', fd.list.every((x) => Number.isInteger(x.it1) && Number.isInteger(x.it2) && Number.isInteger(x.it3)));
  const pass = checks.filter(([, v]) => v).length;
  for (const [n, v] of checks) console.log((v ? '  ok ' : 'FAIL ') + n);
  console.log('unit ' + pass + '/' + checks.length);
  console.log(pass === checks.length ? 'PASS teamfbactivity-unit' : 'FAIL teamfbactivity-unit');
  process.exit(pass === checks.length ? 0 : 1);
}

// ---- 端到端 ----
const root = protobuf.loadSync(DIR + 'gamepb.proto');
const msgmap = JSON.parse(readFileSync(DIR + 'msgmap.json', 'utf8'));
const world = JSON.parse(readFileSync(WORLD, 'utf8'));
const hero = world.players.find((p) => p.accountId === 'test1');
if (!hero) { console.log('FAIL teamfbactivity (missing test1 in ' + WORLD + ')'); process.exit(1); }

const frame = (id, uuid, body) => {
  const b = Buffer.alloc(8 + body.length);
  b.writeInt16LE(body.length + 6, 0); b.writeInt16LE(3, 2); b.writeInt16LE(id, 4); b.writeInt16LE(uuid, 6);
  Buffer.from(body).copy(b, 8); return b;
};
const enc = (id, o) => { const n = msgmap.req[String(id)]; if (!n || o === null) return Buffer.alloc(0); const t = root.lookupType(n); return Buffer.from(t.encode(t.fromObject(o)).finish()); };
const dec = (id, buf) => { const n = msgmap.resp[String(id)]; if (!n) return null; const t = root.lookupType(n); return t.toObject(t.decode(buf), { longs: Number, defaults: false }); };
const WATCH = new Set([2141, 2143, 2145, 2147]);
function client() {
  const ws = new WebSocket('ws://' + HOST + ':' + PORT);
  let seq = 900; let netError = false;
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
  const send = async (id, o) => { ws.send(frame(id, seq++, enc(id, o))); };
  const clear = () => { got.length = 0; };
  return { ws, send, clear, got, opened, netError: () => netError };
}
const waitF = async (fn, ms = 3000) => {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) { const r = fn(); if (r) return r; await sleep(40); }
  return null;
};
const resps = (c, id) => c.got.filter((f) => f.id === id && f.uuid !== 0 && f.code === 0);

const a = client();
await a.opened;
if (a.netError()) { console.log('FAIL teamfbactivity (ws connect error ' + HOST + ':' + PORT + ')'); process.exit(1); }
const checks = [];
const ck = (n, v) => checks.push([n, !!v]);

await a.send(1, { accId: 'test1' });
await a.send(3, { str: hero.id });
await waitF(() => a.got.length > 0);
await sleep(150);

// 2141 签到红点
a.clear(); await a.send(2141, null);
const d2141 = await waitF(() => resps(a, 2141)[0]?.d);
ck('2141 resp QDInfo', !!d2141);
ck('2141 awards 非空', (d2141?.awards ?? []).length > 0);
ck('2141 awards[].state 齐且非2', (d2141?.awards ?? []).length > 0 && (d2141?.awards ?? []).every((x) => Number.isInteger(x.state) && x.state !== 2));

// 2143 任务红点
a.clear(); await a.send(2143, null);
const d2143 = await waitF(() => resps(a, 2143)[0]?.d);
ck('2143 resp RobotAccepttask', !!d2143);
ck('2143 robotTask 非空', (d2143?.robotTask ?? []).length > 0);
ck('2143 robotTask[].status 齐且非2', (d2143?.robotTask ?? []).length > 0 && (d2143?.robotTask ?? []).every((x) => Number.isInteger(x.status) && x.status !== 2));

// 2145 礼包红点（it=0 货币档 / it=1 充值档，必须 code 0）
a.clear(); await a.send(2145, { it: 0 });
const d2145a = await waitF(() => resps(a, 2145)[0]?.d);
ck('2145 it=0 resp IntStrMsgList', !!d2145a);
ck('2145 list 非空', (d2145a?.list ?? []).length > 0);
a.clear(); await a.send(2145, { it: 1 });
const d2145b = await waitF(() => resps(a, 2145)[0]?.d);
ck('2145 it=1 resp code0', !!d2145b && (d2145b?.list ?? []).length > 0);

// 2147 通行证红点
a.clear(); await a.send(2147, null);
const d2147 = await waitF(() => resps(a, 2147)[0]?.d);
ck('2147 resp FundInfo', !!d2147);
ck('2147 list 非空', (d2147?.list ?? []).length > 0);
ck('2147 list[].it2 齐且非1', (d2147?.list ?? []).length > 0 && (d2147?.list ?? []).every((x) => Number.isInteger(x.it2) && x.it2 !== 1));

const pass = checks.filter(([, v]) => v).length;
for (const [n, v] of checks) console.log((v ? '  ok ' : 'FAIL ') + n);
console.log('TABLE=' + TABLE + ' HOST=' + HOST + ':' + PORT + ' checks ' + pass + '/' + checks.length);
const ok = pass === checks.length && !a.netError();
console.log(ok ? 'PASS teamfbactivity' : 'FAIL teamfbactivity');
a.ws.close();
process.exit(ok ? 0 : 1);
