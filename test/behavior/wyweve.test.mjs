// test/behavior/wyweve.test.mjs —— 万圣夜 WYWEve（1.0.486 新增）C2S handler 真实契约。
//
// 依据（client-486 单行解包文件按字符 offset 标注，详见 server/src/modules/activity/wyweve.ts 顶部）：
//   WYWEveManager.ts @2684 dealMsg_2151：awards/leiJiAwards 里 state==2 才亮签到红点；
//   WYWEveSignView.ts @4212 getPanelReward：`0==e.id ? WYWSignedData : WYWSignedAwardData` ⇒ 2152 的 id 是表选择器；
//   @5197/@5325 getStatus/getStatus1 按 qdIndex / id 查 state；
//   WYWEvePassDlg.ts @3055 updatePanel + @6121 getReward：it2/it3 0 未达成 / 1 可领 / 2 已领，2154 只带 {it1:-1,it2:track}；
//   SpringBuyVitDlg.ts @4224：wywEve 分支 2155 的 it = 要补的活跃度点数；
//   WYWEveGiftDlg.ts @3531 showPanelData 用 list[].intValue 与 buyNum 比；@8471 发 2157；
//   WYWEveExchangeDlg.ts @5130 showPanelData 读 ydcount/ydAllcount/huodongdata；@4844/@1391 发 2159（只判 code）；
//   WYWEveRuQinDlg.ts @4512 donate 是百分比；@5917 remainingTime 毫秒；@7691 发 2162（只判 code）；@7482 发 2163。
//
// 说明：P6-2 起 WYW* 12 张官方表已入库 server/data/config；本测试既断言协议字段/状态机，
// 也用 configRows 读表证明模块常量确实来自官方 1.0.486 表（不是本地设计值）。
import './_env.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { HAS_DATA, makeCtx, makeDeps, makePlayer } from './_harness.mjs';
import { configRows, configConst } from '../../server/src/core/configtable.ts';

const { resolveHandler } = HAS_DATA ? await import('../../server/src/core/router.ts') : { resolveHandler: () => null };
const mod = HAS_DATA ? await import('../../server/src/modules/activity/wyweve.ts') : null;

// 真账本 deps：countItem/consumeItems 直接读写 p.items，pushGoldAll/pushItemStock 记调用次数。
const calls = [];
const world = { players: [], save: () => { calls.push('save'); }, byId: () => null, allPlayers: () => [] };
const depsBase = makeDeps({
  world,
  countItem: (p, tempId) => (p.items ?? []).filter((i) => i.tempId === tempId).reduce((n, i) => n + i.count, 0),
  consumeItems: (p, need) => {
    for (const n of need) {
      const have = (p.items ?? []).filter((i) => i.tempId === n.tempId).reduce((s, i) => s + i.count, 0);
      if (have < n.count) return false;
    }
    for (const n of need) {
      let left = n.count;
      for (const it of p.items ?? []) {
        if (left <= 0) break;
        if (it.tempId !== n.tempId) continue;
        const take = Math.min(it.count, left);
        it.count -= take;
        left -= take;
      }
      p.items = (p.items ?? []).filter((i) => i.count > 0);
    }
    calls.push('consume');
    return true;
  },
  pushGoldAll: () => { calls.push('gold'); },
  pushItemStock: () => { calls.push('stock'); },
});
if (HAS_DATA) mod.registerWyweve(depsBase.deps);

const h = (id) => resolveHandler(id);
const player = (extra = {}) => makePlayer(extra);
const frameOf = (frames, id) => frames.filter((f) => f.id === id);
const okFrame = (frames, id) => frames.find((f) => f.id === id && f.code === 0);
const int = (v) => Number.isInteger(v);

