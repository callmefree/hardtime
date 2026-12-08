// 第 226 轮：充值钱包落账 + 充值成功推送（Batch 7B 从 index.ts 零行为搬运）。
//
// 为什么单独成文件：这两条流水线是「充值族六处入口」（476/477/1611/2132/2134/2137）唯一的
// 落账点与成功推送点；搬出来以后由 tools/lib/recharge-flows.mjs 逐流程行为断言
// （注册 shop → 从 router 取 handler → 假 deps/ctx 驱动 → 断言真实帧与钱包落账）。
//
// 零行为纪律：两个函数（含声明行、注释、空行、表达式顺序）与迁移前 index.ts 逐字节一致，
// 唯一变化是 rcWalletCommit 里的 pushAttrs 由「index.ts 闭包」改为模块级注入变量
// （变量名不变，所以函数体一个字都没动）；export 也放在文件末尾，避免改到声明行。
// 依赖方向：modules -> core <- index；本文件不 import index.ts。
import type { ServerDeps } from '../../../core/deps.ts';
import type { Ctx } from '../../../core/types.ts';
import type { PlayerRecord } from '../../../core/store.ts';
import { P } from '../../../core/proto-adapter.ts';
import { apRechargeGiftStatePush, apRechargeOkPush, apShouChongSlotPush } from '../activity/actpush.ts';
import { rcGiftRow, rcSlotsOf, rcStateOf, rcUsedIds } from './recharge.ts';

/** pushAttrs 注入位：沿用 index.ts 的原符号名，函数体因此逐字不变。 */
let pushAttrs = null as unknown as ServerDeps['pushAttrs'];

/** 由 index.ts 在 pushAttrs 定义之后调用一次（module 求值期、任何 handler 之前）。 */
export function setWalletPushAttrs(fn: ServerDeps['pushAttrs']): void {
  pushAttrs = fn;
}

/** 第 226 轮：充值钱包落账。p.money/p.gold 真实加值，并四键同推（10001/10002 同值、10003/10004 同值）。
 *  客户端 MoneyTopView 有 4 个独立显示位（NetAttConst 10001..10004），服务端只有一袋 money/gold；
 *  只推 10001/10003 会让 44 行绑定价商店（ShopData moneyType 10002/10004）与 JingzaoDlg 的 MONEY_B 持有额恒 0 ⇒
 *  双键镜像是唯一零显示回退的本地方案（HUD 会出现同值的绑金/绑钻，已记入 docs/status.md 的诚实边界）。 */
function rcWalletCommit(ctx: Ctx, p: PlayerRecord, w?: { money?: number; gold?: number }): void {
  const attrs: Array<{ key: number; value: string }> = [];
  const mv = w?.money ?? 0;
  const gv = w?.gold ?? 0;
  if (mv) {
    p.money = Math.max(0, p.money + mv);
    attrs.push({ key: 10001, value: String(p.money) }, { key: 10002, value: String(p.money) });
  }
  if (gv) {
    p.gold = Math.max(0, p.gold + gv);
    attrs.push({ key: 10003, value: String(p.gold) }, { key: 10004, value: String(p.gold) });
  }
  if (attrs.length) pushAttrs(ctx, p.id, attrs, 0);
}

/** 第 226 轮：本地模拟充值成功后的同步推送：475 充值成功 → 478/1612 槽位迁移 → 479 折扣角标已用列表。
 *  帧序与客户端消费点对应（ShouChongDlg 的 -1/1/2 三态、TbcShouChongDlg 的 1612 分支）。 */
function rcPushRechargeOk(ctx: Ctx, p: PlayerRecord, giftId: number): void {
  const ok = apRechargeOkPush(giftId);
  // giftId=0 时 apRechargeOkPush 给出的 {intValue:0,strValue:''} 编码成 0 字节 ⇒ 客户端
  // dealRechargeOkMsg 直接读 e.intValue 抛 TypeError，所以空载荷一律不发。
  if (ok.ok && ok.payload.intValue > 0) ctx.send(475, ok.payload, 0, 0);
  const g = rcGiftRow(giftId);
  if (!g) return;
  const tbc = g.type === 38;
  {
    const st = rcStateOf(p.recharge);
    const slots = rcSlotsOf(st, giftId, tbc);
    for (let i = 0; i < slots.length; i++) {
      const push = apShouChongSlotPush(giftId, i, slots[i], tbc);
      if (!push.ok) continue;
      if (tbc) ctx.send(1612, push.payload, 0, 0);
      else ctx.send(478, push.payload, 0, 0);
    }
    const used = apRechargeGiftStatePush(rcUsedIds(rcStateOf(p.recharge)));
    // 479 的 handler 是 `0==t&&(rechargeGiftStatus=e.strs)`，没有 e 判空 ⇒ 空列表不能发（0 字节帧）。
    if (used.ok && used.payload.strs.length > 0) ctx.send(479, used.payload, 0, 0);
  }
}

/** 第 20M 轮：免支付直发后的充值成功推送（475 对**任意** GiftData 类型都发）。
 *
 * 为什么不复用 rcPushRechargeOk：它内部走 apRechargeOkPush，那个函数只认 type 4/38（首充族），
 * 其它类型一律 bad-type 不发 —— 对「点一下就发货」的礼包族（type 1/41/48…）等于不发，客户端不会刷新。
 * 客户端口径：dealRechargeOkMsg 只要 0==code 就 emit RECHARGE_SUCCESS，intValue 必须是存在的 GiftData.id
 * （否则 d.getData 返回 null，`4==t.type` 直接抛 TypeError），strValue 部分弹窗按 rechargeId 取奖励，
 * 这里给同一个 id 的十进制串（与 apRechargeOkPush 对 4/38 的输出逐字同形）。
 */
function rcPushRechargeOkFree(ctx: Ctx, p: PlayerRecord, giftId: number): void {
  const g = rcGiftRow(giftId);
  if (!g) return;
  ctx.send(475, { intValue: g.id, strValue: String(g.id) }, 0, 0);
  const tbc = g.type === 38;
  if (g.type === 4 || tbc) {
    const st = rcStateOf(p.recharge);
    const slots = rcSlotsOf(st, giftId, tbc);
    for (let i = 0; i < slots.length; i++) {
      const push = apShouChongSlotPush(giftId, i, slots[i], tbc);
      if (!push.ok) continue;
      if (tbc) ctx.send(1612, push.payload, 0, 0);
      else ctx.send(478, push.payload, 0, 0);
    }
  }
  const used = apRechargeGiftStatePush(rcUsedIds(rcStateOf(p.recharge)));
  if (used.ok && used.payload.strs.length > 0) ctx.send(479, used.payload, 0, 0);
}

export { rcPushRechargeOk, rcPushRechargeOkFree, rcWalletCommit };
