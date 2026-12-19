// batch63：宝箱 magnificationCount 下限对齐、伙伴池空 accountId 归零、公会战力含装备加成。
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';

const HAS_DATA = existsSync(new URL('../../server/data/config/FubenConfig.txt', import.meta.url));
const SKIP = { skip: !HAS_DATA && 'no server/data' };

import { boxListBody } from '../../server/src/modules/shared/fuben/copyscene.ts';
import { partnerPoolOf } from '../../server/src/modules/shared/room/rooms.ts';
import { memberOfPlayer } from '../../server/src/modules/guild/guild.ts';
import { applyToGuild } from '../../server/src/modules/guild/guildsync.ts';

const mkPlayer = (id, accountId, over = {}) => ({
  id, accountId, name: '名' + id, race: 1, vocation: 1, sex: 1, lv: 60, exp: 0,
  mapId: 'm1001', mapX: 0, mapY: 0, money: 0, gold: 0, createdAt: 0, equipUse: 2,
  items: [{ uuid: 'u-' + id, tempId: 'E02030001', count: 1, bag: 2, slot: 0,
    random: { zhanli: 5000, mainAttr: [], specificAttr: [], appAttr: [] } }],
  skills: [], tasks: [], acceptable: [], doneTasks: [], cards: {}, mounts: [],
  ...over,
});

test('宝箱 magnificationCount：缺省/0 归一为 1 且与 boxCount 对齐，多倍>1 保留', SKIP, () => {
  const bosses = boxListBody('f1001', [], { playerId: 'me', teamMode: 1 }).boxes.map((b) => b.bossId);
  const zero = boxListBody('f1001', [], { playerId: 'me', teamMode: 1, magnification: 0, deadBoss: bosses });
  assert.equal(zero.magnificationCount, 1, 'magnification=0 下限应为 1');
  assert.ok(zero.boxes.every((b) => b.state === 1 && b.boxCount === 1));
  assert.equal(zero.boxes.reduce((n, b) => n + b.boxCount, 0), zero.boxes.length * zero.magnificationCount,
    '客户端 isOpen = sum(boxCount)==boxes.length*magnificationCount 应成立');

  const missing = boxListBody('f1001', [], { playerId: 'me', teamMode: 1, deadBoss: bosses });
  assert.equal(missing.magnificationCount, 1, '缺省 magnification 归一为 1');
  assert.equal(missing.boxes.reduce((n, b) => n + b.boxCount, 0), missing.boxes.length * missing.magnificationCount);

  const two = boxListBody('f1001', [], { playerId: 'me', teamMode: 1, magnification: 2, deadBoss: bosses });
  assert.equal(two.magnificationCount, 2, '多倍 2 保留');
  assert.ok(two.boxes.every((b) => b.boxCount === 2));
  assert.equal(two.boxes.reduce((n, b) => n + b.boxCount, 0), two.boxes.length * 2);
});

test('伙伴池：ownerId 空 / owner.accountId 空 → 空池；正常同账号返回其他角色', () => {
  const all = [
    mkPlayer('a1', 'accA'),
    mkPlayer('a2', 'accA'),
    mkPlayer('b1', 'accB'),
    mkPlayer('e1', ''),
    mkPlayer('e2', undefined),
  ];
  assert.deepEqual(partnerPoolOf(all, undefined).map((p) => p.id), [], 'ownerId 为空返回空池');
  assert.deepEqual(partnerPoolOf(all, '').map((p) => p.id), [], 'ownerId 空串返回空池');
  assert.deepEqual(partnerPoolOf(all, 'a1').map((p) => p.id), ['a2'], '同账号其他角色');
  assert.deepEqual(partnerPoolOf(all, 'e1').map((p) => p.id), [], 'owner accountId 空不与空串角色互串');
  assert.deepEqual(partnerPoolOf(all, 'e2').map((p) => p.id), [], 'owner accountId undefined 返回空池');
  assert.deepEqual(partnerPoolOf(all, 'nobody').map((p) => p.id), [], '不存在的 owner 返回空池');
});

test('公会成员/申请战力含装备加成（zhanliOf）', () => {
  const p = mkPlayer('g1', 'accG');
  const base = 1000 + p.lv * 20;
  const m = memberOfPlayer(p);
  assert.equal(m.zhanli, base + 5000, 'memberOfPlayer 含装备实例战力');
  assert.ok(m.zhanli > base, '含装备后严格大于基础斜率');

  const g = { id: 'guild-1', name: '会', lv: 1, money: 0, notice: '', members: [], applies: [], donate: { money: 0, gold: 0 }, log: [] };
  assert.equal(applyToGuild(g, p), true);
  assert.equal(g.applies.length, 1);
  assert.equal(g.applies[0].zhanli, base + 5000, '申请列表战力含装备');
});
