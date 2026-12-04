// 第 167 轮：一键助手 yiJianZhuShou —— C2S_1771 / C2S_1772 / C2S_413
//
// 三号只存在于热更表（proto/hot/msgmap.json）：1771 req=- resp=IntStrList；
// 1772 req=IntStrMsg resp=IntMsg；413 req=IntMsg resp=ItemsResp。旧表（proto/msgmap.json）
// 这三号的 req/resp 全缺 ⇒ handler 必须先 isHot() 判空 ack。
//
// 客户端契约（client-hot/yiJianZhuShouDlg.ts 与 MainBottom/DaTingMainBottom/RedPointManager 已核）：
//   * getNewData()：sendMsgCallBack(C2S_1771,null) 拿 t.list，按 intValue 的 [1,3,4,6,5,2] 顺序 sort
//     ⇒ intValue 是**状态码**（不是任务 id），strValue 才是 ziDongRiChang 的行 id。
//   * renderItem：c=getData(ziDongRiChang,e.strValue) 后裸读 c.avatarIcon / c.limitTxt / c.isRed /
//     c['status'+e.intValue] ⇒ 下发 intValue 必须落在该行「已填文案」的列上（未填列 = Label.string undefined）。
//   * onGetArward()：sendMsgCallBack(C2S_1772,{strValue:任务id,intValue:qingjiaoFenJieSet})，
//     回调 0==t.it 表示刷新列表、非 0 表示 doCmdOption(notOpenCmd) 跳转购买/加入入口。
//   * MainBottom / DaTingMainBottom 进界面即火发即忘地发 C2S_1771（so_zhushou 门槛 40 级）；
//     RedPointManager.deal1771 判 list.some(x=>(1==x.intValue||3==x.intValue) && '9'!=x.strValue)
//     ⇒ 服务端必须真的 push S2C_1771（只 ack 不会刷新红点）。
//   * S2C_413 → yiJianZhuShouDlg.showQingJiaoItems → items.length>0 才 showRewardPanel；
//     FubenQingJiaoBagDlg.getAllItems 也发 C2S_413{it:0 全部 / 1 只要可分解}。
//
// 状态码来源（ziDongRiChang.txt 每行 status1..status6 的文案，实测 8 行 id 1/3/4/5/6/7/8/9）：
//   1 可执行/可领取、2 已完成（已领）、5 条件不足（已满级 / 加入公会）、6 需特权（购买特权）。
//   3/4 是「前往」类占位（只有 id1 清剿副本填了「前往清剿/前往挑战」），本服不下发以免误导跳转。
//
// 诚实边界（已写进 docs）：
//   * 领取只记账（按自然日重置），**不真正发货**——ziDongRiChang 没有奖励列，各子系统的
//     真实结算分散在各自协议里；清剿(id1) 用 server/data/fuben.json 的 reward 列聚合成
//     「清剿收益预览」通过 S2C_413 弹面板，同样不落包（避免污染共享验收 fixture 的背包/钱包）。
import { readFileSync } from 'node:fs';
import type { PlayerRecord } from '../../core/store.ts';
import { isEquipId } from '../shared/equip/equips.ts';

const SEP = String.fromCharCode(96);
const cfgUrl = (name: string): string => new URL('../../../data/config/' + name, import.meta.url).pathname;
const dataUrl = (name: string): string => new URL('../../../data/' + name, import.meta.url).pathname;

export interface ZsRow {
  id: string;
  name: string;
  icon: string;
  limitTxt: string;
  cmd: string;
  notOpenCmd: string;
  isRed: number;
  /** status1..status6 的文案（空串 = 该状态未配置） */
  status: string[];
}

let rowsCache: ZsRow[] | null = null;

export function zsRows(): ZsRow[] {
  if (rowsCache) return rowsCache;
  let rows: ZsRow[] = [];
  try {
    const lines = readFileSync(cfgUrl('ziDongRiChang.txt'), 'utf8')
      .split('\n').map((s) => s.replace(/\r$/, ''));
    const head = String(lines[0] ?? '').split(SEP);
    const col = (c: string[], f: string): string => {
      const i = head.indexOf(f);
      return i >= 0 ? String(c[i] ?? '').trim() : '';
    };
    rows = lines.slice(2)
      .map((l) => l.split(SEP))
      .filter((c) => String(c[0] ?? '').trim() !== '')
      .map((c) => ({
        id: String(c[0]).trim(),
        name: col(c, 'name'),
        icon: col(c, 'avatarIcon'),
        limitTxt: col(c, 'limitTxt'),
        cmd: col(c, 'cmd'),
        notOpenCmd: col(c, 'notOpenCmd'),
        isRed: Number(col(c, 'isRed')) || 0,
        status: [1, 2, 3, 4, 5, 6].map((n) => col(c, 'status' + n)),
      }));
  } catch {
    rows = [];
  }
  rowsCache = rows;
  return rows;
}

