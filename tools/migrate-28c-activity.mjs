// tools/migrate-28c-activity.mjs — batch28c 历史补发/清洗（AC-005 兑换补发 + AC-006 存档清洗）
//
// 背景：
//   AC-005（2159）修复前只扣兑换币（I0120074）不发 WYWExchangeData.awards，台账 p.wyweve.exchange
//     已记已兑换件数。按台账逐笔补发 awards×件数；live 新兑换带 paid28cExchange 标记，跳过已付部分。
//   AC-006（1182）修复前扣券失败回滚不完整（只删 flipped，flips/bigCount 虚高已落盘）。清洗口径：
//     flips 以 Object.keys(flipped).length 为准（牌面实际已翻张数）；bigCount 逐键钳到 [0, flips]。
//     注：xsFlip 每次成功翻牌同步 +1 flips 且写 flipped[key]，故虚高量 = flips - |flipped|；
//     已 reset 轮次（1181）的虚高不可区分，dry-run 仅报告、不自动改（口径写清见下方 CLEAN_NOTE）。
//   AC-009（1862）修复前无写入无台账、无存量，不补发（台账 activities.md 已定：修复后自然恢复）。
//
// 发放分流（同 migrate-28b 口径）：10010 exp / 10001·10002 money / 10003·10004 gold / 10023 huanCoin /
//   钱包类 p.wallets / 其余入包（同 tempId+bag0 堆叠，否则新格 slot=max+1）；纯数字未知道具丢弃计数告警。
// 幂等：补发后写入 p.wyweve.migrated28cExchange（已补累计件数下限）；清洗后 flips 与牌面一致即幂等。
// 默认 dry-run；--apply 才写文件；--world <path> 指定 world.json；--in-place 与 --apply 等价。
// 配置表缺失（CI gitignored）→ CONFIG_MISSING 退出码 2（拒跑，防误判 0 人）。
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';

const args = process.argv.slice(2);
const apply = args.includes('--apply') || args.includes('--in-place');
const worldIdx = args.indexOf('--world');
const worldPath = resolve(worldIdx >= 0 && args[worldIdx + 1] ? args[worldIdx + 1] : 'server/data/world.json');

const MONEY_RATE = Number(process.env.BATCH28C_MONEY_RATE ?? 1) || 1;
const GOLD_RATE = Number(process.env.BATCH28C_GOLD_RATE ?? 1) || 1;
const scaleMoney = (n) => (MONEY_RATE === 1 ? n : Math.floor(n * MONEY_RATE));
const scaleGold = (n) => (GOLD_RATE === 1 ? n : Math.floor(n * GOLD_RATE));

