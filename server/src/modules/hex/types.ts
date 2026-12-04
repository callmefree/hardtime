// 幻境战场（Hex）域的纯类型定义（r344 Batch 9G S7 第 5 组：从 hexfield.ts 原样搬出，零运行时代码）。
//
// 为什么单独成文件：`core/store.ts` 的 `PlayerRecord.hexfield?: HexSave` 要用它，旧写法让 core 反向
// import 实现文件 `modules/hex/hexfield.ts`。搬完后 core 只依赖纯类型文件；hexfield.ts 继续 re-export，
// 既有 import 点零改动。`HexPhase` 不跨域，仍留在实现文件里。
//
// 约束：本文件只放类型，不放常量/函数（Node 的 type stripping 会把整个文件擦成空模块）。

export interface HexMark {
  markId: string;
  buildId: string;
  markText: string;
  markColor: string;
  buildX: number;
  buildY: number;
}

export interface HexSave {
  deathCount?: number;
  /** 复活结束时刻（毫秒时间戳，0 = 不需要复活） */
  reliveEndTime?: number;
  curTili?: number;
  /** 上次体力结算时刻（毫秒），用于本地 regen */
  tiliAt?: number;
  /** 非 0 = 已淘汰（客户端弹 HexTaoTaiDlg） */
  order?: number;
  /** 撤退次数 */
  exitCount?: number;
  /** 布阵列表（Int2StrMsg：intValue2 位置，strValue 伙伴/队伍 id） */
  buzhen?: { intValue: number; strValue: string }[];
  /** 已选技能 id（GuildMineSkill.mySkills） */
  mySkills?: string[];
  /** 可选技能槽（GuildMineSkill.skillInfos；isChange 1 时客户端显示「更换」按钮） */
  skillInfos?: { skillId: string; isChange: number }[];
  skillRefTime?: string;
  marks?: HexMark[];
  markSeq?: number;
  battle?: { type?: number; buildingId?: string; teamId?: string; endTime?: number };
  /** 第 134 轮：行军队伍台账（1993 路径点 / 1997 加速 CD），语义见 server/src/hexmove.ts */
  team?: { id?: string; points?: { x: number; y: number }[]; moveSpeed?: number; startBuildId?: string; speedUpCD?: number };
  /** 第 134 轮：布阵台账（1996 保存的伙伴 + 技能/魔能方案序号），1994.buzhenList 由它派生 */
  buzhenTeam?: { playerId: string; skillIdx: number; nomengIdx: number }[];
  /** 第 135 轮：建筑血量台账（buildingId -> curHp），1988/2003 下发前先读它 */
  buildHp?: Record<string, number>;
  /** 第 135 轮：建筑归属台账（buildingId -> guildId），攻破后易主写这里 */
  buildOwner?: Record<string, string>;
}
