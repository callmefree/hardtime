import { addDiamondSpent } from '../../core/spend.ts';
/**
 * 第 257 轮：帮派 Boss 家族（271 召唤 / 272 领宝箱 / 273 伤害奖励 / 274 列表）真状态落地。
 *
 * 客户端契约（逐字取自 client-hot/GuildBossDlg.ts）：
 *  ① renderBossItem(t,e,i) 里 const s = N.getData(GuildBossData, i.mapId) —— **配置行是用 bossInfo[].mapId
 *     反查的**，所以 mapId 必须是 GuildBossData.id（fbp001…）。旧实现在 274 里写死 mapId:'m1003'，
 *     客户端 getData 取不到行 ⇒ 后面 m.progress=i.sumDamage/s.needDamage 直接读 undefined 的 needDamage
 *     （这一行是本轮修掉的真实客户端崩溃点）。
 *  ② 行状态：["guild_boss_box4","","guild_boss_box5"][i.myAwardStatus] ⇒ 0 未达成 / 1 可领 / 2 已领；
 *     宝箱计数在 lbBoxCount 上显示成 `i.lefttimeBox + "/" + s.maxChest`，所以 lefttimeBox 必须是
 *     **剩余可开宝箱个数**（= maxChest - 已开数），不是剩余秒数 —— 写成秒会显示成 "5843/60"，
 *     而且 myAwardStatus>=1 分支里的 `0==i.lefttimeBox` 会立刻隐藏挑战按钮（反而开不了箱子）。
 *     i.enable==0 才走召唤分支，读 s.level（公会等级门槛）、s.cost1（帮派资金）、s.cost2（绑钻，
 *     COST_MONEY_TYPE.GOLD_B=10004）；进度条是 i.sumDamage / s.needDamage。
 *  ③ 点「挑战」按钮：A.active 时发 C2S_272{str:mapId}（开宝箱），否则 C2S_209{str:mapId}（进战斗）。
 *  ④ 点奖励框：i.myAwardStatus==1 且 guildInfo.weekJXNum >= s.awardsCondition 才发 C2S_273{str:mapId}，
 *     否则只在本地预览 s.awards（⇒ 服务端必须自己再校验一遍周贡献门槛，客户端那条只是提示）。
 *  ⑤ 三个入口成功后客户端只判 code==0 然后重发 274 刷新，所以每次成功都要顺手推 274。
 *
 * 诚实边界（本地设计值·非官方还原，逐条都能在仓内反查）：
 *  - 仓内没有跨玩家帮派 Boss 战：伤害由 guildbossharm.gbHarmFor() 的确定性模型给，275 榜单 / 276 战报 /
 *    281 详情 / 274 进度条共用同一个函数，四处数值互相可反查；不是「已经打过的真实战报」。
 *  - 扣费是真的扣：召唤按 GuildBossData.cost1 扣帮派资金（guild.money）或按 cost2 扣玩家绑钻；
 *    宝箱按 cost 阶梯扣帮派资金。余额不足一律拒绝，不写负数。
 *  - 每周一次：伤害奖励用 guildmine.gmWeekOf().key 做周键（与帮派矿同一套周历），领过即 myAwardStatus=2，
 *    且 Boss 保持「已击杀」（on=1）以便继续开宝箱；重新召唤不复位 claim，避免同一周重复领奖。
 *    未召唤恒 0、未击杀恒 0，不做「看起来能领」的假状态。
 *  - GM gbFund / gbDamage / gbReset 只是联调脚手架（与 zqReset 同级），把帮派资金与伤害推到可测初值，
 *    不参与任何正式判定。
 *
 * r318 Stage 2b（P0-1 结算口径重订；证据逐条可反查，详见 docs/r318-plan.md §2.3b）：
 *  ① **bossHp 与 needDamage 不是同一个东西**，此前 gbKilled() 用 needDamage 判死是错位：
 *     - `bossHp` = **单只 Boss 的血量**。`box` 阶梯第一列是「每条血/每档的累计伤害阈值」，
 *       60 档累加恰好 == bossHp（fbp001：Σbox = 1,050,000 = bossHp），与 `maxChest=60` 一一对应；
 *       客户端 `TargetHeadView.getCurHpIdx(掉血量, box)` 就是对这些阈值做累加比较、`guildBossHp[a[0]%3]`
 *       轮换血条贴图、`lbHpCount = "a<n>"`，掉血超过 bossHp 才隐藏 Boss 背景 ⇒ 一管血的终点就是 bossHp。
 *     - `needDamage` = **本周累计伤害领奖线**（=4×bossHp），是 GuildBossDlg 进度条分母 `sumDamage/needDamage`
 *       与 273 的领奖门槛，不是一场的击杀线。此前两者混用导致「永远打不死」（r290 P0-1 的 38 倍差）。
 *  ② `box` 第一列**不是帮派资金消耗**（r257 的读法），而是伤害阈值 ⇒ 272 开宝箱改成「已打掉的血条档数」
 *     解锁，不再扣帮派资金，物品仍是该档第 2 列。
 *  ③ 伤害唯一来源是**真实战斗扣血**（index.ts 的 C2S_111 命中 Boss）⇒ 记进 `slot.dmg`（本轮）/ `slot.weekDmg`
 *     （本周累计）。`gbHarmFor()` 估算模型退出判死与 274 进度条，只保留在 275/276/281 的「榜单估算」上。
 *  ④ 击杀判据 = `slot.dmg >= bossHp`；273 判据 = `slot.weekDmg >= needDamage`（可跨多轮召唤累计），
 *     两条线尺度一致，不会出现「打死不能领 / 领奖要求超过血量」的死锁。
 *  ⑤ `GUILD_BOSS_HP_SCALE`（默认 1）同时缩放 bossHp / needDamage / 血条阈值，供自动化 E2E 的隔离服
 *     秒测完整击杀链路（同 r315 的 GUAJI_CAP_MS 做法）；**生产默认 1 = 忠于官服表原值**。
 *  ⑥ 单连接/单实例：`ctx.monsters` 是 per-connection，多人共享 Boss 实体不在本轮（属 r319 联机主干）。
 */
