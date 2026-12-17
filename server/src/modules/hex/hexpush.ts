// 第 135 轮：跨服矿场 Hex 战场「进场与推送」族
//   C2S_1992（无包体，进场）→ 1988 建筑 / 1991 队伍 / 1994 个人通用 / 2010 地图阶段 /
//   2025 标记 / 2024 技能次数 / 1999 跑马灯 / 2004 战报通知；
//   其余推送挂在既有入口上：1998 到达（1993 行军计时器）、2011 单人队伍刷新（1993）、
//   2003 建筑变化（2000 攻城）、2008 离场（2009 撤退）、2022 调试日志（2026 标记）、
//   2023 炸弹动画（2000 攻城）。
//
// 客户端契约（逐条读 client-hot 得到，不是推测）：
//   · HexGameManager.onMapRendererFinished → initMsg(){ sendMsg(C2S_1992), sendMsg(C2S_1994), sendMsg(C2S_2025) }：
//     进场就是这三个空包，其中 1992 在两张 msgmap 里都没有 req/resp 类型（proto 静态编码器也只有枚举），
//     所以只能回一个 code=0 的空帧（ctx.push(1992, null)）再把战场状态推下去。
//   · 1988 GuildmineBuilding{buildingMsg[]}：onGuildmineBuilding 逐行 mapModel.getTile(x,y,Building)，
//     tile 不存在就跳过（有判空，不会崩）；拿到 tile 后 BuildingMgr.initBuildingInfo 把
//     properties.uuid=id / originalGuildId=guildId / guildFlagId 写进去，再 updateBuildingInfo 读 curHp/belongTo/guildName。
//     客户端还会用「自己的公会 id」比对 originalGuildId 来定位镜头（dragMapMgr.directSetNodePos），
//     所以自家那栋楼的 guildId 必须是玩家的公会 id。
//   · 1991 GuildMinePlayers{playerInfo[]}：HexPlayerDataManager.initPlayerInfos 先 clear()，再按
//     a.playerId 建表并读 a.team.moveSpeed —— team 必须存在，否则 TypeError。
//   · 1998 TeamMsg：playerArrivedNotification → updatePlayerTeamData(t)（内部用 getPlayerInfoByTeamId(t.id)
//     比对 team.id）→ movementManager.arrived(playerId)；自己到达时弹 SCRIPTFANYI000795。
//   · 1999 IntStrs：HexMarqueeManager.updateData —— id 0/1/2 分别是占楼/战败/击杀横幅，
//     id 0 的 strs 是 [头像, 服务器, 角色名, 建筑 uuid, ...]（HexOccupy.uiInit 读 t[0..3]），
//     其中 t[3] 必须能在 BuildingMgr 里查到（否则 getBuildingByUuid(...).properties 抛错）。
//     最后两个元素若被当成毫秒时间戳会延迟播放，所以这里只用 id 0（立即播放）。
//   · 2003 GuildmineBuilding：onChangeBuildingMsg 只对 BuildingMgr 里已存在的 id 生效（1988 已下发），
//     用 tile.properties.ownerId 与 t.belongTo 比较决定是否重刷边界。
//   · 2004 GuildMineBattleNoticeList：HexGetIsZhanDou 在 gongji/fangyu 里出现 selfId 时置 IsZhanDou；
//     随后按 gongji.playerId 取 battleTime 最大的一条，按 buildingId 分组。battleTime 是 int64（毫秒）。
//   · 2008 IdMsg{str}：onPlayerLeaveNotification → movementManager.removeUnit(t.str)，
//     removeUnit 的键是「玩家 id」（movingUnits 以 playerId 为键），所以这里推玩家 id 而不是队伍 id。
//   · 2011 GuildminePlayerInfo：onGuildminePlayerInfo → updatePlayerInfo(t) 只对已存在的 playerId 写
//     t.team=e.team；自己则同步 _playerCommonInfo.curTili=t.team.currentTili。
//   · 2022 IdsMsg{strs}：onShowLog 逐条 D.error(strs[i])（调试日志通道）。
//   · 2023 IntMsg{it}：onShowBombInfo → emit HEX_SKILL_BOMB(t.it) → HexMarquee.showHexBomb 播炸弹特效。
//   · 2024 IdMsg{str}：HexButtonView.onShowUpSkillCount → updateSkillCountLabel(Number(str))，str 是数字字符串。
//
// 诚实边界（写进 docs/status.md）：
//   ① 官方 KuangChang 建筑表与地图资源（map/hexMapConfig/<resId>.json）本地都没有，建筑目录按固定坐标合成
//      （hex-building-1..4），能不能落在真正的 Building 格由客户端地图决定（getTile 有判空，落不下就跳过）；
//   ② 1991 只同步「自己 + 已有行军队伍的在线玩家」，没有 AOI/视野裁剪；
//   ③ 1998 到达是按「格子数 / 速度」本地估的定时推送（600ms~8s），没有服务端时钟同步；
//   ④ 2004 的战报通知是进场时现场合成的单条（我方攻城 vs 佣兵防守），不做真实结算；
//   ⑤ 2003/2023 挂在 2000 攻城上（扣 aliveMaxHp*deductAliveHp 显示建筑掉血 + 播炸弹），
//      仍然没有真正的建筑易主结算（1988 只下发一次，归属取自台账）。
import type { PlayerRecord } from '../../core/store.ts';
import { gmConst } from '../guild/guildmine.ts';
import {
  hexStateOf,
  hexCommonInfoPayload,
  hexMapInfoPayload,
  hexMarkListPayload,
  hexSkillPayload,
} from './hexfield.ts';
import { hexTeamOf, hexTeamPayload } from './hexmove.ts';
import { partnerCatalog } from '../shared/room/rooms.ts';

