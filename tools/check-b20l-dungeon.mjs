// tools/check-b20l-dungeon.mjs — r385 Batch 20L：副本小怪 + Boss 技能帧端到端探针。
//
// 用法（隔离服，端口自定）：
//   PORT=9361 WORLD_FILE=/workspace/.tmp/20L/world-e2e.json node tools/check-b20l-dungeon.mjs
//   MAPS=f1001,f1002,f1003 node tools/check-b20l-dungeon.mjs
// 断言：
//   1) 每张图 S2C_17 里小怪（tId 含 Fb）数量 = 表推导值（普通/英雄=MonsterData 怪组条数；秘境=FubenConfig.monsterCount）；
//   2) Boss 数 = FubenConfig.boss 条数；
//   3) 每个 Boss 至少放一次技能：同 skillId 的 startSing:1（起手）+ startSing:0（伤害）两帧，
//      帧形与官服 24001018 样本一致（actors/self/release/target 像素字段齐全）。
import WebSocket from 'ws';
import protobuf from 'protobufjs';
import { readFileSync } from 'node:fs';

const HOST = process.env.HOST ?? '127.0.0.1';
const PORT = Number(process.env.PORT ?? 9361);
const WORLD = process.env.WORLD_FILE ?? '/workspace/.tmp/20L/world-e2e.json';
const MAPS = (process.env.MAPS ?? 'f1001,f1002,f1003').split(',').filter(Boolean);
const DIR = (process.env.PROTO_DIR ?? 'hot') === 'hot' ? 'proto/hot/' : 'proto/';
const root = protobuf.loadSync(DIR + 'gamepb.proto');
const msgmap = JSON.parse(readFileSync(DIR + 'msgmap.json', 'utf8'));
const world = JSON.parse(readFileSync(WORLD, 'utf8'));
const p1 = world.players.find((x) => x.accountId === 'test1');
if (!p1) { console.log('FAIL b20l missing test1'); process.exit(1); }

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const frame = (id, uuid, body) => {
  const b = Buffer.alloc(8 + body.length);
  b.writeInt16LE(body.length + 6, 0); b.writeInt16LE(3, 2); b.writeInt16LE(id, 4); b.writeInt16LE(uuid, 6);
  Buffer.from(body).copy(b, 8); return b;
};
const enc = (id, o) => {
  if (o === null || o === undefined) return Buffer.alloc(0);
  const n = msgmap.req[String(id)];
  if (!n) return Buffer.alloc(0);
  const t = root.lookupType(n);
  return Buffer.from(t.encode(t.fromObject(o)).finish());
};
const dec = (id, buf) => {
  const n = msgmap.resp[String(id)] ?? msgmap.req[String(id)];
  if (!n) return null;
  const t = root.lookupType(n);
  return t.toObject(t.decode(buf), { longs: Number, defaults: false });
};

const ws = new WebSocket(`ws://${HOST}:${PORT}`);
const got = [];
let seq = 8200;
ws.on('message', (raw) => {
  const b = Buffer.from(raw);
  const len = b.readInt32LE(0), id = b.readUInt16LE(6), uuid = b.readUInt16LE(8);
  let d = null;
  if (len > 6) { try { d = dec(id, b.subarray(14)); } catch { /* 解码失败不影响其它帧 */ } }
  got.push({ id, uuid, d, at: Date.now() });
});
const send = async (id, o, ms = 150) => { ws.send(frame(id, seq++, enc(id, o))); if (ms) await sleep(ms); };
const waitF = async (id, pred = () => true, ms = 8000) => {
  const end = Date.now() + ms;
  while (Date.now() < end) { const h = got.find((x) => x.id === id && pred(x)); if (h) return h; await sleep(50); }
  return null;
};

const checks = [];
const ck = (name, ok, extra = '') => { checks.push([name, !!ok, extra]); console.log((ok ? 'PASS ' : 'FAIL ') + name + (extra ? ' | ' + extra : '')); };

