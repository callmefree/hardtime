/**
 * 商店协议探针：C2S_221（限购列表）→ C2S_222（买 S1_I0030001 次级魔力精华 x1）
 * 用法：node tools/probe-shop.mjs [shopId] [count]
 */
import WebSocket from 'ws';
import { readFileSync } from 'node:fs';
import protobuf from 'protobufjs';

const root = await protobuf.load('proto/hot/gamepb.proto');
const msgmap = JSON.parse(readFileSync('proto/hot/msgmap.json', 'utf8'));
const reqType = (id) => root.lookupType(msgmap.req[String(id)]);
const respType = (id) => root.lookupType(msgmap.resp[String(id)]);

const shopId = process.argv[2] ?? 'S1_I0030001';
const count = Number(process.argv[3] ?? 1);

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
  await sleep(600);
  ws.send(buildC2S(221, null, 3));
  await sleep(600);
  ws.send(buildC2S(222, { key: shopId, value: count }, 4));
  await sleep(900);
  ws.close();
  process.exit(0);
});

ws.on('message', (raw) => {
  const b = Buffer.from(raw);
  const len = b.readInt32LE(0);
  const id = b.readUInt16LE(6);
  const uuid = b.readUInt16LE(8);
  const code = b.readInt32LE(10);
  const payload = len > 0 ? b.subarray(14) : Buffer.alloc(0);
  let out = '';
  if (payload.length) {
    try {
      const T = respType(id);
      out = JSON.stringify(T.toObject(T.decode(payload), { longs: Number, defaults: false }));
    } catch {
      out = `<${payload.length}B>`;
    }
  }
  if ([221, 222, 10, 11, 20].includes(id)) {
    const brief = out.length > 400 ? out.slice(0, 400) + '…' : out;
    console.log(`<- S2C_${id} uuid=${uuid} code=${code} ${brief}`);
  }
});

setTimeout(() => { console.log('timeout'); process.exit(1); }, 8000);
