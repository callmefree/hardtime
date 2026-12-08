// tools/check-21e-buffskill-all.mjs — r398 21E：全职业自身 buff 技能隔离服端到端探针（修前/修后同一份）。
//
// 真机自动战斗形状（B）：C2S_111 { skillId: realId, targetId: 怪物, targetList: [自己] }。
// 19Q 探针形状（A）：targetId = 自己、targetList = [自己]。
// 修前 combat_scene/index.ts:2595 `if (!targets.some(id => monsters.has(id)))` 会把 B 形状的 S2C_112 全吃掉；
// 修后 `if (sbf && (sbf.selfBuff || !targets.some(...)))` 则不看目标都发。
//
// 客户端闸门逐字抽自 client-hot/SkillManager.ts 的 onBuffSkillUsed / buffSkillCanUse（同 check-b19q-buffskill.mjs），
// 喂服务端真发的 S2C_112 解码对象。每个 C2S_111 的 targetId 形状由脚本按 A/B 交替决定，
// S2C_112 add 帧按 skillUUID 归属到技能，再按「最近一次该技能 C2S_111 的形状」计入 A/B 统计。
//
// 用法（见 tools/run-21e-buffskill-all.sh）：
//   WORLD_FILE=<副本> node tools/check-21e-buffskill-all.mjs --seed       # 写 10 角色
//   PORT=9460 E2E_OUT=.../before.json node tools/check-21e-buffskill-all.mjs  # 跑探针
import WebSocket from 'ws';
import protobuf from 'protobufjs';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const HOST = process.env.HOST ?? '127.0.0.1';
const PORT = Number(process.env.PORT ?? 9460);
const ACC = 'acc21e';
const WINDOW_MS = Number(process.env.E2E_WINDOW_MS ?? 140000);
const OUT = process.env.E2E_OUT ?? '/workspace/.tmp/21e/e2e/before.json';
const SEP = String.fromCharCode(96);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ── 配置表：候选技能 = onlySpell=1 && duration>0 && duration>cd（按 base id 去重） ──
function readCandidates() {
  const lines = readFileSync(resolve(ROOT, 'server/data/config/SkillData.txt'), 'utf8').split('\n');
  const hdr = lines[0].replace(/\r$/, '').split(SEP);
  const I = Object.fromEntries(hdr.map((h, i) => [h, i]));
  const out = [];
  const seen = new Set();
  for (let i = 2; i < lines.length; i += 1) {
    const c = lines[i].replace(/\r$/, '').split(SEP);
    if (c.length < 5) continue;
    const id = String(c[I.id] ?? '').trim();
    if (!id || seen.has(id)) continue;
    const only = String(c[I.onlySpell] ?? '').trim();
    const cd = Number(c[I.cd]) || 0;
    const duration = Number(c[I.duration]) || 0;
    if (only !== '1' || !(duration > 0 && duration > cd)) continue;
    if (String(c[I.lv] ?? '').trim() !== '1') continue; // lv1 realId 行
    seen.add(id);
    out.push({
      vocation: Number(c[I.vocation]) || 0,
      skill: id,
      realId: String(c[I.realId] ?? '').trim(),
      cd, duration,
      name: String(c[I.name] ?? '').trim(),
    });
  }
  return out.filter((s) => s.vocation >= 1 && s.vocation <= 10 && s.realId)
    .sort((a, b) => a.vocation - b.vocation || Number(a.skill) - Number(b.skill));
}
const CANDIDATES = readCandidates();

