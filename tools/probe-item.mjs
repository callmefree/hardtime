// 假客户端验证「使用道具」（C2S_6）与背包数量回流。
// 用法：node tools/probe-item.mjs [tempId]
import WebSocket from 'ws';
import { readFileSync } from 'node:fs';
import protobuf from 'protobufjs';

const PORT = 9100;
const root = protobuf.loadSync(new URL('../proto/gamepb.proto', import.meta.url).pathname);
const msgmap = JSON.parse(readFileSync(new URL('../proto/msgmap.json', import.meta.url)));
const typeName = (id) => msgmap.req[String(id)];
const T = (id) => root.lookupType(typeName(id));

function frameC2S(msgId, uuid, payload) {
  const body = payload ?? new Uint8Array(0);
  const buf = Buffer.alloc(8 + body.length);
  buf.writeInt16LE(body.length + 6, 0);
  buf.writeInt16LE(3, 2);
  buf.writeInt16LE(msgId, 4);
  buf.writeInt16LE(uuid, 6);
  Buffer.from(body).copy(buf, 8);
  return buf;
}
const encode = (id, obj) => { const t = T(id); return t.encode(t.fromObject(obj)).finish(); };

const ws = new WebSocket(`ws://127.0.0.1:${PORT}`);
ws.on('message', (raw) => {
  const b = Buffer.from(raw);
  const len = b.readInt32LE(0);
  const msgId = b.readUInt16LE(6);
  const uuid = b.readUInt16LE(8);
  const code = b.readInt32LE(10);
  const payload = b.subarray(14);
  const respName = msgmap.resp[String(msgId)];
  let decoded = null;
  if (len > 0 && respName) {
    try {
      const t = root.lookupType(respName);
      decoded = t.toObject(t.decode(payload), { longs: Number, defaults: false });
    } catch {}
  }
  if ([6, 10, 11, 20].includes(msgId)) {
    console.log(`<- S2C_${msgId} ${respName ?? '?'} code=${code} uuid=${uuid}${decoded ? ' ' + JSON.stringify(decoded).slice(0, 260) : ''}`);
  }
});

let seq = 700;
const send = (msgId, obj) => {
  ws.send(frameC2S(msgId, seq++, obj ? encode(msgId, obj) : null));
  console.log(`-> C2S_${msgId} ${typeName(msgId)} ${JSON.stringify(obj ?? {})}`);
  return new Promise((r) => setTimeout(r, 200));
};

const world = JSON.parse(readFileSync(new URL('../server/data/world.json', import.meta.url)));
const player = world.players[0];
const tid = process.argv[2] || 'I0060001';
const it = player.items.find((i) => i.tempId === tid);
console.log('player', player.name, 'hp', player.hp, 'item', tid, 'count', it?.count, 'uuid', it?.uuid);

ws.on('open', async () => {
  await send(1, { accId: player.accountId, token: '', svrId: '', pid: 'xgame', ver: '', via: '', os: 'Android', deviceID: '', devicetype: '' });
  await send(3, { str: player.id });
  await new Promise((r) => setTimeout(r, 400));
  console.log('--- use item ---');
  await send(6, { tid, count: 1, uuid: it?.uuid, indexNum: 0 });
  await new Promise((r) => setTimeout(r, 500));
  const now = JSON.parse(readFileSync(new URL('../server/data/world.json', import.meta.url)));
  const p2 = now.players[0];
  console.log('存档: hp =', p2.hp, '该道具 =', JSON.stringify(p2.items.find((i) => i.tempId === tid)));
  ws.close();
  process.exit(0);
});
ws.on('error', (e) => { console.error('ws error', e.message); process.exit(1); });
setTimeout(() => { console.log('timeout'); process.exit(1); }, 15000);
