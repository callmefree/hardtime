// 第 166 轮：幻境 / 团本分层延续族 —— 942 / 943 / 949 / 1513 / 1514
//
// 五号只存在于热更表（proto/hot/msgmap.json）：
//   942  req=IntMsg      resp=DreamRankResp    —— HuanJingRankDlg 三个页签（rankType 1/3/5）
//   943  req=-           resp=IntStrMsgList    —— HuanJingBoxDlg 宝箱/离线收益领取（回调式）
//   949  req=Int2StrMsg  resp=-                —— HuanJingTiaoZhanDlg / HuanJingSettlementDlg 下一层挑战
//   1513 req=-           resp=DaMiJingList     —— TeamFubenManager.onGetFuBenStatus 团本分层首通列表
//   1514 req=IntStrMsg   resp=DaMiJingList     —— TeamFuBenCengDlg 首通奖励领取
// 旧表（proto/msgmap.json）这五号的 req/resp 全缺，handler 必须先 isHot() 判空 ack，
// 否则 ctx.send 会撞 "no response type for msgId"（编码只打日志、帧发不出去）。
//
// 客户端契约（逐条读过 client-hot，改动本文件前请复核）：
//   * 942 SingRankView.refreshTopThree 裸读 DreamRankPlayer[t].playerOtherInfo[0] 并 showPlayer，
//     所以每行 playerOtherInfo 必须 >=1；HuanJingRankItem.init 里 tab==1 分支裸读
//     playerInfo[0].touxiangId / vocation，playerInfo 也必须 >=1。
//   * 942 行内 times 非 0 走「用时」分支（formatChallengeDuration），为 0 才读 floor + hurtStr，
//     因此两种行都要自洽：time 榜给 times，难度榜给 floor(999=无限)+hurtStr。
//   * 942 rankMap 以 rankType 为键（HuanJingRankDlg.showSubView 传的 tabSelect 就是 type 1/3/5），
//     回包 rankType 必须原样回请求值，否则三个页签都取不到榜。
//   * 943 回调把 list[i].strValue 当 tempId、intValue 当数量直接 showRewardPanel。
//   * 949 无响应类型，客户端只判 code；成功后应真的换到目标层地图，否则面板停在旧层。
//   * 1513/1514 行语义：strValue=mapId、intValue=层数、intValue2 0=未开放 1=可领 2=已领，
//     TeamFuBenCengDlg.renderFloor 用 intValue2==1 决定首通宝箱红点，btn_tg 用它决定能否发 1514。
import { readFileSync } from 'node:fs';
import type { PlayerRecord } from '../../../core/store.ts';
import { viewPlayerOf, zhanliOf } from '../../../core/playerview.ts';

const SEP = String.fromCharCode(96);
const url = (name: string) => new URL('../../../../data/config/' + name, import.meta.url).pathname;

interface RawTable { head: string[]; rows: string[][]; }
const cache = new Map<string, RawTable>();

function readTable(name: string): RawTable {
  const hit = cache.get(name);
  if (hit) return hit;
  let t: RawTable;
  try {
    const lines = readFileSync(url(name), 'utf8').split('\n').map((s) => s.replace(/\r$/, ''));
    const head = String(lines[0] ?? '').split(SEP);
    const rows = lines.slice(2)
      .map((l) => l.split(SEP))
      .filter((c) => String(c[0] ?? '').trim() !== '');
    t = { head, rows };
  } catch {
    t = { head: [], rows: [] };
  }
  cache.set(name, t);
  return t;
}

function at(t: RawTable, row: string[], f: string): string {
  const i = t.head.indexOf(f);
  return i >= 0 ? String(row[i] ?? '') : '';
}

/** 把 "id1,v1;id2,v2" 解析成 Str2Msg[]（保留 0 值，供 941 items / profitPreview 复用）。 */
export function hjParseStr2List(raw: string): { strValue: string; strValue2: string }[] {
  const out: { strValue: string; strValue2: string }[] = [];
  for (const seg of String(raw ?? '').split(';')) {
    const s = seg.trim();
    if (!s) continue;
    const parts = s.split(',');
    const strValue = String(parts[0] ?? '').trim();
    const strValue2 = String(parts[1] ?? '').trim();
    if (!strValue || !strValue2) continue;
    out.push({ strValue, strValue2 });
  }
  return out;
}

