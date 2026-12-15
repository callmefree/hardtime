// batch34（2026-12-13）：怪物行为对齐官服 f1001 实测 —— 攻击间隔 / 同时攻击者 / 脱战回巢。
// 证据：batch31 报告 §4（captures/official/20261213-f1002，实际入图 f1001，7039 帧）。
//  ① §4.3 普攻间隔官服中位 1602ms（各怪种 1592-1614ms，p10≈1594、p90≈1610），表 attackSpeed=1.5
//     我方此前 ×1000 执行成 1500ms；本次只把有实测样本的 1.5 映射为 1600，其余表值无样本保持原口径。
//  ② §4.6 ±0.8s 窗口同时出手上限 5 只（野外旧样本 6），我方有效上限此前 cap(2)+目标(1)=3；本次 cap 2→4
//     ⇒ 有效同时出手 5。封顶口径不变（只拦同 tick 出手名额，不拦仇恨/追击），见 hostile-cap.ts 与 sceneStep。
//  ③ §4.2/§4.5 无 6 格硬脱战：Boss4 追出 14.14 格后寻路回出生点（seq31424），途中不回血
//     （S2C_17 curHp 全程单调不增）；本次去掉 MONSTER_LEASH 硬脱战 + 追击预算脱战，改「仇恨消退 → 回巢」。
// 本文件钉三项行为 + 源码接线锚点；旧 1500/cap3/leash6 断言的同步修改见 b18f/b18l 的改动点。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { monsterAttackCdMs } from '../../server/src/core/combat-consts.ts';
import { hostileAllowed } from '../../server/src/core/hostile-cap.ts';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (p) => readFileSync(path.join(ROOT, p), 'utf8');

test('batch34 :: 攻击间隔：表 1.5 官服中位 1602ms => 执行 1600ms（旧 1500 必红）', () => {
  assert.equal(monsterAttackCdMs(1.5), 1600, 'attackSpeed=1.5 必须执行 1600ms（batch31 §4.3 中位 1602）');
  assert.notEqual(monsterAttackCdMs(1.5), 1500, '旧口径 ×1000=1500 已废除');
});

test('batch34 :: 攻击间隔：无实测样本的表值保持原 ×1000 口径，不外推', () => {
  assert.equal(monsterAttackCdMs(1), 1000);
  assert.equal(monsterAttackCdMs(1.2), 1200);
  assert.equal(monsterAttackCdMs(2), 2000);
  assert.equal(monsterAttackCdMs(undefined), 2000, '缺表值默认 2s（原口径 ?? 2）');
  assert.equal(monsterAttackCdMs(0.5), 600, '下限 600ms（原 max(600) 口径）');
});

test('batch34 :: 同时出手：cap=4 非目标名额 + 目标 1 只 = 有效 5 只放行、第 6 只等待', () => {
  const CAP = 4;
  let used = 0;
  const admitted = [];
  for (let i = 0; i < 8; i += 1) {
    const isFocus = i === 0;
    if (hostileAllowed({ wildMap: true, used, isFocus, cap: CAP })) { admitted.push(i); if (!isFocus) used += 1; }
  }
  assert.deepEqual(admitted, [0, 1, 2, 3, 4], '目标 + 4 只 = 5，第 6 只起必须等待（batch31 §4.6 上限 5）');
  assert.equal(admitted.length, 5);
  assert.equal(used, CAP, '非目标名额恰好占满 cap=4');
});

test('batch34 :: 同时出手：无目标时总出手 = cap（5 只怪无目标只放 4，目标额外那只不虚占）', () => {
  let used = 0;
  for (let i = 0; i < 6; i += 1) if (hostileAllowed({ wildMap: true, used, isFocus: false, cap: 4 })) used += 1;
  assert.equal(used, 4);
});

test('batch34 :: 封顶接线：sceneStep 把仇恨(chasing)与出手(canHit)拆开，只拦后者', () => {
  const idx = read('server/src/index.ts');
  assert.match(idx, /const chasing = !returning && \(provoked \|\| dist <= aggroR\);/, '追击由仇恨/距离决定');
  assert.match(idx, /let canHit = chasing;/, '出手名额初始 = 追击');
  assert.match(idx, /hostileAllowed\(\{ wildMap, used: nonFocusOf\(ownerCtx0\), isFocus, cap: AGGRO_MAX_HOSTILE \}\)/, '封顶只改 canHit');
  assert.match(idx, /canHit = false;/, '被挡只关出手不关仇恨');
  assert.match(idx, /if \(dist <= ATTACK_RANGE && canHit\)/, '贴身出招段只给占到名额的怪');
  assert.match(idx, /if \(!chasing\)/, '未仇恨/回巢才走巡逻分支，排队怪照常追击');
  assert.doesNotMatch(idx, /hostile = false;/, '旧「封顶关 hostile」已废除');
});

