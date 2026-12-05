/**
 * 伤害结算探针：C2S_111 ReleaseSkill → S2C_111 ReleaseSkillResp.actors
 * 用法：node tools/probe-damage.mjs [目标id]
 * 默认打 m1001 刷怪点第一只（Mb1001003-s0）。
 */
import WebSocket from 'ws';
import { readFileSync } from 'node:fs';
import protobuf from 'protobufjs';

const root = await protobuf.load('proto/hot/gamepb.proto');
const msgmap = JSON.parse(readFileSync('proto/hot/msgmap.json', 'utf8'));
const reqType = (id) => root.lookupType(msgmap.req[String(id)]);
const respType = (id) => root.lookupType(msgmap.resp[String(id)]);
const target = process.argv[2] ?? 'Mb1001003-s0';

function buildC2S(id, body, uuid = 0) {
  const payload = body ? reqType(id).encode(reqType(id).fromObject(body)).finish() : Buffer.alloc(0);
  const head = Buffer.alloc(8);
  head.writeInt16LE(payload.length + 6, 0);
  head.writeInt16LE(3, 2);
  head.writeInt16LE(id, 4);
  head.writeInt16LE(uuid, 6);
  return Buffer.concat([head, Buffer.from(payload)]);
}

const ws = new WebSocket('ws://127.0.0.1:9100/');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

ws.on('open', async () => {
  ws.send(buildC2S(1, { accId: 'test1', pid: 'xgame', os: 'Android' }, 1));
  await sleep(400);
  ws.send(buildC2S(3, { str: 'pmwfpcy8646b' }, 2));
  await sleep(2200); // 等 spawnForMap 推 S2C_17
  ws.send(buildC2S(111, {
    skillId: '10004001', selfX: 3000, selfY: 1700, releaseX: 3000, releaseY: 1700,
    targetX: 3100, targetY: 1700, dir: 2, mapId: 'm1001', targetId: target,
    targetList: [target], startSing: -1, castingTime: 0,
  }, 60));
  await sleep(900);
  ws.close();
  process.exit(0);
});

ws.on('message', (raw) => {
  const buf = Buffer.from(raw);
  const type = buf.readUInt16LE(4);
  const id = buf.readUInt16LE(6);
  const uuid = buf.readUInt16LE(8);
  const code = buf.readInt32LE(10);
  const payload = buf.subarray(14);
  if (payload.length === 0) return;
  try {
    const t = respType(id);
    if (!t) return;
    const o = t.toObject(t.decode(payload), { longs: Number, defaults: false });
    if (id === 111) console.log('<- S2C_111', JSON.stringify(o.actors ?? o));
    else if (id === 18) console.log('<- S2C_18 drop', JSON.stringify(o.itemList));
  } catch { /* ignore */ }
});
