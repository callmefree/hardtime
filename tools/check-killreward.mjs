#!/usr/bin/env node
import { readHandlerTables } from './lib/server-src.mjs';
/**
 * r316 Stage 1 门禁：野外收益（经验 / 绑金）口径 + 「野外击杀与托管 406/407 同源」。
 *
 * 两种模式：
 *   node tools/check-killreward.mjs --unit          # 离线：纯函数 + 表 + 静态接线（不需要服务）
 *   PORT=9332 node tools/check-killreward.mjs       # e2e：真杀两只怪（需要服务端，见 run-killreward-e2e.sh）
 *
 * 为什么三种判据都要有（缺一条就会自欺）：
 *   1. **纯函数**：`expGain` 现在必须与玩家等级/怪等级**无关**。旧公式 `1+diff/15` 夹在 [0.25,2]，
 *      玩家 lv16 打 lv9 的 `Mb1003001` 只发 6（官服同怪恒 13），这是本轮要修的根因。
 *   2. **表**：`drops.json` 的 money 必须是恒 1/杀（官服四样本 1.009~1.0139 且与怪物等级无关），
 *      并且池子里每个 tempId 都要存在于当前 `ItemData∪EquipsData` —— 这条同时是 Stage 2 的硬约束，
 *      提前钉在这里，免得等 Stage 2 改池子时掉出缺表道具。
 *   3. **静态接线**：`S2C_406` 的收益必须来自**同一份** `gain` / `roll.money`，不允许另算一套。
 *      e2e 再用真帧把这条跑实（406 文案 `10010,<exp>;10002,<money>` 与 111/18 逐字相同）。
 */
import { readFileSync, existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import protobuf from 'protobufjs';
import WebSocket from 'ws';

const UNIT = process.argv.includes('--unit');
const PORT = Number(process.env.PORT ?? 9332);
const HOST = process.env.HOST ?? '127.0.0.1';
const ACC = process.env.ACC ?? 'test1';
const ROLE = process.env.ROLE ?? 'pmwfpcy8646b';

const checks = [];
const ck = (name, cond, extra = '') => checks.push([name, !!cond, extra]);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** 读 `server/data/config/*.txt`（` 分隔，第 1 行表头，第 2 行注释，第 3 行起数据）。 */
function readTable(name) {
  const p = `server/data/config/${name}.txt`;
  if (!existsSync(p)) return [];
  const lines = readFileSync(p, 'utf8').replace(/\r\n/g, '\n').split('\n');
  const hdr = lines[0].split('`');
  const out = [];
  for (let i = 2; i < lines.length; i++) {
    if (!lines[i]) continue;
    const c = lines[i].split('`');
    if (!c[0]) continue;
    const row = {};
    for (let j = 0; j < hdr.length; j++) row[hdr[j]] = c[j] ?? '';
    out.push(row);
  }
  return out;
}

const monOf = new Map(readTable('MonsterData').map((r) => [String(r.id), r]));
/** 掉落池/ lootId 里允许出现的全部 id（ItemData ∪ EquipsData，与 tools/fit-config.py 同口径）。
 *  注意两张表的主键列名是 `tempId`（不是 `id`），按 `tempId ?? id` 取。 */
const idOf = (r) => String(r.tempId ?? r.id ?? '');
const KNOWN_IDS = new Set([...readTable('ItemData').map(idOf), ...readTable('EquipsData').map(idOf)]);

