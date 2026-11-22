#!/usr/bin/env node
// 第 262 轮：弹珠 1852/1853 的服务端配置前置（幂等，只追加不替换）。
//
// 为什么需要它：server/data/ 不入库（.gitignore:9），配置表是本地派生数据；
// 而 TanTanView 的抽奖面板读 AprilFoolsConstData 的 5 个键，旧 20 键表里没有。
// 这批键在新版客户端配置包（backups/cache-20261114-after/gamecaches/17946534812492.bin）
// 里是官方给的，所以这里是「同源补齐」，不是自造数值。
//
// 关键纪律：**只追加缺失的键，绝不整表替换**。整表换成 bundle 版会把 xunBaoCost 从
// I0120055,1 改成 I0120059,1，直接打死 tools/check-aprilfools.mjs 与 tools/check-april-remain.mjs
// 的既有断言（春风期活动消耗券会悄悄变成国庆期消耗券）。
//
// 用法：node tools/seed-tantan-const.mjs            # 补齐
//       node tools/seed-tantan-const.mjs --check    # 只检查，不写盘（缺失时退出码 1）
import { readFileSync, writeFileSync, renameSync, existsSync } from 'node:fs';

const FILE = process.env.TANTAN_CONST ?? 'server/data/config/AprilFoolsConstData.txt';
const CHECK = process.argv.includes('--check');
/** 5 个官方键（值取自客户端配置包）。第 1 列是键名，第 2 列是值。 */
const WANT = [
  ['tanXianCost', 'I0120061,1'],
  ['tanXianCost10', 'I0120061,10'],
  ['tanXianFreeCount', '1'],
  ['doubleProbability', '0.1'],
  ['fenLieProbability', '0.3'],
];
/** 必须保持不变的既有键（整表替换时最先被打死的两个断言） */
const KEEP = [
  ['xunBaoCost', 'I0120055,1'],
  ['xunBaoCost10', 'I0120055,10'],
];

if (!existsSync(FILE)) { console.log('SEED FAIL 找不到 ' + FILE); process.exit(1); }
const raw = readFileSync(FILE, 'utf8');
const lines = raw.split('\r\n');
/** 表头两行（字段名 + 类型），数据行从第 3 行起 */
const rows = new Map();
for (const line of lines.slice(2)) {
  const cells = line.split('`');
  const k = String(cells[0] ?? '').trim();
  if (k) rows.set(k, String(cells[1] ?? '').trim());
}
for (const [k, v] of KEEP) {
  if (rows.has(k) && rows.get(k) !== v) {
    console.log('SEED FAIL 既有键 ' + k + '=' + rows.get(k) + ' 已不等于 ' + v + '（整表被换过？先恢复再追加）');
    process.exit(1);
  }
}

const missing = WANT.filter(([k]) => !rows.has(k));
if (!missing.length) {
  console.log('SEED OK ' + FILE + ' 已是 25 键（5 个弹珠键齐全，无写入）');
  process.exit(0);
}
if (CHECK) {
  console.log('SEED MISSING ' + missing.map(([k]) => k).join(',') + ' ⇒ 跑 node tools/seed-tantan-const.mjs 补齐');
  process.exit(1);
}

// 保持 CRLF 与「无尾换行」：原文件末尾没有换行，追加前先补 \r\n
const tail = raw.endsWith('\r\n') ? raw : raw + '\r\n';
const add = missing.map(([k, v]) => k + '`' + v).join('\r\n');
const next = tail + add;
if (next === raw) { console.log('SEED OK 无需写入'); process.exit(0); }
const tmp = FILE + '.seed-tmp';
writeFileSync(tmp, next);
renameSync(tmp, FILE);
console.log('SEED OK ' + FILE + ' +' + missing.length + ' 键：' + missing.map(([k]) => k).join(','));