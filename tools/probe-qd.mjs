// 福利「签到」：451 拉信息 → 452 领第 1 天 → 453 领 3 天累计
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
  const s = b.readInt32LE(0), id = b.readUInt16LE(6), code = b.readInt32LE(10);
  const pl = s > 0 ? b.subarray(14) : Buffer.alloc(0);
  let d = null; try { d = decodeResp(id, pl); } catch {}
  if (id === 451) console.log('451', JSON.stringify({ days: d?.loginDays, canDaily: d?.awards?.filter((a) => a.state === 2).length, canTotal: d?.leiJiAwards?.filter((a) => a.state === 2).length, day1: d?.awards?.[0] }));
  if (id === 452 || id === 453) console.log(id, JSON.stringify(d));
  if (id === 20) console.log('ERR', JSON.stringify(d));
});
const st = (ms) => new Promise((r) => setTimeout(r, ms));
ws.on('open', async () => {
  ws.send(frame(1, 1, { accId: 'test1', token: '', svrId: '', pid: 'xgame', ver: '', via: '', os: 'Android', deviceID: '', devicetype: '' }));
  await st(300);
  const role = JSON.parse(readFileSync('server/data/world.json', 'utf8')).players[0];
  ws.send(frame(3, 2, { str: role.id })); await st(500);
  ws.send(frame(451, 3, null)); await st(300);
  ws.send(frame(452, 4, { strValue: 'meiri_reward_1', intValue: 0 })); await st(400);
  ws.send(frame(453, 5, { str: '1' })); await st(400);
  const r2 = JSON.parse(readFileSync('server/data/world.json', 'utf8')).players[0];
  console.log('saved', JSON.stringify({ days: r2.loginDays, qd: r2.qdClaimed, qdT: r2.qdTotalClaimed, money: r2.money }));
  ws.close(); process.exit(0);
});
setTimeout(() => { console.log('timeout'); process.exit(1); }, 8000);
