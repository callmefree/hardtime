#!/usr/bin/env node
/**
 * r322 Stage 0 门禁：S2C_721/722 的 `intValue2` 按玩家解锁态分流（D1 + D8）。
 *
 * 两种模式：
 *   node --experimental-strip-types tools/check-teamfuben-unlock.mjs --unit   # 离线：解锁三判据 + 行集不变式
 *   PORT=9351 node --experimental-strip-types tools/check-teamfuben-unlock.mjs # e2e：真号注入前后 721/722 同值
 *
 * 为什么要有这条：
 *   客户端 `TeamFuBenView.refreshSingleItem` 里 `at = 0 == Q.intValue2`；`at` 为真时按钮整片置灰
 *   （`v.setAllGray`）且 `rt()` 走「未解锁」分支逐项弹 SCRIPTFANYI002273..002280，**建房按钮点不动**。
 *   而 `tools/check-teamfuben721.mjs` 钉的是「行集 + 4 个 int = 配置投影」（官服四样本逐字节相同），
 *   两者冲突的地方只能是接线层：`teamFubenStatusRows()` 一行不改，`intValue2` 在下发处按玩家覆写。
 *
 * 判据：
 *   ① 离线：三判据（MapConfig.lv / equipLv / checkMapId→fubenClears）逐条命中；缺 MapConfig 行跳过等级项；
 *      TBC 线（lv>=1000）走 tbcLv；低号（lv10/equip0）50 行全 0（= 贴官服样本）。
 *   ② 离线：`teamFubenStatusRowsFor()` 只改 intValue2，strValue/intValue/intValue3/intValue4 与原函数逐行相等。
 *   ③ e2e：注入前 721/722 全 0（贴官服）；`setlv,60` + `wearEquip,EC01010002` ×4 后
 *      T_f1001 / T_f1007 变 1，其余仍 0；722 与 721 每个 strValue 的 intValue2 完全一致（整行替换不能打架）。
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const T = (rel) => path.join(HERE, '..', rel);
const UNIT = process.argv.includes('--unit');
const PORT = Number(process.env.PORT ?? 9351);
const HOST = process.env.HOST ?? '127.0.0.1';
const ACC = process.env.ACC ?? 'test2';
const ROLE = process.env.ROLE ?? 'pm3test2';
const WORLD = process.env.WORLD_FILE ?? 'server/data/world.json';

const checks = [];
const ck = (name, cond, extra = '') => checks.push([name, !!cond, extra]);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const F = await import(T('server/src/modules/fuben_room/fubenflow.ts'));

/** 读 server/data/config/<name>.txt → 按列名的行对象（缺表返回 []，不抛）。 */
const SEP = String.fromCharCode(96);
function cfgRows(name) {
  let txt = '';
  try { txt = readFileSync(T('server/data/config/' + name + '.txt'), 'utf8'); } catch { return []; }
  const ls = txt.replace(/\r\n/g, '\n').split('\n').filter((l) => l.trim());
  const head = (ls[0] ?? '').split(SEP).map((s) => s.trim());
  return ls.slice(2).map((line) => {
    const parts = line.split(SEP);
    const o = {};
    for (let i = 0; i < head.length; i++) o[head[i]] = parts[i] ?? '';
    return o;
  });
}

/** FubenConfig 有行、MapConfig 没有对应行的 id（1.0.482 是 T_f1029/T_f1031，1.0.486 已补齐）。 */
function fubenIdsWithoutMapConfig() {
  const maps = new Set(cfgRows('MapConfig').map((r) => String(r.id ?? '').trim()));
  return cfgRows('FubenConfig')
    .map((r) => String(r.id ?? '').trim())
    .filter((id) => id && !maps.has(id));
}

/** 夹具口径（与 run-teamfuben-unlock-e2e.sh 的注入一致）：lv60 / 装等 64（4×159 + 6×1）/ tbcLv 0。 */
const state = (o = {}) => ({ lv: 0, tbcLv: 0, equipLv: 0, clears: {}, ...o });

