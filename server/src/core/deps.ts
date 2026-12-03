// 服务端共享能力接口（Stage 0 只定义形状，不接线）。
//
// 目标：modules/*.ts 不再直接 import index.ts（那会形成循环），而是由 index.ts 在启动时
// 构造一个 ServerDeps 传进每个模块的 register(deps)。模块内所有「跨模块能力」都从这里取：
//   - world / liveCtxs：存档与在线连接集合；
//   - send / push / ack：单连接回包三件套（rollback 点：转发到 Ctx 上的同名方法）；
//   - pushAttrs / addItems / enterMapAt：属性变更、入包、换图的公共后置动作；
//   - broadcast*：房间/公会/场景的扇出。
//
// 约束：本文件不允许 import 任何 server/src 下的实现文件（只用 import type），否则依赖图会
// 从「modules -> core <- index」退化成「modules <-> index」。
import type { Ctx } from './types.ts';
import type { PlayerRecord, World } from '../store.ts';
import type { RoomState } from '../rooms.ts';

/** 单连接回包/推送/空 ack：等价于 ctx.send / ctx.push / ctx.ack，抽出来是为了模块不依赖 Ctx 类。 */
export interface SendApi {
  send(ctx: Ctx, msgId: number, body: Record<string, unknown> | null, code?: number, uuid?: number): void;
  push(ctx: Ctx, msgId: number, body: Record<string, unknown> | null, code?: number, uuid?: number): void;
  ack(ctx: Ctx, msgId: number, uuid?: number): void;
}

/** 服务端在启动时注入给每个模块的共享能力集合（只增不改语义；新增字段必须同步 index.ts 的构造点）。 */
export interface ServerDeps extends SendApi {
  /** 存档根对象（单例）。模块只调 world.save()/world.byId() 等既有方法，不自己读文件。 */
  world: World;
  /** 在线连接集合（广播扇出用）。只读遍历，增删仍由 index.ts 的连接生命周期管理。 */
  liveCtxs: Set<Ctx>;
  /** 属性下发（S2C_1/2/3 三键 + 昵称等），等价于 index.ts 的 pushAttrs。 */
  pushAttrs(ctx: Ctx, id: string, attrs: { key: number; value: string }[], uuid?: number): void;
  /** 换图/传送统一入口（含场景加入、S2C_201、视野重播等后置动作）。 */
  enterMapAt(ctx: Ctx, mapId: string, x: number, y: number, uuid?: number): void;
  /** 入包：按 tempId 堆叠，返回是否成功（背包满/非法 id 为 false）。 */
  addItems(ctx: Ctx, tempId: string, count: number): boolean;
  /** 入包到 bag 0 并推 S2C_33 入包提示（任务奖励等「立刻可见」场景）。 */
  addItemsBag0(ctx: Ctx, tempId: string, count: number): boolean;
  /** 给单个玩家推当前货币（money/gold/bind 等），uuid 决定是否回显请求号。 */
  pushMoney(ctx: Ctx, p: PlayerRecord, uuid?: number): void;
  /** 房间扇出：房间成员全体推 S2C_303/304 等（index.ts 的 broadcastRoom）。 */
  broadcastRoom(room: RoomState, trigger?: Ctx): void;
  /** 通用扇出：对在线连接集合里满足 filter 的连接各发一帧。 */
  broadcast(msgId: number, body: Record<string, unknown> | null, filter?: (c: Ctx) => boolean): number;
  /** 存档落盘（等价 world.save()；单独列出来是为了模块不直接拿 world 时也能存档）。 */
  save(): void;
}
