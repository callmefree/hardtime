// C2S_58 / C2S_189 回显回归探针（装备方案切换、技能自动/手动切换）。
// 与 tools/probe-talent.mjs 同构：请求与响应同号同型，
// 58 = IntMsg{it}、189 = IntStrMsg{intValue,strValue}（新旧 msgmap 两表完全一致）。
// 旧 generic 兜底：58 回 {it:0}(0800,2B)、189 回 {intValue:0,strValue:''}(08001200,4B)，
//   都是非空帧会真下发，把错值喂给 netFun[S2C_58] / netFun[S2C_189] 消费者。
// 新 handler：带合法值原样回显；null / 缺字段 / 错字段请求只回 0 字节空 ack。
// PORT 默认 9100（tools/regress.sh 原样跑）；设 PORT=19100 指向隔离服务。
// TALENT_STRICT=1（regress.sh 共用的严格开关）或 S2C_ECHO_STRICT=1 时强制断言新行为；
// 否则兼容旧服务端（仅验连通 + 帧可解码）。
import WebSocket from 'ws';
import { readFileSync } from 'node:fs';
import protobuf from 'protobufjs';

const PORT = Number(process.env.PORT ?? 9100);
const STRICT = process.env.TALENT_STRICT === '1' || process.env.S2C_ECHO_STRICT === '1';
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

async function checkAck(label, id, body) {
  frames.length = 0;
  await send(id, body);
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

// 客户端 RoleZhuangBeiView.reqUseEquip 发 {it: selectIndex+2}（>=2）；
// 0 值也回显，验证 protobufjs 显式写 0 不被 handler 的 typeof 校验挡掉。
await checkEcho('58 echo it=2', 58, { it: 2 }, { it: 2 });
await checkEcho('58 echo it=3', 58, { it: 3 }, { it: 3 });
await checkEcho('58 echo it=0', 58, { it: 0 }, { it: 0 });
// SkillInfoDlgUI / TBCSkillInfoDlgUI 自动按钮发 {intValue:0,strValue:skillId}、
// 手动按钮发 {intValue:1,strValue:skillId}；两个字段都必须原样回显。
await checkEcho('189 echo auto', 189, { intValue: 0, strValue: '10004' }, { intValue: 0, strValue: '10004' });
await checkEcho('189 echo manual', 189, { intValue: 1, strValue: '10005' }, { intValue: 1, strValue: '10005' });
// 空 / 缺字段 / 错字段请求：只回空 ack，不回全零包污染消费者。
await checkAck('58 null', 58, null);
await checkAck('189 null', 189, null);
await checkAck('189 missing strValue', 189, { intValue: 1 });
await checkAck('58 foreign key', 58, { intValue: 7 });

const ok = results.every((r) => r[1]);
for (const [l, s, d] of results) console.log((s ? 'ok   ' : 'FAIL ') + l + ' :: ' + d);
console.log(ok ? 'PASS s2c-echo' : 'FAIL s2c-echo');
ws.close();
process.exit(ok ? 0 : 1);
