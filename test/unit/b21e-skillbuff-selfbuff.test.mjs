// r399 Batch 21E：自身增益技能「冷却完就重放」的全职业收口。
//
// 现场（用户 20:30 反馈，v01=683109e）：术士「邪甲术」100002001（SkillData cd=10000 / duration=120000，
// BuffData xiejiashu lastTime=120000）在自动战斗里冷却一好就放。19Q（23445f9）只修了圣骑士 60002/60003，
// 且其探针用 `targetId=自己` 发 C2S_111，正好绕过了真正的断点。
//
// 两条根因（本文件各钉一段）：
//   ① 解析层：19Q 的兜底只认「SkillData.name 与 BuffData.name 唯一同名」，官服表里绝大多数自身增益
//      buff 行名字带职业后缀（自然武器-萨满 / 自然印记-德鲁伊），或干脆与技能不同名 ⇒ 全灭。
//      官服真正的关联列是 `BuffData.buffEffect` 首列 = 技能基础 id（xiejiashu 的 `100002,0,1,2,0`），
//      少数规范行用 `BuffData.icon` 逐字等于技能 id（zryj_dly 的 `90002`）。
//   ② 发帧层（**真机重放的真因**）：combat_scene 旧条件是「targets 里没有怪才发 S2C_112」。
//      真机自动战斗走 client-hot/SkillControl.ts `ut.doRequestSkill(c, a, !1)`，a = selectNearestTarget()
//      的怪物；SkillNetworkManager.doRequestSkill 无条件 `M.targetId = e.id`（targetList 只有 T0 才是自己）
//      ⇒ targets 里恒有怪 ⇒ 所有自身增益技能的 112 帧全被吃掉 ⇒ 客户端 buffSkillId 恒空 ⇒ 按 CD 重放。
//
// 本文件钉五件事：
//   ① 坏样本自证：19Q 的名字兜底（逐字复刻）对 70002/70005/70006/90002 必须 null —— 改前必红；
//   ② 表关联：buffEffect 首列 / icon 逐字命中 ⇒ 出 buff id + 时长 + selfBuff=true；
//   ③ 歧义不猜：同 head 多行且时长都对不上 ⇒ null（涂毒 tudu/rtudu 三条、月焰两条）；
//   ④ 全表门禁：全职业所有 onlySpell=1 && duration>cd 的技能，除**显式登记的 7 个无自身 buff 行/表歧义**
//      名单外必须解析到 buff；名单一旦漂移（表改动或解析退化）立刻红；
//   ⑤ 发帧条件源码守卫：combat_scene 的 112 分支必须带 `sbf.selfBuff ||`（退回旧条件立刻红）。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { buildBuffIndex, buildSkillIndex, resolveSkillBuff } from '../../server/src/core/skillbuff.ts';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (p) => readFileSync(path.join(ROOT, p), 'utf8');
const SEP = String.fromCharCode(96);
const row = (...cells) => cells.join(SEP);

/** 官服 BuffData/SkillData 的 md5（19M 报告 §③ 实测；21E 明确禁止改表，改表必红）。 */
const OFFICIAL_MD5 = {
  'server/data/config/BuffData.txt': 'fede6887b7acd9fb691fb21dcfe362c6',
  'server/data/config/SkillData.txt': '6ccc44e6a2b529cb93d26c6e84a7a8a1',
};
const HAS_TABLES = existsSync(path.join(ROOT, 'server/data/config/BuffData.txt'))
  && existsSync(path.join(ROOT, 'server/data/config/SkillData.txt'));
const SKIP = HAS_TABLES ? false : '缺少 server/data/config（CI 的 no-game-data 步骤）';

// ── 夹具（与真表同列、同分隔符）──
const BUFF_FIXTURE = [
  row('id', 'name', 'skillId', 'lastTime', 'buffEffect', 'icon'),
  row('', '', '', '', '', ''),
  row('xiejiashu', '邪甲术', '', '120000', '100002,0,1,2,0', '100002'),
  row('zrwqsm', '自然武器-萨满', '', '120000', '70002,0,1,2,0', '70002'),
  row('zrjhsm', '自然震击-萨满', '', '30000', '0', '70003'),
  row('zrjhsmgy', '自然震击-高压', '', '60000', '0', '70003'),
  row('zryj_dly', '自然印记-德鲁伊', '', '120000', '0', '90002'),
  row('tudu', '涂毒', '', '2000', '40002,0,1,2,1', '40002r_a'),
  row('rtudu', '涂毒', '', '2000', '40002,0,1,2,1', '40002r_a'),
  row('aszh', '奥术智慧', '20005', '600000', '', '20005_a'),
].join('\n');

