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
import type { Handler } from './types.ts';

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
  routes.set(msgId, { msgId, handler, origin });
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
