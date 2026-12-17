/**
 * 第 81 轮：大秘境 / 木桩 / 伙伴技能预设（HOT 表 782–797、200、322–341、1071–1081）。
 *
 * 协议来源与客户端读者（client-hot，全部按 bundle 实测）：
 *   782 CreateMjRoom → Room          FubenCreateRoom2Dlg.onBtnClick（建房后写 myRoomData 开 FubenRoomDlg）
 *   783 JoinRoom{mapId,roomId,pwd}   FubenRoomDlg.btn4/btn7（带密码加入，无回包，靠 S2C_303 刷新）
 *   784 KickRoom{playerId=selfId}    FubenRoomDlg.btn2（退出房间，回调 0 后 onDissRoom）
 *   785 IdMsg{str roomId}            FubenRoomDlg.btn6（申请加入大秘境房，S2C_303 myApplyStatus=1 显示取消申请）
 *   786 IdMsg{str roomId} → ApplyRoom FubenApplyDlg.updateApplyData（红点按钮看 playerInfo.length）
 *   791 KickRoom                     FubenRoomDlg.btn0 解散（无 playerId）/ btn2 退出 / btnTi 踢人
 *   797 StartGame → S2C_797          FubenRoomDlg.initEvent（0==code 关界面）+ FubenManager 弹 FubenEnterDlg
 *   322 IdMsg{str roomId}            普通副本房的「申请加入」（FubenRoomDlg.btn6 else 分支）
 *   327/1072 → Partners              FubenHuobanView.refresh（players + 每伙伴一份 skillPrograms）
 *   200 IntMsg{it scene} → SkillYuSheList  FubenHuobanView.onDealMsg_200（按 id 反查伙伴，写技能方案）
 *   328 IntStrMsg{strValue 伙伴id,intValue 方案序号}  伙伴入队（FubenHuobanItem.onBtnJoinClick 非木桩分支）
 *   329 IdMsg{str 伙伴id}            伙伴离队（FubenRoomDlg.onlistSelected 移除）
 *   334/1081 IntStrMsg              切换伙伴技能方案（普通 / 木桩），只回 code
 *   341 IdMsg{str mapId} → Int2Msg{it1}  FubenCreateRoom2Dlg.getIsOpenTeamMode（it1<5 才提示「还需 N 人」）
 *   1071 IntMsg{it 5} → MzTeam       XunlianDlg.openTeamFubenMuZhuangView（木桩「房间」就是这条 MzTeam）
 *   1073 Int2StrMsg{strValue 伙伴id,intValue 5,intValue2 方案} → MzTeam  木桩加伙伴
 *   1074 IntStrMsg{strValue 伙伴id,intValue 5} → MzTeam  木桩踢伙伴
 *   1075 IdMsg{str mapId}            木桩开打 → 推 S2C_1075（客户端 0==code 关界面）
 *
 * 关键客户端约束：
 *   · 木桩没有独立房态：XunlianDlg 拿 1071 的 MzTeam 当 roomData，并本地改写 mapId='fxlc1001'。
 *     所以 MzTeam.playerInfo 必须含自己 + 已入队伙伴，leaderId=selfId，time 是秒数倒计时字符串。
 *   · Partners.skillPrograms 与 players 同长、按下标对应；每项是 IntStrMsgList（客户端读 .list）。
 *   · 大秘境层数上限取 FubenConfig.maxCeng；客户端用「maxCeng 非空」判断是否大秘境房。
 */
import { readFileSync } from 'node:fs';
import { partnerCatalog, partnerPlayers } from '../shared/room/rooms.ts';
import { viewPlayerOf } from '../../core/playerview.ts';
import type { PlayerRecord } from '../../core/store.ts';

const SEP = String.fromCharCode(96);

/** 读配置表：\r\n 归一 + 跳两行表头 + 反引号切列（与 bank.ts/mounts.ts 同款私有实现）。 */
function readTable(name: string): string[][] {
  const text = readFileSync(new URL('../../../data/config/' + name, import.meta.url), 'utf8');
  return text
    .replace(/\r\n/g, '\n')
    .split('\n')
    .slice(2)
    .filter((l) => l.trim() !== '')
    .map((l) => l.split(SEP));
}

let fubenCfg: Map<string, string[]> | null = null;

/** FubenConfig：id → 整行（列名见文件首行；maxCeng 是第 35 列）。 */
function fubenRow(mapId: string): string[] | null {
  if (!fubenCfg) {
    fubenCfg = new Map();
    for (const r of readTable('FubenConfig.txt')) fubenCfg.set(String(r[0] ?? '').trim(), r);
  }
  return fubenCfg.get(String(mapId ?? '').trim()) ?? null;
}

const MAX_CENG_COL = 34;

/** 大秘境最大层数（FubenConfig.maxCeng）；0 = 不是大秘境图。 */
export function mjMaxCeng(mapId: string): number {
  const row = fubenRow(mapId);
  if (!row) return 0;
  const n = Number(row[MAX_CENG_COL] ?? 0);
  return Number.isFinite(n) ? n : 0;
}

