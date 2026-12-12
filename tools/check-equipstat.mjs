#!/usr/bin/env node
/**
 * r317 门禁：装备实例属性 → 战斗聚合（防御） + 穿脱回包实例字段。
 *
 * 两种模式：
 *   node tools/check-equipstat.mjs --unit      # 离线：聚合基线 + 实例防御 + 老档兼容 + 攻击不变式（不起服）
 *   PORT=9347 node tools/check-equipstat.mjs   # e2e：真穿/真脱 → S2C_10 实例字段 + S2C_11 护甲一致（需先跑 run-equipstat-e2e.sh）
 *
 * 为什么要有这条（对应 docs/r317-plan.md §二/§三）：
 *   1. **基线钉死**：`statsOf(16)` + 官服 8 件夹具（`run-official-replay-e2e.sh:35` 同一串）的
 *      「攻击 66~77 / 设计兜底 eqDef 81 / override 后 defense=418」是 r316 封版时的实测值，
 *      本轮动 `combatStatsOf` 必须逐字段不变（回放门禁的数值前提）。
 *   2. **实例防御**：官服帧 `S2C_1 items[].mainAttr` 给的是**实例**真值（法杖 53/80、防具 35、腰带 41），
 *      而 `EquipsData` 里 4088 行 `random=1` 的 `mainAttr_*` **全为空** ⇒ 只读表等于永远读不到玩家的真实护甲。
 *      本轮的取值链：`ItemRecord.random.mainAttr` → `ItemRecord.mainAttr` → 表 `mainAttr` → 设计兜底。
 *   3. **攻击不变式（拍板 D1=B）**：本轮**不接**实例攻击。给武器塞 `minAttackVal/maxAttackVal` 实例值后，
 *      `minAtk/maxAtk` 必须**一个数都不变** —— 这条把「没接」机械化，防止后续误以为接了。
 *   4. **老档零迁移**：`random`/`mainAttr`/`itemLv` 三字段全缺的旧装备，聚合结果与改动前逐字段相同。
 *   5. **回包不刷空壳**：`C2S_52/51` 的 `S2C_10` 必须带实例 `itemLv/zhanli/mainAttr/specificAttr/appAttr`
 *      （改前取表值 ⇒ lv9 实例被刷成「Lv.1 / 战力 0 / 无属性」）。
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const T = (rel) => path.join(HERE, '..', rel);
const C = await import(T('server/src/modules/shared/combat/combatstat.ts'));
const P = await import(T('server/src/core/progress.ts'));

const UNIT = process.argv.includes('--unit');
const PORT = Number(process.env.PORT ?? 9347);
const HOST = process.env.HOST ?? '127.0.0.1';
const ACC = process.env.ACC ?? 'test1';
const ROLE = process.env.ROLE ?? 'pmwfpcy8646b';
const WORLD = process.env.WORLD_FILE ?? 'server/data/world.json';

const SEPE = String.fromCharCode(96);
/** EquipsData 里 random=1 的行数（P6-2：1.0.482 是 4088，1.0.486 是 4536，不写死）。 */
const eqRandomRowCount = () => {
  let txt = '';
  try { txt = readFileSync(T('server/data/config/EquipsData.txt'), 'utf8'); } catch { return 0; }
  const ls = txt.replace(/\r\n/g, '\n').split('\n').filter((l) => l.trim());
  const head = (ls[0] ?? '').split(SEPE).map((s) => s.trim());
  const i = head.indexOf('random');
  if (i < 0) return 0;
  return ls.slice(2).filter((l) => String(l.split(SEPE)[i] ?? '').trim() === '1').length;
};

const checks = [];
const ck = (name, cond, extra = '') => checks.push([name, !!cond, extra]);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** 与 tools/run-official-replay-e2e.sh:35 的 REPLAY_EQUIP 同一串（官服 lv16 八件，S2C_1 实测值）。 */
const OFFICIAL_EQUIP = 'F02000005:3:8:53:80:0,F02000008:3:8:0:0:35,F02000009:3:8:0:0:35,F02000010:3:8:0:0:35,'
  + 'F02000011:3:8:0:0:35,F02000014:3:8:0:0:35,F03000012:3:9:0:0:41,F03000013:3:9:0:0:41';

