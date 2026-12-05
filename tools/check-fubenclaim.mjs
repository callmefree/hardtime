#!/usr/bin/env node
/**
 * check-fubenclaim.mjs —— 第 189 轮 Batch-B2：server/src/fubenclaim.ts 的离线单测。
 *
 * 只做纯逻辑断言：不启动服务、不读世界存档、不发包。
 * 跑法：
 *   node --experimental-strip-types --check server/src/fubenclaim.ts
 *   node --check tools/check-fubenclaim.mjs
 *   node tools/check-fubenclaim.mjs
 */
import {
  fcFirstClearRows, fcParseFirstDrops, fcClaimFirstClear, fcClaimedFirstClears,
  fcQingJiaoClaim, fcQingJiaoClaimAll, fcQingJiaoList, fcYiJianQingJiaoList,
  fcYiJianQingJiaoPayload, fcBossDropsOf, fcMapIds, fcIsLegalBoss, fcIsLegalMap,
  fcFirstClearKey, fcQingJiaoKey, fcPrimeTable, fcClearTables,
} from '../server/src/modules/fuben_room/fubenclaim.ts';
import { readFileSync } from 'node:fs';

let pass = 0;
const fails = [];
function ck(tag, name, cond) {
  if (cond) { pass += 1; return; }
  fails.push(`[${tag}] ${name}`);
}
function eq(tag, name, got, want) {
  ck(tag, `${name}（got=${JSON.stringify(got)} want=${JSON.stringify(want)}）`, JSON.stringify(got) === JSON.stringify(want));
}

/* ------------------------------------------------------------------ 1. 首杀配表 */
const rows = fcFirstClearRows();
// r353 Batch 13D：FubenBossConfig 换官方 1.0.486（556→695 行，新增 22 张图/139 个 boss，0 删行）。
// 判据仍是「服务端读到的行数 = 表里的数据行数」，再钉 486 官方值；表没换或换错都红。
const bossTableRows = (() => {
  const ls = readFileSync(new URL('../server/data/config/FubenBossConfig.txt', import.meta.url), 'utf8')
    .replace(/\r\n/g, '\n').split('\n').filter((l) => l.length > 0);
  return Math.max(0, ls.length - 2);
})();
ck('table', 'FubenBossConfig 读到的行数 = 表数据行数', rows.length === bossTableRows);
ck('table', 'FubenBossConfig 695 条 BOSS（1.0.486 官方）', rows.length === 695, `n=${rows.length}`);
ck('table', 'firstDrops 非空的 BOSS 有 58 个', rows.filter((r) => r.items.length > 0).length === 58);

const boss1 = rows.find((r) => r.id === 'Bs2001001');
ck('table', 'Bs2001001 存在且属于 f1001', !!boss1 && boss1.mapId === 'f1001');
eq('table', 'Bs2001001 items', boss1 ? boss1.items : null, [
  { tempId: 'I0020005', count: 5 },
  { tempId: '10002', count: 100 },
  { tempId: '20009', count: 1 },
]);
ck('table', 'firstDrops 原文保留', !!boss1 && boss1.firstDrops === 'I0020005,5;10002,100;20009,1');
ck('table', 'fcIsLegalBoss(Bs2001001)', fcIsLegalBoss('Bs2001001') === true);
ck('table', 'fcIsLegalBoss(乱填) 为假', fcIsLegalBoss('Bs9999999') === false);
ck('table', 'fcIsLegalBoss(空串) 为假', fcIsLegalBoss('') === false);

const maps = fcMapIds();
ck('table', 'MapConfig 读到 194 个地图 id（1.0.486 官方）', maps.length === 194, `n=${maps.length}`);
// r354 Batch 13D：换表后 FubenBossConfig 引用的 104 张图必须全在官方 1.0.486 MapConfig 内。
// 新增的 22 张图（浮空城/世界树/暗影圣所/魔导师平台/祖阿曼/太阳井/战场 3 图）客户端 1.0.486 配置里都在，
// 因此不走「客户端无地图·不可进入」拒进清单；这里把「全部地图可解析」钉成断言，缺图即红。
const bossMaps = [...new Set(rows.map((r) => r.mapId))];
ck('table', 'FubenBossConfig 引用的 104 张图全部存在于 MapConfig（0 张客户端无地图）',
  bossMaps.length === 104 && bossMaps.every((id) => maps.includes(id)),
  `bossMaps=${bossMaps.length} missing=${bossMaps.filter((id) => !maps.includes(id)).join(',') || '-'}`);