/** 合成建筑目录（官方建筑表缺失，见文件头诚实边界 ①） */
export interface HexBuilding {
  id: string;
  tId: string;
  x: number;
  y: number;
  type: number;
}

const HEX_BUILDINGS: HexBuilding[] = [
  { id: 'hex-building-1', tId: 'kc_build_1', x: 6, y: 6, type: 1 },
  { id: 'hex-building-2', tId: 'kc_build_2', x: 9, y: 6, type: 1 },
  { id: 'hex-building-3', tId: 'kc_build_3', x: 6, y: 9, type: 1 },
  { id: 'hex-building-4', tId: 'kc_build_4', x: 9, y: 9, type: 1 },
];

export function hexBuildingCatalog(): HexBuilding[] {
  return HEX_BUILDINGS.map((b) => ({ ...b }));
}

export function hexBuildingOf(idRaw: unknown): HexBuilding | undefined {
  const id = String(idRaw ?? '');
  return HEX_BUILDINGS.find((b) => b.id === id);
}

/** 单体血量上限：KuangChangConst.aliveMaxHp=100，按「建筑是 10 倍」放大后取整（配置没有建筑血量列） */
function buildingMaxHp(): number {
  const v = Number(gmConst('aliveMaxHp', '100'));
  return Math.max(100, Math.round((Number.isFinite(v) && v > 0 ? v : 100) * 10));
}

/** 攻城一次掉多少血：KuangChangConst.deductAliveHp=1,10（最小 1、最大 10） */
function buildingHitDamage(): number {
  const raw = String(gmConst('deductAliveHp', '1,10')).split(',').map((x) => Number(x.trim()));
  const max = Number.isFinite(raw[1]) && raw[1] > 0 ? raw[1] : 10;
  return Math.max(1, Math.round(max));
}

/** 建筑台账：自家那栋归玩家公会，其余归合成对手公会（1988 只下发一次，2003 推变化） */
interface HexBuildingState {
  ownerGuildId: string;
  ownerGuildName: string;
  curHp: number;
  maxHp: number;
}

function buildingStateOf(p: PlayerRecord | null): HexBuildingState[] {
  const maxHp = buildingMaxHp();
  const ownId = String(p?.guild?.id ?? '');
  const ownName = String(p?.guild?.name ?? '');
  const s = hexStateOf(p);
  const savedHp = s.buildHp ?? {};
  const savedOwner = s.buildOwner ?? {};
  return HEX_BUILDINGS.map((b, i) => {
    const defaultOwner = i === 0 ? ownId : 'hex-rival-' + String(i);
    const owner = String(savedOwner[b.id] ?? defaultOwner);
    return {
      ownerGuildId: owner,
      ownerGuildName: owner === ownId ? ownName : '矿场对手' + String(i),
      curHp: Number(savedHp[b.id] ?? (i === 0 ? maxHp : maxHp - buildingHitDamage())),
      maxHp,
    };
  });
}