/** 把 "tempId:bag:itemLv:minAtk:maxAtk:def" 串还原成 ItemRecord[]（GM wearEquip 的落盘形状）。 */
function fixtureItems(spec = OFFICIAL_EQUIP) {
  return spec.split(',').map((s, i) => {
    const [tempId, bag, itemLv, minAtk, maxAtk, def] = s.split(':');
    const mainAttr = [];
    if (+minAtk > 0) mainAttr.push({ strValue: 'minAttackVal', strValue2: minAtk });
    if (+maxAtk > 0) mainAttr.push({ strValue: 'maxAttackVal', strValue2: maxAtk });
    if (+def > 0) mainAttr.push({ strValue: 'defenseVal', strValue2: def });
    return {
      uuid: `fx-${i}`, tempId, count: 1, bag: +bag, slot: i,
      ...(+itemLv > 0 ? { itemLv: +itemLv } : {}),
      ...(mainAttr.length ? { mainAttr } : {}),
    };
  });
}

const player = (items, extra = {}) => ({ id: 'pm-eq', lv: 16, items, strenLvs: {}, ...extra });
const flat = (c) => `${c.minAtk}/${c.maxAtk}/${c.defense}/${c.eqAtkMin}/${c.eqAtkMax}/${c.eqDef}/${c.equips}`;

/* ══════════ 1) 基线钉死（r316 实测值，逐字段） ══════════ */
function unitBaseline() {
  const s = P.statsOf(16);
  // r357 Batch 15A：按官服 20261124-s1 的 lv16/lv17 两点线性标定（见 progress.ts 文件头）。
  // 官方 lv16/17 总血 1488/1550，同套装备贡献恒定 382（见 progress.ts 推导）⇒ 基础 1106/1168 = 62*lv+114；
  // 1000 平段 → maxMp；418/423 减去装备 257 → defense=161/166；
  // minAtk 58 减去武器 53 → attack=5。旧基线 400/200/55/17 是「按手感自拟」，不再成立。
  ck('statsOf(16) = 1106/1000/5/10/161（官服 lv16 标定：1488 减同套装备 382）',
    s.maxHp === 1106 && s.maxMp === 1000 && s.attack === 5 && s.attackMax === 10 && s.defense === 161, JSON.stringify(s));

  // 官服 8 件夹具：表 mainAttr 全空（4088 行 random=1 皆空），实例真值写在夹具的 ItemRecord.mainAttr 里。
  // r357 D1 解禁：官服实例攻击已参与，武器 53/80 + 基础 5/10 = 58/90（S2C_3 实测 1/3）。
  // 防御按实例 5×35 + 2×41 = 257。
  const c = C.combatStatsOf(player(fixtureItems()));
  // Batch27C：8 件达共鸣 8 档（攻强率+2%×2=4%），攻击段 58/90 按 (1+0.04) 放大为 60/94。
  ck('夹具 8 件：minAtk=60 / maxAtk=94（官服组件 58/90 × 共鸣率 1.04，27C）', c.minAtk === 60 && c.maxAtk === 94, flat(c));
  ck('夹具 8 件：eqAtk 53~80 / eqDef=257（实例 5×35+2×41）/ equips=8',
    c.eqAtkMin === 53 && c.eqAtkMax === 80 && c.eqDef === 257 && c.equips === 8, flat(c));
  // Batch27C：8 件达共鸣 3 档（defenseRate+5%）：418 × 1.05 = 439。官服组件 418 仍由下方 override 钉死断言。
  ck('夹具 8 件：无 override 时 defense = (161+257)×1.05 = 439（27C 共鸣）', c.defense === 439, flat(c));

  // 回放安全性的根源：statOverride.defense 短路 base+eqDef（回放恒 418，故 parity 与装备防御无关）
  const co = C.combatStatsOf(player(fixtureItems(), { statOverride: { maxHp: 1488, maxMp: 1000, defense: 418 } }));
  ck('Override 418：defense=418 且 eqDef 仍 257（证明是短路，不是装备防御）',
    co.defense === 418 && co.eqDef === 257, flat(co));
  ck('Override 418：攻击侧不受影响（27C 后 60~94，共鸣率仍作用）', co.minAtk === 60 && co.maxAtk === 94, flat(co));
}