const SKILL_FIXTURE = [
  row('realId', 'name', 'id', 'duration', 'onlySpell', 'cd', 'skillPosition'),
  row('', '', '', '', '', '', ''),
  row('100002001', '邪甲术', '100002', '120000', '1', '10000', '增益'),
  row('70002001', '自然武器', '70002', '120000', '1', '10000', '增益'),
  row('90002001', '自然印记', '90002', '120000', '1', '3000', '群体 增益'),
  row('70003001', '自然震击', '70003', '30000', '1', '3000', '单体 持续'),
  row('40002001', '涂毒', '40002', '120000', '1', '10000', '增益'),
  row('20005001', '魔威增幅', '20005', '120000', '1', '10000', '增益'),
  row('30015001', '精神鞭笞', '30015', '6000', '', '3000', ''),
].join('\n');

const buffIdx = buildBuffIndex(BUFF_FIXTURE);
const skillIdx = buildSkillIndex(SKILL_FIXTURE);

/** 19Q 的解析逐字复刻（坏样本）：只查 BuffData.skillId → 名字唯一同名兜底。 */
function legacy19Q(castSkillId, buff, skill) {
  const key = String(castSkillId ?? '').trim();
  if (!key) return null;
  const sd = skill.byRealId.get(key);
  const baseId = sd?.baseId || (key.length > 3 ? key.slice(0, -3) : key);
  if (!baseId) return null;
  const direct = buff.bySkillId.get(baseId);
  if (direct) return { tId: direct.tId, baseSkillId: baseId, durationMs: direct.lastTime };
  if (!sd || !sd.onlySpell || !(sd.duration > 0) || !sd.name) return null;
  const hits = buff.byName.get(sd.name) ?? [];
  if (hits.length !== 1) return null;
  const hit = hits[0];
  if (hit.skillId) return null;
  return { tId: hit.tId, baseSkillId: baseId, durationMs: hit.lastTime };
}

test('坏样本自证：19Q 名字兜底解析不出 70002/70005/70006/90002（改前红）', () => {
  for (const realId of ['70002001', '90002001']) {
    assert.equal(legacy19Q(realId, buffIdx, skillIdx), null, realId + ' 在 19Q 口径下必须是 null');
  }
  // 对照：19Q 能解出来的（名字恰好一致）在新口径下仍必须一致。
  assert.equal(legacy19Q('20005001', buffIdx, skillIdx).tId, 'aszh');
});

test('表关联② buffEffect 首列命中：邪甲术 100002001 → xiejiashu / 120000 / selfBuff', () => {
  const r = resolveSkillBuff('100002001', buffIdx, skillIdx);
  assert.ok(r, '邪甲术必须解析到 buff');
  assert.equal(r.tId, 'xiejiashu');
  assert.equal(r.baseSkillId, '100002');
  assert.equal(r.durationMs, 120000);
  assert.equal(r.selfBuff, true);
  const s = resolveSkillBuff('70002001', buffIdx, skillIdx);
  assert.equal(s?.tId, 'zrwqsm', '自然武器 70002 走 buffEffect 首列');
});

test('表关联②a icon 逐字命中：自然印记 90002001 → zryj_dly', () => {
  const r = resolveSkillBuff('90002001', buffIdx, skillIdx);
  assert.equal(r?.tId, 'zryj_dly');
  assert.equal(r?.durationMs, 120000);
});

test('歧义不猜：涂毒（同名两条 + 时长都不等于技能 duration）/ 自然震击（icon 两条）⇒ null', () => {
  assert.equal(resolveSkillBuff('40002001', buffIdx, skillIdx), null);
  assert.equal(resolveSkillBuff('70003001', buffIdx, skillIdx), null);
});

test('非自身增益技能不被 ② 借走（① 命中仍按旧口径）', () => {
  // 30015 精神鞭笞：onlySpell 空 + duration>0，但没有登记 buff ⇒ 必须 null。
  assert.equal(resolveSkillBuff('30015001', buffIdx, skillIdx), null);
});

