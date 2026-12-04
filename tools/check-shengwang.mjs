// 第 193 轮：server/src/modules/gm/shengwang.ts 单测（unit，不起服、不联网、不写盘）。
// 跑法：node --experimental-strip-types tools/check-shengwang.mjs --unit
if (!process.argv.includes('--unit') && process.argv.length > 2) {
  console.log('check-shengwang: 只提供 --unit 模式');
  process.exit(2);
}

const m = await import('../server/src/modules/gm/shengwang.ts');
const checks = [];
const ck = (tag, name, cond) => checks.push([tag, name, !!cond]);
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/* 配表口径：ShengWangData.txt 12 类 × 5 级 */
const types = m.swTypes();
ck('cfg', '12 个声望类型', types.length === 12);
ck('cfg', '每类 5 级', types.every((t) => t.levels.length === 5));
ck('cfg', '含 10011 金砂乡', types.some((t) => t.type === 10011 && t.name.includes('金砂乡')));
ck('cfg', '含 10057 炼狱类', types.some((t) => t.type === 10057));
ck('cfg', 'lv1 need=100 / lv4 need=20000 / lv5 need=null',
  types[0].levels[0].need === 100 && types[0].levels[3].need === 20000 && types[0].levels[4].need === null);

/* 等级阈值：need 是「升到下一级」的累计阈值 */
const lv = (n) => m.swLevelOf(10011, n);
ck('level', '0 点 lv1', lv(0) === 1);
ck('level', '99 点 lv1', lv(99) === 1);
ck('level', '100 点 lv2', lv(100) === 2);
ck('level', '999 点 lv2', lv(999) === 2);
ck('level', '1000 点 lv3', lv(1000) === 3);
ck('level', '4999 点 lv3', lv(4999) === 3);
ck('level', '5000 点 lv4', lv(5000) === 4);
ck('level', '19999 点 lv4', lv(19999) === 4);
ck('level', '20000 点 lv5', lv(20000) === 5);
ck('level', '999999 点仍封顶 lv5', lv(999999) === 5);
ck('level', '未知 type 默认 lv1', m.swLevelOf(99999, 999999) === 1);

/* 登录行与属性行 */
const p = { id: 'sw-unit' };
const rows = m.swRows(p);
ck('rows', '12 行登录等级', rows.length === 12);
ck('rows', '未获得时全部 lv1', rows.every((r) => r.it2 === 1));
ck('rows', 'it1 与配表类型一致', eq(rows.map((r) => r.it1), types.map((t) => t.type)));
const attrs = m.swAttrs(p);
ck('attrs', '12 行属性', attrs.length === 12);
ck('attrs', '未获得时点数全 0', attrs.every((a) => a.value === '0'));

/* 加点与升级 */
const a1 = m.swAdd(p, 10011, 100);
ck('add', '加 100 点成功', a1.ok && a1.points === 100 && a1.level === 2 && a1.leveled);
ck('add', 'rows 里 10011 变 lv2', m.swRows(p).find((r) => r.it1 === 10011).it2 === 2);
const a2 = m.swAdd(p, 10011, 900);
ck('add', '累计 1000 点升 lv3', a2.ok && a2.points === 1000 && a2.level === 3);
const a3 = m.swAdd(p, 10011, 4000);
ck('add', '累计 5000 点升 lv4', a3.ok && a3.level === 4);
const a4 = m.swAdd(p, 10011, 15000);
ck('add', '累计 20000 点升 lv5', a4.ok && a4.points === 20000 && a4.level === 5);
const a5 = m.swAdd(p, 10011, 1000000000);
ck('add', '点数封顶 1e9', a5.ok && a5.points === 1000000000);
ck('add', '属性行带真实点数', m.swAttrs(p).find((a) => a.key === 10011).value === '1000000000');

/* 非法输入 */
ck('guard', '无玩家拒绝', m.swAdd(null, 10011, 1).reason === 'no-player');
ck('guard', '未知 type 拒绝', m.swAdd(p, 99999, 1).reason === 'unknown-type');
ck('guard', '0 点拒绝', m.swAdd(p, 10011, 0).reason === 'bad-amount');
ck('guard', '负数拒绝', m.swAdd(p, 10011, -5).reason === 'bad-amount');

/* 重置 */
ck('reset', '重置成功', m.swReset(p) === true);
ck('reset', '重置后全 lv1', m.swRows(p).every((r) => r.it2 === 1));

/* 怪物掉落解析：MonsterData.shengWang 的 chance 是百分比 */
ck('roll', 'Xy1003101 chance=10 在 rand=0 时命中', eq(m.swRollKill('Xy1003101', () => 0), [{ type: 10011, amount: 100 }]));
ck('roll', 'Xy1003101 chance=10 在 rand=0.5 时不命中', m.swRollKill('Xy1003101', () => 0.5).length === 0);
ck('roll', 'Mb1003025 chance=1 在 rand=0.5 时不命中', m.swRollKill('Mb1003025', () => 0.5).length === 0);
ck('roll', 'Mb1003025 chance=1 在 rand=0.005 时命中', eq(m.swRollKill('Mb1003025', () => 0.005), [{ type: 10011, amount: 100 }]));
ck('roll', '无该列/未知怪返回空', m.swRollKill('__nope__', () => 0).length === 0);

/* 击杀结算：加点 + attrs + 升级行 */
const p2 = { id: 'sw-kill' };
const k1 = m.swApplyKill(p2, 'Xy1003101', () => 0);
ck('kill', '击杀给 100 点', k1.ok && k1.gains.length === 1 && m.swPointsOf(p2, 10011) === 100);
ck('kill', 'attrs 带新点数', eq(k1.attrs, [{ key: 10011, value: '100' }]));
ck('kill', '升级行 lv2', eq(k1.levelUps, [{ it1: 10011, it2: 2 }]));
const k2 = m.swApplyKill(p2, 'Mb1003025', () => 0.005);
ck('kill', '再击杀累计 200 点', k2.ok && m.swPointsOf(p2, 10011) === 200);
ck('kill', '未跨级时 levelUps 为空', k2.levelUps.length === 0);
ck('kill', '未命中时 ok=false 且不改点数', !m.swApplyKill(p2, 'Xy1003101', () => 0.5).ok && m.swPointsOf(p2, 10011) === 200);
ck('kill', '无玩家不结算', !m.swApplyKill(null, 'Xy1003101', () => 0).ok);

let pass = 0, fail = 0;
for (const [tag, name, ok] of checks) { if (ok) pass++; else { fail++; console.log('FAIL [' + tag + '] ' + name); } }
const tags = [...new Set(checks.map(([tag]) => tag))].map((tag) => tag + ' ' + checks.filter(([x]) => x === tag).filter(([, , ok]) => ok).length + '/' + checks.filter(([x]) => x === tag).length).join(' ');
console.log('PASS ' + pass + '/' + checks.length + ' shengwang-unit :: ' + tags);
process.exit(fail ? 1 : 0);
