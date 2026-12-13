# 21G 玩家召唤物（术士）——取证与实现

> 现场：v01=683109e，用户 20:41「术士的召唤技能查下，我看游戏里召唤不了」。v01 日志里术士 f1012 多次 C2S_111 `100007001`（召唤恶魔卫士），服务端只回 S2C_111+S2C_11，客户端拉了 spine/effect 但没有实体。
> 结论：**服务端从未实现玩家召唤物系统**（全仓 grep 只有 TBC 传送门召首领），不是回归。

## 1 客户端通道取证（client-hot，文件:行/偏移）

| 证据 | 位置 | 原文要点 |
|---|---|---|
| S2C_46 分发 | `NetClient.ts:1 @12607` | `this.netFun[S2C_46]=function(n,t){0==n&&t&&b.getInstance().addEyePets(t)}` |
| 建实体 | `MapManager.ts:1 @10803` | `addEyePets(e){…let n=G.getData(H.ZhaoHuanWuData,t.tId);if(!n)return;…}` 逐字段：`net_id/net_owner_id(t.belongTo)/net_x/net_y/net_dir/net_speed(.01*moveSpeed)/net_currHp/net_maxHp/net_template_id/net_dead`，`net_type=THING_FOLLOWER`，`addThing`，`points` 存在时 `addWalkPath` |
| 未知 tId 整帧丢 | 同上 | `if(!n)return` —— 一条脏 tId 会让**本帧后续所有**召唤物都不显示（服务端护栏见 `csEyePets`） |
| 跟随移动 | `NetClient.ts:1 @10595` | `e.type==THING_FOLLOWER ⇒ n.removeAllWallPath(); n.addWalkPath(t.points)`（S2C_13 驱动，服务端决定走点） |
| 召唤物无 AI | `ThingFollower.ts:1` | 全类只有 `notifyWalk/doWalk/addWalkPath/notifyStopMove/moveToPos/updatePetSkin/playSkillNameAnim`，**没有索敌/攻击/自动跟随** ⇒ 跟随与出手必须服务端驱动 |
| 施法出场动作 | `SkillControl.ts:1 @10908` | `playPetsAction(t,e,…)`：按 `SkillData.petAction`（召唤类=`appear`）找**已存在**的 follower 播动作 ⇒ S2C_46 必须先于 S2C_111 |
| 宠物数量上限 | `ThingManager.ts:1 @12132` | `checkOwnerPetCount(owner)` 只统计同一 `net_owner_id` 的 THING_FOLLOWER |
| 条件技能上限 | `SkillConditionChecker.ts:1 @4085` | `checkPetCondition` 用 `releaseConPars[0]` 与亲生 follower 数量比较（自然伙伴 `checkPet;1`） |
| 旧的 888 判据 | `SkillControl.ts:1 @23672` | `haveZhaoHuanWu()` 读 `net_monster_type==888`；`MonsterData` 全表 0 行 mainType=888 ⇒ 该判据在本数据版本不可用 |
| 17 的 belongTo | `MapManager.ts:1 @9272` | `a.belongTo&&111==l`（l=`MonsterData.subType`）只做「贴到 owner 位置」；不是召唤通道 |

### 官服抓包：没有任何召唤物样本
`captures/official/*/frames-decoded.jsonl` 6 份样本（1902 / relogin / 1948 / s1 / c1 / newbie-pal）逐份 grep：`msgId:46` **0 条**、`belongTo` **0 条**。⇒ 协议形状只能按客户端代码推导，全部标 **inferred**。

## 2 表口径

- `SkillData`：`100005` 召唤小鬼 / `100006` 召唤虚空行者 / `100007` 召唤恶魔卫士（vocation=10，roleLv 6/6/10，maxLv=1，`duration` 空 ⇒ 常驻）；`100017` 召唤邪犬 / `100018` 召唤暴君（roleLv 30/40，`duration=15000`）。
- `ZhaoHuanWuData`：vocation=10 共 180 行 = `ss_xg`(小鬼)/`ss_xkxz`(虚空行者)/`ss_emws`(恶魔卫士) × lv1..60（与 60 级上限一致）；lv1 `hpVal=110`、`minAttackVal=11`、`maxAttackVal=17`、`attackSpeedVal=2/1.5`、`moveSpeed=0.5`；lv60 `hpVal=5010`。模板 id = `model+等级`（表内无 0 填充，`CorraDlg/CorraInfoDlg` 同样用 `model+'1'`）。
- `SkillData.pets` 列（`2,'lieren_jl';3,'lieren_jl'`）**不是**召唤模板 id：5 个召唤技能全是同一串猎豹 resId，实际语义未在客户端代码中被消费（全 hot 只有 `petAction` 被 `playPetsAction` 读）。
- 邪犬/暴君：`ZhaoHuanWuData` 无行、`MonsterData` 无行（全表 grep 0 命中）⇒ 客户端 `addEyePets` 只认 `ZhaoHuanWuData`，**无法渲染为独立召唤物**；本批借用 `ss_emws` 模板（名字/模型显示恶魔卫士），标「本地设计值·非官方还原」。
- `CorralData` 1000017/18/19 是宠物园（携带/展示）通道，不是战斗召唤。

