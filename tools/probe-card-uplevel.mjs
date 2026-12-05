import WebSocket from 'ws';
import { readFileSync } from 'node:fs';
import protobuf from 'protobufjs';
const root = protobuf.loadSync('/workspace/hardtime/proto/hot/gamepb.proto');
const msgmap = JSON.parse(readFileSync('/workspace/hardtime/proto/msgmap.json'));
const reqT = (id) => root.lookupType(msgmap.req[String(id)]);
const frame = (id, uuid, body) => {
  const b = Buffer.alloc(8 + body.length);
  b.writeInt16LE(body.length + 6, 0); b.writeInt16LE(3, 2); b.writeInt16LE(id, 4); b.writeInt16LE(uuid, 6);
  Buffer.from(body).copy(b, 8); return b;
};
const enc = (id, o) => { const t = reqT(id); return t.encode(t.fromObject(o)).finish(); };
const ws = new WebSocket('ws://127.0.0.1:9100');
ws.on('message', (raw) => {
  const b = Buffer.from(raw); const len = b.readInt32LE(0); const id = b.readUInt16LE(6); const code = b.readInt32LE(10);
  const name = msgmap.resp[String(id)];
  if ([84, 20, 10].includes(id)) {
    let d = null;
    if (len > 0 && name) { try { const t = root.lookupType(name); d = t.toObject(t.decode(b.subarray(14)), { longs: Number, defaults: false }); } catch {} }
    console.log(`<- S2C_${id} ${name} code=${code}`, d ? JSON.stringify(d).slice(0, 160) : '');
  }
});
let seq = 300;
const send = (id, o) => { ws.send(frame(id, seq++, enc(id, o))); console.log(`-> C2S_${id} ${JSON.stringify(o)}`); return new Promise((r) => setTimeout(r, 250)); };
const w = JSON.parse(readFileSync('/workspace/hardtime/server/data/world.json'));
const p = w.players[0];
ws.on('open', async () => {
  await send(1, { accId: p.accountId, token: '', svrId: '', pid: 'xgame', ver: '', via: '', os: 'Android', deviceID: '', devicetype: '' });
  await send(3, { str: p.id });
  await new Promise((r) => setTimeout(r, 400));
  await send(82, { str: '1' });
  await new Promise((r) => setTimeout(r, 400));
  const now = JSON.parse(readFileSync('/workspace/hardtime/server/data/world.json'));
  console.log('存档 cards[1] =', JSON.stringify(now.players[0].cards?.['1']), 'money', now.players[0].money);
  ws.close(); process.exit(0);
});
setTimeout(() => process.exit(0), 12000);
