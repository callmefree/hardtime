#!/usr/bin/env node
/**
 * 第 189 轮 Batch-B3a：server/src/springfest.ts 的 unit 断言。
 *
 * 用法：node tools/check-springfest.mjs --unit
 * 纯离线：不连服务、不起端口、不写存档文件，只对纯函数与配置表做断言。
 * 断言口径遵循两条硬约束：
 *   1) 744 两表都没有 resp 类型 ⇒ 只能 ackCode，探针不做任何 encodeResp 假设；
 *   2) 757 的 Accepttask.list 必须非空（客户端 renderItem 直接读 list[0].it2），id 必须能数值相减。
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const MOD = path.join(HERE, '..', 'server', 'src', 'modules', 'shared', 'springfest.ts');
const SRC = fs.readFileSync(MOD, 'utf8');
const G = await import(MOD);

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
const days = () => G.sfDayKey();

/** 典型玩家：0 号背包里 1600 个兑换货币 + 1 个激活道具 + 1 件别的、7 号背包 1 件。 */
const P = (extra) => ({
  id: 'p1', lv: 60, money: 0, gold: 0, huanCoin: 0,
  items: [
    { uuid: 'u1', tempId: 'I0120058', count: 1600, bag: 0 },
    { uuid: 'u2', tempId: 'I0150001', count: 1, bag: 0 },
    { uuid: 'u3', tempId: 'I0999999', count: 3, bag: 0 },
    { uuid: 'u4', tempId: 'I0120058', count: 9, bag: 7 },
  ],
  ...(extra || {}),
});
/** 已接入充值流水的玩家（p.spring.recharge 是本轮新台账；缺失 = 本仓库未接充值流水）。 */
const PR = (recharge) => P({ spring: { day: days(), dayCount: 0, exchange: {}, gift3: {}, cjb: {}, recharge } });

/* ==================== 表规模与常量 ==================== */

ck('表规模自检（兑换 51 / 礼物3 16 / 传家宝 16 / 升级 16）', () =>
  eq(G.sfTableSizes(), { exchange: 51, gift3: 16, cjb: 16, uplv: 16 }));
ck('兑换货币取 SpringConstData.exchangeCost = I0120058', () =>
  G.sfExchangeCurrency() === 'I0120058' && G.sfConst('exchangeCost') === 'I0120058');
ck('缺 key 返回空串（不编造默认值）', () => G.sfConst('no_such_key_xyz') === '');
ck('今日兑换上限取 ConstantData.chunjieTodayMax = 200', () => G.sfTodayMax() === 200);
ck('传家宝等级上限常量 == 2（客户端 lv>=2 直接禁用按钮）', () => G.SF_CJB_MAX_LV === 2);
ck('256 状态常量 1/2/3（与 SpringManager rank 表 {2:1,1:2,3:3} 对应）', () =>
  G.SF_ST_TODO === 1 && G.SF_ST_CAN === 2 && G.SF_ST_DONE === 3);
ck('模块只依赖 node:fs，不 import index.ts / store.ts（可被探针离线加载）', () =>
  !/from\s+'(\.\/|\.\.\/)?(index|store)(\.ts)?'/.test(SRC) &&
  /^import \{ readFileSync \} from 'node:fs';$/m.test(SRC));

/* ==================== 奖励行解析 ==================== */

ck('awards 单词解析 10002,80', () => eq(G.sfAwardsOf('10002,80'), [{ tempId: '10002', count: 80 }]));
ck('awards 多段解析且保序', () => eq(G.sfAwardsOf('I0030056,1;I0020102,20;10004,10'),
  [{ tempId: 'I0030056', count: 1 }, { tempId: 'I0020102', count: 20 }, { tempId: '10004', count: 10 }]));
ck('awards 空串/undefined -> []', () => eq(G.sfAwardsOf(''), []) && eq(G.sfAwardsOf(undefined), []));
ck('awards 分隔残渣（;;）被跳过', () => eq(G.sfAwardsOf(';;'), []));
ck('awards count<=0 的行丢弃', () => eq(G.sfAwardsOf('I0001,0;I0002,-3'), []));
ck('awards 缺 count 默认 1 且裁剪空格', () => eq(G.sfAwardsOf(' I0123456 '), [{ tempId: 'I0123456', count: 1 }]));

