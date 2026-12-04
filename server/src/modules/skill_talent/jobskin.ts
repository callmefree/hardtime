// 第 180 轮：职业皮肤引导族 934 / 935 / 936（HOT-only）。
//
// 协议（proto/hot/msgmap.json）：
//   C2S_934 IntMsg{it} -> S2C_934 Int3Msg{it1,it2,it3}，it=1 勾选恶魔猎手、it=2 勾选皮肤；
//   C2S_935 / 936 IntMsg{it} -> S2C_935 / 936 IntMsg{it}，服务端回包必须 it=0，避免重新弹窗。
// 客户端语义（client-hot/DemonHunterDlg.ts、DemonHunterPiFuDlg.ts、DruidPiFuDlg.ts、WarlockPiFuDlg.ts）：
//   934 it=1/2 只在勾选时发；935/936 it=0 勾选、it=1 取消。
//   MainDaTing/MainUI 收到 S2C_934 会 showDemonHunterDlg；NetClient.netFun[S2C_935/936] 收到 it=1 会 showDlg。
//   回包会再次进入同一处理器，所以 C2S 响应的载荷一律零帧；展示靠登录后主动 push。
//
// 本仓库没有选角流程，台账只记录玩家确认过引导，不改职业、不发皮肤道具。
import { readFileSync } from 'node:fs';
import type { PlayerRecord } from '../../core/store.ts';

const SEP = String.fromCharCode(96);
const TABLE = 'ChuanShuoPFData.txt';
const CACHE = new Map<string, SkinRow[]>();

export interface SkinRow {
  id: string;
  name: string;
  giftId: number;
  job: number;
  spine: string;
}

/** 读 ChuanShuoPFData.txt，按职业过滤；返回副本，避免调用方改动缓存。 */
export function skinRows(job: number): SkinRow[] {
  const key = String(job);
  const hit = CACHE.get(key);
  if (hit) return hit.slice();
  let rows: SkinRow[] = [];
  try {
    const text = readFileSync(new URL('../../../data/config/' + TABLE, import.meta.url), 'utf8');
    const lines = text.split(/\r?\n/);
    rows = lines.slice(2).filter(Boolean).map((line) => {
      const c = line.split(SEP);
      return {
        id: c[0] ?? '',
        name: c[1] ?? '',
        giftId: Number(c[6] ?? 0) || 0,
        job: Number(c[11] ?? 0) || 0,
        spine: c[14] ?? '',
      };
    }).filter((r) => r.job === job);
  } catch {
    rows = [];
  }
  CACHE.set(key, rows);
  return rows.slice();
}

/** 934 的展示载荷：which=1 恶魔猎手职业引导、2 皮肤引导、0 静默确认帧。 */
export function introPayload(which: 0 | 1 | 2): { it1: number; it2: number; it3: number } {
  return { it1: which === 1 ? 1 : 0, it2: which === 2 ? 1 : 0, it3: 0 };
}

/** 935/936 的载荷：1 请展示面板、0 静默确认帧。 */
export function panelPush(show: boolean): { it: number } {
  return { it: show ? 1 : 0 };
}

export type JobSkinKey = '934:1' | '934:2' | '935' | '936';

/** 写台账；返回 true 表示本次确实变化。 */
export function markConfirm(p: PlayerRecord | undefined, key: JobSkinKey): boolean {
  if (!p) return false;
  const st = (p.jobSkinSel ??= {});
  if (st[key]) return false;
  st[key] = true;
  return true;
}

export interface JobSkinPush {
  id: 934 | 935 | 936;
  body: any;
}

/** 登录推送计划：按职业门控，已确认的号不再推；it3 恒 0。 */
export function loginPushes(p?: PlayerRecord): JobSkinPush[] {
  if (!p) return [];
  const st = p.jobSkinSel ?? {};
  const job = Number(p.vocation) || 0;
  const out: JobSkinPush[] = [];
  if (job === 8 && !st['934:1']) out.push({ id: 934, body: introPayload(1) });
  else if (job === 8 && !st['934:2']) out.push({ id: 934, body: introPayload(2) });
  if (job === 9 && !st['935']) out.push({ id: 935, body: panelPush(true) });
  if (job === 10 && !st['936']) out.push({ id: 936, body: panelPush(true) });
  return out;
}
