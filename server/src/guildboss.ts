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
 */
import { readFileSync } from 'node:fs';
import type { PlayerRecord } from './store.ts';
import { gbHarmFor } from './guildbossharm.ts';
import { gmWeekOf } from './guildmine.ts';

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
  box: Array<{ cost: number; itemId: string }>;
}

const ROW_CACHE: { rows: GbRow[] | null } = { rows: null };

function readTable(name: string): string[][] {
  const txt = readFileSync(new URL('../../server/data/config/' + name + '.txt', import.meta.url), 'utf8');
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

/** '7500,I0040025;...' 形状的宝箱阶梯（第 n 个宝箱要多少帮派资金 + 开什么）。 */
export function gbBoxLadder(spec: unknown): Array<{ cost: number; itemId: string }> {
  const out: Array<{ cost: number; itemId: string }> = [];
  for (const part of String(spec ?? '').split(';')) {
    const seg = part.split(',');
    const cost = intOf(seg[0], 0);
    const itemId = strOf(seg[1]);
    if (cost > 0 && itemId) out.push({ cost, itemId });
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

export interface GbSlot {
  /** 1 = 已召唤（Boss 活着或已击杀待领奖），0 缺省 = 未召唤 */
  on?: number;
  /** 本轮累计伤害（guildbossharm.gbHarmFor 口径） */
  dmg?: number;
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

function gbSlotOf(g: GuildLike, id: string, create = false): GbSlot | null {
  const slots = gbSlots(g);
  const cur = slots[id];
  if (cur) return cur;
  if (!create) return null;
  const fresh: GbSlot = {};
  slots[id] = fresh;
  return fresh;
}

/** 本公会该 Boss 的累计伤害：召唤后按成员逐个 gbHarmFor 求和（与 275/276/281 同源）。 */
export function gbSumDamage(g: GuildLike | null, row: GbRow): number {
  if (!g) return 0;
  const slot = gbSlotOf(g, row.id, false);
  if (!slot?.on) return 0;
  const base = Math.max(0, intOf(slot.dmg, 0));
  const fromMembers = (g.members ?? []).reduce(
    (n, m) => n + gbHarmFor(String(m.id ?? ''), intOf(m.lv, 1), Math.max(1, intOf(g.lv, 1)), row.id),
    0,
  );
  return base + fromMembers;
}

function gbKilled(g: GuildLike | null, row: GbRow): boolean {
  if (!g) return false;
  const slot = gbSlotOf(g, row.id, false);
  if (!slot?.on) return false;
  return gbSumDamage(g, row) >= Math.max(1, row.needDamage);
}

/** 274 BangPaiBossListResp：每条 config 行一行 bossInfo，mapId = GuildBossData.id。 */
export function gbListBody(p: PlayerRecord | null | undefined, now = Date.now()) {
  const g = gbGuildOf(p);
  const week = gmWeekOf(now);
  const bossInfo = gbRows().map((row) => {
    const slot = g ? gbSlotOf(g, row.id, false) : null;
    const on = slot?.on ? 1 : 0;
    const sum = gbSumDamage(g, row);
    const killed = on === 1 && sum >= Math.max(1, row.needDamage);
    const claimed = String(slot?.claim ?? '') === week.key;
    const status = on !== 1 ? 0 : claimed ? 2 : killed ? 1 : 0;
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
    }
  }
  slot.on = 1;
  slot.dmg = 0;
  slot.box = 0;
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
  if (!gbKilled(g, row)) return { ok: false, reason: 'not-killed' };
  const weekJX = intOf(g.donate?.money, 0) + intOf(g.donate?.gold, 0);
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
  if (intOf(g.money, 0) < step.cost) return { ok: false, reason: 'guild-money', cost: step.cost };
  g.money = intOf(g.money, 0) - step.cost;
  slot.box = idx + 1;
  return { ok: true, reason: '', cost: step.cost, boxItem: step.itemId, id: row.id };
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
  slot.dmg = Math.max(0, intOf(slot.dmg, 0) + intOf(n, 0));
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
  g.donate = { money: want, gold: 0 };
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
