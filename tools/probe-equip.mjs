// 直接以「假客户端」身份连本地服务端，验证穿/脱装备协议（不依赖游戏 UI 点击）。
// 用法：node tools/probe-equip.mjs [equipUuid]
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
function encode(id, obj) {
  const t = T(id);
  return t.encode(t.fromObject(obj)).finish();
}

const ws = new WebSocket(`ws://127.0.0.1:${PORT}`);
const pending = new Map();
ws.on('message', (raw) => {
  const b = Buffer.from(raw);
  const len = b.readInt32LE(0);
  const type = b.readUInt16LE(4);
  const msgId = b.readUInt16LE(6);
  const uuid = b.readUInt16LE(8);
  const code = b.readInt32LE(10);
  const payload = b.subarray(14);
  let decoded = null;
  const respName = msgmap.resp[String(msgId)];
  if (len > 0 && type === 3 && respName) {
    try { decoded = root.lookupType(respName).toObject(root.lookupType(respName).decode(payload), { longs: Number, defaults: false }); } catch {}
  }
  console.log(`<- S2C_${msgId} ${respName ?? '?'} code=${code} uuid=${uuid} bytes=${payload.length}`,
    decoded ? JSON.stringify(decoded).slice(0, 300) : '');
  const cb = pending.get(uuid);
  if (cb) { pending.delete(uuid); cb(msgId, code, decoded); }
});

let seq = 500;
function send(msgId, obj) {
  const uuid = seq++;
  ws.send(frameC2S(msgId, uuid, obj ? encode(msgId, obj) : null));
  console.log(`-> C2S_${msgId} ${typeName(msgId)} ${obj ? JSON.stringify(obj) : ''}`);
  // 服务端响应 uuid 常为 0，不能按 uuid 等回包；这里只发不等，靠固定 sleep 推进
  return new Promise((res) => setTimeout(() => res(null), 120));
}

const world = JSON.parse(readFileSync(new URL('../server/data/world.json', import.meta.url)));
const player = world.players[0];
const equip = player.items.find((i) => String(i.tempId).startsWith('F') || String(i.tempId).startsWith('E'));
const uuidArg = process.argv[2] || equip?.uuid;
if (!uuidArg) { console.log('存档里没有装备，先做任务拿奖励'); process.exit(1); }
console.log('player', player.name, 'equip', equip?.tempId, 'bag', equip?.bag, 'uuid', uuidArg);

ws.on('open', async () => {
  await send(1, { accId: player.accountId, token: '', svrId: '', pid: 'xgame', ver: '', via: '', os: 'Android', deviceID: '', devicetype: '' });
  await send(3, { str: player.id });
  await new Promise((r) => setTimeout(r, 300));
  console.log('--- put on ---');
  await send(52, { uuid: uuidArg, currIndexX: 4, currIndexY: 0, tarIndexX: 2, tarIndexY: 0 });
  await new Promise((r) => setTimeout(r, 300));
  const now = JSON.parse(readFileSync(new URL('../server/data/world.json', import.meta.url)));
  const e2 = now.players[0].items.find((i) => i.uuid === uuidArg);
  console.log('存档里该装备 bag/slot =', e2?.bag, e2?.slot);
  console.log('--- take off ---');
  await send(51, { uuid: uuidArg, currIndexX: 2, currIndexY: 0 });
  await new Promise((r) => setTimeout(r, 300));
  const now2 = JSON.parse(readFileSync(new URL('../server/data/world.json', import.meta.url)));
  const e3 = now2.players[0].items.find((i) => i.uuid === uuidArg);
  console.log('脱后 bag =', e3?.bag);
  ws.close();
  process.exit(0);
});
ws.on('error', (e) => { console.error('ws error', e.message); process.exit(1); });
setTimeout(() => { console.log('timeout'); process.exit(1); }, 15000);
