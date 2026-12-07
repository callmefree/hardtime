// tools/check-m1a-e2e.mjs — 第 194 轮 M1-a（31/120/429）端到端探针（真服、真帧、真解码）。
// 用法：TABLE=hot PORT=9106 WORLD_FILE=/workspace/.tmp/r194/w-m1a-hot.json node tools/check-m1a-e2e.mjs
// 覆盖：429 登录横幅（HOT 隐藏态）、31 真实施法点 + 同技能二次施法新 id + 重进图快照、
//       120 施法后剩余 CD（HOT）、登录 S2C_193.cdTime 真值、GM cdReset 归零。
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
if (!ME) { console.log('FAIL m1a (missing test1 in ' + WORLD + ')'); process.exit(1); }
const MAP = String(ME.mapId || 'm1001');

const WATCH = new Set([4, 9, 31, 111, 120, 193, 201, 429]);
const frame = (id, uuid, body) => {
  const b = Buffer.alloc(8 + body.length);
  b.writeInt16LE(body.length + 6, 0); b.writeInt16LE(3, 2); b.writeInt16LE(id, 4); b.writeInt16LE(uuid, 6);
  Buffer.from(body).copy(b, 8); return b;
};
const enc = (id, o) => {
  const n = msgmap.req[String(id)];
  if (!n || o === null) return Buffer.alloc(0);
  const ty = root.lookupType(n);
  try { return Buffer.from(ty.encode(ty.fromObject(o)).finish()); } catch { return Buffer.alloc(0); }
};
const dec = (id, buf) => {
  const n = msgmap.resp[String(id)];
  if (!n) return null;
  const ty = root.lookupType(n);
  try { return ty.toObject(ty.decode(buf), { longs: Number, defaults: false }); } catch { return null; }
};

function newClient() {
  const ws = new WebSocket('ws://' + HOST + ':' + PORT);
  const got = [];
  let seq = 9300;
  let openResolve;
  const opened = new Promise((r) => { openResolve = r; });
  ws.on('open', () => openResolve());
  ws.on('error', () => openResolve());
  ws.on('message', (raw) => {
    const b = Buffer.from(raw); const id = b.readUInt16LE(6);
    if (!WATCH.has(id)) return;
    let d = null; try { d = b.length > 14 ? dec(id, b.subarray(14)) : null; } catch { d = null; }
    got.push({ id, code: b.readInt32LE(10), d });
  });
  const send = async (id, o, wait = 250) => { ws.send(frame(id, seq++, enc(id, o))); await sleep(wait); };
  const clear = () => { got.length = 0; };
  const frames = (id) => got.filter((x) => x.id === id);
  const last = (id) => frames(id).slice(-1)[0] ?? null;
  const waitFor = async (id, ms = 3000) => {
    const t0 = Date.now();
    while (Date.now() - t0 < ms) { const f = frames(id); if (f.length) return f[f.length - 1]; await sleep(40); }
    return null;
  };
  return { ws, got, send, clear, frames, last, waitFor, opened, close: () => ws.close() };
}

async function login(c) {
  await c.send(1, { accId: 'test1' }, 250);
  // S2C_193 由 setTimeout(800) 推送：不能用固定 sleep 卡边界，等帧本身。
  await c.send(3, { str: ME.id }, 0);
  await c.waitFor(193, 2500);
}
const t31row = (f) => {
  const list = f && f.d && f.d.trapList;
  return Array.isArray(list) && list.length ? list[0] : null;
};

let pass = 0, fail = 0;
const t = (name, cond, extra) => { if (cond) pass++; else { fail++; console.log('FAIL ' + name + (extra ? ' :: ' + extra : '')); } };

/* ① 登录：429 猎人补给横幅（旧表无 resp ⇒ 只能 HOT） */
const c1 = newClient();
await c1.opened;
await login(c1);
const f429 = c1.last(429);
if (TABLE === 'hot') {
  t('登录推 S2C_429', !!f429 && f429.code === 0, 'code=' + (f429 && f429.code));
  t('429 当前配置窗口外 → intValue=1 隐藏', !!f429 && Number(f429.d && f429.d.intValue) === 1, 'd=' + JSON.stringify(f429 && f429.d));
  t('429 strValue 是结束毫秒串', !!f429 && String(f429.d && f429.d.strValue) === '1740035356000', 's=' + (f429 && f429.d && f429.d.strValue));
} else {
  t('旧表不发 429（无 resp 类型）', c1.frames(429).length === 0, 'n=' + c1.frames(429).length);
}

/* ② 清空 CD 台账后重登：193.cdTime 从 0 起算 */
c1.clear();
await c1.send(9, { str: 'cdReset' }, 400);
const ackCd = c1.last(9);
t('GM cdReset ack code=0', !!ackCd && ackCd.code === 0, 'code=' + (ackCd && ackCd.code));
c1.close();
await sleep(200);

const c2 = newClient();
await c2.opened;
await login(c2);
const f193a = c2.last(193);
const sk0 = f193a && f193a.d && f193a.d.skillList && f193a.d.skillList[0];
t('登录推 S2C_193', !!sk0, 'n=' + c2.frames(193).length);
t('cdReset 后登录 cdTime=0', !!sk0 && Number(sk0.cdTime) === 0, 'cdTime=' + (sk0 && sk0.cdTime));