/** "10002,2000;I0020005,50" -> [{tempId,count}]（只收 count>0 的段）。 */
export function hjParseItems(raw: string): { tempId: string; count: number }[] {
  const out: { tempId: string; count: number }[] = [];
  for (const { strValue, strValue2 } of hjParseStr2List(raw)) {
    const count = Number(strValue2);
    if (!Number.isFinite(count) || count <= 0) continue;
    out.push({ tempId: strValue, count: Math.round(count) });
  }
  return out;
}

// ---------------------------------------------------------------- 942 幻境排行

export interface HjPassRow { id: string; type: number; ceng: number; mapId: string; awards: string; }

/** HuanjingPassRewardData：id,type,ceng,mapId,awards,beilv,challengePreCond,...（359 行，type 1/3/5）。 */
export function hjPassRows(type?: number): HjPassRow[] {
  const t = readTable('HuanjingPassRewardData.txt');
  const want = Number(type) || 0;
  const out: HjPassRow[] = [];
  for (const r of t.rows) {
    const row: HjPassRow = {
      id: at(t, r, 'id'),
      type: Number(at(t, r, 'type')) || 0,
      ceng: Number(at(t, r, 'ceng')) || 0,
      mapId: at(t, r, 'mapId'),
      awards: at(t, r, 'awards'),
    };
    if (!row.id || row.ceng < 1) continue;
    if (want && row.type !== want) continue;
    out.push(row);
  }
  return out;
}

/** 某类幻境（1 单人 / 3 三人 / 5 五人）配置里的层数升序去重列表。 */
export function hjCengsOf(type: number): number[] {
  const set = new Set<number>();
  for (const r of hjPassRows(type)) set.add(r.ceng);
  return [...set].sort((a, b) => a - b);
}

/** 挑战校验用：按 (type,ceng,mapId) 找配置行；mapId 为空时只按 type+ceng 找。 */
export function hjChallengeRow(mapIdRaw: unknown, typeRaw: unknown, cengRaw: unknown): HjPassRow | null {
  const mapId = String(mapIdRaw ?? '').trim();
  const type = Number(typeRaw) || 0;
  const ceng = Number(cengRaw) || 0;
  if (ceng < 1 && !mapId) return null;
  for (const r of hjPassRows(type || undefined)) {
    if (ceng >= 1 && r.ceng !== ceng) continue;
    if (mapId && r.mapId !== mapId) continue;
    return r;
  }
  return null;
}

/** 请求值归一化：客户端发的是页签 type（1/3/5），兼容旧的页签下标（0/1/2）。 */
export function hjRankTypeOf(raw: unknown): number {
  const n = Number(raw);
  if (n === 3 || n === 5 || n === 1) return n;
  if (n === 0) return 1;
  if (n === 2) return 5;
  return 1;
}

const RANK_NAMES = ['剑影无痕', '烈焰狂歌', '幽夜孤星', '青风逐月', '铁血战魂', '霜月无归'];

interface HjRankRowIn {
  rank: number;
  floor: number;
  times: number;
  hurt: number;
  hurtStr: string;
  playerInfo: Record<string, unknown>[];
  playerOtherInfo: Record<string, unknown>[];
}

/**
 * 942 DreamRankResp。
 * 本地没有跨玩家幻境榜数据，榜单按配置层数合成（与 275/961 的合成榜同口径），
 * 但每行的 playerInfo / playerOtherInfo 都来自真实 ViewPlayer 快照（改 name/id 得到假名次行），
 * 这样 showPlayer / showPlayerHead 不会因为空 repeated 崩。
 */
