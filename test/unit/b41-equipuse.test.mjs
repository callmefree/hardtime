// batch41（equippage1215）：fullParamAttrsOf 状态联动参数键回归。
// 20029 net_usingEquipIndex 跟 p.equipUse；20008 net_guild_job 跟帮派成员 rank；
// 20091 net_shenqipifu_id 跟已选神器皮肤（'1' 是已解锁标记，不是当前穿戴）。
import test from 'node:test';
import assert from 'node:assert/strict';
import { fullParamAttrsOf } from '../../server/src/core/progress.ts';

const mk = (over = {}) => ({
  id: 'p-b41', accountId: 'a-b41', name: 'b41', race: 1, vocation: 1, sex: 0, lv: 10, exp: 0,
  mapId: 'm1001', mapX: 0, mapY: 0, money: 0, gold: 0, createdAt: 1, items: [], tasks: [],
  acceptable: [], doneTasks: [], ...over,
});
const attrMap = (p) => Object.fromEntries(fullParamAttrsOf(p, { exp: 0, maxExp: 100, lv: p.lv, maxHp: 0, maxMp: 0 }, 0).map((a) => [a.key, a.value]));

test('20029 老号 equipUse=2 登录下发 2（不再硬编码 3 显示空页）', () => {
  assert.equal(attrMap(mk({ equipUse: 2 }))[20029], '2');
  assert.equal(attrMap(mk({}))[20029], '2');
});
test('20029 新号 equipUse=3 保持 3', () => {
  assert.equal(attrMap(mk({ equipUse: 3 }))[20029], '3');
});
test('20008 无帮派 -1；有帮派按成员真实 rank（会长 1 / 成员 4）', () => {
  assert.equal(attrMap(mk())[20008], '-1');
  const p = mk({ guild: { id: 'g1', name: 'g', lv: 1, money: 0, notice: '', members: [{ id: 'other', rank: 1 }, { id: 'p-b41', rank: 4 }] } });
  assert.equal(attrMap(p)[20008], '4');
  p.guild.members[1].rank = 1;
  assert.equal(attrMap(p)[20008], '1');
});
test('20091 已选神器皮肤随存档下发，忽略已解锁标记 1', () => {
  assert.equal(attrMap(mk())[20091], '');
  assert.equal(attrMap(mk({ shenqiPifu: { '10001': 'SQPI11002', 'SQPI11001': '1' } }))[20091], 'SQPI11002');
});