/* ══════════ 2) 实例防御：两条来源都要进聚合 ══════════ */
function unitInstanceDefense() {
  // 2a) 掉落实例风：实例值写在 ItemRecord.random.mainAttr（rollEquipInstance 的落盘形状）
  const drop = [
    ['F02000005', 9, [{ strValue: 'minAttackVal', strValue2: '60' }, { strValue: 'maxAttackVal', strValue2: '90' }]],
    ['F02000008', 9, [{ strValue: 'defenseVal', strValue2: '41' }]],
    ['F02000009', 9, [{ strValue: 'defenseVal', strValue2: '41' }]],
    ['F02000010', 9, [{ strValue: 'defenseVal', strValue2: '41' }]],
    ['F02000011', 9, [{ strValue: 'defenseVal', strValue2: '41' }]],
    ['F02000014', 9, [{ strValue: 'defenseVal', strValue2: '41' }]],
    ['F03000012', 9, [{ strValue: 'defenseVal', strValue2: '41' }]],
    ['F03000013', 9, [{ strValue: 'defenseVal', strValue2: '41' }]],
  ].map(([tempId, itemLv, mainAttr], i) => ({
    uuid: `dp-${i}`, tempId, count: 1, bag: 3, slot: i, itemLv,
    random: { mainAttr, specificAttr: [{ strValue: 'naiLiVal', strValue2: '18' }], appAttr: [{ strValue: 'zhaoJiaVal', strValue2: '9' }], zhanli: 40 },
  }));
  const c2 = C.combatStatsOf(player(drop));
  ck('掉落实例（random.mainAttr 7×41）：eqDef = 287', c2.eqDef === 287, flat(c2));
  ck('掉落实例：defense = (161+287)×1.05 = 470（27C 共鸣；组件 448）', c2.defense === 470, flat(c2));
  ck('掉落实例：武器实例 minAtk60/maxAtk90 已按官服实例口径进攻击',
    c2.eqAtkMin === 60 && c2.eqAtkMax === 90 && c2.minAtk === 68 && c2.maxAtk === 104, flat(c2)); // 27C：65/100 × 1.04

  // 2c) 优先级：random.mainAttr 压过 ItemRecord.mainAttr（同一件两处都有值时以实例为准）
  const both = [{ uuid: 'b1', tempId: 'F02000008', count: 1, bag: 3, slot: 0, itemLv: 9, mainAttr: [{ strValue: 'defenseVal', strValue2: '35' }], random: { mainAttr: [{ strValue: 'defenseVal', strValue2: '41' }], specificAttr: [], appAttr: [] } }];
  const c3 = C.combatStatsOf(player(both));
  ck('优先级：random.mainAttr(41) 压过 ItemRecord.mainAttr(35)', c3.eqDef === 41 && c3.defense === 202, flat(c3));

  // 2d) 口径边界：specificAttr/appAttr 本轮**不参与**（D5 押后，官服 418 缺口 n=1 不做拟合）
  const withSpec = [{ uuid: 's1', tempId: 'F02000008', count: 1, bag: 3, slot: 0, itemLv: 9, random: { mainAttr: [{ strValue: 'defenseVal', strValue2: '41' }], specificAttr: [{ strValue: 'naiLiVal', strValue2: '21' }], appAttr: [{ strValue: 'quanNengVal', strValue2: '19' }], zhanli: 50 } }];
  const c4 = C.combatStatsOf(player(withSpec));
  ck('specific/app 不进聚合（eqDef 仍 41，防过拟合）', c4.eqDef === 41, flat(c4));
}

