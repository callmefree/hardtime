// 假客户端：登录 → 开宝箱 → 校验 S2C_102/S2C_10 与存档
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
const enc = (id, o) => { const t = root.lookupType(msgmap.req[String(id)]); return t.encode(t.fromObject(o)).finish(); };
const ws = new WebSocket('ws://127.0.0.1:9100');
ws.on('message', (raw) => {
  const b = Buffer.from(raw); const len = b.readInt32LE(0); const id = b.readUInt16LE(6); const code = b.readInt32LE(10);
  const name = msgmap.resp[String(id)];
  if ([102, 10, 20].includes(id) && name) {
    const t = root.lookupType(name);
    const d = len > 0 ? t.toObject(t.decode(b.subarray(14)), { longs: Number, defaults: false }) : null;
    console.log(`<- S2C_${id} ${name} code=${code}`, JSON.stringify(d).slice(0, 200));
  }
});
let seq = 500;
const send = (id, o) => { ws.send(frame(id, seq++, enc(id, o))); console.log(`-> C2S_${id}`, JSON.stringify(o)); return new Promise((r) => setTimeout(r, 300)); };
const w = JSON.parse(readFileSync('server/data/world.json', 'utf8'));
const p = w.players[0];
ws.on('open', async () => {
  await send(1, { accId: p.accountId, token: '', svrId: '', pid: 'xgame', ver: '', via: '', os: 'Android', deviceID: '', devicetype: '' });
  await send(3, { str: p.id });
  await new Promise((r) => setTimeout(r, 600));
  const boxId = Object.keys(p.boxes ?? { '1': 0 })[0];
  await send(102, { str: boxId });
  await new Promise((r) => setTimeout(r, 600));
  const now = JSON.parse(readFileSync('server/data/world.json', 'utf8'));
  console.log('存档 boxes =', JSON.stringify(now.players[0].boxes), 'items =', now.players[0].items.length);
  ws.close(); process.exit(0);
});
setTimeout(() => process.exit(0), 12000);
