#!/usr/bin/env node
// tools/check-hot-table.mjs — M4 热更表切换审计（r348 Batch 11B 改单表口径）。
// 历史：曾同时连 old 表服务(19100)与 hot 表服务(19101) 做交叉解码矩阵，证明「旧表服务 vs 热更客户端」
// 的字段错配。r348 起 OLD 表与旧表服务已摘除（服务端恒讲 proto/hot），矩阵的对照列失去存在前提，
// 判据收敛为：服务端下发的 S2C_4 必须能被热更表解码且关键字段齐全（热更客户端不崩）。
// 用法：HOT_PORT=9100 node tools/check-hot-table.mjs
import WebSocket from 'ws';
import protobuf from 'protobufjs';
import { readFileSync } from 'node:fs';

const HOT_PORT = Number(process.env.HOT_PORT ?? 9100);
const hotRoot = protobuf.loadSync('proto/hot/gamepb.proto');
const hotMap = JSON.parse(readFileSync('proto/hot/msgmap.json', 'utf8'));

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
function c2sFrame(id, uuid, body) {
  const b = Buffer.alloc(8 + body.length);
  b.writeInt16LE(body.length + 6, 0); b.writeInt16LE(3, 2); b.writeInt16LE(id, 4); b.writeInt16LE(uuid, 6);
  Buffer.from(body).copy(b, 8); return b;
}
function encReq(id, o) {
  const n = hotMap.req[String(id)]; if (!n || o === null) return Buffer.alloc(0);
  const t = hotRoot.lookupType(n); return Buffer.from(t.encode(t.fromObject(o)).finish());
}
function decS2C(id, buf) {
  const n = hotMap.resp[String(id)]; const t = hotRoot.lookupType(n);
  return t.toObject(t.decode(buf), { longs: Number, defaults: false });
}

async function grab(port, label) {
  return new Promise((resolve) => {
    const ws = new WebSocket('ws://127.0.0.1:' + port);
    const frames = []; let seq = 900;
    ws.on('message', (raw) => { const b = Buffer.from(raw); frames.push({ id: b.readUInt16LE(6), len: b.readInt32LE(0), payload: b.subarray(14) }); });
    ws.on('error', (e) => resolve({ label, error: e.message, frames }));
    ws.on('open', async () => {
      ws.send(c2sFrame(1, seq++, encReq(1, { accId: 'test1' })));
      await wait(300);
      ws.send(c2sFrame(3, seq++, encReq(3, { str: 'pmwfpcy8646b' })));
      await wait(900);
      ws.close(); resolve({ label, frames });
    });
    setTimeout(() => { try { ws.terminate(); } catch (e) {} resolve({ label, frames, timeout: true }); }, 6000);
  });
}

function s2c4(frames) { return frames.find((f) => f.id === 4) ?? null; }
function brief(o) {
  if (!o) return 'null';
  const keys = Object.keys(o);
  return 'fields=' + keys.length + ' sample={' + keys.slice(0, 8).map((k) => k + '=' + JSON.stringify(o[k]).slice(0, 18)).join(',') + '}';
}
function tryDecode(id, buf) {
  try { return { ok: true, o: decS2C(id, buf) }; }
  catch (e) { return { ok: false, err: e.message }; }
}

const hotSvc = await grab(HOT_PORT, 'hot-svc@' + HOT_PORT);
console.log('HOT svc: frames=' + hotSvc.frames.length + ' ids=[' + hotSvc.frames.map((f) => f.id).join(',') + ']' + (hotSvc.error ? ' ERR=' + hotSvc.error : ''));

const h4 = s2c4(hotSvc.frames);
console.log('S2C_4 hot-svc bytes=' + (h4 ? h4.payload.length : 'NONE'));
console.log('');
console.log('== HOT-table decode of S2C_4 (LoginPlayerExtendRes) ==');
let d4 = null;
if (h4) {
  d4 = tryDecode(4, h4.payload);
  console.log('  hot-svc bytes / HOT-table decode : ' + (d4.ok ? brief(d4.o) : 'DECODE_ERR ' + d4.err));
}

// 判据（热更客户端视角）：服务端唯一在讲的表就是 proto/hot，S2C_4 必须可解码、关键字段在类型里声明。
const hotType4 = hotMap.resp['4'] ? hotRoot.lookupType(hotMap.resp['4']) : null;
const declared = !!hotType4 && ['bagNum', 'storeNum'].every((k) => k in hotType4.fields);
const coreScalars = d4 && d4.ok && Object.keys(d4.o).includes('bagNum') && Object.keys(d4.o).includes('storeNum');
const verdict = (h4 && d4 && d4.ok && declared && coreScalars) ? 'HOT_SVC_SPEAKS_HOT_TABLE' : 'HOT_SVC_S2C4_DECODE_FAIL';
console.log('');
console.log('VERDICT=' + verdict);
process.exit(verdict === 'HOT_SVC_SPEAKS_HOT_TABLE' ? 0 : 1);