# r322 实施计划：团本解锁口径 + 铁匠铺养成闭环 + 技能/天赋

> 基线：`HEAD == 06708d5`（r321 封版，**186/186** `ACCEPTANCE_ALL_GREEN`，官服四样本回放 4/4 全绿，223+228 双 MuMu 真机通过）。
> 决策：D1–D8 已在上一会话拍板（见 §二），本计划按 **Stage 0 → Stage 1 → Stage 2 → Stage 3** 独立验证、独立提交推送。
> 纪律：每 Stage 落盘即推送并精简汇报（800~1200 字），日志/临时 `world.json`/截图统一落 `/workspace/.tmp/r322/`。

---

## 一、基线核对（本会话开工复核，2026-12-03）

| 项 | 结论 |
| --- | --- |
| 仓库 | `git status --porcelain` 空，`HEAD == 06708d5`；`acceptance.sh` 已含 186 项 |
| 双 MuMu | `192.168.1.223:5555`（test1）/ `192.168.1.228:5555`（test2），720×1280、`1.0.486` 私服热更在线 |
| 721 行集 | `fubenflow.ts:852 teamFubenStatusRows()` 50 行（26 `T_f*` + 24 `T_syf*`），四样本载荷逐字节相同；`tools/check-teamfuben721.mjs` 离线对拍**不动** |
| 721 intValue2 | 客户端 `TeamFuBenView.refreshSingleItem` 里 `at = 0 == Q.intValue2`，`at` 为真时 `rt()` 走「未解锁」分支（灰按钮 + 弹 `SCRIPTFANYI002273..002280`）⇒ **intValue2 == 1 表示已解锁**，官服四样本恒 0 是因为样本号都没达标 |
| checkMapId | `FubenConfig.checkMapId` 在 50 行组队行里 **47 行非空**（都是指向同族另一条 `T_f*`）。客户端只有「配置存在 ⇒ 报错」这一条判断（`if(i) return showErrorText`），**没有**通关台账；⇒ 解锁的第三项必须由服务端用 `p.fubenClears[checkMapId] > 0` 实现，否则 47/50 永久锁死 |
| MapConfig | `T_f1001/T_f1002` 有行（`lv=60`、`verNum=0`）；`T_f1029/T_f1031` **无 MapConfig 行** ⇒ 缺行时跳过等级项（不能当 0 级要求把整族锁死） |
| 装等 | `equipLvOf(p)`（index.ts:18315）= 已穿（bag 2/3）装备 `itemLv` 均值；`combatstat.fullCombatAttrsOf` 把同一值同时写 3016/3017（客户端 `net_historyEquipLv` 读它） |

---

## 二、拍板决策（D1–D8）

| 决策 | 结论 |
| --- | --- |
| **D1** 团本 intValue2 | 选 A。`fubenflow.teamFubenStatusRows()` 纯函数**一行不改**（保 721 对拍），只在 `index.ts:10195` 下发 721/722 处按玩家解锁态覆写 `intValue2 = 解锁 ? 1 : 0`；低号仍全 0 贴官服 |
| **D8** 解锁口径 | 严格对齐客户端 `TeamFuBenView.rt()` 三项：`MapConfig.lv`（≥1000 走 TBC 等级）+ `FubenConfig.equipLv` + `checkMapId`（改成 `fubenClears[checkMapId] > 0`，这是唯一能把「配置存在」变成「已通关」的服务端口径，标 inferred） |
| **D2** 精造/重铸 | `forgeAttr/appAttr/specificAttr` 本轮**只做**面板、存档与反作弊校验；新增 `combat` 开关默认 **false**，官服 C5 样本到手前不接战斗（守四样本 hurt 门禁 100/500/0.2） |
| **D3** 技能/天赋 | 82/83 已确认是藏品卡牌，不动；真技能升级走 **182**（`SkillData.lvUpCost/lvUpCostPars`）+ `S2C_193`；190/191/192/200 按 client-hot 消费代码推进并逐条标 inferred（200 先定位消费点，未确认只做空 ack 防崩） |
| **D4** 战力 20024 | `zhanliOf` 只修「缺省被刷成 0」+ 装备实例 `zhanli` 求和；基础斜率留 C5，**不破坏** `check-social:47` / `check-lookup:78` / `check-fwdsp:128` 字面量 |
| **D5** C2S_54 一键强化 | 改 16 部位 + 按 `StrenTaoZhuangData` 阶阈值逐级 `costOf` 真扣费，回包 `level` = 真实 suitLv |
| **D6** strenBonus 按表分流 | `strengthen.ts` 按 `StrenPlaceData.attributeId` 分流到 atk/mag/def/hp/naiLi，同步更新既有夹具断言（如 `check-equipstat`） |
| **D7** 门禁与文档 | 新增铁匠铺 + 技能/天赋常驻门禁挂入 `acceptance.sh`，按实际增量同步 `tools/roadmap.mjs:581`、`ROADMAP.md:213`、`docs/status.md`、最新 HANDOVER |

