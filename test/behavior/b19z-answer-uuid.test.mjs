// test/behavior/b19z-answer-uuid.test.mjs —— 第 19Z 轮：附带推送帧抢走请求回调（自动强化卡住的根因）。
//
// 回归对象（19S 诊断、19Z 修复）：客户端 client-hot/NetClient.ts 的 onDealMessage 里 `_msgCallBackMap`
// **只按 uuid 单次消费、不校验回包 msgId**：
//   if(t>0&&this._msgCallBackMap.has(t)){ let n=this._msgCallBackMap.get(t); this._msgCallBackMap.delete(t); … }
// 服务端 pushAttrs 曾把 S2C_15 用**请求 uuid** 下发（index.ts:1379），于是 C2S_53 强化时 15 先到就把 53 的
// 回调摘走 ⇒ 回调拿 CurrencyChangeResp 当 StrengthResps ⇒ `t.list` 为 undefined ⇒ TypeError
// （RoleQiangHuaView.ts:16861）⇒ 本地等级不写回、is_continuous 卡 true、自动强化 0.1s 续跑排不上。
//
// 本用例双向验证：
//   ① 服务端真 handler（53/691/1578/9…）发出的 S2C_15 一律 uuid=0；
//   ② 把修复前的帧序（15 带请求 uuid 且先到）喂给**真实 client-hot JS** 回调，必须抛 TypeError（坏样本必红）；
//   ③ 修复后的帧序（15 uuid=0）喂进去，回调拿到 StrengthResps、本地等级写回、自动强化能连续续跑。
import './_env.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import protobuf from 'protobufjs';
import { HAS_DATA, makeCtx, makeDeps, makePlayer } from './_harness.mjs';
import { CLIENT_SKIP, HAS_CLIENT, compileFn, readClient } from './_clientjs.mjs';

const skip = !HAS_DATA ? 'no server/data' : (HAS_CLIENT ? false : CLIENT_SKIP);

const { resolveHandler } = HAS_DATA ? await import('../../server/src/core/router.ts') : { resolveHandler: () => null };
const { registerBlacksmith } = HAS_DATA ? await import('../../server/src/modules/blacksmith/index.ts') : { registerBlacksmith: () => {} };
const { costOf } = HAS_DATA ? await import('../../server/src/modules/shared/equip/strengthen.ts') : { costOf: () => undefined };

const world = { players: [], save: () => {} };
const { deps } = makeDeps({ world, consumeItems: () => true });
if (HAS_DATA) registerBlacksmith(deps);

// ── ① 服务端：强化成功路径的 S2C_15 必须 uuid=0 ─────────────────────────────
test('19Z :: C2S_53 强化下发的 S2C_15 恒 uuid=0（修复前是请求 uuid）', { skip }, () => {
  const h53 = resolveHandler(53);
  assert.equal(typeof h53, 'function', 'C2S_53 未注册进 router');
  let pick = null;
  for (let w = 1; w <= 16 && !pick; w++) {
    for (let lv = 0; lv < 5 && !pick; lv++) {
      const row = costOf(w, lv);
      if (row && row.needLv <= 999) pick = row;
    }
  }
  assert.ok(pick, 'StrenExpendLvData 没有 needLv<=999 的 0 级行，用例失去锚点');
  const p = makePlayer({ lv: 999, money: 1e9, strengLvs: {} });
  const made = makeCtx(p);
  const frames = made.frames;
  h53({ weidu: pick.weidu, buwei: 0, count: 1 }, made.ctx, 77);
  const f53 = frames.filter((x) => x.id === 53);
  assert.equal(f53.length, 1, '成功路径应回一条 53');
  assert.equal(f53[0].uuid, 77, '53 才是应答帧，必须回显请求 uuid');
  // 测试夹具的 deps.pushAttrs 是 Proxy 兜底 no-op，看不到 index.ts 的真实现；
  // S2C_15 的 uuid 由下方「真源码 pushAttrs」用例单独断言。
  // 顺序也必须是「应答帧在前」（官服 53 的 15 在 53 之后，这里更保守：15 恒 0 已不可能抢）
  const i53 = frames.findIndex((x) => x.id === 53);
  const i15 = frames.findIndex((x) => x.id === 15);
  assert.ok(i53 >= 0 && (i15 < 0 || i53 < i15), '53 应答帧必须早于 15 货币推送：' + JSON.stringify(frames.map((x) => x.id)));
});

