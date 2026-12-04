#!/usr/bin/env node
/**
 * 第 189 轮 Batch-B2：server/src/tuoguanex.ts 的 unit 断言。
 *
 * 用法：node --experimental-strip-types tools/check-tuoguanex.mjs [--unit]
 * 纯离线：不连服务、不起进程、不跑 e2e，只对纯函数做断言。
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const G = await import(path.join(HERE, '..', 'server', 'src', 'modules', 'tuoguan', 'tuoguanex.ts'));

const checks = [];
const ck = (name, fn) => {
  try {
    checks.push([name, !!fn()]);
  } catch (e) {
    checks.push([name + ' (throw: ' + (e && e.message) + ')', false]);
  }
};
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const sortedKeys = (o) => Object.keys(o).sort().join(',');

/** 一份典型玩家：主背包 1 件、托管背包 1 件（另有一件 count=0 的脏数据）、10201 虚拟道具 30 个。 */
const P = () => ({
  id: 'p1',
  name: 'unit',
  money: 100,
  gold: 500,
  mapId: 'm1002',
  items: [
    { uuid: 'it-1', tempId: 'I0050001', count: 2, bag: 7 },
    { uuid: 'it-2', tempId: 'I0060001', count: 1, bag: 0 },
    { uuid: 'it-3', tempId: '10201', count: 30, bag: 0 },
    { uuid: 'it-4', tempId: 'I0050001', count: 0, bag: 7 },
  ],
});

/** 带 10201（帕拉里特，客户端 NET_ATT key：net_yuanshengCoin）钱包余额的玩家。 */
const PW = () => ({ ...P(), wallets: { '10201': 30 } });
const W = (p, id) => (p && p.wallets ? p.wallets[String(id)] : undefined);

/* ==================== 403 / 404：GuaJiSet ==================== */

ck('403 GuaJiSet 字段集合 == proto 6 字段（无第 7 字段）', () =>
  eq(sortedKeys(G.teSetOf({})), ([]).concat(G.TE_GUJISET_FIELDS).sort().join(',')));
ck('403 默认 autoTransfer/autoBuyDrug 为 0（proto3 缺省，不代填客户端值）', () => {
  const s = G.teSetOf({});
  return s.autoTransfer === 0 && s.autoBuyDrug === 0;
});
ck('403 默认 monsterId/jumpBossId 为数组（AIManager 直接 sort/indexOf）', () => {
  const s = G.teSetOf({});
  return Array.isArray(s.monsterId) && Array.isArray(s.jumpBossId) && s.monsterId.length === 0;
});
ck('403 默认 gjPoint 为 {it1:0,it2:0}（对象不是 undefined）', () => {
  const s = G.teSetOf({});
  return s.gjPoint && s.gjPoint.it1 === 0 && s.gjPoint.it2 === 0;
});
ck('403 默认 mapId 取玩家当前图', () => G.teSetOf({ mapId: 'm1001' }).mapId === 'm1001');
ck('403 p.tuoGuanSet 已存在时原样回带', () => G.teSetOf({ tuoGuanSet: { mapId: 'm9' } }).mapId === 'm9');