test('发帧条件源码守卫：combat_scene 的 112 分支必须带 selfBuff 短路', () => {
  const src = read('server/src/modules/combat_scene/index.ts');
  const i = src.indexOf('skillBuffInfo(castSkillId)');
  assert.ok(i > 0, 'anchor missing: skillBuffInfo(castSkillId)');
  const win = src.slice(i, i + 400);
  assert.match(win, /sbf\.selfBuff \|\|/, '112 帧必须对自身增益技能无条件发（退回旧条件=全职业按 CD 重放）');
  assert.match(win, /pushBuff\(ctx, sbf\.tId/, 'anchor missing: pushBuff');
});

test('全表门禁：全职业 duration>cd 的自身增益技能必须解析到 buff（除显式名单）', { skip: SKIP }, () => {
  const S = [];
  const lines = read('server/data/config/SkillData.txt').split('\n');
  const hdr = lines[0].replace(/\r$/, '').split(SEP);
  const ix = (k) => hdr.indexOf(k);
  for (let i = 2; i < lines.length; i += 1) {
    const c = lines[i].replace(/\r$/, '').split(SEP);
    const only = String(c[ix('onlySpell')] ?? '').trim() === '1';
    const dur = Number(c[ix('duration')]) || 0;
    const cd = Number(c[ix('cd')]) || 0;
    if (!only || !(dur > 0) || !(dur > cd)) continue;
    S.push({ realId: String(c[ix('realId')] ?? '').trim(), base: String(c[ix('id')] ?? '').trim(), name: String(c[ix('name')] ?? '').trim(), pos: String(c[ix('skillPosition')] ?? '').trim() });
  }
  assert.ok(S.length >= 100, '候选技能集不能塌陷，实际 ' + S.length);
  const buff = buildBuffIndex(read('server/data/config/BuffData.txt'));
  const skill = buildSkillIndex(read('server/data/config/SkillData.txt'));
  // 显式名单：表里**没有**与技能对应的自身 buff 行（单体持续/流血 DoT、每次命中贴 2s 毒、盟友 10s 短 buff），
  // 解析为 null 才是正确的；名单一旦变化必须重新核对表，防止新增遗漏被静默吞掉。
  const EXPECTED_MISS = ['10011', '30002', '30003', '30005', '30021', '40002', '70003', '90003', '100003'];
  // 这 9 条按 skillPosition 分两类：
  //   · 单体 持续/流血（10011/30002/30003/30021/70003/90003/100003）—— 表里根本没有对应的自身 buff 行，
  //     它们是打在怪身上的 DoT；补帧反而会让客户端把 CD 3s 的技能拖到 30s。
  //   · 增益但表歧义（30005 真语·韧 / 40002 涂毒）—— buff 行 lastTime 是 10s / 2s，与技能 duration 120000
  //     矛盾（真实语义是「盟友短 buff」「每次命中贴毒」），按 CD 重放才是正确行为，故不猜。
  // 关键：'增益' 类必须全部解析，只允许上面这两条表歧义。
  const miss = new Set();
  const seen = new Set();
  /** 已解析到 buff 的「增益」base id（用于下面的硬约束）。 */
  const seenGain = new Set();
  for (const s of S) {
    const r = resolveSkillBuff(s.realId, buff, skill);
    if (!r) { miss.add(s.base); continue; }
    assert.ok(r.tId, s.realId + ' 解析结果必须带 tId');
    assert.ok(r.durationMs > 0, s.realId + ' 解析结果必须带时长');
    if (s.pos.includes('增益') && !seenGain.has(s.base)) seenGain.add(s.base);
    if (!seen.has(s.base)) {
      seen.add(s.base);
      assert.equal(r.baseSkillId, s.base, s.realId + ' baseSkillId 必须是基础 id');
      assert.equal(r.selfBuff, true, s.realId + ' 自身增益技能 selfBuff 必须为 true');
    }
  }
  assert.deepEqual([...miss].sort(), [...EXPECTED_MISS].sort(),
    '未解析名单漂移：' + [...miss].join(','));
  // 「增益」类的硬约束：除 30005/40002 两条表歧义，其余必须全部解析到 buff。
  const GAIN_MISS_ALLOWED = new Set(['30005', '40002']);
  const gainBases = new Set(S.filter((s) => String(s.pos ?? '').includes('增益')).map((s) => s.base));
  const gainBad = [...gainBases].filter((b) => !seenGain.has(b) && !GAIN_MISS_ALLOWED.has(b));
  assert.deepEqual(gainBad, [], '增益类技能必须解析到 buff：' + gainBad.join(','));
  assert.ok(gainBases.size >= 10, '增益候选集不能塌陷，实际 ' + gainBases.size);
  // 现场这条：术士邪甲术必须真的落到 xiejiashu（用户报的那一条）。
  const xj = resolveSkillBuff('100002001', buff, skill);
  assert.equal(xj?.tId, 'xiejiashu');
  assert.equal(xj?.durationMs, 120000);
});

test('表未被改动（禁改 BuffData/SkillData）', { skip: SKIP }, () => {
  for (const [p, want] of Object.entries(OFFICIAL_MD5)) {
    const got = createHash('md5').update(readFileSync(path.join(ROOT, p))).digest('hex');
    assert.equal(got, want, p + ' md5 漂移');
  }
});