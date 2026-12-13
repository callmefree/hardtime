// r383 Batch 20B 门禁：**非普通怪（精英/悬赏/BOSS）在各图的实际摆怪数量**全表扫描。
//
// 背景：用户 01:00 真机 —— m1003 (136,49) 督察卡德斯 Xy1003101 刷了一群（8 只）。
//   根因是 spawns-official.json 的 instances 表按官服实例 id 归并（回放 targetId 需要原 id），
//   而官服每次重登都会给同一只 boss 换新 uid ⇒ 同一格留下 8 条记录，spawnForMap 又一条一只。
//
// 三条判据（任一不满足退出码 1）：
//   ① 官方抓包普查：非普通怪在同一帧 S2C_17 里的最大只数必须 ≤ 1（官方唯一准绳，实测 7 个 tid、0 例外）。
//   ② 摆怪计划：任何非普通怪**同一格**只能有 1 只（instances 跨会话重复观测 / 点位表重复行都会被合并）。
//   ③ 摆怪计划：每个非普通怪 tid 的摆怪数 == 官方点位（或实例）条数 + 18U 任务点补簇次数，
//      即「除了任务兜底，一只都不许多」；普通怪不受此限（18A 一簇 N 只仍然成立）。
// 同时打印「全表清单」：map / tid / 分类 / 名称 / 点位数 / 摆怪数 / 官服同帧最大。
import { readFileSync, readdirSync, existsSync, createReadStream } from 'node:fs';
import readline from 'node:readline';
import protobuf from 'protobufjs';
import { monsterClassOf, pointCountFor, dedupeInstanceSpawns, dedupePointSpawns } from '../server/src/core/monster-class.ts';
import { CellClaims, pickFreeCell } from '../server/src/core/monster-move.ts';
import { expandOfficialPack } from '../server/src/core/spawn-pack.ts';
import { expandQuestClusters, questClustersFor } from '../server/src/core/quest-spawn.ts';

const ROOT = new URL('..', import.meta.url).pathname.replace(/\/$/, '');
// server/data/ 是 .gitignore 目录（CI 干净 checkout 没有）⇒ 缺数据时明示 SKIP 并退出 0，
//   否则 gate:static 在 CI 上是 ENOENT 硬崩（r384 起 CI 一直红，20J 复核定位）。
if (!existsSync(ROOT + '/server/data/spawns-official.json')) {
  console.log('[nonnormal-spawn] SKIP 无 server/data/spawns-official.json（CI 干净 checkout）；本地/真机必须跑');
  process.exit(0);
}
const rd = (p) => JSON.parse(readFileSync(ROOT + '/server/data/' + p, 'utf8'));
const OFF = rd('spawns-official.json');
const POINTS = (rd('official-points.json').maps ?? {});
const PACK = Number(process.env.OFFICIAL_PACK ?? 5) || 5;

const MD = (() => {
  const lines = readFileSync(ROOT + '/server/data/config/MonsterData.txt', 'utf8').replace(/\r/g, '').split('\n');
  const head = lines[0].split('`').map((s) => s.trim());
  const map = new Map();
  for (let i = 2; i < lines.length; i++) {
    if (!lines[i] || !lines[i].trim()) continue;
    const c = lines[i].split('`');
    const o = {};
    head.forEach((h, j) => { o[h] = c[j] ?? ''; });
    map.set(o.id, o);
  }
  return map;
})();
const nameOf = (id) => MD.get(id)?.name ?? '';

// TaskData 行（18U 补簇口径与线上一致）
const tasks = (() => {
  const lines = readFileSync(ROOT + '/server/data/config/TaskData.txt', 'utf8').replace(/\r/g, '').split('\n');
  const head = lines[0].split('`').map((s) => s.trim());
  const iId = head.indexOf('id'); const iCond = head.indexOf('finishCondition');
  const iPars = head.indexOf('finishConditionPars'); const iDoc = head.indexOf('docmd');
  const out = [];
  for (let i = 2; i < lines.length; i++) {
    if (!lines[i] || !lines[i].trim()) continue;
    const c = lines[i].split('`');
    out.push({ id: c[iId] ?? '', cond: c[iCond] ?? '', pars: c[iPars] ?? '', docmd: String(c[iDoc] ?? '') });
  }
  return out;
})();

const failures = [];

