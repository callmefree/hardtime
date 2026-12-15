// batch46C：f1012 友方技能结算端到端探针（隔离服）。
// 断言：20005001 伙伴/玩家收到 S2C_112（releaserId=玩家、skillUUID=20005001、skillId=20005）；
// 30018001 群体治疗 actors 含玩家+两名伙伴且 attackResult=1；60005001 对受伤玩家治疗后 actor.curHp 上涨。
// 用法：PORT=9399 WORLD_FILE=/workspace/.tmp/batch46c/world-probe.json node tools/check-b46c-friendly-heal.mjs
import WebSocket from 'ws';
import protobuf from 'protobufjs';
import { readFileSync } from 'node:fs';

const HOST = process.env.HOST ?? '127.0.0.1';
const PORT = Number(process.env.PORT ?? 9399);
const WORLD = process.env.WORLD_FILE ?? 'server/data/world.json';
const DIR = 'proto/hot/';
const root = protobuf.loadSync(DIR + 'gamepb.proto');
const msgmap = JSON.parse(readFileSync(DIR + 'msgmap.json', 'utf8'));
const world = JSON.parse(readFileSync(WORLD, 'utf8'));
const p1 = world.players.find((x) => x.accountId === 'test1');
if (!p1) { console.log('FAIL b46c missing test1'); process.exit(1); }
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
const ws = new WebSocket('ws://' + HOST + ':' + PORT);
const got = [];
let seq = 9300;
ws.on('message', (raw) => {
  const b = Buffer.from(raw);
  const len = b.readInt32LE(0), id = b.readUInt16LE(6), uuid = b.readUInt16LE(8);
  let d = null;
  if (len > 6) { try { d = dec(id, b.subarray(14)); } catch { /* ignore */ } }
  got.push({ id, uuid, d, at: Date.now() });
});
const send = async (id, o, ms = 150) => { ws.send(frame(id, seq++, enc(id, o))); if (ms) await sleep(ms); };
const checks = [];
const ck = (name, ok, extra = '') => { checks.push([name, !!ok]); console.log((ok ? 'PASS ' : 'FAIL ') + name + (extra ? ' | ' + extra : '')); };
const cast = (skillId, targetId, targetList, px = 5670, py = 870) => send(111, {
  skillId, targetId, targetList, selfX: px, selfY: py, releaseX: px, releaseY: py, dir: 2, startSing: -1, transient: 0,
}, 200);

await new Promise((res, rej) => { ws.once('open', res); ws.once('error', rej); });
await send(1, { accId: 'test1' });
await send(3, { str: String(p1.id) });
await sleep(600);
await send(201, { strValue: 'f1012', intValue: 94, intValue2: 14 });
await sleep(2400);
const comps = [];
for (const f of got.filter((x) => x.id === 16)) {
  for (const row of f.d?.players ?? []) {
    const pm = row?.playerMsg;
    if (pm && (pm.name === '洛瑞安' || pm.name === '塞勒纳斯')) comps.push(pm);
  }
}
const c1 = comps.find((c) => c.name === '洛瑞安');
const c2 = comps.find((c) => c.name === '塞勒纳斯');
const pid = String(p1.id);
ck('f1012 刷出两名援助伙伴', !!c1 && !!c2, comps.map((c) => c.name + '@' + c.x + ',' + c.y).join(' '));
const cids = [c1, c2].filter(Boolean).map((c) => String(c.id));

// 20005001 魔威增幅：actors=玩家+2伙伴；S2C_112 下发给玩家+2伙伴，releaserId=玩家、skillUUID=20005001
got.length = 0;
await cast('20005001', 'M452662', [pid, ...cids]);
let f111 = got.find((f) => f.id === 111 && f.d?.skillId === '20005001');
ck('20005001 S2C_111 actors=玩家+2伙伴且 attackResult=0',
  f111 && (f111.d.actors ?? []).length === 3 && (f111.d.actors ?? []).every((a) => a.attackResult === 0),
  f111 ? JSON.stringify(f111.d.actors) : 'no frame');
