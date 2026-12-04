// tools/lib/recharge-flows.mjs —— 充值族「逐流程行为断言」共享模块（Batch 7B / P4 第二片）
//
// 为什么要它：tools/check-recharge-unit.mjs 的 §9 原本按「index.ts 源码字面量」断言接线
// （ctx.send(475…)、attrs.push(10001…)、rcWalletCommit(ctx, p, r.wallet) 出现几次），
// 搬家/改名/局部变量重命名就假红。这里改成真正的行为断言：
//   注册 shop 模块 → 从 core/router.ts 取 handler → 假 deps/假 ctx 驱动 → 断言真实下发帧与钱包落账。
//
// 依赖方向：测试侧只读 server/src（modules -> core <- index），不 import index.ts。
// 夹具复用 test/behavior/_harness.mjs（makeCtx/makeDeps/makeWorld/makePlayer），签名保持不变。
//
// 返回格式：[name, ok, extra] 三元的数组，与 test/unit/_harness.mjs 的 reportUnit 兼容。
// 数据缺失（干净树没有 server/data）时返回 []，调用方据此 skip。
import '../../test/behavior/_env.mjs'; // 必须排在 wallet.ts/shop 之前：PROTO_DIR=hot 要在 proto.ts 求值前生效
import { resolveHandler } from '../../server/src/core/router.ts';
import { registerShop } from '../../server/src/modules/shop/index.ts';
import { rcPushRechargeOk, rcWalletCommit, setWalletPushAttrs } from '../../server/src/modules/shared/recharge/wallet.ts';
import {
  RC_ITEM_RMB,
  rcApply,
  rcGift1Rows,
  rcGiftRowsOfType,
  rcRechargeRow,
  rcStateOf,
} from '../../server/src/modules/shared/recharge/recharge.ts';
import { makeCtx, makeDeps, makePlayer, makeWorld } from '../../test/behavior/_harness.mjs';

const P1 = 'pmwfpcy8646b';

// ── 记录器：真实实现的下发副作用（帧 / wallet pushAttrs）就是观测点 ──────────
// P5-1：rcWalletCommit/rcPushRechargeOk 已从 deps 下沉为模块内直接调用，不能再靠 deps 覆盖层计数；
// 改为断言真实副作用：钱包落账 = setWalletPushAttrs 收到 10001/10003 键；充值成功 = 475 帧 body.intValue。
const attrCalls = [];     // { flow, id, attrs } —— setWalletPushAttrs 注入的假 pushAttrs
let flow = '';
const walletCommitCount = () => attrCalls.filter((c) => (c.attrs ?? []).some((a) => a.key === 10001 || a.key === 10003)).length;

/** 与 index.ts b4Commit 等价的落账桩：spend/grants/ledger/state/clear 五个分支都照做，
 *  只把「入包」简化成写 p.items（本片断言的是钱包与帧，不看 S2C_10 细节）。 */
function b4CommitStub(_ctx, p, r) {
  for (const s of r.spend ?? []) {
    if (s.tempId === 'money') p.money = Math.max(0, p.money - s.count);
    else if (s.tempId === 'gold') p.gold = Math.max(0, p.gold - s.count);
    else {
      let left = s.count;
      for (const it of p.items ?? []) {
        if (left <= 0) break;
        if (it.tempId !== s.tempId) continue;
        const take = Math.min(it.count, left);
        it.count -= take;
        left -= take;
      }
    }
  }
  for (const g of r.grants ?? []) p.items.push({ tempId: g.tempId, count: g.count });
  if (r.ledger) {
    const cur = p.b4Ledger ?? {};
    for (const k of Object.keys(r.ledger)) cur[k] = r.ledger[k];
    p.b4Ledger = cur;
  }
  for (const k of Object.keys(r.state ?? {})) p[k] = r.state[k];
  for (const k of r.clear ?? []) delete p[k];
}

let wired = null;
/** 注册 shop（一个进程只注册一次：router 对重复 msgId 直接抛错）。 */
function wire() {
  if (wired) return wired;
  const world = makeWorld();
  const { deps } = makeDeps({
    world,
    b4Commit: b4CommitStub,
  });
  // 假 pushAttrs：只记参数（四键镜像断言用），不发帧。
  setWalletPushAttrs((ctx, id, attrs, uuid) => { attrCalls.push({ flow, id, attrs, uuid }); });
  registerShop(deps);
  wired = { deps, world };
  return wired;
}

