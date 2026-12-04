// 第 133 轮：跨服矿场 Hex 战场核心族（1994 / 2000 / 2009 / 2010 / 2019 / 2020 / 2021 / 2025 / 2026）。
//
// 客户端契约（逐条读 client-hot 得到，不是推测）：
//   · 入口：HexGameManager.onMapRendererFinished → initMsg() 依次发 C2S_1992 / C2S_1994 / C2S_2025；
//     HexTopTxt 每 60 秒发一次 C2S_2010（并在阶段剩 19–20 s、10 s 各补一发）。
//   · 1994 GuildMinePlayerCommonInfo：order 非 0 时客户端弹 HexTaoTaiDlg（淘汰台）；
//     reliveEndTime > 0 时按 (reliveEndTime - SvrTimeUtils.svrCurTime) 排程弹 HexReliveDlg；
//     HexMainNode 用 (reliveEndTime<=0 && buzhenList.length<=0) 决定是否显示布阵按钮。
//     svrCurTime 是毫秒（client-hot/SvrTimeUtils.ts），所以 reliveEndTime 必须是毫秒时间戳。
//   · 2010 GuildMineMapInfo：stage 取 HexGameStage{Preview:1,Safe:2,Battle:3,End:4}（client-hot/Const.ts）；
//     stageRemainTime 是毫秒时间戳字符串（HexTopTxt: Number(stageRemainTime)-getSvrTime()）；
//     stage==End 时客户端直接弹 HexJieSuanDlg（2014 已实现，见 server/src/guildminehex.ts）。
//   · 2025 MineWarMarkList：marks 字段必须存在（HexGameManager.onUpdateMarkInfo 无条件读 i.marks.length）。
//     每行 buildId 必须能在 BuildingMgr 里找到，否则 HexMarkListDlg.rendlistItem 读 g.properties 抛 TypeError，
//     而 1988 GuildmineBuilding（建筑同步）本轮仍未实现 → 正规客户端只会拿到 0 行；本模块仍如实落档并回读。
//   · 2026 IntStr4Msg{intValue 1 新增 / 2 删除 / 3 改标, strValue markId, strValue2 文本,
//     strValue3 颜色, strValue4 buildId}：热更表没有 resp 类型 → 只回 code，随后推 S2C_2026（HexMarkDlg 收到即关窗）
//     与 S2C_2025 刷新列表。
//   · 2019 IdMsg{str:specialSkillId} → GuildMineSkill：HexSkillSelectDlg.refresh 读 mySkills.strs（无判空）、
//     skillInfos（>=3 行时走「已选三技能」分支）、time（毫秒时间戳）、skillCount。
//   · 2020 IntStr4Msg{intValue 槽位, strValue specialSkillId, strValue2..4 当前三技能} 是「重掷第 i 个候选」，
//     服务端自己从池子挑一个不在那三个里的新技能写回 skillInfos[i]，该槽 isChange 归 0（isChange 就是
//     客户端 button_change 的 active），回同样的 GuildMineSkill。
//   · 2021 Id2Msg{str1 specialSkillId, str2 skillId} 是「选中该技能」，没有 resp 类型 → 推 S2C_2021，
//     客户端收到后重发 2019（HexSkillSelectDlg.onShowSkill）。
//   · 2000 IntStr2Msg 双向：intValue 0 攻城（HexGameManager.startAutoBattle，strValue buildingId）/
//     1 打队伍（HexBuildPlayerItem，strValue buildingId, strValue2 teamId）。服务端用同一号回
//     S2C_2000{intValue battleType, strValue attackingBuildingId, strValue2 endTime(毫秒字符串)}，
//     客户端据此设 endBattleTimer 并在到点后自动续战（HexGameManager.onBattleEndNotification）。
//   · 2009 IntMsg{it:0 撤退 / it:1 复活}：没有 resp 类型 → 只回 code，成功后推 1994 刷新个人通用信息。
//
// 配置（server/data/config/KuangChangConst.txt）：previewPeriod=35 / safePeriod=8 / chaosPeriod=22（分钟）
//   → 战场阶段周期；reliveTime=15000（毫秒）、freeReliveNum=5、exitCount=3、aliveMaxHp=100、
//   deductAliveHp=1,10、reliveItemId=I0020141,1、speedUpNeed=10004,10、defaultTeamSpeed=30。
//   官方 endPeriod 配置缺失 → 本地补 5 分钟 End 段（客户端只有 stage=4 才弹结算）。
//
// 诚实边界（写进 docs/status.md）：
//   ① 建筑同步（1988/2003）、队伍同步（1991/2011）、移动（1993/1997/1998/1999）仍未实现，
//      所以标记行与坐标、技能 id（KuangChangSkillData 本地缺表，沿用第 95 轮 2018 的合成 id）都是本地拟合值；
//   ② 死亡/复活由战斗结算驱动，本轮没有 CombatLog 结算，deathCount/reliveEndTime 恒 0，2009 it:1 只做清零；
//   ③ 体力 regen 是本地模型（6 秒 1 点、上限 aliveMaxHp），官方体力恢复曲线未在配置表中给出。
import type { PlayerRecord } from '../../core/store.ts';
import { gmConst } from '../guild/guildmine.ts';