---

## 三、Stage 0：团本解锁口径（D1 + D8）

- **改动**：
  1. `fubenflow.ts` 新增纯函数 `teamFubenUnlocked(mapId, state)`（`state = {lv, tbcLv, equipLv, clears}`），三项判据逐条对齐 `rt()`；**不改** `teamFubenStatusRows()`。
  2. `index.ts` 721 handler：`rows = teamFubenStatusRows().map(r => ({...r, intValue2: teamFubenUnlocked(...) ? 1 : 0}))`，721 与随后逐行 722 用**同一份**覆写后的行（722 是整行替换，不能带旧 intValue2）。
- **门禁**：
  - 新增 `tools/check-teamfuben-unlock.mjs`：`--unit`（低号全 0 / T_f1001 达标 1 / T_f1002 因 checkMapId 未通关仍 0 / 无 MapConfig 行跳过等级项）+ e2e（隔离服 + 注入号，721 与 722 逐行同值）。
  - 回归：`check-teamfuben721.mjs`、`check-team-fuben.mjs`、`check-tuanben.mjs`、`check-proto-compat-full.mjs`。
- **真机**：隔离副本 `/workspace/.tmp/r322/rd/world.json`，test2 注入 `setlv,60` + `wearEquip,EC01010002` ×4 后重登刷新 3017；223+228 跑通 f1001 与 T_f1001 的 UI 建房 → 加房 → 双端准备 → 统一切图共斗 → 双端结算 → 214 回城，留截图 + 双机零 JS 异常 logcat。

## 四、Stage 1：铁匠铺养成闭环（53/54/58/59/61/66/67/68/69）

| 编号 | 缺陷 | 修法 |
| --- | --- | --- |
| P0-1 | `attrsOf` 的 20024 缺省刷 0（`progress.ts:63`） | 缺省回落 `zhanliOf(p)`（D4），装备实例 `zhanli` 计入求和 |
| P0-2 | `strenBonus` 只回 atk/mag，把防御/生命/耐力加成都算成攻击 | 按 `StrenPlaceData.attributeId` 分流（D6） |
| P0-3 | C2S_53 只强化 1 个部位、`cur>=600` 依赖 costOf 命中 | 按 `d.count` 循环、显式 `cur >= MAX_STREN_LV` 拒 |
| P0-4 | C2S_54 只抬 10 部位、白送不扣费 | 16 部位 + `StrenTaoZhuangData` 阶阈值逐级 `costOf` 真扣费（D5），回包 `level` = 真实 suitLv |
| P0-5 | C2S_58 纯回显，装备页选择不落库 | 落 `p.equipUse`；`combatstat.ts` 只聚合**当前页**装备 |
| P0-6 | C2S_59 分解无守卫、回包不发 `delList` | 守卫：已穿 / 上锁 / 镶宝石 / 精造升星 禁分解；补 `C2S_10 delList` |
| P0-7 | `playerview.ts:133` 的 `zhanli` 读表值 | 读实例 `zhanli`（GM/洗练写入的值） |
| P1-1 | C2S_61 计费等级用 `it.itemLv ?? 表` | 对齐客户端面板 `itemLv`（`fgItemLv`） |
| P1-2 | C2S_68 预览恒返回空 `mainAttr` | 预览给真实掷点值（不落库） |
| P1-3 | 54/61/67/68/69 不回推属性与背包 | 统一走 `pushAttrs` + `pushBagDelta` |

