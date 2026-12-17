import { addDiamondSpent } from '../../core/spend.ts';
// 技能/天赋模块（52 个 C2S 号：技能升级、快捷栏与技能预设、天赋加点/重置/面板、幻境战场展示位）。
//
// 纯逻辑在 talent.ts（天赋点与面板）、skillup.ts（升级消耗）、skillcd.ts（冷却台账）、
// playerview.ts（ViewPlayer）、hjscene 系列（场景与采集）；本文件只保留「取字段 + 回执 + 落库」的接线。
// 迁移纪律：处理器体逐字搬运（共享能力经 register 注入、沿用原符号名），逻辑/数值/发包顺序未动。
// 依赖方向：modules -> core <- index；本文件不 import index.ts，共享能力由 registerSkillTalent(deps) 注入。
import { type Handler } from '../../core/types.ts';
import type { ServerDeps } from '../../core/deps.ts';
import { registerHandlers } from '../../core/router.ts';
import { type PlayerRecord } from '../../core/store.ts';
import { applyExp } from '../../core/progress.ts';
import { fullCombatAttrsOf } from '../shared/combat/combatstat.ts';
import { strenBonus } from '../shared/equip/strengthen.ts';
import { scRemaining } from './skillcd.ts';
import { introPayload, markConfirm, panelPush } from './jobskin.ts';
import { hjParseProgram, trIsCollected } from '../shared/activity/miscact.ts';
import { mpRoster } from '../../core/multiplayer.ts';
import {
  PK_MAX_HJ,
  PK_MAX_WB,
  PK_SCENE_HJ,
  PK_SCENE_WB,
  PK_WB_KEY,
  pkHjKey,
  pkJoin,
  pkRemove,
  pkRosterPayload,
  pkTeamPayload,
  pkUseProgram,
  pkUsedPayload,
} from './partner.ts';
import { psPayload, psSet } from '../shared/partner/partnerslot.ts';
import {
  scClaim,
  scGrant,
  scMenuVersion,
  scRewards,
  scStarLvOf,
  scStatsPayload,
  scTalentPayload,
  scTaskPayload,
  scUpgradeStar,
} from './sandclock.ts';
import { spRename, spSelect } from './skillpreset.ts';
import { skillUpPlan } from './skillup.ts';
import {
  talentAdd,
  talentDefaultIndex,
  talentListOf,
  talentOpenAscriptions,
  talentReset,
  talentRow,
  talentUnlockLevel,
} from './talent.ts';
import {
  xtApplyUp,
  xtAttrsPayload,
  xtCanReset,
  xtInitPayload,
  xtLitCount,
  xtPlanUp,
  xtResetCost,
  xtResetPayload,
  xtUpPayload,
} from './xingtu.ts';
import {
  ybApply,
  ybInfoPayload,
  ybListPayload,
  ybPartnersPayload,
  ybRankPayload,
  ybReRegAll,
  ybRecruitPayload,
  ybRewardPayload,
  ybStateOf,
} from './yongbing.ts';
import {
  zlClaim,
  zlHunStarUp,
  zlHunUp,
  zlInfoPayload,
  zlPayload,
  zlRewards,
  zlShengHua,
  zlSjListPayload,
  zlSkillInfoPayload,
  zlSkillSlotsPayload,
  zlSkillUp,
  zlSkillWear,
  zlWuHunUp,
} from './zhanlu.ts';

/** S8 窄接口：本模块只依赖 ServerDeps 的下列 11 个字段（register 参数类型；纯类型，零运行时）。 */
type SkillTalentDeps = Pick<ServerDeps,
  | 'ackCode'
  | 'addItemToBag'
  | 'consumeItems'
  | 'countItem'
  | 'ctxsOfPlayer'
  | 'hjViewPlayer'
  | 'pushAttrs'
  | 'pushItemStock'
  | 'pushMoneyAll'
  | 'scenePeersOf'
  | 'world'
>;

/** register() 注入的共享能力：沿用 index.ts 的原符号名，处理器体因此逐字不变。 */
let ackCode = null as unknown as SkillTalentDeps['ackCode'];
let addItemToBag = null as unknown as SkillTalentDeps['addItemToBag'];
let consumeItems = null as unknown as SkillTalentDeps['consumeItems'];
let countItem = null as unknown as SkillTalentDeps['countItem'];
let ctxsOfPlayer = null as unknown as SkillTalentDeps['ctxsOfPlayer'];
let hjViewPlayer = null as unknown as SkillTalentDeps['hjViewPlayer'];
let pushAttrs = null as unknown as SkillTalentDeps['pushAttrs'];
let pushItemStock = null as unknown as SkillTalentDeps['pushItemStock'];
let pushMoneyAll = null as unknown as SkillTalentDeps['pushMoneyAll'];
let scenePeersOf = null as unknown as SkillTalentDeps['scenePeersOf'];
let world = null as unknown as SkillTalentDeps['world'];

// ── P5-1 S1：从 index.ts 下沉（逐字搬运，共享依赖仍经 register 注入）──

const TALENT_ATTR_KEYS = new Set([1, 2, 3, 4, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 20, 24, 28, 29]);

/** 20V：天赋切换/加点/重置后重算并下发属性帧（含归零键，确保重置后客户端清掉旧加成）。 */
function pushTalentAttrs(ctx: Parameters<Handler>[1], p: PlayerRecord): void {
  const r = applyExp(p, 0);
  const before = ctx.hp;
  ctx.maxHp = r.maxHp;
  ctx.hp = Math.max(0, Math.min(before, r.maxHp));
  p.hp = ctx.hp;
  const stren = strenBonus(p.strengLvs);
  const attrs = fullCombatAttrsOf(p, ctx.hp, ctx.mp, ctx.maxHp, ctx.maxMp, 0, stren)
    .filter((a) => TALENT_ATTR_KEYS.has(a.key));
  if (!attrs.some((a) => a.key === 16)) attrs.push({ key: 16, value: String(stren.atk) });
  pushAttrs(ctx, p.id, attrs, 0);
}

/**
 * S2C_193 `SkillsMsg` 的技能行（登录 pushSkills 与 r322 Stage 2 的 C2S_182 升级回包共用一份）。
 * `type=1` 是客户端的「可自动施放」标记（SkillManager.checkSKillIsAuto 判 type==1）；
 * `cdTime` 按 skillcd 台账填真实剩余毫秒（客户端 initSkill 直接加到 cdEndTime）。
 */
