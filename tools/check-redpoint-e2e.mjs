// tools/check-redpoint-e2e.mjs — 第 200 轮 531 活动红点聚合（18 格全量快照）端到端探针。
// 用法：TABLE=hot PORT=9106 WORLD_FILE=/workspace/.tmp/r200/w-rp-hot.json node tools/check-redpoint-e2e.mjs
// 两表都有 resp=RedPoint，所以 HOT/OLD 都要发；HOT 额外用 426/931 交叉核对 ZHANLING/CAREER 两格。
import WebSocket from 'ws';
import protobuf from 'protobufjs';
import { readFileSync } from 'node:fs';

const TABLE = process.env.TABLE === 'hot' ? 'hot' : 'old';
const DIR = TABLE === 'hot' ? 'proto/hot/' : 'proto/';
const PORT = Number(process.env.PORT ?? 9100);
const HOST = process.env.HOST ?? '127.0.0.1';
const WORLD = process.env.WORLD_FILE ?? 'server/data/world.json';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const root = protobuf.loadSync(DIR + 'gamepb.proto');
const msgmap = JSON.parse(readFileSync(DIR + 'msgmap.json', 'utf8'));
const world = JSON.parse(readFileSync(WORLD, 'utf8'));
const ME = world.players.find((p) => p.accountId === 'test1');
if (!ME) { console.log('FAIL redpoint-e2e (missing test1 in ' + WORLD + ')'); process.exit(1); }

// 配置直读（交叉核对用）
const SEP = String.fromCharCode(96);
const readTable = (name) => {
  const t = readFileSync('server/data/config/' + name + '.txt', 'utf8').split(/\r?\n/).filter((l) => l.trim());
  const hdr = t[0].split(SEP);
  return { hdr, rows: t.slice(2).map((l) => l.split(SEP).map((x) => x.replace(/\r$/, ''))) };
};
const qdCfg = readTable('QianDaoDayRewardData');
const adCfg = readTable('advertData');
const qdDayIdx = qdCfg.hdr.indexOf('day');
const qdQiIdx = qdCfg.hdr.indexOf('qi');
const adAwardIdx = adCfg.hdr.indexOf('award');
const adTimesIdx = adCfg.hdr.indexOf('times');
const adLvMinIdx = adCfg.hdr.indexOf('roleLv');
const adIdIdx = adCfg.hdr.indexOf('id');

const WATCH = new Set([3, 4, 9, 10, 20, 426, 497, 531, 931]);
const frame = (id, uuid, body) => {
  const b = Buffer.alloc(8 + body.length);
  b.writeInt16LE(body.length + 6, 0); b.writeInt16LE(3, 2); b.writeInt16LE(id, 4); b.writeInt16LE(uuid, 6);
  Buffer.from(body).copy(b, 8); return b;
};
const enc = (id, o) => {
  const n = msgmap.req[String(id)];
  if (!n || o === null) return Buffer.alloc(0);
  const ty = root.lookupType(n);
  try { return Buffer.from(ty.encode(ty.fromObject(o)).finish()); } catch { return Buffer.alloc(0); }
};
const dec = (id, buf) => {
  const n = msgmap.resp[String(id)];
  if (!n) return null;
  const ty = root.lookupType(n);
  try { return ty.toObject(ty.decode(buf), { longs: Number, defaults: false }); } catch { return null; }
};

function newClient() {
  const ws = new WebSocket('ws://' + HOST + ':' + PORT);
  const got = [];
  let seq = 9500;
  let openResolve;
  const opened = new Promise((r) => { openResolve = r; });
  ws.on('open', () => openResolve());
  ws.on('error', () => openResolve());
  ws.on('message', (raw) => {
    const b = Buffer.from(raw); const id = b.readUInt16LE(6);
    if (!WATCH.has(id)) return;
    let d = null; try { d = b.length > 14 ? dec(id, b.subarray(14)) : null; } catch { d = null; }
    got.push({ id, code: b.readInt32LE(10), bytes: b.length, d });
  });
  const send = async (id, o, wait = 0) => { ws.send(frame(id, seq++, enc(id, o))); if (wait) await sleep(wait); };
  const clear = () => { got.length = 0; };
  const frames = (id) => got.filter((x) => x.id === id);
  const last = (id) => frames(id).slice(-1)[0] ?? null;
  const waitFor = async (id, ms = 3000) => {
    const t0 = Date.now();
    while (Date.now() - t0 < ms) { const f = frames(id); if (f.length) return f[f.length - 1]; await sleep(40); }
    return null;
  };
  return { ws, got, send, clear, frames, last, waitFor, opened, close: () => ws.close() };
}

const checks = [];
const ck = (n, c) => checks.push([n, !!c]);
const slotsOf = (f) => (f && f.d && f.d.list && f.d.list[0] && Array.isArray(f.d.list[0].list)) ? f.d.list[0].list.map((x) => Number(x.it ?? 0)) : null;