/** 大秘境图 id 列表（FubenConfig 里 maxCeng>0 的行，客户端建房下拉就用这些）。 */
export function mjMaps(): string[] {
  const out: string[] = [];
  for (const [id] of (fubenCfg ??= buildCfg())) if (mjMaxCeng(id) > 0) out.push(id);
  return out;
}

function buildCfg(): Map<string, string[]> {
  const m = new Map<string, string[]>();
  for (const r of readTable('FubenConfig.txt')) m.set(String(r[0] ?? '').trim(), r);
  return m;
}

/** 伙伴技能方案列表（每个伙伴一份；客户端按下标取 skillPrograms[n].list）。 */
function programListOf() {
  return { list: [
    { intValue: 1, strValue: '方案一' },
    { intValue: 2, strValue: '方案二' },
  ] };
}

/** 327 / 1072 Partners：可入队伙伴（同一账号其他角色，按副本地图等级要求筛选）+ 每人的技能方案。 */
export function partnersPayload(owner?: PlayerRecord | string, mapId?: string) {
  const opts = mapId ? { mapId } : {};
  const players = partnerPlayers(owner, opts);
  return {
    players,
    skillPrograms: players.map(() => programListOf()),
    skillDefPrograms: [],
    moNengDefPrograms: [],
  };
}

/** 玩家给伙伴选的方案序号（内存态；1081/334 写入，200 读出） */
const programIdx = new Map<string, Map<string, number>>();

export function setProgramIndex(ownerId: string, huobanId: string, idx: number): number {
  let m = programIdx.get(ownerId);
  if (!m) {
    m = new Map();
    programIdx.set(ownerId, m);
  }
  m.set(huobanId, idx);
  return idx;
}

export function programIndexOf(ownerId: string, huobanId: string): number {
  return programIdx.get(ownerId)?.get(huobanId) ?? 1;
}

/** 200 SkillYuSheList：每个伙伴一条（id = 伙伴 playerId，FubenHuobanView 用它反查列表项）。 */
export function skillYuShePayload(ownerId: string, ids: string[], scene = 1) {
  const list = ids.map((id) => {
    const idx = programIndexOf(ownerId, id);
    return {
      id,
      skillIdx: idx,
      nomengIdx: 0,
      skillPrograms: programListOf().list,
      monengPrograms: [{ intValue: 1, strValue: '魔能一' }],
      scene,
      skillOpen: 1,
      moheOpen: 1,
    };
  });
  return { skillSetInfo: list };
}

/** 木桩队伍（每个玩家一份内存态；leader 恒为玩家自己） */
interface MzTeam {
  members: string[];
  startedAt: number;
  mzId: string;
}

const mzTeams = new Map<string, MzTeam>();

function mzOf(ownerId: string): MzTeam {
  let t = mzTeams.get(ownerId);
  if (!t) {
    t = { members: [], startedAt: 0, mzId: '' };
    mzTeams.set(ownerId, t);
  }
  return t;
}

/** MzTeam 载荷：self + 已入队伙伴；time 是「秒数」倒计时（客户端直接 startTimer）。 */
export function mzTeamPayload(p: PlayerRecord) {
  const t = mzOf(p.id);
  // 伙伴的 ViewPlayer 走 rooms.partnerPlayers(p)（同一账号其他角色的真实快照）。
  const pv = new Map((partnerPlayers(p) as unknown as Array<{ playerMsg?: { id?: string } }>).map((v) => [String(v.playerMsg?.id ?? ''), v]));
  const players = [viewPlayerOf(p)];
  for (const id of t.members) {
    const v = pv.get(id);
    if (v) players.push(v);
  }
  return {
    playerInfo: players,
    leaderId: p.id,
    time: t.startedAt ? String(Math.max(0, Math.round((Date.now() - t.startedAt) / 1000))) : '300',
    mzId: t.mzId,
  };
}

/** 1073：木桩加伙伴（重复加入幂等）；返回最新载荷。 */
export function mzAdd(p: PlayerRecord, huobanId: string): boolean {
  const t = mzOf(p.id);
  if (!partnerCatalog(p).some((x) => x.gid === huobanId)) return false;
  if (!t.members.includes(huobanId)) t.members.push(huobanId);
  return true;
}

export function mzRemove(p: PlayerRecord, huobanId: string): boolean {
  const t = mzOf(p.id);
  const i = t.members.indexOf(huobanId);
  if (i < 0) return false;
  t.members.splice(i, 1);
  if (!t.members.length) mzEnd(p);
  return true;
}

/** 1077：结束本轮木桩（startNode / endNode 切换只判 code，队态仍需复位供 1078 读回）。 */
export function mzEnd(p: PlayerRecord): void {
  const t = mzOf(p.id);
  t.startedAt = 0;
  t.mzId = '';
}

/** 1075：木桩开打（mzId 记成地图 id，客户端只判 code 关界面）。 */
export function mzStart(p: PlayerRecord, mapId: string): void {
  const t = mzOf(p.id);
  t.startedAt = Date.now();
  t.mzId = String(mapId ?? '');
}

/** 测试用：清空木桩队伍与方案缓存。 */
export function mjReset(): void {
  mzTeams.clear();
  programIdx.clear();
}