// buffTid：用服务端同款 resolver 离线算（只读 core/skillbuff.ts）。
let buffTidOf = new Map();
try {
  const { buildBuffIndex, buildSkillIndex, resolveSkillBuff } = await import(resolve(ROOT, 'server/src/core/skillbuff.ts'));
  const buff = buildBuffIndex(readFileSync(resolve(ROOT, 'server/data/config/BuffData.txt'), 'utf8'));
  const skill = buildSkillIndex(readFileSync(resolve(ROOT, 'server/data/config/SkillData.txt'), 'utf8'));
  for (const s of CANDIDATES) {
    const res = resolveSkillBuff(s.realId, buff, skill);
    if (res?.tId) buffTidOf.set(s.skill, res.tId);
  }
} catch (e) { console.error('WARN buffTid resolver:', e.message); }

// ── --seed ─────────────────────────────────────────────────────────────
if (process.argv.includes('--seed')) {
  const worldFile = process.env.WORLD_FILE;
  if (!worldFile) { console.error('WORLD_FILE required'); process.exit(1); }
  const world = JSON.parse(readFileSync(worldFile, 'utf8'));
  const base = world.players[0];
  const byV = new Map();
  for (const s of CANDIDATES) {
    if (!byV.has(s.vocation)) byV.set(s.vocation, []);
    byV.get(s.vocation).push(s);
  }
  for (let voc = 1; voc <= 10; voc += 1) {
    const id = 'acc21e_v' + voc;
    const p = {
      ...structuredClone(base),
      accountId: ACC, name: '21E_V' + voc, vocation: voc, id,
      lv: 60, exp: 0, mapId: 'm1001', mapX: 50, mapY: 29,
      hp: 1000000, mp: 1000000,
      skills: (byV.get(voc) ?? []).map((s) => ({ id: s.skill, lv: 1 })),
      skillCd: {}, items: [], tasks: {}, acceptable: [], doneTasks: [],
      createdAt: Date.now(), lastDeath: undefined,
    };
    const idx = world.players.findIndex((x) => x.id === id);
    if (idx >= 0) world.players[idx] = p; else world.players.push(p);
  }
  writeFileSync(worldFile, JSON.stringify(world, null, 2));
  console.log(`SEED_OK world=${worldFile} candidates=${CANDIDATES.length} players=${world.players.length}`);
  process.exit(0);
}

// ── protobuf / 帧工具 ──────────────────────────────────────────────────
const root = protobuf.loadSync(resolve(ROOT, 'proto/hot/gamepb.proto'));
const msgmap = JSON.parse(readFileSync(resolve(ROOT, 'proto/hot/msgmap.json'), 'utf8'));
const T = (mid, dir) => { const n = msgmap[dir]?.[String(mid)]; return n ? root.lookupType(n) : null; };
const enc = (mid, o) => { const t = T(mid, 'req'); return t && o ? Buffer.from(t.encode(t.fromObject(o)).finish()) : Buffer.alloc(0); };
const dec = (mid, buf) => { const t = T(mid, 'resp'); return t && buf.length ? t.toObject(t.decode(buf), { longs: Number, defaults: false }) : {}; };

// ── 客户端真 JS 闸门 ───────────────────────────────────────────────────
function extractFn(src, name) {
  const pat = new RegExp('(?<![.\\w$])' + name + '\\s*\\(', 'g');
  let m;
  while ((m = pat.exec(src))) {
    const start = src.indexOf('{', m.index + m[0].length);
    if (start < 0) continue;
    let depth = 0; let i = start;
    for (; i < src.length; i += 1) {
      const c = src[i];
      if (c === '{') depth += 1;
      else if (c === '}') { depth -= 1; if (depth === 0) break; }
    }
    if (depth !== 0) continue;
    return { head: src.slice(m.index, start).trim(), body: src.slice(start, i + 1) };
  }
  throw new Error('client fn not found: ' + name);
}
function compileFn(src, name, deps, ctx) {
  const { head, body } = extractFn(src, name);
  const params = head.slice(head.indexOf('(') + 1, head.lastIndexOf(')')).trim();
  const names = Object.keys(deps);
  const maker = new Function(...names, 'return function ' + name + '(' + params + ')' + body + ';');
  const fn = maker(...names.map((k) => deps[k]));
  return ctx ? fn.bind(ctx) : fn;
}
const CLIENT_SRC = readFileSync(resolve(ROOT, 'client-hot/SkillManager.ts'), 'utf8');