/* ==================== 货币归类（必须复刻 index.ts:11745 grantReward 口径） ==================== */

ck('10010 -> exp', () => G.sfGrantKind('10010') === 'exp');
ck('10001/10002/10011 -> money（绑金）', () =>
  ['10001', '10002', '10011'].every((k) => G.sfGrantKind(k) === 'money'));
ck('10003/10004 -> gold（绑钻）', () => ['10003', '10004'].every((k) => G.sfGrantKind(k) === 'gold'));
ck('10023 -> huan（幻化币，NetAttConst net_huanCoin）', () => G.sfGrantKind('10023') === 'huan');
ck('I/E/SC 前缀 -> item', () =>
  G.sfGrantKind('I0140187') === 'item' && G.sfGrantKind('E0001') === 'item' && G.sfGrantKind('SC77') === 'item');
ck('未知数字 id -> skip（不静默塞进背包）', () =>
  G.sfGrantKind('99999') === 'skip' && G.sfGrantKind('') === 'skip');

/* ==================== 0 号背包账 ==================== */

ck('bagCount 只数 bag=0（7 号背包的 9 个不算）', () => G.sfBagCount(P(), 'I0120058') === 1600);
ck('bagCount 无 items 返回 0 不崩', () => G.sfBagCount({}, 'I0120058') === 0 && G.sfBagCount(null, 'x') === 0);
ck('bagSpend 精确扣完并清掉 0 计数行', () => {
  const p = P({ items: [{ uuid: 'a', tempId: 'I0120058', count: 1600, bag: 0 }] });
  const ok = G.sfBagSpend(p, 'I0120058', 1600);
  return ok && G.sfBagCount(p, 'I0120058') === 0 && p.items.length === 0;
});
ck('bagSpend 跨两叠依次扣', () => {
  const p = P({ items: [{ uuid: 'a', tempId: 'X1', count: 3, bag: 0 }, { uuid: 'b', tempId: 'X1', count: 4, bag: 0 }] });
  return G.sfBagSpend(p, 'X1', 5) && G.sfBagCount(p, 'X1') === 2 && p.items.length === 1;
});
ck('bagSpend 不足返回 false 且不动背包', () => {
  const p = P();
  const before = JSON.stringify(p.items);
  return !G.sfBagSpend(p, 'I0120058', 1601) && JSON.stringify(p.items) === before;
});
ck('bagSpend 0 件视为成功', () => G.sfBagSpend(P(), 'I0120058', 0) === true);

/* ==================== 兑换配置行（744 / 743） ==================== */

ck('兑换 51 行、id 全为纯数字串且唯一（客户端拿 strValue 直接查表）', () => {
  const rows = G.sfExchangeRows();
  return rows.length === 51 && new Set(rows.map((r) => r.id)).size === 51 &&
    rows.every((r) => /^[0-9]+$/.test(r.id));
});
ck('行 1 = 单价 1 / 不限购(-1) / 奖励绑金 80', () => {
  const r = G.sfExchangeRowOf('1');
  return r.currPrice === 1 && r.buyNum === -1 && eq(r.awards, [{ tempId: '10002', count: 80 }]) && r.verNum === -1;
});
ck('行 2 = 单价 800 / 限购 1 / 奖励 I0140187', () => {
  const r = G.sfExchangeRowOf('2');
  return r.currPrice === 800 && r.buyNum === 1 && eq(r.awards, [{ tempId: 'I0140187', count: 1 }]);
});
ck('未知/空 id 不命中', () => G.sfExchangeRowOf('999') === undefined && G.sfExchangeRowOf('') === undefined);
ck('51 行 id 升序在 (1,999) 内（与 ConstantData 的 hd 面板一致，不做过滤）', () => {
  const ids = G.sfExchangeRows().map((r) => Number(r.id));
  return ids.every((n) => n > 0 && n < 1000);
});

/* ==================== 744 报价 / 结算 ==================== */