import { readFileSync } from 'node:fs';
import type { PlayerRecord } from '../../core/store.ts';
import { gbHarmFor } from './guildbossharm.ts';
import { gmWeekOf } from './guildmine.ts';
// r349 Batch 11C：273 门槛读本周捐献资金增量（guild.ts 的周台账）。
import { weekDonateMoneyOf } from './guild.ts';

export interface GbRow {
  id: string;
  name: string;
  level: number;
  mapId: string;
  url: string;
  bossTid: string;
  bossRid: string;
  bossHp: number;
  maxChest: number;
  needDamage: number;
  awardsCondition: number;
  awards: Array<[string, number]>;
  cost1: number;
  cost2: number;
  /** 宝箱/血条阶梯：`dmg` = 该档的累计伤害阈值（不是资金），`itemId` = 该档物品 */
  box: Array<{ dmg: number; itemId: string }>;
}

const ROW_CACHE: { rows: GbRow[] | null } = { rows: null };

function readTable(name: string): string[][] {
  const txt = readFileSync(new URL('../../../data/config/' + name + '.txt', import.meta.url), 'utf8');
  const lines = txt.split(/\r?\n/).filter((x) => x.length > 0);
  if (lines.length < 2) return [];
  const head = lines[0].split('`');
  const body = lines.slice(2).map((l) => l.split('`'));
  return [head, ...body];
}

function intOf(v: unknown, d = 0): number {
  const n = Number(String(v ?? '').trim());
  return Number.isFinite(n) ? Math.trunc(n) : d;
}

function strOf(v: unknown, d = ''): string {
  const s = String(v ?? '').trim();
  return s || d;
}

