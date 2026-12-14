// 集中式 msgId -> handler 注册表（Stage 0 只搭骨架，尚无模块注册）。
//
// 为什么要这一层：index.ts 现在用一个 1000+ 项的对象字面量 `const handlers` 分发，
// 搬模块时最怕「新文件注册了、旧表忘了删」导致同号双份实现。这里把注册收敛成唯一入口：
// 同一个 msgId 第二次注册直接抛错，Node 在模块求值期就会退出（启动即失败，永远不会半套实现）。
//
// 迁移期约定：
//   1. modules/*.ts 导出 `register(deps: ServerDeps)`，内部只调 `router.on(...)`；
//   2. 每搬完一个模块，从 index.ts 的 handlers 表里删掉同一批 msgId；
//   3. 分发入口先查 router，未命中再回退旧表 —— 两边都不可能有同一号。
import type { Handler, Ctx } from './types.ts';
import { checkSysOpen, sysOpenGateFor, sysOpenActGateFor, checkActWindow, sysOpenDescOf, fubenCheckLvOf, isDamijingMap, isDamijingShopType, talentOpenLvOf } from './sysopen.ts';

/** batch37：开服时间解析（优先 ctx 注入，回落 deps.world.openServerTime()，再回落纯字段）。 */
function openServerTimeOf(ctx: Ctx, p: unknown): number | undefined {
  const c = ctx as unknown as { __openServerTime?: number; world?: { openServerTime?: () => number; data?: { openServerTime?: unknown; players?: Array<{ createdAt?: unknown }> } } };
  if (Number(c.__openServerTime) > 0) return Number(c.__openServerTime);
  try {
    const w = c.world as { openServerTime?: () => number } | undefined;
    if (w && typeof w.openServerTime === 'function') { const v = Number(w.openServerTime()); if (Number.isFinite(v) && v > 0) return v; }
  } catch { /* 无 world 时回落 */ }
  try {
    const d = (c.world as { data?: { openServerTime?: unknown; players?: Array<{ createdAt?: unknown }> } } | undefined)?.data;
    const v = Number(d?.openServerTime);
    if (Number.isFinite(v) && v > 0) return v;
    let best = 0;
    for (const x of d?.players ?? []) { const cv = Number(x?.createdAt); if (Number.isFinite(cv) && cv > 0 && (!best || cv < best)) best = cv; }
    if (best > 0) return best;
  } catch { /* 无 */ }
  void p;
  return undefined;
}

/** batch38：672/673/675/676 共用号按请求 kind 分节判窗（newyearactivity.ts 节映射：kind=1 为签到，其余为兑换/活动）。 */
function actWindowSoOf(msgId: number, data: Record<string, unknown> | null): string {
  const kind = Number((data as { it?: unknown } | null)?.it ?? 1);
  if (msgId === 672 || msgId === 673) return kind === 1 ? 'so_ydqiandao' : 'so_yuandan';
  if (msgId === 675 || msgId === 676) return kind === 1 ? 'so_qrqiandao' : 'so_qrduihuan';
  return sysOpenActGateFor(msgId) ?? '';
}
/** batch36：功能开放门禁包装。映射命中且未达标 => 回负码空体（ctx.push(msgId,null,-1,uuid)，与各域 fail 同形），不进原 handler（不扣费不写档）。 */
/** batch38：`SYSOPEN_BYPASS=1` 时跳过全部 so 门禁（验收/回放专用测试开关，与 ALLOW_TICKETLESS_LOGIN 同类，compose 显式 0）。
 *  验收探针需要「窗外/未达级也能跑通领取链」，门禁行为本身由 batch36/37/38 三个专测文件（关旁路）覆盖，不进生产路径。 */
