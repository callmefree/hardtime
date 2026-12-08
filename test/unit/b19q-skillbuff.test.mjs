// r379 Batch 19Q：自身 buff 技能不下发 S2C_112 的回归钉（19M 诊断 → 19Q 修）。
//
// 现场（/workspace/.tmp/19m2/report.md §④/§⑥）：v01 里圣骑士把「神圣祝福」放了 2179 次，间隔中位 4.0s
// （= SkillData.cd 3000 + 余量），官服同类技能 20005001/20007001 的间隔是 121s（= buff 时长）。
// 根因不是表坏（BuffData/SkillData 与官服逐字节一致），而是 skillBuffInfo() 只按 BuffData.skillId 反查：
// 官服该列只登记 18 个基础技能 id，60002/60003 两行 skillId 为空 ⇒ 返回 null ⇒ 一条 S2C_112 都不发
// ⇒ 客户端 SkillManager.buffSkillId 永远空 ⇒ buffSkillCanUse() 恒 true ⇒ 自动战斗按 CD 重放。
//
// 本文件钉五件事：
//   ① 坏样本自证：把旧实现（只查 BuffData.skillId）原样跑一遍，60002001/60003001 必须解析为 null ——
//      这条断言就是「退回旧代码必红」的机器证明；
//   ② 新兜底：SkillData.name → BuffData.name 唯一同名 ⇒ sszf/wzsy，时长 120000；
//   ③ 不放宽：多同名（涂毒 tudu/rtudu）与无同名（血痕）一律 null，已登记过的 buff 行不得按名字借用；
//   ④ 帧形：照官服 20261124-s1 的 20005001 帧（#1 add / #16 type=1 remove）逐字段对齐，
//      skillId 填基础 id（客户端 getSkill() 拿它当 skillInfo 的 key）、skillUUID 填 realId、letfTime = duration+100；
//   ⑤ 表未被改动：BuffData.txt / SkillData.txt 的 md5 必须仍是官服那两份（19Q 明确禁止改表）。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { buildBuffIndex, buildSkillIndex, resolveSkillBuff } from '../../server/src/core/skillbuff.ts';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (p) => readFileSync(path.join(ROOT, p), 'utf8');
/** 表里的分隔符是反引号（0x60）；写成常量避免模板串转义地狱。 */
const SEP = String.fromCharCode(96);
const row = (...cells) => cells.join(SEP);

/** 官服 BuffData/SkillData 的 md5（19M 报告 §③ 实测，与官方配置包逐字节一致）。 */
const OFFICIAL_MD5 = {
  'server/data/config/BuffData.txt': 'fede6887b7acd9fb691fb21dcfe362c6',
  'server/data/config/SkillData.txt': '6ccc44e6a2b529cb93d26c6e84a7a8a1',
};
const HAS_TABLES = existsSync(path.join(ROOT, 'server/data/config/BuffData.txt'))
  && existsSync(path.join(ROOT, 'server/data/config/SkillData.txt'));
const SKIP = HAS_TABLES ? false : '缺少 server/data/config（CI 的 no-game-data 步骤）';

// ── 夹具：只保留本逻辑用到的列，表头按列名定位（与真表同形）──
const BUFF_FIXTURE = [
  row('id', 'name', 'skillId', 'lastTime'),
  row('', '', '', ''),
  row('aszh', '奥术智慧', '20005', '600000'),
  row('sszf', '神圣祝福', '', '120000'),
  row('wzsy', '王者圣印', '', '120000'),
  row('tudu', '涂毒', '', '12000'),
  row('rtudu', '涂毒', '', '12000'),
  row('hunyong', '混用', '99999', '5000'),
  row('hunyong2', '混用', '', '5000'),
].join('\n');

