#!/usr/bin/env node
import { readServerSource, scanHandlerIds, serverSources } from './lib/server-src.mjs';
// 第 227 轮：充值礼包族（2133 列表 / 2134 购买 / 2135 版本标记）纯逻辑单测 + 接线源码守卫。
// 离线：不连服、不写共享存档。表源 server/data/config/ChongZhiGift1Data.txt / ChongZhiGift2Data.txt。
// 口径：verNum 固定 0 = 本地设计值·非官方还原（仓库内无「当前活动版本」来源，见 docs/status.md 第 227 轮）。
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  RC_GIFT_VER, rcDefaultState, rcGift1Rows, rcGift2Rows, rcGiftBought, rcGiftBuy, rcGiftListPayload,
  rcGiftRowOf, rcStateOf,
} from '../server/src/modules/shared/recharge/recharge.ts';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const idx = readServerSource();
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

// 兜底钱包：gold 1000 / money 1000，够买 100 与 400 两档；row5 的 1500 走 insufficient。
const wallet = { gold: 1000, money: 1000 };
function currencyOf(cur) {
  if (cur === '10003' || cur === '10004') return wallet.gold;
  if (cur === '10001' || cur === '10002') return wallet.money;
  return -1;
}
function buy(tab, id, state, cur) {
  return rcGiftBuy({ playerId: 'p-gift', state, currencyOf: cur ?? currencyOf }, { tab, id });
}

// ── 1. 表行读取 ──────────────────────────────────────────────────────────────
const g1 = rcGift1Rows(0);
eq(g1.length, 5, 'ChongZhiGift1Data verNum=0 共 5 行');
eqj(g1.map((r) => r.id), ['1', '2', '3', '4', '5'], 'Gift1 id 原文是 1..5 字符串');
eq(g1[0].currPrice, 0, 'Gift1 id1 currPrice=0（免费行）');
eq(g1[0].moneyType, '', 'Gift1 id1 moneyType 空（免费行无货币列）');
eq(g1[1].currPrice, 100, 'Gift1 id2 售价 100');
eq(g1[1].moneyType, '10004', 'Gift1 id2 货币列 10004（绑金 → p.gold）');
eq(g1[1].buyNum, 1, 'Gift1 id2 限购 1');
eq(g1[2].buyNum, 3, 'Gift1 id3 限购 3');
eq(RC_GIFT_VER, 0, 'RC_GIFT_VER 固定 0');
const g2 = rcGift2Rows(0);
eq(g2.length, 8, 'ChongZhiGift2Data verNum=0 共 8 行');
eq(g2[0].currPrice, 0, 'Gift2 id1 免费行');
eq(g2[1].giftId, '11801', 'Gift2 id2 giftId=11801（IAP 位）');
eq(g2[7].currPrice, 648, 'Gift2 id8 售价 648');
// verNum=1 组存在（货币 10202/10201 全仓无产出），用于验证 unsupported-currency。
const g1v1 = rcGift1Rows(1);
ok(g1v1.length > 0, 'ChongZhiGift1Data verNum=1 组存在');
eqj(g1v1.map((r) => r.id), ['1001', '1002', '1003', '1004', '1005'], 'verNum=1 组 id 原文 1001..1005');
eq(g1v1[1].moneyType, '10202', 'verNum=1 付费行货币 10202（TBC 绑钻，全仓无产出通道）');

// ── 2. 列表载荷（S2C_2133 → IntStrMsgList） ─────────────────────────────────
const st0 = rcDefaultState();
const pl0 = rcGiftListPayload(st0, 0);
eq(pl0.list.length, 5, '2133 tab0 list 长度 = 表行数 5');
eq(pl0.hdEndTime, '', '2133 hdEndTime 空串（无活动结束时间来源，不编造）');
eqj(pl0.list.map((x) => x.strValue), ['1', '2', '3', '4', '5'], '2133 strValue 用配置 id 原文');
eqj(pl0.list.map((x) => x.intValue), [0, 0, 0, 0, 0], '未购买时 intValue 全 0');
eq(rcGiftListPayload(st0, 1).list.length, 8, '2133 tab1 list 长度 8');
eq(rcGiftListPayload(st0, 2).list.length, 0, '2133 tab2 恒空 list（客户端 type=2 读 i.id 必崩）');
eq(rcGiftListPayload(st0, 9).list.length, 0, '非法 tab 恒空 list');

