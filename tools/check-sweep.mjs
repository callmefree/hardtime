import { readServerSource } from './lib/server-src.mjs';
import { functionBody, guarded, handlerBody } from './lib/probe-anchor.mjs';
// tools/check-sweep.mjs — 第228轮 C2S_314 副本扫荡真实化探针（单元 + 隔离 e2e）。
// 单元：node tools/check-sweep.mjs --unit
// e2e ：SWEEP_E2E=1 PORT=9119 PROTO_DIR=hot WORLD_FILE=<副本> node tools/check-sweep.mjs
// 诚实边界：client-hot/FubenSweepDlg 无打开点，本号只能由协议层触发 ⇒ 本探针证明的是「协议行为真实」，不是「界面可用」。
import { readFileSync } from 'node:fs';
import WebSocket from 'ws';
import protobuf from 'protobufjs';

const UNIT = process.argv.includes('--unit');
const TABLE = process.env.PROTO_DIR === 'hot' ? 'hot' : (process.env.TABLE === 'hot' ? 'hot' : 'old');
const DIR = TABLE === 'hot' ? 'proto/hot/' : 'proto/';
const PORT = Number(process.env.PORT ?? 9100);
const HOST = process.env.HOST ?? '127.0.0.1';
const WORLD = process.env.WORLD_FILE ?? 'server/data/world.json';
const MAP = 'f1001';
const NO_REWARD = 'fmt1001';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let pass = 0, fail = 0;
const t = (name, cond, extra) => { if (cond) pass++; else { fail++; console.log('FAIL ' + name + (extra ? ' :: ' + extra : '')); } };

const ff = await import('../server/src/modules/fuben_room/fubenflow.ts');
const fbf = await import('../server/src/modules/shared/fuben/fbfree.ts');

/* ---------------------------------------------------------------- 单元段 */
const row = ff.ffSweepReward(MAP);
t('U1 f1001 奖励表深等真表', JSON.stringify(row) === JSON.stringify({ exp: 60, money: 300, rewards: [['E02010001', 1], ['E02010002', 1], ['E02010003', 1]] }), JSON.stringify(row));
t('U2 fmt1001 有 FubenConfig 行（门禁能过）却没奖励表 ⇒ 必须 null', fbf.fbCfgFree(NO_REWARD) !== null && ff.ffSweepReward(NO_REWARD) === null, 'cfg=' + String(fbf.fbCfgFree(NO_REWARD)));
t('U3 fmt1001 返回 null', ff.ffSweepReward(NO_REWARD) === null, String(ff.ffSweepReward(NO_REWARD)));
t('U3b f9999 / 空串 返回 null', ff.ffSweepReward('f9999') === null && ff.ffSweepReward('') === null);
t('U4 不含旧兜底物品 I0050001', !(row && row.rewards.some((x) => x[0] === 'I0050001')));
t('U4b 奖励项全部非空且数量>0', !!row && row.rewards.every((x) => typeof x[0] === 'string' && x[0].length > 0 && x[1] > 0));
const bare = { fbFree: {} };
const g0 = fbf.fbFreeGate(bare, MAP);
t('U5 未授予时门禁 no-count', g0.ok === false && g0.reason === 'no-count', JSON.stringify(g0));
t('U6 无玩家 no-player', fbf.fbFreeGate(null, MAP).reason === 'no-player');
t('U6b 未知图 unknown-map', fbf.fbFreeGate(bare, 'f9999').reason === 'unknown-map');
const left0 = fbf.fbFreeLeft(bare, MAP);
fbf.fbFreeGate(bare, MAP); fbf.fbFreeGate(bare, MAP);
t('U7 门禁只读：连调两次剩余次数不变', fbf.fbFreeLeft(bare, MAP) === left0, String(left0) + '->' + String(fbf.fbFreeLeft(bare, MAP)));
const grant = fbf.fbFreeGrant(bare, MAP, 2);
const g1 = fbf.fbFreeGate(bare, MAP);
t('U8 授予 2 次后门禁通过 left=2', grant.ok === true && g1.ok === true && g1.left === 2, JSON.stringify(g1));