const FULL = { autoTransfer: 1, autoBuyDrug: 1, monsterId: ['m1001', 'm1002'], mapId: 'm1002', gjPoint: { it1: 3, it2: 4 }, jumpBossId: ['b1'] };
ck('403 完整 body 合并后与 body 深等（客户端整体覆盖不会丢字段）', () => {
  const r = G.teApplySet(P(), FULL);
  return r.ok && eq(r.set, FULL);
});
ck('403 缺失字段补齐：只给 autoTransfer 也回完整 6 字段', () => {
  const r = G.teApplySet(P(), { autoTransfer: 1 });
  return r.ok && eq(sortedKeys(r.set), 'autoBuyDrug,autoTransfer,gjPoint,jumpBossId,mapId,monsterId');
});
ck('403 缺失 monsterId 回空数组而不是 undefined', () => G.teApplySet({}, { autoBuyDrug: 1 }).set.monsterId.length === 0);
ck('403 不伪造 gjPoint：body 没带就沿用服务端旧坐标', () => {
  const s1 = G.teApplySet(P(), { autoTransfer: 1, gjPoint: { it1: 7, it2: 8 } });
  const s2 = G.teApplySet(s1.state, { autoBuyDrug: 1 });
  return s2.set.gjPoint.it1 === 7 && s2.set.gjPoint.it2 === 8;
});
ck('403 body 自带 gjPoint 时缺的子字段按 0（不拿旧值顶替）', () => {
  const s1 = G.teApplySet(P(), { gjPoint: { it1: 7, it2: 8 } });
  const s2 = G.teApplySet(s1.state, { gjPoint: { it1: 5 } });
  return s2.set.gjPoint.it1 === 5 && s2.set.gjPoint.it2 === 0;
});
ck('403 body.mapId 空串时保留旧 mapId（空图会让托管落不到图）', () => {
  const s1 = G.teApplySet(P(), { mapId: 'm1005' });
  const s2 = G.teApplySet(s1.state, { mapId: '' });
  return s2.set.mapId === 'm1005';
});
ck('403 无玩家 -> ok=false reason=no-player', () => {
  const r = G.teApplySet(null, FULL);
  return !r.ok && r.reason === 'no-player';
});
ck('403 空 body -> ok=false reason=bad-body 且 set 仍完整（不崩）', () => {
  const r = G.teApplySet(P(), null);
  return !r.ok && r.reason === 'bad-body' && eq(sortedKeys(r.set), 'autoBuyDrug,autoTransfer,gjPoint,jumpBossId,mapId,monsterId');
});
ck('403 不就地改入参（state 原对象不被写）', () => {
  const p = P();
  G.teApplySet(p, FULL);
  return p.tuoGuanSet === undefined;
});

ck('404 guajiSet 是完整 GuaJiSet 而不是 {}', () => {
  const info = G.teGuaJiInfoResp(null);
  return eq(sortedKeys(info.guajiSet), 'autoBuyDrug,autoTransfer,gjPoint,jumpBossId,mapId,monsterId');
});
ck('404 从未设置过也回带默认 GuaJiSet（客户端不崩）', () => {
  const gs = G.teGuaJiInfoResp(null, { player: P() }).guajiSet;
  return Array.isArray(gs.monsterId) && gs.mapId === 'm1002' && gs.gjPoint.it1 === 0;
});
ck('403 -> 404 往返一致（guajiSet 深等 403 存下的 set）', () => {
  const r = G.teApplySet(P(), FULL);
  return eq(G.teGuaJiInfoResp(r.set, { now: 1 }).guajiSet, r.set);
});
ck('404 回包其余字段齐全（status/items/logs/logtj/leftTime）', () => {
  const info = G.teGuaJiInfoResp({ mapId: 'm1003' }, { now: 1700000000000 });
  return info.status === 0 && eq(info.items, []) && eq(info.logs, []) && eq(info.logtj, {}) && info.leftTime === '0';
});
ck('404 startTime 用传入 now（纯函数，不偷用 Date.now）', () => G.teGuaJiInfoResp(null, { now: 42 }).startTime === '42');
ck('404 完全没有图时 mapId 兜底 m1001', () => G.teGuaJiInfoResp(null).mapId === 'm1001');

/* ==================== 409：托管背包 ==================== */

ck('409 只取托管背包 bag=7', () => {
  const r = G.teBagItems(P(), P(), 0);
  return r.items.length === 1 && r.items[0].tempId === 'I0050001' && r.items[0].uuid === 'it-1';
});
ck('409 空托管背包回 {weidu:0, items:[]}（客户端只判 length）', () => {
  const r = G.teBagItems({}, {}, 0);
  return r.weidu === 0 && eq(r.items, []);
});
ck('409 count<=0 的脏物品不下发', () => G.teBagItems(P(), P(), 0).items.length === 1);
ck('409 有物品时 weidu=1 且行只有 tempId/uuid/count', () => {
  const row = G.teBagItems(P(), P(), 0).items[0];
  return G.teBagItems(P(), P(), 0).weidu === 1 && eq(sortedKeys(row), 'count,tempId,uuid');
});
ck('409 it=1 但没给 isEquip 时如实回全部（不过滤）', () => G.teBagItems(P(), P(), 1).items.length === 1);
ck('409 it=1 且给 isEquip 时按判定过滤', () => {
  const r = G.teBagItems(P(), P(), 1, (t) => t === 'I9999');
  return r.items.length === 0 && r.weidu === 0;
});
ck('409 p.items 非数组不崩', () => eq(G.teBagItems({ items: null }, null, 0), { weidu: 0, items: [] }));