/** 该行有文案的状态码（下发别的码会让客户端 Label.string = undefined）。 */
export function zsCodes(row: ZsRow): number[] {
  const out: number[] = [];
  for (let i = 0; i < row.status.length; i++) if (row.status[i]) out.push(i + 1);
  return out;
}

export function zsDay(now: number = Date.now()): string {
  const d = new Date(now);
  const p2 = (n: number): string => (n < 10 ? '0' + n : String(n));
  return d.getFullYear() + '-' + p2(d.getMonth() + 1) + '-' + p2(d.getDate());
}

function zsEnsure(p: PlayerRecord, now: number): Record<string, number> {
  const day = zsDay(now);
  const st = (p.zhushou ??= {});
  if (st.day !== day) {
    st.day = day;
    st.claimed = {};
  }
  return (st.claimed ??= {});
}

/**
 * 状态码：已领 → 2；门槛不足 → 该行配置的最低可用「未开启」码（5 加入公会 / 6 购买特权）；
 * 否则 1（可执行）。门槛只看两处真实台账：id5 需公会、id6 需尊享（wyhd.zunId）。
 */
export function zsCodeOf(p: PlayerRecord, row: ZsRow): number {
  if ((p.zhushou?.claimed?.[row.id] ?? 0) === 2) return 2;
  const codes = zsCodes(row);
  const pick = (n: number): number => (codes.includes(n) ? n : (codes[0] ?? 1));
  if (row.id === '5' && !p.guild) return pick(5);
  if (row.id === '6' && !p.wyhd?.zunId) return pick(6);
  return pick(1);
}

export function zsPayload(p: PlayerRecord, now: number = Date.now()): { list: { intValue: number; strValue: string }[]; str: string } {
  zsEnsure(p, now);
  return { list: zsRows().map((r) => ({ intValue: zsCodeOf(p, r), strValue: r.id })), str: '' };
}

interface FubenRewardFile { [mapId: string]: { money?: number; rewards?: { tId?: string; count?: number }[] } }
let fubenCache: FubenRewardFile | null = null;

function fubenRewards(): FubenRewardFile {
  if (fubenCache) return fubenCache;
  try {
    fubenCache = JSON.parse(readFileSync(dataUrl('fuben.json'), 'utf8')) as FubenRewardFile;
  } catch {
    fubenCache = {};
  }
  return fubenCache;
}

/** 清剿收益预览：server/data/fuben.json 全部副本 reward 的 tempId 聚合（onlyDecomposable = 只留装备）。 */
export function zsSweepItems(onlyDecomposable: boolean): { tempId: string; count: number }[] {
  const agg = new Map<string, number>();
  for (const def of Object.values(fubenRewards())) {
    for (const it of def?.rewards ?? []) {
      const tid = String(it?.tId ?? '').trim();
      const n = Number(it?.count ?? 0) || 0;
      if (!tid || n <= 0) continue;
      if (onlyDecomposable && !isEquipId(tid)) continue;
      agg.set(tid, (agg.get(tid) ?? 0) + n);
    }
  }
  return [...agg.entries()].map(([tempId, count]) => ({ tempId, count }));
}

/** C2S_413 的回包：ItemsResp{weidu, items}（it=1 时只回可分解的装备，供「分解选择」页签用）。 */
export function zsPreviewPayload(itRaw: unknown): { weidu: number; items: { tempId: string; uuid: string; count: number }[] } {
  const only = Number(itRaw ?? 0) === 1;
  const items = zsSweepItems(only).map((it) => ({ tempId: it.tempId, uuid: '', count: it.count }));
  return { weidu: 1, items };
}

export interface ZsClaimResult {
  ok: boolean;
  /** 回给客户端的 IntMsg.it：0 = 刷新列表，非 0 = 跳 notOpenCmd */
  it: number;
  row: ZsRow | null;
  reason: string;
  items: { tempId: string; count: number }[];
}

export function zsClaim(p: PlayerRecord, idRaw: unknown, now: number = Date.now()): ZsClaimResult {
  const id = String(idRaw ?? '').trim();
  const row = zsRows().find((r) => r.id === id) ?? null;
  if (!row) return { ok: false, it: 1, row: null, reason: 'unknown-id', items: [] };
  const claimed = zsEnsure(p, now);
  const code = zsCodeOf(p, row);
  if (code !== 1) return { ok: false, it: 1, row, reason: 'not-ready(' + code + ')', items: [] };
  claimed[row.id] = 2;
  // 清剿(id1) 的「收益」是全部普通副本 reward 的聚合预览，随 S2C_413 弹面板展示（不落包）。
  const items = row.id === '1' ? zsSweepItems(false) : [];
  return { ok: true, it: 0, row, reason: 'ok', items };
}