// ── 3. 免费行购买（Gift1 id1 / Gift2 id1） ──────────────────────────────────
const b1 = buy(0, '1', undefined);
ok(b1.ok, 'Gift1 id1 免费行可买');
eq(b1.bought, 1, '买后已购次数 1');
eq((b1.spend ?? []).length, 0, '免费行不扣任何货币/道具');
eqj((b1.grants ?? []).map((g) => [g.tempId, g.count]), [['50001', 20]], '免费行发 50001×20');
eqj(b1.wallet, { money: 0, gold: 0 }, '免费行不发货币');
eqj(b1.payload, { it: 1 }, '2134 回包 IntMsg{it=已购次数}');
eq(rcGiftBought(rcStateOf(b1.state?.recharge), 0, '1'), 1, '台账 gift1["1"]=1（state.recharge 可被 b4Commit 直接落库）');
ok(!!(b1.ledger && b1.ledger['2134|0|1|1'] === 1), '台账键 2134|tab|id|bought');
const b1again = buy(0, '1', b1.state?.recharge);
eq(b1again.ok, false, '限购 1 的行第二次被拒');
eq(b1again.reason, 'limit', '拒绝原因 limit（限购天然就是幂等闸门）');
const b2free = buy(1, '1', undefined);
ok(b2free.ok, 'Gift2 id1 免费行可买');
eq(rcGiftBought(rcStateOf(b2free.state?.recharge), 1, '1'), 1, '台账 gift2["1"]=1（两页台账分开）');

// ── 4. 付费行（Gift1 id2，10004 → p.gold） ──────────────────────────────────
const b2 = buy(0, '2', undefined);
ok(b2.ok, 'Gift1 id2 余额足够时可买');
eqj((b2.spend ?? []).map((s) => [s.tempId, s.count]), [['gold', 100]], '扣 p.gold 100（moneyType 10004 → gold）');
eq((b2.grants ?? []).length, 2, '发两件道具');
eqj((b2.grants ?? []).map((g) => g.tempId), ['I0030010', 'I0010007'], '发 I0030010 + I0010007');
const poor = rcGiftBuy({ playerId: 'p-gift', state: undefined, currencyOf: () => 0 }, { tab: 0, id: '3' });
eq(poor.ok, false, '余额不足被拒');
eq(poor.reason, 'insufficient', '拒绝原因 insufficient');
eq((poor.spend ?? []).length, 0, '被拒时不产生扣费');
const v1 = rcGiftBuy({ playerId: 'p-gift', state: undefined, currencyOf }, { tab: 0, id: '1002', verNum: 1 });
eq(v1.reason, 'unsupported-currency', 'verNum=1 的 10202 行拒绝（不能塞进 B4Spend 让 b4Commit 去背包找道具）');
eq(buy(0, '1002', undefined).reason, 'no-row', '服务端 verNum 固定 0 ⇒ verNum=1 的 id 直接 no-row（不随 2135 联动）');

// ── 5. 拒绝路径 ────────────────────────────────────────────────────────────
eq(buy(0, 'no-such-id', undefined).reason, 'no-row', '不存在的 id → no-row');
eq(buy(7, '1', undefined).reason, 'bad-tab', '非法 tab → bad-tab');
eq(buy(2, '1', undefined).reason, 'no-third-page', 'tab2 → no-third-page');
eq(buy(1, '2', undefined).reason, 'iap-only', 'Gift2 付费行 → iap-only（绝不进 IAP）');
ok(!!rcGiftRowOf(0, '1'), 'rcGiftRowOf 命中原文 id');
eq(rcGiftRowOf(0, 1)?.id, '1', 'rcGiftRowOf 接受数字键并归一到原文 id');

// ── 6. 限购 3 的行可买三次，第四次封口 ──────────────────────────────────────
let stA = undefined;
let lastA = null;
for (let i = 0; i < 3; i++) { lastA = buy(0, '3', stA); stA = lastA.state?.recharge; }
eq(lastA.bought, 3, '限购 3 的行第三次买完 bought=3');
eq(buy(0, '3', stA).reason, 'limit', '第四次被 limit 挡住');
eq(rcGiftBought(rcStateOf(stA), 0, '3'), 3, '台账记 3 次');

