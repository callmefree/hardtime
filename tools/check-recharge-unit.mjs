#!/usr/bin/env node
import { readHandlerTables } from './lib/server-src.mjs';
// 第 226 轮：充值族「本地模拟充值」纯逻辑单测 + 接线源码守卫（离线，不连服、不写共享存档）。
// 覆盖：476 真扣真发台账 / 幂等窗口 / 拒绝路径 / 477+1611 槽位领取 / 2131+2132 充值签到 /
//       2137+2138 累计充值 / 货币四键同推的新增代码是否存在。
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  RC_DUP_WINDOW_MS, RC_ITEM_RMB, RC_ITEM_YUANJING, rcApply, rcClaimSlot, rcGiftRow, rcGiftRowsOfType,
  rcOrderId, rcRechargeRow, rcSignClaim, rcSignPayload, rcSignRows, rcSlotsOf, rcStateOf, rcTotalClaim,
  rcTotalPayload, rcTotalRows, rcUsedIds,
} from '../server/src/modules/shared/recharge/recharge.ts';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const idx = readHandlerTables();
const store = readFileSync(join(ROOT, 'server/src/core/store.ts'), 'utf8');
let pass = 0;
let fail = 0;
function ok(cond, msg) {
  if (cond) { pass++; return true; }
  fail++;
  console.log('FAIL ' + msg);
  return false;
}
function eq(got, want, msg) {
  return ok(got === want, msg + ' (got=' + JSON.stringify(got) + ' want=' + JSON.stringify(want) + ')');
}
function eqj(got, want, msg) {
  return ok(JSON.stringify(got) === JSON.stringify(want), msg + ' (got=' + JSON.stringify(got) + ' want=' + JSON.stringify(want) + ')');
}

const T0 = 1763650000000;
const P1 = 'pmwfpcy8646b';
const rich = () => 999;

// ── 1. 表行读取（RechargeData / GiftData 真表） ──────────────────────────────
const r6 = rcRechargeRow(2406);
ok(!!r6, '2406 行存在');
eq(r6 && r6.rmb, 6, '2406 rmb=6');
eq(r6 && r6.gold, 60, '2406 gold=60');
eq(rcRechargeRow(999999), null, '不存在的档位返回 null');
const g201 = rcGiftRow(201);
ok(!!g201, 'GiftData 201 行存在');
eq(g201 && g201.type, 4, '201 是首充类型 4');
eq(g201 && g201.price, 6, '201 标价 6（与 2406 一致）');
eq(rcGiftRowsOfType(4).length, 3, 'GiftData type=4 三行（对应三个页签）');
eq(rcGiftRowsOfType(38).length, 3, 'GiftData type=38 三行');

// ── 2. 订单号格式 ────────────────────────────────────────────────────────────
const oid = rcOrderId(P1, 1, T0);
ok(/^RC-[0-9]{14}-[A-Za-z0-9]{6}-[0-9]{4}$/.test(oid), 'orderId 形状 RC-yyyyMMddHHmmss-后6位-序号4 (' + oid + ')');
eq(oid.length, 29, 'orderId 定长 29（RC- + 14 位时间 + 6 位玩家 + 4 位序号）');

