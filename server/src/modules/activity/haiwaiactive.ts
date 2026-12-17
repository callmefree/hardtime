// 第 157 轮：海外首通/首杀 ShouTongJingZhu 1471/1472/1473（纯 HOT）。
// 客户端 client-hot/HaiWaiActive.ts + JingzhuDlg.ts：
//   C2S_1473 登录自动请求（bodyless）→ S2C_1473 Str2Msg{strValue:view,strValue2:结束时间毫秒}
//   C2S_1471 面板刷新（bodyless）→ S2C_1471 ShoutongRes{list:[ShoutongInfo...]}
//   C2S_1472 领取（IdMsg{str:配置 id}）→ S2C_1472 ShoutongRes{list:[...]}
// batch61：ShoutongInfo.state/playerState 由配置 finishCondition 从真实台账复算：
//   F_CopyMapSucc ← p.fubenClears[mapId]（去 S_ 前缀，combat_scene 真实通关记）；
//   F_KillMonsterMTypeById ← p.zhanQian.killsAll / tuoguan.kills[monsterId]。
//   未达成的行 state/playerState=1（客户端 kill 显隐=1!=playerState、无队伍占位），达成未领=2、已领=3。
// 诚实边界：只维护「单人本地拟合」的领取状态，无真实跨服队伍聚合；达成时展示队伍为玩家本人。
// 1472 奖励真发；旧表这三个号完全没有注册，统一空 ack。
import { readFileSync } from 'node:fs';
import type { PlayerRecord } from '../../core/store.ts';
import { viewPlayerOf } from '../../core/playerview.ts';
import { condProgress } from '../shared/activity/progcond.ts';

const SEP = String.fromCharCode(96);
type Row = Record<string, string>;
let rowsCache: Row[] | null = null;

export type HaiWaiState = { view: number; endTime: number; claimed?: Record<string, number> };

/** 读 ShouTongJingZhu.txt（反引号分列：第 1 行表头、第 2 行类型、第 3 行起数据）。 */
export function shoutongRows(): Row[] {
  if (rowsCache) return rowsCache;
  let rows: Row[] = [];
  try {
    const txt = readFileSync(new URL('../../../data/config/ShouTongJingZhu.txt', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
    const lines = txt.split('\n').filter((l) => l.length > 0);
    const head = (lines[0] ?? '').split(SEP);
    rows = lines.slice(2).map((line) => {
      const parts = line.split(SEP);
      const o: Row = {};
      for (let i = 0; i < head.length; i++) o[head[i]] = parts[i] ?? '';
      return o;
    }).filter((r) => !!r.id);
  } catch {
    rows = [];
  }
  rowsCache = rows;
  return rows;
}

/** 活动窗口：本地拟合为登录起 7 天，view=1 表示开放。 */
export function haiWaiStatusOf(p: PlayerRecord, now = Date.now()): { strValue: string; strValue2: string } {
  const st = p.haiWaiActive;
  const endTime = st && Number.isFinite(st.endTime) && st.endTime > 0 ? st.endTime : now + 7 * 86400 * 1000;
  const view = st ? st.view : 1;
  return { strValue: String(view), strValue2: String(endTime) };
}

/** 确保玩家台账存在（1473 登录查询时初始化）。 */
export function haiWaiEnsure(p: PlayerRecord, now = Date.now()): HaiWaiState {
  if (!p.haiWaiActive) {
    p.haiWaiActive = { view: 1, endTime: now + 7 * 86400 * 1000, claimed: {} };
  }
  if (!p.haiWaiActive.claimed) p.haiWaiActive.claimed = {};
  return p.haiWaiActive;
}

/** 解析 ShouTongJingZhu.txt 的 gerenReward 列（如 "10004,10;I0020001,5"）为 [tempId, count][]。 */
export function haiWaiClaimRewards(idRaw: unknown): [string, number][] {
  const id = String(idRaw ?? '');
  const row = shoutongRows().find((r) => r.id === id);
  if (!row) return [];
  const raw = String(row.gerenReward ?? '').trim();
  if (!raw) return [];
  const out: [string, number][] = [];
  for (const part of raw.split(';')) {
    const [tid, cntStr] = part.split(',').map((s) => s.trim());
    const cnt = Number(cntStr);
    if (tid && Number.isFinite(cnt) && cnt > 0) out.push([tid, Math.floor(cnt)]);
  }
  return out;
}

/** 单行达成判定：真实通关/击杀台账 ≥ 配置目标。 */
export function shoutongAchieved(p: PlayerRecord | null | undefined, row: Row): boolean {
  if (!p || !row) return false;
  const pr = condProgress(p, row.finishCondition, row.finishConditionPars);
  return pr.known && pr.cur >= pr.target;
}

/** 领取：把配置 id 记为已领（state/playerState 2=可领、3=已领）。未达成/未知 id/已领返回 false。 */
export function haiWaiClaim(p: PlayerRecord, idRaw: unknown, now = Date.now()): boolean {
  const id = String(idRaw ?? '');
  const row = shoutongRows().find((r) => r.id === id);
  if (!row) return false;
  if (!shoutongAchieved(p, row)) return false;
  const st = haiWaiEnsure(p, now);
  if (st.claimed![id]) return false;
  st.claimed![id] = 1;
  return true;
}

/**
 * S2C_1471/1472 载荷：每个配置一行 ShoutongInfo。
 * list 必须至少 1 行（protobuf defaults:false 下空 repeated 省略成 0 字节 → 客户端 t.list.length 崩）。
 * playerInfos / xiyouPlayerInfo 仅在达成行给 1 个真实 ViewPlayer；未达成行为空数组
 * （客户端按 teamList.length>0 决定展示队伍还是「未击杀」占位，空数组让占位显示正确）。
 */
export function shoutongPayload(p: PlayerRecord | null): { list: unknown[] } {
  const now = Date.now();
  const claimed = p?.haiWaiActive?.claimed ?? {};
  const self = p ? viewPlayerOf(p, { isLook: 1 }) : null;
  const placeholder = self ?? {
    playerMsg: { id: 'self', name: '', lv: 1, touxiangId: '', touxiangKuangId: '' },
    attrs: [], equipList: [], skillList: [], cpEquipList: [], currEquipUse: 2,
  };
  const rows = shoutongRows();
  const list = rows.map((r) => {
    const isClaimed = !!claimed[r.id];
    const done = isClaimed || shoutongAchieved(p, r);
    const got = isClaimed ? 3 : done ? 2 : 1;
    const team = done ? [placeholder] : [];
    return {
      id: r.id,
      state: got,
      playerState: got,
      leaderId: done ? (p?.id ?? '') : '',
      playerInfos: team,
      xiyouPlayerInfo: team,
    };
  });
  if (list.length === 0) {
    list.push({ id: '10001', state: 1, playerState: 1, leaderId: '', playerInfos: [], xiyouPlayerInfo: [] });
  }
  return { list };
}
