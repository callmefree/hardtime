// 假客户端：好友 377 列表 → 371 加好友 → 375 同意 → 373 删除 → 377 复查
import WebSocket from 'ws';
import { readFileSync } from 'node:fs';
import protobuf from 'protobufjs';
const root = protobuf.loadSync('proto/gamepb.proto');
const msgmap = JSON.parse(readFileSync('proto/msgmap.json', 'utf8'));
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
  const b = Buffer.from(raw); const id = b.readUInt16LE(6); const len = b.readInt32LE(0);
  if (msgmap.resp[String(id)] && len > 0) inbox.push([id, b.subarray(14)]);
});
let seq = 800;
const send = (id, o) => { ws.send(frame(id, seq++, enc(id, o))); return new Promise((r) => setTimeout(r, 350)); };
const take = (id) => { const i = inbox.findIndex(([x]) => x === id); return i >= 0 ? inbox.splice(i, 1)[0][1] : null; };

await new Promise((r) => ws.on('open', r));
await send(1, { accId: 'test1' });
await send(3, { str: 'pmwfpcy8646b' });
await new Promise((r) => setTimeout(r, 700));

// 幂等：先删掉历史残留的探针好友，保证同一份 world.json 可反复跑
for (const id of ['f-demo-x', 'f-demo-y']) await send(373, { strValue: id, intValue: 1 });
inbox.length = 0;
await send(377, null);
const first = take(377); const b1 = first && dec(377, first);
console.log('377 friendlist =', b1?.friendlist?.map((f) => `${f.id}/${f.name}/lv${f.lv}/on${f.isOnLine}`));
console.log('377 lianxi =', b1?.LianxiRen?.length, 'blacklist =', b1?.blacklist?.length);

inbox.length = 0;
await send(371, { strs: ['f-demo-x'], id: 1 });
const r371 = take(371); console.log('371 ->', r371 && JSON.stringify(dec(371, r371)).slice(0, 200));

inbox.length = 0;
await send(375, { strs: ['f-demo-y'], id: 2 });
const r375 = take(375); console.log('375 ->', r375 && JSON.stringify(dec(375, r375)).slice(0, 200));

inbox.length = 0;
await send(373, { strValue: 'f-demo-x', intValue: 1 });
const r373 = take(373); console.log('373 ->', r373 && JSON.stringify(dec(373, r373)));

inbox.length = 0;
await send(377, null);
const r2 = take(377); const b2 = r2 && dec(377, r2);
console.log('after =', b2?.friendlist?.map((f) => f.id));
const ok = !!b1 && !!b2 && b2.friendlist.length === b1.friendlist.length + 1
  && b2.friendlist.some((f) => f.id === 'f-demo-y') && !b2.friendlist.some((f) => f.id === 'f-demo-x');
console.log(ok ? 'PASS friend' : 'FAIL friend');
ws.close();
process.exit(ok ? 0 : 1);