/** 建筑行：curHp/maxHp 是字符串（proto BuildingMsg），serverId 必须是 sN 形状 */
function buildingRow(b: HexBuilding, st: HexBuildingState) {
  return {
    id: b.id,
    tId: b.tId,
    x: b.x,
    y: b.y,
    curHp: String(Math.max(0, Math.round(st.curHp))),
    maxHp: String(st.maxHp),
    belongTo: st.ownerGuildId,
    status: 1,
    buildingType: b.type,
    guildName: st.ownerGuildName,
    guildFlagId: '',
    serverId: 's1',
    guildId: st.ownerGuildId,
  };
}

/** S2C_1988 / S2C_2003 GuildmineBuilding */
export function hexBuildingPayload(p: PlayerRecord | null, onlyIds?: string[]): { buildingMsg: ReturnType<typeof buildingRow>[] } {
  const states = buildingStateOf(p);
  const rows = HEX_BUILDINGS.map((b, i) => buildingRow(b, states[i]));
  const keep = onlyIds && onlyIds.length > 0 ? new Set(onlyIds.map((x) => String(x))) : null;
  return { buildingMsg: keep ? rows.filter((r) => keep.has(r.id)) : rows };
}

/** MinePlayerMsg：客户端只用 playerId 做自我识别（guildFlagId 必须是 string，写 0 会被 verify 拒） */
function minePlayerMsg(opts: { playerId: string; name: string; accountId?: string; serverId?: string; guildId?: string; guildName?: string; touXiang?: string; guildFlagId?: string }) {
  return {
    touXiang: String(opts.touXiang ?? ''),
    guildId: String(opts.guildId ?? ''),
    guildFlagId: String(opts.guildFlagId ?? ''),
    guildName: String(opts.guildName ?? ''),
    name: String(opts.name ?? ''),
    serverId: String(opts.serverId ?? 's1'),
    playerId: String(opts.playerId ?? ''),
    accountId: String(opts.accountId ?? opts.playerId ?? ''),
  };
}

function selfMinePlayer(p: PlayerRecord) {
  return minePlayerMsg({
    playerId: String(p.id ?? ''),
    name: String(p.name ?? ''),
    accountId: String(p.accountId ?? p.id ?? ''),
    guildId: p.guild?.id ?? '',
    guildName: p.guild?.name ?? '',
  });
}

/** GuildminePlayerInfo 单行：team 必须给（客户端无条件读 a.team.moveSpeed） */
export function hexPlayerRow(p: PlayerRecord) {
  return {
    minePlayerMsg: selfMinePlayer(p),
    playerId: String(p.id ?? ''),
    team: hexTeamPayload(p, hexTeamOf(p)),
    isBomb: '',
  };
}

/** S2C_1991 GuildMinePlayers：自己 + 已有行军队伍的其他在线玩家（见诚实边界 ②） */
export function hexPlayersPayload(players: PlayerRecord[]) {
  const rows = (players ?? []).filter((x): x is PlayerRecord => !!x).map(hexPlayerRow);
  if (rows.length === 0) return { playerInfo: [] as ReturnType<typeof hexPlayerRow>[] };
  return { playerInfo: rows };
}

/** S2C_1998 TeamMsg：到达通知（updatePlayerTeamData 用 team.id 找玩家） */
export function hexArrivalPayload(p: PlayerRecord | null) {
  if (!p) return null;
  return hexTeamPayload(p, hexTeamOf(p));
}

/** S2C_2011 GuildminePlayerInfo：单人队伍刷新（team 变化后推给本人） */
export function hexPlayerInfoPayload(p: PlayerRecord | null) {
  if (!p) return null;
  return hexPlayerRow(p);
}

/** S2C_2008 IdMsg{str}：离场通知（removeUnit 的键是玩家 id） */
export function hexLeavePayload(playerIdRaw: unknown) {
  return { str: String(playerIdRaw ?? '') };
}

/** S2C_1999 IntStrs：id 0 = 占楼横幅，strs = [头像, 服务器, 角色名, 建筑 uuid] */
export function hexMarqueePayload(p: PlayerRecord | null, buildingIdRaw?: unknown) {
  const b = hexBuildingOf(buildingIdRaw) ?? HEX_BUILDINGS[0];
  return {
    id: 0,
    strs: ['', 's1', String(p?.name ?? ''), b.id],
  };
}

