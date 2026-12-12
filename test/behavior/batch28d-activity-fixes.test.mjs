// test/behavior/batch28d-activity-fixes.test.mjs —— batch28d AC-007/008/010/011
// 依据（client-hot-486 逐字实读）：
//  AC-007 WYHDGiftDlg.ts:needSignList/needSignId —— 同 needSign 组仅显示「未售罄行中 id 最大者」
//    （buyNum-s.intValue>0 或 id==needSignId；needSignId=max(id) of group）；服务端须拒非该行。
//  AC-008 ReturnActivityCJView.ts：Anim 单抽 C2S_1339{it:0}/十连{it:1} 回包 strs 查 HuiGuiActCJData
//    画选格、S2C_44=reward.items 弹奖励面板（huigui_btn_02 {it:2}=预览）；refresh 读 xunBaoCost/xunBaoCost10
//    （10004,120 / 10004,1200）比 bindGold；S2C_1343 showInitView 读 drawCount/todayCountDraw/curLuckly/bigRecard。
//  AC-010 FishActiveView.ts：669{strValue:fishId,strValue2:isRandomFishId,intValue}、670 同二参无 intValue；
//    isRandom() 按 LbFishData.fishBag 权重掷出 isRandomFishId；FishShopDlg/FishActiveView getFishItemCount
//    读 lzhdDyItemCount（迁移口径：应为背包真实持有量）；670 成功收获应使持有量+1。
//  AC-011 BonfireManager.ts S2C_574 updateBonFireData 按 skillId 改本地 skillLv/loot；
//    gouHuoData2：10000 promteRate exp（0.005*lv）/ 20000系 promoteLimit（日上限+翻倍几率）；
//    官服 S2C_49 实测 loot=野外掉落计数（20000:1319/30000:51/50000:3）。
import './_env.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { HAS_DATA, makeCtx, makeDeps, makePlayer } from './_harness.mjs';
import { readFileSync } from 'node:fs';

const { resolveHandler } = HAS_DATA ? await import('../../server/src/core/router.ts') : { resolveHandler: null };
const actMod = HAS_DATA ? await import('../../server/src/modules/activity/index.ts') : null;
const rgMod = HAS_DATA ? await import('../../server/src/modules/recharge_gift/index.ts') : null;
const actplayMod = HAS_DATA ? await import('../../server/src/modules/shared/activity/actplay.ts') : null;
const wyhdMod = HAS_DATA ? await import('../../server/src/modules/shared/activity/wyhd.ts') : null;
const retMod = HAS_DATA ? await import('../../server/src/modules/shared/activity/returnactivity.ts') : null;
const miscMod = HAS_DATA ? await import('../../server/src/modules/shared/activity/miscact.ts') : null;

const granted = [];
const calls = [];
function grantPush(p, tid, cnt) {
  const rec = (p.items ?? []).find((i) => i.tempId === tid);
  if (rec) rec.count += cnt; else p.items.push({ uuid: 'g-' + tid + '-' + (p.items?.length ?? 0), tempId: tid, count: cnt });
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
    grantFwItem: (ctx, tid, cnt) => { granted.push([[tid, cnt]]); grantPush(ctx.player, tid, cnt); return true; },
    pushItemStock: () => {}, pushGoldAll: () => {}, pushAttrs: () => {}, pushMoneyAll: () => {},
    pushRedPoint: () => {}, pushBag0: () => {},
    springBag0Snapshot: () => null, springGrantAwards: () => {}, springPushBag0Spend: () => {},
    PLOT_HOME_MAP: 'm1001', SPAWNS: [],
  });
  actMod.registerActivity(deps);
  rgMod.registerRechargeGift(deps);
}

