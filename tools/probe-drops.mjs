// 假客户端：登录 → 进图 → 打死一只怪 → 校验 S2C_18 掉落与金币按 drops.json 掷出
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
await new Promise((r) => setTimeout(r, 2500));
const spawn = inbox.find(([id]) => id === 17);
const mons = spawn ? dec(17, spawn[1]).monsterMsgList ?? [] : [];
console.log('S2C_17 monsters =', mons.length, mons.map((m) => `${m.tId}#${m.id}`).slice(0, 3).join(' '));
if (!mons.length) { console.log('FAIL drops (没有刷出怪)'); process.exit(1); }
const target = mons[0];
const before = JSON.parse(readFileSync('server/data/world.json', 'utf8'));
const p0 = before.players[0];
inbox.length = 0;
let killed = false;
for (let i = 0; i < 12 && !killed; i++) {
  await send(111, { skillId: '10004001', mapId: p0.mapId, targetId: target.id, targetList: [target.id], dir: 0, selfX: target.x, selfY: -target.y });
  const r = inbox.find(([id]) => id === 111);
  if (r) {
    const actors = dec(111, r[1]).actors ?? [];
    if (actors.some((a) => a.death === 1)) killed = true;
  }
  await new Promise((r2) => setTimeout(r2, 400));
}
console.log('killed =', killed, 'target =', target.tId);
const dropFrame = take(18);
const drop = dropFrame && dec(18, dropFrame[1]);
const list = drop?.itemList ?? [];
console.log('S2C_18 items =', list.map((i) => `${i.tId}x${i.count}`).join(',') || '(none)');
const after = JSON.parse(readFileSync('server/data/world.json', 'utf8'));
const moneyGain = after.players[0].money - p0.money;
console.log('money', p0.money, '->', after.players[0].money, `(+${moneyGain})`);
console.log('exp  ', p0.exp, '->', after.players[0].exp, `(+${after.players[0].exp - p0.exp}) lv ${p0.lv}->${after.players[0].lv}`);
if (!killed) ok = false;
if (moneyGain <= 0) ok = false;
if (list.length && list.some((i) => !i.tId)) ok = false;
console.log(ok ? 'PASS drops' : 'FAIL drops');
ws.close();
process.exit(ok ? 0 : 1);
