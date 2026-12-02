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

**待确认口径（阻塞 Stage 2 建模）**：
1. 天赋点（talentPoint）获取：三张表都**没有**「按级给点」列 ⇒ 只能按级给（建议每级 1 点，**inferred**）+ GM `addtalent`；是否接受？
2. `talentIndex` 是「职业天赋树的第 N 个节点」还是「该职业已解锁节点列表的下标」？两种映射的落库键不同（`id` vs `index`），需按 `VocationTalentData.row/col` 与客户端 `VocationTalentSubView` 的取值方式定。建议落库用 **talent id**（`VocationTalentData.id`），登录时按 `row/col` 顺序还原成客户端要的下标。
3. `S2C_4` tag15 `vTalents` 与 tag12 `talents` 是否同一份数据的两个视图（冒险 / TBC）？本地无 TBC 天赋台账，建议 tag15 发空（不下发），只补 tag14。
