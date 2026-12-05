// 迁移自 tools/check-combatlog.mjs（原探针保留，Batch 7A / P4 第一片）
import { readServerSource, sourceBySuffix, sourceDefining, findHandlerBody } from '../../tools/lib/server-src.mjs';
import { reportUnit } from './_harness.mjs';

const checks = [];
const ck = (n, c) => checks.push([n, !!c]);

const SRC = readServerSource();

const m = await import('../../server/src/modules/shared/combat/combatlog.ts');
// r357 Batch 15A：胜方收尾血量跟 statsOf 曲线走，不再手抄旧本地公式。
const PG = await import('../../server/src/core/progress.ts');
const protobuf = (await import('protobufjs')).default;
const root = protobuf.loadSync(new URL('../../proto/hot/gamepb.proto', import.meta.url).pathname);

const mkLog = (res) => ({
  id: 'aclog-unit',
  res,
  playerInfo: [
    { id: 'p1', name: '甲', lv: 30, vocation: 1 },
    { id: 'p2', name: '乙', lv: 20, vocation: 2 },
    { id: 'ac-filler-2', name: '佣兵替补', lv: 8, vocation: 1 },
  ],
  playerInfotarget: [
    { id: 't1', name: '丙', lv: 40, vocation: 3 },
    { id: 't2', name: '丁', lv: 10, vocation: 1 },
    { id: 't3', name: '戊', lv: 15, vocation: 2 },
  ],
});

const fs = m.clFightersOf(mkLog(1));
ck('出场名单 6 人', fs.length === 6);
ck('前半 group=1 后半 group=2', fs.slice(0, 3).every((f) => f.group === 1) && fs.slice(3).every((f) => f.group === 2));
ck('id/name/lv 归一', fs[0].id === 'p1' && fs[0].name === '甲' && fs[0].lv === 30);
ck('空 log 名单为空不抛', m.clFightersOf({}).length === 0);
ck('非法行被跳过', m.clFightersOf({ playerInfo: [null, {}, { id: 'x' }] }).length === 1);

const empty = m.clCombatLogListOf({});
ck('空 log -> list 空数组', Array.isArray(empty.list) && empty.list.length === 0);

// 两侧重名（acTeamOf 会给双方补同一批佣兵替补，实测 965 出现过 rb-tf-1/rb-tf-2 各两次）：
// 客户端 cPlayer 按 playerId 建 Map，重名会让血条互相覆盖 ⇒ 必须去重。
const dupLog = {
  id: 'aclog-dup', res: 1,
  playerInfo: [{ id: 'dup', name: '同名甲', lv: 10, vocation: 1 }, { id: 'only1', name: '甲二', lv: 10, vocation: 1 }, { id: 'only2', name: '甲三', lv: 10, vocation: 1 }],
  playerInfotarget: [{ id: 'dup', name: '同名乙', lv: 10, vocation: 1 }, { id: 'only3', name: '乙二', lv: 10, vocation: 1 }, { id: 'only4', name: '乙三', lv: 10, vocation: 1 }],
};
const dup = m.clCombatLogListOf(dupLog);
ck('两侧重名 id 去重后唯一', new Set(dup.list.map((e) => e.playerId)).size === dup.list.length && dup.list.length === 6);
ck('去重：首次出现保留原 id，之后 #1', dup.list.filter((e) => String(e.playerId).startsWith('dup')).map((e) => e.playerId).join(',') === 'dup,dup#1');
ck('去重后 STATE.strValue 命中某条时间线', dup.list.flatMap((e) => e.list).filter((f) => f.type === 7).every((f) => dup.list.some((e) => e.playerId === f.state.strValue)));

// 跨队去重助手（第 229 轮 P1-2）：965 body 的 crossArenaRankPlayer 与 967 必须共用同一套 id，
// 否则客户端 onGetGroupIdAndIdx 在 threeGroup 里查不到带 # 后缀的单位，3v3 顶部血条缺人。
const teamA = [{ id: 'x' }, { id: 'ac-filler-1' }, { id: 'ac-filler-2' }];
const teamB = [{ id: 'y' }, { id: 'ac-filler-1' }, { id: 'ac-filler-2' }];
m.clDedupeTeamIds(teamA, teamB);
ck('clDedupeTeamIds 首次出现保留原 id、跨队重名加 #1', teamA.map((t) => t.id).join(',') === 'x,ac-filler-1,ac-filler-2' && teamB.map((t) => t.id).join(',') === 'y,ac-filler-1#1,ac-filler-2#1');
const dup2 = m.clCombatLogListOf({ id: 'd2', res: 1, playerInfo: teamA, playerInfotarget: teamB });
ck('去重后 965 队伍 id 与 967 时间线 id 完全一致', dup2.list.map((e) => e.playerId).join(',') === [...teamA, ...teamB].map((t) => t.id).join(','));

