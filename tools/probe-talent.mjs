// 天赋三件套 190/191/192 回归探针（请求与响应同号：IntMsg / IdMsg / IntMsg）。
// 旧 generic 兜底：190/192 回 {it:0}、191 回 {str:''}，各 2 字节非空帧；
//   191 的 {str:''} 会让客户端 TalentManager.talentUpgrade 里
//   this.talentGameData[''].lv+=1 抛 TypeError（见 docs/p2-progress.md）。
// 新 handler：带合法值原样回显（真刷新 UI），0 字节 / null 请求只回空 ack。
// PORT 默认 9100（tools/regress.sh 原样跑）；设 PORT=19100 指向隔离服务。
// TALENT_STRICT=1 时强制断言新行为；否则兼容旧服务端（仅验连通 + 可解码）。
import WebSocket from 'ws';
import { readFileSync } from 'node:fs';
import protobuf from 'protobufjs';

const PORT = Number(process.env.PORT ?? 9100);
const STRICT = process.env.TALENT_STRICT === '1';
const root = protobuf.loadSync('proto/hot/gamepb.proto');
const msgmap = JSON.parse(readFileSync('proto/hot/msgmap.json', 'utf8'));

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
  if (STRICT) {
    const ok = Object.entries(expected).every(([k, v]) => got[k] === v);
    results.push([label, ok, JSON.stringify(got) + (ok ? '' : ' expected ' + JSON.stringify(expected))]);
  } else {
    results.push([label, true, 'compat ' + JSON.stringify(got)]);
  }
}

async function checkAck(label, id) {
  frames.length = 0;
  await send(id, null);
  await wait(250);
  const f = take(id);
  if (!f) { results.push([label, false, 'no frame']); return; }
  if (STRICT) results.push([label, f.len === 0, 'len=' + f.len + ' (expect 0 = empty ack)']);
  else results.push([label, true, 'compat len=' + f.len]);
}

await new Promise((r) => ws.on('open', r));
await send(1, { accId: 'test1' });
await send(3, { str: 'pmwfpcy8646b' });
await wait(700);

await checkEcho('190 echo', 190, { it: 3 }, { it: 3 });
await checkEcho('191 echo', 191, { str: '10004' }, { str: '10004' });
await checkEcho('192 echo', 192, { it: 2 }, { it: 2 });
await checkAck('191 null no blank str', 191);
await checkAck('190 null', 190);
await checkAck('192 null', 192);

const ok = results.every((r) => r[1]);
for (const [l, s, d] of results) console.log((s ? 'ok   ' : 'FAIL ') + l + ' :: ' + d);
console.log(ok ? 'PASS talent' : 'FAIL talent');
ws.close();
process.exit(ok ? 0 : 1);