test('配置来源：WYWEVE_* 常量逐项等于官方 1.0.486 WYW* 表（verNum=1）', { skip: !HAS_DATA && 'no server/data' }, () => {
  const rows = (n) => configRows(n).filter((r) => Number(r.verNum) === 1);
  assert.equal(mod.WYWEVE_VER, 1, '2181 回包 / 表过滤版本 = 1');
  assert.deepEqual(mod.WYWEVE_SIGN_ROWS, rows('WYWSignedData').map((r) => ({ id: r.id, day: Number(r.day) })).sort((a, b) => a.day - b.day), '签到档位来自 WYWSignedData');
  assert.deepEqual(mod.WYWEVE_LEIJI, rows('WYWSignedAwardData').map((r) => ({ id: r.id, need: Number(r.day) })).sort((a, b) => a.need - b.need), '累签档位来自 WYWSignedAwardData');
  assert.deepEqual(mod.WYWEVE_PASS_ROWS, rows('WYWPassData').map((r) => ({ id: r.id, need: Number(r.conditionPara) })).sort((a, b) => a.need - b.need), '通行证档位来自 WYWPassData');
  assert.deepEqual(mod.WYWEVE_EXCHANGE_ROWS, rows('WYWExchangeData').map((r) => ({ id: r.id, price: Number(r.currPrice), limit: Number(r.buyNum), awards: r.awards ? r.awards.split(';').filter(Boolean).map((seg) => { const [t, c] = seg.split(','); return [t, Number(c) || 0]; }).filter(([, c]) => c > 0) : [] })), '兑换行来自 WYWExchangeData（batch28c AC-005 起带 awards 真发列）');
  assert.equal(mod.WYWEVE_EXCHANGE_ITEM, configConst('WYWConstData', 'exChangeItemId'), '兑币道具来自 WYWConstData');
  assert.equal(mod.WYWEVE_DONATE_ITEM, configConst('WYWConstData', 'juanXianCost').split(',')[0], '捐献道具来自 WYWConstData');
  assert.equal(mod.WYWEVE_ENTER_MAX, Number(configConst('WYWConstData', 'killNianShowCount')), '年兽次数来自 WYWConstData');
  assert.equal(mod.WYWEVE_SIGN_DAYS, 20, '官方 1.0.486 签到 20 天');
  assert.equal(mod.WYWEVE_ENTER_MAX, 1, '官方 1.0.486 killNianShowCount=1');
});

test('2151 签到面板：QDInfo 的 awards/leiJiAwards 非空且 state 用 TBSignState（2=可领）', { skip: !HAS_DATA && 'no server/data' }, () => {
  const p = player();
  const { ctx, frames } = makeCtx(p);
  h(2151)(null, ctx, 7);
  const body = okFrame(frames, 2151)?.body;
  assert.ok(body, '应下发 S2C_2151 QDInfo');
  assert.ok(int(body.loginDays) && body.loginDays >= 0, 'loginDays 是整数');
  assert.ok(int(body.difday), 'difday 是整数');
  assert.equal(typeof body.hdEndTime, 'string', 'hdEndTime 是毫秒字符串');
  assert.ok(Array.isArray(body.awards) && body.awards.length > 0, 'awards 非空（客户端 .some 直接遍历）');
  assert.ok(Array.isArray(body.leiJiAwards) && body.leiJiAwards.length > 0, 'leiJiAwards 非空');
  assert.ok(body.awards.every((a) => int(a.qdIndex) && int(a.state) && a.state >= 1 && a.state <= 3), 'awards 行 {int qdIndex, TBSignState}');
  assert.ok(body.leiJiAwards.every((a) => typeof a.id === 'string' && int(a.state)), 'leiJiAwards 行 {string id, int state}');
  assert.equal(body.awards.filter((a) => a.state === 2).length, 1, '同时只有 1 天可领（红点口径）');
});

test('2152 每日签到：重复领取只成功一次，IntStrs.id=0 选 WYWSignedData', { skip: !HAS_DATA && 'no server/data' }, () => {
  const p = player();
  const { ctx, frames } = makeCtx(p);
  h(2152)({ intValue: 0, strValue: '1' }, ctx, 1);
  const first = okFrame(frames, 2152);
  assert.ok(first, '首次领取应成功');
  assert.equal(first.body.id, 0, 'id=0 ⇒ 客户端取 WYWSignedData');
  assert.deepEqual(first.body.strs, ['1'], 'strs 为命中的配置行 id');
  const n1 = frames.length;
  h(2152)({ intValue: 0, strValue: '1' }, ctx, 2);
  assert.equal(frames.filter((f) => f.id === 2152 && f.code === 0).length, 1, '重复领取不得再成功');
  assert.equal(frames[n1].code, -1, '重复领取回 code=-1');
  h(2152)({ intValue: 0, strValue: '2' }, ctx, 3);
  assert.ok(frames.find((f) => f.id === 2152 && f.code === 0 && f.uuid === 3), '领完第 1 天后第 2 天可领');
  assert.equal(p.wyweve.signed.length, 2);
});

