// r318 Stage 1：把 tools/official-replay-profiles.json 里的一个 profile 展开成 shell 变量。
//
// 为什么要有这层：1902 托管窗的三条 --hosting* 参数此前只存在于 docs/HANDOVER §七.5 的手抄命令里，
//   run-official-replay-e2e.sh 根本不传 —— 所以 1902 从来没进过常驻门禁。参数一旦允许「手抄」，
//   就会重演 r317 那次事故（漏 --equip ⇒ 攻击退化成平砍 55、四技能 dev 齐偏 -25%；--role 抄成 lv149
//   ⇒ 偏 +494%）。这里让 shell 从同一份 JSON 取值，杜绝两处各写一套。
//
// 用法（只给 shell 消费，别当通用工具）：
//   eval "$(node tools/official-replay-profile.mjs 1902)"
//   # → PROF_CAP=... PROF_FROM=... PROF_TO=... PROF_PIN=... PROF_LV=... PROF_STATS=...
//       PROF_HOSTING=... PROF_AGE=... PROF_SEED=... PROF_PORT=... PROF_EQUIP=... PROF_NAME=...
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const key = process.argv[2];
const db = JSON.parse(readFileSync(join(ROOT, 'tools/official-replay-profiles.json'), 'utf8'));
const p = db.profiles[key];
if (!p) {
  console.error(`未知 profile: ${key}（可选 ${Object.keys(db.profiles).join('|')}）`);
  process.exit(2);
}
const q = (v) => `'${String(v).replace(/'/g, `'\\''`)}'`;
const out = {
  PROF_NAME: p.name, PROF_CAP: p.cap, PROF_FROM: p.from, PROF_TO: p.to,
  PROF_PIN: p.pin, PROF_LV: p.lv, PROF_STATS: p.stats,
  PROF_HOSTING: p.hosting ?? 0, PROF_AGE: p.hostingAge ?? 0, PROF_SEED: p.hostingSeed ?? '0,0,0,0',
  PROF_PORT: p.port, PROF_EQUIP: db.equip, PROF_NOTE: p.note ?? '',
};
for (const [k, v] of Object.entries(out)) console.log(`${k}=${q(v)}`);
