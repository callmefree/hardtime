// tools/check-signin-daily.mjs —— 第 20O 轮静态门禁：签到/每日领取入口必须「既记账、又有天数或日期闸门」。
//
// 为什么要有这条门禁：第 20O 轮的两个线上缺陷都是同一个形状——领取路径只判「已领过」而不判「今天能不能领」：
//   ① 命运序章 1522：signinDay 每领一次 +1、没有日期闸门 ⇒ 同一天连点 7 次把 7 天全领完（无限领）；
//   ② 英雄纪元 1542：只 echo payload、不记账不发奖 ⇒ 永远领不到。
// 判据（缺一条即红）：
//   record[] 必现 —— 写入已领台账的字段名（证明「领过记账」存在）；
//   gate[]   必现 —— 天数门槛（配置 day 与进度比大小）或日期闸门（同一天只能一次）。
// 另外：server/src 里任何新出现的 *Sign*Claim / *Signin*Claim 导出函数都必须登记进来（防止绕开门禁）。
import { readFileSync } from 'node:fs';

const ROOT = new URL('../', import.meta.url).pathname;
const read = (f) => readFileSync(ROOT + f, 'utf8');

/** 取某个 export function 的函数体（到下一个顶层 export / 段落分隔注视为止）。 */
function fnBody(file, name) {
  const src = read(file);
  const start = src.indexOf('export function ' + name + '(');
  if (start < 0) return null;
  const rest = src.slice(start + 1);
  const end = rest.search(/\nexport (function|interface|const|type|class) |\n\/\/ -{5,} /);
  return rest.slice(0, end < 0 ? rest.length : end);
}

/** 取某个 handler 的分支体（handlers 表里 `  452: (d, ctx, uuid) => {` 到下一个 `  453: (`）。 */
function handlerBody(file, id) {
  const src = read(file);
  const needle = '\n  ' + id + ': ';
  const start = src.indexOf(needle);
  if (start < 0) return null;
  const rest = src.slice(start + 1);
  const end = rest.slice(1).search(/\n  \d+: \(/);
  return rest.slice(0, end < 0 ? rest.length : end + 1);
}

const ENTRIES = [
  { name: 'Fate 1522 命运序章签到', file: 'server/src/modules/shared/activity/fate.ts', kind: 'fn', key: 'fateSigninClaim',
    record: ['signinClaimed'], gate: ['signinLastDay', 'fateSigninDayOf'] },
  { name: 'HJY 1542 英雄纪元签到', file: 'server/src/modules/misc/herojiyuan.ts', kind: 'fn', key: 'hjySigninClaim',
    record: ['signed'], gate: ['signLastDay', 'hjySigninDayOf'] },
  { name: 'TBC 1482 团本签到（每日档 + 累计档）', file: 'server/src/modules/tbc/tbc.ts', kind: 'fn', key: 'tbcSignClaim',
    record: ['st.sign', 'st.signAward'], gate: ['> days'] },
  { name: '1942 七日签到', file: 'server/src/modules/activity/qiriqiandao.ts', kind: 'fn', key: 'qdClaim',
    record: ['claimed'], gate: ['qdDaysOf', 'day > days'] },
  { name: 'QD 452 福利签到每日档', file: 'server/src/modules/activity/index.ts', kind: 'handler', key: 452,
    record: ['qdClaimed'], gate: ['row.day > days'] },
  { name: 'QD 453 福利签到累计档', file: 'server/src/modules/activity/index.ts', kind: 'handler', key: 453,
    record: ['qdTotalClaimed'], gate: ['row.day > days'] },
  { name: 'QD 455 福利一键签到', file: 'server/src/modules/activity/index.ts', kind: 'handler', key: 455,
    record: ['qdClaimed'], gate: ['r.day > days'] },
  { name: 'Spring 732 春节签到', file: 'server/src/modules/activity/index.ts', kind: 'handler', key: 732,
    record: ['signClaimed'], gate: ['row.day > days'] },
];

const fails = [];
for (const e of ENTRIES) {
  const body = e.kind === 'fn' ? fnBody(e.file, e.key) : handlerBody(e.file, e.key);
  if (!body) { fails.push(`${e.name}: 在 ${e.file} 里找不到入口（函数/分支被改名或删除）`); continue; }
  const missRecord = e.record.filter((m) => !body.includes(m));
  const missGate = e.gate.filter((m) => !body.includes(m));
  if (missRecord.length) fails.push(`${e.name}: 缺已领记账标记 ${missRecord.join('/')}（${e.file}）`);
  if (missGate.length) fails.push(`${e.name}: 缺天数/日期闸门标记 ${missGate.join('/')}（${e.file}）`);
}

// 反向检查：新加的 *Sign*Claim 导出函数必须登记（否则门禁形同虚设）。
const SCAN = [
  'server/src/modules/shared/activity/fate.ts',
  'server/src/modules/misc/herojiyuan.ts',
  'server/src/modules/tbc/tbc.ts',
  'server/src/modules/activity/signin.ts',
  'server/src/modules/activity/qiriqiandao.ts',
  'server/src/modules/shared/activity/zhanqian.ts',
];
const registered = new Set(ENTRIES.filter((e) => e.kind === 'fn').map((e) => e.key));
for (const f of SCAN) {
  const src = read(f);
  for (const m of src.matchAll(/export function (\w*(?:Sign|Signin|QianDao)\w*Claim\w*)\(/g)) {
    if (!registered.has(m[1])) fails.push(`${f}: 导出函数 ${m[1]} 未登记到 tools/check-signin-daily.mjs 的 ENTRIES`);
  }
}

if (fails.length) {
  console.error('FAIL signin-daily');
  for (const f of fails) console.error('  ' + f);
  process.exit(1);
}
console.log(`OK signin-daily：${ENTRIES.length} 个签到入口都同时具备已领记账与天数/日期闸门`);
