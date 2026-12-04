// tools/check-xunlianying.mjs — 第 146 轮 训练营 XunlianYing（C2S_581 / 582 + S2C_49 xunLianYingInfo）验证
// 用法：
//   node --experimental-strip-types tools/check-xunlianying.mjs --unit
//   TABLE=hot PORT=9106 WORLD_FILE=/workspace/.tmp/r146/world.json node tools/check-xunlianying.mjs
// 约定：状态机口径断言（先读 S2C_49 的当前等级/阶级，再断言 +1），因此可复跑；
// 需要背包里有 I0030012 / I0030013（经典）与 I0020019 / I0020020（TBC）作为升级消耗。
import WebSocket from 'ws';
import protobuf from 'protobufjs';
import { readFileSync } from 'node:fs';

const UNIT = process.argv.includes('--unit');
const TABLE = process.env.TABLE === 'old' ? 'old' : 'hot';
const DIR = TABLE === 'hot' ? 'proto/hot/' : 'proto/';
const PORT = Number(process.env.PORT ?? 9106);
const HOST = process.env.HOST ?? '127.0.0.1';
const WORLD = process.env.WORLD_FILE ?? 'server/data/world.json';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

if (UNIT) {
  const xy = await import('../server/src/modules/activity/xunlianying.ts');
  const checks = [];
  const ck = (n, c) => checks.push([n, !!c]);
  const mk = (items) => ({ id: 'p1', name: '测试', lv: 51, items: items ?? [] });
  const avail = (p, t) => (p.items ?? []).filter((i) => i.tempId === t).reduce((n, i) => n + (i.count ?? 0), 0);

  // —— 表结构 ——
  ck('经典营地等级 375 行（lv 1..375）', xy.xyLvRows(0).length === 375 && xy.xyMaxLv(0) === 375);
  ck('TBC 营地等级 300 行（lv 1..300）', xy.xyLvRows(1).length === 300 && xy.xyMaxLv(1) === 300);
  ck('经典阶级 70 行（rankLv 1..70）', xy.xyRankRows(0).length === 70 && xy.xyMaxRank(0) === 70);
  ck('TBC 阶级 45 行（rankLv 1..45）', xy.xyRankRows(1).length === 45 && xy.xyMaxRank(1) === 45);
  ck('经典 1 级消耗 I0030012x1', xy.xyLvRows(0)[0].items.length === 1 && xy.xyLvRows(0)[0].items[0].tempId === 'I0030012' && xy.xyLvRows(0)[0].items[0].count === 1);
  ck('经典 1 阶消耗 I0030013x1', xy.xyRankRows(0)[0].items[0].tempId === 'I0030013' && xy.xyRankRows(0)[0].items[0].count === 1);
  ck('TBC 消耗与经典不同道具', xy.xyLvRows(1)[0].items[0].tempId === 'I0020019' && xy.xyRankRows(1)[0].items[0].tempId === 'I0020020');
  ck('等级行按 lv 升序', xy.xyLvRows(0).every((r, i, a) => i === 0 || a[i - 1].lv < r.lv));
  ck('阶级行按 rankLv 升序', xy.xyRankRows(0).every((r, i, a) => i === 0 || a[i - 1].rankLv < r.rankLv));
  ck('阶级行带 trainingLevel 门槛', xy.xyRankRows(0)[0].trainingLevel === 1 && xy.xyRankRows(0)[1].trainingLevel === 11);
  ck('最高等级行 lv=375 保留消耗（满级由「没有 376 行」判定）', xy.xyLvRows(0)[374].lv === 375 && xy.xyLvRows(0)[374].items.length === 1);
  ck('TBC 页版本枚举 [0,1]', xy.xyVers().join(',') === '0,1');

  // —— 解析 ——
  ck('cost 解析单条目', JSON.stringify(xy.xyParseItems('I0030012,1')) === JSON.stringify([{ tempId: 'I0030012', count: 1 }]));
  const multi = xy.xyParseItems('I0030012,3;I0030013,2');
  ck('cost 解析多条目', multi.length === 2 && multi[1].tempId === 'I0030013' && multi[1].count === 2);
  ck('cost 空串解析为空数组', xy.xyParseItems('').length === 0);
  ck('cost 数量 0 与裸标记被丢弃', xy.xyParseItems('I0030012,0;bad').length === 0);

  // —— 台账初始态 ——
  const p = mk([{ tempId: 'I0030012', count: 50 }, { tempId: 'I0030013', count: 50 }]);
  ck('初始台账 0/0', xy.xyState(p, 0).lv === 0 && xy.xyState(p, 0).rankLv === 0);
  ck('台账落档到 p.xunlian 的 ver0 键', p.xunlian && p.xunlian['0'] && p.xunlian['0'].lv === 0);
  ck('两个版本台账互相独立', xy.xyState(p, 1).lv === 0 && p.xunlian['1'] !== p.xunlian['0']);
  ck('xyInfo 回 it1/it2', JSON.stringify(xy.xyInfo(p, 0)) === JSON.stringify({ it1: 0, it2: 0 }));

  // —— 等级计划 ——
  const lp = xy.xyLvPlan(p, 0);
  ck('581 下一级 = 1', lp.ok && lp.next === 1);
  ck('581 成本取 1 级行', JSON.stringify(lp.items) === JSON.stringify([{ tempId: 'I0030012', count: 1 }]));
  xy.xyState(p, 0).lv = 375;
  ck('581 满级返回 max', xy.xyLvPlan(p, 0).ok === false && xy.xyLvPlan(p, 0).reason === 'max');
  xy.xyState(p, 0).lv = 10;
  ck('581 等级推进后取 11 级行', xy.xyLvPlan(p, 0).next === 11 && xy.xyLvPlan(p, 0).items[0].tempId === 'I0030012');

  // —— 阶级计划 ——
  const p2 = mk([{ tempId: 'I0030013', count: 50 }]);
  ck('582 营地等级不足时拒绝（rank1 需 trainingLevel 1）', xy.xyRankPlan(p2, 0).ok === false && xy.xyRankPlan(p2, 0).reason === 'train-level');
  xy.xyState(p2, 0).lv = 1;
  ck('582 营地等级达标后放行', xy.xyRankPlan(p2, 0).ok === true && xy.xyRankPlan(p2, 0).next === 1);
  xy.xyState(p2, 0).rankLv = 70;
  ck('582 满阶返回 max', xy.xyRankPlan(p2, 0).ok === false && xy.xyRankPlan(p2, 0).reason === 'max');
  xy.xyState(p2, 0).rankLv = 1;
  xy.xyState(p2, 0).lv = 11;
  ck('582 二阶需 trainingLevel 11', xy.xyRankPlan(p2, 0).next === 2 && xy.xyRankPlan(p2, 0).ok === true);
  xy.xyState(p2, 0).lv = 10;
  ck('582 二阶营地等级不足被拒', xy.xyRankPlan(p2, 0).ok === false && xy.xyRankPlan(p2, 0).reason === 'train-level');

  // —— 消耗判定 ——
  ck('xyCanAfford 足够时 true', xy.xyCanAfford(p, [{ tempId: 'I0030012', count: 50 }], avail) === true);
  ck('xyCanAfford 不足时 false', xy.xyCanAfford(p, [{ tempId: 'I0030012', count: 51 }], avail) === false);
  ck('xyCanAfford 空需求 true', xy.xyCanAfford(p, [], avail) === true);
  ck('未知版本无等级行', xy.xyLvRows(7).length === 0 && xy.xyMaxLv(7) === 0);
  ck('未知版本无阶级行', xy.xyRankRows(9).length === 0 && xy.xyMaxRank(9) === 0);

  let pass = 0;
  for (const [, v] of checks) if (v) pass++;
  for (const [n, v] of checks) console.log((v ? '  ok ' : 'FAIL ') + n);
  console.log('unit ' + pass + '/' + checks.length);
  console.log(pass === checks.length ? 'PASS xunlianying-unit' : 'FAIL xunlianying-unit');
  process.exit(pass === checks.length ? 0 : 1);
}

