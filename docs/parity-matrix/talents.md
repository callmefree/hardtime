# Module 2：天赋与战斗效果 语义对齐矩阵（talents）

> 生成日期：2026-12-11 | 基线 HEAD：`ec59670` | 真源：`client-hot-486/` + `proto/hot/` + `server/data/config/` | 只读审计（未修改 `server/src/`）
> 工具基线：`tools/audit/proto-index.mjs`（域内 140 个协议条目，对应 `INDEX.md` 132 C2S / 136 S2C 口径）、`ack-only.mjs`（15 个疑似只回话）、`table-consume.mjs`（HEAD 重扫）
> 线上存档样本：`/workspace/.tmp/batch26a/world-live-copy.json`（18 名角色，共学习 41 个独立天赋 ID）

## 1. 审计范围与 `table-consume.mjs` HEAD 重扫摘要

- **覆盖范围**：`talent_combat` 域全部协议（去重 139 个，含跨模块双归属 `199/1300`）、`VocationTalentData`（433 个天赋 / 1369 行 / 86 种 `skillEffect`）、`BuffData`（1841 行）、`SkillData`（3300 行）、`TrapData`（263 行）、`GuildUltBuffData` / `MTLongBuffData`，以及线上 18 名角色实际已学的 41 个天赋。
- **`table-consume.mjs --client client-hot-486`（HEAD `ec59670` 实跑）**：
  - 全仓追踪 1719 字段（已消费 641 / 未消费 1078；规则字段 1627，已消费 629 / 未消费 998；枚举类 34 字段共 417 值，已处理 165 / 未处理 252）。
  - 模块二相关表共 199 字段（未消费规则字段 143）。
  - **`VocationTalentData.skillEffect`（86 种值）源码实核结果**：**6 FULL / 5 PARTIAL / 75 NONE**（`table-consume.mjs` 字面量正则计为 11 handled / 75 unhandled，恰对应源码 `computeTalentBonus` 解析的 11 个键；但源码核查发现其中 5 个键只写入 `TalentBonus` 闲置字段、战斗链路零消费，故实际 FULL 为 6 个，且 `critPromoteSkill` 存在加到 `critDamagePromote` 的语义错位）。
- **与 `batch23k`（2026-12-10 粗查）口径差异说明**：
  1. `23k` 报告「约 12 种处理 / 约 223 个天赋完全无效」为正则初筛口径；HEAD 逐行核查 `talent.ts:331-365` + `bonus.ts:351-360` + `combat_scene/index.ts:2426-2492` 确认为 **11 种解析（6 种真正进战斗链 FULL + 5 种闲置 PARTIAL）+ 75 种未解析 NONE**。
  2. `23g`（`4cbeacd`）已补完术士 `25019` 灵魂榨取（`lhzq.ts:1-103` + `talent.ts:300` + `combat_scene/index.ts:2492` + `index.ts:1741`），本次复核确认 **IMPL**（唯一边界：10% 转化率为 `inferred`）。
  3. 结合线上存档统计，41 个玩家已学天赋当前现状为 **18 IMPL / 3 PARTIAL / 20 NONE**（详见第 2 节）。

---

## 2. 线上玩家已学天赋现状总览（41 个，按已学角色数降序）