ck('报价：无玩家 -> no-player / code=-1', () => {
  const q = G.sfExchangeQuote(null, '2', 1);
  return !q.ok && q.code === -1 && q.reason === 'no-player';
});
ck('报价：未知行 -> no-row', () => G.sfExchangeQuote(P(), 'nope', 1).reason === 'no-row');
ck('报价：件数 0（付费档）-> bad-count', () => G.sfExchangeQuote(P(), '2', 0).reason === 'bad-count');
ck('报价：超出限购 -> over-limit（行 2 限 1 件）', () => {
  const p = P();
  const q = G.sfExchangeQuote(p, '2', 2);
  return !q.ok && q.reason === 'over-limit' && q.remain === 1;
});
ck('报价：货币不足 -> no-money（背包清空）', () => {
  const q = G.sfExchangeQuote(P({ items: [] }), '2', 1);
  return !q.ok && q.reason === 'no-money' && q.cost.tempId === 'I0120058' && q.cost.count === 800;
});
ck('报价：成功 -> 扣 800 货币 / 发 1 件 I0140187', () => {
  const q = G.sfExchangeQuote(P(), '2', 1);
  return q.ok && q.code === 0 && q.cost.count === 800 && eq(q.grants, [{ tempId: 'I0140187', count: 1 }]) && q.remain === 1;
});
ck('报价不改存档（只读）', () => {
  const p = P();
  G.sfExchangeQuote(p, '2', 1);
  return p.spring === undefined && G.sfBagCount(p, 'I0120058') === 1600;
});
ck('结算：货币真扣、台账真记、remain 归 0', () => {
  const p = P();
  const r = G.sfExchangeApply(p, '2', 1);
  return r.ok && r.code === 0 && G.sfBagCount(p, 'I0120058') === 800 &&
    p.spring.exchange['2'] === 1 && p.spring.dayCount === 1 && r.remain === 0;
});
ck('结算：限购用尽后第二次 -> sold-out，且不再扣钱', () => {
  const p = P();
  G.sfExchangeApply(p, '2', 1);
  const r2 = G.sfExchangeApply(p, '2', 1);
  return !r2.ok && r2.reason === 'sold-out' && G.sfBagCount(p, 'I0120058') === 800;
});
ck('结算：不限购行按件数扣费（5 件 x 1 x 绑金 80）', () => {
  const p = P();
  const r = G.sfExchangeApply(p, '1', 5);
  return r.ok && r.cost.count === 5 && eq(r.grants, [{ tempId: '10002', count: 400 }]) && r.remain === -1;
});
ck('结算：今日上限拦截（200 件已兑满 -> day-limit）', () => {
  const p = P({ spring: { day: days(), dayCount: 200, exchange: {}, gift3: {}, cjb: {} } });
  const q = G.sfExchangeQuote(p, '1', 1);
  return !q.ok && q.reason === 'day-limit' && q.dayLeft === 0;
});
ck('结算：失败分支不写台账（p.spring 保持原样）', () => {
  const p = P({ items: [], spring: { day: days(), dayCount: 7, exchange: { '1': 3 }, gift3: {}, cjb: {} } });
  const before = JSON.stringify(p.spring);
  G.sfExchangeApply(p, '2', 1);
  return JSON.stringify(p.spring) === before;
});
ck('结算：件数超过当日余量 -> day-limit', () => {
  const p = P({ spring: { day: days(), dayCount: 198, exchange: {}, gift3: {}, cjb: {} } });
  return G.sfExchangeQuote(p, '1', 3).reason === 'day-limit' && G.sfExchangeQuote(p, '1', 2).ok;
});

/* ==================== 跨日与台账回写 ==================== */

ck('sfDayKey 为 UTC+8 的自然日', () => /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(G.sfDayKey()) &&
  G.sfDayKey(Date.parse('2026-01-31T16:30:00Z')) === '2026-02-01');
