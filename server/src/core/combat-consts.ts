// 战斗/AI 常量簇（P5-4 S6：从 index.ts 原样下沉，index 与 modules/combat_scene 共用同一份）。
// 声明行逐字保留，末尾统一 export（AGENTS §2.11）。
const TIME_SCALE = Math.max(0.1, Number(process.env.TIME_SCALE ?? 1));
const AI_TICK = Number(process.env.AI_TICK ?? 1000);
// 索敌半径取 MonsterData.alertDistance，但夹在 2.5~5 格：官方表里 lv1 怪 alertDistance=10（单位应比格子大），
// 直接照搬会让一进图的怪全部冲过来。视觉距离用 AGGRO_VISION 控制「多远的怪才会被推送移动」。
const AGGRO_MIN = 2.5;
const AGGRO_MAX = 5;
const AGGRO_VISION = 12;
const PATROL_RADIUS = 4;
const ATTACK_RANGE = 1.6;
// 战斗状态维持时间：打人或被打都续期，期间跑出索敌半径仍会追
const HATE_MS = 30000;
// 战斗手感：暴击倍率/概率与击退像素
// r294 原误用双向 actor 总数作分母（48/7398=0.65% → 0.007）；21D/22E 核实官服无 buff 面板 key 9=0.0，
// 实际暴击率来自 火焰护甲(20007001/ryhj, +2%) + 天赋(tb.baoJiRate) + 技能修正(critPromote)。
// 保留 CRIT_RATE 环境变量钩子（CRIT_RATE=1 仍可强制暴击自测），默认 0。
const CRIT_RATE = Number(process.env.CRIT_RATE ?? 0);
// 21D/22E：官服 5,437 次怪打人 0 次暴击，怪物（含 Boss）不暴击。
const CRIT_RATE_MONSTER = Number(process.env.CRIT_RATE_MONSTER ?? 0);
const CRIT_MUL = 1.5;
// KNOCK_DISP 已废弃（r294 官服对拍：官服 Actor 从不发 dispX/dispY，击退表现官服不存在）
const MONSTER_SKILL = '23001001'; // SkillData 里「近身攻击（怪物近身攻击）」
const MONSTER_HIT = 4;
// r292：官服风格怪实例 id 序号（M900001 起，避开官服抓包见过的 787388 等）
// MON_SEQ 已废弃（r292：合成怪 id 改为点位稳定序号 M<300000+i>，见 spawnForMap）

/* ================= 第 266 轮：AOI 刷怪（可玩性硬伤） =================
 * 问题（真机实测）：server/data/spawns.json 的坐标是自拟的（MonsterPointData 没有坐标列），
 *   与玩家真实落点相差 20~40 格；屏幕半宽只有 ~7.5 格、半高 ~13 格 ⇒ 进图看不到任何野怪，
 *   而那些怪在远处照常索敌追打，玩家只看到自己莫名掉血。
 * 改法：野外图（spawns.json 有键、且不是副本/活动/剧情/公会龙/魔塔）不再按固定点位摆怪，
 *   改成围绕玩家环形刷新 + 每 AI tick 按需补怪 + 杀完在玩家附近重生，保证「屏幕里始终有怪」。
 * r357：密度与构成按官服新号录屏对齐 —— 维持 5 只（官方实测 3~6），且**优先当前主线目标怪**。
 * 所有半径单位为逻辑格（1 格 = 60px，见 client-js/GlobalConfig 的 CELL_WIDTH）。
 */
