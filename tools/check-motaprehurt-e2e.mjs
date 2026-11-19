// tools/check-motaprehurt-e2e.mjs - 第 204 轮：1412 魔塔预伤害弹窗 双表端到端
// 用法：
//   PROTO_DIR=hot PORT=9106 TABLE=hot WORLD_FILE=... node tools/check-motaprehurt-e2e.mjs
//   PORT=9107 TABLE=old WORLD_FILE=... node tools/check-motaprehurt-e2e.mjs
// 断言依据（client-hot 实测）：
//   GuildMoTaManager 收到 S2C_1412 → showDlg(GuildMoTaPreHurtDlg, e)；
//   GuildMoTaPreHurtDlg.refresh：lbHurt = t.strValue（本阶段累计伤害），t.intValue>0 时按秒倒计时，
//   到点 onQuit 发 C2S_1415{str:curMapId} 并回公会面板。
// 服务端口径（不含任何自拟阈值）：
//   strValue = 本阶段在魔塔层图（fzmtzs_00N）里真实 C2S_111 扣血累计（由服务端实际扣血值累加）；
//   intValue = MotaState.phaseEndsAt 的剩余秒数（真实阶段计时器）。
// 旧表 proto/msgmap.json 的 1412 没有 resp 类型 ⇒ OLD 侧一帧都不该发。
import WebSocket from 'ws';
import protobuf from 'protobufjs';
import { readFileSync } from 'node:fs';

const TABLE = process.env.TABLE === 'old' ? 'old' : 'hot';
const DIR = TABLE === 'old' ? 'proto/' : 'proto/hot/';
const PORT = Number(process.env.PORT ?? 9100);
const HOST = process.env.HOST ?? '127.0.0.1';
const WORLD = process.env.WORLD_FILE ?? 'server/data/world.json';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const root = protobuf.loadSync(DIR + 'gamepb.proto');
const msgmap = JSON.parse(readFileSync(DIR + 'msgmap.json', 'utf8'));
const world = JSON.parse(readFileSync(WORLD, 'utf8'));
const ME = world.players.find((x) => x.accountId === 'test1');
if (!ME) { console.log('FAIL motaprehurt (missing test1 in ' + WORLD + ')'); process.exit(1); }

const FLOOR = 'fzmtzs_001';
const HOME = String(ME.mapId || 'm1001');

const frame = (id, uuid, body) => {
  const b = Buffer.alloc(8 + body.length);
  b.writeInt16LE(body.length + 6, 0); b.writeInt16LE(3, 2); b.writeInt16LE(id, 4); b.writeInt16LE(uuid, 6);
  Buffer.from(body).copy(b, 8); return b;
};
const enc = (id, o) => {
  if (o === null || o === undefined) return Buffer.alloc(0);
  const n = msgmap.req[String(id)];
  if (!n) return Buffer.alloc(0);
  const t = root.lookupType(n);
  return Buffer.from(t.encode(t.fromObject(o)).finish());
};
const dec = (id, buf) => { const n = msgmap.resp[String(id)]; if (!n) return null; const t = root.lookupType(n); return t.toObject(t.decode(buf), { longs: Number, defaults: false }); };

function client(tag) {
  const ws = new WebSocket('ws://' + HOST + ':' + PORT);
  let seq = 900; let netError = false;
  const got = [];
  let resolveOpen; const opened = new Promise((r) => { resolveOpen = r; });
  ws.on('open', () => resolveOpen());
  ws.on('error', () => { netError = true; resolveOpen(); });
  ws.on('message', (raw) => {
    const b = Buffer.from(raw);
    const id = b.readUInt16LE(6);
    const uuid = b.readUInt16LE(8); const code = b.readInt32LE(10);
    let d = null;
    if (msgmap.resp[String(id)] && b.length >= 14) { try { d = dec(id, b.subarray(14)); } catch (e) { d = null; } }
    got.push({ id, uuid, code, bodyLen: Math.max(0, b.length - 14), d });
  });
  const send = async (id, o) => { ws.send(frame(id, seq++, enc(id, o))); await sleep(220); };
  const clear = () => { got.length = 0; };
  const hits = (mid) => got.filter((x) => x.id === mid);
  const waitF = async (mid, pred = () => true, ms = 3000) => {
    const end = Date.now() + ms;
    for (;;) {
      const h = hits(mid).filter((x) => pred(x));
      if (h.length) return h[0];
      if (Date.now() >= end) return null;
      await sleep(40);
    }
  };
  return { tag, ws, send, clear, hits, got, opened, waitF, netError: () => netError };
}

const checks = []; const ck = (n, c) => checks.push([n, !!c]);
const lastAny = (c, mid) => { const h = c.hits(mid); return h.length ? h[h.length - 1] : null; };
const num = (v) => Number(v ?? 0);
const fake = (f) => (f && f.d) || {};

const A = client('A');
await A.opened;
if (A.netError()) { console.log('FAIL motaprehurt (ws connect error ' + HOST + ':' + PORT + ')'); process.exit(1); }
await A.send(1, { accId: 'test1' });
await A.send(3, { str: ME.id });
const f4 = await A.waitF(4, (x) => x.d !== null, 4000);
ck('登录回 S2C_4', !!f4 && num(f4.code) === 0);