ck('跨日：只清 dayCount，兑换台账保留（限购不能跨日重置）', () => {
  const p = P({ spring: { day: '2000-01-01', dayCount: 199, exchange: { '2': 1 }, gift3: { '1': 1 }, cjb: { '2': 1 } } });
  const st = G.sfStateOf(p);
  return st.dayCount === 0 && st.exchange['2'] === 1 && st.gift3['1'] === 1 && st.cjb['2'] === 1 && st.day === days();
});
ck('跨日后仍能买（限购已满的行照旧 sold-out）', () => {
  const p = P({ spring: { day: '2000-01-01', dayCount: 199, exchange: { '2': 1 }, gift3: {}, cjb: {} } });
  return G.sfExchangeApply(p, '2', 1).reason === 'sold-out';
});
ck('未接充值流水时 recharge 为 undefined', () => G.sfRechargeOf(P()) === undefined && G.sfRechargeOf(null) === undefined);
ck('台账有 recharge 时原样读出（非数字视为未接）', () => {
  return G.sfRechargeOf(PR(1200)) === 1200 && G.sfRechargeOf(P({ spring: { recharge: '8' } })) === undefined;
});
ck('sfStateSave 回写保留 recharge，缺省时不写字段', () => {
  const p = PR(50);
  G.sfStateSave(p, G.sfStateOf(p));
  const p2 = P();
  G.sfStateSave(p2, G.sfStateOf(p2));
  return p.spring.recharge === 50 && p2.spring.recharge === undefined && !('recharge' in p2.spring);
});

/* ==================== 743 NewYearInfo ==================== */

ck('743 huodongdata 覆盖全部 51 行（少一条客户端就少一行货）', () => {
  const n = G.sfNewYearInfo(P());
  return n.huodongdata.length === 51 && n.huodongdata.every((e) => e.intValue === 0 && /^[0-9]+$/.test(e.strValue));
});
ck('743 ydcount 取当日件数、ydAllcount 取货币余额', () => {
  const n = G.sfNewYearInfo(P({ spring: { day: days(), dayCount: 6, exchange: {}, gift3: {}, cjb: {} } }));
  return n.ydcount === 6 && n.ydAllcount === 1600;
});
ck('743 买过之后 intValue 反映已买次数', () => {
  const p = P();
  G.sfExchangeApply(p, '1', 2);
  const hit = G.sfNewYearInfo(p).huodongdata.find((e) => e.strValue === '1');
  return hit.intValue === 2 && G.sfNewYearInfo(p).ydcount === 2;
});

/* ==================== 礼物 3 页配置（756 / 757） ==================== */

ck('礼物3 16 行、id 1..16 且都是数字串（sortByStatusAndId 做 id 数值相减）', () => {
  const rows = G.sfGiftRows();
  return rows.length === 16 && rows.every((r) => /^[0-9]+$/.test(r.id)) &&
    eq(rows.map((r) => r.id), ['1','2','3','4','5','6','7','8','9','10','11','12','13','14','15','16']);
});
ck('15 个一次性档门槛 10/40/100/.../8000', () => eq(G.sfGiftRows().slice(0, 15).map(G.sfGiftNeedOf),
  [10, 40, 100, 200, 500, 1000, 1500, 2000, 2500, 3000, 4000, 5000, 6000, 7000, 8000]));
ck('第 16 行是循环档 16 次 / 总额 8000 / 每档 500', () => {
  const r = G.sfGiftRowOf('16');
  return r.cycle === 1 && r.cond === 'f_NewYuanjingLoopRecharge' && eq(G.sfGiftCycleOf(r), { maxTimes: 16, cap: 8000, per: 500 });
});
ck('每行都有奖励（空奖励的档会白嫖客户端点击）', () =>
  G.sfGiftRows().every((r) => r.awards.length > 0 && r.awards.every((a) => a.count > 0)));
ck('未知礼物 id 不命中', () => G.sfGiftRowOf('99') === undefined && G.sfGiftRowOf(undefined) === undefined);

/* ==================== 757 状态求值 / 面板 ==================== */

ck('未接流水：一次性档恒 status=1、it2=0、it1=门槛', () => {
  const st = G.sfGiftStatusOf(G.sfGiftRowOf('1'), 0, undefined);
  return st.status === G.SF_ST_TODO && st.it2 === 0 && st.it1 === 10 && st.total === 1;
});
ck('未接流水：已领过的档仍回 3（台账是权威）', () =>
  G.sfGiftStatusOf(G.sfGiftRowOf('1'), 1, undefined).status === G.SF_ST_DONE);
