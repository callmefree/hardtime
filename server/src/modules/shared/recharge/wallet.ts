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

/** 第 20S 轮：474/476 结算后的充值成功推送。
 *
 * 20M 版只处理 giftId>0；但客户端「钻石」页（ZuanRechargeDlg）点档位时 sendRecharge(rechargeId)，
 * 第二个参数是 undefined ⇒ C2S_474 {intValue=RechargeData.id, intValue2=0}，giftId=0。旧实现直接 return，
 * 玩家看不到任何反馈（v01 12:40 截图「点击无反应」的直接原因之一）。
 *
 * giftId=0 时仍然**不发 475**：IntStrMsg 的 intValue=0 是 protobuf 默认值，编码后只剩 strValue 甚至 0 字节，
 * 客户端 dealRechargeOkMsg 取 e.intValue 为 undefined ⇒ \`0!=a\` 成立 ⇒ getData(GiftData,'undefined') 返回 null ⇒
 * \`4==t.type\` 抛 TypeError。可观测反馈改由 S2C_32 获得面板承担（handler 里紧接着发）。
 * 479（已用折扣角标）与 giftId 无关，只要有 used 列表就发。
 */
function rcPushRechargeOkFree(ctx: Ctx, p: PlayerRecord, giftId: number, rechargeId: number = 0): void {
  const g = giftId > 0 ? rcGiftRow(giftId) : null;
  if (g) {
    // strValue 沿用 20M 的 GiftData.id 串（旧客户端 ZuanRechargeDlg 拿 strValue 与 curRecharge.id 比对，
    // 那份契约在 hot 包已空实现）；保持既有帧形不动，避免回归 20M 已钉住的单测。
    // rechargeId 只用于日志/后续扩展，不改变 IntStrMsg 的两个字段。
    void rechargeId;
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
  }
  const used = apRechargeGiftStatePush(rcUsedIds(rcStateOf(p.recharge)));
  if (used.ok && used.payload.strs.length > 0) ctx.send(479, used.payload, 0, 0);
}

export { rcPushRechargeOk, rcPushRechargeOkFree, rcWalletCommit };
