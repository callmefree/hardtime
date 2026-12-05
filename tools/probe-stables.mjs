// 假客户端：马厩 684 + 682（sendMsgCallBack，校验回显 uuid）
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
const ws = new WebSocket('ws://127.0.0.1:9100');
let ok = false;
ws.on('message', (raw) => {
  const b = Buffer.from(raw); const len = b.readInt32LE(0); const id = b.readUInt16LE(6); const u = b.readUInt16LE(8);
  const name = msgmap.resp[String(id)];
  if ([682, 684].includes(id) && name) {
    const t = root.lookupType(name);
    const d = len > 0 ? t.toObject(t.decode(b.subarray(14)), { longs: Number, defaults: false }) : null;
    console.log(`<- S2C_${id} ${name} uuid=${u}`, JSON.stringify(d));
    if (id === 682 && u > 0 && d?.mountIds?.strs?.length) ok = true;  // 682 是 sendMsgCallBack，uuid 必须回显
  }
});
let seq = 80;
const send = (id, o) => { ws.send(frame(id, seq++, enc(id, o))); console.log(`-> C2S_${id}`, JSON.stringify(o ?? null)); return new Promise((r) => setTimeout(r, 320)); };
ws.on('open', async () => {
  const p = JSON.parse(readFileSync('server/data/world.json', 'utf8')).players[0];
  await send(1, { accId: p.accountId, token: '', svrId: '', pid: 'xgame', ver: '', via: '', os: 'Android', deviceID: '', devicetype: '' });
  await send(3, { str: p.id });
  await new Promise((r) => setTimeout(r, 700));
  await send(684, null);
  await send(682, { it: 0 });
  await new Promise((r) => setTimeout(r, 500));
  console.log(ok ? 'PASS stables' : 'FAIL stables');
  ws.close(); process.exit(0);
});
setTimeout(() => process.exit(0), 12000);