class Client {
  constructor(voc) {
    this.voc = voc; this.frames = []; this.seen = 0; this.uuid = 1;
    this.ws = new WebSocket('ws://' + HOST + ':' + PORT + '/');
    this.ws.on('message', (raw) => {
      const b = Buffer.from(raw);
      if (b.length < 14) return;
      const id = b.readUInt16LE(6);
      let d = {}; try { d = dec(id, b.subarray(14)); } catch { /* ignore */ }
      this.frames.push({ t: Date.now(), id, d });
    });
  }
  ready() { return new Promise((res, rej) => { this.ws.once('open', res); this.ws.once('error', rej); }); }
  send(mid, o) {
    const body = enc(mid, o);
    const f = Buffer.alloc(8 + body.length);
    f.writeInt16LE(body.length + 6, 0); f.writeInt16LE(3, 2); f.writeInt16LE(mid, 4);
    f.writeInt16LE((this.uuid = (this.uuid + 1) & 0xffff), 6); body.copy(f, 8);
    this.ws.send(f);
  }
  close() { try { this.ws.close(); } catch { /* ignore */ } }
  drain() { const out = this.frames.slice(this.seen); this.seen = this.frames.length; return out; }
}
const median = (arr) => {
  if (!arr.length) return null;
  const s = [...arr].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)];
};
const gaps = (arr) => { const g = []; for (let i = 1; i < arr.length; i += 1) g.push(arr[i] - arr[i - 1]); return g; };

// ── 主流程：10 角色并发登录 ────────────────────────────────────────────
const clients = [];
for (let voc = 1; voc <= 10; voc += 1) clients.push(new Client(voc));
await Promise.all(clients.map((c) => c.ready()));
for (const c of clients) c.send(1, { accId: ACC });
await sleep(700);
const roleIds = new Map();
for (const c of clients) {
  const mine = (c.frames.filter((f) => f.id === 1).pop()?.d?.players ?? []).filter((p) => Number(p.vocation) === c.voc);
  if (!mine.length) { console.error(`FATAL voc${c.voc}: C2S_1 未返回角色`); process.exit(1); }
  roleIds.set(c.voc, String(mine[0].id));
  c.send(3, { str: String(mine[0].id) });
}
await sleep(500);
for (const c of clients) { c.send(7, {}); c.send(201, { strValue: 'm1001', intValue: 50, intValue2: 29 }); }
await sleep(2600);

// 真实怪物 id（从 S2C_17，不硬编）
const monsterIdOf = new Map();
for (const c of clients) {
  let found = null;
  for (const f of c.frames) {
    if (f.id !== 17 || !f.d) continue;
    for (const m of f.d.monsterMsgList ?? []) {
      const id = String(m?.id ?? '').trim();
      const tid = String(m?.tId ?? '').trim();
      if (!id || id === roleIds.get(c.voc)) continue;
      if (tid && (m.curHp != null || m.maxHp != null) && !/^p/.test(id)) { found = id; break; }
    }
    if (found) break;
  }
  if (!found) {
    console.error(`FATAL voc${c.voc}: S2C_17 未发现怪物`);
    console.error('  samples:', JSON.stringify(c.frames.filter((f) => f.id === 17).slice(0, 1).map((f) => f.d)).slice(0, 300));
    process.exit(1);
  }
  monsterIdOf.set(c.voc, found);
}
console.log('E2E monster ids:', JSON.stringify(Object.fromEntries(monsterIdOf)));