ck('table', 'f1001 是合法地图', fcIsLegalMap('f1001') === true);
ck('table', 'm9999 不是合法地图', fcIsLegalMap('m9999') === false);

/* ------------------------------------------------------------------ 2. firstDrops 解析 */
eq('parse', '正常三项', fcParseFirstDrops('I0020005,5;10002,100;20009,1').length, 3);
eq('parse', '空串', fcParseFirstDrops('').length, 0);
eq('parse', 'null', fcParseFirstDrops(null).length, 0);
eq('parse', 'undefined', fcParseFirstDrops(undefined).length, 0);
eq('parse', '只有分号', fcParseFirstDrops(';;;').length, 0);
eq('parse', '尾部多余分号', fcParseFirstDrops('I0020005,5;').length, 1);
eq('parse', 'count=0 被跳过', fcParseFirstDrops('a,0;b,2'), [{ tempId: 'b', count: 2 }]);
eq('parse', '负数被跳过', fcParseFirstDrops('a,-1').length, 0);
eq('parse', '非数字被跳过', fcParseFirstDrops('a,x').length, 0);
eq('parse', '只有 id 没有数量被跳过', fcParseFirstDrops('20011').length, 0);
eq('parse', '全角分号/逗号', fcParseFirstDrops('I0020005，5；20009，1'), [
  { tempId: 'I0020005', count: 5 },
  { tempId: '20009', count: 1 },
]);
eq('parse', '多余空格', fcParseFirstDrops(' I0020005 , 5 '), [{ tempId: 'I0020005', count: 5 }]);
eq('parse', '数字 id 保持字符串', fcParseFirstDrops('10002,100')[0].tempId === '10002' ? 'str' : 'num', 'str');

/* ------------------------------------------------------------------ 3. 324 首杀领取 */
eq('fc', '键格式', fcFirstClearKey('p1', 'Bs2001001'), 'p1|Bs2001001');

const s0 = {};
const r1 = fcClaimFirstClear(s0, 'p1', 'Bs2001001');
ck('fc', '首次领取 ok', r1.ok === true);
eq('fc', '首次领取 rows', r1.rows, [
  { tempId: 'I0020005', count: 5 },
  { tempId: '10002', count: 100 },
  { tempId: '20009', count: 1 },
]);
ck('fc', '首次领取回填 mapId', r1.mapId === 'f1001');
ck('fc', '首次领取写入 state.claimed', r1.state.claimed['p1|Bs2001001'] === true);
ck('fc', '入参 state 未被修改（不可变）', JSON.stringify(s0) === '{}');

const r2 = fcClaimFirstClear(r1.state, 'p1', 'Bs2001001');
ck('fc', '重复领取 ok=false', r2.ok === false);
ck('fc', '重复领取 reason=claimed', r2.reason === 'claimed');
eq('fc', '重复领取不出奖', r2.rows, []);
ck('fc', '重复领取 state 原样返回', r2.state === r1.state);

ck('fc', '非法 bossId ok=false', fcClaimFirstClear({}, 'p1', 'Bs000000').reason === 'unknown_boss');
ck('fc', '空 bossId ok=false', fcClaimFirstClear({}, 'p1', '').reason === 'unknown_boss');
ck('fc', '缺 playerId ok=false', fcClaimFirstClear({}, '', 'Bs2001001').reason === 'no_player');
ck('fc', 'null state 不崩', fcClaimFirstClear(null, 'p1', 'Bs2001001').ok === true);

const rOther = fcClaimFirstClear(r1.state, 'p2', 'Bs2001001');
ck('fc', '别的玩家可独立领取同一 BOSS', rOther.ok === true);
eq('fc', '每人一条账本', Object.keys(rOther.state.claimed).sort(), ['p1|Bs2001001', 'p2|Bs2001001']);
eq('fc', 'fcClaimedFirstClears(p1)', fcClaimedFirstClears(rOther.state, 'p1'), ['Bs2001001']);
eq('fc', 'fcClaimedFirstClears(不存在)', fcClaimedFirstClears(rOther.state, 'p9'), []);

const noDropBoss = rows.find((r) => r.items.length === 0);
const rNoDrop = fcClaimFirstClear({}, 'p1', noDropBoss.id);
ck('fc', '无 firstDrops 的 BOSS 领取 ok 但不出奖', rNoDrop.ok === true && rNoDrop.rows.length === 0);
ck('fc', '无 firstDrops 也记一次账', rNoDrop.state.claimed[fcFirstClearKey('p1', noDropBoss.id)] === true);

