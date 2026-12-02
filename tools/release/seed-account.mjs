// tools/release/seed-account.mjs - 给 v0.1 内测号预置一个 1 级角色（不参与门禁）。
// 用法：PORT=9100 ACC=v01 node tools/release/seed-account.mjs
import WebSocket from 'ws';
import protobuf from 'protobufjs';
import { readFileSync } from 'node:fs';

const DIR = (process.env.PROBE_DIR ?? 'proto/hot').replace(/\/?$/, '/');
const PORT = Number(process.env.PORT ?? 9100);
const HOST = process.env.HOST ?? '127.0.0.1';
const ACC = String(process.env.ACC ?? 'v01');
const NAME = String(process.env.NAME ?? 'v01hero');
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
const send = async (mid, obj, waitMs = 2500) => {
  const before = resps.length;
  ws.send(frame(mid, (uuid = (uuid + 1) & 0xffff), enc(mid, obj ?? {})));
  const t0 = Date.now();
  while (Date.now() - t0 < waitMs) {
    await new Promise((r) => setTimeout(r, 25));
    const hit = resps.slice(before).find((r) => r.id === mid);
    if (hit) return { ...hit, d: dec(mid, hit.body) };
  }
  return null;
};

const login = await send(1, { accId: ACC });
if (!login || login.code !== 0) { console.log('SEED_FAIL login code=' + (login?.code)); process.exit(1); }
let players = login.d.players ?? [];
if (!players.length) {
  const cr = await send(2, { name: NAME, race: 1, vocation: 1, sex: 1 });
  if (!cr || cr.code !== 0) { console.log('SEED_FAIL create code=' + (cr?.code)); process.exit(1); }
  players = cr.d.players ?? [];
}
console.log('SEED_OK acc=' + ACC + ' players=' + JSON.stringify(players.map((p) => ({ id: p.id, name: p.name, lv: p.lv }))));
ws.close();
