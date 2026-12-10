#!/usr/bin/env node
import { readFileSync, writeFileSync } from 'node:fs';
import { lcCfgRows, lcSumRows, parseLcAwards } from '../server/src/modules/shop/leichong.ts';
import { rcStateOf } from '../server/src/modules/shared/recharge/recharge.ts';

const args = process.argv.slice(2);
const apply = args.includes('--apply');
const worldPath = args.find((a) => !a.startsWith('--')) || '/workspace/.tmp/batch25e/world-live-copy.json';
const world = JSON.parse(readFileSync(worldPath, 'utf8'));
const cfg = lcCfgRows();
const sum = lcSumRows();

const players = Array.isArray(world.players) ? world.players : Object.values(world.players || {});
const report = [];
for (const p of players) {
  if (!p || !p.id) continue;
  const rcTotal = rcStateOf(p.recharge).total;
  const lc = p.leiChong109 || (apply ? (p.leiChong109 = {}) : {});
  const oldLcRc = lc.recharge ?? 0;
  const claimedDays = Array.isArray(lc.claimedDays) ? lc.claimedDays : [];
  const claimedSum = Array.isArray(lc.claimedSum) ? lc.claimedSum : [];
  const backfilledDays = Array.isArray(lc.backfilledDays) ? lc.backfilledDays : [];
  const backfilledSum = Array.isArray(lc.backfilledSum) ? lc.backfilledSum : [];
  const toBackfillDays = [];
  const overClaimedDays = [];
  for (const d of claimedDays) {
    const row = cfg.find((r) => r.day === d);
    if (!row) continue;
    if (rcTotal < row.rmb) overClaimedDays.push(d);
    else if (!backfilledDays.includes(d)) toBackfillDays.push({ day: d, awards: parseLcAwards(row.awards) });
  }
  const toBackfillSum = [];
  const overClaimedSum = [];
  for (const it of claimedSum) {
    const row = sum.find((r) => Number(r.dayNum) === (it === 1 ? 5 : 0));
    if (!row) continue;
    const ok = it === 0 ? rcTotal > 0 : cfg.slice(0, 5).every((r) => rcTotal >= r.rmb);
    if (!ok) overClaimedSum.push(it);
    else if (!backfilledSum.includes(it)) toBackfillSum.push({ it, awards: parseLcAwards(row.awards) });
  }
  if (rcTotal !== oldLcRc || claimedDays.length || claimedSum.length) {
    report.push({ id: p.id, name: p.name, rcTotal, oldLcRc, claimedDays, claimedSum, toBackfillDays: toBackfillDays.map((x) => x.day), overClaimedDays, toBackfillSum: toBackfillSum.map((x) => x.it), overClaimedSum });
  }
  if (apply) {
    lc.recharge = Math.max(rcTotal, oldLcRc);
    if (toBackfillDays.length) lc.backfilledDays = [...new Set([...backfilledDays, ...toBackfillDays.map((x) => x.day)])];
    if (toBackfillSum.length) lc.backfilledSum = [...new Set([...backfilledSum, ...toBackfillSum.map((x) => x.it)])];
  }
}
if (apply) writeFileSync(worldPath, JSON.stringify(world, null, 2));
console.log(JSON.stringify({ mode: apply ? 'apply' : 'dry-run', worldPath, totalPlayers: players.length, affected: report.length, details: report }, null, 2));
