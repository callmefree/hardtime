/**
 * 第 118 轮起：公会津贴 GuildJinTie 族。
 *
 * 客户端 client-hot/GuildShangHuiDlg.ts / GuildMyJinTieListDlg.ts / GuildJinTieInfoDlg.ts /
 * GuildJinTieRewardDlg.ts / ChatItem.ts：
 *   1951 (bodyless)        -> GuildJinTieList    公会津贴面板列表（谁发了多少、我领没领）
 *   1952 (bodyless)        -> MyGuildJinTieList  我的津贴赠送列表（按 place 分组的可送类型）
 *   1953 {intValue:模式, strValue:类型 id} -> IdsMsg{strs:本次送出的类型 id}
 *        GuildMyJinTieListDlg 单个按钮发 {strValue: typelist[0], intValue: 1}，
 *        button_sendAll 发 {intValue: 2, strValue: ''}；成功回调 for (t of e.strs) 逐条发公会频道弹幕，
 *        然后再发 C2S_1952 刷新 → strs 必须 >=1 行（defaults:false 下空 repeated 会被省略，.length 崩）。
 *   1954 {str: 类型 id} -> GuildJinTieInfo{jinTieId,getCount,getNum,getInfo[]}
 *        GuildJinTieInfoDlg.renderItem 读 getInfo 的 playerName/curTouxinag/curTouXiangKuang/getTime/getCount
 *        以及配置 name/tempId(isNo) → getInfo 至少 1 行，时间必须是毫秒字符串。
 *   1955 {str: 类型 id} -> 无 resp 类型，只回 code 帧（ChatItem 点击聊天里的津贴链接后先 1955 再 1954）。
 *   1956 (服务端推送) -> IdsMsg{strs:[类型 id]}
 *        GuildManager.dealMsg_1956 把它塞进 jintieQueue 并打开 GuildJinTieRewardDlg 逐条弹奖励。
 *
 * 台账（p.jinTie）：{ day, sent:{类型 id -> 今日已送次数}, records:[{typeId,playerId,playerName,getTime,getCount,isGet}] }
 *   - 可送数量 = 背包里该类型 wuPinId 的数量（GuildJinTieAttData.wuPinId，I0011001..I0011010）；
 *   - 每日次数上限 = GuildJinTieAttData.times（GuildConstData 本地缺表，dayLimtSe 无法读取，按类型次数拟合）；
 *   - 跨天时 sent 清空，records 保留（1954 展示历史）。
 *
 * 载荷不变量（protobufjs defaults:false，客户端 .sort()/.length 不判空）：
 *  - items / getInfo / strs 一律 >=1 行；time 是毫秒字符串；reCount 非负整数。
 *  - jinTieId 必须命中 GuildJinTieAttData（renderJinTieItem 对 getData 与 getCfgById(d.icon) 无 null 保护）。
 */
import { readFileSync } from 'node:fs';

const SEP = '\u0060';
type Row = Record<string, string>;
const cache = new Map<string, Row[]>();