/** '11002,500;10002,10000;I0020005,20' 形状的奖励串。 */
export function gbItems(spec: unknown): Array<[string, number]> {
  const out: Array<[string, number]> = [];
  for (const part of String(spec ?? '').split(';')) {
    const seg = part.split(',');
    const id = strOf(seg[0]);
    const n = intOf(seg[1], 0);
    if (id && n > 0) out.push([id, n]);
  }
  return out;
}

/**
 * '7500,I0040025;...' 形状的宝箱/血条阶梯。
 * r318 Stage 2b 订正：第一列是**累计伤害阈值**（每满一档 = 打掉一条血 = 可开一个宝箱），不是资金消耗。
 * 证据：`Σ第一列 == bossHp`（fbp001 60 档合计 1,050,000）且客户端 `TargetHeadView.getCurHpIdx`
 * 把掉血量与这些阈值累加比较来切血条/宝箱档。r257 把它当 cost 扣帮派资金属误读。
 */
export function gbBoxLadder(spec: unknown): Array<{ dmg: number; itemId: string }> {
  const out: Array<{ dmg: number; itemId: string }> = [];
  for (const part of String(spec ?? '').split(';')) {
    const seg = part.split(',');
    const dmg = intOf(seg[0], 0);
    const itemId = strOf(seg[1]);
    if (dmg > 0 && itemId) out.push({ dmg, itemId });
  }
  return out;
}

export function gbRows(): GbRow[] {
  if (ROW_CACHE.rows) return ROW_CACHE.rows;
  const [head, ...body] = readTable('GuildBossData');
  const ix = (n: string) => head.indexOf(n);
  const rows: GbRow[] = [];
  for (const r of body) {
    const id = strOf(r[ix('id')]);
    if (!id) continue;
    rows.push({
      id,
      name: strOf(r[ix('name')], id),
      level: intOf(r[ix('level')], 1),
      mapId: strOf(r[ix('mapId')], id),
      url: strOf(r[ix('url')]),
      bossTid: strOf(r[ix('bossTid')]),
      bossRid: strOf(r[ix('bossRid')]),
      bossHp: intOf(r[ix('bossHp')], 0),
      maxChest: intOf(r[ix('maxChest')], 0),
      needDamage: intOf(r[ix('needDamage')], 0),
      awardsCondition: intOf(r[ix('awardsCondition')], 0),
      awards: gbItems(r[ix('awards')]),
      cost1: intOf(r[ix('cost1')], 0),
      cost2: intOf(r[ix('cost2')], 0),
      box: gbBoxLadder(r[ix('box')]),
    });
  }
  ROW_CACHE.rows = rows;
  return rows;
}

export function gbRowOf(raw?: unknown): GbRow | null {
  const key = strOf(raw);
  if (!key) return null;
  const rows = gbRows();
  return rows.find((r) => r.id === key) ?? rows.find((r) => r.mapId === key) ?? null;
}

/** 按地图 id 反查帮派 Boss 配置行（GuildBossData.mapId == 进图用的 mapId）。 */
export function gbRowOfMap(mapIdRaw?: unknown): GbRow | null {
  const key = strOf(mapIdRaw);
  if (!key) return null;
  return gbRows().find((r) => r.mapId === key) ?? null;
}

/** 进图闸门（C2S_209）：未召唤 / 本轮已击杀 一律拒进，避免「空图无怪」或「打死了还能进」。 */
export function gbEnterGate(
  p: PlayerRecord | null | undefined,
  mapIdRaw?: unknown,
): { ok: boolean; reason: string; row: GbRow | null; hp: number; dmg: number } {
  const row = gbRowOfMap(mapIdRaw);
  if (!row) return { ok: false, reason: 'not-guild-boss-map', row: null, hp: 0, dmg: 0 };
  const g = gbGuildOf(p);
  const slot = g ? gbSlotOf(g, row.id, false) : null;
  const hp = gbBossHp(row);
  const dmg = Math.max(0, intOf(slot?.dmg, 0));
  if (!slot?.on) return { ok: false, reason: 'not-summoned', row, hp, dmg };
  if (dmg >= hp) return { ok: false, reason: 'already-killed', row, hp, dmg };
  return { ok: true, reason: '', row, hp, dmg };
}

