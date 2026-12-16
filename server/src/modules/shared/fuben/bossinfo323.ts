// batch47：副本目标列表红点（323 BossInfo）的单一真源。
//
// 客户端证据（client-hot/FubenView.ts:1:8656 / FubenManager.ts:1:8460）：目标列表每行的宝箱图标上
// 那个「!」= RedDot.forcedShow(getBossIsFirstKill(mapId,tId)==1)，读的是 323/792 写进
// PlayerData.bossInfoData 的 BossInfo.firstKill —— **不是** 321 的 boxCount，也不是「箱子开没开」。
// 0=无首杀记录、1=可领（亮 !）、>1=已领（灭）。开箱只把 free 置 0，firstKill 仍为 1，
// 所以「开完箱 ! 还在」是正常态；要熄灭必须 324 领奖成功后服务端推 323 把 firstKill 置 2。
//
// 口径（batch33 官服 f1001 实测 seq27520/28530）：未击杀 0/1；击杀未开箱 1/1；开箱 1/0；已领首杀 2/0。

export interface BossInfo323Row {
  bossId: string;
  firstKill: number;
  free: number;
  freeEveryDay: number;
}

export interface BossInfo323Input {
  bosses: string[];
  /** 本图已死 boss（ctx.monsters 里 dead=true 的 tId） */
  dead: Set<string>;
  /** 本图已开箱的 boss（场景 bossBoxes 里 opened=true 的 bossId） */
  opened: Set<string>;
  /** 已领首杀（claimed / firstKillPaid / 当日 firstKillDoneDay 三闸归一） */
  paid: Set<string>;
}

/** 323 的 bossInfo 行：纯函数，combat_scene（Boss 死/开箱/321 请求）与 fuben_room（324 领奖）共用。 */
export function buildBossInfo323(input: BossInfo323Input): BossInfo323Row[] {
  return input.bosses.map((bossId) => {
    if (input.paid.has(bossId)) return { bossId, firstKill: 2, free: 0, freeEveryDay: 0 };
    if (input.opened.has(bossId)) return { bossId, firstKill: 1, free: 0, freeEveryDay: 0 };
    if (input.dead.has(bossId)) return { bossId, firstKill: 1, free: 1, freeEveryDay: 0 };
    return { bossId, firstKill: 0, free: 1, freeEveryDay: 0 };
  });
}
