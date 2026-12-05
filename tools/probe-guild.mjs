// 假客户端：帮派 233 信息 → 237 创建 → 233 复查 → 240 成员 → 250 申请 → 274 Boss
import WebSocket from 'ws';
import { readFileSync } from 'node:fs';
import protobuf from 'protobufjs';
const root = protobuf.loadSync('proto/hot/gamepb.proto');
const msgmap = JSON.parse(readFileSync('proto/hot/msgmap.json', 'utf8'));
const frame = (id, uuid, body) => {
  const b = Buffer.alloc(8 + body.length);
  b.writeInt16LE(body.length + 6, 0); b.writeInt16LE(3, 2); b.writeInt16LE(id, 4); b.writeInt16LE(uuid, 6);
  Buffer.from(body).copy(b, 8); return b;
};
const enc = (id, o) => { const n = msgmap.req[String(id)]; if (!n) return Buffer.alloc(0); const t = root.lookupType(n); return t.encode(t.fromObject(o ?? {})).finish(); };
// 未知响应 id（热更表新增的 49 等）不查类型，返回空对象；调用点用可选链/长度判断，不会因 undefined 崩
const dec = (id, buf) => { const n = msgmap.resp[String(id)]; if (!n) return {}; const t = root.lookupType(n); return t.toObject(t.decode(buf), { longs: Number, defaults: false }); };
const ws = new WebSocket('ws://127.0.0.1:9100');
const inbox = [];
ws.on('message', (raw) => {
  const b = Buffer.from(raw); const id = b.readUInt16LE(6); const len = b.readInt32LE(0); const code = b.readInt32LE(10);
  inbox.push([id, len > 0 ? b.subarray(14) : Buffer.alloc(0), code]);
});
let seq = 1000;
const send = (id, o) => { ws.send(frame(id, seq++, enc(id, o))); return new Promise((r) => setTimeout(r, 400)); };
const take = (id) => { const i = inbox.findIndex(([x]) => x === id); return i >= 0 ? inbox.splice(i, 1)[0] : null; };
await new Promise((r) => ws.on('open', r));
await send(1, { accId: 'test1' });
await send(3, { str: 'pmwfpcy8646b' });
await new Promise((r) => setTimeout(r, 800));

let ok = true;
inbox.length = 0;
await send(233);
const g0 = take(233);
const i0 = g0 && dec(233, g0[1]);
console.log('233 before ->', i0 ? `guildId='${i0.guildId}' info='${i0.info}'` : 'NO RESPONSE');
if (!g0) ok = false;
if (i0.guildId) console.log('     （存档里已有帮派，跳过创建步骤）');
else {
inbox.length = 0;
await send(237, { strValue: '晨曦公会', strValue2: '欢迎加入' });
const g1 = take(233);
const i1 = g1 && dec(233, g1[1]);
console.log('237 -> 233', i1 ? `name=${i1.bangpaiName} lv=${i1.lv} count=${i1.count} guildId=${i1.guildId}` : 'NO PUSH');
if (!i1?.bangpaiName) ok = false;
}

inbox.length = 0;
await send(240, { intValue: 0, strValue: '' });
const m = take(240);
const ml = m && dec(240, m[1]);
console.log('240 ->', ml ? `members=${ml.list?.length ?? 0} first=${ml.list?.[0]?.name} rank=${ml.list?.[0]?.rank}` : 'NO RESPONSE');
if (!ml?.list?.length) ok = false;

inbox.length = 0;
await send(250);
const a = take(250);
const al = a && dec(250, a[1]);
// 第 221 轮：申请列表为空时服务端整帧不发（空 repeated 编码 0 字节 ⇒ 客户端 body=null 会崩），
// 所以这里「无回包」是正确行为；新帮派不应再有伪造申请者。
console.log('250 ->', al ? `applies=${al.list?.length ?? 0} first=${al.list?.[0]?.name}` : 'NO FRAME (empty applies, expected)');
if (al && !al.list?.length) ok = false;

inbox.length = 0;
await send(274);
const bo = take(274);
const bl = bo && dec(274, bo[1]);
console.log('274 ->', bl ? `boss=${bl.bossInfo?.length ?? 0} map=${bl.bossInfo?.[0]?.mapId}` : 'NO RESPONSE');
if (!bl?.bossInfo?.length) ok = false;

inbox.length = 0;
await send(239, { it: 10002 });
const dn = take(239);
console.log('239 ->', dn ? `donate ack code=${dn[2]} bytes=${dn[1].length}` : 'NO RESPONSE');
if (!dn) ok = false;

