// tools/check-fubenstat.mjs — 第 197 轮 副本伤害统计 340 单元探针。
// 纯逻辑：非副本图不记 / 进图复位 / 伤害与 BOSS 伤害累加 / 死亡计数 / fsBody 分组与过滤。
// 用法：node --experimental-strip-types tools/check-fubenstat.mjs --unit
const m = await import('../server/src/modules/fuben_room/fubenstat.ts');

let pass = 0, fail = 0;
const t = (name, cond, extra) => { if (cond) pass++; else { fail++; console.log('FAIL ' + name + (extra ? ' :: ' + extra : '')); } };
const eq = (name, got, exp) => t(name, got === exp, 'got=' + JSON.stringify(got) + ' exp=' + JSON.stringify(exp));
const num = (v) => Number(v ?? 0);
const mk = (id, name, vocation = 1) => ({ id, name, vocation });

const NOW = Date.UTC(2026, 10, 19, 12, 0, 0);

/* ---------- 基础台账 ---------- */
const p = mk('p1', 'hero', 3);
eq('f1001 是副本图（reset=true）', m.fsReset(p, 'f1001', NOW), true);
eq('reset 后 mapId=f1001', p.fubenStat.mapId, 'f1001');
eq('reset 后 hurt=0', num(p.fubenStat.hurt), 0);
eq('reset 后 fsHas=false', m.fsHas(p, 'f1001'), false);
eq('m1001 非副本图 reset=false', m.fsReset(p, 'm1001', NOW), false);
eq('m1001 非副本图 hit=false', m.fsHit(p, 'm1001', 50, false, NOW), false);
eq('m1001 后 mapId 仍是 f1001', p.fubenStat.mapId, 'f1001');

/* ---------- 伤害累计 ---------- */
eq('hit 50=true', m.fsHit(p, 'f1001', 50, false, NOW + 1), true);
eq('hit 后 hurt=50', num(p.fubenStat.hurt), 50);
eq('hit 0 被忽略', m.fsHit(p, 'f1001', 0, false, NOW + 2), false);
eq('hit NaN 被忽略', m.fsHit(p, 'f1001', NaN, false, NOW + 2), false);
eq('hit -5 被忽略', m.fsHit(p, 'f1001', -5, false, NOW + 2), false);
eq('hit 30 累加', m.fsHit(p, 'f1001', 30, false, NOW + 3), true);
eq('hurt=80', num(p.fubenStat.hurt), 80);
eq('boss hit 20', m.fsHit(p, 'f1001', 20, true, NOW + 4), true);
eq('hurt=100', num(p.fubenStat.hurt), 100);
eq('boss=20', num(p.fubenStat.boss), 20);
eq('fsHas=true', m.fsHas(p, 'f1001'), true);

/* ---------- 死亡计数 ---------- */
eq('die=true', m.fsDie(p, 'f1001', NOW + 5), true);
eq('die=1', num(p.fubenStat.die), 1);
eq('die 再 +1', m.fsDie(p, 'f1001', NOW + 6), true);
eq('die=2', num(p.fubenStat.die), 2);
eq('非副本图 die=false', m.fsDie(p, 'm1001', NOW + 7), false);
eq('die 仍=2', num(p.fubenStat.die), 2);

/* ---------- fsBody 分组 ---------- */
const p2 = mk('p2', 'mage', 2);
m.fsReset(p2, 'f1001', NOW);
m.fsHit(p2, 'f1001', 300, false, NOW + 1);
const body = m.fsBody('f1001', [p, p2]);
eq('body 两组', body.hurt.length, 2);
eq('按伤害降序 p2 第一', body.hurt[0].playerList[0].id, 'p2');
const row = body.hurt[1].playerList[0];
eq('row id', row.id, 'p1');
eq('row name=1.hero', row.name, '1.hero');
eq('row type=0', row.type, 0);
eq('row job=3', row.job, 3);
eq('row hurtCount=100', row.hurtCount, 100);
eq('row bossHarmCount=20', row.bossHarmCount, 20);
eq('row dieCount=2', row.dieCount, 2);
eq('row isZhujiao=1', row.isZhujiao, 1);
eq('row isZhuzhan=0', row.isZhuzhan, 0);
eq('group totalCount=hurt', body.hurt[1].totalCount, 100);
eq('每组恰好 1 行', body.hurt.every((g) => g.playerList.length === 1), true);
eq('每组主角行存在', body.hurt.every((g) => g.playerList.some((x) => x.isZhujiao === 1)), true);

/* ---------- 过滤 ---------- */
const p3 = mk('p3', 'rogue', 4);
m.fsReset(p3, 'f1001', NOW);
eq('零统计玩家不出现', m.fsBody('f1001', [p3]) === null, true);
const p4 = mk('p4', 'other', 5);
m.fsReset(p4, 'f1002', NOW);
m.fsHit(p4, 'f1002', 999, false, NOW);
eq('不同副本地图被过滤', m.fsBody('f1001', [p4]) === null, true);
eq('非副本图 body=null', m.fsBody('m1001', [p]), null);
eq('空玩家 body=null', m.fsBody('f1001', []), null);
eq('null 玩家数组 body=null', m.fsBody('f1001', null), null);
eq('fsBody 只收同图 p1', m.fsBody('f1001', [p, p3, p4]).hurt.length, 1);

/* ---------- 进图复位 ---------- */
m.fsHit(p, 'f1001', 555, false, NOW + 8);
eq('复位前 hurt=655', num(p.fubenStat.hurt), 655);
m.fsReset(p, 'f1001', NOW + 9);
eq('复位后 hurt=0', num(p.fubenStat.hurt), 0);
eq('复位后 die=0', num(p.fubenStat.die), 0);
eq('复位后 fsHas=false', m.fsHas(p, 'f1001'), false);

/* ---------- 切图与清理 ---------- */
eq('切到 f1002 后 hit=true', m.fsHit(p, 'f1002', 7, false, NOW + 10), true);
eq('切图后 mapId=f1002', p.fubenStat.mapId, 'f1002');
eq('切图后 hurt=7', num(p.fubenStat.hurt), 7);
eq('原图 fsHas=false', m.fsHas(p, 'f1001'), false);
eq('fsClear=true', m.fsClear(p), true);
eq('fsClear 后无统计', p.fubenStat, undefined);
eq('fsClear(null)=false', m.fsClear(null), false);
eq('fsHit(null)=false', m.fsHit(null, 'f1001', 1, false, NOW), false);
eq('fsDie(null)=false', m.fsDie(null, 'f1001', NOW), false);

console.log((fail ? 'FAIL ' : 'PASS ') + pass + '/' + (pass + fail) + ' fubenstat-unit');
process.exit(fail ? 1 : 0);