// 源码守卫：314 必须走真结算，不得退回「只 ack」或走 fubenRewards 兜底。
// r340（§21.14.3 第 5 行）：切片统一走 tools/lib/probe-anchor.mjs 的「锚点必中」。
// 旧写法 at/end 任一为 -1 ⇒ body='' ⇒ 下面 7 条负向断言（不 fubenRewards / 不 addItemToBag …）恒真。
// 现在：锚点没命中 / 终点没命中 / 切片过短 ⇒ 每条依赖该体的断言都判 fail（extra=anchor missing）。
// 行为化的 314 断言见 test/behavior/sweep314.test.mjs（驱动 resolveHandler(314) 真跑）。
const SRC = readServerSource();
const a314 = handlerBody(SRC, '  314: (d, ctx, uuid) => {', { minLines: 10 });
const body = a314.body;
const codeOnly = body.split('\n').filter((l) => !l.trim().startsWith('//')).join('\n');
const tb = guarded(t);
t('源码 314 锚点必中（切片非空）', a314.ok, a314.reason || '');
tb(a314, '源码 314 走 fbFreeGate + ffSweepReward', codeOnly.includes('fbFreeGate(') && codeOnly.includes('ffSweepReward('));
tb(a314, '源码 314 真扣次数（fbFreeConsume）', codeOnly.includes('fbFreeConsume('));
tb(a314, '源码 314 不走 fubenRewards 兜底', !codeOnly.includes('fubenRewards('));
// 第 228 轮复核 P1：奖励表里可能是 SC 前缀藏品（f1013 的 SC0000044/SC0000045），
// addItemToBag 对 SC 返回 false 会 continue 静默丢弃，而 fbFreeConsume 已扣次数 ⇒ 必须走 addCangPinItem。
tb(a314, '源码 314 真发奖（addCangPinItem，兼容 SC/I/E/F）', codeOnly.includes('addCangPinItem('));
tb(a314, '源码 314 不直接用 addItemToBag 发奖（SC 藏品会被静默丢弃）', !codeOnly.includes('addItemToBag('));
tb(a314, '源码 314 发奖失败会记 DROP-SKIP 日志', codeOnly.includes('SWEEP DROP-SKIP'));
tb(a314, '源码 314 落盘（world.save）', codeOnly.includes('world.save()'));
tb(a314, '源码 314 推 315 与 202', codeOnly.includes('ctx.push(315') && codeOnly.includes('ctx.send(202'));
tb(a314, '源码 314 拒绝时只回 code（ackCode(...,-1,...)）', codeOnly.includes('ackCode(ctx, 314, -1, uuid)'));
// 同型脆点（r340 顺手收口）：旧写法 indexOf 失配时 slice(-1) 只剩 1 个字符 ⇒ 负向断言恒真。
const fbSrc = readFileSync('server/src/modules/shared/fuben/fbfree.ts', 'utf8');
const gateFn = functionBody(fbSrc, 'fbFreeGate', { minLength: 100 });
t('源码 fbFreeGate 锚点必中（取到真函数体）', gateFn.ok, gateFn.reason || '');
t('源码 fbFreeGate 只读（体内无 fbFreeConsume）', gateFn.ok && !gateFn.body.includes('fbFreeConsume'));
const fwSrc = readFileSync('server/src/modules/fuben_room/fubenflow.ts', 'utf8');
const fwFn = functionBody(fwSrc, 'ffSweepReward', { minLength: 100 });
t('源码 ffSweepReward 锚点必中（取到真函数体）', fwFn.ok, fwFn.reason || '');
t('源码 ffSweepReward 缺键返回 null 且不兜底', fwFn.ok && fwFn.body.includes('return null;') && !fwFn.body.slice(0, 900).includes('I0050001'));

if (UNIT) { console.log((fail === 0 ? 'SWEEP_UNIT OK' : 'SWEEP_UNIT FAIL') + ' pass=' + pass + ' fail=' + fail); process.exit(fail === 0 ? 0 : 1); }
if (process.env.SWEEP_E2E !== '1') { console.log('SWEEP_UNIT OK pass=' + pass + ' fail=' + fail + ' (e2e SKIP)'); process.exit(fail === 0 ? 0 : 1); }