/* ══════════ 1) 离线：三判据 ══════════ */
function unitRules() {
  // ① lv 不足（T_f1001 需 MapConfig.lv=60）
  ck('T_f1001 lv59 → 未解锁', F.teamFubenUnlocked('T_f1001', state({ lv: 59, equipLv: 200 })) === false);
  ck('T_f1001 lv60 + 装等63 → 解锁（边界值恰好达标）',
    F.teamFubenUnlocked('T_f1001', state({ lv: 60, equipLv: 63 })) === true);

  // ② equipLv 不足（T_f1001 需 63）
  ck('T_f1001 lv60 + 装等62 → 未解锁', F.teamFubenUnlocked('T_f1001', state({ lv: 60, equipLv: 62 })) === false);

  // ③ checkMapId → fubenClears（T_f1002 前置 T_f1001）
  ck('T_f1002 前置未通关 → 未解锁',
    F.teamFubenUnlocked('T_f1002', state({ lv: 60, equipLv: 200 })) === false);
  ck('T_f1002 前置已通关 → 解锁',
    F.teamFubenUnlocked('T_f1002', state({ lv: 60, equipLv: 200, clears: { T_f1001: 1 } })) === true);

  // ④ TBC 线：T_f1021 的 MapConfig.lv=1020 ⇒ 要 tbcLv>=20（经典等级再高也不顶）
  ck('T_f1021 经典 lv999 但 tbcLv0 → 未解锁',
    F.teamFubenUnlocked('T_f1021', state({ lv: 999, tbcLv: 0, equipLv: 999 })) === false);
  ck('T_f1021 tbcLv20 + 装等130 → 解锁',
    F.teamFubenUnlocked('T_f1021', state({ lv: 1, tbcLv: 20, equipLv: 130 })) === true);

  // ⑤ 缺 MapConfig 行 ⇒ 跳过等级项（不能把整族锁死）。这条判据的**样本随配置版本变**：
  //    1.0.482 里 T_f1029/T_f1031 没有 MapConfig 行；官方 1.0.486 给它们补了 lv=1020（TBC 线），
  //    所以不再写死 id，改为从当前表里现找一行「有 FubenConfig 行、没有 MapConfig 行」的 id。
  //    两种版本都必须有明确结论：找到就验「缺行不锁死 + equipLv 仍生效」；找不到就断言该路径本版不可达
  //    （并保留 T_f1021 覆盖 lv>=1000 的 TBC 分支），不允许静默放行。
  const noMap = fubenIdsWithoutMapConfig();
  if (noMap.length) {
    const probe = noMap[0];
    const eq = Number(F.teamFubenRowEquipLv?.(probe) ?? 0);
    ck(`${probe}（无 MapConfig 行）lv0 + 装等足额 → 解锁（缺行不锁死）`,
      F.teamFubenUnlocked(probe, state({ lv: 0, equipLv: 999, clears: { [String(F.teamFubenCheckMapId?.(probe) ?? '')]: 1 } })) === true);
    if (eq > 0) {
      ck(`${probe} 装等 ${eq - 1} → 未解锁（equipLv 判据仍生效）`,
        F.teamFubenUnlocked(probe, state({ lv: 0, equipLv: eq - 1, clears: { [String(F.teamFubenCheckMapId?.(probe) ?? '')]: 1 } })) === false);
    }
  } else {
    ck('本版配置没有「缺 MapConfig 行」的 FubenConfig id（1.0.486 已补齐 T_f1029/T_f1031）', true);
  }

  // ⑥ 未知 id
  ck('未知 mapId → 未解锁（不抛异常）',
    F.teamFubenUnlocked('T_f9999', state({ lv: 999, tbcLv: 999, equipLv: 999 })) === false);
}

