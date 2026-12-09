#!/usr/bin/env node
// tools/check-b20s-pay-gate.mjs —— 第 20S 轮：付费入口与充值页的自动防回归门禁。
//
// 两类断言：
//   A 行为：直接 import recharge.ts，用真实 server/data 表驱动 rcApply/rcFreeBuy/rcSettle，钉住
//     ① 476 源晶抵扣接受任意赠品类型（旧 rcApply 只放行 type4/38 ⇒ 128 元礼包被拒）
//     ② 476 真发赠品 itemId（旧 rcApply 扣了源晶不给货）
//     ③ 首充送 magicPars 每档只发一次（旧实现只记 used 不发奖）
//     ④ magicPars 不是奖励串的档（fundBuy 等）不得发奖
//     ⑤ 474 钻石档 giftId=0 仍发档位钻 + 首充送
//   B 接线（按 handler 体切片，锚点缺失即红 —— AGENTS §4.1.8）：
//     474/476 必须调 rcPushGain32 与 rcPushRechargeOkFree(giftId, rechargeId)；
//     476 必须 tgMarkBought + 601/602；477/1611 必须补推被解锁的下一槽。
//
// 用法：node tools/check-b20s-pay-gate.mjs  →  B20S_PAY_GATE_OK pass=N fail=0
import { readFileSync } from 'node:fs';
import { findHandlerBody, sourceBySuffix } from './lib/server-src.mjs';

let pass = 0; let fail = 0;
const ok = (name, cond, extra) => { if (cond) { pass++; return true; } fail++; console.log('FAIL ' + name + (extra ? '  ' + extra : '')); return false; };
const eq = (name, got, want) => ok(name, JSON.stringify(got) === JSON.stringify(want), 'got=' + JSON.stringify(got) + ' want=' + JSON.stringify(want));

// ── 0. server/data 缺失（干净 checkout / CI 无表）时明确 SKIP，不硬崩（r391 的教训）──
let HAS_DATA = true;
try { readFileSync('server/data/config/RechargeData.txt'); } catch { HAS_DATA = false; }
if (!HAS_DATA) {
  console.log('B20S_PAY_GATE_SKIP no server/data/config (clean checkout)');
  process.exit(0);
}

const RC = await import('../server/src/modules/shared/recharge/recharge.ts');
const { rcSettle, rcApply, rcFreeBuy, rcStateOf, rcSlotsOf, rcGainItems } = RC;
const T0 = 1760000000000;

// ── A1/A2. 476 源晶抵扣 4100/400（128 元传说符文礼包，type=7）──
const a1 = rcApply({ playerId: 'g-476', countOf: () => 999 }, { rechargeId: 4100, giftId: 400, via: 'yuanjing' }, T0);
ok('A1 476 源晶抵扣接受 type=7 礼包（旧实现 bad-gift-type）', a1.ok === true && a1.applied === true, String(a1.reason));
eq('A1 扣 128 源晶', a1.spend, [{ tempId: '11003', count: 128 }]);
ok('A2 真发赠品 I0090054 x1（旧 rcApply 不发 itemId）', (a1.grants || []).some((g) => g.tempId === 'I0090054' && g.count === 1), JSON.stringify(a1.grants));
eq('A2 发 1280 钻', a1.wallet, { money: 0, gold: 1280 });
eq('A2 累充 +128', a1.total, 128);

// ── A3. 首充 type=4：只解锁槽位，但档位货币照发 ──
const a2 = rcApply({ playerId: 'g-476sc', countOf: () => 999 }, { rechargeId: 2406, giftId: 201, via: 'yuanjing' }, T0);
eq('A3 首充槽位 [1,0,0]', rcSlotsOf(a2.nextState, 201, false), [1, 0, 0]);
eq('A3 首充档位货币 60 钻', a2.wallet, { money: 0, gold: 60 });
ok('A3 不发槽位 itemId（避免与 477 双发）', !(a2.grants || []).some((g) => g.tempId === 'I0020004'), JSON.stringify(a2.grants));

