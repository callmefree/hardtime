// tools/check-hot-table.mjs - M4 热更表切换审计（只读、可复跑、不被 regress.sh 收录）
// 同时连 old 表服务(19100)与 hot 表服务(19101)，抓 S2C_4 LoginPlayerExtendRes，
// 用两套 proto 做交叉解码矩阵，实证「服务端旧表 vs 热更客户端新表」的字段错配。
// 用法：先起双服务（见 docs/hot-table-switch-m4.md），再 node tools/check-hot-table.mjs
import WebSocket from 'ws';
import protobuf from 'protobufjs';
import { readFileSync } from 'node:fs';

const OLD_PORT = Number(process.env.OLD_PORT ?? 19100);
const HOT_PORT = Number(process.env.HOT_PORT ?? 19101);
const oldRoot = protobuf.loadSync('proto/hot/gamepb.proto');
const hotRoot = protobuf.loadSync('proto/hot/gamepb.proto');
const oldMap = JSON.parse(readFileSync('proto/hot/msgmap.json', 'utf8'));
const hotMap = JSON.parse(readFileSync('proto/hot/msgmap.json', 'utf8'));

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
function c2sFrame(id, uuid, body) {
  const b = Buffer.alloc(8 + body.length);
  b.writeInt16LE(body.length + 6, 0); b.writeInt16LE(3, 2); b.writeInt16LE(id, 4); b.writeInt16LE(uuid, 6);
  Buffer.from(body).copy(b, 8); return b;
}
function encReq(root, map, id, o) {
  const n = map.req[String(id)]; if (!n || o === null) return Buffer.alloc(0);
  const t = root.lookupType(n); return Buffer.from(t.encode(t.fromObject(o)).finish());
}
function decS2C(root, map, id, buf) {
  const n = map.resp[String(id)]; const t = root.lookupType(n);
  return t.toObject(t.decode(buf), { longs: Number, defaults: false });
}

// 连一个服务，用指定表编码 C2S、收集 S2C 原始帧
async function grab(port, root, map, label) {
  return new Promise((resolve) => {
    const ws = new WebSocket('ws://127.0.0.1:' + port);
    const frames = []; let seq = 900;
    ws.on('message', (raw) => { const b = Buffer.from(raw); frames.push({ id: b.readUInt16LE(6), len: b.readInt32LE(0), payload: b.subarray(14) }); });
    ws.on('error', (e) => resolve({ label, error: e.message, frames }));
    ws.on('open', async () => {
      ws.send(c2sFrame(1, seq++, encReq(root, map, 1, { accId: 'test1' })));
      await wait(300);
      ws.send(c2sFrame(3, seq++, encReq(root, map, 3, { str: 'pmwfpcy8646b' })));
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
function tryDecode(root, map, id, buf) {
  try { return { ok: true, o: decS2C(root, map, id, buf) }; }
  catch (e) { return { ok: false, err: e.message }; }
}

const oldSvc = await grab(OLD_PORT, oldRoot, oldMap, 'old-svc@' + OLD_PORT);
const hotSvc = await grab(HOT_PORT, hotRoot, hotMap, 'hot-svc@' + HOT_PORT);

console.log('OLD svc: frames=' + oldSvc.frames.length + ' ids=[' + oldSvc.frames.map((f) => f.id).join(',') + ']' + (oldSvc.error ? ' ERR=' + oldSvc.error : ''));
console.log('HOT svc: frames=' + hotSvc.frames.length + ' ids=[' + hotSvc.frames.map((f) => f.id).join(',') + ']' + (hotSvc.error ? ' ERR=' + hotSvc.error : ''));

const o4 = s2c4(oldSvc.frames), h4 = s2c4(hotSvc.frames);
console.log('S2C_4 old-svc bytes=' + (o4 ? o4.payload.length : 'NONE') + ' | hot-svc bytes=' + (h4 ? h4.payload.length : 'NONE'));
console.log('');
console.log('== CROSS DECODE MATRIX for S2C_4 (LoginPlayerExtendRes) ==');
if (o4) {
  const a = tryDecode(oldRoot, oldMap, 4, o4.payload); console.log('  old-svc bytes / OLD-table decode : ' + (a.ok ? brief(a.o) : 'DECODE_ERR ' + a.err));
  const b = tryDecode(hotRoot, hotMap, 4, o4.payload); console.log('  old-svc bytes / HOT-table decode : ' + (b.ok ? brief(b.o) : 'DECODE_ERR ' + b.err));
}
if (h4) {
  const c = tryDecode(hotRoot, hotMap, 4, h4.payload); console.log('  hot-svc bytes / HOT-table decode : ' + (c.ok ? brief(c.o) : 'DECODE_ERR ' + c.err));
  const d = tryDecode(oldRoot, oldMap, 4, h4.payload); console.log('  hot-svc bytes / OLD-table decode : ' + (d.ok ? brief(d.o) : 'DECODE_ERR ' + d.err));
}

// 结论：设备是热更客户端(HOT-table)，若连 old 表服务，S2C_4 用 HOT-table 解码必须 ok 才不崩
let verdict = 'INDETERMINATE';
if (o4) {
  const b = tryDecode(hotRoot, hotMap, 4, o4.payload);
  verdict = b.ok ? 'OLD_SVC_COMPAT_WITH_HOT_CLIENT' : 'OLD_SVC_BREAKS_HOT_CLIENT (S2C_4 decode=' + b.err + ')';
}
console.log('');
console.log('VERDICT=' + verdict);
