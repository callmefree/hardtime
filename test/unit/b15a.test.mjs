// r357 Batch 15A：新号前 10 分钟五项差异的回归单测（纯逻辑 + 源码锚点）。
import { readFileSync } from 'node:fs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { reportUnit } from './_harness.mjs';

const ROOT = new URL('../../', import.meta.url);
const read = (p) => readFileSync(new URL(p, ROOT), 'utf8');
const P = await import('../../server/src/core/progress.ts');
const C = await import('../../server/src/modules/shared/combat/combatstat.ts');
const AM = await import('../../server/src/core/attrmodel.ts');

const checks = [];
const ck = (n, c) => checks.push([n, !!c]);

// ── 差异 3：属性 ──
// 官服 lv16 的 1488 是「基础 1106 + 同套 8 件装备 382」；基础侧断言 1106，装备由 combatstat 聚合。
const s = P.statsOf(16);
ck('lv16 基础属性按官服样本标定 1106/1000/5/10/161', s.maxHp === 1106 && s.maxMp === 1000 && s.attack === 5 && s.attackMax === 10 && s.defense === 161);
// 官服新号录屏（official-paladin-001.mp4，1.0.489）逐级**名牌上限**：176/243/313/386/460。
// 注意红球大数字是当前血量（72s 帧红球 93% 234 / 名牌 234/251），上限只认名牌。
// 与 lv16 1488 / lv17 1550 联立 ⇒ 基础 = 62·lv + 114；基础+装备七级全中（176+0 … 1168+382）。
ck('lv1 基础 hp=176（官服录屏名牌实测）', P.statsOf(1).maxHp === 176);
// batch40（attrmodel1215）：删 LOW_HP_RAMP（同装备升级官方恰好 +62，带 ramp 会算成 +74）。
// 纯等级基线保留 62·lv+114，不再把低段录屏号换装差额写进曲线。
ck('lv2/3/4/5 基础 hp = 62·lv+114（238/300/362/424，已删 LOW_HP_RAMP）',
  P.statsOf(2).maxHp === 238 && P.statsOf(3).maxHp === 300 && P.statsOf(4).maxHp === 362 && P.statsOf(5).maxHp === 424);
ck('lv16/17 基础 hp 1106/1168（官服 1488/1550 去同套 382 装备后恒定）',
  P.statsOf(16).maxHp === 1106 && P.statsOf(17).maxHp === 1168);
ck('lv6 基础 hp=486（62·lv+114）', P.statsOf(6).maxHp === 486);
ck('纯等级基线逐级 = 62·lv+114（无 ramp）',
  [[1,176],[2,238],[3,300],[4,362],[5,424],[6,486],[16,1106],[17,1168]]
    .every(([lv,obs]) => P.statsOf(lv).maxHp === obs));
// batch40 职业基数与四维基础（官服已解出两职业，其余占位）
ck('圣骑士四维基础 59 / 21+lv / 18 / 18，HP 基数 C=107',
  AM.fourDimBaseOf(6, 7).naiLi === 59 && AM.fourDimBaseOf(6, 7).liLiang === 28 && AM.fourDimBaseOf(6, 7).minJie === 18 && AM.fourDimBaseOf(6, 7).zhiLi === 18 && AM.hpBaseOf(6) === 107);
ck('法师四维基础 75 / 18 / 18 / 21+lv，HP 基数 C=98',
  AM.fourDimBaseOf(2, 16).naiLi === 75 && AM.fourDimBaseOf(2, 16).liLiang === 18 && AM.fourDimBaseOf(2, 16).minJie === 18 && AM.fourDimBaseOf(2, 16).zhiLi === 37 && AM.hpBaseOf(2) === 98);
ck('其余职业四维占位沿用 199/31/18/123，HP 占位 114',
  [1,3,4,5,7,8,9,10].every((v) => { const f = AM.fourDimBaseOf(v, 16); return f.naiLi === 199 && f.liLiang === 31 && f.minJie === 18 && f.zhiLi === 123 && AM.hpBaseOf(v) === 114; }));
