// 杂项（B4 平台/活动计划层）的纯类型定义（r344 Batch 9G S7 第 4 组：从 b4misc.ts 原样搬出，零运行时代码）。
//
// 为什么单独成文件：`core/deps.ts` 的 `b4Commit / b4RewardRows` 等字段签名要用 `B4Result`，旧写法让
// core 反向 import 实现文件 `modules/shared/misc/b4misc.ts`。搬完后 core 只依赖纯类型文件；b4misc.ts
// 继续 re-export，既有 import 点（shop/index.ts、shared/recharge/{paymisc,recharge}.ts、auth/index.ts、
// index.ts）零改动。
//
// 约束：本文件只放类型，不放常量/函数（Node 的 type stripping 会把整个文件擦成空模块）。

export interface B4Spend {
  /** 道具 tempId；'money' / 'gold' 是本模块对两种货币钱包的保留标记。 */
  tempId: string;
  count: number;
}

export interface B4Grant {
  tempId: string;
  count: number;
  uuid: string;
}

export interface B4Result {
  ok: boolean;
  /** 回执码：0 成功，-1 失败（接线时直接 ackCode(ctx, id, code, uuid)）。 */
  code: number;
  /** 失败原因，只用于日志与单测，不进回包。 */
  reason?: string;
  /** 回包 body（IntMsg / IdMsg / IntStrMsg / Int2Msg / TanBaoInfo / Int4StrMsg …）；无 resp 的号不给。 */
  payload?: any;
  /** 需要写进 p.* 台账的键值（字符串键，值为计数或标记）。 */
  ledger?: Record<string, number>;
  /** 需要从背包/钱包扣掉的量。 */
  spend?: B4Spend[];
  /** 需要发放的奖励。 */
  grants?: B4Grant[];
  /** 需要直接覆盖到 p.* 的结构化字段（如 tbcFirstCharge / tanbao 状态）。 */
  state?: Record<string, unknown>;
  /** 需要从 p.* 上删除的字段名（如 preHurt 标记）。 */
  clear?: string[];
  /** 附带布尔标记，便于单测与日志。 */
  flags?: Record<string, boolean>;
  /** 需要原样转发出去的推送（1651 复用 lunzhi 的 65x）。 */
  pushes?: Array<{ id: number; body: unknown }>;
}
