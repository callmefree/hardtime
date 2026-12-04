#!/usr/bin/env node
// tools/check-tuoguanstate.mjs —— r315 S1：server/src/tuoguanstate.ts 的纯逻辑断言。
//
// 用法：node tools/check-tuoguanstate.mjs
// 纯离线：不起服务、不连 ws、不写盘（模块本身零 IO，只有 ConstantData 的只读加载）。
//
// 覆盖：上限口径 / 脏档归一化 / 0→1→2 转移 / 离线到期 / 击杀记账与两条上限 /
//       404 载荷（items/logs/logtj/leftTime/mapId）/ logtj per-minute 口径 / 新 run 清零。
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const G = await import(path.join(HERE, '..', 'server', 'src', 'modules', 'tuoguan', 'tuoguanstate.ts'));

const checks = [];
const ck = (name, cond, extra = '') => checks.push([name, !!cond, extra]);

const T0 = 1795431844407; // 官服 1902 的真实 startMs
const CAP = 7200000;

/* ---------- 0) 上限口径 ---------- */
delete process.env.GUAJI_CAP_MS;
ck('默认上限 = robotBossFreeTime(2h) * 3600000', G.gjCapDefaultMs() === CAP, String(G.gjCapDefaultMs()));
process.env.GUAJI_CAP_MS = '4000';
ck('GUAJI_CAP_MS 覆盖生效（秒级）', G.gjCapDefaultMs() === 4000, String(G.gjCapDefaultMs()));
process.env.GUAJI_CAP_MS = 'abc';
ck('GUAJI_CAP_MS 非法值回落配置', G.gjCapDefaultMs() === CAP);
process.env.GUAJI_CAP_MS = '10';
ck('GUAJI_CAP_MS 过小被夹到 ≥1s', G.gjCapDefaultMs() === 1000, String(G.gjCapDefaultMs()));
delete process.env.GUAJI_CAP_MS;

/* ---------- 1) 老档 / 脏档归一化 ---------- */
ck('无 tuoguan 字段 ⇒ state 0', G.gjState({}, T0) === 0);
ck('无 run ⇒ state 0', G.gjState({ tuoguan: { kills: { Mo1: 3 } } }, T0) === 0);
ck('老档 kills/addMs 不受影响（gjRunOf 不写坏旧字段）', (() => {
  const p = { tuoguan: { kills: { Mo1: 3 }, addMs: 5000 } };
  G.gjRunOf(p, T0); G.gjState(p, T0);
  return p.tuoguan.kills.Mo1 === 3 && p.tuoguan.addMs === 5000 && p.tuoguan.run === undefined;
})());
ck('state=9 脏值 ⇒ 0', G.gjState({ tuoguan: { run: { state: 9, startMs: T0 } } }, T0) === 0);
ck('state=1 但 startMs 缺失 ⇒ 0（不锁死托管中）', G.gjState({ tuoguan: { run: { state: 1 } } }, T0) === 0);
ck('state=1 但 startMs 在未来 2 分钟 ⇒ 0（时钟脏档）', G.gjState({ tuoguan: { run: { state: 1, startMs: T0 + 120000 } } }, T0) === 0);
ck('state=2 保留（不因缺 mapId 被清）', G.gjState({ tuoguan: { run: { state: 2, startMs: T0, endMs: T0 + 1000 } } }, T0 + 2000) === 2);
ck('logs 过滤非法 type/空文本，保留最后 100 条', (() => {
  const logs = [];
  for (let i = 0; i < 120; i++) logs.push({ type: 15, log: 'l' + i });
  logs.push({ type: 0, log: 'bad' }, { type: 26, log: 'bad' }, { type: 15, log: '' }, { type: 15, log: 42 });
  const r = G.gjRunOf({ tuoguan: { run: { state: 1, startMs: T0, logs } } }, T0 + 1000);
  return r.logs.length === 100 && r.logs[99].log === 'l119';
})());
ck('loot 丢空 id / count<=0，最多 60 键', (() => {
  const loot = {};
  for (let i = 0; i < 70; i++) loot['F' + String(i).padStart(8, '0')] = 1;
  loot[''] = 9; loot.I0000001 = 0; loot.I0000002 = -3;
  const r = G.gjRunOf({ tuoguan: { run: { state: 1, startMs: T0, loot } } }, T0 + 1000);
  return Object.keys(r.loot).length === 60 && !('' in r.loot) && !('I0000001' in r.loot);
})());

