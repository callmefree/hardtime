#!/usr/bin/env node
/**
 * tools/check-tuoguan407.mjs —— r317 D6：`S2C_407` 速率**数值**门禁（离线，纯公式）。
 *
 * 为什么需要它：`tools/compare-official.mjs` 只比**字段路径集合**、不比数值，
 * 所以「406/407 零差异」从来没证明过 `moneyRate/expRate` 对不对。r315 把速率公式从
 * per-hour 改成 per-minute 并重标定了 `--hosting-age`，但这条数值口径**没有任何常驻门禁**：
 * 文档里的旧夹具（`--hosting-age 158905`）如果被人抄回去，字段集比对仍会全 SAME。
 *
 * 官服锚（`captures/official/20261123-1902`，窗口首帧 `404.logtj`）：
 *   `{money:1570, moneyRate:39, exp:10857, expRate:274, monsterNum:1551, bossNum:0}`
 * 反解已挂时长：`1570/39 ≈ 40.3min`、`10857/274 ≈ 39.6min` ⇒ ≈2376s（r315 §11.1）。
 *
 * 用法：node tools/check-tuoguan407.mjs --unit（也接受不带参数，等价 --unit）
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const G = await import(path.join(HERE, '..', 'server', 'src', 'modules', 'tuoguan', 'tuoguanstate.ts'));

const checks = [];
const ck = (name, cond, extra = '') => checks.push([name, !!cond, extra]);

const NOW = 1795431844407; // 官服 1902 的真实时间轴基准
const OFFICIAL = { money: 1570, exp: 10857, monsterNum: 1551, bossNum: 0 };
const mk = (ageSec, stats, extra = {}) => ({ startMs: NOW - ageSec * 1000, state: 1, stats, ...extra });

/* ── 1) 官服 1902 窗口首帧：重标定后的夹具必须逐值命中 ── */
const a = G.gjStatsBody(mk(2376, OFFICIAL), NOW);
ck('官服 1902 首帧：money=1570 / exp=10857 / monsterNum=1551',
  a.money === 1570 && a.exp === 10857 && a.monsterNum === 1551 && a.bossNum === 0,
  JSON.stringify({ money: a.money, exp: a.exp, monsterNum: a.monsterNum, bossNum: a.bossNum }));
ck('官服 1902 首帧：moneyRate=39（官服 39）', a.moneyRate === 39, `moneyRate=${a.moneyRate}`);
ck('官服 1902 首帧：expRate=274（官服 274）', a.expRate === 274, `expRate=${a.expRate}`);
ck('expString/expRateString 可被 Number() 转换（客户端 formatNum2 直接转）',
  Number.isFinite(Number(a.expString)) && Number.isFinite(Number(a.expRateString)),
  `${a.expString}/${a.expRateString}`);

/* ── 2) 单位锁：per-minute（换回 per-hour 会差 60 倍） ── */
const a60 = G.gjStatsBody(mk(2376, OFFICIAL), NOW + 60000);
ck('已挂 +60s 后 moneyRate 只小幅下降（39→38，per-minute 口径）', a60.moneyRate === 38, `moneyRate=${a60.moneyRate}`);
ck('已挂 +60s 后 expRate 只小幅下降（274→267，per-minute 口径）', a60.expRate === 267, `expRate=${a60.expRate}`);
ck('per-minute 数量级（<1000）：per-hour 会是 2378/16374 这种量级', a.moneyRate < 1000 && a.expRate < 20000,
  `${a.moneyRate}/${a.expRate}`);

/* ── 3) 旧夹具回归锁：`--hosting-age 158905` 在 per-minute 下必然塌 ── */
const old = G.gjStatsBody(mk(158905, { money: 1774, exp: 12264, monsterNum: 1752, bossNum: 0 }), NOW);
ck('旧夹具（age=158905 + seed 1774/12264）速率塌成 0/4（证明旧参数不可用）',
  old.moneyRate === 0 && old.expRate === 4, `${old.moneyRate}/${old.expRate}`);

/* ── 4) 官服反解自洽：两条速率各自反解的「已挂分钟」必须接近 ── */
const minOf = (v, r) => (r > 0 ? v / r : NaN);
const mMoney = minOf(1570, a.moneyRate);
const mExp = minOf(10857, a.expRate);
ck('官服反解自洽：money 与 exp 反解出的已挂分钟相差 <10%（40.3 vs 39.6）',
  Math.abs(mMoney - mExp) / Math.max(mMoney, mExp) < 0.1, `${mMoney.toFixed(1)}min vs ${mExp.toFixed(1)}min`);

/* ── 5) state=2（上限到点）：速率冻结在 endMs，不随时间继续下降 ── */
const ended = mk(2376, OFFICIAL, { state: 2, endMs: NOW - 1776 * 1000 });
const e1 = G.gjStatsBody(ended, NOW + 3600000);
const e2 = G.gjStatsBody(ended, NOW + 7200000);
ck('state=2 用 endMs 冻结：+1h 与 +2h 的速率完全相同', e1.moneyRate === e2.moneyRate && e1.expRate === e2.expRate,
  `${e1.moneyRate}/${e1.expRate} vs ${e2.moneyRate}/${e2.expRate}`);
ck('state=2 冻结值 = 按 endMs 起算的 per-minute（1570/600s ⇒ 157/min）',
  e1.moneyRate === 157 && e1.expRate === Math.floor((10857 / 600000) * 60000), `${e1.moneyRate}/${e1.expRate}`);

/* ── 6) 边界：0 秒（elapsed 兜底 100ms）不出 NaN/Infinity；空统计恒 0 ── */
const zero = G.gjStatsBody(mk(0, { money: 0, exp: 0, monsterNum: 0, bossNum: 0 }), NOW);
ck('0 秒 + 空统计：速率恒 0，不出 NaN/Infinity',
  zero.moneyRate === 0 && zero.expRate === 0, `${zero.moneyRate}/${zero.expRate}`);
const fresh = G.gjStatsBody(mk(0, OFFICIAL), NOW);
ck('0 秒 + 有累计：elapsed 兜底 100ms，速率有限且 >0',
  Number.isFinite(fresh.moneyRate) && fresh.moneyRate > 0 && Number.isFinite(fresh.expRate) && fresh.expRate > 0,
  `${fresh.moneyRate}/${fresh.expRate}`);

/* ── 7) 与 r315 重标定值对齐：文档里的夹具常量必须仍等于本门禁的期望 ── */
const plan = path.join(HERE, '..', 'docs', 'r315-plan.md');
const planTxt = (await import('node:fs')).readFileSync(plan, 'utf8');
ck('docs/r315-plan.md 仍记录重标定后的 age=2376 / seed 1570,10857,1551,0',
  planTxt.includes('--hosting-age 2376') && planTxt.includes('1570,10857,1551,0'));

let bad = 0;
for (const [name, ok, extra] of checks) {
  if (!ok) bad += 1;
  console.log(`  ${ok ? 'ok' : 'FAIL'} ${name}${extra ? `  [${extra}]` : ''}`);
}
console.log(`unit ${checks.length - bad}/${checks.length}`);
if (bad) { console.log('FAIL tuoguan407-unit'); process.exit(1); }
console.log('PASS tuoguan407-unit');