const root = protobuf.loadSync(DIR + 'gamepb.proto');
const msgmap = JSON.parse(readFileSync(DIR + 'msgmap.json', 'utf8'));
const worldData = JSON.parse(readFileSync(WORLD, 'utf8'));
const hero = worldData.players.find((p) => p.accountId === 'test1');
const frame = (id, uuid, body) => {
  const b = Buffer.alloc(8 + body.length);
  b.writeInt16LE(body.length + 6, 0); b.writeInt16LE(3, 2); b.writeInt16LE(id, 4); b.writeInt16LE(uuid, 6);
  Buffer.from(body).copy(b, 8); return b;
};
const enc = (id, o) => { const n = msgmap.req[String(id)]; if (!n || o === null) return Buffer.alloc(0); const t = root.lookupType(n); return Buffer.from(t.encode(t.fromObject(o)).finish()); };
const dec = (id, buf) => { const n = msgmap.resp[String(id)]; if (!n) return null; const t = root.lookupType(n); return t.toObject(t.decode(buf), { longs: Number, defaults: false }); };
const WATCH = new Set([3, 20, 49, 581, 582]);

function client(startSeq) {
  const ws = new WebSocket('ws://' + HOST + ':' + PORT);
  let seq = startSeq; let netError = false;
  const got = [];
  let resolveOpen; const opened = new Promise((r) => { resolveOpen = r; });
  ws.on('open', () => resolveOpen());
  ws.on('error', () => { netError = true; resolveOpen(); });
  ws.on('message', (raw) => {
    const b = Buffer.from(raw); const id = b.readUInt16LE(6);
    if (!WATCH.has(id)) return;
    let d = null; try { d = b.length > 14 ? dec(id, b.subarray(14)) : null; } catch (e) { d = null; }
    got.push({ id, uuid: b.readUInt16LE(8), code: b.readInt32LE(10), d });
  });
  const send = async (id, o) => { const u = seq++; ws.send(frame(id, u, enc(id, o))); return u; };
  const clear = () => { got.length = 0; };
  return { ws, send, clear, got, opened, netError: () => netError };
}
const waitF = async (fn, ms = 4000) => {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) { const r = fn(); if (r) return r; await sleep(40); }
  return null;
};
const okFrame = (c, id, uuid) => c.got.find((f) => f.id === id && f.uuid === uuid && f.code === 0);
const errFrame = (c, id, uuid) => c.got.find((f) => f.id === id && f.uuid === uuid && f.code < 0);
// 训练营阶级门槛来自 XunlianData2.txt 的 trainingLevel 列：582 要求营地等级 >= 下一阶级门槛，
// 因此探针按表把等级顶到门槛再断言成功（首次约 11 次 581，重复运行会自动减少次数）。
const rankGate = (ver) => {
  const lines = readFileSync('server/data/config/XunlianData2.txt', 'utf8').split(/\r?\n/).filter((l) => l.length);
  const cols = lines[0].split(String.fromCharCode(96));
  const iRank = cols.indexOf('rankLv'); const iTrain = cols.indexOf('trainingLevel'); const iVer = cols.indexOf('verNum');
  const map = new Map();
  for (const line of lines.slice(2)) {
    const f = line.split(String.fromCharCode(96));
    if (Number(f[iVer]) !== ver) continue;
    map.set(Number(f[iRank]), Number(f[iTrain]));
  }
  return map;
};
const gateOfVer = [rankGate(0), rankGate(1)];
const lvOfFrame = (f) => Number(f?.d?.it1 ?? f?.d?.it ?? 0);
const ensureLv = async (ver, targetRank, curLv) => {
  const need = gateOfVer[ver].get(targetRank);
  let lv = curLv; let guard = 60;
  while (need !== undefined && lv < need && guard-- > 0) {
    a.clear();
    const u = await a.send(581, { it: ver });
    const f = await waitF(() => okFrame(a, 581, u), 5000);
    if (!f) break;
    lv = lvOfFrame(f);
  }
  return lv;
};

