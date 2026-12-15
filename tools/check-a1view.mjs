// tools/check-a1view.mjs - 第 189 轮 Batch-A1：世界视野 / 角色状态 11 号
// 用法：
//   node --experimental-strip-types tools/check-a1view.mjs --unit
//   TABLE=hot PORT=9106 WORLD_FILE=/workspace/.tmp/r189/world.json node tools/check-a1view.mjs
//   TABLE=old PORT=9107 WORLD_FILE=/workspace/.tmp/r189/world-old.json node tools/check-a1view.mjs
// 覆盖的号（详见 server/src/modules/shared/combat/worldview.ts 与 /workspace/.tmp/r189/impl-a1-wiring.md）：
//   14 MoveReq(路径起点) 16 AroundPlayer(互见) 19 PositionResp(终点校正) 21 IdsMsg(离场)
//   24 ParamChangeResp(属性变化) 28 IdMsg(开服时间/毫秒) 31 AroundTrap(无数据源，未接)
//   32 ItemsResp(任务奖励面板) 33 Int2Msg(入包提示) 34 PlayerStyle(外观扇出) 37 MapChangeRes(顶号)
import WebSocket from 'ws';
import protobuf from 'protobufjs';
import { readFileSync } from 'node:fs';

const BT = String.fromCharCode(96);
const UNIT = process.argv.includes('--unit');
const DEBUG = process.argv.includes('--debug');
const TABLE = process.env.TABLE === 'hot' ? 'hot' : 'old';
const DIR = TABLE === 'hot' ? 'proto/hot/' : 'proto/';
const PORT = Number(process.env.PORT ?? 9100);
const HOST = process.env.HOST ?? '127.0.0.1';
const WORLD = process.env.WORLD_FILE ?? 'server/data/world.json';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

if (UNIT) {
  const W = await import('../server/src/modules/shared/combat/worldview.ts');
  const checks = [];
  const ck = (n, c) => checks.push([n, !!c]);

  const now = Date.UTC(2026, 1, 10, 3, 0, 0);
  const m28 = W.wvIdMsg(now);
  ck('28 IdMsg 的 str 是毫秒绝对时间（13 位）', String(m28.str ?? '').length === 13 && Math.abs(Number(m28.str) - now) < 1000);

  const pr = W.wvPositionResp('p1', 104, 62, 0);
  ck('19 PositionResp 带 id/x/y', pr.id === 'p1' && pr.x === 104 && pr.y === 62);
  const mv = W.wvMoveReq('p1', 'f1001', [{ x: 10, y: 20 }], { x: 10, y: 20 });
  ck('14 MoveReq 带 id/mapId/points', mv.id === 'p1' && String(mv.mapId ?? '') === 'f1001' && (mv.points ?? []).length === 1);
  const ap = W.wvAroundPlayer([W.wvViewPlayer({ id: 'p2', name: '二号', lv: 50, race: 1, vocation: 1, sex: 0, items: [] }, { x: 1, y: 2 })]);
  ck('16 AroundPlayer.players>=1（空 repeated 客户端必崩）', (ap.players ?? []).length === 1);
  ck('16 单个 view 带 playerMsg.id', String((ap.players ?? [])[0]?.playerMsg?.id ?? '') === 'p2');
  const ids = W.wvIdsMsg(['p1', 'p2']);
  ck('21 IdsMsg.strs 非空', (ids.strs ?? []).length === 2);
  const pc = W.wvParamChangeResp('p1', [{ key: 10005, value: '7' }]);
  ck('24 ParamChangeResp 带 id/attrs', pc.id === 'p1' && (pc.attrs ?? []).length === 1);
  const ir = W.wvItemsResp([{ tempId: 'I0050001', count: 10 }]);
  ck('32 ItemsResp.items>=1 且带 tempId/count', (ir.items ?? []).length === 1 && (ir.items)[0].tempId === 'I0050001');
  const i2 = W.wvInt2Msg(0, 3);
  ck('33 Int2Msg.it2=数量（客户端只读 it2）', Number(i2.it2) === 3);
  const st = W.wvPlayerStyle({ id: 'p1', vocation: 1, sex: 0, items: [] });
  ck('34 PlayerStyle 带 id', String(st.id ?? '') === 'p1');
  const mc = W.wvMapChangeRes();
  ck('37 MapChangeRes 是空体（只触发客户端重载地图）', Object.keys(mc).length === 0);
  ck('31 AroundTrap 构造器仍在（TrapData 无 mapId/skillid，本轮不接线）', typeof W.wvAroundTrap === 'function');

  const pass = checks.filter(([, v]) => v).length;
  for (const [n, v] of checks) console.log((v ? '  ok ' : 'FAIL ') + n);
  console.log('unit ' + pass + '/' + checks.length);
  console.log(pass === checks.length ? 'PASS a1-unit' : 'FAIL a1-unit');
  process.exit(pass === checks.length ? 0 : 1);
}