function wrapGate(msgId: number, handler: Handler): Handler {
  if (process.env.SYSOPEN_BYPASS === '1') return handler;
  const soId = msgId === 226 ? undefined : sysOpenGateFor(msgId);
  const actSo = msgId === 226 ? undefined : sysOpenActGateFor(msgId);
  const is226 = msgId === 226;
  if (!soId && !actSo && !is226) return handler;
  return (data: Record<string, unknown> | null, ctx: Ctx, uuid: number) => {
    const p = ctx.player;
    // batch37：710 取消分支（type=1）放行清理，不被 so 级误拦（取消≠进入）。
    const is710Cancel = msgId === 710 && Number((data as { type?: unknown } | null)?.type ?? 0) === 1;
    // batch38：422 双用途——主线任务提交（非 TH 日常 id 走任务提交发奖）不受 so_meirirenwu=10 拦；仅 TH 前缀日常领取受门禁。
    const is422MainTask = msgId === 422 && !String((data as { str?: unknown } | null)?.str ?? '').startsWith('TH');
    // 主线提交（is422MainTask）直接放行：行级任务态由 handler 自校，不属 so_meirirenwu 日常域。
    if (p && !is710Cancel && !is422MainTask) {
      const ost = openServerTimeOf(ctx, p);
      const effSo = is226 ? (isDamijingShopType((data as { it1?: unknown } | null)?.it1) ? 'so_damijingshangdian' : null) : soId;
      let ok = effSo ? checkSysOpen(p, effSo, ost) : true;
      if (ok && actSo) {
        const wso = actWindowSoOf(msgId, data);
        if (!checkActWindow(wso, p, Date.now(), ost)) ok = false;
      }
      // 副本建房/匹配：另校本副本 FubenConfig checkLv（mapId 取请求字段，回落玩家当前图）
      if (ok && soId === 'so_fuben') {
        const mapId = String((data as { mapId?: unknown } | null)?.mapId ?? p.mapId ?? '');
        const need = fubenCheckLvOf(mapId);
        if (need > 0 && Number(p.lv) < need) ok = false;
      }
      // batch37：702/710 团本入口另校本图 checkLv（普通团本图走 so_teamfuben=40，本图行级再拦）
      if (ok && soId === 'so_teamfuben') {
        const mapId = String((data as { mapId?: unknown } | null)?.mapId ?? p.mapId ?? '');
        const need = fubenCheckLvOf(mapId);
        if (need > 0 && Number(p.lv) < need) ok = false;
      }
      // batch37：302 大秘境图建房改判 so_damijing=60（普通图仍走 so_fuben=10+checkLv）
      if (ok && soId === 'so_fuben' && (msgId === 302)) {
        const mapId = String((data as { mapId?: unknown } | null)?.mapId ?? p.mapId ?? '');
        if (isDamijingMap(mapId) && !checkSysOpen(p, 'so_damijing', ost)) ok = false;
      }
      // batch37：190 页签级（TalentOpenData openLv 逐页硬拦；so_tianfu=9 已在上拦截）
      if (ok && msgId === 190) {
        const asc = Number((data as { it?: unknown } | null)?.it);
        if (Number.isFinite(asc)) {
          const need = talentOpenLvOf(Number((p as { vocation?: unknown }).vocation) || 0, asc);
          if (need > 0 && Number(p.lv) < need) ok = false;
          if (need === 0 && asc > 0) {
            // 未知 ascription：不拦（保持 leaveMap 回显历史契约），已开页由 handler 落库。
          }
        }
      }
      if (!ok) {
        ctx.log(`SYSOPEN DENY C2S_${msgId} ${p.name} lv=${p.lv} gate=${actSo ?? effSo ?? soId} desc=${sysOpenDescOf(actSo ?? effSo ?? soId ?? '')}`);
        ctx.push(msgId, null, -1, uuid);
        return;
      }
    }
    handler(data, ctx, uuid);
  };
}

export interface RouteEntry {
  msgId: number;
  handler: Handler;
  /** 注册来源（`modules/guild.ts` 之类），重复注册报错时用来定位是谁抢了号。 */
  origin: string;
}

const routes = new Map<number, RouteEntry>();

function assertMsgId(msgId: number): void {
  if (!Number.isInteger(msgId) || msgId <= 0) {
    throw new Error(`[router] illegal msgId: ${String(msgId)} (must be a positive integer)`);
  }
}

/** 注册一个 handler。msgId 重复注册 = 迁移事故，必须当场终止启动。 */
export function registerHandler(msgId: number, handler: Handler, origin = '<anonymous>'): void {
  assertMsgId(msgId);
  if (typeof handler !== 'function') {
    throw new Error(`[router] handler for C2S_${msgId} from ${origin} is not a function`);
  }
  const prev = routes.get(msgId);
  if (prev) {
    throw new Error(`[router] duplicate handler for C2S_${msgId}: first ${prev.origin}, again ${origin}`);
  }
  routes.set(msgId, { msgId, handler: wrapGate(msgId, handler), origin });
}

/** 批量注册（模块导出 `Record<number, Handler>` 时用）。origin 会带上级表键，便于定位。 */
export function registerHandlers(table: Record<number, Handler>, origin: string): void {
  for (const [key, fn] of Object.entries(table)) {
    registerHandler(Number(key), fn, `${origin}[${key}]`);
  }
}

export function resolveHandler(msgId: number): Handler | undefined {
  return routes.get(msgId)?.handler;
}

export function hasHandler(msgId: number): boolean {
  return routes.has(msgId);
}

export function routerSize(): number {
  return routes.size;
}

export function routerIds(): number[] {
  return [...routes.keys()].sort((a, b) => a - b);
}

/** 对外别名：`router.on(id, fn)` 是约定写法，语义与 registerHandler 完全一致（重复即抛）。 */
export const router = {
  on: registerHandler,
  onAll: registerHandlers,
  get: resolveHandler,
  has: hasHandler,
  size: routerSize,
  ids: routerIds,
};