function readTable(name) {
  const p = resolve('server/data/config/' + name + '.txt');
  if (!existsSync(p)) return null;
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
const exchRows = readTable('WYWExchangeData');
if (!exchRows) { console.log('CONFIG_MISSING: WYWExchangeData 不存在（gitignored），拒跑'); process.exit(2); }
const exchMap = new Map(exchRows.filter((r) => Number(r.verNum) === 1).map((r) => [String(r.id), r]));
const WALLET = new Set(['10011','10012','10013','10014','10015','10018','10019','10020','10054','10055','10056','10057','11002','10201','10202','10017','10034','10036','10037','10039','10040','10060','10061','10062','10065','11004','11005']);
let KNOWN_ITEM = new Set();
try {
  const ip = resolve('server/data/config/ItemData.txt');
  if (existsSync(ip)) {
    const lines = readFileSync(ip, 'utf8').replace(/\r\n/g, '\n').split('\n').filter(Boolean);
    const head = (lines[0] ?? '').split('`');
    const idIdx = head.indexOf('tempId');
    for (const line of lines.slice(2)) { const id = (line.split('`')[idIdx] ?? '').trim(); if (id) KNOWN_ITEM.add(id); }
  }
} catch { KNOWN_ITEM = new Set(); }
function grantToPlayer(p, items, src, stats) {
  for (const [tidRaw, n] of items) {
    const tid = String(tidRaw).trim();
    const cnt = Math.max(0, Math.floor(Number(n) || 0));
    if (!cnt) continue;
    stats.totalItems++;
    if (tid === '10010') { p.exp = (Number(p.exp ?? 0) || 0) + cnt; stats.exp += cnt; }
    else if (tid === '10001' || tid === '10002') { const v = scaleMoney(cnt); p.money = (Number(p.money ?? 0) || 0) + v; stats.money += v; }
    else if (tid === '10003' || tid === '10004') { const v = scaleGold(cnt); p.gold = (Number(p.gold ?? 0) || 0) + v; stats.gold += v; }
    else if (tid === '10023') { p.huanCoin = (Number(p.huanCoin ?? 0) || 0) + cnt; stats.huan += cnt; }
    else if (/^\d+$/.test(tid) && WALLET.has(tid)) { p.wallets = p.wallets && typeof p.wallets === 'object' ? p.wallets : {}; p.wallets[tid] = (Number(p.wallets[tid] ?? 0) || 0) + cnt; stats.wallet++; }
    else if (/^\d+$/.test(tid) && !KNOWN_ITEM.has(tid)) { stats.drop++; console.log('GRANT DROP-OFFLINE ' + (p.name ?? '-') + ' item=' + tid + ' n=' + cnt + ' src=' + src); }
    else {
      p.items = Array.isArray(p.items) ? p.items : [];
      const rec = p.items.find((it) => it.tempId === tid && Number(it.bag ?? 0) === 0);
      if (rec) rec.count = (Number(rec.count ?? 0) || 0) + cnt;
      else { const slot = p.items.reduce((m, it) => Math.max(m, Number(it.slot ?? -1) + 1), 0); p.items.push({ uuid: 'it-28c-' + src.replace(/[^a-z0-9]/gi, '') + '-' + tid, tempId: tid, count: cnt, bag: 0, slot, lock: 0 }); }
      stats.bagItems += cnt;
    }
  }
}
const world = JSON.parse(readFileSync(worldPath, 'utf8'));
const players = Array.isArray(world.players) ? world.players : Object.values(world.players ?? {});
let affected = 0;
const stats = { totalItems: 0, exp: 0, money: 0, gold: 0, huan: 0, wallet: 0, bagItems: 0, drop: 0 };
const cleanStats = { players: 0, flipsBefore: 0, flipsAfter: 0, bigClamped: 0 };
for (const p of players) {
  let touched = false;
  // ── AC-005 兑换补发 ──
  const wy = p.wyweve;
  if (wy && typeof wy === 'object' && wy.exchange && typeof wy.exchange === 'object') {
    const paidFloor = {}; // live 已付下限："id:累计件数" 取该 id 最大累计
    for (const k of Array.isArray(wy.paid28cExchange) ? wy.paid28cExchange : []) {
      const [pid, pc] = String(k).split(':');
      const n = Number(pc) || 0;
      if (pid && n > (paidFloor[pid] ?? 0)) paidFloor[pid] = n;
    }
    const done = (wy.migrated28cExchange && typeof wy.migrated28cExchange === 'object') ? wy.migrated28cExchange : {};
    for (const [id, gotRaw] of Object.entries(wy.exchange)) {
      const got = Math.max(0, Math.floor(Number(gotRaw) || 0));
      if (!got) continue;
      const floor = Math.max(paidFloor[id] ?? 0, Number(done[id] ?? 0) || 0);
      const due = got - floor;
      if (due <= 0) continue;
      const row = exchMap.get(String(id));
      if (!row) { console.log('EXCHANGE ROW MISSING player=' + (p.name ?? '-') + ' id=' + id + ' due=' + due); continue; }
      const items = parseItems(row.awards).map(([tid, c]) => [tid, c * due]);
      if (!items.length) continue;
      grantToPlayer(p, items, 'ac005-' + id, stats);
      done[id] = got;
      wy.migrated28cExchange = done;
      touched = true;
      console.log('AC005 BACKFILL player=' + (p.name ?? '-') + ' id=' + id + ' due=' + due + ' items=' + items.map(([t, c]) => t + 'x' + c).join(','));
    }
  }
  // ── AC-006 存档清洗（flips 以牌面为准，bigCount 钳到 [0, flips]）──
  const xs = p.xinshou;
  if (xs && typeof xs === 'object') {
    const flippedN = xs.flipped && typeof xs.flipped === 'object' ? Object.keys(xs.flipped).length : 0;
    const flipsBefore = Math.max(0, Math.floor(Number(xs.flips ?? 0) || 0));
    const flipsAfter = flippedN; // 本轮已翻张数；已 reset 轮次虚高（flipped 已清空但 flips 保留）无法区分，仅当 flipped 非空时清洗
    if (flipsBefore > flipsAfter && flippedN > 0) {
      xs.flips = flipsAfter;
      cleanStats.players++;
      cleanStats.flipsBefore += flipsBefore;
      cleanStats.flipsAfter += flipsAfter;
      touched = true;
      console.log('AC006 CLEAN player=' + (p.name ?? '-') + ' flips ' + flipsBefore + ' -> ' + flipsAfter);
    }
    if (xs.bigCount && typeof xs.bigCount === 'object') {
      const cap = Math.max(0, Math.floor(Number(xs.flips ?? 0) || 0));
      for (const [k, v] of Object.entries(xs.bigCount)) {
        const cur = Math.max(0, Math.floor(Number(v) || 0));
        if (cur > cap) { xs.bigCount[k] = cap; cleanStats.bigClamped++; touched = true; console.log('AC006 BIGCLAMP player=' + (p.name ?? '-') + ' big=' + k + ' ' + cur + ' -> ' + cap); }
      }
    }
  }
  if (touched) affected++;
}
console.log('CLEAN_NOTE AC-006: flips>flipped 且 flipped 为空（已 reset 轮次）无法区分真虚高，dry-run 仅报告不自动改；本批只在 flipped 非空时清洗。');
console.log('MODE ' + (apply ? 'APPLY' : 'DRY-RUN') + ' world=' + worldPath);
console.log('AFFECTED_PLAYERS ' + affected);
console.log('BACKFILL_STATS ' + JSON.stringify(stats));
console.log('CLEAN_STATS ' + JSON.stringify(cleanStats));
if (apply) { writeFileSync(worldPath, JSON.stringify(world)); console.log('WRITTEN ' + worldPath); }
