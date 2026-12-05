// 假客户端：吃一份持续恢复食物 → 校验 S2C_112 BuffResp 的添加与到期移除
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
await new Promise((r) => setTimeout(r, 2000));
await send(22, { type: 0 });
const w = JSON.parse(readFileSync('server/data/world.json', 'utf8')).players[0];
const food = (w.items ?? []).find((i) => i.tempId === 'I0050001');
const spawn = inbox.find(([id]) => id === 17);
const mons = spawn ? dec(17, spawn[1]).monsterMsgList ?? [] : [];
if (!food) { console.log('FAIL buff (存档里没有 I0050001)'); process.exit(1); }
if (!mons.length) { console.log('FAIL buff (没有刷出怪)'); process.exit(1); }
const m = mons[0];
inbox.length = 0;
await send(6, { tid: 'I0050001', count: 1, uuid: food.uuid, indexNum: 0 });
// 同时贴到怪身边，让怪打我们 → 应挂 combatState
await send(13, { id: w.id, mapId: w.mapId, points: [{ x: m.x + 2, y: m.y, px: 0, py: 0 }] });
await new Promise((r) => setTimeout(r, 8000));
const frames = inbox.filter(([id]) => id === 112).map(([, b]) => dec(112, b)).flatMap((x) => x.buffs ?? []);
const add = frames.filter((b) => Number(b.type) === 0);
const tids = [...new Set(add.map((b) => b.tId))];
console.log('112 添加帧 tId =', JSON.stringify(tids), ' letfTimes =', JSON.stringify(add.map((b) => b.letfTime)));
inbox.length = 0;
await new Promise((r) => setTimeout(r, 6000));
const rem = inbox.filter(([id]) => id === 112).map(([, b]) => dec(112, b)).flatMap((x) => x.buffs ?? []).filter((b) => Number(b.type) === 1);
console.log('112 移除帧 tId =', JSON.stringify([...new Set(rem.map((b) => b.tId))]));
if (!tids.includes('recoveryHpMp')) ok = false;
if (!tids.includes('combatState')) ok = false;
if (!rem.length) ok = false;
console.log(ok ? 'PASS buff' : 'FAIL buff');
ws.close();
process.exit(ok ? 0 : 1);