// ── A4. 474 钻石档 giftId=0：档位钻 + 首充送 ──
const a3 = rcFreeBuy({ playerId: 'g-474d' }, { rechargeId: 2001, giftId: 0 }, T0);
eq('A4 钻石档 100+100', a3.wallet, { money: 0, gold: 200 });
eq('A4 used 记 2001（479 角标）', rcStateOf(a3.nextState).used, { '2001': 1 });
eq('A4 无 475 载荷（giftId=0）', a3.flags.gift, false);

// ── A5. 首充送每档只发一次 ──
const a4 = rcSettle({ playerId: 'g-first', state: a3.state.recharge }, { rechargeId: 2001, giftId: 0, via: 'free' }, T0 + 60000);
eq('A5 同档第二单只发档位 100（不再送）', a4.wallet, { money: 0, gold: 100 });
eq('A5 firstBonus=false', a4.flags.firstBonus, false);

// ── A6. magicPars 不是奖励串（fundBuy）不得发奖 ──
const a5 = rcSettle({ playerId: 'g-fund' }, { rechargeId: 2106, giftId: 0, via: 'free' }, T0);
eq('A6 基金档只发 gold=680（magicPars=1 是参数）', a5.wallet, { money: 0, gold: 680 });
eq('A6 firstBonus=false', a5.flags.firstBonus, false);

// ── A7. S2C_32 载荷构造 ──
eq('A7 rcGainItems 道具在前货币在后', rcGainItems([{ tempId: 'I0090054', count: 1 }], { money: 0, gold: 1280 }), [{ tempId: 'I0090054', count: 1 }, { tempId: '10003', count: 1280 }]);

// ── B. handler 接线（锚点缺失 = 红）──
const bodyOf = (id) => { const hit = findHandlerBody(id); return (hit && hit.body) || ''; };
const body474 = bodyOf(474);
const body476 = bodyOf(476);
const body477 = bodyOf(477);
const body1611 = bodyOf(1611);
ok('B0 锚点自检：474/476/477/1611 handler 体都取到了', body474.length > 200 && body476.length > 200 && body477.length > 150 && body1611.length > 150, [body474.length, body476.length, body477.length, body1611.length].join(','));
ok('B1 474 调 rcPushGain32(ctx, free)', body474.includes('rcPushGain32(ctx, free)'));
ok('B2 474 调 rcPushRechargeOkFree(ctx, p, giftId, rechargeId)（取消 giftId>0 守卫）', body474.includes('rcPushRechargeOkFree(ctx, p, giftId, rechargeId)'));
ok('B3 476 调 rcPushGain32(ctx, r)', body476.includes('rcPushGain32(ctx, r)'));
ok('B4 476 调 rcPushRechargeOkFree(ctx, p, giftId, rechargeId)', body476.includes('rcPushRechargeOkFree(ctx, p, giftId, rechargeId)'));
ok('B5 476 买完 tg 礼包要下架（tgMarkBought + 601/602）', body476.includes('tgMarkBought(p, giftId)') && body476.includes('ctx.send(601') && body476.includes('ctx.send(602'));
ok('B6 477 补推被解锁的下一槽', body477.includes('slotsAfter') && body477.includes('apShouChongSlotPush(giftId, nxt, slotsAfter[nxt], false)'));
ok('B7 1611 补推被解锁的下一槽', body1611.includes('slotsAfter') && body1611.includes('apShouChongSlotPush(giftId, nxt, slotsAfter[nxt], true)'));
const rcHit = sourceBySuffix('modules/shared/recharge/recharge.ts');
const rcSrc = (rcHit && rcHit.src) || '';
ok('B8 锚点自检：recharge.ts 取到', rcSrc.length > 1000, String(rcSrc.length));
ok('B9 rcApply 不得再按赠品类型拒绝（bad-gift-type 只允许留在 rcClaimSlot）', (rcSrc.slice(rcSrc.indexOf('export function rcApply'), rcSrc.indexOf('export function rcFreeBuy')).includes('bad-gift-type')) === false);

console.log((fail === 0 ? 'B20S_PAY_GATE_OK' : 'B20S_PAY_GATE_FAIL') + ' pass=' + pass + ' fail=' + fail);
process.exit(fail === 0 ? 0 : 1);
