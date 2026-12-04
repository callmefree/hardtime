// 签到：C2S_731 拉信息 → C2S_732 领第一天的奖励 → 再拉一次看状态
import { WebSocket } from 'ws';
import { readFileSync } from 'node:fs';
import { decodeResp, encodeAs, reqName } from '../server/src/core/proto.ts';

const frame = (id, uuid, obj) => {
  const body = obj === null ? Buffer.alloc(0) : Buffer.from(encodeAs(reqName(id) ?? '', obj));
  const b = Buffer.alloc(8 + body.length);
  b.writeInt16LE(body.length + 6, 0); b.writeInt16LE(3, 2); b.writeInt16LE(id, 4); b.writeInt16LE(uuid, 6);
  body.copy(b, 8); return b;
};

const ws = new WebSocket('ws://127.0.0.1:9100');
const seen = [];
ws.on('message', (raw) => {
  const b = Buffer.from(raw);
  const s = b.readInt32LE(0), id = b.readUInt16LE(6), code = b.readInt32LE(10);
  const payload = s > 0 ? b.subarray(14) : Buffer.alloc(0);
  let data = null;
  if (payload.length) { try { data = decodeResp(id, payload); } catch {} }
  seen.push({ id, code, data });
  if (id === 731) console.log('S2C_731', JSON.stringify({ loginDays: data?.loginDays, difday: data?.difday, canDaily: data?.awards?.filter((a) => a.state === 2).length, canTotal: data?.leiJiAwards?.filter((a) => a.state === 2).length }));
  if (id === 732) console.log('S2C_732', JSON.stringify(data));
});
const step = (ms) => new Promise((r) => setTimeout(r, ms));
ws.on('open', async () => {
  ws.send(frame(1, 1, { accId: 'test1', token: '', svrId: '', pid: 'xgame', ver: '', via: '', os: 'Android', deviceID: '', devicetype: '' }));
  await step(400);
  const p = JSON.parse(readFileSync('server/data/world.json', 'utf8'));
  const role = p.players[0];
  console.log('role', role?.id, role?.name);
  ws.send(frame(3, 2, { str: role.id }));
  await step(600);
  ws.send(frame(731, 3, null));
  await step(400);
  ws.send(frame(732, 4, { strValue: '1', intValue: 0 }));
  await step(600);
  ws.send(frame(731, 5, null));
  await step(400);
  const role2 = JSON.parse(readFileSync('server/data/world.json', 'utf8')).players[0];
  console.log('loginDays', role2.loginDays, 'claimed', role2.signClaimed);
  ws.close(); process.exit(0);
});
setTimeout(() => { console.log('timeout'); process.exit(1); }, 8000);