/* ══════════════════ 1) 纯函数：expGain ══════════════════ */
async function unitExp() {
  // `server/src/*.ts` 只能靠 Node 的 type-stripping 直接 import：缺 flag 时给出可执行的提示，
  // 而不是甩一个 ERR_UNKNOWN_FILE_EXTENSION。
  let progress;
  try {
    progress = await import('../server/src/core/progress.ts');
  } catch (e) {
    console.error(`FAIL 无法 import server/src/core/progress.ts（${e?.code ?? e}）\n` +
      '      --unit 模式需要 Node 的 type-stripping：node --experimental-strip-types tools/check-killreward.mjs --unit');
    process.exit(2);
  }
  const { expGain } = progress;
  const m1 = monOf.get('Mb1003001'); // lv9 / exp12（官服 3021 杀恒 13）
  const m25 = monOf.get('Mb1003025'); // lv4 / exp6（官服 4346 杀恒 7）
  ck('表：Mb1003001 lv9 exp12', m1?.lv === '9' && m1?.exp === '12', `${m1?.lv}/${m1?.exp}`);
  ck('表：Mb1003025 lv4 exp6', m25?.lv === '4' && m25?.exp === '6', `${m25?.lv}/${m25?.exp}`);

  // 官服关键两点：单杀经验 == 表值（不吃等级差），且与玩家等级无关。
  ck('expGain(lv16 → 怪lv9) = 12（旧公式给 6，官服 13）', expGain(16, 9, 12) === 12, String(expGain(16, 9, 12)));
  ck('expGain(lv1 → 怪lv9) = 12（旧公式给 18 的越级加成已去除）', expGain(1, 9, 12) === 12, String(expGain(1, 9, 12)));
  ck('expGain(lv20 → 怪lv4) = 6（旧公式 0.25 惩罚给 2）', expGain(20, 4, 6) === 6, String(expGain(20, 4, 6)));
  ck('expGain(lv1 → 怪lv4) = 6', expGain(1, 4, 6) === 6, String(expGain(1, 4, 6)));
  // 等级无关性：同一只怪、任何玩家等级，结果唯一。
  const vals = new Set([1, 5, 9, 16, 50, 120, 300].map((lv) => expGain(lv, 9, 12)));
  ck('expGain 与玩家等级无关（7 档等级同一结果）', vals.size === 1 && vals.has(12), [...vals].join(','));
  const valsM = new Set([1, 4, 9, 99].map((lv) => expGain(lv, lv, 6)));
  ck('expGain 与怪等级无关（同表值同结果）', valsM.size === 1 && valsM.has(6), [...valsM].join(','));
  // 兜底：表值 0/缺省不能发 0（任务链与升级依赖 gain>0）。
  ck('expGain(_, _, 0) = 1（下限兜底保留）', expGain(10, 10, 0) === 1, String(expGain(10, 10, 0)));
  ck('expGain 单调不减于 baseExp', [1, 3, 12, 400].every((b, i, a) => i === 0 || expGain(9, 9, b) >= expGain(9, 9, a[i - 1])));
  // 升级链路本身未改（applyExp 的连续升级仍工作）。
  const { applyExp, maxExpOf } = progress;
  const p = { lv: 1, exp: 0 };
  const need = maxExpOf(1) + maxExpOf(2) + 3;
  const r = applyExp(p, need);
  ck('applyExp 连升 2 级仍工作（升级链路未受影响）', r.leveled && r.lv === 3 && r.exp === 3, `lv=${r.lv} exp=${r.exp} need=${need}`);
}