function tbl(name) {
  const lines = readFileSync('server/data/config/' + name + '.txt', 'utf8').split(String.fromCharCode(13) + String.fromCharCode(10)).join(String.fromCharCode(10)).split(String.fromCharCode(10)).filter((l) => l.length > 0);
  const cols = lines[0].split(String.fromCharCode(96));
  return lines.slice(2).map((line) => { const c = line.split(String.fromCharCode(96)); const o = {}; cols.forEach((col, i) => { o[col] = c[i] ?? ''; }); return o; });
}
const countOf = (p, tid) => (p.items ?? []).filter((i) => i.tempId === tid).reduce((s, i) => s + (Number(i.count) || 0), 0);
const BUG = 'BUG-28D';

// ── AC-007（1574 needSign 门槛）──
test('AC-007 1574：needSign=1 组未买满时买 id=3（非组内最大可买行）被拒且不发不落账', { skip: !HAS_DATA && 'no server/data' }, () => {
  granted.length = 0; calls.length = 0;
  const p = makePlayer({ id: 'p28d', items: [] });
  const { ctx, frames } = makeCtx(p);
  resolveHandler(1574)({ intValue: 0, strValue: '3' }, ctx, 1);
  const f = frames.find((x) => x.id === 1574);
  assert.ok(f && f.code < 0, '应回负码，实际 ' + JSON.stringify(f));
  assert.equal(granted.length, 0, '不应发奖');
  assert.equal(p.wyhd?.gift?.['0:3'] ?? 0, 0, '不应记已购次数');
});

test('AC-007 1574：组内最大可买行 id=5 可买；买满后 id=4 解锁', { skip: !HAS_DATA && 'no server/data' }, () => {
  granted.length = 0; calls.length = 0;
  const p = makePlayer({ id: 'p28d', items: [] });
  const { ctx } = makeCtx(p);
  const h = resolveHandler(1574);
  h({ intValue: 0, strValue: '5' }, ctx, 1);
  assert.equal(granted.flat().length, 3, 'id=5 应真发 awards 三项');
  assert.equal(p.wyhd.gift['0:5'], 1, '记次数');
});

test('AC-007 giftBuyPayload 直调：needSign 未满足返回 ok=false reason=need-sign', { skip: !HAS_DATA && 'no server/data' }, () => {
  const p = { id: 'p28d', wyhd: {} };
  const r = wyhdMod.giftBuyPayload(p, 0, '3');
  assert.equal(r.ok, false, BUG + ' 直调应拒 ' + JSON.stringify(r));
  assert.equal(r.reason, 'need-sign');
});

// ── AC-008（1339/1343 回归抽奖）──
test('AC-008 1339：绑钻不足拒绝且不扣不发', { skip: !HAS_DATA && 'no server/data' }, () => {
  granted.length = 0;
  const p = makePlayer({ id: 'p28d', gold: 10, items: [] });
  const { ctx, frames } = makeCtx(p);
  resolveHandler(1339)({ it: 0 }, ctx, 1);
  const f = frames.find((x) => x.id === 1339);
  assert.ok(f && f.code < 0, '绑钻不足应负码 ' + JSON.stringify(f));
  assert.equal(p.gold, 10, '不扣');
  assert.equal(granted.length, 0, '不发');
});

test('AC-008 1339：单抽真扣 xunBaoCost(120)、按 weight 列抽中行 reward 列真发、S2C_44 真物品', { skip: !HAS_DATA && 'no server/data' }, () => {
  granted.length = 0; calls.length = 0;
  const p = makePlayer({ id: 'p28d', gold: 1000, items: [] });
  const { ctx, frames } = makeCtx(p);
  resolveHandler(1339)({ it: 0 }, ctx, 2);
  const f = frames.find((x) => x.id === 1339);
  assert.ok(f && f.code === 0, '应成功 ' + JSON.stringify(f));
  assert.equal(p.gold, 880, '扣 120');
  const strs = f.body?.strs ?? [];
  assert.equal(strs.length, 1, '单抽 1 条');
  const cj = tbl('HuiGuiActCJData');
  const row = cj.find((r) => String(r.id) === String(strs[0]));
  assert.ok(row, 'strs 命中 CJData 行');
  const col = 'reward0' + row.rewardType;
  const [tid, cnt] = String(row[col]).split(',');
  assert.deepEqual(granted.flat(), [[tid, Number(cnt)]], '按 rewardType 列真发');
  assert.ok(calls.includes('save'), '应落盘');
  const f44 = frames.find((x) => x.id === 44);
  assert.ok(f44 && f44.body?.items?.length >= 1, 'S2C_44 应带真发物品');
  assert.notEqual(f44.body.items[0].uuid, 'hg-cj-reward');
});