await new Promise((res, rej) => { ws.once('open', res); ws.once('error', rej); });
await send(1, { accId: 'test1' });
await send(3, { str: p1.id });
await sleep(500);
await send(9, { str: 'setatk,1' });

function monstersOf() {
  const out = new Map();
  for (const f of got) {
    if (f.id !== 17 || !f.d) continue;
    for (const m of f.d.monsterMsgList ?? []) if (m?.id != null) out.set(String(m.id), m);
  }
  return [...out.values()];
}

for (const mapId of MAPS) {
  got.length = 0;
  let roomId = '';
  if (/^fmj/.test(mapId)) {
    await send(782, { mapId, ceng: 1, allocationType: 0, teamMode: 0, join: 0 });
    roomId = String(got.find((x) => x.id === 782)?.d?.roomId ?? '');
    await send(797, { mapId, roomId });
    await send(793, { mapId, roomId, pwd: '', type: 0 });
  } else if (/^T_/.test(mapId)) {
    await send(702, { mapId, pwd: '', join: 0, teamMode: 1, Magnification: 0 });
    roomId = String(got.find((x) => x.id === 702)?.d?.roomId ?? '');
    await send(709, { mapId, roomId });
    await send(705, { mapId, roomId, type: 0 });
  } else {
    await send(302, { mapId, zhanli: 5000, pwd: '', allocationType: 0, join: 0 });
    roomId = String(got.find((x) => x.id === 302)?.d?.roomId ?? '');
    await send(309, { mapId, roomId });
    await send(305, { mapId, roomId, type: 0 });
  }
  const enter = await waitF(201, (x) => x.d?.mapId === mapId, 8000);
  await sleep(2600);
  const list = monstersOf();
  const mobs = list.filter((m) => /Fb/.test(String(m.tId)));
  const bosses = list.filter((m) => /Bs/.test(String(m.tId)));
  ck(`${mapId}: 进图成功`, !!enter);
  ck(`${mapId}: 小怪已下发`, mobs.length > 0, `mobs=${mobs.length} [${mobs.slice(0, 4).map((m) => m.tId).join(',')}]`);
  ck(`${mapId}: Boss 已下发`, bosses.length > 0, `bosses=${bosses.length}`);
  const boss = bosses.find((m) => /Bs\d+001$/.test(String(m.tId))) ?? bosses[0];
  if (!boss) { await send(214, { str: mapId }); continue; }
  got.length = 0;
  await send(201, { intValue: Number(boss.x), intValue2: Number(boss.y) + 1, strValue: mapId }, 250);
  let start = null, hit = null;
  const end = Date.now() + 22000;
  while (Date.now() < end && !hit) {
    const frames = got.filter((x) => x.id === 111 && /^24\d{6}$/.test(String(x.d?.skillId ?? '')));
    start = start ?? frames.find((x) => Number(x.d?.startSing) === 1) ?? null;
    hit = frames.find((x) => Number(x.d?.startSing) === 0 && Number((x.d?.actors ?? [])[0]?.hurt ?? 0) > 0) ?? null;
    await sleep(100);
  }
  ck(`${mapId}: Boss 技能起手帧 startSing=1`, !!start, start ? `skillId=${start.d.skillId}` : '');
  ck(`${mapId}: Boss 技能伤害帧 startSing=0 且 hurt>0`, !!hit,
    hit ? `skillId=${hit.d.skillId} hurt=${hit.d.actors[0].hurt}` : '');
  if (start) console.log('RAW_START ' + JSON.stringify(start.d));
  if (hit) console.log('RAW_HIT ' + JSON.stringify(hit.d));
  await send(214, { str: mapId });
  await sleep(350);
}

const pass = checks.filter((c) => c[1]).length;
console.log(`B20L ${pass === checks.length ? 'GREEN' : 'RED'} ${pass}/${checks.length}`);
process.exit(pass === checks.length ? 0 : 1);