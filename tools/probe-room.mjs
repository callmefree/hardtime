// 假客户端：组队副本房间 301 列表 → 302 建房 → 303 查房 → 304 加入 → 305 准备 → 309 开始 → 311 当前房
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
inbox.length = 0;
await send(301, { mapId: 'f1001' });
const l1 = take(301);
console.log('301 ->', l1 ? `rooms=${dec(301, l1[1]).room?.length ?? 0}` : 'NO RESPONSE');
if (!l1) ok = false;

inbox.length = 0;
await send(302, { mapId: 'f1001', zhanli: 5000, pwd: '', allocationType: 0, join: 0 });
const c = take(302);
const room = c && dec(302, c[1]);
console.log('302 ->', room ? `roomId=${room.roomId} name=${room.roomName} members=${room.playerInfo.length}` : 'NO RESPONSE');
if (!room?.roomId) ok = false;

inbox.length = 0;
await send(303, { str: room.roomId });
const q = take(303);
console.log('303 ->', q ? `leader=${dec(303, q[1]).leaderId} join=${dec(303, q[1]).join}` : 'NO RESPONSE');
if (!q) ok = false;

inbox.length = 0;
await send(305, { str: room.roomId, it: 1 });
const rdy = take(303);
console.log('305 ->', rdy ? `ready=${dec(303, rdy[1]).ready?.length ?? 0}` : 'NO PUSH');
if (!rdy) ok = false;

inbox.length = 0;
await send(309, { mapId: 'f1001', roomId: room.roomId });
const st = take(303);
console.log('309 ->', st ? `join=${dec(303, st[1]).join}` : 'NO PUSH');
if (!st || dec(303, st[1]).join !== 1) ok = false;

inbox.length = 0;
await send(311, null);
const cur = take(311);
console.log('311 ->', cur ? `roomId=${dec(311, cur[1]).roomId}` : 'NO RESPONSE');
if (!cur) ok = false;

inbox.length = 0;
await send(301, { mapId: 'f1001' });
const l2 = take(301);
console.log('301 after ->', l2 ? `rooms=${dec(301, l2[1]).room?.length ?? 0}` : 'NO RESPONSE');
if (!l2 || (dec(301, l2[1]).room?.length ?? 0) < 1) ok = false;

console.log(ok ? 'PASS room' : 'FAIL room');
ws.close();
process.exit(ok ? 0 : 1);