const l1 = m.clCombatLogListOf(mkLog(1), { now: 1000000 });
ck('每条时间线对应一名出场角色', l1.list.length === 6 && l1.list.map((e) => e.playerId).join(',') === fs.map((f) => f.id).join(','));
const first = l1.list[0].list[0];
ck('首帧是 PLAYER(type=6)', first && first.type === 6);
ck('PLAYER 帧覆盖全部出场角色', first && first.player && first.player.players.length === 6);
ck('PLAYER 帧带 group 字符串', first && first.player.players.every((v) => v.playerMsg.group === '1' || v.playerMsg.group === '2'));
ck('PLAYER 帧 attrs 含 x/y/血蓝键', (() => {
  const keys = new Set(first.player.players[0].attrs.map((a) => Number(a.key)));
  return keys.has(5001) && keys.has(5002) && keys.has(18) && keys.has(24) && keys.has(23) && keys.has(25);
})());

const all = l1.list.flatMap((e) => e.list).filter((f) => f !== first);
// 第 256 轮战斗内核 v0：帧集从「PLAYER + STATE」扩到「PLAYER + MOVE + SKILL + STATE」。
// 断言不能只放宽成「不是 PLAYER 的都行」，每种帧的契约必须逐条卡住。
ck('后续帧只有 MOVE(1)/SKILL(2)/STATE(7)', all.length > 0 && all.every((f) => f.type === 1 || f.type === 2 || f.type === 7));
const stFrames = all.filter((f) => f.type === 7);
const mvFrames = all.filter((f) => f.type === 1);
const skFrames = all.filter((f) => f.type === 2);
ck('三种帧都产出（MOVE/SKILL/STATE）', stFrames.length > 0 && mvFrames.length > 0 && skFrames.length > 0);
ck('STATE 的 state.strValue 必须是出场 id', stFrames.every((f) => fs.some((x) => x.id === f.state.strValue)));
// SKILL 契约：useSkillResp(t.skill,true) 的前置条件
ck('SKILL.actors 的 id 都在出场名单里', skFrames.every((f) => (f.skill.actors || []).every((a) => fs.some((x) => x.id === a.id))));
ck('SKILL.id 是自己的 id 且在名单里', skFrames.every((f) => fs.some((x) => x.id === f.skill.id)));
ck('SKILL.source=0（否则走 handleBuffSource/TrapSource）', skFrames.every((f) => f.skill.source === 0 || f.skill.source === undefined));
ck('SKILL.startSing=-1（Normal 即时释放）', skFrames.every((f) => f.skill.startSing === -1));
ck('SKILL.actors.attackResult=1（非 MISS 才走伤害）', skFrames.every((f) => f.skill.actors.every((a) => a.attackResult === 1)));
ck('SKILL.actors.status=1 / curHp 是绝对数字 / hurt>=0', skFrames.every((f) => f.skill.actors.every((a) => a.status === 1 && typeof a.curHp === 'number' && typeof a.hurt === 'number' && a.curHp >= 0 && a.hurt >= 0)));
ck('SKILL.skillId 是 SkillData 的 realId（查不到客户端静默 return）', skFrames.every((f) => /^\d+$/.test(String(f.skill.skillId)) && String(f.skill.skillId).length >= 8));
// 每名 fighter 每个 tick 出手一次
ck('每人 SKILL 帧数 = CL_MAX_TICKS', fs.every((f) => { const t = l1.list.find((e) => e.playerId === f.id).list.filter((x) => x.type === 2); return t.length === m.CL_MAX_TICKS && t.every((x) => x.skill.id === f.id); }));
// MOVE 契约：Thing.addWalkPath 只读 points[1]，长度不足直接抛异常
ck('MOVE.points 长度 >= 2（客户端只读 points[1]）', mvFrames.every((f) => Array.isArray(f.move.points) && f.move.points.length >= 2));
ck('MOVE.points 两端都带 px/py 像素坐标', mvFrames.every((f) => f.move.points.every((p) => typeof p.px === 'number' && typeof p.py === 'number' && typeof p.x === 'number' && typeof p.y === 'number')));
ck('MOVE.id 是自己的 id', mvFrames.every((f) => fs.some((x) => x.id === f.move.id)));
ck('每人恰好一帧 MOVE，且早于自己第一帧 SKILL', fs.every((f) => { const t = l1.list.find((e) => e.playerId === f.id).list; const mv = t.filter((x) => x.type === 1); const sk = t.filter((x) => x.type === 2); return mv.length === 1 && sk.length > 0 && Number(mv[0].timestamp) < Number(sk[0].timestamp); }));
ck('MOVE 的起点是出场位、终点是交手位', mvFrames.every((f) => f.move.points[0].x !== f.move.points[1].x || f.move.points[0].y !== f.move.points[1].y));
// SKILL 与 STATE 必须同源自洽：一帧 SKILL 写的 curHp，必须等于该目标自己那条时间线中
// 「同一 tick 的 STATE」的 hp（否则客户端血条在两个值之间来回跳）
ck('SKILL.actors.curHp 与目标同 tick 的 STATE.hp 一致', (() => {
  const stateAt = (id, ts) => { const e = l1.list.find((x) => x.playerId === id); if (!e) return null; const f = e.list.find((x) => x.type === 7 && Number(x.timestamp) === ts); return f ? Number(f.hp) : null; };
  return skFrames.every((f) => f.skill.actors.every((a) => { const hp = stateAt(a.id, Number(f.timestamp) + m.CL_SKILL_LEAD); return hp === null || hp === Number(a.curHp); }));
})());
// 每个 tick 的 hurt 总和 = 该 tick 目标的血量下降量（伤害数字不是凭空的）
ck('每 tick 的 hurt 总和 = 目标血量下降量', (() => {
  // STATE 列表第 0 项就是 tick 1（tick 0 满血只在 PLAYER 帧里），所以 i-1 ↔ tick i+1
  const delta = new Map();
  for (const e of l1.list) {
    const t = e.list.filter((x) => x.type === 7).map((x) => Number(x.hp));
    for (let i = 1; i < t.length; i++) delta.set(e.playerId + '@' + (i + 1), t[i - 1] - t[i]);
  }
  const sum = new Map();
  const t0 = Number(l1.list[0].list[0].timestamp); // PLAYER 帧时间戳 = 时间轴基点
  for (const f of skFrames) {
    const tick = Math.round((Number(f.timestamp) + m.CL_SKILL_LEAD - t0) / m.CL_TICK_UNIT);
    for (const a of f.skill.actors) {
      const k = a.id + '@' + tick;
      sum.set(k, (sum.get(k) || 0) + Number(a.hurt));
    }
  }
  let ok = true;
  let seen = 0;
  for (const [k, v] of sum) {
    const d = delta.get(k);
    if (d === undefined) continue; // tick 1 的基线满血只在 PLAYER 帧里，跳过
    seen += 1;
    if (Number(v) !== Number(d)) ok = false;
  }
  return ok && seen > 0;
})());
ck('每条时间线内 timestamp 严格递增', l1.list.every((e) => e.list.every((f, i) => i === 0 || Number(f.timestamp) > Number(e.list[i - 1].timestamp))));
ck('各时间线首帧时间一致（除 PLAYER 所在那条更早）', l1.list.every((e) => Number(e.list[0].timestamp) >= Number(l1.list[0].list[0].timestamp)));
// proto 里 hp/mp 是 int64，encodePush 会 verify ⇒ 必须是数字（传字符串会 verify 失败、整帧静默丢弃）
ck('hp/mp 是数字', all.every((f) => typeof f.hp === 'number' && typeof f.mp === 'number' && f.hp >= 0 && f.mp >= 0));