/* ══════════════════ 2) 表：drops.json 的 money 与池子合法性 ══════════════════ */
function unitDrops() {
  const d = JSON.parse(readFileSync('server/data/drops.json', 'utf8'));
  const rows = [['default', d.default], ...Object.entries(d.byMonster ?? {})];
  const badMoney = rows.filter(([, v]) => !(Array.isArray(v.money) && v.money[0] === 1 && v.money[1] === 1));
  ck(`drops.json 全部 ${rows.length} 条 money 恒 [1,1]（官服 1/杀口径）`, badMoney.length === 0,
    badMoney.slice(0, 3).map(([k, v]) => `${k}=${JSON.stringify(v.money)}`).join(' '));

  const pool = rows.flatMap(([k, v]) => (v.pool ?? []).map((p) => [k, p.tempId]));
  const missing = pool.filter(([, t]) => !KNOWN_IDS.has(String(t)));
  ck(`drops.json 池子 ${pool.length} 个 tempId 全部存在于 ItemData∪EquipsData`, missing.length === 0,
    missing.slice(0, 4).map(([k, t]) => `${k}:${t}`).join(' '));

  // Stage 2 前置硬约束：由 MonsterData.lootId 反解出的道具 id 也必须在表里，否则 Stage 2 一接
  // lootId 池就会掉出「客户端查不到」的空道具。
  const emb = [];
  for (const [tid, row] of monOf) {
    const ids = String(row.lootId ?? '').match(/[IE][0-9]+/g) ?? [];
    if (ids.length) emb.push([tid, ids]);
  }
  const embMissing = emb.flatMap(([tid, ids]) => ids.filter((t) => !KNOWN_IDS.has(t)).map((t) => `${tid}:${t}`));
  ck(`MonsterData.lootId 内嵌的 ${emb.reduce((n, [, ids]) => n + ids.length, 0)} 个 id 全部在 ItemData∪EquipsData`,
    embMissing.length === 0, embMissing.slice(0, 4).join(' '));
  for (const tid of ['Mb1003001', 'Mb1003025']) {
    const ids = String(monOf.get(tid)?.lootId ?? '').match(/[IE][0-9]+/g) ?? [];
    ck(`${tid} 的 lootId 道具可解析且合法`, ids.length > 0 && ids.every((t) => KNOWN_IDS.has(t)), `${monOf.get(tid)?.lootId} -> ${ids.join(',')}`);
  }
}

/* ══════════════════ 3) 静态：406/407 与野外击杀同源 ══════════════════ */
function unitWiring() {
  const idx = readHandlerTables();
  // 只取「调用」，排除函数声明（声明里有类型标注 `ctx: Ctx`）。
  const calls = (idx.match(/tuoguanKillReport\([^):]*\)/g) ?? []);
  ck('tuoguanKillReport 只有 1 个调用点', calls.length === 1, calls.join(' | '));
  ck('406 用的是击杀结算的同一份 gain / roll.money / roll.items',
    calls[0] === 'tuoguanKillReport(ctx, m.tId, gain, roll.money, roll.items)', calls[0] ?? '(none)');
  // expGain 只允许在击杀结算处被调用一次（多一处就会出现「两套经验口径」）。
  const eg = (idx.match(/\bexpGain\(/g) ?? []).length;
  ck('expGain 在 handler 接线里只有 1 处调用', eg === 1, String(eg));
  // 只看**函数体**：文档注释里引用旧公式是合理的，不能因此判红。
  const p = readFileSync('server/src/core/progress.ts', 'utf8');
  const at = p.indexOf('export function expGain');
  const body = at >= 0 ? p.slice(at, p.indexOf('\n}', at) + 2) : '';
  ck('expGain 函数体不再有 0.25 惩罚 / diff 缩放', !!body && !/0\.25/.test(body) && !/diff/.test(body), body.replace(/\s+/g, ' ').slice(0, 120));
  ck('expGain 函数体 = max(1, round(baseExp))', /return Math\.max\(1, Math\.round\(baseExp\)\);/.test(body));
}

/* ══════════════════ 4) e2e：真杀两只怪 + 托管 406 ══════════════════ */
const root = UNIT ? null : protobuf.loadSync('proto/hot/gamepb.proto');
const map = UNIT ? null : JSON.parse(readFileSync('proto/hot/msgmap.json', 'utf8'));

