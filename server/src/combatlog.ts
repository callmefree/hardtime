/**
 * 967 CombatLogList：竞技场 / 3v3 战报的逐帧战斗载荷（本服化实现，第 229 轮按 P7 R4 落地）。
 *
 * 为什么必须有它：
 *  - client-hot/ArenaBattleView.ts 的 playBattle 读 ArenaPkManager.CombatList，为空就 closeDlg 立刻关界面；
 *    ArenaThreeBattleView（3v3）/ GuildBattleView / HexBattleView / KaoRouBattleView 同构。
 *  - 只有 968（结算结果）没有 967 时，客户端根本不放战斗，onFinish 永不触发。第 228 轮前 965 就是靠
 *    「967 缺失 -> 直接补推 968」绕行，界面直接跳结算。
 *
 * 客户端播放器契约（逐条读 client-hot/ArenaBattleView.ts + ArenaThreeBattleView.ts 得到）：
 *  - 每个 CombatLogPlayer 是一条独立时间线；playBattle 用各 list 首帧 timestamp 的最小值当 firstStamp，
 *    playStep 里 n = Number(timestamp) - firstStamp，只有 logTimer >= n 才消费该帧。timestamp 是**客户端日志
 *    时间单位**的数值字符串（playRatio=10 ⇒ 1 单位 ≈ 0.1 秒），不是毫秒；传毫秒会让整场慢 1000 倍。
 *  - stepMsgPlay 按 type 分派：6 = PLAYER -> addUsers/add3V3Users（把角色注册进 mThingMap 并触发
 *    THING_ROBOT_ADD，播放器在 _onAddPlayer 里才把 id 填进 cPlayer）；7 = STATE -> 目标 id 取 state.strValue，
 *    随后 onStepCb 用 hp/mp/currX/currY/lianji 更新血蓝与位置；state.intValue == 1 时把血量强制归零。
 *  - **顺序硬约束**：不发 type=6 的 PLAYER 帧，cPlayer 永远是空的，STATE 帧全部被 `if(null!=i)` 丢掉，
 *    界面上不会掉一滴血。所以第一条帧必须是 PLAYER。
 *  - checkFinish 判「所有 list 都空」，onStepFinish 把血量最低者判死，onFinish 才发 C2S_638/634 收尾。
 *    所以最后必须有人的 hp 归零，否则战斗不会自己结束。
 *
 * 诚实边界（P7 / R5）：
 *  - 本文件不存真实战斗录制。仓库里 arena / 3v3 的胜负是 acSettle 按双方战力总和算出来的（arenacross.ts），
 *    没有逐帧事件流可回放，因此**逐帧血线是按 R5 自设计值合成的**：
 *    血量基数用 server/src/progress.ts:16 statsOf(lv) 的 maxHp（仓库内推导），
 *    总 tick 数、tick 间隔、胜方收尾血量比例是本地设计值，统一标注「本地设计值·非官方还原」。
 *  - 帧里不含 MOVE/SKILL/BUFF/TRAP 这些需要真实战斗内核的事件（伤害数字、技能特效不会出现），
 *    只保证「双方角色出场 -> 血条按时间下降 -> 败方归零 -> 播放器自然收尾」。要做真战斗录制需先有战斗内核（1113/1908）。
 */
import type { PlayerRecord } from './store.ts';
import { statsOf } from './progress.ts';
import { playerMsgOf, viewPlayerOf } from './playerview.ts';

/** 客户端 LOG_TYPE 枚举（ArenaPkManager.ts）。 */
export const CL_TYPE = { MOVE: 1, SKILL: 2, BUFF: 3, TRAP: 4, REMOVEOBJ: 5, PLAYER: 6, STATE: 7, FOLLOWER: 8 };

/**
 * 相邻两帧的播放间隔，单位是**客户端日志时间单位**（不是毫秒）。
 * client-hot/ArenaPkManager.ts:10993 `playRatio=10`，ArenaBattleView.update(dt) 里 `logTimer += dt*playRatio`，
 * playStep 用 `Number(timestamp) - firstStamp` 与 logTimer 比较 ⇒ 1 个单位 ≈ 1/10 秒真实播放时间。
 * 取 8 ⇒ 每帧约 0.8 秒真实时长，12 帧整场约 10 秒（本地设计值·非官方还原）。
 */
