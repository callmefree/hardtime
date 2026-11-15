// tools/check-hot-client.mjs - M4 热更表切换验证（只读、可复跑、不被 regress.sh 收录）
// 模拟 1.0.482 热更客户端：用 HOT 表(727/1064)编码 C2S，用 HOT 表解码全部 S2C。
// 同时连 old 表服务与 hot 表服务做对照，证明「热更客户端连旧表服务进游戏即崩」。
// 用法：先起双服务（见 docs/hot-table-switch-m4.md），再 node tools/check-hot-client.mjs
//   HOT_HOST=192.168.1.36 HOT_PORT=9100 可让 hot 会话改走宿主 relay（设备同入口端到端取证）。
import WebSocket from 'ws';
import protobuf from 'protobufjs';
import { readFileSync } from 'node:fs';

const OLD_PORT = Number(process.env.OLD_PORT ?? 19100);
const HOT_PORT = Number(process.env.HOT_PORT ?? 19101);
const HOT_HOST = process.env.HOT_HOST ?? '127.0.0.1';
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
  const n = hotMap.resp[String(id)]; if (!n) return { ok: false, err: 'NO_RESP_NAME id=' + id };
  let t; try { t = hotRoot.lookupType(n); } catch (e) { return { ok: false, err: 'NO_TYPE ' + n }; }
  try { return { ok: true, name: n, o: t.toObject(t.decode(buf), { longs: Number, defaults: false }) }; }
  catch (e) { return { ok: false, err: e.message }; }
}

// 用 HOT 表编码 C2S 走完整登录流程，收集全部 S2C 原始帧（含定时推送, 等 3.2s）
async function session(port, label, host = '127.0.0.1') {
  return new Promise((resolve) => {
    const ws = new WebSocket('ws://' + host + ':' + port);
    const frames = []; let seq = 900; let done = false;
    const finish = () => { if (done) return; done = true; try { ws.close(); } catch (e) {} resolve({ label, frames }); };
    ws.on('message', (raw) => { const b = Buffer.from(raw); frames.push({ id: b.readUInt16LE(6), len: b.readInt32LE(0), payload: b.subarray(14) }); });
    ws.on('error', (e) => { frames.push({ _err: e.message }); finish(); });
    ws.on('open', async () => {
      ws.send(c2sFrame(1, seq++, encReq(1, { accId: 'test1' })));
      await wait(300);
      ws.send(c2sFrame(3, seq++, encReq(3, { str: 'pmwfpcy8646b' })));
      await wait(3200);
      finish();
    });
    setTimeout(() => { finish(); }, 5000);
  });
}

function audit(sess) {
  let ok = 0, bad = 0; const details = [];
  for (const f of sess.frames) {
    if (f._err) { details.push('  ERR ' + f._err); bad++; continue; }
    const r = decS2C(f.id, f.payload);
    if (r.ok) { ok++; details.push('  S2C_' + f.id + ' ' + r.name + ' bytes=' + f.payload.length + ' fields=' + Object.keys(r.o).length + ' OK'); }
    else { bad++; details.push('  S2C_' + f.id + ' DECODE_ERR ' + r.err); }
  }
  return { ok, bad, details };
}

const oldSess = await session(OLD_PORT, 'old-svc@' + OLD_PORT);
const hotSess = await session(HOT_PORT, 'hot-svc@' + HOT_PORT, HOT_HOST);
const ao = audit(oldSess), ah = audit(hotSess);

console.log('== 热更客户端(HOT表)连 old 表服务 @' + OLD_PORT + ' ==');
console.log(ao.details.join('\n'));
console.log('  小计 decodeOK=' + ao.ok + ' decodeERR=' + ao.bad);
console.log('');
console.log('== 热更客户端(HOT表)连 hot 表服务 @' + HOT_PORT + ' ==');
console.log(ah.details.join('\n'));
console.log('  小计 decodeOK=' + ah.ok + ' decodeERR=' + ah.bad);

// S2C_4 必须存在且可解码且含关键字段
const f4 = hotSess.frames.find((f) => f.id === 4);
const d4 = f4 ? decS2C(4, f4.payload) : null;
const keys4 = d4 && d4.ok ? Object.keys(d4.o) : [];
const hasCore = ['bagNum', 'storeNum', 'canAcceptTasks'].every((k) => keys4.includes(k));
console.log('');
console.log('S2C_4 on hot-svc: present=' + !!f4 + ' decodeOK=' + (d4 ? d4.ok : false) + ' fields=' + keys4.length + ' coreFields(bagNum/storeNum/canAcceptTasks)=' + hasCore);

let verdict;
if (ah.bad === 0 && f4 && d4.ok && hasCore && ao.bad > 0) verdict = 'HOT_TABLE_SWITCH_FIXES_HOT_CLIENT';
else if (ah.bad > 0) verdict = 'HOT_SVC_STILL_BREAKS_CLIENT (decodeERR=' + ah.bad + ')';
else verdict = 'INDETERMINATE (old-svc bad=' + ao.bad + ')';
console.log('VERDICT=' + verdict);
process.exit(verdict === 'HOT_TABLE_SWITCH_FIXES_HOT_CLIENT' ? 0 : 1);
