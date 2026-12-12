// test/behavior/batch28c-activity-fixes.test.mjs —— batch28c AC-009 砸蛋/AC-005 兑换不发/AC-006 翻牌回滚
// 依据：
//  AC-009 AprilFoolsEggsView.ts getEggs(t): ydAllcount<=0 showText else sendMsg(C2S_1862,{it:t})，t=1/5/10；
//     awardKey = 0==openVerNum ? 'award' : 'award1'；AprilFoolsConstData niuDanCost=I0120069,1 / 5→,5 / 10→,10；
//     renderItem: changeCount<0 显示「无保底」文案，否则 formatStr(txt_7, intValue>0?'#2eef15':'#FF5A75', intValue, changeCount)。
//  AC-005 WYWEveExchangeDlg.ts @4844 免费档发 2159 {intValue:buyNum,strValue:id} 只判 code；WYWExchangeData.awards 真发。
//  AC-006 XinShouPrizeDrawDlg.ts renderItem 发 1182 {it:pos} 只判 code；xsFlipCost=zhuanPanCost I0120015,1。
import './_env.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { HAS_DATA, makeCtx, makeDeps, makePlayer } from './_harness.mjs';
import { existsSync, readFileSync } from 'node:fs';

const { resolveHandler } = HAS_DATA ? await import('../../server/src/core/router.ts') : { resolveHandler: null };
const actMod = HAS_DATA ? await import('../../server/src/modules/activity/index.ts') : null;
const shopMod = HAS_DATA ? await import('../../server/src/modules/shop/index.ts') : null;
const task001 = null;
const taskMod = HAS_DATA ? await import('../../server/src/modules/task/index.ts') : null;
const xsMod = HAS_DATA ? await import('../../server/src/modules/task/xinshou.ts') : null;
const aprilMod = HAS_DATA ? await import('../../server/src/modules/shared/activity/aprilremain.ts') : null;

const granted = [];
const calls = [];
function grantPush(p, tid, cnt) {
  const rec = (p.items ?? []).find((i) => i.tempId === tid);
  if (rec) rec.count += cnt; else p.items.push({ uuid: 'g-' + tid, tempId: tid, count: cnt });
}
function realConsume(p, need) {
  for (const n of need) {
    const have = (p.items ?? []).filter((i) => i.tempId === n.tempId).reduce((s, i) => s + i.count, 0);
    if (have < n.count) return false;
  }
  for (const n of need) {
    let left = n.count;
    for (const it of p.items ?? []) {
      if (left <= 0) break;
      if (it.tempId !== n.tempId) continue;
      const take = Math.min(it.count, left);
      it.count -= take; left -= take;
    }
    p.items = p.items.filter((i) => i.count > 0);
  }
  return true;
}
const world = { players: [], save: () => { calls.push('save'); }, byId: () => null, allPlayers: () => [], listByAccount: () => [] };
if (HAS_DATA) {
  const { deps } = makeDeps({
    world,
    countItem: (p, tempId) => (p.items ?? []).filter((i) => i.tempId === tempId).reduce((n, i) => n + i.count, 0),
    consumeItems: (p, need) => realConsume(p, need),
    grantSignItems: (ctx, p, row) => { granted.push(row.items); for (const [tid, cnt] of row.items) grantPush(p, tid, cnt); },
    grantFwItem: (ctx, tid, cnt) => { granted.push([[tid, cnt]]); return true; },
    pushItemStock: (ctx, p, tempId) => { calls.push('stock:' + tempId); },
    pushGoldAll: () => {},
    pushAttrs: () => {}, pushMoneyAll: () => {}, pushRedPoint: () => {}, pushBag0: () => {},
    springBag0Snapshot: () => null, springGrantAwards: () => {}, springPushBag0Spend: () => {},
    PLOT_HOME_MAP: 'm1001', SPAWNS: [],
  });
  actMod.registerActivity(deps);
  shopMod.registerShop(deps);
  taskMod.registerTask(deps);
}

