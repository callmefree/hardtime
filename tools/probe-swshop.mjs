/**
 * 声望商店探针：C2S_223 限购列表 → C2S_224 购买 → S2C_224 回执
 * 用法：node tools/probe-swshop.mjs [shopId] [count]
 */
import WebSocket from 'ws';
import { readFileSync } from 'node:fs';
import protobuf from 'protobufjs';

const root = await protobuf.load('proto/hot/gamepb.proto');
const msgmap = JSON.parse(readFileSync('proto/hot/msgmap.json', 'utf8'));
const reqType = (id) => root.lookupType(msgmap.req[String(id)]);
// 未知响应 id（热更表新增的 49 等）不查类型；调用点已有 if (!t) return，仿真实客户端 netFun[id] 为空即忽略
const respType = (id) => { const n = msgmap.resp[String(id)]; return n ? root.lookupType(n) : null; };
const shopId = process.argv[2] ?? 'R10011_I0020004';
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
  await sleep(1200);
  ws.send(buildC2S(223, null, 10));
  await sleep(600);
  console.log('-> C2S_224', shopId, 'x', count);
  // 客户端官方写法是 {key:count, value:shopId}，但 SImap.value 是 int32，shopId 会被写成 0；
  // 这里按「服务端也认的反向顺序」发：key=shopId、value=count
  ws.send(buildC2S(224, { key: shopId, value: count }, 11));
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
    if (id === 223) {
      const l = o.limitlist ?? [];
      console.log('<- S2C_223 limitlist', l.length, 'sample', JSON.stringify(l.slice(0, 2)));
      const hit = l.find((x) => x.itemId === shopId);
      if (hit) console.log('   target row', JSON.stringify(hit));
    } else if (id === 224) console.log('<- S2C_224', JSON.stringify(o));
  } catch { /* ignore */ }
});