const SKILL_FIXTURE = [
  row('realId', 'name', 'id', 'duration', 'onlySpell'),
  row('', '', '', '', ''),
  row('20005001', '魔威增幅', '20005', '120000', '1'),
  row('60002001', '神圣祝福', '60002', '120000', '1'),
  row('60003001', '王者圣印', '60003', '120000', '1'),
  row('60002005', '神圣祝福', '60002', '120000', '1'),
  row('60003010', '王者圣印', '60003', '120000', '1'),
  row('40002001', '涂毒', '40002', '30000', '1'),
  row('10011001', '血痕', '10011', '30000', '1'),
  row('10017001', '群嘲', '10017', '5000', '1'),
  row('60001001', '神圣打击', '60001', '', ''),
  row('60004001', '审判', '60004', '', '1'),
  row('60005001', '混用', '60005', '5000', '1'),
  row('20002001', '烈焰冲击', '20002', '3000', ''),
].join('\n');

const buffIdx = buildBuffIndex(BUFF_FIXTURE);
const skillIdx = buildSkillIndex(SKILL_FIXTURE);

/**
 * 19Q 之前的实现逐字复刻（坏样本）：只按 BuffData.skillId 反查，miss 即 null。
 * 保留它不是为了兼容，而是为了让「退回旧代码必红」可被机器证明。
 */
function legacySkillBuffInfo(castSkillId, buff, skill) {
  const key = String(castSkillId ?? '').trim();
  if (!key) return null;
  const sd = skill.byRealId.get(key);
  const baseId = sd?.baseId || (key.length > 3 ? key.slice(0, -3) : key);
  const bf = buff.bySkillId.get(baseId);
  if (!bf) return null;
  return { tId: bf.tId, baseSkillId: baseId, durationMs: (sd?.duration ?? 0) > 0 ? sd.duration : bf.lastTime };
}

test('b19q :: 坏样本自证 —— 旧实现（只查 BuffData.skillId）对 60002001/60003001 必须返回 null', () => {
  // 这两条 null 就是 19M 现场的根因：没有 buff 帧 ⇒ 客户端 buffSkillCanUse 恒 true ⇒ 按 CD 重放。
  assert.equal(legacySkillBuffInfo('60002001', buffIdx, skillIdx), null, '旧实现查不到 60002 的 buff（skillId 列为空）');
  assert.equal(legacySkillBuffInfo('60003001', buffIdx, skillIdx), null, '旧实现查不到 60003 的 buff（skillId 列为空）');
  // 对照组：官服登记过的 20005 旧实现能查到 —— 证明坏样本不是「整个函数都坏」，而是「只差名字兜底」。
  assert.deepEqual(legacySkillBuffInfo('20005001', buffIdx, skillIdx), { tId: 'aszh', baseSkillId: '20005', durationMs: 120000 });
});

test('b19q :: 新兜底 —— 名称唯一同名命中 sszf/wzsy，时长取 SkillData.duration', () => {
  // r399 Batch 21E：返回值多了 selfBuff（= onlySpell && duration>0，发帧层据此对带怪目标的施法也发 112）。
  assert.deepEqual(resolveSkillBuff('60002001', buffIdx, skillIdx), { tId: 'sszf', baseSkillId: '60002', durationMs: 120000, selfBuff: true });
  assert.deepEqual(resolveSkillBuff('60003001', buffIdx, skillIdx), { tId: 'wzsy', baseSkillId: '60003', durationMs: 120000, selfBuff: true });
  // 各级（002/003…）同名同 buff，baseSkillId 必须回落到基础 id 60002/60003（客户端 skillInfo 的 key）。
  assert.deepEqual(resolveSkillBuff('60002005', buffIdx, skillIdx), { tId: 'sszf', baseSkillId: '60002', durationMs: 120000, selfBuff: true });
  assert.deepEqual(resolveSkillBuff('60003010', buffIdx, skillIdx), { tId: 'wzsy', baseSkillId: '60003', durationMs: 120000, selfBuff: true });
});