export interface GbSlot {
  /** 1 = 已召唤（Boss 活着或已击杀待领奖），0 缺省 = 未召唤 */
  on?: number;
  /** 本轮（本次召唤）的真实累计伤害 —— C2S_111 命中 Boss 的实际扣血，击杀判据用它 */
  dmg?: number;
  /** r318 Stage 2b：**本周**累计真实伤害（跨多次召唤不清零，周键隔离），274 进度条与 273 领奖线用它 */
  weekDmg?: { key: string; dmg: number };
  /** 已领伤害奖励的周键（guildmine.gmWeekOf().key） */
  claim?: string;
  /* box：已开宝箱个数，对应 GuildBossData.box 阶梯下标 */
  box?: number;
}

type GuildLike = NonNullable<PlayerRecord['guild']> & { boss?: Record<string, GbSlot> };

function gbGuildOf(p: PlayerRecord | null | undefined): GuildLike | null {
  const g = p?.guild as GuildLike | undefined;
  return g ?? null;
}

function gbSlots(g: GuildLike): Record<string, GbSlot> {
  g.boss = g.boss ?? {};
  return g.boss;
}

/** r318 Stage 2b：血量/领奖线缩放。默认 1 = 忠于官服表；自动化 E2E 可设 0.001 秒测完整链路。 */
export function gbScale(): number {
  const raw = Number(process.env.GUILD_BOSS_HP_SCALE ?? 1);
  return Number.isFinite(raw) && raw > 0 && raw <= 1000 ? raw : 1;
}

/** 单只 Boss 血量（bossHp × scale，至少 1）。 */
export function gbBossHp(row: GbRow): number {
  return Math.max(1, Math.round(row.bossHp * gbScale()));
}

/** 本周累计伤害领奖线（needDamage × scale，与血量同尺度）。 */
export function gbNeedDamage(row: GbRow): number {
  return Math.max(1, Math.round(row.needDamage * gbScale()));
}

/** 血条/宝箱阶梯的缩放后阈值：末档强制等于血量，保证「打满血量 = 解锁全部档」。 */
export function gbRungs(row: GbRow): number[] {
  const hp = gbBossHp(row);
  const scale = gbScale();
  const out = row.box.map((b) => Math.max(1, Math.round(b.dmg * scale)));
  if (out.length) out[out.length - 1] = hp;
  return out;
}

/** 已打掉的血条档数（= 可开宝箱数上限）。 */
export function gbRungsUnlocked(row: GbRow, dmg: number): number {
  const rungs = gbRungs(row);
  let acc = 0;
  let k = 0;
  for (const r of rungs) {
    acc += r;
    if (dmg >= acc) k++;
    else break;
  }
  return Math.min(k, Math.max(0, row.maxChest));
}

/** 本周累计伤害台账（周键隔离；老档缺字段 ⇒ 按本周 0 重建，不升版本号）。 */
export function gbWeekDmgOf(g: GuildLike, row: GbRow, now = Date.now()): number {
  const slot = gbSlotOf(g, row.id, true);
  const key = gmWeekOf(now).key;
  if (!slot) return 0;
  if (!slot.weekDmg || slot.weekDmg.key !== key) slot.weekDmg = { key, dmg: 0 };
  return Math.max(0, intOf(slot.weekDmg.dmg, 0));
}

export interface GbHitResult {
  ok: boolean;
  dmg: number;
  weekDmg: number;
  hp: number;
  killed: boolean;
  unlocked: number;
}

/**
 * r318 Stage 2b：真实扣血入口（C2S_111 命中 Boss 时调用）。
 * 同时累加「本轮」与「本周」两个台账，超过血量后不再增长（Boss 已死，伤害不虚记）。
 */