test('2152 累签：天数不足拒绝，达标后只成功一次（id=1 选 WYWSignedAwardData）', { skip: !HAS_DATA && 'no server/data' }, () => {
  const p = player();
  const { ctx, frames } = makeCtx(p);
  h(2152)({ intValue: 1, strValue: '1' }, ctx, 1);
  assert.equal(frames.find((f) => f.id === 2152).code, -1, '0 天不得领 3 天累签');
  for (const d of ['1', '2', '3']) h(2152)({ intValue: 0, strValue: d }, ctx, 2);
  h(2152)({ intValue: 1, strValue: '1' }, ctx, 3);
  const ok = frames.find((f) => f.id === 2152 && f.code === 0 && f.uuid === 3);
  assert.ok(ok, '3 天后应可领累签 1');
  assert.equal(ok.body.id, 1, '非 0 ⇒ 客户端取 WYWSignedAwardData');
  h(2152)({ intValue: 1, strValue: '1' }, ctx, 4);
  assert.equal(frames.find((f) => f.uuid === 4).code, -1, '重复领取累签必须拒绝');
});

test('2153 通行证：FundInfo list 非空、it2=0 未达成，count 与台账一致', { skip: !HAS_DATA && 'no server/data' }, () => {
  const p = player();
  const { ctx, frames } = makeCtx(p);
  h(2153)(null, ctx, 5);
  const body = okFrame(frames, 2153)?.body;
  assert.ok(body);
  assert.equal(body.status, 0, '无 4190 充值档 ⇒ 未购买');
  assert.ok(int(body.type) && int(body.count));
  assert.ok(Array.isArray(body.list) && body.list.length > 0, 'list 非空（客户端 findCount 会遍历）');
  assert.ok(body.list.every((r) => int(r.it1) && int(r.it2) && int(r.it3)), 'it1/it2/it3 都是整数');
  assert.ok(body.list.every((r) => r.it2 === 0), '活跃度 0 时所有档位未达成');
});

test('2154 通行证领取：高级档一律拒绝；普通档达标后可领且只成功一次', { skip: !HAS_DATA && 'no server/data' }, () => {
  const p = player();
  const { ctx, frames } = makeCtx(p);
  h(2154)({ it1: -1, it2: 1 }, ctx, 1);
  assert.equal(frames.find((f) => f.id === 2154).code, -1, '高级档无购买通道 ⇒ 拒绝');
  h(2154)({ it1: -1, it2: 0 }, ctx, 2);
  assert.equal(frames.find((f) => f.id === 2154).code, -1, '无达标档位 ⇒ 拒绝');
  p.gold = 1000;
  h(2155)({ it: 200 }, ctx, 3);
  h(2154)({ it1: -1, it2: 0 }, ctx, 4);
  const ok = frames.find((f) => f.id === 2154 && f.code === 0);
  assert.ok(ok, '200 活跃度可领 100/200 两档');
  assert.deepEqual(ok.body.strs, ['1001', '1002']);
  const n = frames.length;
  h(2154)({ it1: -1, it2: 0 }, ctx, 5);
  assert.equal(frames[n].code, -1, '已领完不得重复领');
});

test('2155 买活跃度：绑金不足回 -1 且不扣钱；够钱扣官方 2/点并回最新 FundInfo', { skip: !HAS_DATA && 'no server/data' }, () => {
  const p = player({ gold: 0 });
  const { ctx, frames } = makeCtx(p);
  const before = calls.length;
  h(2155)({ it: 100 }, ctx, 1);
  assert.equal(frames.find((f) => f.id === 2155).code, -1, '钱不够必须 -1');
  assert.equal(p.gold, 0, '不扣钱');
  assert.equal(p.wyweve?.vit ?? 0, 0, '失败不得涨活跃度');
  assert.ok(!calls.slice(before).includes('gold'), '失败不得推钱包帧');
  assert.ok(!calls.slice(before).includes('save'), '失败不得落盘');
  p.gold = 1000;
  h(2155)({ it: 100 }, ctx, 2);
  const ok = frames.find((f) => f.id === 2155 && f.code === 0);
  assert.ok(ok, '够钱应成功');
  assert.equal(p.gold, 800, '100 点 × 官方 buyHuoYueDu=2');
  assert.equal(ok.body.count, 100, 'FundInfo.count = 新活跃度');
  assert.equal(ok.body.list[0].it2, 1, '第 1 档变为可领');
});

