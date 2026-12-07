// tools/check-b19j-mpregen.mjs — r374 Batch 19J 端到端：登录 → 换图 → 连放技能打空蓝 → 回蓝 → 再放神圣打击。
//
// 现场（v01，04:03:40.597 enter role / 04:03:42.534 SCENE LEAVE m1001，相差 1.937s）：
//   客户端登录后 1.9s 踩点传送（C2S_211），loginbatch 排定的 2s playerTick 定时器被 sceneDestroy
//   连带 clearTimeout ⇒ playerTick **从未启动**。此后 6 分钟：currMp 恒 0、零 AOI、零红点，
//   客户端 SkillConditionChecker.checkExpend 拦住所有主动技能，自动战斗退化成普攻 60000001。
//
// 本探针用**真实 C2S 序列**复刻这条路径，断言五件事：
//   ① 换图真的发生（S2C_201）—— 这是让 tick 定时器被连带取消的那一步；
//   ② 连放技能能把蓝打空（currMp ≤ 200）；
//   ③ 打空后 10s 内 currMp 回升到 ≥200（神圣打击 60001001 的 expend）；
//   ④ 回蓝推送节奏约 1s（官服 20261124-s1 实测中位 1001ms）；
//   ⑤ 蓝够了以后真实发一帧 C2S_111 60001001，服务端扣蓝 200（客户端放行后技能确实打出去）。
//
// 用法（见 tools/run-b19j-mpregen.sh：自动备 world 副本、起隔离服、跑完停服）：
//   PORT=9352 node tools/check-b19j-mpregen.mjs
// 退出码 0 = 全绿（打印 B19J_MPREGEN_GREEN），1 = 红。
import WebSocket from 'ws';
import protobuf from 'protobufjs';
import { readFileSync } from 'node:fs';

const HOST = process.env.HOST ?? '127.0.0.1';
const PORT = Number(process.env.PORT ?? 9352);
const ACC = process.env.ACC ?? 'test1';
const TRANSFER = process.env.B19J_TRANSFER !== '0'; // 默认复刻「登录后 ~1.2s 换图」这条真实路径
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const root = protobuf.loadSync('proto/hot/gamepb.proto');
const msgmap = JSON.parse(readFileSync('proto/hot/msgmap.json', 'utf8'));
const T = (mid, dir) => { const n = msgmap[dir]?.[String(mid)]; return n ? root.lookupType(n) : null; };
const enc = (mid, o) => { const t = T(mid, 'req'); return t ? Buffer.from(t.encode(t.fromObject(o)).finish()) : Buffer.alloc(0); };
const dec = (mid, buf) => { const t = T(mid, 'resp'); return t && buf.length ? t.toObject(t.decode(buf), { longs: Number, defaults: false }) : {}; };

const checks = [];
const ck = (name, cond, extra = '') => checks.push([name, !!cond, String(extra)]);

const ws = new WebSocket('ws://' + HOST + ':' + PORT + '/');
const frames = [];
let uuid = 1;
ws.on('message', (raw) => {
  const b = Buffer.from(raw);
  if (b.length < 14) return;
  const id = b.readUInt16LE(6);
  frames.push({ t: Date.now(), id, code: b.readInt32LE(10), bytes: b.length, d: dec(id, b.subarray(14)) });
});
const send = (mid, o) => {
  const body = enc(mid, o);
  const f = Buffer.alloc(8 + body.length);
  f.writeInt16LE(body.length + 6, 0); f.writeInt16LE(3, 2); f.writeInt16LE(mid, 4);
  f.writeInt16LE((uuid = (uuid + 1) & 0xffff), 6); body.copy(f, 8); ws.send(f);
};
const mpOf = (f) => { const a = (f?.d?.attrs ?? []).find((x) => Number(x.key) === 25); return a ? Number(a.value) : null; };
const mpFramesSince = (t) => frames.filter((f) => f.id === 11 && f.t >= t && mpOf(f) !== null);

await new Promise((res, rej) => { ws.once('open', res); ws.once('error', rej); });
send(1, { accId: ACC });
await sleep(400);
const loginRes = frames.filter((f) => f.id === 1).pop();
const me = (loginRes?.d?.players ?? [])[0];
ck('C2S_1 登录并拿到角色', !!me, me ? 'id=' + me.id : 'none');
if (!me) { console.log('B19J_MPREGEN_FAIL pass=0 fail=1 (no player)'); process.exit(1); }
send(3, { str: me.id });
await sleep(300);

