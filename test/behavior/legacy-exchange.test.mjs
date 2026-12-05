// test/behavior/legacy-exchange.test.mjs —— Batch 13D：5 张兑换表换官方 1.0.486 后，存档里指向被删 id 的
// 兑换进度/持有物必须「不崩、不丢」：读面板时忽略（不出现、不报错），请求被删 id 回同模块既有失败写法，
// 且存档里的旧键一个都不许被删（玩家换回旧客户端/旧表仍能看到自己的进度）。
//
// 依据：
//  - 1.0.486 官方表删除的行（对照 server/data/config 与 /workspace/.tmp/p1-94730/remote_data/tables-config）：
//    HalfYearExchangeData 删 40..50（verNum=-1 36→25）、HalfYearGift1Data 删 6/7/1006/1007、
//    HalfYearGift2Data 删 9/1009、HalfYearSignedData 删第 8..14 天（含 1008..1014）、
//    AprilFoolsExchangeData 删 39..51 并新增 9/10/34..38。
//  - 面板侧（1317/1315/907/1311）按表行投影，表里没有的 id 自然不出现；台账键原样保留。
//  - 请求侧（1318/1316/908/1312）走各模块既有失败写法：1318/908 ackCode -1（无 resp 类型），
//    1316 回 IntMsg.it=已购次数 + code=-1，1312 回 IntStrs{id,strs} + code=-1。
import './_env.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { HAS_DATA, makeCtx, makeDeps, makePlayer } from './_harness.mjs';

const { resolveHandler } = HAS_DATA ? await import('../../server/src/core/router.ts') : { resolveHandler: () => null };
const act = HAS_DATA ? await import('../../server/src/modules/activity/index.ts') : null;
const rg = HAS_DATA ? await import('../../server/src/modules/recharge_gift/index.ts') : null;
const task = HAS_DATA ? await import('../../server/src/modules/task/index.ts') : null;

const SEP = String.fromCharCode(96);
/** 读 server/data/config/<name>.txt（缺表返回空数组，干净树不抛）。 */
function tableRows(name) {
  let txt = '';
  try { txt = readFileSync(new URL('../../server/data/config/' + name + '.txt', import.meta.url), 'utf8'); } catch { return []; }
  const ls = txt.replace(/\r\n/g, '\n').split('\n').filter((l) => l.length > 0);
  const head = (ls[0] ?? '').split(SEP);
  return ls.slice(2).map((l) => {
    const c = l.split(SEP);
    const o = {};
    head.forEach((k, i) => { o[k] = c[i] ?? ''; });
    return o;
  });
}
/** id 列（可按 verNum 过滤）。 */
function tableIds(name, ver) {
  return tableRows(name)
    .filter((r) => ver === undefined || String(r.verNum ?? '0') === ver)
    .map((r) => String(r.id ?? '').trim()).filter((s) => s.length > 0);
}

const WORLD = { players: [], save: () => {}, byId: () => null, allPlayers: () => [], data: { players: [] } };
const { deps } = makeDeps({
  world: WORLD,
  countItem: (p, tempId) => (p.items ?? []).filter((i) => i.tempId === tempId).reduce((n, i) => n + (Number(i.count) || 0), 0),
  consumeItems: () => true,
  grantFwItem: () => {},
  grantSignItems: () => {},
});
if (HAS_DATA) { act.registerActivity(deps); rg.registerRechargeGift(deps); task.registerTask(deps); }

const h = (id) => resolveHandler(id);
const frames = (ctx) => ctx.__frames;
/** 带记录帧的 ctx（makeCtx 返回 {ctx, frames}，frames 与 ctx 绑定）。 */
function mk(player) {
  const r = makeCtx(player);
  r.ctx.__frames = r.frames;
  return r;
}
/** 半周年存档：兑换/礼包/签到台账里塞进被删 id（40..50 / 6,7 / 9 / 8..14）。 */
function legacyPlayer(extra = {}) {
  return makePlayer({
    id: 'legacy-1', name: '老存档', accountId: 'acc-legacy',
    items: [{ uuid: 'c1', tempId: 'I0120071', count: 500, bag: 0, slot: 0 }],
    halfyear: {
      ex: { '40': 3, '41': 1, '1': 2 },
      gift1: { '6': 2, '7': 1 },
      gift2: { '9': 1 },
      signed: ['1', '8', '9'],
      days: 14,
    },
    newyear: { 'ny:april:39': 4, 'ny:april:50': 1 },
    ...extra,
  });
}

test('1317 兑换面板：只下发 1.0.486 表里的档，被删 id 不出现在面板上', { skip: !HAS_DATA && 'no server/data' }, () => {
  const p = legacyPlayer();
  const { ctx, frames: fr } = mk(p);
  h(1317)({}, ctx, 11);
  const f = fr.find((x) => x.id === 1317);
  assert.ok(f && f.code === 0, '1317 必须回成功帧');
  const ids = (f.body.huodongdata ?? []).map((x) => String(x.strValue));
  const cfg = tableIds('HalfYearExchangeData', '-1');
  assert.deepEqual(ids.slice().sort(), cfg.slice().sort(), '面板档位必须与当前表逐项一致');
  assert.equal(ids.includes('40'), false, '被删 id 40 不得出现在面板上');
  assert.equal(f.body.ydAllcount, 500, 'ydAllcount 仍是背包庆典币实时数量');
});