if (TABLE === 'old') {
  // 旧表：1412 无 resp 类型 ⇒ 进魔塔层图只回 201，绝不能出现 1412
  A.clear();
  await A.send(209, { str: FLOOR });
  const f201 = await A.waitF(201, (x) => x.d !== null, 3000);
  await sleep(400);
  ck('OLD 进魔塔层图回 S2C_201', !!f201 && String(fake(f201).mapId ?? '') === FLOOR);
  ck('OLD 全程无 S2C_1412', A.hits(1412).length === 0);
  A.clear();
  await A.send(1415, { str: FLOOR });
  const ack = await A.waitF(1415, (x) => x.code === 0, 2500);
  ck('OLD 1415 空 ack code=0', !!ack);
  ck('OLD 1415 无正文', (lastAny(A, 1415)?.bodyLen ?? -1) === 0);
  let pass = 0;
  for (const [n, c] of checks) { if (c) pass++; else console.log('FAIL ' + n); }
  console.log((pass === checks.length ? 'PASS' : 'FAIL') + ' motaprehurt old ' + pass + '/' + checks.length);
  process.exit(pass === checks.length ? 0 : 1);
}

/* ---- 前置：1412 需要公会（motaStateOf 以 guild.id 为键） ---- */
const leaveAny = async (c) => {
  for (let i = 0; i < 4; i++) {
    await c.send(233, null);
    const info = await c.waitF(233, (x) => x.d !== null, 2000);
    if (!String(fake(info).guildId ?? '')) return;
    await c.send(248, null);
  }
};
await leaveAny(A);
await sleep(200);
A.clear();
await A.send(237, { strValue: '魔塔预伤害会', strValue2: '第204轮' });
const gCreate = await A.waitF(233, (x) => !!String(fake(x).guildId ?? ''), 3000);
ck('前置：A 有公会（1412 需要 MotaState）', !!gCreate);

/* ---- ① 进魔塔层图：立即收到 1412，伤害 0、倒计时为正 ---- */
A.clear();
await A.send(209, { str: FLOOR });
const f201 = await A.waitF(201, (x) => x.d !== null, 3000);
ck('进魔塔层图回 S2C_201', !!f201 && String(fake(f201).mapId ?? '') === FLOOR);
const f1412a = await A.waitF(1412, (x) => x.d !== null, 2500);
ck('进图收到 S2C_1412', !!f1412a);
ck('1412 code=0', !!f1412a && num(f1412a.code) === 0);
ck('1412 首次伤害为 0', String(fake(f1412a).strValue ?? '?') === '0');
const left1 = num(fake(f1412a).intValue);
ck('1412 倒计时来自真实阶段剩余秒（>0 且 <=10 分钟）', left1 > 0 && left1 <= 600, 'left=' + left1);

/* ---- ② 真实 C2S_111 打怪：扣血进 1412 台账（由服务端实际扣血累加） ---- */
const f17 = await A.waitF(17, (x) => x.d !== null, 4000);
const mons = ((f17 && fake(f17).monsterMsgList) || []).map((m) => String(m.id ?? '')).filter(Boolean);
ck('层图刷出真实小怪（FubenConfig.fzmtzs_001 spawns）', mons.length >= 1, 'n=' + mons.length);
const target = mons[0] || '';
let hitHurt = 0;
for (let i = 0; i < 4 && target; i++) {
  A.clear();
  await A.send(111, {
    skillId: '10004001', selfX: 3000, selfY: 1700, releaseX: 3000, releaseY: 1700,
    targetX: 3100, targetY: 1700, dir: 2, mapId: FLOOR, targetId: target,
    targetList: [target], startSing: -1, castingTime: 0,
  });
  const f111 = await A.waitF(111, (x) => x.d !== null, 2000);
  const act = ((f111 && fake(f111).actors) || []).find((a) => String(a.id ?? '') === target);
  if (!act) { ck('111 回包包含目标（真实扣血）', false); break; }
  hitHurt++;
  if (num(act.death) === 1 || num(act.curHp) === 0) break;
}
ck('真实扣血次数 >=1', hitHurt >= 1, 'hits=' + hitHurt);

/* ---- ③ 离开再回层图：1412 带着累计伤害 ---- */
A.clear();
await A.send(209, { str: HOME });
const back = await A.waitF(201, (x) => x.d !== null, 3000);
ck('离开层图回 S2C_201', !!back && String(fake(back).mapId ?? '') === HOME);
A.clear();
await A.send(209, { str: FLOOR });
await A.waitF(201, (x) => x.d !== null, 3000);
const f1412b = await A.waitF(1412, (x) => x.d !== null, 2500);
const dmg2 = num(fake(f1412b).strValue);
ck('回层图再收 1412', !!f1412b);
ck('1412 伤害 = 真实扣血累计（>0）', dmg2 > 0, 'dmg=' + dmg2);
ck('1412 倒计时仍在有效区间', num(fake(f1412b).intValue) > 0 && num(fake(f1412b).intValue) <= 600, 'left=' + num(fake(f1412b).intValue));

/* ---- ④ C2S_1415 退出：ack code=0，之后重新进入伤害归零 ---- */
A.clear();
await A.send(1415, { str: FLOOR });
const ack1415 = await A.waitF(1415, (x) => x.code === 0, 2500);
ck('1415 退出 ack code=0', !!ack1415);
A.clear();
await A.send(209, { str: FLOOR });
await A.waitF(201, (x) => x.d !== null, 3000);
const f1412c = await A.waitF(1412, (x) => x.d !== null, 2500);
ck('1415 后重进仍收到 1412', !!f1412c);
ck('1415 后伤害清零（台账按阶段重开）', String(fake(f1412c).strValue ?? '?') === '0', 'dmg=' + String(fake(f1412c).strValue));

let pass = 0;
for (const [n, c] of checks) { if (c) pass++; else console.log('FAIL ' + n); }
console.log((pass === checks.length ? 'PASS' : 'FAIL') + ' motaprehurt hot ' + pass + '/' + checks.length);
process.exit(pass === checks.length ? 0 : 1);