// ── 3. rcApply 成功：真扣代金券 / 真发货币 / 槽位解锁 / 台账 sim=1 ────────────
const a1 = rcApply({ playerId: P1, countOf: rich }, { rechargeId: 2406, giftId: 201, via: 'rmb_item' }, T0);
ok(a1.ok && a1.applied, '476 首单 applied');
eq(a1.total, 6, '累计充值 = 6');
eq(a1.payload && a1.payload.str, a1.orderId, '476 回执 str = orderId');
eqj(a1.spend, [{ tempId: RC_ITEM_RMB, count: 6 }], '扣 99999 代金券 x6');
eqj(a1.wallet, { money: 0, gold: 60 }, '发 60 钻（gold）');
eqj(rcSlotsOf(a1.nextState, 201, false), [1, 0, 0], '买后只解锁第 0 槽（与客户端 475 handler 本地 [1,0,0] 对齐）');
const ord = a1.nextState.orders[a1.orderId];
ok(!!ord, '台账里能查到该单');
eq(ord && ord.sim, 1, '每单带 sim=1（机器可读的本地设计值标记）');
eq(ord && ord.via, 'rmb_item', '记录支付方式');
eqj(ord && ord.cost, { tempId: RC_ITEM_RMB, count: 6 }, '记录扣费明细');
eq(a1.ledger && a1.ledger['476|' + a1.orderId], 1, 'ledger 键 = 476|orderId');
eqj(a1.state, { recharge: a1.nextState }, 'state 增量可被 b4Commit 直接落 p.recharge');

// ── 4. 幂等：显式 orderId 重复 / 3 秒窗口内重复 ──────────────────────────────
const dup1 = rcApply({ playerId: P1, state: a1.nextState, countOf: rich }, { rechargeId: 2406, giftId: 201, via: 'rmb_item', orderId: a1.orderId }, T0 + 500);
ok(dup1.ok && !dup1.applied, '显式同 orderId 视为重复，不重复扣/发');
eq(dup1.reason, 'duplicate', '重复原因 duplicate');
eq(dup1.total, 6, '重复不改累计充值');
const dup2 = rcApply({ playerId: P1, state: a1.nextState, countOf: rich }, { rechargeId: 2406, giftId: 201, via: 'rmb_item' }, T0 + 1000);
ok(dup2.ok && !dup2.applied, '窗口内再发一帧（连点）也只算一单');
eq(dup2.orderId, a1.orderId, '窗口内重复回同一个 orderId');
const a2 = rcApply({ playerId: P1, state: a1.nextState, countOf: rich }, { rechargeId: 2406, giftId: 201, via: 'rmb_item' }, T0 + RC_DUP_WINDOW_MS + 1);
ok(a2.ok && a2.applied, '过了窗口才算第二单');
eq(a2.total, 12, '第二单累计 12');
ok(a2.orderId !== a1.orderId, '第二单订单号不同');

// ── 5. rcApply 拒绝路径（零副作用） ──────────────────────────────────────────
const ins = rcApply({ playerId: P1, countOf: () => 5 }, { rechargeId: 2406, giftId: 201, via: 'rmb_item' }, T0);
ok(!ins.ok && ins.reason === 'insufficient', '代金券不足 ⇒ insufficient');
eqj(ins.nextState.orders, {}, '不足时不写台账');
const noGift = rcApply({ playerId: P1, countOf: rich }, { rechargeId: 2406, giftId: 999999, via: 'rmb_item' }, T0);
eq(noGift.reason, 'no-gift', '不存在的赠品 ⇒ no-gift');
const misp = rcApply({ playerId: P1, countOf: rich }, { rechargeId: 2406, giftId: 202, via: 'rmb_item' }, T0);
eq(misp.reason, 'price-mismatch', '赠品标价与档位不符 ⇒ price-mismatch');
const noRow = rcApply({ playerId: P1, countOf: rich }, { rechargeId: 999999, giftId: 0, via: 'rmb_item' }, T0);
eq(noRow.reason, 'no-row', '不存在的充值档 ⇒ no-row');
const badVia = rcApply({ playerId: P1, countOf: rich }, { rechargeId: 2406, giftId: 201, via: 'wechat' }, T0);
eq(badVia.reason, 'bad-via', '未知支付方式 ⇒ bad-via');
const yj = rcApply({ playerId: P1, countOf: rich }, { rechargeId: 2406, giftId: 201, via: 'yuanjing' }, T0);
ok(yj.ok && yj.applied, '元晶支付（intValue3=1）可下单');
eqj(yj.spend, [{ tempId: RC_ITEM_YUANJING, count: 6 }], '元晶支付扣 11003 x6');
const gm = rcApply({ playerId: P1, countOf: () => 0 }, { rechargeId: 2002, giftId: 0, via: 'gm' }, T0);
ok(gm.ok && gm.applied, 'GM 模拟下单不需要持币');
eqj(gm.spend, [], 'GM 单不产生扣费');
eqj(rcUsedIds(gm.nextState), ['2002'], 'magicPars 非空的档位记入 used（479 角标）');

