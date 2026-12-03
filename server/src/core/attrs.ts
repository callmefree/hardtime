// 属性 id 常量表（客户端 NetAttConst.ts 对齐）。
//
// Stage 1 / Batch 1：从 index.ts 原样抽出（纯常量，无逻辑改动），供 index.ts 与 modules/*.ts 共用；
// 这样模块不必为了一个常量去 import index.ts（会形成循环依赖）。
/** Attribute ids understood by PlayerData.updateAttr (client-js/NetAttConst.ts). */
export const ATT = {
  lv: 20000, exp: 20006, maxExp: 20007,
  money: 10001, gold: 10003,
  maxHp: 18, maxMp: 23, currHp: 24, currMp: 25,
  // 战士的蓝球读的是「怒气上限」net_nuQi=19，分子仍是 currMp=25；不发 19 就除 0 → Infinity%
  nuQi: 19,
  speed: 32, name: 5013, x: 5001, y: 5002,
  // net_dead：客户端靠它播死亡/复活（NetAttConst: net_dead=5011）
  dead: 5011,
} as const;
