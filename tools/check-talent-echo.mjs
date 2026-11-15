// tools/check-talent-echo.mjs - M4 双表 190/191/192 回显验证（只读、可复跑、不被 regress.sh 收录）
// 服务端 PROTO_DIR 决定用哪张表：old(默认,226/303) / hot(727/1064)。
// 本探针用与服务端一致的表编码 C2S、解码 S2C，验证 isHot() 双表兼容分支生效，
// 且默认 old 路径逐字节不变（190/191/192 原样回显）。
// 用法：TABLE=old PORT=19100 node tools/check-talent-echo.mjs
//       TABLE=hot PORT=19101 node tools/check-talent-echo.mjs
import WebSocket from 'ws';
import protobuf from 'protobufjs';
import { readFileSync } from 'node:fs';

const PORT = Number(process.env.PORT ?? 9100);
const TABLE = process.env.TABLE === 'hot' ? 'hot' : 'old';
const DIR = TABLE === 'hot' ? 'proto/hot/' : 'proto/';
const root = protobuf.loadSync(DIR + 'gamepb.proto');
const msgmap = JSON.parse(readFileSync(DIR + 'msgmap.json', 'utf8'));

const frame = (id, uuid, body) => {
  const b = Buffer.alloc(8 + body.length);
  b.writeInt16LE(body.length + 6, 0); b.writeInt16LE(3, 2); b.writeInt16LE(id, 4); b.writeInt16LE(uuid, 6);
  Buffer.from(body).copy(b, 8); return b;
};
const enc = (id, o) => {
  const n = msgmap.req[String(id)];
  if (!n || o === null) return Buffer.alloc(0);
  const t = root.lookupType(n);
  return Buffer.from(t.encode(t.fromObject(o)).finish());
};
const dec = (id, buf) => {
  const t = root.lookupType(msgmap.resp[String(id)]);
  return t.toObject(t.decode(buf), { longs: Number, defaults: false });
};

const ws = new WebSocket('ws://127.0.0.1:' + PORT);
const frames = [];
ws.on('message', (raw) => {
  const b = Buffer.from(raw);
  frames.push({ id: b.readUInt16LE(6), len: b.readInt32LE(0), payload: b.subarray(14) });
});
let seq = 900;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const send = (id, o) => { ws.send(frame(id, seq++, enc(id, o))); return wait(300); };
const take = (id) => frames.find((f) => f.id === id) ?? null;
const results = [];

async function checkEcho(label, id, body, expected) {
  frames.length = 0;
  await send(id, body);
  await wait(250);
  const f = take(id);
  if (!f) { results.push([label, false, 'no S2C_' + id + ' frame']); return; }
  if (f.len === 0) { results.push([label, false, 'empty ack, expected payload']); return; }
  let got;
  try { got = dec(id, f.payload); } catch (e) { results.push([label, false, 'decode: ' + e.message]); return; }
  const ok = Object.entries(expected).every(([k, v]) => got[k] === v);
  results.push([label, ok, JSON.stringify(got) + (ok ? '' : ' expected ' + JSON.stringify(expected))]);
}

async function checkAck(label, id) {
  frames.length = 0;
  await send(id, null);
  await wait(250);
  const f = take(id);
  if (!f) { results.push([label, false, 'no frame']); return; }
  results.push([label, f.len === 0, 'len=' + f.len + ' (expect 0 = empty ack)']);
}

await new Promise((r) => ws.on('open', r));
await send(1, { accId: 'test1' });
await send(3, { str: 'pmwfpcy8646b' });
await wait(700);

if (TABLE === 'hot') {
  // HOT 表: C2S_191=IntStrMsg{intValue,strValue} C2S_192=Int2Msg{it1,it2}
  // 服务端 isHot() 读 d.strValue/d.it1 并用 hot 字段名回包
  await checkEcho('190 echo', 190, { it: 3 }, { it: 3 });
  await checkEcho('191 echo', 191, { intValue: 0, strValue: '10004' }, { strValue: '10004' });
  await checkEcho('192 echo', 192, { it1: 2, it2: 0 }, { it1: 2 });
  await checkAck('191 null', 191);
  await checkAck('192 null', 192);
} else {
  // OLD 表: C2S_191=IdMsg{str} C2S_192=IntMsg{it}，默认路径逐字节不变
  await checkEcho('190 echo', 190, { it: 3 }, { it: 3 });
  await checkEcho('191 echo', 191, { str: '10004' }, { str: '10004' });
  await checkEcho('192 echo', 192, { it: 2 }, { it: 2 });
  await checkAck('191 null', 191);
  await checkAck('192 null', 192);
}

const ok = results.every((r) => r[1]);
for (const [l, s, d] of results) console.log((s ? 'ok   ' : 'FAIL ') + l + ' :: ' + d);
console.log((ok ? 'PASS' : 'FAIL') + ' talent-echo TABLE=' + TABLE + ' PORT=' + PORT);
ws.close();
process.exit(ok ? 0 : 1);
