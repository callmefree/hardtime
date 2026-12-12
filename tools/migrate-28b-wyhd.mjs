// tools/migrate-28b-wyhd.mjs — batch28b AC-001~004 历史补发（WYHD 只记台账不发奖的历史台账补发）
//
// 背景：1577/1581/1582/1583 在 batch28b 修复前只写 p.wyhd 台账（pass/daily/dailyWeek/adv）
// 不发奖。玩家历史已领档位需按配置表补发：
//   1577 pass「track:id」→ WYHDPassData.rewards（track=0）/ superRewards（track=1）
//   1581 daily 任务 id → WYHDDailyDayData.awards
//   1582 dailyWeek=true → 全部 WYHDDailyWeekData.rewards（一次性，幂等门槛同 helper）
//   1583 adv 冒险 id → WYHDAdventureData.awards + normalAward（章节行口径同 wyhd.ts）
//
// 发放分流（同共享 grant 口径 core/grant.ts KIND + rates 缩放）：
//   10010 → exp += n（无等级上限钳制，补发脚本口径；live 走 applyExp）
//   10001/10002 → money += scaleGoldMoney(n)；10003/10004 → gold += scaleGold(n)
//   10023 → huanCoin += n
//   10011.. 声望 / 11002 贡献 / 10201·10202 等钱包类 → p.wallets[tid] += n
//   其余 id → p.items 堆叠入包（同 tempId+bag0 有记录则 +count，否则新格 slot=max+1）
//   纯数字且 ItemData 查不到（getItem 未知）不入包（同 live GRANT DROP 口径），仅计数告警。
//   说明：live grantSignItems 对 money/gold 走 scaleGoldMoney/scaleGold（rates）；
//   本脚本默认 rates=1（无配置覆盖时原值）。如需覆盖，设 BATCH28B_MONEY_RATE/BATCH28B_GOLD_RATE。
//
// 幂等：补发后写入 p.wyhd.migrated28b* 标记（pass/daily/adv 数组 + dailyWeek 布尔）；
// 已有标记的键跳过。live 新领者带 paid28b* 标记（helper 落盘）同样跳过，防双发。
// 默认 dry-run；--apply 才写文件；--world <path> 指定 world.json；
// --in-place 与 --apply 等价（就地写回 --world 指定文件，默认即该行为）。
// 配置表缺失（CI gitignored）→ 打印 CONFIG_MISSING 并以退出码 2 结束（拒跑，防误判 0 人）。
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';

const args = process.argv.slice(2);
const apply = args.includes('--apply') || args.includes('--in-place');
const worldIdx = args.indexOf('--world');
const worldPath = resolve(worldIdx >= 0 && args[worldIdx + 1] ? args[worldIdx + 1] : 'server/data/world.json');

const MONEY_RATE = Number(process.env.BATCH28B_MONEY_RATE ?? 1) || 1;
const GOLD_RATE = Number(process.env.BATCH28B_GOLD_RATE ?? 1) || 1;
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

const passRows = readTable('WYHDPassData');
const dailyRows = readTable('WYHDDailyDayData');
const weekRows = readTable('WYHDDailyWeekData');
const advRows = readTable('WYHDAdventureData');
if (!passRows || !dailyRows || !weekRows || !advRows) {
  console.log('CONFIG_MISSING: WYHD 配置表不存在（gitignored），拒跑补发');
  process.exit(2);
}
const passMap = new Map(passRows.map((r) => [String(r.id), r]));
const dailyMap = new Map(dailyRows.map((r) => [String(r.id), r]));
const advMap = new Map(advRows.map((r) => [String(r.id), r]));
const weekItems = weekRows.flatMap((r) => parseItems(r.rewards));

// 玩家级发放（p：world.json 玩家记录；items：[[tid,n],...]，来源标签 src）
function grantToPlayer(p, items, src, stats) {
  for (const [tidRaw, n] of items) {
    const tid = String(tidRaw).trim();
    const cnt = Math.max(0, Math.floor(Number(n) || 0));
    if (!cnt) continue;
    stats.totalItems++;
    stats.bySrc[src] = (stats.bySrc[src] ?? 0) + 1;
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
      else { const slot = p.items.reduce((m, it) => Math.max(m, Number(it.slot ?? -1) + 1), 0); p.items.push({ uuid: 'it-28b-' + src.replace(/[^a-z0-9]/gi, '') + '-' + tid, tempId: tid, count: cnt, bag: 0, slot, lock: 0 }); }
      stats.bagItems += cnt;
    }
  }
}
const WALLET = new Set(['10011','10012','10013','10014','10015','10018','10019','10020','10054','10055','10056','10057','11002','10201','10202','10017','10034','10036','10037','10039','10040','10060','10061','10062','10065','11004','11005']);
// ItemData 已知纯数字道具白名单由调用方构建（见下方 KNOWN_ITEM 初始化）。
let KNOWN_ITEM = new Set();
try {
  const ip = resolve('server/data/config/ItemData.txt');
  if (existsSync(ip)) {
    const lines = readFileSync(ip, 'utf8').replace(/\r\n/g, '\n').split('\n').filter(Boolean);
    const head = (lines[0] ?? '').split('`');
    const idIdx = head.indexOf('tempId'); // ItemData 首列为 tempId（非 id）
    for (const line of lines.slice(2)) { const id = (line.split('`')[idIdx] ?? '').trim(); if (id) KNOWN_ITEM.add(id); }
  }
} catch { KNOWN_ITEM = new Set(); }