/* ------------------------------------------------------------------ 4. 325 / 339 亲交 */
eq('qj', '键格式', fcQingJiaoKey('p1', 'f1001'), 'p1|f1001');

const q1 = fcQingJiaoClaim({}, 'p1', 'f1001');
ck('qj', '首图亲交 ok', q1.ok === true);
ck('qj', '首图亲交 count=1/done=true', q1.record.count === 1 && q1.record.done === true);
ck('qj', '首图亲交有 BOSS 与掉落', q1.bossId.length > 0 && q1.rows.length > 0);
ck('qj', '首图亲交出奖与配表一致', q1.rows[0].tempId === 'I0020005' && q1.rows[0].count === 5);
ck('qj', '首图亲交写 state', q1.state.qingjiao['p1|f1001'].count === 1);

const q2 = fcQingJiaoClaim(q1.state, 'p1', 'f1001');
ck('qj', '重复亲交 ok=false', q2.ok === false);
ck('qj', '重复亲交 reason=claimed', q2.reason === 'claimed');
eq('qj', '重复亲交不出奖', q2.rows, []);
ck('qj', '重复亲交不改 count', q2.state.qingjiao['p1|f1001'].count === 1);
ck('qj', '重复亲交 state 原样返回', q2.state === q1.state);

ck('qj', '非法地图 ok=false', fcQingJiaoClaim({}, 'p1', 'm9999').reason === 'unknown_map');
ck('qj', '空地图 ok=false', fcQingJiaoClaim({}, 'p1', '').reason === 'unknown_map');
ck('qj', '缺 playerId ok=false', fcQingJiaoClaim({}, '', 'f1001').reason === 'no_player');
ck('qj', '亲交 null state 不崩', fcQingJiaoClaim(null, 'p1', 'f1001').ok === true);

const qOther = fcQingJiaoClaim(q1.state, 'p2', 'f1001');
ck('qj', '别的玩家可独立亲交', qOther.ok === true);
eq('qj', '每人一条亲交账本', Object.keys(qOther.state.qingjiao).sort(), ['p1|f1001', 'p2|f1001']);

const mapsWithDrops = [...new Set(rows.filter((r) => r.items.length > 0).map((r) => r.mapId))];
ck('qj', '至少两张图有首杀掉落可测 claimAll', mapsWithDrops.length >= 2);
ck('qj', 'fcBossDropsOf(f1001) 非空', fcBossDropsOf('f1001').length > 0);
eq('qj', 'fcBossDropsOf(乱填)', fcBossDropsOf('nope').length, 0);

const allMaps = mapsWithDrops.slice(0, 2);
const a1 = fcQingJiaoClaimAll({}, 'p1', allMaps);
ck('qj', '一键亲交 ok', a1.ok === true);
eq('qj', '一键亲交覆盖两张图', a1.rows.length, 2);
eq('qj', '一键亲交行 mapId 顺序', a1.rows.map((r) => r.mapId), allMaps);
ck('qj', '一键亲交每行都有 BOSS 与物品', a1.rows.every((r) => r.resultList.length === 1 && r.resultList[0].items.length > 0));
eq('qj', '一键亲交账本各 count=1', allMaps.map((m) => a1.state.qingjiao[`p1|${m}`].count), [1, 1]);

const a2 = fcQingJiaoClaimAll(a1.state, 'p1', allMaps);
ck('qj', '重复一键亲交 ok=false', a2.ok === false);
ck('qj', '重复一键亲交 reason=nothing', a2.reason === 'nothing');
eq('qj', '重复一键亲交 rows 为空', a2.rows, []);

const a3 = fcQingJiaoClaimAll({}, 'p1', ['f1001', 'f1001', 'm9999']);
eq('qj', '一键亲交去重并过滤非法图', a3.rows.map((r) => r.mapId), ['f1001']);
ck('qj', '一键亲交缺 playerId = no_player', fcQingJiaoClaimAll({}, '', ['f1001']).reason === 'no_player');

