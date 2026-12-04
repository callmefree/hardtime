// tools/check-guildlongdmg.mjs - 第 207 轮：公会龙 / 终极 Boss 伤害飘字 1640 / 1820 单测
// 用法：node --experimental-strip-types tools/check-guildlongdmg.mjs --unit
// 口径：伤害台账只累加真实 C2S_111 的实际扣血；地图归属只看配置里的 mapId（fns004/fns003 → long，fbp006 → ult）。
import { glCfg, glDmgAdd, glDmgOf, glDmgReset, glDmgResetAll, glSceneOfMap } from '../server/src/modules/guild/guildlong.ts';

const checks = [];
const ck = (n, c) => checks.push([n, !!c]);
const mk = (id, gid) => ({ id, guild: gid ? { id: gid } : undefined });
const p1 = mk('gp1', 'g1');
const p2 = mk('gp2', 'g1');
const p3 = mk('gp3', 'g2');
const p4 = mk('gp4', '');

// —— 配置真读 ——
const cfgLong = glCfg('long');
const cfgUlt = glCfg('ult');
ck('cfg long mapId = fns004', String(cfgLong.mapId) === 'fns004');
ck('cfg ult mapId = fbp006', String(cfgUlt.mapId) === 'fbp006');

// —— 地图归属 ——
ck('fns004 → long', glSceneOfMap('fns004') === 'long');
ck('fns003 → long', glSceneOfMap('fns003') === 'long');
ck('fbp006 → ult', glSceneOfMap('fbp006') === 'ult');
ck('m1001 → null', glSceneOfMap('m1001') === null);
ck('空串 → null', glSceneOfMap('') === null);
ck('null → null', glSceneOfMap(null) === null);
ck('前后空格 trim 后仍 long', glSceneOfMap('  fns004 ') === 'long');
ck('大写 FNS004 不认（配置精确匹配）', glSceneOfMap('FNS004') === null);

// —— 复位 / 累加 / 读取 ——
ck('初始伤害 0', glDmgOf('long', p1) === 0);
glDmgReset('long', p1);
ck('复位后仍 0', glDmgOf('long', p1) === 0);
ck('加 100 → 返回 100', glDmgAdd('long', p1, 100) === 100);
ck('再加 50.7 → 150（截断）', glDmgAdd('long', p1, 50.7) === 150);
ck('负数不加 → 150', glDmgAdd('long', p1, -5) === 150);
ck('NaN 不加 → 150', glDmgAdd('long', p1, NaN) === 150);
ck('字符串数字可加 → 180', glDmgAdd('long', p1, '30') === 180);
ck('glDmgOf 一致 180', glDmgOf('long', p1) === 180);

// —— 场景隔离（long / ult 各一份）——
ck('ult 场景独立记 0', glDmgOf('ult', p1) === 0);
ck('ult 加 70', glDmgAdd('ult', p1, 70) === 70);
ck('long 仍是 180', glDmgOf('long', p1) === 180);

// —— 公会隔离 ——
ck('同会 p2 独立 0', glDmgOf('long', p2) === 0);
ck('p2 加 20', glDmgAdd('long', p2, 20) === 20);
ck('p1 不受影响 180', glDmgOf('long', p1) === 180);
ck('异会 p3 独立 0', glDmgOf('long', p3) === 0);
ck('p3 加 999', glDmgAdd('long', p3, 999) === 999);
ck('p1 仍 180', glDmgOf('long', p1) === 180);

// —— 无公会玩家（guildIdOf 返回空串，桶仍可用）——
ck('无公会可累加 5', glDmgAdd('long', p4, 5) === 5);
ck('无公会可读取 5', glDmgOf('long', p4) === 5);

// —— 边界 ——
ck('null 玩家 add → 0', glDmgAdd('long', null, 100) === 0);
ck('null 玩家 of → 0', glDmgOf('long', null) === 0);
let threw = false;
try { glDmgReset('long', null); } catch (e) { threw = true; }
ck('null 玩家 reset 不抛错', !threw);
ck('未知场景按普通键记录', glDmgAdd('zzz', p1, 12) === 12);

// —— 上限夹取 ——
const p5 = mk('gp5', 'g9');
glDmgAdd('long', p5, 1e15);
ck('1e15 封顶', glDmgOf('long', p5) === 1e15);
ck('再加不回绕（仍 1e15）', glDmgAdd('long', p5, 1e15) === 1e15);

// —— 测试复位 ——
glDmgResetAll();
ck('resetAll 后 p1 归 0', glDmgOf('long', p1) === 0);
ck('resetAll 后 ult 也归 0', glDmgOf('ult', p1) === 0);

const fail = checks.filter(([, ok]) => !ok);
for (const [n, ok] of checks) if (!ok) console.log('FAIL ' + n);
console.log(`${fail.length ? 'FAIL' : 'PASS'} ${checks.length - fail.length}/${checks.length} guildlongdmg-unit`);
process.exit(fail.length ? 1 : 0);
