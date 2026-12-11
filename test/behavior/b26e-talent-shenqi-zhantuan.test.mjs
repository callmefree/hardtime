// test/behavior/b26e-talent-shenqi-zhantuan.test.mjs —— Batch 26E: TC-013(1562/1563) + TC-014(2077/2078) + TC-015(2071/2085/2086)
import './_env.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { HAS_DATA, makeCtx, makeDeps, makePlayer, makeWorld } from './_harness.mjs';

if (!HAS_DATA) {
  test('b26e :: 行为测试（干净树跳过）', { skip: '需要 server/data/config/*.txt' }, () => {});
} else {
  const { resolveHandler } = await import('../../server/src/core/router.ts');
  const { registerGuildHandlers } = await import('../../server/src/modules/guild/index.ts');
  const { registerBagEquip } = await import('../../server/src/modules/bag_equip/index.ts');
  const zhantuan = await import('../../server/src/modules/guild/zhantuan.ts');
  const shenqi = await import('../../server/src/modules/bag_equip/shenqi.ts');

  const { deps } = makeDeps({
    world: makeWorld({ save: () => {} }),
    isHot: () => true,
    consumeItems: (p, reqs) => {
      for (const r of reqs) {
        const have = (p.items ?? []).filter((i) => i.tempId === r.tempId).reduce((s, i) => s + (i.count ?? 1), 0);
        if (have < r.count) return false;
      }
      for (const r of reqs) {
        let need = r.count;
        for (let i = (p.items ?? []).length - 1; i >= 0 && need > 0; i--) {
          const it = p.items[i];
          if (it.tempId !== r.tempId) continue;
          const take = Math.min(need, it.count ?? 1);
          it.count = (it.count ?? 1) - take;
          need -= take;
          if (it.count <= 0) p.items.splice(i, 1);
        }
      }
      return true;
    },
  });
  registerGuildHandlers(deps);
  registerBagEquip(deps);

  test('TC-013 :: 1562 返回 ZhanTuanAttrData 主键并迁移旧 zt-card-* 存档', () => {
    const p = makePlayer({ id: 'p-zt-1', vocation: 1, lv: 20 });
    p.zhantuan = {
      cards: [
        { uuid: 'zt-card-1', status: 2 },
        { uuid: 'zt-card-2', status: 0 },
        { uuid: 'zt-card-3', status: 0 },
      ],
    };
    const { ctx, frames } = makeCtx(p);
    resolveHandler(1562)({}, ctx, 1);
    const f1562 = frames.find((f) => f.id === 1562);
    assert.ok(f1562, '应下发 1562');
    const jc = f1562.body.jiachengPlayer[0].jiacheng;
    assert.equal(jc.length, 6, '战士应有 6 张战团卡片 (11..16)');
    assert.equal(jc[0].uuid, '11');
    assert.equal(jc[0].status, 2, '旧 zt-card-1 status=2 应迁移保留为 11 status=2');
    assert.equal(jc[1].uuid, '12');
    assert.equal(jc[1].status, 1, 'lv20 应解锁第 2 张卡 12 为可领取(1)');
    assert.deepEqual(f1562.body.ids, ['11']);
    assert.equal(typeof zhantuan.ztCardAttrBonuses, 'function', '应导出 ztCardAttrBonuses');
    const bonus = zhantuan.ztCardAttrBonuses(p);
    assert.equal(bonus.hpVal, 5);
    assert.equal(bonus.liLiangVal, 2);
  });

  test('TC-013 :: 1563 领取有效卡片 12 成功并推 1562，非法/不可领卡片拒绝', () => {
    const p = makePlayer({ id: 'p-zt-2', vocation: 1, lv: 20 });
    const { ctx, frames } = makeCtx(p);
    resolveHandler(1563)({ str: '12' }, ctx, 2);
    assert.ok(frames.some((f) => f.id === 1563 && f.code === 0), '1563 应 ack code=0');
    const push1562 = frames.find((f) => f.id === 1562);
    assert.ok(push1562.body.ids.includes('12'), '1562.ids 应包含已领取的 12');

    const { ctx: ctxBad, frames: badFrames } = makeCtx(p);
    resolveHandler(1563)({ str: 'zt-card-1' }, ctxBad, 3);
    assert.ok(badFrames.some((f) => f.id === 1563 && f.code === -1), '无效 uuid 应拒绝');
  });

  test('TC-014 :: 2078 校验激活/等级/前置/点数，不满足拒绝且不加点', () => {
    const p = makePlayer({ id: 'p-sq-tal', vocation: 1, lv: 60 });
    p.shenqi = { '10001': { status: 1, level: 10, starLv: 0, gongMingLv: 0, gongMingVal: 0, enable: 1, skin: '' } };
    p.shenqiTalent = {};
    // 1002 需要 needLv=5 且前置 1001>=1；未点 1001 时应拒绝
    {
      const { ctx, frames } = makeCtx(p);
      resolveHandler(2078)({ strValue: '10001', strValue2: '1002' }, ctx, 10);
      assert.ok(frames.some((f) => f.id === 2078 && f.code === -1), '未满足前置 1001 时 1002 应拒绝');
      assert.equal(p.shenqiTalent['1002'] ?? 0, 0);
    }
    // 1001 满足条件（lv10 有 1 点天赋），第一次升级成功
    {
      const { ctx, frames } = makeCtx(p);
      resolveHandler(2078)({ strValue: '10001', strValue2: '1001' }, ctx, 11);
      assert.ok(frames.some((f) => f.id === 2078 && f.code === 0), '1001 首次升级应成功');
      assert.equal(p.shenqiTalent['1001'], 1);
    }
    // 可用点数已耗尽（共 1 点已用 1 点），再升 1001 应拒绝
    {
      const { ctx, frames } = makeCtx(p);
      resolveHandler(2078)({ strValue: '10001', strValue2: '1001' }, ctx, 12);
      assert.ok(frames.some((f) => f.id === 2078 && f.code === -1), '点数不足时 2078 应拒绝');
      assert.equal(p.shenqiTalent['1001'], 1);
    }
  });

  test('TC-014 :: 2077 重置校验已点数量与重置费(10004,100)，不足拒绝且不扣费', () => {
    const p = makePlayer({ id: 'p-sq-rst', vocation: 1, lv: 60, gold: 50 });
    p.shenqi = { '10001': { status: 1, level: 10, starLv: 0, gongMingLv: 0, gongMingVal: 0, enable: 1, skin: '' } };
    p.shenqiTalent = { '1001': 1 };
    // 绑钻 50 < 100，应拒绝且不清空、不扣钱
    {
      const { ctx, frames } = makeCtx(p);
      resolveHandler(2077)({ str: '10001' }, ctx, 20);
      assert.ok(frames.some((f) => f.id === 2077 && f.code === -1), '绑钻不足 100 应拒绝重置');
      assert.equal(p.gold, 50);
      assert.equal(p.shenqiTalent['1001'], 1);
    }
    // 绑钻 150 >= 100，重置成功并扣 100
    p.gold = 150;
    {
      const { ctx, frames } = makeCtx(p);
      resolveHandler(2077)({ str: '10001' }, ctx, 21);
      assert.ok(frames.some((f) => f.id === 2077 && f.code === 0), '绑钻充足应重置成功');
      assert.equal(p.gold, 50);
      assert.equal(p.shenqiTalent['1001'] ?? 0, 0);
    }
  });

  test('TC-015 :: 2071 下发 ShenqiPiFuData SQPI* 主键并迁移旧 PFID* 存档', () => {
    const p = makePlayer({ id: 'p-sq-pf1', vocation: 1, lv: 60 });
    p.shenqi = { '10001': { status: 1, level: 1, starLv: 0, gongMingLv: 0, gongMingVal: 0, enable: 1, skin: '' } };
    p.shenqiPifu = { hl_001: 'PFID0001' };
    const { ctx, frames } = makeCtx(p);
    resolveHandler(2071)({}, ctx, 30);
    const f2071 = frames.find((f) => f.id === 2071);
    assert.ok(f2071, '应下发 2071');
    const row10001 = f2071.body.info.find((r) => r.id === '10001');
    assert.ok(row10001, '应有 10001 神器');
    assert.ok(row10001.pifuInfo.some((x) => x.id === 'SQPI11001'), '应使用 ShenqiPiFuData 主键 SQPI11001');
    assert.ok(!row10001.pifuInfo.some((x) => x.id.startsWith('PFID')), '不应再出现 PFID*');
    assert.equal(p.shenqiPifu['10001'], 'SQPI11001', '旧 PFID0001 应迁移为默认 SQPI11001');
    assert.equal(p.shenqiPifu.hl_001, undefined, '旧 hl_001 键应清理');
  });

  test('TC-015 :: 2086 激活皮肤校验并消耗材料，2085 穿戴/卸下仅限已解锁 SQPI*', () => {
    const p = makePlayer({ id: 'p-sq-pf2', vocation: 1, lv: 60, items: [] });
    p.shenqi = { '10001': { status: 1, level: 1, starLv: 0, gongMingLv: 0, gongMingVal: 0, enable: 1, skin: '' } };
    // 无材料激活 SQPI11019 应拒绝
    {
      const { ctx, frames } = makeCtx(p);
      resolveHandler(2086)({ strValue: '10001', strValue2: 'SQPI11019' }, ctx, 40);
      assert.ok(frames.some((f) => f.id === 2086 && f.code === -1), '缺材料激活应拒绝');
    }
    // 未解锁时穿戴 SQPI11019 应拒绝
    {
      const { ctx, frames } = makeCtx(p);
      resolveHandler(2085)({ strValue: '10001', strValue2: 'SQPI11019' }, ctx, 41);
      assert.ok(frames.some((f) => f.id === 2085 && f.code === -1), '未解锁穿戴应拒绝');
    }
    // 给材料 I0030139 x1 后 2086 激活成功并扣材料
    p.items.push({ uuid: 'it-sq-1', tempId: 'I0030139', count: 1, bag: 0, slot: 0, isBind: 1 });
    {
      const { ctx, frames } = makeCtx(p);
      resolveHandler(2086)({ strValue: '10001', strValue2: 'SQPI11019' }, ctx, 42);
      const f2086 = frames.find((f) => f.id === 2086 && f.code === 0);
      assert.ok(f2086, '材料充足应激活成功');
      const skin = f2086.body.pifuInfo.find((x) => x.id === 'SQPI11019');
      assert.equal(skin.status, 1);
      assert.equal(p.items.filter((i) => i.tempId === 'I0030139').length, 0, '应消耗 I0030139');
    }
    // 2085 穿戴 SQPI11019 成功，再卸下穿默认 SQPI11001 成功
    {
      const { ctx, frames } = makeCtx(p);
      resolveHandler(2085)({ strValue: '10001', strValue2: 'SQPI11019' }, ctx, 43);
      const f2085 = frames.find((f) => f.id === 2085 && f.code === 0);
      assert.equal(f2085.body.pifuInfo.find((x) => x.id === 'SQPI11019').enable, 1);
    }
    {
      const { ctx, frames } = makeCtx(p);
      resolveHandler(2085)({ strValue: '10001', strValue2: 'SQPI11001' }, ctx, 44);
      const f2085 = frames.find((f) => f.id === 2085 && f.code === 0);
      assert.equal(f2085.body.pifuInfo.find((x) => x.id === 'SQPI11001').enable, 1);
    }
  });
}
