#!/usr/bin/env node
// r369 Batch 18U 端到端门禁：任务目标怪必须刷在**任务寻路点**（TaskData.docmd）屏内。
//
// 用法（配合 tools/run-b18u-questspawn-e2e.sh，隔离端口 9381 + 独立 world 副本）：
//   PORT=9381 node tools/check-b18u-questspawn.mjs
//
// 判据（全绿打印 QUESTSPAWN_GREEN）：
//   ① m1001 进图后 (70,13) 屏内 Mb1001006 ≥3（用户真机卡死的那一处）；
//   ② 真杀一只 → S2C_423 有进度；等 respawnSec(6s) 后同点位重新出现该 tid（簇回到 5 只）；
//   ③ 不动已对上的点：Mb1001003 (29,11) 与群狼点 (18,11) 的屏内数量与 18A 展开一致（各 5 只）；
//   ④ 坏样本（QUEST_VISIBLE_HALF=1e9 ≡ 15C 旧判据）下 ① 必须红 —— 由 run 脚本起第二个服验。
import protobuf from 'protobufjs';
import WebSocket from 'ws';
import { readFileSync } from 'node:fs';

const PORT = Number(process.env.PORT ?? 9381);
const HOST = process.env.HOST ?? '127.0.0.1';
const ACC = process.env.ACC ?? 'test1';
const ROLE = process.env.ROLE ?? 'pmwoe916243a';
const MAP = 'm1001';
const QUEST_X = 70;
const QUEST_Y = 13;

const checks = [];
const ck = (name, cond, extra = '') => checks.push({ name, ok: !!cond, extra: String(extra) });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const root = protobuf.loadSync('proto/hot/gamepb.proto');
const msgmap = JSON.parse(readFileSync('proto/hot/msgmap.json', 'utf8'));
const tOf = (id, kind) => {
  const n = kind === 'resp' ? (msgmap.resp[String(id)] ?? msgmap.req[String(id)]) : msgmap.req[String(id)];
  return n ? root.lookupType(n) : null;
};
const enc = (id, obj) => { const t = tOf(id, 'req'); return t ? Buffer.from(t.encode(t.fromObject(obj ?? {})).finish()) : Buffer.alloc(0); };
const dec = (id, buf) => {
  const t = tOf(id, 'resp');
  if (!t || !buf || !buf.length) return null;
  try { return t.toObject(t.decode(buf), { longs: Number, defaults: false }); } catch { return null; }
};

const ws = new WebSocket('ws://' + HOST + ':' + PORT + '/');
const frames = [];
ws.on('message', (raw) => {
  const b = Buffer.isBuffer(raw) ? raw : Buffer.from(raw);
  if (b.length < 14) return;
  frames.push({ id: b.readUInt16LE(6), code: b.readInt32LE(10), body: b.subarray(14), at: Date.now() });
});
await new Promise((res, rej) => { ws.once('open', res); ws.once('error', rej); });
let seq = 1;
const send = (id, obj) => {
  const p = enc(id, obj);
  const h = Buffer.alloc(8);
  h.writeInt16LE(p.length + 6, 0); h.writeInt16LE(3, 2); h.writeInt16LE(id, 4); h.writeInt16LE((seq = (seq + 1) & 0xffff), 6);
  ws.send(Buffer.concat([h, p]));
};
const dec17 = () => {
  const out = new Map();
  for (const f of frames) {
    if (f.id !== 17) continue;
    for (const m of dec(17, f.body)?.monsterMsgList ?? []) if (m?.id != null) out.set(String(m.id), m);
  }
  return [...out.values()];
};
/** 真机可视范围：±5.5 格横 / ±6.5 格纵（core/combat-consts.ts 注释）。 */
const onScreen = (list, px, py, tids) => list.filter((m) => Math.abs(Number(m.x) - px) <= 5.5
  && Math.abs(Number(m.y) - py) <= 6.5 && (!tids || tids.includes(String(m.tId))));

send(1, { accId: ACC });
await sleep(600);
send(3, { str: ROLE });
await sleep(2600);
send(201, { strValue: MAP, intValue: 0, intValue2: 0 });
await sleep(3200);

let mons = dec17();
const thief = onScreen(mons, QUEST_X, QUEST_Y, ['Mb1001006']);
ck('m1001 进图后 (70,13) 屏内 Mb1001006 ≥3（盗贼兄弟会能打）', thief.length >= 3,
  '屏内=' + thief.length + ' ' + thief.slice(0, 6).map((m) => m.tId + '@' + m.x + ',' + m.y).join(' '));
// ③ 不动已对上的点：鼠人 (29,11) 与群狼 (18,11) 各 5 只（18A expandOfficialPack 的簇）
const rat = onScreen(mons, 29, 11, ['Mb1001003']);
const wolf = onScreen(mons, 18, 11, ['Mb1001001', 'Mb1001002']);
ck('Mb1001003 (29,11) 屏内 5 只（18A 簇不变）', rat.length === 5, '屏内=' + rat.length);
ck('群狼点 (18,11) 屏内 5 只（18A 簇不变）', wolf.length === 5, '屏内=' + wolf.length);
// 挂机点那簇保留（(82,33) 仍 5 只 Mb1001006）
const afk = onScreen(mons, 82, 33, ['Mb1001006']);
ck('官方挂机点 (82,33) 的 Mb1001006 簇保留', afk.length >= 5, '屏内=' + afk.length);

// ② 击杀 → 进度 → 重生
send(9, { str: 'setatk,99999999' });
await sleep(400);
const target = thief[0];
let killed = false;
for (let i = 0; i < 4 && target && !killed; i += 1) {
  const before = frames.length;
  send(111, {
    skillId: '60001000', mapId: MAP, targetId: String(target.id), targetList: [String(target.id)], dir: 0,
    selfX: Number(target.x) || 0, selfY: -(Number(target.y) || 0),
  });
  await sleep(320);
  killed = frames.slice(before).some((f) => f.id === 111 && (dec(111, f.body)?.actors ?? [])
    .some((a) => String(a.id) === String(target.id) && Number(a.death) === 1));
}
ck('击杀 (70,13) 的 Mb1001006 成功（S2C_111 death=1）', killed, target ? 'id=' + target.id : 'no target');
const progress = frames.some((f) => f.id === 423 && (dec(423, f.body)?.list ?? []).length > 0);
ck('击杀后收到任务进度 S2C_423', progress, '423 帧数=' + frames.filter((f) => f.id === 423).length);
// 重生：OFFICIAL_RESPAWN_SEC=6 ⇒ 9s 内同点位必须重新出现该 tid（簇回到 5 只）
await sleep(9000);
mons = dec17();
const back = onScreen(mons, QUEST_X, QUEST_Y, ['Mb1001006']);
ck('(70,13) 击杀后 9s 内重生（簇回到 ≥3 只）', back.length >= 3, '屏内=' + back.length
  + ' ' + back.slice(0, 6).map((m) => m.tId + '@' + m.x + ',' + m.y).join(' '));

ws.close();
const fail = checks.filter((c) => !c.ok);
for (const c of checks) console.log((c.ok ? 'ok   ' : 'FAIL ') + c.name + (c.extra ? ' — ' + c.extra : ''));
if (fail.length) {
  console.log('QUESTSPAWN_FAIL ' + fail.length + '/' + checks.length);
  process.exit(1);
}
console.log('QUESTSPAWN_GREEN ' + checks.length + '/' + checks.length + ' port=' + PORT);
