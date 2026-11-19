// tools/check-guildlongpop-e2e.mjs - 第 207 轮：公会龙 / 终极 Boss 伤害飘字 1640 / 1820 双表 e2e
// 用法：
//   PROTO_DIR=hot PORT=9106 TABLE=hot WORLD_FILE=... node tools/check-guildlongpop-e2e.mjs
//   PORT=9107 TABLE=old WORLD_FILE=... node tools/check-guildlongpop-e2e.mjs
// 断言依据（client-hot 实测）：
//   GuildLongTeamInfoDlg 的 btnEnter 直接发 C2S_1631{mapId:longMapId,roomId} —— 1631/1811 就是「进 Boss 图」；
//   GuildLongPopDlg.refresh 只读 strValue（formatNum），5 秒后自动退出并补发 C2S_214。
// 服务端口径：strValue = 该玩家本场在 Boss 图里累计的真实扣血（C2S_111 实际 hurt，进图复位）。
// 旧表 proto/msgmap.json 的 1640/1820 没有 resp 类型 ⇒ OLD 侧一帧都不该发。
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
if (!ME) { console.log('FAIL guildlongpop (missing test1 in ' + WORLD + ')'); process.exit(1); }

const LONG_MAP = 'fns004';
const ULT_MAP = 'fbp006';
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
  const send = async (id, o) => { ws.send(frame(id, seq++, enc(id, o))); await sleep(200); };
  const clear = () => { got.length = 0; };
  const hits = (mid) => got.filter((x) => x.id === mid);
  const waitF = async (mid, pred = () => true, ms = 4000) => {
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
const fake = (f) => (f && f.d) || {};
const num = (v) => Number(v ?? 0);
const monList = (f17) => ((f17 && fake(f17).monsterMsgList) || []).filter((m) => !!String(m.tId ?? ''));
const tIdsOf = (f17) => monList(f17).map((m) => String(m.tId));
const instIdsOf = (f17) => monList(f17).map((m) => String(m.id ?? '')).filter(Boolean);

const A = client('A');
await A.opened;
if (A.netError()) { console.log('FAIL guildlongpop (ws connect error ' + HOST + ':' + PORT + ')'); process.exit(1); }
await A.send(1, { accId: 'test1' });
await A.send(3, { str: ME.id });
const f4 = await A.waitF(4, (x) => x.d !== null, 5000);
ck('登录回 S2C_4', !!f4 && num(f4.code) === 0);

// —— 公会对齐：先退会，再建会（A 是会长，1631/1811 才有权限）——
for (let i = 0; i < 4; i++) {
  await A.send(233, null);
  const g = lastAny(A, 233);
  if (!g || !String(fake(g).guildId ?? '')) break;
  await A.send(248, null);
  await sleep(260);
}
A.clear();
await A.send(237, { strValue: '巨龙会' + (Date.now() % 1000), strValue2: '第207轮' });
await A.waitF(233, (x) => !!String(fake(x).guildId ?? ''), 3000);
const gInfo = lastAny(A, 233);
const gid = String(fake(gInfo).guildId ?? '');
ck('建会成功（gid 非空）', gid.length > 0);

// —— 长队 Boss 图：1622 物化房间 → 1631 进场 → 201 + 17 ——
const LONG_ROOM = 'gl-' + gid;
const ULT_ROOM = 'gu-' + gid;
A.clear();
await A.send(1622, { str: LONG_MAP });
await sleep(200);
A.clear();
const u1631 = A.send(1631, { mapId: LONG_MAP, roomId: LONG_ROOM });
const ack1631 = await A.waitF(1631, () => true, 3000);
ck('1631 会长进场 code=0', !!ack1631 && num(ack1631.code) === 0);
const f201L = await A.waitF(201, (x) => String(fake(x).mapId ?? '') === LONG_MAP, 4000);
ck('进场后回 S2C_201 mapId=' + LONG_MAP, !!f201L);
const f17L = await A.waitF(17, (x) => tIdsOf(x).length > 0, 4000);
const monsL = tIdsOf(f17L);
ck('公会龙图刷出 Boss（FubenBossConfig）', monsL.length >= 1);
ck('Boss 是 Mt_Bs5003001', monsL.includes('Mt_Bs5003001'));

// —— 真实扣血：C2S_111 打 Boss（targetId 必须是实例 id，不是模板 tId）——
let hitL = false;
for (const mid of instIdsOf(f17L).slice(0, 2)) {
  A.clear();
  await A.send(111, { skillId: '10004001', targetId: mid, mapId: LONG_MAP });
  const r111 = await A.waitF(111, () => true, 2500);
  if (r111 && num(r111.code) === 0) { hitL = true; break; }
}
ck('111 对 Boss 施法 code=0', hitL);

// —— 离开 → HOT 收 1640 飘字（strValue 是真实扣血）——
A.clear();
await A.send(214, { str: LONG_MAP });
const f201Home = await A.waitF(201, (x) => String(fake(x).mapId ?? '') !== LONG_MAP, 4000);
ck('214 离开后回主城 / 非 Boss 图', !!f201Home);
if (TABLE === 'old') {
  await sleep(400);
  ck('OLD 全程不发 1640', A.hits(1640).length === 0);
  ck('OLD 全程不发 1820', A.hits(1820).length === 0);
  const f = checks.filter(([, ok]) => !ok);
  for (const [n, ok] of checks) if (!ok) console.log('FAIL ' + n);
  console.log(`${f.length ? 'FAIL' : 'PASS'} ${checks.length - f.length}/${checks.length} guildlongpop-e2e[old]`);
  process.exit(f.length ? 1 : 0);
}
const p1640 = await A.waitF(1640, () => true, 4000);
ck('HOT 离开长队 Boss 图推 1640', !!p1640);
const dmgL = Number(String(fake(p1640).strValue ?? ''));
ck('1640 strValue 是正数毫秒级伤害文本', Number.isFinite(dmgL) && dmgL > 0);
ck('长队 Boss 图不发 340（避免两个弹窗互抢）', A.hits(340).length === 0);

// —— 终极 Boss 图：1802 物化 → 1811 进场 → 201 + 17（fbp006 有 4 只）——
A.clear();
await A.send(1802, { mapId: ULT_MAP });
await sleep(200);
A.clear();
const u1811 = A.send(1811, { mapId: ULT_MAP, roomId: ULT_ROOM });
const ack1811 = await A.waitF(1811, () => true, 3000);
ck('1811 会长进场 code=0', !!ack1811 && num(ack1811.code) === 0);
const f201U = await A.waitF(201, (x) => String(fake(x).mapId ?? '') === ULT_MAP, 4000);
ck('进场后回 S2C_201 mapId=' + ULT_MAP, !!f201U);
const f17U = await A.waitF(17, (x) => tIdsOf(x).length > 0, 4000);
const monsU = tIdsOf(f17U);
ck('终极 Boss 图刷出 4 只 Boss', monsU.length === 4);
ck('含 G_bp002001', monsU.includes('G_bp002001'));

let hitU = false;
for (const mid of instIdsOf(f17U).slice(0, 2)) {
  A.clear();
  await A.send(111, { skillId: '10004001', targetId: mid, mapId: ULT_MAP });
  const r111 = await A.waitF(111, () => true, 2500);
  if (r111 && num(r111.code) === 0) { hitU = true; break; }
}
ck('111 对终极 Boss 施法 code=0', hitU);

A.clear();
await A.send(214, { str: ULT_MAP });
const f201Home2 = await A.waitF(201, (x) => String(fake(x).mapId ?? '') !== ULT_MAP, 4000);
ck('214 离开终极 Boss 图后回城', !!f201Home2);
const p1820 = await A.waitF(1820, () => true, 4000);
ck('HOT 离开终极 Boss 图推 1820', !!p1820);
const dmgU = Number(String(fake(p1820).strValue ?? ''));
ck('1820 strValue 是正数伤害文本', Number.isFinite(dmgU) && dmgU > 0);
ck('终极 Boss 图不发 340', A.hits(340).length === 0);

const f = checks.filter(([, ok]) => !ok);
for (const [n, ok] of checks) if (!ok) console.log('FAIL ' + n);
console.log(`${f.length ? 'FAIL' : 'PASS'} ${checks.length - f.length}/${checks.length} guildlongpop-e2e[hot]`);
process.exit(f.length ? 1 : 0);
