/**
 * 组队副本房间（内存态）。
 *
 * 协议来源（client-js/FubenRoomDlg.ts = OLD 表；client-hot/TeamFubenRoomDlg.ts =
 * TeamFubenRoomDlg / TeamFubenApplyDlg / TeamFubenCreateRoomDlg / FubenHuobanView = HOT 表）：
 *
 * OLD 表（301-316）
 *   301/701 RoomConditions → RoomList；302 CreateRoom → Room；303 IdMsg → Room；
 *   304/305 加入/准备；306/307 踢人；308 KickRoom（推送）；309 开始；310 匹配；
 *   311 当前房；312 申请/取消；313 → ApplyRoom；316 处理申请
 *
 * HOT 表（TeamFuben 家族，本轮补齐）
 *   702 CreateRoom → Room（TeamFubenCreateRoomDlg 建房后写 myRoomData 并开 TeamFubenRoomDlg）
 *   703 IdMsg → Room（TeamFubenManager.openFBRoom 查房；同 id 也是房间全量推送 S2C_703）
 *   704 JoinRoom 申请/直接加入（join==0 直接入队，join==1 进申请列表，等 712 处理）
 *   705 JoinRoom{type 0/1} 准备/取消准备（与客户端 1.0.486 对齐：0=准备，1=取消）
 *   706 KickRoom 退出房间（回包 706，S2C_708 通知被踢/房员变动）
 *   707 KickRoom 解散（无 playerId）或踢人（带 playerId），S2C_708 通知当事人
 *   709 StartGame 开始副本 → S2C_709 通知全房
 *   712 IntStrMsg{strValue? playerId, intValue 0 同意/1 拒绝} 处理申请（无 strValue = 全部）
 *   713 IdMsg{str roomId} → ApplyRoom{playerInfo[]}（申请列表；S2C_713 非空 = 红点）
 *   714 IntStrMsg{strValue roomId, intValue} 切换加入方式 → IntStrMsg{intValue}
 *   716 IdMsg 取消申请（客户端只判 code）
 *   717 Partners{players[]} 伙伴/佣兵列表（FubenHuobanView.refresh 用 players）
 *   719 IdMsg{str playerId} 邀请玩家
 *   720 Str2Msg{strValue gid, strValue2 roomId} → AroundPlayer{players[]}（组内成员）
 *   1012 IntStr3Msg{strValue gid, intValue 1 离队/0 入队} → IdMsg
 *   1013 Str2Msg{strValue gid, strValue2 followGid} 设置跟随（无响应）
 *
 * 关键客户端约束（读 bundle 得出，改动前务必复核）：
 *   · TeamFubenManager 收到 S2C_703 后先扫 ginfoList：必须存在 gid==selfId 且 isrobot==0 的组，
 *     或 zzIds 含 selfId，否则整帧丢弃——所以 ginfoList 必须一个玩家一组、gid 就是玩家 id。
 *   · ginfoList.length 被直接当「队伍人数」显示（右上角 n/5），佣兵组也计入。
 *   · Room.playersNum 是「当前人数」（客户端拼成 `${playersNum}/5` 并把 5==playersNum 染绿），
 *     不是人数上限；上限固定 5 在客户端硬编码。
 *   · Room.pwd 是密码位数（0 表示无密码），明文密码走 realPwd。
 *   · Room.myApplyStatus：0 = 未申请（显示 申请/加入 按钮），非 0 = 已申请（显示 取消申请）。
 *   · Room.join：0 = 自由加入（显示 加入 按钮），1 = 申请加入（显示 申请 按钮）。
 */
import { zhanliOf, equipLvOf, viewPlayerOf as coreViewPlayerOf } from '../../../core/playerview.ts';
import { partnerLevelRequirementOf } from '../../../core/maps.ts';
import type { PlayerRecord } from '../../../core/store.ts';

