// tools/migrate-28d-activity.mjs — batch28d 历史清洗/标记（AC-007/008/010/011）
//
// 背景与口径（逐项，台账 activities.md AC-007/008/010/011）：
//   AC-007（1574 needSign）：修复前 wyhd.gift 已落档的违规购不可区分真伪（无签到台账交叉证据），
//     默认不回滚已购次数、不补发；仅报告 needSign 组已购行序（若组内非最大行已购而最大行未满 → 今日起该行须买满最大行才可续购，属 live 纪律）。
//   AC-008（1339/1343）：修复前无扣费无台账、无逐次记录，历史抽取不可重建 → 不补发、不回滚绑钻；
//     仅为已有 hgAct 玩家固化 cj28d 基线对象（drawn=0），修复后 live 抽取自 0 累计（paid28dCj 防双发）。
//   AC-010（668-670）：修复前 actPlay.fish 只有 casts/freeUsed，无 freeDay/catch/catches。
//     清洗：补 freeDay=''（老档首次抛竿即按今日重置 freeUsed，见 actplay.fishStart）、catch={}、catches=0；
//     历史渔获不可重建（670 未入包），不按 fishBag 补发。幂等：已有 freeDay/catch 的玩家跳过。
//   AC-011（574）：gouHuo lv/exp/loot 已落档（loot=野外掉落计数，官服 S2C_49 实测口径照此）；
//     skillLv 效果为实时汇总（gouExpRate/gouLootLimit 按当前 lv 派生），无需迁移、不改存档；仅报告 loot 分布。
//
// 默认 dry-run；--apply 才写文件；--world <path> 指定 world.json；--in-place 与 --apply 等价。
// 配置表缺失（CI gitignored）→ CONFIG_MISSING 退出码 2（拒跑，防误判 0 人）。
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';

const args = process.argv.slice(2);
const apply = args.includes('--apply') || args.includes('--in-place');
const worldIdx = args.indexOf('--world');
const worldPath = resolve(worldIdx >= 0 && args[worldIdx + 1] ? args[worldIdx + 1] : 'server/data/world.json');