// 每客户端装客户端真 JS 闸门（skillInfo 只取本职业候选技能）
for (const c of clients) {
  const info = Object.create(null);
  for (const s of CANDIDATES.filter((x) => x.vocation === c.voc)) {
    info[s.skill] = { id: Number(s.skill), model: { id: Number(s.skill), onlySpell: '1', cd: s.cd, duration: s.duration } };
  }
  const clock = { svrCurTime: Date.now() };
  const SELF_ID = roleIds.get(c.voc);
  const deps = {
    I: { instance: { getThing: (id) => (String(id) === SELF_ID ? { type: 999 } : null) } },
    p: { THING_SELF: 999 },
    O: { getSkill: (id) => info[String(id)], getInstance: () => ({ updatePrioritySkill: () => {} }) },
    x: clock,
    M: { getData: () => ({ buffSkill: '' }) },
    E: { BuffData: 'BuffData' },
    C: { playerData: { autoSkillList: Object.keys(info).map(Number) } },
  };
  c.clock = clock;
  c.client = { buffSkillId: new Map() };
  c.client.onBuffSkillUsed = compileFn(CLIENT_SRC, 'onBuffSkillUsed', deps, c.client);
  c.client.buffSkillCanUse = compileFn(CLIENT_SRC, 'buffSkillCanUse', deps, c.client);
  c.nextAt = new Map(); // skill -> 下次可放时间（CD）
  c.lastShape = new Map(); // skill -> 'A'|'B'（最近一次 C2S 形状）
  c.castCount = new Map(); // skill:shape -> C2S 次数
  c.castRecords = new Map(); // skill -> [{t, shape}]（帧归属：最近一次 ≤2s 前的施法）
}

// 统计：key = voc:skill:shape -> add 帧时间戳数组
const stats = new Map();
for (const s of CANDIDATES) for (const shape of ['A', 'B']) stats.set(`${s.vocation}:${s.skill}:${shape}`, []);
const castCounts = new Map();
for (const s of CANDIDATES) for (const shape of ['A', 'B']) castCounts.set(`${s.vocation}:${s.skill}:${shape}`, 0);

// ── 自动战斗循环：每技能按 CD 到点就放，形状 A/B 交替 ──────────────────
const byVoc = new Map();
for (const s of CANDIDATES) { if (!byVoc.has(s.vocation)) byVoc.set(s.vocation, []); byVoc.get(s.vocation).push(s); }
const t0 = Date.now();
let tick = 0;
let currentShape = 'A';
const HALF = WINDOW_MS / 2;
while (Date.now() - t0 < WINDOW_MS) {
  for (const c of clients) {
    // 收帧：S2C_112 喂客户端真 JS；add 帧按 skillUUID → skill，形状 = 最近一次该技能的 C2S 形状
    for (const f of c.drain()) {
      if (f.id !== 112) continue;
      c.clock.svrCurTime = f.t;
      const buffs = f.d?.buffs ?? [];
      if (buffs.some((b) => String(b.releaserId ?? '') === roleIds.get(c.voc))) {
        c.client.onBuffSkillUsed(f.d);
      }
      for (const b of buffs) {
        const su = String(b.skillUUID ?? '');
        const cand = (byVoc.get(c.voc) ?? []).find((s) => s.realId === su);
        if (!cand || Number(b.type) === 1) continue;
        const recs = c.castRecords.get(cand.skill) ?? [];
        let shape = currentShape;
        for (let i = recs.length - 1; i >= 0; i -= 1) {
          if (f.t - recs[i].t <= 2000) { shape = recs[i].shape; break; }
        }
        stats.get(`${c.voc}:${cand.skill}:${shape}`)?.push(f.t);
      }
    }
    // 施法：每个候选技能独立 CD 闸门 + 客户端真闸门
    const now = Date.now();
    c.clock.svrCurTime = now;
    for (const s of byVoc.get(c.voc) ?? []) {
      if (now < (c.nextAt.get(s.skill) ?? 0)) continue;
      if (!c.client.buffSkillCanUse(Number(s.skill))) continue;
      const shape = currentShape;
      const SELF = roleIds.get(c.voc);
      const MOB = monsterIdOf.get(c.voc);
      c.send(111, {
        skillId: s.realId, attackSpeed: 3,
        selfX: 8850, selfY: 570, releaseX: 8850, releaseY: 570, targetX: 8850, targetY: 570, dir: 6,
        mapId: 'm1001', targetId: shape === 'A' ? SELF : MOB, targetList: [SELF],
        startSing: -1, castingTime: 0,
      });
      if (!c.castRecords.has(s.skill)) c.castRecords.set(s.skill, []);
      c.castRecords.get(s.skill).push({ t: now, shape });
      c.lastShape.set(s.skill, shape);
      c.castCount.set(`${c.voc}:${s.skill}:${shape}`, (c.castCount.get(`${c.voc}:${s.skill}:${shape}`) ?? 0) + 1);
      castCounts.set(`${c.voc}:${s.skill}:${shape}`, (castCounts.get(`${c.voc}:${s.skill}:${shape}`) ?? 0) + 1);
      c.nextAt.set(s.skill, now + s.cd);
    }
  }
  tick += 1;
  await sleep(12); // 每轮让出事件循环，保证 WS 收帧（S2C_112）及时到齐
  if (tick % 100 === 0) {
    const el = ((Date.now() - t0) / 1000).toFixed(0);
    console.log(`E2E progress ${el}/${(WINDOW_MS / 1000).toFixed(0)}s shape=${currentShape}`);
  }
  // 半程切换形状：清掉所有客户端闸门 + CD 台账，让 B 形状从干净状态开始（模拟真机重登）
  if (currentShape === 'A' && Date.now() - t0 >= HALF) {
    currentShape = 'B';
    for (const cl of clients) {
      cl.client.buffSkillId.clear();
      cl.nextAt.clear();
      cl.lastShape.clear();
    }
    console.log(`E2E phase switch to shape B at ${((Date.now()-t0)/1000).toFixed(0)}s`);
  }
}
for (const c of clients) c.close();