- **门禁**：新增 `check-forge-unit.mjs`（53/54/58/59/61/66/67/68/69 的单元 + e2e 断言）、`decompose-unit.mjs`、`check-strengthen.mjs`（strenBonus 分流 5 类属性逐项）。
- **必跑回放**：`bash tools/run-official-replay-all.sh` —— strenBonus 分流若动了攻击锚点，四样本 hurt 门禁（100/500/0.2）会立刻红。

## 五、Stage 2：技能升级 182 与天赋 190/191/192/200

1. `store.ts` 扩 `talent: {id,lv}[]` / `talentPoint` / `currSkillIndex`（老存档按缺省合并）。
2. **talentPoint 来源**（必须先定，否则「校验 needPoint 但正常号永远 0 点」死锁）：查 `SkillData` / `TalentData` / `LevelUpData` 是否有按级给点列；无表则按等级给（如每级 1 点）并标 **inferred**，同时留 GM 调试命令 `addtalent`。
3. C2S_182 按 `SkillData.lvUpCost/lvUpCostPars` 真扣费升级 + 推 `S2C_193`。
4. 190/191/192 真校验与落库（非法/缺字段空 ack）；200 先定位客户端消费点，未确认只做空 ack。
5. 20013 下发真 `talentPoint`。
6. `S2C_4` 补 tag14/15 —— **动手前核对** `proto/hot/gamepb.proto` 与 `proto/gamepb.proto` 的 tag14/15 定义（HOT/OLD 形状不同会立刻打爆 `check-hot-login-extend` 与四样本字段集零差异）。
7. P1 伤害技能等级系数默认 1.0 保回放。
8. 同步更新 `tools/check-talent-echo.mjs`。

## 六、Stage 3：全量门禁、真机闭环与封版

- 所有新探针挂入 `tools/acceptance.sh`（独立 93xx 端口 + `WORLD_FILE` 副本 + `trap cleanup EXIT`）。
- 跑全量 `acceptance.sh` + `run-official-replay-all.sh`。
- MuMu 真机补验：铁匠铺 5 面板（强化/精造战力真涨不被刷 0、分解无幽灵格）+ 技能升级 + 天赋加点，留截图与 logcat。
- 刷新 `docs/r322-plan.md`、`docs/status.md`、`ROADMAP.md:213`、`tools/roadmap.mjs:581`、HANDOVER。

---

## 七、诚实边界

| 项 | 口径 |
| --- | --- |
| `intValue2` 语义 | 由客户端 `at = 0 == intValue2` 反推（**inferred**）：官服 50 行恒 0 与「样本号未达标」不可区分，达标号=1 无官服样本直接佐证，靠客户端灰按钮分支与 `isCanEnterTuanBen` 逻辑一致性支撑 |
| `checkMapId` → `fubenClears` | 官服无 `checkMapId` 通关台账的直接证据；本地用既有 `fubenClears` 台账（r321 起团本通关已按 mapId 落盘），**inferred** |
| `equipLv` 口径 | 用当前已穿均值（3016/3017 同源）；官服 `net_historyEquipLv` 可能是「历史最高」，本地无历史台账，**inferred** |
| 精造/重铸进战斗 | 本轮不接（D2），`combat` 开关默认 false |
| talentPoint 曲线 | 无配表列则按级给，**inferred** |

---

## 八、Stage 2 前置核对结论（本会话只读取证，2026-12-03）

Stage 2 动手前按纪律核了 proto 与 client-hot 消费代码，结论如下（**与 D3 的假设有重大出入，需先确认口径**）：