| 天赋 ID | 职业 | 名称 | 已学角色数 | 已学角色（等级:天赋级） | `skillEffect` | 服务端现状 | 状态 |
|---|---|---|---:|---|---|---|---|
| 16000 | 圣骑士 | 强化神圣盾击 | 2 | 夜雨飘雪(lv60:t3), 圣光啊(lv14:t3) | `damagePromote,0.1` | `bonus.ts:351`→`combat_scene/index.ts:2489` | IMPL |
| 16001 | 圣骑士 | 坚定不移 | 2 | 夜雨飘雪(lv60:t5), 圣光啊(lv14:t5) | (空) | `talent.ts:258-301`（`PASSIVE_STAT_TALENTS`） | IMPL |
| 16002 | 圣骑士 | 强化圣印 | 2 | 夜雨飘雪(lv60:t4), 圣光啊(lv14:t2) | `triggerSkillPromote,60003#0.02` | `talent.ts`→`combat_scene/index.ts:tryWzsyProc`（`60003` 触发率 30%+增量） | IMPL |
| 16006 | 圣骑士 | 强化圣焰 | 2 | 夜雨飘雪(lv60:t3), 圣光啊(lv14:t3) | `damagePromote,0.1` | `bonus.ts:351`→`combat_scene/index.ts:2489` | IMPL |
| 16003 | 圣骑士 | 圣光裁决 | 1 | 夜雨飘雪(lv60:t3) | `addBuffRandom,sgcj#0.06;buffTime,sgcj#10000;skillFaliConsumeWeaken,60017#1` | `sgcj` 期间 `60017` 蓝耗降 100%（`skillmp.ts` + `S2C_116`）；刷新 60017 CD 仅见 `desc` 未配 `skillEffect` 拆列 | IMPL |
| 16004 | 圣骑士 | 正义之怒 | 1 | 夜雨飘雪(lv60:t2) | (空) | `60006` `zynhPose` 激活期间通用按 `desc` 加成（lv1 +10%/-10%，lv2 +15%/-15%） | IMPL |
| 16005 | 圣骑士 | 强化庇护光环 | 1 | 夜雨飘雪(lv60:t3) | `buffEffectPromote,bhghxg#0.1` | 全仓无解析 | NONE |
| 16007 | 圣骑士 | 强化光耀审判 | 1 | 夜雨飘雪(lv60:t3) | `damagePromote,0.1` | `bonus.ts:351`→`combat_scene/index.ts:2489` | IMPL |
| 16008 | 圣骑士 | 正义降临 | 1 | 夜雨飘雪(lv60:t2) | `cd,-5000` | `bonus.ts:352`→`skillcd.ts:106` | IMPL |
| 16009 | 圣骑士 | 强化公正之锤 | 1 | 夜雨飘雪(lv60:t3) | `critPromote,0.05` | `bonus.ts:353`→`combat_scene/index.ts:2483` | IMPL |
| 16010 | 圣骑士 | 圣神之力 | 1 | 夜雨飘雪(lv60:t2) | `buffTimePro,shengdun#1500` | 全仓无解析 | NONE |
| 16011 | 圣骑士 | 罪恶惩治 | 1 | 夜雨飘雪(lv60:t3) | `critTriggerSkillRandom,0.1#60021` | `combat_scene/index.ts` CRIT→`scClearByBaseId`+`S2C_115` | IMPL |
| 16012 | 圣骑士 | 神火 | 1 | 夜雨飘雪(lv60:t2) | `buffTime,60004#1000` | 全仓无解析 | NONE |
| 16013 | 圣骑士 | 圣光护佑 | 1 | 夜雨飘雪(lv60:t2) | `buffEffectPromote,lllb#0.1;addBuffRandom,lllb#1` | `60007` 施放触发 `lllb`→`BUFF_STAT_RULES` 减伤 | IMPL |
| 16014 | 圣骑士 | 天使召唤 | 1 | 夜雨飘雪(lv60:t2) | `targetAdd,1` | `TalentSkillMod.targetAdd` → `60021` AOE 目标上限裁剪 +1/+2 | IMPL |
| 16015 | 圣骑士 | 强化愤怒之剑 | 1 | 夜雨飘雪(lv60:t3) | `damagePromote,0.1` | `bonus.ts:351`→`combat_scene/index.ts:2489` | IMPL |
| 16016 | 圣骑士 | 神圣守护 | 1 | 夜雨飘雪(lv60:t2) | `buffEffectPromote,lumang#0.05;addBuffRandom,lumang#1` | `60012` 触发 `lumang`→己方减伤近似（inferred） | IMPL |
| 16017 | 圣骑士 | 天使降临 | 1 | 夜雨飘雪(lv60:t3) | `damagePromote,0.1` | `bonus.ts:351`→`combat_scene/index.ts:2489` | IMPL |
| 16018 | 圣骑士 | 守护形态 | 1 | 夜雨飘雪(lv60:t2) | `cd,-15000;buffEffectPromote,wle#0#0#0.05#0.05` | `cd` 生效（`skillcd.ts:106`），`buffEffectPromote` 缺 | PARTIAL |
| 16019 | 圣骑士 | 正义审判 | 1 | 夜雨飘雪(lv60:t5) | `buffEffectPromote,wstkzysp#0.04#1#0.2;buffTime,wstkzysp2#8000` | 两键均无解析（伤害转护盾缺） | NONE |
| 16020 | 圣骑士 | 大十字军 | 1 | 夜雨飘雪(lv60:t3) | (空) | `talent.ts:258-301`（`PASSIVE_STAT_TALENTS`） | IMPL |
| 25000 | 术士 | 强化灵魂之箭 | 1 | 奈何桥(lv60:t3) | `damagePromote,0.1` | `bonus.ts:351`→`combat_scene/index.ts:2489` | IMPL |
| 25001 | 术士 | 强化地狱烈焰 | 1 | 奈何桥(lv60:t3) | `damagePromote,0.1` | `bonus.ts:351`→`combat_scene/index.ts:2489` | IMPL |
| 25002 | 术士 | 强化灵魂之火 | 1 | 奈何桥(lv60:t3) | `damagePromote,0.1` | `bonus.ts:351`→`combat_scene/index.ts:2489` | IMPL |
| 25005 | 术士 | 强化恶魔 | 1 | 奈何桥(lv60:t2) | (空) | `talent.ts:258-301`（`PASSIVE_STAT_TALENTS`） | IMPL |
| 25006 | 术士 | 走火入魔 | 1 | 奈何桥(lv60:t3) | `critDamagePromote,0.1` | `bonus.ts:354`→`combat_scene/index.ts:2485` | IMPL |
| 25007 | 术士 | 强化吸取灵魂 | 1 | 奈何桥(lv60:t2) | `damagePromote,0.1` | `bonus.ts:351`→`combat_scene/index.ts:2489` | IMPL |
| 25008 | 术士 | 强化古尔丹之手 | 1 | 奈何桥(lv60:t3) | `damagePromote,0.05;addBuffRandom,emzh#0.4` | `damagePromote`+`addBuffRandom emzh`（`S2C_112`）生效 | IMPL |
| 25009 | 术士 | 恶魔之躯 | 1 | 奈何桥(lv60:t2) | `addBuffRandom,emzq#1;buffEffectPromote,emzq#0.4` | 召唤物增伤与 buff 均缺 | NONE |
| 25010 | 术士 | 灵魂暴击 | 1 | 奈何桥(lv60:t3) | `critAddBuff,emzh#0.33` | `combat_scene/index.ts` CRIT→`pushBuff emzh`（`S2C_112`） | IMPL |
| 25011 | 术士 | 强化邪犬 | 1 | 奈何桥(lv60:t3) | `buffEffectPromote,xqBuff#0.05` | 召唤物增伤缺 | NONE |
| 25012 | 术士 | 恶魔之怒 | 1 | 奈何桥(lv60:t3) | `critDamagePromote,0.05` | `bonus.ts:354`→`combat_scene/index.ts:2485` | IMPL |
| 25013 | 术士 | 怨毒召唤 | 1 | 奈何桥(lv60:t5) | `buffEffectPromote,xgBuff#0.05` | 召唤物增伤缺 | NONE |
| 25015 | 术士 | 迅捷邪犬 | 1 | 奈何桥(lv60:t3) | `buffEffectPromote,xqBuff#0#0.05` | `summon.ts` 邪犬攻速缩短 `intervalMs`（26b+26d 验证） | IMPL |
| 25016 | 术士 | 小鬼激励 | 1 | 奈何桥(lv60:t2) | `buffEffectPromote,xgBuff#0#0.05` | `summon.ts` 小鬼 `critRate` 加成（26b+26d 验证） | IMPL |
| 25017 | 术士 | 不灭之体 | 1 | 奈何桥(lv60:t2) | `cd,-15000;buffEffectPromote,bmzy#0.05` | `cd` 生效（`skillcd.ts:106`），`buffEffectPromote` 缺 | PARTIAL |
| 25018 | 术士 | 魔性凶暴 | 1 | 奈何桥(lv60:t2) | (空) | 通用 `desc` 学派增伤解析 `schoolDamagePromote['暗影']`（lv1 +1% / lv2 +2%） | IMPL |
| 25019 | 术士 | 灵魂榨取 | 1 | 奈何桥(lv60:t1) | (空) | `talent.ts:300`+`lhzq.ts:1-103`+`combat_scene/index.ts:2492`+`index.ts:1741` | IMPL |
| 25020 | 术士 | 末日降临 | 1 | 奈何桥(lv60:t1) | `addBuffRandom,mrjl#1;buffEffectPromote,mrjl#0.15;buffTime,mrjl#15000` | `100018` 触发 `mrjl`→`BUFF_STAT_RULES` 急速+15% | IMPL |
| 25021 | 术士 | 恶魔之核 | 1 | 奈何桥(lv60:t5) | `addBuffRandom,emzhDamage#1;buffEffectPromote,emzhDamageXg#0.3;singingSkillClearDamagePromote,0.3` | `emzh` 推 `S2C_114` 免读条+主目标 `+0.3~1.5` 增伤+施放 `100014` 消费 `emzh`；`emzhDamageXg` 20 码溅射待抓包拆列 | IMPL |
| 25022 | 术士 | 魔化 | 1 | 奈何桥(lv60:t9) | (空) | `talent.ts:258-301`（`PASSIVE_STAT_TALENTS`） | IMPL |