const a = client(7600);
await a.opened;
if (a.netError()) { console.log('FAIL xunlianying (ws connect error ' + HOST + ':' + PORT + ')'); process.exit(1); }
const checks = [];
const ck = (n, v) => checks.push([n, !!v]);

await a.send(1, { accId: 'test1' });
const uLogin = await a.send(3, { str: hero.id });
const fLogin = await waitF(() => a.got.find((f) => f.id === 3 && f.uuid === uLogin && f.code === 0), 6000);
ck('登录 code=0', !!fLogin);

// —— S2C_49：两个版本条目 + TBC 占位壳（旧表通道从不发 49） ——
// r314 Stage 1：49 改为冷启动门控 —— 客户端不发 C2S_1344（单例重连语义）就不推 49，
// 探针必须先模拟冷启动标记再等 49（官服口径 49>0 ⟺ 出现过 1344，见 docs/official-login-bootstrap.md）。
let f49 = null;
if (TABLE === 'hot') {
  await a.send(1344, null); // 客户端冷启动标记（ReturnActivityManager/GuideManager 单例 _init）
  f49 = await waitF(() => a.got.find((f) => f.id === 49 && f.code === 0), 6000);
}
let lv0 = 0; let rank0 = 0; let lv1 = 0; let rank1 = 0;
if (TABLE === 'hot') {
  ck('登录后收到 S2C_49', !!f49);
  const vdl = f49?.d?.versionDataList ?? [];
  ck('versionDataList 两个条目', vdl.length === 2);
  ck('条目 0 是 verNum 0', Number(vdl[0]?.verNum) === 0);
  ck('条目 1 是 verNum 1（TBC 页）', Number(vdl[1]?.verNum) === 1);
  const v0 = vdl[0]?.verDataInfo ?? {};
  const v1 = vdl[1]?.verDataInfo ?? {};
  ck('ver0 带 xunLianYingInfo', v0.xunLianYingInfo !== undefined);
  ck('ver1 带 xunLianYingInfo', v1.xunLianYingInfo !== undefined);
  ck('xunLianYingInfo.it1/it2 是数字', Number.isFinite(Number(v0.xunLianYingInfo?.it1)) && Number.isFinite(Number(v0.xunLianYingInfo?.it2)));
  ck('ver1 强化 7x16 占位（避免 initBurnZheng 解引用 undefined）', (v1.zbStrengLvs ?? []).length === 7 && (v1.zbStrengLvs ?? []).every((x) => (x.lvs ?? []).length === 16));
  ck('ver1 强化全 0', (v1.zbStrengLvs ?? []).every((x) => (x.lvs ?? []).every((y) => Number(y.it2) === 0)));
  ck('ver1 强化套装 7 行', (v1.zbStrengSuits ?? []).length === 7);
  ck('ver1 藏品数组非空（避免 initVersionInfo 解引用 undefined）', Array.isArray(v1.cards) && v1.cards.length > 0);
  ck('ver1 藏品全 0 状态', (v1.cards ?? []).every((c) => Number(c.status) === 0 || Number(c.status) === 1));
  ck('ver1 收集表非空', Array.isArray(v1.cardsj) && v1.cardsj.length > 0);
  // r314 Stage 0 修正口径：gouPayload（第 189 轮 Batch-C3）自 r146 起在 ver1 也发真实台账
  // （gouhuoLv=1 + 真实技能表），探针改为断言「结构健全」而不是旧的空壳假设。
  ck('ver1 篝火结构健全（gouhuoLv≥0 且 gouhuoSkill 非空）', Number(v1.gouHuoInfo?.gouhuoLv) >= 0 && (v1.gouHuoInfo?.gouhuoSkill ?? []).length >= 1);
  ck('ver1 篝火 verNum=1', Number(v1.gouHuoInfo?.verNum) === 1);
  lv0 = Number(v0.xunLianYingInfo?.it1 ?? 0); rank0 = Number(v0.xunLianYingInfo?.it2 ?? 0);
  lv1 = Number(v1.xunLianYingInfo?.it1 ?? 0); rank1 = Number(v1.xunLianYingInfo?.it2 ?? 0);
  ck('ver0 营地等级在 0..375', lv0 >= 0 && lv0 <= 375);
  ck('ver0 阶级在 0..70', rank0 >= 0 && rank0 <= 70);
} else {
  ck('旧表通道不发 S2C_49（与历史口径一致）', !a.got.some((f) => f.id === 49));
}