/* ---------------------------------------------------------------- e2e 段 */
const root = protobuf.loadSync(DIR + 'gamepb.proto');
const msgmap = JSON.parse(readFileSync(DIR + 'msgmap.json', 'utf8'));
const diskWorld = () => JSON.parse(readFileSync(WORLD, 'utf8'));
// P0-1 存盘改造（r299）：world.save() 已从「同步全量写盘」降为 markDirty + 1s debounce 异步原子写
// ⇒ 「收到 ack 后立刻 readFileSync 断言落盘」必然读到旧内容。落盘断言一律改成有界轮询
// （40ms 步长 / 3000ms 上限），超时返回最后一次快照，让原断言照旧失败，绝不吞错。
const waitWorld = async (pred, timeoutMs = 3000) => {
  const t0 = Date.now();
  for (;;) {
    const w = diskWorld();
    if (pred(w)) return w;
    if (Date.now() - t0 > timeoutMs) return w;
    await sleep(40);
  }
};
const w0 = diskWorld();
const ME = w0.players.find((p) => p.accountId === 'test1');
if (!ME) { console.log('FAIL sweep (missing test1 in ' + WORLD + ')'); process.exit(1); }
const countOf = (w, tempId) => {
  let n = 0;
  for (const it of (w.players.find((p) => p.id === ME.id) || {}).items || []) if (String(it.tempId) === tempId) n += Math.max(0, Number(it.count) || 0);
  return n;
};
const moneyOf = (w) => Number((w.players.find((p) => p.id === ME.id) || {}).money ?? 0);
const money0 = moneyOf(w0);
const baseItems = {};
for (const tid of ['E02010001', 'E02010002', 'E02010003', 'I0050001']) baseItems[tid] = countOf(w0, tid);

const WATCH = new Set([4, 11, 202, 315, 314, 10]);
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
  let seq = 9400;
  let openResolve;
  const opened = new Promise((r) => { openResolve = r; });
  ws.on('open', () => openResolve());
  ws.on('error', () => openResolve());
  ws.on('message', (raw) => {
    const b = Buffer.from(raw); const id = b.readUInt16LE(6);
    if (!WATCH.has(id)) return;
    let d = null; try { d = b.length > 14 ? dec(id, b.subarray(14)) : null; } catch { d = null; }
    got.push({ id, code: b.readInt32LE(10), len: b.length, d });
  });
  const sendRaw = (id, o) => { const u = seq++; ws.send(frame(id, u, enc(id, o))); return u; };
  const send = async (id, o, wait = 250) => { sendRaw(id, o); await sleep(wait); };
  const clear = () => { got.length = 0; };
  const frames = (id) => got.filter((x) => x.id === id);
  // F13①：一切「发完立刻取帧」都必须有界轮询，禁止固定 sleep 后直接断言。
  const waitOne = async (id, ms = 4000) => {
    const t0 = Date.now();
    while (Date.now() - t0 < ms) { const f = frames(id); if (f.length) return f[f.length - 1]; await sleep(40); }
    return null;
  };
  return { ws, got, send, sendRaw, clear, frames, waitOne, opened, close: () => ws.close() };
}

const c = newClient();
await c.opened;
await c.send(1, { accId: 'test1' });
await c.send(3, { str: ME.id }, 900);
t('e1 登录回 S2C_4', c.frames(4).length > 0);

// e2 未授予次数：314 必须 code=-1 且不推 202（不扣不发）
c.clear();
const u2 = c.sendRaw(314, { str: MAP });
let f314 = await c.waitOne(314, 3000);
t('e2 未授予时 314 code=-1', !!f314 && f314.code === -1, JSON.stringify(f314 && { code: f314.code }));
t('e2 未授予时无 202', c.frames(202).length === 0);

// e3 无奖励表（有 FubenConfig 行、fuben.json 无键）：先授予仍然 code=-1 且不消耗次数
await c.send(9, { str: 'fbFree,' + MAP + ',2' }, 300);
c.clear();
c.sendRaw(314, { str: NO_REWARD });
const f3 = await c.waitOne(314, 4000);
t('e3 无奖励表 314 code=-1', !!f3 && f3.code === -1, JSON.stringify(f3 && { code: f3.code }));
t('e3 无奖励表不推 202', c.frames(202).length === 0);