function readTable(name: string): Row[] {
  const hit = cache.get(name);
  if (hit) return hit;
  let rows: Row[] = [];
  try {
    const txt = readFileSync(new URL('../../../data/config/' + name + '.txt', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
    const lines = txt.split('\n').filter((l) => l.length > 0);
    const head = (lines[0] ?? '').split(SEP);
    rows = lines.slice(2).map((line) => {
      const parts = line.split(SEP);
      const o: Row = {};
      for (let i = 0; i < head.length; i++) o[head[i]] = parts[i] ?? '';
      return o;
    });
  } catch {
    rows = [];
  }
  cache.set(name, rows);
  return rows;
}

export interface JtRow {
  id: string;
  name: string;
  times: number;
  rewardId: string;
  rewardNum: number;
  wuPinId: string;
  place: number;
  icon: string;
}

export interface JtRecord {
  typeId: string;
  playerId: string;
  playerName: string;
  getTime: string;
  getCount: number;
  isGet: number;
}

export interface JtState {
  day: string;
  sent: Record<string, number>;
  records: JtRecord[];
}

export interface JtStore {
  jinTie?: JtState;
}

/** GuildJinTieAttData 的规范化行（缺表时返回空数组，调用方必须兜底 >=1 行） */
export function jtRows(): JtRow[] {
  return readTable('GuildJinTieAttData').map((r) => {
    const reward = String(r.reward ?? '').split(',');
    const times = Number(String(r.times ?? '0').trim());
    return {
      id: String(r.id ?? ''),
      name: String(r.name ?? r.id ?? ''),
      times: Number.isFinite(times) && times > 0 ? times : 1,
      rewardId: String(reward[0] ?? '10004').trim() || '10004',
      rewardNum: Number(String(reward[1] ?? '0').trim()) || 1,
      wuPinId: String(r.wuPinId ?? '').trim(),
      place: Number(String(r.place ?? '0').trim()) || 0,
      icon: String(r.icon ?? '').trim(),
    };
  });
}

export function jtRowOf(idRaw: unknown): JtRow | undefined {
  const id = String(idRaw ?? '');
  return jtRows().find((r) => r.id === id);
}

/** 首选真实配置行（JinTie011），缺表时给一条硬编码兜底 */
function primaryRow(): JtRow {
  return jtRowOf('JinTie011') ?? jtRows()[0] ??
    { id: 'JinTie011', name: '绑钻津贴(小)', times: 10, rewardId: '10004', rewardNum: 100, wuPinId: 'I0011006', place: 6, icon: '10004' };
}

function dayKey(now: number): string {
  const d = new Date(now);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return y + '-' + m + '-' + dd;
}

/** 台账读写（跨天只清 sent，records 保留） */
export function jtStateOf(p: (JtStore & Record<string, unknown>) | null | undefined, now = Date.now()): JtState {
  const holder = (p ?? {}) as JtStore;
  const today = dayKey(now);
  const cur = holder.jinTie;
  if (!cur || typeof cur !== 'object') {
    const fresh: JtState = { day: today, sent: {}, records: [] };
    holder.jinTie = fresh;
    return fresh;
  }
  if (!cur.sent || typeof cur.sent !== 'object') cur.sent = {};
  if (!Array.isArray(cur.records)) cur.records = [];
  if (cur.day !== today) {
    cur.day = today;
    cur.sent = {};
  }
  return cur;
}

/** 背包里该类型的可送数量（counter 由调用方注入 countItem，避免模块反向依赖 index.ts） */
export function jtOwnedOf(row: JtRow, counter: (tempId: string) => number): number {
  if (!row.wuPinId) return 0;
  const n = counter(row.wuPinId);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

/** 今日还能送几次该类型 */
export function jtRemainOf(st: JtState, row: JtRow): number {
  const used = Number(st.sent[row.id] ?? 0) || 0;
  return Math.max(0, row.times - used);
}

/** 1952 我的津贴赠送列表：按拥有数量给出真实行；一件都没有时给 1 行 0 件（保持 >=1 行不变量） */
export function myJinTieListPayload(p?: (JtStore & Record<string, unknown>) | null, counter?: (tempId: string) => number, now = Date.now()) {
  const count = counter ?? (() => 0);
  const st = p ? jtStateOf(p, now) : { day: dayKey(now), sent: {}, records: [] as JtRecord[] };
  const rows = jtRows();
  const items: Array<{ strValue: string; intValue: number }> = [];
  let remain = 0;
  for (const row of rows) {
    const owned = p ? jtOwnedOf(row, count) : 0;
    remain += Math.min(owned, jtRemainOf(st, row));
    if (owned > 0) items.push({ strValue: row.id, intValue: owned });
  }
  if (items.length === 0) {
    const r = primaryRow();
    items.push({ strValue: r.id, intValue: 0 });
  }
  return { items, reCount: remain };
}

/** 1951 公会津贴列表：有真实赠送记录就按记录渲染，没有就沿用第 118 轮的占位行 */
export function jinTieListPayload(now = Date.now(), p?: (JtStore & Record<string, unknown>) | null) {
  const st = p ? jtStateOf(p, now) : { day: dayKey(now), sent: {}, records: [] as JtRecord[] };
  const rows = jtRows();
  const items = st.records.slice(-20).map((rec) => {
    const row = rows.find((r) => r.id === rec.typeId);
    return {
      playerName: rec.playerName || '系统',
      jinTieId: rec.typeId,
      num: row ? row.rewardNum : rec.getCount,
      isGet: rec.isGet ? 1 : 0,
      time: rec.getTime,
      realId: rec.playerId,
    };
  });
  if (items.length === 0) {
    const r = primaryRow();
    items.push({ playerName: '系统', jinTieId: r.id, num: r.rewardNum, isGet: 0, time: String(now), realId: '' });
  }
  const remain = rows.reduce((acc, row) => acc + jtRemainOf(st, row), 0);
  return { items, reCount: remain };
}

export interface JtSendResult {
  ok: boolean;
  reason: string;
  strs: string[];
  records: JtRecord[];
}

/**
 * 1953 赠送：模式 1 = 送 specifed 类型一件，模式 2 = 一键把背包里所有可送类型各送一件（受每日次数限制）。
 * consume 由调用方注入 consumeItems；返回 strs 是本次真正送出的类型 id（>=1 才是成功）。
 */
export function jtSend(
  p: JtStore & Record<string, unknown>,
  modeRaw: unknown,
  typeRaw: unknown,
  counter: (tempId: string) => number,
  consume: (need: Array<{ tempId: string; count: number }>) => boolean,
  now = Date.now(),
  nameOf?: (p: JtStore & Record<string, unknown>) => { id: string; name: string },
): JtSendResult {
  const mode = Number(modeRaw) === 2 ? 2 : 1;
  const st = jtStateOf(p, now);
  const rows = jtRows();
  const who = nameOf ? nameOf(p) : { id: String((p as Record<string, unknown>).id ?? ''), name: String((p as Record<string, unknown>).name ?? '') };
  const wants: JtRow[] = [];
  if (mode === 1) {
    const row = jtRowOf(typeRaw);
    if (!row) return { ok: false, reason: 'unknown-type', strs: [], records: [] };
    wants.push(row);
  } else {
    for (const row of rows) {
      if (jtOwnedOf(row, counter) > 0 && jtRemainOf(st, row) > 0) wants.push(row);
    }
    if (wants.length === 0) return { ok: false, reason: 'nothing-to-send', strs: [], records: [] };
  }
  const strs: string[] = [];
  const fresh: JtRecord[] = [];
  for (const row of wants) {
    const owned = jtOwnedOf(row, counter);
    if (owned <= 0) continue;
    if (jtRemainOf(st, row) <= 0) continue;
    if (!consume([{ tempId: row.wuPinId, count: 1 }])) continue;
    st.sent[row.id] = (Number(st.sent[row.id] ?? 0) || 0) + 1;
    const rec: JtRecord = {
      typeId: row.id,
      playerId: String(who.id ?? ''),
      playerName: String(who.name ?? '') || '玩家',
      getTime: String(now),
      getCount: row.rewardNum,
      isGet: 0,
    };
    st.records.push(rec);
    if (st.records.length > 200) st.records.splice(0, st.records.length - 200);
    strs.push(row.id);
    fresh.push(rec);
  }
  if (strs.length === 0) {
    const row = wants[0];
    const reason = row && jtOwnedOf(row, counter) <= 0 ? 'no-item' : 'limit-reached';
    return { ok: false, reason, strs: [], records: [] };
  }
  return { ok: true, reason: '', strs, records: fresh };
}

/** 1954 津贴详情：GuildJinTieInfo（getInfo 至少 1 行，getTime 毫秒字符串） */
export function jtInfoPayload(p: (JtStore & Record<string, unknown>) | null | undefined, typeRaw: unknown, now = Date.now(), nameOf?: (p: JtStore & Record<string, unknown>) => { id: string; name: string }) {
  const st = p ? jtStateOf(p, now) : { day: dayKey(now), sent: {}, records: [] as JtRecord[] };
  const rows = jtRows();
  const row = jtRowOf(typeRaw) ?? primaryRow();
  const recs = st.records.filter((r) => r.typeId === row.id);
  const getInfo = recs.slice(-20).map((r) => ({
    playerId: r.playerId,
    playerName: r.playerName,
    curTouxinag: '',
    curTouXiangKuang: '',
    getTime: r.getTime,
    getCount: r.getCount,
    isNo1: r.isGet ? 1 : 0,
  }));
  if (getInfo.length === 0) {
    const who = p && nameOf ? nameOf(p) : { id: '', name: '系统' };
    getInfo.push({
      playerId: String(who.id ?? ''),
      playerName: String(who.name ?? '') || '系统',
      curTouxinag: '',
      curTouXiangKuang: '',
      getTime: String(now),
      getCount: row.rewardNum,
      isNo1: 0,
    });
  }
  const getNum = recs.reduce((acc, r) => acc + (Number(r.getCount) || 0), 0);
  return {
    jinTieId: row.id,
    getCount: recs.length,
    getNum,
    getInfo,
  };
}
