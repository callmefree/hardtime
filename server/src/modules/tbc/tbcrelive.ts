/**
 * 第 261 轮：TBC 阵亡复活面板（1501/1502 与 1791/1792，roadmap 族 tbc-relive）。
 *
 * 客户端取证（client-hot/NetClient.ts 尾部 netFun 表）：
 *   1501 → `showDlg(TBCEveReliveDlg, {data: t, id: 'tbceve'})`，且 `curMapId.includes('jq1001')` 时不弹；
 *   1791 → 同一面板，但 `id: 'worldboss'`。两条都是纯 S2C（msgmap 只有 resp、没有 req）。
 *   `TBCEveReliveDlg.refresh(t)`：
 *     txtShow = t.data.strValue2 + SCRIPTFANYI002004（" 击杀了你"，ScriptFanYiData.txt:1921）
 *     id=='worldboss' 时额外显示 num_Txt = SCRIPTFANYI002005（"本次造成伤害："，:1922）+ t.data.strValue3
 *     MapConfig[curMapId].rules 为空则立刻 closeDlg ⇒ 本服 143/166 张图 rules="0;1"，不构成阻塞
 *     10 秒后自动 onExitClick；点按钮同样走 onExitClick ⇒ `LikeDaoYingMapManager.getFuBenDieExitMsgId(id)`：
 *       'tbceve' → C2S_1502；'worldboss' → C2S_1792（两条都无 req/resp 类型 ⇒ 只能回 code 帧或走 201 回包）
 *
 * 口径（R5：可推导的官方语义 + 本地设计值必须标注）：
 *   - 字段语义是官方的：strValue2=击杀者名、strValue3=本次伤害、strValue1=地图 id（客户端不用，便于日志排查）。
 *   - **触发地图是本地设计值·非官方还原**：官方没给「哪些图属于 TBC 活动」的映射表，本服取
 *     `TBCConstData.huodongfuben` 的三张活动副本（S_f1019/S_f1020/S_f1021，第 259 轮已可玩）→ 'tbceve'；
 *     `shiJieBossData.mapId`（fns005 暗影之战）→ 'worldboss'（worldboss.ts 的 sjRow 同一真源）。
 *   - 两条面板都只在热更表存在（proto/hot/msgmap.json resp 1501/1791 = Str3Msg；老表两号皆无）⇒ 调用方 isHot() 门控。
 */
import { isActFuBen } from '../shared/activity/actfuben.ts';
import { sjRow } from '../shared/combat/worldboss.ts';

/** 面板种类：'tbceve' = TBC 活动副本阵亡；'worldboss' = TBC 世界 Boss 阵亡。 */
export type TbReliveKind = 'tbceve' | 'worldboss';

/** 每种面板的协议号：push = 服务端下发（Str3Msg），exit = 客户端「离开」按钮（无载荷 C2S）。 */
export const TB_RELIVE_IDS: Record<TbReliveKind, { push: number; exit: number }> = {
  tbceve: { push: 1501, exit: 1502 },
  worldboss: { push: 1791, exit: 1792 },
};

/** TBC 阵亡面板的包体（proto/hot/gamepb.proto:2961 Str3Msg 的 strValue1/2/3）。 */
export interface TbReliveBody {
  strValue1: string;
  strValue2: string;
  strValue3: string;
}

let sjMapCache: string | null = null;

/** TBC 世界 Boss 的地图 id（shiJieBossData.mapId，缺省 fns005），惰性读表。 */
export function tbWorldBossMap(): string {
  if (sjMapCache === null) sjMapCache = String(sjRow().mapId ?? '').trim();
  return sjMapCache;
}

/**
 * 该地图阵亡时该弹哪种面板；两种都不是返回 null（调用方回落到通用 953 复活变强面板）。
 * 判定顺序：先世界 Boss 图（更具体），再活动副本三图。
 */
export function tbReliveKindOf(mapId: string): TbReliveKind | null {
  const id = String(mapId ?? '').trim();
  if (!id) return null;
  const sj = tbWorldBossMap();
  if (sj && id === sj) return 'worldboss';
  if (isActFuBen(id)) return 'tbceve';
  return null;
}

/**
 * 面板包体：击杀者名写 strValue2（客户端拼「<名> 击杀了你」），伤害写 strValue3；
 * strValue1 放地图 id 只用于服务端日志/排障（客户端不读）。伤害为 0 或负数时按 0 处理，避免客户端显示负数。
 */
export function tbReliveBody(mapId: string, killer: string, damage: number): TbReliveBody {
  const name = String(killer ?? '').trim();
  const dmg = Math.max(0, Math.round(Number(damage) || 0));
  return {
    strValue1: String(mapId ?? ''),
    strValue2: name || '环境伤害',
    strValue3: String(dmg),
  };
}