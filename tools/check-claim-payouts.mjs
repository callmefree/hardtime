// tools/check-claim-payouts.mjs —— 第 20Q 轮新增门禁：福利页「领取/到账」类入口不得退化成回声。
//
// 覆盖 v01 2026-12-08 实玩反馈的 4 个坏样本（56caaa5 已部署后仍复现）：
//   尊享 498 纯回声（可一直点、钻石不动） / 基金 492 it2=-1 全拒 / 广告 497 对 dianJin·times=-1 全拒 /
//   礼包 500 回声零发货。
// 用法：node tools/check-claim-payouts.mjs → 打印 CLAIM_PAYOUT_GATE_OK 并 exit 0；否则 FAIL 并 exit 1。
// CI 干净树没有 server/data 时，运行时段自动 SKIP（与 check-nonnormal-spawn 同口径），静态段照跑。
import { readFileSync, existsSync } from 'node:fs';

const ROOT = new URL('../', import.meta.url);
const read = (p) => readFileSync(new URL(p, ROOT), 'utf8');
const fail = [];
const need = (ok, msg) => { if (!ok) fail.push(msg); };

const rg = read('server/src/modules/recharge_gift/index.ts');
const shop = read('server/src/modules/shop/index.ts');
const adlw = read('server/src/modules/shared/activity/adlw.ts');
const combat = read('server/src/modules/combat_scene/index.ts');

// 1) 498 尊享每日领取：必须有账本闸门 + 拒绝码，不能只回 { it }。
const h498 = rg.slice(rg.indexOf('498: (d, ctx, uuid) =>'), rg.indexOf('// 748 年兽捐献'));
need(h498.includes('zxClaimDaily'), '498 必须走 zxClaimDaily（每日一次闸门+真发奖）');
need(h498.includes('errorNum: -1'), '498 重复/未激活必须以 ErrorMsg -1 拒绝');
need(!/^\s*ctx\.send\(498, \{ it: v \}, 0, uuid\);\s*$/m.test(h498), '498 不得退回纯回声实现');

// 2) 492 基金：客户端 it2 恒 -1，必须一次领取该层全部达标未领档（batch57 官服「点一下全部收取」）。
const h492 = rg.slice(rg.indexOf('492: (d, ctx, uuid) =>'), rg.indexOf('498: (d, ctx, uuid) =>'));
const fund = read('server/src/modules/shared/recharge/fund.ts');
need(h492.includes('wantId'), '492 必须区分显式 id 与客户端 it2=-1');
need(h492.includes('fundClaimPick('), '492 必须走 fundClaimPick 一次领取该层全部可领档');
need(fund.includes('function fundClaimPick'), 'fundClaimPick 必须存在');
need(fund.includes('picked.flatMap'), 'fundClaimPick 必须展平全部新领档奖励');

// 3) 497 广告：times<0 不限次 + 非 addItem 档由各系统发奖时放行。
need(adlw.includes('row.times < 0'), 'adlw 必须识别 times<0（不限次，GGFL10017 签到补签）');
need(adlw.includes('selfManaged'), 'adlw 对 dianJin/refHuoZhan/qianDao 必须放行回 code 0');

// 4) 500 礼包：只能注册一处，且在 shop（真发奖），不得留在 combat_scene 回声。
const reg500 = [shop, combat, rg].filter((s) => /^\s*500:\s*\(/m.test(s)).length;
need(reg500 === 1, 'C2S_500 必须只注册一处（当前 ' + reg500 + ' 处）');
need(/^\s*500:\s*\(/m.test(shop), 'C2S_500 必须在 shop/index.ts（礼包真发奖）');
need(shop.includes('giftClaim(p, id)'), '500 必须走 giftClaim（GiftData 真发 itemId/gold）');

// 5) 493 礼包列表：必须下发已购次数，不得恒空列表。
need(shop.includes('giftListPayload(ctx.player, d?.it)'), '493 必须回 giftListPayload（含 list[].intValue 已购次数）');

// 6) 494/811 只下发已拥有档（官服 811 未购号空列表）；发 -1 仍会被 VipManager 计入特权（zx §9）。
need(shop.includes('zxOwnedPayload(ctx.player)'), '494/811 必须只下发已拥有档（zxOwnedPayload）');
need(!/zxIds\(\)\.map/.test(shop), '494/811 不得再用 zxIds().map（未购档带 -1 会白送特权）');

// ── 运行时段（需要 server/data 配置表） ──
// 静态段先收口：静态已红就不必再 import 运行时段（老基线缺模块会 ERR_MODULE_NOT_FOUND 掩盖真正原因）。
if (fail.length) {
  console.log('CLAIM_PAYOUT_GATE_FAIL');
  for (const f of fail) console.log(' - ' + f);
  process.exit(1);
}

const HAS_DATA = existsSync(new URL('server/data/config/advertData.txt', ROOT));
if (HAS_DATA) {
  const AD = await import(new URL('server/src/modules/shared/activity/adlw.ts', ROOT).href);
  const LB = await import(new URL('server/src/modules/shared/shop/libao.ts', ROOT).href);
  const ZX = await import(new URL('server/src/modules/shared/recharge/zunxiang.ts', ROOT).href);
  const p = { id: 'gate', lv: 150, gold: 0, money: 0, items: [] };
  const a1 = AD.adClaim(p, 'GGFL10017');
  const a2 = AD.adClaim(p, 'GGFL10017');
  need(a1.ok && a2.ok, 'GGFL10017（times=-1）两次都必须放行');
  need(AD.adClaim(p, 'GGFL10007').ok, 'GGFL10007（dianJin）必须放行');
  const g1 = LB.giftClaim(p, '44');
  need(g1.ok && g1.items.some(([t, n]) => t === '10002' && n === 200), '免费礼包 44 必须真发 10002x200');
  need(!LB.giftClaim(p, '44').ok, '免费礼包 44 第二次必须被 limit 拒');
  const z = { id: 'gate2', lv: 46, gold: 0, items: [] };
  need(!ZX.zxClaimDaily(z, 1).ok, '尊享未激活时 498 必须拒绝');
  ZX.zxActivate(z, 1);
  const c1 = ZX.zxClaimDaily(z, 1);
  const c2 = ZX.zxClaimDaily(z, 1);
  need(c1.ok && c1.items.some(([t, n]) => t === '10003' && n === 30), '尊享 id=1 每日必须发 10003x30');
  need(!c2.ok, '尊享同一天第二次必须被拒');
} else {
  console.log('CLAIM_PAYOUT_GATE skip-runtime (no server/data)');
}

if (fail.length) {
  console.log('CLAIM_PAYOUT_GATE_FAIL');
  for (const f of fail) console.log(' - ' + f);
  process.exit(1);
}
console.log('CLAIM_PAYOUT_GATE_OK');