test('2156 礼包页：list 每行 {string strValue, int intValue}，非法页拒绝', { skip: !HAS_DATA && 'no server/data' }, () => {
  const p = player();
  const { ctx, frames } = makeCtx(p);
  h(2156)({ it: 0 }, ctx, 1);
  const body = okFrame(frames, 2156)?.body;
  assert.ok(body);
  assert.ok(Array.isArray(body.list) && body.list.length > 0, 'list 非空');
  assert.ok(body.list.every((r) => typeof r.strValue === 'string' && int(r.intValue)), 'IntStrMsg 行');
  assert.equal(typeof body.hdEndTime, 'string');
  const n = frames.length;
  h(2156)({ it: 9 }, ctx, 2);
  assert.equal(frames[n].code, -1, '不存在的礼包页回 -1');
});

test('2157 买礼包：未拥有 / 已买满拒绝，成功扣钱并回已买次数', { skip: !HAS_DATA && 'no server/data' }, () => {
  const gift = mod.WYWEVE_GIFT_ROWS[1].find((r) => r.price > 0 && r.buyNum === 1);
  const gid = gift.id;
  const p = player({ gold: gift.price });
  const { ctx, frames } = makeCtx(p);
  h(2157)({ intValue: 0, strValue: 'not-exist' }, ctx, 1);
  assert.equal(frames.find((f) => f.id === 2157).code, -1, '未拥有的礼包不得购买');
  assert.equal(p.gold, gift.price, '拒绝时不扣钱');
  h(2157)({ intValue: 1, strValue: gid }, ctx, 2);
  const ok = frames.find((f) => f.id === 2157 && f.code === 0);
  assert.ok(ok, '拥有的礼包可买');
  assert.equal(ok.body.it, 1, '已买次数 1');
  assert.equal(p.gold, 0, '扣官方 currPrice');
  const n = frames.length;
  h(2157)({ intValue: 1, strValue: gid }, ctx, 3);
  assert.equal(frames[n].code, -1, '买满 buyNum 后拒绝');
  assert.equal(p.wyweve.gift[gid], 1);
});

test('2158 兑换面板：huodongdata 非空、ydAllcount = 兑换币余额', { skip: !HAS_DATA && 'no server/data' }, () => {
  const p = player({ items: [{ uuid: 'u1', tempId: mod.WYWEVE_EXCHANGE_ITEM, count: 7, bag: 0, slot: 0 }] });
  const { ctx, frames } = makeCtx(p);
  h(2158)(null, ctx, 1);
  const body = okFrame(frames, 2158)?.body;
  assert.ok(body);
  assert.ok(Array.isArray(body.huodongdata) && body.huodongdata.length > 0, 'huodongdata 非空');
  assert.ok(body.huodongdata.every((r) => int(r.intValue) && typeof r.strValue === 'string'), 'IntStrMsg 行');
  assert.ok(int(body.ydcount) && int(body.ydAllcount));
  assert.equal(body.ydAllcount, 7, 'ydAllcount 是背包里兑换币总数（客户端据此开关购买）');
  assert.equal(typeof body.hdEndTime, 'string');
});

test('2159 兑换：表里没有 resp 类型 ⇒ 只回空 ack，成功后 ydcount 增加', { skip: !HAS_DATA && 'no server/data' }, () => {
  const coin = mod.WYWEVE_EXCHANGE_ITEM;
  const row = mod.WYWEVE_EXCHANGE_ROWS.find((r) => r.price > 0 && r.limit > 100);
  const p = player({ items: [{ uuid: 'u1', tempId: coin, count: 1000, bag: 0, slot: 0 }] });
  const { ctx, frames } = makeCtx(p);
  h(2159)({ intValue: 1, strValue: row.id }, ctx, 9);
  const fs9 = frameOf(frames, 2159);
  assert.equal(fs9.length, 1, '只回一帧');
  assert.equal(fs9[0].via, 'ack', '没有 resp 类型 ⇒ 空 ack（客户端 sendMsgCallBack 只看 code）');
  assert.equal(fs9[0].body, null);
  assert.equal(fs9[0].code, 0);
  assert.equal(p.items[0].count, 1000 - row.price, '按 currPrice 扣兑换币');
  assert.equal(p.wyweve.exchange[row.id], 1);
  assert.equal(p.wyweve.exToday, 1);
});

