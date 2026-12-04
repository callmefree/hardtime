// tools/check-hgact-e2e.mjs — 第209轮 回归活动任务 1351 + 签到 1332/1333 + 领取 1335 端到端探针。
// 用法：TABLE=hot PORT=9108 WORLD_FILE=/workspace/.tmp/r209/w-hg-hot.json node tools/check-hgact-e2e.mjs
// HOT：1332 七天签到真状态 → 1333 普通领取（state 6）→ 广告翻倍（state 3）→ 1351 162 行面板
//      → 1335 领取 task1（status 3 + S2C_10）→ 重复/未达标/未知拒绝 → GM hgAdd 推进三族并领取。
// OLD：1331/1332/1333/1335 四表均无 resp ⇒ 只回 14 字节空 ack，绝不发正文；1351 无推送。
import WebSocket from 'ws';
import protobuf from 'protobufjs';
import { readFileSync } from 'node:fs';
import { hgRows } from '../server/src/modules/shared/activity/hgact.ts';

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
if (!ME) { console.log('FAIL hgact-e2e (missing test1 in ' + WORLD + ')'); process.exit(1); }

const WATCH = new Set([3, 4, 9, 10, 11, 1331, 1332, 1333, 1335, 1342, 1351]);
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
  let seq = 9800;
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
const awardOf = (rows, idx) => (rows ?? []).find((r) => num(r.qdIndex) === idx);
const allRows = hgRows();

const c = newClient('test1', ME.id);
await c.opened;
const f4 = await c.login();
t('登录回 S2C_4', !!f4 && f4.code === 0, 'code=' + (f4 && f4.code));
const ext4 = infoOf(f4);
t('登录 S2C_4 带 hgHuoDongTask 数组', Array.isArray(ext4.hgHuoDongTask), typeof ext4.hgHuoDongTask);
t('登录 S2C_4 带 hgSerProgress>=1', num(ext4.hgSerProgress) >= 1, String(ext4.hgSerProgress));