// e4 首次真扫荡：code=0 + 202（msg 空、items 含 3 物品 + 货币行）+ 315 left=1
c.clear();
c.sendRaw(314, { str: MAP });
const f4 = await c.waitOne(314, 5000);
t('e4 授予后 314 code=0', !!f4 && f4.code === 0, JSON.stringify(f4 && { code: f4.code }));
const p202 = c.frames(202).slice(-1)[0];
t('e4 收到 202', !!p202);
const items = (p202 && p202.d && p202.d.items) || [];
// 空 repeated 在 protobufjs(dDefaults:false) 里会被省略 ⇒ 「没有消息行」既可能是 undefined 也可能是空数组。
t('e4 202 msg 为空（undefined 或 []）', !!p202 && ((p202.d || {}).msg === undefined || ((p202.d || {}).msg || []).length === 0), 'msg=' + JSON.stringify(p202 && (p202.d || {}).msg));
t('e4 202 items>=4（3 物品 + 货币行）', items.length >= 4, 'n=' + items.length);
const moneyRow = items.find((x) => String(x.tempId) === '10001');
t('e4 货币行 10001 x300', !!moneyRow && Number(moneyRow.count) === 300, JSON.stringify(moneyRow && { t: moneyRow.tempId, c: moneyRow.count }));
const dropIds = items.filter((x) => String(x.tempId) !== '10001').map((x) => String(x.tempId)).sort();
t('e4 掉落都是真表物品', JSON.stringify(dropIds) === JSON.stringify(['E02010001', 'E02010002', 'E02010003']), JSON.stringify(dropIds));
const p315 = c.frames(315).slice(-1)[0];
t('e4 推 315 剩余次数=1', !!p315 && String((p315.d || {}).key) === MAP && Number((p315.d || {}).value) === 1, JSON.stringify(p315 && p315.d));

// e5 第二次扫荡：次数用尽后 left=0
c.clear();
c.sendRaw(314, { str: MAP });
const f5 = await c.waitOne(314, 5000);
t('e5 第二次 314 code=0', !!f5 && f5.code === 0, JSON.stringify(f5 && { code: f5.code }));
const p315b = c.frames(315).slice(-1)[0];
t('e5 315 left=0', !!p315b && Number((p315b.d || {}).value) === 0, JSON.stringify(p315b && p315b.d));

// e6 第三次：次数不足 ⇒ code=-1，无 202
c.clear();
c.sendRaw(314, { str: MAP });
const f6 = await c.waitOne(314, 5000);
t('e6 次数用尽 314 code=-1', !!f6 && f6.code === -1, JSON.stringify(f6 && { code: f6.code }));
t('e6 次数用尽不推 202', c.frames(202).length === 0);

// e7 非法 mapId
c.clear();
c.sendRaw(314, { str: '' });
const f7 = await c.waitOne(314, 3000);
t('e7 空 mapId code=-1', !!f7 && f7.code === -1, JSON.stringify(f7 && { code: f7.code }));

// e8 落盘断言：等 debounce flush 把两趟扫荡的结果写下去（不是「立即落盘」）。
// 谓词用原断言的全部期望：钱袋 +600、三件掉落各 +2、次数账本已用 2。
const w1 = await waitWorld((w) => moneyOf(w) === money0 + 600
  && ['E02010001', 'E02010002', 'E02010003'].every((tid) => countOf(w, tid) === baseItems[tid] + 2)
  && Number((((w.players.find((p) => p.id === ME.id) || {}).fbFree || {}).used || {})[MAP] ?? 0) === 2);
t('e8 钱袋真加 600（两趟 x300）', moneyOf(w1) === money0 + 600, money0 + '->' + moneyOf(w1));
t('e8 三件掉落各 +2', ['E02010001', 'E02010002', 'E02010003'].every((tid) => countOf(w1, tid) === baseItems[tid] + 2), JSON.stringify({ a: countOf(w1, 'E02010001'), b: countOf(w1, 'E02010002'), c: countOf(w1, 'E02010003') }));
t('e8 没有旧兜底物品 I0050001 入包', countOf(w1, 'I0050001') === baseItems['I0050001'], String(baseItems['I0050001']) + '->' + String(countOf(w1, 'I0050001')));
t('e8 次数账本落盘：当日已用 2', Number((((w1.players.find((p) => p.id === ME.id) || {}).fbFree || {}).used || {})[MAP] ?? 0) === 2, JSON.stringify(((w1.players.find((p) => p.id === ME.id) || {}).fbFree || {}).used));

c.close();
console.log((fail === 0 ? 'SWEEP OK' : 'SWEEP FAIL') + ' pass=' + pass + ' fail=' + fail);
process.exit(fail === 0 ? 0 : 1);