// tools/check-hytask-e2e.mjs — 第208轮 半周年任务 1887/1888/1889 端到端探针（真服、真帧、真解码）。
// 用法：TABLE=hot PORT=9108 WORLD_FILE=/workspace/.tmp/r208/w-hyt-hot.json node tools/check-hytask-e2e.mjs
// HOT：1887 全量 27 行（it1=目标 / it2=当前进度）→ GM hytAdd 任务 2 达标 → 1887 status=2
//      → 1888 领取（code=0 + 1889 单行 status=3 + S2C_10 发道具）→ 重复领/type 不符/进度不足拒绝
//      → GM hytAdd 任务 17 → 领取 → 1327 与 1887 同源同构。
// OLD：1887/1888 两表均无 resp ⇒ 只回 14 字节空 ack，绝不发正文；1889 无 handler 不会推送。
import WebSocket from 'ws';
import protobuf from 'protobufjs';
import { readFileSync } from 'node:fs';
import { hytTasks } from '../server/src/modules/shared/task/hytask.ts';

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
if (!ME) { console.log('FAIL hytask-e2e (missing test1 in ' + WORLD + ')'); process.exit(1); }

const WATCH = new Set([3, 4, 9, 10, 11, 1327, 1887, 1888, 1889]);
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

function newClient(acc, pid) {
  const ws = new WebSocket('ws://' + HOST + ':' + PORT);
  const got = [];
  let seq = 9700;
  let openResolve;
  const opened = new Promise((r) => { openResolve = r; });
  ws.on('open', () => openResolve());
  ws.on('error', () => openResolve());
  ws.on('message', (raw) => {
    const b = Buffer.from(raw); const id = b.readUInt16LE(6);
    if (!WATCH.has(id)) return;
    let d = null; try { d = b.length > 14 ? dec(id, b.subarray(14)) : null; } catch { d = null; }
    got.push({ id, code: b.readInt32LE(10), bytes: b.length, d });
  });
  const send = async (id, o, wait = 0) => { ws.send(frame(id, seq++, enc(id, o))); if (wait) await sleep(wait); };
  const clear = () => { got.length = 0; };
  const frames = (id) => got.filter((x) => x.id === id);
  const last = (id) => frames(id).slice(-1)[0] ?? null;
  const waitFor = async (id, ms = 3000) => {
    const t0 = Date.now();
    while (Date.now() - t0 < ms) { const f = frames(id); if (f.length) return f[f.length - 1]; await sleep(40); }
    return null;
  };
  const login = async () => {
    await send(1, { accId: acc }, 0);
    await send(3, { str: pid }, 0);
    return waitFor(4, 4000);
  };
  return { ws, got, send, clear, frames, last, waitFor, opened, login, close: () => ws.close() };
}

let pass = 0, fail = 0;
const t = (name, cond, extra) => { if (cond) pass++; else { fail++; console.log('FAIL ' + name + (extra ? ' :: ' + extra : '')); } };
const num = (v) => Number(v ?? 0);
const infoOf = (f) => (f && f.d) || {};
const rowOf = (rows, id) => (rows ?? []).find((r) => String(r.id) === id);
const tasks = hytTasks();

const c = newClient('test1', ME.id);
await c.opened;
const f4 = await c.login();
t('登录回 S2C_4', !!f4 && f4.code === 0, 'code=' + (f4 && f4.code));

