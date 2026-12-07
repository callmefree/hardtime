// tools/seed-b19q-paladin.mjs — 把隔离副本里的 test1 改成圣骑士（只动副本，不碰 server/data/world.json）。
//
// 19M 现场（/workspace/.tmp/19m2/report.md §⑥）是圣骑士的 60002001/60003001；仓库种子 test1 是战士
// （vocation=1），所以端到端探针必须先把副本改成圣骑士，否则 S2C_193 里根本不会出现 60002/60003。
//
// 用法：node tools/seed-b19q-paladin.mjs <world副本路径> [vocation]
import { readFileSync, writeFileSync } from 'node:fs';

const file = process.argv[2];
const voc = Number(process.argv[3] ?? 6);
if (!file) { console.error('B19Q_SEED_FAIL usage: node tools/seed-b19q-paladin.mjs <world.json> [vocation]'); process.exit(1); }
const w = JSON.parse(readFileSync(file, 'utf8'));
const p = (w.players ?? []).find((x) => String(x.accountId) === 'test1') ?? (w.players ?? [])[0];
if (!p) { console.error('B19Q_SEED_FAIL no player in ' + file); process.exit(1); }
p.vocation = voc;
p.lv = Math.max(149, Number(p.lv) || 1);
// 清空已学技能 ⇒ 登录时 ensureVocationSkills() 按 SkillData.roleLv 重新补齐本职业技能（含 60002/60003）。
p.skills = [];
// 快捷栏由服务端在 pushSkills 后重建；清掉旧职业的残留，避免探针读到战士技能。
p.skillQuick = null;
writeFileSync(file, JSON.stringify(w));
console.log('B19Q_SEED_OK account=' + p.accountId + ' name=' + p.name + ' vocation=' + p.vocation + ' lv=' + p.lv);
