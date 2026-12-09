# r385 Batch 20L：副本没有小怪 + 副本 Boss 只会普攻（诊断 + 修复）

> 用户 2026-12-08 09:30（朋友「白菜」lv6 实玩）：「副本没有小怪以及副本 boss 似乎只会普通攻击」。
> 证据优先级：官服抓包 > 用户截图/日志 > 客户端表与代码。**6 份官服抓包全部是野外/登录会话，无副本片段**
> （19T 已普查，本批复核：`frames-decoded.jsonl` 里 `MapChangeRes.mapId` 只有 m1003/m1005，
> `grep f1001` 只命中 TeamFuBenStatus/DaMiJingList 等元数据），因此副本侧只能以客户端表 + 代码为准。

## 1. 小怪：根因是 20A 把「合并」写成了「无条件覆盖」

`spawnForMap` 的副本分支（`server/src/index.ts`，20A 提交 `05c1b90` 之前）是：

```ts
if (!pts.length && (isCopyMap(...) || fwIsTeamMap(...))) { ... }
```

提交 `05c1b90` 把它改成了 `if (isCopyMap(...) || fwIsTeamMap(...))`，但**提交说明仍写「触发条件保持旧的 !pts.length」**：
于是 `spawns.json` 里 f1001 的 3 只鼠人（Mb1001003 ×2 / Mb1001004）与 f1002 的 1 只小怪（Mb1002002）
被 `pts = placed.map(...)`（只含 Boss）整批顶掉。`tools/config-fit-baseline.json` 的 20A diff 正是删掉这两段（34 行）。

修复：改回**合并**（已有条目保留，Boss 去重追加），并按官方怪组补小怪。

### 1.1 官方表里副本小怪从哪来（逐表 file:line）

| 表 | 结论 | 原文锚点 |
|---|---|---|
| `MonsterData.txt` | **副本小怪全表**：id 形如 `Fb<resId><seq>`（普通）/`S_Fb`（英雄）/`Dmj_Fb`（秘境）/`T_Fb`（团本）。f1001 → resId=2001 → `Fb2001005..011` 共 7 种 | `MonsterData.txt:864` `Fb2001005\`魔焰虫\`10...`；`:871` `Fb2002009\`突变迅猛龙\`15...` |
| `MapConfig.txt:32` | `f1001` resId=**2001**、inPoints=`104,17` —— 与 `Fb2001xxx` 前缀一一对应 | `f1001\`狱火裂隙\`2001\`checkLv;checkJhs\`10;0\`10\`\`104,17...` |
| `FubenConfig.txt:4` | `f1001` boss 列 4 只（`Bs2001001;...004`）；`monsterCount` **空**（普通副本无官方只数） | 原文见下 |
| `FubenConfig.txt:117` | `fmj1001` **monsterCount=30**（官方只数，秘境用） | `fmj1001\`狱火裂隙(秘境)\`...\`30\`...` |
| `TuiJianGuaJiData.txt:35-38` | f1001 只有 **Boss** 官方点（79,48 / 88,25 / 52,23 / 26,44），**没有小怪点** | `Bs2001001\`f1001,79,48\`...` |
| `MonsterPointData.txt` / `TuijianGuajiMonster.txt` | 只有 m1003..m1011 野外点，f 图 0 行 | 全表 `mapId` 去重 = m1003..m1011 |
| `MapConfig.txt` | 只有 inPoints，无 monsterPoint 列 | 表头 28 列无 monster |
| `TaskData.txt:626` | 唯一提到副本怪的侧证：任务「虫子烧烤」要求 f1001 的魔焰虫 ×12 | `TZ1005002...F_KillMonRandomByTid\`Fb2001005,12,1...` |
| 场景文件 `monsterPoint` | 客户端脚本仅 `TaskData.monsterPoint`（任务挂机点，指向不存在的表）；`docs/p2-spawns.md:6` 已记「刷怪点由服务端自己定义」 | `assets/script/index.js` 的 `monsterPoint` 只用于 `getData(TuiJianGuaJiData, monsterPoint)` |

**结论**：怪种是官方表（`Fb<resId><seq>`），**点位与密度没有官方数据**（6 份抓包无副本、客户端表无列）。
因此本批口径：**怪种按官方表；每类 1 只（数量=官方条目数）为本地设计值·非官方还原；秘境吃官方 monsterCount**。
点位锚在 Boss 的官方点周围 3~5 格（Boss 点来自 TuiJianGuaJiData，必然可达）。

### 1.2 全量副本小怪表（表推导，隔离服实测帧数见 §3）

| 图 | 怪组前缀 | 怪种数 | 只数口径 | 实测 S2C_17 小怪 |
|---|---|---|---|---|
| f1001 / S_f1001 / fmj1001 | Fb/S_Fb/Dmj_Fb 2001 | 7 | 普通 7；秘境 30 | 7 / 7 / 30 |
| f1002 / fmj1002 | 2002 | 8 | 8；秘境 35 | 8 |
| f1003 | 2003 | 14 | 14 | 14 |
| f1004 | 2004 | 14 | 14 | 未跑（同构） |
| f1005 | 2005 | 9 | 9 | 未跑（同构） |
| f1006 | 2006 | 15 | 15 | 未跑（同构） |
| f1007 | 2007 | 11 | 11 | 未跑（同构） |
| f1008 | 2008 | 5 | 5 | 未跑（同构） |

