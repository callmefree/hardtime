/**
 * 神秘商店探针：C2S_226 列表 → C2S_227 购买
 * 用法：node tools/probe-sm.mjs [main] [sub] [shopId] [count]
 */
import WebSocket from 'ws';
import { readFileSync } from 'node:fs';
import protobuf from 'protobufjs';

const root = await protobuf.load('proto/hot/gamepb.proto');
const msgmap = JSON.parse(readFileSync('proto/hot/msgmap.json', 'utf8'));
const reqType = (id) => root.lookupType(msgmap.req[String(id)]);
// 未知响应 id（热更表新增的 49 等）不查类型；调用点已有 if (!t) return，仿真实客户端 netFun[id] 为空即忽略
const respType = (id) => { const n = msgmap.resp[String(id)]; return n ? root.lookupType(n) : null; };
const main = Number(process.argv[2] ?? 1);
const sub = Number(process.argv[3] ?? 1);
const shopId = process.argv[4] ?? 'Fb_1_I00200025';
const count = Number(process.argv[5] ?? 1);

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
  await sleep(1200);
  ws.send(buildC2S(226, { it1: main, it2: sub }, 10));
  await sleep(700);
  console.log('-> C2S_227', shopId, 'x', count);
  ws.send(buildC2S(227, { key: shopId, value: count }, 11));
  await sleep(900);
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
    if (id === 226) console.log('<- S2C_226 buyCount', o.buyCount, '/', o.buyCount2, 'rows', (o.limitlist ?? []).length, JSON.stringify((o.limitlist ?? []).slice(0, 2)));
    else if (id === 227) console.log('<- S2C_227', JSON.stringify(o));
    else if (id === 20) console.log('<- S2C_20 ERR', JSON.stringify(o));
  } catch { /* ignore */ }
});
