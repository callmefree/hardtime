/**
 * 21B：等级上限迁移脚本（> versionMaxLv 的角色回调到上限等级）。
 *
 * 由 Muse 在部署时执行（先停服 → 备份 world.json → 本脚本 --write → 起服）。
 * 默认 dry-run：只输出报告，不写文件；确认后加 --write 才落盘。
 *
 * 用法：
 *   node tools/migrate-level-cap.mjs --world /path/world.json                # dry-run，打印报告
 *   node tools/migrate-level-cap.mjs --world /path/world.json --report r.md  # dry-run + 写报告
 *   node tools/migrate-level-cap.mjs --world /path/world.json --write        # 实际写入（自动备份）
 *
 * 口径（与 server/src/core/progress.ts 的 applyExp 完全一致）：
 *   · 上限 = maxLvOf()，读 server/data/config/ConstantData.txt 的 versionMaxLv（不写死）。
 *   · 新等级 = 上限；新经验 = maxExpOf(上限) —— 满级经验停在满条，不再累加（与 applyExp 封顶一致）。
 *   · 派生重算：hp/mp 取 min(旧值, 新上限)（登录本来就按上限恢复，这里保证不超上限）；
 *     天赋总点数 = lv*1 + talentExtra；已投入 > 新总点数时默认不动天赋，只在报告里列出待用户定。
 *   · 幂等：已经是 lv<=上限 的角色不改任何字段；重复跑第二次全部 unchanged。
 */
import { readFileSync, writeFileSync, copyFileSync, existsSync } from 'node:fs';
import { maxLvOf, maxExpOf, maxHpOf, statsOf } from '../server/src/core/progress.ts';
import { talentPointsTotal, talentSpentTotal } from '../server/src/modules/skill_talent/talent.ts';

const argv = process.argv.slice(2);
const arg = (k, d = null) => { const i = argv.indexOf(k); return i >= 0 ? (argv[i + 1] ?? d) : d; };
const WORLD = arg('--world');
const WRITE = argv.includes('--write');
const REPORT = arg('--report');
if (!WORLD || !existsSync(WORLD)) { console.error('用法: node tools/migrate-level-cap.mjs --world <path/world.json> [--write] [--report <md>]'); process.exit(2); }

const cap = maxLvOf();
const capExp = maxExpOf(cap);
const world = JSON.parse(readFileSync(WORLD, 'utf8'));
const store = world.players && typeof world.players === 'object' ? world.players : {};
const isArr = Array.isArray(store);
const ids = isArr ? store.map((_, i) => String(i)) : Object.keys(store);

const rows = [];
for (const id of ids) {
  const p = isArr ? store[Number(id)] : store[id];
  if (!p || typeof p !== 'object') continue;
  const lv = Number(p.lv) || 1;
  if (lv <= cap) continue;
  const probe = Object.assign({}, p, { lv: cap });
  const nMaxHp = maxHpOf(probe);
  const nMaxMp = statsOf(cap).maxMp;
  const nHp = Math.min(Number.isFinite(Number(p.hp)) && Number(p.hp) > 0 ? Number(p.hp) : nMaxHp, nMaxHp);
  const nMp = Math.min(Number.isFinite(Number(p.mp)) && Number(p.mp) > 0 ? Number(p.mp) : nMaxMp, nMaxMp);
  const talentTotal = talentPointsTotal({ lv: cap, talentExtra: p.talentExtra });
  let spent = 0;
  try { spent = talentSpentTotal(Object.assign({}, p, { lv: cap })); } catch (e) { spent = 0; }
  const overSpent = spent > talentTotal;
  rows.push({
    id: String(p.id ?? id), name: String(p.name ?? ''), accountId: String(p.accountId ?? ''),
    oldLv: lv, oldExp: Number(p.exp) || 0, oldHp: p.hp, oldMp: p.mp,
    newLv: cap, newExp: capExp, newHp: nHp, newMp: nMp, newMaxHp: nMaxHp, newMaxMp: nMaxMp,
    talentTotal, talentSpent: spent, overSpent,
  });
  if (WRITE) { p.lv = cap; p.exp = capExp; p.hp = nHp; p.mp = nMp; /* 天赋默认不删 */ }
}

const md = [];
md.push('# 等级上限迁移 dry-run 报告（21B）');
md.push('');
md.push('- 世界文件：' + WORLD);
md.push('- 上限来源：ConstantData.versionMaxLv = ' + cap + '（满级经验 maxExpOf(' + cap + ') = ' + capExp + '）');
md.push('- 模式：' + (WRITE ? '--write 已写入' : 'dry-run（未写入）'));
md.push('- 角色总数：' + ids.length + '，需要回调：' + rows.length);
md.push('');
if (rows.length) {
  md.push('| 角色ID | 名字 | 账号 | 旧等级 | 新等级 | 旧经验 | 新经验 | 旧hp | 新hp | 旧mp | 新mp | 新上限 hp/mp | 天赋总点 | 已投入 | 超投 |');
  md.push('|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|');
  for (const r of rows) {
    md.push('| ' + r.id + ' | ' + r.name + ' | ' + r.accountId + ' | ' + r.oldLv + ' | ' + r.newLv + ' | ' + r.oldExp + ' | ' + r.newExp + ' | ' +
      (r.oldHp == null ? '-' : r.oldHp) + ' | ' + r.newHp + ' | ' + (r.oldMp == null ? '-' : r.oldMp) + ' | ' + r.newMp + ' | ' +
      r.newMaxHp + '/' + r.newMaxMp + ' | ' + r.talentTotal + ' | ' + r.talentSpent + ' | ' + (r.overSpent ? '**是**' : '否') + ' |');
  }
  const over = rows.filter((r) => r.overSpent);
  md.push('');
  md.push('## 天赋超投（默认不处理，待用户决定）');
  if (!over.length) md.push('- 无：所有角色已投入天赋点 <= 回调后的总点数，无需处理。');
  else {
    md.push('- 以下角色已投入点数大于回调后的总点数（总点数 = lv×1 + talentExtra）：');
    for (const r of over) md.push('  - ' + r.id + ' ' + r.name + '：总点 ' + r.talentTotal + '，已投入 ' + r.talentSpent + '，超出 ' + (r.talentSpent - r.talentTotal));
    md.push('- 处理方案（三选一，均未执行）：① 保留现状 ② 按超出数退还/清除最高价点 ③ 给该角色补 talentExtra 抹平差值。');
  }
} else md.push('无角色超上限，脚本为空操作（幂等）。');
md.push('');
const text = md.join('\n');
console.log(text);
if (REPORT) { writeFileSync(REPORT, text + '\n', 'utf8'); console.log('\n[report] ' + REPORT); }
if (WRITE) {
  const bak = WORLD + '.bak-' + new Date().toISOString().replace(/[:.]/g, '-');
  copyFileSync(WORLD, bak);
  writeFileSync(WORLD, JSON.stringify(world), 'utf8');
  console.log('\n[write] ' + WORLD + ' 已更新（备份 ' + bak + '）');
} else {
  console.log('\n[dry-run] 未写入。确认后加 --write。');
}
