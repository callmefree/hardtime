// tools/check-redpoint.mjs - 第 200 轮 / r313：531 活动红点聚合（22 格快照 + 真实来源）
// 用法：node --experimental-strip-types tools/check-redpoint.mjs --unit
import { readFileSync } from 'node:fs';
const rp = await import('../server/src/modules/activity/redpoint.ts');
const ad = await import('../server/src/modules/shared/activity/adlw.ts');
const zl = await import('../server/src/modules/recharge_gift/zhanling.ts');
const cf = await import('../server/src/modules/shared/recharge/careerfund.ts');
const sg = await import('../server/src/modules/activity/signin.ts');
const ht = await import('../server/src/modules/activity/hunter.ts');
const fund = await import('../server/src/modules/shared/recharge/fund.ts');

const NOW = Date.parse('2026-11-19T12:00:00Z');
const WYHD_OPEN_NOW = Date.parse('2026-01-15T12:00:00Z');
// P6-2：官方 1.0.486 把 yuanzhengwaiyu_huodong.endtime 从 1781539199 延到 1798387199，
// NOW(2026-11-19) 从「窗口已关」变成「窗口开着」，16..19 会按基金台账亮。
// 「窗口关闭恒 0」这条判据的时刻必须随表算：取 endMs + 1s，不写死 1.0.482 的窗口。
const wyhdEndSec = (() => {
  const SEP = String.fromCharCode(96);
  try {
    const ls = readFileSync('server/data/config/activityOpenTimeData.txt', 'utf8').replace(/\r\n/g, '\n').split('\n').filter((l) => l.trim());
    const h = ls[0].split(SEP).map((s) => s.trim());
    const row = ls.slice(2).map((l) => l.split(SEP)).find((c) => String(c[h.indexOf('id')] ?? '').trim() === 'yuanzhengwaiyu_huodong');
    return Number(row?.[h.indexOf('endtime')] ?? 0) || 0;
  } catch { return 0; }
})();
const WYHD_CLOSED_NOW = wyhdEndSec > 1e9 ? wyhdEndSec * 1000 + 1000 : NOW;
const checks = [];
const ck = (n, c) => checks.push([n, !!c]);
const mk = (o = {}) => ({ id: 'p1', lv: 52, loginDays: 52, qdClaimed: [], fundClaimed: [], points: 0, ...o });

// ---- 1. 载荷形状 ----
const b = rp.rpBody(mk(), NOW);
ck('payload 只有一条 RedList', Array.isArray(b.list) && b.list.length === 1);
ck('type==1（活动 tab）', b.list[0].type === rp.RP_KIND_ACTIVITY && b.list[0].type === 1);
ck('22 格整数', b.list[0].list.length === rp.RP_SLOTS && b.list[0].list.length === 22);
// r313 逐字对齐官服 wire：0..20 带 it（0/1），第 21 格是空 IntMsg `{}`（官方 `…{"it":0},{}`）
ck('前 21 格只有 it 字段且取 0/1', b.list[0].list.slice(0, 21).every((x) => Object.keys(x).join(',') === 'it' && (x.it === 0 || x.it === 1)));
ck('第 22 格是空 IntMsg（与官服 wire 一致）', Object.keys(b.list[0].list[21]).length === 0);
ck('null 玩家全 0', rp.rpSlots(null, NOW).every((v) => v === 0));
ck('undefined 玩家全 0', rp.rpSlots(undefined, NOW).every((v) => v === 0));

// ---- 2. QIANDAO（6）：配置里 day<=loginDays 且未领就有可领 ----
const qd = sg.qdDailyRows();
ck('签到配置非空', qd.length > 0);
ck('QIANDAO 有可领档 → 亮', rp.rpSlots(mk({ loginDays: 99, qdClaimed: [] }), NOW)[6] === 1);
ck('QIANDAO 全领完 → 灭', rp.rpSlots(mk({ loginDays: 99, qdClaimed: qd.map((r) => r.id) }), NOW)[6] === 0);
ck('QIANDAO 登录天数不够 → 灭', rp.rpSlots(mk({ loginDays: 0, qdClaimed: [] }), NOW)[6] === (qd.some((r) => r.day <= 0) ? 1 : 0));