// ---- 端到端 ----
const root = protobuf.loadSync(DIR + 'gamepb.proto');
const msgmap = JSON.parse(readFileSync(DIR + 'msgmap.json', 'utf8'));
const world = JSON.parse(readFileSync(WORLD, 'utf8'));
const p1 = world.players.find((p) => p.accountId === 'test1');
const p2 = world.players.find((p) => p.accountId === 'test2');
if (!p1 || !p2) { console.log('FAIL a1view (missing test1/test2 in ' + WORLD + ')'); process.exit(1); }

const WATCH = new Set([1, 3, 10, 15, 16, 20, 21, 24, 28, 32, 33, 34, 37, 14, 19, 27, 421, 422, 423, 229]);
const frame = (id, uuid, body) => {
  const b = Buffer.alloc(8 + body.length);
  b.writeInt16LE(body.length + 6, 0); b.writeInt16LE(3, 2); b.writeInt16LE(id, 4); b.writeInt16LE(uuid, 6);
  Buffer.from(body).copy(b, 8); return b;
};
const enc = (id, o) => { const n = msgmap.req[String(id)]; if (!n || o === null) return Buffer.alloc(0); const t = root.lookupType(n); return Buffer.from(t.encode(t.fromObject(o)).finish()); };
const dec = (id, buf) => { const n = msgmap.resp[String(id)]; if (!n) return null; const t = root.lookupType(n); return t.toObject(t.decode(buf), { longs: Number, defaults: false }); };

function client(tag) {
  const ws = new WebSocket('ws://' + HOST + ':' + PORT);
  let seq = 900;
  let netError = false;
  const got = [];
  let resolveOpen; const opened = new Promise((r) => { resolveOpen = r; });
  ws.on('open', () => resolveOpen());
  ws.on('error', () => { netError = true; resolveOpen(); });
  ws.on('message', (raw) => {
    const b = Buffer.from(raw); const id = b.readUInt16LE(6); const len = b.readInt32LE(0);
    if (!WATCH.has(id)) return;
    let d = null; try { d = len > 0 ? dec(id, b.subarray(14)) : null; } catch (e) { d = null; }
    got.push({ id, uuid: b.readUInt16LE(8), code: b.readInt32LE(10), d, at: Date.now() });
    if (DEBUG) console.log('   [' + tag + '] <- S2C_' + id + ' code=' + b.readInt32LE(10) + ' ' + JSON.stringify(d).slice(0, 300));
  });
  const send = async (id, o) => { ws.send(frame(id, seq++, enc(id, o))); await sleep(320); };
  const waitLast = async (id, ms = 3000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { const f = got.filter((x) => x.id === id); if (f.length) return f[f.length - 1]; await sleep(40); } return null; };
  const waitCount = async (id, n, ms = 3000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (got.filter((x) => x.id === id).length >= n) return true; await sleep(40); } return false; };
  const clear = () => { got.length = 0; };
  return { ws, send, clear, got, opened, waitLast, waitCount, netError: () => netError, tag };
}

const checks = [];
const ck = (n, v) => checks.push([n, !!v]);
const dump = (f) => JSON.stringify(f?.d ?? null).slice(0, 400);

