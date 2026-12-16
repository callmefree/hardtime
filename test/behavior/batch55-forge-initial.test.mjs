// batch55：精造首次入口闭环 —— 挑战装备掉落/存量自带初始精造属性（官服口径）。
// 官服证据：RuleData jingzao + 抓包 S2C_202/10 掉落帧 8/8 件带 forgeAttr；2888 件去重挑战装备 100% 非空。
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
const FI = await import('../../server/src/modules/shared/equip/forgeinitial.ts');
const { forgeBonusOf } = await import('../../server/src/modules/shared/equip/forgebonus.ts');
const { equipListOf } = await import('../../server/src/core/playerview.ts');

const mk = (over = {}) => ({
  id: 'p-b55', accountId: 'a-b55', name: 'b55', race: 1, vocation: 6, sex: 0, lv: 20, exp: 0,
  mapId: 'm1001', mapX: 0, mapY: 0, money: 0, gold: 0, createdAt: 1, items: [], tasks: [],
  acceptable: [], doneTasks: [], equipUse: 3, ...over,
});

test('batch55 挑战装备初始精造：蓝 3 条/紫 4 条、确定性、非挑战装备不生成', { skip: !HAS_FORGE_DATA }, () => {
  const blue = E.getEquip('E02010007');
  const purple = E.getEquip('E03030007');
  const plain = E.getEquip('F02000012');
  const a1 = F.fgInitialForge(blue, { itemLv: 15 }, 'u-1');
  const a2 = F.fgInitialForge(blue, { itemLv: 15 }, 'u-1');
  assert.equal(a1.attrs.length, 3, '精良品质最多 3 条');
  assert.equal(a1.score.length, 10);
  assert.deepEqual(a1, a2, '同 uuid 确定性稳定（存量补数据不随重登变化）');
  assert.ok(a1.attrs.every((a) => a.quality >= 1 && a.quality <= 5 && typeof a.attrParam === 'string'));
  const cands = new Set(F.fgCandidatesOf('E02010007', 15).map((c) => c.attrKey));
  assert.ok(a1.attrs.every((a) => cands.has(a.attrName)), '初始词条来自 JingzaoData place+lvs 候选池');
  assert.equal(new Set(a1.attrs.map((a) => a.attrName)).size, 3, '同件词条不重复');
  const p1 = F.fgInitialForge(purple, { itemLv: 42 }, 'u-2');
  assert.equal(p1.attrs.length, 4, '史诗品质最多 4 条');
  assert.equal(F.fgInitialForge(plain, { itemLv: 1 }, 'u-3'), null, '非挑战装备（jingZao 空）不生成');
});

test('batch55 存量/掉落补齐：缺 forgeAttr 补、已有属性不覆盖、lucky/stone=0', { skip: !HAS_FORGE_DATA }, () => {
  const it = { uuid: 'u-1', tempId: 'E02010007', itemLv: 15 };
  assert.equal(FI.fgEnsureInitialForge(it), true);
  assert.equal(it.forgeAttr.length, 3);
  assert.equal(it.forgeScore.length, 10);
  assert.equal(it.lucky, 0);
  assert.equal(it.stone, 0);
  const kept = [{ attrName: 'attackStrenVal', attrParam: '99', quality: 5 }];
  const forged = { uuid: 'u-9', tempId: 'E02010007', itemLv: 15, forgeAttr: kept, forgeScore: [1], lucky: 3, stone: 7 };
  assert.equal(FI.fgEnsureInitialForge(forged), false);
  assert.equal(forged.forgeAttr, kept, '已有 forgeAttr 绝不覆盖');
  assert.equal(forged.lucky, 3);
  assert.equal(forged.stone, 7);
  const p = mk({ items: [{ uuid: 'u-1', tempId: 'E02010007', itemLv: 15, bag: 3, slot: 0 }] });
  assert.equal(FI.fgEnsurePlayerInitialForge(p), 1);
  assert.equal(p.items[0].forgeAttr.length, 3);
});

test('batch55 下发即补齐：equipListOf 返回初始 forgeAttr 并进入面板汇总', { skip: !HAS_FORGE_DATA }, () => {
  const p = mk({ items: [{ uuid: 'u-1', tempId: 'E02010007', itemLv: 15, bag: 3, slot: 0 }] });
  const list = equipListOf(p, 3);
  assert.equal(list.length, 1);
  assert.equal((list[0].forgeAttr ?? []).length, 3, '挑战装备下发带 forgeAttr（客户端精造区/锤子入口条件）');
  assert.equal((list[0].forgeScore ?? []).length, 10);
  assert.ok(p.items[0].forgeAttr.length === 3, '实例同步补齐（61/面板同源）');
  const fb = forgeBonusOf(p);
  const rawSum = Object.values(fb.raw ?? {}).reduce((n, v) => n + Math.abs(Number(v) || 0), 0);
  assert.ok(fb.attackStrenVal + fb.defenseVal + fb.naiLiVal + fb.hpVal + rawSum > 0, '初始精造属性进入面板汇总');
});

test('batch55 源码守卫：登录/序列化/掉落/任务/邮件/开箱路径均调用初始精造补齐', () => {
  const src = (rel) => readFileSync(path.join(ROOT, rel), 'utf8');
  assert.ok(src('server/src/modules/blacksmith/forge.ts').includes('export function fgInitialForge'));
  const fi = src('server/src/modules/shared/equip/forgeinitial.ts');
  assert.ok(fi.includes("cfg.jingZao !== 1") && fi.includes('it.forgeAttr && it.forgeAttr.length'));
  for (const rel of [
    'server/src/index.ts',
    'server/src/core/playerview.ts',
    'server/src/modules/auth/index.ts',
    'server/src/modules/bag_equip/index.ts',
    'server/src/modules/task/index.ts',
    'server/src/modules/social/index.ts',
    'server/src/modules/shop/index.ts',
    'server/src/modules/guild/index.ts',
  ]) { const s = src(rel); assert.ok(s.includes('fgEnsureInitialForge') || s.includes('fgEnsurePlayerInitialForge'), rel + ' 未接初始精造补齐'); }
});