| 项 | 实测结论 | 影响 |
| --- | --- | --- |
| `C2S_182` | `msgmap` req = **`IdMsg{str}`**（str = 技能 id），无 resp；`S2C_193` = `SkillsMsg`（技能列表）。两表一致 | ���法可行：182 按 `SkillData` 真扣费升级 + 推 193 |
| `SkillData` 花费 | 表是「每技能 × 每级一行」：`id` `lv` `maxLv` `lvUpCost=consumeBindMoney` `lvUpCostPars=10002,250`；每行是**当前级 → 下一级**的花费（lv1 250 → lv2 500 → …） | 可精确计费，无需猜 |
| `C2S_190` | **双用途**：`MapManager.enterMap()` 发 `{strValue: mapId}`；`VocationTalentView.onTalentClick` 发 **`{it: talentIndex}`**（学/升级天赋，前置门槛 `getTalentUnlockLevel()`） | 现有 handler 用 `typeof d.it === 'number'` 分流已足够，但语义是「天赋加点」，不是「地图」 |
| `C2S_192` | `VocationTalentView.onResetBtnClick` 发 **`{it1: talentIndex, it2: verNum(0)}`**，客户端本地算重置花费 `2 × max(lv−20, 0)`（上限 `resetMaxCost`）并提示扣绑金 | 重置语义明确，但要按 `talentIndex` 定位**哪一棵天赋树** |
| `C2S_191` | `msgmap` req = `IntStrMsg`；`MapManager.leaveMap()` 发 `{strValue: mapId}`；**未在 client-hot 找到天赋侧消费者** | 191 的天赋语义 = **未证实**，按 D3 只做「合法值回显 / 缺值空 ack」 |
| 天赋表 | `VocationTalentData`：`id` `lv` `profession` `preTelent`/`preTelentLv` `needPoint` `maxLv` `skillId` `skillEffect` `row`/`col`；`TalentOpenData`：`vocation|sort|openLv`（三档 1/16/999）；`TBCTalentData` 另有 `cost` | `needPoint` 是**加点消耗**，不是等级门槛；天赋点来源仍需定 |
| `TalentMsg` | proto = `{string id, int32 exp, string itemId}` —— **没有 lv 字段**（exp 很可能是等级/进度） | `S2C_4` 的 tag12 `talents` / tag15 `vTalents` 形状按 `TalentMsg` 发 |
| `S2C_4` tag14/15 | `LoginPlayerExtendRes`：14 = `int32 currSkillIndex`、15 = `repeated TalentMsg vTalents`（HOT/OLD **同形**，不存在两表差异） | 补齐不会打爆 `check-hot-login-extend`；空 repeated / 0 值在 protobufjs `defaults:false` 下不下发 ⇒ 四样本字段集零差异 |
| `C2S_200` | 现状 = **伙伴技能预设**（req `IntMsg{it scene}` → `SkillYuSheList`，已实现并有日志），与天赋无关 | D3 里「200」按伙伴预设保持现状，不改语义 |

**拍板结论（2026-12-03，用户逐条确认）**：
1. `C2S_191` **授权新增天赋加点分支**：原前提「天赋侧无消费者」被实证推翻 —— `VocationTalentDlgUI.onUpgradeBtnClick()` 发的就是
   `C2S_191{strValue:talentId,intValue:0}`，`NetClient[S2C_191]` 在 `intValue==0` 时交 `TalentManager.talentUpgrade(t)` 用 `strValue` 当 talentId 加 1 级。
   分支只在 `strValue` 命中**本职业** `VocationTalentData.id` 时进入；`leaveMap` 的 `{strValue:mapId}` 与非天赋 id 仍走原回显。
2. **20013 下发总点数**（不是剩余）：客户端 `initTalentData` 把 20013 直接赋给 `TotalTalentPointNum`，剩余由它自己 `总−getTalentPointFromAscription()` 算；
   下发剩余会被二次扣减、加点按钮永久灰。
3. `S2C_4` **tag15 `vTalents` 必须写已学天赋**（不能发空）：`TalentManager.initTalentData(res)` → `refreshTalentGameData()` 用
   `getTalentMsgFromId(id)` 在 `res.vTalents` 里找同 id 的 `TalentMsg`，把 `lv = msg.exp` 回填 ⇒ 发空 = 重登天赋全丢。
   TBC 天赋走 `TBCTalentManager` 的 `currOneTalents`（S2C_49 侧），与 tag15 无关，不存在「两套台账抢字段」。