export interface RoomMember {
  id: string;
  name: string;
  lv: number;
  vocation: number;
  sex: number;
  zhanli: number;
  serverId: string;
  /** 1 = 助战（704 iszhuzhan）；助战也进 zzIds，客户端据此把房间认成「我的房间」 */
  isZhuzhan?: number;
  /** 真实装等（已穿装备 itemLv 均值，与面板 3016/3017 同源） */
  equipLv?: number;
}

/** 佣兵/伙伴分组（isrobot=1）：没有连接，只能由房主用 1012 拉进/移出 */
export interface RoomRobot {
  gid: string;
  name: string;
  lv: number;
  vocation: number;
  zhanli: number;
  followGid: string;
  /** 真实装等（与 playerMsg.equiplv 同源） */
  equipLv?: number;
  /** 真实角色记录（同账号其他角色；不再写死 Lv8 假佣兵） */
  record?: PlayerRecord;
  /** 伙伴所属玩家名（客户端「XXX 的伙伴」） */
  masterName?: string;
}

export interface RoomState {
  roomId: string;
  roomName: string;
  mapId: string;
  leaderId: string;
  pwd: string;
  /** 0 = 自由加入，1 = 申请加入（客户端按钮切换依据） */
  join: number;
  allocationType: number;
  /** 人数上限（客户端硬编码 5；下发字段 playersNum 用的是当前人数） */
  playersNum: number;
  members: RoomMember[];
  ready: string[];
  /** 申请者 id → 状态（0 申请中 / 1 已同意 / 2 已拒绝） */
  applies: Map<string, number>;
  /** 组队副本分组模式（Room.teamMode：0 普通 / 1 队伍分组） */
  teamMode: number;
  /** 副本倍率（Room.magnificationCount，客户端 704 会回传） */
  magnificationCount: number;
  /** 自动同意申请（1 = 来者不拒，跳过申请列表） */
  autoAgree: number;
  /** 佣兵/伙伴分组（isrobot=1） */
  robots: RoomRobot[];
  /** 房主邀请过、还没进队的玩家 id */
  invites: string[];
  /** 被房主拒绝过的玩家 id（再次申请直接拒，避免刷申请） */
  rejects: string[];
  /** 开始时间戳（0 = 未开始；非 0 后拒绝新申请） */
  startedAt: number;
  /** 全员准备后统一切图时间戳（0 = 尚未进本；>0 = 已全员进本） */
  launchedAt?: number;
  /** 第 81 轮：大秘境层数（Room.ceng；FubenConfig.maxCeng>0 的图才用） */
  ceng?: number;
  /** 第 81 轮：大秘境挑战模式（Room.isChallenge，0 普通 / 1 挑战；客户端 title 文案二选一） */
  isChallenge?: number;
  /** 第 81 轮：大秘境赛季号（Room.miJingSeason；客户端只展示当天赛季名，缺省 0） */
  miJingSeason?: number;
  /** 第 81 轮：房态推送号（缺省走 roomPushId()：HOT 703 / OLD 303）。
   * 大秘境/普通副本房由 782 创建，客户端 FubenRoomDlg 只监听 S2C_303（不管协议表），
   * 所以 782 建房时写死 303，不能跟着组队副本的 703 走。 */
  pushId?: number;
}

const rooms = new Map<string, RoomState>();
let seq = 1;

export function allRooms(): RoomState[] {
  return [...rooms.values()];
}

export function getRoom(id: string): RoomState | undefined {
  const rid = String(id ?? '').trim();
  return rid ? rooms.get(rid) : undefined;
}

