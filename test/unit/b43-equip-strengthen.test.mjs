// batch43：强化加成固定读装备强化维度 weidu=2，不再随 p.equipUse 装备页过滤。
// 旧实现 equipUse=3 时用 [3] 过滤 strengLvs，而客户端/存档只写 2:<部位>，导致强化加成漏算。
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const ROOT = path.resolve(fileURLToPath(new URL('../../', import.meta.url)));
const HAS_STREN_DATA = existsSync(path.join(ROOT, 'server/data/config/StrenLvData.txt'))
  && existsSync(path.join(ROOT, 'server/data/config/StrenPlaceData.txt'));
const { maxHpOf, fullParamAttrsOf } = await import('../../server/src/core/progress.ts');
const { combatStatsOf } = await import('../../server/src/modules/shared/combat/combatstat.ts');

const mk = (over = {}) => ({
  id: 'p-b43', accountId: 'a-b43', name: 'b43', race: 1, vocation: 6, sex: 0, lv: 10, exp: 0,
  mapId: 'm1001', mapX: 0, mapY: 0, money: 0, gold: 0, createdAt: 1, items: [], tasks: [],
  acceptable: [], doneTasks: [], ...over,
});

test('batch43 强化加成不随 equipUse 页过滤：equipUse=2/3 同属性（数据表存在）', { skip: !HAS_STREN_DATA }, () => {
  const base = mk({ strengLvs: { '2:0': 4, '2:5': 4, '2:10': 3 } });
  const p2 = { ...base, equipUse: 2, items: [] };
  const p3 = { ...base, equipUse: 3, items: [] };
  assert.equal(maxHpOf(p3), maxHpOf(p2));
  const c2 = combatStatsOf(p2);
  const c3 = combatStatsOf(p3);
  assert.deepEqual([c3.minAtk, c3.maxAtk, c3.defense], [c2.minAtk, c2.maxAtk, c2.defense]);
  const noStren = mk({ equipUse: 3, items: [], strengLvs: {} });
  assert.ok(maxHpOf(p3) > maxHpOf(noStren), '2:* 强化 hpVal 必须重新计入 equipUse=3 的 maxHp');
});

test('batch43 equipUse=3 角色恢复 2:* 强化加成（maxHp/攻防不因页号为 3 变空）', { skip: !HAS_STREN_DATA }, () => {
  const plain = mk({ equipUse: 3, items: [], strengLvs: {} });
  const stren = mk({ equipUse: 3, items: [], strengLvs: { '2:0': 4 } });
  assert.ok(maxHpOf(stren) >= maxHpOf(plain));
  const a = combatStatsOf(plain);
  const b = combatStatsOf(stren);
  assert.ok(b.minAtk >= a.minAtk && b.maxAtk >= a.maxAtk && b.defense >= a.defense);
  // 至少一项强化数值确实进入面板（StrenPlaceData 的 part0 含 attackStrenVal/defenseVal）
  assert.ok(maxHpOf(stren) > maxHpOf(plain) || b.minAtk > a.minAtk || b.maxAtk > a.maxAtk || b.defense > a.defense);
});

test('batch43 源码守卫：强化统计不再按 equipUse 页过滤', () => {
  const progress = readFileSync(path.join(ROOT, 'server/src/core/progress.ts'), 'utf8');
  const combat = readFileSync(path.join(ROOT, 'server/src/modules/shared/combat/combatstat.ts'), 'utf8');
  const blacksmith = readFileSync(path.join(ROOT, 'server/src/modules/blacksmith/index.ts'), 'utf8');
  assert.ok(!progress.includes('strenAllBonus(p.strengLvs, use === 2 || use === 3 ? [use] : [2, 3])'), 'progress 仍按 equipUse 过滤强化');
  assert.ok(progress.includes('strenAllBonus(p.strengLvs, [STREN_TYPE_EQUIP])'));
  assert.ok(!combat.includes('strenAllBonus(p.strengLvs ?? {}, [...bags])'), 'combatstat 仍按页过滤强化');
  assert.ok(combat.includes('strenAllBonus(p.strengLvs ?? {}, [STREN_TYPE_EQUIP])'));
  assert.ok(!blacksmith.includes('equipUseBags(p)'), 'blacksmith 仍在属性推送里按页过滤');
});

test('batch43 登录 20029 与属性不受强化修复影响（equipUse=3 仍发 3）', () => {
  const p = mk({ equipUse: 3 });
  const m = Object.fromEntries(fullParamAttrsOf(p, { exp: 0, maxExp: 100, lv: p.lv, maxHp: 0, maxMp: 0 }, 0).map((x) => [x.key, x.value]));
  assert.equal(m[20029], '3');
});