---

## 3. 缺陷矩阵（TC-001 ~ TC-030）

| Defect ID | 协议号 / 效果键 | 缺陷类型 | 优先级 | 已学角色数 | 客户端证据（文件:符号:≤200字片段） | 服务端现状（文件:行号） | 修复方案摘要 | 存档影响 | 冻结/决策依据 | 状态 |
|---|---|---|---|---:|---|---|---|---|---|---|
| TC-001 | `skillEffect: buffEffectPromote` | 表驱动效果覆盖 | P0 | 2（13天赋） | `client-hot-486/SkillManager.ts:getSkillAttrChangeValue`: 仅消费纯数字 `skillEffect`，`buffEffectPromote` 含 `#` 由服务端权威结算（`bhghxg/wle/bumiejuexin_ss/emzq/xqBuff/xgBuff` 等） | `talent.ts:346-354`、`core/bonus.ts:130-198`、`core/skillbuff.ts:218-399`、`summon.ts:62-286`、`combat_scene/index.ts`、`index.ts` 已全量接入（解析全部 135 条 `buffEffectPromote` 并驱动属性/伤害/减伤/召唤物；`addBuffRandom`/`critAddBuff` 触发型 buff 依赖 TC-002/TC-005，其中 `25009` 恶魔之躯召唤物增伤已先行在 `summon.ts` 生效） | `TalentBonus.buffEffectPromote` + `BUFF_STAT_RULES` + `resolveExtendedSkillBuff` + `summon.ts` 通用消费 | 否（读现有 `p.talents` 实时重算） | `batch26b` 修复并经 `b26b-talent-buff.test.mjs` + 全门禁验证；`addBuffRandom`/`critAddBuff` 触发链拆归 TC-002/TC-005 | FIXED_VERIFIED (batch26b) |
| TC-002 | `skillEffect: addBuffRandom` | 表驱动效果覆盖 + 状态机 | P0 | 2（7天赋） | `client-hot-486/SkillManager.ts:getSkillAttrChangeValue`: 含 `#` 参数客户端不消费，由服务端权威结算；`BuffManager._updateBuff` 消费 `S2C_112` | `talent.ts`、`bonus.ts`、`skillbuff.ts`（`byId`/`BUFF_STAT_RULES`）、`combat_scene/index.ts` 已接入带 `skillId` 的全部 63 个天赋（命中后按概率+26b 时长挂 buff 并推 `S2C_112`，`lllb/mrjl/lumang` 等走 `activeBuffBonusOf`）；3 个无 `skillId` 被动天赋（`3009/3012/11016`）与 `6010 addBuffRandomblzh` 拼写变体、怪物 DoT/控制后续机制拆列边界 | `TalentBonus.skills[].addBuffRandom` + `applyTriggeredBuff` + `pushBuff` | 否（读现有 `p.talents` 实时重算） | `batch26c` 修复并经 `b26c-talent-triggers.test.mjs` + 全门禁验证；无 `skillId` 触发源拆列 | FIXED_VERIFIED (batch26c) |
| TC-003 | `skillEffect: buffTime` / `buffTimePro` | 表驱动效果覆盖 | P0 | 2（5天赋） | `client-hot-486/VocationTalentData.txt` + `BuffManager._updateBuff`: 客户端信任服务端 `S2C_112.letfTime`；`buffTime` 48 条（46 条覆盖天赋 buff 时长、2 条延长 `60004/20022` 持续时间）+ `buffTimePro` 7 条（延长 buff 时长） | `talent.ts:355-370`、`core/skillbuff.ts:253-284`（`applyBuffDurationTalent`/`buffWireTimings`）、`trapdotrun.ts:119-140`（`60004` 圣焰延长）已接入；`16003` 等需 `addBuffRandom` 触发的 buff 依赖 TC-002 接入触发点后消费 | `TalentBonus.buffTime`/`buffTimePro` + `applyBuffDurationTalent` + `dotAdd` 延长时长 | 否（读现有 `p.talents` 实时重算） | `batch26b` 修复并经 `b26b-talent-buff.test.mjs`（`16010/16003/16012`）验证；触发器侧拆归 TC-002 | FIXED_VERIFIED (batch26b) |
| TC-004 | `skillEffect: triggerSkillPromote` | 表驱动效果覆盖 | P0 | 2（1天赋:`16002`） | `client-hot-486/VocationTalentData.txt`: `16002` 强化圣印 `triggerSkillPromote,60003#0.02`（王者圣印触发率+2%）；`SkillNetworkManager.useSkillResp` 按 `source=2` 处理被动触发伤害帧 | `talent.ts` 解析 `triggerSkillPromote`（覆盖 `60003` 与 `10026`），`combat_scene/index.ts:tryWzsyProc` 接入 `wzsy` 激活时 30%+`triggerSkillPromote` 触发 `60003` 额外神圣伤害（`S2C_111 source=2`）；`1020` 血之气息需怪物【流血】DoT tick 触发 `10026` 压迫（流血 DoT 未实装，拆列边界） | `TalentBonus.skills[].triggerSkillPromote` + `tryWzsyProc` | 否（读现有 `p.talents` 实时重算） | `batch26c` 修复并经 `b26c-talent-triggers.test.mjs` + 全门禁验证；`1020/10026` 流血 DoT 触发拆列 | FIXED_VERIFIED (batch26c) |
| TC-005 | `skillEffect: critAddBuff` / `critTriggerSkillRandom` | 表驱动效果覆盖 + 联动 | P1 | 1（2天赋:`16011/25010`） | `client-hot-486/CDManager.ts:resetCd` / `NetClient.ts:S2C_115` / `BuffManager._updateBuff`: `S2C_115` 清指定技能 CD，`S2C_112` 挂 buff（`emzh` 带 `buffSkill=100014` 推优先队列） | `talent.ts` 通用解析 `critAddBuff`（24 天赋）与 `critTriggerSkillRandom`（`16011`/`9006`），`combat_scene/index.ts` CRIT 分支命中后执行挂 buff（`S2C_112`）及 `scClearByBaseId`+`S2C_115` 清 CD；`5011 critAddBuff2` 连续暴击计数拆列边界 | CRIT 分支触发 `critAddBuff` + `critTriggerSkillRandom`（`scClearByBaseId` + `S2C_115`） | 否（读现有 `p.talents` 实时重算） | `batch26c` 修复并经 `b26c-talent-triggers.test.mjs`（`25010/16011`）+ 全门禁验证 | FIXED_VERIFIED (batch26c) |
| TC-006 | `skillEffect: targetAdd` | 表驱动效果覆盖 | P1 | 1（1天赋:`16014`） | `client-hot-486/SkillNetworkManager.ts` + `SkillControl.ts:getRangeTarget`: `T2/T3/T4/T5` 按 `mainAttrScopePars[4]` 基础目标数 + `getSkillAttrChangeValue(id,"targetAdd")` 截取 `targetList` | `core/bonus.ts`+`talent.ts` 解析 `targetAdd`（`16014/3011`）；`core/skillbuff.ts` 解析 `SkillRow.baseTargetMax`；`combat_scene/index.ts` 对 AOE 目标上限裁剪 | 解析 `targetAdd` + `baseTargetMax` 并裁剪目标上限 | 否（读现有 `p.talents` 实时重算） | `batch26d` 修复并经 `b26d-talent-effects.test.mjs` + 全门禁验证 | FIXED_VERIFIED (batch26d) |
| TC-007 | `skillEffect: skillFaliConsumeWeaken` | 校验与扣减 + 表驱动 | P1 | 1（1天赋:`16003`） | `client-hot-486/VocationTalentData.txt` + `NetClient.ts:S2C_116` + `SkillManager.ts:onExpendChanged`: `16003` 触发 `sgcj` 持续 10s 使 `60017` 蓝耗降 100%（`BuffData.sgcj` `deleteMode=0` 不提前消） | `core/bonus.ts`+`talent.ts` 绑定同行 `addBuffRandom/critAddBuff` 到 `buffSkillFaliWeaken`（`sgcj->60017#1`、`sgyd->30008#1`）；`skillmp.ts:effectiveSkillMpCost` + `combat_scene/index.ts` 扣蓝减免并推 `S2C_116`；`index.ts` 到期清理 `116` | `buffSkillFaliWeaken` + `effectiveSkillMpCost` + `S2C_116` | 否（读现有 `p.talents` 实时重算） | `batch26d` 修复并经 `b26d-talent-effects.test.mjs` + 全门禁验证；`16003` desc「刷新 60017 CD」未配 `skillEffect` 拆列 | FIXED_VERIFIED (batch26d) |
| TC-008 | `skillEffect: singingSkillClearDamagePromote` | 表驱动效果覆盖 + 数值 | P1 | 1（1天赋:`25021`） | `client-hot-486/NetClient.ts:S2C_114` + `SkillManager.ts:onSingAttrChanged/getCastingTime` + `AttackerEffectStrategies.ts`: `S2C_114` 使 `100014` 瞬发，`startSing=1` 后紧接 `startSing=0` 结算 | `talent.ts` 解析 `singingSkillClearDamagePromote`；`combat_scene/index.ts` 触发 `emzh` 推 `S2C_114`、`startSing!==1` 结算时增伤 `0.3~1.5` 并 `removeBuff(ctx,'emzh')`+推 `S2C_114 strValue2='1'`；`emzhDamageXg` 20码4目标溅射缺抓包帧形未做 | `singingSkillClearDamagePromote` + `S2C_114` + `removeBuff('emzh')` | 否（读现有 `p.talents` 实时重算） | `batch26d` 修复并经 `b26d-talent-effects.test.mjs` + 全门禁验证；`emzhDamageXg` 溅射拆列 | FIXED_VERIFIED (batch26d) |
| TC-009 | 无 `skillEffect` 专属机制天赋（`16004/25015/25016/25018/25020`） | 表驱动效果覆盖 | P1 | 1（5天赋） | `client-hot-486/VocationTalentData.txt` + `BuffData.txt`: `16004`(`60006 zynhPose` 额外+10%/15%减伤与-10%/15%伤，`sqsPose` 互斥)；`25018`(暗影增伤+1%/2%)；`25015/25016/25020` 实有 `skillEffect` | `skillbuff.ts` 修复 `resolveExtendedSkillBuff` 放行永久姿态、补 `zynhPose/ssyzPose` 与 `conditionalBuffMod`；`index.ts` 补同 `channel` 互斥；`talent.ts` 通用 `desc` 解析学派增伤 `schoolDamagePromote` 与姿态 `conditionalBuffMod`；`combat_scene/index.ts` 计入 `dmgSchool` 增伤 | 通用 `desc` 学派/姿态解析 + `zynhPose`/`channel` 互斥 + `summon.ts`/`mrjl` | 否（读现有 `p.talents` 实时重算） | `batch26d` 修复并经 `b26d-talent-effects.test.mjs` + 全门禁验证；`60006` 6倍仇恨/暗影增伤客户端无对应面板属性拆列 | FIXED_VERIFIED (batch26d) |
| TC-010 | `curePromote / critCurePromote / consumNuqi / consumNuqiRate / hitPromote` | 字段消费（只解析未消费） | P2 | 0 | `client-hot-486/VocationTalentData.txt`: `8010/8020` 治疗增效、`1006/1010` 减怒气、`6002` 加命中 | `bonus.ts` 已写入 `TalentBonus`；`combat_scene/index.ts` 111 施法接 `consumNuqiRate/consumNuqi/hitPromote`（`skillmp.ts:skillExpendOf/skillSpendOf` 按 expend 类型分流，怒气=max(0,round(amount*(1+rate))+flat)，命中折减闪避门槛下限0） | 111 扣费/命中判定读 `castSm` 三字段（`curePromote/critCurePromote` 无治疗结算通道拆列） | 否 | 客户端仅 `consumNuqiRate` 真消费（`SkillConditionChecker.checkExpend`）；`consumNuqi` 按 1010 desc 绝对点数；治疗双字段服务端无结算通道未臆造 | FIXED_VERIFIED (batch26g) |
| TC-011 | `critPromoteSkill` 错位 + 其余 63 种 `skillEffect` | 数值公式 + 表驱动覆盖 | P2 | 0 | `client-hot-486/VocationTalentData.txt`: `1009` `critPromoteSkill,0.05#10005\|10020\|10026` 及 `singTime` 等 63 键 | `talent.ts` 原将 `critPromoteSkill` 全量进 `critDamagePromote`；86 种 `skillEffect` 全量分类：9 客户端公式消费、0 纯展示、其余无客户端引用（服务端权威或未实现） | 按行 `desc` 分流：含「暴击率」→`critPromote`（24011），否则→`critDamagePromote`（1009 暴伤） | 否 | 1009 desc 暴伤正确；24011 desc 暴率+同行暴伤列双正确；其余未消费键按批拆列 | FIXED_VERIFIED (batch26g) |
| TC-012 | `189` | 状态机与持久化（纯回显） | P1 | 全角色 | `client-hot-486/NetClient.ts:netFun[S2C_189]`→`SkillManager.skillAutoOrHandChange`: 写 `skillInfo[].type` 并刷 `autoSkillList` | `bag_equip/index.ts` 原仅回显 | `189` 已落 `p.skills[].type`（0=手动/1=自动）+`world.save()`，未学 id 空 ack 不落盘；`playerview.skillListOf` 透传（缺省 1）重登保持 | 否（兼容缺省自动） | 客户端语义静态锚定完整（intValue 0/1 与 type==1 自动互证） | FIXED_VERIFIED (batch26f) |
| TC-013 | `1562, 1563` | 配置与常量（ID 错配） | P1 | 全角色(战团) | `client-hot-486/ZhanTuanManager.ts:updateAttrList`→`collectCardAttrs`: 按 `ids` 查 `ZhanTuanAttrData.getData(t)`（主键 `11/12/...`）；`ZhanTuanAttrsView.ts:getAttrCfg` 查 `.Group` 并发 `C2S_1563{str:uuid}` | `server/src/modules/guild/zhantuan.ts` 原用 `ZT_CARD_IDS=['zt-card-1'..]` 占位 | 已切为读取 `ZhanTuanAttrData.txt` 按职业生成卡片（`11..16` 等）并兼容迁移旧 `zt-card-*` 存档（保留 `status=2`），新增 `ztCardAttrBonuses` 汇总加成 | 是（`zt-card-1..3` 迁移至本职业主键） | `combatstat.ts` 暂不叠加卡片加成以防影响既有标定 | FIXED_VERIFIED (batch26e) |
| TC-014 | `2077, 2078` | 校验与扣减 + 表驱动 | P1 | 拥有神器角色 | `client-hot-486/ShenQiManager.ts` + `ShenQiTalentDlg.ts`: 读 `ShenqiTalentData.txt`（`precondition`/`preCondType`/`needLv`/`needPoint`/`maxLv`/`cost`/`ignore`）与 `ShenqiConstantData.resetTalentCost`（`10004,100`） | `server/src/modules/bag_equip/shenqi.ts` 原读错表 `shengZhuSkillData` 且 `2077/2078` 零校验 | `shenqi.ts` 改读 `ShenqiTalentData.txt`，`sqTalentUpgradeCheck` 补齐激活/等级/`needPoint`/前置/可用点数校验，`sqTalentResetCheck` 校验已点>0 并扣 `10004,100`；不满足拒绝且不扣 | 否（旧 `12001001` 超领点不收回，dry-run 列明） | `ShenqiTalentData.txt` 仅配点数 `cost=1` 无道具消耗 | FIXED_VERIFIED (batch26e) |
| TC-015 | `2071, 2085, 2086` | 配置与常量（表名错配） | P1 | 拥有神器角色 | `client-hot-486/ShenQiPiFuDlg.ts` + `ShenQiManager.ts`: 读 `ShenqiPiFuData.txt`（`SQPI11001..`），`2086` 消耗 `itemid` 激活，`2085` 穿戴/卸下（默认 `unlock=0`） | `server/src/modules/bag_equip/shenqi.ts` 原错读 `PiFuData.txt`（`PFID*`）且 `2085/2086` 不区分激活消耗 | `shenqi.ts` 改读 `ShenqiPiFuData.txt`，`sqMigrateState` 迁移 `hl_*`/`PFID*` 至 `SQPI*` 默认皮肤；`2086` 校验并扣 `itemid`（`consumeItems`），`2085` 仅限已解锁皮肤穿戴/卸下 | 是（`hl_001:PFID0001` → `10001:SQPI11001`） | 静态证据链完整，无需等抓包 | FIXED_VERIFIED (batch26e) |
| TC-016 | `1491, 1492` | 数值口径反转 + 校验缺失 | P1 | TBC 玩法角色 | `client-hot-486/TBCEveManager.ts:dealMsg_1491`: 用 `enterCount>0` 点亮参战红点（=剩余次数） | `tbc.ts` 原回 `st.enter`（已用，语义反转）；`1492` 无上限校验 | `1491` 改为 `max(0, killNianShowCount - st.enter)`（同构 `2161`）；`tbcNianEnter` 超限回 -1 不累加，`activity 1492` 超限 `ackCode -1` | 否 | 上限常量 `killNianShowCount=1` 已查表锚定；客户端双拦截口径一致 | FIXED_VERIFIED (batch26f) |
| TC-017 | `2075` | 字段消费 + 校验与扣减 | P2 | 拥有神器角色 | `client-hot-486/ShenQiJiChengDlg.ts:onBtnClick`: `attIndex->intValue/intValue2/intValue3` 至少一项 1；`moneyCost.init(i[2],i[1])`，`i=inheritCost.value[quality-1]`（目标核品质）；`ShenQiCoreSelDlg:refresh` 右侧筛选 `t.realIds==i.realIds && 0==isEquipped` | `server/src/modules/bag_equip/index.ts` + `shenqi.ts` 原丢弃 `attIndex` 且未扣 `inheritCost` | `sqJiCheng` 消费 `attIndex[3]` 定向继承（选中段取目标核区间，未选中沿用源核，新核 `shenqiCoreInherit` 落盘）、同 `realIds`/任一已穿戴/已锁定/绑金不足拒绝；`2075` 按目标品质段经 `bsSpend` 扣 `10002` 并推 `S2C_15` | 否（新核区间覆盖懒迁移，老档无覆盖回落表首行） | 费用段按表头序号匹配（`1,10002,1000` 段头=1 非 quality）；`bigAttr/coreAttr` 方向未取证保持表首行 | FIXED_VERIFIED (batch26h) |
| TC-018 | `2020` | 数值公式与边界 | P2 | 六边形玩法 | `client-hot-486/HexSkillSelectDlg.ts`: 传当前 3 技能做刷新请求 | `server/src/modules/guild/index.ts` + `hexfield.ts` 将客户端传的「当前三技能」当 absolute `avoid` 与 `skillInfos` 叠加，可滤空候选池 | `hexfield.ts:hexChangeSkill` 三级避让：客户端三元组+其余两槽合并排除 cur，滤空时依次放客户端组/其余槽、恒保 !=cur（绝不回落 cur）；`guild/index.ts:2020` 透传不变 | 否 | 静态逻辑边界清晰 | FIXED_VERIFIED (batch26i) |
| TC-019 | `2191` | 校验与扣减 | P2 | 战团成员 | `client-hot-486/ZhanTuanTalentDlgUI.ts:onUpgradeBtnClick`+`buildPointTip`；`ZhanTuanManager.ts:RemainTalentPoint/AllTalentPointUsed`（总点=`net_zhantuan_talent_point=20092`，`accountPointMax/usePointMax=20`） | `server/src/modules/guild/zhantuan.ts` 原 `ztUpgradeTalent` 载入 `needPoint` 却不校验，可越权点满；`progress.ts` 20092 恒 0 | `ztUpgradeTalent` 校验 `needPoint`（系内已投）/总剩余/系上限/`accountPointMax`，`ztTalentTotalOf` clamp 上限；`fullParamAttrsOf` 下发 20092 | 否（`talentTotal` 缺省 0，老档需发点后可点；已超投存档不截断仅拦新增） | 总点来源无官服发放样本（本地 `zhantuan.talentTotal` 台账），发放渠道待抓包 | FIXED_VERIFIED (batch26h) |
| TC-020 | `1818` | 状态机与持久化 | P2 | 公会终极Boss | `client-hot-486/GuildUltBossBuffDlg.ts`: `i.nextId` 存在才发 `C2S_1818{str:i.id}`，`levelUpCost[0]=[10004,绑钻]`（当前档行） | `server/src/modules/guild/index.ts` + `guildult.ts` 原扣 `p.gold` 后无 `world.save()`，且 `ultStates` 为进程内 Map 不入存档（同构 `1638` 已修） | `ultBuffUp` 写 `guild.ultBuff`（`store.ts` 类型+`ultStateOf` 懒水合，rechain 后同公会共享）、`1818` 成功补 `world.save()` 并推 `1817` | 否（内存态转存档，缺省懒建） | 与 `1638` 同构遗漏，静态明确；`claimed/log` 一并落盘 | FIXED_VERIFIED (batch26h) |
| TC-021 | `2073, 2081, 2087` | 校验与扣减 | P2 | 拥有神器角色 | `client-hot-486/ShenQiTipView.ts:lockToggle`（`C2S_2088`）；`ShenQiDecDlg/ShenQiCoreDec:onGetDecCoreItems`: `0==isEquipped&&0==isLock` 才进分解候选；Tips 中锁定与穿戴并存 | `server/src/modules/bag_equip/shenqi.ts:sqCoreDecompose` 原不查锁定/穿戴，`2081/2087` 可删已锁定/已穿戴核 | `sqCoreDecompose` 已锁定/已穿戴拒绝（`code=-1`，不发奖不删核）；`2073` 已锁定仍可穿戴（锁定只禁分解） | 否 | 客户端候选过滤静态锚定锁定禁分解+穿戴禁分解，无需等抓包 | FIXED_VERIFIED (batch26h) |
| TC-022 | `217` | 字段消费（硬编码 0） | P2 | TBC 玩法角色 | `client-hot-486/NetClient.ts:netFun[S2C_217]`: 读 `strValue2` 展示跨服等级经验加成 | `server/src/modules/fuben_room/index.ts` `tbcLv` 硬编码 `0`，`strValue2` 恒 `0` | `fuben_room/index.ts:217` 改读真实 `p.tbcLv`（缺省 0），`ffKuafuExpHint` 门槛/加成口径不变；TBC 等级本身无本地发放台账（恒缺省 0）拆列待抓包 | 否 | 若 TBC 跨服属冻结边界则转 FROZEN | FIXED_VERIFIED (batch26i) |
| TC-023 | `1783, 2005, 2053, 2080` | 联动推送 / 无服务端 / 空 ack | P2 | 0 | `LikeDaoYingMapManager`(听`1783`)、`HexMiningBattleGameUI`(发`2005`)、`FubenThrowDlg`(发`2053`)、`ShenQiBagDlg`(发`2080`) | `1783/2005/2080` 全仓 0 命中；`2053` 在 `fuben_room/index.ts` 纯 `ctx.ack` 无效果帧 | 1783 与 1787 共用 `sjJoin` 并推 1782；2005 记 `exitCount` 回空 ack；2080 回空 ack 并推排序后 2079（`sqCorePayload` 品质降序）；2053 恒空 ack 不扣道具（无台账，效果拆列待抓包） | 否 | 缺官服真值锚点 | FIXED_VERIFIED (batch26i) |
| TC-024 | `1149, 1906, 201, 2079` | 死帧 / 写副作用 / 边界 | P3 | 全角色 | `1149` 仅 proto 注册；`KaoRouResultDlg` 消费 `1906`；`201` 传送；`ShenQiCoreDlg` 消费 `2079` | `combat_scene/index.ts:1488`(`1149` 死帧)、`kaorou.ts:436`(`1906` 查询写 `s.logs.unshift`)、`index.ts:3086`(`201` `x>0` 误判 `0`)、`2079` 重复推 | batch26j：删 `1149` handler（486 双零+官服双零，仅 MessageProto 枚举/resp 登记；`captures/traffic-*` 的 1149 是本服 check-battlefront 探针自产流量，经 `CAPTURED_EXEMPT` 注明豁免）；`krFightPayload` 去写副作用（`krChallenge` 落账不变，1906/1918 只读）；`enterMapAt` 坐标改 `>=0`（0 合法、NaN/负数仍回落默认点）；2079 复核无双推（2074 实测一帧，2082 单行追加不算重复）并以单帧断言回归钉 | 否 | `2079`「重复推」在现代码不可复现，属审计误计 2082 或旧版已修，报告留痕 | FIXED_VERIFIED (batch26j) |
| TC-025 | `1120, 1121, 941` | 配置与常量（固定桩） | P3 | 0 | `GuildBattleItem.ts` 消费 `1120/1121`；`HuanjingManager.ts` 消费 `941` | `guildwar.ts:535-557` 固定三段日期与 `s1/s2/s3`；`gm/mainmanager.ts:37-51` `941` 恒 `one/three/five=1` | batch26j：1120 按相位机周期（报名7d+战斗2h+休战24h=GONG 锚点滚动）生成 4 段（进度条分母 4），`currentPhase` 取落段；1121 本服化只报 `s1`（与 1122 serverId 恒空一致，假跨服不再误导选服）；941 按 `p.huanjingPass` 真实通关层下发（952 胜利写档、store 新字段），未解锁 `boxTime=-1`（官服解码样本口径），handler 传 `ctx.player` | 是（941 新增 `huanjingPass` 台账字段，缺省 0 向后兼容） | 1120 周期锚点为本服午夜滚动（官服周期起点无抓包样本，列疑问）；1121 跨服展开待跨服接入 | FIXED_VERIFIED (batch26j)，疑问见报告 |
| TC-026 | `GuildUltBuffData.mainAttr` / `MTLongBuffData.mainAttr` | 表驱动效果覆盖 + 联动 | P1 | 公会成员 | `client-hot-486/GuildUltBuffDlg.ts` / `MTLongBuffDlg.ts`: 读 `mainAttr`（含 `attackStrenRate/magicStrenRate/mingZhongRate/baoJiRate`） | `guildlong/guildult` 原 `attrs:[]` 恒空，Rate 从未进面板 | `glBuffAttrs` 按当前档下发 `1637/1817 attrs`；`guildLongBuffBonus/guildUltBuffBonus` 实时汇总（进程内台账、重启复位），`combatStatsOf/fullCombatAttrsOf` 按 Val 固定叠加 + Rate 放大攻击段、baoJi/mingZhong 进面板键 9/13；`1818` 扣绑钻写内存台账（见 TC-020 拆列） | 需按现有 `glBuffLedger` 实时重算，不改存档结构 | `1818` 持久化仍属 TC-020，本批战力联动已闭环；伤害公式/Boss 伤害（TC-030）未动 | FIXED_VERIFIED (batch26f) |
| TC-027 | `BuffData` 战斗规则字段 | 表驱动效果覆盖 | P2 | 全角色 | `client-hot-486/BuffData.txt`（1841 行）：含 `causeType/deleteMode/cBuffType/pars/attPars/disperseIndex/counter` | `combat_scene/skillbuff.ts:25-211` 仅消费 `skillId/lastTime/buffEffect/icon`，其余规则字段全 0 消费（无叠加/驱散/次数语义） | core/skillbuff.ts 解析 counter/count/disperseIndex/deleteMode/cBuffType/pars 并通用结算（applyBuffStack/disperseBuffs/parseBuffPars）；index.ts pushBuff 按表层数+刷新、驱散技（skillPosition 含驱散，10022 挥盾打击）通用驱散；hasControlBuff 暴露 pars 控制位 | 否 | counter=1 计时器型层恒1（官服 aszh/ryhj/itemRecoveryHp 抓包 layer 恒1 实证）；count>1 叠层封顶；deleteMode 全表恒0 分支空转；disperseIndex -1/1/2 按 causeType 结算；attPars 仅展示（TeamFubenBuffDlg）不结算；needShow/showToOther/showlv 全表空不处理；伤害公式/Boss 伤害（TC-030）未动 | FIXED_VERIFIED (batch26k) |
| TC-028 | `SkillData/TrapData.mainAttrScopePars` + 野外普攻 `distance` | 表驱动效果覆盖 + 数值边界 | P2 | 全角色 | `client-hot-486/SkillControl.ts:getRangeTarget`（`jx/sx/yx` 分派）+ `ThingManager.ts:getAroundThings`（`(10*i)**2`，1 码=10px） | `monster-skill.ts:70,85-97` + `trapdot.ts:185-196` 只读 `seg[2]` 半径（码÷6=60px 格已对齐），形状码 `yx/sx/sx2/jx/sx3/txy` 0 消费；`combat_scene/index.ts:2445-2449` 野外普攻不校验 `distance` | 补 `jx/sx` 形状判定与第 4/6/7 段及普攻距离校验（`sx2/sx3/txy` 待抓包） | 否 | Boss/DoT 码→格换算已 `FIXED_VERIFIED`；形状码待补/抓包 | OPEN (yx/jx/distance) / DEFERRED_CAPTURE (sx2/sx3/txy) |
| TC-029 | `SkillData` 其余战斗规则字段 | 表驱动效果覆盖 | P2 | 全角色 | `client-hot-486/SkillData.txt`: `subSkillType/targetRule/breakSkill/crossBlock/delayHit/interval/controlSkill/energyDamage` | `combat_scene/index.ts` 对上述 8 字段全 0 消费（仅 `expend`、`cd`、`duration`、`combatlog` 回放 `skillType` 已消费） | 静态可判的 `breakSkill/crossBlock/targetRule` 优先补齐；`delayHit/controlSkill` 待抓包 | 否 | 表现类字段（`selfEffect` 等 30+）不修 | OPEN / DEFERRED_CAPTURE |
| TC-030 | Boss 伤害少算约 5 倍 | 数值公式与边界 | P2 | 全角色 | `server/data/config/SkillData.txt` `desc1` 百分比 + 官服 `24001018` 稀有 Boss 单帧 `hurt=1427` | `server/src/index.ts:1821-1823,1843-1845` + `monster-skill.ts:88,101` 按 `rollAttack * (damagePct/100)` 结算；单帧样本不足以支撑 ×5 系数 | 严禁乘系数硬凑；补抓同 Boss 同防御 ≥3 组完整帧序后定系数 | 否 | 严格执行「缺多样本不拟合系数」铁律 | DEFERRED_CAPTURE |

