/**
 * 第 r350 Batch 13B：万圣夜入侵 / 伙伴镜像族（1.0.486 新号 2164–2170）。
 *
 * 证据全部取自 /workspace/.tmp/r274/client-486 的单行 System.register 解包文件，按字符 offset 标注：
 *
 *   2164 S2C ArenaRankInfo（msgmap resp=ArenaRankInfo，req 无类型）
 *        WYWEveRankDlg.ts @1762 addEvent(C2S_2164, dealMsg_2164) / @1920 读 e.myRank / @1952 读 e.arenaRankPlayer；
 *        WYWEveRuQinDlg.ts @3875 addEvent(S2C_2164, onShowTopThree) / @4222 onShowTopThree 取 e.arenaRankPlayer。
 *        客户端 refresh() 发 sendMsg(C2S_2164,null)（无回调），所以服务端按请求号回 2164 即可。
 *        2162 入图（join）由万圣夜活动模块实现，本文件不注册 2162，避免 router 同号重复抛错。
 *
 *   2165 S2C NianShouSettleMsg{damage:int64, items:ItemInfo[], closeTime:int32}
 *        486 全量 1444 个模块里 S2C_2165 只在 MessageProto.ts @70652 的枚举出现，没有任何 addEvent/消费者；
 *        WYWEveReliveDlg.ts 全文（3311 字符）也没有 2165 引用（任务说明里的消费者按 inferred 记录，不作事实）。
 *        故本文件只导出构造/推送函数供 BOSS 死亡/离开接线，不注册空 handler。
 *        单位沿用同构的 751 NianShouSettleMsg：FubenReward5Dlg.ts @1729 判 closeTime>0 / @1934
 *        直接 timerComp.startTimer(t.closeTime)，即 closeTime 是**剩余毫秒**，items 是 ItemInfo 数组。
 *
 *   2166 S2C NianShouMapMsg{hpRate, closeTime}（msgmap resp=NianShouMapMsg，req 无类型）
 *        FubenView.ts @4220 把 S2C_2166 放进 startTimeMsgIds；@8449 onMapStartTime：
 *          this.timer.startTimer(e.closeTime,-1,!0)  → closeTime 直接喂 TimerComp，单位是**毫秒**；
 *          且 "fwlkqx001" == this.mapId 时 onShowBossWave(0,{it:e.hpRate})（@8585）——
 *          该图上 hpRate 字段被客户端当**波次号**用（onShowBossWave @15646 写 currentWave、第 N 波文案）；
 *          波次上限 = WYWEveManager.getWaveCount() @5887（读 WYWBossWaveData 最后一行 wave）。
 *        FubenView.ts @12124 case 30（special=30）发 C2S_2166 拉取本帧。
 *        本地没有 WYWBossWaveData 官方配置：hpRate 固定 1（单波）是**本地设计值·非官方还原**；
 *        closeTime 用本模块 30 分钟窗口的剩余毫秒，同样是本地设计值。
 *
 *   2167 C2S IntMsg{it:3} → S2C MzTeam
 *        WYWEveRuQinDlg.ts @7969 sendMsgCallBack(C2S_2167,{it:3})；回调 code==0 时把返回的 MzTeam
 *        直接当 roomData 传给 FubenRoomDlg（@8044 客户端自己写 t.mapId="fwlkqx001"）。
 *        MzTeam 协议只有 playerInfo/leaderId/time/mzId（proto/hot/schema.json），没有 mapId 字段；
 *        本模块载荷额外带的 mapId 只服务本地直调/行为测试，编码时会被 coerce 丢弃，客户端也不依赖它。
 *        队伍态复用 fuben_room/fubenroom.ts 的 mzTeamPayload/mzAdd，leaderId=自己、playerInfo 含自己与伙伴。
 *
 *   2168 C2S Int2StrMsg{strValue:伙伴id, intValue:5, intValue2:方案} → S2C MzTeam
 *        LikeDaoYingMapManager.ts @979 WYW 分支 msgId=C2S_2168、playerNum=5；
 *        FubenHuobanItem.ts @4975/@5055 发包体正是 {strValue, intValue:playerNum, intValue2:skillIndex}，
 *        回调只判 code==0；FubenRoomDlg.ts @3502 把 S2C_2168 列入 teamUpdate_msg，@5242 只取 playerInfo 刷列表。
 *
 *   2169 C2S IntStrMsg{strValue:伙伴id, intValue:5} → S2C MzTeam
 *        LikeDaoYingMapManager.ts @3392 WYW 分支 C2S_2169；FubenRoomDlg.ts 离队按钮发 {strValue,intValue:5}，
 *        并监听 S2C_2169（@3502/@5242）刷新列表。
 *
 *   2170 C2S IntStrMsg{strValue:伙伴id, intValue:方案} → 无 resp（msgmap resp 为空）
 *        LikeDaoYingMapManager.ts @3535 WYW 分支 C2S_2170；FubenHuobanItem.ts @6299 切方案用
 *        sendMsgCallBack(callback 里判 code)，因此服务端只能 ack（body 必须是 null，不能构造响应体）。
 *        方案序号复用 fubenroom.setProgramIndex，与 1788/1790 同口径。
 *
 * 冻结边界：年兽 751、跨服 42/43 已有实现一律不碰；这里只新增 2164–2170。
 */
