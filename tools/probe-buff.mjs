// 假客户端：吃一份持续恢复食物 → 校验 S2C_112 BuffResp 的添加与到期移除
import WebSocket from 'ws';
import { readFileSync } from 'node:fs';
import protobuf from 'protobufjs';
const root = protobuf.loadSync('proto/gamepb.proto');
const msgmap = JSON.parse(readFileSync('proto/msgmap.json', 'utf8'));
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
const w = JSON.parse(readFileSync('server/data/world.json', 'utf8')).players[0];
const food = (w.items ?? []).find((i) => i.tempId === 'I0050001');
if (!food) { console.log('FAIL buff (存档里没有 I0050001)'); process.exit(1); }
inbox.length = 0;
await send(6, { tid: 'I0050001', count: 1, uuid: food.uuid, indexNum: 0 });
await new Promise((r) => setTimeout(r, 1200));
const add = inbox.filter(([id]) => id === 112).map(([, b]) => dec(112, b));
const added = add.flatMap((x) => x.buffs ?? []).find((b) => Number(b.type) === 0);
console.log('添加帧：', added ? `${added.tId} layer=${added.layer} letfTime=${added.letfTime}` : '无');
inbox.length = 0;
await new Promise((r) => setTimeout(r, 6000));
const rem = inbox.filter(([id]) => id === 112).map(([, b]) => dec(112, b)).flatMap((x) => x.buffs ?? []).find((b) => Number(b.type) === 1);
console.log('移除帧：', rem ? `${rem.tId} type=1` : '无');
if (!added || added.tId !== 'recoveryHpMp') ok = false;
if (!rem) ok = false;
console.log(ok ? 'PASS buff' : 'FAIL buff');
ws.close();
process.exit(ok ? 0 : 1);