/** S2C_2004 GuildMineBattleNoticeList：进场时合成的一条攻城通知（见诚实边界 ④） */
export function hexNoticePayload(p: PlayerRecord | null, now = Date.now()) {
  if (!p) return { notice: [] as unknown[] };
  const b = HEX_BUILDINGS[0];
  const robot = partnerCatalog(p)[0] ?? partnerCatalog()[0];
  const fangyu = robot
    ? minePlayerMsg({ playerId: robot.gid, name: robot.name, accountId: 'robot-' + robot.gid })
    : minePlayerMsg({ playerId: 'hex-defender', name: '矿场守军' });
  return {
    notice: [
      {
        gongji: selfMinePlayer(p),
        fangyu,
        buildingId: b.id,
        type: 1,
        battleTime: now - 60000,
      },
    ],
  };
}

/** S2C_2022 IdsMsg{strs}：调试日志通道（客户端 D.error 逐条打印） */
export function hexLogPayload(lines: string[]) {
  const strs = (lines ?? []).map((x) => String(x ?? '')).filter((x) => x.length > 0);
  return { strs };
}

/** S2C_2023 IntMsg{it}：炸弹特效（1 = zhadan01 / 其它 = zhadan02） */
export function hexBombPayload(it = 1) {
  return { it: Number(it) || 1 };
}

/** S2C_2024 IdMsg{str}：技能次数标签（Number(str)） */
export function hexSkillCountPayload(p: PlayerRecord | null) {
  const info = hexSkillPayload(p);
  return { str: String(info.mySkills.strs.length) };
}

/** 2000 攻城后建筑掉血的 2003 载荷：扣血落档（hexfield.buildHp），破防后易主给玩家公会（buildOwner） */
export function hexDamagedBuildingPayload(p: PlayerRecord | null, buildingIdRaw: unknown) {
  const b = hexBuildingOf(buildingIdRaw) ?? HEX_BUILDINGS[0];
  const states = buildingStateOf(p);
  const idx = Math.max(0, HEX_BUILDINGS.findIndex((x) => x.id === b.id));
  const st = states[idx];
  const ownId = String(p?.guild?.id ?? '');
  const ownName = String(p?.guild?.name ?? '');
  st.curHp = Math.max(0, st.curHp - buildingHitDamage());
  if (p) {
    const s = hexStateOf(p);
    const hp = s.buildHp ?? (s.buildHp = {});
    const owner = s.buildOwner ?? (s.buildOwner = {});
    if (st.curHp <= 0) {
      // 破防：血量回满、归属改成本方公会（客户端 2003 会用 belongTo 与 tile.ownerId 比较来重刷边界）
      st.curHp = st.maxHp;
      if (ownId) {
        owner[b.id] = ownId;
        st.ownerGuildId = ownId;
        st.ownerGuildName = ownName;
      }
    }
    hp[b.id] = st.curHp;
  }
  return { buildingMsg: [buildingRow(b, st)] };
}

/** C2S_1992 进场要推的帧序列（顺序即下发顺序，1988 必须在 2003/1999 之前） */
export function hexEnterFrames(p: PlayerRecord | null, others: PlayerRecord[] = []): { id: number; body: Record<string, unknown> | null }[] {
  if (!p) return [];
  const frames: { id: number; body: Record<string, unknown> | null }[] = [];
  const mates: PlayerRecord[] = [p];
  for (const x of others ?? []) {
    if (!x || x.id === p.id || mates.length >= 4) continue;
    if (!hexStateOf(x).team) continue;
    mates.push(x);
  }
  frames.push({ id: 1988, body: hexBuildingPayload(p) });
  frames.push({ id: 1991, body: hexPlayersPayload(mates) });
  frames.push({ id: 1994, body: hexCommonInfoPayload(p) });
  frames.push({ id: 2010, body: hexMapInfoPayload(p) });
  const marks = hexMarkListPayload(p).marks;
  if (marks.length > 0) frames.push({ id: 2025, body: { marks } });
  frames.push({ id: 2024, body: hexSkillCountPayload(p) });
  frames.push({ id: 1999, body: hexMarqueePayload(p) });
  const notice = hexNoticePayload(p).notice;
  if (notice.length > 0) frames.push({ id: 2004, body: { notice } });
  return frames;
}