---

## 4. 附表 A：已核无差异协议与效果（Verified No Differences）

### 4.1 已确认真实生效的机制与天赋（`FIXED_VERIFIED` / `IMPL`）

- **天赋核心框架（`190/191/192` + `20013`）**：`skill_talent/index.ts:718-791` + `talent.ts:206-244` + `auth/index.ts:240`；切换/加点/重置均兼容热更与 APK 双表字段，校验职业、等级、前置、互斥、点数并 `world.save()` + `pushTalentAttrs`（注：点数曲线 `lv×1` 为 `inferred`）。
- **6 种 FULL `skillEffect`**：`damagePromote`（`bonus.ts:351`→`combat_scene/index.ts:2489`）、`cd`（`:352`→`skillcd.ts:106`）、`critPromote`（`:353`→`:2483`）、`critDamagePromote`（`:354`→`:2485`）、`consumFaliRate`（`:357`→`:2433-2435`）、`critPromoteSkill`（`talent.ts:341`→`:2485`，语义见 TC-011）。
- **18 个已学完整生效天赋**：`16000/16001/16006/16007/16008/16009/16015/16017/16020`（圣骑士 9 个）、`25000/25001/25002/25005/25006/25007/25012/25019/25022`（术士 9 个，含 `23g` 灵魂榨取 `25019` `lhzq.ts:1-103`）。
- **21d 伤害公式（暴击 1.5）与技能蓝耗 / 范围码→格**：`combat-consts.ts:16-21`（`CRIT_MUL=1.5`、`CRIT_RATE=0`）、`combat_scene/index.ts:2471-2490` 四态判定链；`skillmp.ts:5-35` + `2432-2439` 扣蓝推 `S2C_11`；`monster-skill.ts:26,37,45` + `trapdot.ts:26,36-40` `YARDS_PER_CELL=6`（1 码=10px，1 格=60px）及 `60004x` 圣焰 `yx` DoT。

