// tools/check-mainmanager.mjs - 第 110 轮 MainManager 登录态查询族 699/941/1364/1366/1368 验证（只读、可复跑）
// 用法：
//   node tools/check-mainmanager.mjs --unit                          纯逻辑单测（无需服务）
//   TABLE=hot PORT=9106 WORLD_FILE=/workspace/.tmp/.../world.json node tools/check-mainmanager.mjs
// 客户端消费者：client-hot/NetClient.ts(699/1364/1366/1368) + HuanjingManager.ts/RedPointManager.ts(941)
//   699  -> WholeHuanHuaResp{huanHua:[{id,state}]}  state=0 Locked 不点假解锁
//   941  -> DreamPanelInfo{one/three/five=玩家通关层(缺省0),boxTime=-1未解锁/下次可领毫秒,items[],profitPreview[]}
//   1364 -> QQgameAward{xinshou/everyday=0,lvAwards:[{it1,it2}]}
//   1366 -> IntStrMsgList{list:[{intValue,strValue}],hdEndTime}
//   1368 IntMsg{it} -> IntMsg{it} 回显（不是 ackCode）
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
  const { qsHuanHuaPayload, dreamPanelPayload, qqAwardPayload, qqWanKaPayload, sanduanPayload } = await import('../server/src/modules/gm/mainmanager.ts');
  const checks = [];
  const ck = (n, c) => checks.push([n, !!c]);
  const { hjBoxConst, hjParseStr2List } = await import('../server/src/modules/shared/activity/hjx.ts');
  const h = qsHuanHuaPayload();
  ck('699 huanHua 非空', Array.isArray(h.huanHua) && h.huanHua.length === 14);
  ck('699 huanHua[].id 非空', h.huanHua.every((x) => String(x.id ?? '') !== ''));
  ck('699 state=0 Locked 不假解锁', h.huanHua.every((x) => x.state === 0));
  const d = dreamPanelPayload();
  const hjc = hjBoxConst();
  ck('941 one/three/five 零进度（batch26j TC-025 官方口径）', d.one === 0 && d.three === 0 && d.five === 0);
  ck('941 boxTime 未解锁=-1（官服样本）', Number(d.boxTime) === -1);
  ck('941 items 非空字段齐', Array.isArray(d.items) && d.items.length > 0 && d.items.every((x) => x.strValue !== undefined && x.strValue2 !== undefined));
  ck('941 items 与 HuanjingConst.offlineItem 同源', JSON.stringify(d.items) === JSON.stringify(hjParseStr2List(hjc.offlineItem)));
  ck('941 profitPreview 非空字段齐', Array.isArray(d.profitPreview) && d.profitPreview.length > 0 && d.profitPreview.every((x) => x.strValue !== undefined && x.strValue2 !== undefined));
  ck('941 profitPreview 与 HuanjingConst.offlineItemRate 同源', JSON.stringify(d.profitPreview) === JSON.stringify(hjParseStr2List(hjc.offlineItemRate)));
  ck('941 boxStatus 整数', Number.isInteger(d.boxStatus));
  const q = qqAwardPayload();
  ck('1364 xinshou/everyday=0 未领', q.xinshou === 0 && q.everyday === 0);
  ck('1364 lvAwards 非空字段齐', Array.isArray(q.lvAwards) && q.lvAwards.length > 0 && q.lvAwards.every((x) => Number.isInteger(x.it1) && Number.isInteger(x.it2)));
  const w = qqWanKaPayload();
  ck('1366 list 非空字段齐', Array.isArray(w.list) && w.list.length > 0 && w.list.every((x) => Number.isInteger(x.intValue) && x.strValue !== undefined));
  ck('1366 hdEndTime 非空', String(w.hdEndTime ?? '') !== '');
  ck('1368 回显 it=1', sanduanPayload(1).it === 1);
  ck('1368 回显 it=0', sanduanPayload(0).it === 0);
  ck('1368 非法输入回 0', sanduanPayload(undefined).it === 0);
  const pass = checks.filter(([, v]) => v).length;
  for (const [n, v] of checks) console.log((v ? '  ok ' : 'FAIL ') + n);
  console.log('unit ' + pass + '/' + checks.length);
  console.log(pass === checks.length ? 'PASS mainmanager-unit' : 'FAIL mainmanager-unit');
  process.exit(pass === checks.length ? 0 : 1);
}