export function hjRankPayload(p: PlayerRecord | null, rawIt: unknown): Record<string, unknown> {
  const rankType = hjRankTypeOf(rawIt);
  const cengs = hjCengsOf(rankType);
  const maxCeng = cengs.length ? cengs[cengs.length - 1] : 1;
  const base = p ? (viewPlayerOf(p) as unknown as Record<string, unknown>) : null;
  const selfMsg = (base?.playerMsg ?? {}) as Record<string, unknown>;
  const selfZhanli = p ? zhanliOf(p) : 1000;
  const rows: HjRankRowIn[] = [];
  const n = 6;
  const selfAt = 2; // 合成榜里把自己放在第 3 名，避免和「未上榜」态混淆
  for (let i = 0; i < n; i++) {
    const isSelf = i === selfAt && !!p;
    const pid = isSelf ? String(p?.id ?? 'hj-self') : 'hj-r' + rankType + '-' + (i + 1);
    const name = isSelf ? String(p?.name ?? '') : RANK_NAMES[i % RANK_NAMES.length];
    const lv = isSelf ? Number(p?.lv ?? 1) : Math.max(1, (Number(p?.lv ?? 1) || 1) + (n - i));
    const zhanli = isSelf ? selfZhanli : Math.max(1000, Math.round(selfZhanli * (1.2 - i * 0.05)));
    const touxiangId = isSelf ? String(selfMsg.touxiangId ?? '') : '';
    const touxiangKuangId = isSelf ? String(selfMsg.touxiangKuangId ?? '') : '';
    const info = {
      id: pid,
      name,
      lv,
      zhanli,
      touxiangId,
      talent: 0,
      race: isSelf ? Number(p?.race ?? 0) : 0,
      vocation: isSelf ? Number(p?.vocation ?? 0) : (i % 4) + 1,
      chengHaoId: '',
      serverId: '1',
      tbcLv: 0,
      touxiangKuangId,
    };
    const other = base
      ? {
          ...base,
          playerMsg: { ...(base.playerMsg as Record<string, unknown>), id: pid, name, lv, vocation: info.vocation, touxiangId, touxiangKuangId },
        }
      : { playerMsg: { id: pid, name, lv, vocation: info.vocation, touxiangId, touxiangKuangId, serverId: 1 } };
    const floor = Math.max(1, maxCeng - i);
    const timeRank = rankType !== 5;
    rows.push({
      rank: i + 1,
      floor: timeRank ? floor : (i === 0 ? 999 : floor),
      times: timeRank ? Math.max(1000, 900000 - i * 45000) : 0,
      hurt: 100000 - i * 9000,
      hurtStr: String(Math.max(1, 100000 - i * 9000)),
      playerInfo: [info],
      playerOtherInfo: [other],
    });
  }
  return {
    rankType,
    myRank: p ? selfAt + 1 : 0,
    DreamRankPlayer: rows,
    bossId: '',
    sllyRank: p ? String(selfAt + 1) : '',
    sllyNanDu: String(maxCeng),
    sllyHurt: String(rows[selfAt]?.hurt ?? 0),
  };
}

// ---------------------------------------------------------------- 943 幻境宝箱

/** HuanjingConst：key,value —— maxOfflineTime=24（小时）、offlineItem、offlineItemRate、offlineTime=7200000（毫秒）。 */
export function hjBoxConst(): { maxOfflineTime: number; offlineItem: string; offlineItemRate: string; offlineTime: number } {
  const t = readTable('HuanjingConst.txt');
  const get = (k: string, d: string) => {
    for (const r of t.rows) if (String(r[0] ?? '').trim() === k) return String(r[1] ?? '').trim() || d;
    return d;
  };
  return {
    maxOfflineTime: Number(get('maxOfflineTime', '24')) || 24,
    offlineItem: get('offlineItem', '10002,2000;I0020005,50'),
    offlineItemRate: get('offlineItemRate', '10002,0;I0020005,0'),
    offlineTime: Math.max(60000, Number(get('offlineTime', '7200000')) || 7200000),
  };
}

/** 已累积的离线毫秒（首次登录按一个完整窗口计，上限 offlineTime）。 */
export function hjBoxPendingMs(p: PlayerRecord | null, now: number): number {
  const win = hjBoxConst().offlineTime;
  const last = Number(p?.huanjingBox?.lastMs ?? 0);
  const from = last > 0 ? last : now - win;
  const diff = Math.max(0, Math.round(now - from));
  return Math.min(win, diff);
}

/** 按累积时长折算收益条目（每条至少 1 个，够 1 分钟才可领）。 */
export function hjBoxItems(p: PlayerRecord | null, now: number): { tempId: string; count: number }[] {
  const c = hjBoxConst();
  const pend = hjBoxPendingMs(p, now);
  if (pend < 60000) return [];
  const scale = pend / c.offlineTime;
  return hjParseItems(c.offlineItem).map((it) => ({ tempId: it.tempId, count: Math.max(1, Math.round(it.count * scale)) }));
}

export interface HjBoxResult {
  ok: boolean;
  reason: string;
  items: { tempId: string; count: number }[];
  hdEndTime: string;
}