const A = newClient();
await A.opened;
await A.send(1, { accId: 'test1' }, 0);
await A.send(3, { str: ME.id }, 0);
const f4 = await A.waitFor(4, 5000);
ck('登录成功（S2C_4 到达）', !!f4);
const f531 = await A.waitFor(531, 4000);
const slots = slotsOf(f531);
ck('登录后收到 S2C_531', !!f531);
ck('531 只有一条 RedList 且 type==1', !!f531 && Array.isArray(f531.d.list) && f531.d.list.length === 1 && Number(f531.d.list[0].type) === 1);
ck('531 是完整的 18 格快照', !!slots && slots.length === 18);
ck('18 格取值只有 0/1', !!slots && slots.every((v) => v === 0 || v === 1));
ck('531 不带错误码', !!f531 && f531.code === 0);

// ---- QIANDAO（6）：按 QianDaoDayRewardData + 存档里的 loginDays/qdClaimed 交叉核对 ----
const days = Number(ME.loginDays ?? 0) || 0;
const claimed = Array.isArray(ME.qdClaimed) ? ME.qdClaimed : [];
const qdExpect = qdCfg.rows.some((c) => {
  const qi = qdQiIdx >= 0 ? String(c[qdQiIdx] ?? '').trim() : '';
  const okQi = qi === '' || Number(qi) === 1;
  return okQi && Number(String(c[qdDayIdx] ?? '').trim() || 0) <= days && !claimed.includes(String(c[0] ?? '').trim());
}) ? 1 : 0;
ck('QIANDAO 格（6）与配置+存档一致=' + qdExpect, !!slots && slots[6] === qdExpect);

// ---- AD（7）：按 advertData + 存档里的 adWelfare.used 交叉核对 ----
const used = (ME.adWelfare && ME.adWelfare.used) || {};
const lv = Number(ME.lv ?? 1) || 1;
const adOpen = adCfg.rows.filter((c) => {
  if (String(c[adAwardIdx] ?? '').trim() !== 'addItem') return false;
  const lvSpec = String(c[adLvMinIdx] ?? '').trim();
  const [lo, hi] = lvSpec.split(',').map((x) => Number(x));
  const lvOk = lv >= (Number.isFinite(lo) ? lo : 1) && (Number(hi) === -1 || !Number.isFinite(hi) || lv <= hi);
  const times = Number(String(c[adTimesIdx] ?? '').trim() || 0) || 0;
  const id = String(c[adIdIdx] ?? '').trim();
  return lvOk && times - (Number(used[id] ?? 0) || 0) > 0;
});
const adExpect = adOpen.length > 0 ? 1 : 0;
const adTarget = adOpen.length ? String(adOpen[0][adIdIdx] ?? '').trim() : '';
ck('AD 格（7）与 advertData+存档一致=' + adExpect, !!slots && slots[7] === adExpect);

// ---- HOT：用 426 面板交叉核对 ZHANLING（8），用 931 交叉核对 CAREER（11） ----
if (TABLE === 'hot') {
  await A.send(426, null, 0);
  const f426 = await A.waitFor(426, 3000);
  if (f426 && f426.d && Array.isArray(f426.d.list)) {
    const zlExpect = f426.d.list.some((r) => Number(r.it2 ?? 0) === 1)
      || (Number(f426.d.status ?? 0) === 1 && f426.d.list.some((r) => Number(r.it3 ?? 0) === 1)) ? 1 : 0;
    ck('ZHANLING 格（8）与 426 面板一致=' + zlExpect, !!slots && slots[8] === zlExpect);
  } else {
    ck('426 面板未到达（HOT 应可读）', false);
  }
  let cfAny = 0;
  for (const t of [1, 2, 3, 4]) {
    await A.send(931, { it: t }, 0);
    const f = await A.waitFor(931, 2000);
    if (f && f.d && Number(f.d.count ?? 0) > 0) cfAny = 1;
    await sleep(60);
  }
  if (cfAny === 1) ck('CAREER 格（11）有可领档时为 1', !!slots && slots[11] === 1);
  else ck('CAREER 格（11）无可领档时为 0（或恒 0）', !!slots && slots[11] === 0);
}

// ---- 刷新钩子：497 领广告奖后必须再推一帧 531（全量快照，不是增量） ----
// 选一个「按配置+存档还有剩余次数」的广告位；都被领完（run2 会继承 run1 的存档）就跳过钩子断言。
A.clear();
if (!adTarget) {
  console.log('SKIP 497 钩子：advertData 的 addItem 位按存档已全部领完（' + Object.keys(used).length + ' 个已用）');
} else {
  await A.send(497, { str: adTarget }, 0);
  const f497 = await A.waitFor(531, 3000);
  ck('497 领奖后补推 S2C_531（广告位 ' + adTarget + '）', !!f497);
  const slots2 = slotsOf(f497);
  ck('补推的 531 仍是 18 格', !!slots2 && slots2.length === 18);
  ck('补推的 531 type 仍为 1', !!f497 && Number(f497.d.list[0].type) === 1);
}

ck('全程无 S2C_20 错误帧', A.frames(20).length === 0);

A.close();
let pass = 0;
for (const [n, c] of checks) { if (c) pass++; else console.log('FAIL ' + n); }
console.log((pass === checks.length ? 'PASS' : 'FAIL') + ' redpoint ' + TABLE + ' ' + pass + '/' + checks.length);
process.exit(pass === checks.length ? 0 : 1);