4. `talentIndex` = **ascription（天赋方案序号，`TalentOpenData.sort` 的档位）**，不是节点下标：`190 {it}` / `192 {it1}` 都是它，
   `TalentManager.talentUse` 只切 `currentTalentIndex`；落库键用 `VocationTalentData.id`（节点）+ `p.talentIndex`（方案）。
5. 天赋点来源 = **等级 × 1（inferred）** + GM `addtalent`；节点门槛 `needPoint` 按客户端语义当「该 ascription 累计投入门槛」，不是单次消耗。
6. `C2S_200` 维持伙伴技能预设语义不动（无天赋消费点）。

**待确认口径（阻塞 Stage 2 建模）**：
1. 天赋点（talentPoint）获取：三张表都**没有**「按级给点」列 ⇒ 只能按级给（建议每级 1 点，**inferred**）+ GM `addtalent`；是否接受？
2. `talentIndex` 是「职业天赋树的第 N 个节点」还是「该职业已解锁节点列表的下标」？两种映射的落库键不同（`id` vs `index`），需按 `VocationTalentData.row/col` 与客户端 `VocationTalentSubView` 的取值方式定。建议落库用 **talent id**（`VocationTalentData.id`），登录时按 `row/col` 顺序还原成客户端要的下标。
3. `S2C_4` tag15 `vTalents` 与 tag12 `talents` 是否同一份数据的两个视图（冒险 / TBC）？本地无 TBC 天赋台账，建议 tag15 发空（不下发），只补 tag14。

---

## 九、Stage 2 落地记录（2026-12-03）

### 9.1 代码

| 文件 | 改动 |
| --- | --- |
| `server/src/talent.ts`（新） | 天赋表装载（`VocationTalentData` / `TalentOpenData` / `ConstantData`，CRLF 洗列名）；`talentPointsTotal`（等级×1 + extra）、`talentSpentIn`、`talentAdd`（六类拒绝：未知 id / 职业不符 / 满级 / 前置天赋 / needPoint / 点数或等级门槛 / huchi）、`talentReset`（`2×max(spent−20,0)` 封 `resetTianfu_Cost=50`，扣 `p.money` 并归零）、`talentListOf`（TalentMsg{id, exp=等级}） |
| `server/src/skillup.ts`（新） | `SkillData` 逐级行装载；`skillUpPlan`（当前等级行的 `roleLv` 门槛 + `lvUpCostPars="10002,250"` 真花费 + `maxLv` 封顶 + 下一级行必须存在） |
| `server/src/store.ts` | `PlayerRecord` 增 `talents` / `talentIndex` / `talentExtra` |
| `server/src/index.ts` | ①`182` 从「只打日志」改成真扣费升级 + 推 `S2C_193`（`loginSkillList` 与登录 `pushSkills` 共用一份行）；②`191` 加天赋加点分支（仅本职业 talentId 命中时）；③`192` 真扣费重置 + 归零（`nothing-to-reset` 仍回显，扣不起钱回空 ack 防「客户端清了服务端还留着」）；④`190` 校验 ascription 后落 `p.talentIndex`；⑤`S2C_4` 补 tag14 `currSkillIndex` + tag15 `vTalents`；⑥`S2C_3` attrs 补 `20013`；⑦GM `addtalent,<n>` |
| `server/src/progress.ts` | `S2C_24` 的 `20013` 从恒 0 改成 `talentPointsTotal(p)` |
| `server/src/gmisc.ts` | `addtalent` 登记进 `GM_WRITE`（改玩家状态，不是只读） |
| `server/src/rooms.ts` + `index.ts` | 房间成员补 `equipList`/`cpEquipList`/`currEquipUse`：`rooms.ts` 新增 `setRoomDetailResolver(fn)`，`index.ts` 启动注入 `roomMemberDetail`（用 `world.byId` + 逐项 try/catch 兜底）。**不用第三个参数**是为了不打红 `check-negcode-empty` 用字面量钉住的 303/311/703 成功帧 |

### 9.2 门禁（新增 3 项，`acceptance.sh` 186 → 189）