/* ---------- 2) 0 → 1 开托管 ---------- */
const p = {};
const r1 = G.gjStart(p, { now: T0, mapId: 'm1003', x: 149, y: 10 });
ck('gjStart ⇒ state=1', r1.state === 1 && G.gjState(p, T0 + 1) === 1);
ck('gjStart 写入 startMs/mapId/beforeMap', r1.startMs === T0 && r1.mapId === 'm1003'
  && r1.beforeMap.mapId === 'm1003' && r1.beforeMap.x === 149 && r1.beforeMap.y === 10);
ck('gjStart 清空 stats/loot/logs', r1.stats.money === 0 && r1.stats.exp === 0 && r1.stats.monsterNum === 0
  && Object.keys(r1.loot).length === 0 && r1.logs.length === 0);
ck('gjStart 落 capMs 默认 2h', r1.capMs === CAP);
ck('gjStart 不碰旧字段 claimed/kills', (() => {
  const q = { tuoguan: { claimed: { '1': 3 }, kills: { Mo1: 2 } } };
  G.gjStart(q, { now: T0, mapId: 'm1001' });
  return q.tuoguan.claimed['1'] === 3 && q.tuoguan.kills.Mo1 === 2;
})());

/* ---------- 3) 运行中记账 ---------- */
ck('gjNoteKill 累计 stats 并聚合 loot',
  (() => {
    G.gjNoteKill(p, { now: T0 + 1000, type: 15, log: '19:04:04@Mb1003025@10010,7', money: 1, exp: 7, items: [{ tempId: 'F02000009', count: 1 }, { tempId: 'I0020004', count: 2 }] });
    G.gjNoteKill(p, { now: T0 + 2000, type: 15, log: '19:04:05@Mb1003025@10010,7', money: 1, exp: 7, items: [{ tempId: 'F02000009', count: 1 }] });
    const r = G.gjRunOf(p, T0 + 3000);
    return r.stats.money === 2 && r.stats.exp === 14 && r.stats.monsterNum === 2
      && r.loot.F02000009 === 2 && r.loot.I0020004 === 2 && r.logs.length === 2;
  })());
ck('logtj 是 per-minute（2 杀 / 2s：money 2 ⇒ 60、exp 14 ⇒ 420）', (() => {
  const r = G.gjRunOf(p, T0 + 2000);
  const b = G.gjStatsBody(r, T0 + 2000);
  return b.money === 2 && b.moneyRate === 60 && b.exp === 14 && b.expRate === 420
    && b.expString === '14' && b.expRateString === '420';
})(), JSON.stringify(G.gjStatsBody(G.gjRunOf(p, T0 + 2000), T0 + 2000)));
ck('logtj 官服 2h 结算点复算 = 314（37723exp/120.1min）', (() => {
  const q = { tuoguan: { run: { state: 2, startMs: T0, endMs: T0 + 7207000, stats: { money: 5440, exp: 37723, monsterNum: 5389, bossNum: 0 } } } };
  const b = G.gjStatsBody(G.gjRunOf(q, T0 + 7207000), T0 + 7207000);
  return b.expRate === 314 && b.moneyRate === 45;
})(), '');
ck('gjNoteKill 到 100 条后环形丢弃最旧', (() => {
  for (let i = 0; i < 120; i++) G.gjNoteKill(p, { now: T0 + 10000 + i, type: 15, log: 'k' + i, money: 0, exp: 1, items: [] });
  const r = G.gjRunOf(p, T0 + 20000);
  return r.logs.length === 100 && r.logs[99].log === 'k119';
})());
ck('gjNoteKill loot 满 60 键后新键丢弃、老键继续累加', (() => {
  const q = {};
  G.gjStart(q, { now: T0, mapId: 'm1001' });
  for (let i = 0; i < 60; i++) G.gjNoteKill(q, { now: T0 + 1 + i, type: 15, log: 'x', money: 0, exp: 0, items: [{ tempId: 'I' + String(i).padStart(7, '0'), count: 1 }] });
  const first = G.gjNoteKill(q, { now: T0 + 100, type: 15, log: 'x', money: 0, exp: 0, items: [{ tempId: 'I0000000', count: 2 }] });
  const over = G.gjNoteKill(q, { now: T0 + 101, type: 15, log: 'x', money: 0, exp: 0, items: [{ tempId: 'ZZZ', count: 1 }] });
  const r = G.gjRunOf(q, T0 + 200);
  return Object.keys(r.loot).length === 60 && r.loot.I0000000 === 3 && !('ZZZ' in r.loot) && over.droppedLoot === 1 && first.droppedLoot === 0;
})());
ck('gjNoteKill 在 state=2 一律拒绝记账', (() => {
  const q = {};
  G.gjStart(q, { now: T0, mapId: 'm1001' });
  G.gjSettle(q, { now: T0 + 1000 });
  return G.gjNoteKill(q, { now: T0 + 2000, type: 15, log: 'x', money: 9, exp: 9, items: [] }) === null;
})());
ck('gjNoteKill 在 state=0 返回 null', G.gjNoteKill({}, { now: T0, type: 15, log: 'x', money: 1, exp: 1 }) === null);

