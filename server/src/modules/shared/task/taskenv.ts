// 任务环境快照（P5-4 S3：从 index.ts 逐字下沉，供 task / bag_equip / index 三处共用）。
//
// 依赖方向：modules -> core <- index；本文件只 import 类型与 zhanqian 的活跃度口径函数，
// 不 import index.ts。taskEnvOf 的声明行与函数体保持逐字不变，导出用文件末尾 export。
import type { Ctx } from '../../../core/types.ts';
import type { TaskEnv } from './tasks.ts';
import { zqtHydTick } from '../activity/zhanqian.ts';

// ── P5-4 S2/S3：从 index.ts 下沉（逐字搬运，共享依赖经 register 注入）──

/** 第 269 轮：任务进度需要的服务器状态快照（state 类条件用）。
 *  数值全部取自服务端权威数据：背包/身上的道具、等级、副本通关记录、战备活跃度。 */
function taskEnvOf(ctx: Ctx): TaskEnv {
  const p = ctx.player;
  const bag = new Map<string, number>();
  for (const it of p?.items ?? []) {
    const k = String(it.tempId);
    bag.set(k, (bag.get(k) ?? 0) + Number(it.count ?? 1));
  }
  return {
    bagCountOf: (tempId) => bag.get(String(tempId)) ?? 0,
    level: Number(p?.lv ?? 0),
    fubenClearCount: (mapId) => Number(p?.fubenClears?.[String(mapId)] ?? 0),
    hydCount: zqtHydTick(p, Date.now()),
  };
}

export { taskEnvOf };
