// test/behavior/b20y-talent-196-191.test.mjs —— 20Y 职业天赋页空白与弹窗占位词回归钉。
//
// 坏样本（8849405 / 56caaa5）：
//   1) 技能预设/登录 S2C_196 硬编码 currSkillIndex=0 + talentList=[]，把 S2C_4 刚初始化的
//      TalentManager.currentTalentIndex(=1) 与已学天赋(=32点) 冲成 0/[] ⇒ 面板空白 + undefined级；
//   2) C2S_191 天赋加点被拒（如 reject max-level）时仍回 S2C_191 code=0，客户端盲目 lv+=1
//      越过 maxLv ⇒ getSingleTalentDataFromIdAndLv(id, lv) 返回 undefined 抛 TypeError 停在占位词。
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { makePlayer, makeCtx, makeWorld } from './_harness.mjs';
import { resolveHandler } from '../../server/src/core/router.ts';

const HAS_DATA = existsSync(new URL('../../server/data/config/VocationTalentData.txt', import.meta.url));

describe('20Y talent 196 & 191 regression', { skip: !HAS_DATA && 'no server/data' }, async () => {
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

  test('b20y :: C2S_196 回包必须保留当前天赋方案 currSkillIndex 与已学天赋 talentList', () => {
    const p = makePlayer({
      id: 'pm20y-196',
      race: 1,
      vocation: 6,
      lv: 58,
      talentIndex: 1,
      talents: { '16000': 3, '16002': 4 },
      skills: [{ id: '10000', lv: 1 }, { id: '60000', lv: 1 }],
    });
    const { ctx, frames } = makeCtx(p);
    resolveHandler(196)({ it1: 1, it2: 0 }, ctx, 42);
    const f196 = frames.find((f) => f.id === 196 && f.code === 0);
    assert.ok(f196, '196 应回 code=0');
    assert.equal(f196.body.currSkillIndex, 1, '196 不得把 currSkillIndex 冲成 0');
    assert.equal(f196.body.talentList?.[0]?.currIndex, 1, '196 talentList.currIndex 应为当前方案 1');
    const ids = (f196.body.talentList?.[0]?.talents ?? []).map((t) => t.id + ':' + t.exp);
    assert.deepEqual(ids, ['16000:3', '16002:4'], '196 talentList 必须携带已学天赋');
  });

  test('b20y :: C2S_191 加点被拒（max-level）不得回 code=0（防客户端 lv 越界致弹窗占位词）', () => {
    const p = makePlayer({
      id: 'pm20y-191',
      race: 1,
      vocation: 6,
      lv: 58,
      talentIndex: 1,
      talents: { '16002': 4 }, // maxLv=4
    });
    const { ctx, frames } = makeCtx(p);
    resolveHandler(191)({ strValue: '16002', intValue: 0 }, ctx, 43);
    const f191 = frames.find((f) => f.id === 191);
    assert.ok(f191, '191 应回包');
    assert.equal(f191.code, -1, '191 max-level 拒绝必须回 code=-1');
    assert.equal(p.talents['16002'], 4, '存档等级不得越界');

    // 非天赋 mapId（MapManager.leaveMap）仍保持 code=0 回显
    const { ctx: ctx2, frames: frames2 } = makeCtx(p);
    resolveHandler(191)({ strValue: 'm1001', intValue: 0 }, ctx2, 44);
    assert.equal(frames2.find((f) => f.id === 191)?.code, 0, 'leaveMap 191 保持 code=0');
  });
});
