// 公会魔塔（Mota）域的纯类型定义（r344 Batch 9G S7 第 2 组：从 mota.ts 原样搬出，零运行时代码）。
//
// 为什么单独成文件：`core/deps.ts` 的 `motaStateOf` 字段签名要用 `MotaState`，旧写法让 core 反向
// import 实现文件 `modules/shared/guild/mota.ts`。搬完后 core 只依赖纯类型文件；mota.ts 继续
// re-export，既有 import 点零改动。
//
// 约束：本文件只放类型，不放常量/函数（Node 的 type stripping 会把整个文件擦成空模块）。

export interface MotaState {
  guildId: string;
  phase: number;
  phaseEndsAt: number;
  guildSign: boolean;
  signPlayers: string[];
  ceng: number;
  guildScore: number;
  kills: Map<string, number>;
  collected: string[];
  matchCount: number;
  /** 第 170 轮：已批准入队的名册（上限 motaMaxTeam()，客户端按 5 人一车切页） */
  roster: string[];
  /** 第 170 轮：申请自动同意开关（C2S_1413 落档，1403.isAutoAgree 回显） */
  autoAgree: number;
}
