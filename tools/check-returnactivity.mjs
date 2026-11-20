// tools/check-returnactivity.mjs - 第 107 轮 ReturnActivity/HuiGui 族 1331/1336/1340/1344/1349 验证（只读、可复跑）
// 用法：
//   node tools/check-returnactivity.mjs --unit                        纯逻辑单测（无需服务）
//   TABLE=hot PORT=9106 WORLD_FILE=/workspace/.tmp/.../world.json node tools/check-returnactivity.mjs
// 客户端消费者：client-hot/ReturnActivityManager.ts / ReturnActivityDlg / LBView / DHView / YJView
//   1331 -> IntStr2Msg{intValue:形态,strValue/strValue2:绝对毫秒}
//   1336 {it:1|2} -> TuanBenGiftResp{gift:[{it1:配置id,it2:状态,it3:已购}]}（gift 非空）
//   1340 -> NewYearInfo{huodongdata:[{strValue:配置id,intValue:已购}],ydAllcount>0}
//   1344 -> IntMsg{it:0}（0=活动已开启；GuideManager 靠它移除引导）
//   1349 -> Int3Msg{it1:进度,it2:目标,it3:可领}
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
  const { hgStatePayload, hgGiftPayload, hgNewYearPayload, hgStartType, hgInvitePayload } = await import('../server/src/returnactivity.ts');
  const checks = [];
  const ck = (n, c) => checks.push([n, !!c]);
  const NOW = 1760000000000;
  const st = hgStatePayload(NOW);
  ck('1331 intValue=1', st.intValue === 1);
  ck('1331 strValue 绝对毫秒(13位)', /^\d{13}$/.test(st.strValue) && Number(st.strValue) === 1759075200000);
  ck('1331 strValue2 > strValue', Number(st.strValue2) > Number(st.strValue));
  ck('1331 strValue2=huiguiEndDate*1000', Number(st.strValue2) === 1760198399000);
  const g1 = hgGiftPayload(1, NOW), g2 = hgGiftPayload(2, NOW);
  ck('1336 type 跟随 it', g1.type === 1 && g2.type === 2);
  ck('1336 gift 非空', g1.gift.length > 0 && g2.gift.length > 0);
  ck('1336 gift[0].it2=2 免费档', g1.gift[0].it2 === 2);
  ck('1336 gift it1/it2/it3 字段齐', g1.gift.every((x) => Number.isInteger(x.it1) && Number.isInteger(x.it2) && Number.isInteger(x.it3)));
  ck('1336 endTime 毫秒', Number(g1.endTime) > 1e12);
  const ny = hgNewYearPayload({ items: [{ tempId: 'I0120020', count: 12 }], hgAct: {} }, NOW);
  ck('1340 huodongdata 非空且 strValue=配置id', ny.huodongdata.length > 0 && ny.huodongdata.every((x) => x.strValue && Number.isInteger(x.intValue)));
  ck('1340 ydAllcount = 背包里真实货币数（I0120020）', ny.ydAllcount === 12);
  ck('1340 已购数来自 p.hgAct.dh（无记录=0）', ny.huodongdata.every((x) => x.intValue === 0) && ny.ydcount === 0);
  ck('1340 hdEndTime 毫秒', Number(ny.hdEndTime) > 1e12);
  ck('1344 it=0 已开启', hgStartType() === 0);
  const iv = hgInvitePayload();
  ck('1349 it2>0 目标', iv.it2 > 0);
  ck('1349 it1/it3=0 只读', iv.it1 === 0 && iv.it3 === 0);
  const pass = checks.filter(([, v]) => v).length;
  for (const [n, v] of checks) console.log((v ? '  ok ' : 'FAIL ') + n);
  console.log('unit ' + pass + '/' + checks.length);
  console.log(pass === checks.length ? 'PASS returnactivity-unit' : 'FAIL returnactivity-unit');
  process.exit(pass === checks.length ? 0 : 1);
}

// ---- 端到端 ----
const root = protobuf.loadSync(DIR + 'gamepb.proto');
const msgmap = JSON.parse(readFileSync(DIR + 'msgmap.json', 'utf8'));
const world = JSON.parse(readFileSync(WORLD, 'utf8'));
const hero = world.players.find((p) => p.accountId === 'test1');
if (!hero) { console.log('FAIL returnactivity (missing test1 in ' + WORLD + ')'); process.exit(1); }