export function gbAddDamage(p: PlayerRecord | null | undefined, row: GbRow, hurt: number, now = Date.now()): GbHitResult {
  const g = gbGuildOf(p);
  const zero: GbHitResult = { ok: false, dmg: 0, weekDmg: 0, hp: gbBossHp(row), killed: false, unlocked: 0 };
  if (!g) return zero;
  const slot = gbSlotOf(g, row.id, true);
  if (!slot || !slot.on) return zero;
  const hp = gbBossHp(row);
  const week = gmWeekOf(now).key;
  if (!slot.weekDmg || slot.weekDmg.key !== week) slot.weekDmg = { key: week, dmg: 0 };
  const add = Math.max(0, Math.trunc(Number(hurt) || 0));
  const cur = Math.max(0, intOf(slot.dmg, 0));
  slot.dmg = Math.min(hp, cur + add);
  slot.weekDmg.dmg = Math.max(0, intOf(slot.weekDmg.dmg, 0)) + add;
  return {
    ok: true,
    dmg: slot.dmg,
    weekDmg: slot.weekDmg.dmg,
    hp,
    killed: slot.dmg >= hp,
    unlocked: gbRungsUnlocked(row, slot.dmg),
  };
}

function gbSlotOf(g: GuildLike, id: string, create = false): GbSlot | null {
  const slots = gbSlots(g);
  const cur = slots[id];
  if (cur) return cur;
  if (!create) return null;
  const fresh: GbSlot = {};
  slots[id] = fresh;
  return fresh;
}

/**
 * r318 Stage 2b：本公会该 Boss 的**本周累计真实伤害**（274 进度条 `sumDamage` / 273 判据）。
 * 与 r257 的区别：不再叠加 `gbHarmFor()` 的估算模型 —— 那个模型只给 275 榜单/276 战报/281 详情用
 * （`inferred` 本地设计值），混进判据就会出现「没打过也算伤害」+「按血量判不死」的双重错位。
 */
export function gbSumDamage(g: GuildLike | null, row: GbRow, now = Date.now()): number {
  if (!g) return 0;
  const slot = gbSlotOf(g, row.id, false);
  if (!slot?.on) return 0;
  return gbWeekDmgOf(g, row, now);
}

/** 击杀判据：**本轮真实累计伤害 ≥ 单只血量**（以前错用 needDamage，差 4 倍 ⇒ 永远打不死）。 */
export function gbKilled(g: GuildLike | null, row: GbRow): boolean {
  if (!g) return false;
  const slot = gbSlotOf(g, row.id, false);
  if (!slot?.on) return false;
  return Math.max(0, intOf(slot.dmg, 0)) >= gbBossHp(row);
}

/** 274 BangPaiBossListResp：每条 config 行一行 bossInfo，mapId = GuildBossData.id。 */
export function gbListBody(p: PlayerRecord | null | undefined, now = Date.now()) {
  const g = gbGuildOf(p);
  const week = gmWeekOf(now);
  const bossInfo = gbRows().map((row) => {
    const slot = g ? gbSlotOf(g, row.id, false) : null;
    const on = slot?.on ? 1 : 0;
    // sumDamage = 本周累计真实伤害（进度条分母 = needDamage，见客户端 GuildBossDlg m.progress）
    const sum = gbSumDamage(g, row, now);
    const killed = gbKilled(g, row);
    const claimed = String(slot?.claim ?? '') === week.key;
    // r318 Stage 2b：myAwardStatus=1「可领」的判据是**本周累计伤害达标**（273 的门槛），
    // 不是「本轮击杀」—— 官方 leaderboard 口径就是累计伤害，用击杀判会永远到不了 1（needDamage=4×bossHp）。
    const awardReady = on === 1 && sum >= gbNeedDamage(row);
    const status = on !== 1 ? 0 : claimed ? 2 : awardReady ? 1 : 0;
    // 剩余可开宝箱数（客户端 lbBoxCount 显示 lefttimeBox/maxChest，见文件头 ②）
    const leftBox = Math.max(0, Math.max(0, row.maxChest) - Math.max(0, intOf(slot?.box, 0)));
    return {
      enable: on,
      myFreeCount: on === 1 && !killed ? 1 : 0,
      canQuick: 0,
      sumDamage: sum,
      myDamage: on === 1 ? gbHarmFor(String(p?.id ?? ''), intOf(p?.lv, 1), Math.max(1, intOf(g?.lv, 1)), row.id) : 0,
      myAwardStatus: status,
      mapId: row.id,
      lefttimeBox: leftBox,
    };
  });
  return { bossInfo };
}