export function createRoom(
  mapId: string,
  leader: RoomMember,
  opts: {
    pwd?: string;
    allocationType?: number;
    join?: number;
    teamMode?: number;
    magnificationCount?: number;
    /** 大秘境层数/挑战模式（CreateMjRoom.ceng / .isChallenge） */
    ceng?: number;
    isChallenge?: number;
    miJingSeason?: number;
    pushId?: number;
  } = {},
): RoomState {
  const roomId = `r${(seq++).toString(36)}${Date.now().toString(36).slice(-4)}`;
  const room: RoomState = {
    roomId,
    roomName: `${leader.name}的队伍`,
    mapId,
    leaderId: leader.id,
    pwd: String(opts.pwd ?? ''),
    join: Number(opts.join ?? 0),
    allocationType: Number(opts.allocationType ?? 0),
    playersNum: 5,
    members: [leader],
    ready: [],
    applies: new Map(),
    teamMode: Number(opts.teamMode ?? 0),
    magnificationCount: Number(opts.magnificationCount ?? 0),
    autoAgree: 0,
    robots: [],
    invites: [],
    rejects: [],
    startedAt: 0,
    launchedAt: 0,
    ceng: Number(opts.ceng ?? 0),
    isChallenge: Number(opts.isChallenge ?? 0),
    miJingSeason: Number(opts.miJingSeason ?? 0),
    pushId: opts.pushId === undefined ? undefined : Number(opts.pushId),
  };
  rooms.set(roomId, room);
  return room;
}

export function removeRoom(id: string): void {
  rooms.delete(String(id ?? '').trim());
}

export function memberOf(p: { id: string; name: string; lv: number; vocation: number; sex: number; items?: unknown[]; equipUse?: number }): RoomMember {
  const rec = p as unknown as PlayerRecord;
  const zl = Array.isArray(p.items) ? zhanliOf(rec) : 1000 + Number(p.lv ?? 0) * 20;
  return { id: p.id, name: p.name, lv: p.lv, vocation: p.vocation, sex: p.sex, zhanli: zl, serverId: '1', equipLv: Array.isArray(p.items) ? equipLvOf(rec) : 0 };
}

/** 伙伴池数据源（由 index.ts 注入世界态；无世界态时为空，不再回退 Lv8 假佣兵）。 */
export interface PartnerPoolOpts {
  /** 副本 id：按 MapConfig.partnerLvRequest 过滤（0/缺省 = 不按副本地图过滤） */
  mapId?: string;
  /** 显式等级/装等/战力门槛（佣兵 1006/1010 用 GuyongbingData 行） */
  minLv?: number;
  minEquipLv?: number;
  minZhanli?: number;
}
type PartnerPoolProvider = (ownerId: string | undefined, opts: PartnerPoolOpts) => PlayerRecord[];
let partnerPoolProvider: PartnerPoolProvider | null = null;

/** 启动时注入：返回「同一账号内其他角色」的真实存档记录；ownerId 为空时返回空池（不再返回全部玩家）。 */
export function setPartnerPoolProvider(fn: PartnerPoolProvider | null): void {
  partnerPoolProvider = fn;
}

/**
 * 伙伴池解析（batch63）：同一账号（accountId 非空且相等）内除自己外的真实角色。
 *
 * 修复两处串池（agy batch62 只读审查 + Muse 复核属实）：
 *  - ownerId 缺失时旧实现 `return all.slice()` 把全服玩家当伙伴池（无账号上下文却暴露全服角色）；
 *  - owner.accountId 为空时旧实现用「空串 === 空串」聚合，与所有空 accountId 的旧档/测试角色互串。
 * 因此：ownerId 缺失 / owner 不存在 / owner.accountId 为空 → 一律 []；只在 accountId 非空且相等时聚合，
 * 空 accountId 角色永不进入池。
 */
export function partnerPoolOf(all: PlayerRecord[], ownerId: string | undefined): PlayerRecord[] {
  if (!ownerId) return [];
  const owner = all.find((p) => String(p.id) === String(ownerId))
    ?? all.find((p) => String(p.accountId ?? '') !== '' && String(p.accountId) === String(ownerId));
  if (!owner || !owner.accountId) return [];
  const acc = String(owner.accountId);
  return all.filter((p) => String(p.accountId ?? '') === acc && p.id !== owner.id);
}