export interface HexMark {
  markId: string;
  buildId: string;
  markText: string;
  markColor: string;
  buildX: number;
  buildY: number;
}

export interface HexSave {
  deathCount?: number;
  /** 复活结束时刻（毫秒时间戳，0 = 不需要复活） */
  reliveEndTime?: number;
  curTili?: number;
  /** 上次体力结算时刻（毫秒），用于本地 regen */
  tiliAt?: number;
  /** 非 0 = 已淘汰（客户端弹 HexTaoTaiDlg） */
  order?: number;
  /** 撤退次数 */
  exitCount?: number;
  /** 布阵列表（Int2StrMsg：intValue2 位置，strValue 伙伴/队伍 id） */
  buzhen?: { intValue: number; strValue: string }[];
  /** 已选技能 id（GuildMineSkill.mySkills） */
  mySkills?: string[];
  /** 可选技能槽（GuildMineSkill.skillInfos；isChange 1 时客户端显示「更换」按钮） */
  skillInfos?: { skillId: string; isChange: number }[];
  skillRefTime?: string;
  marks?: HexMark[];
  markSeq?: number;
  battle?: { type?: number; buildingId?: string; teamId?: string; endTime?: number };
  /** 第 134 轮：行军队伍台账（1993 路径点 / 1997 加速 CD），语义见 server/src/hexmove.ts */
  team?: { id?: string; points?: { x: number; y: number }[]; moveSpeed?: number; startBuildId?: string; speedUpCD?: number };
  /** 第 134 轮：布阵台账（1996 保存的伙伴 + 技能/魔能方案序号），1994.buzhenList 由它派生 */
  buzhenTeam?: { playerId: string; skillIdx: number; nomengIdx: number }[];
  /** 第 135 轮：建筑血量台账（buildingId -> curHp），1988/2003 下发前先读它 */
  buildHp?: Record<string, number>;
  /** 第 135 轮：建筑归属台账（buildingId -> guildId），攻破后易主写这里 */
  buildOwner?: Record<string, string>;
}

// ---------------- 配置 ----------------

/** 体力上限（KuangChangConst.aliveMaxHp = 100，客户端 HexBuildPlayerItem 用它判 curTili<10 能否开战） */
export function hexTiliMax(): number {
  return Number(gmConst('aliveMaxHp', '100')) || 100;
}

/** 单场战斗体力消耗（aliveMaxHp/deductAliveHp = 100/1,10 → 客户端「体力<10 不能打」，本地取 10） */
export function hexBattleCostTili(): number {
  return 10;
}

/** 本地体力恢复：6 秒 1 点（官方恢复曲线未在配置表中给出） */
export function hexTiliRegenMs(): number {
  return 6000;
}

