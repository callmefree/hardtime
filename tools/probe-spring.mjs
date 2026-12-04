// 春节礼包 734/735 + 战令 736/737/750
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
ws.on('message', (raw) => {
  const b = Buffer.from(raw);
  const s = b.readInt32LE(0), id = b.readUInt16LE(6);
  const d = s > 0 ? (() => { try { return decodeResp(id, b.subarray(14)); } catch { return null; } })() : null;
  if ([734, 735, 736, 737, 750, 20].includes(id)) console.log(id, JSON.stringify(d));
});
const st = (ms) => new Promise((r) => setTimeout(r, ms));
ws.on('open', async () => {
  ws.send(frame(1, 1, { accId: 'test1', token: '', svrId: '', pid: 'xgame', ver: '', via: '', os: 'Android', deviceID: '', devicetype: '' }));
  await st(300);
  const role = JSON.parse(readFileSync('server/data/world.json', 'utf8')).players[0];
  ws.send(frame(3, 2, { str: role.id })); await st(500);
  ws.send(frame(734, 3, { it: 0 })); await st(250);
  ws.send(frame(735, 4, { intValue: 0, strValue: '1' })); await st(300);
  ws.send(frame(736, 5, null)); await st(300);
  ws.send(frame(737, 6, { it1: 1, it2: 0 })); await st(300);
  ws.send(frame(750, 7, { it: 1 })); await st(300);
  ws.send(frame(737, 8, { it1: 1, it2: 1 })); await st(300);
  const r2 = JSON.parse(readFileSync('server/data/world.json', 'utf8')).players[0];
  console.log('saved', JSON.stringify({ gifts: r2.springGift, pass: r2.springPass, claimed: r2.springPassClaimed }));
  ws.close(); process.exit(0);
});
setTimeout(() => { console.log('timeout'); process.exit(1); }, 9000);
