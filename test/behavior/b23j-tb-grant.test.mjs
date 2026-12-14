// test/behavior/b23j-tb-grant.test.mjs —— batch23j：团员活动（TuanBen）奖励到账 + 顶级后延伸奖励。
//
// 现场（v01 2026-12-10 18:37，术士 奈何桥 pmxenh9a331m）：
//   「结晶之证」59 级、经验 300/200、持有结晶 0；1207 领 id=8 回 code=0 但 world.json 里没有 11007；
//   顶级后 1208 连发 4 次全 REJECT。
//
// 根因 1：index.ts 的 grantSignItems 用 /^\d+$/ 判定「虚拟货币」，11007（柯尼斯结晶，ItemData
//         mainType=1、isinBag=1）被折成 `p.money += scaleGoldMoney(n)`（银币），背包永远 0 个。
// 根因 2：tbClaimableRows 只看 TbJuanxianData 表行，顶级（type2 = level 31 / cond 10100）之后
//         表行恒空 ⇒ 1208 恒 REJECT；客户端 TBZhanlingItem.initMaxData 却有「延伸奖励」通道
//         （TbConstData.jieJingYanShen），领取次数 = level - receivedLevel - 1。
// 根因 3：tbLevelOf 顶级后少加一级，客户端 getNewProgressValue 的 level>maxLevel 分支因此算出
//         16000-10100-200*(60-31-1)=300 ⇒ 面板「300/200」越界、等级少显示 1（59 级）。
import './_env.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { HAS_DATA, makeCtx, makeDeps, makePlayer } from './_harness.mjs';

const skip = !HAS_DATA ? 'no server/data' : false;
const G = HAS_DATA ? await import('../../server/src/core/grant.ts') : null;
const TB = HAS_DATA ? await import('../../server/src/modules/fuben_room/tuanben.ts') : null;
const { registerFubenRoom } = HAS_DATA
  ? await import('../../server/src/modules/fuben_room/index.ts')
  : { registerFubenRoom: () => {} };
const { resolveHandler } = HAS_DATA
  ? await import('../../server/src/core/router.ts')
  : { resolveHandler: () => null };

// 模块只注册一次（router 对重复 msgId 直接抛错）：grantSignItems 记到共享数组，各用例自行清空。
const granted = [];
if (HAS_DATA) {
  const { deps } = makeDeps({
    world: { players: [], save: () => {}, listByAccount: () => [] },
    grantSignItems: (_ctx, p, body) => { for (const [t, n] of body.items ?? []) granted.push([t, n]); },
  });
  registerFubenRoom(deps);
}

/** 带本轮 anchor 的 TB 玩家夹具（tbStateOf 在 anchor 不符时会整块重置）。 */
function tbPlayer(tuanben) {
  return makePlayer({ lv: 60, tuanben: { anchor: TB.tbWindow().start, sign: [], signAward: [], tasks: {}, cost: {}, money: {}, recharge: {}, ...tuanben } });
}

test('23J :: 奖励 id 分流 —— 11006/11007 是背包道具，不再当货币', { skip }, () => {
  // 旧实现 isVirtualItem=/^\d+$/ 把这两个折成银币，是「结晶 0 个」的直接原因
  assert.equal(G.grantKindOf('11007'), 'item', '柯尼斯结晶必须走背包');
  assert.equal(G.grantKindOf('11006'), 'item', '柯尼斯甲壳必须走背包');
  assert.equal(G.grantKindOf('10063'), 'item', '金票也是 ItemData isinBag=1 的背包道具');
  assert.equal(G.grantKindOf('I0020005'), 'item');
  assert.equal(G.grantKindOf('10010'), 'exp');
  assert.equal(G.grantKindOf('10001'), 'money');
  assert.equal(G.grantKindOf('10002'), 'money');
  assert.equal(G.grantKindOf('10003'), 'gold');
  assert.equal(G.grantKindOf('10004'), 'gold');
  assert.equal(G.grantKindOf('11002'), 'contrib');
  assert.equal(G.grantKindOf('10201'), 'wallet');
  assert.equal(G.grantKindOf('1234567'), 'drop', 'ItemData 里没有的数字 id 记 GRANT DROP，不折银币');
});

test('23J :: 同名奖励合并计数', { skip }, () => {
  assert.deepEqual(G.mergeGrantItems([['A', 1], ['B', 2], ['A', 3], ['C', 0]]), [['A', 4], ['B', 2]]);
});

test('23J :: TbTaskData awards 解析（id 8 = 11007,50）', { skip }, () => {
  assert.deepEqual(TB.tbItems('11007,50'), [['11007', 50]]);
  const p = tbPlayer({ cost: { '11007': 200 } });
  const r = TB.tbTaskClaim(p, 2, 8);
  assert.equal(r.ok, true);
  assert.deepEqual(r.grants, [['11007', 50]], '任务 8 的奖励就是 50 个结晶');
  assert.equal(p.tuanben.tasks['8'], 1, '领完必须落已领标记（补发脚本按它重算）');
});