const buff112 = got.filter((f) => f.id === 112).flatMap((f) => (f.d?.buffs ?? []).map((b) => ({ id: String(f.d.id), b })));
for (const id of [pid, ...cids]) {
  const hit = buff112.find((x) => x.id === id && x.b.tId === 'aszh');
  ck('20005001 112 受术者 ' + id + '（aszh/releaserId=玩家/skillId=20005/skillUUID=20005001）',
    hit && hit.b.releaserId === pid && hit.b.skillId === '20005' && hit.b.skillUUID === '20005001' && hit.b.letfTime === '120100',
    hit ? JSON.stringify(hit.b) : 'no buff');
}

// 30018001 圣光普照：actors 含玩家+2伙伴（伙伴收到治疗 actor）
got.length = 0;
await cast('30018001', 'M452662', [pid, ...cids]);
f111 = got.find((f) => f.id === 111 && f.d?.skillId === '30018001');
ck('30018001 S2C_111 actors=玩家+2伙伴且治疗 attackResult=1/attackType=0',
  f111 && (f111.d.actors ?? []).length === 3 && (f111.d.actors ?? []).every((a) => a.attackResult === 1)
    && f111.d.attackType === 0 && (f111.d.actors ?? []).every((a) => cids.includes(String(a.id)) || String(a.id) === pid),
  f111 ? JSON.stringify(f111.d.actors) : 'no frame');

// 60005001 神光术：先去 Boss 附近吃一次伤害，再离开战斗，然后对受伤玩家施法，断言 actor.curHp 上涨
got.length = 0;
await send(13, { id: pid, mapId: 'f1012', points: [{ x: 45, y: 44, px: 2730, py: 2670 }] }, 0);
await sleep(3200);
const hit = got.find((f) => f.id === 111 && (f.d?.actors ?? []).some((a) => String(a.id) === pid && Number(a.hurt ?? 0) > 0));
await send(13, { id: pid, mapId: 'f1012', points: [{ x: 94, y: 14, px: 5670, py: 870 }] }, 0);
await sleep(600);
const lastHp = () => {
  for (let i = got.length - 1; i >= 0; i--) {
    const f = got[i];
    if (f.id === 11 && String(f.d?.id) === pid) {
      const a = (f.d.attrs ?? []).find((x) => x.key === 24);
      if (a) return Number(a.value);
    }
    if (f.id === 111) {
      const a = (f.d?.actors ?? []).find((x) => String(x.id) === pid && x.curHp !== undefined);
      if (a) return Number(a.curHp);
    }
  }
  return null;
};
const hpBefore = lastHp();
got.length = 0;
await cast('60005001', pid, [pid]);
await sleep(400);
f111 = got.find((f) => f.id === 111 && f.d?.skillId === '60005001');
const healActor = f111 ? (f111.d.actors ?? []).find((a) => String(a.id) === pid) : null;
ck('60005001 玩家被 Boss 打掉血后治疗 actor.curHp 上涨',
  !!hit && hpBefore !== null && !!healActor && healActor.attackResult === 1 && healActor.curHp > hpBefore,
  'hit=' + !!hit + ' before=' + hpBefore + ' actor=' + (healActor ? JSON.stringify(healActor) : 'none'));
if (f111) console.log('RAW_HEAL_111 ' + JSON.stringify(f111.d));
const aszh = buff112.find((x) => x.b.tId === 'aszh' && x.id === pid);
if (aszh) console.log('RAW_HEAL_112 ' + JSON.stringify(aszh));
const pass = checks.filter((c) => c[1]).length;
console.log('B46C_FRIENDLY_HEAL ' + (pass === checks.length ? 'GREEN' : 'RED') + ' ' + pass + '/' + checks.length);
process.exit(pass === checks.length ? 0 : 1);