// —— 581 经典页：连升两级（第二级证明落档） ——
a.clear();
const u1 = await a.send(581, { it: 0 });
const f581a = await waitF(() => okFrame(a, 581, u1), 5000);
ck('581 code=0', !!f581a);
if (TABLE === 'hot') {
  ck('581 回 it1 = 原等级+1', Number(f581a?.d?.it1) === lv0 + 1);
  ck('581 回 it2 = 当前阶级', Number(f581a?.d?.it2) === rank0);
} else {
  ck('旧表 581 回 IntMsg{it} 且 it>0', Number(f581a?.d?.it) > 0);
  ck('旧表 581 无 it1 字段', f581a?.d?.it1 === undefined);
}
a.clear();
const u2 = await a.send(581, { it: 0 });
const f581b = await waitF(() => okFrame(a, 581, u2), 5000);
ck('581 二次 code=0（等级已落档）', !!f581b);
if (TABLE === 'hot') ck('581 二次 it1 = 原等级+2', Number(f581b?.d?.it1) === lv0 + 2);
else ck('旧表 581 二次 it 递增 1', Number(f581b?.d?.it) === Number(f581a?.d?.it) + 1);

// 旧表没有 S2C_49 可读状态，因此旧表分支只用相对增量断言（prevIt 记录上一次 581 回包）
let prevIt = Number(f581b?.d?.it ?? 0);

