// 假客户端验证藏品激活（C2S_81）→ S2C_84(CardInfo) 与存档状态。
// 用法：node tools/probe-card.mjs [cardId]
import WebSocket from 'ws';
import { readFileSync } from 'node:fs';
import protobuf from 'protobufjs';

const PORT = 9100;
const root = protobuf.loadSync(new URL('../proto/gamepb.proto', import.meta.url).pathname);
const msgmap = JSON.parse(readFileSync(new URL('../proto/msgmap.json', import.meta.url)));
const typeName = (id) => msgmap.req[String(id)];
const frame = (msgId, uuid, payload) => {
  const body = payload ?? new Uint8Array(0);
  const buf = Buffer.alloc(8 + body.length);
  buf.writeInt16LE(body.length + 6, 0); buf.writeInt16LE(3, 2);
  buf.writeInt16LE(msgId, 4); buf.writeInt16LE(uuid, 6);
  Buffer.from(body).copy(buf, 8);
  return buf;
};
const encode = (id, obj) => { const t = root.lookupType(typeName(id)); return t.encode(t.fromObject(obj)).finish(); };

const ws = new WebSocket(`ws://127.0.0.1:${PORT}`);
ws.on('message', (raw) => {
  const b = Buffer.from(raw); const len = b.readInt32LE(0); const msgId = b.readUInt16LE(6);
  const code = b.readInt32LE(10); const payload = b.subarray(14);
  const name = msgmap.resp[String(msgId)];
  let d = null;
  if (len > 0 && name) { try { const t = root.lookupType(name); d = t.toObject(t.decode(payload), { longs: Number, defaults: false }); } catch {} }
  if ([4, 84, 85, 20].includes(msgId)) console.log(`<- S2C_${msgId} ${name ?? '?'} code=${code}${d ? ' ' + JSON.stringify(d).slice(0, 240) : ''}`);
});

let seq = 900;
const send = (id, obj) => { ws.send(frame(id, seq++, obj ? encode(id, obj) : null)); console.log(`-> C2S_${id} ${typeName(id)} ${JSON.stringify(obj ?? {})}`); return new Promise((r) => setTimeout(r, 200)); };

const world = JSON.parse(readFileSync(new URL('../server/data/world.json', import.meta.url)));
const p = world.players[0];
const id = process.argv[2] || '1';
console.log('player', p.name, 'lv', p.lv, 'card', id, 'state', JSON.stringify(p.cards?.[id] ?? null));

ws.on('open', async () => {
  await send(1, { accId: p.accountId, token: '', svrId: '', pid: 'xgame', ver: '', via: '', os: 'Android', deviceID: '', devicetype: '' });
  await send(3, { str: p.id });
  await new Promise((r) => setTimeout(r, 400));
  await send(81, { str: id });
  await new Promise((r) => setTimeout(r, 400));
  const now = JSON.parse(readFileSync(new URL('../server/data/world.json', import.meta.url)));
  console.log('存档 cards[' + id + '] =', JSON.stringify(now.players[0].cards?.[id] ?? null));
  ws.close(); process.exit(0);
});
ws.on('error', (e) => { console.error('ws error', e.message); process.exit(1); });
setTimeout(() => { console.log('timeout'); process.exit(1); }, 15000);
