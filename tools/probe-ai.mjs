// 假客户端：登录 → 进图 → 走到怪旁边 → 观察 S2C_13 巡逻/追击与 S2C_111 还手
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
const dec = (id, buf) => { const t = root.lookupType(msgmap.resp[String(id)]); return t.toObject(t.decode(buf), { longs: Number, defaults: false }); };
const ws = new WebSocket('ws://127.0.0.1:9100');
const inbox = [];
ws.on('message', (raw) => {
  const b = Buffer.from(raw); const id = b.readUInt16LE(6); const len = b.readInt32LE(0); const code = b.readInt32LE(10);
  if (msgmap.resp[String(id)]) inbox.push([id, len > 0 ? b.subarray(14) : Buffer.alloc(0), code]);
});
let seq = 1000;
const send = (id, o) => { ws.send(frame(id, seq++, enc(id, o))); return new Promise((r) => setTimeout(r, 400)); };
const take = (id) => { const i = inbox.findIndex(([x]) => x === id); return i >= 0 ? inbox.splice(i, 1)[0] : null; };
await new Promise((r) => ws.on('open', r));
await send(1, { accId: 'test1' });
await send(3, { str: 'pmwfpcy8646b' });
await new Promise((r) => setTimeout(r, 800));

let ok = true;
await new Promise((r) => setTimeout(r, 2500));
const spawn = inbox.find(([id]) => id === 17);
const mons = spawn ? dec(17, spawn[1]).monsterMsgList ?? [] : [];
if (!mons.length) { console.log('FAIL ai (没有刷出怪)'); process.exit(1); }
const target = mons[0];
const p0 = JSON.parse(readFileSync('server/data/world.json', 'utf8')).players[0];
console.log('target =', target.tId, `@${target.x},${target.y}`);

// 先站在远处（> 视野 12 格）观察巡逻是否被节流
await send(13, { id: p0.id, mapId: p0.mapId, points: [{ x: target.x + 30, y: target.y, px: 0, py: 0 }] });
inbox.length = 0;
await new Promise((r) => setTimeout(r, 5000));
const farSteps = inbox.filter(([id]) => id === 13).length;
console.log('远处 5s 内怪物移动帧 =', farSteps, '(应为 0，视野外不推送)');

// 走到怪旁边 2 格：应触发追击/攻击
inbox.length = 0;
await send(13, { id: p0.id, mapId: p0.mapId, points: [{ x: target.x + 2, y: target.y, px: 0, py: 0 }] });
await new Promise((r) => setTimeout(r, 9000));
const steps = inbox.filter(([id]) => id === 13).length;
const hits = inbox.filter(([id]) => id === 111);
// batch55 探针修正（batch54a 建议）：Boss 技能 S2C_111 有起手预警帧（startSing=1, hurt=0，
// 官服 f1001 样本同样如此），不能要求每帧 hurt>0；只断言存在非起手帧的真实伤害 hurt>0。
const hitFrames = hits.map(([, b]) => dec(111, b));
const windups = hitFrames.filter((f) => Number(f.startSing ?? 0) === 1);
const realHurts = hitFrames
  .filter((f) => Number(f.startSing ?? 0) !== 1)
  .flatMap((f) => (f.actors ?? []).map((a) => Number(a.hurt ?? 0)))
  .filter((h) => h > 0);
console.log('近身 9s 内移动帧 =', steps, ' 攻击帧 =', hits.length, ' 起手预警帧 =', windups.length, ' 真实伤害 =', realHurts.join(','));
const hpAfter = JSON.parse(readFileSync('server/data/world.json', 'utf8')).players[0].hp;
console.log('存档 hp =', hpAfter, '(受到攻击后应下降)');
if (farSteps !== 0) ok = false;
if (!hits.length) ok = false;
if (!realHurts.length) ok = false;
console.log(ok ? 'PASS ai' : 'FAIL ai');
ws.close();
process.exit(ok ? 0 : 1);
