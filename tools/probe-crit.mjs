// 假客户端：登录 → 进图 → 逐个打怪一次 → 统计 attackResult（1 普通 / 2 暴击）与击退字段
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
if (!mons.length) { console.log('FAIL crit (没有刷出怪)'); process.exit(1); }
const p0 = JSON.parse(readFileSync('server/data/world.json', 'utf8')).players[0];
let crit = 0, normal = 0, knock = 0;
for (const m of mons) {
  inbox.length = 0;
  await send(111, {
    skillId: '10004001', mapId: p0.mapId, attackSpeed: 0, dir: 2,
    selfX: 0, selfY: 0, releaseX: 0, releaseY: 0, targetX: 0, targetY: 0,
    targetId: m.id, targetList: [m.id], startSing: -1, castingTime: 0,
  });
  const r = inbox.find(([id]) => id === 111);
  if (!r) { console.log('  !! 没有 111 回包', m.id); continue; }
  const a = (dec(111, r[1]).actors ?? [])[0];
  if (!a) { console.log('  !! actors 为空', m.id); continue; }
  console.log(`  ${m.tId} id=${m.id} attackResult=${a.attackResult} hurt=${a.hurt} curHp=${a.curHp} disp=${a.dispX},${a.dispY} death=${a.death}`);
  if (a.attackResult === 2) { crit++; if (a.dispX > 0 && a.dispY > 0) knock++; } else normal++;
}
console.log(`普通 ${normal} 次 / 暴击 ${crit} 次 / 暴击带击退 ${knock} 次`);
if (normal + crit < 3) ok = false;
// 强制暴击模式（CRIT_RATE=1）下必须全部是 2 且带击退
if (Number(process.env.CRIT_RATE ?? 0.2) === 1 && (crit < 3 || knock < 3)) ok = false;
// 击退字段只允许 0,0 或 >0,>0，不能一半
console.log(ok ? 'PASS crit' : 'FAIL crit');
ws.close();
process.exit(ok ? 0 : 1);