// ── 6. rcClaimSlot：三态机 + 真发物品 ────────────────────────────────────────
eq(rcStateOf(undefined).total, 0, '脏/空状态归零');
const c0 = rcClaimSlot({ state: undefined }, { giftId: 201, slot: 0, tbc: false }, T0);
ok(!c0.ok && c0.reason === 'no-order', '没买过 ⇒ no-order');
const cLock = rcClaimSlot({ state: { total: 6, seq: 1, orders: {}, gifts: { '201': [1, 0, 0] } } }, { giftId: 201, slot: 1, tbc: false }, T0);
eq(cLock.reason, 'locked', '还没领上一槽时下一槽 locked');
const cDone = rcClaimSlot({ state: { total: 6, seq: 1, orders: {}, gifts: { '201': [2, 1, 0] } } }, { giftId: 201, slot: 0, tbc: false }, T0);
eq(cDone.reason, 'claimed', '已领槽 ⇒ claimed');
const cBadSlot = rcClaimSlot({ state: a1.nextState }, { giftId: 201, slot: 9, tbc: false }, T0);
eq(cBadSlot.reason, 'bad-slot', '槽位越界 ⇒ bad-slot');
const cTbcOnNormal = rcClaimSlot({ state: a1.nextState }, { giftId: 201, slot: 0, tbc: true }, T0);
eq(cTbcOnNormal.reason, 'bad-gift-type', 'type=4 的赠品不能用 1611(tbc) 通道领');
const c2 = rcClaimSlot({ state: a1.nextState }, { giftId: 201, slot: 0, tbc: false }, T0);
ok(c2.ok, '第 0 槽可领');
eqj(rcSlotsOf(c2.nextState, 201, false), [2, 1, 0], '领取后第 0 槽变 2，并逐级解锁第 1 槽');
ok((c2.grants || []).length > 0, '领取真发物品（非空 grants）');
eq(c2.ledger['477|201|0'], 1, 'ledger 键 = 477|gift|slot');
eq(c2.payload, undefined, '477 无 resp 类型 ⇒ 不发 body');
const c2b = rcClaimSlot({ state: c2.nextState }, { giftId: 201, slot: 1, tbc: false }, T0);
ok(c2b.ok, '领完第 0 槽后第 1 槽可领');
eqj(rcSlotsOf(c2b.nextState, 201, false), [2, 2, 1], '第 1 槽领完变 2 并解锁第 2 槽');
const tbcGift = rcGiftRowsOfType(38)[0];
const tbcState = rcApply({ playerId: P1, countOf: rich }, { rechargeId: 2407, giftId: tbcGift.id, via: 'rmb_item' }, T0).nextState;
const ct = rcClaimSlot({ state: tbcState }, { giftId: tbcGift.id, slot: 0, tbc: true }, T0);
ok(ct.ok, 'TBC 首充（1611）可领');
eq(ct.ledger['1611|' + tbcGift.id + '|0'], 1, 'ledger 键 = 1611|gift|slot');
eqj(rcSlotsOf(ct.nextState, tbcGift.id, true), [2, 1, 0], 'TBC 槽位走 tbcGifts 分支（领完首槽解锁次槽）');