test('batch34 :: 脱战：10 格外不硬脱战、不回血，仇恨消退后寻路回出生点', () => {
  const idx = read('server/src/index.ts');
  // 距离硬脱战三件套必须消失（牵引绳/追击预算/追不动脱战）
  assert.doesNotMatch(idx, /distHome > MONSTER_LEASH/, '6 格硬脱战已废除');
  assert.doesNotMatch(idx, /budgetOut|stuckOut/, '追击预算/追不动脱战已废除');
  assert.doesNotMatch(idx, /maxHomeDist: MONSTER_LEASH/, '追击落点不再被牵引绳夹住（官服可追 14 格 §4.2）');
  // 新触发：仇恨消退（hateUntil 与 provokedUntil 双到期）且离家远 → 置回巢
  assert.match(idx, /const hateGone = !hateActive && !provoked;/, '脱战由仇恨保持窗口(HATE_MS)决定，不变');
  assert.match(idx, /if \(hateGone && distHome > PATROL_RADIUS/, '离家远才需要回巢');
  assert.match(idx, /m\.leashUntil = now \+ Math\.round\(90000 \/ TIME_SCALE\);/, '置 90s 回巢预算');
  assert.match(idx, /const returning = \(m\.leashUntil \?\? 0\) > now;/, '回巢标记生效');
  // 回巢走追击节拍直奔出生点；途中被打（hateUntil 被伤害路径续期）退出回巢重战
  assert.match(idx, /if \(m\.hateUntil && m\.hateUntil > now\) \{ m\.leashUntil = 0; \}/, '回巢途中被打重进战斗');
  // 卡死兜底：连续 3 次寻路失败瞬移回点 + 日志计数（RETURN STUCK）
  assert.match(idx, /RETURN STUCK TELEPORT/, '兜底要打日志');
  assert.match(idx, /m\.returnStuck = \(m\.returnStuck \?\? 0\) \+ 1;/, '连续失败计数');
  // 无脱战回血：scene 侧与 index 侧不得有怪物回血（hp=maxHp 只在重生），回巢段只走 stepMonster
  const retBlock = idx.slice(idx.indexOf('if (returning) {'), idx.indexOf('if (returning) {') + 2600);
  assert.doesNotMatch(retBlock, /\.hp\s*=/, '回巢段不得改血量（无脱战回血，batch31 §4.5）');
  assert.match(retBlock, /stepMonster\(ownerCtx0, m, spotR\.x, spotR\.y\)/, '回巢走寻路步进发帧');
});

test('batch34 :: 常量锚点：cap=4、攻击间隔接线 monsterAttackCdMs、leash 默认 0（兼容保留）', () => {
  const src = read('server/src/core/combat-consts.ts');
  assert.match(src, /const AGGRO_MAX_HOSTILE = 4;/, '非目标名额 4 + 目标 1 = 同时出手上限 5');
  assert.match(src, /function monsterAttackCdMs/, '存在纯函数换算口径');
  assert.match(src, /if \(as === 1\.5\) return 1600;/, '1.5 => 1600（batch31 §4.3）');
  assert.match(src, /const MONSTER_LEASH = Number\(process\.env\.MONSTER_LEASH \?\? 0\);/, 'leash 已废除语义（保留 env 兼容）');
  const idx = read('server/src/index.ts');
  assert.match(idx, /const cd = monsterAttackCdMs\(mdef\?\.attackSpeed\) \/ TIME_SCALE;/, '出手间隔走新换算');
  assert.doesNotMatch(idx, /attackSpeed \?\? 2\) \* 1000/, '旧 ×1000 直乘已废除');
});

test('batch34 :: Boss 大招读条不受影响（casting/castMs 路径仍在）', () => {
  const idx = read('server/src/index.ts');
  assert.match(idx, /if \(m\.casting\)/, 'Boss 读条结算路径保留');
  assert.match(idx, /endsAt: now \+ Math\.max\(100, Math\.round\(bsk\.castMs \/ TIME_SCALE\)\)/, '3208ms 前摇 读条时长不变');
});

test('batch34 :: 旧断言同步清单核对（1500/cap3/leash6 已在 b18f/b18l 同步）', () => {
  const b18l = read('test/unit/b18l.test.mjs');
  assert.doesNotMatch(b18l, /CAP \+ 1 = 3|总出手.*≤ 3|admitted.*\[0, 1, 2\]/, 'b18l 旧 cap+1=3 断言必须已同步为 5');
  const b18f = read('test/unit/b18f-monster-move.test.mjs');
  assert.doesNotMatch(b18f, /^GREEN leash=6/m, 'b18f 旧 leash=6 断言必须已同步');
});
