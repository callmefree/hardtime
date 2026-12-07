// test/behavior/b20d-bonfire-exp.test.mjs —— 第 20D 轮：篝火经验来源缺失（571 恒 -1 / 训练营全灰的根因之一）。
//
// 回归对象：
//   ① 官服证据（captures/official 六样本 S2C_49.gouHuoInfo）—— gouhuoLv=1、gouHuoExp 是 ConstantData.fireExp(5)
//      的整数倍：newbie 70 / s1 260 / 1948 240 / c1 260 ⇒ 官服经验随账号等级涨；
//      我方旧实现只有进程内 Map、exp 恒 0 ⇒ 客户端 BonfireManager.isCheckUpgrade(gouHuoExp > gouHuoData.exper=80)
//      永假、C2S_571 永远回 code=-1。
//   ② 客户端 BonfireManager.ts：S2C_571 只吃 code==0，S2C_573 的 it1 是**覆盖赋值**（必须发绝对值）。
//
// 本用例在旧代码上必红：旧代码没有 gouAddLevelExp / 没有 gouHuo 存档字段 / gouPayload 给 0。
import './_env.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { HAS_DATA, makeCtx, makeDeps, makePlayer } from './_harness.mjs';

const skip = !HAS_DATA ? 'no server/data' : false;
const M = HAS_DATA ? await import('../../server/src/modules/shared/activity/miscact.ts') : null;
const G = HAS_DATA ? await import('../../server/src/core/progress.ts') : null;
const { registerActivity } = HAS_DATA ? await import('../../server/src/modules/activity/index.ts') : { registerActivity: () => {} };
const { resolveHandler } = HAS_DATA ? await import('../../server/src/core/router.ts') : { resolveHandler: () => null };

// 注册一次即可：registerActivity 会把「升级 → 篝火经验 + S2C_573」钩子挂到 core/progress。
if (HAS_DATA) registerActivity(makeDeps({ world: { players: [], save: () => {} } }).deps);

test('20D :: 篝火经验步长取自 ConstantData.fireExp（官服值 5）', { skip }, () => {
  assert.equal(M.gouFireExp(), 5);
});

test('20D :: 老档回填 —— lv13 的经典页 gouHuoExp = 12 x 5 = 60（旧代码恒 0）', { skip }, () => {
  const p = makePlayer({ lv: 13 });
  const body = M.gouPayload(p, 0);
  assert.equal(body.gouhuoLv, 1);
  assert.equal(body.gouHuoExp, 60);
  // 回填写进记录（重启/重登不丢）
  assert.equal(p.gouHuo['0'].exp, 60);
  // TBC 页官服实测恒 0，不回填
  assert.equal(M.gouPayload(p, 1).gouHuoExp, 0);
  // 经典页技能 9 行（官服 S2C_49 实测 9 行：10000..60000 + 70000/80000/90000）
  assert.equal(body.gouhuoSkill.length, 9);
});

test('20D :: 升级即发篝火经验（gouAddLevelExp 绝对值 + 落存档）', { skip }, () => {
  const p = makePlayer({ lv: 13 });
  M.gouPayload(p, 0); // 触发回填 60
  assert.equal(M.gouAddLevelExp(p, 2), 70);
  assert.equal(p.gouHuo['0'].exp, 70);
  assert.equal(M.gouAddLevelExp(p, 0), -1, '0 级不发');
});

test('20D :: 升级帧序 —— applyLevelCaps 之后必须补一帧 S2C_573（it1=累计经验绝对值）', { skip }, () => {
  const p = makePlayer({ lv: 13 });
  M.gouPayload(p, 0); // 回填 60
  const { ctx, frames } = makeCtx(p);
  const before = G.maxExpOf(p.lv);
  p.exp = before - 1;
  const r = G.applyExp(p, 5);
  assert.equal(r.leveled, true);
  assert.equal(r.gained, 1);
  G.applyLevelCaps(ctx, p, r);
  const f573 = frames.filter((f) => f.id === 573);
  assert.equal(f573.length, 1, '升级必须推一帧 S2C_573');
  assert.equal(f573[0].body.it1, 65, '573.it1 是累计绝对值（60+5），客户端是覆盖赋值');
  assert.equal(f573[0].body.it2, 0, '573.it2 = verNum(经典页)');
});

test('20D :: C2S_571 经验不足仍按官服回 code=-1（负码空体）', { skip }, () => {
  const h = resolveHandler(571);
  assert.equal(typeof h, 'function');
  const p = makePlayer({ lv: 13 }); // 回填 60 < fireExp 表 lv1 的 exper=80
  const { ctx, frames } = makeCtx(p);
  h({ it: 0 }, ctx, 7);
  const f = frames.filter((x) => x.id === 571);
  assert.equal(f.length, 1);
  assert.equal(f[0].code, -1);
  assert.equal(f[0].body, null, '负码必须空体');
});

test('20D :: C2S_571 经验够时升级成功 —— GouHuoMsg(code=0) + 574 + 573', { skip }, () => {
  const h = resolveHandler(571);
  const p = makePlayer({ lv: 13 });
  M.gouPayload(p, 0);
  p.gouHuo['0'].exp = 100;
  const { ctx, frames } = makeCtx(p);
  h({ it: 0 }, ctx, 9);
  const f571 = frames.filter((x) => x.id === 571);
  assert.equal(f571.length, 1);
  assert.equal(f571[0].code, 0);
  assert.equal(f571[0].body.gouhuoLv, 2, '升一级');
  assert.ok(f571[0].body.gouhuoSkill.length >= 1, 'gouhuoSkill 必须非空（客户端无守卫读 length）');
  assert.ok(frames.some((x) => x.id === 574), '解锁技能要推 S2C_574');
  const f573 = frames.filter((x) => x.id === 573);
  assert.equal(f573.length, 1);
  assert.equal(f573[0].body.it1, 20, '100 - 80 = 20 剩余经验');
  assert.equal(p.gouHuo['0'].lv, 2, '等级落存档');
});