const world = JSON.parse(readFileSync(worldPath, 'utf8'));
const players = Array.isArray(world.players) ? world.players : Object.values(world.players ?? {});
let affected = 0;
const stats = { totalItems: 0, money: 0, gold: 0, exp: 0, huan: 0, wallet: 0, bagItems: 0, drop: 0, bySrc: {} };

for (const p of players) {
  const st = p?.wyhd;
  if (!st || typeof st !== 'object') continue;
  const donePass = new Set(Array.isArray(st.migrated28bPass) ? st.migrated28bPass : []);
  const paidPass = new Set(Array.isArray(st.paid28bPass) ? st.paid28bPass : []);
  const doneDaily = new Set(Array.isArray(st.migrated28bDaily) ? st.migrated28bDaily : []);
  const paidDaily = new Set(Array.isArray(st.paid28bDaily) ? st.paid28bDaily : []);
  const doneAdv = new Set(Array.isArray(st.migrated28bAdv) ? st.migrated28bAdv : []);
  const paidAdv = new Set(Array.isArray(st.paid28bAdv) ? st.paid28bAdv : []);
  const doneWeek = st.migrated28bDailyWeek === true || st.paid28bDailyWeek === true;
  const grants = []; // [tid, cnt, src]
  const markPass = [], markDaily = [], markAdv = [];
  let markWeek = false;

  for (const key of Array.isArray(st.pass) ? st.pass : []) {
    const ks = String(key);
    if (donePass.has(ks) || paidPass.has(ks)) continue;
    const [trackRaw, idRaw] = ks.split(':');
    const row = passMap.get(String(idRaw ?? ''));
    if (!row) continue;
    const items = parseItems(String(trackRaw) === '1' ? row.superRewards : row.rewards);
    for (const [tid, n] of items) grants.push([tid, n, 'AC-001:pass:' + ks]);
    markPass.push(ks);
  }
  for (const idRaw of Array.isArray(st.daily) ? st.daily : []) {
    const id = String(idRaw);
    if (doneDaily.has(id) || paidDaily.has(id)) continue;
    const row = dailyMap.get(id);
    if (!row) continue;
    for (const [tid, n] of parseItems(row.awards)) grants.push([tid, n, 'AC-002:daily:' + id]);
    markDaily.push(id);
  }
  if (st.dailyWeek === true && !doneWeek) {
    for (const [tid, n] of weekItems) grants.push([tid, n, 'AC-003:dailyWeek']);
    markWeek = true;
  }
  for (const idRaw of Array.isArray(st.adv) ? st.adv : []) {
    const id = String(idRaw);
    if (doneAdv.has(id) || paidAdv.has(id)) continue;
    const row = advMap.get(id);
    if (!row) continue;
    for (const [tid, n] of [...parseItems(row.awards), ...parseItems(row.normalAward)]) grants.push([tid, n, 'AC-004:adv:' + id]);
    markAdv.push(id);
  }
  const hasWork = grants.length > 0 || markPass.length || markDaily.length || markAdv.length || markWeek;
  if (!hasWork) continue;
  affected++;
  console.log(`[${apply ? 'APPLY' : 'DRY-RUN'}] player=${p.name ?? p.uid ?? p.id} grants=${JSON.stringify(grants)} marks=pass:${markPass.join(',')} daily:${markDaily.join(',')} adv:${markAdv.join(',')} week:${markWeek}`);
  if (apply) {
    const bySrcItems = new Map();
    for (const [tid, n, src] of grants) { if (!bySrcItems.has(src)) bySrcItems.set(src, []); bySrcItems.get(src).push([tid, n]); }
    for (const [src, items] of bySrcItems) grantToPlayer(p, items, src.split(':')[0], stats);
    if (markPass.length) st.migrated28bPass = [...new Set([...donePass, ...markPass])];
    if (markDaily.length) st.migrated28bDaily = [...new Set([...doneDaily, ...markDaily])];
    if (markAdv.length) st.migrated28bAdv = [...new Set([...doneAdv, ...markAdv])];
    if (markWeek) st.migrated28bDailyWeek = true;
  } else {
    for (const [tid, n, src] of grants) { stats.totalItems++; stats.bySrc[src.split(':')[0]] = (stats.bySrc[src.split(':')[0]] ?? 0) + 1; stats._dryMoney = (stats._dryMoney ?? 0) + (tid === '10001' || tid === '10002' ? scaleMoney(n) : 0); stats._dryGold = (stats._dryGold ?? 0) + (tid === '10003' || tid === '10004' ? scaleGold(n) : 0); }
  }
}

console.log(`mode=${apply ? 'apply' : 'dry-run'} players=${players.length} affected=${affected} stats=${JSON.stringify(stats)}`);
if (apply && affected > 0) writeFileSync(worldPath, JSON.stringify(world, null, 2));
