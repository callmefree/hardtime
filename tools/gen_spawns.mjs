/**
 * 按 MapConfig 的推荐等级 + MonsterData 的怪物等级，为每个野外地图自动铺刷怪点。
 *
 * 用法：
 *   node tools/gen_spawns.mjs            # 补齐所有野外地图（保留已手配的）
 *   node tools/gen_spawns.mjs --force    # 连手配的也重写
 *
 * 规则：
 *   - 只处理 `m*` 野外图（`f*` 是副本，副本用 FubenConfig.boss 自动摆位）
 *   - 候选怪 = MonsterData 里 `lv ∈ [mapLv, mapLv+4]` 且 id 不以 `Bs`（首领）开头
 *   - 每个图 6 只，按 `inPoints` 周围 3 格网格铺开，respawnSec 12
 */
import { readFileSync, writeFileSync } from 'node:fs';

const ROOT = '/workspace/hardtime';
const read = (p) => readFileSync(`${ROOT}/${p}`, 'utf8').split('\n').filter((l) => l.trim());
const cols = (header) => header.split('`');

const mapRows = read('server/data/config/MapConfig.txt');
const mapHdr = cols(mapRows[0]);
const maps = mapRows.slice(2).map((l) => {
  const c = l.split('`');
  const o = {};
  mapHdr.forEach((h, i) => (o[h] = c[i] ?? ''));
  return o;
});

const monRows = read('server/data/config/MonsterData.txt');
const monHdr = cols(monRows[0]);
const monsters = monRows.slice(2).map((l) => {
  const c = l.split('`');
  const o = {};
  monHdr.forEach((h, i) => (o[h] = c[i] ?? ''));
  return o;
}).filter((m) =>
  // 只要普通野怪：id 形如 Mb1001003；排除首领 Bs / 副本 Fb / 召唤 S_ / 特殊 BL
  /^Mb\d+$/.test(m.id) &&
  Number(m.maxHP) > 0 &&
  Number(m.maxHP) < 200000,
);

const force = process.argv.includes('--force');
const spawnFile = `${ROOT}/server/data/spawns.json`;
const spawns = JSON.parse(readFileSync(spawnFile, 'utf8'));

let added = 0;
for (const mp of maps) {
  const id = mp.id;
  if (!id || !id.startsWith('m')) continue; // 副本交给 FubenConfig
  if (spawns[id] && spawns[id].length && !force) continue;
  const mapLv = Number(mp.lv) || 1;
  const cands = monsters.filter((m) => {
    const lv = Number(m.lv) || 0;
    return lv >= mapLv && lv <= mapLv + 4;
  });
  if (!cands.length) continue;
  const [ix, iy] = (mp.inPoints || '50,29').split(',').map(Number);
  const picks = [];
  for (let i = 0; i < 6; i++) {
    const mon = cands[(i * 7 + id.charCodeAt(1)) % cands.length];
    const dx = (i % 3) * 4 - 4;
    const dy = Math.floor(i / 3) * -4 - 3;
    picks.push({ tId: mon.id, x: ix + dx, y: iy + dy, respawnSec: 12 });
  }
  spawns[id] = picks;
  added++;
  console.log(`${id} ${mp.name} lv${mapLv} -> ${picks.map((p) => p.tId).join(',')}`);
}

writeFileSync(spawnFile, JSON.stringify(spawns, null, 2));
console.log(`updated ${added} maps, total ${Object.keys(spawns).length}`);