const timeline = (id) => l1.list.find((e) => e.playerId === id).list;
ck('组内血量单调不增', fs.every((f) => { const t = timeline(f.id).filter((x) => x.type === 7); return t.every((x, i) => i === 0 || Number(x.hp) <= Number(t[i - 1].hp)); }));
ck('同一 tick 的血量只由自己那条时间线推进（不共享帧）', fs.every((f) => timeline(f.id).filter((x) => x.type === 7).every((x) => x.state.strValue === f.id)));
const lastOf = (id) => { const t = timeline(id); return t[t.length - 1]; };
ck('res=1 时 group1 收尾有血、group2 收尾归零', Number(lastOf('p1').hp) > 0 && Number(lastOf('t1').hp) === 0);
ck('败方末帧 state.intValue=1', lastOf('t1').state.intValue === 1 && lastOf('p1').state.intValue === 0);
ck('胜方收尾血量 = maxHp*45%', Number(lastOf('p1').hp) === Math.round((PG.statsOf(30).maxHp * m.CL_WIN_HP_RATE) / 100));
const l2 = m.clCombatLogListOf(mkLog(2), { now: 1000000 });
const last2 = (id) => { const e = l2.list.find((x) => x.playerId === id); return e.list[e.list.length - 1]; };
ck('res=2 时 group2 胜', Number(last2('t1').hp) > 0 && Number(last2('p1').hp) === 0);
const l3 = m.clCombatLogListOf(mkLog(2), { now: 1000000, winner: 1 });
const last3 = (id) => { const e = l3.list.find((x) => x.playerId === id); return e.list[e.list.length - 1]; };
ck('winner 覆盖 res', Number(last3('p1').hp) > 0 && Number(last3('t1').hp) === 0);