import { registerHandlers } from '../../core/router.ts';
import type { ServerDeps } from '../../core/deps.ts';
import type { Ctx, Handler } from '../../core/types.ts';
import type { PlayerRecord } from '../../core/store.ts';
import { viewPlayerOf, zhanliOf } from '../../core/playerview.ts';
import { mzAdd, mzRemove, mzTeamPayload, setProgramIndex } from '../fuben_room/fubenroom.ts';

type WywCombatDeps = Pick<ServerDeps, 'ackCode'>;

let ackCode = null as unknown as WywCombatDeps['ackCode'];

/** 万圣夜入侵地图 id（客户端 WYWEveRuQinDlg.ts @8044 写死同值）。 */
const WYW_MAP_ID = 'fwlkqx001';

/** 单场窗口 30 分钟（沿用 shared/fuben/copyscene.ts EVENT_WINDOW_MS 口径；本地设计值·非官方还原）。 */
const WYW_WINDOW_MS = 30 * 60 * 1000;

/** 本场入侵关闭时间（毫秒）。本地没有 WYWBossWaveData/活动表，按首次请求起 30 分钟。 */
let wywCloseAt = 0;

/** 2165 记录的伤害台账（key=玩家 id；2164 排行读它，避免依赖未落库的字段）。 */
const damageByPlayer = new Map<string, number>();

function closeAtOf(now = Date.now()): number {
  if (wywCloseAt <= now) wywCloseAt = now + WYW_WINDOW_MS;
  return wywCloseAt;
}

/** 测试/活动复位用：清空本地时间窗与伤害台账。 */
export function wywCombatReset(): void {
  wywCloseAt = 0;
  damageByPlayer.clear();
}

/**
 * 2165 结算载荷。damage 非负有限、items 数组才有效；closeTime 是剩余毫秒（同 751）。
 * items 只裁剪不查 ItemData：BOSS 掉落表在仓库外，由接线方传真实 ItemInfo。
 */
export function wywCombatSettlePayload(
  damage: number,
  items: Record<string, unknown>[],
  closeTimeMs = 0,
): Record<string, unknown> | null {
  if (!Number.isFinite(damage) || Number(damage) < 0) return null;
  if (!Array.isArray(items)) return null;
  return {
    damage: Math.floor(Number(damage)),
    items: items.slice(0, 12).map((it) => ({ ...it })),
    closeTime: Math.max(0, Math.floor(Number(closeTimeMs) || 0)),
  };
}

/** 记录本次入侵伤害（2164 排行用）。 */
export function wywCombatRecordDamage(p: PlayerRecord | null | undefined, damage: number): void {
  if (!p || !Number.isFinite(damage) || damage < 0) return;
  damageByPlayer.set(String(p.id), Math.floor(Number(damage)));
}

/**
 * 2165 结算推送：由入侵 BOSS 死亡/离开触发。
 * 返回 false 时调用方不应再发其它结算帧（参数不合法）；成功时 ctx.send(2165, NianShouSettleMsg)。
 */
export function wywCombatPushSettle(
  ctx: Ctx,
  p: PlayerRecord | null | undefined,
  damage: number,
  items: Record<string, unknown>[],
  closeTimeMs = 0,
): boolean {
  const body = wywCombatSettlePayload(damage, items, closeTimeMs);
  if (!body) return false;
  wywCombatRecordDamage(p, damage);
  ctx.push(2165, body, 0, 0);
  return true;
}

/** 2166 地图帧：closeTime 毫秒，hpRate 在 fwlkqx001 上是波次号（见文件头）。 */
export function wywCombatMapPayload(now = Date.now()): { hpRate: number; closeTime: number } {
  return { hpRate: 1, closeTime: Math.max(1000, closeAtOf(now) - now) };
}

