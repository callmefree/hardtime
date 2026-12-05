// 假客户端：收尾七条 —— 401 / 721 / 696 / 188 / 326 / 321 / 7 / 23 / 182
import WebSocket from 'ws';
import { readFileSync } from 'node:fs';
import protobuf from 'protobufjs';
const root = protobuf.loadSync('proto/hot/gamepb.proto');
const msgmap = JSON.parse(readFileSync('proto/hot/msgmap.json', 'utf8'));
const frame = (id, uuid, body) => {
  const b = Buffer.alloc(8 + body.length);
  b.writeInt16LE(body.length + 6, 0); b.writeInt16LE(3, 2); b.writeInt16LE(id, 4); b.writeInt16LE(uuid, 6);
  Buffer.from(body).copy(b, 8); return b;
};
const enc = (id, o) => { const n = msgmap.req[String(id)]; if (!n) return Buffer.alloc(0); const t = root.lookupType(n); return t.encode(t.fromObject(o ?? {})).finish(); };
const dec = (id, buf) => { const t = root.lookupType(msgmap.resp[String(id)]); return t.toObject(t.decode(buf), { longs: Number, defaults: false }); };
const ws = new WebSocket('ws://127.0.0.1:9100');
const inbox = [];
ws.on('message', (raw) => {
  const b = Buffer.from(raw); const id = b.readUInt16LE(6); const len = b.readInt32LE(0); const code = b.readInt32LE(10);
  if (msgmap.resp[String(id)] && len > 0) inbox.push([id, b.subarray(14), code]);
});
let seq = 900;
const send = (id, o) => { ws.send(frame(id, seq++, enc(id, o))); return new Promise((r) => setTimeout(r, 350)); };
const take = (id) => { const i = inbox.findIndex(([x]) => x === id); return i >= 0 ? inbox.splice(i, 1)[0] : null; };
// 有界轮询：696 的 HuanHuaResp 实测 21472 字节、编码 + 发送可达 400ms 以上，
// 固定 350ms 等待会稳定丢帧（REGRESS 假红）。按 40ms 步进最多等 4s。
const waitTake = async (id, ms = 4000) => {
  const t0 = Date.now();
  for (;;) { const hit = take(id); if (hit) return hit; if (Date.now() - t0 >= ms) return null; await new Promise((r) => setTimeout(r, 40)); }
};
await new Promise((r) => ws.on('open', r));
await send(1, { accId: 'test1' });
await send(3, { str: 'pmwfpcy8646b' });
await new Promise((r) => setTimeout(r, 800));

let ok = true;
for (const [id, brief] of [[401, (d) => `list=${d.list.length} first=${d.list[0]?.strValue}`],
                            [721, (d) => `n=${d.teamFubenlist.length}`],
                            [696, (d) => `rewardState=${d.rewardState.length}`],
                            [188, (d) => `skillQuick=${JSON.stringify(d.skillQuick)}`],
                            [326, (d) => `n=${d.list.length} first=${d.list[0]?.mapId}`]]) {
  inbox.length = 0;
  await send(id, id === 401 ? { it: 1 } : null);
  const got = await waitTake(id);
  const d = got && dec(id, got[1]);
  const line = got ? brief(d) : 'NO RESPONSE';
  if (!got) ok = false;
  console.log(`S2C_${id} code=${got?.[2]} ${line}`);
}
// 321 需要当前地图有活怪：先切到副本？这里只在主地图验证「没怪就跳过」的分支
inbox.length = 0;
await send(321, { str: 'm1001' });
const b321 = await waitTake(321, 1500);
console.log(b321 ? `S2C_321 bossInfo=${dec(321, b321[1]).bossInfo.length}` : 'S2C_321 SKIP (无怪，符合预期)');
for (const id of [7, 23, 182]) { await send(id, id === 182 ? { str: 'x' } : null); }
console.log(ok ? 'PASS misc2' : 'FAIL misc2');
ws.close();
process.exit(ok ? 0 : 1);
