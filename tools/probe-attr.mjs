// 假客户端：杀掉一只怪 → 校验金币变化走 S2C_15（货币通道），而属性仍走 S2C_11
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
if (!mons.length) { console.log('FAIL attr (没有刷出怪)'); process.exit(1); }
inbox.length = 0;
await send(111, { skillId: '10004001', mapId: 'm1001', targetId: mons[0].id, targetList: [mons[0].id], targetX: mons[0].x, targetY: mons[0].y, dir: 2, startSing: -1, castingTime: 0 });
await new Promise((r) => setTimeout(r, 1500));
const c15 = inbox.filter(([id]) => id === 15).map(([, b]) => dec(15, b));
const c11 = inbox.filter(([id]) => id === 11).map(([, b]) => dec(11, b));
console.log('S2C_15（货币）帧数 =', c15.length, ' keys =', JSON.stringify(c15.flatMap((x) => (x.attrs ?? []).map((a) => a.key))));
console.log('S2C_11（属性）帧数 =', c11.length, ' keys =', JSON.stringify(c11.flatMap((x) => (x.attrs ?? []).map((a) => a.key))));
if (!c15.length) ok = false;
const c15keys = c15.flatMap((x) => (x.attrs ?? []).map((a) => Number(a.key)));
if (c15keys.some((k) => ![10001, 10002, 10003, 10004].includes(k))) ok = false;
const c11keys = c11.flatMap((x) => (x.attrs ?? []).map((a) => Number(a.key)));
if (c11keys.some((k) => [10001, 10002, 10003, 10004].includes(k))) ok = false;
console.log(ok ? 'PASS attr' : 'FAIL attr');
ws.close();
process.exit(ok ? 0 : 1);
