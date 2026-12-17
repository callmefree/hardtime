// batch62：宝箱状态/一键前置条件、房间成员真实战力装备、伙伴池=同账号其他角色（按副本等级筛选）。
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';

const HAS_DATA = existsSync(new URL('../../server/data/config/FubenConfig.txt', import.meta.url));
const SKIP = { skip: !HAS_DATA && 'no server/data' };
import { boxListBody } from '../../server/src/modules/shared/fuben/copyscene.ts';
import * as R from '../../server/src/modules/shared/room/rooms.ts';
import * as Y from '../../server/src/modules/skill_talent/yongbing.ts';

const alt = (i, lv = 80) => ({
  id: 'alt-' + i, accountId: 'accA', name: '伙伴' + i, race: 1, vocation: 1, sex: 1, lv, exp: 0,
  mapId: 'm1001', mapX: 0, mapY: 0, money: 0, gold: 0, createdAt: 0, equipUse: 2,
  items: [{ uuid: 'u' + i, tempId: 'E02030001', count: 1, bag: 2, slot: 0, random: { zhanli: 20000, mainAttr: [], specificAttr: [], appAttr: [] } }],
  skills: [], tasks: [], acceptable: [], doneTasks: [], cards: {}, mounts: [],
});
const owner = { id: 'me', accountId: 'accA', name: '我', race: 1, vocation: 1, sex: 1, lv: 60, exp: 0, mapId: 'm1001', mapX: 0, mapY: 0, money: 0, gold: 0, createdAt: 0, equipUse: 2, items: [{ uuid: 'me1', tempId: 'E02030001', count: 1, bag: 2, slot: 0, random: { zhanli: 5000, mainAttr: [], specificAttr: [], appAttr: [] } }], skills: [], tasks: [], acceptable: [], doneTasks: [], cards: {}, mounts: [] };

test('boxListBody：未击杀 UNCLAIMED / 已击杀 CLAIMABLE / 已开 CLAIMED', SKIP, () => {
  const bosses = boxListBody('f1001', [], { playerId: 'me' }).boxes.map((b) => b.bossId);
  const initial = boxListBody('f1001', [], { playerId: 'me', teamMode: 1, allocationType: 0, magnification: 2 });
  assert.equal(initial.boxes.length, 4);
  assert.ok(initial.boxes.every((b) => b.state === 0 && b.boxCount === 0));
  assert.equal(initial.teamMode, 1);
  const mid = boxListBody('f1001', [], { playerId: 'me', deadBoss: [bosses[1]], openedBoss: [bosses[2]], magnification: 2 });
  assert.equal(mid.boxes[0].state, 0);
  assert.equal(mid.boxes[1].state, 1);
  assert.equal(mid.boxes[1].boxCount, 2);
  assert.equal(mid.boxes[2].state, 2);
  assert.equal(mid.boxes[2].boxCount, 0);
  const legacy = boxListBody('f1001', [0], { deadBoss: bosses });
  assert.equal(legacy.boxes[0].state, 2);
  assert.equal(legacy.boxes[3].state, 1);
});

test('伙伴池：同账号其他角色 + 副本等级过滤 + 真实 ViewPlayer/装备/战力/装等', SKIP, () => {
  const pool = [alt(1), alt(2), alt(3), alt(4), alt(5), alt(6, 5)];
  R.setPartnerPoolProvider((ownerId) => ownerId ? pool : pool);
  const filtered = R.partnerCatalog(owner, { mapId: 'S_f1002' });
  assert.equal(filtered.length, 5, 'Lv5 角色被 S_f1002 的 checkPartnerLv=18 过滤');
  const views = R.partnerPlayers(owner, { mapId: 'S_f1002' });
  assert.equal(views.length, 5);
  const v = views[0];
  assert.equal(v.playerMsg.zhanli, 22600);
  assert.equal(v.playerMsg.equiplv, 40);
  assert.equal(v.masterName, owner.name);
  assert.equal(v.equipList.length, 16);
  assert.equal(v.cpEquipList.length, 16);
  assert.ok(v.equipList[0].tempId);
  assert.equal(R.partnerCatalog(owner, { mapId: 'S_f1002' }).length, 5);
  assert.equal(R.partnerCatalog(owner, { mapId: 'S_f1003' }).length, 5, 'S_f1003 checkPartnerLv=23 仍过滤 Lv5');
});

test('房间成员：真实战力/装等 + 16 槽装备明细 + 伙伴 masterName', SKIP, () => {
  const m = R.memberOf(owner);
  assert.equal(m.zhanli, 1000 + 60 * 20 + 5000);
  assert.equal(m.equipLv, 40);
  R.setRoomDetailResolver((id) => id === owner.id ? { view: { playerMsg: { id: owner.id, name: owner.name, lv: owner.lv, vocation: owner.vocation, zhanli: m.zhanli, equiplv: 40, touxiangId: '', pifuId: '' }, attrs: [], equipList: Array.from({ length: 16 }, (_, i) => i === 0 ? { tempId: 'E02030001' } : {}), cpEquipList: Array.from({ length: 16 }, () => ({})), skillList: [], currEquipUse: 2 } } : null);
  const room = R.createRoom('S_f1002', m, { pushId: 303 });
  assert.equal(R.addRobotToRoom(room, 'alt-1', owner), true);
  const body = R.roomPayload(room, owner.id);
  assert.equal(body.playersNum, 2);
  assert.equal(body.ginfoList.length, 2);
  assert.equal(body.playerInfo[0].playerMsg.zhanli, m.zhanli);
  assert.equal(body.playerInfo[0].equipList.length, 16);
  assert.equal(body.playerInfo[1].masterName, owner.name);
  assert.equal(body.playerInfo[1].playerMsg.zhanli, 22600);
  assert.equal(body.playerInfo[1].playerMsg.equiplv, 40);
});

test('佣兵 1006/1010：同口径真实角色 + 团本等级/装等/战力筛选 + 空态', SKIP, () => {
  const pool = [alt(1), alt(2), alt(3), alt(4), alt(5), alt(6, 5)];
  R.setPartnerPoolProvider(() => pool);
  const p = { ...owner, accountId: 'accA' };
  const roster = Y.ybPartnerRoster(p, 'T_f1007');
  assert.equal(roster.length, 5);
  const payload = Y.ybPartnersPayload(p, 'T_f1007');
  assert.equal(payload.players.length, 5);
  assert.equal(payload.skillPrograms.length, 5);
  assert.ok(payload.players.every((v) => v.playerMsg.equiplv === 40 && v.playerMsg.zhanli === 22600));
  const rec = Y.ybRecruitPayload(p, 'T_f1007', 0, 0, 0);
  assert.equal(rec.totalNum, 5);
  assert.equal(rec.list.length, 5);
  assert.ok(rec.list.every((r) => r.price === 5 && r.power === 22600));
  R.setPartnerPoolProvider(() => []);
  assert.equal(Y.ybPartnersPayload(p, 'T_f1007').players.length, 0);
  assert.equal(Y.ybRecruitPayload(p, 'T_f1007', 0, 0, 0).totalNum, 0);
});