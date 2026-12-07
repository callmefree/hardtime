// tools/check-b19k-cangpin.mjs — r377 Batch 19K 端到端：藏品「拿到道具却激活不了」。
//
// 19H 现场（v01，04:03:40 登录 / 04:04:46 交 TZ011 拿到 I0110101）：
//   登录只推一次 S2C_49 藏品快照，之后拿到藏品道具只补 S2C_90 数量、不补 S2C_84 状态 ⇒
//   卡 10001 的 status 停在 0 ⇒ 客户端 CangPinJihuoDlg.updateBtnState 判 status==1 才显示激活钮
//   ⇒ C2S_81 永远不发（日志里全窗口 S2C_84 计数 = 0）。
//
// 本探针用真实 C2S 序列断言五件事：
//   ① lv1 号登录后，卡 10001 在 S2C_49 里 status=0（还没拿到道具）；
//   ② GM 发 I0110101 入包 ⇒ 收到 S2C_84(uuid=10001, status=1, verNum=0) 且**紧邻在 S2C_90 之前**；
//   ③ C2S_81 {str:10001} 激活成功 ⇒ S2C_84 status=2；
//   ④ 重复激活 ⇒ S2C_20 errorNum=10033（该藏品已经激活）；
//   ⑤ lv1 号激活 playerLv=10 的 10019 ⇒ S2C_20 errorNum=10024（藏品激活，角色等级不足）。
//
// 用法（见 tools/run-b19k-cangpin.sh：自动备 world 副本、起隔离服、跑完停服）：
//   PORT=9354 node tools/check-b19k-cangpin.mjs
// 退出码 0 = 全绿（打印 B19K_CANGPIN_GREEN），1 = 红。
import WebSocket from 'ws';
import protobuf from 'protobufjs';
import { readFileSync } from 'node:fs';

const HOST = process.env.HOST ?? '127.0.0.1';
const PORT = Number(process.env.PORT ?? 9354);
const ACC = process.env.ACC ?? 'test1';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const root = protobuf.loadSync('proto/hot/gamepb.proto');
const msgmap = JSON.parse(readFileSync('proto/hot/msgmap.json', 'utf8'));
const T = (mid, dir) => { const n = msgmap[dir]?.[String(mid)]; return n ? root.lookupType(n) : null; };
const enc = (mid, o) => { const t = T(mid, 'req'); return t ? Buffer.from(t.encode(t.fromObject(o)).finish()) : Buffer.alloc(0); };
const dec = (mid, buf) => { const t = T(mid, 'resp'); return t && buf.length ? t.toObject(t.decode(buf), { longs: Number, defaults: false }) : {}; };

const checks = [];
const ck = (name, cond, extra = '') => checks.push([name, !!cond, String(extra)]);

const ws = new WebSocket('ws://' + HOST + ':' + PORT + '/');
const frames = [];
let uuid = 1;
ws.on('message', (raw) => {
  const b = Buffer.from(raw);
  if (b.length < 14) return;
  const id = b.readUInt16LE(6);
  frames.push({ t: Date.now(), id, code: b.readInt32LE(10), bytes: b.length, d: dec(id, b.subarray(14)) });
});
const send = (mid, o) => {
  const body = enc(mid, o);
  const f = Buffer.alloc(8 + body.length);
  f.writeInt16LE(body.length + 6, 0); f.writeInt16LE(3, 2); f.writeInt16LE(mid, 4);
  f.writeInt16LE((uuid = (uuid + 1) & 0xffff), 6); body.copy(f, 8); ws.send(f);
};
const since = (t, id) => frames.filter((f) => f.t >= t && f.id === id);
const waitFor = async (fn, ms = 4000) => {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) { const r = fn(); if (r) return r; await sleep(40); }
  return null;
};

await new Promise((res, rej) => { ws.once('open', res); ws.once('error', rej); });
send(1, { accId: ACC });
await sleep(400);
const loginRes = frames.filter((f) => f.id === 1).pop();
const players = loginRes?.d?.players ?? [];
// 选 lv 最低的那个号：它既没有 I0110101，也低于 10019 的 playerLv=10 ⇒ 一次跑能同时验「补推 1」与「等级不足」。
const me = players.slice().sort((a, b) => Number(a.lv ?? 0) - Number(b.lv ?? 0))[0];
ck('C2S_1 登录并拿到角色', !!me, me ? 'id=' + me.id + ' lv=' + me.lv : 'none');
if (!me) { console.log('B19K_CANGPIN_FAIL pass=0 fail=1 (no player)'); process.exit(1); }
send(3, { str: me.id });
await sleep(400);

// 冷启动 S2C_49 的藏品快照（客户端 C2S_1344 触发，服务端 500ms 后推）。
send(1344, { it: 0 });
const f49 = await waitFor(() => frames.find((f) => f.id === 49));
ck('登录后收到 S2C_49 藏品全量快照', !!f49, 'frames=' + frames.length);
const cardOf = (f, id) => (f?.d?.versionDataList ?? [])
  .filter((v) => Number(v.verNum) === 0)
  .flatMap((v) => v.verDataInfo?.cards ?? [])
  .find((c) => String(c.uuid) === id);