/* ==================== 471：BZuan 兑换 ==================== */

ck('471 huobiduihuan 解析出 3 行且全 1:1', () => {
  const rows = G.teExchangeRows();
  return rows.length === 3 && rows.every((r) => r.rate === 1);
});
ck('471 tab0 = 10003->10004', () => {
  const r = G.teExchangeRows()[0];
  return r.from === 10003 && r.to === 10004;
});
ck('471 tab1 = 10201->10003', () => {
  const r = G.teExchangeRows()[1];
  return r.from === 10201 && r.to === 10003;
});
ck('471 tab2 = 10201->10202', () => {
  const r = G.teExchangeRows()[2];
  return r.from === 10201 && r.to === 10202;
});
ck('471 tab0 兑换 ok 且本金币净额不变（塌陷成同一 p.gold，算术 no-op）', () => {
  const r = G.teBZuanExchange(P(), 0, 40);
  return r.ok && r.collapsed === true && r.state.gold === 500 && r.fromLeft === 500 && r.toLeft === 500;
});
ck('471 tab0 collapsed 标记为 true（如实暴露塌陷，不假装扣两次）', () => G.teBZuanExchange(P(), 0, 1).collapsed === true);
ck('471 tab0 兑换后 attrs 带出 10003/10004 两个属性 key（客户端只读 netData）', () => {
  const r = G.teBZuanExchange(P(), 0, 40);
  return eq(r.attrs, [{ key: 10003, value: '500' }, { key: 10004, value: '500' }]);
});
ck('471 tab1 兑换 10：wallets[10201] 30->20、金币 +10、不动背包 items', () => {
  const p = PW();
  const r = G.teBZuanExchange(p, 1, 10);
  return r.ok && W(r.state, 10201) === 20 && r.state.gold === 510 && r.collapsed === false && eq(r.state.items, p.items);
});
ck('471 tab1 attrs = 10201:20 / 10003:510（handler 逐条 pushAttrs）', () => {
  const r = G.teBZuanExchange(PW(), 1, 10);
  return eq(r.attrs, [{ key: 10201, value: '20' }, { key: 10003, value: '510' }]);
});
ck('471 tab2 兑换 10：wallets 10201 30->20、10202 0->10、金币不动', () => {
  const r = G.teBZuanExchange(PW(), 2, 10);
  return r.ok && W(r.state, 10201) === 20 && W(r.state, 10202) === 10 && r.state.gold === 500;
});
ck('471 tab2 collapsed=false（10201/10202 是 wallets 里两个不同键）', () => G.teBZuanExchange(PW(), 2, 10).collapsed === false);
ck('471 tab1 没有 wallets 时如实 insufficient（现网无 10201 产出通道，不编造余额）', () => {
  const r = G.teBZuanExchange(P(), 1, 10);
  return !r.ok && r.reason === 'insufficient' && r.fromLeft === 0;
});
ck('471 余额不足拒绝且不动状态', () => {
  const p = P();
  p.gold = 5;
  const r = G.teBZuanExchange(p, 0, 40);
  return !r.ok && r.reason === 'insufficient' && r.state.gold === 5 && r.state === p;
});
ck('471 钱包余额不足拒绝（10201 只有 30，兑 40）', () => {
  const r = G.teBZuanExchange(PW(), 1, 40);
  return !r.ok && r.reason === 'insufficient' && W(r.state, 10201) === 30;
});
ck('471 amount<=0 拒绝', () => {
  const a = G.teBZuanExchange(P(), 0, 0);
  const b = G.teBZuanExchange(P(), 0, -5);
  return !a.ok && a.reason === 'bad-amount' && !b.ok && b.reason === 'bad-amount';
});
ck('471 tab 3 拒绝（客户端只有 0..2）', () => {
  const r = G.teBZuanExchange(P(), 3, 10);
  return !r.ok && r.reason === 'bad-tab';
});
ck('471 tab 负数/非数字拒绝', () => {
  const r = G.teBZuanExchange(P(), -1, 10);
  const s = G.teBZuanExchange(P(), NaN, 10);
  return !r.ok && r.reason === 'bad-tab' && !s.ok && s.reason === 'bad-tab';
});
ck('471 无玩家 -> no-player', () => G.teBZuanExchange(null, 0, 10).reason === 'no-player');
ck('471 不就地改入参（p.wallets / p.gold / p.items 全不动）', () => {
  const p = PW();
  G.teBZuanExchange(p, 1, 10);
  G.teBZuanExchange(p, 2, 10);
  G.teBZuanExchange(p, 0, 10);
  return W(p, 10201) === 30 && p.gold === 500 && p.items.length === 4 && W(p, 10202) === undefined;
});