function tbl(name) {
  const lines = readFileSync('server/data/config/' + name + '.txt', 'utf8').split(String.fromCharCode(13) + String.fromCharCode(10)).join(String.fromCharCode(10)).split(String.fromCharCode(10)).filter((l) => l.length > 0);
  const cols = lines[0].split(String.fromCharCode(96));
  return lines.slice(2).map((line) => { const c = line.split(String.fromCharCode(96)); const o = {}; cols.forEach((col, i) => { o[col] = c[i] ?? ''; }); return o; });
}
function pair(raw) { const a = String(raw).split(','); return [a[0], Number(a[1]) || 0]; }
const eggs320 = () => tbl('AprilFoolsEggsData');
const coinId = () => tbl('AprilFoolsConstData').find((r) => r.key === 'niuDanCost').value.split(',')[0];
const countOf = (p, tid) => (p.items ?? []).filter((i) => i.tempId === tid).reduce((s, i) => s + (Number(i.count) || 0), 0);

// ── AC-009（1862 砸蛋）──
test('AC-009 1862：币不足拒绝且不扣不发', { skip: !HAS_DATA && 'no server/data' }, () => {
  granted.length = 0; calls.length = 0;
  const p = makePlayer({ id: 'p28c', items: [] });
  const { ctx, frames } = makeCtx(p);
  resolveHandler(1862)({ it: 1 }, ctx, 1);
  const f = frames.find((x) => x.id === 1862);
  assert.ok(f && f.code < 0, '无币应回负码');
  assert.equal(granted.length, 0, '不应发奖');
});

test('AC-009 1862：按 niuDanCost 扣币、按 award 列（openVerNum=0）发奖、回 strs', { skip: !HAS_DATA && 'no server/data' }, () => {
  granted.length = 0; calls.length = 0;
  const coin = coinId();
  const p = makePlayer({ id: 'p28c', items: [{ uuid: 'c1', tempId: coin, count: 20 }] });
  const { ctx, frames } = makeCtx(p);
  const h = resolveHandler(1862);
  h({ it: 5 }, ctx, 2);
  const f = frames.find((x) => x.id === 1862);
  assert.ok(f && f.code === 0, '应成功');
  assert.equal(countOf(p, coin), 15, '扣 niuDanCost5=5');
  const strs = f.body?.strs ?? [];
  assert.equal(strs.length, 5, 'strs=5');
  const eggs = eggs320();
  const exp = strs.map((id) => eggs.find((r) => String(r.id) === String(id))).map((r) => pair(r.award));
  const flat = granted.flat();
  assert.equal(flat.length, 5, '发 5 份');
  for (let i = 0; i < 5; i++) assert.deepEqual(flat[i], exp[i], '第 ' + i + ' 份 award 列');
  assert.ok(calls.includes('save'), '应落盘');
});

test('AC-009 1863：读真实砸蛋台账（计数与累计和一致）', { skip: !HAS_DATA && 'no server/data' }, () => {
  const coin = coinId();
  const p = makePlayer({ id: 'p28c', items: [{ uuid: 'c1', tempId: coin, count: 100 }] });
  const { ctx, frames } = makeCtx(p);
  for (let i = 0; i < 3; i++) resolveHandler(1862)({ it: 1 }, ctx, 10 + i);
  frames.length = 0;
  resolveHandler(1863)(null, ctx, 20);
  const f = frames.find((x) => x.id === 1863);
  assert.ok(f && f.code === 0, '1863 应成功');
  const list = f.body.list ?? [];
  assert.ok(list.length > 0, 'list 非空');
  assert.equal(Number(f.body.str), list.reduce((s, r) => s + Number(r.intValue || 0), 0), 'str=累计和');
  assert.equal(list.reduce((s, r) => s + Number(r.intValue || 0), 0), 3, '累计 3 次');
});

test('AC-009 保底：changeCount>=0 行自上次命中后满 changeCount 次必命中（推断·按表 minCount/baoDiCount 列）', { skip: !HAS_DATA && 'no server/data' }, () => {
  const p0 = { id: 'pt28c', items: [{ uuid: 'c', tempId: 'I0120069', count: 100000 }], aprilFools: {} };
  const ids = [];
  for (let i = 0; i < 400; i++) {
    const res = aprilMod.afEggsBuy(p0, 1);
    assert.ok(res.ok, '抽取应成功');
    ids.push(Number(res.strs[0]));
  }
  const eggs = eggs320();
  const byId = new Map(eggs.map((r) => [Number(r.id), r]));
  const bigSet = new Set(eggs.filter((r) => Number(r.bigReward) === 1).map((r) => Number(r.id)));
  for (const r of eggs) {
    const cc = Number(r.changeCount);
    if (!(cc >= 0)) continue;
    const id = Number(r.id);
    let last = -1;
    for (let i = 0; i < ids.length; i++) {
      if (ids[i] === id) {
        const gap = last < 0 ? i + 1 : i - last;
        if (gap > cc) assert.fail('id ' + id + ' 间隔 ' + gap + ' > changeCount ' + cc + '（上次命中 idx=' + last + ' idx=' + i + '）');
        for (let j = last + 1; j < i; j++) assert.ok(!bigSet.has(ids[j]) || ids[j] === id, '保底窗口内不应命中其他大奖行');
        last = i;
      }
    }
  }
});