### 4.2 已核无差异协议清单（按服务端模块分组）

- **`skill_talent`（42 个）**：`27`、`182`、`190`、`191`、`192`、`196`、`198`、`199`、`935`、`936`、`944`、`945`、`946`、`947`、`948`、`1002`、`1003`、`1004`、`1005`、`1006`、`1007`、`1009`、`1010`、`1261`、`1262`、`1263`、`1264`、`1267`、`1268`、`1269`、`1272`、`1300`、`1592`、`1593`、`1594`、`1602`、`1603`、`1604`、`1606`、`1839`、`1840`、`1841`、`2097`（其中 `975` 见附表 B 疑问）。
- **`combat_scene`（18 个）**：`13`、`14`、`111`、`210`、`211`、`401`、`405`、`406`、`407`、`472`、`542`、`634`、`635`、`638`、`641`、`965`、`971`、`1159`、`1782`（注：`201` 除 `x>0` 边界 TC-024 外主体无差异；`635/638` 见附表 B）。
- **`bag_equip`（9 个）**：`2071`(除皮肤表见 TC-015)、`2072`、`2074`、`2082`、`2083`、`2088`（`2079` 仅重复推送微瑕见 TC-024）。
- **`fuben_room`（14 个）**：`328`、`330`、`334`、`718`、`723`、`1073`、`1076`、`1077`、`1078`、`1080`、`1081`、`1512`、`2095`。
- **`guild`（22 个）**：`262`、`283`、`1101`、`1102`、`1103`、`1104`、`1105`、`1108`、`1110`、`1111`、`1112`、`1114`、`1116`、`1119`、`1122`、`1562`（结构无差，卡片 ID 见 TC-013）、`1637`、`1638`、`1823`、`2019`、`2021`。
- **`shop / misc / activity / gm`（10 个）**：`996`、`1011`、`1062`、`1296`、`1297`、`1298`、`1301`、`1415`、`543`（设计上由客户端持有采集态）、`990`、`2161`（`1906` 仅日志重复微瑕见 TC-024）。

