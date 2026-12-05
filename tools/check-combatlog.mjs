import { readServerSource, sourceBySuffix, sourceDefining, findHandlerBody } from './lib/server-src.mjs';
// tools/check-combatlog.mjs — 第 229 轮：967 CombatLogList（竞技场/3v3 逐帧战斗载荷）验证
// 用法：
//   node tools/check-combatlog.mjs --unit            # 离线：纯函数语义 + 源码守卫 + proto 形状
//   PORT=9100 PROTO_DIR=hot WORLD_FILE=... node tools/check-combatlog.mjs   # 连服 e2e
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const UNIT = process.argv.includes('--unit');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const checks = [];
const ck = (n, c) => checks.push([n, !!c]);

const SRC = readServerSource();

if (UNIT) {
  // 模块按 rel 后缀定位（搬家安全）：找不到即红，不靠 `../server/src/...` 硬路径。
  const CL_ENTRY = sourceBySuffix('modules/shared/combat/combatlog.ts');
  if (!CL_ENTRY) { console.log('FAIL combatlog-unit file missing: modules/shared/combat/combatlog.ts'); process.exit(1); }
  const m = await import(pathToFileURL(CL_ENTRY.file).href);
  // r357 Batch 15A：胜方收尾血量要跟 statsOf 曲线走，不再手抄旧本地公式。
  const PG_ENTRY = sourceBySuffix('core/progress.ts');
  if (!PG_ENTRY) { console.log('FAIL combatlog-unit file missing: core/progress.ts'); process.exit(1); }
  const PG = await import(pathToFileURL(PG_ENTRY.file).href);
  const protobuf = (await import('protobufjs')).default;
  const root = protobuf.loadSync(new URL('../proto/hot/gamepb.proto', import.meta.url).pathname);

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

  // ---- 源码守卫（Batch 7C / r340：硬路径 + 定长窗口 → 按 rel 定位 + 括号配平取体）----
  // 旧版三个脆点：
  //   1) `new URL('../server/src/modules/arena/arenacross.ts')` 硬路径（6E 实红）；
  //   2) `965: (d, ctx, uuid) =>` 钉死缩进/形参名；
  //   3) `slice(i965, i965 + 2600)` 定长窗口 —— handler 变长后尾部负向断言恒真（假绿）。
  // 新口径：handler 一律用 findHandlerBody()（全树按 rel 定位 + 括号配平到函数体结束）；
  //   文件一律用 sourceBySuffix()（找不到即红，extra 写 file missing）。负向断言前必须先「定位成功」，
  //   body 为空直接红（不许把空串当「没命中所以没问题」）。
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
  ck('combatlog 里标注本地设计值', /本地设计值/.test(CL_ENTRY.src));

  // ---- 本服 1v1（635/637）也用同一份 CombatLogList：客户端 netFun[S2C_637] 先 initCombatLit 再 onQuickChallenge，
  //      而 635 的 onTZSuccess 打开 ArenaBattleView 立刻 playBattle ⇒ 637 必须先于 635 下发。
  // 旧版用「全树 indexOf 比较」，跨文件时顺序由路径排序决定（假绿/假红）；新版锁在 635 表项体内比。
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
  // 函数定义所在文件不写死（pvpCombatPreview 住在 server/src/index.ts，搬家后仍能定位）。
  const PV = sourceDefining('function pvpCombatPreview');
  ck('pvpCombatPreview 定义文件定位成功', !!PV, PV ? 'rel=' + PV.rel : 'definition missing: function pvpCombatPreview');
  ck('pvpCombatPreview 在函数头标注本地设计值', (() => { const i = PV ? PV.src.indexOf('function pvpCombatPreview') : -1; return i > 0 && PV.src.slice(Math.max(0, i - 1200), i).includes('本地设计值'); })());

  const pass = checks.filter(([, v]) => v).length;
  for (const [n, v] of checks) console.log((v ? '  ok ' : 'FAIL ') + n);
  console.log('unit ' + pass + '/' + checks.length);
  console.log(pass === checks.length ? 'PASS combatlog-unit' : 'FAIL combatlog-unit');
  process.exit(pass === checks.length ? 0 : 1);
}

