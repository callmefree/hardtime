// tools/check-chat-integrated-evidence.mjs - 第 74 轮：聊天集成取证帧解码校验（只读、可复跑）
import protobuf from 'protobufjs';
import { readFileSync } from 'node:fs';
const DIR = 'proto/hot/';
const root = protobuf.loadSync(DIR + 'gamepb.proto');
const msgmap = JSON.parse(readFileSync(DIR + 'msgmap.json', 'utf8'));
const T = root.lookupType(msgmap.resp['352']);
const rows = readFileSync('captures/traffic-chat-integrated-m4.jsonl', 'utf8').trim().split('\n').map((l) => JSON.parse(l));
let ok = 0;
for (const r of rows) {
  const buf = Buffer.from(r.hex, 'hex');
  const d = T.toObject(T.decode(buf), { defaults: false, longs: String });
  const re = Buffer.from(T.encode(T.fromObject(d)).finish()).toString('hex');
  const tag = String(d.msg ?? '');
  const good = r.msgId === 352 && r.kind === 's2c' && re === r.hex && tag === String(r.data?.msg ?? '') && Number(d.type) === Number(r.data?.type);
  if (good) ok++; else console.log('MISMATCH ' + tag + ' re=' + re + ' hex=' + r.hex);
}
console.log('DECODE_MATCH ' + ok + '/' + rows.length);
process.exit(ok === rows.length ? 0 : 1);
