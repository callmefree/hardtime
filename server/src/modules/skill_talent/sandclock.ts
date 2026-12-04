/**
 * 第 138 轮：时空沙漏 SandClock 族（1601 / 1602 / 1603 / 1604 / 1605 / 1606）。
 *
 * 整族 hot-only：旧表 proto/msgmap.json 里 1591-1606 整段不存在 → index.ts 每个 handler 先判 isHot()。
 * 客户端硬约束（逐条读 client-hot 得到）：
 *   ① 1603 的 resp 是 IntStrList{list:IntStrMsg[], str}：str = 星级，客户端 Number(t.str) 之后直接进
 *      StarPowerData.filter(lv==starLv)[0].needPoints / .magicAttrs，**无判空** → str 必须是 0..650 的整数；
 *      list 每项的 intValue 会被累加成 allStatsNum，strValue 只是版本标签。
 *   ② 1606 的 resp 是 Int2Msg{it1 旧星, it2 新星}：客户端 0==code 后 refresh 并 getDiffAttr(it1,it2)，
 *      里面 StarPowerData.filter(lv==it1)/[lv==it2] 都取 [0] 无判空 → 两个等级都必须在表里且 it2 = it1+1。
 *   ③ 1605 的 resp TaskDataAndSerProgress.taskData 每条 Accepttask.list 必须 **>=1 行**
 *      （客户端读 i.list[0].it2 取进度；空 repeated 被 protobufjs 丢弃成 undefined 就崩）。
 *   ④ 1602 是纯推送：dealMsg_1602(t,e) 只认 0==code 后 taskDataInfo.set(e.id, e) → 领取成功后推更新后的那一行。
 *   ⑤ 1604 的 resp TbcJobTalentMsg.viewPlayer 至少 1 项：refreshTab 读 roleInfo[i]，selectTab(0) 直接解引用
 *      roleInfo[0].playerMsg（无判空），且 playerMsg.vocation 要能查图标。
 *   ⑥ 任务链：客户端 getShowTaskList 自己按 nextId 走链，status==3 才递归下一段，最后过滤 ignore==1。
 *      所以服务端只需下发「每链当前段」+ 其前面的已领段（否则被省略的已领段会 fallback 成 status 1）。
 *
 * 诚实边界：
 *   - 858 行 SandClockTaskData 里只有 4 类条件能派生真进度：
 *     F_AccPlayerLevelVer（p.lv，version=1 时按客户端 getShowLevel 口径整体减 1000）、
 *     F_AccFinishTaskCountVer（p.doneTasks.length）、F_AccFinishTaskByIdVer（doneTasks.includes）、
 *     F_CardNumVer（Object.keys(p.cards).length）；其余 23 类条件恒未达成（status 1）。
 *   - 群星点数（11008）走玩家台账 p.shaLou.points（按时间线版本分桶），不写进背包；
 *     领取奖励时 11008 → 点数、10004 → p.gold，其它道具只写日志不发放。
 *   - 星级提升的属性（StarPowerData.magicAttrs/Pars）是**展示值**，不写进战斗属性；
 *     星级上限取表内最大 lv（650），到顶后 1606 回 code -1（客户端按钮置灰）。
 */
import { readFileSync } from 'node:fs';
import type { PlayerRecord } from '../../core/store.ts';

const SEP = String.fromCharCode(96);

interface Table {
  head: string[];
  rows: string[][];
}

const cache = new Map<string, Table>();