/* ---------- 4) 1 → 2 结算 ---------- */
const q2 = {};
G.gjStart(q2, { now: T0, mapId: 'm1003', x: 5, y: 6 });
G.gjNoteKill(q2, { now: T0 + 1000, type: 15, log: 'a@b', money: 3, exp: 30, items: [{ tempId: 'F02000009', count: 1 }] });
const s2 = G.gjSettle(q2, { now: T0 + 60000 });
ck('gjSettle ⇒ state=2，endMs=now', s2.state === 2 && s2.endMs === T0 + 60000);
ck('gjSettle 清空 mapId（官服 status=2 省略）', s2.mapId === '');
ck('gjSettle 保留 beforeMap/stats/loot/logs', s2.beforeMap.mapId === 'm1003' && s2.stats.exp === 30 && s2.loot.F02000009 === 1 && s2.logs.length === 1);
ck('gjSettle 幂等（重复结算不改 endMs）', (() => {
  const again = G.gjSettle(q2, { now: T0 + 999999 });
  return again.state === 2 && again.endMs === T0 + 60000;
})());
ck('gjSettle 对 state=0 无副作用', G.gjSettle({}, { now: T0 }).state === 0);
ck('gjSettle 超上限时 endMs 夹到 startMs+capMs', (() => {
  const q = {};
  G.gjStart(q, { now: T0, mapId: 'm1001' });
  return G.gjSettle(q, { now: T0 + CAP + 500000 }).endMs === T0 + CAP;
})());

/* ---------- 5) 离线到期 ---------- */
ck('离线到期（已超 cap）⇒ settled，endMs=startMs+capMs', (() => {
  const q = {};
  G.gjStart(q, { now: T0, mapId: 'm1001' });
  const r = G.gjSettleExpired(q, { now: T0 + CAP + 86400000 });
  return r.settled === true && r.run.state === 2 && r.run.endMs === T0 + CAP;
})());
ck('离线未到期 ⇒ 不结算', (() => {
  const q = {};
  G.gjStart(q, { now: T0, mapId: 'm1001' });
  const r = G.gjSettleExpired(q, { now: T0 + 1000 });
  return r.settled === false && r.run.state === 1 && G.gjState(q, T0 + 1000) === 1;
})());
ck('离线到期结算后 leftTime 不为负', (() => {
  const q = {};
  G.gjStart(q, { now: T0, mapId: 'm1001' });
  G.gjSettleExpired(q, { now: T0 + CAP + 5000 });
  const f = G.gjInfoFields(G.gjRunOf(q, T0 + CAP + 5000), { now: T0 + CAP + 5000 });
  return f.leftTime === '' && f.status === 2;
})());

