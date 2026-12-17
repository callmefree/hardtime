// 第 134 轮：跨服矿场 Hex 战场行军 / 布阵 / 战报族（1993 / 1995 / 1996 / 1997 / 2006）。
//
// 客户端契约（逐条读 client-hot 得到，不是推测）：
//   · HexMovementManager.requestStartMove: sendMsg(C2S_1993, {intValue: q, intValue2: r, strValue: teamId})。
//     热更表 Int2StrMsg 的字段号是 strValue=1 / intValue2=2 / intValue=3（proto/hot/gamepb.proto:2687，
//     与 client-hot/gamepb.js 里的静态编码器一致），所以解码后 strValue 才是队伍 id、intValue 才是目标 q。
//   · 服务端回 S2C_1993 MineTeamMoveReq{id, points, speed}：HexGameManager.playerMoveNotification 先判
//     msg.id 真值，再读 points[0] 与 points[points.length-1]，用最后一个点当目标格子 → 必须 >= 2 个点。
//   · HexMovementManager.requestSpeedUp: sendMsg(C2S_1997, {strValue: teamId})；服务端回 S2C_1997 TeamMsg
//     {id, points, moveSpeed, totalZhanLi, currentTili, startBuildId, speedUpCD}。HexSpeedView 用
//     (speedUpCD - SvrTimeUtils.svrCurTime) 算按钮倒计时（毫秒），所以 speedUpCD 必须是「毫秒时间戳」。
//   · HexBuzhenDlg.showHuoBan: sendMsgCallBack(C2S_1995, null) → 回调里直接 huobanView.refresh(resp)，
//     即 Partners{players, skillPrograms}；FubenHuobanItem 逐行读 playerMsg.{id,name,vocation,zhanli,equiplv}，
//     所以伙伴行的 playerMsg.id 必须真有值（partnerCatalog 的 gid），否则客户端 buzhenMap 以 undefined 为键。
//   · HexBuzhenDlg.onClickHandler(0): sendMsgCallBack(C2S_1996, {partnerIds: [{strValue: playerId,
//     intValue: skillIdx, intValue2: nomengIdx}]})；热更表 1996 没有 resp 类型 → 只回 code。
//     保存后 1994.buzhenList 必须同步（HexMainNode 用 buzhenList.length 判布阵按钮，HexSpeedView 用
//     空数组拦行军），所以 hexBuzhenSave 同时写 s.buzhen 与 s.buzhenTeam。
//   · HexRiZhiXiangQingDlg.btn_hf: sendMsg(C2S_2006, {str: logId})；回 S2C_2006 MineWarCombatLog
//     {battleLogs: GuildMineBattleLog(单条), combatLogs: CombatLogList}。HexRiZhiManager.onCrossTZSuccess
//     先 initCombatLit(t.combatLogs)（ArenaPkManager 直接取 .list），再用 battleLogs.teamData 拼回放双方；
//     getResultData 里 teamData.find(...).win 没有判空 → 必须给出一行 roleInfo.accountId == 自己 accountId
//     且 roleInfo.serverId == preName 的队伍；登录名是 ".名字"（S2C_3 发 name = "." + realname），
//     所以 preName 是空串，自己的 roleInfo.serverId 必须是空字符串（与第 122 轮 Hex 战报同一口径）。
//
// 诚实边界（写进 docs/status.md）：
//   ① 1991 GuildMinePlayers（队伍同步）仍未实现，正规客户端拿不到 teamId，1993 会带空 strValue 上来，
//      服务端按「自己的队伍」处理并把队伍 id 回灌给客户端；
//   ② 加速没有真实扣道具（KuangChangConst.speedUpNeed = 10004,10 只记录在日志），speedUpCD 固定 60 秒；
//   ③ 2006 的战报是按 logId 现场合成的单场日志（我方 + 佣兵），combatLogs 只有占位帧，不做真实战斗回放；
//   ④ 布阵只落档（1994 回读），不参与 2000 开战的战力计算。
import type { PlayerRecord } from '../../core/store.ts';
import { gmConst } from '../guild/guildmine.ts';
import { partnerCatalog } from '../shared/room/rooms.ts';
import type { RoomRobot } from '../shared/room/rooms.ts';
import { viewPlayerOf, zhanliOf } from '../../core/playerview.ts';
import { hexStateOf, hexTiliNow } from './hexfield.ts';

export interface HexPoint {
  x: number;
  y: number;
}

export interface HexTeam {
  id: string;
  points: HexPoint[];
  moveSpeed: number;
  startBuildId: string;
  speedUpCD: number;
}

