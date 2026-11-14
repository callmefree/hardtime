// 假客户端验证任务链推进：C2S_421 接任务 → 看 S2C_421 / S2C_423（talk 任务应立刻可提交）
// 用法：node tools/probe-task.mjs TM1001003
import WebSocket from 'ws';
import { readFileSync } from 'node:fs';
import protobuf from 'protobufjs';

// 任务 id 由参数决定，默认取「当前可接列表里的第一个」——避免第二次跑时任务已完成被拒
const taskId = process.argv[2] ?? (() => {
  const r = JSON.parse(readFileSync('server/data/world.json', 'utf8')).players[0];
  return (r.acceptable ?? [])[0] ?? 'TM1001003';
})();
const root = protobuf.loadSync(new URL('../proto/gamepb.proto', import.meta.url).pathname);
const msgmap = JSON.parse(readFileSync(new URL('../proto/msgmap.json', import.meta.url)));
const T = (id) => root.lookupType(msgmap.req[String(id)]);

function frameC2S(msgId, uuid, body) {
  const b = body ?? new Uint8Array(0);
  const buf = Buffer.alloc(8 + b.length);
  buf.writeInt16LE(b.length + 6, 0);
  buf.writeInt16LE(3, 2);
  buf.writeInt16LE(msgId, 4);
  buf.writeInt16LE(uuid, 6);
  Buffer.from(b).copy(buf, 8);
  return buf;
}
const enc = (id, obj) => T(id).encode(T(id).fromObject(obj)).finish();

const ws = new WebSocket('ws://127.0.0.1:9100');
ws.on('message', (raw) => {
  const b = Buffer.from(raw);
  const msgId = b.readUInt16LE(6), uuid = b.readUInt16LE(8), code = b.readInt32LE(10);
  const name = msgmap.resp[String(msgId)] ?? '?';
  let out = '';
  if (b.readInt32LE(0) > 0 && name !== '?') {
    try { out = JSON.stringify(root.lookupType(name).decode(b.subarray(14))); } catch { out = 'decode-fail'; }
  }
  console.log(`<- S2C_${msgId} ${name} uuid=${uuid} code=${code} ${out}`.slice(0, 200));
});
ws.on('open', async () => {
  ws.send(frameC2S(1, 1, enc(1, { accId: 'test1', pid: 'xgame', os: 'Android' })));
  await new Promise((r) => setTimeout(r, 600));
  ws.send(frameC2S(3, 2, enc(3, { str: 'pmwfpcy8646b' })));
  await new Promise((r) => setTimeout(r, 900));
  console.log(`-> C2S_421 IdMsg {str:${taskId}}`);
  ws.send(frameC2S(421, 55, enc(421, { str: taskId })));
  await new Promise((r) => setTimeout(r, 800));
  console.log(`-> C2S_422 IdMsg {str:${taskId}}`);
  ws.send(frameC2S(422, 56, enc(422, { str: taskId })));
  await new Promise((r) => setTimeout(r, 800));
  ws.close();
});