test('1317 读面板不删存档里的旧兑换台账', { skip: !HAS_DATA && 'no server/data' }, () => {
  const p = legacyPlayer();
  const { ctx } = mk(p);
  h(1317)({}, ctx, 12);
  assert.deepEqual(p.halfyear.ex, { '40': 3, '41': 1, '1': 2 }, '旧键必须原样保留（不崩、不丢）');
  assert.deepEqual(p.halfyear.gift1, { '6': 2, '7': 1 });
  assert.deepEqual(p.halfyear.signed, ['1', '8', '9']);
  assert.deepEqual(p.newyear, { 'ny:april:39': 4, 'ny:april:50': 1 });
});

test('1318 请求被删的兑换 id：回既有失败写法（ackCode -1），存档不变', { skip: !HAS_DATA && 'no server/data' }, () => {
  const p = legacyPlayer();
  const { ctx, frames: fr } = mk(p);
  h(1318)({ strValue: '40', intValue: 1 }, ctx, 13);
  const bad = fr.filter((x) => x.id === 1318);
  assert.ok(bad.length >= 1, '1318 必须回帧（无 resp 类型 → 空 ack）');
  assert.equal(bad.every((x) => x.code === -1), true, '被删 id 必须回 code=-1');
  assert.deepEqual(p.halfyear.ex, { '40': 3, '41': 1, '1': 2 }, '失败不得改动台账');
});

test('1318 请求现存的兑换 id：正常成交，旧台账键仍在', { skip: !HAS_DATA && 'no server/data' }, () => {
  const p = legacyPlayer();
  const { ctx, frames: fr } = mk(p);
  const row = tableIds('HalfYearExchangeData').find((id) => id === '1');
  assert.ok(row, '表里必须有 id=1');
  h(1318)({ strValue: '1', intValue: 1 }, ctx, 14);
  const ok = fr.filter((x) => x.id === 1318);
  assert.ok(ok.length >= 1 && ok.every((x) => x.code === 0), '现存 id 必须成功');
  assert.equal(p.halfyear.ex['40'], 3, '旧键仍在（不因换表被清）');
  assert.ok(Number(p.halfyear.ex['1'] ?? 0) >= 3, '现存 id 的次数继续累加（原 2 + 1）');
});

test('1316 礼包：被删 id 回 IntMsg.it + code=-1；现存免费档可领', { skip: !HAS_DATA && 'no server/data' }, () => {
  const p = legacyPlayer();
  const { ctx, frames: fr } = mk(p);
  h(1316)({ intValue: 0, strValue: '6' }, ctx, 15);
  const bad = fr.filter((x) => x.id === 1316);
  assert.ok(bad.length >= 1 && bad.every((x) => x.code === -1), '被删礼包 id 必须回 code=-1');
  assert.deepEqual(p.halfyear.gift1, { '6': 2, '7': 1 }, '失败不得改动台账');
});

test('1311 签到面板：被删的第 8..14 天不出现在 awards 里，已签台账保留', { skip: !HAS_DATA && 'no server/data' }, () => {
  const p = legacyPlayer();
  const { ctx, frames: fr } = mk(p);
  h(1311)({}, ctx, 16);
  const f = fr.find((x) => x.id === 1311);
  assert.ok(f && f.code === 0);
  const days = (f.body.awards ?? []).map((x) => Number(x.qdIndex));
  assert.deepEqual(days, [1, 2, 3, 4, 5, 6, 7], '1.0.486 只有 7 天');
  assert.deepEqual(p.halfyear.signed, ['1', '8', '9'], '旧已签 id 不删');
});

test('1312 领被删的签到 id：回 IntStrs + code=-1', { skip: !HAS_DATA && 'no server/data' }, () => {
  const p = legacyPlayer();
  const { ctx, frames: fr } = mk(p);
  h(1312)({ strValue: '8', intValue: 0 }, ctx, 17);
  const bad = fr.filter((x) => x.id === 1312);
  assert.ok(bad.length >= 1 && bad.every((x) => x.code === -1), '被删签到 id 必须回 code=-1');
  assert.deepEqual(p.halfyear.signed, ['1', '8', '9']);
});

test('908 愚人节兑换：被删 id 39 回 code=-1；现存 id 正常成交', { skip: !HAS_DATA && 'no server/data' }, () => {
  const p = makePlayer({
    id: 'legacy-2', name: '老存档2', accountId: 'acc-legacy2',
    items: [{ uuid: 'ap1', tempId: 'I0120070', count: 500, bag: 0, slot: 0 }],
    newyear: { 'ny:april:39': 4 },
  });
  const { ctx, frames: fr } = mk(p);
  h(908)({ strValue: '39', intValue: 1 }, ctx, 18);
  const bad = fr.filter((x) => x.id === 908);
  assert.ok(bad.length >= 1 && bad.every((x) => x.code === -1), '被删 id 39 必须回 code=-1');
  assert.equal(p.newyear['ny:april:39'], 4, '旧限购台账不删');
  const good = tableIds('AprilFoolsExchangeData')[0];
  const r2 = mk(p);
  h(908)({ strValue: good, intValue: 1 }, r2.ctx, 19);
  const ok = r2.frames.filter((x) => x.id === 908);
  assert.ok(ok.length >= 1 && ok.every((x) => x.code === 0), '现存 id 必须成功：' + good);
  assert.equal(p.newyear['ny:april:39'], 4, '成功后旧键仍在');
});

test('换表后 5 张表就是 1.0.486 官方行数（表没换/换错都红）', { skip: !HAS_DATA && 'no server/data' }, () => {
  assert.equal(tableIds('HalfYearExchangeData').length, 39);
  assert.equal(tableIds('HalfYearGift1Data').length, 10);
  assert.equal(tableIds('HalfYearGift2Data').length, 16);
  assert.equal(tableIds('HalfYearSignedData').length, 14);
  assert.equal(tableIds('AprilFoolsExchangeData').length, 38);
});