export interface HexBuzhenRow {
  playerId: string;
  skillIdx: number;
  nomengIdx: number;
}

/** 队伍 id 前缀：没有 1991 同步时按玩家 id 合成，同一玩家始终同一支队伍 */
export const HEX_TEAM_PREFIX = 'hex-team-';

/** 一次行军的最大路径点数（客户端只取首点与末点，留余量避免无限增长） */
const HEX_PATH_MAX = 8;

/** 布阵槽位数（HexBuzhenDlg 的 playerNum 文案就是「n/5」） */
const HEX_BUZHEN_SLOTS = 5;

function num(v: unknown, d = 0): number {
  const n = Number(v);
  return Number.isFinite(n) ? n : d;
}

function clampGrid(v: unknown): number {
  const n = Math.trunc(num(v, 0));
  if (n < 0) return 0;
  if (n > 15) return 15;
  return n;
}

// ---------------- 配置 ----------------

/** 队伍基础速度（KuangChangConst.defaultTeamSpeed = 30） */
export function hexTeamSpeed(): number {
  return Number(gmConst('defaultTeamSpeed', '30')) || 30;
}

/** 加速后的速度倍率（KuangChangConst.speedUpLimit = 0.5 → 剩余时间缩短一半，这里折算成 +50% 速度） */
export function hexSpeedUpGain(): number {
  const v = Number(gmConst('speedUpLimit', '0.5'));
  return v > 0 && v < 1 ? Math.round(1 / v) : 2;
}

/** 加速冷却（毫秒）：配置表没有给 CD，本地取 60 秒 */
export function hexSpeedUpCdMs(): number {
  return 60000;
}

/** 剩余时间不足多少秒时不允许加速（KuangChangConst.lessXSecsNoBoost = 10） */
export function hexSpeedUpSkipSecs(): number {
  return Number(gmConst('lessXSecsNoBoost', '10')) || 10;
}

/** 加速消耗（KuangChangConst.speedUpNeed = 10004,10）；本轮只记录不扣，见文件头诚实边界 ② */
export function hexSpeedUpCost(): { tempId: string; count: number } {
  const raw = String(gmConst('speedUpNeed', '10004,10'));
  const parts = raw.split(',').map((x) => x.trim());
  return { tempId: parts[0] ?? '10004', count: Number(parts[1] ?? 10) || 10 };
}

// ---------------- 队伍 ----------------

/** 读写玩家自己的行军队伍台账（缺省：起点占一格、速度 defaultTeamSpeed、无加速 CD） */
export function hexTeamOf(p: PlayerRecord): HexTeam {
  const s = hexStateOf(p);
  const t = s.team ?? (s.team = {});
  const id = String(t.id ?? '') || HEX_TEAM_PREFIX + String(p.id ?? 'self');
  t.id = id;
  if (!Array.isArray(t.points) || t.points.length === 0) {
    t.points = [{ x: 8, y: 8 }];
  }
  t.moveSpeed = num(t.moveSpeed, hexTeamSpeed());
  t.startBuildId = String(t.startBuildId ?? '');
  t.speedUpCD = num(t.speedUpCD, 0);
  // 注意：必须回传落档对象本体。早先回的是浅拷贝，hexSpeedUp 写的 speedUpCD / moveSpeed 只留在拷贝上，
  // CD 永远不生效（unit 里「CD 内再加速被拒」直接红）。
  return t as HexTeam;
}

/** S2C_1993 MineTeamMoveReq（points 至少 2 个，客户端按首末点做动画） */
export function hexMovePayload(team: HexTeam) {
  const pts = team.points.map((x) => ({ x: num(x.x, 0), y: num(x.y, 0) }));
  return { id: team.id, points: pts, speed: team.moveSpeed };
}

/** S2C_1997 TeamMsg（speedUpCD 是毫秒时间戳，HexSpeedView 用 svrCurTime 相减） */
export function hexTeamPayload(p: PlayerRecord, team: HexTeam) {
  return {
    id: team.id,
    points: team.points.map((x) => ({ x: num(x.x, 0), y: num(x.y, 0) })),
    moveSpeed: team.moveSpeed,
    totalZhanLi: zhanliOf(p),
    currentTili: hexTiliNow(p),
    startBuildId: team.startBuildId,
    speedUpCD: team.speedUpCD,
  };
}

/**
 * C2S_1993：请求把队伍挪到 (q, r)。
 * 客户端发的是 Int2StrMsg{strValue: teamId, intValue2: r, intValue: q}；teamId 为空表示「我自己的队伍」
 * （1991 未同步时客户端拿不到 teamId）。
 */
