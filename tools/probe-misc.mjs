// 494 尊享 / 424 每日任务 / 426 战令 / 652 轮值活动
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
const want = [494, 424, 426, 652];
ws.on('message', (raw) => {
  const b = Buffer.from(raw);
  const s = b.readInt32LE(0), id = b.readUInt16LE(6);
  if (!want.includes(id)) return;
  const d = s > 0 ? (() => { try { return decodeResp(id, b.subarray(14)); } catch { return null; } })() : null;
  const brief = JSON.stringify(d);
  console.log(id, 'bytes=' + (b.length - 14), brief.length > 150 ? brief.slice(0, 150) + '…' : brief);
});
const st = (ms) => new Promise((r) => setTimeout(r, ms));
ws.on('open', async () => {
  ws.send(frame(1, 1, { accId: 'test1', token: '', svrId: '', pid: 'xgame', ver: '', via: '', os: 'Android', deviceID: '', devicetype: '' }));
  await st(300);
  const role = JSON.parse(readFileSync('server/data/world.json', 'utf8')).players[0];
  ws.send(frame(3, 2, { str: role.id })); await st(500);
  ws.send(frame(494, 3, { it: 0 })); await st(200);
  ws.send(frame(424, 4, null)); await st(200);
  ws.send(frame(426, 5, null)); await st(200);
  ws.send(frame(652, 6, null)); await st(200);
  ws.close(); process.exit(0);
});
setTimeout(() => { console.log('timeout'); process.exit(1); }, 9000);