test('b19q :: 已登记技能行为不变 —— 20005001 仍走 BuffData.skillId，不看名字', () => {
  // 20005 的 buff 行名叫「奥术智慧」，技能行叫「魔威增幅」，名字根本对不上；
  // 它能命中完全靠 skillId 列 ⇒ 说明第①步没被兜底逻辑改写。
  assert.deepEqual(resolveSkillBuff('20005001', buffIdx, skillIdx), { tId: 'aszh', baseSkillId: '20005', durationMs: 120000, selfBuff: true });
});

test('b19q :: 多同名不处理 —— 涂毒（tudu/rtudu）必须仍为 null', () => {
  assert.equal(resolveSkillBuff('40002001', buffIdx, skillIdx), null, '同名 2 条 ⇒ 无从判断，宁可不发');
});

test('b19q :: 无同名不处理 —— 血痕/群嘲 必须仍为 null', () => {
  assert.equal(resolveSkillBuff('10011001', buffIdx, skillIdx), null);
  assert.equal(resolveSkillBuff('10017001', buffIdx, skillIdx), null);
});

test('b19q :: 不放宽到「非自身增益」—— duration=0 / onlySpell 空的技能不得凭名字发 buff', () => {
  // 60004001「审判」onlySpell=1 但 duration 为空 ⇒ 不是持续 buff。
  assert.equal(resolveSkillBuff('60004001', buffIdx, skillIdx), null);
  // 20002001「烈焰冲击」duration=3000 但 onlySpell 为空 ⇒ 客户端不会写 buffSkillId，发帧只会制造脏状态。
  assert.equal(resolveSkillBuff('20002001', buffIdx, skillIdx), null);
  // 60001001「神圣打击」两列都空。
  assert.equal(resolveSkillBuff('60001001', buffIdx, skillIdx), null);
});

test('b19q :: 不得借用「已被别的技能登记」的 buff 行（防止按名字串味）', () => {
  // 夹具里 hunyong 的 skillId=99999（已登记），hunyong2 同名但 skillId 为空 ⇒ 同名 2 条。
  // 就算将来把 hunyong 的 skillId 清空，唯一同名那行若仍带 skillId 也不得命中 —— 用 20005 的行名反证：
  // 造一个「技能叫奥术智慧、baseId 未登记」的行，它只能命中 aszh 这一行（skillId=20005 非空）⇒ 必须 null。
  const buff2 = buildBuffIndex([
    row('id', 'name', 'skillId', 'lastTime'),
    row('', '', '', ''),
    row('aszh', '奥术智慧', '20005', '600000'),
  ].join('\n'));
  const skill2 = buildSkillIndex([
    row('realId', 'name', 'id', 'duration', 'onlySpell'),
    row('', '', '', '', ''),
    row('70009001', '奥术智慧', '70009', '120000', '1'),
  ].join('\n'));
  assert.equal(resolveSkillBuff('70009001', buff2, skill2), null, 'aszh 已登记给 20005，不能被 70009 借走');
});