if (TABLE === 'hot') {
  /* ---------- ① 重置 + 1332 初始签到 ---------- */
  c.clear();
  await c.send(9, { str: 'hgReset' }, 0);
  const ack = await c.waitFor(9, 1500);
  t('GM hgReset ack code=0', !!ack && ack.code === 0, 'code=' + (ack && ack.code));
  await sleep(80);

  c.clear();
  await c.send(1332, null, 0);
  const f1332 = await c.waitFor(1332, 3000);
  const qd0 = infoOf(f1332);
  t('1332 code=0', !!f1332 && f1332.code === 0, 'code=' + (f1332 && f1332.code));
  t('1332 awards 7 档', (qd0.awards ?? []).length === 7, 'n=' + (qd0.awards ?? []).length);
  t('1332 首日 state=2、次日 state=0', num(awardOf(qd0.awards, 1)?.state) === 2 && num(awardOf(qd0.awards, 2)?.state) === 0, JSON.stringify(qd0.awards));
  t('1332 hdEndTime 毫秒串', Number(qd0.hdEndTime) > Date.now(), String(qd0.hdEndTime));

  /* ---------- ② 1333 普通领取 -> state 6 ---------- */
  c.clear();
  await c.send(1333, { intValue: 0, strValue: '1' }, 0);
  const f1333 = await c.waitFor(1333, 3000);
  t('1333 普通领取 code=0', !!f1333 && f1333.code === 0, 'code=' + (f1333 && f1333.code));
  t('1333 回 IdsMsg strs=[1]', JSON.stringify(infoOf(f1333).strs ?? []) === '["1"]', JSON.stringify(infoOf(f1333)));
  t('1333 发签到奖励 S2C_10', c.frames(10).length >= 1, 'n=' + c.frames(10).length);
  const qd6 = await c.waitFor(1332, 2500);
  t('1333 后补推 1332 首日 state=6', !!qd6 && num(awardOf(infoOf(qd6).awards, 1)?.state) === 6, JSON.stringify(qd6 && qd6.d));
  const push1 = c.frames(1342).find((f) => String(infoOf(f).id) === '1');
  t('签到后 1342 推 task1 status=2', !!push1 && num(infoOf(push1).status) === 2 && num(infoOf(push1).list[0].it2) === 1, JSON.stringify(push1 && push1.d));

  /* ---------- ③ 1333 广告翻倍 -> state 3 ---------- */
  c.clear();
  await c.send(1333, { intValue: 1, strValue: '1' }, 0);
  const f1333b = await c.waitFor(1333, 3000);
  t('1333 广告翻倍 code=0', !!f1333b && f1333b.code === 0, 'code=' + (f1333b && f1333b.code));
  t('广告翻倍再发一次 S2C_10', c.frames(10).length >= 1, 'n=' + c.frames(10).length);
  const qd3 = await c.waitFor(1332, 2500);
  t('翻倍后 1332 首日 state=3', !!qd3 && num(awardOf(infoOf(qd3).awards, 1)?.state) === 3, JSON.stringify(qd3 && qd3.d));

  /* ---------- ④ 1332/1333 拒绝分支 ---------- */
  c.clear();
  await c.send(1333, { intValue: 0, strValue: '1' }, 0);
  let fr = await c.waitFor(1333, 2000);
  t('重复普通领取 code=-1', !!fr && fr.code === -1, 'code=' + (fr && fr.code));
  c.clear();
  await c.send(1333, { intValue: 0, strValue: '2' }, 0);
  fr = await c.waitFor(1333, 2000);
  t('未解锁签到档 code=-1', !!fr && fr.code === -1, 'code=' + (fr && fr.code));
  c.clear();
  await c.send(1333, { intValue: 0, strValue: '99' }, 0);
  fr = await c.waitFor(1333, 2000);
  t('未知签到档 code=-1', !!fr && fr.code === -1, 'code=' + (fr && fr.code));

  /* ---------- ⑤ 1351 面板 ---------- */
  c.clear();
  await c.send(1331, null, 0);
  const f1331 = await c.waitFor(1331, 3000);
  t('1331 code=0', !!f1331 && f1331.code === 0, 'code=' + (f1331 && f1331.code));
  const f1351 = await c.waitFor(1351, 3000);
  const panel = infoOf(f1351);
  t('1331 后推 1351', !!f1351 && f1351.code === 0, 'code=' + (f1351 && f1351.code));
  t('1351 taskData 162 行', (panel.taskData ?? []).length === 162, 'n=' + (panel.taskData ?? []).length);
  t('1351 serProgress=1', num(panel.serProgress) === 1, 'stage=' + panel.serProgress);
  t('1351 行 id 与配置同序', (panel.taskData ?? []).map((r) => String(r.id)).join(',') === allRows.map((r) => r.id).join(','));
  t('1351 task1 可领 status=2', num(rowOf(panel.taskData, '1')?.status) === 2 && num(rowOf(panel.taskData, '1')?.list[0].it2) === 1, JSON.stringify(rowOf(panel.taskData, '1')));
  t('1351 task7 进度 1/7 进行中', num(rowOf(panel.taskData, '7')?.status) === 1 && num(rowOf(panel.taskData, '7')?.list[0].it2) === 1, JSON.stringify(rowOf(panel.taskData, '7')));
  t('1351 it1=目标 it2=进度', num(rowOf(panel.taskData, '30')?.list[0].it1) === 50 && num(rowOf(panel.taskData, '30')?.list[0].it2) === 0, JSON.stringify(rowOf(panel.taskData, '30')));

  /* ---------- ⑥ 1335 领取 task1 ---------- */
  c.clear();
  await c.send(1335, { str: '1' }, 0);
  const f1335 = await c.waitFor(1335, 3000);
  t('1335 领取 task1 code=0', !!f1335 && f1335.code === 0, 'code=' + (f1335 && f1335.code));
  t('1335 回 IdMsg str=1', String(infoOf(f1335).str) === '1', JSON.stringify(infoOf(f1335)));
  t('1335 发任务奖励 S2C_10', c.frames(10).length >= 1, 'n=' + c.frames(10).length);
  const push3 = c.frames(1342).find((f) => String(infoOf(f).id) === '1');
  t('1335 后 1342 task1 status=3', !!push3 && num(infoOf(push3).status) === 3, JSON.stringify(push3 && push3.d));

  c.clear();
  await c.send(1331, null, 0);
  const after1335 = infoOf(await c.waitFor(1351, 3000));
  t('领取后 1351 task1 status=3', num(rowOf(after1335.taskData, '1')?.status) === 3, JSON.stringify(rowOf(after1335.taskData, '1')));

  c.clear();
  await c.send(1335, { str: '1' }, 0);
  fr = await c.waitFor(1335, 2000);
  t('重复领取 code=-1', !!fr && fr.code === -1, 'code=' + (fr && fr.code));
  c.clear();
  await c.send(1335, { str: '30' }, 0);
  fr = await c.waitFor(1335, 2000);
  t('进度不足 code=-1', !!fr && fr.code === -1, 'code=' + (fr && fr.code));
  c.clear();
  await c.send(1335, { str: '9999' }, 0);
  fr = await c.waitFor(1335, 2000);
  t('未知任务 code=-1', !!fr && fr.code === -1, 'code=' + (fr && fr.code));

  /* ---------- ⑦ GM 推进三族 ---------- */
  c.clear();
  await c.send(9, { str: 'hgAdd,sign,-,7' }, 0);
  await c.waitFor(9, 1500);
  await sleep(80);
  c.clear();
  await c.send(1331, null, 0);
  let pnl = infoOf(await c.waitFor(1351, 3000));
  t('GM sign 7 -> task7 可领', num(rowOf(pnl.taskData, '7')?.status) === 2 && num(rowOf(pnl.taskData, '7')?.list[0].it2) === 7, JSON.stringify(rowOf(pnl.taskData, '7')));

  c.clear();
  await c.send(9, { str: 'hgAdd,copytype,2,1' }, 0);
  await c.waitFor(9, 1500);
  await sleep(80);
  c.clear();
  await c.send(1331, null, 0);
  pnl = infoOf(await c.waitFor(1351, 3000));
  t('GM 英雄副本 1 次 -> task21 可领', num(rowOf(pnl.taskData, '21')?.status) === 2, JSON.stringify(rowOf(pnl.taskData, '21')));

  c.clear();
  await c.send(9, { str: 'hgAdd,hyd,-,50' }, 0);
  await c.waitFor(9, 1500);
  await sleep(80);
  c.clear();
  await c.send(1331, null, 0);
  pnl = infoOf(await c.waitFor(1351, 3000));
  t('GM 活跃度 50 -> task41 可领', num(rowOf(pnl.taskData, '41')?.status) === 2 && num(rowOf(pnl.taskData, '41')?.list[0].it2) >= 50, JSON.stringify(rowOf(pnl.taskData, '41')));

  c.clear();
  await c.send(1335, { str: '21' }, 0);
  const f21 = await c.waitFor(1335, 3000);
  t('领取 task21 code=0', !!f21 && f21.code === 0, 'code=' + (f21 && f21.code));
  c.clear();
  await c.send(1335, { str: '7' }, 0);
  const f7 = await c.waitFor(1335, 3000);
  t('领取 task7 code=0', !!f7 && f7.code === 0, 'code=' + (f7 && f7.code));
  c.clear();
  await c.send(1335, { str: '41' }, 0);
  const f41 = await c.waitFor(1335, 3000);
  t('领取 task41 code=0', !!f41 && f41.code === 0, 'code=' + (f41 && f41.code));
} else {
  /* ---------- OLD：四号都无 resp，只能空 ack ---------- */
  c.clear();
  await c.send(1331, null, 0);
  let f = await c.waitFor(1331, 2500);
  t('旧表 1331 空 ack', !!f && f.code === 0 && f.bytes === 14 && f.d === null, JSON.stringify(f && { code: f.code, bytes: f.bytes }));
  t('旧表不发 1351', c.frames(1351).length === 0, 'n=' + c.frames(1351).length);
  c.clear();
  await c.send(1332, null, 0);
  f = await c.waitFor(1332, 2500);
  t('旧表 1332 空 ack', !!f && f.code === 0 && f.bytes === 14 && f.d === null, JSON.stringify(f && { code: f.code, bytes: f.bytes }));
  c.clear();
  await c.send(1333, { intValue: 0, strValue: '1' }, 0);
  f = await c.waitFor(1333, 2500);
  t('旧表 1333 空 ack', !!f && f.code === 0 && f.bytes === 14 && f.d === null, JSON.stringify(f && { code: f.code, bytes: f.bytes }));
  c.clear();
  await c.send(1335, { str: '1' }, 0);
  f = await c.waitFor(1335, 2500);
  t('旧表 1335 空 ack', !!f && f.code === 0 && f.bytes === 14 && f.d === null, JSON.stringify(f && { code: f.code, bytes: f.bytes }));
  await sleep(120);
  t('旧表不发任何 1342/1351', c.frames(1342).length === 0 && c.frames(1351).length === 0, 'p1342=' + c.frames(1342).length + ' p1351=' + c.frames(1351).length);
}

c.close();
console.log('HGACT_E2E ' + TABLE + ' ' + (fail === 0 ? 'OK' : 'FAIL') + ' pass=' + pass + ' fail=' + fail);
process.exit(fail === 0 ? 0 : 1);