function drive(msgId, player, req, uuid = 7) {
  const handler = resolveHandler(msgId);
  if (!handler) return { frames: [], missing: true };
  const { ctx, frames } = makeCtx(player);
  handler(req, ctx, uuid);
  return { frames, missing: false };
}

const frameIds = (frames) => frames.map((f) => f.id + ':' + f.code).join(',');
const hasFrame = (frames, id) => frames.some((f) => f.id === id);
const okFramesOf = (frames, id) => frames.filter((f) => f.id === id && f.code === 0);

function collector() {
  const rows = [];
  const ok = (name, cond, extra) => rows.push([name, !!cond, extra]);
  const eq = (name, got, want) => {
    const same = JSON.stringify(got) === JSON.stringify(want);
    rows.push([name, same, 'got=' + JSON.stringify(got) + ' want=' + JSON.stringify(want)]);
  };
  return { rows, ok, eq };
}

export function runRechargeFlows() {
  const checks = [];
  // 数据闸门：干净树没有 server/data，调用方据此 skip（不是删断言，是环境不具备）。
  if (!rcRechargeRow(2406)) return [];
  wire();

  // ── 1. 476 本地模拟充值成功：真扣代金券 → 真发 gold → 回执 + 475/478/2131/2138 ──
  flow = '476 成功';
  attrCalls.length = 0;
  const c1 = collector();
  const p476 = makePlayer({ items: [{ tempId: RC_ITEM_RMB, count: 999 }], money: 0, gold: 0 });
  const f1 = drive(476, p476, { intValue: 2406, intValue2: 201, intValue3: 0 });
  const ok476 = okFramesOf(f1.frames, 476);
  c1.ok('476 成功：恰好 1 帧 code=0', ok476.length === 1, 'frames=' + frameIds(f1.frames));
  const oid = ok476.length === 1 && ok476[0].body ? ok476[0].body.str : undefined;
  c1.ok('476 成功：body.str 是 orderId（RC-yyyyMMddHHmmss-后6位-序号4）',
    typeof oid === 'string' && /^RC-[0-9]{14}-[A-Za-z0-9]{6}-[0-9]{4}$/.test(oid), 'str=' + JSON.stringify(oid));
  c1.ok('476 成功：有 478 首充槽位迁移推送', hasFrame(f1.frames, 478), 'frames=' + frameIds(f1.frames));
  c1.ok('476 成功：有 2131 充值签到推送', hasFrame(f1.frames, 2131), 'frames=' + frameIds(f1.frames));
  c1.ok('476 成功：有 2138 累计充值推送', hasFrame(f1.frames, 2138), 'frames=' + frameIds(f1.frames));
  c1.eq('476 成功：钱包落账恰好 1 次', walletCommitCount(), 1);
  c1.eq('476 成功：落账 w.gold=60（2406 档 6 元 = 60 钻）',
    Number(((attrCalls[0] && attrCalls[0].attrs) || []).find((a) => a.key === 10004)?.value ?? NaN), 60);
  c1.eq('476 成功：充值成功推送恰好 1 次（giftId=201）', f1.frames.filter((f) => f.id === 475).map((f) => f.body && f.body.intValue), [201]);
  checks.push(...c1.rows);

  // ── 2. 477 领首充槽（紧接 476 的玩家状态：201 已购、第 0 槽解锁） ──
  flow = '477 领槽';
  attrCalls.length = 0;
  const c2 = collector();
  const f2 = drive(477, p476, { strValue: '201', intValue: 0 });
  const ack477 = okFramesOf(f2.frames, 477);
  c2.ok('477 领槽：ack 477 code=0', ack477.length === 1 && ack477[0].body === null, 'frames=' + frameIds(f2.frames));
  c2.ok('477 领槽：有 478 槽位迁移推送', hasFrame(f2.frames, 478), 'frames=' + frameIds(f2.frames));
  c2.eq('477 领槽：钱包落账恰好 1 次', walletCommitCount(), 1);
  checks.push(...c2.rows);

  // ── 3. 1611 TBC 首充（type=38 首行；先用 rcApply 造出「已买该档」的台账） ──
  flow = '1611 TBC 首充';
  attrCalls.length = 0;
  const c3 = collector();
  const tbcGift = rcGiftRowsOfType(38)[0];
  const st1611 = tbcGift ? rcApply({ playerId: P1, countOf: () => 999 }, { rechargeId: 2407, giftId: tbcGift.id, via: 'rmb_item' }) : null;
  c3.ok('1611 造夹具：GiftData type=38 有首行且 rcApply 成功', !!st1611 && st1611.ok === true && st1611.applied === true,
    'gift=' + JSON.stringify(tbcGift && tbcGift.id) + ' reason=' + JSON.stringify(st1611 && st1611.reason));
  if (st1611 && st1611.ok) {
    const p1611 = makePlayer({ recharge: st1611.nextState });
    const f3 = drive(1611, p1611, { strValue: String(tbcGift.id), intValue: 0 });
    const ack1611 = okFramesOf(f3.frames, 1611);
    c3.ok('1611 TBC 首充：ack 1611 code=0', ack1611.length === 1, 'frames=' + frameIds(f3.frames));
    c3.ok('1611 TBC 首充：有 1612 槽位迁移推送', hasFrame(f3.frames, 1612), 'frames=' + frameIds(f3.frames));
    // P5-1：1611 的奖励是道具，r.wallet 为空 ⇒ rcWalletCommit 是空操作；旧 deps 覆盖层能数到「调用 1 次」，
    // 下沉为模块内直调后唯一可观测的是「0 次四键推送 + 钱包不变」。这不是放宽：空 w 本就没有可观测副作用。
    c3.eq('1611 TBC 首充：钱包无货币变动（空 w 不推四键）', { commits: walletCommitCount(), attrs: attrCalls.length }, { commits: 0, attrs: 0 });
  }
  checks.push(...c3.rows);

  // ── 4. 2132 充值签到（total>=1 才解锁；回执 strs 只含本次领到的档） ──
  flow = '2132 充值签到';
  attrCalls.length = 0;
  const c4 = collector();
  const st2132 = rcApply({ playerId: P1, countOf: () => 999 }, { rechargeId: 2406, giftId: 201, via: 'rmb_item' });
  const p2132 = makePlayer({ recharge: st2132.nextState });
  const f4 = drive(2132, p2132, { strValue: '2' });
  const ok2132 = okFramesOf(f4.frames, 2132);
  c4.ok('2132 充值签到：code=0', ok2132.length === 1, 'frames=' + frameIds(f4.frames));
  c4.eq('2132 充值签到：body.strs 只含本次领到的档', ok2132.length === 1 && ok2132[0].body ? ok2132[0].body.strs : null, ['2']);
  c4.ok('2132 充值签到：有 2131 全量刷新推送', hasFrame(f4.frames, 2131), 'frames=' + frameIds(f4.frames));
  c4.eq('2132 充值签到：钱包落账恰好 1 次', walletCommitCount(), 1);
  checks.push(...c4.rows);

  // ── 5. 2134 礼包购买（ChongZhiGift1Data 第一行可买；价格需要货币时给足钱包） ──
  flow = '2134 礼包购买';
  attrCalls.length = 0;
  const c5 = collector();
  const gift1 = rcGift1Rows()[0];
  c5.ok('2134 造夹具：ChongZhiGift1Data 有可买首行', !!gift1 && String(gift1.id) !== '', 'row=' + JSON.stringify(gift1 && gift1.id));
  if (gift1) {
    const p2134 = makePlayer({ gold: 999999, money: 999999 });
    const f5 = drive(2134, p2134, { intValue: 0, strValue: String(gift1.id) });
    const ok2134 = okFramesOf(f5.frames, 2134);
    c5.ok('2134 礼包购买：code=0', ok2134.length === 1, 'frames=' + frameIds(f5.frames));
    c5.ok('2134 礼包购买：有 2133 列表刷新推送', hasFrame(f5.frames, 2133), 'frames=' + frameIds(f5.frames));
    // 2134 是「花货币买礼包」：扣费走 b4Commit，r.wallet 为空 ⇒ 同上，断言无四键推送。
    c5.eq('2134 礼包购买：钱包无货币变动（空 w 不推四键）', { commits: walletCommitCount(), attrs: attrCalls.length }, { commits: 0, attrs: 0 });
  }
  checks.push(...c5.rows);

  // ── 6. 2137 累计充值领取（total=100 ⇒ 第 1 档可领） ──
  flow = '2137 累计充值';
  attrCalls.length = 0;
  const c6 = collector();
  const p2137 = makePlayer({ recharge: { ...rcStateOf(undefined), total: 100 } });
  const f6 = drive(2137, p2137, { strValue: '1' });
  const ok2137 = okFramesOf(f6.frames, 2137);
  c6.ok('2137 累计充值：code=0', ok2137.length === 1, 'frames=' + frameIds(f6.frames));
  c6.ok('2137 累计充值：有 2138 全量刷新推送', hasFrame(f6.frames, 2138), 'frames=' + frameIds(f6.frames));
  c6.eq('2137 累计充值：钱包落账恰好 1 次', walletCommitCount(), 1);
  checks.push(...c6.rows);

  // ── 7. rcWalletCommit 四键镜像（真实实现，假 pushAttrs 记 attrs） ──
  flow = 'wallet 四键镜像';
  attrCalls.length = 0;
  const c7 = collector();
  const pw = makePlayer({ money: 100, gold: 5 });
  const cw = makeCtx(pw).ctx;
  rcWalletCommit(cw, pw, { money: 10, gold: 60 });
  c7.eq('rcWalletCommit：p.money 真加（100+10）', pw.money, 110);
  c7.eq('rcWalletCommit：p.gold 真加（5+60）', pw.gold, 65);
  const attrs = attrCalls.length === 1 ? attrCalls[0].attrs : [];
  c7.eq('rcWalletCommit：四键镜像恰好 4 个 key', attrs.map((a) => a.key), [10001, 10002, 10003, 10004]);
  c7.eq('rcWalletCommit：10001/10002 同值（=p.money）', [attrs[0] && attrs[0].value, attrs[1] && attrs[1].value], ['110', '110']);
  c7.eq('rcWalletCommit：10003/10004 同值（=p.gold）', [attrs[2] && attrs[2].value, attrs[3] && attrs[3].value], ['65', '65']);
  attrCalls.length = 0;
  rcWalletCommit(cw, pw, {});
  rcWalletCommit(cw, pw, undefined);
  c7.eq('rcWalletCommit：w 为空时钱包不动', [pw.money, pw.gold], [110, 65]);
  c7.eq('rcWalletCommit：w 为空时不发 attrs', attrCalls.length, 0);
  checks.push(...c7.rows);

  // ── 8. rcPushRechargeOk 空载荷守卫（475 只在 intValue>0 发；479 只在 strs 非空发） ──
  flow = 'rechargeOk 空载荷守卫';
  const c8 = collector();
  const p8 = makePlayer({ recharge: st2132.nextState });
  const f8a = makeCtx(p8);
  rcPushRechargeOk(f8a.ctx, p8, 0);
  c8.ok('rcPushRechargeOk：giftId=0 不发 475（0 字节帧会让客户端读 null.intValue 崩）',
    !hasFrame(f8a.frames, 475), 'frames=' + frameIds(f8a.frames));
  const f8b = makeCtx(p8);
  rcPushRechargeOk(f8b.ctx, p8, 201);
  c8.ok('rcPushRechargeOk：有已购档时发 478', hasFrame(f8b.frames, 478), 'frames=' + frameIds(f8b.frames));
  c8.ok('rcPushRechargeOk：无已用折扣时不发 479（空列表帧客户端不判空）',
    !hasFrame(f8b.frames, 479), 'frames=' + frameIds(f8b.frames));
  const p8c = makePlayer({ recharge: { ...rcStateOf(st2132.nextState), used: { '2002': 1 } } });
  const f8c = makeCtx(p8c);
  rcPushRechargeOk(f8c.ctx, p8c, 201);
  c8.ok('rcPushRechargeOk：有已用折扣时才发 479（正控，证明守卫不是空断言）',
    hasFrame(f8c.frames, 479), 'frames=' + frameIds(f8c.frames));
  checks.push(...c8.rows);

  // ── 9. 474 下单不生成真实订单（硬纪律：不进支付 SDK；没有平台回调就不进支付路径） ──
  flow = '474 无真实订单';
  const c9 = collector();
  const f9 = drive(474, makePlayer(), { intValue: 2406, intValue2: 201 });
  const ok474 = okFramesOf(f9.frames, 474);
  c9.ok('474 不生成真实订单：没有 code=0 回执', ok474.length === 0, 'frames=' + frameIds(f9.frames));
  c9.ok('474 无平台订单号 ⇒ 拒绝帧 code<0（不进支付路径）',
    f9.frames.some((f) => f.id === 474 && f.code < 0), 'frames=' + frameIds(f9.frames));
  checks.push(...c9.rows);

  return checks;
}