function table(name: string): Table {
  const hit = cache.get(name);
  if (hit) return hit;
  const raw = readFileSync(new URL('../../../data/config/' + name, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
  const lines = raw.split('\n').filter((l) => l.length > 0);
  const t: Table = { head: (lines[0] ?? '').split(SEP), rows: lines.slice(2).map((l) => l.split(SEP)) };
  cache.set(name, t);
  return t;
}

function col(head: string[], row: string[], name: string, fallback = ''): string {
  const i = head.indexOf(name);
  if (i < 0) return fallback;
  const v = row[i];
  return v === undefined || v === null || v === '' ? fallback : String(v);
}

function pairs(v: string): Array<{ id: string; n: number }> {
  return v
    ? v.split(';').map((s) => s.trim()).filter((s) => s.length > 0).map((s) => {
        const [id, n] = s.split(',');
        return { id: String(id ?? '').trim(), n: Number(n ?? 0) };
      })
    : [];
}

/** 时间线：id=1000 version=0 / id=1001 version=1；客户端按 MenuData.version 反查 */
export interface ScLine {
  id: string;
  version: number;
  textName: string;
}

let _lines: ScLine[] | null = null;

export function scLines(): ScLine[] {
  if (_lines) return _lines;
  const t = table('SandClockTimeLine.txt');
  _lines = t.rows
    .filter((r) => col(t.head, r, 'id'))
    .map((r) => ({
      id: col(t.head, r, 'id'),
      version: Number(col(t.head, r, 'version', '0')),
      textName: col(t.head, r, 'textName', ''),
    }))
    .sort((a, b) => a.version - b.version);
  return _lines;
}

export function scQunXingItem(): string {
  const t = table('SandClockConstData.txt');
  const row = t.rows.find((r) => col(t.head, r, 'key') === 'qunXingItem');
  return row ? col(t.head, row, 'value', '11008') : '11008';
}

export interface ScMenu {
  id: string;
  lineId: string;
  version: number;
  typename: string;
}

let _menus: ScMenu[] | null = null;

export function scMenus(): ScMenu[] {
  if (_menus) return _menus;
  const t = table('SandClockMenuData.txt');
  const lineOf = (lineId: string) => scLines().find((l) => l.id === lineId)?.version ?? 0;
  _menus = t.rows
    .filter((r) => col(t.head, r, 'id'))
    .map((r) => {
      const lineId = col(t.head, r, 'version', scLines()[0]?.id ?? '1000');
      return {
        id: col(t.head, r, 'id'),
        lineId,
        version: lineOf(lineId),
        typename: col(t.head, r, 'typename', ''),
      };
    });
  return _menus;
}

export interface ScTask {
  id: string;
  next: string;
  group: string;
  menuId: string;
  condition: string;
  pars: string[];
  reward: string;
}

let _tasks: ScTask[] | null = null;

export function scTasks(): ScTask[] {
  if (_tasks) return _tasks;
  const t = table('SandClockTaskData.txt');
  _tasks = t.rows
    .filter((r) => col(t.head, r, 'id') && col(t.head, r, 'ignore') !== '1')
    .map((r) => ({
      id: col(t.head, r, 'id'),
      next: col(t.head, r, 'nextId'),
      group: col(t.head, r, 'groupId'),
      menuId: col(t.head, r, 'type'),
      condition: col(t.head, r, 'condition'),
      pars: col(t.head, r, 'conditionPars') ? col(t.head, r, 'conditionPars').split(',') : [],
      reward: col(t.head, r, 'reward'),
    }));
  return _tasks;
}

export function scTaskOf(idRaw: string): ScTask | null {
  const id = String(idRaw ?? '').trim();
  return scTasks().find((r) => r.id === id) ?? null;
}

/** 某菜单的全部任务（配置顺序） */
export function scMenuTasks(menuIdRaw: string): ScTask[] {
  const menuId = String(menuIdRaw ?? '').trim();
  return scTasks().filter((r) => r.menuId === menuId);
}

export interface ScStar {
  id: string;
  lv: number;
  maxLv: number;
  need: { id: string; n: number };
  attrs: string[];
  pars: number[];
}

let _stars: ScStar[] | null = null;

export function scStars(): ScStar[] {
  if (_stars) return _stars;
  const t = table('SandClockStarPowerData.txt');
  _stars = t.rows
    .filter((r) => col(t.head, r, 'id'))
    .map((r) => ({
      id: col(t.head, r, 'id'),
      lv: Number(col(t.head, r, 'lv', '0')),
      maxLv: Number(col(t.head, r, 'maxLv', '650')),
      need: pairs(col(t.head, r, 'needPoints'))[0] ?? { id: scQunXingItem(), n: 0 },
      attrs: col(t.head, r, 'magicAttrs') ? col(t.head, r, 'magicAttrs').split(';').filter(Boolean) : [],
      pars: col(t.head, r, 'magicAttrsPars')
        ? col(t.head, r, 'magicAttrsPars').split(';').map((x) => Number(x) || 0)
        : [],
    }))
    .sort((a, b) => a.lv - b.lv);
  return _stars;
}

export function scStarRow(lvRaw: number): ScStar | null {
  const lv = Math.max(0, Math.trunc(Number(lvRaw) || 0));
  return scStars().find((r) => r.lv === lv) ?? null;
}

export function scStarMaxLv(): number {
  const last = scStars()[scStars().length - 1];
  return last ? last.maxLv : 650;
}

export interface ScState {
  points: Record<string, number>;
  starLv: number;
  tasks: Record<string, { status?: number; it1?: number; it2?: number }>;
}

export function scStateOf(p: PlayerRecord | null | undefined): ScState {
  if (!p) return { points: {}, starLv: 0, tasks: {} };
  if (!p.shaLou) p.shaLou = { points: {}, starLv: 0, tasks: {} };
  const st = p.shaLou;
  if (!st.points) st.points = {};
  if (!st.tasks) st.tasks = {};
  if (!Number.isFinite(st.starLv)) st.starLv = 0;
  return st as ScState;
}

export function scStarLvOf(p: PlayerRecord | null | undefined): number {
  const st = scStateOf(p);
  const max = scStarMaxLv();
  return Math.min(max, Math.max(0, Math.trunc(Number(st.starLv) || 0)));
}

export function scPointsOf(p: PlayerRecord | null | undefined, version: number): number {
  const st = scStateOf(p);
  return Number(st.points[String(version)] ?? 0);
}

export function scTotalPoints(p: PlayerRecord | null | undefined): number {
  const st = scStateOf(p);
  return Object.values(st.points).reduce((n, v) => n + (Number(v) || 0), 0);
}

/** 1603：str = 星级；list = 每条时间线一桶点数 */
export function scStatsPayload(p: PlayerRecord | null | undefined): { str: string; list: Array<{ strValue: string; intValue: number }> } {
  return {
    str: String(scStarLvOf(p)),
    list: scLines().map((l) => ({ strValue: String(l.version), intValue: scPointsOf(p, l.version) })),
  };
}

/** 条件目标值：F_AccPlayerLevelVer 在 version=1 时间线上按客户端 getShowLevel(t, need) = need-1000 口径 */
export function scTargetOf(task: ScTask): number {
  const version = Number(task.pars[0] ?? 0);
  const raw = Number(task.pars[1] ?? 1) || 1;
  if (task.condition === 'F_AccPlayerLevelVer') return version === 1 ? Math.max(1, raw - 1000) : raw;
  if (task.condition === 'F_AccFinishTaskByIdVer') return 1;
  return raw > 0 ? raw : 1;
}

/** 进度：只有 4 类条件能派生真值，其余恒 0 */
export function scProgressOf(p: PlayerRecord | null | undefined, task: ScTask): number {
  if (!p) return 0;
  const version = Number(task.pars[0] ?? 0);
  const target = scTargetOf(task);
  switch (task.condition) {
    case 'F_AccPlayerLevelVer': {
      const lv = Number(p.lv ?? 0) || 0;
      const shown = version === 1 ? Math.max(0, lv - 1000) : lv;
      return Math.max(0, Math.min(shown, target));
    }
    case 'F_AccFinishTaskCountVer': {
      const done = (p.doneTasks ?? []).length;
      return Math.max(0, Math.min(done, target));
    }
    case 'F_AccFinishTaskByIdVer': {
      const need = String(task.pars[1] ?? '');
      return need && (p.doneTasks ?? []).includes(need) ? 1 : 0;
    }
    case 'F_CardNumVer': {
      const n = Object.keys(p.cards ?? {}).length;
      return Math.max(0, Math.min(n, target));
    }
    default:
      return 0;
  }
}

/** 状态：3 已领 / 2 可领 / 1 未达成（客户端只有这三个分支） */
export function scStatusOf(p: PlayerRecord | null | undefined, task: ScTask): number {
  const st = scStateOf(p);
  if (Number(st.tasks[task.id]?.status ?? 0) === 3) return 3;
  return scProgressOf(p, task) >= scTargetOf(task) ? 2 : 1;
}

/** 单条 Accepttask：list 必须 >=1 行（客户端读 list[0].it2） */
export function scTaskRow(p: PlayerRecord | null | undefined, task: ScTask): {
  id: string;
  status: number;
  list: Array<{ it1: number; it2: number }>;
} {
  const progress = scProgressOf(p, task);
  return { id: task.id, status: scStatusOf(p, task), list: [{ it1: 0, it2: progress }] };
}

/** 一条链上要下发的行：从链头走到第一个「未领取」的段（含它前面的已领段） */
function chainRows(p: PlayerRecord | null | undefined, head: ScTask, all: ScTask[]): ScTask[] {
  const byId = new Map(all.map((r) => [r.id, r]));
  const out: ScTask[] = [];
  let cur: ScTask | undefined = head;
  const seen = new Set<string>();
  while (cur && !seen.has(cur.id)) {
    seen.add(cur.id);
    out.push(cur);
    if (scStatusOf(p, cur) !== 3) break;
    cur = cur.next ? byId.get(cur.next) : undefined;
  }
  return out;
}

/** 某菜单的「当前段」任务（组内按链走；无序号的散任务原样保留） */
export function scMenuChain(p: PlayerRecord | null | undefined, menuIdRaw: string): ScTask[] {
  const all = scMenuTasks(menuIdRaw);
  const isNext = new Set(all.map((r) => r.next).filter(Boolean));
  const out: ScTask[] = [];
  const emitted = new Set<string>();
  for (const task of all) {
    if (!task.group) {
      out.push(task);
      emitted.add(task.id);
      continue;
    }
    if (isNext.has(task.id)) continue;
    for (const row of chainRows(p, task, all)) {
      if (emitted.has(row.id)) continue;
      emitted.add(row.id);
      out.push(row);
    }
  }
  return out;
}

/** 1605：某菜单的进度载荷 */
export function scTaskPayload(
  p: PlayerRecord | null | undefined,
  menuIdRaw: string,
): { taskData: Array<{ id: string; status: number; list: Array<{ it1: number; it2: number }> }>; serProgress: number } {
  const rows = scMenuChain(p, menuIdRaw);
  return { taskData: rows.map((r) => scTaskRow(p, r)), serProgress: scTotalPoints(p) };
}

/** 登录载荷 shiKongShaLouInfo：所有菜单的当前段（客户端按 id 建表，不区分菜单） */
export function scLoginRows(p: PlayerRecord | null | undefined): Array<{ id: string; status: number; list: Array<{ it1: number; it2: number }> }> {
  const out: Array<{ id: string; status: number; list: Array<{ it1: number; it2: number }> }> = [];
  const seen = new Set<string>();
  for (const menu of scMenus()) {
    for (const task of scMenuChain(p, menu.id)) {
      if (seen.has(task.id)) continue;
      seen.add(task.id);
      out.push(scTaskRow(p, task));
    }
  }
  return out;
}

export function scRewards(taskIdRaw: string): Array<{ id: string; n: number }> {
  const task = scTaskOf(taskIdRaw);
  return task ? pairs(task.reward) : [];
}

export interface ScClaim {
  ok: boolean;
  reason: string;
  /** 被领取的任务 id */
  taskId: string;
  /** 领取后该行的最新载荷（S2C_1602 推送用） */
  row: { id: string; status: number; list: Array<{ it1: number; it2: number }> } | null;
}

/** 1601：领取该菜单里第一条 status==2 的任务（请求没有任务 id，客户端点的是某一行，但服务端只能按菜单推断） */
export function scClaim(p: PlayerRecord | null | undefined, menuIdRaw: string): ScClaim {
  if (!p) return { ok: false, reason: 'no-player', taskId: '', row: null };
  const menuId = String(menuIdRaw ?? '').trim();
  if (!scMenus().some((m) => m.id === menuId)) return { ok: false, reason: 'bad-menu', taskId: '', row: null };
  const ready = scMenuChain(p, menuId).find((t) => scStatusOf(p, t) === 2);
  if (!ready) return { ok: false, reason: 'none', taskId: '', row: null };
  const st = scStateOf(p);
  st.tasks[ready.id] = { status: 3, it1: 0, it2: scProgressOf(p, ready) };
  return { ok: true, reason: 'ok', taskId: ready.id, row: scTaskRow(p, ready) };
}

/** 1606：花群星点数升一星（消耗取当前星级那一行的 needPoints） */
export function scUpgradeStar(p: PlayerRecord | null | undefined): { ok: boolean; reason: string; from: number; to: number; need: number } {
  if (!p) return { ok: false, reason: 'no-player', from: 0, to: 0, need: 0 };
  const from = scStarLvOf(p);
  const max = scStarMaxLv();
  if (from >= max) return { ok: false, reason: 'max-star', from, to: from, need: 0 };
  const row = scStarRow(from) ?? scStarRow(from + 1);
  const need = row ? row.need.n : 0;
  const total = scTotalPoints(p);
  if (need <= 0) return { ok: false, reason: 'no-cost', from, to: from, need: 0 };
  if (total < need) return { ok: false, reason: 'no-points', from, to: from, need };
  // 按时间线顺序扣点数（客户端 allStatsNum 是各桶之和，扣哪桶只影响展示）
  const st = scStateOf(p);
  let left = need;
  for (const line of scLines()) {
    if (left <= 0) break;
    const key = String(line.version);
    const have = Number(st.points[key] ?? 0) || 0;
    if (have <= 0) continue;
    const take = Math.min(have, left);
    st.points[key] = have - take;
    left -= take;
  }
  st.starLv = from + 1;
  return { ok: true, reason: 'ok', from, to: st.starLv, need };
}

/** 1604：天赋总览只回自己一人（跨服榜单未建模） */
export function scTalentPayload(vp: unknown): { viewPlayer: unknown[] } {
  return { viewPlayer: [vp] };
}

/** 奖励入账（11008 = 群星点数，10004 = 绑钻；其余只记日志），返回实际发放记录 */
export function scGrant(
  p: PlayerRecord,
  rewards: Array<{ id: string; n: number }>,
  version: number,
): Array<{ id: string; n: number; via: string }> {
  const st = scStateOf(p);
  const out: Array<{ id: string; n: number; via: string }> = [];
  const pointId = scQunXingItem();
  for (const rw of rewards) {
    if (rw.id === pointId) {
      const key = String(version);
      st.points[key] = (Number(st.points[key] ?? 0) || 0) + rw.n;
      out.push({ id: rw.id, n: rw.n, via: 'points' });
    } else if (rw.id === '10004') {
      p.gold = (p.gold ?? 0) + rw.n;
      out.push({ id: rw.id, n: rw.n, via: 'gold' });
    } else if (rw.id === '10002') {
      p.money = (p.money ?? 0) + rw.n;
      out.push({ id: rw.id, n: rw.n, via: 'money' });
    } else {
      out.push({ id: rw.id, n: rw.n, via: 'skip' });
    }
  }
  return out;
}

export function scMenuVersion(menuIdRaw: string): number {
  const menuId = String(menuIdRaw ?? '').trim();
  return scMenus().find((m) => m.id === menuId)?.version ?? 0;
}