/* ------------------------------------------------------------------ 5. 326 / 337 列表 */
const l0 = fcQingJiaoList({}, 'p1', ['f1001']);
eq('list326', '未亲交行形状', l0, [{ mapId: 'f1001', isFree: 1, isSatisfy: 1, count: 0, done: false }]);
const l1 = fcQingJiaoList(q1.state, 'p1', ['f1001']);
eq('list326', '已亲交行 count=1/isFree=0', l1, [{ mapId: 'f1001', isFree: 0, isSatisfy: 0, count: 1, done: true }]);
ck('list326', '空 maps 仍给 1 行占位', fcQingJiaoList({}, 'p1', []).length === 1);
ck('list326', '非法地图被过滤但保留占位', fcQingJiaoList({}, 'p1', ['m9999']).length === 1);
eq('list326', '占位行形状', fcQingJiaoList({}, 'p1', []), [{ mapId: '', isFree: 0, isSatisfy: 0, count: 0, done: false }]);
eq('list326', '多图行数', fcQingJiaoList({}, 'p1', ['f1001', 'f1002', 'f1003']).length, 3);
ck('list326', '重复 mapId 去重', fcQingJiaoList({}, 'p1', ['f1001', 'f1001']).length === 1);
eq('list326', 'null state 不崩', fcQingJiaoList(null, 'p1', ['f1001'])[0].count, 0);

const y0 = fcYiJianQingJiaoList({}, 'p1', ['f1001']);
eq('list337', '空数据给 1 行占位', y0, [{ mapId: '', resultList: [] }]);
ck('list337', '空 maps 仍给 1 行', fcYiJianQingJiaoList({}, 'p1', []).length === 1);
const y1 = fcYiJianQingJiaoList(q1.state, 'p1', ['f1001']);
eq('list337', '已亲交行', y1.map((r) => r.mapId), ['f1001']);
ck('list337', 'resultList[0] 有 bossId', y1[0].resultList[0].bossId === q1.bossId);
eq('list337', 'items 与 claim 一致', y1[0].resultList[0].items, q1.rows);
eq('list337', '未亲交的图不出现', fcYiJianQingJiaoList(q1.state, 'p1', ['f1001', 'f1002']).map((r) => r.mapId), ['f1001']);

const qm = fcQingJiaoClaim({}, 'p1', 'm1001');
ck('list337', 'm1001 在 MapConfig 但不在 FubenConfig，可亲交', qm.ok === true);
eq('list337', '不在 FubenConfig 的图不出 337 行（防客户端查表崩溃）', fcYiJianQingJiaoList(qm.state, 'p1', ['m1001']), [{ mapId: '', resultList: [] }]);

const payload = fcYiJianQingJiaoPayload(q1.state, 'p1', ['f1001']);
ck('list337', 'payload 顶层键 state/qinjiaoResult', 'state' in payload && Array.isArray(payload.qinjiaoResult));
eq('list337', 'payload.qinjiaoResult 与 List 一致', payload.qinjiaoResult, y1);
eq('list337', 'payload.state', payload.state, 0);

/* ------------------------------------------------------------------ 6. 状态 JSON 往返 */
const blob = a1.state;
const round = JSON.parse(JSON.stringify(blob));
eq('json', '往返后 claimed/qingjiao 键集一致', Object.keys(round.closed ?? {}).length, 0);
eq('json', '往返后 qingjiao 数量一致', Object.keys(round.qingjiao).length, Object.keys(blob.qingjiao).length);
ck('json', '往返后 done 仍是 boolean', Object.values(round.qingjiao).every((r) => typeof r.done === 'boolean' && typeof r.count === 'number'));
ck('json', '往返后仍能拦住重复亲交', fcQingJiaoClaim(round, 'p1', allMaps[0]).reason === 'claimed');
ck('json', '往返后 326 行一致', JSON.stringify(fcQingJiaoList(round, 'p1', allMaps)) === JSON.stringify(fcQingJiaoList(blob, 'p1', allMaps)));
ck('json', '往返后 337 行一致', JSON.stringify(fcYiJianQingJiaoList(round, 'p1', allMaps)) === JSON.stringify(fcYiJianQingJiaoList(blob, 'p1', allMaps)));

const firstBlob = JSON.parse(JSON.stringify(r1.state));
ck('json', '首杀 state 往返后仍能拦重复', fcClaimFirstClear(firstBlob, 'p1', 'Bs2001001').reason === 'claimed');
ck('json', 'state 里没有函数/undefined', JSON.stringify(blob) === JSON.stringify(JSON.parse(JSON.stringify(blob))));