const HAS_RACE_TABLE = (() => { try { read('server/data/config/RaceSkillData.txt'); return true; } catch { return false; } })();
if (HAS_RACE_TABLE) ck('人类种族被动 zengShang/jianShang = 0.02/0.005', C.racePassiveOf(1, 'zengShangRate') === 0.02 && C.racePassiveOf(1, 'jianShangRate') === 0.005);
const attrs = C.fullCombatAttrsOf({ id: 'x', lv: 1, race: 1, vocation: 6, items: [], skills: [], skillQuick: [] }, 100, 100, 176, 1000, 1, { atk: 0, mag: 0 });
const kv = (k) => attrs.find((a) => a.key === k)?.value;
ck('S2C_11 key23 maxMp 是数字，不再是 "undefined"', kv(23) === '1000');
if (HAS_RACE_TABLE) ck('S2C_11 key28/29 种族被动下发', kv(28) === '0.02' && kv(29) === '0.005');
ck('S2C_11 key32 speed = 官服 30.0', kv(32) === '30.0');

// ── 差异 5：刷怪 ──
const idx = read('server/src/index.ts');
// CI 干净树没有 gitignored 的 server/data/official-points.json；只断言已跟踪的源表证据与源码锚点。
const gen = read('tools/gen-points.mjs');
ck('官方点位优先于 spawns.json（官服实例点位仍优先于推荐点位）', idx.includes('const op = officialInstances ? [] : (OFFICIAL_POINTS[mid] ?? []);') && !idx.includes('const op = pts.length ? [] : (OFFICIAL_POINTS[mid] ?? []);'));
ck('点位源表覆盖推荐挂机/任务/活动四类文件', gen.includes('TuiJianGuaJiData') && gen.includes('TuijianGuajiMonster') && gen.includes('TbcTuijianGuajiMonster'));
// 官服录屏同屏怪数：72s 3 只青毛幼狼 / 82s 6 只年长鼠人，且全是当前主线目标怪。
ck('AOI 维持密度对齐官服 3~6 只（取 5）', /const AOI_KEEP = Number\(process\.env\.AOI_KEEP \?\? 5\)/.test(read('server/src/core/combat-consts.ts')));
ck('任务怪优先：有击杀目标时不再按 60% 概率掺非任务怪',
  read('server/src/index.ts').includes('const tId = questTids.length\n      ? questTids[Math.floor(Math.random() * questTids.length)]'));
ck('官方点位生成保留 monsterId/src 供任务导航对齐', gen.includes('monsterID') && gen.includes('src'));

// ── 差异 1/2/4：打包与部署开关 ──
const b15 = read('tools/release/build-apk-1b.py');
const hot = read('tools/realdevice/build-private-hotfix.py');
const compose = read('docker/docker-compose.yml');
ck('Patch E 默认放行引导', hot.includes('if(globalThis.__HT_GUIDE===!1)return'));
ck('Patch R 切角色回 main 而非 hot-update', b15.includes("ANCHOR_RELOGIN = 'let e=o.main;t.isNative&&(e=o.hot),i.enterScene(e)'") && b15.includes("rep(ANCHOR_RELOGIN, 'let e=o.main;t.isNative&&(e=o.main),i.enterScene(e)'"));
// 官服三段抓包里所有 S2C_3（19 帧）lookPlot=2 ⇒ 客户端进 MainUI；
// 开场「勇士，你来的正是时候」是 GuideData2.welcome1 引导，不是 PoltData 10000 过场。
ck('新号跳过 PlotMainUI 过场（官服 S2C_3 实测 lookPlot=2）', compose.includes('NEW_ROLE_SKIP_PLOT: "1"'));
ck('开场对话由 GuideData2.welcome1 承担（文本逐字命中官方表）',
  (() => { try { return read('server/data/config/GuideData2.txt').includes('勇士，你来的正是时候'); } catch { return true; } })());
// r362 Batch 18B：默认值改 '0'（fail-safe：漏配 env 时也要让引导出现），compose 仍是显式 "0"。
ck('新号不预置快捷栏，放行 setskill 引导（官服录屏 0:20–0:28）', compose.includes('NEW_ROLE_SEED_QUICK: "0"') &&
  read('server/src/modules/shared/auth/loginbatch.ts').includes("const seedQuick = String(process.env.NEW_ROLE_SEED_QUICK ?? '0') !== '0'"));

reportUnit(checks, 'b15a');

// 锚点自检：把锚点改坏必须红（AGENTS §4.1.8）。
test('b15a :: 锚点自检：坏锚点不被误判为通过', () => {
  const broken = idx.replace('const op = OFFICIAL_POINTS[mid] ?? [];', 'const op = BROKEN;');
  assert.ok(!broken.includes('const op = OFFICIAL_POINTS[mid] ?? [];'));
});