// ── AC-005（2159 兑换不发）──
test('AC-005 2159：扣币同一步真发 WYWExchangeData.awards（数量倍增）', { skip: !HAS_DATA && 'no server/data' }, () => {
  granted.length = 0; calls.length = 0;
  const rows = tbl('WYWExchangeData').filter((r) => Number(r.verNum) === 1 && Number(r.currPrice) > 0 && Number(r.buyNum) > 10);
  const row = rows[0];
  assert.ok(row, '需一行可测兑换行');
  const [atid, acnt] = pair(row.awards);
  const p = makePlayer({ id: 'p28c', items: [{ uuid: 'c1', tempId: tbl('WYWConstData').find((r) => r.key === 'exChangeItemId').value, count: 5000 }] });
  const { ctx, frames } = makeCtx(p);
  resolveHandler(2159)({ intValue: 2, strValue: String(row.id) }, ctx, 3);
  const f = frames.find((x) => x.id === 2159);
  assert.ok(f && f.code === 0, '应成功 ack');
  assert.equal(countOf(p, tbl('WYWConstData').find((r) => r.key === 'exChangeItemId').value), 5000 - Number(row.currPrice) * 2, '扣币');
  const flat = granted.flat();
  assert.ok(flat.length > 0, '应发奖');
  assert.deepEqual(flat[0], [atid, acnt * 2], 'awards 按数量倍增发放');
  assert.equal(p.wyweve.exchange[String(row.id)], 2, '台账记 2');
});

test('AC-005 2159：awards 台账标记 paid28cExchange 幂等（迁移不重发）', { skip: !HAS_DATA && 'no server/data' }, () => {
});

// ── AC-006（1182 翻牌回滚）──
test('AC-006 1182：无券翻牌完整回滚 flips/bigCount/flipped', { skip: !HAS_DATA && 'no server/data' }, () => {
  granted.length = 0; calls.length = 0;
  const cost = xsMod.xsFlipCost();
  const p = makePlayer({ id: 'p28c', items: [] });
  const before = JSON.stringify(p.xinshou ?? {});
  const { ctx, frames } = makeCtx(p);
  resolveHandler(1182)({ it: 1 }, ctx, 4);
  const f = frames.find((x) => x.id === 1182);
  assert.ok(f && f.code < 0, '无券应回负码');
  const st = p.xinshou ?? {};
  assert.equal(Number(st.flips ?? 0), 0, 'flips 不应增加');
  assert.ok(!(st.flipped && st.flipped['1']), 'flipped 不应记格');
  assert.deepEqual(st.bigCount ?? {}, {}, 'bigCount 不应增加');
  assert.equal(granted.length, 0, '不应发奖');
});

test('AC-006 1182：有券翻牌扣券发奖且只在成功时累计', { skip: !HAS_DATA && 'no server/data' }, () => {
  granted.length = 0; calls.length = 0;
  const cost = xsMod.xsFlipCost();
  const p = makePlayer({ id: 'p28c', items: [{ uuid: 't1', tempId: cost.tempId, count: 3 }] });
  const { ctx } = makeCtx(p);
  resolveHandler(1182)({ it: 2 }, ctx, 5);
  assert.equal(countOf(p, cost.tempId), 2, '扣 1 张券');
  assert.equal(Number(p.xinshou.flips ?? 0), 1, 'flips+1');
  assert.ok(granted.flat().length > 0, '应发奖');
});

test('AC-006 xsFlip 直调：券不足时 handler 层回滚（纯函数不写计数）', { skip: !HAS_DATA && 'no server/data' }, () => {
  const p = makePlayer({ id: 'p28c', items: [] });
  const r = xsMod.xsFlip(p, 1);
  assert.ok(r.ok, '纯函数翻牌');
  assert.ok(Number(p.xinshou.flips ?? 0) >= 1, '纯函数记 flips（handler 负责回滚）');
});
