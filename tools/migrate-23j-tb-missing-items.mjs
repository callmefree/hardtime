#!/usr/bin/env node
// tools/migrate-23j-tb-missing-items.mjs —— batch23j 补发脚本：团员活动（TuanBen）已被领取、
// 但因为 grantSignItems 的「纯数字 id 当货币」缺陷而没进背包的道具。
//
// 缺陷（server/src/index.ts grantSignItems，batch23j 已修）：
//   旧实现对 /^\d+$/ 的奖励 id 一律走钱包分支，11006 柯尼斯甲壳 / 11007 柯尼斯结晶 这类
//   **真背包道具**（ItemData mainType=1 虚拟道具、isinBag=1）被静默换成等量银币：
//     1202 每日签到（TbSignData.item）        → 11006 ×100~200
//     1203 累计签到（TbSignRewardData.item）   → 11007 ×100~300
//     1207 团员任务（TbTaskData.awards）      → 11006/11007 ×50~100
//     1212/1213 礼包（TbMoneyGiftData / TbRechargeGiftData.awards）→ 11007 ×20~1300
//     1208 战令（TbJuanxianData.rewards）     → 目前全是 I 前缀 + 10002/10004，不受影响
//   本脚本按存档里的「已领取标记」重算应发数量并补进 0 号背包（只补纯数字道具，不补货币）。
//
// 用法：
//   node tools/migrate-23j-tb-missing-items.mjs --world /workspace/.tmp/23j/world-live.json                # 干跑（默认）
//   node tools/migrate-23j-tb-missing-items.mjs --world <live.json> --out-world /workspace/.tmp/23j/world-fixed.json --apply
//   node tools/migrate-23j-tb-missing-items.mjs --world <live.json> --in-place --apply                      # 原地写（先备份 .bak）
//   可选 --out <dir> 指定干跑清单 JSON 的落盘目录（默认 /workspace/.tmp/23j）
//
// 幂等：补过的角色写 p.mig23j = 1，再次运行直接跳过（--force 可强制重跑，仅调试用）。
import { readFileSync, writeFileSync, copyFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';

const ARGS = process.argv.slice(2);
const argOf = (name, dflt = '') => {
  const i = ARGS.indexOf(name);
  return i >= 0 && ARGS[i + 1] && !ARGS[i + 1].startsWith('--') ? ARGS[i + 1] : dflt;
};
const flag = (name) => ARGS.includes(name);

const WORLD = argOf('--world');
if (!WORLD) {
  console.error('用法: node tools/migrate-23j-tb-missing-items.mjs --world <world.json> [--apply] [--out-world <path>|--in-place]');
  process.exit(2);
}
const APPLY = flag('--apply');
const OUT_DIR = argOf('--out', '/workspace/.tmp/23j');
const OUT_WORLD = argOf('--out-world', '');
const IN_PLACE = flag('--in-place');
const FORCE = flag('--force');

const ROOT = new URL('../', import.meta.url);
const SEP = String.fromCharCode(96); // 反引号：配置表分隔符

function readTable(name) {
  const txt = readFileSync(new URL('server/data/config/' + name + '.txt', ROOT), 'utf8').replace(/\r\n/g, '\n');
  const lines = txt.split('\n').filter((l) => l.length > 0);
  const head = (lines[0] ?? '').split(SEP);
  return lines.slice(2).map((line) => {
    const parts = line.split(SEP);
    const o = {};
    for (let i = 0; i < head.length; i++) o[head[i]] = parts[i] ?? '';
    return o;
  });
}

function tbItems(spec) {
  return String(spec ?? '')
    .split(';')
    .map((s) => s.trim())
    .filter(Boolean)
    .map((s) => {
      const p = s.split(',');
      return [String(p[0] ?? '').trim(), Math.max(0, Number(p[1]) || 0)];
    })
    .filter(([id, n]) => id.length > 0 && n > 0);
}

// 与 server/src/core/grant.ts 的 KIND 表同口径：只有这 7 个 id 属于钱包/经验，其余数字 id 是背包道具。
const WALLET = new Set(['10010', '10001', '10002', '10003', '10004', '11002', '10201', '10202']);
const ITEM_IDS = new Set(
  readTable('ItemData').map((r) => String(r.tempId ?? '').trim()).filter((x) => x.length > 0),
);
/** 只补「纯数字 + ItemData 里存在 + 不在钱包白名单」的道具。 */
const isLostBagItem = (id) => /^\d+$/.test(id) && !WALLET.has(id) && ITEM_IDS.has(id);

const TASK = new Map(readTable('TbTaskData').map((r) => [String(r.ID ?? '').trim(), r]));
const SIGN = new Map(readTable('TbSignData').map((r) => [String(r.id ?? '').trim(), r]));
const SIGN_AWARD = new Map(readTable('TbSignRewardData').map((r) => [String(r.id ?? '').trim(), r]));
const RECHARGE_GIFT = new Map(readTable('TbRechargeGiftData').map((r) => [String(r.id ?? '').trim(), r]));
const MONEY_GIFT = new Map(readTable('TbMoneyGiftData').map((r) => [String(r.id ?? '').trim(), r]));
const JUANXIAN = readTable('TbJuanxianData');

const world = JSON.parse(readFileSync(WORLD, 'utf8'));
const players = Array.isArray(world.players) ? world.players : Object.values(world.players ?? {});
if (!players.length) {
  console.error('world 里没有 players：' + WORLD);
  process.exit(2);
}

const report = { world: WORLD, apply: APPLY, players: [], totals: {}, skipped: [] };
const add = (map, id, n, src) => {
  if (!isLostBagItem(id) || n <= 0) return;
  if (!map.has(id)) map.set(id, { count: 0, sources: [] });
  const hit = map.get(id);
  hit.count += n;
  hit.sources.push({ src, n });
};

for (const p of players) {
  const st = p.tuanben;
  if (!st) continue;
  if (p.mig23j && !FORCE) {
    report.skipped.push({ id: p.id, name: p.name, why: 'mig23j already applied' });
    continue;
  }
  const owed = new Map();

  // 1207 团员任务
  for (const [id, claimed] of Object.entries(st.tasks ?? {})) {
    if (Number(claimed) !== 1) continue;
    const row = TASK.get(String(id));
    if (!row) continue;
    for (const [tid, n] of tbItems(row.awards)) add(owed, tid, n, 'task:' + id);
  }
  // 1202 每日签到
  for (const id of st.sign ?? []) {
    const row = SIGN.get(String(id));
    if (!row) continue;
    for (const [tid, n] of tbItems(row.item)) add(owed, tid, n, 'sign:' + id);
  }
  // 1203 累计签到
  for (const id of st.signAward ?? []) {
    const row = SIGN_AWARD.get(String(id));
    if (!row) continue;
    for (const [tid, n] of tbItems(row.item)) add(owed, tid, n, 'signAward:' + id);
  }
  // 1212/1213 礼包（已购次数）
  for (const [id, times] of Object.entries(st.money ?? {})) {
    const row = MONEY_GIFT.get(String(id));
    const k = Math.max(0, Number(times) || 0);
    if (!row || !k) continue;
    for (const [tid, n] of tbItems(row.awards)) add(owed, tid, n * k, 'moneyGift:' + id);
  }
  for (const [id, times] of Object.entries(st.recharge ?? {})) {
    const row = RECHARGE_GIFT.get(String(id));
    const k = Math.max(0, Number(times) || 0);
    if (!row || !k) continue;
    for (const [tid, n] of tbItems(row.awards)) add(owed, tid, n * k, 'rechargeGift:' + id);
  }
  // 1208 战令（receivedLevel 之内的表行，目前不含纯数字道具；留着防表更新后漏补）
  for (const type of [1, 2]) {
    const received = Math.max(0, Number(st.received?.[String(type)] ?? 0));
    if (!received) continue;
    for (const row of JUANXIAN) {
      if (Number(row.type) !== type) continue;
      const lv = Number(row.level) || 0;
      if (lv > received) continue;
      for (const [tid, n] of tbItems(row.rewards)) add(owed, tid, n, 'zhanling:' + type + '/' + lv);
    }
  }

  if (!owed.size) continue;
  const items = [...owed.entries()].map(([tempId, v]) => ({ tempId, count: v.count, sources: v.sources }));
  const moneyOverCredit = items.reduce((a, x) => a + x.count, 0); // 旧实现是 1:1 折银币（scaleGoldMoney 默认 1.0）
  report.players.push({ id: p.id, name: p.name, money: p.money ?? 0, moneyOverCredit, items });
  for (const it of items) {
    const t = report.totals[it.tempId] ?? (report.totals[it.tempId] = { count: 0, players: 0 });
    t.count += it.count;
    t.players += 1;
  }

  if (APPLY) {
    p.items = Array.isArray(p.items) ? p.items : [];
    for (const it of items) {
      // 与 index.ts pushBag0 同口径：同 tempId 且 0 号包有堆叠就加数，否则新开一格
      const rec = p.items.find((x) => String(x.tempId) === it.tempId && Number(x.bag ?? 0) === 0);
      if (rec) rec.count = (Number(rec.count) || 0) + it.count;
      else {
        const used = new Set(p.items.filter((x) => Number(x.bag ?? 0) === 0).map((x) => Number(x.slot) || 0));
        let slot = 0;
        while (used.has(slot)) slot += 1;
        p.items.push({
          uuid: 'it-mig23j-' + it.tempId + '-' + slot + '-' + Date.now().toString(36),
          tempId: it.tempId,
          count: it.count,
          bag: 0,
          slot,
        });
      }
    }
    p.mig23j = 1;
  }
}

// ── 输出 ──
console.log('== batch23j TuanBen 数字道具补发 ==  ' + (APPLY ? 'APPLY' : 'DRY-RUN'));
console.log('world: ' + WORLD + '  players=' + players.length);
for (const r of report.players) {
  console.log('- ' + (r.name || r.id) + ' (' + r.id + ')  money=' + r.money + '  被折成银币≈' + r.moneyOverCredit);
  for (const it of r.items) {
    const src = it.sources.map((s) => s.src + '×' + s.n).join(', ');
    console.log('    ' + it.tempId + ' × ' + it.count + '   ← ' + src);
  }
}
console.log('合计: ' + (Object.keys(report.totals).length ? JSON.stringify(report.totals) : '{}'));
if (report.skipped.length) console.log('跳过(已补过): ' + report.skipped.map((s) => s.name || s.id).join(', '));

mkdirSync(OUT_DIR, { recursive: true });
const outFile = join(OUT_DIR, APPLY ? 'migrate-apply.json' : 'migrate-dryrun.json');
writeFileSync(outFile, JSON.stringify(report, null, 2));
console.log('清单: ' + outFile);

if (APPLY) {
  let target = OUT_WORLD;
  if (!target && IN_PLACE) target = WORLD;
  if (!target) {
    console.error('--apply 需要 --out-world <path>（推荐）或 --in-place（原地写，会先备份 .bak）');
    process.exit(2);
  }
  if (target === WORLD) copyFileSync(WORLD, WORLD + '.bak');
  else mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, JSON.stringify(world));
  console.log('已写入: ' + target);
}