function loginSkillList(p: PlayerRecord) {
  return (p.skills ?? []).map((s) => ({
    id: String(s.id),
    lv: Number(s.lv ?? 1),
    exp: 0,
    talentPoint: 0,
    type: 1,
    cdTime: scRemaining(p, String(s.id), Number(s.lv ?? 1)),
    releaseNum: 1,
  }));
}

const handlers: Record<number, Handler> = {
  // 2097 切换伙伴出战方案（IntStrMsg{intValue 方案序号, strValue 伙伴id}，HOT 无 resp → 只回 code）。
  //   客户端回调判额外参数而非 code，真正生效靠随后补推的 S2C_199。
  2097: (d, ctx, uuid) => {
    const p = ctx.player;
    const r = hjParseProgram(d);
    if (!p || !r.ok) { ackCode(ctx, 2097, -1, uuid); ctx.log('HJZC 2097 reject ' + (p ? p.name : '-') + ' ' + r.reason); return; }
    if (!psSet(p, 'skill', 0, r.partnerId, r.idx)) {
      ackCode(ctx, 2097, -1, uuid);
      ctx.log('HJZC 2097 miss ' + p.name + ' id=' + r.partnerId + ' idx=' + r.idx);
      return;
    }
    world.save();
    ackCode(ctx, 2097, 0, uuid);
    ctx.send(199, psPayload(r.idx, 0, r.partnerId), 0, 0);
    ctx.log('HJZC 2097 ' + p.name + ' id=' + r.partnerId + ' idx=' + r.idx);
  },
  // 199 / 1300 伙伴方案上场（Int2StrMsg{intValue 方案序号, intValue2 scene, strValue 伙伴id}）。
  // 客户端 SkillPartnerOptionsView / MagicPartnerOptionsView 选方案后发；S2C_199/1300 回显同 scene+伙伴id
  // 即被 onSkillSetUsed / onMoNengUsed 认作成功，队友视图（FubenHuobanView / ArenaSignUpDlg / WorldBossSubView）
  // 也靠这条推送更新 skillIdx。旧表没有 199/1300 类型 → 空 ack。
  199: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ctx.send(199, null, -1, uuid);
    const id = String(d?.strValue ?? '');
    const idx = Number(d?.intValue ?? 0);
    const scene = Number(d?.intValue2 ?? 0);
    if (!psSet(p, 'skill', scene, id, idx)) {
      ctx.log('PARTNER SLOT 199 miss ' + p.name + ' id=' + (id || '-') + ' idx=' + idx + ' scene=' + scene);
      return ctx.send(199, null, -1, uuid);
    }
    world.save();
    const body = psPayload(idx, scene, id);
    ctx.send(199, body, 0, uuid);
    for (const c of scenePeersOf(ctx)) if (c !== ctx) c.send(199, body, 0, 0);
    ctx.log('PARTNER SLOT 199 ' + p.name + ' id=' + id + ' idx=' + idx + ' scene=' + scene);
  },
  1300: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ctx.send(1300, null, -1, uuid);
    const id = String(d?.strValue ?? '');
    const idx = Number(d?.intValue ?? 0);
    const scene = Number(d?.intValue2 ?? 0);
    if (!psSet(p, 'moneng', scene, id, idx)) {
      ctx.log('PARTNER SLOT 1300 miss ' + p.name + ' id=' + (id || '-') + ' idx=' + idx + ' scene=' + scene);
      return ctx.send(1300, null, -1, uuid);
    }
    world.save();
    const body = psPayload(idx, scene, id);
    ctx.send(1300, body, 0, uuid);
    for (const c of scenePeersOf(ctx)) if (c !== ctx) c.send(1300, body, 0, 0);
    ctx.log('PARTNER SLOT 1300 ' + p.name + ' id=' + id + ' idx=' + idx + ' scene=' + scene);
  },
  // 124 激活开关（IntMsg{it: 当前值} → IntMsg{it}）：客户端把回包取反存成新状态（1==it?0:1）
  124: (d, ctx, uuid) => {
    const p = ctx.player;
    const sent = Number(d?.it ?? 0) ? 1 : 0;
    if (p) { p.fubenJiHuo = sent ? 0 : 1; world.save(); }
    ctx.send(124, { it: sent ? 1 : 0 }, 0, uuid);
    ctx.log("FUBEN JIHUO sent=" + sent + " -> " + (sent ? 0 : 1));
  },
  // ==== 第 137 轮：ZhanLu「圣主」整族（1261 / 1262 / 1263 / 1264 / 1265 / 1267 / 1268 / 1269 / 1271 / 1272）====
  // 整族 hot-only（旧表 req 侧没有这些号）→ 每个 handler 先判 isHot()，默认表只回空 ack。
  // 载荷不变量、客户端硬约束与本轮诚实边界见 server/src/zhanlu.ts 文件头（①-⑩）。
  // 1263/1264 的 resp 是 Int2StrMsg，必须同时给 intValue(等级) 与 intValue2(星级)，否则客户端图标崩。
  1261: (_d, ctx, uuid) => {
    const body = zlInfoPayload(ctx.player);
    ctx.send(1261, body, 0, uuid);
    world.save();
    ctx.log('ZHANLU INFO ' + (ctx.player?.name ?? '-') + ' groups=' + body.attrs.length + ' base=' + (body.attrs[0]?.attrs.length ?? 0) + ' adv=' + (body.attrs[1]?.attrs.length ?? 0));
  },
  1262: (_d, ctx, uuid) => {
    const r = zlWuHunUp(ctx.player);
    if (!r.ok) return ackCode(ctx, 1262, -1, uuid);
    if (ctx.player) {
      for (const m of r.consumed ?? []) pushItemStock(ctx, ctx.player, m.tempId);
      pushMoneyAll(ctx, ctx.player, uuid);
    }
    ctx.send(1262, { it: r.it }, 0, uuid);
    if (ctx.player) ctx.push(1270, zlPayload(ctx.player), 0, 0);
    world.save();
    ctx.log('ZHANLU WUHUN UP ' + (ctx.player?.name ?? '-') + ' lv=' + r.it + ' ' + r.reason);
  },
  1263: (d, ctx, uuid) => {
    const r = zlHunUp(ctx.player, String(d?.str ?? ''));
    if (!r.ok) return ackCode(ctx, 1263, -1, uuid);
    if (ctx.player) {
      for (const m of r.consumed ?? []) pushItemStock(ctx, ctx.player, m.tempId);
      pushMoneyAll(ctx, ctx.player, uuid);
    }
    ctx.send(1263, { strValue: String(d?.str ?? ''), intValue2: r.star, intValue: r.lv }, 0, uuid);
    if (ctx.player) ctx.push(1270, zlPayload(ctx.player), 0, 0);
    world.save();
    ctx.log('ZHANLU HUN UP ' + (ctx.player?.name ?? '-') + ' id=' + String(d?.str ?? '-') + ' lv=' + r.lv + ' star=' + r.star + ' ' + r.reason);
  },
  1264: (d, ctx, uuid) => {
    const r = zlHunStarUp(ctx.player, String(d?.str ?? ''));
    if (!r.ok) return ackCode(ctx, 1264, -1, uuid);
    if (ctx.player) {
      for (const m of r.consumed ?? []) pushItemStock(ctx, ctx.player, m.tempId);
      pushMoneyAll(ctx, ctx.player, uuid);
    }
    ctx.send(1264, { strValue: String(d?.str ?? ''), intValue2: r.star, intValue: r.lv }, 0, uuid);
    if (ctx.player) ctx.push(1270, zlPayload(ctx.player), 0, 0);
    world.save();
    ctx.log('ZHANLU HUN STAR ' + (ctx.player?.name ?? '-') + ' id=' + String(d?.str ?? '-') + ' lv=' + r.lv + ' star=' + r.star + ' ' + r.reason);
  },
  1265: (_d, ctx, uuid) => {
    const body = zlSjListPayload(ctx.player);
    ctx.send(1265, body, 0, uuid);
    ctx.log('ZHANLU SJ LIST ' + (ctx.player?.name ?? '-') + ' rows=' + body.list.length);
  },
  1267: (d, ctx, uuid) => {
    const r = zlSkillUp(ctx.player, String(d?.str ?? ''));
    if (!r.ok) return ackCode(ctx, 1267, -1, uuid);
    if (ctx.player) {
      for (const m of r.consumed ?? []) pushItemStock(ctx, ctx.player, m.tempId);
    }
    ctx.send(1267, { it: r.it }, 0, uuid);
    world.save();
    ctx.log('ZHANLU SKILL UP ' + (ctx.player?.name ?? '-') + ' tid=' + String(d?.str ?? '-') + ' lv=' + r.it + ' ' + r.reason);
  },
  1268: (d, ctx, uuid) => {
    const str = String(d?.strValue ?? '');
    const r = zlSkillWear(ctx.player, str, Number(d?.intValue ?? -1));
    if (!r.ok) return ackCode(ctx, 1268, -1, uuid);
    ctx.send(1268, zlSkillSlotsPayload(ctx.player), 0, uuid);
    world.save();
    ctx.log('ZHANLU SKILL WEAR ' + (ctx.player?.name ?? '-') + ' tid=' + str + ' idx=' + String(d?.intValue ?? '-'));
  },
  1269: (_d, ctx, uuid) => {
    const body = zlSkillInfoPayload(ctx.player);
    ctx.send(1269, body, 0, uuid);
    ctx.log('ZHANLU SKILL INFO ' + (ctx.player?.name ?? '-') + ' rows=' + body.skillList.length);
  },
  1271: (d, ctx, uuid) => {
    const r = zlClaim(ctx.player, Number(d?.it1 ?? 0), Number(d?.it2 ?? 0));
    if (!r.ok) {
      // 失败也带列表（客户端回调直接读 t.list，空体易踩 undefined），只把 code 置 -1。
      ctx.send(1271, zlSjListPayload(ctx.player), -1, uuid);
      ctx.log('ZHANLU SJ CLAIM ' + (ctx.player?.name ?? '-') + ' type=' + String(d?.it1 ?? '-') + '/' + String(d?.it2 ?? '-') + ' ok=false reason=' + r.reason);
      return;
    }
    if (r.ok && ctx.player) {
      for (const rw of zlRewards(r.rowId)) {
        if (rw.id === '10004') ctx.player.gold = (ctx.player.gold ?? 0) + rw.n;
        else if (rw.id === '10002') ctx.player.money = (ctx.player.money ?? 0) + rw.n;
        else { addItemToBag(ctx, rw.id, rw.n); pushItemStock(ctx, ctx.player, rw.id); }
      }
    }
    ctx.send(1271, zlSjListPayload(ctx.player), 0, uuid);
    if (ctx.player) ctx.push(1270, zlPayload(ctx.player), 0, 0);
    world.save();
    ctx.log('ZHANLU SJ CLAIM ' + (ctx.player?.name ?? '-') + ' type=' + String(d?.it1 ?? '-') + '/' + String(d?.it2 ?? '-') + ' ok=' + r.ok + ' row=' + r.rowId + ' reason=' + r.reason);
  },
  1272: (_d, ctx, uuid) => {
    const r = zlShengHua(ctx.player);
    if (!r.ok) return ackCode(ctx, 1272, -1, uuid);
    ctx.send(1272, { it: r.it }, 0, uuid);
    if (ctx.player) ctx.push(1270, zlPayload(ctx.player), 0, 0);
    world.save();
    ctx.log('ZHANLU SHENGHUA ' + (ctx.player?.name ?? '-') + ' lv=' + r.it);
  },
  // ==== 第 138 轮：星图 XingTu（1591 / 1592 / 1593 / 1594）+ 时空沙漏 SandClock（1601 / 1602 / 1603 / 1604 / 1605 / 1606）====
  // 两组都是 hot-only（旧表 proto/msgmap.json 里 1591-1606 整段不存在）→ 每个 handler 先判 isHot()。
  // 载荷不变量、客户端硬约束与诚实边界见 server/src/xingtu.ts / server/src/sandclock.ts 文件头。
  1591: (d, ctx, uuid) => {
    const p = ctx.player;
    const nodeId = String(d?.strValue ?? '');
    const quick = Number(d?.intValue ?? 0) === 1;
    const plan = xtPlanUp(p, nodeId, quick, (id) => (p ? countItem(p, id) : 0));
    if (!p || !plan.ok) {
      ctx.log('XINGTU UP ' + (p?.name ?? '-') + ' node=' + (nodeId || '-') + ' ok=false reason=' + plan.reason + ' lv=' + plan.from + '/' + plan.maxLv);
      return ackCode(ctx, 1591, -1, uuid);
    }
    if (plan.costs.length > 0 && !consumeItems(p, plan.costs)) return ackCode(ctx, 1591, -1, uuid);
    const lv = xtApplyUp(p, plan);
    ctx.send(1591, xtUpPayload(plan.nodeId, lv), 0, uuid);
    world.save();
    ctx.log('XINGTU UP ' + p.name + ' node=' + plan.nodeId + ' ' + plan.from + '->' + lv + '/' + plan.maxLv + ' quick=' + quick + ' cost=' + plan.costs.map((c) => c.tempId + 'x' + c.count).join(','));
  },
  1592: (_d, ctx, uuid) => {
    const p = ctx.player;
    if (!p || !xtCanReset(p)) return ackCode(ctx, 1592, -1, uuid);
    const cost = xtResetCost();
    const body = xtResetPayload(p);
    if (cost.tempId === '10004' || cost.tempId === '10002') {
      const key = cost.tempId === '10004' ? 'gold' : 'money';
      if ((p[key] ?? 0) < cost.count) return ackCode(ctx, 1592, -1, uuid);
      p[key] = (p[key] ?? 0) - cost.count;
    } else if (cost.count > 0 && !consumeItems(p, [cost])) {
      return ackCode(ctx, 1592, -1, uuid);
    }
    for (const k of Object.keys(p.xingTu?.lv ?? {})) (p.xingTu as { lv: Record<string, number> }).lv[k] = 0;
    ctx.send(1592, body, 0, uuid);
    world.save();
    ctx.log('XINGTU RESET ' + p.name + ' nodes=' + body.strs.length + ' cost=' + cost.tempId + 'x' + cost.count);
  },
  1593: (_d, ctx, uuid) => {
    const body = xtAttrsPayload(ctx.player);
    ctx.send(1593, body, 0, uuid);
    ctx.log('XINGTU ATTRS ' + (ctx.player?.name ?? '-') + ' lit=' + body.dianLiangCount + ' groups=' + body.attrs.length + ' base=' + body.attrs[0].attrs.length);
  },
  1594: (_d, ctx, uuid) => {
    const body = xtInitPayload(ctx.player);
    ctx.send(1594, body, 0, uuid);
    ctx.log('XINGTU INIT ' + (ctx.player?.name ?? '-') + ' nodes=' + body.strs.length + ' lit=' + xtLitCount(ctx.player));
  },
  1601: (d, ctx, uuid) => {
    const p = ctx.player;
    const menuId = String(d?.intValue2 ?? '');
    const r = scClaim(p, menuId);
    if (!p || !r.ok) {
      ctx.log('SANDCLOCK CLAIM ' + (p?.name ?? '-') + ' menu=' + (menuId || '-') + ' ok=false reason=' + r.reason);
      return ackCode(ctx, 1601, -1, uuid);
    }
    const granted = scGrant(p, scRewards(r.taskId), scMenuVersion(menuId));
    ctx.send(1601, { strValue: r.taskId, intValue: 0 }, 0, uuid);
    if (r.row) ctx.push(1602, r.row, 0, 0);
    world.save();
    ctx.log('SANDCLOCK CLAIM ' + p.name + ' menu=' + menuId + ' task=' + r.taskId + ' grant=' + granted.map((g) => g.id + 'x' + g.n + '@' + g.via).join(','));
  },
  1603: (_d, ctx, uuid) => {
    const body = scStatsPayload(ctx.player);
    ctx.send(1603, body, 0, uuid);
    ctx.log('SANDCLOCK STATS ' + (ctx.player?.name ?? '-') + ' star=' + body.str + ' buckets=' + body.list.length + ' points=' + body.list.map((l) => l.intValue).join('/'));
  },
  1604: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1604, -1, uuid);
    const body = scTalentPayload(hjViewPlayer(p));
    ctx.send(1604, body, 0, uuid);
    ctx.log('SANDCLOCK TALENT ' + p.name + ' ver=' + String(d?.str ?? '-') + ' rows=' + body.viewPlayer.length);
  },
  1605: (d, ctx, uuid) => {
    const body = scTaskPayload(ctx.player, String(d?.intValue2 ?? ''));
    ctx.send(1605, body, 0, uuid);
    ctx.log('SANDCLOCK TASKS ' + (ctx.player?.name ?? '-') + ' menu=' + String(d?.intValue2 ?? '-') + ' rows=' + body.taskData.length);
  },
  1606: (_d, ctx, uuid) => {
    const p = ctx.player;
    const r = scUpgradeStar(p);
    if (!p || !r.ok) {
      ctx.log('SANDCLOCK STAR ' + (p?.name ?? '-') + ' ok=false reason=' + r.reason + ' lv=' + r.from + ' need=' + r.need);
      return ackCode(ctx, 1606, -1, uuid);
    }
    ctx.send(1606, { it1: r.from, it2: r.to }, 0, uuid);
    ctx.push(1603, scStatsPayload(p), 0, 0);
    world.save();
    ctx.log('SANDCLOCK STAR ' + p.name + ' ' + r.from + '->' + r.to + ' need=' + r.need + ' left=' + (scStarLvOf(p)));
  },
  // ---- 第 180 轮：职业皮肤引导 934/935/936（热更表独有；回包零帧防二次弹窗）----
  // 934 it=1 恶魔猎手职业引导 / it=2 皮肤引导；935/936 it=0 勾选、1 取消。
  // 展示只在登录后按职业 push；客户端回包也进同一处理器，所以响应一律 it*(全 0)。
  934: (d, ctx, uuid) => {
    const it = Number(d?.it ?? 0);
    if (it !== 1 && it !== 2) return ctx.send(20, { errorNum: -1, param: [] }, -1, 0);
    if (markConfirm(ctx.player, it === 1 ? '934:1' : '934:2')) world.save();
    ctx.send(934, introPayload(0), 0, uuid);
    console.log('JOBSKIN 934 confirm it=' + String(it));
  },
  935: (d, ctx, uuid) => {
    if (Number(d?.it ?? -1) === 0 && markConfirm(ctx.player, '935')) world.save();
    ctx.send(935, panelPush(false), 0, uuid);
    console.log('JOBSKIN 935 it=' + String(d?.it ?? -1));
  },
  936: (d, ctx, uuid) => {
    if (Number(d?.it ?? -1) === 0 && markConfirm(ctx.player, '936')) world.save();
    ctx.send(936, panelPush(false), 0, uuid);
    console.log('JOBSKIN 936 it=' + String(d?.it ?? -1));
  },
  // ==== 第 105 轮：伙伴（助战）名单 —— 幻境 944/945/946/947/948 + 世界 Boss 战灵 1839/1840/1841 ====
  // 三条不变量见 server/src/partner.ts 顶部：skillPrograms 与 players 同长同序、伙伴 id 必须在
  // partnerCatalog() 里（否则客户端反查不到会崩）、方案序号 1 基。948/1839 成功后推 199 让两个面板
  // （HuanJingTiaoZhanDlg / WorldBossSubView）各自刷新标签，不依赖 ack 的正文。
  // 944 幻境当前队伍（Int2Msg{it1:类型,it2:层} → Partners）
  944: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) { ctx.send(944, { players: [] }, -1, uuid); return; }
    const type = Number(d?.it1 ?? 1);
    // 第 222 轮：空队伍时 pkTeamPayload 的四个 repeated 全空 ⇒ 载荷 0 字节 ⇒ 客户端 body=null，
    // HuanJingTiaoZhanDlg.updateTeamData 里 "0==t && (this.teamDatas = e.players)" 会解引用 null。
    // 与 983/1911/1920/1922 同口径：编码成 0 字节时改回 code=-1（客户端不再进入 0==t 分支）。
    const body944 = pkTeamPayload(p, pkHjKey(type));
    ctx.send(944, body944, body944.players.length > 0 ? 0 : -1, uuid);
    ctx.log("PARTNER 944 " + p.name + " type=" + type);
  },
  // 945 幻境候选名单（IdMsg{str:mapId} → Partners）：任何 mapId 都回同一份佣兵表
  945: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) { ctx.send(945, null, -1, uuid); return; }
    ctx.send(945, pkRosterPayload(p, String(d?.str ?? '')), 0, uuid);
    ctx.log("PARTNER 945 " + (p ? p.name : "-") + " map=" + String(d?.str ?? ""));
  },
  // 946 幻境伙伴入队（Int2Str2Msg{strValue:伙伴id,intValue:方案,intValue2:类型,strValue2:mapId} → Partners）
  946: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) { ctx.send(946, null, -1, uuid); return; }
    const type = Number(d?.intValue2 ?? 1);
    const id = String(d?.strValue ?? "");
    const idx = Number(d?.intValue ?? 1);
    const r = pkJoin(p, pkHjKey(type), id, idx, PK_MAX_HJ, String(d?.strValue2 ?? ''));
    ctx.send(946, pkTeamPayload(p, pkHjKey(type)), r.ok ? 0 : -1, uuid);
    if (r.ok) world.save();
    ctx.log("PARTNER 946 " + p.name + " type=" + type + " id=" + id + " idx=" + idx + " ok=" + r.ok + (r.full ? " full" : ""));
  },
  // 947 幻境伙伴移出（IntStrMsg{strValue:伙伴id,intValue:类型} → Partners）
  947: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) { ctx.send(947, { players: [] }, -1, uuid); return; }
    const type = Number(d?.intValue ?? 1);
    const id = String(d?.strValue ?? "");
    const ok = pkRemove(p, pkHjKey(type), id);
    // 第 222 轮：同 944 —— 移出最后一人后 repeated 全空，code=0 会发 0 字节帧让客户端解引用 null。
    const body947 = pkTeamPayload(p, pkHjKey(type));
    ctx.send(947, body947, ok && body947.players.length > 0 ? 0 : -1, uuid);
    if (ok) world.save();
    ctx.log("PARTNER 947 " + p.name + " type=" + type + " id=" + id + " ok=" + ok);
  },
  // 948 幻境伙伴技能方案（IntStrMsg{strValue:伙伴id,intValue2:方案,intValue:类型}，无 resp → 只回 code + 推 199）
  948: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) { ackCode(ctx, 948, -1, uuid); return; }
    const id = String(d?.strValue ?? "");
    const idx = Number(d?.intValue2 ?? 0);
    const ok = pkUseProgram(p, id, idx);
    ackCode(ctx, 948, ok ? 0 : -1, uuid);
    if (ok) for (const c of ctxsOfPlayer(p.id)) c.push(199, pkUsedPayload(id, idx, PK_SCENE_HJ), 0, 0);
    ctx.log("PARTNER 948 " + p.name + " id=" + id + " idx=" + idx + " ok=" + ok);
  },
  // 1839 战灵技能方案（IntStrMsg{strValue:伙伴id,intValue:方案}，无 resp → 只回 code + 推 199）
  1839: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) { ackCode(ctx, 1839, -1, uuid); return; }
    const id = String(d?.strValue ?? "");
    const idx = Number(d?.intValue ?? 0);
    const ok = pkUseProgram(p, id, idx);
    ackCode(ctx, 1839, ok ? 0 : -1, uuid);
    if (ok) for (const c of ctxsOfPlayer(p.id)) c.push(199, pkUsedPayload(id, idx, PK_SCENE_WB), 0, 0);
    ctx.log("PARTNER 1839 " + p.name + " id=" + id + " idx=" + idx + " ok=" + ok);
  },
  // 1840 战灵入队（IntStrMsg{strValue:伙伴id,intValue:方案}，无 resp）
  1840: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) { ackCode(ctx, 1840, -1, uuid); return; }
    const id = String(d?.strValue ?? "");
    const idx = Number(d?.intValue ?? 1);
    const r = pkJoin(p, PK_WB_KEY, id, idx, PK_MAX_WB);
    ackCode(ctx, 1840, r.ok ? 0 : -1, uuid);
    if (r.ok) world.save();
    ctx.log("PARTNER 1840 " + p.name + " id=" + id + " idx=" + idx + " ok=" + r.ok + (r.full ? " full" : ""));
  },
  // 1841 战灵移出（IdMsg{str:伙伴id}，无 resp）
  1841: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) { ackCode(ctx, 1841, -1, uuid); return; }
    const id = String(d?.str ?? "");
    const ok = pkRemove(p, PK_WB_KEY, id);
    ackCode(ctx, 1841, ok ? 0 : -1, uuid);
    if (ok) world.save();
    ctx.log("PARTNER 1841 " + p.name + " id=" + id + " ok=" + ok);
  },
  // C2S_182 IdMsg{str: 技能id}（req 无 resp 字段）—— r322 Stage 2：真扣费升级 + 推 S2C_193。
  // 客户端 SkillInfoDlgUI.onSkillUpBtnClick 先按 `playerData.level < model.roleLv` 拦一次（roleLv 取**当前等级行**），
  // 花费在 SkillData 的「每技能 × 每级一行」里（lvUpCostPars = "10002,250"；lv 行描述「升到 lv+1」）。
  // 回包只发 S2C_193 全量技能表（客户端 initSkillUp 就地更新技能等级），不带别的帧。
  182: (d, ctx, uuid) => {
    const sid = String((d as any)?.str ?? (d as any)?.strValue ?? '').trim();
    const p = ctx.player;
    if (!p || !sid) { ctx.log(`C2S_182 ${JSON.stringify(d ?? {})} (no player/skill)`); return; }
    const sk = (p.skills ?? []).find((s) => String(s?.id) === sid);
    if (!sk) { ctx.log(`SKILL UP 182 reject not-learned id=${sid}`); return; }
    const cur = Number(sk.lv ?? 1);
    const plan = skillUpPlan(sid, cur, Number(p.lv));
    if (!plan.ok) { ctx.log(`SKILL UP 182 reject ${plan.reason} id=${sid} lv=${cur} playerLv=${p.lv}`); return; }
    if (plan.currency === 10002) {
      if (Number(p.money) < plan.amount) { ctx.log(`SKILL UP 182 reject no-money id=${sid} need=${plan.amount} money=${p.money}`); return; }
      p.money = Number(p.money) - plan.amount;
      pushMoneyAll(ctx, p, 0);
    } else if (plan.currency === 10003 || plan.currency === 10004) {
      if (Number(p.gold) < plan.amount) { ctx.log(`SKILL UP 182 reject no-gold id=${sid} need=${plan.amount} gold=${p.gold}`); return; }
      p.gold = Number(p.gold) - plan.amount;
      addDiamondSpent(p, plan.amount);
      pushAttrs(ctx, p.id, [{ key: 10003, value: String(p.gold) }, { key: 10004, value: String(p.gold) }], 0);
    } else {
      ctx.log(`SKILL UP 182 reject unsupported-currency id=${sid} cur=${plan.currency}`);
      return;
    }
    sk.lv = plan.nextLv;
    world.save();
    // 第 19Z 轮：182 没有 resp 类型（msgmap.resp[182] 为空），应答是末尾的 ackCode；
    // S2C_193 是纯推送、**恒 uuid=0**（官服 15279/15279 帧全为 0），带 uuid 会抢走 182 的回调。
    ctx.send(193, { skillList: loginSkillList(p) }, 0, 0);
    ctx.log(`SKILL UP 182 id=${sid} lv=${cur}->${plan.nextLv} cost=${plan.amount}@${plan.currency} money=${p.money}`);
  },
  // ---- 第 177 轮：新兵训练营 XbTrain 591 -> 592/593/594/595/596/597（见 server/src/xbtrain.ts）----
  // 591 IntStrMsg{intValue:1..5, strValue:行 id}：1 目标 / 2 补给 / 3 免费礼包 / 4 赞助 / 5 消耗。
  // 客户端是 fire-and-forget（无回调），所有刷新都靠 592-596 的推送；失败也要回 code 帧。
  196: (d, ctx, uuid) => {
    const p = ctx.player;
    const r = spSelect(p, d?.it1, d?.it2);
    if (!r.ok || !r.body) {
      ctx.send(196, null, -1, uuid);
      ctx.log('SKILL PRESET 196 reject ' + (p?.name ?? '-') + ' it1=' + Number(d?.it1 ?? -1) + ' it2=' + String(d?.it2 ?? '-') + ' reason=' + (r.reason ?? '-'));
      return;
    }
    // 第 286 轮：auto 语义＝「该格自动施放」。客户端把它**直接写成 skillInfo[].type**，
    // 0 会让 checkSKillIsAuto 判非自动 ⇒ 自动战斗整条链断。默认技能 10000 留 0（走普攻通道）。
    const tIdx = p ? talentDefaultIndex(p) : 0;
    const body = {
      ...r.body,
      currSkillIndex: tIdx,
      talentList: p ? [{ currIndex: tIdx, talents: talentListOf(p) }] : r.body.talentList,
      skillQuick: (r.body.skillQuick ?? []).map((s) => ({
        ...s,
        auto: String(s?.skillId ?? '') === '10000' ? 0 : 1,
      })),
    };
    ctx.send(196, body, 0, uuid);
    if (p) world.save();
    ctx.log('SKILL PRESET 196 use ' + (p?.name ?? '-') + ' idx=' + r.body.index + ' name=' + r.body.indexName + ' quick=' + r.body.skillQuick.length);
  },
  // 198 两表都有 req/resp=IntStrMsg：intValue=页签序号、strValue=新名；客户端只取回包 strValue 作为最终名
  198: (d, ctx, uuid) => {
    const r = spRename(ctx.player, d?.intValue, d?.strValue);
    ctx.send(198, { strValue: r.name || String(d?.strValue ?? '') }, r.ok ? 0 : -1, uuid);
    if (r.ok) world.save();
    ctx.log('SKILL PRESET 198 rename ' + (ctx.player?.name ?? '-') + ' idx=' + r.idx + ' name=' + (r.name || '-') + ' ok=' + r.ok + ' reason=' + (r.reason ?? '-'));
  },
  // ---- 第 106 轮：ArenaSignUpDlg 族 645 / 962 / 963 / 973 / 974 ----
  // 974 IdMsg{str} -> Partners：伙伴候选名单（showHuoban 用 players / renderListItem 读 skillPrograms）。
  974: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) { ctx.send(974, null, -1, uuid); return; }
    ctx.send(974, pkRosterPayload(p, String(d?.str ?? '')), 0, uuid);
    ctx.log("ARENASIGNUP 974 " + p.name + " map=" + String(d?.str ?? ""));
  },
  // ---- 第 128 轮：佣兵 Yongbing 族 1001 / 1002 / 1003 / 1004 / 1005 / 1006 / 1007 / 1009 / 1010 ----
  // 框架在 server/src/yongbing.ts；客户端逐条契约见该文件头注释。
  // 1001 无包体 -> SoldierInfo：好友币/招募次数/队伍名（面板顶部、cacheRecruitNum 都吃这一帧）。
  1001: (_d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return;
    const info = ybInfoPayload(p);
    ctx.send(1001, info, 0, uuid);
    ctx.log("YB 1001 " + String(p.name) + " coin=" + String(info.friendCoin) + "/" + String(info.friendCoinMax) + " num=" + String(info.recruitNum));
  },
  // 1002 IdMsg{str:队名} -> SoldierInfo：建队/改名（客户端 S2C_1002 code=0 时关建队面板回主面板）。
  1002: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return;
    const name = String(d?.str ?? "").trim();
    const st = ybStateOf(p);
    if (!name || name.length > 12) {
      ctx.send(1002, ybInfoPayload(p), 1, uuid);
      ctx.send(20, { errorNum: -1, param: [] }, -1, 0);
      ctx.log("YB 1002 " + String(p.name) + " bad-name=" + name);
      return;
    }
    st.name = name;
    world.save();
    ctx.send(1002, ybInfoPayload(p), 0, uuid);
    ctx.log("YB 1002 " + String(p.name) + " team=" + name);
  },
  // 1003 无包体 -> TeamDungeonMercenaryInfoList：出战列表（id = 地图 id）+ 6 个分组解锁态。
  1003: (_d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return;
    const body = ybListPayload(p);
    ctx.send(1003, body, 0, uuid);
    ctx.log("YB 1003 " + String(p.name) + " teams=" + String(body.list.length));
  },
  // 1004 ApplyMercenary{mapId, partnerIds[5]} -> 列表：扣该图 loginGold（10002=money）并开出战窗口。
  1004: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return;
    const mapId = String(d?.mapId ?? "");
    const ids = Array.isArray(d?.partnerIds) ? d.partnerIds : [];
    const r = ybApply(p, mapId, ids);
    ctx.send(1004, r.body, r.ok ? 0 : 1, uuid);
    if (r.ok) {
      world.save();
      pushMoneyAll(ctx, p, uuid);
      ctx.send(1001, ybInfoPayload(p), 0, 0);
    } else {
      ctx.send(20, { errorNum: -1, param: [] }, -1, 0);
    }
    ctx.log("YB 1004 " + String(p.name) + " map=" + mapId + " n=" + String(ids.length) + " ok=" + String(r.ok) + (r.ok ? " cost=" + String(r.cost) : " reason=" + r.reason));
  },
  // 1005 无包体（客户端发空包）-> 列表：把「已配阵容且当前不出战」的地图一键重新出战。
  1005: (_d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return;
    const r = ybReRegAll(p);
    ctx.send(1005, r.body, r.ok ? 0 : 1, uuid);
    if (r.ok) {
      world.save();
      pushMoneyAll(ctx, p, uuid);
      ctx.send(1001, ybInfoPayload(p), 0, 0);
    } else {
      ctx.send(20, { errorNum: -1, param: [] }, -1, 0);
    }
    ctx.log("YB 1005 " + String(p.name) + " ok=" + String(r.ok) + " count=" + String(r.count) + " cost=" + String(r.cost) + (r.ok ? "" : " reason=" + r.reason));
  },
  // 1006 IdMsg{str:地图 id} -> Partners：同一账号其他角色（按团本要求筛选）+ 等长的技能方案。
  1006: (d, ctx, uuid) => {
    const mapId = String(d?.str ?? "");
    const body = ybPartnersPayload(ctx.player, mapId);
    ctx.send(1006, body, 0, uuid);
    ctx.log("YB 1006 " + String(ctx.player?.name ?? "?") + " map=" + mapId + " partners=" + String(body.players.length));
  },
  // 1007 无包体 -> SoldierRewardInfoList：出战日志（logTime 毫秒字符串），canReceive* 恒 0（1008 死号）。
  1007: (_d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return;
    const body = ybRewardPayload(p);
    ctx.send(1007, body, 0, uuid);
    ctx.log("YB 1007 " + String(p.name) + " logs=" + String(body.logCount));
  },
  // 1009 无包体 -> SoldierTeamRankInfoList：佣兵榜（>=1 行，rank 连续）。
  1009: (_d, ctx, uuid) => {
    const p = ctx.player;
    const body = ybRankPayload(p as NonNullable<typeof p>);
    ctx.send(1009, body, 0, uuid);
    ctx.log("YB 1009 " + String(ctx.player?.name ?? "?") + " rows=" + String(body.list.length));
  },
  // 1010 Int3StrMsg{strValue:地图 id, intValue:页码, intValue2:min, intValue3:max} -> SoldierRecruitInfoList。
  1010: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return;
    const body = ybRecruitPayload(p, String(d?.strValue ?? ""), Number(d?.intValue ?? 0), Number(d?.intValue2 ?? 0), Number(d?.intValue3 ?? 0));
    // 第 189 轮 Batch-C3：收藏态按当前玩家回填（ybRecruitPayload 里 isCollect 写死 0）。
    for (const it of body.list) it.isCollect = trIsCollected(String(it.teamId), String(p.id)) ? 1 : 0;
    ctx.send(1010, body, 0, uuid);
    ctx.log("YB 1010 " + String(p.name) + " map=" + String(d?.strValue ?? "") + " page=" + String(d?.intValue ?? 0) + " total=" + String(body.totalNum));
  },
  // 第 186 轮：975 Int2StrMsg{strValue:伙伴 playerMsg.id, intValue2:方案序号, intValue:0} 三人竞技伙伴技能方案（HOT-only，无 resp）
  975: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 975, -1, uuid);
    const partnerId = String(d?.strValue ?? '');
    const idx = Number(d?.intValue2 ?? 0) || 0;
    if (!partnerId) return ackCode(ctx, 975, -1, uuid);
    p.arenaPartnerProgram = { ...(p.arenaPartnerProgram ?? {}), [partnerId]: idx };
    world.save();
    ackCode(ctx, 975, 0, uuid);
    ctx.log('ARENA 975 program partner=' + partnerId + ' idx=' + String(idx));
  },
  // C2S_27 IdMsg -> S2C_27 PlayersRes：同场景在线玩家名册（M3 AOI 视野）
  27: (_d, ctx, uuid) => {
    const r = mpRoster(ctx);
    if (!r.length) return ctx.ack(27, uuid);
    ctx.send(27, { players: r }, 0, uuid);
  },
  // C2S_190/191/192：天赋三件套（r322 Stage 2 起带真校验与落库），请求与响应同号。
  // 实证链路（client-hot）：190 = VocationTalentView.onUseBtnClick {it:ascription}、191 =
  // VocationTalentDlgUI.onUpgradeBtnClick {strValue:talentId,intValue:0}、192 = onResetBtnClick
  // {it1:ascription,it2:0}。回包必须原样回显合法值，TalentManager 的 talentUse / talentUpgrade /
  // talentReset 才会真刷新面板；此前无 handler → generic 兜底回 {it:0} / {str:''}（各 2 字节），
  // 其中 191 的 {str:''} 会让 this.talentGameData[''].lv+=1 抛 TypeError。
  // 另一路 MapManager.enterMap / leaveMap / onAreaChange 发的是 {strValue}/{intValue}，
  // 被 protobufjs fromObject 丢键后载荷为 0 字节，decodeReq 返回 null；
  // 此时只回空 ack（ack 不写 traffic log，客户端 t&& 守卫安全跳过），不误触发天赋逻辑。
  190: (d, ctx, uuid) => {
    const v = d ? d.it : undefined;
    if (typeof v !== 'number') { ctx.ack(190, uuid); return; }
    // 天赋方案切换：it = ascription（TalentOpenData.sort 的档位），只对「本职业 + 等级已开启」的档位落库。
    // 不合法仍原样回显（历史契约：190 在 OLD 表也是 MapManager 入口，回显不影响天赋状态）。
    const p = ctx.player;
    if (p) {
      const open = talentOpenAscriptions(Number(p.vocation));
      const hit = open.find((a) => a.ascription === v);
      if (!hit) ctx.log(`TALENT 190 ignore ascription=${v} voc=${p.vocation}`);
      else if (Number(p.lv) < talentUnlockLevel()) ctx.log(`TALENT 190 locked lv=${p.lv} < ${talentUnlockLevel()}`);
      else if (Number(p.lv) < hit.openLv) ctx.log(`TALENT 190 ascription=${v} openLv=${hit.openLv} lv=${p.lv}`);
      else {
        p.talentIndex = v;
        world.save();
        pushTalentAttrs(ctx, p);
        ctx.log(`TALENT USE 190 ascription=${v} player=${p.id}`);
      }
    }
    ctx.send(190, { it: v }, 0, uuid);
  },
  // M4 hot table: S2C_191 is IdMsg{str} in the APK table but IntStrMsg
  // {intValue,strValue} in 1.0.482; S2C_192 is IntMsg{it} vs Int2Msg{it1,it2}.
  // Under PROTO_DIR=hot decodeReq yields the new field names, so read both and
  // build the reply with the names the active table expects. Default (APK) path
  // is byte-identical to the pre-M4 behaviour (isHot() false, same objects).
  191: (d, ctx, uuid) => {
    const v = d ? (d.str ?? d.strValue) : undefined;
    if (typeof v !== 'string' || !v) { ctx.ack(191, uuid); return; }
    // r322 Stage 2：191 是**天赋唯一加点入口**（不是只有 leaveMap）。strValue 命中本职业
    // VocationTalentData.id 时走真加点；否则保持原样回显（leaveMap 的 strValue=mapId 走这条）。
    // 加点失败也回显同 id：客户端 talentUpgrade 只做 lv+1，服务器不落库时下轮 S2C_4 会纠正，
    // 但不回包会让 VocationTalentDlgUI 的 upgradeBtn 卡在按下态。
    const p = ctx.player;
    const tid = Number(v);
    const trow = Number.isFinite(tid) && tid > 0 ? talentRow(tid, 1) : undefined;
    if (p && trow && trow.profession === Number(p.vocation)) {
      const r = talentAdd(p, tid);
      if (r.ok) {
        world.save();
        pushTalentAttrs(ctx, p);
        ctx.log(`TALENT UP 191 id=${tid} lv=${r.lv}/${r.maxLv} player=${p.id}`);
      } else {
        ctx.log(`TALENT 191 reject ${r.reason} id=${tid} lv=${r.lv}/${r.maxLv} player=${p.id}`);
        ctx.send(191, { intValue: 0, strValue: v }, -1, uuid);
        return;
      }
    }
    ctx.send(191, { intValue: 0, strValue: v }, 0, uuid);
  },
  192: (d, ctx, uuid) => {
    const v = d ? (d.it ?? d.it1) : undefined;
    if (typeof v !== 'number') { ctx.ack(192, uuid); return; }
    // 重置：按客户端公式扣绑金（2 × max(spent−20,0)，上限 resetTianfu_Cost），把该方案所有节点归零。
    // `nothing-to-reset` 仍回显（spent=0 ⇒ 客户端本来就没有可归零的状态，无漂移风险，且保住历史回显契约）；
    // 扣不起钱等真失败回空 ack，避免「客户端清了、服务端还留着」的错位。
    const p = ctx.player;
    if (p) {
      const r = talentReset(p, v);
      if (r.ok) {
        world.save();
        pushMoneyAll(ctx, p, 0);
        pushTalentAttrs(ctx, p);
        ctx.log(`TALENT RESET 192 ascription=${v} spent=${r.spent} cost=${r.cost} money=${p.money}`);
      } else if (r.reason !== 'nothing-to-reset') {
        ctx.log(`TALENT 192 reject ${r.reason} ascription=${v} cost=${r.cost} money=${p.money}`);
        ctx.ack(192, uuid);
        return;
      } else {
        ctx.log(`TALENT 192 nothing-to-reset ascription=${v}`);
      }
    }
    ctx.send(192, { it1: v, it2: 0 }, 0, uuid);
  },
};

export function registerSkillTalent(deps: SkillTalentDeps): void {
  ackCode = deps.ackCode;
  addItemToBag = deps.addItemToBag;
  consumeItems = deps.consumeItems;
  countItem = deps.countItem;
  ctxsOfPlayer = deps.ctxsOfPlayer;
  hjViewPlayer = deps.hjViewPlayer;
  pushAttrs = deps.pushAttrs;
  pushItemStock = deps.pushItemStock;
  pushMoneyAll = deps.pushMoneyAll;
  scenePeersOf = deps.scenePeersOf;
  world = deps.world;
  registerHandlers(handlers, 'modules/skill_talent.ts');
}

// P5-1：index 仍需调用，文件末尾 export 保持函数声明行逐字不变。
export { loginSkillList };
