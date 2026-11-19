// tools/check-zgzl-e2e.mjs — 第 195 轮 追赶助力 2061–2064 端到端探针（真服、真帧、真解码）。
// 用法：TABLE=hot PORT=9106 WORLD_FILE=/workspace/.tmp/r195/w-zgzl-hot.json node tools/check-zgzl-e2e.mjs
// HOT：2061 入口 → 2062 面板 → GM 签到/活跃度/击杀 → 2063 连领 5 条 → Stage1→2 → 2064 每日奖励。
// OLD：两表 2061–2064 全缺 req/resp ⇒ 服务端只回 14 字节空 ack，绝不发正文。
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
if (!ME) { console.log('FAIL zgzl-e2e (missing test1 in ' + WORLD + ')'); process.exit(1); }

const WATCH = new Set([4, 9, 10, 2061, 2062, 2063, 2064]);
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
  let seq = 9400;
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
  const waitCode = async (id, ms = 3000) => {
    const f = await waitFor(id, ms);
    return f;
  };
  return { ws, got, send, clear, frames, last, waitFor, waitCode, opened, close: () => ws.close() };
}

async function login(c) {
  await c.send(1, { accId: 'test1' }, 0);
  await c.send(3, { str: ME.id }, 0);
  const f4 = await c.waitFor(4, 4000);
  return f4;
}

let pass = 0, fail = 0;
const t = (name, cond, extra) => { if (cond) pass++; else { fail++; console.log('FAIL ' + name + (extra ? ' :: ' + extra : '')); } };
const num = (v) => Number(v ?? 0);
const infoOf = (f) => (f && f.d) || {};
const taskOf = (f) => infoOf(f).taskInfo || {};
const directOf = (f) => (f && f.d) || {};

const c = newClient();
await c.opened;
const f4 = await login(c);
t('登录回 S2C_4', !!f4 && f4.code === 0, 'code=' + (f4 && f4.code));
const f2061 = await c.waitFor(2061, 1500);

if (TABLE === 'hot') {
  t('登录推 S2C_2061', !!f2061 && f2061.code === 0, 'n=' + c.frames(2061).length);
  t('2061 it=1 显示入口', !!f2061 && num(f2061.d && f2061.d.it) === 1, 'd=' + JSON.stringify(f2061 && f2061.d));
} else {
  t('旧表登录不发 2061', c.frames(2061).length === 0, 'n=' + c.frames(2061).length);
}

/* 清空台账，保证第二轮/重复运行从 Stage1 开始 */
c.clear();
await c.send(9, { str: 'zgzlReset' }, 0);
const ackR = await c.waitFor(9, 1500);
t('GM zgzlReset ack code=0', !!ackR && ackR.code === 0, 'code=' + (ackR && ackR.code));

/* ① 2062 面板初始态 */
c.clear();
await c.send(2062, null, 0);
const f2062 = await c.waitFor(2062, 3000);
if (TABLE === 'hot') {
  const ti = taskOf(f2062);
  const info = infoOf(f2062);
  t('2062 回包 code=0', !!f2062 && f2062.code === 0, 'code=' + (f2062 && f2062.code));
  t('2062 当前任务 hyzx001', String(ti.strValue) === 'hyzx001', 'ti=' + JSON.stringify(ti));
  t('2062 初始 status=1', num(ti.intValue2) === 1, 'status=' + ti.intValue2);
  t('2062 初始 progress=0', num(ti.intValue) === 0, 'p=' + ti.intValue);
  t('2062 dayReward=1', num(info.dayReward) === 1, 'dayReward=' + info.dayReward);
  const now = Date.now();
  const CN = 8 * 3600 * 1000;
  const expMid = Math.floor((Math.floor((now + CN) / 86400000) * 86400000 + 86400000 - CN) / 1000);
  t('2062 fubenOpenTime=下一个 UTC+8 午夜秒', Math.abs(num(info.fubenOpenTime) - expMid) <= 10, 'got=' + info.fubenOpenTime + ' exp=' + expMid);
  t('2062 dayRewardTime 是当前毫秒', Math.abs(num(info.dayRewardTime) - now) <= 15000, 't=' + info.dayRewardTime);
} else {
  t('旧表 2062 只回空 ack（无 resp）', !!f2062 && f2062.code === 0 && f2062.d === null, 'bytes=' + (f2062 && f2062.bytes));
}

