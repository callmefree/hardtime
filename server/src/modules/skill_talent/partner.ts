// 第 105 轮：幻境 / 世界 Boss 的「伙伴（助战）名单」——HOT 944 / 945 / 946 / 947 / 948 + 1839 / 1840 / 1841。
//
// 客户端调用点：
//   HuanjingHuobanView.refresh(Partners, teamDatas, curModel, isWorldBoss)
//     players       = t.players       （候选 / 队伍伙伴，ViewPlayer）
//     skillPrograms = t.skillPrograms （**与 players 同长同序**，每项 IntStrMsgList{list:[{intValue, strValue}]}）
//   HuanJingHuobanItem（同一套 UI 被幻境与战灵复用，isWorldBoss 决定走哪组号）：
//     946  {strValue=伙伴id, intValue=方案序号, intValue2=幻境类型, strValue2=mapId} -> Partners（回调 code=0 后 onJoinedSucc）
//     947  {strValue=伙伴id, intValue=幻境类型} -> Partners
//     948  {strValue=伙伴id, intValue2=方案序号, intValue=幻境类型} -> 无 resp（只回 code；成功后推 199）
//     1840 {strValue=伙伴id, intValue=方案序号} -> 无 resp（世界 Boss 战灵，code=0 后 onJoinedSucc）
//     1841 {str=伙伴id} -> 无 resp
//     1839 {strValue=伙伴id, intValue=方案序号} -> 无 resp（成功后推 199）
//   HuanJingTiaoZhanDlg：944 {it1=幻境类型, it2=层} -> Partners（当前队伍）；
//                       945 IdMsg{str=mapId} -> Partners（候选名单，客户端点「伙伴」按钮时取）
//   WorldBossSubView：1838（worldboss.ts）已经是候选名单，1840/1841 只负责写队伍，1837 读队伍。
//
// 三条载荷不变量：
//   ① skillPrograms 必须与 players 同长同序（客户端 renderListItem 用 skillPrograms[a]）；
//   ② 只接受 partnerCatalog() 里存在的伙伴 id，其余一律 code=-1（客户端拿 id 反查不到会崩）；
//   ③ 方案序号 1 基（客户端 getCustomProgramName 用 intValue 匹配后显示 strValue）。
import type { PlayerRecord } from '../../core/store.ts';
import { partnerCatalog, partnerPlayers } from '../shared/room/rooms.ts';
import { programIndexOf, setProgramIndex } from '../fuben_room/fubenroom.ts';

/** 幻境每队可带伙伴数（3 个佣兵里挑 2 个）；世界 Boss 的 partnerNum 见 shiJieBossData.txt = 2。 */
export const PK_MAX_HJ = 2;
export const PK_MAX_WB = 2;

/** PARTNER_SCENE：幻境 3 / 试炼（世界 Boss）4 —— 199 推送靠它区分面板。 */
export const PK_SCENE_HJ = 3;
export const PK_SCENE_WB = 4;

/** 世界 Boss 队伍在存档里的键（幻境按类型分键，世界 Boss 只有一个）。 */
export const PK_WB_KEY = 'wb:0';

export function pkHjKey(type: number | string): string {
  return 'hj:' + String(type);
}

function programsOf() {
  return { list: [
    { intValue: 1, strValue: '方案一' },
    { intValue: 2, strValue: '方案二' },
  ] };
}

// 伙伴的 ViewPlayer 一律走 rooms.partnerPlayers(p)（同一账号其他角色的真实快照）。
function partnerView(p: PlayerRecord, id: string) {
  const rows = partnerCatalog(p);
  const i = rows.findIndex((r) => r.gid === id);
  if (i < 0) return null;
  return (partnerPlayers(p) as unknown as Array<Record<string, unknown>>)[i] ?? null;
}

/** 某场景的伙伴队伍（存档 partnerTeams[key]，未设置 = 空队）。 */
export function pkTeam(p: PlayerRecord, key: string): string[] {
  const t = p.partnerTeams?.[key];
  return Array.isArray(t) ? t.filter((x) => typeof x === 'string') : [];
}

/** Partners：队伍里的伙伴（players 与 skillPrograms 同长同序）。 */
export function pkTeamPayload(p: PlayerRecord, key: string) {
  const players: unknown[] = [];
  const progs: unknown[] = [];
  for (const id of pkTeam(p, key)) {
    const v = partnerView(p, id);
    if (!v) continue;
    players.push(v);
    progs.push(programsOf());
  }
  return { players, skillPrograms: progs, skillDefPrograms: [], moNengDefPrograms: [] };
}

/** 队伍里能解出 ViewPlayer 的伙伴（worldboss.wbTeamPayload 复用它，顺序即入队顺序）。 */
export function pkTeamViewPlayers(p: PlayerRecord, key: string): unknown[] {
  const out: unknown[] = [];
  for (const id of pkTeam(p, key)) {
    const v = partnerView(p, id);
    if (v) out.push(v);
  }
  return out;
}

/** Partners：候选名单（945 用；1838 由 worldboss.ts 提供同构载荷）。 */
export function pkRosterPayload(owner?: PlayerRecord | string, mapId?: string) {
  const opts = mapId ? { mapId } : {};
  const rows = partnerCatalog(owner, opts);
  return {
    players: partnerPlayers(owner, opts),
    skillPrograms: rows.map(() => programsOf()),
    skillDefPrograms: [],
    moNengDefPrograms: [],
  };
}

/** 加入伙伴：重复加入视为幂等成功（顺手更新方案序号）；超上限 full=true。 */
export function pkJoin(p: PlayerRecord, key: string, id: string, idx: number, max: number, mapId?: string): { ok: boolean; full: boolean } {
  const opts = mapId ? { mapId } : {};
  if (!partnerCatalog(p, opts).some((r) => r.gid === id)) return { ok: false, full: false };
  const cur = pkTeam(p, key).slice();
  if (!cur.includes(id)) {
    if (cur.length >= max) return { ok: false, full: true };
    cur.push(id);
    if (!p.partnerTeams) p.partnerTeams = {};
    p.partnerTeams[key] = cur;
  }
  if (Number.isFinite(idx) && idx > 0) setProgramIndex(p.id, id, idx);
  return { ok: true, full: false };
}

/** 移出伙伴：不在队里返回 false（客户端提示失败，不要静默清空）。 */
export function pkRemove(p: PlayerRecord, key: string, id: string): boolean {
  const cur = pkTeam(p, key);
  if (!cur.includes(id)) return false;
  if (!p.partnerTeams) p.partnerTeams = {};
  p.partnerTeams[key] = cur.filter((x) => x !== id);
  return true;
}

/** 方案序号写入（948 / 1839）：序号必须 1..9，id 必须在伙伴表里。 */
export function pkUseProgram(p: PlayerRecord, id: string, idx: number): boolean {
  if (!partnerCatalog(p).some((r) => r.gid === id)) return false;
  if (!Number.isFinite(idx) || idx < 1 || idx > 9) return false;
  setProgramIndex(p.id, id, idx);
  return true;
}

/** 199 Int2StrMsg{intValue=方案序号, intValue2=PARTNER_SCENE, strValue=伙伴 id}。 */
export function pkUsedPayload(id: string, idx: number, scene: number) {
  return { intValue: idx, intValue2: scene, strValue: id };
}

/** 伙伴当前方案序号（200 的 skillIdx 与 item 标签都读它）。 */
export function pkProgramOf(p: PlayerRecord, id: string): number {
  return programIndexOf(p.id, id);
}
