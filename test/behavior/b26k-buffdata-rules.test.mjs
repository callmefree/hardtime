// test/behavior/b26k-buffdata-rules.test.mjs —— Batch 26K: TC-027 BuffData 战斗规则字段覆盖
// 取证（client-hot-486/BuffManager.ts + Const.ts BUFFTAG/OTHER_BUFFTAG，server/data/config/BuffData.txt 1841 行）：
//  - pars[7]=EFFECT 驱动特效、pars[0..5]=MOVE/ATTACK/YINCANG/YINCHANG/FREEZE/SKILL 驱动客户端 net_disable_* 钳制；
//    cBuffType∈{2,3} 时钳制上限为 ∞（可叠加计数），否则 1。服务端此前 pars/cBuffType 零消费。
//  - counter=1 的 176 行（官服抓包 aszh/ryhj/itemRecoveryHp 帧实证 layer 恒 1、letfTime 全量刷新）⇒ 计时器型：续放只刷新不叠条目。
//  - count 默认 1、47 行 >1（10/20/30/50/99/100/99999 等）：客户端 MainBuffsView 仅展示 count；服务端无叠层上限。
//  - deleteMode 全表恒 0（真值表 vacuous），disperseIndex -1/1/2（964/746/131）：客户端零引用，服务端零消费；
//    唯一显式驱散技 10022 挥盾打击（skillPosition=单体 驱散，11 级）。通用驱散按 disperseIndex+causeType 结算。
import './_env.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { HAS_DATA, makeCtx, makePlayer } from './_harness.mjs';

if (!HAS_DATA) {
  test('b26k skip', { skip: 'need data' }, () => {});
} else {
  const sb = await import('../../server/src/core/skillbuff.ts');
  const SRC = (p) => readFileSync(new URL('../../' + p, import.meta.url), 'utf8');
  const idx = sb.buildBuffIndex(readFileSync(new URL('../../server/data/config/BuffData.txt', import.meta.url), 'utf8'));
  const row = (id) => idx.byId.get(id);

  test('TC-027 buildBuffIndex parses rule columns', () => {
    const emzh = row('emzh');
    assert.ok(emzh, 'emzh 行存在');
    assert.equal(emzh.counter, 1, 'emzh counter=1（计时器型，抓包 aszh/ryhj 同族）');
    assert.equal(emzh.disperseIndex, 1);
    assert.equal(emzh.count, 1);
    assert.equal(emzh.cBuffType, 3);
    assert.equal(emzh.deleteMode, 0, 'deleteMode 全表恒 0，缺失默认 0');
    assert.equal(emzh.pars.effect, 0, 'emzh pars 空（全 0 位掩码）'); assert.equal(emzh.parsRaw, '');
    const lh = row('lhzqDun');
    assert.equal(lh.pars.effect, 1, 'lhzqDun pars[7]=EFFECT'); assert.equal(lh.parsRaw, '0,0,0,0,0,0,0,1');
    assert.equal(row('nuji').count, 3, 'nuji count=3 叠层上限');
    assert.equal(row('sszf').counter, 0, 'sszf counter=0（非计时器型）');
    assert.equal(row('sszf').disperseIndex, -1, 'disperseIndex=-1 不可驱散');
  });

  test('TC-027 applyBuffStack: counter refreshes, count caps layers', () => {
    assert.equal(typeof sb.applyBuffStack, 'function', 'applyBuffStack 通用叠层函数须存在');
    // counter=1：续放刷新单条计时，层数恒 1（官服 aszh/ryhj 抓包 layer 恒 1）
    assert.deepEqual(sb.applyBuffStack(1, 1, 1), { layers: 1, refresh: true });
    // 叠层型 counter=0：层数 +1 至 count 上限，溢出保持上限
    assert.deepEqual(sb.applyBuffStack(0, 1, 3), { layers: 2, refresh: false });
    assert.deepEqual(sb.applyBuffStack(0, 3, 3), { layers: 3, refresh: false });
    // count<=0 视为无上限叠层（表内 shenbing_jianzhen count=-1）
    assert.deepEqual(sb.applyBuffStack(0, 2, -1), { layers: 3, refresh: false });
    // count 缺失默认 1：非 counter 型也封顶 1 层
    assert.deepEqual(sb.applyBuffStack(0, 1, 1), { layers: 1, refresh: false });
  });

  test('TC-027 disperseBuffs: by disperseIndex + causeType, generic', () => {
    assert.equal(typeof sb.disperseBuffs, 'function', 'disperseBuffs 通用驱散函数须存在');
    const rows = {
      debuff1: { tId: 'debuff1', causeType: '1', disperseIndex: 1 },
      debuff2: { tId: 'debuff2', causeType: '1', disperseIndex: 2 },
      buff1: { tId: 'buff1', causeType: '0', disperseIndex: 1 },
      locked: { tId: 'locked', causeType: '1', disperseIndex: -1 },
    };
    const entries = [{ tId: 'debuff1' }, { tId: 'buff1' }, { tId: 'debuff2' }, { tId: 'locked' }];
    const get = (t) => rows[t];
    assert.deepEqual(sb.disperseBuffs(entries, get, 1, 1).map((e) => e.tId), ['debuff1'], 'disperseIndex=1 打敌方减益');
    assert.deepEqual(sb.disperseBuffs(entries, get, 1, 2).map((e) => e.tId), ['debuff1', 'debuff2'], 'disperseIndex 等级 2 累积含 1 与 2');
    assert.deepEqual(sb.disperseBuffs(entries, get, 0, 1).map((e) => e.tId), ['buff1'], 'causeType=0 打增益');
    assert.deepEqual(sb.disperseBuffs(entries, get, 1, 0), [], '等级 0 不驱散任何（-1 锁定条目永不入选）');
  });

  test('TC-027 parseBuffPars: BUFFTAG bitmask', () => {
    assert.equal(typeof sb.parseBuffPars, 'function');
    const p = sb.parseBuffPars('1,0,0,0,0,2,0,1');
    assert.equal(p.move, 1);
    assert.equal(p.skill, 2);
    assert.equal(p.effect, 1);
    assert.equal(p.freeze, 0);
    assert.deepEqual(sb.parseBuffPars(''), { move:0, attack:0, yincang:0, yinchang:0, freeze:0, skill:0, color:0, effect:0, fly:0, headEffect:0 });
  });

  test('TC-027 pushBuff 112 wiring carries layer + pars/cBuffType in index.ts', () => {
    const src = SRC('server/src/index.ts');
    assert.ok(src.includes('applyBuffStack'), 'pushBuff 须走通用叠层 applyBuffStack');
    assert.ok(src.includes('disperseBuffs'), 'index.ts 须接 disperseBuffs 通用驱散');
    assert.ok(src.includes('hasControlBuff'), 'pars 控制位须在服务端可查（hasControlBuff）');
    assert.ok(/layer:\s*stack\.layers/.test(src), 'S2C_112 layer 须为叠层结果而非恒 1');
  });
}