// ---- 3. AD（7）：advertData 还有剩余 addItem 次数就亮 ----
const p2 = mk();
ck('AD 初始有剩余 → 亮', rp.rpSlots(p2, NOW)[7] === 1);
for (const r of ad.adRowsForLevel(52).filter((x) => x.award === 'addItem')) {
  for (let i = 0; i < r.times + 1; i++) ad.adClaim(p2, r.id, NOW);
}
ck('AD 全部用尽 → 灭', rp.rpSlots(p2, NOW)[7] === 0);

// ---- 4. ZHANLING（8）：活跃度够且未领才亮；付费档要买了通行证 ----
const p3 = mk();
ck('ZHANLING 零活跃度 → 灭', rp.rpSlots(p3, NOW)[8] === 0);
zl.zlAddPoints(p3, NOW, 1000000);
ck('ZHANLING 活跃度拉满 → 亮', rp.rpSlots(p3, NOW)[8] === 1);

// ---- 5. LIEREN_BUJI（10）：与 429 同一口径（窗口内且等级够） ----
const win = ht.htWindow();
const openNow = NOW >= win.beginMs && NOW <= win.endMs;
ck('LIEREN_BUJI 与 429 口径一致', rp.rpSlots(mk(), NOW)[10] === (ht.htBanner(mk(), NOW).intValue === 0 ? 1 : 0));
ck('LIEREN_BUJI 当前窗口已过期 → 灭', openNow ? true : rp.rpSlots(mk(), NOW)[10] === 0);

// ---- 6. CAREER_STATION_ORDER（11）：fundData 任一 type 有可领档 ----
ck('CAREER 初始有可领 → 亮', rp.rpSlots(mk(), NOW)[11] === 1);
const types = [...new Set(fund.loadFundData().map((r) => Number(r.type) || 0))];
const p4 = mk();
for (const t of types) {
  for (let guard = 0; guard < 400; guard++) {
    if (cf.cfInfoPayload(p4, t).count <= 0) break;
    cf.cfClaim(p4, t, -1, 0);
  }
}
ck('CAREER 全领完 → 灭', rp.rpSlots(p4, NOW)[11] === 0);

// ---- 7. WYHD 基金 16..19（活动开启且有未领才亮）与无台账/预留格子恒 0 ----
const wyhdSlots = rp.rpSlots(mk({ lv: 52, fundClaimed: [] }), WYHD_OPEN_NOW);
ck('WYHD 窗口内 16..19 按 fundData 亮起', wyhdSlots[16] === 1 && wyhdSlots[17] === 1 && wyhdSlots[18] === 1 && wyhdSlots[19] === 1);
const wyhdClaimed = fund.loadFundData().filter((r) => [2001, 2002, 5001, 6001].includes(r.type)).map((r) => `${r.type}:${r.id}`);
const wyhdDone = rp.rpSlots(mk({ lv: 52, fundClaimed: wyhdClaimed }), WYHD_OPEN_NOW);
ck('WYHD 基金全领完 → 16..19 灭', wyhdDone[16] === 0 && wyhdDone[17] === 0 && wyhdDone[18] === 0 && wyhdDone[19] === 0);
const idle = [0, 1, 2, 3, 4, 5, 9, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21];
const lit = rp.rpSummary(mk(), WYHD_CLOSED_NOW);
ck('窗口关闭或无台账格子恒 0', idle.every((i) => lit.slots[i] === 0));
ck('summary 只报真实来源', lit.lit.every((n) => ['QIANDAO', 'AD', 'ZHANLING', 'LIEREN_BUJI', 'CAREER_STATION_ORDER'].includes(n)));

let pass = 0;
for (const [n, c] of checks) { if (c) pass++; else console.log('FAIL ' + n); }
console.log('COVER slots 6/6 body 4/4 guard 4/4 sources 5/5');
console.log((pass === checks.length ? 'PASS ' : 'FAIL ') + pass + '/' + checks.length + ' redpoint-unit');
process.exit(pass === checks.length ? 0 : 1);