inbox.length = 0;
await send(258);
const dl = take(258);
const dv = dl && dec(258, dl[1]);
console.log('258 ->', dv ? `money=${dv.money} left=${dv.count?.[0]?.it2} log=${dv.list?.length}` : 'NO RESPONSE');
if (!dv?.count?.length) ok = false;

inbox.length = 0;
await send(259);
const rk = take(259);
const rv = rk && dec(259, rk[1]);
console.log('259 ->', rv ? `rank n=${rv.list?.length} top=${rv.list?.[0]?.strValue}:${rv.list?.[0]?.strValue2}` : 'NO RESPONSE');
if (!rv?.list?.length) ok = false;

inbox.length = 0;
await send(263, { it: 0 });
const lg = take(263);
const lv = lg && dec(263, lg[1]);
console.log('263 ->', lv ? `logs=${lv.list?.length} first=${lv.list?.[0]?.eventId}` : 'NO RESPONSE');
if (!lv?.list?.length) ok = false;

inbox.length = 0;
await send(249, { it1: 1, it2: 15 });
const st = take(249);
console.log('249 ->', st ? `auto=${dec(249, st[1]).it1} limitLv=${dec(249, st[1]).it2}` : 'NO RESPONSE');
if (!st) ok = false;

// 第 221 轮：不再有 g-apply-1 伪造申请者。251 用一个不存在的 id 审批，服务端应跳过建档（不产生伪成员），
// 但仍要回 240 成员表（>=1 人：只有自己）与 251 的 ack 回调。
inbox.length = 0;
await send(251, { id: 0, strs: ['g-apply-1'] });
const ap = take(240);
const av = ap && dec(240, ap[1]);
console.log('251 -> 240', av ? `members=${av.list?.length}` : 'NO PUSH');
if (!av?.list?.length) ok = false;
if (av?.list?.some((m) => m.id === 'g-apply-1')) { console.log('     伪成员 g-apply-1 仍被建档（应已移除）'); ok = false; }

inbox.length = 0;
await send(264);
const pu = take(264);
console.log('264 ->', pu ? `push=${dec(264, pu[1]).pushMessage?.length}` : 'NO RESPONSE');
if (!pu) ok = false;

for (const id of [265, 266, 270]) {
  inbox.length = 0;
  await send(id);
  const r = take(id);
  const v = r && id !== 265 ? dec(id, r[1]) : null;
  const n = v ? (v.list?.length ?? v.items?.length ?? 0) : 0;
  console.log(id, '->', r ? (id === 265 ? 'ack' : `n=${n}`) : 'NO RESPONSE');
  if (!r) ok = false;
}

inbox.length = 0;
await send(268, { Id: 'eq-mwftdudo311', type: 0 });
const mv = take(268);
console.log('268 ->', mv ? `storeIn ok` : 'NO RESPONSE');

inbox.length = 0;
await send(268, { Id: 'eq-mwftdudo311', type: 1 });
const mv2 = take(268);
console.log('268 out ->', mv2 ? 'ok' : 'NO RESPONSE');

inbox.length = 0;
await send(271, { intValue: 0, strValue: 'm1003' });
const aw = take(271);
console.log('271 ->', aw ? `echo=${dec(271, aw[1]).strValue}` : 'NO RESPONSE');
if (!aw) ok = false;

inbox.length = 0;
await send(273, { str: 'm1003' });
const rk2 = take(273);
const rv2 = rk2 && dec(273, rk2[1]);
console.log('273 ->', rv2 ? `echo=${rv2.str}` : 'NO RESPONSE');
if (!rv2?.str) ok = false;

inbox.length = 0;
await send(275, { str: 'm1003' });
const rk3 = take(275);
const rv3 = rk3 && dec(275, rk3[1]);
console.log('275 ->', rv3 ? `rank n=${rv3.arenaRankPlayer?.length} my=${rv3.myRank}` : 'NO RESPONSE');
if (!rv3?.arenaRankPlayer?.length) ok = false;

if (process.env.KEEP) { console.log('（KEEP=1，跳过退出帮派）'); console.log(ok ? 'PASS guild' : 'FAIL guild'); ws.close(); process.exit(ok ? 0 : 1); }

inbox.length = 0;
await send(248);
const q = take(233);
const qv = q && dec(233, q[1]);
console.log('248 ->', qv ? `guildId='${qv.guildId}' info='${qv.info}'` : 'NO PUSH');
if (!q || qv.guildId) ok = false;

console.log(ok ? 'PASS guild' : 'FAIL guild');
ws.close();
process.exit(ok ? 0 : 1);