export const CL_TICK_UNIT = 8;
/** 一场战报的总 tick 数（本地设计值·非官方还原）。 */
export const CL_MAX_TICKS = 12;
/** 胜方收尾时的血量百分比（本地设计值·非官方还原）。 */
export const CL_WIN_HP_RATE = 45;
/** 出场站位：group1 在左、group2 在右（地图逻辑坐标，本地设计值·非官方还原）。 */
export const CL_SPAWN = { x1: 4, x2: 14, y: 6, dx: 2 };

/** 客户端 PlayerData 认识的属性 id（client-hot/NetAttConst.ts）。 */
const AT = { x: 5001, y: 5002, dir: 5003, maxHp: 18, maxMp: 23, currHp: 24, currMp: 25, name: 5013, lv: 20000, group: 20011 };

export interface ClFighter { id: string; name: string; lv: number; vocation: number; group: number; }

export interface ClLogLike {
  id?: string;
  res?: number;
  playerInfo?: unknown;
  playerInfotarget?: unknown;
}

export interface ClPlayerEntry { playerId: string; list: Array<Record<string, unknown>> }
export interface ClCombatLogList { list: ClPlayerEntry[] }

function intOf(v: unknown, d: number): number {
  const n = Number(v);
  return Number.isFinite(n) ? Math.trunc(n) : d;
}

function strOf(v: unknown, d: string): string {
  return typeof v === 'string' && v.length > 0 ? v : d;
}

/** 把 AcDuelLog 的 playerInfo / playerInfotarget（各 3 人 AcMember）归一成出场名单。 */
export function clFightersOf(log: ClLogLike): ClFighter[] {
  const out: ClFighter[] = [];
  const take = (rows: unknown, group: number) => {
    if (!Array.isArray(rows)) return;
    for (const r of rows) {
      if (!r || typeof r !== 'object') continue;
      const o = r as Record<string, unknown>;
      const id = strOf(o.id, '');
      if (!id) continue;
      out.push({ id, name: strOf(o.name, id), lv: Math.max(1, intOf(o.lv, 1)), vocation: intOf(o.vocation, 1), group });
    }
  };
  take(log.playerInfo, 1);
  take(log.playerInfotarget, 2);
  return out;
}

/**
 * 跨队 id 去重（第 229 轮 P1 修正）：acTeamOf 给双方补同一批佣兵 / ac-filler-N 时会产生跨队重名。
 * 客户端 3v3 顶部血条用 965 body 的 crossArenaRankPlayer[].arenaPlayerInfo[].id 去 threeGroup 查分组
 * （ArenaPkManager.onGetGroupIdAndIdx 精确匹配），而 967 又按 playerId 建 cPlayer ⇒ 两边必须同一套 id，
 * 否则 `_onAddPlayer` 查不到分组、顶部血条/buff 图标缺人。
 * 规则与 clCombatLogListOf 完全一致：第一次出现保留原 id，之后 #1/#2；直接改成员对象的 id 字段。
 */
export function clDedupeTeamIds(self: Array<Record<string, unknown>>, target: Array<Record<string, unknown>>): void {
  const seen = new Map<string, number>();
  for (const team of [self, target]) {
    for (const m of team) {
      const id = String(m?.id ?? '');
      if (!id) continue;
      const n = (seen.get(id) ?? 0) + 1;
      seen.set(id, n);
      if (n > 1) m.id = id + '#' + (n - 1);
    }
  }
}

/** 单侧收尾血量：败方 0，胜方 maxHp * CL_WIN_HP_RATE%。 */
function clEndHp(f: ClFighter, winner: number): number {
  const maxHp = statsOf(f.lv).maxHp;
  return f.group === winner ? Math.max(1, Math.round((maxHp * CL_WIN_HP_RATE) / 100)) : 0;
}

/** 出场站位：同组第 i 人向右偏移，避免三个人完全重叠。 */
function clSpawnOf(f: ClFighter, slot: number): { x: number; y: number } {
  const x = f.group === 1 ? CL_SPAWN.x1 + slot * CL_SPAWN.dx : CL_SPAWN.x2 - slot * CL_SPAWN.dx;
  return { x, y: CL_SPAWN.y };
}