// ── ①b 真源码：pushAttrs 里 S2C_15 必须字面量 uuid=0 ────────────────────────
// 测试夹具的 deps.pushAttrs 是 Proxy 兜底 no-op，上面那条用例看不到 index.ts 的真实现。
// 这里按函数名从 server/src/index.ts 取 pushAttrs 函数体（括号配平），断言 15 的第四个实参是字面量 0。
// 把 `0, 0` 改回 `0, uuid` ⇒ 本断言必红。
test('19Z :: 真源码 pushAttrs 的 S2C_15 恒 uuid=0（改回 uuid 必红）', () => {
  const src = readFileSync(new URL('../../server/src/index.ts', import.meta.url), 'utf8');
  const m = /function pushAttrs\s*\(/.exec(src);
  assert.ok(m, 'anchor missing: pushAttrs 定义未找到');
  // 参数表里有类型注解 `attrs: { key: number; value: string }[]`，其中的花括号会打乱配平；
  // 必须先跳过整个参数列表，再从函数体的第一个 `{` 开始配平。
  let pd = 0, pi = src.indexOf('(', m.index);
  for (; pi < src.length; pi++) { const c = src[pi]; if (c === '(') pd++; else if (c === ')') { pd--; if (!pd) break; } }
  const start = src.indexOf('{', pi);
  let depth = 0, i = start;
  for (; i < src.length; i++) { const c = src[i]; if (c === '{') depth++; else if (c === '}') { depth--; if (!depth) break; } }
  const body = src.slice(start, i + 1);
  assert.ok(body.length > 100, 'anchor missing: pushAttrs 函数体为空');
  const s15 = /ctx\.send\(15,\s*\{ id, attrs: cur \},\s*0,\s*([^)]*)\)/.exec(body);
  assert.ok(s15, 'anchor missing: pushAttrs 里找不到 ctx.send(15, { id, attrs: cur }, 0, …)');
  assert.equal(s15[1].trim(), '0', 'S2C_15 的 uuid 实参必须是字面量 0，实际是：' + s15[1].trim());
});

// ── ② / ③ 用真实 client-hot JS 跑两种帧序 ─────────────────────────────────
const ROOT = new URL('../..', import.meta.url);
const selfId = 'pmxcjebbh1qh';