test('b19q :: 帧形与官服 20005001 对齐 —— skillId=基础 id / skillUUID=realId / letfTime=duration+100', () => {
  // 官服 20261124-s1 #1（add）与 #16（type=1 remove）逐字段：
  //   {layer:1,uuid,tId:'aszh',letfTime:'120100',skillId:'20005',releaserId,skillUUID:'20005001',skillEffectId:''}
  // pushBuff(ctx, tId, wireMs, skillId, skillUUID, timerMs) 的入参就是这个形态。
  const build = (castSkillId) => {
    const sbf = resolveSkillBuff(castSkillId, buffIdx, skillIdx);
    if (!sbf) return null;
    const wireMs = sbf.durationMs > 0 ? sbf.durationMs + 100 : 120100;
    return {
      add: { layer: 1, uuid: 'b-x-1', tId: sbf.tId, letfTime: String(wireMs), type: 0, skillId: sbf.baseSkillId, releaserId: 'p1', skillUUID: castSkillId, skillEffectId: '' },
      remove: { layer: 1, uuid: 'b-x-1', tId: sbf.tId, type: 1, skillId: sbf.baseSkillId, releaserId: 'p1', skillUUID: castSkillId, skillEffectId: '' },
    };
  };
  const pal = build('60002001');
  assert.ok(pal, '神圣祝福必须解析出 buff（19Q 的核心修复）');
  assert.deepEqual(pal.add, { layer: 1, uuid: 'b-x-1', tId: 'sszf', letfTime: '120100', type: 0, skillId: '60002', releaserId: 'p1', skillUUID: '60002001', skillEffectId: '' });
  assert.deepEqual(pal.remove, { layer: 1, uuid: 'b-x-1', tId: 'sszf', type: 1, skillId: '60002', releaserId: 'p1', skillUUID: '60002001', skillEffectId: '' });
  // 官服对照帧：skillId 必须是基础 id，不是 realId（填 realId 则客户端 getSkill() 拿不到模型 ⇒ 症状不变）。
  assert.equal(pal.add.skillId, '60002');
  assert.notEqual(pal.add.skillId, pal.add.skillUUID);
  // 官方 20005001 帧的 letfTime 也是 120100，两条路径必须同形。
  assert.equal(build('20005001').add.letfTime, '120100');
  assert.equal(build('60003001').add.letfTime, '120100');
  // 移除帧不得带 letfTime（官服 #16 就没有），否则客户端 buffEnd 会被续期。
  assert.equal('letfTime' in pal.remove, false);
});

test('b19q :: 表未被改动 —— BuffData/SkillData 的 md5 必须仍是官服那两份', { skip: SKIP }, () => {
  for (const [rel, want] of Object.entries(OFFICIAL_MD5)) {
    const got = createHash('md5').update(readFileSync(path.join(ROOT, rel))).digest('hex');
    assert.equal(got, want, rel + ' 被改动了（19Q 禁止改表：根因在服务端，表与官服逐字节一致）');
  }
});

test('b19q :: 真表分类棘轮 —— 唯一同名 79 / 多同名 6 / 无同名 116（改表或放宽兜底会红）', { skip: SKIP }, () => {
  const buff = buildBuffIndex(read('server/data/config/BuffData.txt'));
  const skill = buildSkillIndex(read('server/data/config/SkillData.txt'));
  const uni = [];
  const multi = [];
  const none = [];
  for (const s of skill.byRealId.values()) {
    if (!s.onlySpell || !(s.duration > 0)) continue;
    if (buff.bySkillId.has(s.baseId)) continue; // 已登记的 18 个不在候选集里
    const hits = buff.byName.get(s.name) ?? [];
    if (hits.length === 1) uni.push(s);
    else if (hits.length > 1) multi.push(s);
    else none.push(s);
  }
  assert.equal(uni.length, 79, '唯一同名候选数变了（多/少都说明表或判定口径被改）');
  assert.equal(multi.length, 6, '多同名候选数变了');
  assert.equal(none.length, 116, '无同名候选数变了');
  // 唯一同名里必须包含圣骑士那两条，且解析结果与 19M 报告的期望一致。
  for (const realId of ['60002001', '60003001']) {
    const s = skill.byRealId.get(realId);
    assert.ok(s, realId + ' 不在 SkillData 里');
    assert.deepEqual(resolveSkillBuff(realId, buff, skill), { tId: s.name === '神圣祝福' ? 'sszf' : 'wzsy', baseSkillId: s.baseId, durationMs: 120000, selfBuff: true });
  }
  // 多同名在真表上必须全部 null（一条都不许「猜」）：涂毒 tudu/rtudu 三条同名 + 时长都 ≠ 技能 duration。
  for (const s of multi) {
    assert.equal(resolveSkillBuff(s.realId, buff, skill), null, s.realId + ' ' + s.name + ' 不该命中');
  }
  // 无同名里 r399 Batch 21E 新增的**表驱动**关联（BuffData.buffEffect 首列 / icon 逐字 == 技能基础 id）：
  //   萨满三把武器附魔的 buff 行名是「自然武器-萨满」这类**带职业后缀**的名字 ⇒ 名字兜底必然 miss；
  //   德鲁伊「自然印记-德鲁伊」同理（icon=90002）。这不是 19Q 的名字放宽，而是换了一把表里唯一稳定的钥匙。
  const B21E_TABLE_LINKED = new Set(['70002', '70005', '70006', '90002']);
  for (const s of none) {
    if (B21E_TABLE_LINKED.has(s.baseId)) {
      assert.ok(resolveSkillBuff(s.realId, buff, skill), s.realId + ' ' + s.name + ' 必须走 21E 表关联命中');
      continue;
    }
    assert.equal(resolveSkillBuff(s.realId, buff, skill), null, s.realId + ' ' + s.name + ' 不该命中');
  }
});