test('2161 年兽面板：timeType/remainingTime/donate/enterCount 类型与取值范围', { skip: !HAS_DATA && 'no server/data' }, () => {
  const p = player();
  const { ctx, frames } = makeCtx(p);
  h(2161)(null, ctx, 1);
  const body = okFrame(frames, 2161)?.body;
  assert.ok(body);
  assert.ok(int(body.timeType) && body.timeType >= 0 && body.timeType <= 5, 'timeType 是 TimelineType 0..5');
  assert.ok(int(body.time), 'time 是整数毫秒');
  assert.ok(int(body.remainingTime) && body.remainingTime > 0, 'remainingTime 是毫秒倒计时');
  assert.ok(int(body.nianshouHp) && body.nianshouHp === 100, '没有血量事件源 ⇒ 恒 100');
  assert.ok(int(body.donate) && body.donate >= 0 && body.donate <= 100, 'donate 是百分比');
  assert.ok(int(body.enterCount) && body.enterCount >= 0);
  assert.ok(body.ranklist && Array.isArray(body.ranklist.arenaRankPlayer) && body.ranklist.arenaRankPlayer.length > 0, 'ranklist 至少一行（repeated 空会被编码成 undefined）');
});

test('2162 参加：ack + 推 2164（至少一行排行），次数用尽后拒绝', { skip: !HAS_DATA && 'no server/data' }, () => {
  const p = player();
  const { ctx, frames } = makeCtx(p);
  h(2162)(null, ctx, 1);
  const ack = frameOf(frames, 2162).find((f) => f.uuid === 1);
  assert.equal(ack?.via, 'ack', '2162 两表都没有 req/resp ⇒ 空 ack');
  const push = okFrame(frames, 2164);
  assert.ok(push, 'join 成功后推 2164 ArenaRankInfo');
  assert.ok(push.body.arenaRankPlayer.length > 0, '2164 排行非空');
  assert.equal(push.body.arenaRankPlayer[0].id, p.id);
  for (let i = 0; i < mod.WYWEVE_ENTER_MAX - 1; i++) h(2162)(null, ctx, 10 + i);
  const n = frames.length;
  h(2162)(null, ctx, 99);
  assert.equal(frames[n].code, -1, '次数用尽后拒绝');
});

test('2163 捐献：扣道具并回最新百分比；道具不足/已满拒绝且不改状态', { skip: !HAS_DATA && 'no server/data' }, () => {
  const p = player({ items: [] });
  const { ctx, frames } = makeCtx(p);
  const before = calls.length;
  h(2163)({ it: 5 }, ctx, 1);
  assert.equal(frames.find((f) => f.id === 2163).code, -1, '没有捐献道具 ⇒ -1');
  assert.equal(p.wyweve?.donate ?? 0, 0, '失败不得涨捐献进度');
  assert.ok(!calls.slice(before).includes('consume'), '失败不得扣道具');
  p.items = [{ uuid: 'u1', tempId: mod.WYWEVE_DONATE_ITEM, count: 6, bag: 0, slot: 0 }];
  h(2163)({ it: 5 }, ctx, 2);
  const ok = frames.find((f) => f.id === 2163 && f.code === 0);
  assert.ok(ok);
  assert.equal(ok.body.it, 5, '回捐献百分比');
  assert.equal(p.items[0].count, 1, '扣 5 个道具');
  assert.equal(p.wyweve.donate, 5);
});

test('2181 活动版本号：IntMsg{it} 回官方当前版本 1', { skip: !HAS_DATA && 'no server/data' }, () => {
  const p = player();
  const { ctx, frames } = makeCtx(p);
  h(2181)(null, ctx, 1);
  const body = okFrame(frames, 2181)?.body;
  assert.ok(body && int(body.it));
  assert.equal(body.it, 1);
});