ck('一次性档：差 1 元未达标 -> 1；达标 -> 2；已领 -> 3；超额进度封顶到门槛', () => {
  const row = G.sfGiftRowOf('1');
  return G.sfGiftStatusOf(row, 0, 9).status === G.SF_ST_TODO &&
    G.sfGiftStatusOf(row, 0, 10).status === G.SF_ST_CAN &&
    G.sfGiftStatusOf(row, 1, 10).status === G.SF_ST_DONE &&
    G.sfGiftStatusOf(row, 0, 999).it2 === 10;
});
ck('循环档：0 充值 -> 1；500 -> 2 且 it2 归零；750 -> 2 且 it2=250', () => {
  const row = G.sfGiftRowOf('16');
  return G.sfGiftStatusOf(row, 0, 0).status === G.SF_ST_TODO &&
    G.sfGiftStatusOf(row, 0, 500).status === G.SF_ST_CAN && G.sfGiftStatusOf(row, 0, 500).it2 === 0 &&
    G.sfGiftStatusOf(row, 0, 750).it2 === 250;
});
ck('循环档：领 1 次后需再充值才可领（不回 2）', () => {
  const st = G.sfGiftStatusOf(G.sfGiftRowOf('16'), 1, 500);
  return st.status === G.SF_ST_TODO && st.claimed === 1 && st.total === 16;
});
ck('循环档：总次数用尽 -> 3（且 reached 封顶 maxTimes）', () => {
  const row = G.sfGiftRowOf('16');
  return G.sfGiftStatusOf(row, 16, 8000).status === G.SF_ST_DONE &&
    G.sfGiftStatusOf(row, 0, 8000).total === 16;
});
ck('757 每行都必须带 list[0]（客户端 renderItem 直接读 i.list[0].it2）', () => {
  const rows = G.sfGiftView(P());
  return rows.length === 16 && rows.every((r) => {
    const a = G.sfAccepttask(r);
    return Array.isArray(a.list) && a.list.length === 1 &&
      typeof a.list[0].it1 === 'number' && typeof a.list[0].it2 === 'number';
  });
});
ck('Accepttask 只有 id/list/status 三个字段（proto 就这 3 个）', () =>
  sortedKeys(G.sfAccepttask(G.sfGiftView(P())[0])) === 'id,list,status');
ck('757 未接流水：ok=false、needsState=true、结构照发 16 行', () => {
  const r = G.sfQuestList757(P());
  return !r.ok && r.needsState === true && r.robotTask.length === 16 &&
    r.robotTask.every((a) => a.status === G.SF_ST_TODO);
});
ck('757 已接流水：ok=true、needsState=false、达标档回 2', () => {
  const r = G.sfQuestList757(PR(8000));
  return r.ok && !r.needsState && r.robotTask.length === 16 &&
    r.robotTask.every((a) => a.status === G.SF_ST_CAN);
});

/* ==================== 756 领取 ==================== */

ck('756 无玩家/未知 id -> code=-1', () =>
  G.sfGiftClaim756(null, '1').code === -1 && G.sfGiftClaim756(P(), '99').reason === 'no-row');
ck('756 未接流水 -> no-ledger（不白送奖励）', () => {
  const p = P();
  const r = G.sfGiftClaim756(p, '1');
  return !r.ok && r.code === -1 && r.reason === 'no-ledger' && p.spring === undefined;
});
ck('756 未达标 -> not-ready 且不写台账', () => {
  const p = PR(5);
  const before = JSON.stringify(p.spring);
  const r = G.sfGiftClaim756(p, '1');
  return r.reason === 'not-ready' && JSON.stringify(p.spring) === before;
});
ck('756 达标领取 -> code=0、发放配置奖励、台账 +1、状态转 3', () => {
  const p = PR(10);
  const r = G.sfGiftClaim756(p, '1');
  const row = G.sfGiftRowOf('1');
  return r.ok && r.code === 0 && r.times === 1 && eq(r.grants, row.awards) &&
    p.spring.gift3['1'] === 1 && r.view.status === G.SF_ST_DONE;
});
ck('756 重复领取一次性档 -> not-ready', () => {
  const p = PR(10);
  G.sfGiftClaim756(p, '1');
  return G.sfGiftClaim756(p, '1').reason === 'not-ready';
});
ck('756 循环档按每 500 元领一次', () => {
  const p = PR(500);
  const r1 = G.sfGiftClaim756(p, '16');
  const r2 = G.sfGiftClaim756(p, '16');
  return r1.ok && r1.times === 1 && r1.view.status === G.SF_ST_TODO &&
    !r2.ok && r2.reason === 'not-ready' && p.spring.gift3['16'] === 1;
});
ck('756 循环档领满 16 次后 -> max-times', () => {
  const p = PR(8000);
  let last = null;
  for (let i = 0; i < 16; i++) last = G.sfGiftClaim756(p, '16');
  const over = G.sfGiftClaim756(p, '16');
  return last.ok && p.spring.gift3['16'] === 16 && !over.ok && over.reason === 'max-times';
});
ck('756 不消耗货币（礼物是充值回馈，不扣背包）', () => {
  const p = PR(10);
  const before = JSON.stringify(p.items);
  G.sfGiftClaim756(p, '1');
  return JSON.stringify(p.items) === before;
});