/** 伙伴池：同一账号下除自己外的真实角色（真实等级/装等/战力/装备），按副本等级要求筛选。 */
export function partnerRecords(owner?: PlayerRecord | string, opts: PartnerPoolOpts = {}): PlayerRecord[] {
  if (!partnerPoolProvider) return [];
  const ownerId = owner && typeof owner === 'object' ? String((owner as PlayerRecord).id ?? '') : (owner ? String(owner) : undefined);
  let rows = partnerPoolProvider(ownerId, opts) ?? [];
  const lvReq = opts.minLv !== undefined && Number.isFinite(Number(opts.minLv)) && Number(opts.minLv) > 0
    ? Number(opts.minLv)
    : (opts.mapId ? partnerLevelRequirementOf(opts.mapId) : 0);
  if (lvReq > 0) rows = rows.filter((p) => Number(p.lv ?? 0) >= lvReq);
  const eqReq = Number(opts.minEquipLv ?? 0);
  if (eqReq > 0) rows = rows.filter((p) => equipLvOf(p) >= eqReq);
  const zlReq = Number(opts.minZhanli ?? 0);
  if (zlReq > 0) rows = rows.filter((p) => zhanliOf(p) >= zlReq);
  return rows;
}

/** 当前可入队的角色伙伴（717/327/1072 Partners 的数据源；1012/328 按 gid 入队/离队）。 */
export function partnerCatalog(owner?: PlayerRecord | string, opts: PartnerPoolOpts = {}): RoomRobot[] {
  return partnerRecords(owner, opts).map((p) => ({
    gid: String(p.id),
    name: String(p.name ?? ''),
    lv: Number(p.lv ?? 1),
    vocation: Number(p.vocation ?? 1),
    zhanli: zhanliOf(p),
    followGid: '',
    equipLv: equipLvOf(p),
    record: p,
  }));
}

/** 717 Partners.players：可入队的角色伙伴（完整 ViewPlayer，真实装备/装等/战力）。 */
export function partnerPlayers(owner?: PlayerRecord | string, opts: PartnerPoolOpts = {}) {
  const ownerName = owner && typeof owner === 'object' ? String((owner as PlayerRecord).name ?? '') : '';
  return partnerRecords(owner, opts).map((p) => {
    let v: Record<string, unknown> | null = null;
    try { v = coreViewPlayerOf(p) as unknown as Record<string, unknown>; } catch { v = null; }
    if (!v) v = viewPlayerOf({ gid: String(p.id), name: String(p.name ?? ''), lv: Number(p.lv ?? 1), vocation: Number(p.vocation ?? 1), sex: Number(p.sex ?? 1), zhanli: zhanliOf(p) }, true);
    return { ...v, masterName: ownerName, iszhuzhan: 0 };
  });
}

export function isMember(room: RoomState, playerId: string): boolean {
  return room.members.some((m) => m.id === playerId);
}

export function isFull(room: RoomState): boolean {
  return room.members.length + room.robots.length >= room.playersNum;
}

/**
 * 房间成员的「装备/外观明细」解析器（r322 Stage 2 新增，可选）。
 *
 * 背景：房间条目的「查看」→ `FubenRoomDlg` → `FubenRoomListItem.initData` → `D.showPlayer(e)`
 * （client-hot/UserModelComp.showPlayer）第一句就是
 * `let v = e.currEquipUse == bodyEquip1 ? e.equipList : e.cpEquipList;` 然后 `v[TOUKUI]` 裸取，
 * 再按 `uiplayer/${modelId}_${race}_L|_R` 拼 16 路 Spine。旧载荷把 `equipList/cpEquipList` 发成
 * 空 repeated（proto3 下 0 字节 ⇒ 客户端解成 undefined）且 `currEquipUse = 0`，模型 id 随之落空，
 * 点「查看」必现原生 SIGSEGV（双 MuMu 223/228 100% 复现，libcocos.so，无 JS 前兆）。
 *
 * 解析器由 index.ts 传入（rooms.ts 拿不到 PlayerRecord），拿不到就退回旧行为（空表 + 0），
 * 保证隔离服/离线单测里没有世界态时行为不变。
 */