/* ══════════ 3) 老档兼容 + 固定属性表行 ══════════ */
function unitCompat() {
  // 老档：没有 random / mainAttr / itemLv（第 214 轮以前的存档），聚合结果必须与改动前一致
  const old = fixtureItems('F02000005:3:0:0:0:0,F02000008:3:0:0:0:0,F02000009:3:0:0:0:0,F02000010:3:0:0:0:0,F02000011:3:0:0:0:0,F02000014:3:0:0:0:0,F03000012:3:0:0:0:0,F03000013:3:0:0:0:0')
    .map(({ itemLv, mainAttr, ...rest }) => rest);
  const c = C.combatStatsOf(player(old));
  // 兜底公式（老档全走它）：武器 2+lv+⌊q/2⌋ ~ 4+2lv+q；防具 1+lv+q。8 件 q=2/3、lv=1 ⇒ 攻击 4~8、eqDef 30
  // Batch27C：老档 8 件同样达共鸣 8 档——攻击 ×1.04、防御 ×1.05（组件不变式 eqDef=30 仍锁住实例链口径）。
  ck('老档八件（无 itemLv/mainAttr/random）：9~19 / eqDef 30 / defense 201（27C 共鸣后；组件 9~18/191）',
    c.minAtk === 9 && c.maxAtk === 19 && c.eqDef === 30 && c.defense === 201, flat(c));

  // 固定属性行（632 行之一）：E00000001 表内 minAttackVal=7 / maxAttackVal=11，random≠1 ⇒ 仍按表
  const fixed = [{ uuid: 'f1', tempId: 'E00000001', count: 1, bag: 3, slot: 0 }];
  const cf = C.combatStatsOf(player(fixed));
  ck('固定属性表行 E00000001（7/11）：minAtk=12 / maxAtk=21 / defense=161（仍按表，不走兜底）',
    cf.minAtk === 12 && cf.maxAtk === 21 && cf.defense === 161 && cf.eqAtkMin === 7 && cf.eqAtkMax === 11, flat(cf));

  // 配置事实：4088 行 random=1 的 mainAttr 全为空 ⇒ 只读表永远是「无属性空壳」，本轮的实例链是唯一来源
  const lines = readFileSync(T('server/data/config/EquipsData.txt'), 'utf8').replace(/\r\n/g, '\n').split('\n');
  const hdr = lines[0].split('`');
  const iRandom = hdr.indexOf('random');
  const iMain = hdr.indexOf('mainAttr_0');
  let rnd = 0; let rndEmpty = 0;
  for (let i = 2; i < lines.length; i++) {
    if (!lines[i]) continue;
    const col = lines[i].split('`');
    if (!col[0] || col[iRandom] !== '1') continue;
    rnd += 1;
    if (!col[iMain]) rndEmpty += 1;
  }
  // P6-2：官方 1.0.486 的 EquipsData 从 4779 行增到 5272 行（random=1 由 4088 增到 4536），
  // 断言改为「random=1 行数与表一致 + mainAttr 全空」，不写死 1.0.482 的条数。
  ck('配置事实：random=1 行数 = 表里 random=1 行数 且 mainAttr 全空（实例链是唯一真实来源）',
    rnd === eqRandomRowCount() && rndEmpty === rnd, `random=1:${rnd} empty:${rndEmpty}`);
}

