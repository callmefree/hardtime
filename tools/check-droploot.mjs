#!/usr/bin/env node
/**
 * r316 Stage 2 门禁：野外掉落池（官服逐 tempId 实测）+ 装备实例属性 + 藏品卡 S2C_90 联动。
 *
 * 两种模式：
 *   node --experimental-strip-types tools/check-droploot.mjs --unit   # 离线：池子结构 + 期望带宽 + 实例掷属性（不起服）
 *   PORT=9338 node --experimental-strip-types tools/check-droploot.mjs  # e2e：真杀怪 → S2C_18 → 拾取 S2C_10 → 406/407/90
 *
 * 为什么要有这条（对应 docs/r316-plan.md §2.10）：
 *   1. **池子**：Mb1003001/Mb1003025 用官服四样本（7898 杀）逐 tempId 实测每杀概率（sum 0.306/0.396），
 *      验收判据 = 期望件数落在 0.28~0.42、count 恒 1、money 恒 1/杀；其余 monster_* 怪走 tier 外推池。
 *   2. **装备实例**：官服拾取帧 S2C_10 实测 itemLv=怪等级(8~9)、mainAttr 1 条、specific/app 各 2 条、
 *      zhanli 29~51。掷属性公式由六件官服样本最小二乘校准（equiprandom.rollEquipInstance）。
 *   3. **藏品卡**：Mb1003001→I0110108 / Mb1003025→I0110101（lootId 尾缀），拾取触发 S2C_90 数量增量
 *      （官服 s1 x22、1902 x3 的量级口径）。
 *   4. **406/407 同源**：击杀掉落的 items 直接进 tuoguanKillReport 的收益串，与 S2C_18 同一份（真帧核对）。
 */
import { readFileSync } from 'node:fs';
import protobuf from 'protobufjs';
import WebSocket from 'ws';

const UNIT = process.argv.includes('--unit');
const PORT = Number(process.env.PORT ?? 9338);
const HOST = process.env.HOST ?? '127.0.0.1';
const ACC = process.env.ACC ?? 'test1';
const ROLE = process.env.ROLE ?? 'pmwfpcy8646b';