const base10001 = cardOf(f49, '10001');
// 红点：本探针要求隔离服 world 副本里该号没有 I0110101（干净 lv1 号天然满足）；
// 若拿 lv149 大号跑，它背包本来就有 I0110101，这条会红 —— 属预期（用例选号错误）。
ck('① lv1 号登录时卡 10001 的 status=0（尚未拿到道具）',
  !!base10001 && Number(base10001.status) === 0,
  base10001 ? 'status=' + base10001.status + ' lv=' + me.lv : 'card missing');

// ② GM 发一件 I0110101 入包 ⇒ 必须先推 84(status=1) 再推 90。
const tGrant = Date.now();
send(9, { str: 'addItem,I0110101,1' });
const f84 = await waitFor(() => since(tGrant, 84)[0], 4000);
const f90 = await waitFor(() => since(tGrant, 90)[0], 4000);
ck('② GM 发 I0110101 后收到 S2C_84', !!f84, f84 ? 'body=' + JSON.stringify(f84.d) : 'none');
ck('② S2C_84 uuid=10001 status=1 verNum=0',
  !!f84 && String(f84.d.uuid) === '10001' && Number(f84.d.status) === 1 && Number(f84.d.verNum) === 0,
  f84 ? JSON.stringify(f84.d) : 'none');
ck('② S2C_90 数量增量同时到达', !!f90, f90 ? JSON.stringify(f90.d) : 'none');
// 帧序：84 必须早于 90（官服 20261124-s1 seq 3494 → 3495）。
ck('② 帧序 S2C_84 在 S2C_90 之前（对齐官服 seq 3494/3495）',
  !!f84 && !!f90 && f84.t <= f90.t && frames.indexOf(f84) < frames.indexOf(f90),
  f84 && f90 ? '84@' + frames.indexOf(f84) + ' 90@' + frames.indexOf(f90) : 'missing');

// ⑤ 等级门：先验「等级不足」，再用 GM setlv 抬级验「激活成功」。
// 顺序不能反 —— 10001 的 playerLv=5，lv1 号必须先抬到 ≥5 才能过等级门。
// 先用 playerLv=10 的 10019 验等级不足（该号 lv1，服务端在等级门就拒绝，不需要背包里有 I0110206）。
const tLv = Date.now();
send(81, { str: '10019', verNum: 0 });
const f20lv = await waitFor(() => since(tLv, 20)[0], 4000);
ck('⑤ 等级不足回 S2C_20 errorNum=10024（藏品激活，角色等级不足）',
  !!f20lv && Number(f20lv.d.errorNum) === 10024,
  f20lv ? 'errorNum=' + f20lv.d.errorNum + ' lv=' + me.lv : 'none');

// ⑥ GM setlv 抬到 60（> 10001 的 playerLv=5）后激活 10001 ⇒ S2C_84 status=2。
// 用 60 而不是 5：客户端 CangPinView 按 lv>=60 解锁 TBC 页签，但服务端只认 playerLv 门，
// 抬到 60 能同时覆盖「经典页激活」与「等级足够」两条路径。
const tSetLv = Date.now();
send(9, { str: 'setlv,60' });
await waitFor(() => since(tSetLv, 11).length > 0, 4000);
await sleep(200);
const tAct = Date.now();
send(81, { str: '10001', verNum: 0 });
const f84b = await waitFor(() => since(tAct, 84).find((f) => Number(f.d.status) === 2), 4000);
ck('⑥ 等级足够后 C2S_81 激活成功回 S2C_84 status=2', !!f84b, f84b ? JSON.stringify(f84b.d) : 'none');
ck('⑥ 激活帧带 verNum=0（否则客户端存进 undefined 桶、列表不刷新）',
  !!f84b && Number(f84b.d.verNum) === 0, f84b ? 'verNum=' + f84b.d.verNum : 'none');

// ⑦ 重复激活 ⇒ S2C_20 errorNum=10033。
const tDup = Date.now();
send(81, { str: '10001', verNum: 0 });
const f20dup = await waitFor(() => since(tDup, 20)[0], 4000);
ck('⑦ 重复激活回 S2C_20 errorNum=10033（该藏品已经激活）',
  !!f20dup && Number(f20dup.d.errorNum) === 10033,
  f20dup ? 'errorNum=' + f20dup.d.errorNum + ' code=' + f20dup.code : 'none');

const pass = checks.filter(([, v]) => v).length;
for (const [n, v, extra] of checks) console.log((v ? '  ok ' : 'FAIL ') + n + (extra && !v ? ' :: ' + extra : ''));
console.log('e2e ' + pass + '/' + checks.length);
const ok = pass === checks.length;
console.log(ok ? 'B19K_CANGPIN_GREEN' : 'B19K_CANGPIN_FAIL pass=' + pass + ' fail=' + (checks.length - pass));
try { ws.close(); } catch (e) {}
process.exit(ok ? 0 : 1);