## 3 实现

| 文件 | 内容 |
|---|---|
| `server/src/modules/combat_scene/summon.ts`（新） | 纯逻辑：`summonSpecOf`（5 技能）、`summonTemplateId/Of`（表行）、`spawnSummon`、`summonStep`（归队/索敌/到期）、`summonAttackDamage`、`summonDir` |
| `server/src/index.ts` | `summonOnCast`（46 刷出 + 同类替换）、`summonTick`（13 跟随 / 19 瞬移 / 111 出手 / 46+21 死亡或到期）、`clearSummons`；WeakMap 持有状态；断线离场/主人死亡清理。**batch30c**：换图保留台账（hp/模板/到期），`spawnForMap` 1600ms 点经 `repushSummonsForMap(ctx, changedMap)` 重推 46（位置 px+1,py；同图转场不推；限时保留 expiresAt）；小伙伴/怪物重推未动 |
| `server/src/modules/combat_scene/index.ts` | C2S_111 结算前 `deps.onSummonCast(ctx, castSkillId)`（**先 46 后 111**，出场动作依赖顺序） |
| `server/src/core/deps.ts` | 新增 `onSummonCast` |
| `test/behavior/b21g-summon.test.mjs`（新） | 5 条：技能映射 / 模板表数值 / 跟随-索敌-到期 / 46 载荷与脏 tId 护栏 / 接线自检（改前 1 红） |
| `tools/check-21g-summon.mjs`（新） | 静态门禁：表行、导出、四类帧、111 接线顺序、fallback 标注 |

规则：同时 1 只（重放先 21 删旧再 46 刷新的）；常驻技能不设时限，100017/18 取 `SkillData.duration`；跟随距离 2.5 格、>18 格瞬移；近战索敌 2.2 / 小鬼 9 格；出手间隔取表 `attackSpeedVal`。属性全部取 `ZhaoHuanWuData` 行；desc1 的「继承 100% 耐力/80% 护甲/30% 生命/100% 法强」没有换算列，**未实现**（inferred）。召唤物挨打 = 贴身怪每 2s 反击一次（inferred，不改怪物 AI 的仇恨字段，避免抢仇恨/触发野外封顶）。

## 4 隔离服实测（9355，术士号 voc=10 lv149 ⇒ 模板按 60 级 clamp）

探针 `/workspace/.tmp/21g/probe-summon2.mjs`（独立 world 副本，不碰 v01 存档）：

```
A 刷出 S2C_46   tId=ss_emws60 id=sm-pmwfpcy8646b-1 hp=5010/5010 belongTo=pmwfpcy8646b lv=60 x=17 y=28
  RAW46 5900000003002e...120973735f656d77733630 18 11 20 1c ...
B 出手 S2C_111   id=sm-...-1 skillId=51006001 targetId=M300004 hurt=376 death=1 curHp=0
C 跟随 S2C_13     points=[{x:18,y:28}]（玩家从 16,28 走到 30,28，宠物逐格跟）
D 同类替换       S2C_21(strs=[sm-...-1]) + S2C_46 tId=ss_xkxz60（换虚空行者）
E 限时到期       S2C_46 death=1 + S2C_21(strs=[sm-...-3])（邪犬 15s）
```

原始 hex 在 `/workspace/.tmp/21g/probe-frames.json`；人工回放：`node /workspace/.tmp/21g/probe-summon2.mjs`（需先起 9355 隔离服）。

## 5 未覆盖（如实列出）

1. **邪犬/暴君无专属模板**：显示为恶魔卫士（同 ss_emws 行），属性/时长按表与 SkillData；要独立模型必须客户端表加行。
2. **其他职业召唤未接**：猎人 50005 自然伙伴（`checkPet;1`，模板来自 CorralData 宠物，需宠物园联动）、法师 70017 幽魂狼/70018 风元素、死骑食尸鬼等 —— 玩家技能表里这些行没有 `pets`/模板映射，客户端也没有对应 `ZhaoHuanWuData` 行，单列待做。
3. **属性比例继承**：desc1 的四项继承系数未落表，本批不做。
4. **多人可见**：S2C_46 只发给主人（`addEyePets` 是「眼位宠物」语义；发给别人会让 THING_FOLLOWER 被他人自动索敌）。