/* ══════════ 4) e2e：真穿 / 真脱（需 run-equipstat-e2e.sh 起隔离服并注入实例） ══════════ */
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
  const gm = async (s) => { send(9, { str: s }); await sleep(200); };
  const worldOf = () => JSON.parse(readFileSync(WORLD, 'utf8'));
  const recOf = (uuid) => {
    const w = worldOf();
    const p = (w.players ?? []).find((x) => x.id === ROLE);
    return { p, it: (p?.items ?? []).find((x) => x.uuid === uuid) ?? null };
  };
  /** 含 net_defense（key 2）的 S2C_11：登录全量帧 + AI tick 的 COMBAT ATTR 帧都算。
   *  ⚠ 52/51 的即时回包走 attrsOf（**不含 key 2**），护甲只从 tick 的 combatAttrsOf 下发，
   *  所以断言必须「等动作之后的新防御帧」，不能读最后一帧就比。 */
  const defFrames = () => got
    .map((f, i) => ({ i, f }))
    .filter(({ f }) => f.id === 11 && (f.d?.attrs ?? []).some((a) => Number(a.key) === 2));
  const lastDefIdx = () => { const h = defFrames(); return h.length ? h[h.length - 1].i : -1; };
  const waitDefense = async (fromIdx, timeoutMs = 12000) => {
    const t0 = Date.now();
    for (;;) {
      const hits = defFrames().filter(({ i }) => i > fromIdx);
      if (hits.length) {
        const last = hits[hits.length - 1];
        const hit = (last.f.d?.attrs ?? []).find((a) => Number(a.key) === 2);
        return { value: Number(hit?.value), idx: last.i };
      }
      if (Date.now() - t0 > timeoutMs) return { value: null, idx: lastDefIdx() };
      await sleep(150);
    }
  };
  // r390 Batch 20I：穿/脱装备的 S2C_10 改发官服同形的 uptList（addList/delList 空），条目字段不变，
  //   只是「已到达的位置」在 tarIndexX/Y 上 ⇒ 这里把 upt 与 add 一并收，位置统一取 tar（add 无 tar 时回落 curr）。
  const lastItems10 = (from) => got.slice(from).filter((f) => f.id === 10).flatMap((f) => [...(f.d?.addList ?? []), ...(f.d?.uptList ?? [])]);
  const atOf = (e) => (e && e.tarIndexX != null
    ? { x: Number(e.tarIndexX), y: Number(e.tarIndexY) }
    : { x: Number(e?.currIndexX ?? 0), y: Number(e?.currIndexY ?? 0) });
  const recompute = () => C.combatStatsOf(recOf('r317rnd1').p).defense;
  /** 落盘是 flush 异步（store.flush），S2C_11 会比磁盘早一拍 —— 允许抖动，轮询到一致 */
  const diskMatches = async (want, timeoutMs = 4000) => {
    const t0 = Date.now();
    for (;;) {
      if (recompute() === want) return true;
      if (Date.now() - t0 > timeoutMs) return false;
      await sleep(120);
    }
  };

  await waitOpen;
  send(1, { accId: ACC }); await sleep(250);
  send(3, { str: ROLE }); await sleep(1000);
  const firstDef = Number(defFrames()[0]?.f.d.attrs.find((a) => Number(a.key) === 2)?.value);
  ck('e2e：登录收到 net_defense（S2C_11 key 2）', defFrames().length > 0 && Number.isFinite(firstDef), `frames=${defFrames().length} def=${firstDef}`);
  await gm('setlv,16');

  // 基线：等 tick 推一帧 lv16 的护甲（与「按键盘存档重算」一致才算拿到真实态）
  const base = await waitDefense(lastDefIdx());
  ck('e2e：lv16 基线护甲与存档重算值一致（拿到真实态才能比差值）',
    base.value !== null && await diskMatches(base.value), `下发=${base.value} 重算=${recompute()}`);

  // ── ① 带 random 的防具实例：穿上 → 回包带全实例字段 + 护甲恰好 +41 ──
  const before = got.length;
  const pre = recOf('r317rnd1');
  ck('e2e：夹具 r317rnd1 在存档里且带 random.mainAttr', !!pre.it?.random?.mainAttr?.length, JSON.stringify(pre.it?.random)?.slice(0, 120));
  // 目标格必须显式选**空位**：占位会触发「换下旧件」分支，护甲增量会被旧件的 defenseVal 抵消，差值断言就失真
  const slot3 = (() => {
    const used = new Set((pre.p.items ?? []).filter((it) => Number(it.bag) === 3).map((it) => Number(it.slot)));
    for (let s = 0; s < 16; s++) if (!used.has(s)) return s;
    return -1;
  })();
  ck('e2e：bag3 有空位可穿（不触发换下旧件）', slot3 >= 0, `slot3=${slot3}`);
  send(52, { uuid: 'r317rnd1', currIndexX: 4, currIndexY: Number(pre.it.slot ?? 0), tarIndexX: 3, tarIndexY: slot3 });
  await sleep(700);
  const put = lastItems10(before).find((e) => e.uuid === 'r317rnd1');
  ck('e2e：52 回包位移帧含该件（add/upt 皆可，20I 起是 uptList）', !!put, JSON.stringify(lastItems10(before)).slice(0, 200));
  ck('e2e：52 回包只有 1 条位移（空位穿戴，未换下旧件）', lastItems10(before).length === 1, `n=${lastItems10(before).length}`);
  ck('e2e：52 回包 itemLv = 9（不是表 needLv=1）', Number(put?.itemLv) === 9, `itemLv=${put?.itemLv}`);
  ck('e2e：52 回包 zhanli = 实例战力（不是表 0）', Number(put?.zhanli) === 37, `zhanli=${put?.zhanli}`);
  ck('e2e：52 回包 mainAttr 含 defenseVal=41',
    (put?.mainAttr ?? []).some((a) => a.strValue === 'defenseVal' && Number(a.strValue2) === 41), JSON.stringify(put?.mainAttr));
  ck('e2e：52 回包 specificAttr 2 条 / appAttr 2 条（实例洗练属性不丢）',
    (put?.specificAttr ?? []).length === 2 && (put?.appAttr ?? []).length === 2,
    `spec=${JSON.stringify(put?.specificAttr)} app=${JSON.stringify(put?.appAttr)}`);

  // 关键判据：护甲增量来自实例 defenseVal 41（走设计兜底会是 12），脱装精确回落已单独断言。
  // Batch27C：穿此件可能跨共鸣 3 件档（defenseRate+5% 放大整表），增量 = 41×率 + 既有护甲×5%，
  //   故不再钉死恰好 +41，改断「增量 ≥41 且与存档重算逐值一致」（闭环由下一断言锁住）。
  const on = await waitDefense(base.idx);
  ck('e2e：穿上实例后护甲增量 ≥41（实例 defenseVal 真参与聚合；27C 共鸣率放大后见日志差值）',
    on.value !== null && on.value - base.value >= 41, `${base.value} -> ${on.value}（差 ${on.value === null ? '?' : on.value - base.value}）`);
  ck('e2e：穿上后下发护甲 == 存档重算值（防御链路闭环）', await diskMatches(on.value), `下发=${on.value} 重算=${recompute()}`);

  // ── ② 脱装：回包同样带实例字段 + 护甲精确回落 ──
  const beforeOff = got.length;
  send(51, { uuid: 'r317rnd1', currIndexX: atOf(put).x, currIndexY: atOf(put).y });
  await sleep(700);
  const off = lastItems10(beforeOff).find((e) => e.uuid === 'r317rnd1');
  ck('e2e：51 回包 itemLv/zhanli 仍为实例值（脱装备不刷空壳）',
    Number(off?.itemLv) === 9 && Number(off?.zhanli) === 37, `itemLv=${off?.itemLv} zhanli=${off?.zhanli}`);
  ck('e2e：51 回包 mainAttr/specificAttr/appAttr 不丢',
    (off?.mainAttr ?? []).some((a) => a.strValue === 'defenseVal') && (off?.specificAttr ?? []).length === 2 && (off?.appAttr ?? []).length === 2,
    JSON.stringify({ m: off?.mainAttr, s: off?.specificAttr, a: off?.appAttr }));
  const back = await waitDefense(on.idx);
  ck('e2e：脱装后护甲精确回到基线（-41，护甲不是恒值）',
    back.value !== null && back.value === base.value, `${on.value} -> ${back.value}（基线 ${base.value}）`);
  ck('e2e：脱装后下发护甲 == 存档重算值', await diskMatches(back.value), `下发=${back.value} 重算=${recompute()}`);

  // ── ③ 老档装备（无 random/mainAttr/itemLv）：穿脱不崩、字段与表一致、护甲不变 ──
  const beforeOld = got.length;
  const preOld = recOf('r317old1');
  const slot3b = (() => {
    const used = new Set((preOld.p.items ?? []).filter((it) => Number(it.bag) === 3).map((it) => Number(it.slot)));
    for (let s = 0; s < 16; s++) if (!used.has(s)) return s;
    return -1;
  })();
  send(52, { uuid: 'r317old1', currIndexX: 4, currIndexY: Number(preOld.it?.slot ?? 1), tarIndexX: 3, tarIndexY: slot3b });
  await sleep(700);
  const oldPut = lastItems10(beforeOld).find((e) => e.uuid === 'r317old1');
  ck('e2e：老档装备穿戴不崩且回包字段齐全（itemLv 表值 1 / zhanli 0 / 空属性）',
    !!oldPut && Number(oldPut.itemLv) === 1 && Number(oldPut.zhanli) === 0 && (oldPut.mainAttr ?? []).length === 0,
    JSON.stringify(oldPut)?.slice(0, 200));
  const oldOn = await waitDefense(back.idx);
  ck('e2e：老档武器不影响护甲（无实例防御 ⇒ 护甲不变）',
    oldOn.value !== null && oldOn.value === base.value, `${back.value} -> ${oldOn.value}`);
  ck('e2e：老档武器下发护甲 == 存档重算值', await diskMatches(oldOn.value), `下发=${oldOn.value} 重算=${recompute()}`);
  ws.close();
}

/* ══════════ 主流程 ══════════ */
if (UNIT) {
  unitBaseline();
  unitInstanceDefense();
  unitCompat();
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
if (bad) { console.log(`FAIL equipstat-${tag}`); process.exit(1); }
console.log(`PASS equipstat-${tag}`);