export type RoomPlayerDetail = {
  attrs?: unknown[];
  equipList?: unknown[];
  cpEquipList?: unknown[];
  skillList?: unknown[];
  currEquipUse?: number;
  /** 完整 ViewPlayer 快照（playerview.viewPlayerOf 同源：真实 playerMsg/装备槽/属性/技能） */
  view?: Record<string, unknown>;
};

/** ViewPlayer：客户端 playerInfo / AroundPlayer / ApplyRoom 都吃这个结构 */
function viewPlayerOf(
  who: { id?: string; gid?: string; name: string; lv: number; vocation: number; sex?: number; zhanli: number; serverId?: string; record?: PlayerRecord; masterName?: string },
  isRobot = false,
  isZhuzhan = 0,
  detail?: RoomPlayerDetail | null,
  masterNameOverride?: string,
) {
  let full = detail?.view ?? null;
  if (!full && who.record) {
    try { full = coreViewPlayerOf(who.record) as unknown as Record<string, unknown>; } catch { full = null; }
  }
  if (full) {
    const baseMsg = (full.playerMsg ?? {}) as Record<string, unknown>;
    const playerMsg = {
      ...baseMsg,
      lv: who.lv,
      race: baseMsg.race ?? 1,
      vocation: who.vocation,
      sex: who.sex ?? baseMsg.sex ?? 1,
      id: who.id ?? who.gid ?? '',
      name: who.name,
      zhanli: who.zhanli,
      serverId: who.serverId ?? baseMsg.serverId ?? '1',
      group: baseMsg.group ?? '',
    };
    return {
      ...full,
      playerMsg,
      attrs: detail?.attrs ?? full.attrs ?? [],
      equipList: detail?.equipList ?? full.equipList ?? [],
      skillList: detail?.skillList ?? full.skillList ?? [],
      cpEquipList: detail?.cpEquipList ?? full.cpEquipList ?? [],
      currEquipUse: detail?.currEquipUse ?? full.currEquipUse ?? 0,
      masterName: isRobot ? (masterNameOverride ?? who.masterName ?? '') : '',
      iszhuzhan: isZhuzhan,
    };
  }
  return {
    playerMsg: {
      lv: who.lv, race: 1, vocation: who.vocation, sex: who.sex ?? 1,
      id: who.id ?? who.gid ?? '', name: who.name, zhanli: who.zhanli,
      serverId: who.serverId ?? '1', group: '',
    },
    attrs: detail?.attrs ?? [],
    equipList: detail?.equipList ?? [],
    skillList: detail?.skillList ?? [],
    cpEquipList: detail?.cpEquipList ?? [],
    currEquipUse: detail?.currEquipUse ?? 0,
    masterName: isRobot ? (masterNameOverride ?? who.masterName ?? '') : '',
    iszhuzhan: isZhuzhan,
  };
}

/** GroupInfo：一个玩家（或一个佣兵）一组 */
export function groupInfoOf(m: RoomMember): Record<string, unknown> {
  return {
    gid: m.id,
    vocations: [String(m.vocation)],
    zhanli: m.zhanli,
    iszhuzhan: Number(m.isZhuzhan ?? 0),
    isrobot: 0,
    followGid: '',
    zhanliMax: m.zhanli,
    index: 0,
    daoshiZhanliMax: 0,
    daoshiLv: 0,
    addZhanli: 0,
    equipLv: Number(m.equipLv ?? 0),
  };
}

export function robotGroupOf(r: RoomRobot): Record<string, unknown> {
  return {
    gid: r.gid,
    vocations: [String(r.vocation)],
    zhanli: r.zhanli,
    iszhuzhan: 0,
    isrobot: 1,
    followGid: r.followGid,
    zhanliMax: r.zhanli,
    index: 0,
    daoshiZhanliMax: 0,
    daoshiLv: 0,
    addZhanli: 0,
    equipLv: Number(r.equipLv ?? 0),
  };
}

/** 房间全量状态（S2C_703 / 302 / 702 / 703 都发它）。
 * viewerId 用于算 myApplyStatus（同一条房间对不同人显示不同按钮）。 */