/* ==================== 472：点金 ==================== */

ck('472 DianjinCostData 读到 10 档', () => G.teCostRows().length === 10);
ck('472 档位 1=20 金币、10=100 金币、11 缺档回 -1', () =>
  G.teCostOf(1) === 20 && G.teCostOf(10) === 100 && G.teCostOf(11) === -1);
ck('472 DJFreeNum=1 / DJMaxNum=8 来自 ConstantData', () =>
  G.teConstant('DJFreeNum') === '1' && G.teConstantNum('DJMaxNum', -1) === 8);
ck('472 首次点金走免费：cost=0、count=1、money+1', () => {
  const r = G.teDianJinFree(P(), '2026-11-19', G.teCostRows(), 1, 8);
  return r.ok && r.free === true && r.cost === 0 && r.count === 1 && r.state.money === 101;
});
ck('472 免费次数用完后走付费档 1（20 金币）', () => {
  const a = G.teDianJinFree(P(), '2026-11-19', G.teCostRows(), 1, 8);
  const b = G.teDianJinFree(a.state, '2026-11-19', G.teCostRows(), 1, 8);
  return b.ok && b.free === false && b.level === 1 && b.cost === 20 && b.state.gold === 480;
});
ck('472 免费与付费分别计数（freeUsed=1 paidUsed=1）', () => {
  const a = G.teDianJinFree(P(), '2026-11-19', G.teCostRows(), 1, 8);
  const b = G.teDianJinFree(a.state, '2026-11-19', G.teCostRows(), 1, 8);
  return a.freeUsed === 1 && b.freeUsed === 1 && b.paidUsed === 1 && b.totalUsed === 2;
});
ck('472 跨日自动重置（第二天先走免费）', () => {
  const a = G.teDianJinFree(P(), '2026-11-19', G.teCostRows(), 1, 8);
  const b = G.teDianJinFree(a.state, '2026-11-20', G.teCostRows(), 1, 8);
  return b.free === true && b.freeUsed === 1 && b.paidUsed === 0;
});
ck('472 日键不同时 teDianJinStateOf 回零', () => {
  const st = G.teDianJinStateOf({ dianjin: { dayKey: '2026-11-19', freeUsed: 3, paidUsed: 2, adUsed: 1 } }, '2026-11-20');
  return st.freeUsed === 0 && st.paidUsed === 0 && st.adUsed === 0;
});
ck('472 达到 DJMaxNum 上限后拒绝', () => {
  let st = P();
  const r1 = G.teDianJinFree(st, '2026-11-19', G.teCostRows(), 1, 2);
  const r2 = G.teDianJinFree(r1.state, '2026-11-19', G.teCostRows(), 1, 2);
  const r3 = G.teDianJinFree(r2.state, '2026-11-19', G.teCostRows(), 1, 2);
  return r1.ok && r2.ok && !r3.ok && r3.reason === 'limit';
});
ck('472 金币不足以付费时拒绝且不动状态', () => {
  const p = P();
  p.gold = 5;
  const a = G.teDianJinFree(p, '2026-11-19', G.teCostRows(), 0, 8);
  return !a.ok && a.reason === 'no-gold' && a.state === p && a.count === 0;
});
ck('472 缺档表时拒绝（不编造 0 元档）', () => {
  const a = G.teDianJinFree(P(), '2026-11-19', [], 0, 8);
  return !a.ok && a.reason === 'no-cost-row';
});
ck('472 BindMoneyInfo 7 字段齐全（HOT 多 daySpiritCount/dayMoneyCount）', () => {
  const r = G.teDianJinFree(P(), '2026-11-19', G.teCostRows(), 1, 8);
  return eq(sortedKeys(r.bindMoneyInfo), 'beiLv,count,dayMoneyCount,daySpiritCount,djAdCount,djCount,smDjCount');
});
ck('472 smDjCount 是付费次数（客户端拿它查 DianjinCostData[djCount+1]）', () => {
  const a = G.teDianJinFree(P(), '2026-11-19', G.teCostRows(), 1, 8);
  const b = G.teDianJinFree(a.state, '2026-11-19', G.teCostRows(), 1, 8);
  return a.smDjCount === 0 && b.smDjCount === 1 && b.bindMoneyInfo.smDjCount === 1;
});
ck('472 请求分类：intValue=1/strValue 空 = 普通一次（与付费按钮同形，标 ambiguous）', () => {
  const r = G.teDianJinReq({ intValue: 1, strValue: '', strValue2: undefined });
  return r.ok && r.amount === 1 && r.ambiguous === true && r.ad === false;
});
ck('472 请求分类：intValue=0 + adToken 的广告分支拒绝（服务端无 token 校验）', () => {
  const r = G.teDianJinReq({ intValue: 0, strValue: 'adToken123', strValue2: '' });
  return !r.ok && r.reason === 'ad-unsupported' && r.ad === true;
});
ck('472 请求分类：intValue=5 取量；intValue=0 且无 token 拒绝', () => {
  const a = G.teDianJinReq({ intValue: 5 });
  const b = G.teDianJinReq({ intValue: 0, strValue: '' });
  return a.ok && a.amount === 5 && !b.ok && b.reason === 'bad-amount';
});
ck('472 请求分类：body 为 null 不崩', () => G.teDianJinReq(null).reason === 'bad-body');