function conn() {
  const ws = new WebSocket(`ws://${HOST}:${PORT}`);
  const got = [];
  ws.on('message', (buf) => {
    const b = Buffer.from(buf);
    const id = b.readInt16LE(6);
    const body = b.subarray(14);
    const name = map.resp[String(id)];
    let d = null;
    if (name && body.length) {
      try {
        const t = root.lookupType(name);
        d = t.toObject(t.decode(body), { defaults: false, arrays: true });
      } catch { /* 留给断言 */ }
    }
    got.push({ id, d, at: Date.now() });
  });
  ws.on('error', (e) => got.push({ id: -1, error: String(e.message) }));
  const send = (id, o) => {
    const name = map.req[String(id)];
    let body = Buffer.alloc(0);
    if (name && o) {
      const t = root.lookupType(name);
      body = Buffer.from(t.encode(t.fromObject(o)).finish());
    }
    const b = Buffer.alloc(8 + body.length);
    b.writeInt16LE(body.length + 6, 0);
    b.writeInt16LE(3, 2);
    b.writeInt16LE(id, 4);
    b.writeInt16LE(0, 6);
    body.copy(b, 8);
    ws.send(b);
  };
  return {
    ws, got, send,
    open: () => new Promise((res, rej) => { ws.on('open', res); ws.on('error', rej); }),
    close: () => ws.close(),
    login: async () => { send(1, { accId: ACC }); await sleep(250); send(3, { str: ROLE }); await sleep(900); },
    gm: async (s) => { send(9, { str: s }); await sleep(200); },
  };
}

/** 从登录后的 S2C_17 AOI 快照里收集本图可见怪（每帧只带少量怪，必须扫**全部**帧）。 */
function visibleMonsters(c) {
  const out = new Map();
  for (const f of c.got) {
    if (f.id !== 17) continue;
    for (const m of f.d?.monsterMsgList ?? []) {
      if (m?.id != null && !out.has(m.id)) out.set(m.id, m);
    }
  }
  return [...out.values()];
}

/**
 * 进 m1003 并等 AOI 推上来（实测：C2S_201 后约 2.1s 一次性推 39 帧 = 本图可见怪）。
 * 只等、不猜：拿不到就由调用方的断言判红，不用 sleep 硬凑。
 */
async function enterAndWait(c, tId, timeoutMs = 8000) {
  c.send(201, { strValue: 'm1003', intValue: 85, intValue2: 27 });
  const t0 = Date.now();
  for (;;) {
    const hit = visibleMonsters(c).filter((m) => String(m.tId) === tId);
    if (hit.length) return hit;
    if (Date.now() - t0 > timeoutMs) return hit;
    await sleep(200);
  }
}

/** 打到死，返回 { exp, money, log406 }。maxCasts 小：一刀秒的夹具下命中即死，打不中就换下一只。 */
async function killOne(c, m, tag, maxCasts = 5) {
  const before = c.got.length;
  let exp = 0;
  for (let i = 0; i < maxCasts; i++) {
    c.send(111, { skillId: '10004001', mapId: 'm1003', targetId: m.id, targetList: [m.id], dir: 0, selfX: m.x, selfY: -m.y });
    await sleep(220);
    for (const f of c.got.slice(before)) {
      if (f.id === 111) {
        for (const a of f.d?.actors ?? []) {
          if (a.death === 1 && Number(a.monsterExp) > 0) exp = Number(a.monsterExp);
        }
      }
    }
    if (exp > 0) break;
  }
  // 掉落帧可能晚一两帧到，等一下再统计。
  if (exp > 0) await sleep(300);
  const money = c.got.slice(before).filter((f) => f.id === 18)
    .flatMap((f) => f.d?.itemList ?? []).filter((i) => String(i.tId) === '10002')
    .reduce((n, i) => n + Number(i.count || 0), 0);
  const log406 = [...c.got.slice(before)].reverse().find((f) => f.id === 406)?.d?.log ?? '';
  // 407 的 resp 是 GuJiStatistics（money/exp/... **平铺**），404 才把它包在 logtj 里。
  const st = [...c.got.slice(before)].reverse().find((f) => f.id === 407)?.d ?? null;
  if (exp > 0) console.log(`  [${tag}] ${m.tId}#${m.id} monsterExp=${exp} money=${money} 406=${JSON.stringify(log406)} logtj=${JSON.stringify(st)}`);
  return { exp, money, log406, st };
}