function readTable(name) {
  const p = resolve('server/data/config/' + name + '.txt');
  if (!existsSync(p)) return null;
  const lines = readFileSync(p, 'utf8').replace(/\r\n/g, '\n').split('\n').filter(Boolean);
  const head = (lines[0] ?? '').split(String.fromCharCode(96));
  return lines.slice(2).map((line) => {
    const parts = line.split(String.fromCharCode(96));
    const o = {};
    for (let i = 0; i < head.length; i++) o[head[i]] = parts[i] ?? '';
    return o;
  });
}
const giftDay = readTable('WYHDGiftDayData');
const giftWeek = readTable('WYHDGiftWeekData');
const fishRows = readTable('LbFishData');
const cjRows = readTable('HuiGuiActCJData');
if (!giftDay || !giftWeek || !fishRows || !cjRows) {
  console.log('CONFIG_MISSING: batch28d 配置表不存在（gitignored），拒跑');
  process.exit(2);
}
const giftGroups = new Map();
for (const [type, rows] of [[0, giftDay], [1, giftWeek]]) {
  for (const r of rows) {
    const ns = Math.floor(Number(r.needSign) || 0);
    if (ns <= 0) continue;
    const k = type + ':' + ns;
    if (!giftGroups.has(k)) giftGroups.set(k, []);
    giftGroups.get(k).push({ id: String(r.id ?? ''), buyNum: Math.floor(Number(r.buyNum) || 0) });
  }
}
const world = JSON.parse(readFileSync(worldPath, 'utf8'));
const players = Array.isArray(world.players) ? world.players : Object.values(world.players ?? {});
let affected = 0;
const stats = { ac007: { groupsChecked: 0, violates: 0 }, ac008: { baselined: 0 }, ac010: { fishPatched: 0, fishAlready: 0 }, ac011: { gouPlayers: 0, lootKeys: 0 } };
for (const p of players) {
  let touched = false;
  // AC-007：仅报告（不回滚）。组内最大行未买满而其余行已有购 → 记违规样本。
  const wy = p.wyhd && typeof p.wyhd === 'object' ? p.wyhd : null;
  if (wy && wy.gift && typeof wy.gift === 'object') {
    for (const [k, rows] of giftGroups) {
      stats.ac007.groupsChecked++;
      const [type, ns] = k.split(':');
      const maxRow = rows.reduce((a, b) => (Number(b.id) > Number(a.id) ? b : a), rows[0]);
      const maxBought = Math.floor(Number(wy.gift[type + ':' + maxRow.id]) || 0);
      const maxFull = maxRow.buyNum >= 0 && maxBought >= maxRow.buyNum;
      const othersBought = rows.filter((r) => r.id !== maxRow.id && Math.floor(Number(wy.gift[type + ':' + r.id]) || 0) > 0);
      if (!maxFull && othersBought.length) {
        stats.ac007.violates++;
        console.log('AC007 REPORT player=' + (p.name ?? '-') + ' needSign=' + ns + ' type=' + type + ' maxId=' + maxRow.id + ' maxBought=' + maxBought + '/' + maxRow.buyNum + ' others=' + othersBought.map((r) => r.id + ':' + wy.gift[type + ':' + r.id]).join(','));
      }
    }
  }
  // AC-008：固化 cj28d 基线（drawn=0），已有台账跳过。
  const hg = p.hgAct && typeof p.hgAct === 'object' ? p.hgAct : null;
  if (hg && hg.cj28d == null) {
    if (apply) hg.cj28d = { drawn: 0, todayDrawn: 0, todayKey: '', curLuckly: 0, sinceBig: 0, paid28dCj: 0 };
    stats.ac008.baselined++; touched = true;
    console.log('AC008 BASELINE player=' + (p.name ?? '-') + ' (dry-run=' + (!apply ? '1' : '0') + ')');
  }
  // AC-010：fish 台账补键（freeDay/catch/catches）。
  const ap = p.actPlay && typeof p.actPlay === 'object' ? p.actPlay : null;
  const fish = ap && ap.fish && typeof ap.fish === 'object' ? ap.fish : null;
  if (fish) {
    const hasDay = typeof fish.freeDay === 'string';
    const hasCatch = fish.catch && typeof fish.catch === 'object';
    const hasCatches = typeof fish.catches === 'number';
    if (!hasDay || !hasCatch || !hasCatches) {
      if (apply) {
        if (!hasDay) fish.freeDay = '';
        if (!hasCatch) fish.catch = {};
        if (!hasCatches) fish.catches = 0;
      }
      stats.ac010.fishPatched++; touched = true;
      console.log('AC010 PATCH player=' + (p.name ?? '-') + ' casts=' + (fish.casts ?? 0) + ' freeUsed=' + JSON.stringify(fish.freeUsed ?? {}));
    } else stats.ac010.fishAlready++;
  }
  // AC-011：仅报告 loot 分布（不动存档）。
  const gou = p.gouHuo && typeof p.gouHuo === 'object' ? p.gouHuo : null;
  if (gou) {
    stats.ac011.gouPlayers++;
    for (const ver of ['0', '1']) {
      const st = gou[ver] && typeof gou[ver] === 'object' ? gou[ver] : null;
      if (st && st.loot && typeof st.loot === 'object') stats.ac011.lootKeys += Object.keys(st.loot).length;
    }
  }
  if (touched) affected++;
}
console.log('NOTE AC-007: 已购违规行不回滚（台账 activities.md 口径）；AC-008: 无台账不补发绑钻；AC-010: 历史渔获不可重建不补发。');
console.log('MODE ' + (apply ? 'APPLY' : 'DRY-RUN') + ' world=' + worldPath);
console.log('AFFECTED_PLAYERS ' + affected);
console.log('STATS ' + JSON.stringify(stats));
if (apply) { writeFileSync(worldPath, JSON.stringify(world)); console.log('WRITTEN ' + worldPath); }