// 选一个可提交的「纯对话 + 给背包物品」任务（跑过一次后自动换下一个，保证可重复执行）
function pickTask(doneIds) {
  const lines = readFileSync('server/data/config/TaskData.txt', 'utf8').split(String.fromCharCode(10));
  const hdr = lines[0].split(BT);
  const iId = hdr.indexOf('id'), iFr = hdr.indexOf('finishResult'), iFrp = hdr.indexOf('finishResultPars'), iCond = hdr.indexOf('finishCondition');
  const done = new Set(doneIds);
  for (let i = 2; i < lines.length; i++) {
    const c = lines[i].split(BT); const id = c[iId];
    if (!id || c[iCond] || done.has(id)) continue;
    if (!/addItem/.test(c[iFr] ?? '')) continue;
    // 奖励串用 ';' 分段、段内 'id,count'；职业组用 '&' 拼接（F01000022&F01000008&...），跳过这种
    const segs = String(c[iFrp] ?? '').split(';');
    for (const seg of segs) {
      const parts = seg.split(',');
      if (!/^[A-Z]0[0-9A-Z]*$/.test(parts[0] ?? '')) continue;
      return { id, tempId: parts[0], count: Number(parts[1] ?? 0) };
    }
  }
  return null;
}

const a = client('test1');
await a.opened;
if (a.netError()) { console.log('FAIL a1view (ws connect error ' + HOST + ':' + PORT + ')'); process.exit(1); }
const aId = p1.id, aAcc = 'test1';
await a.send(1, { accId: aAcc });
await a.send(3, { str: aId });
await sleep(500);

// 1) 28：登录即到，毫秒串
await a.waitCount(3, 1, 3000);
const f28 = await a.waitLast(28, 3000);
if (TABLE === 'hot') {
  ck('HOT 28 登录后立刻下发', !!f28);
  const v = String(f28?.d?.str ?? f28?.d?.strValue ?? '');
  ck('HOT 28 载荷是 13 位毫秒串（' + v + '）', v.length === 13 && Math.abs(Number(v) - Date.now()) < 600000);
} else {
  ck('OLD 28 登录后立刻下发', !!f28);
}
a.clear();

// 2) 16：第二连接登录后双向互见
const b = client('test2');
await b.opened;
if (b.netError()) { console.log('FAIL a1view (ws connect error on test2)'); process.exit(1); }
await b.send(1, { accId: 'test2' });
await b.send(3, { str: p2.id });
await b.waitLast(3, 3000);
await b.waitLast(28, 3000);
const aSawB = await a.waitCount(16, 1, 3000);
const bSawA = await b.waitCount(16, 1, 3000);
const f16a = a.got.filter((x) => x.id === 16).pop();
ck('16 test1 收到 test2 的 AroundPlayer', aSawB && dump(f16a).includes(p2.id));
ck('16 test2 收到 test1 的 AroundPlayer', bSawA && dump(b.got.filter((x) => x.id === 16).pop()).includes(aId));
a.clear(); b.clear();

// 3) 14 先于 19：a 移动，b 收到成对帧
await a.send(13, { mapId: String(p1.mapId ?? 'f1001'), points: [{ x: 104, y: 62 }, { x: 106, y: 64 }] });
await b.waitCount(19, 1, 3000);
const b14 = b.got.filter((x) => x.id === 14);
const b19 = b.got.filter((x) => x.id === 19);
ck('14 test2 收到 test1 的 MoveReq', b14.length >= 1 && dump(b14[0]).includes(aId));
ck('19 test2 收到 test1 的 PositionResp', b19.length >= 1 && dump(b19[0]).includes(aId));
ck('14 在 19 之前送达（客户端先落地起点再校正终点）', b14.length >= 1 && b19.length >= 1 && b14[0].at <= b19[0].at);
ck('14 带 points（客户端只读 points[0]）', (b14[0]?.d?.points ?? []).length >= 1);
b.clear();

