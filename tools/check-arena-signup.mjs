// tools/check-arena-signup.mjs - 第 106 轮 ArenaSignUpDlg 族 645/962/963/973/974 验证（只读、可复跑）
// 用法：
//   node tools/check-arena-signup.mjs --unit                     纯逻辑单测（无需服务）
//   TABLE=hot PORT=9106 WORLD_FILE=/workspace/.tmp/.../world.json node tools/check-arena-signup.mjs
// 客户端消费者：client-hot/ArenaSignUpDlg.ts
//   974 IdMsg -> Partners（players/skillPrograms 同长 >=3）；
//   645/973 IntStrMsg 方案 -> 推 199/1300 Int2StrMsg{intValue:方案,intValue2:6,strValue:伙伴id}；
//   963 Int3Str3Msg 三人报名 -> 推 962 ArenaRankInfo（>=3 行）；962 直请也回 ArenaRankInfo。
import WebSocket from 'ws';
import protobuf from 'protobufjs';
import { readFileSync } from 'node:fs';

const UNIT = process.argv.includes('--unit');
const TABLE = process.env.TABLE === 'old' ? 'old' : 'hot';
const DIR = TABLE === 'hot' ? 'proto/hot/' : 'proto/';
const PORT = Number(process.env.PORT ?? 9106);
const HOST = process.env.HOST ?? '127.0.0.1';
const WORLD = process.env.WORLD_FILE ?? 'server/data/world.json';
const P1 = 'rb-tf-1', P2 = 'rb-tf-2', P3 = 'rb-tf-3';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---- 纯逻辑单测 ----
if (UNIT) {
  const { AS_SCENE_ARENA, asProgram, asSignUp, asStateOf, asUsedPayload, asReset } = await import('../server/src/modules/arena/arenasignup.ts');
  const checks = [];
  const ck = (n, c) => checks.push([n, !!c]);
  const owner = 'unit-owner';
  asReset(owner);
  ck('AS_SCENE_ARENA == 6', AS_SCENE_ARENA === 6);
  ck('asProgram valid', asProgram(owner, P1, 2, 0) === true);
  ck('asProgram state type=0 written', asStateOf(owner)?.type === 0 && asStateOf(owner)?.ids[0] === P1);
  ck('asProgram bad id rejected', asProgram(owner, 'no-such', 1, 0) === false);
  ck('asProgram bad idx rejected', asProgram(owner, P2, 0, 0) === false);
  ck('asProgram type1 cross written', asProgram(owner, P2, 3, 1) === true && asStateOf(owner)?.type === 1);
  ck('asSignUp 3 distinct valid', asSignUp(owner, 1, [{ id: P1, program: 1 }, { id: P2, program: 2 }, { id: P3, program: 3 }]) === true);
  ck('asSignUp state 3 ids', (asStateOf(owner)?.ids ?? []).join(',') === [P1, P2, P3].join(','));
  ck('asSignUp duplicate rejected', asSignUp(owner, 1, [{ id: P1, program: 1 }, { id: P1, program: 2 }, { id: P3, program: 3 }]) === false);
  ck('asSignUp unknown id rejected', asSignUp(owner, 1, [{ id: 'x', program: 1 }, { id: P2, program: 2 }, { id: P3, program: 3 }]) === false);
  ck('asSignUp bad program rejected', asSignUp(owner, 1, [{ id: P1, program: 0 }, { id: P2, program: 2 }, { id: P3, program: 3 }]) === false);
  ck('asUsedPayload shape', JSON.stringify(asUsedPayload(P1, 2)) === JSON.stringify({ intValue: 2, intValue2: 6, strValue: P1 }));
  asReset(owner);
  ck('asReset clears', asStateOf(owner) === undefined);
  const pass = checks.filter(([, v]) => v).length;
  for (const [n, v] of checks) console.log((v ? '  ok ' : 'FAIL ') + n);
  console.log('unit ' + pass + '/' + checks.length);
  console.log(pass === checks.length ? 'PASS arena-signup-unit' : 'FAIL arena-signup-unit');
  process.exit(pass === checks.length ? 0 : 1);
}

// ---- 端到端 ----
const root = protobuf.loadSync(DIR + 'gamepb.proto');
const msgmap = JSON.parse(readFileSync(DIR + 'msgmap.json', 'utf8'));
const world = JSON.parse(readFileSync(WORLD, 'utf8'));
const hero = world.players.find((p) => p.accountId === 'test1');
if (!hero) { console.log('FAIL arena-signup (missing test1 in ' + WORLD + ')'); process.exit(1); }

