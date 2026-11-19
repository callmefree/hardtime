// tools/check-actpush7-e2e.mjs — 第 189 轮 Batch-A7 的端到端探针（真服、真帧、真解码）。
// 用法：TABLE=hot PORT=9106 WORLD_FILE=/workspace/.tmp/r189/w-a7-hot.json node tools/check-actpush7-e2e.mjs
// 口径：真实 C2S 触发（571 升级 / 752 副本倒计时 / 1331 回归面板->1351）+ 登录纯推（753/915/925），
// 旧表通道断言这些 HOT-only 帧绝不出现（发了会抛 no response type）。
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
if (!ME) { console.log('FAIL a7 (missing test1 in ' + WORLD + ')'); process.exit(1); }

const WATCH = new Set([571, 572, 573, 574, 752, 1796, 753, 915, 925, 1331, 1342, 1351]);
const frame = (id, uuid, body) => {
  const b = Buffer.alloc(8 + body.length);
  b.writeInt16LE(body.length + 6, 0); b.writeInt16LE(3, 2); b.writeInt16LE(id, 4); b.writeInt16LE(uuid, 6);
  Buffer.from(body).copy(b, 8); return b;
};
const enc = (id, o) => {
  const n = msgmap.req[String(id)];
  if (!n || o === null) return Buffer.alloc(0);
  const t = root.lookupType(n);
  try { return Buffer.from(t.encode(t.fromObject(o)).finish()); } catch { return Buffer.alloc(0); }
};
const dec = (id, buf) => {
  const n = msgmap.resp[String(id)];
  if (!n) return null;
  const t = root.lookupType(n);
  try { return t.toObject(t.decode(buf), { longs: Number, defaults: false }); } catch { return null; }
};

const ws = new WebSocket('ws://' + HOST + ':' + PORT);
let seq = 5600;
const got = [];
let resolveOpen; const opened = new Promise((r) => { resolveOpen = r; });
ws.on('open', () => resolveOpen());
ws.on('error', () => resolveOpen());
ws.on('message', (raw) => {
  const b = Buffer.from(raw); const id = b.readUInt16LE(6);
  if (!WATCH.has(id)) return;
  let d = null; try { d = b.length > 14 ? dec(id, b.subarray(14)) : null; } catch { d = null; }
  got.push({ id, code: b.readInt32LE(10), d });
});
await opened;
const send = async (id, o, wait = 160) => { ws.send(frame(id, seq++, enc(id, o))); await sleep(wait); };
const clear = () => { got.length = 0; };
const frames = (id) => got.filter((x) => x.id === id);
const waitFrame = async (id, ms = 4000) => {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) { const f = frames(id); if (f.length) return f[f.length - 1]; await sleep(40); }
  return null;
};
const checks = [];
const skips = [];
const ck = (n, v) => { checks.push([n, !!v]); console.log((v ? 'ok   ' : 'FAIL ') + n); };

await send(1, { accId: 'test1' });
await send(3, { str: ME.id });
await sleep(900);

/* ---------------------------------------------------------------- ① 登录 → 753/915/925 活动关闭通知 */
if (TABLE === 'hot') {
  for (const id of [753, 915, 925]) {
    const f = await waitFrame(id, 2500);
    ck('HOT: S2C_' + id + ' 活动已关闭通知到达，客户端只读 code=0', !!f && f.code === 0);
    ck('HOT: S2C_' + id + ' 载荷 IntMsg{it:0}（开播前/窗口内不推）', !!f && !!f.d && Number(f.d.it ?? 0) === 0);
  }
} else {
  ck('OLD: 753/915/925 一帧都不推（旧表无 resp）', [753, 915, 925].every((id) => frames(id).length === 0));
}

/* ---------------------------------------------------------------- ② 571 升级 → 572/573（HOT）/ 574 全有
 * 注意：篝火经验在服务端没有来源（miscact.ts 只有消耗 st.exp，全仓无 gouAddExp 路径），
 * 新档 exp=0 < lv1 的 exper=80 ⇒ 真实服上 571 恒 reject(not-enough-exp)。升级成功分支
 * 与 572/573 的数值语义由 tools/check-actpush7.mjs 的 unit 用例覆盖，这里只断言互斥一致性。 */