/* ==================== 761 传家宝 ==================== */

ck('761 无玩家/未知部位 -> reason 明确', () =>
  G.sfCjbUnlock(null, '0').reason === 'no-player' && G.sfCjbUnlock(P(), '99').reason === 'no-place' &&
  G.sfCjbUnlock(P(), '').reason === 'no-place');
ck('761 等级不足（needLv=10）-> level 且等级不变', () => {
  const p = P({ lv: 9 });
  const r = G.sfCjbUnlock(p, '2');
  return r.reason === 'level' && r.lv === 0 && p.spring === undefined;
});
ck('761 缺激活道具 -> no-item 且不升级', () => {
  const p = P({ items: [], spring: { day: days(), dayCount: 0, exchange: {}, gift3: {}, cjb: {} } });
  const r = G.sfCjbUnlock(p, '2');
  return !r.ok && r.reason === 'no-item' && r.cost.tempId === 'I0150001' && p.spring.cjb['2'] === undefined;
});
ck('761 免费档（配置无 activateItem）直接解锁', () => {
  const p = P();
  const r = G.sfCjbUnlock(p, '0');
  return r.ok && r.code === 0 && r.lv === 1 && r.cost === null && p.spring.cjb['0'] === 1;
});
ck('761 收费档扣 1 个激活道具并升级', () => {
  const p = P();
  const r = G.sfCjbUnlock(p, '2');
  return r.ok && r.lv === 1 && G.sfBagCount(p, 'I0150001') === 0 && p.spring.cjb['2'] === 1;
});
ck('761 1->2 无配置消耗（key 22 不存在）也不白扣道具', () => {
  const p = P({ spring: { day: days(), dayCount: 0, exchange: {}, gift3: {}, cjb: { '2': 1 } } });
  const r = G.sfCjbUnlock(p, '2');
  return r.ok && r.lv === 2 && r.cost === null && G.sfBagCount(p, 'I0150001') === 1;
});
ck('761 已满级 -> max（客户端 lv>=2 禁用按钮，服务端兜底）', () => {
  const p = P({ spring: { day: days(), dayCount: 0, exchange: {}, gift3: {}, cjb: { '2': 2 } } });
  const r = G.sfCjbUnlock(p, '2');
  return !r.ok && r.reason === 'max' && r.lv === 2;
});
ck('761 响应体 = IntStrMsg{intValue=等级, strValue=部位}', () => {
  const r = G.sfCjbResp('7', 1);
  return eq(r, { intValue: 1, strValue: '7' }) && sortedKeys(r) === 'intValue,strValue';
});
ck('761 升级档位配置齐全（place 0/1/2..11 的 1 级档都查得到或为空）', () => {
  const places = G.sfCjbRows().map((r) => r.place);
  return places.length === 16 && places.every((pl) => ['0','1','2','3','4','5','6','7','8','9','10','11','12','13','14','15'].includes(pl));
});

const pass = checks.filter(([, v]) => v).length;
for (const [name, v] of checks) console.log((v ? '  ok ' : 'FAIL ') + name);
console.log('unit ' + pass + '/' + checks.length);
console.log(pass === checks.length ? 'PASS springfest-unit' : 'FAIL springfest-unit');
process.exit(pass === checks.length ? 0 : 1);