/** 单场战斗时长（毫秒）：配置只给了 aliveMaxHp/deductAliveHp，没有战斗秒数 → 本地取 8 秒 */
export function hexBattleMs(): number {
  return 8000;
}

/** 复活冷却（KuangChangConst.reliveTime = 15000 毫秒） */
export function hexReliveMs(): number {
  return Number(gmConst('reliveTime', '15000')) || 15000;
}

/** 免费复活次数（reliveTime 之后的第二档，freeReliveNum = 5） */
export function hexFreeRelive(): number {
  return Number(gmConst('freeReliveNum', '5')) || 5;
}

/** 撤退次数上限（exitCount = 3） */
export function hexExitLimit(): number {
  return Number(gmConst('exitCount', '3')) || 3;
}

/** 复活消耗道具（reliveItemId = I0020141,1） */
export function hexReliveItem(): { tempId: string; count: number } {
  const raw = gmConst('reliveItemId', 'I0020141,1');
  const parts = raw.split(',').map((x) => x.trim());
  return { tempId: parts[0] ?? 'I0020141', count: Number(parts[1] ?? 1) || 1 };
}

/** 标记上限（客户端读 KuangChangConst.markUpperLimit，本地表缺该 key → 取 20） */
export function hexMarkLimit(): number {
  return Number(gmConst('markUpperLimit', '20')) || 20;
}

// ---------------- 阶段 ----------------

export interface HexPhase {
  /** HexGameStage：1 Preview / 2 Safe / 3 Battle / 4 End */
  stage: number;
  ms: number;
}

/** 阶段表：previewPeriod/safePeriod/chaosPeriod（分钟）+ 本地补的 5 分钟 End */
export function hexPhases(): HexPhase[] {
  const preview = (Number(gmConst('previewPeriod', '35')) || 35) * 60000;
  const safe = (Number(gmConst('safePeriod', '8')) || 8) * 60000;
  const chaos = (Number(gmConst('chaosPeriod', '22')) || 22) * 60000;
  return [
    { stage: 1, ms: preview },
    { stage: 2, ms: safe },
    { stage: 3, ms: chaos },
    { stage: 4, ms: 5 * 60000 },
  ];
}

/** 与 server/src/guildmine.ts 同一锚点（2026-01-05T05:00:00Z，周一 05:00） */
const HEX_EPOCH = Date.UTC(2026, 0, 5, 5, 0, 0);

/** 当前阶段与阶段结束时刻（毫秒）；now 小于锚点时 Math.floor 会给出负的周期序号，仍然正确 */
export function hexStageAt(now = Date.now()): { stage: number; start: number; end: number } {
  const phases = hexPhases();
  const total = phases.reduce((n, x) => n + x.ms, 0);
  const cycle = Math.floor((now - HEX_EPOCH) / total);
  let t = HEX_EPOCH + cycle * total;
  for (const ph of phases) {
    if (now < t + ph.ms) return { stage: ph.stage, start: t, end: t + ph.ms };
    t += ph.ms;
  }
  const last = phases[phases.length - 1];
  return { stage: last.stage, start: t - last.ms, end: t };
}

/** 战场可选技能 id：KuangChangSkillData 本地缺表，沿用第 95 轮 2018（gmSkillsPayload）的合成 id。
 *  池子给 6 个：面板一次只显示 3 个候选（skillInfos），2020「更换」时客户端会把当前三个 id 一起发上来，
 *  服务端必须能从池子里挑一个不在那三个里的新技能，否则重掷等于没换。 */
export function hexPoolIds(): string[] {
  return ['kc_week_1', 'kc_week_2', 'kc_week_3', 'kc_week_4', 'kc_week_5', 'kc_week_6'];
}

/** 面板一次显示的候选数量（客户端 HexSkillSelectDlg 三行 skillNodes） */
export function hexSkillSlots(): number {
  return 3;
}

// ---------------- 存档 ----------------

const EMPTY: HexSave = {};

/** 取（并在需要时懒建）玩家的战场台账；p 为 null 时返回一次性对象，不落档 */
export function hexStateOf(p: PlayerRecord | null | undefined): HexSave {
  if (!p) return { ...EMPTY };
  if (!p.hexfield) p.hexfield = {};
  return p.hexfield;
}