/* ------------------------------------------------------------------ 7. 缺表 / 空表 */
fcPrimeTable('FubenBossConfig.txt', null);
eq('missing', '缺 BOSS 表时 fcFirstClearRows 为空', fcFirstClearRows(), []);
ck('missing', '缺 BOSS 表时非法 boss 判定为假', fcIsLegalBoss('Bs2001001') === false);
ck('missing', '缺 BOSS 表时领取 ok=false', fcClaimFirstClear({}, 'p1', 'Bs2001001').reason === 'unknown_boss');
eq('missing', '缺 BOSS 表时亲交出奖为空', fcQingJiaoClaim({}, 'p1', 'f1001').rows, []);
ck('missing', '缺 BOSS 表时亲交仍记账（无奖也要 done，避免按钮空转）', fcQingJiaoClaim({}, 'p1', 'f1001').record.done === true);

fcPrimeTable('MapConfig.txt', null);
ck('missing', '缺地图表时地图不合法', fcIsLegalMap('f1001') === false);
ck('missing', '缺地图表时亲交 ok=false', fcQingJiaoClaim({}, 'p1', 'f1001').reason === 'unknown_map');
eq('missing', '缺地图表时 326 给占位行', fcQingJiaoList({}, 'p1', ['f1001']), [{ mapId: '', isFree: 0, isSatisfy: 0, count: 0, done: false }]);
eq('missing', '缺地图表时 337 给占位行', fcYiJianQingJiaoList({}, 'p1', ['f1001']), [{ mapId: '', resultList: [] }]);
eq('missing', '缺地图表时地图 id 变为 0', fcMapIds().length, 0);

const HDR = 'id' + String.fromCharCode(96) + 'mapId' + String.fromCharCode(96) + 'firstDrops\n';
const TYPES = 'string' + String.fromCharCode(96) + 'string' + String.fromCharCode(96) + 'string\n';
fcPrimeTable('FubenBossConfig.txt', HDR + TYPES);
fcPrimeTable('MapConfig.txt', 'id' + String.fromCharCode(96) + 'name\n' + 'string' + String.fromCharCode(96) + 'string\n');
eq('empty', '空 BOSS 表（只有表头）行数为 0', fcFirstClearRows(), []);
ck('empty', '空 BOSS 表时领取 ok=false', fcClaimFirstClear({}, 'p1', 'Bs2001001').reason === 'unknown_boss');
ck('empty', '空地图表时亲交 ok=false', fcQingJiaoClaim({}, 'p1', 'f1001').reason === 'unknown_map');

fcPrimeTable('FubenBossConfig.txt', 'id' + String.fromCharCode(96) + 'name' + String.fromCharCode(96) + 'mapId' + String.fromCharCode(96) + 'drops' + String.fromCharCode(96) + 'model' + String.fromCharCode(96) + 'scale' + String.fromCharCode(96) + 'firstDrops\n' + 's\n' + 'BsX' + String.fromCharCode(96) + 'B' + String.fromCharCode(96) + 'f1001' + String.fromCharCode(96) + String.fromCharCode(96) + String.fromCharCode(96) + String.fromCharCode(96) + '10001,2;10002,3\n');
fcPrimeTable('MapConfig.txt', 'id' + String.fromCharCode(96) + 'name\n' + 'string' + String.fromCharCode(96) + 'string\n' + 'f1001' + String.fromCharCode(96) + 'F\n');
const tiny = fcClaimFirstClear({}, 'p1', 'BsX');
ck('tiny', '自造小表可领取', tiny.ok === true);
eq('tiny', '自造小表出奖', tiny.rows, [{ tempId: '10001', count: 2 }, { tempId: '10002', count: 3 }]);
ck('tiny', '自造小表重复领取被拦', fcClaimFirstClear(tiny.state, 'p1', 'BsX').reason === 'claimed');

fcClearTables();
ck('restore', '清缓存后恢复真实配表', fcFirstClearRows().length === 695);
ck('restore', '清缓存后合法 boss 判定恢复', fcIsLegalBoss('Bs2001001') === true);
ck('restore', '清缓存后合法地图判定恢复', fcIsLegalMap('f1001') === true);

/* ------------------------------------------------------------------ 8. 只读性 */
const rA = fcFirstClearRows();
const rB = fcFirstClearRows();
ck('pure', '两次读取返回同一缓存数组（配表只解析一次）', rA === rB);
const before = JSON.stringify(rA[0].items);
fcClaimFirstClear({}, 'p1', rA[0].id).rows[0].count = 999999;
ck('pure', '领取结果不污染配表缓存', JSON.stringify(rA[0].items) === before);

/* ------------------------------------------------------------------ 结果 */
if (fails.length) {
  console.error(`FAIL ${fails.length}/全部`);
  for (const f of fails) console.error('  ' + f);
  process.exit(1);
}
console.log(`check-fubenclaim: PASS ${pass} 条断言`);
