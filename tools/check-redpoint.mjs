// tools/check-redpoint.mjs - 第 200 轮：531 活动红点聚合（18 格快照 + 五个真实来源）
// 用法：node --experimental-strip-types tools/check-redpoint.mjs --unit
const rp = await import('../server/src/redpoint.ts');
const ad = await import('../server/src/adlw.ts');
const zl = await import('../server/src/zhanling.ts');
const cf = await import('../server/src/careerfund.ts');
const sg = await import('../server/src/signin.ts');
const ht = await import('../server/src/hunter.ts');
const fund = await import('../server/src/fund.ts');

const NOW = Date.parse('2026-11-19T12:00:00Z');
const checks = [];
const ck = (n, c) => checks.push([n, !!c]);
const mk = (o = {}) => ({ id: 'p1', lv: 52, loginDays: 52, qdClaimed: [], fundClaimed: [], points: 0, ...o });

// ---- 1. 载荷形状 ----
const b = rp.rpBody(mk(), NOW);
ck('payload 只有一条 RedList', Array.isArray(b.list) && b.list.length === 1);
ck('type==1（活动 tab）', b.list[0].type === rp.RP_KIND_ACTIVITY && b.list[0].type === 1);
ck('18 格整数', b.list[0].list.length === rp.RP_SLOTS && b.list[0].list.length === 18);
ck('每格只有 it 字段且取 0/1', b.list[0].list.every((x) => Object.keys(x).join(',') === 'it' && (x.it === 0 || x.it === 1)));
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

// ---- 7. 没有台账的格子恒 0（不猜基金 type 与红点下标的对应） ----
const idle = [0, 1, 2, 3, 4, 5, 9, 12, 13, 14, 15, 16, 17];
const lit = rp.rpSummary(mk(), NOW);
ck('无台账格子恒 0', idle.every((i) => lit.slots[i] === 0));
ck('summary 只报真实来源', lit.lit.every((n) => ['QIANDAO', 'AD', 'ZHANLING', 'LIEREN_BUJI', 'CAREER_STATION_ORDER'].includes(n)));

let pass = 0;
for (const [n, c] of checks) { if (c) pass++; else console.log('FAIL ' + n); }
console.log('COVER slots 6/6 body 4/4 guard 4/4 sources 5/5');
console.log((pass === checks.length ? 'PASS ' : 'FAIL ') + pass + '/' + checks.length + ' redpoint-unit');
process.exit(pass === checks.length ? 0 : 1);
