// 托管（TuoGuan）域的纯类型定义（r344 Batch 9G S7：从 tuoguanstate.ts 原样搬出，零运行时代码）。
//
// 为什么单独成文件：`core/deps.ts` 的 `gjRunOf` / `gjSettle` 字段签名要用 `GjRun`，旧写法让 core 反向
// import 实现文件 `modules/tuoguan/tuoguanstate.ts`（破坏「modules -> core <- index」的依赖方向）。
// 搬完后 core 只依赖纯类型文件；实现文件继续 re-export，既有 import 点零改动。
//
// 约束：本文件只放类型，不放常量/函数（Node 的 type stripping 会把整个文件擦成空模块）。

export type GjState = 0 | 1 | 2;

export interface GjLog {
  /** `TuoGuanNoticeData.id`（1..25） */
  type: number;
  /** 406 的 `log` 原文：`HH:MM:SS@arg1@arg2…` */
  log: string;
}

export interface GjStats {
  money: number;
  exp: number;
  monsterNum: number;
  bossNum: number;
}

export interface GjBeforeMap {
  mapId: string;
  x: number;
  y: number;
}

export interface GjRun {
  state: GjState;
  /** 本次托管开始毫秒（= 404.startTime 的来源）；state=0 时为 0 */
  startMs: number;
  /** state=2 时写：结束毫秒（手动停止 = now；上限/离线到期 = startMs+capMs） */
  endMs?: number;
  /** 开托管所在图（state=1 时 = 404.mapId / guajiSet.mapId）；state=2 时置空（官服省略） */
  mapId?: string;
  /** = 404.beforeMap（托管前所在地） */
  beforeMap?: GjBeforeMap;
  /** 本次上限毫秒（robotBossFreeTime + 特权 + 加时）* 3600000 */
  capMs?: number;
  /** 累计收益（= 407 末值；state=2 时冻结） */
  stats?: GjStats;
  /** tempId -> count 聚合（= 404.items 来源，仅台账） */
  loot?: Record<string, number>;
  /** 最近战报环形缓冲（≤100，与 406 下发内容同源） */
  logs?: GjLog[];
}