/* ③ 31：真实施法点出现陷阱（70008001 ↔ trap70008001） */
c2.clear();
await c2.send(111, { skillId: '70008001', mapId: MAP, releaseX: 750, releaseY: 2070, dir: 2, targetList: [] }, 500);
const f111 = c2.last(111);
const f31 = c2.last(31);
const tr1 = t31row(f31);
t('陷阱施法回 S2C_111 code=0', !!f111 && f111.code === 0, 'code=' + (f111 && f111.code));
t('陷阱施法推 S2C_31 code=0', !!f31 && f31.code === 0, 'code=' + (f31 && f31.code));
t('31 模板 = trap70008001', !!tr1 && String(tr1.templateId) === 'trap70008001', 'row=' + JSON.stringify(tr1));
t('31 ownerId 是本人', !!tr1 && String(tr1.ownerId) === String(ME.id), 'owner=' + (tr1 && tr1.ownerId));
// r383 20C：C2S_111 releaseX/Y 是像素（750,2070 = 格 12,34 的格心）；S2C_31 x/y 是逻辑格
t('31 落在真实施法坐标（像素→逻辑格）', !!tr1 && Number(tr1.x) === 12 && Number(tr1.y) === 34, 'x=' + (tr1 && tr1.x) + ' y=' + (tr1 && tr1.y));
if (TABLE === 'hot') t('31 lefttime 是字符串（旧表无该字段）', !!tr1 && typeof tr1.lefttime === 'string', 'lt=' + JSON.stringify(tr1 && tr1.lefttime));

/* ④ 同技能二次施法：客户端按 id 去重，必须给新 id 才能看到第二处 */
c2.clear();
await c2.send(111, { skillId: '70008001', mapId: MAP, releaseX: 1230, releaseY: 2430, dir: 3, targetList: [] }, 500);
const tr2 = t31row(c2.last(31));
t('二次施法再推 31', !!tr2, 'n31=' + c2.frames(31).length);
t('二次施法 id 与首次不同', !!tr2 && !!tr1 && String(tr2.id) !== String(tr1.id), 'id1=' + (tr1 && tr1.id) + ' id2=' + (tr2 && tr2.id));
t('二次施法记录新坐标', !!tr2 && Number(tr2.x) === 20 && Number(tr2.y) === 40, 'x=' + (tr2 && tr2.x) + ' y=' + (tr2 && tr2.y));

/* ⑤ 重进图：31 全量快照把两处陷阱补回来 */
c2.clear();
await c2.send(209, { str: MAP }, 600);
const snap = c2.last(31);
const snapRows = (snap && snap.d && snap.d.trapList) || [];
const snapIds = new Set(snapRows.map((r) => String(r.id)));
t('重进图回 S2C_201', c2.frames(201).length > 0, 'n201=' + c2.frames(201).length);
t('重进图推 31 快照（>=2 行）', snapRows.length >= 2, 'n=' + snapRows.length);
t('快照含两次施法的 id', !!tr1 && !!tr2 && snapIds.has(String(tr1.id)) && snapIds.has(String(tr2.id)), 'ids=' + JSON.stringify([...snapIds]));

/* ⑥ 非陷阱技能：不推 31；HOT 推 120 剩余 CD；旧表不发 120 */
c2.clear();
await c2.send(111, { skillId: '10004001', mapId: MAP, releaseX: 90, releaseY: 150, dir: 0, targetList: [] }, 300);
const f120 = c2.last(120);
t('非陷阱技能不推 31', c2.frames(31).length === 0, 'n31=' + c2.frames(31).length);
if (TABLE === 'hot') {
  t('施法推 S2C_120', !!f120 && f120.code === 0, 'code=' + (f120 && f120.code));
  t('120 技能 = 10004001', !!f120 && String(f120.d && f120.d.strValue) === '10004001', 'd=' + JSON.stringify(f120 && f120.d));
  t('120 剩余 CD = 1000ms', !!f120 && Number(f120.d && f120.d.intValue) === 1000, 'intValue=' + (f120 && f120.d && f120.d.intValue));
} else {
  t('旧表不发 120（无 resp 类型）', c2.frames(120).length === 0, 'n=' + c2.frames(120).length);
}

/* ⑦ 登录 cdTime 读台账：真实 1000ms 撑不到 800ms 后的 193，用 GM cdSet 放大到 60s 再登录 */
c2.clear();
await c2.send(9, { str: 'cdSet,10004,60000' }, 400);
t('GM cdSet ack code=0', !!c2.last(9) && c2.last(9).code === 0, 'code=' + (c2.last(9) && c2.last(9).code));
c2.close();
await sleep(100);
const c3 = newClient();
await c3.opened;
await login(c3);
const f193b = c3.last(193);
const sk1 = f193b && f193b.d && f193b.d.skillList && f193b.d.skillList[0];
t('重登拿到 S2C_193', !!sk1, 'n=' + c3.frames(193).length);
t('登录 cdTime 是台账真实剩余（0<cdTime<=60000）', !!sk1 && Number(sk1.cdTime) > 50000 && Number(sk1.cdTime) <= 60000, 'cdTime=' + (sk1 && sk1.cdTime));

/* ⑧ GM cdReset 后重登归零 */
c3.clear();
await c3.send(9, { str: 'cdReset' }, 400);
t('cdReset 再执行 ack code=0', !!c3.last(9) && c3.last(9).code === 0, 'code=' + (c3.last(9) && c3.last(9).code));
c3.close();
await sleep(150);
const c4 = newClient();
await c4.opened;
await login(c4);
const sk2 = c4.last(193) && c4.last(193).d && c4.last(193).d.skillList && c4.last(193).d.skillList[0];
t('cdReset 后登录 cdTime=0', !!sk2 && Number(sk2.cdTime) === 0, 'cdTime=' + (sk2 && sk2.cdTime));

c4.close();
console.log('PASS ' + pass + '/' + (pass + fail) + ' m1a-e2e [' + TABLE + ']');
process.exit(fail ? 1 : 0);