export interface GbResult {
  ok: boolean;
  reason: string;
  cost?: number;
  items?: Array<[string, number]>;
  /** 宝箱阶梯给的那一件物品 id */
  boxItem?: string;
  id?: string;
}

/** 271：召唤帮派 Boss。payKind 1 = 帮派资金（cost1）/ 0 = 绑钻（cost2，GOLD_B=10004）。 */
export function gbSummon(p: PlayerRecord | null | undefined, payKind: unknown, mapIdRaw: unknown): GbResult {
  const g = gbGuildOf(p);
  if (!p || !g) return { ok: false, reason: 'no-guild' };
  const row = gbRowOf(mapIdRaw);
  if (!row) return { ok: false, reason: 'unknown-id' };
  if (Math.max(1, intOf(g.lv, 1)) < row.level) return { ok: false, reason: 'guild-lv' };
  const me = (g.members ?? []).find((m) => String(m.id) === String(p.id));
  if (!me || intOf(me.rank, 4) > 2) return { ok: false, reason: 'rank' };
  const slot = gbSlotOf(g, row.id, true)!;
  if (slot.on) return { ok: false, reason: 'alive' };
  const kind = intOf(payKind, 0) === 1 ? 1 : 0;
  const cost = kind === 1 ? row.cost1 : row.cost2;
  if (cost > 0) {
    if (kind === 1) {
      if (intOf(g.money, 0) < cost) return { ok: false, reason: 'guild-money', cost };
      g.money = intOf(g.money, 0) - cost;
    } else {
      if (intOf(p.gold, 0) < cost) return { ok: false, reason: 'gold', cost };
      p.gold = intOf(p.gold, 0) - cost;
      addDiamondSpent(p, cost);
    }
  }
  slot.on = 1;
  slot.dmg = 0;   // 本轮伤害清零
  slot.box = 0;   // 本轮已开宝箱数清零
  // weekDmg 不清（本周累计跨轮叠加，否则 needDamage=4×bossHp 在数学上永远不可达 —— 这就是 r318 解开的死锁）
  // claim 不清：周键是本周唯一性凭证，重新召唤不能把「本周已领」抹掉（否则可重复领奖）。
  return { ok: true, reason: '', cost, id: row.id };
}

/** 273：领伤害奖励（每周一次 + 公会周贡献门槛 awardsCondition）。 */
export function gbAward(p: PlayerRecord | null | undefined, mapIdRaw: unknown, now = Date.now()): GbResult {
  const g = gbGuildOf(p);
  if (!p || !g) return { ok: false, reason: 'no-guild' };
  const row = gbRowOf(mapIdRaw);
  if (!row) return { ok: false, reason: 'unknown-id' };
  const slot = gbSlotOf(g, row.id, false);
  if (!slot?.on) return { ok: false, reason: 'not-summoned' };
  const week = gmWeekOf(now);
  if (String(slot.claim ?? '') === week.key) return { ok: false, reason: 'done' };
  // r318 Stage 2b：273 的门槛是「本周累计伤害 ≥ needDamage」，不是「本轮击杀」。
  // 单轮最多打掉一只 Boss 的血量（bossHp），needDamage = 4×bossHp ⇒ 官方设计要 4 轮/多人累计
  // （`inferred`：官服无帮派 BOSS 样本，可对拍的只有「needDamage 恰好 4×bossHp」与进度条分母这两条）。
  const weekDmg = gbSumDamage(g, row, now);
  if (weekDmg < gbNeedDamage(row)) {
    return { ok: false, reason: 'not-enough-damage', cost: Math.max(0, gbNeedDamage(row) - weekDmg) };
  }
  // r349 Batch 11C：门槛 = **本周**捐献次数（awardsCondition=10/15）。原实现读历史累计 ⇒ 第二周起恒真。
  const weekJX = weekDonateMoneyOf(g, now);
  if (weekJX < row.awardsCondition) {
    return { ok: false, reason: 'week-jx', cost: Math.max(0, row.awardsCondition - weekJX) };
  }
  // 领奖后保持 on=1（Boss 仍是「已击杀」状态）：宝箱还能继续开，客户端也才能显示 myAwardStatus=2
  // （已领）。若这里把 on 归零，行会立刻退回「未召唤」，玩家会以为奖励白领了。
  slot.claim = week.key;
  return { ok: true, reason: '', items: row.awards, id: row.id };
}