/** 2164 排行载荷：自己 + 两个确定性机器人（分数是本地设计值·非官方还原）。 */
export function wywCombatRankPayload(p: PlayerRecord, now = Date.now()): Record<string, unknown> {
  const closeMs = Math.max(0, closeAtOf(now) - now);
  const kills = Math.max(0, Math.trunc(Number(p.wyweve?.kill ?? 0) || 0));
  const score = damageByPlayer.get(String(p.id)) ?? kills * 1000;
  const self = {
    id: p.id,
    name: p.name,
    lv: p.lv,
    fight: zhanliOf(p),
    score,
    isRobot: 0,
    rank: 1,
    curTouxinag: '',
    curChenghao: '',
    playerInfo: viewPlayerOf(p),
    vocation: p.vocation ?? 1,
    serverId: 's1',
    fan: 0,
    tbcLv: 0,
    curTouXiangKuang: '',
    hurtString: String(closeMs),
  };
  // 本地设计值·非官方还原：只用于排行榜有可渲染的多行，不是官方样本数值。
  const robots = [
    { name: '夜巡人', lv: 120, score: Math.max(score + 5000, 12000) },
    { name: '南瓜灯', lv: 110, score: Math.max(score + 2000, 8000) },
  ].map((r, i) => ({
    id: 'wyw-robot-' + (i + 1),
    name: r.name,
    lv: r.lv,
    // batch63：机器人（isRobot=1，无装备数据）按基础斜率估算，非真实玩家战力，保留公式。
    fight: 1000 + r.lv * 20,
    score: r.score,
    isRobot: 1,
    rank: i + 1,
    curTouxinag: '',
    curChenghao: '',
    playerInfo: null,
    vocation: (i % 5) + 1,
    serverId: 's1',
    fan: 0,
    tbcLv: 0,
    curTouXiangKuang: '',
    hurtString: String(closeMs),
  }));
  const list = [self as Record<string, unknown>, ...robots]
    .sort((a, b) => Number(b.score) - Number(a.score))
    .map((r, i) => ({ ...r, rank: i + 1 }));
  const myRank = (list.find((r) => r.id === p.id)?.rank as number | undefined) ?? 0;
  return { arenaRankPlayer: list, myRank, myScore: score, maxRank: 100 };
}

/**
 * MzTeam 载荷：协议没有 mapId 字段（proto/hot MzTeam = playerInfo/leaderId/time/mzId），
 * 客户端在回调里自己写 t.mapId="fwlkqx001"（WYWEveRuQinDlg.ts @8044），因此这里绝不附 mapId——
 * 附了会被编码层 coerce 丢弃，smoke 的 proto-drop 门禁会判红（Batch 13A 实测）。
 */
export function wywCombatMzPayload(p: PlayerRecord): Record<string, unknown> {
  return { ...mzTeamPayload(p) };
}

const handlers: Record<number, Handler> = {
  // 2164 万圣夜伤害榜（客户端 sendMsg 无回调，按请求号回 ArenaRankInfo）
  2164: (_d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 2164, -1, uuid);
    ctx.send(2164, wywCombatRankPayload(p), 0, uuid);
    ctx.log('WYW 2164 rank ' + p.name);
  },
  // 2166 入侵地图帧（FubenView special=30 进入后拉取；closeTime 毫秒、hpRate=波次）
  2166: (_d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 2166, -1, uuid);
    ctx.send(2166, wywCombatMapPayload(), 0, uuid);
    ctx.log('WYW 2166 map ' + p.name);
  },
  // 2167 打开伙伴镜像木桩房：IntMsg{it:3} → MzTeam
  2167: (_d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 2167, -1, uuid);
    ctx.send(2167, wywCombatMzPayload(p), 0, uuid);
    ctx.log('WYW 2167 mz open ' + p.name);
  },
  // 2168 加伙伴：Int2StrMsg{strValue:伙伴id, intValue:5, intValue2:方案} → MzTeam
  2168: (d, ctx, uuid) => {
    const p = ctx.player;
    const gid = String(d?.strValue ?? '');
    if (!p || !gid) return ctx.send(2168, null, -1, uuid);
    const ok = mzAdd(p, gid);
    if (ok && Number(d?.intValue2 ?? 0)) setProgramIndex(p.id, gid, Number(d.intValue2));
    if (!ok) return ctx.send(2168, null, -1, uuid);
    ctx.send(2168, wywCombatMzPayload(p), 0, uuid);
    ctx.log('WYW 2168 add ' + p.name + ' hb=' + gid + ' ok=' + (ok ? 1 : 0));
  },
  // 2169 移除伙伴：IntStrMsg{strValue:伙伴id, intValue:5} → MzTeam
  2169: (d, ctx, uuid) => {
    const p = ctx.player;
    const gid = String(d?.strValue ?? '');
    if (!p || !gid) return ctx.send(2169, null, -1, uuid);
    const ok = mzRemove(p, gid);
    if (!ok) return ctx.send(2169, null, -1, uuid);
    ctx.send(2169, wywCombatMzPayload(p), 0, uuid);
    ctx.log('WYW 2169 del ' + p.name + ' hb=' + gid + ' ok=' + (ok ? 1 : 0));
  },
  // 2170 切伙伴方案：IntStrMsg{strValue:伙伴id, intValue:方案} → 无 resp（ack-only）
  2170: (d, ctx, uuid) => {
    const p = ctx.player;
    const gid = String(d?.strValue ?? '');
    if (!p || !gid) return ackCode(ctx, 2170, -1, uuid);
    setProgramIndex(p.id, gid, Number(d?.intValue ?? 1));
    ackCode(ctx, 2170, 0, uuid);
    ctx.log('WYW 2170 skill ' + p.name + ' ' + gid);
  },
};

export function registerWywCombat(deps: WywCombatDeps): void {
  ackCode = deps.ackCode;
  registerHandlers(handlers, 'modules/activity/wywecombat.ts');
}
