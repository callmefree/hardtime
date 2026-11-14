// 假客户端验证复活协议：C2S_22 是否回显 uuid、S2C_22/S2C_11 是否正确下发。
// 用法：node tools/probe-relive.mjs [type]
import WebSocket from 'ws';
import { readFileSync } from 'node:fs';
import protobuf from 'protobufjs';

const PORT = 9100;
const type = Number(process.argv[2] ?? 0);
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

const ws = new WebSocket(`ws://127.0.0.1:${PORT}`);
ws.on('message', (raw) => {
  const b = Buffer.from(raw);
  const msgId = b.readUInt16LE(6), uuid = b.readUInt16LE(8), code = b.readInt32LE(10);
  const name = msgmap.resp[String(msgId)] ?? '?';
  let out = '';
  if (b.readInt32LE(0) > 0 && name !== '?') {
    try { out = JSON.stringify(root.lookupType(name).decode(b.subarray(14)), null, 0); } catch { out = 'decode-fail'; }
  }
  console.log(`<- S2C_${msgId} ${name} uuid=${uuid} code=${code} ${out}`.slice(0, 220));
});
ws.on('open', async () => {
  ws.send(frameC2S(1, 1, enc(1, { accId: 'test1', pid: 'xgame', os: 'Android' })));
  await new Promise((r) => setTimeout(r, 600));
  ws.send(frameC2S(3, 2, enc(3, { str: 'pmwfpcy8646b' })));
  await new Promise((r) => setTimeout(r, 900));
  console.log(`-> C2S_22 ReliveReq {type:${type}} uuid=77`);
  ws.send(frameC2S(22, 77, enc(22, { type })));
  await new Promise((r) => setTimeout(r, 900));
  ws.close();
});