/* ══════════ 2) 离线：低号贴官服 + 行集不变式 ══════════ */
function unitRows() {
  const base = F.teamFubenStatusRows();
  ck('行集 = 50（26 T_f* + 24 T_syf*）', base.length === 50, `n=${base.length}`);

  // 低号（lv10 / 装等0）⇒ 50 行全 0，与官服四样本载荷一致
  const low = F.teamFubenStatusRowsFor(state({ lv: 10, equipLv: 0 }));
  ck('低号 50 行 intValue2 全 0（贴官服四样本）',
    low.length === 50 && low.every((r) => r.intValue2 === 0),
    JSON.stringify(low.filter((r) => r.intValue2 !== 0).map((r) => r.strValue)));

  // 覆写只碰 intValue2
  const hi = F.teamFubenStatusRowsFor(state({ lv: 60, equipLv: 64 }));
  const same = hi.every((r, i) => {
    const b = base[i];
    return r.strValue === b.strValue && r.intValue === b.intValue
      && r.intValue3 === b.intValue3 && r.intValue4 === b.intValue4;
  });
  ck('覆写只改 intValue2：strValue/intValue/intValue3/intValue4 逐行不变', same);

  // 夹具态恰好解锁 2 行（T_f1001 无前置且 lv60/装等64 双达标；T_f1007 要 lv40/装等36；
  // T_f1021 走 TBC 线 tbcLv0 ⇒ 锁；其余 47 行都有 checkMapId ⇒ 锁）
  const one = hi.filter((r) => r.intValue2 === 1).map((r) => r.strValue).sort();
  ck('lv60/装等64 恰好解锁 T_f1001 + T_f1007',
    one.length === 2 && one[0] === 'T_f1001' && one[1] === 'T_f1007', JSON.stringify(one));
  ck('T_f1002 仍锁（前置 T_f1001 未通关）', hi.find((r) => r.strValue === 'T_f1002')?.intValue2 === 0);
  ck('T_f1021 仍锁（TBC 线未达标）', hi.find((r) => r.strValue === 'T_f1021')?.intValue2 === 0);

  // 表驱动自证：intValue2=1 的行必须没有 checkMapId（否则等于「前置未通关也放行」）
  const fb = (() => {
    const t = readFileSync(T('server/data/config/FubenConfig.txt'), 'utf8').split('\n').filter((l) => l.trim());
    const head = t[0].split('`');
    return { head, rows: t.slice(2).map((l) => l.split('`')) };
  })();
  const idc = fb.head.indexOf('id');
  const cm = fb.head.indexOf('checkMapId');
  const preOf = new Map(fb.rows.map((r) => [String(r[idc]).trim(), String(r[cm] ?? '').trim()]));
  ck('解锁行全部无 checkMapId（前置判据没被绕过）',
    hi.filter((r) => r.intValue2 === 1).every((r) => !preOf.get(r.strValue) || preOf.get(r.strValue) === '0'));
}