/** 272：开帮派宝箱（击杀后可开，按 box 阶梯扣帮派资金，最多 maxChest 个）。 */
export function gbBox(p: PlayerRecord | null | undefined, mapIdRaw: unknown): GbResult {
  const g = gbGuildOf(p);
  if (!p || !g) return { ok: false, reason: 'no-guild' };
  const row = gbRowOf(mapIdRaw);
  if (!row) return { ok: false, reason: 'unknown-id' };
  const slot = gbSlotOf(g, row.id, false);
  if (!slot?.on) return { ok: false, reason: 'not-summoned' };
  if (!gbKilled(g, row)) return { ok: false, reason: 'not-killed' };
  const idx = Math.max(0, intOf(slot.box, 0));
  if (row.maxChest > 0 && idx >= row.maxChest) return { ok: false, reason: 'max' };
  const step = row.box[idx];
  if (!step) return { ok: false, reason: 'no-ladder' };
  // r318 Stage 2b：宝箱按「已打掉的血条档数」解锁（`box` 第一列是伤害阈值，不是帮派资金）——
  // 击杀即打满全部档，这里只是防止「没打到那一档就提前开」；不再扣帮派资金（r257 的 cost 读法已纠正）。
  const unlocked = gbRungsUnlocked(row, Math.max(0, intOf(slot.dmg, 0)));
  if (idx + 1 > unlocked) return { ok: false, reason: 'not-unlocked', cost: 0 };
  slot.box = idx + 1;
  return { ok: true, reason: '', cost: 0, boxItem: step.itemId, id: row.id };
}

/** 联调脚手架：直接给帮派资金 / 直接给某 Boss 记伤害（GM gbFund / gbDamage）。 */
export function gbFund(p: PlayerRecord | null | undefined, n: unknown): number {
  const g = gbGuildOf(p);
  if (!g) return -1;
  g.money = Math.max(0, intOf(g.money, 0) + intOf(n, 0));
  return g.money;
}

export function gbDamage(p: PlayerRecord | null | undefined, mapIdRaw: unknown, n: unknown): number {
  const g = gbGuildOf(p);
  if (!g) return -1;
  const row = gbRowOf(mapIdRaw) ?? gbRows()[0];
  if (!row) return -1;
  const slot = gbSlotOf(g, row.id, true)!;
  if (!slot.on) slot.on = 1;
  const add = Math.max(0, intOf(n, 0));
  slot.dmg = Math.max(0, intOf(slot.dmg, 0) + add);
  // r318 Stage 2b：GM 补伤害必须同时进「本周累计」，否则 273（needDamage=4×bossHp）在联调里不可达。
  const key = gmWeekOf(Date.now()).key;
  if (!slot.weekDmg || slot.weekDmg.key !== key) slot.weekDmg = { key, dmg: 0 };
  slot.weekDmg.dmg = Math.max(0, intOf(slot.weekDmg.dmg, 0) + add);
  return slot.dmg;
}

