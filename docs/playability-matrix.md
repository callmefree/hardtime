# 可玩性进度矩阵（playability-matrix.md）

口径：每行一个切片。`静态表就绪` = 服务端能从 `server/data/config`（585 张官方表）读到该切片需要的全部数据；
`官服已录` = 有对应的官服短录（`captures/official/*`）；`自服真实现` = 服务端由真实状态机+存档驱动（无静态回放）；
`MuMu 实测` = 真机（MuMu 192.168.1.223:5555）走通且 logcat 无 P0 报错；`遗留边界` 见 docs/round-*-boundary.md。

| 切片 | 静态表就绪 | 官服已录 | 自服真实现 | MuMu 实测 | 遗留边界 |
| --- | --- | --- | --- | --- | --- |
| **S0 静态数据地基** | ✅（2026-11-24 r284 清点完毕，见 round-284-boundary §2/§3） | — | 7 领域真读表 + 掉落/刷怪自拟 JSON + 技能仅取 id；服务端无大面积硬编码 | ✅ i18n 复验（logcat 仅剩官方也没有的 LabourDayBoxAwardData） | WYW*/ZhanTuan* 16 张表本地缺；~~`tasks.ts:43` 假任务 bug~~（r285 已修，995 条无假行）；技能数值 0/2287 接入 |
| **S1 基础在线闭环** | 是（MapConfig/MonsterData/MapTransferData） | 是（20261124-s1：登录骨架；切图样本在 20261123-1902 L1372-1412） | 登录初始化/移动/切图/断线落档已实现（`index.ts:16074 enterMapAt`、`:16169 doTransfer`） | ✅ r285 真机闭环：大地图点传送阵 → `C2S_211{m1001,1}` → `S2C_201` → 进 m1003(158,7) → 刷 33 怪 → 强杀 `SAVE on close map=m1003 at 147,41` → 重登回 (147,41)；怪物贴图/名称血条可见 | 201 缺 dir；AOI 全塞 33 怪一帧；~~官服对拍待修 proto-diff 分段器~~ → r318 Stage 1 已接：`tools/check-official-segment.mjs` 把「回放行窗口 ↔ 连接段」做成常驻门禁（实测 relogin 窗横跨 11 条连接、1902 窗口单段）；元旦礼包弹窗/死亡循环干扰操作（见 round-285-boundary §4/§5） |
| **S2 核心战斗闭环** | 是（MonsterData/SkillData/BuffData/drops.json） | 是（20261124-s1 的 S2C_4/S2C_193 技能载荷 + 全片 0 条 S2C_196 口径） | 普攻/技能/死亡/复活/掉落/拾取已实现（r266-r271）；r286 修掉「196 的 auto=0 把 skillInfo.type 刷回 0」根因（auto 归一：非默认技能=1）+ 按职业补技能 + 快捷栏 auto 语义迁移（`index.ts:15071 ensureVocationSkills`、`index.ts:16748` 登录栏位块） | ✅ r286 真机闭环 + 全量验收 154/154 全绿（`ACCEPTANCE_ALL_GREEN`）：自动战斗发 `C2S_111{20002001,Mb1003005-s3}` → `S2C_111 hurt=52` → 血条 0/128 → `DROP money=8 I0110107×2` → 客户端「获得: 暗金×9」→ 强杀重登金钱 69/位置 (148,39)/背包 I0110107×9 全保留 | 伤害公式为本地设计值（`progress.ts:16`/`combatstat.ts:97 ARMOR_K`，MonsterData 防御列未接入）；201 缺 dir、AOI 全塞一帧；复活面板字段未对拍官服（round-286-boundary §6） |
| **S3 物品与养成闭环** | 是（ItemData/EquipsData/ShopData/邮件相关表） | 否（官服 4 份抓包里 S2C_51/152/153/154/155/222 全零样本） | 背包/穿脱/商店/邮件均已实现；r287 修三处：51 脱装补 `S2C_11`（`index.ts:12492`）、邮件领取补推 `S2C_10`（`index.ts:603`/`:12938`）、装备附件落 `bag 4`（`index.ts:577`） | ✅ r287 真机：邮件面板 4 封 `isHaveAttach:1` → 真实触摸「一键领取」(503,1060) → `C2S_154{it:1}` → `S2C_10 addList` 4 件（装备那件 `currIndexX:4`）→ `S2C_154` → 列表全 `isHaveAttach:0`、存档 bag4 出现 F02000012；全量验收 **155/155 全绿**（新增 `s3_items_e2e` 37 断言） | 穿脱/商店仅协议级 e2e（真机入口受限：EquipTips 置灰、ShopDlg 只在竞技场/世界BOSS）；S2C_10 形态差异（P2）；邮件无服务端造信通道（round-287-boundary §6/§7） |
| **S4 任务与推进闭环** | 是（TaskData 995 行；`finishCondition` 已实现 9 个函数：`F_KillMonsterByTid`/`F_KillMonsterRandomByTid`/`F_KillMonsterSType`/`F_KillMonsterMType`/`F_KillMonsterByQuality`/`F_SubmitItem`/`F_PlayerLevel`/`F_CopyMapSucc`/`F_HydCount`） | 否（主线推送无独立协议，C2S_421 官服 0 帧；对拍靠源码 + 抓包的 Accepttask 家族时序） | r288 五处实现：`grantReward` 经验走 `applyExp`+`pushAttrs`（`index.ts:15360`）、`C2S_422` 状态机校验+真扣交物品+推 S2C_10（`:12637`）、`C2S_421` 重复接取回包、抽出 `acceptTaskCore`（`:15432`）、新增 `autoAcceptMainlineTasks` 主线自动接取（`:15491`，登录 `:17027` 与提交后 `:12690` 两处调用） | ✅ r288 真机：登录即 `S2C_421{TM1001002}`+HUD 主线「剿灭鼠人 0/3」→ 杀 3 只 `Mb1001003` 出 `S2C_423 1/3→2/3→3/3` → TaskInfoDlg「完成任务」按钮 (343,845) → `C2S_422` → `S2C_10×2`+`S2C_11`+`S2C_422`+`S2C_428` → 主线自动续接 TM1001003、HUD 换成「林中的群狼 获得硬鳞肉 0/3」；新增 `s4_task_e2e` 32 断言 | `TaskNpcDlg` 的 listTask 恒 0 行、「前往」不移动**已定案为客户端行为（P2）**：前者是 `TaskNpcDlg.refresh@1671` 的空数组 truthy + `updateTask@3472` 无条件覆盖（开面板不产生任何协议帧），后者是 `ThingPlayer.ts:2699` 同目标闩锁 + `doAutoMove@6811` 隐式 false + 自动任务 3 秒抢跑（diag10/11 反证链路本身通，+13 包）；拾取/升级的进度延迟已在 r289 修（round-289-boundary §2/§3/§4）。NPC 可点命中区抓不到；`S2C_423.it1` 恒 0；auto 类 26 条件接取即完成 |
| **S5 外围系统闭环** | 是（r289 清点：竞技场 6 张 / 公会 7 张 / 帮派 11 张全部就位，`FamilySkillCfg` 1,510 行、`GuildPKBaokuData` 319 行、`GuildUltBuffData` 126 行，见 round-289-boundary §7） | 部分（竞技场榜 631 已对齐、424 日常面板 12 行/剩余毫秒已对齐；公会/帮派无专项短录） | r290 已落地：每日任务台账 `server/src/dailytask.ts`（12 条上线、活跃度取 `finishResultPars`、跨本地日重置）+ `springdaily.ts` 去种子化并新增 `hyAddHyd` + 424 真 12 行/剩余毫秒 + 422 日常领取分支（`index.ts` 422 handler 顶部）+ 击杀/购买/强化/竞技场四类事件推进；竞技场新增 C2S_633 handler 与 `pvpSignUp`、640 的 `isBaoMing/type/baomingCount/leftTime` 按报名态（`arenapvp.ts`）、631/632 补推 640+643 | 部分 ✅ r290：每日面板真机 12 行（「签到1次 1/1 领取」「干掉1200只普通怪物 0/1200 未完成」「干掉8只稀有BOSS 0/8 前往」…）+ `time` 显示「15时46分08秒」+ 点 `btnLingQu`(588,648) → `C2S_422{TH001}` → `DAILY CLAIM hyd+10 => day=10 week=10` → 面板日/周活跃 10、行转「已完成」→ 强杀重登 `txt_day=10/txt_week=10` 保留；竞技场仅协议级（隔离服 42/42），真机入口未上机 | 活跃度档位领取（425）与 `dayIndex/weekIndex` 未验；日常事件仅接 4 类（签到/公会捐献/点石成金/大使馆/货栈/精造/开箱 7 类未接线）；公会/帮派三处 P0（BOSS 血量差 38 倍、fbp001 进图不校验、捐献写死）留待下轮（round-290-boundary §5/§7/§8） |