> 注：经逐号核查，`ack-only.mjs` 检出的 15 个疑似只回话协议中，**仅 `189`（TC-012）与 `2053`（TC-023）确认为无状态回显/空 ack**；`201/217/634/638/941/945/1006/1120/1121/1562/1563/1637/2161` 均有真实结构或真实读写逻辑（其中 `941/1120/1121/1563/217` 另有静态桩/ID 错配问题单列 TC 项）。

---

## 5. 附表 B：疑问与待确认项

1. **`#975` 三人竞技伙伴技能方案联动推送**：`skill_talent/index.ts:692-701` 仅落 `p.arenaPartnerProgram` + `ackCode`，未像 `948/1839` 推 `S2C_199`；需真机确认 `ArenaThreeHuobanItem.ts` 是否依赖回包外推送刷新。
2. **`#635 / #638` 竞技场快速挑战与回放去重**：`combat_scene/index.ts:2075,2108-2115` 逻辑完整，待官服真机比对 `str1=''` 快速挑战路径。
3. **`#543` 打断采集状态归属**：`activity/index.ts:2005` 声明不持有采集态，暂判无差异；若后续官服发现服务端有采集台账再重开。
4. **天赋点数曲线 `lv×1` 与 `critPromoteSkill` 命名**：`talent.ts:35-36` 点数公式为 `inferred`；`1009` 穿刺 `desc` 为「暴击伤害提高 5%」，代码加到 `critDamagePromote` 符合 `desc` 但与 key 字面名称反向。
5. **待抓包清单（`DEFERRED_CAPTURE`）**：Boss 5× 伤害（≥3 组同 Boss 同防御帧序）、`sx2/sx3/txy` 形状与 `delayHit/controlSkill`、`189` 重登持久化、`1563` 战团卡片 ID 映射、`1492` TBC 年兽上限、`2191` 转场点数来源、`2081/2087` 锁定核心可否分解、`1783/2005/2053/2080` 官服是否存在服务端回包。
6. **审计工具元数据偏差备注**：`m2-protos.json`（源自 `proto-index.json`）中 `543/1011/1491/2161` 及 `fuben_room` 部分 handler 行号有偏移，本次矩阵均已按源码实际行号校正。