// ── 7. 充值签到 2131/2132 ──────────────────────────────────────────────────
const signRows = rcSignRows(0);
eq(signRows.length, 3, 'ChongZhiSignData verNum=0 三档');
eqj(signRows.map((r) => r.day), [1, 2, 3], '签到档按 day 升序');
// 客户端 RechargeQianDaoView：1=按钮禁用（未达成）、2=可点领取、3=已领。
eqj(rcSignPayload(rcStateOf(undefined)).awards.map((a) => a.state), [1, 1, 1], '未充值 ⇒ 三档全 1（禁用态，不是 0）');
eqj(rcSignPayload(a1.nextState).awards.map((a) => a.state), [2, 2, 2], '有充值 ⇒ 三档可领 2');
const sc = rcSignClaim({ state: a1.nextState }, { id: 2 }, T0);
ok(sc.ok, '签到可领');
eqj(sc.nextState.sign, [2], '已领签到底账');
eqj(sc.payload, { id: 2, strs: ['2'] }, '2132 回执 strs = 已领 id 串');
eq((sc.grants || []).length, 2, '签到档如实发两件道具');
eq(sc.wallet && sc.wallet.gold, 50, '签到档 10004 那件走钱包（第 2 天 = 50）');
eq((sc.grants || []).length + 1, 3, '签到档三件奖励一件不少（2 件 + 1 件货币）');
eq(rcSignClaim({ state: a1.nextState }, { id: 2, ad: true }, T0).reason, 'no-ad-sdk', '看广告补签没有 SDK ⇒ 明确拒绝');
eq(rcSignClaim({ state: sc.nextState }, { id: 2 }, T0).reason, 'claimed', '重复签到 ⇒ claimed');
eq(rcSignClaim({ state: rcStateOf(undefined) }, { id: 1 }, T0).reason, 'locked', '未充值 ⇒ 签到 locked');
eqj(sc.payload.strs, ['2'], '2132 只回本次领到的档位（回全量会让客户端把历史奖励再弹一遍）');
eqj(rcSignPayload(sc.nextState).awards, [{ qdIndex: 1, state: 2 }, { qdIndex: 2, state: 3 }, { qdIndex: 3, state: 2 }], '已领档位 state=3');

// ── 8. 累计充值 2137/2138 ──────────────────────────────────────────────────
const totalRows = rcTotalRows();
eq(totalRows.length, 7, 'ChongZhiTotalData 七档');
eqj(totalRows.filter((r) => r.dirty).map((r) => r.id), ['7'], '第 7 行 pars 段数异常 ⇒ dirty');
eqj(totalRows.filter((r) => !r.dirty).map((r) => r.threshold), [30, 100, 500, 1000, 2000, 4000], '六档阈值来自 finishConditionPars');
const tp = rcTotalPayload({ ...a1.nextState, total: 100 }).robotTask;
eqj(tp.map((r) => r.status), [2, 2, 1, 1, 1, 1, 1], 'total=100 ⇒ 前两档可领(2)，其余未达成(1)，dirty 档恒 1');
eq(tp[0].list[0].it2, 30, '进度文案 it2 = min(total, threshold)');
eq(tp[6].list[0].it2, 0, 'dirty 档进度写 0（不编造）');
const tc = rcTotalClaim({ state: { ...a1.nextState, total: 100 } }, { id: '1', tbc: false }, T0);
ok(tc.ok, '达阈值可领');
eq(tc.nextState.totalClaimed['1'], 1, '已领档位落 totalClaimed');
eq((tc.grants || []).length, 2, '累计档如实发两件道具');
eq(tc.wallet && tc.wallet.gold, 30, '累计档 10004 那件走钱包（30）');
eq(tc.ledger['2137|1'], 1, 'ledger 键 = 2137|档位');
eq(rcTotalClaim({ state: { ...a1.nextState, total: 100 } }, { id: '7' }, T0).reason, 'dirty-row', 'dirty 档拒绝领取');
eq(rcTotalClaim({ state: { ...a1.nextState, total: 100 } }, { id: '6' }, T0).reason, 'not-reached', '未达阈值 ⇒ not-reached');
eq(rcTotalClaim({ state: tc.nextState }, { id: '1' }, T0).reason, 'claimed', '重复领 ⇒ claimed');
const tct = rcTotalClaim({ state: { ...a1.nextState, total: 200 } }, { id: '2', tbc: true }, T0);
ok(tct.ok, 'TBC 累计档可领');
ok((tct.grants || []).some((g) => g.tempId === '10202' && g.count === 80), 'TBC 累计档发 10202 x80（数字 tempId 交给 b4Commit 的 isVirtualItem 分支入包）');
eq(tct.wallet && tct.wallet.gold, 0, '10202 不是 p.gold，不写钱包（避免把 TBC 绑钻当主钻）');
eq(tct.ledger['2137|2|tbc'], 1, 'TBC 领取 ledger 带 tbc 标记');