/** 943：领取幻境宝箱（离线收益）。成功会写 huanjingBox.lastMs，由 index.ts 负责发货与存档。 */
export function hjBoxClaim(p: PlayerRecord, now: number): HjBoxResult {
  const win = hjBoxConst().offlineTime;
  const items = hjBoxItems(p, now);
  if (!items.length) {
    return { ok: false, reason: 'too-early', items: [], hdEndTime: String(now + Math.max(0, win - hjBoxPendingMs(p, now))) };
  }
  p.huanjingBox = { lastMs: Math.round(now) };
  return { ok: true, reason: 'ok', items, hdEndTime: String(Math.round(now) + win) };
}

// ---------------------------------------------------------------- 1513 / 1514 团本分层首通

export interface TfRow { id: string; mapId: string; layerNum: number; layerName: string; reward: string; }

/** TuanBenCengData：id(=mapId_layerNum),mapId,name,layerNum,needPreLayer,layerName,...（r316 起为 v115 的 360 行 / 24 张图）。 */
export function tfRows(): TfRow[] {
  const t = readTable('TuanBenCengData.txt');
  const out: TfRow[] = [];
  for (const r of t.rows) {
    const mapId = at(t, r, 'mapId');
    const layerNum = Number(at(t, r, 'layerNum')) || 0;
    if (!mapId || layerNum < 1) continue;
    out.push({ id: at(t, r, 'id'), mapId, layerNum, layerName: at(t, r, 'layerName'), reward: at(t, r, 'reward') });
  }
  return out;
}

const tfKey = (mapId: string, ceng: number) => mapId + '_' + ceng;

/**
 * 首通列表行：intValue2 0=未开放 / 1=可领 / 2=已领。
 * 本地没有真实团本分层通关事件，首通进度按「同图低层已领才开放本层」的单调链近似
 * （TuanBenCengData 的 needPreLayer 正是这个语义），每张图初始只有第 1 层可领。
 */
export function tfShouTongRows(p: PlayerRecord | null): { intValue: number; intValue2: number; strValue: string; strValue2: string }[] {
  const claimed = p?.tfShouTong ?? {};
  const byMap = new Map<string, TfRow[]>();
  for (const r of tfRows()) {
    const list = byMap.get(r.mapId) ?? [];
    list.push(r);
    byMap.set(r.mapId, list);
  }
  const out: { intValue: number; intValue2: number; strValue: string; strValue2: string }[] = [];
  for (const [mapId, list] of byMap) {
    list.sort((a, b) => a.layerNum - b.layerNum);
    let open = true;
    for (const r of list) {
      const isClaimed = Number(claimed[tfKey(mapId, r.layerNum)] ?? 0) === 2;
      const state = isClaimed ? 2 : open ? 1 : 0;
      out.push({ intValue: r.layerNum, intValue2: state, strValue: mapId, strValue2: r.layerName });
      open = open && isClaimed;
    }
  }
  return out;
}

/**
 * 1514：领取某层首通奖励；只有 intValue2==1 的层可领。
 * 奖励取 TuanBenCengData.reward（只有第 5/10/15 层非空，形如 "10203,400"），
 * 由 index.ts 负责真正入包/入钱包（与 802 领奖同一套发货惯例）。
 */
export function tfClaim(p: PlayerRecord, mapIdRaw: unknown, cengRaw: unknown): { ok: boolean; reason: string; items: { tempId: string; count: number }[] } {
  const mapId = String(mapIdRaw ?? '').trim();
  const ceng = Number(cengRaw) || 0;
  if (!mapId || ceng < 1) return { ok: false, reason: 'bad-arg', items: [] };
  const row = tfShouTongRows(p).find((r) => r.strValue === mapId && r.intValue === ceng);
  if (!row) return { ok: false, reason: 'no-row', items: [] };
  if (row.intValue2 === 2) return { ok: false, reason: 'claimed', items: [] };
  if (row.intValue2 !== 1) return { ok: false, reason: 'locked', items: [] };
  if (!p.tfShouTong) p.tfShouTong = {};
  p.tfShouTong[tfKey(mapId, ceng)] = 2;
  const cfg = tfRows().find((r) => r.mapId === mapId && r.layerNum === ceng);
  return { ok: true, reason: 'ok', items: hjParseItems(cfg?.reward ?? '') };
}