const frame = (id, uuid, body) => {
  const b = Buffer.alloc(8 + body.length);
  b.writeInt16LE(body.length + 6, 0); b.writeInt16LE(3, 2); b.writeInt16LE(id, 4); b.writeInt16LE(uuid, 6);
  Buffer.from(body).copy(b, 8); return b;
};
const enc = (id, o) => { const n = msgmap.req[String(id)]; if (!n || o === null) return Buffer.alloc(0); const t = root.lookupType(n); return Buffer.from(t.encode(t.fromObject(o)).finish()); };
const dec = (id, buf) => { const n = msgmap.resp[String(id)]; if (!n) return null; const t = root.lookupType(n); return t.toObject(t.decode(buf), { longs: Number, defaults: false }); };
const WATCH = new Set([199, 1300, 962, 974]);
function client(tag) {
  const ws = new WebSocket('ws://' + HOST + ':' + PORT);
  let seq = 700; let netError = false;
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
const pick = (c, id, uuid = null) => c.got.find((f) => f.id === id && (uuid === null || f.uuid === uuid));
const resps = (c, id) => c.got.filter((f) => f.id === id && f.uuid !== 0);
const pushes = (c, id) => c.got.filter((f) => f.id === id && f.uuid === 0 && f.code === 0);

const a = client('A');
await a.opened;
if (a.netError()) { console.log('FAIL arena-signup (ws connect error ' + HOST + ':' + PORT + ')'); process.exit(1); }
const checks = [];
const ck = (n, v) => checks.push([n, !!v]);

await a.send(1, { accId: 'test1' });
await a.send(3, { str: hero.id });
await waitF(() => a.got.length > 0);
await sleep(150);

// 974：候选名单 >=3，skillPrograms 同长
a.clear();
await a.send(974, { str: 'arena' });
const d974 = await waitF(() => resps(a, 974)[0]?.d);
ck('974 resp has Partners', !!d974);
ck('974 players >= 3', (d974?.players ?? []).length >= 3);
ck('974 skillPrograms same length as players', (d974?.skillPrograms ?? []).length === (d974?.players ?? []).length);

// 645：方案选择 -> ack(code=0) + 199/1300 推送
a.clear();
await a.send(645, { intValue: 2, strValue: P1 });
await waitF(() => pick(a, 199) && pick(a, 1300));
const p199 = pick(a, 199), p1300 = pick(a, 1300);
ck('645 pushes 199', !!p199);
ck('645 pushes 1300', !!p1300);
ck('199 payload intValue=2 intValue2=6 strValue=P1', p199?.d?.intValue === 2 && p199?.d?.intValue2 === 6 && p199?.d?.strValue === P1);
ck('1300 payload mirrors 199', p1300?.d?.intValue === 2 && p1300?.d?.intValue2 === 6 && p1300?.d?.strValue === P1);

// 973：跨服方案选择（同载荷结构）
a.clear();
await a.send(973, { intValue: 3, strValue: P2 });
await waitF(() => pick(a, 199) && pick(a, 1300));
const q199 = pick(a, 199);
ck('973 pushes 199 with intValue=3', q199?.d?.intValue === 3 && q199?.d?.strValue === P2);

// 963：三人报名 -> 推 962 ArenaRankInfo >= 3 行
a.clear();
await a.send(963, { strValue: P1, strValue2: P2, strValue3: P3, intValue: 1, intValue2: 2, intValue3: 3 });
await waitF(() => pick(a, 962));
const d962 = pick(a, 962)?.d;
ck('963 pushes 962 ArenaRankInfo', !!d962);
ck('962 arenaRankPlayer >= 3', (d962?.arenaRankPlayer ?? []).length >= 3);

// 962 直请：也回 ArenaRankInfo
a.clear();
await a.send(962, null);
const d962r = await waitF(() => resps(a, 962)[0]?.d);
ck('962 direct request -> ArenaRankInfo resp', !!d962r);
ck('962 resp arenaRankPlayer >= 3', (d962r?.arenaRankPlayer ?? []).length >= 3);

const pass = checks.filter(([, v]) => v).length;
for (const [n, v] of checks) console.log((v ? '  ok ' : 'FAIL ') + n);
console.log('TABLE=' + TABLE + ' HOST=' + HOST + ':' + PORT + ' checks ' + pass + '/' + checks.length);
const ok = pass === checks.length && !a.netError();
console.log(ok ? 'PASS arena-signup' : 'FAIL arena-signup');
a.ws.close();
process.exit(ok ? 0 : 1);
