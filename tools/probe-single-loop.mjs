// tools/probe-single-loop.mjs
// M2 单人闭环探针：登录→刷怪→战斗→掉落→任务→强化→复活→321 Boss 面板→进副本
// 一条 ws 连接跑完完整单人循环并带断言；由 tools/regress.sh 在 9100 服务上逐个调用。
import WebSocket from 'ws';
import { readFileSync } from 'node:fs';
import protobuf from 'protobufjs';
const root = protobuf.loadSync('proto/hot/gamepb.proto');
const msgmap = JSON.parse(readFileSync('proto/hot/msgmap.json', 'utf8'));
const reqT = (id) => root.lookupType(msgmap.req[String(id)]);
const respT = (id) => root.lookupType(msgmap.resp[String(id)]);
const frame = (id, uuid, body) => {
  const b = Buffer.alloc(8 + body.length);
  b.writeInt16LE(body.length + 6, 0); b.writeInt16LE(3, 2); b.writeInt16LE(id, 4); b.writeInt16LE(uuid, 6);
  Buffer.from(body).copy(b, 8); return b;
};
const enc = (id, o) => reqT(id).encode(reqT(id).fromObject(o ?? {})).finish();
const dec = (id, buf) => respT(id).toObject(respT(id).decode(buf), { longs: Number, defaults: false });
const ws = new WebSocket('ws://127.0.0.1:9100');
const inbox = [];
let netError = false;
ws.on('error', () => { netError = true; });
ws.on('message', (raw) => {
  const b = Buffer.from(raw);
  const id = b.readUInt16LE(6);
  const len = b.readInt32LE(0);
  const code = b.readInt32LE(10);
  const payload = len > 0 ? b.subarray(14) : Buffer.alloc(0);
  if (msgmap.resp[String(id)]) inbox.push([id, payload, code]);
});
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let seq = 2000;
const send = async (id, o) => { ws.send(frame(id, seq++, enc(id, o))); await sleep(400); };
const has = (id) => inbox.some(([x]) => x === id);
const take = (id) => { const i = inbox.findIndex(([x]) => x === id); return i >= 0 ? inbox.splice(i, 1)[0] : null; };
const clear = () => { inbox.length = 0; };
const checks = [];
const ck = (name, cond) => { checks.push([name, !!cond]); };

// 拟合产物结构软校验（M2：验证 server/data/*.json 由 fit-config.py 生成且合法）
let fittedOk = false;
try {
  const boxes = JSON.parse(readFileSync('server/data/boxes.json', 'utf8'));
  const fuben = JSON.parse(readFileSync('server/data/fuben.json', 'utf8'));
  const drops = JSON.parse(readFileSync('server/data/drops.json', 'utf8'));
  const spawns = JSON.parse(readFileSync('server/data/spawns.json', 'utf8'));
  const goodBox = boxes._comment && Object.keys(boxes).some((k) => k !== '_comment' && boxes[k].pool.every((p) => typeof p[0] === 'string' && p[0]));
  const goodFuben = Object.keys(fuben).length >= 17 && Object.keys(fuben).every((k) => k[0] === 'f' && fuben[k].rewards.every((r) => r.tId));
  const goodDrops = drops.default && Object.keys(drops.byMonster).length >= 60;
  const goodSpawns = Object.keys(spawns).some((k) => k !== '_comment');
  fittedOk = !!(goodBox && goodFuben && goodDrops && goodSpawns);
} catch { fittedOk = false; }
ck('fitted config structure', fittedOk);

await new Promise((r) => ws.on('open', r));
await send(1, { accId: 'test1' });
await send(3, { str: 'pmwfpcy8646b' });
await sleep(900);
ck('login S2C_1', has(1));
ck('enterRole S2C_3', has(3));
await sleep(2600);
const spawn = take(17);
const mons = spawn ? (dec(17, spawn[1]).monsterMsgList ?? []) : [];
ck('spawn S2C_17 has monsters', mons.length > 0);
let killed = false;
const dropTIds = [];
if (mons.length) {
  // batch55 探针修正（batch54a 建议）：f1001 首位是 4100 血 Boss（Bs2001001），12 发 T1 打不死；
  // 优先选非 Boss 且血量最低的小怪作为击杀目标，循环上限放宽到 16 发。
  const nonBoss = mons.filter((m) => !/^Bs/.test(String(m.tId ?? '')));
  const pool = nonBoss.length ? nonBoss : mons;
  const target = [...pool].sort((a, b) => Number(a.maxHp ?? 0) - Number(b.maxHp ?? 0))[0];
  clear();
  for (let i = 0; i < 16 && !killed; i++) {
    await send(111, { skillId: '10004001', targetId: target.id, targetList: [target.id], dir: 0, selfX: target.x, selfY: -target.y });
    for (const [, pl] of inbox.filter(([x]) => x === 111)) {
      const actors = dec(111, pl).actors ?? [];
      if (actors.some((a) => a.death === 1)) killed = true;
    }
  }
  const dr = take(18);
  if (dr) { for (const it of (dec(18, dr[1]).itemList ?? [])) dropTIds.push(it.tId); }
}
ck('combat kill S2C_111 death', killed);
ck('drop tIds legal', dropTIds.every((t) => typeof t === 'string' && t.length > 0));
clear();
let taskId = 'TM1001003';
try { const w = JSON.parse(readFileSync('server/data/world.json', 'utf8')); const acc = w.players[0]?.acceptable ?? []; if (acc.length) taskId = acc[0]; } catch {}
await send(421, { str: taskId });
ck('task accept S2C_421/423/20', has(421) || has(423) || has(20));
clear();
await send(53, { weidu: 2, buwei: 0 });
ck('strength S2C_53/20', has(53) || has(20));
clear();
await send(22, { type: 0 });
ck('relive S2C_22/11', has(22) || has(11));
clear();
await send(321, { str: 'f1001' });
let bossOk = false;
const r321 = take(321);
if (r321) { const bi = dec(321, r321[1]).bossInfo ?? []; bossOk = bi.length > 0 && !!bi[0].tId; }
ck('321 bossInfo non-empty (M2)', bossOk);
clear();
await send(209, { str: 'f1001' });
await sleep(900);
ck('enter fuben S2C_201', has(201));

const pass = checks.filter(([, v]) => v).length;
for (const [n, v] of checks) console.log((v ? '  ok ' : 'FAIL ') + n);
console.log('checks ' + pass + '/' + checks.length);
const ok = pass === checks.length && !netError;
console.log(ok ? 'PASS single-loop' : 'FAIL single-loop');
ws.close();
process.exit(ok ? 0 : 1);