export function hexMoveStart(
  p: PlayerRecord | null,
  teamIdRaw: unknown,
  qRaw: unknown,
  rRaw: unknown,
): { ok: boolean; reason: string; payload?: { id: string; points: HexPoint[]; speed: number } } {
  if (!p) return { ok: false, reason: 'no-player' };
  const team = hexTeamOf(p);
  const want = String(teamIdRaw ?? '');
  if (want && want !== team.id) return { ok: false, reason: 'team' };
  const q = clampGrid(qRaw);
  const r = clampGrid(rRaw);
  const pts = team.points;
  const last = pts[pts.length - 1] ?? { x: q, y: r };
  if (last.x !== q || last.y !== r) pts.push({ x: q, y: r });
  while (pts.length > HEX_PATH_MAX) pts.shift();
  if (pts.length < 2) pts.unshift({ x: pts[0].x, y: pts[0].y });
  return { ok: true, reason: 'ok', payload: hexMovePayload(team) };
}

/** C2S_1997：加速行军（扣 CD、按 speedUpLimit 抬一次速度，回 TeamMsg） */
export function hexSpeedUp(
  p: PlayerRecord | null,
  teamIdRaw: unknown,
  now = Date.now(),
): { ok: boolean; reason: string; payload?: ReturnType<typeof hexTeamPayload> } {
  if (!p) return { ok: false, reason: 'no-player' };
  const team = hexTeamOf(p);
  const want = String(teamIdRaw ?? '');
  if (want && want !== team.id) return { ok: false, reason: 'team' };
  if (team.speedUpCD > now) return { ok: false, reason: 'cd' };
  if (team.points.length < 2) return { ok: false, reason: 'idle' };
  team.moveSpeed = Math.max(team.moveSpeed, hexTeamSpeed() * hexSpeedUpGain());
  team.speedUpCD = now + hexSpeedUpCdMs();
  return { ok: true, reason: 'ok', payload: hexTeamPayload(p, team) };
}

// ---------------- 布阵 ----------------

/** 伙伴 ViewPlayer：playerMsg.id 用 gid（client-hot 的 buzhenMap 以它为键） */
function partnerView(r: RoomRobot) {
  if (r.record) return viewPlayerOf(r.record);
  const base = viewPlayerOf({ ...r, id: r.gid, items: [], skills: [] } as unknown as PlayerRecord);
  return {
    ...base,
    playerMsg: {
      ...base.playerMsg,
      id: r.gid,
      name: r.name,
      lv: r.lv,
      vocation: r.vocation,
      zhanli: r.zhanli,
    },
  };
}

/** S2C_1995 Partners：Hex 布阵面板的可选伙伴 + 每人的技能方案 */
export function hexPartnersPayload(owner?: PlayerRecord | string) {
  const rows = partnerCatalog(owner);
  return {
    players: rows.map((r) => partnerView(r)),
    skillPrograms: rows.map(() => ({
      list: [
        { intValue: 1, strValue: '方案一' },
        { intValue: 2, strValue: '方案二' },
      ],
    })),
    skillDefPrograms: [],
    moNengDefPrograms: [],
  };
}

/** 合法伙伴 id 集合（partnerCatalog 的 gid） */
export function hexPartnerIds(owner?: PlayerRecord | string): string[] {
  return partnerCatalog(owner).map((r) => r.gid);
}

/**
 * C2S_1996：保存布阵。rows 来自 Int2StrList.partnerIds（strValue = 伙伴 id，
 * intValue = 技能方案序号，intValue2 = 魔能方案序号）。
 */
export function hexBuzhenSave(
  p: PlayerRecord | null,
  rows: { playerId: unknown; skillIdx: unknown; nomengIdx: unknown }[],
): { ok: boolean; reason: string; count: number } {
  if (!p) return { ok: false, reason: 'no-player', count: 0 };
  const known = new Set(hexPartnerIds(p));
  const out: HexBuzhenRow[] = [];
  for (const row of rows ?? []) {
    const playerId = String(row?.playerId ?? '');
    if (!playerId) return { ok: false, reason: 'no-partner', count: out.length };
    if (!known.has(playerId)) return { ok: false, reason: 'unknown', count: out.length };
    if (out.some((x) => x.playerId === playerId)) continue;
    out.push({
      playerId,
      skillIdx: Math.max(0, Math.trunc(num(row?.skillIdx, 0))),
      nomengIdx: Math.max(0, Math.trunc(num(row?.nomengIdx, 0))),
    });
  }
  if (out.length === 0) return { ok: false, reason: 'empty', count: 0 };
  if (out.length > HEX_BUZHEN_SLOTS) return { ok: false, reason: 'full', count: out.length };
  const s = hexStateOf(p);
  s.buzhenTeam = out;
  // 1994.buzhenList 与布阵同源（Int2StrMsg：strValue 伙伴 id、intValue2 魔能序号、intValue 技能序号）
  s.buzhen = out.map((x) => ({ intValue: x.skillIdx, intValue2: x.nomengIdx, strValue: x.playerId }));
  return { ok: true, reason: 'ok', count: out.length };
}

