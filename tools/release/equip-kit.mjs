// tools/release/equip-kit.mjs - 把 v0.1 新手礼包从装备包(4)穿到身上(2)：武器槽0 / 盾槽11。
// 用法：HOST=192.168.1.36 PORT=9100 ACC=v01 node tools/release/equip-kit.mjs
import WebSocket from 'ws';
import protobuf from 'protobufjs';
import { readFileSync } from 'node:fs';

const DIR = (process.env.PROBE_DIR ?? 'proto/hot').replace(/\/?$/, '/');
const PORT = Number(process.env.PORT ?? 9100);
const HOST = process.env.HOST ?? '127.0.0.1';
const ACC = String(process.env.ACC ?? 'v01');
const root = protobuf.loadSync(DIR + 'gamepb.proto');
const msgmap = JSON.parse(readFileSync(DIR + 'msgmap.json', 'utf8'));
const typeOf = (mid, dir) => { const n = msgmap[dir]?.[String(mid)]; return n ? root.lookupType(n) : null; };
const enc = (mid, obj) => { const t = typeOf(mid, 'req'); return t ? Buffer.from(t.encode(t.fromObject(obj)).finish()) : Buffer.alloc(0); };
const dec = (mid, buf) => { const t = typeOf(mid, 'resp'); return t && buf.length ? t.toObject(t.decode(buf), { longs: Number, defaults: false }) : {}; };
const frame = (id, uuid, body) => { const b = Buffer.alloc(8 + body.length); b.writeInt16LE(body.length + 6, 0); b.writeInt16LE(3, 2); b.writeInt16LE(id, 4); b.writeInt16LE(uuid, 6); body.copy(b, 8); return b; };

const ws = new WebSocket('ws://' + HOST + ':' + PORT + '/');
const resps = [];
let uuid = 1;
await new Promise((res, rej) => { ws.once('open', res); ws.once('error', rej); });
ws.on('message', (raw) => {
  const b = Buffer.isBuffer(raw) ? raw : Buffer.from(raw);
  if (b.length < 14) return;
  resps.push({ id: b.readUInt16LE(6), code: b.readInt32LE(10), body: b.subarray(14) });
});
const send = async (mid, obj, waitMs = 2500, want = mid) => {
  const before = resps.length;
  ws.send(frame(mid, (uuid = (uuid + 1) & 0xffff), enc(mid, obj ?? {})));
  const t0 = Date.now();
  while (Date.now() - t0 < waitMs) {
    await new Promise((r) => setTimeout(r, 25));
    const hit = resps.slice(before).find((r) => r.id === want);
    if (hit) return { ...hit, d: dec(want, hit.body) };
  }
  return null;
};

const login = await send(1, { accId: ACC });
if (!login || login.code !== 0) { console.log('EQUIP_FAIL login ' + (login?.code)); process.exit(1); }
const role = login.d.players?.[0];
if (!role) { console.log('EQUIP_FAIL no role'); process.exit(1); }
const enter = await send(3, { str: role.id });
if (!enter || enter.code !== 0) { console.log('EQUIP_FAIL enter ' + (enter?.code)); process.exit(1); }
const bag = await send(8, { it: 4 });
const items = (bag?.d?.items ?? []).filter((x) => String(x.tempId).startsWith('E0'));
const weapon = items.find((x) => x.tempId === 'E01000001');
const shield = items.find((x) => x.tempId === 'E00000004');
if (!weapon) { console.log('EQUIP_FAIL weapon not in bag4: ' + JSON.stringify(items.map((x) => x.tempId))); process.exit(1); }
const r1 = await send(52, { uuid: weapon.uuid, currIndexX: 4, currIndexY: weapon.currIndexY ?? 0, tarIndexX: 2, tarIndexY: 0 }, 3000, 10);
console.log('EQUIP_WEAPON', weapon.uuid, r1 ? 'ok' : 'no-frame');
if (shield) {
  const r2 = await send(52, { uuid: shield.uuid, currIndexX: 4, currIndexY: shield.currIndexY ?? 1, tarIndexX: 2, tarIndexY: 11 }, 3000, 10);
  console.log('EQUIP_SHIELD', shield.uuid, r2 ? 'ok' : 'no-frame');
}
console.log('EQUIP_OK acc=' + ACC + ' role=' + role.id);
ws.close();
