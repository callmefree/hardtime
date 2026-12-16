// batch53：精造属性下发/计算/面板计入（官服规则口径见 RuleData jingzao + client-hot-486 JingzaoDlg/EquipTipsBodyView）。
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const ROOT = path.resolve(fileURLToPath(new URL('../../', import.meta.url)));
const HAS_FORGE_DATA = existsSync(path.join(ROOT, 'server/data/config/JingzaoData.txt'))
  && existsSync(path.join(ROOT, 'server/data/config/EquipsData.txt'));
const F = await import('../../server/src/modules/blacksmith/forge.ts');
const E = await import('../../server/src/modules/shared/equip/equips.ts');
const { forgeBonusOf, forgeHpOf } = await import('../../server/src/modules/shared/equip/forgebonus.ts');
const { fourDimOf, maxHpOf } = await import('../../server/src/core/progress.ts');
const { combatStatsOf, combatStrenOf, fullCombatAttrsOf } = await import('../../server/src/modules/shared/combat/combatstat.ts');
const { equipListOf } = await import('../../server/src/core/playerview.ts');

const mk = (over = {}) => ({
  id: 'p-b53', accountId: 'a-b53', name: 'b53', race: 1, vocation: 6, sex: 0, lv: 10, exp: 0,
  mapId: 'm1001', mapX: 0, mapY: 0, money: 0, gold: 0, createdAt: 1, items: [], tasks: [],
  acceptable: [], doneTasks: [], equipUse: 3, ...over,
});

test('batch53 非挑战装备默认无精造属性（官服 42412 件样本口径）', { skip: !HAS_FORGE_DATA }, () => {
  assert.deepEqual(F.fgDefaultForge('E03030007', 'u1'), []);
  // batch55：挑战装备（jingZao=1）改为掉落自带初始精造属性；非挑战装备（F02 新兵装 jingZao 空）仍无。
  const p = mk({ items: [{ uuid: 'u1', tempId: 'F02000012', count: 1, bag: 3, slot: 0 }] });
  const list = equipListOf(p, 3);
  assert.equal(list.length, 1);
  assert.equal('forgeAttr' in list[0], false, '非挑战装备不应下发 forgeAttr');
  assert.equal('forgeScore' in list[0], false);
});

test('batch53 精造槽位按装备品质：精良 3 条 / 史诗传说 4 条', { skip: !HAS_FORGE_DATA }, () => {
  assert.equal(F.fgSlotsOf(E.getEquip('E02010007')), 3);
  assert.equal(F.fgSlotsOf(E.getEquip('E03030007')), 4);
  const q2 = F.fgRoll({ lucky: 0, itemLv: 10 }, E.getEquip('E02010007'), [], []);
  assert.equal(q2.attrs.length, 3);
  const q3 = F.fgRoll({ lucky: 0, itemLv: 10 }, E.getEquip('E03030007'), [], []);
  assert.equal(q3.attrs.length, 4);
  assert.ok(q3.attrs.every((a) => a.quality >= 1 && a.quality <= 5 && typeof a.attrParam === 'string'));
  assert.equal(q3.score.length, 10);
});

test('batch53 百分比精造属性保持小数（不四舍五入成 1）', { skip: !HAS_FORGE_DATA }, () => {
  assert.equal(F.fgValueOf(0.009, 4, 1, 'attackStrenRate'), '0.009');
  assert.equal(F.fgValueOf(0.009, 1, 1, 'hpRate'), '0.00225');
  assert.equal(F.fgValueOf(60, 1, 1, 'attackStrenVal'), '15');
});

