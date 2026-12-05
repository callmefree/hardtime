// 假客户端 ×2：A 发世界频道消息，B 应收到广播；再验证 356 的离线推送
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
const dec = (id, b) => { const n = msgmap.resp[String(id)]; if (!n) return null; const t = root.lookupType(n); return t.toObject(t.decode(b), { longs: Number, defaults: false }); };
const p = JSON.parse(readFileSync('server/data/world.json', 'utf8')).players[0];

function client(tag) {
  const ws = new WebSocket('ws://127.0.0.1:9100');
  let seq = 900;
  const got = [];
  ws.on('message', (raw) => {
    const b = Buffer.from(raw); const len = b.readInt32LE(0); const id = b.readUInt16LE(6); const u = b.readUInt16LE(8);
    if ([352, 356].includes(id)) {
      const d = len > 0 ? dec(id, b.subarray(14)) : null;
      got.push([id, d]);
      console.log(`[${tag}] <- S2C_${id} uuid=${u}`, JSON.stringify(d).slice(0, 160));
    }
  });
  const send = (id, o) => { ws.send(frame(id, seq++, enc(id, o))); return new Promise((r) => setTimeout(r, 300)); };
  return { ws, send, got };
}

const a = client('A'), b = client('B');
const ready = (c) => new Promise((r) => c.ws.on('open', r));
await Promise.all([ready(a), ready(b)]);
for (const c of [a, b]) {
  await c.send(1, { accId: p.accountId, token: '', svrId: '', pid: 'xgame', ver: '', via: '', os: 'Android', deviceID: '', devicetype: '' });
  await c.send(3, { str: p.id });
}
await new Promise((r) => setTimeout(r, 800));
await a.send(356, null);
await new Promise((r) => setTimeout(r, 300));
await a.send(351, { idx: 0, type: 1, msg: '大家好，这是单机服务端的世界频道', name: p.name, svrId: '1', playerId: p.id });
await new Promise((r) => setTimeout(r, 700));
const aGot352 = a.got.some(([id]) => id === 352), bGot352 = b.got.some(([id]) => id === 352);
const aGot356 = a.got.some(([id, d]) => id === 356 && d?.pushMessage?.length);
console.log(`A 收到 352=${aGot352} 356=${aGot356} / B 收到 352=${bGot352}`);
console.log(aGot352 && bGot352 && aGot356 ? 'PASS chat' : 'FAIL chat');
a.ws.close(); b.ws.close(); process.exit(0);
setTimeout(() => process.exit(0), 12000);