/* ---------- ① 1887 全量面板 ---------- */
if (TABLE === 'hot') {
  c.clear();
  await c.send(9, { str: 'hytReset' }, 0);
  const ack = await c.waitFor(9, 1500);
  t('GM hytReset ack code=0', !!ack && ack.code === 0, 'code=' + (ack && ack.code));
  await sleep(80);

  c.clear();
  await c.send(1887, null, 0);
  const f1887 = await c.waitFor(1887, 3000);
  const rows = infoOf(f1887).robotTask ?? [];
  t('1887 code=0', !!f1887 && f1887.code === 0, 'code=' + (f1887 && f1887.code));
  t('1887 robotTask 27 行', rows.length === 27, 'n=' + rows.length);
  t('1887 id 与配置同序', rows.map((r) => String(r.id)).join(',') === tasks.map((x) => x.id).join(','), 'ids=' + rows.map((r) => r.id).join(','));
  t('1887 每行 status=1（刚重置）', rows.every((r) => num(r.status) === 1), 'st=' + rows.map((r) => r.status).join(','));
  t('1887 每行 list 一行且 it1=目标>=1', rows.every((r) => (r.list ?? []).length === 1 && num(r.list[0].it1) >= 1), 'lists=' + JSON.stringify(rows.slice(0, 3).map((r) => r.list)));
  t('1887 每行 it2=当前进度=0', rows.every((r) => num(r.list[0].it2) === 0), 'it2=' + rows.map((r) => num(r.list[0].it2)).join(','));
  t('1887 任务 2 目标 200', num(rowOf(rows, '2').list[0].it1) === 200, JSON.stringify(rowOf(rows, '2')));
  t('1887 任务 24 目标 2000', num(rowOf(rows, '24').list[0].it1) === 2000, JSON.stringify(rowOf(rows, '24')));

  /* ---------- ② GM 推进 → 可领 ---------- */
  c.clear();
  await c.send(9, { str: 'hytAdd,2,200' }, 0);
  const ackAdd = await c.waitFor(9, 1500);
  t('GM hytAdd,2,200 ack code=0', !!ackAdd && ackAdd.code === 0, 'code=' + (ackAdd && ackAdd.code));
  await sleep(80);
  c.clear();
  await c.send(1887, null, 0);
  let f = await c.waitFor(1887, 3000);
  let r2 = rowOf(infoOf(f).robotTask, '2');
  t('任务 2 可领 status=2 it2=200', num(r2.status) === 2 && num(r2.list[0].it2) === 200, JSON.stringify(r2));
  t('累计任务 24 仍进行中', num(rowOf(infoOf(f).robotTask, '24').status) === 1 && num(rowOf(infoOf(f).robotTask, '24').list[0].it2) === 200, JSON.stringify(rowOf(infoOf(f).robotTask, '24')));

  /* ---------- ③ 1888 领取 + 1889 推送 ---------- */
  c.clear();
  await c.send(1888, { intValue: 1, strValue: '2' }, 0);
  const f1888 = await c.waitFor(1888, 3000);
  t('1888 code=0', !!f1888 && f1888.code === 0, 'code=' + (f1888 && f1888.code));
  const rowsAfter = infoOf(f1888).robotTask ?? [];
  t('1888 回全量面板 27 行', rowsAfter.length === 27, 'n=' + rowsAfter.length);
  t('1888 面板任务 2 已领 status=3', num(rowOf(rowsAfter, '2').status) === 3, JSON.stringify(rowOf(rowsAfter, '2')));
  const f1889 = await c.waitFor(1889, 2000);
  t('1889 单行推送 id=2', !!f1889 && String(infoOf(f1889).id) === '2', JSON.stringify(infoOf(f1889)));
  t('1889 单行 status=3 it2=200', !!f1889 && num(infoOf(f1889).status) === 3 && num((infoOf(f1889).list ?? [])[0]?.it2) === 200, JSON.stringify(f1889 && f1889.d));
  t('1888 发道具 S2C_10', c.frames(10).length >= 1, 'n=' + c.frames(10).length);

  /* ---------- ④ 拒绝分支 ---------- */
  c.clear();
  await c.send(1888, { intValue: 1, strValue: '2' }, 0);
  let fr = await c.waitFor(1888, 2000);
  t('重复领回 code=-1', !!fr && fr.code === -1, 'code=' + (fr && fr.code));
  c.clear();
  await c.send(1888, { intValue: 1, strValue: '24' }, 0);
  fr = await c.waitFor(1888, 2000);
  t('type 不符回 code=-1', !!fr && fr.code === -1, 'code=' + (fr && fr.code));
  c.clear();
  await c.send(1888, { intValue: 2, strValue: '24' }, 0);
  fr = await c.waitFor(1888, 2000);
  t('进度不足回 code=-1', !!fr && fr.code === -1, 'code=' + (fr && fr.code));
  c.clear();
  await c.send(1888, { intValue: 1, strValue: '999' }, 0);
  fr = await c.waitFor(1888, 2000);
  t('未知任务回 code=-1', !!fr && fr.code === -1, 'code=' + (fr && fr.code));

  /* ---------- ⑤ 击杀族 + 1327 同源 ---------- */
  c.clear();
  await c.send(9, { str: 'hytAdd,17,10' }, 0);
  await c.waitFor(9, 1500);
  await sleep(80);
  c.clear();
  await c.send(1887, null, 0);
  f = await c.waitFor(1887, 3000);
  const r17 = rowOf(infoOf(f).robotTask, '17');
  t('任务 17 10/10 可领', num(r17.status) === 2 && num(r17.list[0].it2) === 10, JSON.stringify(r17));
  c.clear();
  await c.send(1888, { intValue: 1, strValue: '17' }, 0);
  const f17 = await c.waitFor(1888, 3000);
  t('领任务 17 code=0', !!f17 && f17.code === 0, 'code=' + (f17 && f17.code));
  const p17 = await c.waitFor(1889, 2000);
  t('任务 17 推 1889 status=3', !!p17 && String(infoOf(p17).id) === '17' && num(infoOf(p17).status) === 3, JSON.stringify(p17 && p17.d));

  c.clear();
  await c.send(1327, null, 0);
  const f1327 = await c.waitFor(1327, 3000);
  t('1327 code=0 且 27 行', !!f1327 && f1327.code === 0 && (infoOf(f1327).robotTask ?? []).length === 27, 'n=' + (infoOf(f1327).robotTask ?? []).length);
} else {
  /* ---------- OLD：三个号都无 resp，只能空 ack ---------- */
  c.clear();
  await c.send(1887, null, 0);
  const f1887 = await c.waitFor(1887, 2500);
  t('旧表 1887 回空 ack', !!f1887 && f1887.code === 0 && f1887.bytes === 14 && f1887.d === null, JSON.stringify(f1887 && { code: f1887.code, bytes: f1887.bytes }));
  c.clear();
  await c.send(1888, { intValue: 1, strValue: '2' }, 0);
  const f1888 = await c.waitFor(1888, 2500);
  t('旧表 1888 回空 ack', !!f1888 && f1888.code === 0 && f1888.bytes === 14 && f1888.d === null, JSON.stringify(f1888 && { code: f1888.code, bytes: f1888.bytes }));
  t('旧表不发 1889', c.frames(1889).length === 0, 'n=' + c.frames(1889).length);
}

c.close();
console.log((fail === 0 ? 'PASS ' : 'FAIL ') + pass + '/' + (pass + fail) + ' hytask-e2e[' + TABLE + ']');
process.exit(fail === 0 ? 0 : 1);