// ── 9. 接线源码守卫（index.ts / store.ts） ────────────────────────────────
ok(idx.indexOf('rcApply(') > 0, 'index.ts 476 走 rcApply');
ok(idx.indexOf('pmRechargeConfirm476') < 0, '旧的只回执实现已从 handler 移除');
ok(idx.indexOf('const order: string | undefined = undefined;') > 0, '474 仍然不生成真实订单（硬纪律：不进支付 SDK）');
// 第 227 轮把 2134 礼包购买也接进同一条钱包落账链（476/477/1611/2132/2134/2137 六处）。
eq((idx.match(/rcWalletCommit\(ctx, p, r\.wallet\)/g) || []).length, 6, '货币落账在 476/477/1611/2132/2134/2137 六处接线');
ok(idx.indexOf('rcClaimSlot({ state: p.recharge }, { giftId, slot, tbc: true })') > 0, '1611 走 tbc 分支领取');
ok(idx.indexOf('if (tbc) ctx.send(1612, push.payload, 0, 0);') > 0, 'TBC 槽位迁移推 1612');
ok(idx.indexOf('else ctx.send(478, push.payload, 0, 0);') > 0, '首充槽位迁移推 478');
ok(idx.indexOf('ctx.send(479, used.payload, 0, 0);') > 0, '折扣角标推 479');
ok(idx.indexOf('ctx.send(2132, r.payload, 0, uuid);') > 0, '2132 回执接线');
ok(idx.indexOf('ctx.send(2137, r.payload, 0, uuid);') > 0, '2137 回执接线');
ok(idx.indexOf('ctx.send(2138, rcTotalPayload(rcStateOf(p.recharge)), 0, 0);') > 0, '2138 全量推送接线');
ok(idx.indexOf('ctx.send(2131, rcSignPayload(rcStateOf(p.recharge))') > 0, '2131 改用充值签到真表');
ok(idx.indexOf('attrs.push({ key: 10001, value: String(p.money) }, { key: 10002, value: String(p.money) });') > 0, '货币四键同推（money 10001+10002）');
ok(idx.indexOf('attrs.push({ key: 10003, value: String(p.gold) }, { key: 10004, value: String(p.gold) });') > 0, '货币四键同推（gold 10003+10004）');
ok(store.indexOf('recharge?: unknown;') > 0, 'store.PlayerRecord 有 recharge 字段');
// 第 226 轮 e2e 反推的三条硬约束（子代理 recharge-frame-contract 的取证结论）：
ok(idx.indexOf('apShouChongLogin(rcLoginLedger(p))') > 0, '登录 S2C_4 带玩家首充台账（否则重启后已买槽回到 -1）');
ok(idx.indexOf('ok.payload.intValue > 0) ctx.send(475') > 0, '475 空载荷不发（0 字节帧会让客户端 dealRechargeOkMsg 读 null.intValue 崩）');
ok(idx.indexOf('used.payload.strs.length > 0) ctx.send(479') > 0, '479 空列表不发（客户端 handler 无 e 判空）');

if (fail === 0) console.log('RECHARGE_UNIT OK pass=' + pass + ' fail=0');
else console.log('RECHARGE_UNIT FAIL pass=' + pass + ' fail=' + fail);
process.exit(fail === 0 ? 0 : 1);