## S0 清点结论（本轮）

1. **服务端已有官方配置表副本**：`server/data/config/` 585 张 `.txt`（utf-8、`\r\n` 行分隔、反引号字段分隔），是官方 1.0.486 配置包的子集（官方 601 张）。缺的 16 张全是 WYW*（问鼎/王位战类活动）与 ZhanTuan*（战团），S1-S5 均不依赖。
2. **客户端配置包版本是 UI 裸 key 的根因**：官方真机 `bunderVer=libfilename=94730`（`getGameverisonBypid?pid=yxmxttap`），对应包 601 张表含 `UIFanYiData.txt`/`ScriptFanYiData.txt`；自服客户端此前走兜底分支拿到 `031aa`（519 张，无译文表）。已在 `server/src/resproxy.ts` 让 `/remote_data/config.ver` 应答 `94730`。
3. **官方 CDN 的 `remote_data/config.ver` 已 404**，说明兜底分支在官方侧已废弃，libfilename 是唯一正路。

### S0 清点明细（r284 两只只读子代理，报告在 `/workspace/.tmp/r284/`）

- **服务端接入**：地图/传送/怪物/物品/装备/任务/商店 7 个领域真读表（`maps.ts:20/65`、`monsters.ts:77`、`items.ts:27`、`equips.ts:70`、`tasks.ts:52`、`shop.ts:44`）；掉落与刷怪点官方无表，用 `server/data/drops.json` 与 `spawns.json`+`official-points.json`；技能表只取 id（`mzstat.ts:48`、`combatlog.ts:164`），数值 0/2287 接入。
- **裁剪比例即覆盖上限**：MapConfig 85.6%、MonsterData 89.4%、ItemData 83.5%、EquipsData 90.6%、SkillData 69.3%、TaskData 90.9%、BuffData 66.3%。
- **写死面**：`progress.ts:11/16` 等级经验公式（无官方表可依）、`combatstat.ts:97 ARMOR_K=300`、`combatstat.ts:74-85` 装备兜底、`index.ts:15395-15410` 16 个战斗常量。
- **确定性 bug（r285 已修）**：`tasks.ts:38 splitRows` 原从 `for(i=1)` 起 ⇒ 每张任务表多一条 `id="string"` 假任务；r285 改为 `i=2` 后 `loadTasks()` 995 条、无假行（其余加载器本来就 i=2 起）。
- **S4 门禁**：`TaskData.finishCondition` 需先建「函数名→条件评估器」映射（F_KillMonRandomByTid 355 + F_KillMonsterByTid 269 + F_SubmitItem 106 = 730/1,095 行），否则只能覆盖 33%。

## 每轮更新约定

- 每轮改动后更新本表对应行的 5 个格；`遗留边界` 一栏必须能指向 `docs/round-<n>-boundary.md` 的具体小节。
- 不允许在没有 MuMu 实测证据的情况下把 `MuMu 实测` 写成「是」。