- `tools/check-talent.mjs`：`--unit` **25/25**（点数曲线 / 方案清单 openLv / 六类加点拒绝 / 重置计费与归零 / vTalents 形状 / SkillData 计费与 roleLv 门槛）；
  `--e2e` **16/16**（20013=等级×1、tag14=默认方案、191 落库+封顶 3 级+前置拒绝仍回包、190 落库 talentIndex=3、192 归零、
  182 真扣 250 绑金 + 193 新等级、断线重登后 tag15 带 `{id:1001,exp:1}` 且 `currSkillIndex=3`）。
- `tools/run-talent-e2e.sh`：独立 9354 端口 + `/workspace/.tmp/r322/talent/world.json` 副本，`TALENT_GREEN`。
- `acceptance.sh` 挂入 `teamfuben_unlock` / `forge_unit` / `talent`（前两项是 Stage 0/1 落地但当时未挂，D7 一并补齐）。

### 9.3 回归取证（本轮实跑）

| 项 | 结果 |
| --- | --- |
| `check-hot-login-extend` | PASS（hot frames=320 / old 269，`HOT_VERSIONINFO_CHANNEL_OK`）⇒ 补 tag14/15 后字段集仍与 OLD 侧零差异 |
| `check-talent-echo` HOT / OLD | 双表 PASS（190 `{it:3}`、191 `{strValue:'10004'}` 非天赋 id 仍原样回显、192 `{it1:2}`、null 帧仍是 0 字节 ack） |
| `check-fuben-room` | PASS 84/84（房间载荷加装备明细后结构不变） |
| 官服四样本回放 | 见 §9.4 |

### 9.4 诚实边界

- `talentPointsTotal = lv × 1` 是 **inferred**（三张天赋表都没有「按级给点」列）；官方曲线未还原。
- 加点余量按**客户端同一条式子**（总点数 − 该 ascription 已投入）校验，等于继承了客户端「每棵树的余量各自算」的语义；服务端没有另造全局池约束。
- `needPoint` 当「该树累计投入门槛」用（客户端按钮放行条件就是这么判的），不是单次加点消耗。
- `S2C_197`（额外天赋点）仍不发：本地没有额外点数来源，`vocationExtraTalentPoint` 恒空；天赋面板不依赖它。
- 技能升级只支持 `lvUpCost` 的 `10002`（绑金）/`10003`/`10004`（金币）；表里未出现的货币类型一律拒绝并记日志。
- 天赋加点**不进战斗**：`skillEffect`（如 `damagePromote,0.1`）与 `TalentManager.relevanceSkills` 的联动未接，客户端面板显示正确、伤害不变（与 D2 同口径：本轮不碰战斗数值）。

---

## 十、Stage 3 取证记录（2026-12-03）

### 10.1 服务端门禁

| 项 | 结果 |
| --- | --- |
| 全量验收 | `SUMMARY pass=189 fail=0 ACCEPTANCE_ALL_GREEN`（2026-12-03 02:00 实测；189 = r321 的 186 + `teamfuben_unlock` + `forge_unit` + `talent`） |
| 官服四样本回放 | `OFFICIAL_REPLAY_ALL_GREEN pass=4 fail=0 profiles=s1 1948 relogin 1902`（Stage 2 改动后复跑，`/workspace/.tmp/r322/replay2/`） |
| 覆盖率 | `c2s=1002/1007 gap=5 s2c=822/846 gap=24 handlers=1065 sends=1201`，`COVERAGE_GATE_GREEN` |
| 环境坑（已记录，两处陷阱） | ①`captures/traffic-*.jsonl` 里的**新**文件是测试跑出来的（未设 `TRAFFIC_LOG` 时服务端默认写这里），留着会让 `CAPTURED_C2S_HANDLED` 用探针帧假红（本轮实测 unhandled=350,1567,…）；②但 `captures/` 里的**旧**文件（`traffic-arena-pvp-m4.jsonl` / `chat-integrated-m4` / `guild-sync-m4` / `versioninfo-m4` 与 r322 之前的数字文件）是 4 个「取证自检」门禁的输入，**移走会让 `arena_evidence`/`chat_evidence`/`guild_evidence`/`versioninfo_ev` 四项直接红**（本轮先踩②：pass=185/fail=4）。正解：只归档「今天新增」的探针帧，历史抓包原样保留；本轮最终态 = `captures/` 1002 个历史文件 + `official/`，43 个 r322 探针帧归档在 `/workspace/.tmp/r322/captures-archive/` |