/* ==================== 477 / 542：只 ack ==================== */

ck('477/542 是 ack-only，code=0', () => G.teClaimsAck(477) === 0 && G.teClaimsAck(542) === 0);
ck('非 ack-only 的号不给 0（提醒调用方写错）', () => G.teClaimsAck(403) === -1 && G.teClaimsAck(404) === -1);
ck('失败分支 code=-1（与 ackCode 一致）', () => G.teClaimsAck(477, false) === -1);
ck('teIsAckOnly 判定', () => G.teIsAckOnly(477) && G.teIsAckOnly(542) && !G.teIsAckOnly(409));
ck('477 首充回调只 ack 不发奖：合法 body 给 code=0', () => {
  const r = G.teShouChongReq({ intValue: 1, strValue: 'gift-1' });
  return r.ok && r.code === 0 && r.intValue === 1 && r.str === 'gift-1';
});
ck('477 body 为空给 code=-1（客户端走失败分支，不误置已首充）', () => {
  const r = G.teShouChongReq(null);
  return !r.ok && r.code === -1;
});
ck('477 intValue 非法（负数）拒绝', () => G.teShouChongReq({ intValue: -1 }).code === -1);
ck('542 echo 合法线索 id 原样回显且 code=0', () => {
  const r = G.teClueEcho({ str: 'Cj50050272' });
  return r.ok && r.code === 0 && r.str === 'Cj50050272';
});
ck('542 空 id 拒绝', () => G.teClueEcho({ str: '   ' }).reason === 'empty-id');
ck('542 含空格/非法字符的 id 拒绝', () => G.teClueEcho({ str: 'Cj 5005' }).reason === 'bad-id');
ck('542 超长 id（>32）拒绝', () => G.teClueEcho({ str: 'Cj' + '9'.repeat(40) }).reason === 'bad-id');
ck('542 body 为 null 不崩', () => G.teClueEcho(undefined).code === -1);
ck('542 线索表命中判定（MTJiJieSearchForCluesData 3 行）', () =>
  G.teClueKnown('Cj50050272') && G.teClueKnown('Cj50050274') && !G.teClueKnown('Cj00000000'));

/* ==================== 表规模 ==================== */

ck('表规模自检（ConstantData/DianjinCost/advert/Gift/线索/兑换行）', () => {
  const s = G.teTableSizes();
  return s.constant > 100 && s.constant < 200 && s.dianjinCost === 10 && s.advert === 17 &&
    s.gift === 432 && s.clue === 3 && s.exchangeRows === 3;
});

const pass = checks.filter(([, v]) => v).length;
for (const [name, v] of checks) console.log((v ? '  ok ' : 'FAIL ') + name);
console.log('unit ' + pass + '/' + checks.length);
console.log(pass === checks.length ? 'PASS tuoguanex-unit' : 'FAIL tuoguanex-unit');
process.exit(pass === checks.length ? 0 : 1);
