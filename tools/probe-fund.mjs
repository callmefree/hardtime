// 基金：491 拉信息 → 492 领第一档（普通/超级）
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
  if (id === 491) console.log('491', JSON.stringify({ type: d?.type, status: d?.status, count: d?.count, first: d?.list?.slice(0, 3) }));
  if (id === 492) console.log('492', JSON.stringify(d));
  if (id === 20) console.log('ERR', JSON.stringify(d));
});
const st = (ms) => new Promise((r) => setTimeout(r, ms));
ws.on('open', async () => {
  ws.send(frame(1, 1, { accId: 'test1', token: '', svrId: '', pid: 'xgame', ver: '', via: '', os: 'Android', deviceID: '', devicetype: '' }));
  await st(300);
  const role = JSON.parse(readFileSync('server/data/world.json', 'utf8')).players[0];
  ws.send(frame(3, 2, { str: role.id })); await st(500);
  ws.send(frame(491, 3, { it: 1 })); await st(300);
  ws.send(frame(492, 4, { it1: 1, it2: 1, it3: 0 })); await st(300);
  ws.send(frame(492, 5, { it1: 1, it2: 1, it3: 1 })); await st(300);
  const r2 = JSON.parse(readFileSync('server/data/world.json', 'utf8')).players[0];
  console.log('saved', JSON.stringify({ lv: r2.lv, claimed: r2.fundClaimed, gold: r2.gold, money: r2.money }));
  ws.close(); process.exit(0);
});
setTimeout(() => { console.log('timeout'); process.exit(1); }, 8000);