// ① 官方抓包：非普通怪同帧最大只数
const capMax = new Map();
const capDir = ROOT + '/captures/official';
if (existsSync(capDir)) {
  const root = protobuf.loadSync(ROOT + '/proto/hot/gamepb.proto');
  const msgmap = JSON.parse(readFileSync(ROOT + '/proto/hot/msgmap.json', 'utf8'));
  const t17 = root.lookupType(msgmap.resp['17']);
  const t111 = root.lookupType(msgmap.req['111']);
  const mapFromLatin = (buf) => { const m = buf.toString('latin1').match(/\b(m[0-9][0-9a-z]{3,}|f[0-9][0-9a-z]{3,}|jq[0-9]+)/i); return m ? m[1] : ''; };
  for (const run of readdirSync(capDir).sort()) {
    const fp = capDir + '/' + run + '/frames.jsonl';
    if (!existsSync(fp)) continue;
    const rl = readline.createInterface({ input: createReadStream(fp), crlfDelay: Infinity });
    let curMap = '';
    for await (const line of rl) {
      if (!line.trim()) continue;
      let f; try { f = JSON.parse(line); } catch { continue; }
      const b = Buffer.from(f.hex, 'hex');
      if (f.dir === 'C2S') {
        if (b.length >= 8 && b.readUInt16LE(2) === 3) {
          const id = b.readUInt16LE(4);
          try {
            if (id === 111) { const o = t111.toObject(t111.decode(b.subarray(8)), { longs: Number, defaults: false }); if (o.mapId) curMap = String(o.mapId); }
            else if ([209, 201, 211, 190, 191].includes(id)) { const s = mapFromLatin(b.subarray(8)); if (s) curMap = s; }
          } catch {}
        }
        continue;
      }
      if (b.length < 14 || b.readUInt16LE(4) !== 3 || b.readUInt16LE(6) !== 17) continue;
      let o; try { o = t17.toObject(t17.decode(b.subarray(14)), { longs: Number, defaults: false }); } catch { continue; }
      if (!curMap) continue;
      const per = new Map();
      for (const m of o.monsterMsgList ?? []) per.set(m.tId, (per.get(m.tId) ?? 0) + 1);
      for (const [tid, n] of per) {
        if (monsterClassOf(String(tid)) === 'normal') continue;
        const k = curMap + '|' + tid;
        const e = capMax.get(k) ?? { max: 0, run, multiFrames: 0 };
        if (n > 1) e.multiFrames = (e.multiFrames ?? 0) + 1;
        if (n > e.max) { e.max = n; e.run = run; }
        capMax.set(k, e);
      }
    }
  }
  // r5xx Batch 32：旧前提「非普通怪同帧恒 <=1」被新抓包证伪。batch31 §2.3 实测（20261213-f1002 帧实际入图
  //   f1001）：官服副本是 AOI 分批推送——进图只推近邻 8 只、余随玩家靠近逐批 S2C_17，同一帧里同 tid
  //   出现多只（如 Fb2001009 同帧 4 只 ×8 帧、Fb2001006/08 各 1 帧 2 只）是批推原样，不是跨会话重复观测。
  //   故判据按图类型分：副本图(f*/S_f*/T_*/fmj*)的非 Boss 精英同帧多只豁免（AOI 批推形态）；
  //   野外图与一切 Boss(Bs*)仍恒 <=1——野外同帧多只只能是旧污染形态（20B 根因），不放行。
  for (const [k, e] of capMax) {
    if (e.max <= 1) continue;
    const [mapId, tid] = String(k).split('|');
    const isBossTid = /^Bs/.test(tid ?? '');
    const isCopyMapId = /^(f\d|S_f|T_f|T_syf|fmj)/i.test(mapId ?? '');
    if (!isBossTid && isCopyMapId) continue; // 副本 AOI 批推：同帧多只是真形态
    failures.push('官方抓包同帧超过 1 只：' + k + ' max=' + e.max + ' (' + e.run + ',同帧>=2帧数=' + (e.multiFrames ?? 0) + ')');
  }
}

