/**
 * 坐骑探针：C2S_682 列表 → C2S_683 展示 → S2C_11(net_mountId) → C2S_681 升级
 * 用法：node tools/probe-mount.mjs [mountId] [升级次数]
 */
import WebSocket from 'ws';
import { readFileSync } from 'node:fs';
import protobuf from 'protobufjs';

const root = await protobuf.load('proto/hot/gamepb.proto');
const msgmap = JSON.parse(readFileSync('proto/hot/msgmap.json', 'utf8'));
const reqType = (id) => root.lookupType(msgmap.req[String(id)]);
const respType = (id) => root.lookupType(msgmap.resp[String(id)]);
const mountId = process.argv[2] ?? '5000001';
const ups = Number(process.argv[3] ?? 1);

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
  await sleep(900);
  ws.send(buildC2S(684, null, 10));
  ws.send(buildC2S(682, { it: 0 }, 11));
  await sleep(400);
  ws.send(buildC2S(683, { strValue: mountId, intValue: 1 }, 12));
  await sleep(400);
  for (let i = 0; i < ups; i++) {
    ws.send(buildC2S(681, null, 20 + i));
    await sleep(400);
  }
  await sleep(400);
  ws.close();
  process.exit(0);
});

ws.on('message', (raw) => {
  const buf = Buffer.from(raw);
  const id = buf.readUInt16LE(6);
  const uuid = buf.readUInt16LE(8);
  const code = buf.readInt32LE(10);
  const payload = buf.subarray(14);
  if (payload.length === 0 || code !== 0) return;
  try {
    const t = respType(id);
    if (!t) return;
    const o = t.toObject(t.decode(payload), { longs: Number, defaults: false });
    if ([681, 682, 684].includes(id)) console.log(`<- S2C_${id}`, JSON.stringify(o));
    if (id === 11) {
      const d = Object.fromEntries((o.attrs ?? []).map((a) => [a.key, a.value]));
      if (d[20054] !== undefined) console.log('<- S2C_11 net_mountId =', JSON.stringify(d[20054]));
    }
  } catch { /* ignore */ }
});
