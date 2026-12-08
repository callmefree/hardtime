// test/behavior/b20o-fate-signin.test.mjs —— 第 20O 轮：命运序章签到可无限领 / 棋盘没骰子也能投。
//
// 回归对象（官服抓包 captures/official/20261123-1902 的 S2C_1521 + client-hot/FateSigninView.ts）：
//   QDInfo.awards[].state：1 未到 / 2 今日可领 / 3 已领 / 6 漏签可补（官服原始帧 d1=6,d2=6,d3=2,d4..7=1）。
//   客户端 renderItem 只给 state==2 的档开按钮；state==6 显示补签按钮（看广告后发 1522 intValue=0）。
//
// 旧代码上本用例必红：
//   ① fateSigninClaim 每领一次 signinDay+1、没有日期闸门 ⇒ 同一天连点 7 次把 7 天全领完
//      （v01 用户「签到可以不受限制直接领取完成」）；
//   ② 1524 没有骰子也回 code=0 ⇒ 任何人都能无限投掷（棋盘次数形同虚设）。
import './_env.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { HAS_DATA, makeCtx, makeDeps, makePlayer } from './_harness.mjs';

const skip = !HAS_DATA ? 'no server/data' : false;
const F = HAS_DATA ? await import('../../server/src/modules/shared/activity/fate.ts') : null;
const { registerActivity } = HAS_DATA ? await import('../../server/src/modules/activity/index.ts') : { registerActivity: () => {} };
const { resolveHandler } = HAS_DATA ? await import('../../server/src/core/router.ts') : { resolveHandler: () => null };

/** 把 grantSignItems / consumeItems 做成真动作（proxy 兜底是 no-op，测不出「真扣真发」）。 */
function grant(p, tempId, count) {
  const it = (p.items ?? []).find((i) => i.tempId === tempId);
  if (it) it.count += count; else (p.items ??= []).push({ tempId, count });
}
const { deps } = makeDeps({
  world: { players: [], save: () => {} },
  grantSignItems: (_ctx, p, body) => { for (const [t, n] of body?.items ?? []) grant(p, t, n); },
  springGrantAwards: (ctx, list) => { for (const g of list ?? []) grant(ctx.player, g.tempId, g.count); return []; },
  consumeItems: (p, cost) => {
    for (const c of cost ?? []) {
      const it = (p.items ?? []).find((i) => i.tempId === c.tempId);
      if (!it || it.count < c.count) return false;
      it.count -= c.count;
    }
    return true;
  },
  pushItemStock: () => {},
});
if (HAS_DATA) registerActivity(deps);

const fresh = () => { const p = makePlayer({ lv: 30 }); p.fate = undefined; F.fateStateOf(p); return p; };

test('20O :: 1521 四态编码与官服抓包同形', { skip }, () => {
  const p = fresh();
  const q = F.fateSigninPayload(p);
  assert.equal(q.awards.length, 7);
  assert.equal(q.awards[0].state, 2, '首日今日可领（旧实现恒 2，但其余档错成 5）');
  assert.ok(q.awards.slice(1).every((a) => a.state === 1), '未来档必须 state=1（官服 20261123-1902）');
  assert.equal(q.loginDays, 0, 'loginDays = 已签天数');
  assert.equal(q.difday, undefined, '官服 wire 没有 difday');
});

test('20O :: 同日连点 7 次只能领 1 次（无限领漏洞回归）', { skip }, () => {
  const p = fresh();
  const h = resolveHandler(1522);
  assert.equal(typeof h, 'function');
  const { ctx, frames } = makeCtx(p);
  for (const id of ['1', '2', '3', '4', '5', '6', '7']) h({ strValue: id }, ctx, 1);
  const ok = frames.filter((f) => f.id === 1522 && f.code === 0);
  const bad = frames.filter((f) => f.id === 1522 && f.code === -1);
  assert.equal(ok.length, 1, '同一天只能成功一档');
  assert.equal(bad.length, 6, '其余 6 档必须 code=-1（客户端 getPanelReward 只判 code）');
  assert.deepEqual(p.fate.signinClaimed, ['1']);
  assert.equal(ok[0].body.strs[0], '1', 'strs 必须是签到表 id（客户端拿它反查 item）');
});

test('20O :: 跨天出漏签档 6，补签成功且不占今日名额', { skip }, () => {
  const p = fresh();
  p.fate.signinAnchor = F.fateDayKey(new Date(Date.now() - 2 * 86400e3));
  const q = F.fateSigninPayload(p);
  assert.equal(q.awards[0].state, 6, '第 1 天漏签');
  assert.equal(q.awards[1].state, 6, '第 2 天漏签');
  assert.equal(q.awards[2].state, 2, '第 3 天今日可领');
  assert.equal(q.awards[3].state, 1, '第 4 天未到');
  const h = resolveHandler(1522);
  const { ctx } = makeCtx(p);
  h({ strValue: '2', intValue: 0 }, ctx, 2);
  assert.ok(p.fate.signinClaimed.includes('2'), '补签要记账');
  assert.equal(p.fate.signinLastDay, undefined, '补签不占今日正常签到名额');
  assert.equal(F.fateSigninPayload(p).awards[1].state, 3, '补签后变已领');
  h({ strValue: '3' }, ctx, 3);
  assert.ok(p.fate.signinClaimed.includes('3'), '补签后当天仍可正常签当日档');
});

test('20O :: 1524 没骰子回 -1、有骰子回 code=0 并扣材料', { skip }, () => {
  const h = resolveHandler(1524);
  const p = fresh();
  const c1 = makeCtx(p);
  h({ it: 1 }, c1.ctx, 11);
  assert.equal(c1.frames.filter((f) => f.id === 1524)[0].code, -1, '没骰子不能投掷（旧实现恒 0）');

  p.items = [{ tempId: 'I0120029', count: 1 }];
  const c2 = makeCtx(p);
  h({ it: 1 }, c2.ctx, 12);
  const f = c2.frames.filter((x) => x.id === 1524)[0];
  assert.equal(f.code, 0, '客户端只在 0==code 时播骰子动画');
  assert.equal(f.body.it, 1, 'it 必须是 diceType');
  assert.equal(p.items.find((i) => i.tempId === 'I0120029')?.count, 0, '投掷要扣骰子');

  const c3 = makeCtx(p);
  h({ it: 1 }, c3.ctx, 13);
  assert.equal(c3.frames.filter((x) => x.id === 1524)[0].code, -1, '扣完再投要拒绝');
});

test('20O :: 签到→骰子任务→投掷 链路（官方 FateChessboardRwData 第 1 行）', { skip }, () => {
  const p = fresh();
  const h1522 = resolveHandler(1522);
  const h1533 = resolveHandler(1533);
  const h1534 = resolveHandler(1534);
  const h1524 = resolveHandler(1524);
  const { ctx, frames } = makeCtx(p);
  h1522({ strValue: '1' }, ctx, 21);
  assert.ok(p.fate.signinClaimed.length === 1, '签到要先成功');
  h1533(null, ctx, 22);
  const task = frames.filter((f) => f.id === 1533).pop().body.robotTask.find((x) => String(x.id) === '1');
  assert.equal(task.status, 2, '每日签到任务可领');
  h1534({ strValue: '1' }, ctx, 23);
  h1524({ it: 1 }, ctx, 24);
  assert.equal(frames.filter((f) => f.id === 1524).pop().code, 0, '领到 I0120029 后能投掷');
});