/* ---------- 6) 404 载荷 ---------- */
ck('state=0 时 gjInfoFields 返回 null（调用方保留 r314 老载荷）', G.gjInfoFields(G.gjRunOf({}, T0), { now: T0 }) === null);
ck('state=1：status/leftTime/mapId 全给真值', (() => {
  const q = {};
  G.gjStart(q, { now: T0, mapId: 'm1003', x: 149, y: 10 });
  const f = G.gjInfoFields(G.gjRunOf(q, T0 + 1000), { now: T0 + 1000 });
  return f.status === 1 && f.leftTime === String(CAP - 1000) && f.mapId === 'm1003'
    && f.startTime === String(T0) && f.beforeMap.x === 149;
})());
ck('state=1：items 来自 loot 聚合、logs ≤100', (() => {
  const q = {};
  G.gjStart(q, { now: T0, mapId: 'm1001' });
  G.gjNoteKill(q, { now: T0 + 5, type: 15, log: 'x@y', money: 1, exp: 7, items: [{ tempId: 'F02000009', count: 2 }] });
  const f = G.gjInfoFields(G.gjRunOf(q, T0 + 10), { now: T0 + 10 });
  return f.items.length === 1 && f.items[0].tempId === 'F02000009' && f.items[0].count === 2 && f.logs.length === 1;
})());
ck('state=2：mapId 与 leftTime 都为空串、beforeMap 保留', (() => {
  const q = {};
  G.gjStart(q, { now: T0, mapId: 'm1003', x: 1, y: 2 });
  G.gjSettle(q, { now: T0 + 1000 });
  const f = G.gjInfoFields(G.gjRunOf(q, T0 + 2000), { now: T0 + 2000 });
  return f.status === 2 && f.mapId === '' && f.leftTime === '' && f.beforeMap.mapId === 'm1003';
})());
ck('state=2 要清 guajiSet.mapId（gjBlankSetMapId）', (() => {
  const q = {};
  G.gjStart(q, { now: T0, mapId: 'm1001' });
  const r1b = G.gjRunOf(q, T0 + 1);
  G.gjSettle(q, { now: T0 + 1000 });
  return G.gjBlankSetMapId(r1b) === false && G.gjBlankSetMapId(G.gjRunOf(q, T0 + 2000)) === true;
})());

/* ---------- 7) 2 → 402{it:0} 开新 run：全量清零 ---------- */
ck('结算后开新 run：items/logs/logtj 全清零、不并入上轮 loot', (() => {
  const q = {};
  G.gjStart(q, { now: T0, mapId: 'm1003', x: 7, y: 8 });
  G.gjNoteKill(q, { now: T0 + 1000, type: 15, log: 'a@b', money: 100, exp: 500, items: [{ tempId: 'F02000009', count: 9 }] });
  G.gjSettle(q, { now: T0 + 2000 });
  const before = G.gjInfoFields(G.gjRunOf(q, T0 + 3000), { now: T0 + 3000 });
  const nr = G.gjStart(q, { now: T0 + 10000, mapId: 'm1003', x: 7, y: 8 });
  const after = G.gjInfoFields(G.gjRunOf(q, T0 + 10001), { now: T0 + 10001 });
  return before.items.length === 1 && after.status === 1 && after.items.length === 0
    && after.logs.length === 0 && after.logtj.money === 0 && after.logtj.exp === 0
    && after.logtj.moneyRate === 0 && nr.state === 1 && nr.startMs === T0 + 10000;
})());

/* ---------- 8) 并存字段不受污染 ---------- */
ck('gjSettle/gjStart 全程不碰 tuoGuanSet（背包设置由 403 独占）', (() => {
  const q = { tuoGuanSet: { autoTransfer: 1, autoBuyDrug: 1, monsterId: ['Mo1'], mapId: 'f1001', gjPoint: { it1: 3, it2: 4 }, jumpBossId: [] } };
  G.gjStart(q, { now: T0, mapId: 'm1003' });
  G.gjSettle(q, { now: T0 + 1000 });
  return q.tuoGuanSet.mapId === 'f1001' && q.tuoGuanSet.gjPoint.it1 === 3;
})());

const pass = checks.filter(([, v]) => v).length;
for (const [n, v, extra] of checks) console.log((v ? '  ok  ' : 'FAIL  ') + n + (v || !extra ? '' : ' :: ' + extra));
console.log('tuoguanstate ' + pass + '/' + checks.length);
console.log(pass === checks.length ? 'PASS tuoguanstate-unit' : 'FAIL tuoguanstate-unit');
process.exit(pass === checks.length ? 0 : 1);