---

## 6. P0–P3 分批修复排期草案（每批 ≤5 个强关联缺陷）

按 **「线上已学人数多 + 同一结算钩子」** 聚类，供 Phase 4 串行执行参考：

| 批次 | 优先级 | 包含缺陷 | 聚类钩子 / 主题 | 涉及主要文件 | 需补测试 | 是否影响存档 |
|---|---|---|---|---|---|---|
| **Batch 26-A** | P0 | TC-001, TC-002, TC-003, TC-004 | **`skillbuff.ts` + 天赋 Buff 增强/触发/时长通用引擎**（覆盖 13+7+5+1 个已学天赋，`夜雨飘雪/圣光啊/奈何桥` 全受益） | `core/bonus.ts`, `skill_talent/talent.ts`, `combat_scene/skillbuff.ts`, `combat_scene/index.ts` | `test/behavior/b26a-talent-buff-engine.test.mjs` | 否（读现有 `p.talents`） |
| **Batch 26-B** | P1 | TC-005, TC-006, TC-007, TC-008 | **暴击/瞬发联动与技能参数修正**（暴击加 Buff/清 CD、`targetAdd`、`skillFaliConsumeWeaken`、恶魔之核 `25021`） | `combat_scene/index.ts`, `skill_talent/talent.ts`, `skill_talent/skillcd.ts`, `combat_scene/skillmp.ts` | `test/behavior/b26b-talent-crit-target.test.mjs` | 否 |
| **Batch 26-C** | P1 | TC-009, TC-010, TC-011 | **已学专属机制天赋（召唤物/正义之怒）+ 5 个闲置 `TalentBonus` 键 + `critPromoteSkill`** | `skill_talent/talent.ts`, `combat_scene/summon.ts`, `combat_scene/index.ts`, `core/bonus.ts` | `test/behavior/b26c-talent-summon-bonus.test.mjs` | 否 |
| **Batch 26-D** | P1 | TC-015, TC-014, TC-017 | **神器系统表错配与校验闭环**（`ShenqiPiFuData`、`2077/2078` 扣费与前置、`2075` 继承） | `modules/bag_equip/shenqi.ts`, `modules/bag_equip/index.ts` | `test/behavior/b26d-shenqi-parity.test.mjs` | **是**（迁移 `PFID*`、核查越权 `shenqiTalent`） |
| **Batch 26-E** | P1 | TC-026, TC-020, TC-016(1491) | **公会/MT Buff 进 `combatStatsOf` + `1818` 持久化 + `1491` 年兽次数反转** | `modules/guild/guildlong.ts`, `guildult.ts`, `shared/combat/combatstat.ts`, `modules/tbc/tbc.ts` | `test/behavior/b26e-guildbuff-tbc.test.mjs` | **是**（`ultStates` 内存转存档） |
| **Batch 26-F** | P2 | TC-018, TC-024, TC-027, TC-028, TC-029 | **战斗规则细节（`BuffData` 叠加驱散、`SkillData` 形状/距离、`2020/1149/1906/201/2079`）** | `combat_scene/skillbuff.ts`, `combat_scene/index.ts`, `core/monster-skill.ts`, `guild/hexfield.ts`, `guild/kaorou.ts` | `test/behavior/b26f-combat-rules.test.mjs` | 否 |
| **Batch 26-G** | DEFERRED | TC-012, TC-013, TC-019, TC-021, TC-022, TC-023, TC-025, TC-030 | **待官服抓包仲裁族**（`189`、`1563`、`2191`、`2081/2087`、`217`、`1783/2005/2053/2080`、Boss 5×） | 视官服抓包结果分拆 | 抓包回放脚本 + 回归单测 | 视 `1563/2191` 口径而定 |