// ---- 端到端 ----
const root = protobuf.loadSync(DIR + 'gamepb.proto');
const msgmap = JSON.parse(readFileSync(DIR + 'msgmap.json', 'utf8'));
const world = JSON.parse(readFileSync(WORLD, 'utf8'));
const hero = world.players.find((p) => p.accountId === 'test1');
if (!hero) { console.log('FAIL mainmanager (missing test1 in ' + WORLD + ')'); process.exit(1); }

const frame = (id, uuid, body) => {
  const b = Buffer.alloc(8 + body.length);
  b.writeInt16LE(body.length + 6, 0); b.writeInt16LE(3, 2); b.writeInt16LE(id, 4); b.writeInt16LE(uuid, 6);
  Buffer.from(body).copy(b, 8); return b;
};
const enc = (id, o) => { const n = msgmap.req[String(id)]; if (!n || o === null) return Buffer.alloc(0); const t = root.lookupType(n); return Buffer.from(t.encode(t.fromObject(o)).finish()); };
const dec = (id, buf) => { const n = msgmap.resp[String(id)]; if (!n) return null; const t = root.lookupType(n); return t.toObject(t.decode(buf), { longs: Number, defaults: false }); };
const WATCH = new Set([699, 941, 1364, 1366, 1368]);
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
if (a.netError()) { console.log('FAIL mainmanager (ws connect error ' + HOST + ':' + PORT + ')'); process.exit(1); }
const checks = [];
const ck = (n, v) => checks.push([n, !!v]);

await a.send(1, { accId: 'test1' });
await a.send(3, { str: hero.id });
await waitF(() => a.got.length > 0);
await sleep(150);

// 699 QQ 幻化锁态
a.clear(); await a.send(699, null);
const d699 = await waitF(() => resps(a, 699)[0]?.d);
ck('699 resp WholeHuanHuaResp', !!d699 && Array.isArray(d699.huanHua));
ck('699 huanHua 非空', (d699?.huanHua ?? []).length > 0);
ck('699 state=0 Locked', (d699?.huanHua ?? []).every((x) => x.state === 0));

// 941 幻境面板
a.clear(); await a.send(941, null);
const d941 = await waitF(() => resps(a, 941)[0]?.d);
ck('941 resp DreamPanelInfo', !!d941 && d941.one === 0);
ck('941 one/three/five 零进度', !!d941 && d941.one === 0 && d941.three === 0 && d941.five === 0);
ck('941 boxTime=-1', Number(d941?.boxTime ?? 0) === -1);
ck('941 items 非空', (d941?.items ?? []).length >= 2 && d941.items.some((x) => x.strValue === '10002' && x.strValue2 === '2000') && d941.items.some((x) => x.strValue === 'I0020005' && x.strValue2 === '50'));
ck('941 profitPreview 非空', (d941?.profitPreview ?? []).length >= 2 && d941.profitPreview.some((x) => x.strValue === '10002') && d941.profitPreview.some((x) => x.strValue === 'I0020005'));

// 1364 QQ 特权奖励
a.clear(); await a.send(1364, null);
const d1364 = await waitF(() => resps(a, 1364)[0]?.d);
ck('1364 resp QQgameAward', !!d1364 && d1364.xinshou === 0);
ck('1364 lvAwards 非空', (d1364?.lvAwards ?? []).length > 0);

// 1366 QQ 万卡
a.clear(); await a.send(1366, null);
const d1366 = await waitF(() => resps(a, 1366)[0]?.d);
ck('1366 resp IntStrMsgList', !!d1366 && Array.isArray(d1366.list));
ck('1366 list 非空', (d1366?.list ?? []).length > 0);
ck('1366 hdEndTime 非空', String(d1366?.hdEndTime ?? '') !== '');

// 1368 三端状态回显
a.clear(); await a.send(1368, { it: 1 });
const d1368 = await waitF(() => resps(a, 1368)[0]?.d);
ck('1368 resp IntMsg', !!d1368 && Number.isInteger(d1368.it));
ck('1368 it 回显=1', d1368?.it === 1);
a.clear(); await a.send(1368, { it: 0 });
const d1368b = await waitF(() => resps(a, 1368)[0]?.d);
ck('1368 it 回显=0', d1368b?.it === 0);

const pass = checks.filter(([, v]) => v).length;
for (const [n, v] of checks) console.log((v ? '  ok ' : 'FAIL ') + n);
console.log('TABLE=' + TABLE + ' HOST=' + HOST + ':' + PORT + ' checks ' + pass + '/' + checks.length);
const ok = pass === checks.length && !a.netError();
console.log(ok ? 'PASS mainmanager' : 'FAIL mainmanager');
a.ws.close();
process.exit(ok ? 0 : 1);