test('23J :: 顶级后等级口径（客户端 level = 正在填的那一级）', { skip }, () => {
  // 官服抓包锚点：jinduValue=0 的 1206 就是 level=1（captures/traffic-1794880765318.jsonl）
  assert.equal(TB.tbLevelOf(2, 0), 1);
  assert.equal(TB.tbLevelOf(2, 100), 2);
  // 顶级 type2 = level 31 / cond 10100：刚满顶就是下一级（客户端 level>maxLevel 分支要求）
  assert.equal(TB.tbLevelOf(2, 10100), 32);
  assert.equal(TB.tbLevelOf(2, 10300), 33);
  // v01 实测 jindu=16000：旧公式 60 ⇒ 面板 300/200；修后 61 ⇒ 100/200、等级 60 级
  assert.equal(TB.tbLevelOf(2, 16000), 61);
  assert.equal(TB.tbLevelOf(1, 4100), 27);
});

test('23J :: 顶级后领延伸奖励（jieJingYanShen），领完 received 跟进且不重复', { skip }, () => {
  const p = tbPlayer({ jindu: { '1': 0, '2': 16000 }, received: { '1': 26, '2': 31 } });
  const r = TB.tbZhanlingClaim(p, 2);
  assert.equal(r.ok, true, '旧实现这里恒 false（表行空）⇒ 1208 REJECT');
  assert.equal(r.ext, 29, '16000 点 = 31 级满 + 29 个 200 点档');
  assert.deepEqual(r.grants, [['I0090071', 29], ['I0090063', 29]], 'jieJingYanShen = I0090071,1;I0090063,1');
  assert.equal(p.tuanben.received['2'], 60);
  // 客户端 TBZhanlingItem.initMaxData：l = level - receivedLevel - 1 ⇒ 61-60-1 = 0，按钮变灰
  assert.equal(TB.tbZhanlingClaim(p, 2).ok, false);
});

test('23J :: 甲壳（type1）同理：顶级后每 200 点一次 jiaKeYanShen', { skip }, () => {
  const p = tbPlayer({ jindu: { '1': 4300, '2': 0 }, received: { '1': 26, '2': 31 } });
  const r = TB.tbZhanlingClaim(p, 1);
  assert.equal(r.ok, true);
  assert.equal(r.ext, 1);
  assert.deepEqual(r.grants, [['I0090070', 1], ['I0010007', 1]]);
  assert.equal(p.tuanben.received['1'], 27);
});

test('23J :: 表内等级仍按行发奖（jindu 200 → 第 1、2 档）', { skip }, () => {
  const p = tbPlayer({ jindu: { '1': 0, '2': 200 }, received: { '1': 0, '2': 0 } });
  const r = TB.tbZhanlingClaim(p, 2);
  assert.equal(r.ok, true);
  assert.deepEqual(r.grants, [
    ['I0020005', 200], ['I0010007', 1], ['I0030003', 100], ['I0020004', 200],
  ]);
  assert.equal(p.tuanben.received['2'], 2, '表内最高可领档是 level 2（jindu 200 ≥ cond 100）');
});

test('23J :: 1208 顶级后 ack code=0、发延伸奖励、推 1206（旧实现 -1）', { skip }, () => {
  granted.length = 0;
  const p = tbPlayer({ jindu: { '1': 0, '2': 16000 }, received: { '1': 26, '2': 31 } });
  const { ctx, frames } = makeCtx(p);
  resolveHandler(1208)({ it: 2 }, ctx, 7);
  assert.equal(frames.filter((f) => f.id === 1208 && f.code === 0).length, 1, '1208 必须回 ack code=0');
  assert.ok(granted.some(([t]) => t === 'I0090071'), '延伸奖励必须下发');
  const panel = frames.find((f) => f.id === 1206);
  assert.equal(panel?.body?.level, 61, '1206 等级 = 61（面板显示 60 级、100/200）');
});

test('23J :: 1207 任务奖励走 11007 道具而不是银币（端到端回包 + 发放口径）', { skip }, () => {
  granted.length = 0;
  const p = tbPlayer({ cost: { '11007': 3200 } });
  p.money = 1000;
  const { ctx, frames } = makeCtx(p);
  resolveHandler(1207)({ it1: 2, it2: 8 }, ctx, 9);
  assert.equal(frames.filter((f) => f.id === 1207 && f.code === 0).length, 1);
  assert.deepEqual(granted, [['11007', 50]], '必须是 11007×50 进背包，且不是 10002/10004 银币');
  assert.equal(p.money, 1000, '领任务不得改钱包');
});