const frame = (id, uuid, body) => {
  const b = Buffer.alloc(8 + body.length);
  b.writeInt16LE(body.length + 6, 0); b.writeInt16LE(3, 2); b.writeInt16LE(id, 4); b.writeInt16LE(uuid, 6);
  Buffer.from(body).copy(b, 8); return b;
};
const enc = (id, o) => { const n = msgmap.req[String(id)]; if (!n || o === null) return Buffer.alloc(0); const t = root.lookupType(n); return Buffer.from(t.encode(t.fromObject(o)).finish()); };
const dec = (id, buf) => { const n = msgmap.resp[String(id)]; if (!n) return null; const t = root.lookupType(n); return t.toObject(t.decode(buf), { longs: Number, defaults: false }); };
const WATCH = new Set([1331, 1336, 1340, 1344, 1349]);
function client(tag) {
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

const a = client('A');
await a.opened;
if (a.netError()) { console.log('FAIL returnactivity (ws connect error ' + HOST + ':' + PORT + ')'); process.exit(1); }
const checks = [];
const ck = (n, v) => checks.push([n, !!v]);

await a.send(1, { accId: 'test1' });
await a.send(3, { str: hero.id });
await waitF(() => a.got.length > 0);
await sleep(150);

// 1331 活动总状态（绝对毫秒）
a.clear(); await a.send(1331, null);
const d1331 = await waitF(() => resps(a, 1331)[0]?.d);
ck('1331 resp IntStr2Msg', !!d1331);
ck('1331 intValue=1', d1331?.intValue === 1);
ck('1331 strValue ms', Number(d1331?.strValue) > 1e12);
ck('1331 strValue2 > strValue', Number(d1331?.strValue2) > Number(d1331?.strValue));

// 1336 礼包面板（it=1 货币档 / it=2 充值档）
a.clear(); await a.send(1336, { it: 1 });
const d1336a = await waitF(() => resps(a, 1336)[0]?.d);
ck('1336 it=1 resp TuanBenGiftResp', !!d1336a && d1336a.type === 1);
ck('1336 gift 非空', (d1336a?.gift ?? []).length > 0);
ck('1336 gift 字段齐 it1/it2/it3', (d1336a?.gift ?? []).every((x) => Number.isInteger(x.it1) && Number.isInteger(x.it2) && Number.isInteger(x.it3)));
a.clear(); await a.send(1336, { it: 2 });
const d1336b = await waitF(() => resps(a, 1336)[0]?.d);
ck('1336 it=2 type=2', d1336b?.type === 2);

// 1340 兑换面板
a.clear(); await a.send(1340, null);
const d1340 = await waitF(() => resps(a, 1340)[0]?.d);
ck('1340 resp NewYearInfo', !!d1340);
ck('1340 huodongdata 非空', (d1340?.huodongdata ?? []).length > 0);
ck('1340 ydAllcount 是数字（真读背包货币）', typeof d1340?.ydAllcount === 'number');

// 1344 活动开关 it=0
a.clear(); await a.send(1344, null);
const d1344 = await waitF(() => resps(a, 1344)[0]?.d);
ck('1344 resp IntMsg', !!d1344);
ck('1344 it=0 已开启', d1344?.it === 0);

// 1349 引流进度
a.clear(); await a.send(1349, null);
const d1349 = await waitF(() => resps(a, 1349)[0]?.d);
ck('1349 resp Int3Msg', !!d1349);
ck('1349 it2>0 目标', (d1349?.it2 ?? 0) > 0);
ck('1349 it3=0 只读', d1349?.it3 === 0);

const pass = checks.filter(([, v]) => v).length;
for (const [n, v] of checks) console.log((v ? '  ok ' : 'FAIL ') + n);
console.log('TABLE=' + TABLE + ' HOST=' + HOST + ':' + PORT + ' checks ' + pass + '/' + checks.length);
const ok = pass === checks.length && !a.netError();
console.log(ok ? 'PASS returnactivity' : 'FAIL returnactivity');
a.ws.close();
process.exit(ok ? 0 : 1);
