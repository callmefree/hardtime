import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';

const args = process.argv.slice(2);
const apply = args.includes('--apply');
const worldIdx = args.indexOf('--world');
const worldPath = resolve(worldIdx >= 0 && args[worldIdx + 1] ? args[worldIdx + 1] : 'server/data/world.json');

function readTable(name) {
  const p = resolve('server/data/config/' + name + '.txt');
  if (!existsSync(p)) return [];
  const lines = readFileSync(p, 'utf8').replace(/\r\n/g, '\n').split('\n').filter(Boolean);
  const head = (lines[0] ?? '').split('`');
  return lines.slice(2).map((line) => {
    const parts = line.split('`');
    const o = {};
    for (let i = 0; i < head.length; i++) o[head[i]] = parts[i] ?? '';
    return o;
  });
}

function parseItems(raw) {
  if (!raw) return [];
  const out = [];
  for (const part of String(raw).split(';')) {
    const [tidRaw, cntRaw] = part.split(',');
    const tid = (tidRaw ?? '').trim();
    const cnt = Number(cntRaw ?? 0);
    if (tid && Number.isFinite(cnt) && cnt > 0) out.push([tid, Math.trunc(cnt)]);
  }
  return out;
}

const signMap = new Map(readTable('WYHDSignData').map((r) => [String(r.id), parseItems(r.item)]));
const signLeiMap = new Map(readTable('WYHDSignDayData').map((r) => [String(r.id), parseItems(r.item)]));
const giftDayMap = new Map(readTable('WYHDGiftDayData').map((r) => [String(r.id), parseItems(r.awards)]));
const giftWeekMap = new Map(readTable('WYHDGiftWeekData').map((r) => [String(r.id), parseItems(r.awards)]));

const world = JSON.parse(readFileSync(worldPath, 'utf8'));
const players = Array.isArray(world.players) ? world.players : Object.values(world.players ?? {});
let affected = 0;

for (const p of players) {
  const st = p?.wyhd;
  if (!st || typeof st !== 'object') continue;
  const doneSign = new Set(Array.isArray(st.migrated25hSign) ? st.migrated25hSign : []);
  const doneLei = new Set(Array.isArray(st.migrated25hSignLei) ? st.migrated25hSignLei : []);
  const doneGift = st.migrated25hGift && typeof st.migrated25hGift === 'object' ? st.migrated25hGift : {};
  const grants = [];

  for (const id of Array.isArray(st.sign) ? st.sign : []) {
    if (doneSign.has(id)) continue;
    const items = signMap.get(String(id)) ?? [];
    for (const [tid, cnt] of items) grants.push([tid, cnt, 'sign:' + id]);
    doneSign.add(id);
  }
  for (const id of Array.isArray(st.signLei) ? st.signLei : []) {
    if (doneLei.has(id)) continue;
    const items = signLeiMap.get(String(id)) ?? [];
    for (const [tid, cnt] of items) grants.push([tid, cnt, 'signLei:' + id]);
    doneLei.add(id);
  }
  if (st.gift && typeof st.gift === 'object') {
    for (const [key, rawCnt] of Object.entries(st.gift)) {
      const cnt = Number(rawCnt ?? 0);
      const prev = Number(doneGift[key] ?? 0);
      const diff = cnt - prev;
      if (diff <= 0) continue;
      const [typeStr, id] = key.split(':');
      const items = (typeStr === '1' ? giftWeekMap : giftDayMap).get(String(id)) ?? [];
      for (const [tid, n] of items) grants.push([tid, n * diff, 'gift:' + key + 'x' + diff]);
      doneGift[key] = cnt;
    }
  }
  if (grants.length > 0) {
    affected++;
    console.log(`[${apply ? 'APPLY' : 'DRY-RUN'}] player=${p.name ?? p.uid ?? p.id} grants=${JSON.stringify(grants)}`);
    if (apply) {
      st.migrated25hSign = [...doneSign];
      st.migrated25hSignLei = [...doneLei];
      st.migrated25hGift = doneGift;
      p.bag = p.bag && typeof p.bag === 'object' ? p.bag : {};
      for (const [tid, cnt] of grants) p.bag[tid] = (Number(p.bag[tid] ?? 0)) + cnt;
    }
  }
}

console.log(`mode=${apply ? 'apply' : 'dry-run'} players=${players.length} affected=${affected}`);
if (apply && affected > 0) writeFileSync(worldPath, JSON.stringify(world, null, 2));