/**
 * 成员明细解析器（由 index.ts 在启动时注入一次，见 `setRoomDetailResolver`）。
 *
 * 为什么用注入而不是给 `roomPayload` 加第三个参数：`tools/check-negcode-empty.mjs` 用**字面量**
 * 钉住 303/311/703 的成功帧（`ctx.send(303, roomPayload(room), 0, uuid)`），签名一改就把
 * 「拒绝帧不能是空壳」这条静态守门打红。注入式让全部调用点保持原样，同时所有房间载荷（含
 * fubenpush.ts 的团队房间）都自动带上装备/外观明细。
 */
let roomDetailResolver: ((id: string) => RoomPlayerDetail | null) | undefined;

export function setRoomDetailResolver(fn: (id: string) => RoomPlayerDetail | null): void {
  roomDetailResolver = fn;
}

export function roomPayload(room: RoomState, viewerId?: string) {
  const ginfoList = [
    ...room.members.map(groupInfoOf),
    ...room.robots.map(robotGroupOf),
  ];
  const leaderName = String(room.members.find((m) => m.id === room.leaderId)?.name ?? room.members[0]?.name ?? '');
  const playerInfo = [
    ...room.members.map((m) => viewPlayerOf(m, false, Number(m.isZhuzhan ?? 0), roomDetailResolver ? roomDetailResolver(String(m.id ?? '')) : null)),
    ...room.robots.map((r) => viewPlayerOf(r, true, 0, roomDetailResolver ? roomDetailResolver(String(r.gid ?? '')) : null, r.masterName ?? leaderName)),
  ];
  const me = String(viewerId ?? '');
  return {
    roomId: room.roomId,
    roomName: room.roomName,
    zhanli: room.members.reduce((s, m) => s + m.zhanli, 0) + room.robots.reduce((s, r) => s + r.zhanli, 0),
    mapId: room.mapId,
    allocationType: room.allocationType,
    join: room.join,
    playerInfo,
    leaderId: room.leaderId,
    // 当前人数（不是上限）：客户端拼成 `${playersNum}/5`
    playersNum: playerInfo.length,
    ready: [...room.ready],
    // pwd 是密码位数，明文走 realPwd（客户端拿 pwd 判断 0/非 0）
    pwd: room.pwd.length,
    realPwd: room.pwd,
    canReady: room.startedAt ? 0 : 1,
    myApplyStatus: me && room.applies.get(me) === 0 ? 1 : 0,
    ginfoList,
    ceng: Number(room.ceng ?? 0),
    zzIds: room.members.filter((m) => Number(m.isZhuzhan ?? 0) === 1).map((m) => m.id),
    teamMode: room.teamMode,
    reject: [...room.rejects],
    daoshi: [],
    isChallenge: Number(room.isChallenge ?? 0),
    magnificationCount: room.magnificationCount,
    miJingSeason: Number(room.miJingSeason ?? 0),
  };
}

/** 申请列表（713 ApplyRoom）：只回「还没处理」的申请人 */
export function applicantsOf(room: RoomState) {
  const out: Record<string, unknown>[] = [];
  for (const [id, status] of room.applies) {
    if (status !== 0) continue;
    const m = room.members.find((x) => x.id === id);
    if (m) out.push(viewPlayerOf(m));
    else out.push(viewPlayerOf({ id, name: id === 'rb-tf' ? id : `玩家${id.slice(-4)}`, lv: 1, vocation: 1, zhanli: 1000 }));
  }
  return out;
}

export interface ApplyResult {
  code: number;
  /** true = 已经进入 members（自由加入 / 自动同意 / 重复申请） */
  joined: boolean;
  reason: string;
}

