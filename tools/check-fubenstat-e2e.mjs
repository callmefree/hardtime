// tools/check-fubenstat-e2e.mjs — 第 197 轮 副本伤害统计 340 端到端探针（真服、真帧、真解码）。
// 用法：TABLE=hot PORT=9106 WORLD_FILE=/workspace/.tmp/r197/w-stat-hot.json node tools/check-fubenstat-e2e.mjs
// HOT：登录 → 209 进 f1001 → 杀三只真实小怪 → 214 退出 → S2C_340 里必须有本人一行、hurtCount>0、
//      isZhujiao=1、name 以 "1." 开头；再次进图不攻击直接退出 ⇒ 不发空统计帧。
// OLD：340 没有 resp 类型，服务端必须不发（否则 encode 抛 no response type）。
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
if (!ME) { console.log('FAIL fubenstat-e2e (missing test1 in ' + WORLD + ')'); process.exit(1); }

const WATCH = new Set([3, 4, 17, 111, 201, 202, 340]);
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
  return { ws, got, send, clear, frames, last, waitFor, opened, close: () => ws.close() };
}

async function login(c) {
  await c.send(1, { accId: 'test1' }, 0);
  await c.send(3, { str: ME.id }, 0);
  return await c.waitFor(4, 4000);
}

const monsters = (f17) => {
  const list = (f17 && f17.d && f17.d.monsterMsgList) || [];
  return list.map((m) => ({ id: String(m.id ?? ''), tId: String(m.tId ?? ''), hp: Number(m.curHp ?? 0) })).filter((m) => m.id);
};

let pass = 0, fail = 0;
const t = (name, cond, extra) => { if (cond) pass++; else { fail++; console.log('FAIL ' + name + (extra ? ' :: ' + extra : '')); } };
const num = (v) => Number(v ?? 0);
const infoOf = (f) => (f && f.d) || {};

const c = newClient();
await c.opened;
const f4 = await login(c);
t('登录回 S2C_4', !!f4 && f4.code === 0, 'code=' + (f4 && f4.code));

/* ① 进 f1001，拿真实刷怪列表 */
c.clear();
await c.send(209, { str: 'f1001' }, 0);
const f201 = await c.waitFor(201, 3000);
const f17 = await c.waitFor(17, 3000);
const mons = monsters(f17);
t('进图回 S2C_201 f1001', !!f201 && infoOf(f201).mapId === 'f1001', 'map=' + infoOf(f201).mapId);
t('S2C_17 至少一只真实小怪', mons.length >= 1, 'n=' + mons.length + ' tids=' + mons.map((m) => m.tId).join(','));
t('本图小怪不含 BOSS（FubenConfig.boss 为空）', mons.every((m) => !String(m.tId).startsWith('Bs_')), 'tids=' + mons.map((m) => m.tId).join(','));

/* ② 真实 111 打死每只小怪（每只最多补 6 次，伤害由服务端实际扣血） */
for (const m of mons.slice(0, 6)) {
  for (let i = 0; i < 6; i++) {
    c.clear();
    await c.send(111, {
      skillId: '10004001', selfX: 3000, selfY: 1700, releaseX: 3000, releaseY: 1700,
      targetX: 3100, targetY: 1700, dir: 2, mapId: 'f1001', targetId: m.id,
      targetList: [m.id], startSing: -1, castingTime: 0,
    }, 0);
    const f111 = await c.waitFor(111, 1500);
    const act = ((f111 && f111.d && f111.d.actors) || []).find((a) => String(a.id ?? '') === m.id);
    if (!act) { t('111 回包包含目标 ' + m.id, false, 'bytes=' + (f111 && f111.bytes)); break; }
    if (num(act.death) === 1 || num(act.curHp) === 0) break;
  }
}

/* ③ 214 退出副本 → 340 统计 */
c.clear();
await c.send(214, { str: 'f1001' }, 0);
const f340 = await c.waitFor(340, 3500);
if (TABLE === 'hot') {
  const body = infoOf(f340);
  const groups = Array.isArray(body.hurt) ? body.hurt : [];
  const mine = groups.map((g) => (g.playerList || []).find((x) => String(x.id ?? '') === String(ME.id))).find(Boolean);
  t('HOT 340 回包 code=0', !!f340 && f340.code === 0, 'code=' + (f340 && f340.code));
  t('HOT 340 至少一组统计', groups.length >= 1, 'groups=' + groups.length);
  t('HOT 340 含本人行', !!mine, 'ids=' + groups.map((g) => (g.playerList || []).map((x) => x.id).join('+')).join(','));
  t('HOT 340 hurtCount>0（真实扣血）', !!mine && num(mine.hurtCount) > 0, 'hurt=' + (mine && mine.hurtCount));
  t('HOT 340 isZhujiao=1', !!mine && num(mine.isZhujiao) === 1, 'isZhujiao=' + (mine && mine.isZhujiao));
  t('HOT 340 name 以 1. 开头', !!mine && String(mine.name ?? '').startsWith('1.'), 'name=' + (mine && mine.name));
  t('HOT 340 job=玩家职业', !!mine && num(mine.job) === num(ME.vocation), 'job=' + (mine && mine.job) + ' exp=' + ME.vocation);
  t('HOT 340 dieCount>=0', !!mine && num(mine.dieCount) >= 0, 'die=' + (mine && mine.dieCount));
  t('HOT 340 bossHarmCount>=0', !!mine && num(mine.bossHarmCount) >= 0, 'boss=' + (mine && mine.bossHarmCount));
  const myGroup = groups.find((g) => (g.playerList || []).some((x) => String(x.id ?? '') === String(ME.id)));
  t('HOT 340 totalCount=hurtCount（默认伤害页签）', !!myGroup && num(myGroup.totalCount) === num(mine.hurtCount), 'total=' + (myGroup && myGroup.totalCount));
  t('HOT 340 每组恰好一行且主角行唯一', groups.every((g) => (g.playerList || []).length === 1 && (g.playerList || []).filter((x) => num(x.isZhujiao) === 1).length === 1), 'sizes=' + groups.map((g) => (g.playerList || []).length).join(','));

  /* ④ 二次进图不攻击直接退出 ⇒ 进图复位后没有有效统计，不应发空帧 */
  c.clear();
  await c.send(209, { str: 'f1001' }, 0);
  await c.waitFor(201, 3000);
  await c.waitFor(17, 3000);
  c.clear();
  await c.send(214, { str: 'f1001' }, 0);
  const f340b = await c.waitFor(340, 1200);
  t('HOT 二次进图零伤害不发 340', f340b === null, 'got=' + (f340b && JSON.stringify(infoOf(f340b)).slice(0, 200)));
} else {
  t('OLD 不发 340（无 resp 类型）', f340 === null, 'got=' + (f340 && f340.bytes));
  /* OLD 仍要能正常退出回主城 */
  const f201b = await c.waitFor(201, 2500);
  t('OLD 退出副本仍回 S2C_201', !!f201b && !!infoOf(f201b).mapId, 'map=' + infoOf(f201b).mapId);
}

c.close();
console.log((fail ? 'FAIL ' : 'PASS ') + pass + '/' + (pass + fail) + ' fubenstat-e2e[' + TABLE + ']');
process.exit(fail ? 1 : 0);