### 10.2 真机（MuMu A=192.168.1.223 / B=192.168.1.228，服务端 `RD_GM=1`，独立 `world-acc.json` 副本）

| 判据 | 硬数据 | 结论 |
| --- | --- | --- |
| 技能升级 182 | 客户端真发 `C2S_182 {str:"10004"}`（`traffic.jsonl`）→ 服务端 `SKILL UP 182 id=10004 lv=1->2 cost=250@10002 money=314993` → 回包 `S2C_193 skillList=[10004@2,10001@1,10002@1,10003@1,10000@1]`；存档 `money 315209→314994`、`skills 10004@2`；技能面板图标角标 `1→2` | **PASS** |
| 天赋点 20013 | 天赋面板显示「已投入 0 点天赋点（**149 点未使用**）」，A 角色 lv149 ⇒ 20013 = 149 生效（下发总点数，客户端自算剩余） | **PASS（点数链路）** |
| 天赋 tag15 持久化 | 探针代 A 发 3× `C2S_191{strValue:"1000",intValue:0}` → 存档 `talents {"1000":3}`、`talentIndex=1`；重登 `S2C_4 currSkillIndex=1、vTalents=[{id:"1000",exp:3,itemId:""}]` | **PASS（协议层）** |
| 天赋面板可点击 | 面板树区**空白**、无节点可点（`VocationTalentSubView` 已加载、无 JS 异常）。已排除服务端：`vTalents` 已下发、点数为真；`talentGameData` 仍空 ⇒ **客户端本地 `VocationTalentData` 取不到根行**（`getTalentFromVocationAndLevel` 过滤后为空），属客户端数据/资源侧缺口 | **BLOCKED（客户端）** |
| JS 异常 | A 端整场 logcat `TypeError|ReferenceError|SCRIPTFANYI` = **0**（`logcat-A-stage3.txt`） | PASS |
| 集合石 303「查看」崩溃复测 | 集合石三个页签均「当前无组队信息」：探针用 `test3` 建 `f1001` 房间后列表仍空（客户端只展示满足条件的房间），**未能构造出可点「查看」的房间** ⇒ 本轮无法复测 | **未复测** |
| 双人同房 → 统一切图 → 双端结算 → 回城 | 同上（需要先有可加入的房间），本轮未执行 | **未执行** |
| 铁匠铺 强化 | 角色装备材料为 0，面板「强化」按钮置灰，客户端不发 `C2S_53`（服务端 53/54 链路已有 `forge_unit` e2e 27/27 覆盖） | **未点击**（缺材料夹具） |

### 10.3 诚实边界

- 真机只覆盖到「技能升级」这条完整闭环（客户端发帧 → 服务端扣费落库 → 回包 → UI 变化 → 存档对账），天赋只覆盖到「点数 + tag15 往返」，铁匠铺与双人团本未在真机上跑通。
- 天赋面板空白若要在真机可玩，需要客户端侧补齐 `VocationTalentData` 根行（`profession==vocation && lv==1`）或修 `TalentManager.refreshTalentGameData` 的取值；这不在服务端可改范围，已按「重大事实」记在本节，不在本轮擅自动客户端。
- 303 崩溃的服务端侧修复（成员 `equipList/cpEquipList/currEquipUse`）已随 Stage 2 提交，但**缺少真机复测**，不能宣称已修好。

### 10.4 复跑日志位置

- 全量验收：`/workspace/.tmp/r322/acc/full.log` + `logs/`
- 四样本回放：`/workspace/.tmp/r322/replay2/`
- 真机：`/workspace/.tmp/r322/rd/`（`traffic.jsonl` / `server-acc.log` / `logcat-A-stage3.txt` / `A-*.png`）