// 4) 24：a 换装触发属性变化，b 收到 ParamChangeResp
const items = p1.items ?? [];
const equip = items.find((i) => /^F0/.test(String(i.tempId)) && (i.bag === 3 || i.bag === 2)) || items.find((i) => /^F0/.test(String(i.tempId)));
if (equip) {
  await a.send(52, { uuid: equip.uuid, currIndexX: equip.bag ?? 4, currIndexY: equip.slot ?? 0, tarIndexX: -1, tarIndexY: -1 });
  const ok24 = await b.waitCount(24, 1, 3000);
  const f24 = b.got.filter((x) => x.id === 24).pop();
  ck('24 test2 收到 test1 的属性变化（换装后扇出）', ok24 && String(f24?.d?.id ?? '') === aId && (f24?.d?.attrs ?? []).length >= 1);
} else {
  ck('24 夹具里找不到可换的装备（跳过）', false);
}
b.clear();

// 5) 34：a 换外观失败也走 pushWaiGuan → 34 扇出
await a.send(523, { intValue: 1, strValue: '__A1_NOPE__' });
const ok34 = await b.waitCount(34, 1, 3000);
const f34 = b.got.filter((x) => x.id === 34).pop();
ck('34 test2 收到 test1 的 PlayerStyle 外观', ok34 && String(f34?.d?.id ?? '') === aId);
b.clear();

// 6) batch44 官服对齐：任务 422 交任务不再发 S2C_32（客户端收 S2C_422 后本地按 TaskData 生成完整面板），
//    改验 S2C_422 + S2C_10 入包 + 不发 S2C_32。
a.clear();
await a.send(229, { key: 'ZL_2_IE03000001', value: 1, verNum: 0 });
const task = pickTask(p1.doneTasks ?? []);
if (task) {
  await a.send(421, { str: task.id });
  await a.waitCount(423, 1, 2000);
  await a.send(422, { str: task.id });
  const ok422 = await a.waitCount(422, 1, 3000);
  const bad32 = a.got.filter((x) => x.id === 32);
  const got10 = a.got.filter((x) => x.id === 10).flatMap((x) => x.d?.addList ?? []);
  ck('422 交任务后下发 S2C_422 且不再发 S2C_32（任务 ' + task.id + '）', ok422 && bad32.length === 0, 'n32=' + bad32.length);
  ck('10 交任务后 S2C_10 入包含本任务奖励物品 ' + task.tempId, got10.some((x) => String(x.tempId ?? '') === task.tempId));
} else {
  ck('422 找不到可交的对话任务（跳过）', false);
}
// r381 Batch 19Y：S2C_33 的语义是「获得经验 X」（客户端文案 SCRIPTFANYI000036 = 经验X），
//   官服两份抓包 it2 恒等于该图怪 MonsterData.exp。它不再随入包下发（19U §A.5 的错口径已修），
//   所以这里改为断言「入包路径不再发 33」（负向），正向的 33 由击杀经验路径覆盖（见 combat_scene）。
const bad33 = a.got.filter((x) => x.id === 33);
ck('33 不再随入包下发（官服 33 = 获得经验，不是获得道具）', bad33.length === 0, 'n=' + bad33.length);

// 8) 21：b 断线，a 收到离场
a.clear();
b.ws.close();
const ok21 = await a.waitCount(21, 1, 4000);
const f21 = a.got.filter((x) => x.id === 21).pop();
ck('21 test2 断线后 test1 收到 IdsMsg 离场', ok21 && dump(f21).includes(p2.id));

// 9) 37：同角色二次登录 → 新连接收到 MapChangeRes（顶号重载）
const c = client('test1-again');
await c.opened;
if (!c.netError()) {
  await c.send(1, { accId: aAcc });
  await c.send(3, { str: aId });
  const ok37 = await c.waitCount(37, 1, 3000);
  ck('37 同角色二次登录时下发 MapChangeRes', ok37);
  c.ws.close();
} else {
  ck('37 第三条连接连不上', false);
}

a.ws.close();
await sleep(200);
const pass = checks.filter(([, v]) => v).length;
for (const [n, v] of checks) console.log((v ? '  ok ' : 'FAIL ') + n);
console.log('checks ' + pass + '/' + checks.length);
console.log(pass === checks.length ? 'PASS a1view (' + TABLE + ')' : 'FAIL a1view (' + TABLE + ')');
process.exit(pass === checks.length ? 0 : 1);