/** 依次试候选怪，直到有一只真的死掉（AOI 里有些怪可能不在技能射程内）。 */
async function killFirstOf(c, mons, tag) {
  for (const m of mons) {
    const r = await killOne(c, m, tag);
    if (r.exp > 0) return { m, r };
  }
  return { m: null, r: { exp: 0, money: 0, log406: '', st: null } };
}

async function e2e() {
  const c = conn();
  await c.open();
  await c.login();
  // 一刀秒怪用：GM 穿一把 5000~9000 攻的武器（官方回放也这么造夹具），避免数刀杀怪把用例拖到分钟级。
  await c.gm('wearEquip,F02000005,3,8,5000,9000,0');

  // 本图 AOI 实测只有 5 种 tId，其中收益两只里只有 Mb1003001 稳定可见
  //（Mb1003025 在 (119,7)，不在这一批 AOI 帧里；它的 lv4 口径由 --unit 的纯函数断言覆盖）。
  const all = await enterAndWait(c, 'Mb1003001');
  ck('e2e：进 m1003 后 AOI 里可见 Mb1003001 至少 2 只', all.length >= 2, `n=${all.length}`);

  /* kill#1：玩家 lv1 打 lv9 的 Mb1003001 —— 旧公式在这里给 18（越级 1.53 倍加成），官服 13，本轮应为 12。 */
  await c.gm('setlv,1');
  const k1 = await killFirstOf(c, all.slice(0, 6), 'lv1');
  ck('e2e：lv1 打 Mb1003001 经验 = 12（表值，无越级加成）', k1.r.exp === 12, String(k1.r.exp));
  ck('e2e：野外绑金掉落 = 1（官服 1/杀）', k1.r.money === 1, String(k1.r.money));
  ck('e2e：未开托管时不发 S2C_406（严格门控）', k1.r.log406 === '', JSON.stringify(k1.r.log406));

  /* kill#2：托管态 + 玩家 lv20 再打一只 lv9 的 Mb1003001 —— 旧公式在这里给 3（1-11/15=0.267），本轮应为 12。
     必须先开托管再杀，否则 406 不发（服务端严格由 tuoGuanOn 门控）。 */
  await c.gm('setlv,20');
  c.send(402, { it: 0 });
  await sleep(400);
  const rest = all.filter((m) => m.id !== k1.m?.id).slice(0, 6);
  const k2 = await killFirstOf(c, rest, 'lv20 托管');
  ck('e2e：lv20 打 Mb1003001 经验 = 12（无低级怪惩罚）', k2.r.exp === 12, String(k2.r.exp));
  ck('e2e：托管态绑金 = 1', k2.r.money === 1, String(k2.r.money));
  ck('e2e：S2C_406 文案的 exp/money 与 111/18 逐字相同',
    k2.r.log406.includes('@Mb1003001@10010,12') && k2.r.log406.includes(';10002,1'), k2.r.log406);
  ck('e2e：S2C_407 统计块与单杀结算同源（exp=12 / money=1 / monsterNum=1）',
    Number(k2.r.st?.exp) === 12 && Number(k2.r.st?.money) === 1 && Number(k2.r.st?.monsterNum) === 1, JSON.stringify(k2.r.st));
  c.send(402, { it: 1 });
  await sleep(200);
  c.close();
}

/* ══════════════════ main ══════════════════ */
if (UNIT) {
  await unitExp();
  unitDrops();
  unitWiring();
} else {
  await e2e();
}

const bad = checks.filter(([, ok]) => !ok);
for (const [name, ok, extra] of checks) console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${extra ? '  [' + extra + ']' : ''}`);
console.log(`\n${UNIT ? 'UNIT' : 'E2E'} ${checks.length - bad.length}/${checks.length} ${bad.length ? 'KILLREWARD_FAIL' : 'KILLREWARD_OK'}`);
process.exit(bad.length ? 1 : 0);