/* ② 签到 → 2062 状态 2 → 2063 领取 → 2062 推进 hyzx002 */
if (TABLE === 'hot') {
  c.clear();
  await c.send(9, { str: 'zgzlSignin' }, 0);
  const ackS = await c.waitFor(9, 1500);
  t('GM zgzlSignin ack code=0', !!ackS && ackS.code === 0);
  c.clear();
  await c.send(2062, null, 0);
  const pSign = await c.waitFor(2062, 3000);
  t('签到后 hyzx001 status=2', num(taskOf(pSign).intValue2) === 2, 'ti=' + JSON.stringify(taskOf(pSign)));
  t('签到后 hyzx001 progress=1', num(taskOf(pSign).intValue) === 1);

  c.clear();
  await c.send(2063, { str: 'hyzx001' }, 0);
  const f2063 = await c.waitFor(2063, 3000);
  const pAfter = await c.waitFor(2062, 3000);
  t('2063 领取 code=0', !!f2063 && f2063.code === 0, 'code=' + (f2063 && f2063.code));
  t('2063 新任务 hyzx002（status 1/2，活跃度可能已有历史）', String(directOf(f2063).strValue) === 'hyzx002' && [1, 2].includes(num(directOf(f2063).intValue2)), 'd=' + JSON.stringify(f2063 && f2063.d));
  t('2063 后补推 2062 面板', String(taskOf(pAfter).strValue) === 'hyzx002', 'ti=' + JSON.stringify(taskOf(pAfter)));
  t('hyzx001 三条 I 道具各推 S2C_10', c.frames(10).length >= 3, 'n10=' + c.frames(10).length);
  t('同日 dayReward 仍为 1（尚未领）', num(infoOf(pAfter).dayReward) === 1, 'dayReward=' + infoOf(pAfter).dayReward);

  c.clear();
  await c.send(2063, { str: 'hyzx001' }, 0);
  const fRepeat = await c.waitFor(2063, 2000);
  t('重复领 hyzx001 回 -1', !!fRepeat && fRepeat.code === -1, 'code=' + (fRepeat && fRepeat.code));
} else {
  c.clear();
  await c.send(2063, { str: 'hyzx001' }, 0);
  const f2063old = await c.waitFor(2063, 2000);
  t('旧表 2063 只回空 ack code=0', !!f2063old && f2063old.code === 0 && f2063old.d === null, 'bytes=' + (f2063old && f2063old.bytes));
}

/* ③ 2064 每日奖励 */
if (TABLE === 'hot') {
  c.clear();
  await c.send(2064, null, 0);
  const f2064 = await c.waitFor(2064, 3000);
  const pGift = await c.waitFor(2062, 3000);
  t('2064 每日奖励 code=0', !!f2064 && f2064.code === 0, 'code=' + (f2064 && f2064.code));
  t('2064 回包 str=hyzx001', String((f2064 && f2064.d && f2064.d.str) ?? '') === 'hyzx001', 'd=' + JSON.stringify(f2064 && f2064.d));
  t('2064 后 2062 dayReward=0', num(infoOf(pGift).dayReward) === 0, 'dayReward=' + infoOf(pGift).dayReward);
  t('hyzx001 每日奖励两条 I 道具 + 10004 绑钻', c.frames(10).length >= 2, 'n10=' + c.frames(10).length);
  c.clear();
  await c.send(2064, null, 0);
  const fGiftRepeat = await c.waitFor(2064, 2000);
  t('同日重复领每日奖励回 -1', !!fGiftRepeat && fGiftRepeat.code === -1, 'code=' + (fGiftRepeat && fGiftRepeat.code));
} else {
  c.clear();
  await c.send(2064, null, 0);
  const f2064old = await c.waitFor(2064, 2000);
  t('旧表 2064 只回空 ack code=0', !!f2064old && f2064old.code === 0 && f2064old.d === null, 'bytes=' + (f2064old && f2064old.bytes));
}

