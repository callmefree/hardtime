// r369 Batch 19E（P0）：回蓝基线回归钉（19C 根因）。
//
// 背景（/workspace/.tmp/19c/report.md §4.1/§4.3）：playerTick 里的回蓝块是
//   `const baseAt = ctx.mpAt ?? now` —— **只读不写**；而 ctx.mpAt 只有两个分支会写：
//   ① steps>0（要先有基线才可能成立）、② else-if「满蓝」。玩家 tick 在登录 +2s 才起，
//   登录后 2s 内施法把蓝打空（v01 实测 0.71s 就放了第一个技能、6 次技能共 1000 = maxMp）
//   ⇒ 首个 tick 时 mp < maxMp 且 mpAt 仍是 undefined ⇒ steps 恒 0 ⇒ currMp 永久 0
//   ⇒ 客户端 SkillConditionChecker.checkExpend 拦住所有主动技能 ⇒ 4 分钟只剩普攻 60000001。
//
// 本文件钉四件事：
//   ① 无基线时第一次结算必须**返回并落** mpAt（坏样本：把「只读不写」的旧语义写回去 ⇒ 同一条断言必红）；
//   ② 有基线后按 7.5%/s 步进（maxMp=1000 ⇒ 每秒 +75），蓝打空 3s 后能回到 200（神圣打击 expend）；
//   ③ mpAt 只推进**已结算的整秒**，余量留给下一帧（与旧实现逐字同口径，防有人顺手改成「每帧清基线」）；
//   ④ 源码守卫：index.ts 必须走 core/mpregen.ts，且不再出现只读不写的旧行。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { MP_REGEN_RATE, mpRegenStep } from '../../server/src/core/mpregen.ts';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (p) => readFileSync(path.join(ROOT, p), 'utf8');
const T0 = 1_700_000_000_000;

/** 19C 的旧实现逐字复刻（坏样本）：只读 mpAt，从不建立基线。 */
function legacyTick(ctx, now, timeScale = 1) {
  if (ctx.mp < ctx.maxMp) {
    const baseAt = ctx.mpAt ?? now;
    const steps = Math.floor(((now - baseAt) * timeScale) / 1000);
    if (steps > 0) {
      const perSec = Math.max(1, Math.round(ctx.maxMp * 0.075));
      ctx.mp = Math.min(ctx.maxMp, ctx.mp + steps * perSec);
      ctx.mpAt = baseAt + Math.round((steps * 1000) / timeScale);
    }
  } else if (ctx.mp >= ctx.maxMp) {
    ctx.mpAt = now;
  }
}

test('b19c :: 无基线首帧必须返回 now 作为 mpAt（旧实现 `?? now` 只读不写 ⇒ 必红）', () => {
  // 19C 现场：6 次技能把 1000 蓝打空，ctx.mpAt 从头到尾没有值。
  const first = mpRegenStep({ mp: 0, maxMp: 1000 }, T0, 1);
  assert.equal(first.steps, 0, '首帧没有可结算的整秒，steps=0 是对的');
  assert.equal(first.mpAt, T0, '无基线时必须把 now 返回给调用方回写（这就是「建立基线」）');
  assert.equal(first.perSec, 75, 'maxMp=1000 ⇒ 7.5%/s = 75/s');
  // 坏样本：同一输入喂给旧实现，跑完首帧 mpAt 仍然是 undefined ⇒ 下一帧 steps 仍是 0。
  const legacy = { mp: 0, maxMp: 1000 };
  legacyTick(legacy, T0);
  assert.equal(legacy.mpAt, undefined, '坏样本自证：旧实现首帧后依然没有基线');
  legacyTick(legacy, T0 + 5000);
  assert.equal(legacy.mp, 0, '坏样本自证：旧实现 5 秒后仍然 0 蓝（19C 的 4 分钟死锁就是这么来的）');
});

test('b19c :: 有基线后按 7.5%/s 回蓝（打空 3s 能凑够神圣打击的 200）', () => {
  let mp = 0;
  let mpAt = T0;
  const seq = [];
  for (let i = 1; i <= 3; i += 1) {
    const s = mpRegenStep({ mp, maxMp: 1000, mpAt }, T0 + i * 1000, 1);
    assert.equal(s.steps, 1, `第 ${i} 秒应结算 1 步`);
    mp = s.mp; mpAt = s.mpAt; seq.push(mp);
  }
  assert.deepEqual(seq, [75, 150, 225], '每整秒 +75（官服 20261123-1902 实测步长）');
  assert.ok(mp >= 200, '3 秒后 225 ≥ 200 ⇒ 神圣打击 60001001 的 expend 已满足，自动战斗能再放技能');
  // 坏样本：旧实现同一串时间点仍是 0（客户端 checkExpend 永远拦下技能）。
  const legacy = { mp: 0, maxMp: 1000 };
  for (let i = 1; i <= 3; i += 1) legacyTick(legacy, T0 + i * 1000);
  assert.equal(legacy.mp, 0, '坏样本自证：旧实现 3 秒后仍 0 蓝');
});

test('b19c :: mpAt 只推进已结算整秒（余量留给下一帧），满蓝时跟到 now', () => {
  const half = mpRegenStep({ mp: 0, maxMp: 1000, mpAt: T0 }, T0 + 1500, 1);
  assert.equal(half.steps, 1, '1.5s 只结算 1 整秒');
  assert.equal(half.mpAt, T0 + 1000, '基线推到 T0+1000，500ms 余量留到下一帧（不会吞掉也不重复给）');
  const cap = mpRegenStep({ mp: 1000, maxMp: 1000, mpAt: T0 - 60_000 }, T0, 1);
  assert.equal(cap.steps, 0, '满蓝不结算');
  assert.equal(cap.mp, 1000, '满蓝不溢出');
  assert.equal(cap.mpAt, T0, '满蓝时基线跟到 now（与旧 else-if 等价）');
  const full = mpRegenStep({ mp: 990, maxMp: 1000, mpAt: T0 }, T0 + 60_000, 1);
  assert.equal(full.mp, 1000, '长间隔封顶在 maxMp');
});

test('b19c :: 速率常量与 index.ts 接线守卫（旧写法禁止复现）', () => {
  assert.equal(MP_REGEN_RATE, 0.075, '官服 7.5%/s');
  const idx = read('server/src/index.ts');
  assert.ok(idx.includes('mpRegenStep'), 'playerTick 的回蓝必须走 core/mpregen.ts 的 mpRegenStep');
  assert.ok(idx.includes('ctx.mpAt = reg.mpAt'), '结算结果必须**无条件**回写基线（条件写回就是 19C 的根因）');
  assert.ok(!idx.includes('const baseAt = ctx.mpAt ?? now;'), '旧行「只读不写」的写法禁止复现');
  const auth = read('server/src/modules/auth/index.ts');
  assert.ok(auth.includes('ctx.mpAt = Date.now();'), '登录赋值处必须建立基线（19C P0 第二条）');
});