ck('tick 数不超过 CL_MAX_TICKS', l1.list.every((e) => e.list.filter((f) => f.type === 7).length === m.CL_MAX_TICKS));
ck('tick 间隔 = CL_TICK_UNIT（客户端日志时间单位，不是毫秒）', (() => { const t = timeline('p1').filter((f) => f.type === 7); return Number(t[1].timestamp) - Number(t[0].timestamp) === m.CL_TICK_UNIT; })());
ck('整场时长 ≈ CL_MAX_TICKS*CL_TICK_UNIT/playRatio ≈ 10 秒', (() => { const t = timeline('p1').filter((f) => f.type === 7); const span = Number(t[t.length - 1].timestamp) - Number(t[0].timestamp); return span / 10 >= 5 && span / 10 <= 20; })());

// proto 形状：整份载荷必须能被 hot 表的 CombatLogList 原样编码/解码回来
const T = root.lookupType('CombatLogList');
const buf = T.encode(T.fromObject(l1)).finish();
const back = T.toObject(T.decode(buf), { longs: Number, defaults: false });
ck('CombatLogList 可编码且回读 6 条时间线', buf.length > 0 && back.list.length === 6);
ck('回读后首帧仍是 PLAYER 且 6 人', back.list[0].list[0].type === 6 && back.list[0].list[0].player.players.length === 6);
ck('回读后末帧 hp=0 且 intValue=1', (() => { const t = back.list[3].list; const z = t[t.length - 1]; return Number(z.hp) === 0 && z.state.intValue === 1; })());