test('batch53 精造属性计入手动/面板：四维、HP、攻防、攻强法强', { skip: !HAS_FORGE_DATA }, () => {
  const baseItem = { uuid: 'u1', tempId: 'E03030007', count: 1, bag: 3, slot: 0 };
  const plain = mk({ items: [{ ...baseItem }] });
  const forged = mk({
    items: [{
      ...baseItem,
      forgeAttr: [
        { attrName: 'naiLiVal', attrParam: '10', quality: 3 },
        { attrName: 'liLiangVal', attrParam: '5', quality: 2 },
        { attrName: 'hpVal', attrParam: '100', quality: 4 },
        { attrName: 'hpRate', attrParam: '0.1', quality: 3 },
        { attrName: 'attackStrenVal', attrParam: '50', quality: 5 },
        { attrName: 'attackStrenRate', attrParam: '0.1', quality: 4 },
        { attrName: 'defenseVal', attrParam: '30', quality: 3 },
        { attrName: 'skillDamageVal_20018', attrParam: '120', quality: 5 },
        { attrName: 'skillDamageRate_20018', attrParam: '0.03', quality: 1 },
      ],
    }],
  });
  const fb = forgeBonusOf(forged);
  assert.equal(fb.attackStrenVal, 50);
  assert.equal(fb.attackStrenRate, 0.1);
  assert.equal(fb.raw.attackStrenVal ?? 0, 0);
  assert.ok(Math.abs(fb.raw.skillDamageRate_20018 - 0.03) < 1e-9);
  const d0 = fourDimOf(plain);
  const d1 = fourDimOf(forged);
  assert.equal(d1.naiLi, d0.naiLi + 10);
  assert.equal(d1.liLiang, d0.liLiang + 5);
  const hp0 = maxHpOf(plain);
  const hp1 = maxHpOf(forged);
  const raw0 = hp0 - forgeHpOf(forged, hp0); // 仅用于确认 hpVal/hpRate 确实生效
  assert.ok(hp1 > hp0);
  assert.equal(forgeHpOf(forged, hp0), Math.round((hp0 + 100) * 1.1) - hp0);
  void raw0;
  const c0 = combatStatsOf(plain);
  const c1 = combatStatsOf(forged);
  assert.ok(c1.minAtk > c0.minAtk && c1.maxAtk > c0.maxAtk);
  assert.ok(c1.defense > c0.defense);
  const s0 = combatStrenOf(plain);
  const s1 = combatStrenOf(forged);
  assert.ok(s1.attackStren > s0.attackStren);
  const panel = Object.fromEntries(fullCombatAttrsOf(forged, 1, 1, hp1, 1000, 0, { atk: 0, mag: 0 }).map((x) => [x.key, Number(x.value)]));
  assert.equal(panel[5], d1.naiLi);
  assert.equal(panel[6], d1.liLiang);
  assert.equal(panel[18], hp1);
  assert.ok(panel[16] > 0);
});

test('batch53 精造属性只算已穿当前页且只算已保存 forgeAttr', () => {
  const attr = [{ attrName: 'attackStrenVal', attrParam: '50', quality: 5 }];
  const p2 = mk({ equipUse: 2, items: [{ uuid: 'u1', tempId: 'E03030007', count: 1, bag: 3, slot: 0, forgeAttr: attr }] });
  assert.equal(forgeBonusOf(p2).attackStrenVal, 0, '非当前页不计入');
  const p3 = mk({ equipUse: 3, items: [{ uuid: 'u1', tempId: 'E03030007', count: 1, bag: 3, slot: 0, forgeAttr: attr, pendingForge: [{ attrName: 'defenseVal', attrParam: '999', quality: 5 }] }] });
  assert.equal(forgeBonusOf(p3).attackStrenVal, 50);
  assert.equal(forgeBonusOf(p3).defenseVal, 0, '待保存预览不计入面板');
});

test('batch53 源码守卫：S2C_8/S2C_10 装备帧带精造字段，不再伪造默认精造', () => {
  const index = readFileSync(path.join(ROOT, 'server/src/index.ts'), 'utf8');
  const pv = readFileSync(path.join(ROOT, 'server/src/core/playerview.ts'), 'utf8');
  const bs = readFileSync(path.join(ROOT, 'server/src/modules/blacksmith/index.ts'), 'utf8');
  assert.ok(index.includes('forgeAttr') && index.includes('forgeScore') && index.includes("Number(it.lucky ?? 0) ? { lucky: Number(it.lucky) }"));
  assert.ok(!pv.includes('fgDefaultForge') && !pv.includes('fgScoreOf'), 'playerview 不再伪造默认精造');
  assert.ok(bs.includes('if (!cfg.jingZao) return ackCode(ctx, 61, -1, uuid)'));
  assert.ok(bs.includes('no-pending'), '61 type=1 无待保存属性应拒绝');
  assert.ok(bs.includes('fgRoll({ itemLv: it.itemLv, lucky: 0 }, cfg, [], [])'), '69 重置重新随机属性');
});
