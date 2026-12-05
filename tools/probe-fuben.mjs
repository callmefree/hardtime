/**
 * 副本通关探针：进副本 → 反复施法清光所有怪 → 看 S2C_202 结算。
 * 用法：node tools/probe-fuben.mjs [fubenId]（默认 f1001）
 */
import WebSocket from 'ws';
import { readFileSync } from 'node:fs';
import protobuf from 'protobufjs';

const root = await protobuf.load('proto/hot/gamepb.proto');
const msgmap = JSON.parse(readFileSync('proto/hot/msgmap.json', 'utf8'));
const reqType = (id) => root.lookupType(msgmap.req[String(id)]);
// 未知响应 id（热更表新增的 49 等）不查类型；调用点已有 if (!t) return，仿真实客户端 netFun[id] 为空即忽略
const respType = (id) => { const n = msgmap.resp[String(id)]; return n ? root.lookupType(n) : null; };
const fuben = process.argv[2] ?? 'f1001';

function buildC2S(id, body, uuid = 0) {
  const payload = body ? reqType(id).encode(reqType(id).fromObject(body)).finish() : Buffer.alloc(0);
  const head = Buffer.alloc(8);
  head.writeInt16LE(payload.length + 6, 0);
  head.writeInt16LE(3, 2);
  head.writeInt16LE(id, 4);
  head.writeInt16LE(uuid, 6);
  return Buffer.concat([head, Buffer.from(payload)]);
}

const monsters = new Map(); // id -> {tId, hp}
const ws = new WebSocket('ws://127.0.0.1:9100/');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

ws.on('open', async () => {
  ws.send(buildC2S(1, { accId: 'test1', pid: 'xgame', os: 'Android' }, 1));
  await sleep(400);
  ws.send(buildC2S(3, { str: 'pmwfpcy8646b' }, 2));
  await sleep(1500);
  console.log('-> C2S_209 enter', fuben);
  ws.send(buildC2S(209, { str: fuben }, 10));
  await sleep(2600);

  let uuid = 100;
  for (let round = 0; round < 60; round++) {
    const alive = [...monsters.entries()].filter(([, m]) => m.hp > 0);
    if (alive.length === 0) break;
    const [id] = alive[0];
    ws.send(buildC2S(111, {
      skillId: '10004001', selfX: 3000, selfY: 1700, releaseX: 3000, releaseY: 1700,
      targetX: 3100, targetY: 1700, dir: 2, mapId: fuben, targetId: id,
      targetList: [id], startSing: -1, castingTime: 0,
    }, uuid++));
    await sleep(320);
  }
  await sleep(800);
  ws.close();
  process.exit(0);
});

ws.on('message', (raw) => {
  const buf = Buffer.from(raw);
  const id = buf.readUInt16LE(6);
  const payload = buf.subarray(14);
  if (payload.length === 0) return;
  const t = respType(id);
  if (!t) return;
  try {
    const o = t.toObject(t.decode(payload), { longs: Number, defaults: false });
    if (id === 17) {
      for (const m of o.monsterMsgList ?? []) monsters.set(m.id, { tId: m.tId, hp: Number(m.curHp) });
      console.log('<- S2C_17 spawned', monsters.size, [...monsters.values()].map((m) => `${m.tId}:${m.hp}`).join(' '));
    } else if (id === 111) {
      for (const a of o.actors ?? []) {
        const m = monsters.get(a.id);
        if (m) m.hp = Number(a.curHp);
        if (a.id !== 'pmwfpcy8646b') console.log('   hit', a.id, 'hp', a.curHp, 'death', a.death);
      }
    } else if (id === 202) {
      console.log('<- S2C_202 CLEAR', JSON.stringify(o.items));
    } else if (id === 201) {
      console.log('<- S2C_201 map', o.mapId, o.x, o.y);
    }
  } catch { /* ignore */ }
});