/**
 * 联调脚手架（GM gbJx）：把本周捐献次数（guildInfoPayload.weekJXNum 的来源）直接置成 n。
 * 273 的 awardsCondition 门槛读的正是 donate.money + donate.gold，验收时不必真捐 10 次
 * （239 每次要扣 1000 帮派资金，跨 10 轮很慢且会污染别的断言）。
 */
export function gbJx(p: PlayerRecord | null | undefined, n: unknown): number {
  const g = gbGuildOf(p);
  if (!g) return -1;
  const want = Math.max(0, intOf(n, 0));
  // r349 Batch 11C：273 门槛改读本周捐献次数（guild.ts donateWeek），GM 脚手架同步置该台账。
  g.donateWeek = { key: gmWeekOf(Date.now()).key, money: want };
  return want;
}

/** 复位（GM gbReset）：清掉本公会全部帮派 Boss 状态。 */
export function gbReset(p: PlayerRecord | null | undefined): number {
  const g = gbGuildOf(p);
  if (!g) return -1;
  const n = Object.keys(g.boss ?? {}).length;
  g.boss = {};
  return n;
}

/**
 * r320 Stage 1（拍板 4 附带修复）：帮派 Boss 地图页的真实状态（S2C_277 BangPaiBossMap）。
 *
 * 修复两个 r319 遗留缺陷：
 *  ① `copyscene.guildBossMapBody(lv)` 用的是**全局** `eventDeadlines['gboss:' + row.id]`，
 *     公会 A 开打的场次窗口会被公会 B 直接复用（跨公会串扰）；这里改成按 `guildId:rowId`
 *     记账的进程内窗口，每个公会各自一套倒计时。
 *  ② 旧实现恒返回**满血 + 满宝箱**（currHp = bossHp、surplusBoxNum = maxChest），
 *     与 GuildBossDlg 的进度条、272 的开箱判定都对不上。这里读真实 slot：
 *     currHp = bossHp - slot.dmg，surplusBoxNum = maxChest - slot.box。
 *
 * `lefttime` 是**剩余毫秒数**（客户端 FubenView.showGuildBossInfo 直接传给 TimerComp.startTimer(ms)），
 * 未召唤时也给一个满窗口（1800000 ms）—— 与旧行为一致，
 * 因为官服没召唤时该面板仍显示倒计时（GuildBossDlg 只把它当展示）。
 */
const gbMapWindows = new Map<string, number>();
export const GB_MAP_WINDOW_MS = 30 * 60 * 1000;

/** 测试用：清掉场次窗口缓存（`check-guildboss --unit` 的隔离断言用）。 */
export function gbMapResetWindows(): void { gbMapWindows.clear(); }

export interface GbMapState {
  currHp: number;
  surplusBoxNum: number;
  boxNum: number;
  lefttime: number;
}

export function gbMapState(
  p: PlayerRecord | null | undefined,
  mapIdRaw?: unknown,
  now = Date.now(),
): GbMapState {
  const row = gbRowOfMap(mapIdRaw) ?? gbRows()[0] ?? null;
  if (!row) return { currHp: 1, surplusBoxNum: 0, boxNum: 0, lefttime: GB_MAP_WINDOW_MS };
  const g = gbGuildOf(p);
  const slot = g ? gbSlotOf(g, row.id, false) : null;
  const hp = gbBossHp(row);
  const maxChest = Math.max(0, row.maxChest);
  const dmg = Math.max(0, intOf(slot?.dmg, 0));
  const box = Math.max(0, intOf(slot?.box, 0));
  // 场次窗口按「公会 + Boss」隔离，绝不跨公会复用
  const key = `${String(g?.id ?? '')}:${row.id}`;
  let until = gbMapWindows.get(key) ?? 0;
  if (until <= now) {
    until = now + GB_MAP_WINDOW_MS;
    gbMapWindows.set(key, until);
  }
  return {
    currHp: Math.max(0, hp - dmg),
    surplusBoxNum: Math.max(0, maxChest - box),
    boxNum: maxChest,
    lefttime: Math.max(1000, Math.round(until - now)),
  };
}
