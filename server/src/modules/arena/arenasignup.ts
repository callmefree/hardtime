// 第 106 轮：竞技场报名面板 ArenaSignUpDlg —— HOT 645 / 962 / 963 / 973 / 974。
//
// 客户端调用点（client-hot/ArenaSignUpDlg.ts）：
//   onClickOpenHuoban:  C2S_974 IdMsg{str} -> Partners（showHuoban 用 players；renderListItem
//     读 skillPrograms[i]，必须与 players 同长同序）。
//   onSkillProgramsClick: signUpType==0 -> C2S_645 IntStrMsg{intValue:方案, strValue:伙伴id}；
//     signUpType==1 -> C2S_973 同载荷。成功后服务端推 S2C_199（技能方案标签）+ S2C_1300
//     （魔能方案标签），两个面板各自刷新。
//   button_signup: type0 -> C2S_633（刷 632 榜单）；type1 选满 3 人 ->
//     C2S_963 Int3Str3Msg{strValue/strValue2/strValue3=三人id, intValue/intValue2/intValue3=各人方案}，
//     成功后服务端推 S2C_962 ArenaRankInfo 刷新榜单。
//   initEvent 监听 S2C_632 / S2C_962 都走 onRefreshView（code==0, arenaRankPlayer>=3 行）。
//
// 本模块只维护「报名类型 + 三人队伍 + 各人方案」的内存态，载荷复用 partner.ts / arenarank.ts，
// 不依赖 world 存档、纯函数可 --unit 单测。不碰 HANDOVER §6 已知阻塞项。
import { partnerCatalog } from '../shared/room/rooms.ts';
import { setProgramIndex } from '../fuben_room/fubenroom.ts';

/** PARTNER_SCENE.Arena = 6（client-hot/Const.ts）；199 / 1300 的 intValue2 用它区分面板。 */
export const AS_SCENE_ARENA = 6;

interface SignUpState {
  type: number;
  ids: string[];
  programs: number[];
}

const states = new Map<string, SignUpState>();

function stateOf(ownerId: string): SignUpState {
  let s = states.get(ownerId);
  if (!s) { s = { type: 0, ids: [], programs: [] }; states.set(ownerId, s); }
  return s;
}

function isKnownPartner(id: string, ownerId?: string): boolean {
  return partnerCatalog(ownerId).some((r) => String(r.gid) === id);
}

function validProgram(idx: number): boolean {
  return Number.isFinite(idx) && idx >= 1 && idx <= 9;
}

/** 645 / 973 记录某个伙伴的方案选择（1..9），返回是否合法。 */
export function asProgram(ownerId: string, id: string, idx: number, type: number): boolean {
  if (!id || !isKnownPartner(id, ownerId) || !validProgram(idx)) return false;
  const s = stateOf(ownerId);
  s.type = type === 1 ? 1 : 0;
  setProgramIndex(ownerId, id, idx);
  const i = s.ids.indexOf(id);
  if (i >= 0) s.programs[i] = idx;
  else { s.ids.push(id); s.programs.push(idx); }
  return true;
}

/** 963 跨服三人报名：三人 id 必须互异且在佣兵表，方案 1..9。 */
export function asSignUp(ownerId: string, type: number, entries: Array<{ id: string; program: number }>): boolean {
  if (!Array.isArray(entries) || entries.length !== 3) return false;
  const seen = new Set<string>();
  for (const e of entries) {
    if (!e || !e.id || seen.has(e.id) || !isKnownPartner(e.id) || !validProgram(e.program)) return false;
    seen.add(e.id);
  }
  const s = stateOf(ownerId);
  s.type = type === 1 ? 1 : 0;
  s.ids = entries.map((e) => e.id);
  s.programs = entries.map((e) => e.program);
  for (const e of entries) setProgramIndex(ownerId, e.id, e.program);
  return true;
}

/** 199 / 1300 载荷：{intValue:方案, intValue2:PARTNER_SCENE.Arena, strValue:伙伴id}。 */
export function asUsedPayload(id: string, idx: number) {
  return { intValue: idx, intValue2: AS_SCENE_ARENA, strValue: id };
}

/** 只读快照（探针 unit 断言状态确实写入；返回副本，防止外部改内部态）。 */
export function asStateOf(ownerId: string): SignUpState | undefined {
  const s = states.get(ownerId);
  return s ? { type: s.type, ids: s.ids.slice(), programs: s.programs.slice() } : undefined;
}

/** 清空状态（探针幂等复位用）。 */
export function asReset(ownerId?: string): void {
  if (ownerId) states.delete(ownerId);
  else states.clear();
}