/** 本地体力恢复（6 秒 1 点，上限 hexTiliMax）；返回恢复后的当前体力 */
function regenTili(s: HexSave, now: number): number {
  const max = hexTiliMax();
  let cur = Number(s.curTili ?? max);
  let at = Number(s.tiliAt ?? 0);
  if (!(at > 0)) at = now;
  if (cur < max) {
    const step = hexTiliRegenMs();
    const gained = Math.floor((now - at) / step);
    if (gained > 0) {
      cur = Math.min(max, cur + gained);
      at += gained * step;
    }
  } else {
    at = now;
  }
  s.curTili = Math.max(0, Math.min(max, cur));
  s.tiliAt = at;
  return s.curTili;
}

/** 体力现值（不落档写入，仅用于只读展示） */
export function hexTiliNow(p: PlayerRecord | null, now = Date.now()): number {
  const s = hexStateOf(p);
  return regenTili(s, now);
}

/** 坐标合成：没有 1988 建筑表，按 buildId 哈希出稳定的六边形坐标（0..15） */
function markXY(buildId: string): { x: number; y: number } {
  let h = 2166136261;
  for (let i = 0; i < buildId.length; i++) h = Math.imul(h ^ buildId.charCodeAt(i), 16777619);
  const v = h >>> 0;
  return { x: v % 16, y: Math.floor(v / 16) % 16 };
}

// ---------------- 载荷 ----------------

/** 1994 GuildMinePlayerCommonInfo */
export function hexCommonInfoPayload(p: PlayerRecord | null, now = Date.now()) {
  const s = hexStateOf(p);
  const tili = regenTili(s, now);
  const relive = Number(s.reliveEndTime ?? 0);
  return {
    deathCount: Number(s.deathCount ?? 0),
    reliveEndTime: relive > now ? relive : 0,
    buzhenList: hexBuzhenRows(p, s),
    curTili: tili,
    order: Number(s.order ?? 0),
    exitCount: Number(s.exitCount ?? 0),
  };
}

/** 布阵行：客户端四处（HexSpeedView / HexButtonView / HexComponent / HexMainNode）都直接读
 *  buzhenList.length —— 空 repeated 会被 protobuf 省略成 undefined，读 .length 就 TypeError；
 *  而且空布阵在 HexPlayerDataManager 里等价于「观战中」，行军按钮会被 SCRIPTFANYI000785 挡住。
 *  真正的布阵来源是 1996（Int2StrList，第 134 轮实现），第 133 轮先落一行本人占位。 */
function hexBuzhenRows(p: PlayerRecord | null, s: HexSave): { intValue: number; strValue: string }[] {
  const rows = (s.buzhen ?? []).map((x) => ({ intValue: Number(x.intValue ?? 0), strValue: String(x.strValue ?? '') }));
  if (rows.length > 0) return rows;
  return [{ intValue: 0, strValue: String(p?.id ?? 'self') }];
}

/** 2010 GuildMineMapInfo */
export function hexMapInfoPayload(p: PlayerRecord | null, now = Date.now()) {
  const st = hexStageAt(now);
  const s = hexStateOf(p);
  return {
    stage: st.stage,
    stageRemainTime: String(st.end),
    skillIds: { strs: hexPoolIds().slice() },
    skillRefTime: String(s.skillRefTime ?? '0'),
  };
}