/* ══════════ 3) e2e：注入前后 721/722 同值（需 run-teamfuben-unlock-e2e.sh） ══════════ */
async function e2e() {
  const protobuf = (await import('protobufjs')).default;
  const WebSocket = (await import('ws')).default;
  const root = protobuf.loadSync(T('proto/hot/gamepb.proto'));
  const map = JSON.parse(readFileSync(T('proto/hot/msgmap.json'), 'utf8'));

  const got = [];
  const ws = new WebSocket(`ws://${HOST}:${PORT}`);
  ws.on('message', (buf) => {
    const b = Buffer.from(buf);
    const id = b.readInt16LE(6);
    const name = map.resp[String(id)];
    let d = null;
    if (name && b.length > 14) {
      try { const t = root.lookupType(name); d = t.toObject(t.decode(b.subarray(14)), { defaults: false, arrays: true }); } catch { /* 断言层处理 */ }
    }
    got.push({ id, d, at: Date.now() });
  });
  const send = (id, o) => {
    const name = map.req[String(id)];
    let body = Buffer.alloc(0);
    if (name && o) { const t = root.lookupType(name); body = Buffer.from(t.encode(t.fromObject(o)).finish()); }
    const b = Buffer.alloc(8 + body.length);
    b.writeInt16LE(body.length + 6, 0); b.writeInt16LE(3, 2); b.writeInt16LE(id, 4); b.writeInt16LE(0, 6);
    body.copy(b, 8);
    ws.send(b);
  };
  const waitOpen = new Promise((res, rej) => { ws.on('open', res); ws.on('error', rej); });
  const gm = async (s) => { send(9, { str: s }); await sleep(250); };
  /** 采一轮 721 + 随后的 722 批（721 之后逐行推 50 帧，等 800ms 收齐）。 */
  const round = async () => {
    const from = got.length;
    send(721, null);
    await sleep(1200);
    const seg = got.slice(from);
    const row721 = seg.find((f) => f.id === 721);
    const rows = row721?.d?.teamFubenlist ?? [];
    const pushes = seg.filter((f) => f.id === 722).map((f) => f.d);
    return { rows, pushes };
  };

  await waitOpen;
  send(1, { accId: ACC }); await sleep(250);
  send(3, { str: ROLE }); await sleep(1200);

  // ── 注入前：lv50 / 装等 1 ⇒ 50 行全 0（与官服四样本一致）──
  const before = await round();
  ck('e2e：注入前 721 收满 50 行', before.rows.length === 50, `n=${before.rows.length}`);
  ck('e2e：注入前 50 行 intValue2 全 0（贴官服）',
    before.rows.every((r) => Number(r.intValue2) === 0),
    JSON.stringify(before.rows.filter((r) => Number(r.intValue2) !== 0).map((r) => r.strValue)));
  ck('e2e：注入前 722 帧数 = 50（721 之后逐行推）', before.pushes.length === 50, `n=${before.pushes.length}`);

  // ── 注入 lv60 + 4 枚 EC01010002（表 itemLv 159 ⇒ 装等 (4×159+6×1)/10 = 64）──
  await gm('setlv,60');
  for (let i = 0; i < 4; i++) await gm('wearEquip,EC01010002,3');
  await sleep(400);

  const after = await round();
  const one = after.rows.filter((r) => Number(r.intValue2) === 1).map((r) => r.strValue).sort();
  ck('e2e：注入后恰好解锁 T_f1001 + T_f1007', one.length === 2 && one[0] === 'T_f1001' && one[1] === 'T_f1007', JSON.stringify(one));
  ck('e2e：T_f1002 仍锁（前置 T_f1001 未通关）',
    Number(after.rows.find((r) => r.strValue === 'T_f1002')?.intValue2) === 0);

  // 721 与 722 必须逐 id 同值：722 是整行替换，给旧值会把刚设的 intValue2 打回 0
  const m721 = new Map(after.rows.map((r) => [String(r.strValue), Number(r.intValue2)]));
  const mismatch = after.pushes.filter((b) => m721.get(String(b?.strValue)) !== Number(b?.intValue2));
  ck('e2e：722 与 721 每个 strValue 的 intValue2 完全一致（整行替换不打架）',
    after.pushes.length === 50 && mismatch.length === 0,
    `pushes=${after.pushes.length} mismatch=${JSON.stringify(mismatch.slice(0, 3))}`);

  // 另外 3 个 int 不许被这次改动带偏（仍是配置投影）
  const base = F.teamFubenStatusRows();
  const baseById = new Map(base.map((r) => [r.strValue, r]));
  const drift = after.rows.filter((r) => {
    const b = baseById.get(String(r.strValue));
    return !b || Number(r.intValue) !== b.intValue || Number(r.intValue3) !== b.intValue3 || Number(r.intValue4) !== b.intValue4;
  });
  ck('e2e：行集与另 3 个 int 与 teamFubenStatusRows() 逐行相等（配置投影不变）',
    after.rows.length === 50 && drift.length === 0, `drift=${JSON.stringify(drift.slice(0, 3))}`);

  ws.close();
}

/* ══════════ 主流程 ══════════ */
if (UNIT) {
  unitRules();
  unitRows();
} else {
  await e2e();
}

let bad = 0;
for (const [name, ok, extra] of checks) {
  if (!ok) bad += 1;
  console.log(`  ${ok ? 'ok' : 'FAIL'} ${name}${extra ? `  [${extra}]` : ''}`);
}
const tag = UNIT ? 'unit' : 'e2e';
console.log(`${tag} ${checks.length - bad}/${checks.length}`);
if (bad) { console.log(`FAIL teamfuben-unlock-${tag}`); process.exit(1); }
console.log(`PASS teamfuben-unlock-${tag}`);