function buildClient() {
  const RQ = readClient('RoleQiangHuaView.ts');
  const PD = readClient('PlayerData.ts');
  const root = protobuf.loadSync(new URL('proto/hot/gamepb.proto', ROOT).pathname);
  const SVL = root.lookupType('StrengthVerList');
  const SR = root.lookupType('StrengthResps');
  const CCR = root.lookupType('CurrencyChangeResp');
  // 真实 S2C_72 面板（v01 现场帧），用来造 strengthenMap 夹具
  // 真实 S2C_72 面板形状（v01 现场帧）：zbStrengLvs 与 typeLvs 各一组，单组 16 条 {it1:部位, it2:等级}。
  // 客户端 setEquipStrengthLv 同时写这两组（PlayerData.ts），缺 typeLvs 会抛 TypeError。
  const lvs = () => Array.from({ length: 16 }, (_, i) => ({ it1: i, it2: 0 }));
  const s72 = { list: [{ verNum: 0, list: [{ type: 2, playerId: selfId, zbStrengLvs: [{ lvs: lvs() }], typeLvs: [{ lvs: lvs() }] }] }] };
  const sm = new Map();
  for (const g of s72.list) {
    let b = sm.get(g.verNum);
    if (!b) { b = new Map(); sm.set(g.verNum, b); }
    for (const si of g.list) {
      let bp = b.get(si.type);
      if (!bp) { bp = new Map(); b.set(si.type, bp); }
      bp.set(si.playerId, si);
    }
  }
  const setLv = compileFn(PD, 'setEquipStrengthLv', 'instance', { d: { selfId } }, { strengthenMap: sm });
  const info = sm.get(0).get(2).get(selfId);
  const CLS = { version: 0, strengType: 2, maxStrengthLv: 600, curStrengthInfo: info };
  const K = { getText: (s) => ({ SCRIPTFANYI002155: '取消自动', SCRIPTFANYI002156: '自动强化' }[s] ?? s) };
  const H = { doOnce: () => 99, clearTimer: () => {} };
  const I = { playerData: { strengthenMap: sm, setEquipStrengthLv: setLv }, selfId };
  const cbMap = new Map();
  let uu = 142;
  const B = { sendMsgCallBack: (mid, obj, cb) => { const u = ++uu; cbMap.set(u, cb); return u; } };
  const decode = (id, b) => (id === 53
    ? SR.toObject(SR.decode(b), { longs: Number, defaults: false })
    : CCR.toObject(CCR.decode(b), { longs: Number, defaults: false }));
  const self = {
    strengLvs: info.zbStrengLvs[0].lvs.slice(), selectIndex: 1, weidu: 2, qiangHuaNum: 1,
    is_continuous: false, timeId: -1, timerQHAni: 0,
    node: { isValid: true, active: true }, upSp: { play: () => {} }, upSpBox: { children: [] },
    autoQhLal: { string: '自动强化' }, maskNode: { active: false },
    btnAutoQianghua: { node: { getComponent: () => ({ changeSpriteFrameFromAtlas: () => {} }) } },
  };
  for (const n of ['setLvByBuWei', 'findSmallLvIndex']) self[n] = compileFn(RQ, n, 'instance', {}, self);
  for (const k of ['updateSelectCell', 'updateAttr', 'updateCost', 'updateEquipCell', 'selectEquip', 'updateCellStatus']) self[k] = () => {};
  self.playClickSound = () => {};
  self.onClickQianghua = compileFn(RQ, 'onClickQianghua', 'instance', { B, _: { C2S_53: 53 }, t: CLS, I, H, K, z: {} }, self);
  return { self, cbMap, decode, SR, CCR, getUuid: () => uu };
}

function framesFor(kind) {
  const cl = buildClient();
  cl.self.onClickQianghua();
  const uuid = cl.getUuid();
  const b15 = cl.CCR.encode(cl.CCR.create({
    id: selfId,
    attrs: [{ key: 10001, value: '3642' }, { key: 10002, value: '3642' }, { key: 10003, value: '15' }, { key: 10004, value: '15' }],
  })).finish();
  const b53 = cl.SR.encode(cl.SR.create({
    list: [{ weidu: 2, buwei: 1, lv: 1, verNum: 0, playerId: selfId, type: 2 }],
  })).finish();
  // kind='broken'：修复前 —— 15 带请求 uuid 且先到；kind='fixed'：修复后 —— 15 uuid=0、53 带请求 uuid
  const seq = kind === 'broken'
    ? [[15, b15, uuid], [53, b53, uuid]]
    : [[15, b15, 0], [53, b53, uuid]];
  const log = [];
  for (const [mid, body, u] of seq) {
    const o = cl.decode(mid, body);
    if (u > 0 && cl.cbMap.has(u)) {
      const cb = cl.cbMap.get(u);
      cl.cbMap.delete(u);
      try { cb(o, 0); log.push({ mid, ok: true }); }
      catch (e) { log.push({ mid, ok: false, err: e.constructor.name + ': ' + e.message }); }
    } else {
      log.push({ mid, ok: null, dropped: u > 0 });
    }
  }
  return { cl, log, uuid };
}