（其余 f1009..f1033、S_f*、T_f* 同函数按 resId 自动取；无 Fb 条目的图自然为 0，不凭空造怪。）

## 2. Boss 技能：官方逐 Boss 技能表在 SkillData 的「蓄力攻击」族

`MonsterData` 没有任何技能列（`buffIds` 对普通副本 Boss 全空），`FubenBossConfig.bossSkillsText` 只对**团本** Boss 有文案、
普通副本 f1001..f1008 全空。真正的逐 Boss 技能在 `SkillData.txt` 的 24001/24002/24003 族，**技能名里带副本简称 + 老N**：

```
1979:24001002`蓄力攻击扇形（怒焰老1）`24001`...`3000`...`0,1,4,5;sx2;20;2;8`...描述:每隔12秒，对当前仇恨目标释放，扇形区域内的目标造成攻击力300%的伤害...
1999:24002002`蓄力攻击圆形（怒焰老2）`24002`...`releaseRule=1`...`yx;12;2;8`...
2001:24002004`蓄力攻击圆形目标（哀嚎老1）`24002`...
2006:24002009`蓄力攻击圆形目标（矿井老1）`24002`...
```

副本简称 ↔ 地图 id 的对应依据（不靠猜名）：

1. `FubenConfig.boss` 数量 = 4/8/7/7/4/6/4/3，与 `TuiJianGuaJiData` 里 S_f1001..S_f1008 的条数逐一相等；
2. 等级序 10/15/20/25/30/35/40/40 与官方副本线一致；
3. 每个「老N」都能在该图 Boss id 的尾号 1..N 里一一对应（`Bs<resId>NNN`）。

映射结果（`core/monster-skill.ts`）：f1001 4/4、f1002 8/8、f1003 7/7、f1004 7/7、f1005 4/4、
f1006 5/6（缺老5）、f1007 3/4（缺老1）、f1008 2/3（缺老1）。**缺标注的 Boss 保持只会普攻，标「待定」**，不自拟技能。
团本 T_f* 的 25xxx 技能族（末日诅咒/群体恐惧/火焰喷吐…）与 `bossSkillsText` 文案同名，已有映射线索，本批未接（待定）。

### 2.1 官服同形帧（唯一可用的官方样本）

官服抓包 `captures/official/20261123-1902`，野外稀有 `Xy1005102` 放 `24001018`（蓄力攻击扇形·稀有4,8,10）：

```
11:05:02.218 S2C_111 {"id":"M631404","skillId":"24001018","startSing":1,"castingTime":0,"dir":4,
  "selfX":690,"selfY":4530,"releaseX":690,"releaseY":4530,"targetX":690,"targetY":4530,
  "actors":[{"id":"...","hurt":0,"attackResult":0,"curHp":74,"status":1}]}
11:05:05.442 S2C_111 {"id":"M631404","skillId":"24001018","startSing":0,
  "actors":[{"hurt":1427,"attackResult":1,"death":1,"curHp":0}]}
```

即「起手帧 startSing=1（actors hurt=0）→ castingTime 后同 skillId 的伤害帧 startSing=0」。
我方 `sceneStep` 按此实现：起手帧立刻发，`castingTime` 后的第一个 AI tick 结算并伤害（隔离服实测相差 3002ms）。

## 3. 隔离服端到端（原始帧）

探针：`tools/check-b20l-dungeon.mjs`（`PORT=9361 MAPS=f1001,f1002,f1003,fmj1001`）。
日志：`server.log` 的 `COPY BOSS PLACEMENT` / `COPY MOBS` / `BOSS SKILL CAST|HIT`。

（原始帧见下方「实测」与 report.md；结论：B20L GREEN 20/20。）

## 4. 改动面

| 文件 | 改动 |
|---|---|
| `server/src/core/dungeon-mobs.ts`（新） | 官方怪组 `Fb/S_Fb/Dmj_Fb/T_Fb<resId>` → 点位纯函数（Boss 官方点周围 3~5 格，本地设计值） |
| `server/src/core/monster-skill.ts`（新） | SkillData 24001/24002 逐 Boss 标注解析 + `bossSkillFor` + 扇形/圆形命中纯函数 |
| `server/src/core/scene.ts` | `MonsterState.nextSkillAt/casting`（新增字段，无行为变更） |
| `server/src/index.ts` | ① 副本分支改回合并 + 补小怪（`COPY MOBS`）② `applyMonsterHit` 从普攻内联块逐字搬出（普攻/技能共用）③ Boss 技能起手/结算帧 ④ `wildMap` 排除副本（否则 20A 的官方 Boss 点让副本被当成野外图，只有 2 只怪能 hostile，Boss 永远排队） |
| `test/unit/b20l-dungeon-mobs-skills.test.mjs`（新） | 怪组/只数/点位/技能映射/命中/源码守卫 |
| `tools/check-b20l-dungeon.mjs`（新） | 隔离服 e2e（小怪数、Boss 数、起手帧、伤害帧） |