// r357 Batch 15A：官服新号录屏（official-paladin-001.mp4，1.0.489）逐帧数怪：
//   72s 同屏 3 只「青毛幼狼」（任务 TM1001004 目标 Mb1001001/Mb1001002）、
//   82s 同屏 **6 只「年长鼠人」**（任务 TM1001005 目标 Mb1001004）、
//   且**全是当前主线目标怪**，不是随机杂怪。旧值 3 既偏稀、又靠 60% 概率掺非任务怪。
//   取 5 = 官方 3~6 的中位（保守：不因 6 只同时索敌把 1 级新号围死，AGGRO_MAX_HOSTILE 仍限 2 只）。
const AOI_KEEP = Number(process.env.AOI_KEEP ?? 5); // 玩家周围要维持的活怪数量
const AOI_NEAR = 9;         // 计入「附近」的判定半径（≈ 可见范围）
// 环半径按「真机相机可视范围」定：玩家精灵在屏幕上偏上，可视约 ±5.5 格（横）/±6.5 格（纵）。
// 5.5~8.5 时怪的坐标落在可视边界外（日志 AOI MON … d=6.1 却看不到），所以收到 3.0~5.0；
// 主动索敌已改成「贴身 2.5 格或被打过」才追人（见 aiStep），3 格环不会再一进图被围死。
const AOI_RING_MIN = 3.0;   // 刷新环内半径（别刷在脸上）
const AOI_RING_MAX = 5.0;   // 刷新环外半径（保证在屏幕内可见）
// 同时索敌的怪物上限：超过这个数量的怪保持巡逻，不一起扑上来。
// r367 Batch 18L（P0）：**这条对 provoked（被玩家打过的怪）同样生效**。18I 诊断（/workspace/.tmp/b18i/report.md
//   §2.1/§2.2）实测：玩家每 3.05s 自动普攻一次就把一只怪写进 provokedUntil，旧实现里 provoked 全豁免封顶 ⇒
//   豁免集合稳定 3~8 只 ⇒ 真机同时出手 4.0 只、47s 挨 94 下（282 伤害）> 243 血 ⇒ lv1 被围死。
//   现在只有「玩家当前目标」（最近一次直接攻击的那只，窗口 = PROVOKED_MS）可以突破封顶，
//   所以野外图总出手数 ≤ AGGRO_MAX_HOSTILE + 1 = 3（官服四份抓包单秒最多 4~5 只，那是会走位/有技能的玩家）。
const AGGRO_MAX_HOSTILE = 2;
// r367 Batch 18L（P0）：provoked 窗口（ms）。旧值借用 HATE_MS(30s)：砍一刀免封顶 30 秒，是围殴的直接成因。
//   **官服无直接证据**：四份抓包只有「出手帧」没有「被打→反击多久」的时间戳配对，001 录屏也看不到仇恨内部状态。
//   取 3s 的依据是**节奏自洽**而不是官服实测：客户端自动普攻间隔 3.05s（18I §2.1 实测 161 次、中位 3.05s），
//   3s 窗口 ⇒ 同一时刻最多一只「刚被打过」的怪，与官服 lv1 段「贴身 2 只」的画面一致。
//   若日后拿到官服「被打→脱战」的逐帧样本，只改这一个常量即可。
const PROVOKED_MS = Number(process.env.PROVOKED_MS ?? 3000);
// r367 Batch 18L（P1）：贴身/重生落点的最小中心距（格）。官服 lv1 段（official-paladin-001.mp4 t=80-86s）
//   两只年长鼠人精灵中心距 106.6px = **1.78 格**，远大于 1 格 ⇒ 「围一圈」而不是「挤一格」。
//   取 1.5 = 官服实测下取整（比 1 格宽、比 1.78 松一点，给整数格落点留余地）。
const MIN_PAIR_DIST = Number(process.env.MIN_PAIR_DIST ?? 1.5);
// 第 267 轮修正：AOI 野外图的「贴身索敌」半径（格）。怪已经被刷在 3~5 格、屏内可见，
// 走到 2.5 格内就会被咬——这是「看得见的怪才会咬人」的可玩口径；非 AOI 图（副本/活动/
// 剧情/公会龙/魔塔）仍按 MonsterData 的配置射程索敌，否则 Boss 永远不出手。
const AOI_AGGRO_R = 2.5;
// r362 Batch 18F（P0）：牵引绳（格）。18E 诊断（/workspace/.tmp/b18e/report.md §2.3）官服 m1003 实测：
//   未仇恨怪「持续追击」样本 0；以中位位置为家，离家位移 p50 0/1.4/1.4、p90 3.6/4.2/3.6、最大 7.1 格，
//   93%（1902）/75%（s1）/100%（c1）的怪 ≤4 格。取 6 = p90 上取整（既覆盖官服最大 7.1 的绝大多数样本，
//   又不会让本服「一簇 5 只」被玩家一步拉出十几格）。超绳即脱战回家，回到 PATROL_RADIUS(4) 内恢复游走。
const MONSTER_LEASH = Number(process.env.MONSTER_LEASH ?? 6);
// r362 Batch 18F（P1）：追击预算（格）。18E §2.3 对官服「持续追击」的判据是「连续 ≥3 次朝玩家移动且
//   净接近 ≥3 格」，四份抓包里这个样本 **0 只**（1902 184 只 / s1 16 只 / c1 32 只），且
//   「玩家站桩 20s+ 的窗口里从 >4 格主动走进贴身圈的 1 只、从 >4 格走来的 0 只」。
//   所以：玩家跑出索敌圈后，怪累计净接近到 3 格还没够到人 ⇒ 脱战回家（与官服同判据）。
//   注意只统计「玩家在索敌圈外」的接近：贴身缠斗/玩家反向逃跑都不消耗预算（净接近 ≤0 不计）。
const MONSTER_CHASE_GAIN = Number(process.env.MONSTER_CHASE_GAIN ?? 3);
const AOI_RECYCLE = 22;     // 更远的怪直接搬到玩家身边复用，不新增实体
// r357 Batch 15A：官方点位图（TuiJianGuaJiData 四表的 (map,x,y,monsterId) 真值）在出生点周围
//   保留的「净空半径」（格）。官方点位是**推荐挂机点**，绝大多数离出生点 20~40 格；但 1 级新号
//   一旦出生就贴脸站怪会被围殴致死（tools/release/patch-m1001-spawns.py 的由来）。
//   7 是本地设计值·非官方还原（沿用该脚本 2026-12-03 MuMu 实测结论），只影响出生点邻域，不改密度。
const SPAWN_CLEARANCE = Number(process.env.SPAWN_CLEARANCE ?? 7);
// r361 Batch 18A（P0-a）：官方推荐点位「每点一簇 N 只」。17A 诊断实测 m1001 只有 6 个点位、每点 1 只、
//   点距 ≥12.37 格 > 屏宽 11 格 ⇒ 同屏恒 1 只；官服 m1003 单波同种怪众数 **5**（P90 6），同簇最近邻中位
//   1.0 格、占地约 4×2 格。默认 5 = 官服众数；夹在 [1,25]（簇内偏移最多 25 个整数格）。
//   只作用于「官方推荐点位」分支（OFFICIAL_POINTS）；官方实例表（OFFICIAL_SPAWNS.instances，m1003/m1005）
//   在该分支之前已清空点位、行为不变。
const OFFICIAL_PACK_RAW = Number(process.env.OFFICIAL_PACK ?? 5);
const OFFICIAL_PACK = Number.isFinite(OFFICIAL_PACK_RAW) ? Math.max(1, Math.min(25, Math.round(OFFICIAL_PACK_RAW))) : 5;
// 客户端量纲（client-js/MapManager.ts addMonster：setValue(net_speed, moveSpeed/100)；
// Thing.ts doAction：时长 = 像素距离 / net_speed）⇒ 线上值 100 = 1 格/60ms 级别，
// 之前写死 100 让怪像瞬移；服务端 AI 每 2s 走 1 格（60px）⇒ 线上值 3 才与 AI 步长同步。
const MONSTER_SPEED_WIRE = 3;
// r301 官服实测：官方实例图怪 moveSpeed=25（MonsterData.moveSpeed 0.25 × 100，17/22 帧全部 25/32 样本）。
//   AOI 合成图怪走 AOI 环节流（AI 步长同步口径）保持 3；官方实例图的 17/22 帧按官服值发。
const MONSTER_SPEED_WIRE_OFFICIAL = 25;

export { TIME_SCALE, AI_TICK, AGGRO_MIN, AGGRO_MAX, AGGRO_VISION, PATROL_RADIUS, ATTACK_RANGE, HATE_MS, CRIT_RATE, CRIT_RATE_MONSTER, CRIT_MUL, MONSTER_SKILL, MONSTER_HIT, AOI_KEEP, AOI_NEAR, AOI_RING_MIN, AOI_RING_MAX, AGGRO_MAX_HOSTILE, AOI_AGGRO_R, AOI_RECYCLE, MONSTER_LEASH, MONSTER_CHASE_GAIN, MONSTER_SPEED_WIRE, MONSTER_SPEED_WIRE_OFFICIAL, SPAWN_CLEARANCE, OFFICIAL_PACK, PROVOKED_MS, MIN_PAIR_DIST };