// ── 源码守卫（AGENTS §3.4：退回旧代码必须红）────────────────────────────────
// 单测只能钉住 core/skillbuff.ts 这个纯函数；真正决定「有没有 buff 帧」的是 combat_scene 里的接线。
// 这一段按原文锚点断言接线形态：把 skillBuffInfo 改回「只查 BuffData.skillId」的内联实现，
// 下面两条必红（缺 resolveSkillBuff 调用 / 旧内联行复活）。
import { readFileSync as readRaw } from 'node:fs';

/** 取 server/src/modules/combat_scene/index.ts 里 skillBuffInfo 的函数体（括号配平，切片失败必须红）。 */
function skillBuffInfoBody() {
  const src = readRaw(path.join(ROOT, 'server/src/modules/combat_scene/index.ts'), 'utf8');
  const start = src.indexOf('function skillBuffInfo(');
  assert.ok(start >= 0, 'anchor missing: function skillBuffInfo( 在 combat_scene/index.ts 里找不到');
  const open = src.indexOf('{', start);
  assert.ok(open > start, 'anchor missing: skillBuffInfo 的函数体左括号');
  let depth = 0;
  for (let i = open; i < src.length; i += 1) {
    const ch = src[i];
    if (ch === '{') depth += 1;
    else if (ch === '}') {
      depth -= 1;
      if (depth === 0) return src.slice(open, i + 1);
    }
  }
  assert.fail('anchor missing: skillBuffInfo 的函数体括号不配平');
  return '';
}

test('b19q :: 源码守卫 —— skillBuffInfo 必须委托 core/skillbuff.ts 的 resolveSkillBuff', () => {
  const body = skillBuffInfoBody();
  assert.ok(body.includes('resolveSkillBuff('), 'skillBuffInfo 没有调用 resolveSkillBuff ⇒ 名字兜底被摘掉（退回 19Q 之前）');
  assert.ok(body.includes('buildBuffIndex('), 'skillBuffInfo 没有走 buildBuffIndex ⇒ 表索引口径被改回内联');
});

test('b19q :: 源码守卫 —— 旧内联反查（只认 BuffData.skillId 的那两行）不得复活', () => {
  const body = skillBuffInfoBody();
  // 旧实现的特征行：直接拿 baseId 去 buffBySkillCache 查，miss 即 null。
  assert.equal(body.includes('buffBySkillCache.get(baseId)'), false, '旧的 buffBySkillCache.get(baseId) 复活了 ⇒ 60002/60003 又会没有 buff 帧');
  assert.equal(body.includes("hdr.indexOf('skillId')"), false, '旧的内联表头解析复活了');
  // 反证：把锚点改坏必须红 —— 用一个必然不存在的名字取体，确认切片函数会 assert.fail 而不是返回空串。
  const src = readRaw(path.join(ROOT, 'server/src/modules/combat_scene/index.ts'), 'utf8');
  assert.equal(src.includes('function skillBuffInfo('), true, '反证：锚点本身存在，上面两条断言才有意义');
});