/* ④ HOT：活跃度 → 击杀，连领 Stage1 余下 4 条，验证 1→2 推进 */
if (TABLE === 'hot') {
  const gm = async (cmd, ms = 1500) => {
    c.clear(); await c.send(9, { str: cmd }, 0);
    const a = await c.waitFor(9, ms);
    t('GM ' + cmd.split(',')[0] + ' ack code=0', !!a && a.code === 0, 'code=' + (a && a.code));
  };
  const panel = async (label) => {
    c.clear(); await c.send(2062, null, 0);
    const f = await c.waitFor(2062, 3000);
    t(label + ' 2062 code=0', !!f && f.code === 0, 'code=' + (f && f.code));
    return taskOf(f);
  };
  const claim = async (id) => {
    c.clear(); await c.send(2063, { str: id }, 0);
    const f = await c.waitFor(2063, 3000);
    t('领取 ' + id + ' code=0', !!f && f.code === 0, 'code=' + (f && f.code));
    return directOf(f);
  };

  await gm('zgzlHyd,100');
  let ti = await panel('活跃度 100 后');
  t('hyzx002 达标 status=2', String(ti.strValue) === 'hyzx002' && num(ti.intValue2) === 2, 'ti=' + JSON.stringify(ti));
  ti = await claim('hyzx002');
  t('领 hyzx002 后切 hyzx003', String(ti.strValue) === 'hyzx003', 'ti=' + JSON.stringify(ti));

  await gm('zgzlKill,T_Bs5001004,1');
  ti = await panel('击杀 1 次加尔贡后');
  t('hyzx003 进度 1/1、status=2', String(ti.strValue) === 'hyzx003' && num(ti.intValue) === 1 && num(ti.intValue2) === 2, 'ti=' + JSON.stringify(ti));
  ti = await claim('hyzx003');
  t('领 hyzx003 后切 hyzx004', String(ti.strValue) === 'hyzx004', 'ti=' + JSON.stringify(ti));

  await gm('zgzlKill,T_Bs5002003,2');
  ti = await panel('击杀 2 次先驱者后');
  t('hyzx004 进度 2/2、status=2', String(ti.strValue) === 'hyzx004' && num(ti.intValue) === 2 && num(ti.intValue2) === 2, 'ti=' + JSON.stringify(ti));
  ti = await claim('hyzx004');
  t('领 hyzx004 后切 hyzx005', String(ti.strValue) === 'hyzx005', 'ti=' + JSON.stringify(ti));

  await gm('zgzlKill,T_Bs5003003,3');
  ti = await panel('击杀 3 次布格利尔后');
  t('hyzx005 进度 3/3、status=2', String(ti.strValue) === 'hyzx005' && num(ti.intValue) === 3 && num(ti.intValue2) === 2, 'ti=' + JSON.stringify(ti));
  c.clear();
  await c.send(2063, { str: 'hyzx005' }, 0);
  const fFinal = await c.waitFor(2063, 3000);
  const pNext = await c.waitFor(2062, 3000);
  t('Stage1 第 5 条领取 code=0', !!fFinal && fFinal.code === 0, 'code=' + (fFinal && fFinal.code));
  t('Stage1 全领完切到 Stage2/hlys001', String(directOf(fFinal).strValue) === 'hlys001', 'd=' + JSON.stringify(fFinal && fFinal.d));
  t('Stage2 面板 dayReward=0（当日已领）', num(infoOf(pNext).dayReward) === 0, 'dayReward=' + infoOf(pNext).dayReward);
} else {
  c.clear();
  await c.send(9, { str: 'zgzlReset' }, 0);
  await c.waitFor(9, 1500);
}

c.close();
await sleep(200);
console.log((fail ? 'FAIL' : 'PASS') + ' ' + pass + '/' + (pass + fail) + ' zgzl-e2e[' + TABLE + ']');
process.exit(fail ? 1 : 0);