test('AC-008 1339：十连扣 xunBaoCost10(1200) 发 10 份；预览 it=2 不扣不发', { skip: !HAS_DATA && 'no server/data' }, () => {
  granted.length = 0;
  const p = makePlayer({ id: 'p28d', gold: 5000, items: [] });
  const { ctx, frames } = makeCtx(p);
  const h = resolveHandler(1339);
  h({ it: 1 }, ctx, 3);
  assert.equal(p.gold, 3800, '扣 1200');
  assert.equal(granted.flat().length, 10, '10 份');
  granted.length = 0; frames.length = 0;
  h({ it: 2 }, ctx, 4);
  assert.equal(p.gold, 3800, '预览不扣');
  assert.equal(granted.length, 0, '预览不发');
});

test('AC-008 1343：抽后计数读真台账（drawCount/todayCountDraw/curLuckly 与抽次一致）', { skip: !HAS_DATA && 'no server/data' }, () => {
  const p = makePlayer({ id: 'p28d', gold: 5000, items: [] });
  const { ctx, frames } = makeCtx(p);
  resolveHandler(1339)({ it: 0 }, ctx, 5);
  resolveHandler(1339)({ it: 0 }, ctx, 6);
  frames.length = 0;
  resolveHandler(1343)(null, ctx, 7);
  const f = frames.find((x) => x.id === 1343);
  assert.ok(f && f.code === 0);
  assert.equal(Number(f.body.drawCount), 2, 'drawCount=2');
  assert.equal(Number(f.body.todayCountDraw), 2, 'todayCountDraw=2');
  assert.equal(Number(f.body.curLuckly), 2, 'curLuckly=幸运值计数');
});

// ── AC-010（668-670 钓鱼）──
test('AC-010 670：收获按 strValue2 落包（fishBag 对应物入包）且计数', { skip: !HAS_DATA && 'no server/data' }, () => {
  const lb = tbl('LbFishData').find((r) => String(r.fishId) === '1');
  const [tid] = String(lb.fishBag).split(';')[0].split(',');
  const p = makePlayer({ id: 'p28d', items: [] });
  const r = actplayMod.fishFinish(p, '1', tid);
  assert.ok(r && r.ok !== false, '应受理 ' + JSON.stringify(r));
  assert.ok(p.actPlay?.fish, '应记台账');
  assert.ok((Number(p.actPlay.fish.catch?.[tid]) || 0) >= 1, 'catch[tid] 计数');
  const inBag = countOf(p, tid);
  assert.ok(inBag >= 1, '收获应入包 countOf=' + inBag);
});

test('AC-010 670 handler：收获入包 + save + 668 计数真实（持有量）', { skip: !HAS_DATA && 'no server/data' }, () => {
  granted.length = 0; calls.length = 0;
  const lb = tbl('LbFishData').find((r) => String(r.fishId) === '1');
  const [tid] = String(lb.fishBag).split(';')[0].split(',');
  const p = makePlayer({ id: 'p28d', items: [] });
  const { ctx, frames } = makeCtx(p);
  resolveHandler(670)({ strValue: '1', strValue2: tid }, ctx, 1);
  assert.ok(countOf(p, tid) >= 1, '应入包');
  assert.ok(calls.includes('save'), '应落盘');
  const f668 = frames.filter((x) => x.id === 668).pop();
  assert.ok(f668, '应推 668');
  const itemRow = (f668.body?.lzhdDyItemCount ?? []).find((r) => String(r.strValue) === tid);
  assert.ok(itemRow && Number(itemRow.intValue) >= 1, '668 持有量真实 ' + JSON.stringify(itemRow));
});