const WebSocket = (await import('ws')).default;
const protobuf = (await import('protobufjs')).default;
const TABLE = process.env.PROTO_DIR === 'old' ? 'old' : 'hot';
const DIR = TABLE === 'hot' ? 'proto/hot/' : 'proto/';
const PORT = Number(process.env.PORT ?? 9100);
const HOST = process.env.HOST ?? '127.0.0.1';
const WORLD = process.env.WORLD_FILE ?? 'server/data/world.json';
const root = protobuf.loadSync(DIR + 'gamepb.proto');
const msgmap = JSON.parse(readFileSync(DIR + 'msgmap.json', 'utf8'));
const world = JSON.parse(readFileSync(WORLD, 'utf8'));
const hero = world.players.find((p) => p.accountId === 'test1');
if (!hero) { console.log('FAIL combatlog (missing test1 in ' + WORLD + ')'); process.exit(1); }

const frame = (id, uuid, body) => {
  const b = Buffer.alloc(8 + body.length);
  b.writeInt16LE(body.length + 6, 0); b.writeInt16LE(3, 2); b.writeInt16LE(id, 4); b.writeInt16LE(uuid, 6);
  Buffer.from(body).copy(b, 8); return b;
};
const enc = (id, o) => { const n = msgmap.req[String(id)]; if (!n || !o) return Buffer.alloc(0); const t = root.lookupType(n); return Buffer.from(t.encode(t.fromObject(o)).finish()); };
const dec = (id, buf) => { const n = msgmap.resp[String(id)]; if (!n) return null; const t = root.lookupType(n); return t.toObject(t.decode(buf), { longs: Number, defaults: false }); };
const WATCH = new Set([3, 961, 964, 965, 967, 968, 970]);

const ws = new WebSocket('ws://' + HOST + ':' + PORT);
let seq = 1;
const got = [];
let connectErr = false;
const opened = new Promise((r) => { ws.on('open', r); ws.on('error', () => { connectErr = true; r(); }); });
ws.on('message', (raw) => {
  const b = Buffer.from(raw);
  const id = b.readUInt16LE(6); const uuid = b.readUInt16LE(8);
  const code = b.length >= 14 ? b.readInt32LE(10) : 0;
  const body = b.length > 14 ? b.subarray(14) : Buffer.alloc(0);
  let obj = null;
  if (WATCH.has(id) && body.length) { try { obj = dec(id, body); } catch (e) { obj = { __decodeError: String(e) }; } }
  got.push({ id, uuid, code, obj });
});
const send = (id, o) => { const u = seq++; ws.send(frame(id, u, enc(id, o))); return u; };
const waitF = async (id, uuid, ms) => {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    const f = got.find((x) => x.id === id && (uuid === undefined || x.uuid === uuid));
    if (f) return f;
    if (connectErr) return null;
    await sleep(40);
  }
  return null;
};

await opened;
if (connectErr) { console.log('FAIL combatlog (connect ' + HOST + ':' + PORT + ')'); process.exit(1); }
send(1, { accId: 'test1' });
const auth = await waitF(1, undefined, 8000);
ck('登录鉴权 code=0', auth && auth.code === 0);
send(3, { str: hero.id });
const login = await waitF(3, undefined, 8000);
ck('进入角色 code=0', login && login.code === 0);

const u965 = send(965, { strValue1: 'rb-1', strValue2: 's1', strValue3: 's1' });
const r965 = await waitF(965, u965, 8000);
ck('965 回包 code=0 且带 logId', r965 && r965.code === 0 && String((r965.obj || {}).logId || '').length > 0);
const logId = String(((r965 || {}).obj || {}).logId || '');