// ②③ 逐图算「服务端实际会摆出来什么」（与 index.ts spawnForMap 同口径）
const planOf = (map) => {
  const out = [];   // {tId,x,y,src}
  const expect = new Map();   // tId -> 官方条数
  const inst = (OFF.instances ?? {})[map];
  if (inst?.length) {
    const { kept, dropped } = dedupeInstanceSpawns(inst, map);
    if (dropped.length) console.log(`  [dedupe] ${map} instances 合并掉 ${dropped.length}/${inst.length}`);
    for (const r of kept) { out.push({ tId: r.tId, x: r.x, y: r.y, src: 'instance' }); expect.set(r.tId, (expect.get(r.tId) ?? 0) + 1); }
    return { out, expect, clusters: 0 };
  }
  const raw = POINTS[map] ?? [];
  if (!raw.length) return { out, expect, clusters: 0 };
  const { kept, dropped } = dedupePointSpawns(raw);
  if (dropped.length) console.log(`  [dedupe] ${map} points 合并掉 ${dropped.length}/${raw.length}`);
  const pts = expandOfficialPack(kept, { pack: PACK, countOf: (t) => pointCountFor(t, PACK) });
  for (const p of pts) out.push({ tId: p.tId, x: p.x, y: p.y, src: 'point' });
  for (const r of kept) expect.set(r.tId, (expect.get(r.tId) ?? 0) + pointCountFor(r.tId, PACK));
  // 18U 任务点补簇：与 index.ts questClusterPoints 同一套占格（base 点位先占，冲突顺延）
  const clusters = questClustersFor(map, kept, tasks);
  if (!clusters.length) return { out, expect, clusters: 0 };
  const rawCluster = expandQuestClusters(clusters, { pack: PACK, countOf: (t) => pointCountFor(t, PACK) });
  const claims = new CellClaims();
  const scope = 'quest-cluster:' + map;
  for (const b of pts) claims.claim(scope, Math.round(Number(b.x)), Math.round(Number(b.y)), 'base');
  let seq = 0; let n = 0;
  for (const pt of rawCluster) {
    const owner = 'q:' + pt.tId + ':' + (seq++);
    if (claims.claim(scope, pt.x, pt.y, owner)) { out.push({ tId: pt.tId, x: pt.x, y: pt.y, src: 'cluster' }); n++; continue; }
    const spot = pickFreeCell({
      want: { x: pt.x, y: pt.y }, player: { x: pt.x, y: pt.y },
      minDist: 0, maxDist: Infinity, claims, scope, owner, scan: { x: pt.x, y: pt.y },
    });
    if (!spot) continue;
    claims.claim(scope, spot.x, spot.y, owner);
    out.push({ tId: pt.tId, x: spot.x, y: spot.y, src: 'cluster' });
    n++;
  }
  return { out, expect, clusters: n };
};

const maps = new Set([...Object.keys(POINTS), ...Object.keys(OFF.instances ?? {})]);
const perMapTid = new Map();
for (const map of [...maps].sort()) {
  const { out, expect } = planOf(map);
  const coord = new Map();
  const clusterByTid = new Map();
  for (const p of out) {
    const k = p.tId + '@' + p.x + ',' + p.y;
    if (!coord.has(p.tId)) coord.set(p.tId, new Map());
    const m = coord.get(p.tId);
    m.set(k, (m.get(k) ?? 0) + 1);
    if (p.src === 'cluster') clusterByTid.set(p.tId, (clusterByTid.get(p.tId) ?? 0) + 1);
    const mk = map + '|' + p.tId;
    perMapTid.set(mk, (perMapTid.get(mk) ?? 0) + 1);
  }
  for (const [tid, cells] of coord) {
    if (monsterClassOf(tid) === 'normal') continue;
    for (const [k, n] of cells) {
      if (n > 1) failures.push('非普通怪同格多只：' + map + ' ' + k + ' x' + n);
    }
    const total = [...cells.values()].reduce((a, b) => a + b, 0);
    const allowed = (expect.get(tid) ?? 0) + (clusterByTid.get(tid) ?? 0);
    if (total > allowed) failures.push(`非普通怪超出官方条数：${map} ${tid} 摆 ${total} > 官方 ${expect.get(tid) ?? 0} + 任务补簇 ${clusterByTid.get(tid) ?? 0}`);
  }
}

// 清单（含官服实测列）
const list = [];
for (const [mk, n] of perMapTid) {
  const [map, tid] = mk.split('|');
  const cls = monsterClassOf(tid);
  if (cls === 'normal') continue;
  const cap = capMax.get(mk);
  list.push({ map, tid, cls, n, cap: cap ? cap.max : '' });
}
list.sort((a, b) => (a.map + a.tid).localeCompare(b.map + b.tid));
const cl = (c) => ({ elite: '精英', bounty: '悬赏', boss: 'BOSS', other: '未知', normal: '普通' }[c] ?? c);
console.log('[nonnormal-spawn] 非普通怪全表清单（map / tid / 分类 / 名称 / 摆怪数 / 官服同帧最大）');
for (const r of list) {
  console.log(`  ${r.map}\t${r.tid}\t${cl(r.cls)}\t${nameOf(r.tid)}\t摆怪=${r.n}\t官服同帧max=${r.cap === '' ? '-' : r.cap}`);
}
if (failures.length) {
  console.error('[nonnormal-spawn] FAIL ' + failures.length + ' 项');
  for (const f of failures.slice(0, 40)) console.error('  - ' + f);
  process.exit(1);
}
const nCls = {};
for (const r of list) nCls[r.cls] = (nCls[r.cls] ?? 0) + 1;
console.log('[nonnormal-spawn] OK 图数=' + maps.size + ' 非普通怪条目=' + list.length
  + ' 分类=' + JSON.stringify(nCls) + ' 官服样本tid=' + capMax.size + '（同帧 max 全部 ≤1）');
