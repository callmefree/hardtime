#!/usr/bin/env node
// 21B 静态门禁：全仓「加经验」入口必须过 applyExp（等级上限 + 倍率）闸门。
//
// 规则：server/src/**/*.ts 里除 core/progress.ts 外，禁止出现 `p.exp += <非0>` / `qp.exp += ` / `pl.exp += `。
// 经验只能经 progress.ts 的 applyExp() 累加（它在满级封顶、日志/属性推送口径统一）。
// 负数扣减（`p.exp -= x`）不在此列：那是 GM 归零，不改等级。
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const SRC = join(ROOT, 'server', 'src');
const SKIP = join('core', 'progress.ts');
const RE = /\b(?:p|qp|pl|player)\.exp\s*\+=\s*([^;]+);/g;

const bad = [];
const walk = (dir) => {
  for (const e of readdirSync(dir)) {
    const f = join(dir, e);
    const st = statSync(f);
    if (st.isDirectory()) { walk(f); continue; }
    if (!f.endsWith('.ts')) continue;
    if (f.endsWith(SKIP)) continue;
    const lines = readFileSync(f, 'utf8').split('\n');
    lines.forEach((line, i) => {
      if (line.trim().startsWith('//') || line.trim().startsWith('*')) return;
      RE.lastIndex = 0;
      let m;
      while ((m = RE.exec(line)) !== null) bad.push(f.replace(ROOT + '/', '') + ':' + (i + 1) + '  ' + m[0].trim());
    });
  }
};
walk(SRC);

if (bad.length) {
  console.log('EXP_CAP_GATE_RED ' + bad.length);
  for (const b of bad) console.log('FAIL ' + b);
  process.exit(1);
}
console.log('EXP_CAP_GATE_GREEN');