// ── 输出 ───────────────────────────────────────────────────────────────
const rows = CANDIDATES.map((s) => {
  const a = stats.get(`${s.vocation}:${s.skill}:A`) ?? [];
  const b = stats.get(`${s.vocation}:${s.skill}:B`) ?? [];
  return {
    vocation: s.vocation, skill: s.skill, realId: s.realId,
    tId: buffTidOf.get(s.skill) ?? null,
    cd: s.cd, duration: s.duration,
    shapeA_add: a.length, shapeA_median_gap: median(gaps(a)),
    shapeB_add: b.length, shapeB_median_gap: median(gaps(b)),
    shapeA_casts: ccast(s.vocation, s.skill, 'A'),
    shapeB_casts: ccast(s.vocation, s.skill, 'B'),
  };
});
function ccast(voc, skill, shape) { return castCounts.get(`${voc}:${skill}:${shape}`) ?? 0; }
mkdirSync(dirname(OUT), { recursive: true });
writeFileSync(OUT, JSON.stringify(rows, null, 2));

const md = [
  '| vocation | skill | realId | tId | cd | duration | A_add | A_gap(ms) | B_add | B_gap(ms) | casts A/B |',
  '|---|---|---|---|---:|---:|---:|---:|---:|---:|---:|',
  ...rows.map((r) => `| ${r.vocation} | ${r.skill} | ${r.realId} | ${r.tId ?? '-'} | ${r.cd} | ${r.duration} | ${r.shapeA_add} | ${r.shapeA_median_gap ?? '-'} | ${r.shapeB_add} | ${r.shapeB_median_gap ?? '-'} | ${r.shapeA_casts}/${r.shapeB_casts} |`),
].join('\n');
console.log('=== 21E BUFFSKILL (shape A=self, shape B=monster) ===');
console.log(md);
console.log('E2E_OUT=' + OUT);
process.exit(0);