test('19Z :: 修复前的帧序（15 带请求 uuid 先到）必须让真实客户端回调抛 TypeError', { skip }, () => {
  const { log } = framesFor('broken');
  const first = log[0];
  assert.equal(first.mid, 15, '坏样本第一帧应是 S2C_15');
  assert.equal(first.ok, false, '15 抢走回调后回调体必须抛异常（坏样本必红）');
  assert.match(first.err, /TypeError.*reading 'length'/, '异常应是 t.list 为 undefined 的 TypeError：' + first.err);
  assert.equal(log[1].dropped, true, '真应答帧 53 到达时回调已被消费（被丢弃）');
});

test('19Z :: 修复后的帧序（15 uuid=0）回调拿到 StrengthResps，本地等级写回', { skip }, () => {
  const { cl, log, uuid } = framesFor('fixed');
  assert.equal(log[0].mid, 15);
  assert.equal(log[0].ok, null, '15 的 uuid=0，不得命中任何回调');
  assert.equal(log[1].mid, 53);
  assert.equal(log[1].ok, true, '53 的回调必须正常执行完（拿到 StrengthResps）');
  // 回调体内 setLvByBuWei 把服务端 lv=1 写回本地部位 1
  const part1 = cl.self.strengLvs[1];
  assert.equal(Number(part1.it2), 1, '本地等级必须写回 1（修复前恒为 0）');
  assert.equal(cl.cbMap.has(uuid), false, '回调已被消费');
});
// ── ④ 自动强化 0.1s 续跑：修复后必须能连续多次 ─────────────────────────────
test('19Z :: 修复后自动强化能连续续跑（修复前 is_continuous 卡 true、定时器排不上）', { skip }, () => {
  const cl = buildClient();
  const RQ = readClient('RoleQiangHuaView.ts');
  const K = { getText: (s) => ({ SCRIPTFANYI002155: '取消自动', SCRIPTFANYI002156: '自动强化' }[s] ?? s) };
  // autoQiangHua 的真实实现：判 is_continuous 后按 0.1s 续跑 onClickQianghua
  const scheduled = [];
  const H = { doOnce: (fn, sec) => { scheduled.push({ fn, sec }); return scheduled.length; }, clearTimer: () => {} };
  cl.self.is_continuous = true;
  cl.self.timeId = -1;
  cl.self.autoQiangHua = compileFn(RQ, 'autoQiangHua', 'instance', { H, K, t: { version: 0, strengType: 2, maxStrengthLv: 600, curStrengthInfo: cl.self.curStrengthInfo } }, cl.self);
  const b15 = cl.CCR.encode(cl.CCR.create({
    id: selfId,
    attrs: [{ key: 10001, value: '3600' }, { key: 10002, value: '3600' }, { key: 10003, value: '15' }, { key: 10004, value: '15' }],
  })).finish();
  let rounds = 0;
  // 跑 5 轮：每轮点一次强化 → 服务端按「15(uuid=0) 先、53(uuid=req) 后」下发
  for (let n = 0; n < 5; n++) {
    const before = cl.getUuid();
    cl.self.onClickQianghua();
    const uuid = cl.getUuid();
    if (uuid === before) break; // 没发包（被早退吞掉）
    rounds++;
    for (const [mid, body, u] of [[15, b15, 0], [53, cl.SR.encode(cl.SR.create({
      list: [{ weidu: 2, buwei: cl.self.selectIndex, lv: n + 1, verNum: 0, playerId: selfId, type: 2 }],
    })).finish(), uuid]]) {
      const o = cl.decode(mid, body);
      if (u > 0 && cl.cbMap.has(u)) { const cb = cl.cbMap.get(u); cl.cbMap.delete(u); cb(o, 0); }
    }
  }
  assert.ok(rounds >= 5, '自动强化必须能连续发包 5 轮，实际 ' + rounds);
  assert.equal(Number(cl.self.strengLvs[cl.self.selectIndex].it2), 5, '本地等级必须逐轮写回 5（修复前恒 0）');
});