/** 2019 / 2020 GuildMineSkill */
export function hexSkillPayload(p: PlayerRecord | null, now = Date.now()) {
  const s = hexStateOf(p);
  const st = hexStageAt(now);
  if (!s.skillInfos || s.skillInfos.length === 0) {
    // 初始三行候选都可以「更换」（客户端 button_change.active = isChange），重掷一次后该槽置 0。
    s.skillInfos = hexPoolIds().slice(0, hexSkillSlots()).map((id) => ({ skillId: id, isChange: 1 }));
  }
  // 客户端 HexSkillSelectDlg.refresh 直接取 t.mySkills.strs.length 与 list.setData(t.mySkills.strs)，
  // 空数组会被 protobuf 省略成 undefined 导致 TypeError，所以新角色默认带本池第一个技能。
  if (!s.mySkills || s.mySkills.length === 0) s.mySkills = [hexPoolIds()[0]];
  return {
    mySkills: { strs: s.mySkills.slice() },
    skillInfos: s.skillInfos.map((x) => ({ skillId: String(x.skillId ?? ''), isChange: Number(x.isChange ?? 0) })),
    time: String(st.end),
    skillCount: s.skillInfos.length,
  };
}

/** 2020 换技能：intValue 是「重掷第 i 个候选」，客户端同时把当前三个技能 id 放在 strValue2..4 发上来
 *  （HexSkillSelectDlg.renderItem 的 button_change: {intValue: i, strValue: specialSkillId, strValue2..4: 三个现有 id}）。
 *  服务端自己从池子里挑一个不在「避让集合」里的新技能写回 skillInfos[i]，并把该槽 isChange 归 0（换过一次就不能再换）。 */
export function hexChangeSkill(
  p: PlayerRecord | null,
  idxRaw: unknown,
  avoidRaw?: unknown[],
): { ok: boolean; reason: string; skillId?: string } {
  if (!p) return { ok: false, reason: 'no-player' };
  const s = hexStateOf(p);
  if (!s.skillInfos || s.skillInfos.length === 0) {
    s.skillInfos = hexPoolIds().slice(0, hexSkillSlots()).map((id) => ({ skillId: id, isChange: 1 }));
  }
  const idx = Number(idxRaw ?? -1);
  if (!(idx >= 0 && idx < s.skillInfos.length)) return { ok: false, reason: 'idx' };
  const avoid = new Set<string>();
  for (const x of avoidRaw ?? []) {
    const id = String(x ?? '');
    if (id) avoid.add(id);
  }
  s.skillInfos.forEach((x) => {
    if (x.skillId) avoid.add(String(x.skillId));
  });
  const cand = hexPoolIds().filter((id) => !avoid.has(id));
  const cur = String(s.skillInfos[idx].skillId ?? '');
  const next = cand.length > 0 ? cand[0] : cur;
  s.skillInfos[idx] = { skillId: next, isChange: 0 };
  return { ok: true, reason: cand.length > 0 ? 'ok' : 'no-candidate', skillId: next };
}

/** 2021 选中技能：写进 mySkills（最多 3 个）；重复选择幂等返回 ok */
export function hexSelectSkill(p: PlayerRecord | null, skillIdRaw: unknown): { ok: boolean; reason: string } {
  if (!p) return { ok: false, reason: 'no-player' };
  const id = String(skillIdRaw ?? '');
  if (!id) return { ok: false, reason: 'no-skill' };
  if (!hexPoolIds().includes(id)) return { ok: false, reason: 'unknown' };
  const s = hexStateOf(p);
  const mine = s.mySkills ?? (s.mySkills = []);
  if (mine.includes(id)) return { ok: true, reason: 'dup' };
  if (mine.length >= 3) return { ok: false, reason: 'full' };
  mine.push(id);
  return { ok: true, reason: 'ok' };
}

/** 2025 MineWarMarkList */
export function hexMarkListPayload(p: PlayerRecord | null) {
  const s = hexStateOf(p);
  return {
    marks: (s.marks ?? []).map((m) => ({
      markId: String(m.markId ?? ''),
      buildId: String(m.buildId ?? ''),
      markText: String(m.markText ?? ''),
      markColor: String(m.markColor ?? '1'),
      buildX: Number(m.buildX ?? 0),
      buildY: Number(m.buildY ?? 0),
    })),
  };
}

