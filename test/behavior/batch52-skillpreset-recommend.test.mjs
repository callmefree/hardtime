// test/behavior/batch52-skillpreset-recommend.test.mjs —— 技能预设推荐方案「应用」回归钉。
//
// 现场（v01 日志 2026-12-16 04:48:39Z）：C2S_196 {it1:0,it2:15} 连续多次
// SKILL PRESET 196 reject ... reason=no-preset → S2C_196 code=-1 空体，客户端无反应。
// 根因：196 只把 SkillOrderData 的 Custom 行（typeValue=2）建索引，推荐方案
// （typeValue=1，id 15/16 等，带 skillIds/skillGift/giftIds）查不到。
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { makePlayer, makeCtx, makeWorld } from './_harness.mjs';
import { resolveHandler } from '../../server/src/core/router.ts';

const HAS_DATA = existsSync(new URL('../../server/data/config/SkillOrderData.txt', import.meta.url));

describe('batch52 skill preset recommend apply', { skip: !HAS_DATA && 'no server/data' }, async () => {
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

  const paladin = () => makePlayer({
    id: 'pm52-paladin',
    race: 1,
    vocation: 6,
    lv: 12,
    skills: ['60002', '60003', '60004', '60015', '60001'].map((id) => ({ id, lv: 1 })),
    skillQuick: [{ index: 0, skillId: '60000', auto: 0 }],
    skillPreset: { idx: 0, names: {} },
  });

  test('b52 :: 196{it1:0,it2:15} 推荐方案单体生效（skillQuick + 天赋 + currSkillIndex）', () => {
    const p = paladin();
    const { ctx, frames } = makeCtx(p);
    resolveHandler(196)({ it1: 0, it2: 15 }, ctx, 51);
    const f = frames.find((x) => x.id === 196);
    assert.ok(f, '196 应回包');
    assert.equal(f.code, 0, '196 推荐方案不得拒绝');
    assert.equal(f.body.indexName, '防护骑士对单体');
    assert.equal(f.body.skillQuick?.[0]?.skillId, '60002');
    assert.equal(f.body.skillQuick?.[1]?.skillId, '60003');
    assert.equal(f.body.skillQuick?.length, 10, '推荐方案 10 个技能全部下发');
    assert.equal(f.body.currSkillIndex, 1);
    assert.equal(f.body.talentList?.[0]?.currIndex, 1);
    const t = f.body.talentList?.[0]?.talents ?? [];
    assert.equal(t.find((x) => x.id === '16000')?.exp, 3);
    assert.equal(t.find((x) => x.id === '16001')?.exp, 5);
    // 存档状态与回包同步
    assert.equal(p.skillQuick?.[0]?.skillId, '60002');
    assert.equal(p.skillQuick?.length, 10);
    assert.equal(p.talentIndex, 1);
    assert.equal(p.talents?.['16000'], 3);
    assert.equal(p.talents?.['16001'], 5);
  });

  test('b52 :: 推荐方案群体 16 与单体 15 的技能顺序不同', () => {
    const p = paladin();
    const { ctx, frames } = makeCtx(p);
    resolveHandler(196)({ it1: 0, it2: 16 }, ctx, 52);
    const f = frames.find((x) => x.id === 196);
    assert.equal(f?.code, 0);
    assert.equal(f.body.indexName, '防护骑士对群体');
    assert.equal(f.body.skillQuick?.[4]?.skillId, '60004');
    assert.equal(f.body.skillQuick?.[2]?.skillId, '60009');
  });

  test('b52 :: 跨职业推荐方案拒绝且不改档', () => {
    const p = paladin();
    const before = { q: JSON.stringify(p.skillQuick), t: JSON.stringify(p.talents ?? null) };
    const { ctx, frames } = makeCtx(p);
    resolveHandler(196)({ it1: 0, it2: 1 }, ctx, 53);
    const f = frames.find((x) => x.id === 196);
    assert.equal(f?.code, -1);
    assert.equal(JSON.stringify(p.skillQuick), before.q);
    assert.equal(JSON.stringify(p.talents ?? null), before.t);
  });

  test('b52 :: 我的方案页签切换（it1=1）仍按 Custom 行生效', () => {
    const p = paladin();
    const { ctx, frames } = makeCtx(p);
    resolveHandler(196)({ it1: 1, it2: 2 }, ctx, 54);
    const f = frames.find((x) => x.id === 196);
    assert.equal(f?.code, 0);
    assert.equal(f.body.index, 2);
    assert.equal(f.body.indexName, '方案三');
    assert.equal(p.skillPreset?.idx, 2);
  });

  test('b52 :: 未知 id 与非法模式仍负码拒绝', () => {
    const p = paladin();
    const { ctx, frames } = makeCtx(p);
    resolveHandler(196)({ it1: 0, it2: 999 }, ctx, 55);
    assert.equal(frames.find((x) => x.id === 196)?.code, -1);
    const { ctx: ctx2, frames: f2 } = makeCtx(p);
    resolveHandler(196)({ it1: 9, it2: 0 }, ctx2, 56);
    assert.equal(f2.find((x) => x.id === 196)?.code, -1);
  });
});
