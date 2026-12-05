// 可复跑：验证经宿主 relay9100 (192.168.1.36:9100) 的 WebSocket 握手 + 游戏登录帧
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
const reqT = (id) => root.lookupType(msgmap.req[String(id)]);
const respT = (id) => root.lookupType(msgmap.resp[String(id)]);
const enc = (id, o) => { const t = reqT(id); return t.encode(t.fromObject(o ?? {})).finish(); };
const dec = (id, buf) => respT(id).toObject(respT(id).decode(buf), { longs: Number, defaults: false });
const URL = process.env.RELAY_URL ?? 'ws://192.168.1.36:9100';
const ws = new WebSocket(URL);
const got = [];
let netError = false;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
await new Promise((resolve) => {
  ws.on('open', resolve);
  ws.on('error', (e) => { netError = true; console.log('WS_ERROR', e.message); resolve(); });
});
if (netError) { console.log('FAIL relay-ws (connect error)'); process.exit(1); }
console.log('WS_OPEN', URL, 'acc=' + (process.env.RELAY_ACC ?? 'test1'));
ws.on('message', (raw) => {
  const b = Buffer.from(raw);
  const id = b.readUInt16LE(6); const len = b.readInt32LE(0);
  const payload = len > 0 ? b.subarray(14) : Buffer.alloc(0);
  try { got.push([id, dec(id, payload)]); } catch {}
});
ws.send(frame(1, 900, enc(1, { accId: process.env.RELAY_ACC ?? 'test1' })));
await sleep(800);
const s2c1 = got.find(([id]) => id === 1);
const players = s2c1 ? (s2c1[1]?.players ?? []) : [];
console.log('S2C_1 players=', players.length, 'has pmwfpcy8646b=', players.some((p) => p.id === (process.env.RELAY_ROLE ?? 'pmwfpcy8646b')));
ws.send(frame(3, 901, enc(3, { str: process.env.RELAY_ROLE ?? 'pmwfpcy8646b' })));
await sleep(800);
const ids = got.map(([id]) => id);
console.log('S2C after enterRole ids=', JSON.stringify(ids.slice(0, 20)));
const ok = players.length > 0 && players.some((p) => p.id === 'pmwfpcy8646b') && ids.includes(3);
console.log(ok ? 'PASS relay-chain (device-path handshake+login+enterRole)' : 'FAIL relay-chain');
ws.close();
process.exit(ok ? 0 : 1);