// ── 7. 存档往返（rcStateOf 不能擦掉台账） ───────────────────────────────────
const rt = rcStateOf(JSON.parse(JSON.stringify(lastA.state?.recharge)));
eq(rcGiftBought(rt, 0, '3'), 3, 'JSON 往返后 gift1 台账仍在');
const rt2 = rcStateOf({ ...(lastA.state?.recharge ?? {}), gift1: { '3': 9, bad: -2 } });
eq(rcGiftBought(rt2, 0, '3'), 9, '脏值归一：正数保留');
eq(rcGiftBought(rt2, 0, 'bad'), 0, '脏值归一：负数被 digitsOf 滤掉');
ok('gift1' in rcDefaultState() && 'gift2' in rcDefaultState(), 'rcDefaultState 带 gift1/gift2 键');
eq(rcGiftBought(rcDefaultState(), 0, '1'), 0, '默认状态已购 0');

// ── 8. shop 模块接线源码守卫（按号定位 handler 体，不钉缩进/形参名/箭头体） ─────────
// 旧写法 /\n  2133: \(d, ctx, uuid\) => \{/ 同时钉死 2 空格缩进、形参名 d 与箭头体：
// 改成 (_d, ctx, uuid) 或 function 体就假红；而 2135/2136 的负向在表项形态变化后恒真。
const HANDLER_HEAD = /^(\s*)(\d+):\s*\(/;
/** 按 msgId 定位 handler 体：从表项行切到「下一个同缩进（或更浅）的表项行 / 同缩进的收尾 }」，与形参名无关。 */
function handlerBodyOf(src, msgId) {
  const lines = src.split('\n');
  let start = -1;
  let indent = 0;
  for (let i = 0; i < lines.length; i++) {
    const h = HANDLER_HEAD.exec(lines[i]);
    if (h && Number(h[2]) === msgId) { start = i; indent = h[1].length; break; }
  }
  if (start < 0) return null;
  const body = [lines[start]];
  for (let i = start + 1; i < lines.length; i++) {
    const line = lines[i];
    const h = HANDLER_HEAD.exec(line);
    if (h && h[1].length <= indent) break;
    const lead = line.length - line.trimStart().length;
    if (lead <= indent && /^\s*\}\s*;?\s*,?\s*$/.test(line)) break;
    body.push(line);
  }
  return body.join('\n');
}

const sources = serverSources();
const shopFile = sources.find((s) => s.rel.endsWith('modules/shop/index.ts'));
const ids = scanHandlerIds();
ok(!!shopFile, '按 rel 后缀定位 shop 模块（找不到即红，不静默跳过）');
ok(ids.has(2133), '注册表有 2133（scanHandlerIds 按号判定，不依赖缩进/形参名）');
ok(ids.has(2134), '注册表有 2134');
const body2133 = shopFile ? handlerBodyOf(shopFile.src, 2133) : null;
ok(!!body2133 && body2133.length > 0, '2133 handler 体定位成功（按号定位，切到下一个同缩进表项）');
ok(!!body2133 && /ctx\.send\(\s*2133\s*,\s*rcGiftListPayload\(\s*rcStateOf\(\s*p\.recharge\s*\)/.test(body2133), '2133 用 rcGiftListPayload(rcStateOf(p.recharge)) 出载荷');
// r348 Batch 11B：OLD 表已摘除，2133 不再需要表门控 —— 反向断言「handler 体内不得再出现 isHot 门」
// （若有人把旧表门控加回来，这里立刻红；正向下发由上面那条 rcGiftListPayload 断言守住）。
ok(!!body2133 && !/isHot\s*\(/.test(body2133), '2133 无表门控（OLD 表已摘除，直接下发）');
ok(!!body2133 && /ackCode\([^)]*\b2133\b[^)]*-\d/.test(body2133), '2133 有拒绝分支（ackCode 2133 负码；删掉分支即红）');
const body2134 = shopFile ? handlerBodyOf(shopFile.src, 2134) : null;
ok(!!body2134 && /rcGiftBuy\(/.test(body2134), '2134 调 rcGiftBuy');
ok(/send\(\s*2135\s*,\s*\{\s*it:\s*RC_GIFT_VER\s*\}/.test(idx), '登录/购买后推 2135 且带非空 body（0 字节帧会 TypeError）');
// 负向前置：注册表扫描必须活着（2133/2134 都在），否则「2135 不在」在表项形态变化后恒真。
ok(ids.has(2133) && ids.has(2134) && !ids.has(2135), '2135 不注册 handler（前置：2133/2134 已在注册表）');
ok(ids.has(2133) && ids.has(2134) && !ids.has(2136), '2136 不注册 handler（同一前置）');

console.log(fail === 0 ? 'GIFT2133_UNIT OK pass=' + pass : 'GIFT2133_UNIT FAIL pass=' + pass + ' fail=' + fail);
process.exit(fail === 0 ? 0 : 1);