/** 2026 标记操作：1 新增 / 2 删除 / 3 改标（同一 buildId 重复新增按幂等处理） */
export function hexMarkOp(
  p: PlayerRecord | null,
  opRaw: unknown,
  markIdRaw: unknown,
  textRaw: unknown,
  colorRaw: unknown,
  buildIdRaw: unknown,
): { ok: boolean; reason: string } {
  if (!p) return { ok: false, reason: 'no-player' };
  const s = hexStateOf(p);
  const marks = s.marks ?? (s.marks = []);
  const op = Number(opRaw ?? 0);
  const markId = String(markIdRaw ?? '');
  const text = String(textRaw ?? '');
  const color = String(colorRaw ?? '');
  const buildId = String(buildIdRaw ?? '');
  if (op === 2) {
    const i = marks.findIndex((m) => m.markId === markId);
    if (i < 0) return { ok: false, reason: 'no-mark' };
    marks.splice(i, 1);
    return { ok: true, reason: 'deleted' };
  }
  if (op === 3) {
    const m = marks.find((x) => x.markId === markId);
    if (!m) return { ok: false, reason: 'no-mark' };
    if (text) m.markText = text;
    if (color) m.markColor = color;
    if (buildId) {
      const xy = markXY(buildId);
      m.buildId = buildId;
      m.buildX = xy.x;
      m.buildY = xy.y;
    }
    return { ok: true, reason: 'updated' };
  }
  if (!buildId) return { ok: false, reason: 'no-build' };
  if (marks.some((m) => m.buildId === buildId)) return { ok: true, reason: 'dup' };
  if (marks.length >= hexMarkLimit()) return { ok: false, reason: 'full' };
  const seq = Number(s.markSeq ?? 0) + 1;
  s.markSeq = seq;
  const xy = markXY(buildId);
  marks.push({
    markId: 'hex-mark-' + String(seq),
    buildId,
    markText: text || '标记',
    markColor: color || '1',
    buildX: xy.x,
    buildY: xy.y,
  });
  return { ok: true, reason: 'ok' };
}

/** 2000 开战：type 0 攻城 / 1 打队伍；成功后回 S2C_2000{intValue,strValue,strValue2=endTime 毫秒串} */
export function hexBattleStart(
  p: PlayerRecord | null,
  typeRaw: unknown,
  buildingIdRaw: unknown,
  teamIdRaw: unknown,
  now = Date.now(),
): { ok: boolean; reason: string; payload?: { intValue: number; strValue: string; strValue2: string } } {
  if (!p) return { ok: false, reason: 'no-player' };
  const s = hexStateOf(p);
  if (Number(s.order ?? 0) !== 0) return { ok: false, reason: 'out' };
  const type = Number(typeRaw ?? 0) === 1 ? 1 : 0;
  const buildingId = String(buildingIdRaw ?? '');
  const teamId = String(teamIdRaw ?? '');
  if (!buildingId) return { ok: false, reason: 'no-building' };
  if (type === 1 && !teamId) return { ok: false, reason: 'no-team' };
  const tili = regenTili(s, now);
  if (tili < hexBattleCostTili()) return { ok: false, reason: 'tili' };
  s.curTili = tili - hexBattleCostTili();
  s.tiliAt = now;
  const endTime = now + hexBattleMs();
  s.battle = { type, buildingId, teamId, endTime };
  return { ok: true, reason: 'ok', payload: { intValue: type, strValue: buildingId, strValue2: String(endTime) } };
}

/** 2009 战场动作：it 0 撤退 / 1 复活 */
export function hexAction(p: PlayerRecord | null, itRaw: unknown, now = Date.now()): { ok: boolean; reason: string } {
  if (!p) return { ok: false, reason: 'no-player' };
  const s = hexStateOf(p);
  const it = Number(itRaw ?? 0);
  if (it === 1) {
    if (Number(s.reliveEndTime ?? 0) > now) return { ok: false, reason: 'not-yet' };
    s.reliveEndTime = 0;
    s.deathCount = Math.max(0, Number(s.deathCount ?? 0));
    regenTili(s, now);
    return { ok: true, reason: 'relive' };
  }
  s.exitCount = Number(s.exitCount ?? 0) + 1;
  s.battle = {};
  return { ok: true, reason: 'retreat' };
}