// ---------------- 战报（2006） ----------------

/** MinePlayerMsg：HexRiZhi 回放头部用的角色快照 */
function mineRoleInfo(
  opts: { name: string; playerId: string; accountId: string; serverId: string; vocation: number; guildId?: string; guildName?: string },
) {
  return {
    touXiang: '',
    guildId: opts.guildId ?? '',
    // MinePlayerMsg.guildFlagId 是 string（proto/hot/gamepb.proto），写成 0 会被 verify 拒：
    // "verify MineWarCombatLog: battleLogs.teamData.roleInfo.guildFlagId: string expected"
    guildFlagId: '',
    guildName: opts.guildName ?? '',
    name: opts.name,
    serverId: opts.serverId,
    playerId: opts.playerId,
    accountId: opts.accountId,
  };
}

/** GuildMineRoleData：HexRiZhiXiangQingDlg 逐行读 playerId/name/vocation/battleScore */
function roleRow(opts: { playerId: string; name: string; vocation: number; score: number; dmg: number }) {
  return {
    damageCount: opts.dmg,
    hurtCount: opts.dmg,
    cureCount: 0,
    playerId: opts.playerId,
    name: opts.name,
    vocation: opts.vocation,
    battleScore: opts.score,
  };
}

/**
 * C2S_2006：按 logId 现场合成一场战报（我方队伍 vs 佣兵队伍）。
 * battleLogs 是单条 GuildMineBattleLog；combatLogs.list 是 CombatLogPlayer 列表（initCombatLit 直接取 .list）。
 */
export function hexBattleLogPayload(p: PlayerRecord | null, logIdRaw: unknown) {
  if (!p) return null;
  const logId = String(logIdRaw ?? '').trim();
  if (!logId) return null;
  const now = Date.now();
  const robot = partnerCatalog(p)[0] ?? partnerCatalog()[0] ?? { gid: 'hex-defender', name: '矿场守军', lv: 1, vocation: 1, zhanli: 1000, followGid: '' };
  const selfScore = zhanliOf(p);
  const myRow = roleRow({
    playerId: String(p.id ?? ''),
    name: String(p.name ?? ''),
    vocation: num(p.vocation, 1) || 1,
    score: selfScore,
    dmg: Math.max(1, Math.round(selfScore / 10)),
  });
  const botRow = roleRow({
    playerId: robot.gid,
    name: robot.name,
    vocation: robot.vocation,
    score: robot.zhanli,
    dmg: Math.max(1, Math.round(robot.zhanli / 10)),
  });
  const selfRole = mineRoleInfo({
    name: String(p.name ?? ''),
    playerId: String(p.id ?? ''),
    accountId: String(p.accountId ?? p.id ?? ''),
    // 登录名是 ".名字" → 客户端 preName 为空串，自己这一行的 serverId 必须留空才能被 find 命中
    serverId: '',
    vocation: num(p.vocation, 1) || 1,
    guildId: p.guild?.id ?? '',
    guildName: p.guild?.name ?? '',
  });
  const botRole = mineRoleInfo({
    name: robot.name,
    playerId: robot.gid,
    accountId: 'robot-' + robot.gid,
    serverId: 's1',
    vocation: robot.vocation,
  });
  // battleTime 必须是整数（protobuf 的 int64 校验只收 integer|Long，字符串会被 verify 拒掉）
  return {
    battleLogs: {
      teamData: [
        {
          roleData: [myRow],
          win: 1,
          roleInfo: selfRole,
          curAlive: 1,
          type: 1,
          birthSerId: 's1',
          accountId: String(p.accountId ?? p.id ?? ''),
          isBomb: 0,
        },
        {
          roleData: [botRow],
          win: 0,
          roleInfo: botRole,
          curAlive: 0,
          type: 1,
          birthSerId: 's1',
          accountId: 'robot-' + robot.gid,
          isBomb: 0,
        },
      ],
      battleTime: now - 600000,
      buildingId: 'hex-building-1',
      id: logId,
    },
    combatLogs: {
      list: [
        { playerId: String(p.id ?? ''), list: [{ timestamp: '0', type: 0 }] },
        { playerId: robot.gid, list: [{ timestamp: '0', type: 0 }] },
      ],
    },
  };
}