// —— 582 经典页：先按表把营地等级顶到下一阶级门槛，再断言升阶 ——
let lvNow = lv0 + 2;
const gate0Next = gateOfVer[0].get(rank0 + 1);
if (gate0Next === undefined) {
  a.clear();
  const u = await a.send(582, { it: 0 });
  ck('582 已到最高阶级被拒（code<0）', !!(await waitF(() => errFrame(a, 582, u), 5000)));
} else {
  lvNow = await ensureLv(0, rank0 + 1, lvNow);
  ck('582 前置：营地等级已达门槛', lvNow >= gate0Next);
  a.clear();
  const u3 = await a.send(582, { it: 0 });
  const f582a = await waitF(() => okFrame(a, 582, u3), 5000);
  ck('582 code=0', !!f582a);
  if (TABLE === 'hot') {
    ck('582 回 it1 = 原阶级+1', Number(f582a?.d?.it1) === rank0 + 1);
    ck('582 回 it2 = 当前营地等级', Number(f582a?.d?.it2) === lvNow);
  } else {
    ck('旧表 582 回 IntMsg{it} 且 it>0', Number(f582a?.d?.it) > 0);
  }
}

// —— 581 TBC 页：热更表用 ver=1 走 I0020019 支线；旧表 581 无 req 类型，bodyless 恒按 ver0 ——
a.clear();
const u4 = await a.send(581, { it: 1 });
const f581t = await waitF(() => a.got.find((f) => f.id === 581 && f.uuid === u4), 5000);
if (TABLE === 'hot') {
  ck('581 ver1 code=0', f581t?.code === 0);
  ck('581 ver1 it1 = TBC 等级+1', Number(f581t?.d?.it1) === lv1 + 1);
} else {
  ck('旧表无 581 req 类型：ver 不可达，按 ver0 升一级', f581t?.code === 0 && Number(f581t?.d?.it) === prevIt + 1);
  prevIt = Number(f581t?.d?.it ?? prevIt);
}