/**
 * 一个出场角色的 ViewPlayer 形状（CombatLog.player = AroundPlayer { repeated ViewPlayer players }）。
 * 真人（resolve 命中存档）直接用 viewPlayerOf 的快照，外观/装备/战力都是真的；
 * 佣兵替补没有存档，用 statsOf(lv) 合成本地设计值快照。
 * 位置/血量/分组/死亡标记这些播放器真正读的键，一律追加在 attrs 末尾覆盖前面同键值
 * （客户端 parseEyeUserData 是按数组顺序 setAttValue，后写生效）。
 */
export function clViewOf(
  f: ClFighter,
  o: { hp: number; mp: number; x: number; y: number; dead: boolean; dir: number },
  rec?: PlayerRecord,
): Record<string, unknown> {
  const s = statsOf(f.lv);
  const maxHp = s.maxHp;
  const maxMp = s.maxMp;
  const msg: Record<string, unknown> = rec ? { ...playerMsgOf(rec) } : {
    lv: f.lv, race: 1, vocation: f.vocation, sex: 1, id: f.id, name: f.name, x: o.x, y: o.y,
    px: 0, py: 0, speed: 0, currHp: o.hp, maxHp, currMp: o.mp, maxMp, death: 0, group: '',
    zhanli: 0, gonghuiName: '', gonghuiId: '', serverId: '1', mountId: '', mountLevel: 0, equiplv: 0,
  };
  msg.id = f.id;
  msg.name = f.name;
  msg.lv = f.lv;
  msg.vocation = f.vocation;
  msg.x = o.x;
  msg.y = o.y;
  msg.currHp = o.hp;
  msg.maxHp = maxHp;
  msg.currMp = o.mp;
  msg.maxMp = maxMp;
  msg.death = o.dead ? 1 : 0;
  msg.group = String(f.group);
  const attrs: Array<{ key: number; value: string }> = [];
  if (rec) {
    const vp = viewPlayerOf(rec);
    for (const a of vp.attrs) attrs.push({ key: Number(a.key), value: String(a.value) });
  } else {
    attrs.push(
      { key: AT.lv, value: String(f.lv) },
      { key: AT.name, value: f.name },
      { key: AT.maxHp, value: String(maxHp) },
      { key: AT.maxMp, value: String(maxMp) },
    );
  }
  attrs.push(
    { key: AT.maxHp, value: String(maxHp) },
    { key: AT.maxMp, value: String(maxMp) },
    { key: AT.currHp, value: String(o.hp) },
    { key: AT.currMp, value: String(o.mp) },
    { key: AT.x, value: String(o.x) },
    { key: AT.y, value: String(o.y) },
    { key: AT.group, value: String(f.group) },
    { key: AT.name, value: f.name },
    { key: AT.lv, value: String(f.lv) },
    { key: 5049, value: f.group === 1 ? 'p1' : 'p2' },
  );
  return {
    playerMsg: msg,
    attrs,
    equipList: rec ? viewPlayerOf(rec).equipList : [],
    cpEquipList: [],
    skillList: [],
    currEquipUse: 2,
    isClone: 0,
    isCanChoose: 0,
    zhwResId: '',
    zhwYhlIsBig: '',
    iszhuzhan: 0,
    reliveTime: 0,
    buffIds: [],
  };
}

/** 一帧 STATE：血蓝 + 逻辑坐标 + state{intValue:1 表示这一帧死亡, strValue:目标 id}。 */
export function clStateTick(
  f: ClFighter,
  ts: number,
  o: { hp: number; mp: number; x: number; y: number; dead: boolean },
): Record<string, unknown> {
  return {
    timestamp: String(ts),
    type: CL_TYPE.STATE,
    // hp/mp 在 proto 里是 int64：Ctx.push 走 encodePush→verify，字符串会被拒（integer|Long expected）
    hp: Math.max(0, Math.trunc(o.hp)),
    mp: Math.max(0, Math.trunc(o.mp)),
    lianji: 0,
    currX: Math.trunc(o.x),
    currY: Math.trunc(o.y),
    soulFragment: 0,
    druidShape: 0,
    soulFragmentSS: 0,
    state: { intValue: o.dead ? 1 : 0, strValue: f.id },
  };
}