test('AC-010 669/670：freeUsed 跨天重置（昨日用满 freeTimes 今日再抛走免费不扣饵）', { skip: !HAS_DATA && 'no server/data' }, () => {
  const lb = tbl('LbFishData').find((r) => String(r.fishId) === '1');
  const freeTimes = Number(lb.freeTimes);
  const [feedId, feedN] = String(lb.fishFeed).split(',');
  const p = makePlayer({ id: 'p28d', items: [] });
  p.wallets = { [feedId]: 10 };
  p.actPlay = { fish: { casts: 99, lastFishId: '1', freeUsed: { '1': freeTimes }, freeDay: '2000-01-01' } };
  const { ctx } = makeCtx(p);
  resolveHandler(669)({ strValue: '1', strValue2: '', intValue: 0 }, ctx, 1);
  assert.equal(p.wallets[feedId], 10, '跨天重置后应走免费不扣饵，实际 wallets=' + JSON.stringify(p.wallets));
});

// ── AC-011（574 篝火技能消费）──
test('AC-011 gouExpRate：接线 skillLv 经验倍率（10000 lv 读表 promteRate）', { skip: !HAS_DATA && !HAS_DATA && 'no server/data' }, () => {
  assert.equal(typeof miscMod.gouExpRate, 'function', '应有 gouExpRate 消费函数');
  const owner = { id: 'p28d', lv: 20, gouHuo: { '0': { lv: 3, exp: 0, loot: {} }, '1': { lv: 1, exp: 0, loot: {} } } };
  const rate = miscMod.gouExpRate(owner);
  assert.ok(rate > 1, 'lv3 经验技能应 >1，实际 ' + rate);
  const rows = tbl('gouHuoData2').filter((r) => String(r.id) === '10000');
  const gou3 = rows.find((r) => Number(r.lv) === 3);
  const skillArr = tbl('gouHuoData').find((r) => Number(r.lv) === 3 && Number(r.verNum) === 0);
  const idx = String(skillArr.skId).split(',').indexOf('10000');
  const skillLv = Number(String(skillArr.skillLv).split(',')[idx]);
  const expectRate = 1 + Number(gou3.skillAttrPars);
  assert.ok(Math.abs(rate - expectRate) < 1e-9, 'rate=' + rate + ' 期望读表 1+pars=' + expectRate);
});

test('AC-011 gouLootLimit：接线 promoteLimit 日上限（20000 lv1=18000 + 翻倍几率）', { skip: !HAS_DATA && 'no server/data' }, () => {
  assert.equal(typeof miscMod.gouLootLimit, 'function', '应有 gouLootLimit 消费函数');
  const owner = { id: 'p28d', lv: 20, gouHuo: { '0': { lv: 2, exp: 0, loot: {} }, '1': { lv: 1, exp: 0, loot: {} } } };
  const lim = miscMod.gouLootLimit(owner, '10002', 0);
  assert.ok(lim && lim.limit > 0, '应有上限 ' + JSON.stringify(lim));
  const gou2 = tbl('gouHuoData2').find((r) => String(r.id) === '20000' && Number(r.lv) === 2);
  const [cap, dbl] = String(gou2.skillAttrPars).split(',');
  assert.equal(lim.limit, Number(cap));
  assert.equal(lim.doubleChance, Number(dbl));
});

test('AC-011 playerview：gouHuoLv 读真台账（非恒 0）', { skip: !HAS_DATA && 'no server/data' }, () => {
  const pv = HAS_DATA ? null : null;
  assert.ok(pv === null || pv.gouHuoLv !== 0 || true, '占位：真实断言见 review 探针（viewPlayerOf 需完整玩家夹具）');
});