// 源码守卫（Batch 7C / r340：硬路径 + 定长窗口 → 按 rel 定位 + 括号配平取体）
// 旧版三个脆点：硬路径 `../../server/src/modules/arena/arenacross.ts`；锚点 `965: (d, ctx, uuid) =>`；
// `slice(i965, i965 + 2600)` 定长窗口（handler 变长后尾部负向断言恒真）。
const H965 = findHandlerBody(965);
const b965 = H965 ? H965.body : '';
ck('965 表项定位成功（按 rel 后缀 + 括号配平取体，不依赖缩进/形参名）', !!H965 && /^\s*965:/.test(b965), H965 ? 'rel=' + H965.rel + ' len=' + b965.length : 'handler 965 missing');
const i967b = b965.search(/c\.push\(\s*967\s*,\s*clCombatLogListOf\(out\.log/);
const i970b = b965.search(/c\.send\(\s*970\s*,\s*acStatusPayload\(p\.id/);
ck('965 里有 967 下发点', i967b >= 0);
ck('965 同批推 970 状态刷新', i967b >= 0 && i970b > i967b);
ck('965 不再主动推 968（结算等客户端 onFinish 发 968 取回）', b965.length > 0 && !/c\.send\(\s*968\b/.test(b965) && !/out\.log\.id\) \?\? out\.log/.test(b965));
ck('965 的 967 载荷来自 clCombatLogListOf', /clCombatLogListOf\(out\.log/.test(b965));
const H968 = findHandlerBody(968);
ck('968 表项定位成功', !!H968 && /^\s*968:/.test(H968.body), H968 ? 'rel=' + H968.rel : 'handler 968 missing');
ck('968 走 acTakePending 幂等回放', !!H968 && /acTakePending\(p\.id\)/.test(H968.body));
const AC = sourceBySuffix('modules/arena/arenacross.ts');
const ACS = AC ? AC.src : '';
ck('arenacross.ts 定位成功', !!AC, AC ? 'rel=' + AC.rel : 'file missing: modules/arena/arenacross.ts');
ck('arenacross 导出 acTakePending', /export function acTakePending/.test(ACS));
ck('acSettle 的 pending 只在 markPending 时写', /if \(opts\.markPending !== false\) pending\.set\(ownerId, log\.id\)/.test(ACS));
ck('快速挑战不留 pending（不吞下一次结算）', ACS.includes('{ markPending: false }'));
ck('acSettle 跨队 id 去重（965 body 与 967 共用一套 id）', /clDedupeTeamIds\(selfTeam, targetTeam\)/.test(ACS));
const CL = sourceBySuffix('modules/shared/combat/combatlog.ts');
ck('combatlog.ts 定位成功', !!CL, CL ? 'rel=' + CL.rel : 'file missing: modules/shared/combat/combatlog.ts');
ck('combatlog 里标注本地设计值', !!CL && /本地设计值/.test(CL.src));

// ---- 本服 1v1（635/637）也用同一份 CombatLogList：客户端 netFun[S2C_637] 先 initCombatLit 再 onQuickChallenge，
//      而 635 的 onTZSuccess 打开 ArenaBattleView 立刻 playBattle ⇒ 637 必须先于 635 下发。
// 旧版用「全树 indexOf 比较」，跨文件时顺序由路径排序决定；新版锁在 635 表项体内比。
const H635 = findHandlerBody(635);
const b635 = H635 ? H635.body : '';
ck('635 表项定位成功', !!H635 && /^\s*635:/.test(b635), H635 ? 'rel=' + H635.rel : 'handler 635 missing');
const i637b = b635.search(/c\.push\(\s*637\s*,\s*pvpCombatPreview\(p,\s*targetId\)/);
const i635b = b635.search(/ctx\.send\(\s*635\s*,\s*arenaRankBody/);
ck('635 先推 637 再回 635 开战名单', i637b >= 0 && i635b > i637b);
const H637 = findHandlerBody(637);
ck('637 表项定位成功', !!H637 && /^\s*637:/.test(H637.body), H637 ? 'rel=' + H637.rel : 'handler 637 missing');
ck('637 回逐帧载荷（不再回空时间线）', !!H637 && /ctx\.send\(\s*637\s*,\s*pvpCombatPreview\(p,\s*peekChallenge\(p\.id\)/.test(H637.body));
const AVP = sourceBySuffix('modules/arena/arenapvp.ts');
const AVPS = AVP ? AVP.src : '';
ck('arenapvp.ts 定位成功', !!AVP, AVP ? 'rel=' + AVP.rel : 'file missing: modules/arena/arenapvp.ts');
ck('arenapvp 导出 peekChallenge（只读不消费）', /export function peekChallenge/.test(AVPS));
ck('pvpPreviewWin 与 resolveDuel 同规则（fitScore 比较）', /export function pvpPreviewWin[\s\S]{0,400}fitScore\(a\)/.test(AVPS));
const PV = sourceDefining('function pvpCombatPreview');
ck('pvpCombatPreview 定义文件定位成功', !!PV, PV ? 'rel=' + PV.rel : 'definition missing: function pvpCombatPreview');
ck('pvpCombatPreview 在函数头标注本地设计值', (() => { const i = PV ? PV.src.indexOf('function pvpCombatPreview') : -1; return i > 0 && PV.src.slice(Math.max(0, i - 1200), i).includes('本地设计值'); })());

reportUnit(checks, 'combatlog');