/**
 * 生成整份 CombatLogList。
 * opts.resolve 用于把出场 id 映射回真实存档（命中就用真快照，未命中当佣兵替补处理）；
 * opts.winner 强制指定胜方分组（1/2），缺省按 log.res：1 = 我方(group1)胜、其它 = group2 胜。
 */
export function clCombatLogListOf(
  log: ClLogLike,
  opts: { resolve?: (id: string) => PlayerRecord | undefined; winner?: number; now?: number } = {},
): ClCombatLogList {
  // 出场名单里的 id 在两侧可能重复（acTeamOf 给双方补同一批佣兵替补时就会重名）。
  // 客户端 cPlayer 是按 playerId 建的 Map，重名会让血条互相覆盖 ⇒ 重名去重：
  // **第一次出现保留原 id**（真人 / 965 body 里 threeGroup 的原始 id 能对上），之后依次 #1/#2。
  // 正常路径上 acSettle 已调 clDedupeTeamIds 把 log.playerInfo/playerInfotarget 改好，
  // 这里的去重只是防御（历史 log、外部构造的 log）。
  const raw = clFightersOf(log);
  const seenId = new Map<string, number>();
  const fighters: ClFighter[] = raw.map((f) => {
    const n = (seenId.get(f.id) ?? 0) + 1;
    seenId.set(f.id, n);
    return n === 1 ? f : { ...f, id: f.id + '#' + (n - 1) };
  });
  const winner = opts.winner === 1 || opts.winner === 2 ? opts.winner : (intOf(log.res, 1) === 1 ? 1 : 2);
  if (fighters.length === 0) return { list: [] };
  const slotOf = new Map<number, number>();
  const spawn = new Map<string, { x: number; y: number }>();
  for (const f of fighters) {
    const k = f.group;
    const slot = slotOf.get(k) ?? 0;
    slotOf.set(k, slot + 1);
    spawn.set(f.id, clSpawnOf(f, slot));
  }
  const posOf = (f: ClFighter) => spawn.get(f.id) ?? { x: CL_SPAWN.x1, y: CL_SPAWN.y };
  // 第一帧：PLAYER，把全部出场角色注册进播放器（不注册就没人掉血，见文件头）
  // 时间轴从 opts.now（默认 0）开始，客户端只用相对差（playStep 减 firstStamp）
  const base = intOf(opts.now, 0);
  const views = fighters.map((f) => {
    const p = posOf(f);
    return clViewOf(f, { hp: statsOf(f.lv).maxHp, mp: statsOf(f.lv).maxMp, x: p.x, y: p.y, dead: false, dir: f.group === 1 ? 1 : 2 }, opts.resolve ? opts.resolve(f.id) : undefined);
  });
  const playerTick: Record<string, unknown> = { timestamp: String(base), type: CL_TYPE.PLAYER, player: { players: views } };
  const entries: ClPlayerEntry[] = fighters.map((f, idx) => ({
    playerId: f.id,
    list: idx === 0 ? [playerTick] : [],
  }));
  // 逐 tick 血线：起点满血，终点按胜负（败方 0、胜方 CL_WIN_HP_RATE%）
  for (let t = 1; t <= CL_MAX_TICKS; t++) {
    const ts = base + t * CL_TICK_UNIT;
    const rate = t / CL_MAX_TICKS;
    for (let i = 0; i < fighters.length; i++) {
      const f = fighters[i];
      const s = statsOf(f.lv);
      const endHp = clEndHp(f, winner);
      const hp = t === CL_MAX_TICKS ? endHp : Math.max(endHp, Math.round(s.maxHp - (s.maxHp - endHp) * rate));
      const dead = t === CL_MAX_TICKS && endHp <= 0;
      const p = posOf(f);
      entries[i].list.push(clStateTick(f, ts, { hp, mp: dead ? 0 : s.maxMp, x: p.x, y: p.y, dead }));
    }
  }
  return { list: entries };
}
