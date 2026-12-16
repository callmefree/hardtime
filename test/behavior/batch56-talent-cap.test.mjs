// test/behavior/batch56-talent-cap.test.mjs —— 技能预设应用后天赋点数的裁剪回归钉。
//
// 现场（用户 2026-12-16 19:06 截图，lv24 防护骑士）：应用推荐方案后天赋页
// 「已投入52点天赋点（-28点未使用）」。batch52 按 SkillOrderData.giftIds 全量写入
// VocationTalentData 节点等级（防护骑士 15/16 恰 52 点），未按角色等级/可用总点数裁剪。
// 客户端口径：总点数 = net 20013（本仓 = 等级×1）；面板 spent = 当前档节点等级和，
// 未使用 = 总点数 − spent（VocationTalentView.refrehVocationTalentView）。
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { makePlayer, makeCtx, makeWorld } from './_harness.mjs';
import { resolveHandler } from '../../server/src/core/router.ts';

const HAS_DATA = existsSync(new URL('../../server/data/config/SkillOrderData.txt', import.meta.url));

function sumTalents(p) {
  return Object.values(p.talents ?? {}).reduce((a, b) => a + (Number(b) || 0), 0);
}

describe('batch56 talent point cap', { skip: !HAS_DATA && 'no server/data' }, async () => {
  const talent = await import('../../server/src/modules/skill_talent/talent.ts');
  const { registerSkillTalent } = await import('../../server/src/modules/skill_talent/index.ts');
  const world = makeWorld([]);
  registerSkillTalent({
    ackCode: (ctx, id, code, uuid) => ctx.send(id, null, code, uuid),
    addItemToBag: () => true,
    consumeItems: () => true,
    countItem: () => 0,
    ctxsOfPlayer: () => [],
    hjViewPlayer: () => null,
    pushAttrs: (ctx, id, attrs, code = 0) => ctx.send(11, { playerId: id, attrs }, code, 0),
    pushItemStock: () => {},
    pushMoneyAll: () => {},
    scenePeersOf: () => [],
    world,
  });

  const paladin = (lv = 24) => makePlayer({
    id: 'pm56-paladin-' + lv,
    race: 1,
    vocation: 6,
    lv,
    skills: ['60002', '60003', '60004', '60015', '60001'].map((id) => ({ id, lv: 1 })),
    skillQuick: [{ index: 0, skillId: '60000', auto: 0 }],
    skillPreset: { idx: 0, names: {} },
  });

  function assertValid(p) {
    const roots = new Map(talent.talentRoots(p.vocation).map((r) => [String(r.id), r]));
    for (const [id, lvRaw] of Object.entries(p.talents ?? {})) {
      const lv = Number(lvRaw) || 0;
      if (lv <= 0) continue;
      const r = roots.get(String(id));
      assert.ok(r, 'unknown talent node ' + id);
      assert.ok(lv <= r.maxLv, 'node ' + id + ' lv>maxLv');
      const pre = String(r.preTelent ?? '').trim();
      if (pre) assert.ok((Number(p.talents[pre]) || 0) >= Number(r.preTelentLv), 'prereq of ' + id + ' unmet');
    }
  }

  test('b56 :: lv24 应用推荐单体 15 → 投入≤总点数、未使用≥0、技能栏保持 batch52', () => {
    const p = paladin(24);
    const { ctx, frames } = makeCtx(p);
    resolveHandler(196)({ it1: 0, it2: 15 }, ctx, 61);
    const f = frames.find((x) => x.id === 196);
    assert.equal(f?.code, 0);
    assert.equal(f.body.indexName, '防护骑士对单体');
    assert.equal(f.body.skillQuick?.length, 10, '技能栏仍 10 格（batch52 行为）');
    assert.equal(f.body.skillQuick?.[0]?.skillId, '60002');
    const total = talent.talentPointsTotal(p); // 24
    assert.equal(total, 24);
    assert.ok(sumTalents(p) <= total, '投入 ' + sumTalents(p) + ' 超过总点数 ' + total);
    assert.ok(total - sumTalents(p) >= 0, '未使用为负');
    // 回包天赋与存档一致
    const sent = (f.body.talentList?.[0]?.talents ?? []).reduce((a, x) => a + x.exp, 0);
    assert.equal(sent, sumTalents(p));
    assertValid(p);
  });

  test('b56 :: lv24 应用推荐群体 16 → 同样不超支', () => {
    const p = paladin(24);
    const { ctx, frames } = makeCtx(p);
    resolveHandler(196)({ it1: 0, it2: 16 }, ctx, 62);
    const f = frames.find((x) => x.id === 196);
    assert.equal(f?.code, 0);
    assert.ok(sumTalents(p) <= 24);
    assertValid(p);
  });

  test('b56 :: 存量 52 点超支状态登录即按同口径校正（幂等、前置合法）', () => {
    // v01 水果硬糖（防护骑士，应用的是对群体 16，18 节点 52 点）
    const full = {
      16000: 3, 16001: 5, 16002: 4, 16003: 3, 16004: 2, 16005: 3, 16006: 3, 16007: 3, 16009: 3,
      16010: 2, 16011: 3, 16012: 2, 16013: 2, 16014: 2, 16016: 2, 16017: 3, 16018: 2, 16019: 5,
    };
    const p = makePlayer({ id: 'pm56-legacy', race: 1, vocation: 6, lv: 27, talents: { ...full } });
    assert.equal(sumTalents(p), 52);
    const n = talent.talentNormalize(p);
    assert.equal(n.changed, true);
    assert.equal(sumTalents(p), 27, '校正后应恰好=总点数 27');
    assert.ok(27 - sumTalents(p) >= 0);
    assertValid(p);
    const n2 = talent.talentNormalize(p);
    assert.equal(n2.changed, false, '二次校正应幂等');
  });

  test('b56 :: 已投入≤预算的合法档位原样保留（不改用户存量）', () => {
    const p = makePlayer({ id: 'pm56-ok', race: 1, vocation: 6, lv: 20, talents: { 16000: 3, 16001: 5, 16002: 4, 16003: 2 } });
    const before = JSON.stringify(p.talents);
    const n = talent.talentNormalize(p);
    assert.equal(n.changed, false);
    assert.equal(JSON.stringify(p.talents), before);
  });

  test('b56 :: 低于天赋解锁等级(10) 应用不投入（只留技能栏）', () => {
    const p = paladin(8);
    const { ctx, frames } = makeCtx(p);
    resolveHandler(196)({ it1: 0, it2: 15 }, ctx, 63);
    const f = frames.find((x) => x.id === 196);
    assert.equal(f?.code, 0);
    assert.equal(sumTalents(p), 0, '未解锁不得投入天赋');
    assert.equal(f.body.skillQuick?.length, 10);
  });

  test('b56 :: 应用预设→重登（再裁剪）结果稳定', () => {
    const p = paladin(24);
    const { ctx } = makeCtx(p);
    resolveHandler(196)({ it1: 0, it2: 16 }, ctx, 64);
    const spent = sumTalents(p);
    const n = talent.talentNormalize(p);
    assert.equal(n.changed, false, '重登再裁剪不应改动');
    assert.equal(sumTalents(p), spent);
  });
});