const r967 = await waitF(967, undefined, 8000);
ck('965 之后收到 967', !!r967 && r967.code === 0);
const entries = (r967 && r967.obj && r967.obj.list) || [];
ck('967 时间线非空', entries.length >= 2);
ck('967 playerId 唯一', new Set(entries.map((e) => e.playerId)).size === entries.length);
const firstFrame = entries.length ? (entries[0].list || [])[0] : null;
ck('967 首帧 PLAYER 且覆盖全队', firstFrame && firstFrame.type === 6 && (firstFrame.player.players || []).length === entries.length);
const states = entries.flatMap((e) => (e.list || []).filter((f) => f.type === 7));
ck('967 有 STATE 帧且带血', states.length > 0);
// 第 256 轮战斗内核 v0：真机链路上也必须真的带 MOVE/SKILL 帧（不能只有血条在动）
const e2eMove = entries.flatMap((e) => (e.list || []).filter((f) => f.type === 1));
const e2eSkill = entries.flatMap((e) => (e.list || []).filter((f) => f.type === 2));
ck('967 带 MOVE 帧且 points>=2', e2eMove.length === entries.length && e2eMove.every((f) => (f.move.points || []).length >= 2));
ck('967 带 SKILL 帧且 actors 非空', e2eSkill.length >= entries.length && e2eSkill.every((f) => (f.skill.actors || []).length > 0 && f.skill.startSing === -1));
const ids = new Set(entries.map((e) => e.playerId));
ck('STATE 目标 id 都在出场名单里', states.every((f) => ids.has(f.state.strValue)));
ck('967 SKILL.actors 命中的 id 都在名单里', e2eSkill.every((f) => f.skill.actors.every((a) => ids.has(a.id))));
ck('每队血量单调不增', entries.every((e) => { const t = (e.list || []).filter((f) => f.type === 7); return t.every((x, i) => i === 0 || Number(x.hp) <= Number(t[i - 1].hp)); }));
const dead = states.filter((f) => f.state.intValue === 1);
ck('恰好有阵亡帧且 hp=0', dead.length >= 1 && dead.every((f) => Number(f.hp) === 0));
const deadIds = new Set(dead.map((f) => f.state.strValue));
ck('阵亡都属于同一方', entries.every((e) => { const t = (e.list || []).filter((f) => f.type === 7); const last = t[t.length - 1]; return !last ? true : (deadIds.has(e.playerId) === true) === (Number(last.hp) === 0); }));

// 第 229 轮 P1-1：965 不再主动推 968（否则客户端立刻 showDlg(ArenaThreeResultDlg)，结算框盖住战斗）
const push968 = await waitF(968, undefined, 1200);
ck('965 不再主动推 968', !push968);

// 第 229 轮 P1-2：965 body 的 3v3 名单 id 必须与 967 时间线 playerId 完全一致（否则 threeGroup 查不到分组）
const body965 = (r965 || {}).obj || {};
const teamIds = (body965.crossArenaRankPlayer || []).flatMap((r) => (r.arenaPlayerInfo || []).map((m) => String(m.id)));
ck('965 双方 6 人 id 唯一', teamIds.length === 6 && new Set(teamIds).size === 6);
ck('965 名单 id 与 967 playerId 一致', teamIds.length === entries.length && teamIds.every((id) => ids.has(id)));

// 客户端播完战斗（onFinish）发 968{str:""} 要结果：必须幂等回放 965 那一场，不能二次结算
const u968 = send(968, { str: '' });
const r968 = await waitF(968, u968, 8000);
ck('onFinish 的 968{str:""} 回包 code=0', r968 && r968.code === 0);
ck('968{str:""} 取回 965 那一场（pending 幂等）', r968 && String((r968.obj || {}).id || '') === logId);
ck('968{str:""} 分数与 965 一致（未二次改分）', r968 && Number((r968.obj || {}).score || 0) === Number(body965.myScore || 0));

// pending 消费后的 968{str:""} 才是真·快速挑战；连续两次必须各结算一场新对局
const uq1 = send(968, { str: '' });
const rq1 = await waitF(968, uq1, 8000);
const uq2 = send(968, { str: '' });
const rq2 = await waitF(968, uq2, 8000);
ck('pending 消费完后 968{str:""} 真结算新一场', rq1 && rq1.code === 0 && String((rq1.obj || {}).id || '') !== logId);
ck('连续快速挑战每次都结算新对局（pending 不吞下一场）', rq2 && rq2.code === 0 && String((rq2.obj || {}).id || '') !== String((rq1.obj || {}).id || ''));

try { ws.close(); } catch (e) {}
const pass = checks.filter(([, v]) => v).length;
for (const [n, v] of checks) console.log((v ? '  ok ' : 'FAIL ') + n);
console.log('e2e ' + pass + '/' + checks.length);
console.log(pass === checks.length ? 'PASS combatlog' : 'FAIL combatlog');
process.exit(pass === checks.length ? 0 : 1);