/** 704：申请/直接加入。join==0 或 autoAgree 时直接入队，否则进申请列表。 */
export function applyToRoom(
  room: RoomState,
  player: { id: string; name: string; lv: number; vocation: number; sex: number },
  opts: { pwd?: string; iszhuzhan?: number; magnificationCount?: number } = {},
): ApplyResult {
  const pid = player.id;
  if (isMember(room, pid)) {
    const m = room.members.find((x) => x.id === pid)!;
    if (opts.iszhuzhan) m.isZhuzhan = 1;
    return { code: 0, joined: true, reason: 'already-member' };
  }
  if (room.startedAt) return { code: -1, joined: false, reason: 'started' };
  if (room.rejects.includes(pid)) return { code: -1, joined: false, reason: 'rejected' };
  if (room.pwd && String(opts.pwd ?? '') !== room.pwd) return { code: -1, joined: false, reason: 'bad-pwd' };
  if (isFull(room)) return { code: -1, joined: false, reason: 'full' };

  room.magnificationCount = Number(opts.magnificationCount ?? room.magnificationCount);
  const free = room.join === 0 || room.autoAgree === 1;
  if (!free) {
    room.applies.set(pid, 0);
    return { code: 0, joined: false, reason: 'applied' };
  }
  const m = memberOf(player);
  if (opts.iszhuzhan) m.isZhuzhan = 1;
  room.members.push(m);
  room.applies.delete(pid);
  room.invites = room.invites.filter((x) => x !== pid);
  return { code: 0, joined: true, reason: 'joined' };
}

/** 712：处理申请（strValue 为空 = 全部）。agree 会真的把人拉进房间。 */
export function dealApplies(room: RoomState, targetId: string, agree: boolean): number {
  const ids = targetId ? [targetId] : [...room.applies.entries()].filter(([, st]) => st === 0).map(([id]) => id);
  let n = 0;
  for (const id of ids) {
    if (room.applies.get(id) !== 0) continue;
    if (!agree) {
      room.applies.set(id, 2);
      if (!room.rejects.includes(id)) room.rejects.push(id);
      n++;
      continue;
    }
    const m = room.members.find((x) => x.id === id);
    if (m) { room.applies.set(id, 1); n++; continue; }
    if (isFull(room)) continue;
    // 申请人不在 members 里时按最小信息补一个成员（名字等由 703 回填给本人）
    room.members.push({ id, name: `玩家${id.slice(-4)}`, lv: 1, vocation: 1, sex: 1, zhanli: 1020, serverId: '1' });
    room.applies.set(id, 1);
    n++;
  }
  return n;
}

/** 705/305/793/348：准备/取消准备。与 1.0.486 真客户端对齐：0=准备，1=取消；缺省时按取反处理。 */
export function setReadyOf(room: RoomState, playerId: string, type?: number): boolean {
  const idx = room.ready.indexOf(playerId);
  const want = type === undefined ? idx < 0 : Number(type) === 0;
  if (want && idx < 0) room.ready.push(playerId);
  if (!want && idx >= 0) room.ready.splice(idx, 1);
  return want;
}

/** 房内当前在线人类成员是否全部已准备（佣兵 isrobot=1 不参与准备）。 */
export function isAllReady(room: RoomState, onlineIds?: Set<string>): boolean {
  const active = onlineIds
    ? room.members.filter((m) => onlineIds.has(m.id))
    : room.members;
  if (!active.length) return false;
  return active.every((m) => room.ready.includes(m.id));
}

/**
 * 断线处理：
 * - 大厅/准备窗（!launchedAt）：移除离线成员；空房返回 empty=true；房主掉线则移交给下一位成员。
 * - 已进本（launchedAt>0）：若全员均已离线返回 empty=true（回收房间）；否则保留离线者占位以便 C2S_38 重连，
 *   并在房主离线时将房主权移交给首位在线队友，防止在线队友卡死。
 */
