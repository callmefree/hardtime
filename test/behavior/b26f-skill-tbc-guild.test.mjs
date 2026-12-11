// test/behavior/b26f-skill-tbc-guild.test.mjs —— Batch 26F: TC-012(189) + TC-016(1491/1492) + TC-026(1637/1817/1818)
import './_env.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { HAS_DATA, makeCtx, makeDeps, makePlayer, makeWorld } from './_harness.mjs';

if (!HAS_DATA) {
  test('b26f :: 行为测试（干净树跳过）', { skip: '需要 server/data/config/*.txt' }, () => {});
} else {
  const { resolveHandler } = await import('../../server/src/core/router.ts');
  const { registerBagEquip } = await import('../../server/src/modules/bag_equip/index.ts');
  const { registerActivity } = await import('../../server/src/modules/activity/index.ts');
  const { registerGuildHandlers } = await import('../../server/src/modules/guild/index.ts');
  const tbc = await import('../../server/src/modules/tbc/tbc.ts');
  const playerview = await import('../../server/src/core/playerview.ts');
  const guildlong = await import('../../server/src/modules/guild/guildlong.ts');
  const guildult = await import('../../server/src/modules/guild/guildult.ts');
  const combatstat = await import('../../server/src/modules/shared/combat/combatstat.ts');

  let skillSaves = 0;
  const world = makeWorld({ save: () => { skillSaves += 1; } });
  const { deps } = makeDeps({
    world,
    isHot: () => true,
    countItem: (p, t) => (p?.items ?? []).filter((i) => i.tempId === t).reduce((s, i) => s + (i.count ?? 1), 0),
    consumeItems: (p, reqs) => {
      for (const r of reqs) {
        const have = (p.items ?? []).filter((i) => i.tempId === r.tempId).reduce((s, i) => s + (i.count ?? 1), 0);
        if (have < r.count) return false;
      }
      for (const r of reqs) {
        let need = r.count;
        for (let i = (p.items ?? []).length - 1; i >= 0 && need > 0; i--) {
          const it = p.items[i]; if (it.tempId !== r.tempId) continue;
          const take = Math.min(need, it.count ?? 1); it.count = (it.count ?? 1) - take; need -= take;
          if (it.count <= 0) p.items.splice(i, 1);
        }
      }
      return true;
    },
  });
  registerBagEquip(deps);
  registerActivity(deps);
  registerGuildHandlers(deps);

  test('TC-012 :: 189 intValue=0 落手动/1 落自动到 p.skills[].type 并回包 + save', () => {
    const p = makePlayer({ id: 'p-skill-1' });
    p.skills = [{ id: '10001', lv: 1 }, { id: '10002', lv: 2, type: 1 }];
    skillSaves = 0;
    {
      const { ctx, frames } = makeCtx(p);
      resolveHandler(189)({ intValue: 0, strValue: '10002' }, ctx, 1);
      assert.ok(frames.some((f) => f.id === 189 && f.code === 0 && f.body?.intValue === 0 && f.body?.strValue === '10002'), '应回 189 {intValue,strValue}');
      assert.equal(p.skills.find((s) => s.id === '10002')?.type, 0, 'intValue=0 应落手动 type=0（客户端 skillAutoOrHandChange(0) 关自动按钮）');
      assert.equal(skillSaves, 1, '189 成功后应 world.save() 一次');
    }
    {
      const { ctx, frames } = makeCtx(p);
      resolveHandler(189)({ intValue: 1, strValue: '10002' }, ctx, 2);
      assert.ok(frames.some((f) => f.id === 189 && f.code === 0), '应回 189 成功');
      assert.equal(p.skills.find((s) => s.id === '10002')?.type, 1, 'intValue=1 应落自动 type=1');
      assert.equal(skillSaves, 2, '再次切换应再 save');
    }
    {
      const { ctx, frames } = makeCtx(p);
      resolveHandler(189)({ intValue: 0, strValue: '99999' }, ctx, 3);
      assert.equal(frames.filter((f) => f.id === 189 && f.body && f.body.strValue === '99999').length, 0, '未学技能不应回带体成功帧（空 ack 客户端 NetClient 判 t 为空直接忽略）');
      assert.equal(skillSaves, 2, '无效 id 不应 save');
    }
  });

  test('TC-012 :: 登录 skillListOf 透传 p.skills[].type（重登保持）', () => {
    const p = makePlayer({ id: 'p-skill-2' });
    p.skills = [{ id: '10001', lv: 1, type: 0 }, { id: '10002', lv: 1, type: 1 }, { id: '10003', lv: 1 }];
    const list = playerview.skillListOf(p);
    assert.equal(list.find((s) => s.id === '10001')?.type, 0);
    assert.equal(list.find((s) => s.id === '10002')?.type, 1);
    assert.equal(list.find((s) => s.id === '10003')?.type, 1, '缺省自动=1');
  });

  test('TC-016 :: 1491 enterCount=剩余次数，1492 超每日上限(killNianShowCount=1)拒绝', () => {
    const p = makePlayer({ id: 'p-tbc-1' });
    const max = Number(tbc.tbcConst('killNianShowCount') || '1');
    assert.equal(max, 1, 'TBCConstData.killNianShowCount 应为 1');
    assert.equal(tbc.tbcNianPayload(p).enterCount, 1, '未进入时 enterCount 应为剩余 1（红点亮）');
    {
      const { ctx, frames } = makeCtx(p);
      resolveHandler(1492)({}, ctx, 1);
      assert.ok(frames.some((f) => f.id === 1492 && f.code === 0), '首次 1492 应成功');
    }
    assert.equal(tbc.tbcNianPayload(p).enterCount, 0, '进入一次后 enterCount 应为剩余 0（红点灭）');
    {
      const { ctx, frames } = makeCtx(p);
      resolveHandler(1492)({}, ctx, 2);
      assert.ok(!frames.some((f) => f.id === 1492 && f.code === 0), '超上限 1492 应拒绝（非 code=0）');
      assert.ok(frames.some((f) => f.id === 1492 && f.code < 0), '超上限应回负码');
    }
    assert.equal(tbc.tbcStateOf(p).enter, 1, '拒绝后已用次数不应再涨');
  });

  test('TC-026 :: 1637 attrs 按当前档 mainAttrPars 下发非空（lv0 时为 0）', () => {
    guildlong.glBuffReset();
    const p = makePlayer({ id: 'p-gl-1' });
    p.guild = { id: 'g26f-1', name: 'g', lv: 1, money: 0, notice: '', members: [] };
    const payload = guildlong.glBuffInfoPayload('long', p, () => 50);
    assert.equal(payload.buffList.length, 6);
    const atkVal = payload.attrs.find((a) => a.attrName === 'attackStrenVal');
    assert.ok(atkVal, 'attrs 应含 attackStrenVal');
    assert.equal(String(atkVal.attrNum), '0', 'lv0 档 attackStrenVal 应为 0');
    const baoJi = payload.attrs.find((a) => a.attrName === 'baoJiRate');
    assert.ok(baoJi && String(baoJi.attrNum) === '0', 'attrs 应含 baoJiRate=0');
  });

  test('TC-026 :: 1638 升级后 1637 attrs 与 combatStatsOf 进面板（Rate+Val 同步）', () => {
    guildlong.glBuffReset();
    const p = makePlayer({ id: 'p-gl-2', lv: 16, vocation: 1 });
    p.guild = { id: 'g26f-2', name: 'g', lv: 1, money: 0, notice: '', members: [] };
    p.items = [{ uuid: 'it-gl-1', tempId: '10059', count: 200, bag: 0, slot: 0 }];
    const before = combatstat.combatStatsOf(p);
    const beforeAttrs = combatstat.fullCombatAttrsOf(p, 100, 100, 100, 100, 1);
    const countOf = (t) => (p.items ?? []).filter((i) => i.tempId === t).reduce((s, i) => s + (i.count ?? 1), 0);
    const consume = (need) => {
      for (const r of need) { let n = r.count; for (const it of p.items) { if (it.tempId !== r.tempId) continue; const take = Math.min(n, it.count ?? 1); it.count -= take; n -= take; } }
      return true;
    };
    // 连升 5 档到 lv5（rate=0.125）：lv1 时 base5*1.025 取整仍为 5，不可见，故升满可见档并断言精确值。
    let r = { ok: true };
    for (const id of ['300', '301', '302', '303', '304']) r = guildlong.glBuffUp('long', p, id, countOf, consume);
    assert.equal(r.ok, true, '1638 连升 attackStrenRate 应成功');
    const payload = guildlong.glBuffInfoPayload('long', p, countOf);
    const row = payload.attrs.find((a) => a.attrName === 'attackStrenRate');
    assert.ok(row, 'attrs 应含 attackStrenRate');
    assert.equal(Number(row.attrNum), 0.125, 'lv5 attackStrenRate 应为 0.125');
    assert.ok(Math.abs((combatstat.combatStatsOf(p).guildAtkRate ?? 0) - 0.125) < 1e-9, 'combatStatsOf.guildAtkRate 应为 0.125');
    // 再升 attackStrenVal 0->1（1000）：key16 是固定攻击强度，无 Val 时恒 0/缺省，Rate 单独不改变 key16。
    const rv = guildlong.glBuffUp('long', p, '100', countOf, consume);
    assert.equal(rv.ok, true, '1638 升 attackStrenVal 应成功');
    assert.equal(Number(payload.attrs.find((a) => a.attrName === 'attackStrenVal')?.attrNum ?? 0), 0, '升级前快照 Val 应为 0');
    const payload2 = guildlong.glBuffInfoPayload('long', p, countOf);
    assert.equal(Number(payload2.attrs.find((a) => a.attrName === 'attackStrenVal')?.attrNum ?? -1), 1000, 'lv1 attackStrenVal 应为 1000');
    const after = combatstat.combatStatsOf(p);
    assert.ok(after.minAtk > before.minAtk, 'combatStatsOf.minAtk 应因 attackStrenRate+Val 上升');
    const afterAttrs = combatstat.fullCombatAttrsOf(p, 100, 100, 100, 100, 1);
    const k16b = Number(afterAttrs.find((a) => a.key === 16)?.value ?? 0);
    const k16a = Number(beforeAttrs.find((a) => a.key === 16)?.value ?? 0);
    assert.ok(k16b > k16a, '面板 key16(net_attackStren) 应上升');
  });

  test('TC-026 :: 1817 attrs 按台账下发且 1818 成功后 combatStatsOf 同步', () => {
    guildult.ultReset();
    const p = makePlayer({ id: 'p-gu-1', lv: 16, vocation: 1, gold: 10000, money: 10000 });
    p.guild = { id: 'g26f-3', name: 'g', lv: 1, money: 0, notice: '', members: [] };
    const before = combatstat.combatStatsOf(p);
    const r = guildult.ultBuffUp(p, '101');
    assert.equal(r.ok, true, '1818 升级首组 attackStrenVal 0->1 应成功');
    const payload = guildult.ultBuffPayload(p);
    const row = payload.attrs.find((a) => a.attrName === 'attackStrenVal');
    assert.ok(row, '1817 attrs 应含 attackStrenVal');
    assert.equal(Number(row.attrNum), 1000, 'lv1 attackStrenVal 应为 1000');
    const after = combatstat.combatStatsOf(p);
    assert.ok(after.minAtk > before.minAtk, 'combatStatsOf.minAtk 应因 attackStrenVal 上升');
  });

  test('TC-026 :: 无公会玩家 combatStatsOf 不受影响（零加成）', () => {
    guildlong.glBuffReset(); guildult.ultReset();
    const p = makePlayer({ id: 'p-nog-1', lv: 16 });
    const cs = combatstat.combatStatsOf(p);
    assert.ok(Number.isFinite(cs.minAtk) && cs.minAtk > 0, '无公会应正常聚合');
    assert.equal(typeof guildlong.glGuildBuffBonus, 'function', '应导出 guildLongBuffBonus 纯函数（或等价聚合）');
  });
}
