// 第 192 轮：server/src/modules/shared/fuben/fbfree.ts 单测（unit，不起服、不联网、不写盘）。
// 跑法：node --experimental-strip-types tools/check-fbfree.mjs --unit
if (!process.argv.includes('--unit') && process.argv.length > 2) {
  console.log('check-fbfree: 只提供 --unit 模式');
  process.exit(2);
}

const m = await import('../server/src/modules/shared/fuben/fbfree.ts');
const checks = [];
const ck = (tag, name, cond) => checks.push([tag, name, !!cond]);
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);

const DAY1 = Date.parse('2026-11-19T00:00:00Z');
const DAY2 = Date.parse('2026-11-20T00:00:00Z');
const p = { id: 'fb-unit' };

/* 配表口径：f1001 存在且 freeTimes=0；未知图必须是 null 而不是 0 */
ck('cfg', 'f1001 在 FubenConfig 且 freeTimes=0', m.fbCfgFree('f1001') === 0);
ck('cfg', '未知图 f9999 返回 null', m.fbCfgFree('f9999') === null);
ck('cfg', '空 id 返回 null', m.fbCfgFree('') === null);
ck('cfg', '无授予时全量行为空', m.fbFreeRows(p, DAY1).length === 0);

/* GM 授予 + 登录行 */
const g2 = m.fbFreeGrant(p, 'f1001', 2, DAY1);
ck('grant', '授予 2 次成功且 left=2', g2.ok && g2.left === 2);
ck('rows', '登录行只含 f1001=2', eq(m.fbFreeRows(p, DAY1), [{ key: 'f1001', value: 2 }]));

/* 209 消费 */
ck('consume', '第一次消费返回 1', m.fbFreeConsume(p, 'f1001', DAY1) === 1);
ck('rows', '消费后登录行 f1001=1', eq(m.fbFreeRows(p, DAY1), [{ key: 'f1001', value: 1 }]));
ck('consume', '第二次消费返回 0', m.fbFreeConsume(p, 'f1001', DAY1) === 0);
ck('consume', '第三次消费返回 -1（不扣不拦）', m.fbFreeConsume(p, 'f1001', DAY1) === -1);
ck('rows', '用尽后登录行为空', m.fbFreeRows(p, DAY1).length === 0);

/* 跨日：授予与已用一起清零（当前表 freeTimes=0 ⇒ 次日本图为 0） */
ck('reset', '跨日后 f1001 剩余 0', m.fbFreeLeft(p, 'f1001', DAY2) === 0);
ck('reset', '跨日后全量行为空', m.fbFreeRows(p, DAY2).length === 0);

/* 非法输入 */
ck('grant', '授予 0 次被拒', !m.fbFreeGrant(p, 'f1001', 0, DAY1).ok);
ck('grant', '未知图授予被拒', m.fbFreeGrant(p, 'f9999', 1, DAY1).reason === 'unknown-map');
ck('consume', '未知图消费返回 -1', m.fbFreeConsume(p, 'f9999', DAY1) === -1);
ck('guard', '无玩家时全量行为空', m.fbFreeRows(null, DAY1).length === 0);
ck('guard', '无玩家时消费 -1', m.fbFreeConsume(null, 'f1001', DAY1) === -1);
ck('guard', '无玩家时授予被拒', m.fbFreeGrant(null, 'f1001', 1, DAY1).reason === 'no-player');

/* 累计授予：同一天多次授予累加 */
const g3 = m.fbFreeGrant(p, 'f1001', 3, DAY2);
ck('grant', '跨日再授予 3 次 left=3', g3.ok && g3.left === 3);
ck('grant', '同日再授予 1 次 left=4', m.fbFreeGrant(p, 'f1001', 1, DAY2).left === 4);

let pass = 0, fail = 0;
for (const [tag, name, ok] of checks) { if (ok) pass++; else { fail++; console.log('FAIL [' + tag + '] ' + name); } }
const tags = [...new Set(checks.map(([tag]) => tag))].map((tag) => tag + ' ' + checks.filter(([x]) => x === tag).filter(([, , ok]) => ok).length + '/' + checks.filter(([x]) => x === tag).length).join(' ');
console.log('PASS ' + pass + '/' + checks.length + ' fbfree-unit :: ' + tags);
process.exit(fail ? 1 : 0);