const fromMap = String(me.mapId ?? 'm1001');
if (TRANSFER) {
  // 复刻 v01：登录 +1.2s 踩点传送（C2S_211），此时 2s 的 playerTick 定时器还没到点。
  await sleep(1200);
  const tfId = process.env.B19J_TRANSFER_ID ?? '1';
  send(211, { strValue: fromMap, strValue2: tfId });
  await sleep(1600);
  ck('换图发生（S2C_201）—— 让 tick 定时器被连带取消的那一步', frames.some((f) => f.id === 201),
    'S2C_201 n=' + frames.filter((f) => f.id === 201).length + ' from=' + fromMap);
}

// 连放技能把蓝打空。真实圣骑士序列：60002001(100) / 60001001(200) / 60003001(100) / 60004001(100)。
// 服务端不校验 CD（官服同），所以 240ms 一帧连续放是合法的 C2S 序列。
const CYCLE = ['60002001', '60001001', '60003001', '60004001'];
const castSkill = (skillId) => send(111, {
  skillId, attackSpeed: 3, selfX: 8850, selfY: 570,
  releaseX: 8850, releaseY: 570, targetX: 8850, targetY: 570, dir: 6,
  mapId: String(me.mapId ?? 'm1003'), targetId: me.id, targetList: [me.id],
  startSing: -1, castingTime: 0,
});

const tCast = Date.now();
let lowest = null;
for (let i = 0; i < 24; i += 1) {
  castSkill(CYCLE[i % CYCLE.length]);
  await sleep(200);
  const seen = mpFramesSince(tCast).map(mpOf);
  lowest = seen.length ? Math.min(...seen) : null;
  if (lowest !== null && lowest <= 200) break;
}
await sleep(300);
ck('连放技能后蓝被打空（currMp ≤ 200）', lowest !== null && lowest <= 200, 'lowest=' + lowest);

// 回蓝观察窗口：10 秒内 currMp 必须回升到 ≥200，且节奏约 1s。
const tWatch = Date.now();
await sleep(10000);
const watchFrames = mpFramesSince(tWatch);
const watchVals = watchFrames.map(mpOf);
const top = watchVals.length ? Math.max(...watchVals) : null;
ck('10s 内 currMp 回升到 ≥200（官服 7.5%/s）', top !== null && top >= 200, 'max=' + top + ' seq=' + watchVals.join('/'));

// 回蓝节奏：相邻帧间隔 0.6~2.5s 算合规（官服中位 1001ms；我方 tick 也是 1s）。
const gaps = [];
for (let i = 1; i < watchFrames.length; i += 1) gaps.push(watchFrames[i].t - watchFrames[i - 1].t);
const okGaps = gaps.filter((g) => g >= 600 && g <= 2500);
ck('回蓝推送节奏约 1s（官服中位 1001ms）', gaps.length > 0 && okGaps.length >= Math.ceil(gaps.length * 0.6),
  'n=' + gaps.length + ' gaps=' + gaps.join('/'));

// 蓝够了以后真实发一帧神圣打击，服务端必须扣 200（客户端 checkExpend 放行后的那一帧）。
const mpNow = mpFramesSince(tWatch).pop();
const mpBeforeVal = mpOf(mpNow);
const beforeIdx = frames.length;
castSkill('60001001');
await sleep(900);
const afterVals = frames.slice(beforeIdx).filter((f) => f.id === 11 && mpOf(f) !== null).map(mpOf);
const expectMp = Math.max(0, mpBeforeVal - 200);
ck('再放神圣打击扣蓝 200（服务端权威扣蓝生效）', mpBeforeVal !== null && afterVals.includes(expectMp),
  'before=' + mpBeforeVal + ' expect=' + expectMp + ' got=' + afterVals.join('/'));

ws.close();
let pass = 0, fail = 0;
for (const [name, ok, extra] of checks) {
  if (ok) { pass += 1; console.log('PASS ' + name + (extra ? ' :: ' + extra : '')); }
  else { fail += 1; console.log('FAIL ' + name + (extra ? ' :: ' + extra : '')); }
}
console.log('b19j-mpregnen summary pass=' + pass + ' fail=' + fail);
if (fail) { console.log('B19J_MPREGEN_FAIL pass=' + pass + ' fail=' + fail); process.exit(1); }
console.log('B19J_MPREGEN_GREEN pass=' + pass + ' fail=0');
process.exit(0);