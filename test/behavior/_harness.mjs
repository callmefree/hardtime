// test/behavior/_harness.mjs —— 行为测试公共壳（Batch 7B / P4 第二片）
//
// 目的：把「读 server/src 源码文本做字面量断言」的探针改写成「注册模块 → 从路由表取 handler →
// 假 deps/假 ctx 驱动 → 断言真实下发帧」。本文件只提供夹具，不含任何业务断言。
//
// 依赖方向：测试从 modules/* 的 registerXxx(deps) 入口注册（与 index.ts 的启动顺序一致），
// deps 用 Proxy 兜底（未显式提供的字段返回 no-op 函数），因此不需要起服、不写存档。
import { existsSync } from 'node:fs';

/** server/data 是否就绪（CI 的干净树没有游戏数据；需要读配置表的行为测试据此 skip）。 */
export const HAS_DATA = existsSync(new URL('../../server/data/config/RechargeData.txt', import.meta.url));

/** 记录帧的假 Ctx。send/push/ack/ackCode 的语义与 server/src/index.ts 的 Ctx 保持一致：
 *  - send(id, body, code, uuid)：带体帧；
 *  - push(id, body, code, uuid)：推送帧（负码走这里，body 必须是 null）；
 *  - ack(id, uuid)：空体 ack（code=0）；
 *  - ackCode(ctx, id, code, uuid)：code=0 走 ack，否则走 push(id, null, code, uuid)。 */
export function makeCtx(player = null, extra = {}) {
  const frames = [];
  const ctx = {
    ws: {}, connId: 1, accountId: '', player,
    bagsAnswered: new Set(), monsters: new Map(), drops: new Map(),
    px: 50, py: 29, hp: 100, mp: 100, maxHp: 100,
    log: () => {},
    send: (id, body, code = 0, uuid = 0) => { frames.push({ id, body, code, uuid, via: 'send' }); },
    push: (id, body, code = 0, uuid = 0) => { frames.push({ id, body, code, uuid, via: 'push' }); },
    ack: (id, uuid = 0) => { frames.push({ id, body: null, code: 0, uuid, via: 'ack' }); },
    ackCode: (id, code, uuid = 0) => {
      if (code === 0) ctx.ack(id, uuid); else ctx.push(id, null, code, uuid);
    },
    ...extra,
  };
  return { ctx, frames };
}

/** 空世界：只实现 handler 空状态下会碰到的读方法。 */
export function makeWorld(overrides = {}) {
  const players = [];
  return {
    players, data: { players }, guilds: [], auction: [], arena: {},
    allPlayers: () => players,
    byId: () => null,
    byName: () => null,
    save: () => {},
    ...overrides,
  };
}

/** 假 deps：显式字段优先，其余字段返回 no-op（记录调用次数，便于断言「某流水线是否落账」）。 */
export function makeDeps(overrides = {}) {
  const world = overrides.world ?? makeWorld();
  const calls = [];
  const base = {
    world,
    liveCtxs: new Set(),
    // 与 index.ts:5930 的 ackCode 逐字等价
    ackCode: (ctx, msgId, code, uuid = 0) => { if (code === 0) ctx.ack(msgId, uuid); else ctx.push(msgId, null, code, uuid); },
    ...overrides,
  };
  const deps = new Proxy(base, {
    get(t, k) {
      if (k in t) return t[k];
      if (k === 'then') return undefined;
      return (...args) => { calls.push({ key: String(k), args }); return undefined; };
    },
  });
  return { deps, calls, world };
}

/** 最小玩家夹具（只填 handler 空状态分支会读的字段；需要更真实的状态时在用例里覆盖）。 */
export function makePlayer(overrides = {}) {
  return {
    id: 'pmwfpcy8646b', accountId: 'acc-1', name: 'test1', race: 1, lv: 1, exp: 0,
    mapId: 'm1001', px: 100, py: 100, hp: 100, mp: 100,
    money: 0, gold: 0, items: [], skills: [], cards: {}, tasks: [], mails: [],
    ...overrides,
  };
}

/** 断言辅助：取某 id 的负码帧。 */
export function negativeFrames(frames, id) {
  return frames.filter((f) => f.id === id && f.code < 0);
}

/** 断言辅助：取某 id 的成功帧（code=0）。 */
export function okFrames(frames, id) {
  return frames.filter((f) => f.id === id && f.code === 0);
}
