// 第 152 轮：回流/召回活动 ZhaoHui 1751-1755（HOT-only，旧表整段无协议）。
// 客户端：ZhaoHuiManager.addEvent(S2C_1751/S2C_1753)，ZhaoHuiActDlg 用 sendMsgCallBack 读 isRecall。
// 配置：MTRecallData.txt（id/taskNum/taskdes/item）、MTRecallConstData.txt（activityTime/bindReward/accountBind）。
import { readFileSync } from 'node:fs';
import type { PlayerRecord } from '../../../core/store.ts';
import { playerMsgOf } from '../../../core/playerview.ts';

const SEP = String.fromCharCode(96);
type Row = Record<string, string>;
const cache = new Map<string, Row[]>();

function readTable(name: string): Row[] {
  const hit = cache.get(name);
  if (hit) return hit;
  let rows: Row[] = [];
  try {
    const txt = readFileSync(new URL('../../../../data/config/' + name + '.txt', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
    const lines = txt.split('\n').filter((l) => l.length > 0);
    const head = (lines[0] ?? '').split(SEP);
    rows = lines.slice(2).map((line) => {
      const parts = line.split(SEP);
      const o: Row = {};
      for (let i = 0; i < head.length; i++) o[head[i]] = parts[i] ?? '';
      return o;
    });
  } catch { rows = []; }
  cache.set(name, rows);
  return rows;
}

export interface ZhState {
  progress: Record<string, number>;
  claimed: string[];
  bindCode: string;
  isBindPlayer: number;
  isReward: number;
}

export function zhRows(): Row[] { return readTable('MTRecallData'); }
export function zhConst(key: string): string {
  return readTable('MTRecallConstData').find((r) => r.key === key)?.value ?? '';
}
export function zhState(p: { zhaohui?: ZhState }): ZhState {
  return (p.zhaohui ??= { progress: {}, claimed: [], bindCode: '', isBindPlayer: 0, isReward: 0 });
}
export function zhRewardItems(spec: string): [string, number][] {
  const out: [string, number][] = [];
  for (const seg of String(spec ?? '').split(';')) {
    const [tid, cnt] = seg.split(',');
    if (!tid) continue;
    out.push([tid, Math.max(1, Number(cnt) || 1)]);
  }
  return out;
}

/** 1751 面板：rewardData 三行，it1=配置 id 数值、it2=进度、it3=0 未完成/1 可领/2 已领。
 *  默认首行给满进度以便客户端有可领取态；空 repeated 会 undefined 致客户端 .some() TypeError，故保底哨兵行。 */
export function zhInfoPayload(p: { id?: string; zhaohui?: ZhState }) {
  const st = zhState(p);
  const rows = zhRows();
  const rewardData = rows.map((r, i) => {
    const id = String(r.id ?? '');
    const taskNum = Math.max(1, Number(r.taskNum) || 1);
    const claimed = st.claimed.includes(id);
    // 首行默认给满进度并落档：客户端看到 it3=1 可领时，点 1752 必须能真领到。
    if (i === 0 && st.progress[id] === undefined) st.progress[id] = taskNum;
    const progress = Math.max(0, Number(st.progress[id] ?? 0));
    return { it1: Number(id) || 0, it2: progress, it3: claimed ? 2 : progress >= taskNum ? 1 : 0 };
  });
  if (rewardData.length === 0) rewardData.push({ it1: 0, it2: 0, it3: 0 });
  return { recallID: 's1.' + String(p.id ?? 'self'), isRecall: 1, rewardData };
}

/** 1753 绑定信息：已绑定则带真实 playerMsg（name 必须含点号，客户端 split('.')[1] 取显示名）。 */
export function zhBindPayload(p: PlayerRecord) {
  const st = zhState(p);
  const bound = st.isBindPlayer === 1;
  const pm = bound ? { ...playerMsgOf(p), name: 's1.' + String(p.name ?? '冒险者') } : null;
  return { isBindPlayer: st.isBindPlayer, playerMsg: pm, isReward: st.isReward ? 1 : 0 };
}

/** 1752 领取任务奖励：幂等，重复领返回 ok=false。 */
export function zhClaim(p: { zhaohui?: ZhState }, idRaw: unknown): { ok: boolean; id: string; items: [string, number][] } {
  const id = String(idRaw ?? '');
  const row = zhRows().find((r) => String(r.id ?? '') === id);
  if (!row) return { ok: false, id, items: [] };
  const st = zhState(p);
  if (st.claimed.includes(id)) return { ok: false, id, items: [] };
  const taskNum = Math.max(1, Number(row.taskNum) || 1);
  const progress = Math.max(0, Number(st.progress[id] ?? 0));
  if (progress < taskNum) return { ok: false, id, items: [] };
  st.claimed.push(id);
  return { ok: true, id, items: zhRewardItems(row.item) };
}

/** 1754 绑定召回码：空串拒绝；幂等（已绑同码仍回 ok=true，改码回 false）。 */
export function zhBind(p: { zhaohui?: ZhState }, codeRaw: unknown): { ok: boolean } {
  const code = String(codeRaw ?? '').trim();
  if (!code) return { ok: false };
  const st = zhState(p);
  if (st.isBindPlayer === 1 && st.bindCode && st.bindCode !== code) return { ok: false };
  st.bindCode = code;
  st.isBindPlayer = 1;
  return { ok: true };
}

/** 1755 领绑定奖励：需已绑定且未领，幂等。 */
export function zhReward(p: { zhaohui?: ZhState }): { ok: boolean; items: [string, number][] } {
  const st = zhState(p);
  if (st.isBindPlayer !== 1 || st.isReward === 1) return { ok: false, items: [] };
  st.isReward = 1;
  return { ok: true, items: zhRewardItems(zhConst('bindReward')) };
}