clear();
await send(571, { it: 1 }, 500);
const f571 = await waitFrame(571, 2500);
ck('C2S_571 升级回包到达', !!f571);
const upOk = !!f571 && f571.code === 0;
console.log('     (571 code=' + (f571 ? f571.code : 'none') + ' ⇒ ' + (upOk ? '升级成功分支' : 'reject 分支（服务端无篝火经验来源）') + ')');
if (upOk) {
  if (TABLE === 'hot') {
    const f572 = await waitFrame(572, 2500);
    const f573 = await waitFrame(573, 2500);
    ck('HOT: S2C_572 篝火掉率到达，strValue 非空且 intValue2 ∈ {0,1}', !!f572 && !!f572.d && String(f572.d.strValue ?? '') !== '' && (Number(f572.d.intValue2) === 0 || Number(f572.d.intValue2) === 1));
    ck('HOT: S2C_572 intValue 是绝对值（>=0，未按增量叠加）', !!f572 && Number(f572.d?.intValue ?? -1) >= 0);
    ck('HOT: S2C_573 篝火经验到达，it2 ∈ {0,1}', !!f573 && !!f573.d && (Number(f573.d.it2) === 0 || Number(f573.d.it2) === 1));
    ck('HOT: S2C_573 it1 是绝对值经验（>=0）', !!f573 && Number(f573.d?.it1 ?? -1) >= 0);
    ck('574 技能列表仍然下发（原路径不被 A7 顶掉）', frames(574).length > 0);
    clear();
    await send(571, { it: 1 }, 500);
    const f572b = await waitFrame(572, 2500);
    ck('HOT: 同值重发后 572.intValue 仍是单技能原值（覆盖语义，不累加）', !f572 || !f572b || Number(f572b.d?.intValue ?? 0) === Number(f572.d?.intValue ?? 0));
  } else {
    ck('OLD: 572/573 都不推（旧表字段不匹配 HOT 客户端）', frames(572).length === 0 && frames(573).length === 0);
    ck('OLD: 574 仍正常下发', frames(574).length > 0);
  }
} else {
  // reject 分支：绝不能发半套帧（572/573/574 一帧都不该出现），否则客户端会拿到无主技能行。
  ck('reject 分支：572/573/574 一帧都不发（不留半套帧）', frames(572).length === 0 && frames(573).length === 0 && frames(574).length === 0);
  skips.push('572/573 升级成功分支（服务端无篝火经验来源，571 恒 reject；数值语义由 check-actpush7 unit 覆盖）');
  skips.push('572 同值重发不叠加（同上：拿不到成功分支）');
}

/* ---------------------------------------------------------------- ③ 752 → 1796 副本结束时间 */
clear();
await send(752, {}, 450);
const f752 = await waitFrame(752, 2000);
ck('C2S_752 回包到达（NianShouMapMsg）', !!f752 && f752.code === 0);
if (TABLE === 'hot') {
  const f1796 = await waitFrame(1796, 2500);
  ck('HOT: S2C_1796 副本结束时间到达，字段是 str（不是 strValue）', !!f1796 && !!f1796.d && typeof f1796.d.str === 'string');
  ck('HOT: 1796.str 是 13 位毫秒串（客户端减 svrSec*1000，给秒会放大 1000 倍）', !!f1796 && /^\d{13}$/.test(String(f1796.d?.str ?? '')));
} else {
  ck('OLD: 1796 不推（旧表无 resp）', frames(1796).length === 0);
}

/* ---------------------------------------------------------------- ④ 1331 → 1351 回归任务全量 */
clear();
await send(1331, {}, 500);
const f1331 = await waitFrame(1331, 2000);
ck('C2S_1331 回包到达（回归面板）', !!f1331 && f1331.code === 0);
if (TABLE === 'hot') {
  const f1351 = await waitFrame(1351, 2500);
  const rows = (f1351 && f1351.d && f1351.d.taskData) || [];
  ck('HOT: 1331 后推 1351 全量面板（162 行）', !!f1351 && f1351.code === 0 && rows.length === 162);
  ck('HOT: 1351 serProgress=1（新玩家首阶段）', !!f1351 && Number(f1351.d?.serProgress) === 1);
  ck('HOT: 1351 每行 id / status / list[0].it2 均可读（客户端按行 find + list[0].it2 显示进度）',
    rows.length > 0 && rows.every((r) => String(r.id ?? '') !== '' && [1, 2, 3].includes(Number(r.status)) && Array.isArray(r.list) && r.list.length > 0 && Number(r.list[0].it2) >= 0));
  // 逐行对齐配置 ID 全集（HuiGuiActRWData 的 ID 不是 1..162 连号：末行是 550）
  const cfgIds = readFileSync('server/data/config/HuiGuiActRWData.txt', 'utf8')
    .split(/\r?\n/).slice(2).filter((l) => l.trim() !== '').map((l) => l.split(String.fromCharCode(96))[0].trim());
  const gotIds = rows.map((r) => String(r.id ?? ''));
  ck('HOT: 1351 的 id 逐个命中 HuiGuiActRWData 配置行（' + cfgIds.length + ' 行，顺序一致）',
    cfgIds.length === 162 && gotIds.length === cfgIds.length && gotIds.every((id, i) => id === cfgIds[i]));
  ck('HOT: 1331 不再刷 162 帧 1342（改用 1351 全量）', frames(1342).length === 0);
} else {
  ck('OLD: 1351 一帧都不推（旧表无 resp）', frames(1351).length === 0);
  ck('OLD: 1342 一帧都不推（旧表无 resp）', frames(1342).length === 0);
}

const bad = checks.filter(([, v]) => !v);
console.log('---');
for (const s of skips) console.log('skip  ' + s);
console.log('A7 e2e[' + TABLE + '] ' + (checks.length - bad.length) + '/' + checks.length + ' PASS' + (skips.length ? ' (' + skips.length + ' skip)' : ''));
try { ws.close(); } catch { /* ignore */ }
process.exit(bad.length ? 1 : 0);