// —— 582 TBC 页：热更表按表把 TBC 营地等级顶到门槛后升阶；旧表仅验证有响应 ——
let lvTbcNow = lv1 + 1;
if (TABLE === 'hot') {
  const gate1Next = gateOfVer[1].get(rank1 + 1);
  if (gate1Next === undefined) {
    a.clear();
    const u = await a.send(582, { it: 1 });
    ck('582 ver1 已到最高阶级被拒（code<0）', !!(await waitF(() => errFrame(a, 582, u), 5000)));
  } else {
    lvTbcNow = await ensureLv(1, rank1 + 1, lvTbcNow);
    a.clear();
    const u5 = await a.send(582, { it: 1 });
    const f582t = await waitF(() => okFrame(a, 582, u5), 5000);
    ck('582 ver1 code=0', !!f582t);
    ck('582 ver1 it1 = TBC 阶级+1', Number(f582t?.d?.it1) === rank1 + 1);
  }
} else {
  a.clear();
  const u5 = await a.send(582, { it: 1 });
  const f582t = await waitF(() => a.got.find((f) => f.id === 582 && f.uuid === u5), 5000);
  ck('旧表 582 有响应（ver 参数不可达）', !!f582t);
}

// —— 未知版本：热更表必须拒绝（表里没有 ver=7/9）；旧表无 req 类型，实际按 ver0 处理 ——
a.clear();
const u6 = await a.send(581, { it: 7 });
const f581bad = await waitF(() => a.got.find((f) => f.id === 581 && f.uuid === u6), 5000);
if (TABLE === 'hot') {
  ck('581 ver=7 被拒（code<0）', (f581bad?.code ?? 0) < 0);
} else {
  ck('旧表 581 无 req 类型（ver=7 实际按 ver0 升一级）', f581bad?.code === 0 && Number(f581bad?.d?.it) === prevIt + 1);
  prevIt = Number(f581bad?.d?.it ?? prevIt);
}
a.clear();
const u7 = await a.send(582, { it: 9 });
const f582bad = await waitF(() => a.got.find((f) => f.id === 582 && f.uuid === u7), 5000);
if (TABLE === 'hot') ck('582 ver=9 被拒（code<0）', (f582bad?.code ?? 0) < 0);
else ck('旧表 582 有响应（ver 参数不可达）', !!f582bad);

// —— 幂等：再跑一轮等级/阶级仍 code=0（阶级门槛同样按表补齐） ——
a.clear();
const u8 = await a.send(581, { it: 0 });
const again581 = !!(await waitF(() => okFrame(a, 581, u8), 5000));
ck('幂等：581 三轮仍 code=0', again581);
const gate0Again = gateOfVer[0].get(rank0 + 2);
if (gate0Again === undefined) {
  a.clear();
  const u = await a.send(582, { it: 0 });
  ck('幂等：582 满阶后被拒（code<0）', !!(await waitF(() => errFrame(a, 582, u), 5000)));
} else if (TABLE === 'hot') {
  lvNow = await ensureLv(0, rank0 + 2, lvNow + 1);
  a.clear();
  const u9 = await a.send(582, { it: 0 });
  const again582 = !!(await waitF(() => okFrame(a, 582, u9), 5000));
  ck('幂等：582 二轮仍 code=0', again582);
} else {
  a.clear();
  const u9 = await a.send(582, { it: 0 });
  ck('幂等：旧表 582 仍有响应', !!(await waitF(() => a.got.find((f) => f.id === 582 && f.uuid === u9), 5000)));
}

let pass = 0;
for (const [, v] of checks) if (v) pass++;
for (const [n, v] of checks) console.log((v ? '  ok ' : 'FAIL ') + n);
console.log('e2e ' + pass + '/' + checks.length);
console.log(pass === checks.length ? 'PASS xunlianying' : 'FAIL xunlianying');
a.ws.close();
process.exit(pass === checks.length ? 0 : 1);