export function disconnectFromRoom(
  room: RoomState,
  playerId: string,
  onlineIds?: Set<string>,
): { empty: boolean; removed: boolean; leaderChanged: boolean; launched: boolean } {
  const pid = String(playerId ?? '');
  const launched = Number(room.launchedAt ?? 0) > 0;
  if (!pid) return { empty: room.members.length === 0, removed: false, leaderChanged: false, launched };
  const oldLeader = room.leaderId;
  if (!launched) {
    const before = room.members.length;
    room.members = room.members.filter((m) => m.id !== pid);
    room.ready = room.ready.filter((x) => x !== pid);
    room.applies.delete(pid);
    room.invites = room.invites.filter((x) => x !== pid);
    if (room.members.length === 0) {
      return { empty: true, removed: before > 0, leaderChanged: false, launched: false };
    }
    if (room.leaderId === pid) room.leaderId = room.members[0].id;
    return {
      empty: false,
      removed: room.members.length < before,
      leaderChanged: room.leaderId !== oldLeader,
      launched: false,
    };
  }
  room.ready = room.ready.filter((x) => x !== pid);
  const onlineMembers = onlineIds
    ? room.members.filter((m) => m.id !== pid && onlineIds.has(m.id))
    : room.members.filter((m) => m.id !== pid);
  if (onlineMembers.length === 0) {
    return { empty: true, removed: false, leaderChanged: false, launched: true };
  }
  if (room.leaderId === pid) room.leaderId = onlineMembers[0].id;
  return {
    empty: false,
    removed: false,
    leaderChanged: room.leaderId !== oldLeader,
    launched: true,
  };
}

/** 706/707：离队；房主离队 = 解散（dissolved=true）。 */
export function leaveRoom(room: RoomState, playerId: string): { dissolved: boolean } {
  const pid = String(playerId ?? '');
  if (!pid || room.leaderId === pid) return { dissolved: true };
  room.members = room.members.filter((m) => m.id !== pid);
  room.ready = room.ready.filter((x) => x !== pid);
  room.applies.delete(pid);
  return { dissolved: room.members.length === 0 };
}

/** 707：房主踢人（踢申请者 = 从申请列表移除）。 */
export function kickFromRoom(room: RoomState, playerId: string): boolean {
  const pid = String(playerId ?? '');
  if (!pid) return false;
  const before = room.members.length + room.applies.size;
  room.members = room.members.filter((m) => m.id !== pid);
  room.ready = room.ready.filter((x) => x !== pid);
  room.applies.delete(pid);
  room.invites = room.invites.filter((x) => x !== pid);
  if (!room.rejects.includes(pid)) room.rejects.push(pid);
  return room.members.length + room.applies.size < before;
}

export function addRobotToRoom(room: RoomState, gid: string, owner?: PlayerRecord | string): boolean {
  if (room.robots.some((r) => r.gid === gid)) return false;
  const ownerRef = owner ?? room.leaderId;
  const cat = partnerCatalog(ownerRef, { mapId: room.mapId }).find((r) => r.gid === gid);
  if (!cat || isFull(room)) return false;
  const ownerName = owner && typeof owner === 'object' ? String((owner as PlayerRecord).name ?? '') : String(room.members.find((m) => m.id === room.leaderId)?.name ?? '');
  room.robots.push({ ...cat, masterName: ownerName });
  return true;
}

export function removeRobotFromRoom(room: RoomState, gid: string): boolean {
  const before = room.robots.length;
  room.robots = room.robots.filter((r) => r.gid !== gid);
  return room.robots.length < before;
}

export function setFollow(room: RoomState, gid: string, followGid: string): boolean {
  const r = room.robots.find((x) => x.gid === gid);
  if (!r) return false;
  r.followGid = String(followGid ?? '');
  return true;
}

/** 720：某个组的成员（佣兵组只回佣兵自己） */
export function groupPlayers(room: RoomState, gid: string) {
  const m = room.members.find((x) => x.id === gid);
  if (m) return [viewPlayerOf(m, false, Number(m.isZhuzhan ?? 0), roomDetailResolver ? roomDetailResolver(String(m.id ?? '')) : null)];
  const r = room.robots.find((x) => x.gid === gid);
  if (r) return [viewPlayerOf(r, true, 0, roomDetailResolver ? roomDetailResolver(String(r.gid ?? '')) : null, r.masterName)];
  return [];
}
