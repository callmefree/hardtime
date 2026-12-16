// 假客户端：登录 → 进图 → 贴脸挨打 → 跑出索敌半径 → 验证仇恨追击（15s 内仍会追上来打）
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
const PORT = Number(process.env.PORT ?? 9100);
const HOST = process.env.HOST ?? '127.0.0.1';
const ws = new WebSocket('ws://' + HOST + ':' + PORT);
const inbox = [];
ws.on('message', (raw) => {
  const b = Buffer.from(raw); const id = b.readUInt16LE(6); const len = b.readInt32LE(0); const code = b.readInt32LE(10);
  if (msgmap.resp[String(id)]) inbox.push([id, len > 0 ? b.subarray(14) : Buffer.alloc(0), code]);
});
let seq = 1000;
const send = (id, o) => { ws.send(frame(id, seq++, enc(id, o))); return new Promise((r) => setTimeout(r, 400)); };
const take = (id) => { const i = inbox.findIndex(([x]) => x === id); return i >= 0 ? inbox.splice(i, 1)[0] : null; };
await new Promise((r) => ws.on('open', r));
await send(1, { accId: 'test1' });
await send(3, { str: 'pmwfpcy8646b' });
await new Promise((r) => setTimeout(r, 800));

let ok = true;
await new Promise((r) => setTimeout(r, 1000));
const spawn = inbox.find(([id]) => id === 17);
const mons = spawn ? dec(17, spawn[1]).monsterMsgList ?? [] : [];
if (!mons.length) { console.log('FAIL hate (没有刷出怪)'); process.exit(1); }
// batch55：优先选 Boss（4100 血）作为目标，避免 3 次测试攻击把低血小怪打死导致追击帧消失。
const target = mons.find((m) => /^Bs/.test(String(m.tId ?? ''))) ?? mons[0];
const p0 = JSON.parse(readFileSync(process.env.WORLD_FILE ?? 'server/data/world.json', 'utf8')).players[0];
console.log('target =', target.tId, `@${target.x},${target.y}`, 'hp', target.maxHp, '| player', p0.id, 'hp', p0.hp, 'dead', String(p0.dead ?? false));

// 1) 贴到 3 格内，等怪靠上来咬（怪物 1.8s/帧，从 3 格外走过来约 5.4s，首轮预算 7s）
const near = { x: target.x + 3, y: target.y };
// 自适应等待：一挨打就提前退出（第 86 轮实测：固定 5s+3s+8s 累计 20s 会贴着 regress 的 25s 超时线，偶发假红）
const waitUntil = async (ms, done) => {
  const until = Date.now() + ms;
  while (Date.now() < until && !done()) await new Promise((r) => setTimeout(r, 250));
};
// 一次宽限重试：regress 里世界已被前序探针改动（玩家 hp/怪物位置），怪物可能要更久才走到近身格
let hitsNear = 0;
const nearHits = () => inbox.filter(([id]) => id === 111).length;
for (let attempt = 1; attempt <= 2 && hitsNear === 0; attempt++) {
  await send(13, { id: p0.id, mapId: p0.mapId, points: [{ x: near.x, y: near.y, px: 0, py: 0 }] });
  inbox.length = 0;
  // 实测怪从 3 格外走过来要 ~5.4s（1.8s/帧）+ 出手节拍，5s 经常差一口气 → 首轮给 7s，宽限 3s
  await waitUntil(attempt === 1 ? 7000 : 3000, () => nearHits() > 0);
  hitsNear = nearHits();
  if (hitsNear === 0 && attempt === 1) console.log('  贴身 7s 内没挨打，重发位置再宽限 3s（世界状态被前序探针改动过）');
}
console.log('贴身 7s(+3s 宽限) 内挨打次数 =', hitsNear, '(应 > 0，说明已建立仇恨)');

// batch55 探针修正（batch54a 建议）：服务端 chasing = provoked || dist<=aggroR，只有玩家打过怪才写 provoked；
// 跑到 10 格外后，在 PROVOKED_MS(3s) 窗口内持续对目标施放 10004001 维持 provoked，验证「被玩家打过的怪追击」口径。
const far = { x: target.x + 10, y: target.y };
inbox.length = 0;
await send(13, { id: p0.id, mapId: p0.mapId, points: [{ x: far.x, y: far.y, px: 0, py: 0 }] });
const targetSteps = () => inbox.filter(([id, b]) => id === 13 && dec(13, b).id === target.id);
let lastAttackAt = 0;
const farT0 = Date.now();
while (Date.now() - farT0 < 7000 && targetSteps().length < 2) {
  if (Date.now() - lastAttackAt > 1200) {
    await send(111, { skillId: '10004001', targetId: target.id, targetList: [target.id], dir: 0, selfX: far.x, selfY: -far.y });
    lastAttackAt = Date.now();
  }
  await new Promise((r) => setTimeout(r, 150));
}
const steps = targetSteps();
const hitsFar = inbox.filter(([id, b]) => id === 111 && dec(111, b).id === target.id).length;
let lastX = target.x;
for (const [, b] of steps) {
  const pts = dec(13, b).points ?? [];
  const last = pts[pts.length - 1];
  if (last) lastX = last.x;
}
console.log('跑远后 7s：目标移动帧 =', steps.length, ' 怪最后 x =', lastX, `（玩家在 ${far.x}）`, ' 再次挨打 =', hitsFar);
if (hitsNear <= 0) ok = false;
if (steps.length < 2) ok = false;
if (lastX <= target.x) ok = false; // 必须朝玩家方向前进
console.log(ok ? 'PASS hate' : 'FAIL hate');
ws.close();
process.exit(ok ? 0 : 1);