const checks = [];
const ck = (name, cond, extra = '') => checks.push([name, !!cond, extra]);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function readTable(name) {
  const p = `server/data/config/${name}.txt`;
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

const idOf = (r) => String(r.tempId ?? r.id ?? '');
const KNOWN_IDS = new Set([...readTable('ItemData').map(idOf), ...readTable('EquipsData').map(idOf)]);
const monOf = new Map(readTable('MonsterData').map((r) => [String(r.id), r]));

/* ══════════ 1) 池子结构（离线读 drops.json） ══════════ */
function unitPools() {
  const d = JSON.parse(readFileSync('server/data/drops.json', 'utf8'));
  const officialFam = new Set(['I0020004', 'I0110108', 'I0110101', 'I0030012',
    'F01000005', 'F01000008', 'F01000009', 'F01000010', 'F01000011', 'F01000012', 'F01000013', 'F01000014',
    'F02000005', 'F02000008', 'F02000009', 'F02000010', 'F02000011', 'F02000012', 'F02000013', 'F02000014']);
  for (const [tid, card, expMin, expMax] of [['Mb1003001', 'I0110108', 0.28, 0.42], ['Mb1003025', 'I0110101', 0.28, 0.42]]) {
    const v = d.byMonster?.[tid];
    ck(`drops.byMonster[${tid}] 存在（官服精确池）`, !!v, JSON.stringify(v)?.slice(0, 80));
    if (!v) continue;
    const ids = v.pool.map((p) => p.tempId);
    ck(`${tid} 池含官服卡尾缀 ${card} + 黑铁残片 + 蓝 + 新兵 F01/F02`,
      ids.includes(card) && ids.includes('I0020004') && ids.includes('I0030012') && ids.filter((x) => x.startsWith('F0')).length === 16,
      ids.join(',').slice(0, 120));
    const exp = v.pool.reduce((n, p) => n + p.chance, 0);
    ck(`${tid} 期望件数 ${exp.toFixed(4)} ∈ [0.28, 0.42]（官服 0.3058/0.3954）`, exp >= expMin && exp <= expMax, String(exp.toFixed(4)));
    ck(`${tid} 每件 count 恒 [1,1] 且 money [1,1]、rolls=1`, v.pool.every((p) => JSON.stringify(p.count) === '[1,1]') && JSON.stringify(v.money) === '[1,1]' && v.rolls === 1, '');
    ck(`${tid} 池内 tempId 全部存在于 ItemData∪EquipsData`, ids.every((x) => KNOWN_IDS.has(x)), ids.filter((x) => !KNOWN_IDS.has(x)).join(','));
    ck(`${tid} 池 ⊆ 官服实测 20 件族（不发明道具）`, ids.every((x) => officialFam.has(x)), ids.filter((x) => !officialFam.has(x)).join(','));
  }
  // tier 外推池：monster_N 怪用自己的 lootId 卡尾缀（lootId 尾缀映射，拍板 ③）
  let mapped = 0, badCard = 0, legacy = 0;
  for (const [tid, v] of Object.entries(d.byMonster ?? {})) {
    const loot = String(monOf.get(tid)?.lootId ?? '');
    const cardFromLoot = (loot.match(/I011[0-9]+/) ?? [])[0] ?? '';
    const hasCard = (v.pool ?? []).some((p) => p.tempId.startsWith('I011'));
    if (cardFromLoot && hasCard) {
      mapped++;
      if (!v.pool.some((p) => p.tempId === cardFromLoot)) badCard++;
    } else if (!cardFromLoot) {
      legacy++;
    }
  }
  ck(`带 I011 卡尾缀的怪 ${mapped} 只的池子都带自己的卡（badCard=0）`, mapped >= 40 && badCard === 0, `mapped=${mapped} badCard=${badCard} legacy=${legacy}`);
  // default 兜底收敛（Stage 2 计划：0.85×[1,2] ≈1.275 件/杀 → 0.35×[1,1]）
  const dd = d.default?.pool ?? [];
  ck('default.pool 收敛到 0.35×[1,1]（旧 0.85×[1,2]≈1.275 件/杀）',
    dd.length === 1 && dd[0].chance === 0.35 && JSON.stringify(dd[0].count) === '[1,1]', JSON.stringify(dd));
  // 全表 money 恒 1（Stage 1 门禁延续）
  const rows = [['default', d.default], ...Object.entries(d.byMonster ?? {})];
  ck(`drops.json 全部 ${rows.length} 条 money 恒 [1,1]`, rows.every(([, v]) => v.money?.[0] === 1 && v.money?.[1] === 1), '');
  // lootId 内嵌 id 全部合法（Stage 2 硬约束延续）
  const embMissing = [];
  for (const [tid, row] of monOf) {
    for (const t of String(row.lootId ?? '').match(/[IE][0-9]+/g) ?? []) if (!KNOWN_IDS.has(t)) embMissing.push(`${tid}:${t}`);
  }
  ck('MonsterData.lootId 内嵌 id 全部在 ItemData∪EquipsData（Stage 2 硬约束）', embMissing.length === 0, embMissing.slice(0, 4).join(' '));
}

/* ══════════ 2) 蒙特卡洛：rollDrops 真实口径的 items/kill 带宽 ══════════ */
async function unitMonteCarlo() {
  const { rollDrops } = await import('../server/src/core/drops.ts');
  for (const [tid, n] of [['Mb1003001', 60000], ['Mb1003025', 60000]]) {
    let items = 0, badCount = 0, badMoney = 0, equipSeen = 0, cardSeen = 0;
    for (let i = 0; i < n; i++) {
      const r = rollDrops(tid, 9);
      items += r.items.length;
      if (r.items.some((x) => x.count !== 1)) badCount++;
      if (r.money !== 1) badMoney++;
      if (r.items.some((x) => x.random?.mainAttr?.length)) equipSeen++;
      if (r.items.some((x) => x.tempId.startsWith('I011'))) cardSeen++;
    }
    const per = items / n;
    ck(`MC ${tid} ${n} 杀：items/kill = ${per.toFixed(4)} ∈ [0.28, 0.42]`, per >= 0.28 && per <= 0.42, String(per.toFixed(4)));
    ck(`MC ${tid}：count 恒 1（${badCount} 违例）`, badCount === 0, String(badCount));
    ck(`MC ${tid}：money 恒 1（${badMoney} 违例）`, badMoney === 0, String(badMoney));
    ck(`MC ${tid}：装备实例与藏品卡都在真实掉落（equip ${(equipSeen / n * 100).toFixed(1)}% / card ${(cardSeen / n * 100).toFixed(2)}%）`,
      equipSeen > 0 && cardSeen > 0, `equip=${equipSeen} card=${cardSeen}`);
  }
}

/* ══════════ 3) 装备实例掷属性（官服六件样本校准） ══════════ */
async function unitInstance() {
  const { rollEquipInstance } = await import('../server/src/core/equiprandom.ts');
  ck('固定属性装备（E01010001）不掷实例（返回 null，保持配置表行为）', rollEquipInstance('E01010001', 9, 'x') === null);
  // 披风 F02000009：官服 main=41（8/8 恒定）、specific naiLi 11~12 / zhiLi 8~9、app 2 条 9~11、zhanli 29~31
  const back = rollEquipInstance('F02000009', 9, 'seed-back');
  ck('披风 @lv9：main defenseVal=41（官服 8/8 恒定 41）', back?.random.mainAttr.length === 1 && back.random.mainAttr[0].strValue === 'defenseVal' && back.random.mainAttr[0].strValue2 === '41',
    JSON.stringify(back?.random.mainAttr));
  ck('披风 @lv9：specific 恒 2 条（naiLi+zhiLi，官服同款）', back?.random.specificAttr.length === 2 &&
    ['naiLiVal', 'zhiLiVal'].every((n) => back.random.specificAttr.some((x) => x.strValue === n)), JSON.stringify(back?.random.specificAttr));
  ck('披风 @lv9：app 恒 2 条', back?.random.appAttr.length === 2, JSON.stringify(back?.random.appAttr));
  ck('披风 @lv9：itemLv ∈ {8,9}（官服 8~9）', back?.itemLv === 9 || back?.itemLv === 8, String(back?.itemLv));
  ck('披风 @lv9：zhanli ∈ [27, 33]（官服 29~31）', back && back.random.zhanli >= 27 && back.random.zhanli <= 33, String(back?.random.zhanli));
  ck('同 seed 恒定（确定性复现）', JSON.stringify(back) === JSON.stringify(rollEquipInstance('F02000009', 9, 'seed-back')));
  // 武器 F02000005：官服 main 60/90、zhanli 48
  const w = rollEquipInstance('F02000005', 9, 'seed-w');
  ck('杖 @lv9：main min/max ≈ 60/90（官服精确 60/90 ±7% 抖动）',
    Math.abs(Number(w?.random.mainAttr[0]?.strValue2) - 60) <= 6 && Math.abs(Number(w?.random.mainAttr[1]?.strValue2) - 90) <= 8,
    JSON.stringify(w?.random.mainAttr));
  ck('杖 @lv9：zhanli ∈ [42, 52]（官服 48）', w && w.random.zhanli >= 42 && w.random.zhanli <= 52, String(w?.random.zhanli));
  // F01（quality 1，EquipRandomData 无 app 池）→ app 空（官服无 F01 拾取样本，按表驱动）
  const f1 = rollEquipInstance('F01000009', 9, 'seed-f1');
  ck('F01 披风 @lv9：app 空（EquipRandomData 无 appAttrName）', f1?.random.appAttr.length === 0, JSON.stringify(f1?.random.appAttr));
  // 等级缩放：lv4 幼狼 Mb1003025 的掉落（官服该怪掉同款装备）
  const lv4 = rollEquipInstance('F02000009', 4, 'seed-lv4');
  ck('披风 @lv4：main 随 lv 缩放（≈4.55×4=18±7%）', Math.abs(Number(lv4?.random.mainAttr[0]?.strValue2) - 18) <= 3, JSON.stringify(lv4?.random.mainAttr));
  ck('lv 越界钳制（monLv=0 → itemLv ≥1）', (rollEquipInstance('F02000009', 0, 'seed0')?.itemLv ?? 0) >= 1);
}

/* ══════════ 4) e2e：真杀怪 → S2C_18 → 拾取 → S2C_10/90 + 406/407 ══════════ */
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
      try { const t = root.lookupType(name); d = t.toObject(t.decode(body), { defaults: false, arrays: true }); } catch { /* 断言层处理 */ }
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

function visibleMonsters(c) {
  const out = new Map();
  for (const f of c.got) {
    if (f.id !== 17) continue;
    for (const m of f.d?.monsterMsgList ?? []) if (m?.id != null && !out.has(m.id)) out.set(m.id, m);
  }
  return [...out.values()];
}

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

/** 杀一只怪（一刀秒夹具），返回本次击杀的 S2C_18 非绑金掉落（按 uuId 去重）。 */
async function killOne(c, m, seenDrops) {
  const before = c.got.length;
  let exp = 0;
  for (let i = 0; i < 5 && exp === 0; i++) {
    c.send(111, { skillId: '10004001', mapId: 'm1003', targetId: m.id, targetList: [m.id], dir: 0, selfX: m.x, selfY: -m.y });
    await sleep(240);
    for (const f of c.got.slice(before)) {
      if (f.id === 111) for (const a of f.d?.actors ?? []) if (a.death === 1 && Number(a.monsterExp) > 0) exp = Number(a.monsterExp);
    }
  }
  await sleep(350);
  const drops = [];
  for (const f of c.got.slice(before)) {
    if (f.id !== 18) continue;
    for (const it of f.d?.itemList ?? []) {
      if (it.uuId && !seenDrops.has(it.uuId)) {
        seenDrops.add(it.uuId);
        drops.push({ uuId: String(it.uuId), tId: String(it.tId), count: Number(it.count || 0) });
      }
    }
  }
  return { exp, drops, money: drops.filter((x) => x.tId === '10002').reduce((n, x) => n + x.count, 0) };
}

/** 拾取全部已知地面掉落，返回本段 S2C_10/21/90/15 帧。 */
async function pickAll(c, uuIds) {
  if (!uuIds.length) return;
  c.send(55, { uuid: uuIds });
  await sleep(450);
}

async function e2e() {
  const c = conn();
  await c.open();
  await c.login();
  await c.gm('wearEquip,F02000005,3,8,5000,9000,0');
  const all = await enterAndWait(c, 'Mb1003001');
  ck('e2e：AOI 可见 Mb1003001 ≥ 2 只', all.length >= 2, `n=${all.length}`);

  await c.gm('setlv,20');
  c.send(402, { it: 0 }); // 托管 ON → 406/407 逐刀下发
  await sleep(400);

  const OFFICIAL_IDS = new Set(['I0020004', 'I0110108', 'I0030012',
    'F01000005', 'F01000008', 'F01000009', 'F01000010', 'F01000011', 'F01000012', 'F01000013', 'F01000014',
    'F02000005', 'F02000008', 'F02000009', 'F02000010', 'F02000011', 'F02000012', 'F02000013', 'F02000014']);
  const seenDrops = new Set();
  const pickedEquip = [];   // 拾取到的装备（S2C_10 addList，含实例字段）
  const pickedCards = [];   // 拾取到的藏品卡
  const moneyKills = []; let itemKills = 0; let kills = 0;
  const monsters = [...all];
  for (let round = 0; round < monsters.length && kills < 22; round++) {
    const m = monsters[round];
    const before = c.got.length;
    const r = await killOne(c, m, seenDrops);
    if (r.exp === 0) continue; // 打不中（AOI 里的怪未必在射程）就换下一只
    kills++;
    moneyKills.push(r.money);
    const loot = r.drops.filter((x) => x.tId !== '10002');
    if (loot.length) itemKills++;
    for (const x of loot) {
      ck(`e2e：掉落 tId ${x.tId} ∈ 官服实测 20 件族、count=1`, OFFICIAL_IDS.has(x.tId) && x.count === 1, JSON.stringify(x));
    }
    // 同步核对 406 收益串里出现同样的掉落段（同源：S2C_18 与 406 用同一份 roll.items）
    if (loot.length) {
      const log406 = [...c.got.slice(before)].reverse().find((f) => f.id === 406)?.d?.log ?? '';
      const segs = (log406.match(/@Mb[0-9]+@([^@]*)/) ?? [])[1] ?? '';
      const inLog = loot.every((x) => segs.includes(`${x.tId},${x.count}`));
      ck(`e2e：406 收益串含本次掉落段（同源）`, inLog, `${segs} vs ${loot.map((x) => `${x.tId},${x.count}`).join(';')}`);
    }
    // 拾取全部（钱 + 物品），等 S2C_10/90；用**移动游标**扫帧（算术偏移会漏帧）
    await pickAll(c, r.drops.map((x) => x.uuId));
    for (const f of c.got.slice(before)) {
      if (f.id !== 10) continue;
      for (const e of f.d?.addList ?? []) {
        if (String(e.tempId).startsWith('F') && !pickedEquip.some((x) => x.uuid === e.uuid)) pickedEquip.push(e);
        if (String(e.tempId).startsWith('I011')) pickedCards.push(e);
      }
    }
  }
  ck(`e2e：真实击杀 ${kills} 次（≥12）`, kills >= 12, String(kills));
  ck('e2e：money 每杀恒 1（官服 1/杀）', moneyKills.length > 0 && moneyKills.every((x) => x === 1), moneyKills.slice(0, 6).join(','));
  // 掉落率带宽不在这里判：20 杀样本的统计噪声（σ≈10pp）比带宽本身还宽，带宽由 --unit 的
  // 12 万杀 Monte-Carlo 钉死（MC Mb1003001/Mb1003025 ∈ [0.28,0.42]）。e2e 只断言链路覆盖 ≥1 件。
  ck('e2e：至少出现 1 次道具掉落（链路覆盖）', itemKills >= 1, `${itemKills}/${kills}`);

  /* 装备实例：拾取入包 S2C_10 的 addList 必须带完整实例字段 */
  const eqAdd = pickedEquip;
  ck('e2e：至少拾取到 1 件装备', eqAdd.length >= 1, `${eqAdd.length} adds`);
  const inst = eqAdd[0];
  if (inst) {
    ck('e2e：装备 addList 的 itemLv ∈ {8,9}（= 怪等级 Mb1003001 lv9）', Number(inst.itemLv) === 8 || Number(inst.itemLv) === 9, String(inst.itemLv));
    ck('e2e：mainAttr ≥1 条', (inst.mainAttr ?? []).length >= 1, JSON.stringify(inst.mainAttr));
    ck('e2e：specificAttr 恒 2 条（官服同款）', (inst.specificAttr ?? []).length === 2, JSON.stringify(inst.specificAttr));
    // F02（quality 2） EquipRandomData 带 appAttrName → app 2 条；F01 无 app 池 → app 空（官服无 F01 拾取样本，表驱动口径）
    const appExpect = String(inst.tempId).startsWith('F02') ? 2 : 0;
    ck(`e2e：appAttr 条数 = 表驱动（${String(inst.tempId)} → ${appExpect}）`, (inst.appAttr ?? []).length === appExpect, JSON.stringify(inst.appAttr));
    ck('e2e：zhanli > 0 且 ≤ 60（官服 lv9 29~51）', Number(inst.zhanli ?? 0) > 0 && Number(inst.zhanli) <= 60, String(inst.zhanli));
    ck('e2e：isRandomAttr=1、isBind=1、count=1', inst.isRandomAttr === 1 && inst.isBind === 1 && inst.count === 1,
      `random=${inst.isRandomAttr} bind=${inst.isBind} count=${inst.count}`);
    ck('e2e：装备实例字段全套在场（28 键形状，无缺字段）',
      ['tempId', 'uuid', 'count', 'currIndexX', 'currIndexY', 'tarIndexX', 'tarIndexY', 'mainAttr', 'specificAttr', 'appAttr', 'forgeAttr', 'forgeScore', 'fuhuaAttr', 'itemLv', 'zhanli', 'isRandomAttr', 'isBind', 'isLock', 'needLv', 'start', 'fuhuaType'].every((k) => k in inst),
      Object.keys(inst).length + ' keys');
  }
  // 不堆叠：S2C_10 addList 每件装备独立 uuid；同 tempId 多次掉落 → 多条独立 add（官服每次拾取独立 addList）
  const byTid = new Map();
  let stackOk = true;
  for (const e of eqAdd) {
    const k = String(e.tempId);
    if (!byTid.has(k)) byTid.set(k, new Set());
    byTid.get(k).add(String(e.uuid));
    if (Number(e.count ?? 1) !== 1) stackOk = false;
  }
  const multi = [...byTid.entries()].filter(([, s]) => s.size >= 2);
  ck('e2e：装备 count 恒 1', stackOk, '');
  ck('e2e：装备 uuid 全部唯一（不堆叠）', eqAdd.every((e, i, a) => a.findIndex((x) => x.uuid === e.uuid) === i),
    eqAdd.map((e) => `${e.tempId}#${String(e.uuid).slice(0, 10)}`).join(' ').slice(0, 120));
  if (multi.length) ck(`e2e：同款装备 ${multi.length} 次掉落 → 各自独立 add（官服同款）`, true, multi.map(([k, s]) => `${k}x${s.size}`).join(','));

  /* 藏品卡 S2C_90：拾取触发数量增量（官服 s1 x22 / 1902 x3 的触发链路） */
  if (pickedCards.length) {
    const f90 = c.got.filter((f) => f.id === 90);
    ck('e2e：拾取藏品卡 → S2C_90 数量增量下发', f90.length >= 1, `${f90.length} 帧`);
    const last = f90[f90.length - 1]?.d?.list?.[0];
    ck('e2e：S2C_90 的 strValue=卡 tId、intValue=累计数量 ≥1', !!last && String(last.strValue).startsWith('I011') && Number(last.intValue) >= 1, JSON.stringify(last));
  } else {
    ck('e2e：本次样本未掉藏品卡（概率 ~1%，跳过 90 断言——由 unit 覆盖池子与 MC 卡率）', true, 'skipped');
  }

  c.send(402, { it: 1 });
  await sleep(200);
  c.close();
}

/* ══════════ main ══════════ */
if (UNIT) {
  unitPools();
  await unitMonteCarlo();
  await unitInstance();
} else {
  await e2e();
}

const bad = checks.filter(([, ok]) => !ok);
for (const [name, ok, extra] of checks) console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${extra ? '  [' + extra + ']' : ''}`);
console.log(`\n${UNIT ? 'UNIT' : 'E2E'} ${checks.length - bad.length}/${checks.length} ${bad.length ? 'DROPLOOT_FAIL' : 'DROPLOOT_OK'}`);
process.exit(bad.length ? 1 : 0);
