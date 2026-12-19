> EXP-001 影子模式 S1 已立（静默观测中），见 docs/shadow-experiments.md。
> **Batch 63（2026-12-19，agy 审查 batch62 两处 + 公会/活动 4 处假战力）**：(1) 宝箱 magnificationCount 下限：`copyscene.ts boxListBody` 的 `magnificationCount` 由 `Number(opts.magnification??0)||0` 改为 `mult=max(1,magnification)`，与 boxCount 对齐；旧值 0 会让 `TeamFubenBoxDlg.getBoxsCount`（`boxes.length*magnificationCount`）总数算成 0 ⇒ 击杀 Boss 后显示 N/0、isOpen=false、队长模式一键开启被 `SCRIPTFANYI002259` 拦下；客户端仅 `magnificationCount>1` 显示多倍图标，归一为 1 不误显；343/727 两处调用核过（343 不读该字段）。(2) 伙伴池空 accountId 串池：`rooms.ts` 新增 `partnerPoolOf` —— ownerId 缺失/owner 不存在/owner.accountId 为空一律 `[]`，仅 accountId 非空且相等聚合；`index.ts setPartnerPoolProvider` 改调它，删除旧 `!ownerId→all` 与空串互串；同类 `World.listByAccount` 为登录原语不改，`fuben_room:2003` 已有守卫。(3) 公会/活动假战力：`guild.ts memberOfPlayer` 与 `guildsync.ts applyToGuild` 的 `1000+lv*20` 迁 `zhanliOf`（含装备）；`guildmine.ts:496`（存档 GuildMember 无装备，优先真 m.zhanli、旧档兜底）、`wywecombat.ts:164`（isRobot 机器人无装备）保留公式并注释；其余 1000+lv*20 残留（liaotian/mzstat/rooms 兜底/arena 拟合等）登记无装备来源。测试：新增 `test/behavior/batch63-partner-zhanli.test.mjs` 3/3（magnification=0/缺省→1 且 boxCount 对齐、多倍保留；空 accountId 空池/同账号取其他角色；公会成员/申请战力含装备）；`check-guild-sync --unit` 23/23。门禁：`gate:static` EXIT=0；`check-coverage-hot` GREEN（c2s=1002/1007 s2c=827/846 handlers=1101 sends=1233）；`npm test` **2893/2893**；`regress` **26/14**（= batch62 基线，较 HEAD p2 24/16 的 probe-crit/probe-room 转绿，无新增失败；probe-guild 不读 zhanli）；`acceptance-parallel` **186/189**（player_menu 既有基线 / coop_fuben 并行偶发隔离 13/13 COOP_FUBEN_OK / rd_items_e2e 3.2 已 git stash 在 HEAD 复现同红=既存、与本批无关）。提交 `8aa85d4` 已推送，CI run `50425970821` success。部署 v01：备份 `world-before-batch63-20261219-093457.json`（md5 ccb3b1a8…，前后 world 一致）；spawns/official-points/drops 三件套与 v01 md5 全一致无需同步；tar 排除 server/data 同步源码 + `fit-config.py --verify` CONFIGFIT_VERIFY_OK；重建镜像 `sha256:2ca7211e…` force-recreate，Up healthy、14 modules/1101 handlers、listening 9100、日志无 no handler/ERROR、code=-1=0、config.ver 94730。报告 `/workspace/.tmp/batch63/report.md`。
> **Batch 62（2026-12-17，宝箱状态/一键345、房间303同步、成员真实战力装备、伙伴池=同账号其他角色）**：依据 batch62a 只读审计（报告 `/workspace/.tmp/batch62a/report.md`）。(A) `boxListBody` 改按场景 Boss 击杀/已开判定 state：未击杀 UNCLAIMED(0)、击杀未开 CLAIMABLE(1)、已开 CLAIMED(2)，boxCount 仅在 CLAIMABLE 下发倍率数；343/727 传场景 dead/opened 与房间 teamMode/allocationType；新增 345/729 一键开启（默认模式需≥1 个 CLAIMABLE，队长/团队模式需全部 CLAIMABLE 才可一键，成功后置 opened、走 202/21/321/323 与首杀结算；无官服帧，证据等级=客户端 `client-hot-486/FubenBoxDlg.ts:1`、`TeamFubenBoxDlg.ts:1`、`FubenBoxMonsterItem.ts:1` 判定语义，报告已标注）。(C) 房态推送号按房间地图家族：302/310/347 英雄/普通房与 782 大秘境房 S2C_303（`FubenRoomDlg`/`FubenManager` 监听），702/团本房 S2C_703（`TeamFubenManager`/`TeamFubenRoomDlg` 监听），`broadcastRoom`/邀请/匹配统一 `room.pushId ?? roomPushId(room.mapId)`，人数与两处界面同源刷新。(D) `memberOf` 战力改 `zhanliOf`（基础斜率+当前装备页实例战力）、`equipLvOf` 真实装等；`roomMemberDetail` 直接返回 `viewPlayerOf` 完整快照（playerMsg 含 equiplv/外观字段、attrs、16 槽定长 equipList/cpEquipList、skillList、currEquipUse），房间广播/720/队伍视图同源合并。(E) 删除 `YB_PARTNERS` Lv8 假佣兵与 `RECRUIT_POOL` 假招募池；`partnerCatalog/partnerPlayers` 改由 index.ts 注入世界态：同一账号内除自己外的真实角色（真实等级/装等/战力/装备），按 `MapConfig.partnerLvRequest`（缺列时回落 conditionMagicList 的 checkPartnerLv）过滤副本等级；327/717/1072/945/974/1006/1010 及竞技场/公会龙/篝火/世界 Boss/伙伴槽等调用点全部传 owner；1006/1010 同口径按 `GuyongbingData.mapLvRequire/mapEquipeLvRequire/combatRequire` 筛选，1010 每行 teamId=`yb-<角色id>`、power=真实战力、playerInfo=完整 ViewPlayer、price=`requireGold`，无可用角色返回空列表/空态（不再下发假佣兵）。测试：新增 `test/behavior/batch62-partner-box-room.test.mjs` 4/4；隔离探针 `/workspace/.tmp/batch62/probe-b62.mjs` **44/44 PASS**（自定义 test1 账号5 个达标其他角色，覆盖 343 状态/345 默认与队长模式/303 推送/真实战力装等 16 槽装备/327/328/329/1006/1010/空态）；`check-yongbing` unit 47/47、e2e 29/29（本地世界空态兼容）；更新 check-{copy-scene,room-sync,fuben-room,team-fuben,partner,tbc,guild-long,kaorou,battlefront,worldboss,yongbing} 与 CI 无数据守卫。门禁：gate:static EXIT=0；coverage GREEN（c2s=1002/1007 s2c=827/846 handlers=1101 sends=1233；345/729 入 BODYLESS_KNOWN）；npm test **2890/2890**；acceptance-parallel 185/189（partner/fuben_room 探针修复后已隔离复跑 39/39、89/89；player_menu 既有基线，coop_fuben 并行偶发隔离 13/13）；regress **26/14**（batch61 为 25/15，失败集少 probe-room，其余逐项一致；world.json 恢复 md5 ef5ab221）；official replay **4/4** `OFFICIAL_REPLAY_ALL_GREEN`。提交 3cca539 + 0167025 已推送；CI 首跑 50036024385 因 CI 无 server/data/config 失败于新单测与 team-fuben 的 MapConfig 读取，已加无数据回退后 CI run **50036625769 success**。部署 v01：备份 `backups/world-before-batch62-20261217-185328.json` 与 `...-185646.json`（md5 ccb3b1a84107fb905fe827e265a80669，前后 world 不变），同步 23 个 server/src 文件、重建镜像 `sha256:3794de15…`、force-recreate 后 Up healthy、14 modules/1101 handlers、listening 9100、日志无 ERROR/no handler/code=-1。真机 ADB 实查：部署前后两次连接 `100.84.252.102:7555` 与 `192.168.1.234:5555` 均 tcp 超时、adb devices 无设备在线，未取得真机前后截图/未代操作；逻辑验收以隔离探针为准。报告 `/workspace/.tmp/batch62/report.md`。
> **Batch 61（2026-12-17，排行榜/召唤次数/首通/倒计时显示数据修正 + F_CostGold 累计消费钻石台账）**：用户 12-17 视频登记 6-9。证据与根因：(6) 宝石排行：`client-hot/HuoDongRankManager.ts:1` `initConfig` 只按 `HuDongPaiHangData` 的 `hdph_01/02` 建表，旧 2121–2128 复用巅峰 `nshd_*` 表且下发合成对手（`BOT_NAMES`）⇒ 列表空白/占位/名次错位；改 `social/rank.ts` 分族读取（巅峰 `newServerHuodong*` / 活动排行 `HuDongPaiHang*`）、移除全部假名、`myRank/rankList/topData` 同源；神器=星辰结晶×1+苍穹之心×3+泰坦宝珠×30、宝石=插槽重塑器×1（RuleData），累计获得走 `p.itemGainTotal`；2127 无 dailyGift 下发 1 行 `intValue=1` 防空 body 崩。(7) 符文召唤：`FuwenCallDlg.ts:1` 直接渲染 `bindGoldCount/goldCount(20)`，旧 981/982 下发 `p.gold` 余额（48015）⇒ 「今日剩余召唤 48015/20次」；改 `fuwen.ts` 按 `goldUsed` 日重置算剩余次数（单抽 1/十连 10），用尽拒绝，仍记 `diamondSpent`。(8) 首通竞速：`HaiWaiActive.ts:1`/`JingzhuDlg.ts:1` `1!=playerState` 显隐「已击杀」，旧 `haiwaiactive.ts` 对 25+ 行恒发 2/3 并塞占位玩家 ⇒ 未打过的黑暗高塔/魂灵研究院也「已击杀」；改 `shoutongAchieved` 用 `p.fubenClears`/`p.zhanQian.killsAll` 真实判定，未达成=1 且空队伍，达成=2、已领=3，1472 未达成/重复拒绝并真发 gerenReward。(9) 活跃度战令：`ZhanLingDlg.ts:1` 把 426 `time` 直接传 `TimerComp.startTimer`（剩余毫秒，`TimerComp.ts:1`），旧下发绝对结束毫秒（~1.8e12）⇒ 20823 天；改下发 `seasonEnd-now`。(F_CostGold) 新增 `core/spend.ts` + `p.diamondSpent`，38 处 `p.gold` 扣减统一记账；`progcond.ts`/`lunzhi.ts` 接入（阈值 0 福利礼包可领、200+ 按真实分子）；同类：巅峰 1866–1873 各榜改真实积分口径（等级=角色等级、战力=zhanliOf；符文抽数×10/衬衫获得×2/强化消耗×1/鎏金=充值）与真实任务进度、结算 22:00，等级榜不再 947/505/392；SpringPeak 2042 去「玩家1/2/3」改真实玩家 + hd_costgold 接 diamondSpent；试炼 WorldBoss 1834/1835 倒计时改剩毫秒（客户端 `startTimer`/`>=18e5` 判据）。测试：batch61 行为测 5/5、更新 check-{rank,fuwen,haiwai,zhanling,xbtrain,springpeak,springreal,worldboss} 与 p1-basic/ b25a/batch60 探针；隔离探针 `/workspace/.tmp/batch61/probe-b61.mjs` **26/26 PASS**。门禁：gate:static EXIT=0、coverage GREEN（1002/1007 827/846 1099 1233）、npm test 2884/2884、187/189（player_menu 既有基线，coop_fuben 并行偶发、隔离复跑 13/13）、regress 25/15（失败集与 batch60 一致，无新增）、official replay 4/4。提交 4c8158f 已推送 CI 49982971062 success；部署 v01：备份 world-before-batch61-20261217-132143/132325（md5 c95af05d… 前后一致），镜像重建、healthy、1099 handlers、无异常。真机只读截图 `100.84.252.102:7555` 在线，部署前后只读截图 `/workspace/.tmp/batch61/shots/adb-{pre,post}-fixed.png`（系统桌面，未操作）。报告 `/workspace/.tmp/batch61/report.md`。
> **Batch 60（2026-12-17，一键广告/活动目标/累计充值/限购全族 + 冒险指南/新兵训练进度）**：用户 11:01 视频 + 11:40 截图（lv45）。根因与修复：(1) 一键广告：`GuangGaoFuLiView` 读 495 `intValue` 为**已看次数**（显示 `times-f`、点击守卫 `times-f<=0`），旧 495 发**剩余次数** ⇒ 新号 f=times 恒 0/3 且「次数已满」；改 495 下发 `adUsed`（`adlw.ts`），497 保持 batch57 一键结算全部 isWatchAll 位。(2) 老兵与收藏家目标：`lunzhi.ts acceptRow` 假进度（目标值当进度）+ status 按行序仅首行可领 + 领取不发奖；改 `lzProgress` 按真实台账复算（F_CopyMapSuccType←`p.hgAct.mtype`、F_CostItem←`p.hyTask.costAll`、F_LunZhiWeekRechargeLimit←`p.recharge.total`），status=`claimed?3:(cur>=target?2:1)`、it2=min(cur,target)、651 校验满进度并真发 awards、防重复。(3) 累计充值：累计赞助改读 `recharge.total`（rcSettle 每单 +row.rmb；买 2105 后 total 增加）；存量不回溯（口径=rcSettle 订单，orders 已含）。源晶活动本就读 total。(4) 限购全族：活跃度战令 2105（`RechargeActiveData.activty_zhanling`）474/476 增一次性闸门 + 购买成功置 `zhanling.passBought` 并推 426；`libao.giftListPayload` 493 改按 GiftData.type 返回全部类型（旧仅 1/2 ⇒ 秘宝/洗炼/多彩等面板计数恒 0「买完仍 N/N」）；474/476 对全部 GiftData 礼包回写 libao 台账并推 493、WYHD 推 1573 日/周、SMBZ 回写 `smbz.gift` 推 1286、rcGift2 推 2133；rcSettle 限购拦截。(5) 冒险指南/新兵训练：`miscact.ts` 进度是进程内 Map（无事件写入，612 恒 0、611 需 status2 永不可达）；`xbtrain.ts` 进度恒 0 且按 day 可领（0/2000 可领）；新增 `shared/activity/progcond.ts` 统一条件求值器（F_KillMonsterMType/ByTid/ByQuality、F_EquipLevels、F_FinishTaskMType、F_CardNum/Levels、F_ChenShanLevel/XunLianYingLevel/GouHuoLevel、F_Decompose、F_RechargeLimit；无源 F_CostGold 等 known=false→0 且不可领），新增 `p.mxClaimed`/`p.decomposeTotal` 与 `zhanQian.quality/qualityAll`（zqtOnKill 第 5 参 quality），611/591 满进度才可领；`tbclunzhi` 无玩家态 TBC 族登记下批。测试：新增 `batch60-ad-lunzhi-recharge` 10/10、`batch60-guide-progress` 3/3，更新 check-lunzhi 53/53、check-miscact 71/71、check-xbtrain 33/33、batch59 等 17/17。隔离探针 `/workspace/.tmp/batch60/probe-b60.mjs` **E2E 40/40 PASS**（独立 world+9379）。门禁：gate:static EXIT=0、coverage GREEN（1002/1007 827/846 1099 1233 未变）、npm test **2879/2879**、regress **25/15 与 batch59 失败集逐项一致**（world md5 ef5ab221 前后一致）、acceptance-parallel **187/189**（player_menu 既有基线 + coop_fuben 并行偶发，隔离复跑 **13/13**）、official replay **4/4**。提交 `9b5e6c2` 已推送 CI Run `49973657357`；部署 v01：备份 world、同步 16 文件重建镜像 force-recreate，日志无异常。报告 `/workspace/.tmp/batch60/report.md`（含 5-9 登记确认与条件覆盖边界）。
> **Batch 59（2026-12-16，礼包限购不扣减/抵扣券不扣/重置时间异常）**：用户实测福利页每周礼包 初级/中级/高级藏品礼包（GiftData 121/122/123，limit=3）连买仍 3/3；源晶 2996 买多次不减少；周重置显示 05分50秒。根因：`client-hot/LiBaoView.ts:1` `findBuyCount` 读 493 list[].intValue、`timer.startTimer(Number(a.str))`（`TimerComp.ts:1` 按 ms），旧 `giftResetSec` 返回秒 362400 被当 ms；`giftBought` 只在 500 免费记次，474/476 付费不回写；`b4Commit` spend 后不推 S2C_10（v01 订单实扣 11003：2996→1796，界面仍 2996）。修复：`shared/shop/libao.ts` `giftResetSec` 改 ms + `giftBoughtDayKey/WeekKey` 周期重置（type1 日/type2 周）+ `giftBoughtCount/giftMarkBought`；`recharge.ts rcSettle` 可选 `giftBoughtOf` 周期限购 + `rcGift2MarkPaidByGiftId`；`shop/index.ts` 474/476 付费成功后 `paidGiftAfterBuy` 回写福利页/WYHD/充值礼包2 台账并 `pushSpentItems` 补 S2C_10；`wyhd.ts` 1573 str 改剩余 ms。同类：福利页日/周、WYHD 日/周、充值礼包2 已修；尊享（magic=zunXiangBuy）、基金（magic=fundBuy）、限时礼包（tgMarkBought）无此问题；其余活动礼包二档（MT/LabourDay/…付费档经 476 不回写家族台账）同型潜在缺口已登记（活动窗口均未开）。测试：`batch59-gift-limit-reset` 6/6、b20q 更新、check-wyhd2 40/40、check-gift2133-unit 69/69；隔离探针 `BATCH59_GIFT GREEN 17/17`。门禁：gate:static EXIT=0、coverage GREEN（1002/1007 827/846 1099 1233）、npm test 2866/2866（首跑 b22e 随机红后复跑全绿）、regress 25/15（与 batch58 失败集一致，world/p2 md5 一致）、acceptance-parallel 188/189（唯一红 player_menu 基线）、official replay 4/4。提交 `bed1b11` 已推送 CI Run `49815880836` success。部署 v01：备份 `world-before-batch59-20261216-220927.json`（md5 `0990fd518729a941586618fb488533db` 前后一致），同步 4 源文件重建镜像 force-recreate；Up healthy、14 modules/1099 handlers、listening 9100、日志无异常。真机 ADB 只读截图 `adb-post.png` 仍「网络连接已断开」提示（用户未在线，未代操作），真机实玩复验未完成。报告 `/workspace/.tmp/batch59/report.md`。
> **Batch 58（2026-12-16，圣焰出伤期间角色站桩）**：用户实测圣骑士自动战斗放圣焰有出伤时硬站几秒不放其他技能。证据：SkillData 60004001 `skillType=1`(SHUNFUA)、`castingTime=0`、duration/interval 空、T2 yx 20码；TrapData trap60004001 15码/2.5格、desc1 每秒×3秒（inferred）。客户端 `SkillNetworkManager.ts:1@4219` source=0 走 `handleSkillSource`，@6228 刷新 `lastClickSkill`、@7331 置 `IsSkillIng=true`；`Thing.ts:1@20356` SHUNFUA `SkillTime=1`、`ThingUser.ts:1@2232` 1020ms 才复位；`SkillControl.ts:1@9821`/`PlayerControl.ts:1@11752` 在 IsSkillIng 期间拒绝非默认技能/选目标。旧 `trapdotrun.ts` 每跳 source=0/startSing=-1/attackType=1，1s 一跳续窗 ⇒ 3 秒（神火 5 秒）DoT 全程站桩。官服 8 份抓包 27 帧 source=2 周期/追加伤害帧一律 source=2/startSing=-1/attackType=0（f1002 19/f1012 8；无玩家 60004 样本按此口径 inferred）。修复：`combat_scene/trapdotrun.ts` 周期帧改 source=2/attackType=0，去掉官方不写的 transient/targetId/castingTime/needChong/targetPixesX/Y 零值字段（wire 只到 field14）；伤害/间隔/生命周期不变。同类排查：全仓 id=玩家周期 111 仅 trapdotrun；70004/70008/90004/90020/20021 等陷阱持续技能仅发 S2C_31 无周期帧（19Y 登记），非陷阱 DoT 无周期实现，引导型 startSing 回显无自发重复帧，伙伴 60004 id≠玩家不锁 IsSkillIng。测试：新增 `batch58-holy-flame-rotation.test.mjs` 3/3，b19y 字段集合按官服 source=2 口径更新（相关 27/27）；隔离探针 `/workspace/.tmp/batch58/probe-b58.mjs` **BATCH58_HOLY_FLAME GREEN 12/12**（5 跳 source=2、+1099ms 放 60001001 出伤、血量逐跳闭合、真实帧 +1050~4200ms IsSkillIng=false vs 旧帧形 +1500~5500ms 恒 true）；既有 B19Y e2e 19/19。门禁：gate:static EXIT=0、coverage GREEN（1002/1007 827/846 1099 1233）、npm test 2860/2860、regress 25/15（失败集与 batch57 逐项一致，world/p2 md5 一致）、acceptance-parallel 188/189（唯一红 player_menu 既有基线）、official replay 4/4。提交 `e6bfe58` 已推送 CI Run `49806904069` success。部署 v01：备份 `world-before-batch58-20261216-212429.json`（md5 `0990fd51…` 前后一致），同步 trapdotrun.ts 重建镜像 force-recreate；healthy、14 modules/1099 handlers、listening 9100、日志无异常。真机 ADB 192.168.1.234:5555 只读截图 `adb-pre/post.png` 仍停在「网络连接已断开」提示（用户未在线，未代操作），真机实玩复验未完成。报告 `/workspace/.tmp/batch58/report.md`。
> **Batch 57（2026-12-16，一键领取类对齐官服：职业战令/基金/一键广告）**：用户实测圣骑士战令官服点一下全部收取、私服只给一个；基金逐个点；一键广告点了没法一键领全部。客户端证据：`CareerStationOrderDlg.ts:1@5748` / `JiJinView.ts:1@7318` 的 getReward 都发 `{it2:-1,it3:lane}`（档位 id 丢弃）；`GuangGaoFuLiView.ts:1@3780` 每行 `showAd(i.id)`→`AdManager.ts:1@8355` C2S_497 `{str:adId}`，无批量协议；`advertData.isWatchAll=1` 标出 GGFL10001–10006 addItem 位。官服抓包含 491 问答 / 495 23 C2S+21 S2C（空 list+str=0），492/932/497 均 0 帧。修复：新增 `fundClaimPick` 一次领该层全部达标未领档（492 回全量 strs+真发奖+推531）；`cfClaim` 返回 cfgIds/全部 items，932 合并 S2C_32 并回全量；919/1314/1684 同型改全领（1577/427/1484/2148/2154/1208/1582/1585/622/154 本已全领，802/1682/1942 单档请求登记不改）；`adlw.ts` 解析 isWatchAll，497 一次结算全部 watchAll addItem 位（逐位 used、times 封顶、耗尽 -1）。测试：新增 `batch57-oneclick-claim.test.mjs` 4/4，b20q/check-{adlw,careerleichong,labourday,halfyear,mt,claim-payouts} 更新后绿；隔离探针 `/workspace/.tmp/batch57/probe-b57.mjs` **BATCH57_ONECLICK GREEN 32/32**（492 普通/超级各 30 档全收+逐 tid 对数+再点重拒；932 type7 30 档全收+S2C_32；497 三次用尽 6 位、10001 仅 1 次、第四次 -1）。门禁：gate:static EXIT=0、coverage GREEN（1002/1007 827/846 1099 1233）、npm test 2857/2857、regress 25/15（基线 24/16，新增红0，仅 probe-crit 转绿，world/p2 md5 一致）、acceptance-parallel 187/189（player_menu 既有基线 + coop_fuben 偶发，隔离复跑 13/13 COOP_FUBEN_OK）、official replay 4/4 `OFFICIAL_REPLAY_ALL_GREEN`。提交 `5a06c14` 已推送，CI Run `49799917898` success。部署 v01：备份 `world-before-batch57-20261216-204719.json`（md5 `0990fd518729a941586618fb488533db` 前后一致），同步 10 源文件重建镜像 force-recreate；Up healthy、14 modules/1099 handlers、listening 9100、日志无异常。真机 ADB 192.168.1.234:5555 只读截图 `/workspace/.tmp/batch57/shots/` 显示部署重启后客户端停在「网络连接已断开」提示（用户正在玩，未代操作/未点领真实奖励；领取验收以隔离探针为准）。报告 `/workspace/.tmp/batch57/report.md`。
> **Batch 56（2026-12-16，技能预设应用后天赋点数超支）**：用户实测 lv24 应用推荐预设后天赋页「已投入52点天赋点（-28点未使用）」。根因：batch52 按 `SkillOrderData.giftIds` 全量写 `VocationTalentData` 节点等级、未按可用天赋点裁剪；天赋总点数=`等级×1`（client-hot-486 `TalentManager` 读 net 20013；面板 `VocationTalentView` 未使用=`getAllTalentPNum−getTalentPointFromAscription`），防护骑士推荐 15/16 恰 52 点（18 节点）。修复：`skill_talent/talent.ts` 新增 `talentNormalize`（按拓扑序=前置在前、同层 needPoint/id 升序保留前缀到预算；预算=总点数，<TalentUnlockLevel 或档未开为 0；合法档原样保留、幂等）；`skillpreset.ts` 推荐方案只覆盖本档并裁剪（保留其它档）；`auth/index.ts enterRole` 登录存量校正（S2C_3 前，changed 落盘并打 `TALENT NORMALIZE`）。同类：全仓 `p.talents` 仅 skillpreset 写；伙伴方案 948/1839/2097/199/1300 只切方案索引、魔能 1298-1302 无点数、神器天赋 2077/2078 独立、一键助手 1771/1772 不写天赋。测试：batch56 行为测 6/6、check-skillpreset --unit 40/40、batch52 5/5；隔离探针 `/workspace/.tmp/batch56/probe-b56.mjs` **BATCH56_TALENT_CAP GREEN 18/18**（lv24 应用 16→投入 24/未使用 0/技能栏 10 格/重登稳定；存量 52→登录校正 24/重登稳定）。门禁：gate:static EXIT=0、check-coverage-hot GREEN（1002/1007 827/846 1099 1233）、npm test 2853/2853、regress 25/15（基线 24/16，新增红 0，仅 probe-crit 转绿，停服还原 world/p2 md5 一致）、acceptance-parallel 187/189（player_menu 既有基线 + coop_fuben 并行偶发，隔离复跑 13/13 COOP_FUBEN_OK）、official replay 4/4。提交 `f82616a` 已推送 CI Run `49786488725` success。部署 v01：备份 `world-before-batch56-20261216-193150.json`（md5 `4b225e895aac41b0d6328f4d7da017c0` 前后一致），同步 3 源文件重建镜像 force-recreate；Up healthy、14 modules/1099 handlers、listening 9100、日志无异常。真机 ADB 192.168.1.234:5555（SDY-AN00）截图 `/workspace/.tmp/batch56/shots/`：登录水果硬糖 lv35 → 天赋页「已投入35点天赋点（0点未使用）」；v01 日志 `TALENT NORMALIZE lv=35 before=52 after=35 asc1:52->35/budget35`，存档 52→35 且 skillQuick 10 格保留。报告 `/workspace/.tmp/batch56/report.md`。
> **Batch 55（2026-12-16，精造首次入口闭环 + regress 三探针修正）**：batch54b 实锤精造入口客户端不可达（EquipTipsBodyView/SelExtendEquipDlg 仅 `forgeAttr` 非空才显示/列选装，全服 0 件带 forgeAttr）。官服口径：RuleData jingzao「精良品质以上挑战装备有几率出现精造属性」；8 份官服抓包 S2C_202/10 掉落帧 8/8 件挑战装备自带 forgeAttr 3 条+forgeScore（lucky=0/stone=0），621/631/1471 去重 2888 件挑战装备 2888/2888 非空（蓝 3/紫 4）；batch53 的 42412 件 0 命中里 993 件装备全为 pType=3 新兵装（0 件挑战装备）⇒ 不矛盾，选「掉落自带随机精造」。修复：`forge.ts fgInitialForge`（place+lvs 候选池、RuleData 分阶品质权重、10 职业评分、uuid 确定性、lucky=0/stone=0）；`shared/equip/forgeinitial.ts fgEnsureInitialForge/fgEnsurePlayerInitialForge` 接线 `bagItemInfoOf`/`playerview.itemInfoOf`/`auth enterRole`（存量登录补齐，已有 forgeAttr 不覆盖）及 addItemToBag0/拾取/任务/创角/GM/邮件/开箱/公会仓。regress 三探针修正（probe-ai 起手帧过滤、probe-hate 按 id 过滤+跑远维持 provoked、probe-single-loop 选非 Boss 低血目标）。门禁：gate:static EXIT=0、check-coverage-hot COVERAGE_GATE_GREEN、npm test 2847/2847、regress 两跑 25/15（基线 24/16，无新增红，三探针绿）、acceptance-parallel 187/189（player_menu 基线 + coop_fuben 偶发隔离 13/13 绿）、official replay 4/4、CI 49766386641 success。隔离探针 batch55 21/21、batch53 30/30；真机 ADB 100.84.252.102:7555 截图 `/workspace/.tmp/batch55/shots/`（装备详情精造区+锤子、铁匠铺选装 2 件）。部署 v01：备份 world-before-batch55-20261216-174042.json（md5 b7f93187 前后一致），listening 1099 handlers 无异常，登录 FORGE INIT 回填 4 件×3 条。报告 /workspace/.tmp/batch55/report.md。
> **Batch 53（2026-12-16，装备精造属性与打造入口缺失）**：用户实测官服「黑暗萨满卫衣」有精造属性 1 阶与锤子打造入口、私服均无。根因：`server/src/index.ts bagItemInfoOf`（S2C_8 背包/装备页与 S2C_10 增量/穿脱帧唯一组装点）漏写 `forgeAttr/forgeScore/lucky/stone`，客户端 `EquipTipsBodyView` 仅 `forgeAttr` 非空才渲染精造区与 `btnJing`（JingzaoDlg 入口，C2S_61/62）；`playerview.itemInfoOf` 反而用 `fgDefaultForge` 按 uuid 伪造 4 条属性/假评分（官服 6 份抓包 42412 件装备 decode 0 条 forgeAttr/stone/lucky ⇒ 未精造默认无属性）；`progress/combatstat` 未聚合 forgeAttr 进面板；`forge.ts` 槽位固定 4、品质权重自拟 `[50,28,14,6,2]`、百分比词条取整成 1、评分只读 8 职业列（表 10 列）、候选池用模板等级，61 无 pending 也落库，69 回伪造默认。修复：`bagItemInfoOf`/`itemInfoOf` 补发精造字段（零值省略保 b20i 389B；未精造默认 0 阶/无属性）、补 `upgradeJieji/refineJieji/needLv/source/fuhuaAttr`；新增 `shared/equip/forgebonus.ts` 汇总已穿当前页已保存属性，`progress.ts` 四维/HP/attrsOf 与 `combatstat.ts` 攻防/攻强法强/面板键并入；`forge.ts` 按 RuleData：精良 3 条/史诗传说 4 条、品质概率 1 阶 30/30/20/20/10（归一）/2 阶 30/40/20/5/5/3 阶+ 30/40/20/6/4、`*Rate` 保留 5 位小数、10 职业 zhanli 评分、`place+lvs` 按实例 `itemLv`、未精造默认空；61 校验 `jingZao=1`/锁已有槽/`type=1` 无 pending 回 -1（e_equip16）/score 用面板等级；69 按 RuleData 重新随机属性并清 lucky/stone；`pushForgeEcho` 回推完整战斗键 1/2/3/5-8/16/17/18。门禁口径：61/62/67/68/69 挂 `so_blacksmith=10`，`SystemOpenData` 无独立精造行；官服无精造帧，按客户端+表实现，未发明数值。同类：已穿 itemInfo 补齐强化/洗练阶级等字段，宝石/圣铸/神器/魔盒走各自协议无同型缺口。测试：新增 `test/behavior/batch53-forge.test.mjs` 6/6、`tools/check-forge.mjs --unit` 42/42、`run-forge-unit-e2e.sh` **FORGE_UNIT_GREEN**（27/27，fixture r322forge1 改 E03030007 jingZao=1）、隔离探针 `tools/run-batch53-forge-e2e.sh` **BATCH53_FORGE_PROBE 29/29 GREEN**（61 预览→保存→S2C_10 带属性/评分→面板 1/2/3/5-8/16/17/18 变化→重登保留→69 重置重随机/归零）；门禁：`gate:static` EXIT=0、`check-coverage-hot` GREEN（1002/1007、827/846、handlers=1099）、`npm test` 2843/2843（干净树 581 pass/829 skip/0 fail）、`acceptance-parallel` 188/189（唯一红既有 `player_menu` 基线）、`regress` 首跑 22/18 二跑 23/17（失败集与 batch52 23/17 逐项一致，跑完停服还原 world/p2）、official replay **4/4**；提交 `d276b20`+`832c157`（CI Run `49734100069` success）。部署 v01：备份 `/vol2/hardtime-v01/backups/world-before-batch53-20261216-142334.json`（md5 `67994fb281d8805c345a4abff787eb5e`，与部署后 world md5 一致；19 角色/492 件、存量 forgeAttr=0 无需迁移），同步 7 个源码文件并重建 `hardtime-server:v0.1` force-recreate v01；Up healthy、14 modules/1099 handlers、listening 9100、日志 no handler/code=-1/ERROR 均 0。报告 `/workspace/.tmp/batch53/report.md`。
> **Batch 52（2026-12-16，技能预设推荐方案「应用」无反应）**：用户实测防护骑士推荐方案（对单体/对群体）点「应用」无反应；v01 日志 04:48:39Z 实证 `C2S_196 {it1:0,it2:15}` → `S2C_196 code=-1` + `SKILL PRESET 196 reject ... reason=no-preset`（无 SYSOPEN 拦截）。根因 `server/src/modules/skill_talent/skillpreset.ts:spRows` 只收 `SkillOrderData.typeValue=2` 的 Custom 行，推荐方案是 typeValue=1（id 15/16），`spIndexByOrderId` 查不到；且旧代码不回写 skillQuick/talents。修复：解析全量 Recommend+Custom 行（含 `skillGift`/`giftIds`），196 `it1=0` 按全表 id 查（Custom 原逻辑不变），推荐方案校验职业后写 `p.skillQuick`（skillIds≤14，auto 10000→0 其余→1）、`p.talents`（giftIds realId→VocationTalentData id/lv 取大）、`p.talentIndex=skillGift`，回 S2C_196 code=0（indexName/index/currSkillIndex/talentList/skillQuick）；handler 落盘；登录 `skillTalentSet` 当前方案回真实 quick/talents。同类：196/198 仅技能预设，魔能/伙伴预设与一键类按钮各有真实 handler，客户端无独立装备预设 C2S。测试：新增 `test/behavior/batch52-skillpreset-recommend.test.mjs` 5/5；`tools/check-skillpreset.mjs --unit` 37/37（同步当前表 Custom id 25..30 陈旧断言）；隔离探针 `/workspace/.tmp/batch52/probe-b52.mjs` **BATCH52_SKILL_PRESET GREEN 17/17**（应用→S2C_196 code0→skillQuick/天赋变化→落盘→重登 payload）。门禁：`gate:static` EXIT=0、`check-coverage-hot` GREEN（c2s=1002/1007 s2c=827/846 handlers=1099 sends=1233）、`npm test` 2837/2837、`acceptance-parallel` **188/189**（唯一红为既有 `player_menu` 基线）、`regress` 23/17（基线 24/16，差集同既有波动组 ai 红/crit 绿/single-loop 红，跑完停服还原 world/p2）、official replay **4/4**。提交 `39ef6a8` 已推送，CI Run `49726285838` success；部署 v01：备份 `/vol2/hardtime-v01/backups/world-before-batch52-20261216-132534.json`（md5 `94a29db2cc1eebaef866936486f9ce91`），同步 skillpreset.ts（md5 `4eae35b213405efc75854e1dc4530aca`）重建镜像 force-recreate；Up healthy、14 modules/1099 handlers、listening 9100、日志无异常，未对线上存档执行迁移。报告 `/workspace/.tmp/batch52/report.md`。
> **Batch 51（2026-12-16，监狱 f1012 通关主线任务不完成：Boss 全死即通关）**：用户实测 4 Boss 全杀/4 箱全开/退出后主线 TM1003034「监狱：首领」(F_CopyMapSucc f1012,1) 仍 0/1。v01 03:54–04:00 UTC 两局日志实证：batch20Z 后每张副本刷 56 只小怪（`COPY MOBS f1012 n=56` / `SPAWN f1012 60`），`maybeFubenClear` 旧判定要求场景内所有怪 dead，两局均出现 `COPY MAP MONSTER BOSSDEAD f1012 n=4 dead=4 box=0/1` 却无 `FUBEN CLEAR`/`S2C_202`；退出 C2S_214 只推 349/340 不补算，fubenClears.f1012 恒 0 ⇒ 任务推进帧 423 从未下发。修复 `server/src/modules/combat_scene/index.ts` 新增 `fubenClearConditionMet`：有 FubenConfig.boss 配置的图以「全部配置 Boss 已死」为通关（小怪不阻塞），无 Boss 配置图保留全怪全死兜底；覆盖 f1001/f1002/f1003/f1012/S_f/fmj/T_f 所有 maybeFubenClear 图（同类排查：TaskData 共 7 行 F_CopyMapSucc，主线仅 TM/BLTM1003034；TZ1005001 pars=-1 与 TZ1005008 pars=2003 属既有配置遗留，登记待查）。新增 `test/behavior/batch51-fuben-boss-clear.test.mjs` 2/2；隔离探针 `/workspace/.tmp/batch51/probe-b51.mjs` **BATCH51_FUBEN_TASK GREEN 16/16**（进本→只杀 4 Boss 留 56 小怪→开 4 箱→202 + 423 1/1→214 退出→存档 clears=1 status=2 count=[1]）。门禁：`gate:static` EXIT=0、`check-coverage-hot` GREEN（c2s=1002/1007 s2c=827/846 handlers=1099 sends=1233）、`npm test` 2832/2832、`acceptance-parallel` 188/189（唯一红 player_menu 既有基线）、official replay **4/4**、`regress` 22/18（跑前基线 24/16，diff 为 batch47 同组 probe-ai 红/probe-crit 绿/probe-single-loop 红，跑完停服还原 world/p2）。存量补记：`tools/migrate-batch51-fuben-clear.mjs`（默认 dry-run、幂等、--apply 前备份）对 v01 快照 dry-run 仅命中 水果硬糖 pmxb7bnbj444 TM1003034（fubenClears.f1012 0→1），**未对线上 world 执行**，待人工确认。部署 v01：备份 `/vol2/hardtime-v01/backups/world-before-batch51-20261216-123532.json`（md5 `5be71975994e61290ec03520bc83b620` 前后一致），同步 combat_scene/index.ts 重建 `hardtime-server:v0.1` 并 force-recreate；`Up (healthy)`、14 modules/1099 handlers、listening 9100、日志无 error/code=-1、容器内可检到 fubenClearConditionMet；提交 `105bd4a` 已推送，CI Run `49719464131` success；报告 `/workspace/.tmp/batch51/report.md`。
> **Batch 47（2026-12-16，伙伴跟随 200ms 连续走点 + 首杀红点 323 同步）**：用户真机复测（08:35 监狱 f1012 全程）反馈「伙伴不跟随只会瞬移」「开箱后目标列表仍带 !」。伙伴根因（v01 日志实证）：`companionStep` 旧逻辑「走到离玩家 followDistance(3) 就停」+ `companionTick` 挂在 1000ms `playerTick`，玩家 5 格/秒 ⇒ 每秒只前进 2~3 格、1~2 秒必破 `COMPANION_WARP_DIST=7`，日志呈「走 2 格→走 3 格→WARP→再 WARP」。客户端口径（client-hot 逐条核）：THING_USER 走 `Thing.addWalkPath` 只读 `points[1]`，`notifyWalk→move2Pos→TweenPos.play` 直接换 tween 不排队；时长=像素距离÷(speed/100)、speed=30 ⇒ 200ms/格；官服 f1012 的 32 条伙伴 13 帧也是「长路径走完再发下一段」、400s 仅 7 条 19。修复：`companionStep` 目标改为站位格（玩家两侧 x±1、y+1，与出生同格）并删掉 followDistance 提前停；新增 `COMPANION_FOLLOW_MS=200` 与独立 `companionFollowTick`（只归队走点，出手/技能仍在 1s tick 的 `{move:false}` 路径，归队路上不参战）；步频折算窗钳到 2 拍（每帧 1~2 格）；`COMPANION_WARP_DIST` 7→24（走楼梯改发长 13 路径，瞬移只留跨层/脚本兜底）；`sendCompanionMove` 统一发帧、MOVE 日志 2s 节流。目标列表根因：那个「!」是 **323 BossInfo.firstKill==1（首杀可领）** 的红点（`FubenView` RedDot.forcedShow(getBossIsFirstKill==1)），**不是**宝箱状态；退出提示才是 `321.boxCount>0`——复测那局日志里 Bs2020002 的箱（19,57，00:33:08 生成）全程无 C2S_541/542，确实还剩一只没开。真正不同步的是 323：324 拒绝分支只 ack 不推 323（注释自 batch33 起就写着要推、代码没推）、出本后在城里补领走「场景已销毁」分支也不推、成功分支一律推全 2/0 抹掉其它 boss 红点。修复：新增 `shared/fuben/bossinfo323.ts#buildBossInfo323`（combat_scene 与 fuben_room 单一真源），324 三条路径（拒绝/成功/城补领）全部推 323，成功只把领过的 boss 置 2/0。同类排查：召唤物归队不走「提前停」、1s tick 补 5 格≈玩家 5 格/秒，无同病（未改，登记）；大秘境 792/798 家族另一套 bossInfo 不动。验收：隔离服 `check-21f-companion-move.mjs` **B46B_COMPANION_MOVE GREEN 10/10**（1.6s 6 帧逐格、20 格楼梯 12 条长 13/0 条 19、>24 格才 19+13）；连续走路模拟 15 帧/间隔 199ms/0 条 19；新增 `test/behavior/b47-chest-firstkill-sync.test.mjs` 4/4，b21f/b46b 按新口径更新；`gate:static` EXIT=0（COMPANION_GATE_GREEN 已钉 200ms 跟随定时器）、`check-coverage-hot` GREEN（c2s=1002/1007 s2c=827/846 handlers=1099 sends=1233）、`npm test` 2823/2825（红 batch33 541 开箱随机掷骰、25B grant-core 满负载计时，均单跑绿）、`regress` 23/17（基线 24/16，diff 仅 probe-ai 红/probe-crit 绿/probe-single-loop 红，与 batch46B 同组既有波动）、`acceptance-parallel` 188/189（唯一红 player_menu 既有基线 equipUse=3 vs 探针 2）、official replay **4/4** `OFFICIAL_REPLAY_ALL_GREEN`。部署 v01：备份 `/vol2/hardtime-v01/backups/world-before-batch47-20261216-091614.json`（md5 `28b2b830…` 与部署后 `/data/world.json` 一致），同步 6 个源码文件（index.ts / core/types.ts / companions.ts / bossinfo323.ts / combat_scene/index.ts / fuben_room/index.ts）重建 hardtime-server:v0.1 并 force-recreate；Up healthy、14 modules/1099 handlers、listening 9100、日志 no handler/code=-1/ERROR 均 0、world md5 前后一致、远端可检到 companionFollowTick/buildBossInfo323。提交 `0568314`（代码）+ `14a8107`（看板）已推送，GitHub CI Run `49691303981` success。报告 `/workspace/.tmp/batch47/report.md`。
> **Batch 46F（2026-12-16，召唤物可见：宠物资源补齐 + 回血 S2C_11 + 攻击节奏 + warp 只发 19；46 线收尾）**：复核 batch46 审计清单逐项：① 资源：batch23a 误按 `ZhaoHuanWuData.model`（`lr_bao`/`lr_xiong`）查官服 CDN，实际客户端 `Thing.onLoad`/`HeadFollower` 用 `resId` 列（`lieren_jl`/`lieren_airen`）；从官服 CDN 拉取并部署 9 个缺失文件到 v01 cdnroot（`spine/monster/lieren_jl`、`lieren_airen` 各 .json/.atlas/.png 6 个 + `images/monsterhead/lieren_jl.png`、`lieren_airen.png`、`I0160014.png` 3 个），`ZhaoHuanWuData` 19 个 model/resId、atlas 页图、15 个 babyHead 全量核对齐全，fn36 本地 9100 与公网 47.238.240.32:8817 各 9 路径 curl 200、md5 与官服一致（清单见报告）。② 回血可见：客户端 `addEyePets` 对已有实体更新 `curHp` 不触发 HP UI，`HeadFollower.updateAttValue` 只认 `S2C_11` key24；`index.ts` 新增 `pushSummonHp`，`summonTick` regen 分支补推 S2C_11 `{id=召唤物,key24}`。③ 攻击节奏：`summon.ts` 原 `nextAttackAt=now+intervalMs` 在 1s tick 下把 1.5s 表值取整成 2s；改为按上一拍计划时刻相位续期（首拍 now+interval），ss_emws60 30s 20 刀/平均 1526ms（旧 15 刀/2000ms）。④ warp 跟随：`ThingFollower.addWalkPath` 全量入队，S2C_19 `recorrectPos` 已到位后再发 13 `[旧格→新格]` 会先走回旧格；warp 改为只发 S2C_19，普通归队仍发多点 13 格心 px/py。⑤ 出生帧字段、46 先于召唤 111、换图保留 1600ms 重推 46、召唤/宠物技能 effect/图标/音效资源均复核通过（无需改码）；邪犬/暴君继续借用 ss_emws、地狱火 100023、猎人 50005 系、70018 风元素等无官服样本宠物登记缺口不发明。测试：新增 `test/behavior/b46f-summon-visible.test.mjs` 4/4、隔离探针 `tools/check-b46f-summon-visible.mjs` **B46F_SUMMON_VISIBLE GREEN 10/10**。门禁（代码 `5ae72b5` 已推送，GitHub CI Run `49609647062` success）：`gate:static` EXIT=0、`check-coverage-hot` GREEN（c2s=1002/1007 s2c=827/846 handlers=1099 sends=1233）、`npm test` 2820/2821（唯一红 batch33 541 开箱既有随机基线）、`regress` 23/40（失败清单与 46E 基线 diff 仅时间戳）、`acceptance-parallel` 188/189（唯一红 player_menu 既有基线）、official replay **4/4** `OFFICIAL_REPLAY_ALL_GREEN`。部署：备份 `/vol2/hardtime-v01/backups/world-before-batch46F-20261216-020146.json`（world md5 `8270e2f912d9fa65f3c639c252a129b1` 前后一致），同步 `server/src/index.ts`、`server/src/modules/combat_scene/summon.ts` 并重建 hardtime-server:v0.1 / force-recreate v01；Up healthy、14 modules/1099 handlers、listening 9100、日志 no handler/code=-1/RES 404 均为 0、远端源码可检到 pushSummonHp/46F。报告 `/workspace/.tmp/batch46f/report.md`。
> **Batch 46E（2026-12-16，f1012 监狱四 Boss 技能）**：官服 f1012 抓包（`/workspace/.tmp/prison1215/frames.jsonl`；解析 `/workspace/.tmp/batch46e/{evidence.mjs,evidence2.mjs,evidence.txt}`）实证：Bs2020001→24001010（扇形 20码=3.33格，起手 startSing=1 i689，+572ms 被 60008001 眩晕打断 startSing=2 i698，无伤害帧）、Bs2020002→24002014（圆形目标 12码=2格，起手 i1382/+402ms 打断 i1387；i1527 二次起手后首领死亡，无伤害帧）、Bs2020003 仅 23001001 普攻（无 24xxxxx 技能）、Bs2020004→24002016（圆形目标 12码=2格，起手 i2751 → +3225ms 伤害 startSing=0 i2813：玩家 hurt=19/洛瑞安 3/塞勒纳斯 1；同时下发 S2C_112 defenseWeaken_monster，skillId=24002/skillUUID=24002016/letfTime=5100/约5s移除）；三技能 SkillData 行 castingTime=3000/cd/desc「每隔12秒」/300%/distance=10码，无 HP 阈值证据（起手时 Boss HP 64%/67%/30%/67%）。实现：`core/monster-skill.ts` 新增 `F1012_BOSS_SKILL`（1→24001010、2→24002014、4→24002016，3 null）、`cacheById` 按 skillId 取 SkillData 行、`dungeonFamilyOf('f1012')` 单独成族（S_f1012/fmj1012 resId 不匹配不串）；`index.ts` 起手帧 actors 对齐官服 status=0、hatredName=当前目标名；读条/范围判定/结算（含伙伴，复用 46D3）/CD 12s/5s 宽限沿用既有实现，未改攻击表。缺口：24001010/24002014 无伤害帧；24002016 官方玩家 hurt=19 与 SkillData 300% 现有公式不一致（TC-030 n=23 不足，不改攻击表）；S2C_112 护甲-20% debuff 与 60008001 眩晕打断读条（startSing=2）未接入；扇形半角 60° 仍为既有推断值。测试：新增 `test/behavior/b46e-f1012-boss-skills.test.mjs` 4/4；隔离探针 `tools/check-b46e-f1012-boss-skills.mjs` **B46E_F1012_BOSS_SKILLS GREEN 29/29**（三技能起手/伤害/读条约3s/CD再触发/离开范围躲避/24002016命中两伙伴/Bs2020003无技能/日志无ERROR）；门禁：`gate:static` EXIT=0、`check-coverage-hot` GREEN（c2s=1002/1007 s2c=827/846 handlers=1099 sends=1233）、`npm test` **2817/2817**、`regress` 23/40（失败清单与 46D3 基线 diff 仅时间戳）、`acceptance-parallel` **188/189**（唯一红 player_menu 既有基线）、official replay **4/4** `OFFICIAL_REPLAY_ALL_GREEN`；GitHub CI Run `49597373585` success。部署：备份 `/vol2/hardtime-v01/backups/world-before-batch46E-20261216-010342.json`（world md5 8270e2f9…），同步 `server/src/index.ts`、`server/src/core/monster-skill.ts`，重建 hardtime-server:v0.1 并 force-recreate v01；Up healthy、14 modules/1099 handlers、listening 9100、world md5 前后一致、日志无 no handler/code=-1/ERROR。报告 `/workspace/.tmp/batch46e/report.md`。
> **Batch 46D3（2026-12-15，怪物仇恨与攻击目标包含伙伴）**：官服 f1012 抓包（`/workspace/.tmp/prison1215/frames.jsonl`；解析 `/workspace/.tmp/batch46d3/{analyze*.mjs,stats.mjs,hits.json,monster_attacks.json}`）实证：S2C_111 actors 含伙伴共 34 帧，其中伙伴自身施法/治疗/增益 13 帧、怪物/Boss 命中伙伴 **21 帧**（普攻 23001001 17 帧，洛瑞安 11/塞勒纳斯 6，hurt 1~3；Boss 群攻 24002014/24002016 4 帧，24002014 仅起手 startSing=1，24002016 startSing=1 起手+startSing=0 结算同时命中玩家 19/洛瑞安 3/塞勒纳斯 1）；伙伴 S2C_11 共 365 帧，含 HP(key24) 的 213 帧**全部同时带 key24+key25**（152 帧仅 key25 扣蓝/回蓝）；伙伴 HP 变化 23 次（降 15/升 8），最低 洛瑞安 1643/1654、塞勒纳斯 1607/1609，**全程无 death=1、无复活帧**，仅场景结束 S2C_21 清理；嘲讽 60012001 共 3 次（ts 1797322851166/2882636/2916330），actors.hatredName=洛瑞安（M452664/M452666/M452668），随后 0.6~4.2s 内被嘲讽怪改打洛瑞安、5.8~6.4s 回玩家，SkillData desc1「持续5秒」⇒ 嘲讽 5000ms；伙伴伤害后多只怪（M452700/M452742 仅洛瑞安打过后打洛瑞安，M452686/M452682/M452758 打塞勒纳斯）⇒ 伤害写 hateTargetId=伙伴 + hateUntil；治疗拉仇恨无直接样本不实现。实现：`modules/shared/fuben/companions.ts` 新增 `COMPANION_HP_FLOOR=1`、`companionDefenseOf`（S2C_16 attrs key2 防御 4074/2770）、`companionApplyHurt`（1 血保底，返回实际 hurt）；`core/scene.ts` `MonsterState` 增 `tauntTargetId/tauntUntil`；`combat_scene/index.ts` `companionCastSkill` 识别 desc1「嘲讽」按 `持续N秒` 写 `tauntTargetId/tauntUntil`、actor.hatredName=伙伴名（无伤），伙伴伤害技能写 `m.hateTargetId=cp.id` + `hateUntil`；`index.ts` `sceneStep` 目标候选=存活玩家+其存活伙伴（hp>0），选择顺序 嘲讽窗口 > hateTargetId > 最近候选（同一格距），新增 `applyCompanionHit`（rollAttack→mitigateWithReduction(防御 key2)→1 血保底），怪物普攻伙伴发 S2C_111 actors（id=伙伴、hurt、curHp、attackResult=1、death=0）后 `pushCompanionAttrs(['hp','mp'])` 推 S2C_11，Boss 技能起手/命中候选与结算均纳入伙伴，`companionTick` 基础普攻命中怪也写 `hateTargetId`+`hateUntil`；无伙伴场景零行为变化。缺口：伙伴死亡/复活无官服样本（1 血保底）、仇恨公式未能唯一反解（取保守组合）、治疗拉仇恨无样本未实现、伙伴受伤公式 key2 得 hurt 多为 1（官服 1~3）、f1012 观测命中距离最高约 2.6 格而服务端 ATTACK_RANGE=1.6 未改、46D2 仅 key25 帧形状保留、Boss 技能映射仍 46E。测试：新增 `test/behavior/b46d3-companion-target.test.mjs`（4 项：防御/1 血保底、嘲讽写 tauntTargetId/5s/hatredName、伤害写 hateTargetId/hateUntil、抓包基线），隔离探针 `tools/check-b46d3-companion-target.mjs` **B46D3_COMPANION_TARGET GREEN 9/9**（怪物普攻伙伴、伙伴 S2C_11 key24=actor.curHp 且含 key25、HP 低于满血、嘲讽 hatredName 与嘲讽后 5s 内改打洛瑞安、全程不死亡/不清理/HP>=1、日志 12 条 MOB HIT COMPANION 无 ERROR）；同步 3 个旧源码字面量单测变量名（b18f/b18l/batch34 的 tc→ownerCtx0）。门禁（代码 `6ce43a1` 已推送）：`gate:static` EXIT=0、`check-coverage-hot` GREEN（c2s=1002/1007 s2c=827/846 handlers=1099 sends=1233）、`npm test` 2812/2813（唯一红 batch33 541 开箱既有随机基线）、`regress` 23/40（失败探针清单与 46D2 基线 diff 为空）、`acceptance-parallel` 188/189（唯一红 player_menu 既有基线）、official replay **4/4** `OFFICIAL_REPLAY_ALL_GREEN`；GitHub CI Run `49587520647` success。部署：本地/远端 `/vol2/hardtime-v01/src/server/data/{spawns,official-points,drops}.json` md5 三项一致；备份 `/vol2/hardtime-v01/backups/world-before-batch46D3-20261216-002123.json`（world md5 8270e2f9…）后同步 4 个源码文件（index.ts/scene.ts/combat_scene/index.ts/companions.ts）重建 hardtime-server:v0.1 并 force-recreate v01；Up 49 seconds (healthy)、14 modules/1099 handlers、listening 9100、日志无 no handler/code=-1/ERROR、world md5 8270e2f9… 前后一致、远端源码可检到 batch46D3/companionApplyHurt/tauntTargetId。报告 `/workspace/.tmp/batch46d3/report.md`。
> **Batch 46D2（2026-12-15，f1012 援助伙伴技能轮转）**：官服 f1012 抓包（`/workspace/.tmp/prison1215/frames.jsonl`，273 条伙伴 S2C_111：洛瑞安 167/塞勒纳斯 106，15 种技能；`/workspace/.tmp/batch46d2/evidence.json`）实证：技能顺序=S2C_16 skillQuick，每次施法扣 SkillData.expend 蓝（94 次 MP 下降与技能一一对应，扣量=300/200/150/100/50 等表值），增益按 duration 到期重放（20005/20007/60003 约 120s，60009 永久只放一次），20016 寒冰箭表 cd=0 但起始间隔实测 2.81~2.83s，治疗 60005001 样本目标均满血（无法反解数值→沿用表内 Parameter × 伙伴面板 16/17 强度）；MP 回复实测 +75/步（约 0.8~1.0s），复用玩家 `mpRegenStep` 7.5%/s 并登记节拍差异。实现：`modules/shared/fuben/companions.ts` 新增 `CompanionSkillMeta`/`companionSkillMetasOf/companionSkillCooldownMs/companionHealBaseOf`（skillQuick 顺序、SkillData cd/expend/castingTime/mainAttrScope/distance/mainAttrScopePars/desc 条件解析，增益取 max(cd,duration)、永久 -1 不重放、cd=0 长读条按 20016 实测 2800ms 兜底）；`CompanionState` 增 `skillReadyAt/nextSkillAt/mpAt`；`index.ts companionTick` 接入 7.5%/s 回蓝（变化推 S2C_11 key25）、`companionTryCast` 按 quick 取首个 CD/蓝/目标合法技能（治疗=范围内最低血友方；T3 增益=范围内主人+伙伴；T0 自身增益；T1 最近怪+60011 <20% 血条件；T2 自身范围；20022 目标半径 15 码最多 8；击杀/无怪停止进攻）；`combat_scene/index.ts companionCastSkill` 统一结算：先扣蓝推 11，再 S2C_111 actors（友方技能只结算友方不并入当前怪，46A/46C 口径），伤害复用既有怪物扣血/死亡/主人击杀（系数沿用 SKILL_DMG_COEF 未反解值=1 兜底），治疗按表内系数回血并 111 后补 11 hp/mp（46D1），增益复用 46C `pushBuff`/`pushBuffToCompanion`（T0 光环 60009 按表内半径扩到范围内友方，actors 仍只自己），60004/20022 复用 tpAdd 下发 S2C_31。证据缺口登记：伙伴技能伤害系数未反解（用 def.attack×1）、60017 自回血/60008 眩晕/60012 嘲讽强制/60004+20022 周期 DoT（仅直伤+31 实体）/施法读条动画（统一瞬发 startSing=-1）/增益属性实际加成未接，留后续。测试：`test/behavior/b46d2-companion-rotation.test.mjs`（7 项：meta/蓝耗/CD、神光术仅友方+111→11、圣焰 AoE 扣蓝、嘲讽无伤、魔威增幅 112 releaserId=伙伴、坚定光环 112 扩友方、抓包扣蓝=expend 基线）；隔离探针 `tools/check-b46d2-companion-rotation.mjs` **B46D2_COMPANION_ROTATION GREEN 15/15**（进图增益顺序、近战进攻 quick 顺序/首现升序、扣蓝=expend、CD 间隔、S2C_11 推送、目标死亡后不再成为 actor、脱战停攻）。门禁（代码 `97fc3d3` 已推送）：`gate:static` EXIT=0（COMPANION_GATE_GREEN `…/46D2-rotation`）、`check-coverage-hot` GREEN（c2s=1002/1007 s2c=827/846 handlers=1099 sends=1233）、`npm test` 2808/2809（唯一红 batch33 541 开箱既有随机基线，单跑/前次均绿）、`regress` 23/40（与 46D1 基线 23/40 同失败集，仅 probe-hate 时序恢复绿）、`acceptance-parallel` 188/189（唯一红 player_menu 既有基线 test1 equipUse=3 vs 探针硬编码 2）、official replay **4/4** `OFFICIAL_REPLAY_ALL_GREEN`；GitHub CI Run `49582040652` success。部署：本地/远端 spawns/official-points/drops 三件套 md5 一致；备份 `/vol2/hardtime-v01/backups/world-before-batch46D2-20261215-235448.json`（md5 8270e2f9…）后同步 5 个源码文件（index.ts/core/deps.ts/core/types.ts/combat_scene/index.ts/companions.ts）重建镜像 force-recreate v01；healthy、14 modules/1099 handlers、listening 9100、日志无 no handler/code=-1/ERROR、world md5 8270e2f9… 前后一致、远端源码可检到 companionCastSkill/companionTryCast。报告 `/workspace/.tmp/batch46d2/report.md`。
> **Batch 46D1（2026-12-15，f1012 援助伙伴 skillQuick + MP/HP 状态地基）**：官服 f1012 抓包 S2C_16（reassembled idx71/76）逐格对齐：`modules/shared/fuben/companions.ts` 新增 `COMPANION_SKILL_LAYOUT` 与 `companionSkillListOf/companionSkillQuickOf`（洛瑞安 skills 11 条/60000 type=0、skillQuick 10 格 60003,60004,60005,60002,60008,60009,60011,60012,60001,60017；塞勒纳斯 skills 7 条/20001 type=0、skillQuick 6 格 20007,20005,20004,20022,20018,20016），`CompanionState` 增真实 `mp/maxMp`（初始按 S2C_16 面板 1000，HP 满 1654/1609），表无 maxMp 列时回退 attrs key23。`index.ts` `companionView` 下发 `skillQuick` 并把 playerMsg currHp/currMp 与 attrs 18/24/23/25 接到实体状态。`combat_scene/index.ts` 新增 `pushCompanionAttrs` S2C_11 通道（形状 `{id:伙伴, attrs:[{key:24,currHp},{key:25,currMp}]}`，发令者/主人/同场景），治疗伙伴真实回血后按官服顺序 111→11 推送；`gm/index.ts` 增隔离测试用 `companionHp,<名称>,<hp>`（不改玩法，仅内网/本机 GM 口）。同类排查：717/944 佣兵 `rooms.partnerPlayers`、yongbing/hexmove/bfscene/guildlong 伙伴 ViewPlayer 走 `viewPlayerOf` 已有 `skillQuick: []`（仅空数组）与 playerMsg HP/MP 字段；guildwar `partnerView` 与 `combatlog.clViewOf` 合成的佣兵/战报角色缺 `skillQuick`；均无官服样本且无战斗实体，本批不动登记。测试：新增 `test/behavior/b46d1-companion-state.test.mjs`（6 项：抓包逐格 skillQuick/skills、初始 MP/HP、源码接线、60005001 治疗伙伴 HP 变化与 111→11 顺序、满血不推 11）、隔离探针 `tools/check-b46d1-companion-state.mjs` **B46D1_COMPANION_STATE GREEN 10/10**；门禁：`gate:static` EXIT=0（含 COMPANION_GATE_GREEN）、`check-coverage-hot` GREEN（c2s=1002/1007 s2c=827/846 handlers=1099 sends=1233）、`npm test` 2800/2802（仅既有随机基线 batch33 541 开箱、AC-008 1339，AC-008 隔离 13/13 绿）、`regress` 22/40（基线 23/40，差异仅 probe-hate 时序红，隔离复跑 PASS hate；world 已还原 md5 eadf04dd… 不变）、`acceptance-parallel` 188/189（仅既有 player_menu test1 currEquipUse=3 vs 探针期望 2）、official replay 4/4 `OFFICIAL_REPLAY_ALL_GREEN`。部署前 spawns/official-points/drops 三件套与 v01 md5 一致、`fit-config.py --verify` OK；备份 `/vol2/hardtime-v01/backups/world-before-batch46D1-20261215-222616.json`（world md5 8270e2f9… 前后一致）后同步 5 个源码文件重建镜像 force-recreate v01（healthy、14 modules/1099 handlers、日志无 no handler/code=-1）。代码提交 `7194307` 已推送；报告 `/workspace/.tmp/batch46d1/report.md`。
> **Batch 46C（2026-12-15，友方技能结算：治疗回血 + T3/T5 友方 actor + 伙伴/队友 buff）**：`combat_scene/index.ts` C2S_111 新增 `friendlyEntityOf`，targetList 中的同图在线队友（ctxsOfPlayer/liveCtxs）与援助伙伴（ctx.companions）进入 `S2C_111.actors`，不再被过滤；友方 actor `attackResult` 治疗=1（f1012 60005001）/纯 buff=0（f1012 20005001/20007001），`attackType=0`；怪物伤害/仇恨路径不变。`skillbuff.ts` `SkillRow` 增 `desc1` 与 `resolveSkillHeal`：识别 T3/T5、needTarget=0、desc1「恢复/回复…生命」的瞬发直接治疗（神光术 60005/治疗术 30008/圣光普照 30018/圣语·静 30020/神光闪现 60014/旭日曙光 60018 六族逐级行），排除 HoT（持续/每N秒/总计/增益状态）、治疗石、护盾；`combatstat.ts` 新增 `combatStrenOf` 与面板 key16/key17 同口径，治疗量 = 攻击强度或法术强度×Parameter s1% + s2，回血封顶 maxHp 并回传 `actors[].curHp`。f1012 60005001 样本每次均已到 maxHp（仅证实 curHp 回传/封顶，无法反解系数），故系数取表内数值（证据等级=表内，非拍脑袋）。`index.ts` `pushBuff` 支持可选 releaserId 存档并在移除/到期沿用；友方 buff S2C_112 按 targetList/范围下发给玩家+队友+伙伴（含 60009001 坚定光环 T0 按表内 yx 半径扩到范围内友方），形状对齐 f1012（id=受术者、releaserId=施法者、skillId=基础id、skillUUID=realId、letfTime=duration+100 或 -1）；伙伴走 `pushBuffToCompanion` 维护活跃 buff/到期移除。同类排查：伙伴出手/召唤物/陷阱DoT/怪物攻击均无友方 actor 路径，不丢；无证据不动。新增 `test/behavior/b46c-friendly-heal.test.mjs`（6）、`test/unit/b46c-skill-heal.test.mjs`（2）、隔离探针 `tools/check-b46c-friendly-heal.mjs`（**B46C_FRIENDLY_HEAL GREEN 7/7**）。门禁：`gate:static` EXIT=0、`check-coverage-hot` GREEN（c2s=1002/1007 s2c=827/846 handlers=1099）、`npm test` 2794~2795/2796（唯一/二红均为既有随机基线 batch33 541 开箱、AC-008 1339 权重抽，AC-008 隔离 13/13 绿，batch33 单跑曾 5/5 绿、重跑随机回落，与本批无关）、`regress` 23/40（基线 24/40；差异仅既有 probe-ai 转红/probe-crit 转绿）、`acceptance-parallel` 188/189（唯一红 player_menu 既有基线 test1 equipUse=3 vs 探针硬编码 2）、`official replay` 4/4 `OFFICIAL_REPLAY_ALL_GREEN`、GitHub CI Run `49553571790` success。部署前 `server/data/{spawns,official-points,drops}.json` 与 v01 md5 三项一致、`fit-config.py --verify` OK；备份 `/vol2/hardtime-v01/backups/world-before-batch46C-20261215-214212.json`（world md5 8270e2f9… 前后一致）后同步 4 个源码文件重建镜像 force-recreate v01（healthy、14 modules/1099 handlers、日志无 no handler/code=-1、world md5 不变）。代码提交 `e32d45a` 已推送；报告 `/workspace/.tmp/batch46c/report.md`。
> **Batch 46B（2026-12-15，f1012 援助伙伴移动帧对齐官服：S2C_13 路径帧 + 步频 + 出生 y+1）**：官服 f1012 抓包伙伴移动 32 条 `S2C_13` 全为两点（px/py 齐全）、0 条伙伴 `S2C_14`、`S2C_19` 仅 7 条校正；玩家 (94,14) → 伙伴 (93,15)/(95,15)。`modules/shared/fuben/companions.ts`：出生 y+1（x±1，其他副本无样本统一相对关系并登记）、`nextMoveAt` + 180ms/步步频预算、单 tick 上限 5 步、走到 followDistance 内停、>7 格 warp 兜底；`index.ts companionTick`：移动改 `S2C_13`（复用 `summonStepPoints` 后取首尾两点——客户端 THING_USER 的 `Thing.addWalkPath` 只读 `points[1]`，THING_FOLLOWER 才全量入队，官服 32 条亦全 2 点）、掉队 `S2C_19 + S2C_13`、常规不再发 14，新增 `FUBEN COMPANION MOVE/WARP` 日志。同类排查：仅伙伴原发 14；召唤物/怪物已是 13，玩家 13/14 广播为玩家路径，陷阱静态，其他助战/佣兵无战斗实体不动。测试：b21f 同步 + 新增 `test/behavior/b46b-companion-move.test.mjs`、隔离探针 `tools/check-21f-companion-move.mjs` 8/8（S2C_13 2 帧 / 14 0 帧 / 未掉队无 19 / >7 格 19+13 / 出生 93,15 与 95,15）；`check-21f-companions` 静态门禁改钉 13/19。门禁：`gate:static` EXIT=0、`check-coverage-hot` GREEN（c2s=1002/1007 s2c=827/846 handlers=1099 sends=1233）、`npm test` 2788/2788（多次全量偶发既有随机基线 batch33 541/batch28d AC-008/b26l，最终全量 0 fail）、`regress` 23/40（17 红，与基线 24/16 对比仅既有随机/时序波动 ai/crit/single-loop，无本批新增）、`acceptance-parallel` 187/189（player_menu 既有基线 test1 equipUse=3 + coop_fuben 偶发，隔离复跑 13/13 COOP_FUBEN_OK；killreward 独立复跑 8/8 KILLREWARD_OK）、official replay 4/4 `OFFICIAL_REPLAY_ALL_GREEN`；报告 `/workspace/.tmp/batch46b/report.md`。部署：`server/data/{spawns,official-points,drops}.json` 与 v01 三件套一致、`fit-config.py --verify` OK；备份 `world-before-batch46B-20261215-210145.json`（md5 8270e2f912d9fa65f3c639c252a129b1）后同步源码重建镜像 force-recreate v01（healthy、14 modules/1099 handlers、日志无 no handler/code=-1、world md5 8270… 不变）。提交：代码 `2bfd0bd` 已推送，GitHub CI Run `49546614837` success。
> **Batch 46A（2026-12-15，自身/友方技能不再误伤当前怪：C2S_111 targetList 权威化）**：`combat_scene/index.ts` C2S_111 对 `SkillData.mainAttrScope ∈ T0/T3/T5 且 needTarget=0` 的自身/友方技能（T3/T5 全表 needTarget=0；T0 needTarget=1 的献祭/烈焰符文等伤害技能排除）不再把 `targetId` 当前怪 `unshift` 进结算，以 `targetList` 为准；伤害技能保持 r292（T1/T2/T4 与主目标补入不变）。客户端证据 `client-hot-486/SkillNetworkManager.ts:1`/`SkillControl.ts:1`；官服 s1 `20007001×27`、f1012 `20007001/20005001` 均 `S2C_111.actors` 仅自己/友方且 `attackType=0`。同步修复 `tools/replay-official.mjs`：自身/友方技能回放保留官方 `targetList`，不再重写成存活怪；`tools/check-official-parity.mjs` 回放语境新增自身/友方技能 actor 泄漏门禁。新增 `test/behavior/b46a-friendly-targetlist.test.mjs`（4 项：20007001/60003001、20005001/60005001、伤害技能不回归、s1/f1012 原始 C2S_111 回放）。同类排查：伙伴/召唤物/陷阱 DoT/怪物攻击/竞技场均无第二处主目标强并入；T3/T5 非玩家/伙伴 actor 过滤与治疗回血登记 batch46C，T0 needTarget=1 自身范围伤害技能无官服样本登记不动。门禁：`gate:static` PASS、`check-coverage-hot` GREEN（c2s=1002/1007 s2c=827/846 handlers=1099 sends=1233）、`npm test` 2784/2784、`regress` 23/40（17 红，基线 24/40；差异为 probe-ai 随机 0 伤/probe-single-loop 世界态，未出现本批逻辑红）、`acceptance-parallel` 188/189（唯一红 player_menu 为本地 test1 equipUse=3 vs 探针硬编码 2 的既有基线）、`official replay` 4/4 `OFFICIAL_REPLAY_ALL_GREEN`、GitHub CI Run `49538387005` success。部署前数据核对 spawns/official-points/drops 与 v01 一致、`fit-config.py --verify` OK；备份 `world-before-batch46A-20261215-201939.json`（md5 8270e2f9…）后部署 v01（healthy、config.ver=94730、14 modules/1099 handlers、日志无 no handler/code=-1、world md5 不变）。报告 `/workspace/.tmp/batch46a/report.md`。
> **Batch 44（2026-12-15，藏品数量同步 + 任务奖励面板对齐官服）**：(A) 修复藏品升星显示 `1/1` 却报 `10021`：`bag_equip/index.ts` 81 激活后调 `pushCardItemCount`（补推 `S2C_84`→`S2C_90`）并修 `delList.currIndexX` 为 `Number(src.bag??0)`；83 升星改为先于过滤调 `pushItemStock`（扣空堆照发 `S2C_10 delList`）并补推 `S2C_90`，满星改回 `10029/10030`；82 升级补满级拒绝 `10022` 与 `S2C_10/15` + 防御性 `pushCardItemCount`；`shared/auth/loginbatch.ts` `S2C_4`（`LoginPlayerExtendRes` field 60 `cardItemInfo`）登录全量下发已持有 `mainType=13` 道具数量；同类排查并补推 268 帮派仓存入、`guild/index.ts` 269 摧毁、`shop/index.ts` 160 拍卖上架。(B) 对齐官服删除 `task/index.ts` `grantReward` 的 `S2C_32` 发送（避免先于 `S2C_422` 抢开 1 项面板把客户端本地完整 4 项面板丢弃）；全仓 8 处 `send(32)` 核查：仅 `task/index.ts` 删除，`blacksmith` 59 官服实证保留，`shop` 287/1147、`activity` 636、`fuben_room` 2396、`misc` 106/132 无冲突证据保持不动。同步更新 `tools/check-a1view.mjs` 422 断言，新增 `test/behavior/b44-card-sync-task-panel.test.mjs`（7/7 绿）。门禁：`gate:static` 绿、`check-coverage-hot` GREEN、`npm test` 2778/2779（唯一红 `batch33-boss-box` 541 开箱为既有基线）、`regress` 25/40（基线 15 项）、`acceptance-parallel` 188/189（`coop_fuben` 既有偶发，隔离复跑 13/13 `COOP_FUBEN_OK`）、`official replay` 4/4 `OFFICIAL_REPLAY_ALL_GREEN`。报告 `/workspace/.tmp/batch44/report.md`。
> **Batch 43（2026-12-15，老号装备迁第 3 页 + 强化统计 weidu 修复）**：按用户拍板方案 a，7 个 equipUse=2 老号 equipUse→3，5 个角色共 20 件 bag2 已穿装备逐件迁 bag3 同槽位（无槽位冲突）。先修强化过滤 bug：`progress.ts`/`combatstat.ts`/`blacksmith`/`gm` 强化统计固定读装备维度 weidu=2（`STREN_TYPE_EQUIP`），不再随 equipUse 页过滤（客户端强化面板/存档固定 2:*，旧实现 equipUse=3 漏算）；3 个现有 equipUse=3 高号强化加成恢复（夜雨飘雪 maxHp 6009→6664、minAtk 365→707、maxAtk 574→916、def 2485→2760；圣光啊 1383→2025/50→386/76→413/474→742；奈何桥 6134→7965/431→1390/673→1632/2254→2960，战力不变；详见报告）。新增 `test/unit/b43-equip-strengthen.test.mjs` 4 项与幂等脚本 `tools/migrate-batch43-equip-page3.mjs`（dry-run 默认、--apply 备份、冲突中止、前后属性 0 差异检查）；其它引用逐条核：skillPreset 无持久化 equipUse、wornEquipBag/共鸣/套装统计按 equipUse 派生迁移后同集合、world diff 仅 7 equipUse + 20 bag。迁移前在线 1 个连接；fn36 `docker compose -f docker/docker-compose.yml stop` 确认容器 Exited（server 0/backup 137）；备份 `world-before-batch43-20261215-145418.json` md5 `8380e34e33bda80c5470e99c55a10ed5`；world md5 `8380...`→`1b54e1f262a825fde7a8b58e78111491`（sha256 de594973...），dry-run 与真档属性差异 0；部署后 healthy、14 modules/1099 handlers、config.ver 94730、日志 no handler/code=-1 均 0、20029 全 3、新号未受影响。门禁（代码 `9b77dd6` 已推送）：`gate:static` EXIT=0、`check-coverage-hot` GREEN（c2s=1002/1007 s2c=827/846 handlers=1099）、clean-tree `npm test` 566 pass/813 skip/0 fail；本机带数据 `npm test` 2771/2772（唯一红 batch33-boss-box 541 开箱为既有基线，clean HEAD worktree 同复现）；`acceptance-parallel` 188/189（coop_fuben 既有偶发，隔离复跑 13/13）；official replay **4/4**。本批修改已部署 v01（未覆盖远端完整 cdnroot），回滚备份见上。报告 `/workspace/.tmp/batch43/report.md`。
> **Batch 42（CI 红修复 + 穿装即时刷新方案 A 隔离验证不成立，未实施未部署）**：CI 根因 `test/unit/b18d.test.mjs` §4 三条装备生命断言依赖 `CreatePlayerData` 但未按数据纪律 skip（干净 checkout 无 `server/data`，`applyCreatePlayer` 未落地装备 ⇒ equipHpOf 0 / maxHpOf 少 12）；改 3 处为 `ckd(HAS_CREATE,…)`（commit 6a8e66f），GitHub CI run 49475586412 绿，干净树 npm test pass 564 / skip 811 / fail 0。方案 A 隔离验证（lv6 equipUse=2 老号，穿/脱/替换各一次）：当前帧序列 `10→11/24/15→34`；临时补发两条 S2C_8(已穿页+bag4) 后，客户端 `RoleZhuangBeiView.onItemChange` 的 `tabLock2` 守卫仍短路 `selectIndexWithNotify`，且 S2C_8 只走 `initItemInfo + BAG_INIT + ITEM_CHANGE(null)`→`initBgList`（`RoleZhuangBeiView` 不订阅 BAG_INIT，未调用 `updateEquipCell`），另 bag4 全量 S2C_8 约 211KB/次。按边界停止：未实施方案 A、未硬上方案 C（待 Muse 拍板客户端热更）、未部署 v01、主 `server/data/world.json` 未动。报告 `/workspace/.tmp/batch42/report.md`。
> **Batch 41（P0 热修：装备页显示页对齐 equipUse，不迁存档）**：按 equippage1215 方案 b 落地。`core/progress.ts fullParamAttrsOf` 的 20029(net_usingEquipIndex) 由硬编码 `3` 改为 `p.equipUse===3?3:2`（与 S2C_1 currEquipUse 同口径，7 个 equipUse=2 老号登录即显示 bag2 已穿页）；全键逐核同类修复 20008(net_guild_job) 由 `guild?0:-1` 改真实成员 rank（会长1/成员4，无帮派 -1）、20091(net_shenqipifu_id) 由 `''` 改 `shenqiPifu` 已选皮肤 id（忽略 `'1'` 已解锁标记）；C2S_58 切页成功后 `attrsOf.extraAttrs` 带 `20029=v` 走 S2C_24 同步客户端 usingEquipIndex。其余键逐条审计见报告（20049 官服非 0 但客户端无常量/无状态源，登记证据缺口）。新增 `test/unit/b41-equipuse.test.mjs`、`test/behavior/b41-equippage.test.mjs`，同步 b18d 静态断言与 `tools/check-s4-task.mjs`（20029 改与角色 equipUse/S2C_1 currEquipUse 同源）。门禁（代码 `71ad1cc`）：`gate:static` EXIT=0、`check-coverage-hot` GREEN（1002/1007、827/846、handlers=1099）、`npm test` 2768/2768、`regress` 25/40（15 红既有基线集）、`acceptance-parallel` 188/189（单红 official_replay_1902 回放抖动；独立 `run-official-replay-parallel` 4/4 GREEN，另 coop_fuben 隔离复跑 13/13）→ official replay 4/4。已部署 v01（备份 `world-before-batch41-20261215-133253.json` md5 `038fe697dd20179aa55629f47d223b14`；按部署脚本同命令同步源码+compose build/up，未覆盖远端完整 cdnroot；healthy、1099 handlers、config.ver 94730、日志无 no handler/code=-1、world md5 不变）。报告 `/workspace/.tmp/batch41/report.md`。
> **Batch 40（属性模型对齐官服：四维 + HP 通道）**：按 attrmodel1215 对账落地批 A+B。`combatstat` S2C_11 key5-8 改 `fourDimOf(p)` = 职业四维基础（圣骑士 6：59/21+lv/18/18；法师 2：75/18/18/21+lv）+ 已穿装备 specificAttr（含组合词缀）+ 强化/名望/套装/洗练既有通道；其余 8 职业（战士/牧师/盗贼/猎人/萨满/恶魔猎手/德鲁伊/术士）无表无样本，保留 199/31/18/123 占位。删 `LOW_HP_RAMP`；HP 改 `62·lv + 2·naiLi_total + C(职业)`（圣骑士 C=107/法师 C=98/其余占位 114；耐力系数统一 2，移除 fame/suit/baoshi 三处 ×5；不硬编码角色常量，活着不累 691 残差仅报告登记）；`equipHpOf` 的 hpVal 死通道移除并改为 2×装备 specificAttr 耐力诊断入口；共鸣计数尊重官方 S2C_8 `source=0`（旧档无 source 兼容），三份官服样本四维/HP 零残差：lv7 圣骑士 875、lv16/17 法师 1488/1550，活着 lv4→5 斜率 +62。新增 `core/attrmodel.ts` 与 `test/behavior/batch40-attrmodel.test.mjs`；同步 b15a/b18d/b19d/b20t 与 `check-fame/dashiguan` 探针。门禁（代码 `3c2c5f6`）：`gate:static` EXIT=0、`check-coverage-hot` GREEN（1002/1007、827/846、handlers=1099）、`npm test` 2762/2762、`regress` 25/40（15 红为既有基线/时序集）、`acceptance-parallel` 189/189、official replay 4/4；回放四样本 statOverride 钉 maxHp/maxMp/defense 且镜像为战士占位四维，四样本均不受影响。已部署 v01（先备份 `world-before-batch40-20261215-121957.json` md5 `6594369771ba852567117bc4889336e2`；因本机 `.tmp/cdnroot` 不完整，按部署脚本同命令同步源码+compose build/up、未覆盖远端完整 cdnroot；healthy、1099 handlers、config.ver 94730、日志无 no handler/code=-1、world md5 不变，存档无需迁移）。报告 `/workspace/.tmp/batch40/report.md`。
> **Batch 39（P0 热修：解锁装备面板协议 51/52/58）**：batch38 `SYSOPEN_GATES` 把装备面板 C2S_51/52/58（脱装/穿装/切页）错挂 `so_blacksmith`（铁匠铺 10 级开启；v01 lv5/6「水果硬糖」10 次 C2S_52 全被 SYSOPEN DENY，官服 lv4 正常收 C2S_52 回 S2C_10，logcat seq837→860，无此门禁）。本批只从 so_blacksmith 映射移除 51/52/58（54/61-64/67-68/69 锻造强化族保留 10 级门禁）；batch38 测试改 `sysOpenGateFor(51)` 断言 + 新增 lv5 C2S_52 bad-sample（不被拒、进 handler、回 S2C_10/S2C_11；改回门禁必红）。同类全扫 SYSOPEN_GATES 290 号/48 域 + 官服 lv4-6 C2S 证据：无其它基础操作错挂（422 主线提交 batch38 已放行）。门禁（最终代码 838e60b）：`gate:static` PASS、`check-coverage-hot` GREEN（1002/1007、827/846，handlers=1099）、`npm test` 2754/2754、acceptance-parallel 187/189（tuoguanpersist+coop_fuben 时序红，隔离复跑 20/20·13/13 绿）→二跑 **189/189**、regress 25/40（15 红为既有波动基线集）、official replay **4/4**；部署 v01（备份 `world-before-batch39-20261215-111115.json` md5 d1093076732934323f6dffc2b6336db6；healthy、1099 handlers、config.ver 94730、日志无 no handler/code=-1）；仓库 `server/data/world.json` md5 前后均 867b4847907f62ba52f941916ccfe50d。
> **Batch 38（功能开放门禁全量对齐·三：低等级入口+活动窗收尾119）**：活动窗 type3 十八行挂 `checkActWindow`（activityOpenTimeData 权威窗+等级+开服偏移，SYSOPEN_ACT_GATES）；1~20 级 B 类与 >20 级余项、type9 外域三行全挂 `checkSysOpen`；422 双用途分流（TH 日常受门禁/主线提交放行）、761 双判（等级40+春节窗）；317/793 通用房链与 1204/1214 维持不挂（复核登记）、跨服 961-975+971 冻结不解冻。验收旁路 `SYSOPEN_BYPASS`（测试专用，compose 显式 0）。门禁（最终代码 16c272f）：`gate:static` PASS、`check-coverage-hot` GREEN（1002/1007、827/846，handlers=1099）、`npm test` 2745/2747（2 红为 batch33 541 开箱与 AC-008 1339 权重抽取既有随机抖动，单跑绿）、acceptance-parallel **189/189**、regress 24/40（16 红为基线 15 项子集+`hate` 时序，跑完停服还原）、干净重启串行 acceptance **189/189**、official replay **4/4**；`server/data/world.json` md5 前后均 867b4847907f62ba52f941916ccfe50d。台账 FU-005 → FIXED_VERIFIED；FU-006/FU-008 登记订正续 OPEN。未部署。
> **Batch 37（功能开放门禁全量对齐·二：高等级域）**：八域整类扫挂 `checkSysOpen`（大秘境 so_damijing/so_damijingshangdian=60［781/803/790/792/798/801/802/804/805/795+226子类型+302大秘境图改判，59拒60放］、竞技场 so_arena type2 40+开服3天本服631-644［跨服961-975+971冻结不挂、645不挂，开服时间经 ctx.world→world.openServerTime()］、神器 so_artifact=45［2071-2089全族］、合成 so_hecheng=50［1054］、圣铸 so_shengzhu=50［1261-1272，FU-007以 openPars 为权威核定、页签第二层 isShengZhuOpen 只登记纯判定］、坐骑 so_mountsystem=30［681-688］、天赋 so_tianfu=9+TalentOpenData页签［190/191/192硬拒绝、190双拦］、团本 so_teamfuben=40［702/710入口+1201-1216，710取消放行、本图checkLv再拦］）；702/710 自 so_fuben 改挂团本域，317/793通用房链与2053投掷不挂。门禁（最终代码）：`gate:static` PASS、`check-coverage-hot` GREEN、``npm test`` 2530/2530、acceptance-parallel 188/189（coop_fuben隔离复跑13/13偶发）、regress 25/40（15红为基线子集，跑完停服已还原world）、干净重启串行 acceptance 189/189、official replay 4/4；`server/data/world.json` md5 前后均为 867b4847907f62ba52f941916ccfe50d。台账 FU-004/FU-007 → FIXED_VERIFIED、FU-005 续 IN_PROGRESS（活动窗type3与1~20级B类入口后续批次，矩阵§9）。未部署。
> **Batch 36（功能开放门禁全量对齐·一：基础设施 + 首批域）**：新增 `core/sysopen.ts`（SystemOpenData 解析 + `checkSysOpen` 与客户端 `SysOpenManager.checkCfgCondition` 同口径 type1/2/3/4/5/6/7/9 + `SYSOPEN_GATES` 映射注册表），router 注册时包装拦截（未达标回 `ctx.push(id,null,-1,uuid)` 负码空体，不扣费不写档）；`World.openServerTime` 持久化（缺失以最早角色 createdAt 初始化并落盘），S2C_1/S2C_2 `openTime` 改下发真实开服时间（禁 `now` 恒第 1 天）。首批域：符文 so_fuwen=35（981/982/983/985/986/987/988/990，984 行级保留）、宝石 so_baoshi=20（1961-1968/1970-1977）、拍卖行 so_paimai=20（161/162/163/164/166/169/170/171）、公会 so_family=14（231/232，`gsCreateGate` 改读 SystemOpenData 修正 createLv=1 错位）、副本 so_fuben=10 + FubenConfig.checkLv 双拦（302/309/310/702/710/782/797）。新增 `test/behavior/batch36-sysopen.test.mjs`（44 项：五域逐号未达级拒绝不扣不写、达级放行、60 级老号全放行、type2/9 与开服初始化纯函数）；6 个旧行为夹具升至合法开放级（auction-guard/shop-wallet/batch27b/batch29d/batch33/fuben-room-ack，未删断言）。门禁（最终代码）：`gate:static` PASS、`check-coverage-hot` GREEN（1002/1007、827/846，handlers=1099 sends=1233 不变）、`npm test` 2433/2434（1 红 batch33 541 开箱抖动：连跑 3/5 绿，grantCalls 空为既有随机落盘时序，与门禁无关）、acceptance-parallel 189/189、regress 24/40（失败 16 与 HEAD 基线 16 逐项全等，9100 副本跑完停服）、干净重启串行 acceptance 188/189（仅 coop_fuben 隔离复跑 13/13 绿定性偶发）、official replay 4/4；`server/data/world.json` md5 前后均为 867b4847907f62ba52f941916ccfe50d。台账 FU-001/002/003 → FIXED_VERIFIED、FU-005 → IN_PROGRESS（矩阵 §9 列剩余未覆盖：大秘境/竞技场/神器/合成/坐骑/天赋/活动窗等后续批次）。未部署。
> **Batch 35（功能开放时间线只读审计，零业务代码改动）**：客户端真源 SysOpenManager.checkCfgCondition（SystemOpenData 119 行 so_*）+ GuideData/GuideData2 引导层 + TalentOpenData/FubenConfig/FuWenData 次级门槛全量登记 → docs/parity-matrix/feature-unlock.md（FU-001~008 OPEN）。**符文确证 35 级**（so_fuwen type1 pars35「当角色到达35级开启」+ FuWenData.playerLv 全表 35 1200 行 + RoleSkillView/SkillInfoDlgUI 入口显隐）；用户「20 级前没开放」方向正确、实际更晚。服务端：登录不下发 so_* 开关（auth S2C_1/3 无 sysOpen 字段，客户端本地按 level 自算），无统一 checkCfgCondition 等价校验——984 激活行级 35、182 技能 roleLv、衬衣 csOpenLv=18 已对齐；符文 981/982/985/987、副本进入（FubenConfig checkLv 未执行）、拍卖/宝石/神器等绝大多数入口无门禁，协议直达可绕 UI（显隐≠门禁已分开登记）；公会 createLv=1 与 so_family=14 错位待定官服真值。**只读审计未起服、未跑门禁序列（无代码改动）**，world.json md5 前后 867b4847907f62ba52f941916ccfe50d。未部署。

> **Batch 33（Boss 死亡宝箱结算链）**：S2C_321 boxCount 改未开箱数、leftime=allTime*60000-已停留；Boss 死生 Cj50050102 宝箱（boxMonsterId）+323 翻转（0/1→1/1→1/0→2/0）；541 校验 0、542 开箱 202+入包+21+542+321+323（发放=Boss 死冻结 roll，不改掉率）；324 全死全开门禁后发 S2C_32 首杀双闸幂等。门禁：static 绿、coverage GREEN、npm test 2381/2381、acceptance-parallel 187/189（halfyear/tbcgate 时序红，基线 188/189 仅 coop_fuben）、regress 24/40（stash 基线同红）。报告 docs/batch33-boss-box.md。未部署。

> **Batch 29B（术士召唤物乱跑修复：TC-031 跟随帧/步频/近战追怪）**：29a 诊断 P0 跟随帧单点无 px/py（客户端朝像素原点走）⇒ `summonStepPoints` 多点格心帧（`px=(x+.5)*60`，同 `sendMonsterStep`）；步频按 180ms 预算多步连走（上限 5/tick，warp>7 保留）；近战射程外 withinLeash 且主人有目标时走向目标、到 2.2 再出手；远程拴绳取消豁免查主人距离 ≤5（inferred）；转场清场不改登记保留。新增 `test/behavior/batch29b-summon-follow.test.mjs`（4 项，修前 4 红修后 4/4 绿），`tools/check-21g-summon.mjs` 断言放宽并新钉格心帧。门禁（最终代码）：gate:static PASS、check-coverage-hot VERDICT=COVERAGE_GATE_GREEN、npm test 2336/2340（4 项隔离服启服时序红，隔离单跑 3/3+25A 绿、stash 基线同绿定性非本批）、acceptance-parallel 三跑 180→188→187/189（红项轮换时序类，九项隔离全绿）、regress 25/40（失败 15 与 28e 基线逐项全等，9100 副本跑完停服还原 p2）、干净重启串行 acceptance 188/189（仅 coop_fuben 12/13，隔离 13/13 绿）、official replay 4/4 OFFICIAL_REPLAY_ALL_GREEN；`server/data/world.json` md5 前后均为 867b4847907f62ba52f941916ccfe50d。台账 TC-031 → FIXED_VERIFIED。未动伤害公式与 Boss 伤害（TC-030）。未部署。
> **Batch 29D（符文背包修复：BG-015 落 9 号包 + BG-016 计数语义）**：严格串行失败测试先行（`test/behavior/batch29d-fuwen-bag9.test.mjs` 18 项覆盖 8/10/981/982/984，修前 6 过/12 红、修后 18/18 绿）。P0：`effectiveBag` 增 packageType=9⇒9 归一、`pushBag0` 按 packageType 一处收口分流（9→符文包/5→foodBag/余→0，抽奖/邮件/任务/活动全入口同口径，新件存档 bag=9、slot 取 9 包空位，`firstFreeSlot` 改按 effectiveBag 统计防未迁移存量撞格）、登录 `BAG_IDS=[1..9]` 含 runePackage（`NetClient` S2C_3 后请求 11 维含 9，容量 1200 与 `getCountByIndexX(9)` 一致）；wire 实测单抽符文 `currIndexX=9`、抽后 8(9)=11 件/8(0) IFW=0、落盘全 bag=9。存量 `tools/migrate-29d-fuwen-bag9.mjs`（默认 dry-run、幂等、`--world/--apply/--in-place`）：线上奈何桥副本 dry-run 57 行/73 件→bag9、apply 后 slot 0..56 唯一非 IFW 不动复跑 0，未对线上 world.json 执行（待批准另跑）。P1：`fwCountsOf` 四计数拆分（zhaoHuan=100-(total%100)、cs=200-(total%200) 按客户端 `totalCountValue` 分段边界核、zhj=券余额 cnt(I0020009)、total/today 保留；982 handler 扣券后复算 zhj 与 981 同口径）；保底抽取本身不做拆出登记（`rollOne` 纯权重不变，待官服抓包）。门禁（最终代码）：gate:static PASS、check-coverage-hot VERDICT=COVERAGE_GATE_GREEN（handlers=1099 sends=1233）、npm test 2354/2358（4 项隔离服启服时序+1339 随机抽红，逐项隔离复跑全绿、stash 基线同绿定性非本批）、acceptance-parallel 188/189（仅 coop_fuben 12/13，隔离复跑 13/13 绿）、regress 25/40（失败 15 为基线子集，跑完停服还原 world/p2）、干净重启串行 acceptance 187/189（talent/equipstat 两红，并行同探针全绿、隔离复跑 talent 16/16 与 equipstat 19/19 绿定性串行共享态时序）、official replay 4/4 OFFICIAL_REPLAY_ALL_GREEN；`server/data/world.json` md5 前后均为 867b4847907f62ba52f941916ccfe50d。台账 BG-015/BG-016 → FIXED_VERIFIED（保底真逻辑拆出）。未动伤害公式与 Boss 伤害（TC-030）。未部署。
> **Batch 29C（符文召唤不落背包只读诊断，零代码改动）**：982 抽取/扣券链复核正确（道具抽直扣 I0020009、kind!=1 不吃免费次数，与 27e BG-010 一致，非回归）；根因 BG-015（P1）：抽中符文经 `addItemToBag→pushBag0` 落 0 号包，客户端符文背包只读 9 号包（runePackage）且登录 `BAG_IDS` 不含 9、`effectiveBag` 不归一 packageType=9 ⇒ 抽过的符文在存档里但页面恒空；BG-016（P2）：981/982 四计数同填累计 `s.total`（客户端当距保底剩余直显）、`todayCount` 为今日已抽却套「每日最多」文案位、「今日剩余 73290/20」是客户端把 `bindGoldCount=p.gold` 套进次数文案位（73290=奈何桥绑金余额，非计数错）。线上只读副本（fn36 md5 `6e484e..`）：奈何桥（术士）`total/today=73`、73 件 IFW（57 种）全 bag=0、bag9=0、券 19，与截图三数逐一闭合；隔离副本单抽+十连复现 11 件全落 0 号包、券 30→19、8(9) 恒空。修复方案 P0/P1/P2 见报告 `/workspace/.tmp/batch29c/report.md`；台账新增 BG-015/BG-016 OPEN（只读登记，未改业务代码、未跑门禁序列、未部署）；仓库 `server/data/world.json` md5 前后均为 `867b4847907f62ba52f941916ccfe50d`。注：工作区另有 batch29b 未提交改动（summon），本批仅提交自身台账两文件、不代提交。
> **Batch 28E（活动修复第四批：AC-013 真榜 + AC-015 平台台账 + AC-014 名次奖收口）**：台账剩余 OPEN 仅 AC-013/014/015（AC-012 已于 28d 修）。AC-013：`tbcrank.ts` 改真榜（662 归纳按 `actPlay.guiNa.bestS` 升序、665 钓鱼按 `actPlay.fish.catches` 降序、1662/1665 读 `lunzhiMini`，1664 回写 `guiNaBestS`），不再合成 mtFavorRank 假榜（1727 不受影响）。AC-015：`platformactivities.ts` 四读帧接 `platAd/wxBind` 台账回真状态（773 join/gz/inviteCode/task、824 三哨兵+club、777 三键、828 it），进度无源项不伪造。AC-014：三套 SubView 无名次奖领取入口（逐字取证）⇒ 不新造协议，既有刷新号 1869/2124 经 `rkRankSettle` 幂等结算（真序位命中段真发+`rankPaid28e` 防双发，2042 myRank=-1 不结算）。迁移 `tools/migrate-28e-activity.mjs` 默认 dry-run 幂等（线上副本/干净底本各 1 人补 guiNaBestS 键，apply 复跑 affected=0；AC-014 历史名次不可信重建不补发登记）。门禁（最终代码）：gate:static PASS、coverage GREEN（1002/1007、827/846）、npm test 2336/2336（首跑 1472 落盘等待时序红、单跑绿，复跑全绿）、acceptance-parallel 186/189（tuoguanpersist/hjzc/coop_fuben 时序三红，隔离复跑 20/20·64/64·13/13 全绿）、regress 25/40（失败 15 与 28d 基线逐项全等，跑完停服副本 world）、干净重启串行 acceptance 187/189（tuoguanpersist/coop_fuben 两红同上隔离绿）、official replay 4/4 OFFICIAL_REPLAY_ALL_GREEN；仓库 `server/data/world.json` md5 前后均为 867b4847907f62ba52f941916ccfe50d。台账 AC-013/014/015 → FIXED_VERIFIED，活动模块剩余 OPEN 清零（余 AC-016/017 DEFERRED_CAPTURE + §4 拆列项）。未动伤害公式与 Boss 伤害（TC-030）。未部署。
# STATUS — hardtime 实时看板（唯一入口，每批收尾原地更新）
> **Batch 28D（活动修复第三批：AC-007 needSign + AC-008 回归抽奖 + AC-010 钓鱼 + AC-011 篝火技能消费端）**：1574 按客户端 `needSignList/needSignId` 原口径服务端化（`wyhd.ts giftBuyableId`：同组仅未售罄行 id 最大者可购，非该行回 `reason=need-sign` 不写台账不返奖，handler 回负码）。1339/1343 真扣真抽真发（`returnactivity.ts hgCJBuy`：单抽 `xunBaoCost 10004,120`/十连 `xunBaoCost10 10004,1200` 扣绑钻、`weight` 加权归一推断、`serRewardType` 选奖励列默认 reward01 推断、落 `p.hgAct.cj28d`、S2C_44 真物品；it=2 预览不扣不发；1343 读真台账 drawCount/todayCountDraw/curLuckly/bigRecard）。钓鱼 670 按 `LbFishData.fishBag` 校验 `strValue2` 真入包计 catch、669 `freeUsed` 加 `freeDay` 跨天重置、668 状态格今日剩余免费次数与持有量读 bag0 真实量。篝火接线消费端：新增 `gouExpRate`（10000 exp 技能 `1+pars` 经 `progress.ts setExpRateOfHook` 进 `applyExp` 唯一闸门）与 `gouLootLimit`（promoteLimit 日上限加翻倍几率读表），`loot` 按官服 S2C_49 野外掉落计数口径（r312 已接线），`playerview gouHuoLv` 读真台账。历史处理 `tools/migrate-28d-activity.mjs`（默认 dry-run、幂等、`--world/--apply/--in-place`）：线上副本与干净底本 dry-run 均 1 人（AC-008 基线固化 1、AC-010 补键 1，AC-007 违规 0、AC-011 loot 0 键）；副本 apply 后复跑 affected=0；AC-007 已购不回滚、AC-008 无台账不补发、AC-010 历史渔获不补发三项拆出登记（台账 §2）。门禁（最终代码）：gate:static PASS、check-coverage-hot VERDICT=COVERAGE_GATE_GREEN（c2s=1002/1007 s2c=827/846 handlers=1099 sends=1233）、npm test 2328/2328、acceptance-parallel 188/189（仅 tuoguanpersist P2 时序三项，隔离复跑 20/20 TUOGUANPERSIST_GREEN，与 28b 同形）、regress 25/40（失败 15 项与 28c 基线逐项全等，跑完停服还原 p2）、干净重启串行 acceptance 188/189（同 tuoguanpersist 一项，隔离复跑绿）、official replay 4/4 OFFICIAL_REPLAY_ALL_GREEN；`server/data/world.json` md5 前后均为 867b4847907f62ba52f941916ccfe50d。台账 AC-007/008/010/011 → FIXED_VERIFIED。未动伤害公式与 Boss 伤害（TC-030）。未部署。
> **Batch 28C（活动修复第二批：AC-009 砸蛋 + AC-005 兑换不发 + AC-006 翻牌回滚）**：1862 砸蛋新增 `aprilremain.ts:afEggsBuy`——`AprilFoolsConstData.niuDanCost/5/10`（I0120069,1/5/10）真扣币、按 `AprilFoolsEggsData.weight` 加权抽（推断·权重归一）、`changeCount` 保底强制命中（推断·按表，随 `bigReward` 清零）、`award` 列真发（openVerNum=0）、落 `p.aprilFools.eggs28c{drawn,sinceBig,total}`；handler 真扣真发+save，1863 改读真台账（老档恒 0 不再合成 hash）。2159：`WYWEVE_EXCHANGE_ROWS` 带 `awards`，扣币成功同一步 `grantSignItems` 按成交 qty 倍增真发，记 `paid28cExchange` 防双发，扣币失败同步撤销标记。1182：扣券失败完整回滚 flipped/flips/bigCount，成功才累计。历史处理 `tools/migrate-28c-activity.mjs`（默认 dry-run、幂等、`--world/--apply/--in-place`）：线上 world 副本+干净底本 dry-run 均为 0 人；构造脏副本验证 AC-005 补发（id1 10002×80、id3 I0091032×10）+AC-006 清洗（flips 25→2、bigCount 30→2）apply 后复跑 affected=0（未对线上 world 执行、未部署）；flipped 为空已 reset 轮虚高仅报告不自动改、1862 无存量不补发，两项拆出登记。既有探针同步：`check-april-remain.mjs` 1862 无币回负码不再假成功、`wyweve.test.mjs` 兑换行断言带 awards。门禁（最终代码）：gate:static PASS、check-coverage-hot VERDICT=COVERAGE_GATE_GREEN（c2s=1002/1007 s2c=827/846 handlers=1099 sends=1233）、npm test 2315/2315、acceptance-parallel 189/189、regress 25/40（失败 15 项为基线子集，跑完停服并还原 world/p2）、干净重启串行 acceptance 189/189 ACCEPTANCE_ALL_GREEN、official replay 4/4；`server/data/world.json` md5 前后均为 867b4847907f62ba52f941916ccfe50d。台账 AC-009/005/006 → FIXED_VERIFIED。未动伤害公式与 Boss 伤害（TC-030）。未部署。

> **Batch 28B（活动修复第一批：AC-001~004 WYHD 只记台账不发奖）**：`shared/activity/wyhd.ts` 四 helper 按配置真返 items——1577 `passClaimPayload` 按轨展开 `WYHDPassData.rewards/superRewards`（免费/基金分轨，未购基金基金轨空）；1581 `dailyClaimPayload` 首领返 `WYHDDailyDayData.awards`；1582 `dailyWeekPayload` 加幂等门槛（已领 items 空、strs 仍回全集）首领返全部 `WYHDDailyWeekData.rewards`；1583 `advClaimPayload` 首领返 `WYHDAdventureData.awards+normalAward`（全表 71 行两列互不重叠、章节行口径同客户端 `listInit`）。handler `recharge_gift/index.ts:392`（1577）与 `activity/index.ts:1116/1128/1136`（1581/1582/1583）走 `grantSignItems` 真发奖（S2C_10/钱包推送）+ 台账落盘；客户端逐号核对：仅 1582 `upAwardWeek` 自弹奖励面板，四号均不发 S2C_32，1581 仍回空帧。live 领取记 `paid28b*` 平行已付标记防与历史补发双发。新增 `test/behavior/wyhd-claim-grants.test.mjs`（5 项，修前红修后绿）与 `tools/migrate-28b-wyhd.mjs`（默认 dry-run、幂等、支持 `--world/--apply/--in-place`；干净底本副本 dry-run：1 人 13 项 AC-001×3/AC-002×2/AC-003×5/AC-004×3，apply 后复跑 affected=0；线上真实 world.json 未执行补发、未部署）。门禁（最终代码）：gate:static PASS、check-coverage-hot VERDICT=COVERAGE_GATE_GREEN（c2s=1002/1007 s2c=827/846 handlers=1099 sends=1233）、npm test 2306/2306、acceptance-parallel 188/189（coop_fuben 时序偶发，隔离三跑红项轮换、串行定性绿）、regress 25/40（失败 15 项为基线子集：删 attr/crit 旧红、增 single-loop，跑完停服并还原 world/p2）、干净重启串行 acceptance 188/189（tuoguanpersist 仅 P2 三项，隔离复跑 20/20 TUOGUANPERSIST_GREEN）、official replay 4/4；`server/data/world.json` md5 前后均为 867b4847907f62ba52f941916ccfe50d。台账 AC-001~004 → FIXED_VERIFIED。未动伤害公式与 Boss 伤害（TC-030）。未部署。

> **Batch 27E（背包装备宝石修复第四批 P3 收尾：BG-008~012 列级核价）**：BG-011：1967 重置按 BaoShiData.resetItem/resetItem2 扣费（ChaCaoItem.chongZhiClick 唯一发送方 + getBaoShiResetStr 明示，数字货币走 bsSpend 通道，纯函数 bsRemove 同步有效余额口径、不足拒清槽）；268 公会仓存/取按 EquipsData.guildPrice1/2 结帮贡（GuildItemType QU=0/CUN=1，存 +价、取 −价、不足拒取，帮贡键 20001）；升星 zhiXu/hunLuan 按 equipMainType 查 EquipsStarUpData.starUpgrade_typeN 进面板 507/508（仅展示不进伤害公式）。BG-010：990 并入当前 jieji 行 mainMagicPars 且只算已启用符文，982 道具抽改扣符文券 I0020009（rewardCost 列 + ItemConst FuWenJuan）且 kind=1 不再先吃免费次数，isLaunch 全表空登记不做。BG-009：1970 intValue2∈{1,2} 透传校验（跳过动画参数，非域拒绝，数值不变），luckyItem 扣除无证据不猜。BG-012：70 str 经 EquipCompareManager.getCompareData 查证仅诊断、候选恒含本人不按 tempId 过滤（登记透传）。BG-008：BaoShiHeChengData 客户端无玩法入口 → FROZEN（1054 走 HechengData 照常）；canSynthesis 查实 1054 目标列恒空与材料列口径不一致，未加硬门禁登记。登记不做：BaoShiData.num（恒 13/999 无引用）、dmjMinGoldPrice（客户端 0 命中）、syTransformCost（1291/1292 冻结，仅展示）、ItemData.sumLimit/haveLimit/timeLimited（客户端 0 命中）。新增 test/behavior/batch27e-col-cleanup.test.mjs（12 项，修前红后 12/12 绿；fuwen/baoshi/starstat 三探针旧期望按新口径同步未删断言）。门禁（最终代码）：gate:static PASS、check-coverage-hot VERDICT=COVERAGE_GATE_GREEN、npm test 2301/2301、acceptance-parallel 189/189（acc-parallel2）、regress 25/40（失败 15 项与基线逐项全等，跑完停服）、干净重启串行 acceptance 188/189（coop_fuben 隔离复跑 13/13 OK）、official replay 4/4；server/data/world.json md5 前后均为 867b4847907f62ba52f941916ccfe50d。台账 BG-009~012 → FIXED_VERIFIED，BG-008 → FROZEN。未部署。

> **Batch 27D（部位洗练词缀结算 + 63 回包真实属性：BG-005 BaoShiBWCiTiaoData 零结算 + BG-006 63 回包恒空）**：`baoshi.ts` 新增 `bsCitaoBonusOf/bsCitaoHpOf` 通用汇总（只算已保存 attr、pending 不算；普通属性名 defenseVal/attackStrenVal/magicStrenVal/hpVal/hpRate/四维/naiLiVal/jianShangRate 按名进既有通道；bs_attackmagic1/2/3 与 bs_limingzhi1/2/3 率 = BuWeiChaCaoData pars × 对应色宝石 stage 之和进攻强率/四维率）；`combatstat.ts` 接入攻击 Val/率、护甲、面板键 5/6/7/8/16/17/29（`progress.ts`/`playerview.ts` 血上限同源），未改伤害公式与 Boss 伤害（TC-030）。登记不做：bs_bossDamage/bs_jingyingDamage/bs_highHpDamage/bs_lowHpWeaken 条件效果（Boss 冻结 + 血量门槛无通道，组内取最高值只登记汇总）、无公式字段（zhaoJia/shanDuo/geDang/renXing/抗性/baoJiVal 系/defenseChuanTouRate 等只进 raw）。BG-006：63 回包改走 `bagItemInfoOf` 同链填实例真实 mainAttr/specificAttr（random → 静态 → 表）。BG-007：登记确认现状（1965 预览即扣、1968 保存免费），不改扣费时点，定性待 BG-014 抓包。新增 `test/behavior/batch27d-baoshi-citao.test.mjs`（8 项，修前 7 红 1 绿、修后 8/8 绿）。门禁（最终代码）：gate:static PASS、check-coverage-hot VERDICT=COVERAGE_GATE_GREEN、npm test 2289/2289、acceptance-parallel 三跑红项轮换（183/186/182，均为无关域时序漂移，串行定性）、regress 25/40（失败 15 项与基线逐项全等，跑完停服）、干净重启串行 acceptance 189/189 ACCEPTANCE_ALL_GREEN、official replay 4/4；`server/data/world.json` md5 前后均为 867b4847907f62ba52f941916ccfe50d。台账 BG-005/006 → FIXED_VERIFIED。未部署。

> **Batch 27C（背包装备套装+共鸣通用结算：BG-003 EquipsSuitData 331 行零消费 + BG-004 EquipsGongMingData 共鸣零消费）**：新增 `server/src/modules/shared/equip/suitgongming.ts` 通用汇总（套装按 equipIds 明细成员已穿且实例 itemLv>=模板计数、达 num 的 basicMP* 累计；共鸣按已穿当前页件数达 3/5/8/10 累计；只算 equipUse 页，缺省两页兼容老档，实时重算无存档结构变更）；`combatstat.ts` 接入攻击强度 Val/率、护甲 defenseRate、血上限 hpRate/hpVal/耐力（`progress.ts`/`playerview.ts` 同源）、面板键 5/6/7/8/9/12/16/17/28，套装 baoJiRate 并入施法暴击判定（`combat_scene`），未改伤害公式与 Boss 伤害（TC-030）。登记不做：无 basicMP 的效果档 74 行、`baoJiVal/jiSuVal/mingZhongVal/quanNengVal`（无转换公式）、`baoJiDamageRate`（须改伤害公式）、TBC 秩序/混乱与抗性/无视护甲（无面板通道）。新增 `test/behavior/batch27c-suit-gongming.test.mjs`（6 项，修前模块不存在红、修后 6/6 绿）；`tools/check-equipstat.mjs` 期望按新规则更新（8 件组件 58~90/418 → 共鸣后 60~94/439，断言未删）。门禁（最终代码）：gate:static PASS、check-coverage-hot VERDICT=COVERAGE_GATE_GREEN、npm test 2281/2281、acceptance-parallel 189/189（第四跑，`acc-parallel4`）、regress 25/40（失败 15 项与 27B 基线逐项全等，跑完停服）、干净重启串行 acceptance 189/189、official replay 4/4；`server/data/world.json` md5 前后均为 867b4847907f62ba52f941916ccfe50d。台账 BG-003/004 → FIXED_VERIFIED。未部署。
> **Batch 27B（背包装备物品校验收口：BG-001 NaN 落盘 + BG-002 非装备写已穿页）**：C2S_6 count 必须有限正整数才接受（`bag_equip/index.ts`，畸形拒绝不扣不写，修前 `Math.max(1,Number())` 得 NaN 落盘 null）；C2S_52 穿戴前校验配表装备行且 `place` 非空（`blacksmith/index.ts`，非装备/未配表拒绝不写已穿页）；同类整扫后加固 C2S_164 拍卖 `count/ykPrice` 整数门禁（`shop/index.ts`），其余数量口（227/224/222/229/1284/1176/1688/53）经 `||1`/`Number()||0`/`intOf` 兜底或纯查表无 NaN 透传；新增 `tools/clean-world-batch27b.mjs` 存档清洗（默认 dry-run、幂等、支持 `--world/--apply/--out/--in-place`），线上 `world.json` dry-run 零坏行（脚本自测合成坏档 6 行清洗后归零）。新增 `test/behavior/batch27b-bag-guard.test.mjs`（6 项，修前 5 红 1 绿、修后 6/6 绿）。门禁（最终代码）：gate:static PASS、check-coverage-hot GREEN、npm test 2275/2275、acceptance-parallel 189/189、regress.sh 25/40（失败 15 项与 26L 基线逐项一致，跑完停服）、干净重启串行 acceptance.sh 188/189（`coop_fuben` 隔离复跑 13/13 OK）、run-official-replay-all.sh 4/4；`server/data/world.json` md5 前后均为 867b4847907f62ba52f941916ccfe50d。未动伤害公式与 Boss 伤害（TC-030）。台账 [docs/parity-matrix/bag-equip-gem.md](parity-matrix/bag-equip-gem.md) BG-001/002 → FIXED_VERIFIED。

> **Batch 27A（背包/装备/宝石模块只读审计，AUDIT_PLAN 第三模块）**：范围 INDEX `bag_equip_gem_forge` 域 134 号 + Equips/BaoShi/FuWen/Hecheng 等表；三路并行只读取证（服务端逐号/client 语义/表消费）+ 主线程复核，未改 `server/src/`、未起服、未跑门禁（修复批职责）。台账 [docs/parity-matrix/bag-equip-gem.md](parity-matrix/bag-equip-gem.md)：BG-001~BG-012 OPEN（P0×1：C2S_6 count 非数字 NaN 落盘；P1×3：52 非装备穿戴、EquipsSuitData 套装零结算、EquipsGongMingData 共鸣零结算；P2×3：BaoShiBWCiTiao 词缀零结算、63 回包属性恒空、1965 预览即扣费与 BG-014 待抓包定性；P3×5 登记列级缺口）+ BG-013（1411/1414 无 handler 待抓包）/BG-014 DEFERRED_CAPTURE；1291/1292/1303/1304 FROZEN、掉率/随机词条数值 WONTFIX。20R（53/54/63 消耗）与 23i（宝石默认属性）已修项复核无残留。`server/data/world.json` md5 保持 867b4847907f62ba52f941916ccfe50d。修复排期见台账 §8（27b 校验收口 → 27c 套装共鸣 → 27d 字段丢弃 → 27e 宝石词缀/计费）。

> **Batch 26L（TC-028 mainAttrScopePars 形状/作用域/野外普攻 distance + TC-029 SkillData 其余战斗规则字段，天赋模块收尾批）**：取证 client-hot-486 SkillControl.getRangeTarget（jx→getRectangeThings、sx→getSectorThings 半角默认30°、yx→getAroundThings `(10*i)**2`）+ useSkill/checkPosCanAttack 的 distance 主目标门控 + SkillNetworkManager 的 releaseRule 释放点口径；全仓逐字段检索 TC-029 八字段（breakSkill 仅 SkillControl 自身脱战两行烟雾、delayHit 仅 StartSing 表现延迟、subSkillType/interval 仅吟唱计时与表现节拍，targetRule/crossBlock/controlSkill/energyDamage 客户端零引用）。单位纪律：范围参数是码（1码=10px，1格=60px ⇒ 格=码/6，如 20码≈3.33格），严禁当格用。core/skillbuff.ts 新增 parseScopePars/scopeContains（yx 欧氏圆、sx 投影+30°扇形、jx 投影+半宽）与 SkillRow 全字段解析（scopeShape/scopeLenYards/scopeWidthYards/scopeSort/scopeSortDesc/distanceYards/skillType/releaseRule + TC-029 八字段登记）；combat_scene/index.ts C2S_111 结算前通用权威过滤（T2~T5 敌方段形状判定 + 普攻/needTarget/T1 主目标 distanceYards 校验，释放点按 releaseRule；无可信像素 selfX/selfY 的合成帧不查距）；sx2/sx3/txy 与 T23 多峰形位移点客户端不分派，只登记形状码不接判定。新增 test/behavior/b26l-skilldata-rules.test.mjs（8 项，修前 7 红 1 绿、修后 8/8 绿）并同步 6 个旧战斗夹具的怪物坐标到玩家近旁（合法距离内）。门禁（最终代码）：gate:static RC=0、check-coverage-hot GREEN（c2s=1002/1007 s2c=827/846）、npm test 2269/2269、acceptance-parallel 189/189、regress.sh 25/40（失败 15 项为 26K 基线 25/40 同口径子集，跑完停服）、干净重启串行 acceptance.sh 188/189（coop_fuben 尾部子项偶发抖动，隔离三跑各红不同子项、并行同探针全绿，详情见 batch26l 报告）、run-official-replay-all.sh 4/4；server/data/world.json md5 保持 867b4847907f62ba52f941916ccfe50d。未动伤害公式（暴击1.5）与 Boss 伤害（TC-030）。天赋模块自此收尾：剩余仅 TC-030（Boss 伤害待抓包）与本批拆列登记项（sx2/sx3/txy 形状、TC-029 表现/无引用字段）。

> **Batch 26K（TC-027 BuffData 战斗规则字段覆盖）**：取证 client-hot-486/BuffManager.ts + Const.ts（BUFFTAG/OTHER_BUFFTAG 位掩码、cBuffType∈{2,3} 钳制∞）、官服抓包 BuffMsg layer 恒1（counter=1 计时器型 aszh/ryhj/itemRecoveryHp）、BuffData.txt 1841 行分布（counter 0/1=1665/176、count 默认1有47行>1、deleteMode 全0、disperseIndex -1/1/2、attPars 仅1行且只展示、needShow/showToOther/showlv 全空）。core/skillbuff.ts 解析 counter/count/disperseIndex/deleteMode/cBuffType/pars 新增 applyBuffStack（counter 刷新层恒1、count 封顶叠层）/disperseBuffs（按 disperseIndex+causeType 通用选择）/parseBuffPars；index.ts pushBuff 走通用叠层推 S2C_112 layer=stack.layers、deleteMode!=0 非刷新时先推移除帧（全表恒0 零行为变化）、新增 disperseBuffsFor/hasControlBuff 并经 deps 注入；combat_scene 唯一显式驱散技 10022 挥盾打击（skillPosition=单体 驱散）通用驱散。新增 test/behavior/b26k-buffdata-rules.test.mjs（5 项，修前全红修后全绿），同步 b19q 抽取 deps 与 smoke harness 字段。门禁（最终代码）：gate:static RC=0、check-coverage-hot GREEN（c2s=1002/1007 s2c=827/846）、npm test 2261/2261、acceptance-parallel 189/189、regress.sh 25/40（失败15项为26J基线16项删attr/crit增single-loop子集）、干净重启串行 acceptance.sh 189/189、run-official-replay-all.sh 4/4；server/data/world.json md5 保持 867b4847907f62ba52f941916ccfe50d。范围类字段本批无新增（pars/counter/disperse/count 均为位/层/等级无单位，不涉及码/格换算）；未动伤害公式（暴击1.5）与 Boss 伤害（TC-030）。


> **Batch 26J（TC-024 死帧/写副作用/边界 + TC-025 配置与常量固定桩）**：取证 `client-hot-486` 全量扫描（C2S_1149/S2C_1149 双零、仅 MessageProto 枚举+resp 登记；`KaoRouBattleView.onFinish` 发 C2S_1906 取结算、`KaoRouManager` S2C_1906 关战场开结算；`ShenQiManager.dealMsg_2079` 整表替换、`dealMsg_2082` 单行追加；`GuildBattleItem.onShowDate` 进度条分母 4、`GuildPKServerDlg` 逐行 match(/s\d+/)；`HuanjingManager.updateHuanJingModel(type,floor+1/floor)` + 官服 frames-decoded 解码 DreamPanelInfo 未通关 one/three/five=0、boxTime=-1）。删 1149 handler（`captures/traffic-*` 中 1149 系本服 check-battlefront 探针自产，经 `CAPTURED_EXEMPT` 注明豁免；refactor-map 同步删行）；`krFightPayload` 去写副作用（1906/1918 只读，落账仍在 krChallenge）；`enterMapAt` 坐标 `x>0` 改 `>=0`；2079 复核现行无双推（2074 实测一帧+2082 展示帧）以单帧断言回归钉。1120 按相位机周期生成 4 段（报名7d+战斗2h+休战24h 午夜锚点滚动，currentPhase 取落段）；1121 本服化只报 s1；941 按 `p.huanjingPass` 真实通关层下发（952 胜利写档、`store` 新字段，缺省 0），未解锁 boxTime=-1，handler 传 ctx.player。新增 `test/behavior/b26j-deadframe-stub.test.mjs`（9 项，修前 8 红 1 绿、修后 9/9 绿）并同步 check-mainmanager/check-guild-war/check-battlefront/check-empty-payload 四探针口径。门禁（终代码）：`gate:static` RC=0、`check-coverage-hot` GREEN（c2s=1002/1007 s2c=827/846）、`npm test` 2256/2256、`acceptance-parallel` 189/189、`regress.sh` 25/40（失败 15 项为 26I 基线 16 项删 attr/crit、增时序 single-loop 的子集，跑完停服、world md5 未变）、干净重启串行 `acceptance.sh` 189/189、`run-official-replay-all.sh` 4/4 全绿；`server/data/world.json` md5 保持 `867b4847907f62ba52f941916ccfe50d`。未动伤害公式（暴击 1.5）与 Boss 伤害（TC-030）。


> **Batch 26I（TC-018 2020 六边形刷新 + TC-022 217 跨服经验加成 + TC-023 联动推送/空 ack）**：取证 `client-hot-486/HexSkillSelectDlg.ts`（`button_change` 发 `C2S_2020{intValue:i,strValue:spec,strValue2..4:当前三技能}`）、`MainMiniMap.ts`（`C2S_217` 只读 DEFAULT 的 `strValue` / TBC 的 `strValue2` 两对）、`LikeDaoYingMapManager.getEnterFuBenMsgId`+`FubenRoomDlg.btn3`（1783 只判 code）、`HexMiningBattleGameUI.quitMinigBattle`（2005 只发不听、后自发 1981）、`TeamMapFubenView.btnThrow`（2053 只发不听）、`ShenQiBagDlg.button_sort`+`ShenQiManager` 听 2079（2080 只发不听）。`hexfield.ts:hexChangeSkill` 三级避让（客户端三元组+其余两槽合并排除 cur，滤空依次放客户端组/其余槽、恒保 !=cur）；`217` 改读真实 `p.tbcLv`（缺省 0，无发放台账拆列）；1783 与 1787 共用 `sjJoin` 并推 1782、2005 记 `exitCount` 回空 ack、2080 回空 ack 并推品质降序 2079（`sqCorePayload`）、2053 恒空 ack 不扣道具（无台账拆列）；三号新 handler 登记 `BODYLESS_KNOWN` 与 `refactor-module-map`。新增 `test/behavior/b26i-hex-tbc-link.test.mjs`（9 项，修前 7 红 2 绿、修后 9/9 绿，含两次夹具修正）。门禁：`gate:static` RC=0、`check-coverage-hot` GREEN（c2s=1002/1007 s2c=827/846）、`npm test` 2248/2248、`acceptance-parallel` 189/189、`regress.sh` 25/40（失败 15 项为基线 16 项删 `probe-attr/probe-crit`、增时序 `probe-single-loop` 的子集，跑完停服并还原 world/p2）、干净重启串行 `acceptance.sh` 189/189、`run-official-replay-all.sh` 4/4 全绿；`server/data/world.json` md5 保持 `867b4847907f62ba52f941916ccfe50d`。未动伤害公式（暴击 1.5）与 Boss 伤害（TC-030）。

> **Batch 26H（TC-017 神器继承 + TC-019 战团天赋升级 + TC-020 公会终极Boss 1818 落盘 + TC-021 神器锁定）**：取证 `client-hot-486/ShenQiJiChengDlg.ts`（`attIndex` 三段至少一项、`inheritCost` 目标品质段费用）、`ShenQiCoreSelDlg.ts`（右侧同 `realIds` 且未穿戴）、`ZhanTuanTalentDlgUI.ts`/`ZhanTuanManager.ts`（`needPoint`/总剩余/系上限，`accountPointMax/usePointMax=20`，总点键 20092）、`GuildUltBossBuffDlg.ts`（`nextId`+当前档 `levelUpCost` 绑钻）、`ShenQiDecDlg/ShenQiCoreDec`（`0==isEquipped&&0==isLock` 分解候选）。`shenqi.ts` 2075 消费 `attIndex` 定向继承并按目标品质扣 `10002`（`bsSpend`+推 `S2C_15`），`sqCoreDecompose` 锁定/穿戴拒绝；`zhantuan.ts` 2191 补 `needPoint`/总点/系上限校验，`progress.ts` 20092 下发 `talentTotal`；`guildult.ts`+`store.ts` 1818 落 `guild.ultBuff` 并补 `world.save()`。新增 `test/behavior/b26h-talent-shenqi-guildult.test.mjs`（9 项，修前全红修后全绿）与 `tools/migrate-26h-talent.mjs`（clean/live 副本 dry-run 均 0 命中）。门禁：`gate:static` RC=0、`check-coverage-hot` GREEN（c2s=1002/1007 s2c=827/846）、`npm test` 2236/2236、`acceptance-parallel` 188/189（`coop_fuben` 隔离复跑 13/13 绿）、`regress.sh` 25/40（失败 15 项：`probe-single-loop` 时序新红、`probe-attr/probe-crit` 转绿，跑完停服并还原 world/p2）、干净重启串行 `acceptance.sh` 189/189、`run-official-replay-all.sh` 4/4 全绿；`server/data/world.json` md5 保持 `867b4847907f62ba52f941916ccfe50d`。未动伤害公式（暴击 1.5）与 Boss 伤害（TC-030）。

> **Batch 26F（TC-012 技能自动/手动落盘 + TC-016 年兽 1491/1492 + TC-026 公会/MT Buff 进面板）**：取证 `client-hot-486/SkillInfoDlgUI.ts`（`onAutoSkillBtnClick` 发 `C2S_189{intValue:0}` 关自动、`onHandSkillBtnClick` 发 `{intValue:1}` 开自动）与 `SkillManager.skillAutoOrHandChange`/`checkSKillIsAuto`（`type==1` 自动）、`TBCEveManager.dealMsg_1491`（`enterCount>0` 亮红点）+ `TBCEveRuQinDlg.handleKillNianShou/button_join`（剩余口径双拦截，上限 `TBCConstData.killNianShowCount=1`）、`GuildLongBuffDlg/GuildUltBossBuffDlg.onRefreshAtt`（读 `attrs` 分组）与两表 6 系 `Val+4 Rate`。`bag_equip/index.ts` 189 落 `p.skills[].type`+存盘（store 类型补 `type?`，登录 `skillListOf` 透传缺省自动）；`tbc.ts` 1491 改剩余 `max(0,1-enter)`、`tbcNianEnter` 超限回 -1、`activity 1492` 超限负码拒绝；`guildlong/guildult` 新增 `glBuffAttrs`+`guildLongBuffBonus/guildUltBuffBonus` 实时汇总，1637/1817 `attrs` 按当前档下发，`combatstat` Val 固定叠加、Rate 放大攻击段、baoJi/mingZhong 进键 9/13（1818 持久化仍归 TC-020，伤害公式/Boss 伤害 TC-030 未动）。同步修正 `tools/check-tbc.mjs` 两条旧口径断言。新增 `test/behavior/b26f-skill-tbc-guild.test.mjs`（修前 1/7、修后 7/7）。门禁：`gate:static`、`check-coverage-hot`（GREEN）、`npm test`（2221/2221）、`acceptance-parallel`（最终代码 188/189，偶发 `coop_fuben` 单独复跑 13/13 绿）、`regress.sh`（25/40，失败 15 项为基线子集，跑完停服）、干净重启串行 `acceptance.sh`（187/189，偶发 `droploot_e2e`/`coop_fuben` 各自隔离复跑绿）、`run-official-replay-all.sh`（4/4）全绿；`server/data/world.json` md5 保持 `867b4847907f62ba52f941916ccfe50d`。

> **Batch 26G（TC-010 怒气/命中三字段接通 + TC-011 critPromoteSkill 按行 desc 分流）**：`combat_scene/index.ts` 111 施法按 `SkillData.expend` 类型分流扣费——类型0怒气走 `skillSpendOf`（`consumNuqiRate` 比例乘 `expend[1]` + `consumNuqi` 绝对点数，下限0），类型1法力维持原蓝耗链；`hitPromote`（6002）按技能折减怪物闪避门槛下限0。`curePromote/critCurePromote` 因服务端无治疗结算通道拆列未臆造。`talent.ts` 按行 `desc` 分流 `critPromoteSkill`：含「暴击率」→暴率（24011）、否则→暴伤（1009）。回归修复：`skillExpendOf` 原每次施法全量读 1.27MB SkillData.txt（~8ms/次），数千次 111 施法拖死事件循环（act_fuben 214 超时、并行 5 红连带）；补整表缓存后 act_fuben 轮次 2154→1072、36s→20s。新增 `test/behavior/b26g-talent-nuqi-hit-crit.test.mjs`（6/6）。门禁：`gate:static` RC=0、`check-coverage-hot` GREEN、`npm test` 2227/2227、`regress.sh` 25 过 15 红（与上轮基线同量级失败集，时序波动互有增减）、`acceptance-parallel` 188/189（`halfyear` 隔离复跑 69/69 绿）、干净重启串行 `acceptance.sh` 188/189（`equipstat_e2e` 隔离复跑 19/19 绿）、`run-official-replay-all.sh` 4/4 全绿；`server/data/world.json` md5 保持 `867b4847907f62ba52f941916ccfe50d`。

> **Batch 26E（TC-013 战团卡片 ID 错位 + TC-014 神器天赋校验 + TC-015 神器皮肤表错配）**：取证 `client-hot-486/ZhanTuanManager.ts`/`ZhanTuanAttrsView.ts`（`1562/1563` 读 `ZhanTuanAttrData.txt` 主键 `11..106`）、`ShenQiManager.ts`/`ShenQiTalentDlg.ts`（`2077/2078` 实读 `ShenqiTalentData.txt` 与 `ShenqiConstantData.resetTalentCost`=`10004,100`）及 `ShenQiPiFuDlg.ts`（`2071/2085/2086` 实读 `ShenqiPiFuData.txt` `SQPI*`）。`guild/zhantuan.ts` 改读 `ZhanTuanAttrData.txt`、迁移旧 `zt-card-*` 并导出 `ztCardAttrBonuses`；`bag_equip/shenqi.ts` + `bag_equip/index.ts` 改读 `ShenqiTalentData.txt` 与 `ShenqiPiFuData.txt`，补齐 `2078` 激活/等级/`needPoint`/前置/点数校验、`2077` 已点与 `10004,100` 重置费校验、`2086` 材料消耗校验、`2085` 已解锁穿戴校验及 `hl_*`/`PFID*` 存档迁移（旧 `12001001` 超领点不收回）。新增 `test/behavior/b26e-talent-shenqi-zhantuan.test.mjs`（修前 0/6 红、修后 6/6 绿）。门禁：`gate:static`、`check-coverage-hot`（GREEN）、`npm test`（2214/2214）、`acceptance-parallel`（189/189）、`regress.sh`（25/40，失败 15 项为基线子集）、干净重启串行 `acceptance.sh`（188/189，偶发 `slot_sync_e2e` 单独隔离复跑 71/71 绿）、`run-official-replay-all.sh`（4/4）全绿；`server/data/world.json` md5 保持 `867b4847907f62ba52f941916ccfe50d`。

> **Batch 26D（TC-006 targetAdd + TC-007 skillFaliConsumeWeaken + TC-008 singingSkillClearDamagePromote + TC-009 被动/姿态/学派天赋）**：取证 `client-hot-486/SkillNetworkManager.ts` + `SkillControl.ts:getRangeTarget`（`T2..T5` 按 `mainAttrScopePars[4]` 基础目标数 + `getSkillAttrChangeValue(id,"targetAdd")` 截取 `targetList`）、`NetClient.ts:S2C_114/S2C_116` + `SkillManager.ts:onSingAttrChanged/getCastingTime/onExpendChanged` + `AttackerEffectStrategies.ts`（`S2C_114` 使 `100014` 免读条，客户端先发 `startSing=1` 再发 `startSing=0` 结算）。在 `core/bonus.ts` 与 `skill_talent/talent.ts` 通用解析 `targetAdd`（`16014/3011`）、`singingSkillClearDamagePromote`（`25021`）、同行绑定的 `buffSkillFaliWeaken`（`sgcj->60017#1` / `sgyd->30008#1`），并对无 `skillEffect` 天赋按 `desc` 通用解析学派增伤 `schoolDamagePromote`（`25018` 暗影增伤 `+1%/+2%`）与姿态条件增减伤 `conditionalBuffMod`（`16004` 正义之怒 `zynhPose` `lv1 +10%/-10%`、`lv2 +15%/-15%`）；`core/skillbuff.ts` 解析 `SkillRow.baseTargetMax/dmgSchool` 与 `BuffRow.channel`，放行永久自身姿态（`60006 zynhPose` / `60024 ssyzPose`）并通用叠加 `conditionalBuffMod`；`skillmp.ts` 新增 `effectiveSkillMpCost`；`combat_scene/index.ts` + `index.ts` 接入 AOE 上限裁剪、`sgcj` 期间 `60017` 免蓝及 `S2C_116`（`DeleteMode=0` 10s 内不提前消）、`emzh` 触发 `S2C_114` 与 `startSing!==1` 增伤并消费 `emzh`（`removeBuff` + `S2C_114 strValue2='1'`）、同 `channel` 互斥替换及 `tb.jianShangRate` 进承伤；`25015/25016/25020` 复核已生效并补全联动校验。边界：`16003` `desc`「刷新 60017 CD」未配 `skillEffect`、`25021 emzhDamageXg` 20 码 4 目标溅射无抓包帧形、`60006` 6 倍仇恨及 `25018` 客户端无暗影面板属性均诚实拆列未臆造。新增 `test/behavior/b26d-talent-effects.test.mjs`（修前 0/4 红、修后 4/4 绿）。门禁：`gate:static`、`check-coverage-hot`（GREEN，`s2cSent=827`）、`npm test`（2208/2208）、`acceptance-parallel`（189/189）、`regress.sh`（25/40，失败 15 项为基线子集）、干净重启串行 `acceptance.sh`（188/189，偶发 `coop_fuben` 单独复跑 13/13 绿）、`run-official-replay-all.sh`（4/4）全绿。

> **Batch 26C（TC-002 addBuffRandom + TC-004 triggerSkillPromote + TC-005 critAddBuff/critTriggerSkillRandom）**：取证 `client-hot-486/SkillManager.ts`（`getSkillAttrChangeValue` 仅消费纯数字，含 `#` 键全服务端权威；`onBuffSkillUsed` 读 `BuffData.buffSkill` 推 `prioritySkill`）、`CDManager.ts:resetCd` / `NetClient.ts:S2C_115`（`IdsMsg{strs:[baseId]}` 清技能 CD）与 `SkillNetworkManager.ts`（`source=2` 触发伤害帧）。在 `core/bonus.ts` 与 `skill_talent/talent.ts` 通用解析 `addBuffRandom`、`triggerSkillPromote`、`critAddBuff`、`critTriggerSkillRandom`；`core/skillbuff.ts` 增加 `BuffTableIndex.byId` / `hasBuffStatRule` 及 `lllb/mrjl/lumang` 等规则；`skill_talent/skillcd.ts` 新增 `scClearByBaseId`；`combat_scene/index.ts` 在命中与 CRIT 分支接入通用触发钩子、`tryWzsyProc`（王者圣印 `60003` 30%+`triggerSkillPromote`）及可注入 `setCombatRngForTest`。边界：`3009/3012/11016` 无 `skillId` 触发源、`1020/10026` 依赖流血 DoT tick、`5011 critAddBuff2` 拆列待后续处理。新增 `test/behavior/b26c-talent-triggers.test.mjs`（修前 0/6 红、修后 6/6 绿）。门禁：`gate:static`、`check-coverage-hot`（GREEN，`s2cSent=825`）、`npm test`（2204/2204）、`acceptance-parallel`（189/189）、`regress.sh`（25/40，失败 15 项为基线子集）、干净重启串行 `acceptance.sh`（188/189，偶发 `coop_fuben` 第 5 项单独复跑 13/13 绿）、`run-official-replay-all.sh`（4/4）全绿。

> **Batch 26B（TC-001 buffEffectPromote + TC-003 buffTime/buffTimePro）**：核实 `client-hot-486/SkillManager.ts:getSkillAttrChangeValue` 仅对纯数字 `skillEffect` 求和，含 `#` 分隔符的 `buffEffectPromote`（135 项）、`buffTime`（48 项）及 `buffTimePro`（7 项）由服务端权威结算，客户端 `BuffManager._updateBuff` / `SkillManager.onBuffSkillUsed` 信任服务端 `S2C_112` `letfTime`。`core/bonus.ts` 与 `skill_talent/talent.ts` 通用解析上述 3 键进 `TalentBonus`；`core/skillbuff.ts` 保持 `resolveSkillBuff` 19Q/21E 棘轮不回归并新增 `resolveExtendedSkillBuff`（覆盖 `60010` 庇护光环、`60007` 圣盾、`60023` 乌列尔赐福、`100010` 不灭决心等减伤/护盾/光环/姿态类技能）、`applyBuffDurationTalent`、`buffWireTimings` 与表驱动 `computeActiveBuffBonus`（`BUFF_STAT_RULES`）；`combat_scene/index.ts`、`combat_scene/trapdotrun.ts`（`60004` 圣焰延长）、`combat_scene/summon.ts`（`25009 emzq` / `25011+25015 xqBuff` / `25013+25016 xgBuff`）、`shared/combat/combatstat.ts`（`mitigateWithReduction` 与 `fullCombatAttrsOf`）及 `index.ts` 全部接入消费；依赖 `addBuffRandom`/`critAddBuff` 触发的 buff 触发器拆归 TC-002/TC-005。新增 `test/behavior/b26b-talent-buff.test.mjs`（修前 0/5 红、修后 5/5 绿）。门禁：`gate:static`、`check-coverage-hot`（GREEN）、`npm test`（2198/2198）、`summon.test.ts`（8/8）、`acceptance-parallel`（189/189）、`regress.sh`（25/40，失败 15 项均为基线）、串行 `acceptance.sh`（188/189，偶发 `coop_fuben` 单独复跑 13/13 绿）、`run-official-replay-all.sh`（4/4）全绿。

> **Batch 25K（RW-040 召回领奖补推 1751 + RW-005 官服抓包取证与 13 钱包资源收口）**：`recharge_gift/index.ts` `1752` 领奖成功后补推 `ctx.push(1751, zhInfoPayload(p))`（更新 `it3=2`）。对仓库现有 6 份官服抓包（`captures/official/*`）逐项解码取证 19 个双重语义数字资源：`10017/10034/10036/10037/10039/10040/10060/10061/10062/10065/10066/11004/11005` 共 13 项在官服 `S2C_15`（`CurrencyChangeResp`）有实证，已加入 `core/grant.ts` `wallet` 白名单，同步 `index.ts`（`b4Commit` 改调 `grantFwItem`、`CURRENCY_KEYS` 补 `10017`）、`auth/bag_equip` 登录/背包同步读 `p.wallets`、`b4misc.ts`（`b4DiJingBuy` 走 `wallet` 扣费）；余 6 项（`10035/10063/10064/11001/10203/10204`）无官服抓包命中保持 `item` 并标 `DEFERRED_CAPTURE` 登记 `docs/manual-acceptance.md`。新增 `test/behavior/b25k-rw040-rw005.test.mjs`（修前 0/3 红，修后 3/3 绿）与 `tools/migrate-25k-wallet-resources.mjs`（live 副本 dry-run 18 人 0 命中）。门禁：`gate:static`、`check-coverage-hot`（GREEN）、`npm test`（2193/2193）、`acceptance-parallel`（189/189）、串行 `acceptance.sh`（189/189）、`regress.sh`（25/40，失败为基线 15 项）、`run-official-replay-all.sh`（4/4）全绿。

> **Batch 25J（RW-025/028/029/030 活动字段口径 + 兑换背包刷新 + 战团奖励）**：核实 `743/1317/1488/1340` 已按各自配置表兑换币计算 `ydAllcount`，补齐 `907`（`shared/activity/aprilremain.ts:afNewYearPayload` + `activity/index.ts`）读取 `AprilFoolsExchangeData`、`p.newyear['ny:april:*']` 与 `afExchangeCoinId()`（`I0120070`）库存；`recharge_gift/index.ts` `1318/1489` 兑换扣币前调用 `springBag0Snapshot`、扣币后调用 `springPushBag0Spend` 推送 `S2C_10`（覆盖部分扣减 `uptList` 与整摞清空 `delList`）并通过 `grantSignItems` 入账；`guild/zhantuan.ts` 与 `guild/index.ts` 接入官方 `ZhanTuanRewardData.txt` 数字 id（1–60，按 `Vocation` 与 `p.lv` 判定状态），`1565` 通过 `ztClaimTaskReward` + `grantSignItems` 真发奖、落 `st.tasks` 并推送 `S2C_1564` 刷新、重复领取拒绝。新增 `test/behavior/exchange-push-and-zhantuan-25j.test.mjs`（修前 0/4 红，修后 4/4 绿）与 `tools/migrate-25j-zhantuan.mjs`（live 副本 dry-run 18 人 0 命中），同步更新 `tools/check-zhantuan.mjs`（52/52）。门禁：`gate:static`、`check-coverage-hot`（GREEN）、`npm test`（2190/2190）、`acceptance-parallel`（188/189，偶发 `coop_fuben` 单独复跑 13/13 绿）、串行 `acceptance.sh`（188/189，偶发 `coop_fuben` 单独复跑 13/13 绿）、`regress.sh`（25/40，失败为基线 15 项子集）、`run-official-replay-all.sh`（4/4）全绿。

> **Batch 25I（RW-017/018/019 活动购买闭环 + 半年礼包 + 10023 口径复核）**：经 `client-hot-486/SpringBuyVitDlg.ts` 核实 `750` 与 `1328/1435/911` 同属绑钻（`GOLD_B=10004` → `p.gold`）购买战令活跃度点数而非充值档；`activity/index.ts` 统一接入 `buyPassPoints` 校验扣 `p.gold`、加点数（`hyPassBuy`/`actPassBuy`/`springPassBuy`）、存盘并推 `S2C_15` 与各自面板刷新（既有 `springPass=true` 存档不收回）。`yuanjing.ts` 新增 `hy` 族（`HalfYearGift3Data`），`task/index.ts` `1327` 切至 `yjSnapshot('hy')`、`1326` 接入 `yjClaim('hy')` + `b4Commit` + `world.save()` + 推 `S2C_1327`。复核 `492` 已由 `batch25b`（`c08b2f2`）统一走 `p.huanCoin` + `S2C_15(10023)`。新增 `test/behavior/pass-buy-and-1326.test.mjs`（修前 5/6 红，修后 6/6 绿）与 `tools/migrate-25i-huan-and-1326.mjs`（live 副本 dry-run 检出 `白菜` 背包 `10023` x30 待折算）。

> **Batch 25H（RW-015/016/026/027 外域活动 WYHD 签到/礼包闭环）**：`shared/activity/wyhd.ts` 新增 `parseWyhdItems` 与 `syncGiftPeriod`（复用 `dailyDayKey`/`weekDayKey` 实现每日 `0:*`/每周 `1:*` 礼包次数跨日/跨周重置），`signClaimPayload`/`signAllPayload`/`giftBuyPayload` 解析配置表 `item`/`awards` 返回 `items`；`activity/index.ts`（1572/1585）与 `recharge_gift/index.ts`（1574，本服规则付费档点即发不接支付）接入 `grantSignItems` + `world.save()` + 推 `1571`/`1573` 刷新（1585 仅修服务端，客户端不改）。新增 `test/behavior/wyhd-sign-gift-rw.test.mjs`（修前红 0/4、修后绿 4/4）与 `tools/migrate-25h-wyhd.mjs`（live 副本 dry-run 18 人 0 命中）；`gate:static`、`check-coverage-hot`（GREEN）、`npm test`（2180/2180）、`acceptance-parallel`（188/189，偶发 `coop_fuben` 单独复跑与串行 `acceptance.sh` 均 **189/189**）、`regress.sh`（25/40，失败为基线 15 项子集）、`run-official-replay-all.sh`（4/4）全绿。

> **Batch 25F（RW-011/022/023 商店货币与限购 + 拍卖部分卖出 uptList）**：`shop/index.ts` 新增 `shopSpend` 按 `core/grant.ts:grantKindOf` 入账口径统一扣费并推对应刷新（`10035/10061/11001/11004/11005` 等走 bag 0 + `S2C_10`、`0` 走公会 `gongXian` + `20001`、`3` 走 `20083`、`10201/10202` 走 `wallets` + `S2C_15`、`10001-10004` 走 `money/gold` + `S2C_15`）；`shared/shop/shop.ts` 复用 `dailyDayKey` 实现日/周一 0 点限购重置 `{day, dayStamp, week, weekStamp, life}` 并读时兼容老档 `number` 为 `life`（无需离线迁移）；`164` 拍卖部分卖出补发带 `tar==curr` 的 `S2C_10 uptList`。新增 `test/behavior/shop-wallet-limit.test.mjs`（修前红 0/4、修后绿 4/4）；`gate:static`、`check-coverage-hot`（GREEN）、`npm test`（2171/2171）、`acceptance-parallel`（189/189）、串行 `acceptance.sh`（189/189）、`run-official-replay-all.sh`（4/4）、`regress.sh`（25/40）全绿。

> **Batch 25D（RW-008/009 愚人节 902 / 国庆 1432 签到领取真正发奖）**：`aprilremain.ts` (`afSignedClaim`) 与 `elevenactivity.ts` (`elevenSignedClaim`) 接入 `grantSignItems` + `world.save()` + 推 `901`/`1431` 刷新；新增 `test/behavior/april-eleven-sign-rewards.test.mjs`（修前红 0/2、修后绿 2/2）；`gate:static`、`check-coverage-hot`（GREEN）、`npm test`（2164/2164）、`run-official-replay-all.sh`（4/4）通过，无需/无法补发（`world-live-copy.json` 0 命中）。

> **Batch 25C（RW-006/007 万妖王 WYWEve 2152 签到 / 2154 通行证领奖真正发奖）**：`wyweve.ts` 接入 `grantSignItems`（`WYWSignedData`/`WYWSignedAwardData.item`、`WYWPassData.rewards`），按官服顺序先推道具/货币变化再回 `2152`/`2154` 再推 `2151`/`2153`；新增 `test/behavior/wyweve-rewards.test.mjs`（2/2 绿）、`tools/migrate-25c-wyweve.mjs`（live 副本 dry-run：1 人 `pmxdzi6g0ir` 补发 831 件）；`gate:static`、`check-coverage-hot`（GREEN）、`npm test`（2162/2162）、`acceptance-parallel`（189/189）、`run-official-replay-all.sh`（4/4）、`regress.sh`（25/40）通过。

> **Batch 25B（RW-001..004 通用发奖核心）**：统一 `grantFwItem` / `grantDropRows` / `task/grantReward` / `springGrantAwards` / `sfGrantKind` 收口至 `core/grant.ts:grantKindOf`，`10011..10057` 归 `rep`（`swAdd`+`S2C_15`，不再误加 `p.money`）、`10023` 归 `huan`、`addItemToBag0` 补齐 `SC*`；新增 `test/unit/b25b-grant-core.test.mjs` 与 `test/behavior/b25b-grant-core.test.mjs`（修前红 3/3，修后绿 3/3，隔离 `TRAFFIC_LOG`），存档迁移 `tools/migrate-25b-grant-core.mjs`（live 副本 dry-run：3 人各补发 `TZ010/TZ005` 金币 `+200 money`）；`gate:static` 全绿、`check-coverage-hot` **GREEN**、`npm test` **2160/2160**、`acceptance-parallel` **189/189**、串行 `acceptance.sh` **188/189**（`coop_fuben` 单独复验 **13/13**）、`run-official-replay-all.sh` **4/4**、干净基线 `regress.sh` **25/40**（与 `e868ac4` 一致）。

> **Batch 25A（RW-012 热修）**：修复 `activity/index.ts` `1472` 首通/精英首杀领取只记 `claimed` 不发奖问题，改为调用 `haiWaiClaimRewards(d?.str)` + `grantSignItems`（走 `core/grant.ts` 白名单）+ 推 `S2C_32` 领奖弹窗；新增 `test/behavior/b25a-shoutong-1472.test.mjs`（修前红、修后绿），`gate:static` / `check-coverage-hot` / `npm test` (2157/2157) / `acceptance-parallel` (189/189) / 串行 `acceptance.sh` (189/189) / `run-official-replay-all.sh` (4/4) 全绿。

> 生成口径：`server/src` 源码 + 门禁实跑。数字不许手估，改动后重跑命令再更新本表。

## 1. 当前状态

| 项 | 值 | 更新于 |
|---|---|---|
| HEAD | 见 `git log --oneline -1`（本文件随同一次 commit 更新） | r376 Batch 19J（19J 的 commit 号即 r376，19I 占用 r375） |
| 登录入口 | **Batch 20K：登录页记住账号密码** —— 登录成功后写进 `cc.sys.localStorage`（与官服 `lastAccount` 同一个存储），勾选框「[x] 记住密码」**默认勾上**，重开 App 自动回填、**点「登录」即进**；取消勾选立刻清掉本地那条密码。改的是 APK 内 `assets/update_res/assets/script/index.js`（1B 包把热更通道写死关闭 ⇒ 改它必须重打包），服务端零改动、票据仍一次性。详见 `docs/login-account.md` §1.2.3、§11。**一个通用包、各自注册 + WS 验票**（Batch 16B）：`loginTest` 就地拼「账号+密码+登录/注册」，HTTP `POST /api/account/register|login` 成功发**一次性登录票据**（32B 随机 / 5 分钟 / 绑 accId / 只存内存），客户端写回隐藏 `txtPar` 随 `C2S_1` 带上；服务端对**已设密**账号强制验票（无票/错票/过期/复用/他人票 → `-4` + 关连接），C2S_35 重连 24h 窗口；`ALLOW_TICKETLESS_LOGIN=1` 仅隔离实例，线上 compose 显式 0。密码仍只存 scrypt 哈希。**Batch 16C 真机修好界面**（16A 的坐标没在真机验过：克隆节点被 cc.Widget 下一帧弹回原位 ⇒ 两按钮重叠成「注册」、密码框压在账号框上；占位文字走错了节点 ⇒ 显示 i18n 键 `UIFANYI000005`）。现界面 = 账号框 / 密码框（●掩码）/ 登录·注册并排 / 红字错误，开发服列表整块隐藏。详见 `docs/login-account.md` §1.2、§2.3 | r385 Batch 20K |
| 主循环可玩 | **r390 Batch 20I 复跑 14/14**（`npm run loops`，日志 `/workspace/.tmp/20i/data/loops2.log`；L10 断言已按 20I 的 uptList 位移帧改读法，实证帧 `uptList=[{4#490→2#0}] operate=0`）。**14/14**（`npm run loops`，L1–L14 端到端场景全通）。r369 Batch 18U：L12 每环先按 `TaskData.docmd` 发 C2S_13 走到任务寻路点，再断言「屏内可见目标怪 ≥3」（旧写法在出生点原地打，掩盖了「按指引走过去看不到怪」）；日志 `/workspace/.tmp/b18u/loops-all`（L12 仍核 `62·lv+114`、技能按 `SkillData.roleLv` 解锁、任务装备带随机词条）。**r370–r373 Batch 19E 复跑 14/14**（日志 `/workspace/.tmp/19e/loops`） | r373 Batch 19E |
| 本地服 `index.ts` 行数 | **3,534**（r369 Batch 18U：任务簇接线 + 判据收紧 +62 行；r344 Batch 9G 起纯类型/窄接口拆分不动行数）；`core/proto-adapter.ts` **86** 行；`core/deps.ts` 136 行 / **46** 字段；新增 `core/combat-consts.ts` 55 行、`core/spawn-official.ts` 36 行、`core/spawn-pack.ts`（18A）、**`core/quest-spawn.ts` 139 行（18U）**、`modules/shared/fuben/copyview.ts` 86 行；`modules/shared/auth/loginbatch.ts` 439 行 | r369 Batch 18U |
| 模块化进度 | **14 / 14 模块已搬（1095 / 1095 handler，100%；13A 新增 30 个 1.0.486 号）**；`index.ts` 旧 handlers 表已删除，全量走 router；r331–r335 全部入口目录化：**14/14 模块 = `modules/<名>/index.ts`**（r332 `activity/ recharge_gift/`，r334 `social/ skill_talent/ shop/ guild/ fuben_room/`，r335 `bag_equip/ blacksmith/ misc/ task/ combat_scene/ gm/ auth/`）；r336 根目录归位：新增 `core/`（15 个基础设施）+ `shared/`（+24）+ 各域目录（+41），**根目录 `.ts` 82 → 2**；r337 `shared/` 按主题拆 **13** 个子目录（r344 新增 `auth/` → **14**），**`shared/` 根 `.ts` 52 → 0** | r337 Batch 6G |
| 源码布局 | `modules/<域>/index.ts` + 同域逻辑文件：`guild/`（+zhantuan）、`fuben_room/`、`tbc/`、`arena/`、`hex/`、`tuoguan/`、`activity/`（+signin/qiriqiandao/platformactivities/haiwaiactive/halfyear…）、`recharge_gift/`（+timegift/zhanling/newyearactivity）、`shop/`（+hecheng/leichong/auction…）、`social/`、`skill_talent/`（+partner/yongbing/jobskin/skillcd…）、`bag_equip/`（+fuwen/waiguan/huanhua/qshuanhua）、`blacksmith/`（+forge/decompose/upgrade/huozhan）、`gm/`（+starup）、`misc/`（+herojiyuan）、`shared/`（r337 起按主题分 13 个子目录、r344 新增 `auth/` → **14**、子目录内无 `index.ts`：`activity/`22 `recharge/`5 `combat/`4 `task/`4 `misc/`4 `equip/`3 `room/`2 `mount/`2 `fuben/`2 `guild/`1 `social/`1 `shop/`1 `partner/`1 `auth/`1）；`core/`（r336 新增：attrs/deps/router/types + proto/store/items/maps/monsters/drops/equiprandom/progress/bagslot/scene/multiplayer/playerview/frame/resproxy/savefix）；`server/src` 根 `.ts` **1**（仅 `index.ts`，r348 Batch 11B 删掉孤儿 `teamfbactivity.ts`；r336 前 82、r334 前 124、r332 前 149、r331 前 165、r330 前 193） | r336 Batch 6E |
| 覆盖率 | C2S 1002/1007（99.5%）、S2C 822/846（97.2%），**handlers 1095 / sends 1228**（r351 `check-coverage-hot` 实测）。协议表已升官方 **1.0.486**：C2S 727→748 / S2C 1064→1099（+21/+35，0 删除 0 改号），`TABLE_SIZE` 断言 748/1099。口径：分母 1007/846 由 `client-hot/`（仍是 1.0.482 源码）的引用决定，不随表升级变化；新号要达到「可达」需另批把 client-hot 升 1.0.486 | r351 Batch 13A |
| 全量验收 | **r390 Batch 20I：并行分片 186/189 + 3 红全部环境/口径**（干净 worktree `e8419c8` + 仅本批 14 文件，避开同容器并行批次 WIP；`SHARDS=4` 改用 9600/19600 段，日志 `/workspace/.tmp/20i/wt-par`）：`tuoguan_e2e` 固定端口 9331 被并行 agent 占用（`EADDRINUSE`）→ 单跑 **31/31 PASS**；`s3_items_e2e` 探针仍按 addList 读装备帧 → 本批已改探针，复跑 **37/0 PASS**；`delivery` 因 worktree 缺未入库的 delivery 基线产物（同探针在主树 09:44 串行跑 **OK 0s**）。**189/189** `ACCEPTANCE_ALL_GREEN`（r369 Batch 18U 隔离对 9100/19100 串行实跑，日志 `/workspace/.tmp/b18u/acc2`；r362 Batch 18B 干净 worktree `/workspace/.tmp/b18b/acc3` 同为 189/189）。**r374 Batch 19J 复跑 189/189**（日志 `/workspace/.tmp/19j/acc/run3`；本轮修 `tools/check-coop-fuben.mjs` 两处弱断言 ——「任意 S2C_17 就算重生」与「318 必须 items 非空」，后者把团本**每日一次**奖励的第二次通关误判成结算没发到） | r374 Batch 19J |
| 消耗/扣费（20R） | **r393 Batch 20R：强化 53/54 与装备升级 63 的消耗口径对齐客户端查表** —— ① 53/54 改按 `ConfigManager.getCostByLv(type,Lv,verNum)` 取表取行（type=2 装备 600 级 / type=3 英雄 300 级 / verNum=1 是 TBC 线，材料 `I0020013`）；② 成功后回推 `S2C_10` uptList，强化面板的「黑铁残片 拥有」才会变（改前只发空帧 ⇒ 真机口径「不消耗」）；③ 63 补齐精气石 `I0030030`/`spiritItemV1`、`otherPlace` ×2、`maxUpgradeJieji` 卡顶、非默认版本线按「阶+99」行取价；④ `EquipsData` 表头 `trim()`（末列 `verNum\r` 被读成 0）。单测 `test/behavior/b20r-strengthen-cost.test.mjs` 20 条（改前 9 红改后全绿）+ 门禁 `tools/check-b20r-deduct.mjs` 34 项已进 `gate:static`；隔离服 53×16 = 黑铁残片 −48 / 绑金 −256 与表逐值相等。全表清单与 40+ 处未修项见 `/workspace/.tmp/20R/report.md` 另修 **1638 公会长队 Buff 扣料缺 `world.save()`**（全仓 83 条扣费 handler 里唯一一条，白得一级 Buff）与 **553 银行解锁改「两笔先校验再扣」**（改前先扣绑钻、契约不足则 return 不回滚）；单测 `test/behavior/b20r-deduct-save.test.mjs` 3 条（改前 2 红）已随 `a26aa6e` 入库。 | r393 Batch 20R |
| 官服四样本回放 | **r390 Batch 20I 复跑 4/4** `OFFICIAL_REPLAY_ALL_GREEN pass=4 fail=0`（干净 worktree，`REPLAY_PORT=9599 REPLAY_LOG_DIR=/workspace/.tmp/20i/replay` 避开并行 agent 的固定 profile 端口与 `/workspace/.tmp/replay-gate-*`；s1 75s / 1948 77s / relogin 85s / 1902 111s）。**4/4** `OFFICIAL_REPLAY_ALL_GREEN`（r369 Batch 18U，日志 `/workspace/.tmp/b18u/replay`，s1/1948/relogin/1902 全绿；m1003/m1005 官方实例点位本批零改动）。**r374 Batch 19J 复跑 4/4**（日志 `/workspace/.tmp/19j/replay`）。**r378 Batch 19P 复跑 4/4**（日志 `/workspace/.tmp/19p/replay`，s1 75s / 1948 77s / relogin 85s / 1902 111s） | r378 Batch 19P |
| 单元测试 | **r390 Batch 20I：1985 条 / 0 失败 / 0 skip**（日志 `/workspace/.tmp/20i/data/npm-test.log`；本批新增 `b20i-uplist-frame.test.mjs` 8 条 —— 含用 `index.ts` 真实 `bagItemInfoOf` 把官服 seq4867 重建成 **389B 逐字节相同**帧、以及「旧 add+del 形状必须被判据拒绝」反证；`b20i-client-uplist.test.mjs` 4 条 —— 抽 client-hot 真实 `changeItemInfo`/`onItemChange`/`onEquipTabEvent`/`updateEquipCell`/`ItemCell.init`+`setIcon` 喂新旧帧）。`npm test`（Node 24 内置 `node:test`）**1881 条 / 0 失败**（HEAD d33cf7c + 本批单独复跑：pass 1858 + skip 23，skip 全因干净树缺 `server/data`；r369 Batch 18U 新增 `b18u-quest-cluster.test.mjs` 8 条；r370–r373 Batch 19E 新增 4 个文件 16 条；r374 Batch 19J 新增 `b19j-playertick-scene.test.mjs` 5 条；**r378 Batch 19P 新增 `b19p-strength-verlist.test.mjs` 18 条**，含 4 条「旧载荷必红」反证与 6 条**跑客户端真实 JS**（从 `client-hot/RoleQiangHuaView.ts`/`PlayerData.ts` 按函数名花括号配平抽函数体，非手抄；`client-hot/` 是 gitignore 目录，缺则 skip）；**r380 Batch 19K 新增 `b19k-cangpin.test.mjs` 12 条**（藏品入包补推 S2C_84 与 81/82/83 真实错误码，含 2 条「退回旧代码必红」反证；r380 实测 `npm test` **1914/1914**），30 个 `test/unit/*.test.mjs` + **32** 个 `test/behavior/*.test.mjs` + 1 个 `test/smoke/*.test.mjs`；CI 同款 | r380 Batch 19K |
| 未实现唯一号 | 25（其中硬阻塞 20，C 类无行为 5） | r323 基线 |
| P5 进展 | **P5-1 / P5-2 G1 / P5-3 / P5-4 / P5-5 / P5-6(S7) / S8 已完成**：9F S5 副本房间 18 + S6 战斗场景 16（deps 80→46）；9G **S7 域接口纯类型拆分 5 组**（§22.13）+ 漏引用静态门禁；9H **S8 窄接口 4 组**（14 个模块入口全部改为本地 `Pick<ServerDeps,…>`，`deps: ServerDeps` 残留 0，编译产物 227/227 逐字节一致，§22.14）。**P5-4 全部收官**；P5-2 的 G2（handler 体内 394 处）/ G3–G5 待用户裁定 | r344 Batch 9H |
| 写盘采样 | `STORE_STATS=1` 并行验收 **189/189**（`/workspace/.tmp/b9c/acc-stats`）：save 575 / flush 215（1.82 /s、0.68 /s），平均 **248,221 B/次**，flush 加权平均 **18.91 ms** / p95 最高 56.49 ms / max **102.42 ms**；fail=0 | r343 Batch 9C |
| 5 人可玩性体检 | **130 项：125 ok / 3 partial / 0 broken / 2 frozen**（r358 Batch 15C 全量复跑；修复 631 榜分与 PvP 积分脱钩 1 项，余 3 项 = 队长转移/被挑战方通知（客户端无入口限制）+ 同分裁决（无样本），见 `docs/mp5-playability.md` §7；产物 `/workspace/.tmp/b15c/mp5final/`）。2 frozen = 玩家间交易 / 玩家寄信（1.0.486 客户端无 UI/协议入口，用户裁定严格登记冻结，plan §22.18，单列不计 broken）。脚本 `tools/mp5/`（`MP5_TMP` 可指定产物目录），报告 `docs/mp5-playability.md`，本批产物 `/workspace/.tmp/b13b/mp5/`。189 项里真多人交互仅 **36** 项（最多 2 个登录号） | r352 Batch 13B |

| 玩家召唤物（21G） | **r400 Batch 21G：术士召唤从 0 到可玩** —— 客户端通道 = S2C_46 `AroundMonster`（`client-hot/MapManager.ts:1 @10803 addEyePets` 按 `ZhaoHuanWuData` 建 THING_FOLLOWER，未知 tId **整帧 return**；`ThingFollower.ts:1` 零 AI ⇒ 跟随/出手全服务端驱动），服务端此前无任何实现（非回归）；官服 6 份抓包 `msgId:46`/`belongTo` 均 0，形状 inferred。实现：`modules/combat_scene/summon.ts`（5 技能→模板 `model+等级`，属性取表）+ `index.ts` `summonOnCast/summonTick`（46 刷出→13 跟随/19 瞬移→111 出手真实扣血→46 death+21 到期/死亡；同类互斥替换；换图/下线/主人死亡清场），C2S_111 先 `deps.onSummonCast` 再回 111（出场动作依赖顺序）。邪犬/暴君 `ZhaoHuanWuData` 与 `MonsterData` 均无行，借 `ss_emws`（本地设计值·非官方还原）。隔离服 9355 原始帧实测：46(ss_emws60/5010)/111(51006001 hurt=376 杀怪)/13 跟随/21 替换/15s 到期 21 全通（`/workspace/.tmp/21g/probe-frames.json`）。静态门禁 `tools/check-21g-summon.mjs`；单测 `test/behavior/b21g-summon.test.mjs` 5 条（改前 1 红） | r400 Batch 21G |
| S2C_10 位移帧口径 | **r390 Batch 20I**：同一件物品换位置一律发官服同形 `uptList`（`addList`/`delList` 空、`operate=0`、条目 25 键不带 `createTime`）——已改 5 条路径：C2S_52 穿/替换装备（**官服实证** 1902 seq4867，`uptList=[4#23→3#0, 3#0→4#23]` 真互换，重编码 **389B 逐字节相同**）、C2S_51 脱装备、C2S_57 背包互换、C2S_551 银行存取（`bag_equip/bank.ts:moveFrame`）、C2S_555 银行页清空；后四条无官服样本 = inferred。共享入口 `server/src/core/itemframe.ts`（`uptEntry`/`uptFrame`）。不属位移、保持原样：帮派仓库存取 268、分解/合成/商店/任务的 del+upt（消耗与数量更新）、`pushItemStock`/`springPushBag0Spend`（curr==tar 原地更新） | r390 Batch 20I |
| 宝石镶嵌属性（23i） | **r401 Batch 23i：镶嵌/更换改为「列表预览的默认属性」** —— 现场「选法术强度、实际无视护甲+10」根因：1962/1964 走 `rollGemAttrs`（`BaoShiXiLianData` 六词条随机池，1001 含 `wuShiDefenseVal 10`、权重 140/920），而列表预览是 `BaoShiShouXingData`(place=系 id, vocation) + `BaoShiData.mainAttrPars/specialAttrPars2`；改为镶嵌/更换落默认属性、升级保留词条名按新 stage 缩放（洗练仍随机重掷）。同批修两处 id 错位：`bsResolveGemRow`（10 个 stage 共用 id=1000 ⇒ 3 级槽换 3 级宝石塌成 1 级，属性与累计差额一起错）、`bsResolveSlot`（1963 客户端发槽 id，旧实现只认宝石 realId）。存档迁移 `tools/migrate-23i-baoshi-attrs.mjs`（默认 dry-run、写前 .bak）：live 副本 18 人 / 1 槽有差（奈何桥 slot1 `wuShiDefenseVal 10` → `magicStrenVal 40`）。门禁：`check-baoshi` **96/96**、`baoshi-e2e` **59/59**、`npm test` **2146（0 失败）**、`gate:static` 绿、`loops 14/14`、并行验收 187/189（2 红=端口占用/负载抖动，各自复验绿）、官服回放 4/4 | r401 Batch 23i |

## 1.1 P7 待修清单（13E 竞技场 8 项已逐项判定）

本批 11 条主循环全部玩通、19 处弱断言已修（坏样本 5 例全部转红）。竞技场 8 项按 `client-hot/` 逐字对照（详见 plan §22.24）：

| 项 | 判定 | 落地 |
|---|---|---|
| ①635 阶段被挑战方 0 帧 | 客户端限制 | `NetClient.ts`@20579 只 `0==n&&onTZSuccess` → 打开战斗界面，无通知号；强推会误开空界面 |
| ③638 rank 恒 1/2 | 已修 | `resolveDuel` 可选 ranks；638 用 631 真榜位（保留缺省 1/2） |
| ④631 榜分 vs 643 积分 | **已修（r358）** | `RuleData.txt:24`：初始竞技场积分 0 分、按段位差增减、600 分以上周日重置为 600；631 真人行 score 改取 `pvpScoreOf`（=643 同一台账），rank 按 score 排序；638 战报 rank 同步用同一榜。回放 parity 只查消息面/分布，631 帧仍在 |
| ⑤PvP 态只在内存 | 已修 | `PlayerRecord.pvp` + 进角水合 / 633·638·639·641·644 写回；重启不再重复领 639/644 |
| ⑥同分按 id 字序 | 无样本 | `RuleData.txt:24` 无同分文案，标 inferred 不动 |
| ⑦635 不校验 targetId | 已修 | `''`/真人/机器人行白名单，其余 `635 code=-1`+`20/10365`；堵假 id 恒胜刷分 |
| ⑧离线角色被改分 | 已修 | 只取在线 defender，拒绝 `638 code=-1`+`20/10195`（3s 自关界面必须补提示） |
| ⑨对局不落盘 | 已修 | 台账+最近 10 条 logs 落 `p.pvp`；回放档案仍内存（重启 642 诚实拒绝） |

余下 partial（15C 后 3 项）：组队无队长转移（客户端死枚举+空函数桩，无退出入口，s4）、①635 被挑战方无通知（客户端仅有 638 无条件弹结算框，无红点/邮件/聊天入口）、⑥同分裁决无样本；交易/寄信 2 frozen 维持冻结（用户裁定）。


## 1.2 15C 新号走查（L12，r358）

脚本客户端新建圣骑士（vocation 6），从 `m1001` 沿主线 **TM1001002 剿灭鼠人 → TM1001003 伊索尔 → TM1001004 林中的群狼 → TM1001005 鼠人调查行动 → TM1001006 鼠人清剿行动 → TM1001007 盗贼兄弟会 → TM1001008 米瑞娅 → TM1001009 米瑞娅的葡萄 → TM1001010 暖心的外衣 → TM1001011 卡雷厄的赏金 → TM1001012 去金砂乡报到** 全部走完，终态 **lv6 / exp 428 / doneTasks 11**。

| 检查项 | 结果 | 证据 |
|---|---|---|
| 任务能接能交 | 11/11 环自动接取（S2C_421）→ 进度（S2C_423 status=2）→ 提交（S2C_422 code=0） | `/workspace/.tmp/b15c/loops3/L12/report.md` |
| 目标怪按任务刷出 | **修好后全通** | r358 前「卡雷厄的赏金」的目标怪 `Mb1001007` 在 m1001 **没有任何刷点**（`official-points.json` m1001 只有 Mb1001001..1001006，源自 TuiJianGuaJiData 100101..100106）⇒ 永久 0/1、后续任务接不到。修法：`index.ts ensureQuestTargets` 按 **TaskData.docmd 官方点位**（`killmonster,m1001,84,34`）为「进行中击杀任务、本图无该怪」补刷；坐标照抄表值 |
| 升级血量 | lv1..lv6 逐级命中 `62·lv+114`：176/238/300/362/424/486 | S2C_11 `net_maxHp` 实测；官服录屏同名数值 lv1 176 / lv4 386 / lv5 460（与基础+装备闭合） |
| 技能按等级解锁 | **修好后逐级正确** | r358 前 `ensureVocationSkills` 只取「职业 id 排序前 3」且不看等级：1 级圣骑士就带 2 级的神圣祝福、之后升级不再补学。现按 `SkillData.roleLv` 过滤（lv1 60000/60001、lv2 60002、lv4 60003、lv5 60004），升级时推 S2C_193 |
| 装备奖励 | 6 行装备均带随机词条（itemLv/词条/战力），入包可查 | r358 前 random=1 的任务装只发空 `mainAttr` + `isRandomAttr=1`（穿上不涨属性）；现与掉落同用 `rollEquipInstance` |

**与官服录像（001–003，771s，`/workspace/.tmp/b15a-ref/`）对照**：官服同段到 **lv7**（lv1 001@0s / lv2 54s / lv3 84s / lv4 118s / lv5 166s / lv6 002@160s / lv7 003@324s），技能栏 @20s 空 → @60s 两格 → @126s 第三格 → @175s 第四格，与 `SkillData.roleLv` 顺序一致；任务链 19 环与本循环 11 环同源（后 8 环在 002/003 的金砂乡/曙光森林内容）。

**剩余缺口（证据不足，不臆造）**：
1. 装备对血上限的 **+13/+27/+24/+36**（官服 lv2–5 名牌 − 基础值）无表可依：`EquipRandomData` 全部 12 槽无 `hpVal` 列，装备只给 `naiLiVal` 等四维，**耐力→血量系数没有官服样本**，未实现（`progress.equipHpOf` 只累加真实存在的 hpVal，当前全表为 0）。
2. 官服 lv7 比本循环高 1 级：差在 002/003 的支线与沿途击杀量，不是等级表错误；要 lv10 需继续走金砂乡/曙光森林内容（本批未做）。
3. `progress.ts` 顶部注释的「装备分项 238+5 / 300+13」与本次逐帧实测 +0/+13/+27/+24/+36 不一致（基础公式不变）；已在 §7 标注，待补第二个官服样本再改。

## 2. 门禁基线（这几项绿 = 重构健康）

| 门禁 | 命令 | 期望 |
|---|---|---|
| 语法/类型剥离 | 逐文件 `stripTypeScriptTypes` | 全过（当前 **230/230**；r358 未新增模块文件） |
| 未解析符号（r344 9G 新增） | `node tools/check-unresolved-symbols.mjs`（tsc 5.9 `--noEmit`，只取 TS2304/2305/2307/2614/2724 + `ServerDeps` 失效字段） | `UNRESOLVED_SYMBOLS_OK files=230`；历史五个坏点（22058a5/206b01f/ee8b86c/8806054/191a4ab）逐个 RED，误报 0 |
| 模块接线 | `node tools/check-modules-wiring.mjs` | `MODULE_WIRING_OK modules=14` |
| 覆盖率 | `node tools/check-coverage-hot.mjs` | `VERDICT=COVERAGE_GATE_GREEN`，handlers **1095** / sends **1228**（1.0.486 表：C2S 748 / S2C 1099） |
| 拆分清单 | `node tools/check-refactor-map.mjs` | `REFACTOR_MAP_OK handlers=1095 modules=14` |
| 协议兼容 | `node tools/check-proto-compat-full.mjs` | `PROTO_COMPAT_FULL_OK blocked_signals=0` |
| 协议适配层 | `node tools/check-proto-adapter.mjs` | `VERDICT=PROTO_ADAPTER_OK`（r348 单表口径：HOT 表项 1298 / 字段 2596 / flow 11 / `ISHOT_RATCHET direct=0 baseline=0`） |
| 单元测试 | `npm test`（Node 24 内置 `node:test`）**1683/1683**，17 个 `test/unit/*.test.mjs` + **26** 个 `test/behavior/*.test.mjs` + 1 个 `test/smoke/*.test.mjs`；干净树（无 `server/data`）跳过带 HAS_DATA 的用例；CI 同款。r351 新增 4 个行为测试文件（zhantuan-486 / wyweve / wywecombat / anyin，31 例）+ smoke 对 30 个新 handler 的逐号「不崩且回帧可解码」 | r351 Batch 13A |
| 全 handler 冒烟（r346 10B 加强） | `node --test test/smoke/handlers.test.mjs`（或随 `npm test`） | **1099 用例绿**：1095 号 × 4 载荷变体（defaults/common/sparse/boundary，4260 次调用）零崩溃 + 帧可编码/解码回读 + 源码表/router 一一对应 + `MODULE_REGISTRY` 对账；`PROTO_DROP_AUDIT` 冻结清单（noResp 310/312 + fieldDrops 951/1831，新增即红）；89/997 走真实值路径；干净树 4 skip；单文件 18.1s；`npm test` +8.1s |
| 负数/空帧 | `check-negcode-empty` / `check-empty-payload` | 56/56（r340 收窄为号集合+负向，正向交行为版）、20/20 |
| 全量联机 | `bash tools/acceptance.sh`（`RELAY_URL=ws://127.0.0.1:9100`）；并行 `LOG_DIR=… bash tools/acceptance-parallel.sh`（4 分片） | 189/189；串行 wall 1175s / **并行 wall 314–316s**（r333 6P 对照实测，逐项一致） |
| 回放 | `bash tools/run-official-replay-all.sh`；并行 `REPLAY_LOG_DIR=… bash tools/run-official-replay-parallel.sh` | 4/4；串行 347s / **并行 wall 111–112s**（r333 6P 对照实测，WARN 逐行一致） |

## 3. 模块拆分进度（✅ 14/14 完成）

| 模块 | handler | 行数 | 状态 | commit / 备注 |
|---|---:|---:|---|---|
| auth | 11 | 196 | ✅ 已搬 | `49c4d15`（收官：进角色主链路；含路由收口 + `DISABLED_MODULES` 开关） |
| task | 32 | 582 | ✅ 已搬 | `9377228`（含 `PLOT_HOME_MAP` 上移避 TDZ） |
| misc | 66 | 703 | ✅ 已搬 | `0fa3542`；r351 +4（暗阴 NPC/保留号，`anyin.ts`） |
| skill_talent | 52 | 754 | ✅ 已搬 | `5a9f569` |
| recharge_gift | 61 | 755 | ✅ 已搬 | `0db90dc` |
| social | 50 | 779 | ✅ 已搬 | `5194671`（含 154 展开调用补绑定事故） |
| gm | 24 | 798 | ✅ 已搬 | `5d0bdf8` |
| blacksmith | 27 | 1024 | ✅ 已搬 | `103d91d` |
| shop | 91 | 1342 | ✅ 已搬 | `63bf1b2`（997 `lastRawIds` 唯一例外） |
| bag_equip | 80 | 1559 | ✅ 已搬 | `35c70d9`（89 `lastRawIds` 例外；51/52 在 blacksmith） |
| combat_scene | 78 | 1567 | ✅ 已搬 | `2820439`（`tgKillSaveAt` 随模块搬为模块内活绑定；`1833` 已在 fuben_room 批处理） |
| guild | 155 | 2123 | ✅ 已搬 | `f7a7c90`（导出名 `registerGuildHandlers` 避重名）；r344 S12 下沉 12 个公会域 dep（`4bf7ada`）；r351 +7（战团 1.0.486 扩展） |
| activity | 203 | 2002 | ✅ 已搬 | `ec067d5`；r351 +19（万圣夜 `wyweve.ts` 13 + 入侵/伙伴镜像 `wywecombat.ts` 6） |
| fuben_room | 165 | 2244 | ✅ 已搬 | `ed07da3`（`1833` 死代码已删，last-wins） |

> r331 Batch 6A 起模块目录化：`modules/<域>/index.ts`（原 `modules/<域>.ts` 整体 git mv）+ 同域逻辑文件。
> 已归位：`guild/`（`d1a0dc1`，15 个 `guild*.ts`）、`fuben_room/`（`d2f9cd7`，7 个 `fuben*.ts`）、spring 6 个（`1c2c506`，按 import 归属：
> `activity/`springharm·springpeak·springprize、`recharge_gift/`springgift、`shared/`springdaily·springfest）。纯搬家：handler 体逐字 0 差异，
> 唯一非 import 改动是 22 处 `new URL('../data/config/…', import.meta.url)` 深度 +1（见 plan §15）。
>
> r332 Batch 6B 第二批：`tbc/`（`7cfd56b`，6 个 `tbc*.ts`）、`arena/`（`9468b5e`，4 个）、`hex/`（`7c369cd`，3 个）、
> `tuoguan/`（`42d2f69`，3 个），并把 6A 留下的两个平铺入口目录化（`e2b4adf`：`modules/activity.ts` → `activity/index.ts`、
> `modules/recharge_gift.ts` → `recharge_gift/index.ts`）。纯搬家：非 import 改动只有 8 处配置表路径深度 +2（见 plan §16）。
>
> r335 Batch 6D 第四批（8 组候选 46 文件）：按 import 实际消费者归位 42 个（单入口 → 该模块目录；≥2 入口 → `shared/`），
> 并目录化最后 7 个平铺入口（`c5c9527`：bag_equip/blacksmith/misc/task/combat_scene/gm/auth → `index.ts`）。
> 未搬 4 个：equiprandom（仅平铺 drops 消费）、frame（协议分帧层，仅 index 消费）、fund（无模块入口）、a4push（仅 index 消费）。
> 纯搬家：非 import 改动只有 40 处配置表路径深度 +2（见 plan §19）。
>
> r336 Batch 6E 第五批（根目录 **81** 个文件全量盘点 + 归位）：A 41 / B 24 / C 15 / D 1。新增 `server/src/core/`
> （C 类 15 个：proto/store/items/maps/monsters/drops/equiprandom/progress/bagslot/scene/multiplayer/playerview/frame/resproxy/savefix），
> B 类 24 个进 `shared/`，A 类 41 个进各自模块目录（`social.ts` → `social/logic.ts`）。**根目录 `.ts` 82 → 1**（仅 `index.ts`；待定的 `teamfbactivity.ts` 于 r348 Batch 11B 判定孤儿后删除）。
> 14 个 commit，每 commit 七项门禁 + 专项 unit 探针全绿；逐字校验非 import/非路径行差异 0；探针 113 个文件 170 行改动全是路径替换。
> 回放 WARN 的 relogin 5 个边缘号差异已仲裁为抖动（基线自身单跑第二次同样全 0）。见 plan §20。
>
> r337 Batch 6G 第六批（`shared/` 主题化）：执行 plan §20.8 的 13 主题方案，10 个搬迁 commit（misc 4 → activity 22 → recharge 5 → combat 4 →
> equip 3 → task 4 → room 2 → mount 2 → fuben 2 → guild/social/shop/partner 4），**`shared/` 平铺 `.ts` 52 → 0**，13 子目录合计 52 文件、无 `index.ts`（wiring 口径不变 modules=14）。
> 纯搬家：非路径改动 0；每个 commit 七项门禁 + `gate:static` + 专项 unit 探针全绿（既有红 4 条与基线同点同错）；
> 并行验收 **189/189**（315s）、回放 **4/4**（112s），四样本 WARN 与 `/workspace/.tmp/b6a/replay` 逐行一致。见 plan §20.11–§20.12。
>
> r338 Batch 7A（P4 第一片，非搬家）：①`tools/` 394 个脚本盘点成 U/S/E/R/T/X 六类（U 105 / S 11 / E 195 / R 22 / T 45 / X 16；189 验收项 = U 81 / E 90 / S 6 / R 5 / T 7），见 plan §21.1–§21.5；
> ②`npm test` 起步（node:test，11 个 U 探针迁成 312 条用例，原探针保留），CI 加 `npm test`，见 §21.6；
> ③S 类最易碎 3 个只写改造方案（negcode-empty / recharge-unit §9 / cross42-guard），见 §21.7；
> ④回放可播种：`REPLAY_RNG_SEED`（仅设置时接管 `combat_scene` 的 mdice/crit，未设置仍走 `Math.random`），回放脚本默认 42，relogin 5 连跑不再抖，见 §21.8。
> 门禁：gate:static + `npm test` 312 + 并行验收 189/189（314s）+ 回放 4/4（112s）。
>
> r339 Batch 7B（P4 第二片）：①`check-negcode-empty` 行为化（`test/behavior/negcode-empty.test.mjs` 55 例：51 个号 + 4 条成功路径 + 全局「负码帧不带体」不变量；原探针保留 162/162；断样本在临时 worktree 验证新测试能抓到）；
> ②`check-recharge-unit` §9 逐流程行为化（39 条，注册 shop → 路由取 handler → 假 deps 驱动；`rcWalletCommit`/`rcPushRechargeOk` 零行为下沉到 `modules/shared/recharge/wallet.ts`，函数体 42 行逐字 IDENTICAL；探针 109 → 132）；
> ③`check-kick36-unit` 迁入 `test/unit/kick36.test.mjs`（7 例）；④3 个名不副实的验收项改名 `slot_sync_offline` / `chathist_probe` / `spring_donate_probe`，plan 真源同步，仍 189；
> ⑤31 个含源码文本断言脚本的搬家脆性排序（高 12 / 中 13 / 低 6；7 个会「假绿」）+ 下一片 7 项改造顺序（只写不改），见 §21.14；⑥X 类 16 个证据登记（零引用、依赖存在性、最后改动），不删，见 §21.15；⑦跨服 42/43 与 `check-cross42-guard` 冻结不动，见 §21.16。
> 门禁：gate:static + `npm test` **413/413**（干净树 319 + 2 skip）+ 并行验收 **189/189**（314s）+ 回放 **4/4**（111s，WARN 与 `/workspace/.tmp/b6a/replay` 逐行一致）。
> r340 Batch 7C（P4 第三片）：§21.14.3 的 7 个「会假绿」探针按序做成 6 组（跨服 `check-cross42-guard` 冻结跳过）：
> ①`check-modules-wiring` 加 4 条自检（表清空/表搬走/新目录缺 `index.ts`/注释掉的绑定 全部必红；模块内任意 `.ts` 声明表即参与对账），67→96 行；
> ②`check-negcode-empty` 收窄为「号集合 + 负向」（162→56，每条负向带「该号仍在注册表」前置），8 个保留点改行为断言；
> ③`check-wallet-attrs` 计数快照改结构不变量（入口唯一实现 / 调用点可解析 / 镜像键不孤立）、按函数名取体且缺失即红、口径换全树（30→44，验收带 PORT 跑 53）；
> ④sweep/quickbar/tuoguanpersist 统一「锚点必中」（新 `tools/lib/probe-anchor.mjs`）+ 314/188 行为化（+16 例）；
> ⑤actpush/gift2133 去硬路径与形参名依赖、import 白名单加「0 条即红」、2133 按号定位（+9 例，另修 4 条预存假红）；
> ⑥combatlog/chathist/gift3/spring-donate 硬路径改 rel 后缀定位 + 定长窗口改括号配平取体 + 跨文件顺序改同文件相对顺序（+6 例）。
> 证据（每组「旧探针在坏样本上仍绿 → 新探针/新测试红 → 复原全绿」）：`/workspace/.tmp/b7c/<组>/`；口径结论见 plan §21.18。
> 门禁：gate:static + `npm test` **473/473**（413→473，+60 例；干净树 342 + 5 skip）+ 并行验收 **189/189**（315s）+ 回放 **4/4**（112s，WARN 与 `/workspace/.tmp/b6a/replay` 逐行一致）。`server/src` 零改动。

> r348 Batch 11B（Muse 代派，用户 2026-12-05 08:12 批准删除/摘除）：①AGENTS 新增「凭证红线」硬规则（`3b53d0c`）；
> ②§21.15 X 类 16 个退役 14 个（`0558abc`，保留 check-batch189b——bag_equip 注释引用、roadmap——README 活引用，14 处死路径待修）；
> ③teamfbactivity.ts 判「孤儿占位、非 1.0.486 待接线核心」删除（`858c9be`，连同专属探针 check-teamfbactivity；
> 2141/2143/2145/2147 真实实现在 activity/recharge_gift/zhanqian 已接线）；④4 段官服回放实证零 OLD 依赖（删表改名后照跑 4/4，
> `/workspace/.tmp/b11b/replay-nold.log`），判定可摘除：tag `pre-drop-old` 保底 → 加载层单表（`b8abd17`，core/proto.ts 恒 proto/hot，
> isHot() 恒真兼容名）→ 13 模块删 394 处裸 isHot() + 66 处 P.isHot（`69f17d2`，B 类 603/624 键名回退一并清）→ git rm OLD 三文件 +
> 49 个探针路径机械切换（`7478b02`）→ 双表对照探针 5 个收敛单表 + playerview.equipListOf 机器人 items 兜底（`6af9fea`）。
> 门禁：gate:static 全绿（ISHOT_RATCHET 394→0）+ npm test 1554/1554 + 并行验收 **189/189**（303s，acc2）+ 回放 **4/4**（112s，
> WARN md5 与 b6a 逐行一致）。isHot 总数 460 → 0；服务器根 .ts 2 → 1；X 类 16 → 2。

## 4. 冻结边界（已知不做 / 做不了，别顺手试）

| 项 | 结论 | 依据 |
|---|---|---|
| 魔盒转化/腐化（1291/1292/1303/1304） | 条件在仓库外，等官方随机属性数值或含实例的抓包 | GitHub #2、`docs/magicbox-implementation-proposal.md` |
| 年兽结算 751 | 无玩法本体（刷怪/伤害/结算触发点） | GitHub #7 |
| 跨服 42 / 43 | 需第二进程/跨服网关；只保留 `check-cross42-guard.mjs` 守卫 | GitHub #9（已收敛为只跟踪 42） |
| 技能运行时改造 114-122 | 无改造道具/效果表/玩家改造记录 | GitHub #5 |
| i18n 弹窗 1795 / 客服码 779 | 用户明确不做 / 无触发源 | GitHub #8、#10 |
| 团本许愿 724/725 | 配置表 0 数据行 | GitHub #9 邻居项（`docs/p2-fuben.md`） |
| 客户端天赋详情弹窗占位字 | 天赋树已正常显示且 `190/191/192` 生效（`VocationTalentData` 10 职业均含 `lv==1` 根行；20V 已将天赋属性/技能强化接入 `combatStats`/战斗伤害/CD）；仅详情弹窗「天赋名称/条件/描述」属客户端预制体占位 ⇒ **不动客户端，服务端已闭环** | `docs/r322-plan.md §10.2`、20T/20V |
| 集合石 303「查看」 | 无法构造可点「查看」的房间（列表只显示满足条件的房间）⇒ **未复测**，不等于已修 | `docs/r322-plan.md:197` |
| `1833` 重复 handler | ✅ 已处理（`ed07da3`）：死代码删除、生效项搬入 `modules/fuben_room.ts`，router 只注册一份 | `docs/refactor-modules-plan.md` §13.2 |
| `index.ts` 收官边界 | 公共辅助函数、tick 循环、HTTP/WS 启动骨架**不再拆**（用户裁定收官范围） | r329 Batch 4B |

## 5. 模块开关（运维入口）

- `DISABLED_MODULES=gm,shop`（逗号分隔模块名）跳过对应模块注册，用于线上二分定位；
  **默认留空 ⇒ 14 模块全注册，行为与迁移前 100% 一致**（启动日志 `modules registered: 14 modules, 1065 handlers`）。
- 分发收口：`index.ts` 只调 `resolveHandler(msgId)`（`core/router.ts`），旧表回退逻辑已随收官删除。

## 6. 复跑命令（复制即用）

```bash
D=/workspace/.tmp/acc-$(date +%H%M); mkdir -p $D
cp server/data/world.json $D/world-hot.json; cp server/data/world.json $D/world-old.json
(PORT=9100 PROTO_DIR=hot PROTO_DROP_AUDIT=1 WORLD_FILE=$D/world-hot.json TRAFFIC_LOG=$D/hot.jsonl \
  nohup node --experimental-strip-types server/src/index.ts > $D/hot.log 2>&1 &)
(PORT=19100 WORLD_FILE=$D/world-old.json TRAFFIC_LOG=$D/old.jsonl \
  nohup node --experimental-strip-types server/src/index.ts > $D/old.log 2>&1 &)
RELAY_URL=ws://127.0.0.1:9100 HOT_PORT=9100 OLD_PORT=19100 LOG_DIR=$D bash tools/acceptance.sh
REPLAY_LOG_DIR=/workspace/.tmp/replay bash tools/run-official-replay-all.sh
```

> 注意：验收期间**不要**并发跑任何手工探针（会搅乱共享 HOT 服状态，制造假红）。
## 11C Batch（r349）小记

- 9 个修复 commit：`3101cae`(310/312 ack) `8c51865`(拍卖 161/162/169) `e0aa5d6`(公会 251/238/249 rank) `9baef05`(273 周界) `ffc4a8d`(队长转移登记) `db9939a`+`8cff0a5`(f1001 结算路径) `c07756b`(951/1831 字段) `7e47cc9`(1073 失败应答) `c787e2e`(竞技场防守次数) `c467348`(探针/plan 同步)。
- 冻结清单：`test/fixtures/proto-drop-baseline.json` noResp 310/312 + fieldDrops 951/1831 **四条全删，清单清零**。
- mp5 体检：**128 项 117 ok / 9 partial / 2 broken**（11A 106/9/13）。剩余 2 broken = 玩家间交易/寄信（下一批）。
- 竞技场 8 项 partial 逐项登记（客户端限制/中改）见 `docs/mp5-playability.md` §2.8。
- 取证教训（plan §22.17.1）：官服帧头 `@8` 是 uuid 回显位不是 msgId，抓包统计别把心跳 uuid 当协议号。
## 12A Batch（r350）小记

- **任务 0 结论（plan §22.18）**：1.0.486 客户端**没有**玩家交易 UI/C2S（`PlayerMenu.Trade` 只是枚举，`doMenu` 空实现、无任何 `btn_tab` 引用；两版 msgmap trade=0、gamepb 无 Trade/Deal 类型；四样本 0 帧）；邮件是**只读收件箱**（151/152/153/154/155 + 156 推送，无收件人/标题/附件输入；`GetMail/InfoMail` 是无映射死类型）。按任务书「客户端没有 UI/协议入口 ⇒ 登记，不发明协议号」，交易与玩家寄信**冻结登记**，未新增 msgId、未改 proto。
- **S1 `4a87b88`**：邮件读侧按客户端契约修正 4 处——153 `strValue="-1"` 删除已读、153 拒绝删未领附件、152/154 道具包满回 S2C_20（不写越界格/不置 claimed）、`mailboxAppend` 按 type 100 上限（客户端 `count/100`）。新增 `test/behavior/mail-readers.test.mjs` 8 例（HEAD 红 5/8）。
- 门禁：`gate:static` 全绿；`npm test` **1582/1582**；并行验收 **189/189**（303s，`/workspace/.tmp/b12a/acc4`）；回放 **4/4**（112s，`/workspace/.tmp/b12a/replay`，WARN 与 b6a 逐行一致）；启动烟测 `listening`。
- mp5：**130 项 119 ok / 9 partial / 0 broken / 2 frozen**（s7 新增 2 项 ok；交易/寄信改标「客户端不支持·冻结」，单列不计 broken）。
- 已知坑：`coop_combat` 的掉落是概率掷点（Mb1003001 合计约 31%/杀），单杀断言天然 ~69% 翻车；本批三次验收中遇到 1 次，复跑绿，**下一批应把该探针改成多杀重试**（未在本批改探针）。

## 13A Batch（r351）小记

- **协议基线升官方 1.0.486**（`4f824e2`）：proto/hot 的 gamepb/schema/msgmap/msgmap-diff 全量换 1.0.486 产物（req 727→748、resp 1064→1099、message 562→567，**0 删除 0 改号**；delta 的 5 条新 message + 3 个追加字段逐项实测一致，r274 产物与源包 md5 `6c83ee61…` 均对得上）。
- **新增号 handler 30 个**：战团扩展 1567/1568/1569/1570/2191/2192/2193（`13875df`）、万圣夜 2151–2159/2161/2162/2163/2181 + 入侵 2164/2166/2167/2168/2169/2170、暗阴 NPC 2178/2179/1217/1218。21 个新增 C2S 全部落地，另补 8 个 486 客户端实际会发的无体/表外号。WYW* 与 ZhanTuanChallenge 等配置表本地缺失 ⇒ 只做协议+状态机，数值标「本地设计值·非官方还原」。
- **12A 大面积红根因已修**（plan §22.19.3 / AGENTS §1.6）：`acceptance-parallel.sh` 曾把单条探针 FAIL 当分片致命信号 TERM 该片，未执行项被 summarize 记 `FAIL (0s)`；12A acc3 真实只红 1 项却连坐 73 项。现快停只认分片自身致命，单探针红与串行同口径。
- **coop_combat flake 已修**：单杀改最多 8 杀重试（任一双端收到带 itemList 的 S2C_18 即过），断言未放宽；acc3 真因是闪避（`hurt=0 attackResult=3`）不是掉落空。
- 门禁：`gate:static` 全绿（strip 229/229、wiring 14、refactor 1095、proto-compat、proto-adapter、unresolved 0）；`check-coverage-hot` `VERDICT=COVERAGE_GATE_GREEN`（handlers 1095 / sends 1228）；`npm test` 1643/1643；并行验收 189/189（`/workspace/.tmp/b13a/acc2`）；回放 4/4（`/workspace/.tmp/b13a/replay`）；mp5 130 = 119/9/0/2（`/workspace/.tmp/b13a/mp5`）。


## 13B Batch（r352）小记

- **16 张官方表落地**（WYW 12 + ZhanTuan 4，本地 `server/data/config/`，目录不入 git）：新增 `core/configtable.ts` 统一读表；万圣夜 2151–2181、战团 1567/1568/1569/1570/2191/2192/2193 全部改读官方 id/阈值/maxLv；2181 回 `it=1`（官方 verNum=1 一套）。表里没有的 `WYWEVE_TODAY_MAX=100`、活动结束 now+7d、战团进度 lv×2 / 点数扣减仍为本地设计。
- **161 张差异表分类**：UPGRADE 118 / STRUCT 33 / DELROW 10。首轮换 117 张，验收红后按表回退 **49 张**（HalfYear 6、MT 20、FuWen 6、EquipsData、MapConfig、activityOpenTimeData、AprilFools 7、GameData/CangPin 3、limitSpecialGifData、TuanBenBossCengData、EquipRandomData），最终保留官方 **68 张**；**93 张待 Muse 裁定**（含 FubenBossConfig 556→695、5 张服务端更大兑换表、33 改结构、10 删行、49 回退）。
- **backups/ 取消跟踪**：`git rm -r --cached backups/` 2024 个文件 + `.gitignore` 加 `backups/`；不 rewrite、不 force-push、本地文件零删除。`official-full-20261123/files/update_res` 补 missing30 后 **2084 项 md5+size 全对**；12 个发版工具改指该目录并升 486 常量，486 的 AIManager 守卫变量由 `p` 改 `d`。
- 工具回归：`check-delivery` **42/42 DELIVERY_OK**；`deliver prepare` `BUILD_OK`，产物 manifest 2084 项仅 index.js 一项变化。
- 门禁：gate:static 全绿；npm test **1645/1645**；并行验收 **189/189**（acc5，303s）；回放 **4/4**（WARN 与 b13a 逐行一致）；mp5 **119/9/0/2**（b13b/mp5）。

## 13C Batch（r353）小记

- **93 张暂留表逐张结论**（plan §22.21）：4 片硬链接隔离仓逐表换入 + 全套相关探针诊断（CLEAN 67 / DIRTY 26），
  再按 A/B/C 分类处置：87 张换入官方 1.0.486，6 张 C 类只诊断不换、保持 1.0.482（FubenBossConfig + 5 张较大兑换表，等 Muse 裁定）。
  server/data/config 不入 git，换表为本地数据状态，源码/探针/文档改动共 8 个 commit。
- **B 类（服务端读法）**：waiguan.ts 六张外观表从列下标改按列名读——官方 1.0.486 在 name 后插 group 列，
  旧读法把 group 当 itemid、type 读成 avatarIcon，wgUpgradeCost 返回 null 导致 check-waiguan TypeError；
  ChengHaoData/PiFuData/TouXiangData 三张表换 486 后 waiguan-unit 36/36，回退旧表同样 36/36（零行为变更）。
- **A 类（探针写死 1.0.482 事实）**：20+ 探针改为「从当前表读/算 + 钉 486 官方值」，覆盖半周年/MT/愚人节/符文/装备/
  GM/传送门/公会捐献/时限礼包/神秘宝藏/魔盒/活动红点/日常任务的 id、行数、窗口、隐藏日常分布；判据不删不放松，
  每处都在 1.0.482 与 1.0.486 两套表下分别复跑。两处 e2e 夹具也补齐（半周年庆典币 I0120071 种入、日常第二条样本随表挑）。
- 任务书称 49 张回退表，13B 实际记录 reverted1(32)+reverted2(15)=47 张，差 2 张；本批按 93 张暂留全集处置，不依赖该数字。
- 门禁：gate:static 全绿；npm test **1645/1645**；并行验收 **189/189**（`/workspace/.tmp/b13c/acc-v3`）；
  官服回放 **4/4**（WARN 与 b13b 逐行一致）；mp5 **119 ok / 9 partial / 0 broken / 2 frozen**（与 13B 基线一致）。

## 14A Batch（r356）小记：真机试玩准备（docs-only + 本地预检）

- **交付**：`docs/playtest-5p.md`（面向非技术用户的 5 人试玩指南：部署/更新 hardtime-v01 → 单机创角新手五步 → 拉 4 人进来；含 11 条主循环试玩记录表与「已知不支持」清单）。
- **hardtime-v01 现状（只读核实，未动）**：容器 `hardtime-v01` Up 2 天 (healthy)，`hardtime-server:v0.1`；
  部署源码 = `00747f5`（2026-12-03 r323 S4，`server/src/index.ts` sha256 逐字节匹配），落后 HEAD **230 个提交**；
  线上 `proto/hot` 仍是 1.0.482 的 727/1064（HEAD 748/1099），`server/data/config` 585 张（本地 601 张，缺 WYW 12 + ZhanTuan 4）。
- **本地预检（隔离端口 9356/9357 + world 副本，产物 `/workspace/.tmp/b14a/`）**：
  `config.ver=94730` / `config.94730.json` / `config/config`（601 表，md5==官方文件名）/ `config/config1`（本地快照缺 → 回源补齐后 md5==官方）/
  `remote_res` 200 与非资源 426 / WS 登录→进角→S2C_4→S2C_49→背包→移动扇出→名册 14/14 / 新号创角 7/7 /
  **5 个不同账号同时在线、5 视角互见、移动扇出 4/4、全断后仍可登录 7/7**。
- **deliver 干跑（不发布、不碰设备）**：`preflight` PASS（4 WARN 为缺设备侧基线备份）、`prepare` `BUILD_OK`（5 补丁、两次构建字节一致、manifest 2084 项仅 index.js 变）、
  `client` `DRYRUN_SELFTEST_OK 6/6`、`bundle` `DELIVER_BUNDLE_OK`、`check-delivery` 42/42。
- **登记问题（未改 server/src）**：①`tools/release/README.md` 的公网版命令 `--tag public` 在 `build-apk-1b.py` 里不存在（argparse 直接报错），公网版只能靠 `--out` 改名；
  ②`server/data/config` 不入 git（`.gitignore` 第 9 行），`deploy-fn36.sh` 的 tar 同步只搬运工作区现有文件 —— 线上 585 张正是 12-03 那次同步的结果，**更新前必须确认本机 `server/data/config` 是 601 张**，否则部署后仍缺 WYW 12 + ZhanTuan 4；③公网入口（9100 端口映射）仓库无方案，宿主 frp 只映射 8815/8816。

## 15A Batch（r357）小记：真机对比官服，修新号前 10 分钟体验

**触发**：用户真机试玩反馈 5 条差异（登录无新手剧情 / 引导不教第一个技能 / 圣骑士 1 级属性不符 / 切角色「获取数据失败」/ 地图怪比官服稀疏）。

| # | 差异 | 根因归类 | 修法（证据） |
|---|---|---|---|
| 1 | 登录没有官服的新手剧情 | **打包补丁 + 服务端环境变量** | ①`build-private-hotfix.py` Patch E 注入 `if(!globalThis.__HT_GUIDE)return;` ⇒ `GuideManager.doAction` 唯一的 `showGuideView` 出口恒早退（出货包实测 `__HT_GUIDE` 出现 1 次、赋值 0 次）；改为 `if(globalThis.__HT_GUIDE===!1)return;`（默认放行）。②`docker-compose.yml` 的 `NEW_ROLE_SKIP_PLOT` 由 `"1"` 改 `"0"` ⇒ 新号 `plotDone=0` ⇒ `S2C_3.lookPlot=1` ⇒ `LoadingUI.ts` 走 `PlotMainUI`。 |
| 2 | 官服出生后由引导教会第一个技能，p1 不是 | **打包补丁 + 服务端快捷栏预置** | 同上 Patch E（引导 UI 整条被掐断）。第二个独立原因：`client-hot/PlayerControl.ts` 的 setskill 引导入口条件是 `0==playerData.skillQuickMap.size`，而 `loginbatch.ts` 首登就预置快捷栏 ⇒ 入口永不成立。修法：只保留老号迁移，**新号不再预填**（技能本身仍由 `ensureVocationSkills` 补齐）。 |
| 3 | 角色属性与官服有出入（圣骑士 1 级） | **服务端**（基础曲线自拟 + 一个真 bug） | ①`progress.statsOf()` 原为自拟 `100+(lv-1)*20 / 50+(lv-1)*10 / 10+(lv-1)*3 / 2+(lv-1)`，按官服 lv16/17 两点重标定：`maxHp=496+62l`、`maxMp=max(1000,50+10(l-1))`、`attack=5`、`attackMax=10`、`defense=81+5l`（1488/1000/5/10/161 逐位等于官服 lv16）。②**真 bug**：`Ctx` 无 `maxMp` 字段，`combatstat.ts` 的 `String(maxMp)` 把 `net_maxMp(23)` 下发成字面量 `"undefined"`（客户端蓝球 NaN%）。补 `Ctx.maxMp` + 登录/升级/副本四处同步。③接上官方 `RaceSkillData` 种族被动（28/29，人类 0.02/0.005）与官服实例攻击（法杖 53/80 + 基础 5/10 = 58/90）。④`net_speed(32)` 40→**30.0**（官服四段 S2C_3 恒 30.0）。 |
| 4 | p1 切换角色提示「获取数据失败」 | **打包补丁** | `client-hot/Relogin.ts` 在 native 下**强制** `enterScene(hot-update)`（`o.hot` 全客户端仅此 1 处引用）；热更页用 `PlatformManager.getHotConfigUrl()` 拼版本接口，而 Patch F 把 `isLocalTest()` 钉成 `true` ⇒ URL 带 `pid=xgametest`（官方不存在）⇒ `success:false` ⇒ 弹 `SCRIPTFANYI000831`。修法：`build-apk-1b.py` 新增 **Patch R**，把 relogin 落回 `main`（`hot-update` 场景仍在包内，不黑屏）。 |
| 5 | 地图怪物比官服稀疏；官服野外刷怪随主线任务变化 | **配表 + 服务端优先级** | `server/src/index.ts` 原为 `const op = pts.length ? [] : (OFFICIAL_POINTS[mid] ?? [])` —— 只要自拟 `spawns.json` 有该图，官方点位整张被丢弃。野外图因此从官方 6~67 点塌成 6 点（m1006 41→6、m1009 55→6、m1011 57→6、m1019 53→6、m1025 67→0）。修法：官方点位优先，`spawns.json` 降级为兜底；并加出生点净空 `SPAWN_CLEARANCE=7`（本地设计值）。**「随主线任务变化」未实现**：四张表逐表扫过无「任务→刷怪」条件表，任务表只带导航坐标，不做无证据的发明。 |

**门禁**：`npm run gate:static` 全绿；`npm test` 全绿（新增 `test/unit/b15a.test.mjs` 13 条）；`npm run loops` **11/11**；`bash tools/acceptance.sh` **189/189**；`tools/run-official-replay-all.sh` **4/4**。

**已知缺口（诚实登记）**：①4 段官服录像 `C2S_2`（创角）全为 0 帧 ⇒「官服创角后到底推什么」无直接证据，lv1 属性是 lv16/17 两点线性外推，标 **inferred**；②官服切角色帧序列无样本（`C2S/S2C_39` 全 0）；③「刷怪随主线任务变化」无配表依据，不实现。

### 15A 补录（2026-12-05，官服 1.0.489 新号圣骑士录屏复核）

用户补充 `/workspace/.tmp/b15a-ref/official-paladin-001.mp4`（720×1280，224s，md5 b109ded9ed7a59bc2fad3b325826a14d）作为第 1/2/3/5 条的官服实际表现基准。逐帧复核后**更正两条先前推断**：

1. **开场不是过场动画**：录屏开场黑屏对话框「勇士，你来的正是时候!邪恶的魔物在这片土地横行肆虐…」逐字命中 `GuideData2.txt` 的 `welcome1`；`GuideData.txt:27` 的 `welcome` 行 `trigger=1:1#1 / checkGroup 首任务 TM1001002 / doThing=1:welcome1`。官服三段抓包里所有 S2C_3（19 帧）`lookPlot=2`，客户端 `LoadingUI.ts` 的 `1!=lookPlot` 成立 ⇒ 进 `MainUI` 而非 `PlotMainUI`。因此 `NEW_ROLE_SKIP_PLOT` 回滚为 `"1"`，**不播** PoltData 10000「远古时代」过场；真正的开场是 Patch E 放行后的 welcome 引导链（welcome1→welcome2→firsttask1..3→firstskill1..7）。
2. **第一个技能引导的前置条件是空快捷栏**：`client-hot/PlayerControl.ts:onFrame` 的 `if(0==D.playerData.skillQuickMap.size){if(1==lookPlot)return;manualTriggerGuide("setskill",!1)}`。录屏 0:20–0:28 手指点「角色」→「技能」→ 把「神圣打击」拖进「装配技能」第 1 格；之后随升级逐个多出技能。服务端首登预置 8 格会让入口永不成立，新增 `NEW_ROLE_SEED_QUICK=0`（compose 默认），仅老号 auto 迁移保留。
3. **属性截距更正**：录屏角色名牌（`当前/上限`）逐级实测 lv1 176/176、lv2 243/243、lv3 313/313、lv4 386/386、lv5 460/460、lv6 649/649，蓝球恒 1000；与官服 1.0.486 抓包 lv16=1488 / lv17=1550 联立，解出 **maxHp = 62·lv + 114**。**八级全部闭合**：基础 176/238/300/362/424/486/1106/1168 加装备 0/5/13/24/36/163/382/382 逐级等于官服名牌（lv16/17 装备同为 382 —— 同一套 8 件，是截距最硬的证据；lv5 对话「生命：+62」亦独立佐证）。旧值 496+62l 从 lv16 单点反推、默认装备零生命，lv1 虚高到 558。实测新号 S2C_3：lv1 maxHp=176 / maxMp=1000 / defense=86。**读数口径更正**：红球大数字是当前血量（72s 帧红球 `93% 234` / 名牌 `234/251`），上限只认名牌，早先把红球 235 当 lv2 上限是错的（真值 243）。
4. **刷怪密度与构成**：录屏逐帧数怪 —— 72s 同屏 **3 只青毛幼狼**（TM1001004 目标 Mb1001001/Mb1001002）、82s 同屏 **6 只年长鼠人**（TM1001005 目标 Mb1001004），且**全是当前主线目标怪**、无随机杂怪。配表侧：m1001 的 `TuiJianGuaJiData` 六行各 1 点、任务怪 Mb1001001..6 全部命中，601 张表无「任务→刷怪数量」条件表 ⇒ 数量属运行时行为。修法（服务端）：`AOI_KEEP` 3→**5**（官方 3~6 的中位，仍受 `AGGRO_MAX_HOSTILE=2` 保护不围殴）；刷怪构成由「60% 概率掺 pool 杂怪」改为**有击杀任务时只刷目标怪**。实测新代码首登下发 6 只（`SPAWN m1001 6 monsters`）。**未发明协议号/官方数值**：5 与「只刷目标怪」都由录屏行为证据支撑，密度上限仍留可调 env。

**版本差异**：录屏是 1.0.489，仓库客户端/配置是 1.0.486；本批只采用能在当前 1.0.486 表中逐字/逐行落地的部分（welcome/setskill 引导链、SkillData 圣骑士技能、任务怪点位），血压曲线以 1.0.489 新号实测为主要证据并明确标注。纯客户端表现（手指动画、对话框皮肤、底栏布局、功能预告/首充/冒险指南/稀有精英 UI、装备自动穿戴 toast）服务端无从知晓也不下发，不纳入服务端还原范围。

## 15B Batch（r357）小记：15A 最终版上线 + 撤掉错误的削怪补丁

**部署**：线上原跑 15A 中途 21:32 版本（早于 35185a1/bf0415e，`progress.ts` 仍是 `496 + l*62`）。先备份 `/vol2/hardtime-v01/backups/world-before-15B-20261206-004646.json`（md5 `8631c6ac…` 与备份时 world.json 相同），再按 `docs/playtest-5p.md` §1 部署 HEAD bf0415e。§1.4 实测：`config.ver=94730`、`config.94730.json` 两哈希、`chat_z.png=200`、`listening 0.0.0.0:9100` / `14 modules, 1095 handlers`、容器内 config 601 张、线上 `maxHp: 114 + l * 62`。

**撤掉削怪补丁**：`deploy-fn36.sh` 删除第 0 步 `patch-m1001-spawns.py` 调用（脚本保留并在文件头标「已停用」）；m1001 恢复 35185a1 逻辑 = 官方 6 个点位 + 出生点 7 格净空，不再改写 `spawns.json`。隔离服（9350）首登实测 `SPAWN m1001 6 monsters`，tId 覆盖 Mb1001001..6。

**隔离生存复测**：lv1 圣骑士站最近官方点位 (40,10) 60.1s，HP 176→145（累计 31 伤害，`NEWBIE_SHIELD=1`），`dead=false`，服务端无 `PLAYER DEAD` —— 旧「出生 2 秒被围殴致死」不再成立（6 个官方点位彼此相距 12~33 格，同屏最多 1~2 只）。

**线上验收**（脚本客户端连 192.168.1.36:9100）：新建 lv1 圣骑士 `b15bnij4g` ⇒ `maxHp=176` / `maxMp=1000` / `lookPlot=2` / 快捷栏空（S2C_4 无 skillQuick 项，setskill 引导入口成立）/ 出生 m1001 (50,29) 且首登 6 只任务怪。原有账号 v01 / v09 / p1 均能登录且角色在（v01hero lv2 / 闫天寿 lv1 / 天使宜年 lv4）。测试号账号 `b15bchecknij4g`、角色 `b15bnij4g` **保留未删**（用户睡觉，避免停服改存档）。

**APK**：21:30 的 6 个包（p1-lan + p1..p5）包内已含 Patch E（`__HT_GUIDE===!1` 1 处、旧锚点 0 处）与 Patch R（1 处）；35185a1/bf0415e 未改 `tools/release/` 与 client-hot ⇒ **无需重打**，仍在 `/workspace/.tmp/b15a/apk/`。

**门禁**：`npm run gate:static` 绿；`npm test` 1678/1678；启动烟测 `listening`；CI 由本次 push 触发。

## 15D Batch（r358）小记：15C（HEAD a6ce9bb）上线 hardtime-v01

**部署**：先备份 `/vol2/hardtime-v01/backups/world-before-15D-20261206-024715.json`（md5 `a54a1083…`，与备份时 world.json 相同），再按 `docs/playtest-5p.md` §1 跑 `tools/release/deploy-fn36.sh`（脚本已无 m1001 削怪步骤）⇒ `DEPLOY_OK http://192.168.1.36:9100`。

**§1.4 逐条核对**：`config.ver=94730`；`config.94730.json` 两哈希 `config/config=955c9618…`、`config/config1=233384f4…`；`chat_z.png=200`；日志 `14 modules, 1095 handlers` + `listening 0.0.0.0:9100`；容器内 `server/data/config` **601** 张。线上源码已含 15C：`progress.ts` 的 `maxHp: 114 + l * 62` 与 `equipHpOf`、`mzstat.vocationSkillUnlocks`、`index.ts` 的 `docmd` 刷怪。

**线上实测**（脚本客户端连 192.168.1.36:9100）：账号 v01 / v09 / p1 均 S2C_1+S2C_3 code=0 且角色在（v01hero lv2 maxHp 238 / 闫天寿 lv1 176 / 天使宜年 lv4 362，蓝球恒 1000）；测试号 `b15bchecknij4g` 原有角色 `b15bnij4g` lv1 176 正常。新建 lv1 圣骑士 **`b15darnmum`**（id `pmxarnmusjp`，race1/voc6）：`maxHp=176` / `maxMp=1000` / 出生 m1001 (50,29) / `lookPlot=2` / **快捷栏空**（S2C_4 无 skillQuick 项）/ 技能列表 `60000,60001,10000`（按 `SkillData.roleLv` 只含 lv1 学会项，未提前带 60002 神圣祝福）。测试号与角色保留未删。

**APK**：`a1dc192..a6ce9bb` 的 16 个改动文件全在 `server/src`、`test/`、`tools/loops|mp5`、`docs/`，**未触碰** `tools/release/`、`client-hot/`、`client-js/`、`proto/`、`server/data/config` ⇒ 打包输入无变化，**6 个包无需重打**；已 `md5sum -c` 校验 15B 的 6 个包全部 OK，按 a+r 归档到 `/workspace/.tmp/b15d/apk/`（含 MD5SUMS.txt 与各包 json）。

**收尾**：本机无残留 node 探针进程，fn36 上只有容器自身的 `server/src/index.ts`；`git status` 干净。日志与探针在 `/workspace/.tmp/b15d/`。

## 16B Batch（r359）小记：WS 登录票据 + 更正 8817 + 两个通用包重打

**票据（S5 `3ff00d1`）**：HTTP 注册/登录成功发 32B 随机票（hex64 / 5 分钟 / 绑 accId / 只存内存）；客户端 Patch L 写回隐藏 `txtPar` 第 2 段，官方 `onEnterGame` 填 `PlatformManager.token`，`C2S_1` 原样带上（NetClient 零改动）。服务端 C2S_1 对 `accounts[accId]` 已设密的号强制 `consumeLoginTicket`，无票/错票/过期/复用/他人票 → `-4` + `ws.close(4001)`；C2S_35 重连同验票（登录后 24h 窗口，滑动续期），未设密老号仍走首登设密。日志/traffic 对 C2S_1/35 的票据字段脱敏；`ALLOW_TICKETLESS_LOGIN=1` 仅隔离实例，线上 compose 显式 `0`。

**测试**：`login-ticket.test.mjs` 10 条（无/错/过期/复用/他人/重连窗口）；account-api 断言票据 64hex 且不进日志/存档；e2e 39/39（真 WS 矩阵 + 顶号 + 票据不进日志/抓包/存档）；loops L13 改带票并断言无票被拒。

**8817 收尾更正（S8）**：8817 是阿里云 frps（47.238.240.32）远端端口，由 fn36 宿主 frpc（`~/.config/frpc-hardtime.toml`，`127.0.0.1:9100 → remotePort 8817`）转发，frpc 在跑。真正卡住的**不是安全组**（那条早已放行），是 **hk2 的 ufw** 未放行 8817：Muse 已在 hk2 执行 `ufw allow 8817/tcp`（注释 `hardtime-v01`）。现公网链路 = 安全组 + hk2 ufw 两道均已放行；fn36 经公网实测 `config.ver=94730`，DSH 侧实测 HTTP 200/94730，**公网通用包可用**。`docs/playtest-5p.md` §3.1 与 `docs/login-account.md` §10 已按此改写；不动 hk2。

**APK**：两个通用包重打（含 Patch L 票据回写）到 `/workspace/.tmp/b16b/apk/`：lan `440efd2091c99e116781256015205a38`、public `813f3eecebd23cba0913e75923a7d247`（a+r，MD5.txt）。

**门禁**：`gate:static` 绿；`npm test` 1731/1731；`loops` 13/13；`acceptance` 189/189（wall 311s，`/workspace/.tmp/b16b/acc-parallel`）；`replay` 4/4（wall 112s，`/workspace/.tmp/b16b/replay`）；CI run `47591827355` success（2269b73）。

**部署**：备份 `world-before-16B-20261206-091243.json`（md5 `7ca4090e…`，与部署前 world.json 相同）→ `deploy-fn36.sh` `DEPLOY_OK`；线上 `ALLOW_TICKETLESS_LOGIN=0`、`14 modules, 1095 handlers`、`config.ver=94730`。脚本客户端实测 `LIVE_CHECK {"http_ok":true,"ticket_len":64,"no_ticket_code":-4,"no_ticket_closed":true,"with_ticket_code":0,"with_ticket_players":0,"ok":true}`。随后停服清理测试号 `b16bcheck`（备份 `world-before-16B-clean-20261206-091354.json`）：players 5→5、accounts []，重启后该号 `NO_ACCOUNT`，日志中票据字段为 `<redacted>`。

## 16C Batch（r360）小记：登录界面按真机画面修（16A 的坐标没在真机验过）

**用户实测问题（MuMu 装 public 包）**：上半屏一堆开发服按钮，底部只有一个「账号：[UIFANYI000005]」输入框 + 一个「注册」按钮——**没有密码框、没有登录按钮**，账号框占位文字是没翻译的 i18n 键。

**根因（真机 logcat + 引擎源码，见 `docs/login-account.md` §1.2.1）**：
1. **Widget 下一帧把坐标弹回设计位**——`cc.js` `Widget.onEnable(){..._widgetManager.add(this)...}`，管理器在下一帧按 `_left/_bottom` 重排，覆盖 `onLoad` 里的 `setPosition`。真机实测 `layout#0 acc=(0,-448.7) btn=(-56,-562.7)` → 下一帧 `acc=(12.8,-447.6) btn=(0,-505.5)`：克隆的密码框与账号框完全重合、btnRegister 与 btnLogin 完全重合（后挂的在上 ⇒ 只看到「注册」）。修法：克隆/移动前 `removeComponent(cc.Widget)`（连 `cc.Layout`）+ 下一帧幂等 `__htLayout(1)` 兜底。
2. **占位文字取错节点**——`getChildByName("PLACEHOLDER_LABEL")` 恒为 null（该名字只有「场景没给 EditBox 指定占位 Label」时引擎才建），于是既没摘 i18n 组件也没写文案，`LabelCustomComp.__preload` 用 `_textKey` 覆盖成键名 `UIFANYI000005`。修法：走 `editBox.placeholderLabel`，先摘 `LabelCustomComp`（按 `textKey` 属性认）再写文案。
3. **引擎 API 假设错**——这个内核 `globalThis.cc` 上**没有** `EditBox`/`UITransform`（真机 logcat 实测），只有 `Widget/Label/Button/Component/instantiate`；改用 `this.txtAccount.constructor` 与 `node._uiProps.uiTransformComp`。

**最终界面（真机截图核对）**：账号框（占位「账号 3-16 位字母数字」）→ 密码框（占位「密码 6-32 位」，输入显示 ●）→ 「登录」「注册」并排 → 红字错误提示；**开发服列表整块隐藏**（服务器固定为包里地址）。

**真机验证**（192.168.1.223:5555，720×1280，LAN 包）：注册 `b16c01` → `ticket ready len=64` → `register ok` → `登录成功` → **创建角色页**；重开 App 走「登录」→ `login ok` → `登录成功` → 选角页；错密码 → 红字「密码错误」。截图 `/workspace/.tmp/b16c/shots/`（F1–F6），logcat `/workspace/.tmp/b16c/log/`。

**探针**：`test/unit/login-ui.test.mjs` 11 条（新增「摘 Widget 后再布局」源码守卫 + 「假 cc 上真跑 __htBuildLogin」行为断言：四节点坐标 / 占位文案 / 掩码 / svrList 隐藏 / 幂等重排）。

**APK**：两个通用包重打到 `/workspace/.tmp/b16c/apk/`：lan `02e2759aa9a351e4b32d5d66734c70fa`、public `189b27ef09467a9ce89f5e7a16194b85`（a+rX + MD5.txt）。服务端无改动，未重新部署。

**线上副作用**：真机注册写进线上 world.json 一个空号 `b16c01`（无角色）；为避免停服打断用户实测**未清理**，需要时按 16B 的 `live-clean.sh` 口径删。

## 20K Batch（r385）小记：登录页记住账号密码（默认勾上、重开自动回填）

**需求（用户 2026-12-08 09:30）**：登录界面要自动保存账号密码，以后点「登录」就行。

**先答「要不要重装」（分层结论）**：16A/16C 的登录界面补丁打在 **APK 内**的 `assets/update_res/assets/script/index.js`（`tools/release/build-apk-1b.py:89` 取 bundle、`:107-123` 注入 Patch L、`:177` 把 update_res 整树塞进 APK）。1B 自包含包把热更入口写死：`build-apk-1b.py:33-37` 用 `var hotUpdateSearchPaths = null;` 顶掉 `localStorage[HotUpdateSearchPaths]`，`jsb.fileUtils.setSearchPaths(["@assets/update_res/", …])` 无条件生效；全库唯一写热更路径的 `client-hot/HotUpdate.ts:1` `finishUpdate()` 只在热更页跑，而 Patch H（`build-apk-1b.py:41,100`）让 `isLocalTest()` 直接进 `main`；`/remote_data`、`/remote_res` 只代理资源（`server/src/core/resproxy.ts:46-47`），没有任何「取 JS 再执行」的通道 ⇒ **只能重打 APK**。详见 `docs/login-account.md` §11。

**实现**（`tools/realdevice/patch-login-ui.py`）：存储走 `cc.sys.localStorage`——官服 `LoginTest.onLoad` 就是 `h.localStorage.getItem("lastAccount")`（`h=t.sys`，bundle 的 `setters` 表可证），本批沿用同一存储而非另造一套。键：`ht20kPw.<accId>` / `ht20kLast` / `ht20kRem`（缺省=勾上）。写盘只在 HTTP `login|register` 返回 `ok:true` 之后（`__htSavePw`），失败不写；回填放在 `onLoad` 的下一帧（`scheduleOnce` → `__htRestorePw`），因为官服 `onLoad` 末尾才把 `lastAccount` 写进 `txtAccount`，早于它会被覆盖。勾选控件 = 克隆 `btnLogin`（清 `clickEvents`）成 300×44 的「[x] 记住密码」，点一下切 `[ ]` 并变灰；方框用 ASCII 是刻意避开字体缺字形。错误行从 `ay-162` 挪到 `ay+60`（720×1280 上原位置会被挤出屏幕）。**服务端零改动**（`modules/auth`、`core/accounts.ts`、`accountapi.ts` 一行没动，票据仍 32B 随机 / 5 分钟 / 一次性 / 绑 accId）。

**探针**：`test/unit/login-ui.test.mjs` 16 条（16C 的 11 条 + 20K 新增 5 条：写盘 / 重开回填 / ht20kLast 兜底 / 取消勾选清盘 / 无 localStorage 退化；并改 1 条 16C 守卫的锚点，因为下一帧回调里多了 `__htRestorePw`）。**坏样本必红**做了两次反证：抽掉 `__htSavePw` ⇒ 4 红、抽掉下一帧 `__htRestorePw` ⇒ 3 红，复原后 md5 与改前一致（`/workspace/.tmp/20k/negative/`）。

**真机（192.168.1.223:5555，720×1280）**：LAN 包冷启动 → 输密码注册 `wz210929` ⇒ `pw saved acc=wz210929 len=9`；**冷启动 ⇒ `pw restored acc=wz210929 len=9`，画面上密码框自动回填成 9 个 ●**；**只点一次「登录」（不打字）⇒ `ticket ready len=64` → `login ok acc=wz210929`**；取消勾选 ⇒ `remember=off` 且下次冷启动 `pw none`。截图 `/workspace/.tmp/20k/device/{20,21,22,24,25,26,27,28}-*.png`，logcat `/workspace/.tmp/20k/device/log3-*.txt`。隔离服原始帧里 C2S_1 的 field2 是 64 字符票据、落 traffic 即被打成 64 个 `*`（`/workspace/.tmp/20k/dev/rev-traffic.jsonl`）。

**APK**：两个通用包重打到 `/workspace/.tmp/20k/apk/`：lan `b9cdd79687ec0089f94cdefada2286a3`、public `670a98615c45c37fd930960db80efcff`（a+rX + MD5.txt）。与 16C 包逐条目比对**只有 5 个条目变**（`index.js` +2561B、`project.manifest`、三个签名条目），`main.js` 与其余 3580 条逐字节相同。未替换 NAS 下载目录、未对外发。

**门禁**：`gate:static` 绿；`npm test` **1978/1978**；`loops` **14/14**；`replay` **4/4** `OFFICIAL_REPLAY_ALL_GREEN`（s1 76s / 1948 76s / relogin 86s / 1902 111s，日志 `/workspace/.tmp/20k/replay3`）；`acceptance` 三轮均被**同容器并发批次**打断，未取得一轮全绿（#1 182/189：我的 9100 服在 09:54:29 被别的批次杀掉 ⇒ 7 项 `ECONNREFUSED`；#2 探针固定端口 `EADDRINUSE :9331` + arena 读帧假红；#3 `official_replay` 的伤害中位数抖动，同一棵树 #1 里同一探针 OK、单独复跑 `OFFICIAL_PARITY_WARN fail=0`）——**逐项证据见 `/workspace/.tmp/20k/report.md` §4.1，建议空载时段由 Muse 复跑一次收口**；本批 `git diff 34915e4..HEAD -- server/ proto/` 为空。CI run `47970236631`：**job `static gates` 红**，红在 step `Static gates`（`Unit tests` 未跑）。**根因是既有**：`a21fe4c r385 20O` 让 `gate:static` 调用 `tools/check-quest-progress-display.mjs`，但该文件（及 `tools/lib/client-tasktext.mjs`、`tasks.ts` 的 `advanceTaskCount` 导出）都没进 master ⇒ 干净 checkout 上 `MODULE_NOT_FOUND`；上一提交 `41b397d` 的 CI `47969635637` 同一步红。本批 rebase 前基线 `gate:static` **RC=0**（`/workspace/.tmp/20k/gates/gate-static.log`），改动面不含任何 `gate:static` 脚本；复现与界定见 `/workspace/.tmp/20k/report.md` §4.2。建议由 20O 补提交后 CI 即回绿。

**未做 / 边界**：明文密码落设备本地（应用私有 `cc.sys.localStorage`）是本需求本身；没做设备侧混淆。未做「确认密码」第二框（16A 遗留）。没有改热更通道——真要免重装得另批做「可写目录 update_res + manifest 校验 + 回滚」。

## 18B Batch（r362）小记：新号首登不弹付费礼包 + setskill 引导恢复

**用户实测问题**：新号进图 ~1s 弹全屏付费礼包，压住 welcome 与引导手指；「技能装配」引导从不出现。

**根因（`client-hot/` 行号 + 隔离服协议取证，见 `/workspace/.tmp/b17b/report.md` §A/§B）**：
1. **礼包全表下发**——`timegift.ts` 的 `tgNormalPayload`/`tgSpecialPayload` 把 `limitNormalGifData`/
   `limitSpecialGifData` 整表发出，从不读 `triggerCondition`/`triggerConditionPars`。`timeGift1004`
   条件是 `F_PlayerLv;F_Timestamp` = `5;1767196800,1767283199`（lv≥5 + 时间窗），lv1 新号照样收到。
2. **196 兜底把空栏填满**——`server/src/index.ts` pushSkills 在存档 `skillQuick` 为空时兜底
   `[{index:0,skillId:'10004'}]` 发 S2C_196；客户端 `SkillManager.skillOrderUseResp` →
   `QuickBarManager.initSkillQuickData` 先 `clear()` 再灌 ⇒ 首登 0.8s 后 `skillQuickMap.size=1`。
   而 setskill 引导的唯一入口是 `client-hot/PlayerControl.ts` onFrame 的 `0==skillQuickMap.size` ⇒ 永假。

**改动（11 文件，commit `56118ef`）**：
- `timegift.ts`：`condPars` 解析 + `tgCondMet` 求值（`F_PlayerLv`/`F_V1PlayerLv`/`F_Timestamp`/
  `F_ChenShanLevelPlayerLv`/`F_ActivateCard`；**未知条件族一律 false**）+ `tgNewRole` 硬门槛（lv<5 零付费礼包）
  + `tgNormalVisible`/`tgSpecialVisible`/`tgVotInfo` 新号返 2。
- `index.ts`：`pushTimeGift` 空列表整帧不发 601/602；`pushSkills` 空栏不发 196（`SKILLQUICK PUSH 196 skip-empty`）。
- `returnactivity.ts` + `modules/activity/index.ts`：新号 1331 `intValue=0`（隐藏回归活动入口）。
- `loginbatch.ts`：`NEW_ROLE_SEED_QUICK ?? '0'`（fail-safe；线上 compose 本来就是 0，见 b17a §1）。

**门禁（干净 worktree 从 HEAD 重放，排除 18F 干扰）**：`gate:static` 绿 / `npm test` 409 pass 0 fail /
loops 13/13 / **189/189 `ACCEPTANCE_ALL_GREEN`**（日志 `/workspace/.tmp/b18b/acc3`）/
**replay 4/4 `OFFICIAL_REPLAY_ALL_GREEN`**（`/workspace/.tmp/b18b/replay-wt4`）/ CI `56118ef7` success。

**真机取证**（SDY_AN00 / 192.168.1.223:5555，隔离服 19118 + `adb reverse tcp:19101 tcp:19118`）：
协议：S2C_4 `skillQuick=[]` + 两个礼包字段空；全程 0 条 196 / 0 条 601·602；S2C_1331 `intValue=0`；
引导走完后 C2S_188 `skillQuick=[{0,10008},{1,10001},{2,10004}]`（技能真的装配上）。
画面：`/workspace/.tmp/b18b/shots/evidence/` 五张（进图无礼包 → 引导出现 → 技能面板空栏 → 三格已装配）。

**探针**：新增 `test/unit/b18b.test.mjs` 9 条（含坏样本翻绿/翻红反证；`client-hot/` 在 CI 缺失时该条 skip）；
`b15a`/`quickbar`/`check-quickbar`/`check-timegift` 按新契约改写（先改探针再改代码）；L1 主循环 +3 条。

**风险**：`tgCondMet` 未知条件族返回 false（宁可不发）—— 后续新增条件族需同步补分支，否则礼包静默不下发。

## 18U Batch（r369）小记：任务目标怪刷在任务寻路点（docmd）

**现象**（用户 08:32 真机，v01 单人试玩）：主线 TM1001007「盗贼兄弟会」目标 `Mb1001006,3`，
`TaskData.txt:54` 的寻路 docmd = `killmonster,m1001,70,13`，玩家走到 (70,13) **一只盗贼都没有**。

**根因**：`index.ts ensureQuestTargets`（15C）判据是「**全图任意位置**已有同 tid 就不补」。`Mb1001006` 在官方
挂机点 (82,33) 有 5 只（`official-points.json` ← TuiJianGuaJiData:100106，距 docmd 23.32 格、屏外）⇒ (70,13)
永远不补。15C 当年对 `Mb1001007` 生效只因它**全图无点位**。

**改法**：判据收紧为「docmd 点 6 格内（`QUEST_VISIBLE_HALF`）没有该 tid（含已死等重生）」⇒ 在 docmd 补**一簇**
`OFFICIAL_PACK` 只（18A `expandOfficialPack` 展开 + `CellClaims` 占格顺延 + 重生回 `homeX/homeY`），挂机点那簇保留；
判据按**任务**（多目标任务只要屏内见到其中一种就放行），保证群狼点 (18,11)/鼠人点 (29,11) 原样不动。
进图批（`spawnForMap` 官方点位分支）按 TaskData 全表补，`playerTick` 的 `ensureQuestTargets` 做兜底，两者不重复。
**m1003/m1005 官方实例表图零改动**（`op` 已被 `officialInstances` 清空 ⇒ 走不到补簇分支），回放 4/4 不受影响。

**对账**（`TaskData` 533 条含 docmd 的击杀任务行 × 官方点位）：442 屏内可见 / 22 多目标部分可见 / 13 点位太远 /
52 全图无点位。按 tid 逐条看有 78 条「有问题」；补簇按**任务**判（多目标见到一种即放行）⇒ 实际补簇 **57 条 /
15 张点位图 / 55 个唯一 docmd 点**。m1003/m1005 各 5/4 条留待下批（实例表图，不动）。

**测试**：`test/unit/b18u-quest-cluster.test.mjs` 8 条（含 `QUEST_VISIBLE_HALF=1e9` ≡ 15C 旧判据的坏样本，必须红；m1003/m1005 那条按 `HAS_DATA` 口径在干净树 skip，与 b18a/b18d/b18k/b18l 一致）；
`tools/check-b18u-questspawn.mjs` + `tools/run-b18u-questspawn-e2e.sh` 隔离对 9381/9382（正向 7/7 绿、坏样本 (70,13) 屏内 0 只必红）；
loops L12 每环先走到 docmd 点再断言屏内 ≥3（`QUEST_VISIBLE_HALF=1e9` 下该步必红），并修掉一处「读上一环存档快照」的顺序假红。

**门禁**：`gate:static` 绿 / `npm test` 1842/1842 / loops 14/14 / 189/189 `ACCEPTANCE_ALL_GREEN` / replay 4/4。
日志：`/workspace/.tmp/b18u/{gate2,npmtest2,loops-all,acc2,replay}`、`/workspace/.tmp/b18u-gate`。

**回退**：`QUEST_CLUSTER=0` 一键关掉任务簇（`ensureQuestTargets` 的兜底也随之关闭），回到 18Q 的点位布局。

**遗留**：点位图密度上升（m1006/m1009/m1011 各 +20~50 只；补簇后最多 m1011 330 只，原本最多的 m1025 335 只不变），真机手感需部署后目视确认；
m1003/m1005 的 9 条「far/no-point」需另立口径（不能靠 docmd 补簇，会破回放）。

## 19K Batch（r380）小记：藏品拿到道具后无法激活（19H 根因修复）

**现象（19H / v01 实测）**：04:03:40 登录 → 04:04:46 交 TZ011 拿到 `I0110101` → 04:04:51 打开藏品面板 → 04:04:55 发 C2S_81 激活 **10019**（不是 10001）→ 被拒。全窗口 **S2C_84 计数 = 0**，卡 10001 的 status 从头到尾停在 0。

**根因**：客户端藏品 status **只**由服务端 S2C_49 / S2C_84 给出，没有「背包有道具 ⇒ status=1」的本地推断（`client-hot/CangPinJihuoDlg.ts` 的 `updateBtnState` 判 `status==1` 才显示激活钮，`CangPinICell.showState` 同理）；而 S2C_49 全量快照一个连接只推一次（`index.ts` 的 `pushVersionInfo` 有 `versionInfoPushed` 幂等门）。于是「登录之后才拿到藏品道具」的号 status 永远停在 0 ⇒ 激活钮不出现 ⇒ C2S_81 永不发。

**修法（4 改 + 3 新增）**：

| 文件 | 改动 |
|---|---|
| `modules/bag_equip/cards.ts` | 新增 `byEquipId` 反查索引（`Equipid` 全表 1229/1229 唯一）、`getCardByEquipId()`、`cardInfoOf()` |
| `modules/bag_equip/index.ts` | 新增 `pushCardState()`；`pushCardItemCount` 内**先推 84 再推 90**；公会仓单件取出补推；81/82/83 错误码改真实码 + 载荷改 `cardInfoOf` |
| `modules/social/index.ts` | 邮件附件入包后补推 |
| `modules/shop/index.ts` | 宝箱开箱后补推 |
| `modules/guild/index.ts` | 282 公会仓一键取回后补推 |
| `test/behavior/b19k-cangpin.test.mjs` | 新增 12 条行为断言（含两条「退回旧代码必红」反证） |
| `tools/check-b19k-cangpin.mjs` + `tools/run-b19k-cangpin.sh` | 新增隔离服 e2e（端口 9354） |

**三条关键口径（都有官服/客户端实证）**：

1. **S2C_84 只发五个字段** `uuid/status/lv/star/verNum`。官服 `20261124-s1` seq 3494 唯一一帧是 `0a0531303030381001180020003800`；实测 protobufjs 编码，只发五字段与该 hex **逐字节一致**，多带 `num:''/sum:''` 会多出 `2a00`/`3200` 两段空串。
2. **verNum 必须发 0**。`client-hot/NetClient.ts` 的 S2C_84 handler 用 `t.verNum` 当 `cangPinMap` 的桶键（`cangPinMap.get(t.verNum)`），读取侧 `getCangpinByTempId(t,e=d.cangpinVerNum)` 默认取 bucket 0（`CangManager.ts` `d.cangpinVerNum=0`）。不发 verNum ⇒ 存进 `undefined` 桶 ⇒ 列表格子/红点/计数全不刷新，只有当前打开的弹窗变蓝框。
3. **帧序 84 必须在 90 之前**。官服 seq 3493/3494/3495 = `21` → `84` → `90`。

**错误码改真实码（code=0 + body.errorNum，不是 code=-1）**：客户端 `onDealMessage` 在 `code<0` 时把 body 按 S2C_20 解、`showErrorByCode(errorNum)` 查不到码就只 `console.error` 静默 ⇒ 玩家什么都看不到。先例：`modules/combat_scene/index.ts:1938` `ctx.send(20, { errorNum: 10365, param: [] }, 0, uuid)`。映射：81 等级不足 10024 / 已激活 10033 / 道具不足 10025 / 卡不存在 10000；82 未激活 10034 / 材料不足 10021 / 金币不足 10023；83 未激活 10034。码值取自 `server/data/config/ErrorData.txt`。

**增量通道只往上抬**：`pushCardState` 里 `if (status === 0) return;` —— 归零的权威来源只有 S2C_49 全量快照，在增量帧里发 0 会把客户端已有的 1/2 误降级。

**验证**：
- `test/behavior/b19k-cangpin.test.mjs` **12/12**；反证：81 错误码改回 -1 ⇒ 红 3 条，删 `pushCardState` 调用 ⇒ 红 5 条。
- 隔离服 e2e `tools/check-b19k-cangpin.mjs` **11/11** `B19K_CANGPIN_GREEN`（9354）；反证：删 84 补推 ⇒ `e2e 8/11` 精确复现 19H（`S2C_84` 缺失、帧序 missing）。
- `npm run gate:static` 7 项全绿；`npm test` 全绿；`npm run loops` 14/14；`check-coverage-hot` GREEN（DEAD_SENDS=0）。

**已知边界（本批未做）**：
1. **TBC 页（verNum=1）未覆盖**：`CangPinData` 1229 张卡里 442 张 `verNum=1`，属 lv≥60 解锁的 TBC 页。本批 S2C_84 恒发 verNum=0（与 S2C_49 现状、与官服唯一样本一致）。TBC 页的增量状态下发需另批（前置：让 S2C_49 的 verNum=1 条目携带真实卡表，目前是空壳）。
2. **老存档 `p.cards` key 口径**：现存 `world.json` 的 key 是旧格式 `"1"`（如 `{"1":{status:2,lv:113}}`），而 C2S_81 用 `CangPinData.id` `"10001"`。老号已激活的卡在 `p.cards["10001"]` 查不到 ⇒ 会走「重新激活」。属数据迁移，超出本批范围；`pushCardState` 的 status 判定与 `cardsPayload` 逐字一致，不产生新的不一致。
3. **`cangpin_20.png` 404**：19H §8 已定位为图集资源缺失（`ui/plist/cangpin` 不在 cdnroot），只影响「可激活」角标底图，与激活流程无因果。
4. **`num`/`sum` 不再下发**：旧 81/82/83 的 84 帧带 `num: String(...)`/`sum:'1'`。官服帧无这两字段、客户端不读，故删。

## 19Y Batch（r381）小记：分解「获得」面板缺失 + 圣焰无周期伤害

**现象（19U / v01 实测）**：(A) 分解装备后客户端不弹「获得」结算面板；(B) 圣骑士圣焰 60004x 放出后只有施法瞬间那一下伤害，之后 3 秒零帧。

**根因**：
1. **A**：官服 C2S_59 后 +141ms 必发一帧 `S2C_32 ItemsResp`（`captures/official/20261123-1902` seq 4993，hex `120c0a084930313030303032181b…`），客户端唯一入口是 `NetClient @19549` 的 `netFun[S2C_32] → showRewardPanel(t.items)`。我方分解路径只发 S2C_10/33/11/24/15 + ack，**全程无 32** ⇒ 面板不出现。
2. **B**：`modules/combat_scene/trappush.ts` 顶部注释即写明「本轮不做周期性伤害结算」，全仓无 DoT 周期实现；111 handler 只在 `tpAdd` 发陷阱实体 `S2C_31`，不排周期任务。

**修法（3 改 + 2 新增 + 1 纠错）**：

| 文件 | 改动 |
|---|---|
| `modules/blacksmith/index.ts` | C2S_59 成功路径补 `S2C_32`，帧体只写 `items[{tempId,count}]` |
| `modules/combat_scene/trapdot.ts`（新增） | 表解析：`trapDotInfoOf` 从 `TrapData.mainAttrScopePars` 取半径/目标数、`SkillData.Parameter` 取 s1/s2；`duration`/`interval` 两列为空 ⇒ 从 desc1 反解（**inferred**） |
| `modules/combat_scene/trapdotrun.ts`（新增） | 周期调度：模块级注册表 + `setTimeout` 自我续约（**不用 `scene.timers`**，19J 教训）；到期 / `dotReleaseOwner` / 发起者离线三处清理 |
| `modules/combat_scene/index.ts` | 111 handler 在 `tpAdd` 同处 `dotAdd`；`registerCombatScene` 注入 3 个宿主能力（不新增 ServerDeps 字段） |
| `index.ts` | `leaveScene` 调 `dotReleaseOwner`；`pushBag0` 删除 S2C_33 |
| `modules/bag_equip/index.ts` | 拾取货币删除 S2C_33 |
| `modules/combat_scene/index.ts` | `onMonsterDead` 的 `applyExp` 之后补发 S2C_33 |

**三条关键口径（都有官服/客户端实证）**：

1. **S2C_32 的 wire 只写 items[{tempId,count}]**。实测 protobufjs 对显式 0 也编码：把 `wvItemsResp` 的完整 ItemInfo 行塞进去会多出 `0800/1200/2800/3000/4800/5000/7001/7800/800101` 九段零值，与官服 28 字节帧不符。只写两字段时 hex 与官服**逐字节一致**。
2. **周期参数只能从 desc1 反解（标 inferred）**。`SkillData` 的 `duration`/`interval` 在 60004x 全段为空；「每秒」+「持续3秒」⇒ 3 跳 ×1000ms。半径来自 `TrapData.mainAttrScopePars` 第 3 段 15，按客户端 `getAroundThings` 的 `(10*radius)**2` px / 60px每格 = **2.5 格**。
3. **S2C_33 是「获得经验 X」飘字，不是入包提示**。19U §A.5 的结论已被本批多份样本推翻：1902 全段 184 帧恒 `{it1:0,it2:7}`、s1 全段 1391 帧恒 `{it1:0,it2:13}`，it2 恒等于该图怪 `MonsterData.exp`，且 s1 的 1391 帧与「actors 里 monsterExp>0 的击杀数」一一相等。客户端文案 `SCRIPTFANYI000036` = 「经验X」。⇒ 从 `pushBag0` / 拾取货币两处移除，改到击杀结算发。

**验证**：
- `test/behavior/b19y-decompose-dot.test.mjs` **8/8**；反证：删 S2C_32 ⇒ 红 1 条，删 111 里的 `dotAdd` ⇒ 红 1 条。
- 隔离服 e2e `tools/check-b19y-dot.mjs` **15/15 B19Y_GREEN**（端口 9380，`tools/run-b19y-dot.sh` 一键复现）。实测周期帧：+1054ms / +1009ms / +1020ms 三跳，hurt 11/12/11，curHp 197→185→174 后停止。
- `npm run gate:static` 全绿；`npm test` 1937/1937；`npm run loops` 14/14；官服回放 4/4。

**已知边界（本批未做）**：
1. **同类周期伤害技能未改**（本批只启用 `60004x`，代码里 `DOT_ENABLED` 明确圈定）：全表普查可玩职业的「地面/实体周期伤害」共 5 个 —— `70004 雷鸣图腾`（萨满，每秒×4s）、`70008 闪电图腾`（萨满，每2s×12s，随机单目标）、`90004 龙卷风`（德鲁伊，每2s×6s）、`90020 月神之怒`（德鲁伊，每秒×4s）。其中 90004/90020 的 `duration` 列值与 desc1 文案冲突（30000 vs 「6秒」、1000 vs 「4秒」），需先核口径。
2. **周期帧的官服样本缺失**：官服抓包里没有玩家施放圣焰的样本，帧形是按「我方既有 111 结算帧 + 官方 23001001 周期帧的字段集合」构造的（`inferred`）。若后续拿到官服玩家侧样本需复核 `attackType`/`transient`/`targetId` 三个字段。
3. **多目标同帧**：官服 AoE 单帧 actors 平均 1.07（r292 实测），本批周期帧一次带满半径内最多 8 个目标。这与官服「少目标多帧」的节奏可能不一致，但玩家侧无可对比样本，按技能文案「对范围内的最多8个敌方目标」实现。

## 19Z Batch（r381）小记：附带推送帧抢走请求回调（自动强化卡住）

**现象（19S / v01 实测）**：点「强化」后本地等级不涨、`is_continuous` 卡 true、自动强化 0.1s 续跑排不上；控制台 `RoleQiangHuaView.ts:16861` 抛 `TypeError: Cannot read properties of undefined (reading 'length')`。

**根因**：`pushAttrs` 把 **S2C_15 CurrencyChangeResp 用请求 uuid 下发**（`server/src/index.ts:1379`）。客户端 `client-hot/NetClient.ts` 的 `onDealMessage` 里 `_msgCallBackMap` **只按 uuid 单次消费、不校验回包 msgId**（`if(t>0&&this._msgCallBackMap.has(t)){…delete(t)…}`），于是 15 先到就把 C2S_53 的回调摘走，回调拿 `CurrencyChangeResp` 当 `StrengthResps` ⇒ `t.list` 为 undefined ⇒ TypeError。

**修法（7 文件 + 2 新增）**：

| 文件 | 改动 |
|---|---|
| `server/src/index.ts` | `pushAttrs` 的 S2C_15 改 `0, 0`（恒 uuid=0）；新增运行时帧序门禁 `ANSWER_UUID_GATE`（`Ctx.send/push/ack` 逐帧断言，覆盖静态看不见的闭包顺序） |
| `modules/blacksmith/index.ts` | `pushForgeEcho` 与 59 分解的 S2C_10 改 uuid=0 |
| `modules/skill_talent/index.ts` | 182 的 S2C_193 改 uuid=0 |
| `modules/activity/index.ts` | 1578 的货币推送移到应答帧之后；732 同 |
| `modules/shop/index.ts` | 227 的钱包推送移到应答帧之后 |
| `modules/bag_equip/index.ts` | 697 的货币推送改 uuid=0 |
| `modules/gm/index.ts` | 9 的 `ack(9)` 提前到所有推送之前 |
| `tools/check-answer-uuid.mjs` | 新增静态门禁，接入 `gate:static` |
| `test/behavior/b19z-answer-uuid.test.mjs` | 新增 5 条（含「坏帧序必红」反证 + 跑真实 client-hot JS） |

**官服口径（1305 份抓包全量普查）**：

1. **S2C_15**：3287 帧里 3147 帧 uuid=0（95.7%）。余 140 帧中 130 帧排在应答帧**之后**（61/67/68/472/71/54/943，idx15 恒 1），另 10 帧（691×4 / 698×2 / 697 / 1514 / 1052 / 53×1）是**官服自身的同类乱序**，不能照抄。
2. **S2C_10/11/24/90/84/85/112/423/193/49/17/33/32/480/421/601/602/597/612**：全量 **100% uuid=0**（如 10 = 13260/13260、193 = 15279/15279、612 = 1117122/1117122）。
3. 29938 个带 uuid 请求里，「非应答帧先于应答帧」仅 10 帧（0.03%），且都是上条那批官服乱序。

**门禁（干净 worktree `/workspace/.tmp/19z/cleanwt`，HEAD 8bdf32a + 本批改动）**：

| 项 | 结果 | 日志 |
|---|---|---|
| `npm run gate:static` | 绿（`ANSWER_UUID_GATE_GREEN: 1095 handler / 2548 处下发`） | — |
| `npm test` | **1908 pass / 0 fail**（11 skip = 干净树缺 gitignore 资产） | — |
| `npm run loops` | **14/14** | `/workspace/.tmp/19z/loops-clean` |
| `bash tools/acceptance.sh` | **189/189**（主树）；干净树 188/1，唯一 FAIL 是 `delivery` 缺 `backups/`（gitignore，补软链后 42/42 `DELIVERY_OK`） | `/workspace/.tmp/19z/acc` |
| `bash tools/run-official-replay-all.sh` | **4/4 OFFICIAL_REPLAY_GREEN**（s1/1948/relogin/1902） | `/workspace/.tmp/19z/replay-clean` |
| 运行时帧序门禁 | 两套隔离服全量验收期间 `ANSWER_UUID_GATE VIOLATION` = **0** | `acc/hot.log` `acc/old.log` |

**坏样本必红（三处独立反证）**：① 把 `pushAttrs` 的 `0, 0` 改回 `0, uuid` ⇒ `check-answer-uuid.mjs` 立即 RED（`ANSWER_UUID_GATE_RED: 1 处`）；② 同一改动 ⇒ `b19z-answer-uuid.test.mjs` 的「真源码」用例 RED；③ 用修复前的帧序（15 带请求 uuid 先到）喂真实 `client-hot` JS ⇒ `TypeError: Cannot read properties of undefined (reading 'length')`。

## 7. r383 Batch 20B：非普通怪（精英/悬赏/BOSS）不再成群

**现象**（用户 01:00 真机）：m1003 (136,49) 督察卡德斯 `Xy1003101` 刷了一群（19V 时同点已见 8 只）。

**根因（两层叠加，都用官方抓包坐实）**

1. **官方实例表跨会话重复观测**：`server/data/spawns-official.json` 的 `instances[m1003]` 里 `Xy1003101@136,49` 有 **8 条记录**（M630366/M632036/M632452/M632828/M633182/M633312/M633502/M633944）。表按官服实例 id 归并（回放 C2S_111 targetId 需要原 id），而官服每次重登 boss 都会**换新 uid**，4 个抓包会话并集 ⇒ 同一格 8 条。`spawnForMap` 一条记录一只怪 ⇒ 一格 8 只。m1003 全表 338 条里 **86 条是重复观测**（去重后 252），m1005 2/137。
2. **18A 的「每点一簇 5 只」套给了非普通怪**：`expandOfficialPack` 对所有 tid 一律 `OFFICIAL_PACK(5)`，于是 m1006~m1011 的悬赏点（`TuiJianGuaJiData` 一行一个点位）各刷 5 只悬赏 boss；18U 任务点补簇、15C 任务兜底同理。

**官方口径（唯一准绳）**

- 分类 = 客户端 `client-hot/HeadMonster.ts` `updateByDataSource`：`mainType==10001` 无头标=普通、`10002`=精英、`10003`=悬赏（西游头标）、`>=10004`=BOSS。
- 官服抓包全量普查（`captures/official` 6 个会话的 S2C_17）：**所有非普通怪同帧最大只数恒为 1**（7 个 tid / 0 例外）。
- 点位表：`TuiJianGuaJiData` 一行 = 一个点位（无数量列）⇒ 非普通怪每点 1 只。

**改法**

| 位置 | 改动 |
|---|---|
| `server/src/core/monster-class.ts`（新增） | `monsterClassOf` / `pointCountFor`（普通=pack，其余=1）/ `dedupeInstanceSpawns`（同格合 1，tid 数字段属于本图者优先）/ `dedupePointSpawns` |
| `server/src/index.ts` | ① instances 分支按 (x,y) 去重（`OFFICIAL INSTANCE DEDUPE`）② 官方点位分支按 (x,y) 去重（`OFFICIAL POINTS DEDUPE`）+ `countOf` ③ 18U 补簇 / 15C 兜底 同样带 `countOf` |
| `server/src/core/spawn-pack.ts` / `quest-spawn.ts` | 新增 `countOf(tId)` 选项：每点位只数按 tid 取值 |
| `server/src/core/monsters.ts` | 补解析官方 `mapId` / `referPoints`（悬赏「前往」用） |
| `server/src/modules/combat_scene/index.ts` | `doTransfer`：**空 transferId + bossId** 不再是坏包 —— 按 `MonsterData.mapId + referPoints` 传送（客户端 `XiYouBossDlg` → `sendMapFly("", monsterId)` → `C2S_210{currMapId, transferId:"", bossId}`） |

**门禁 / 测试**

| 项 | 内容 |
|---|---|
| `tools/check-nonnormal-spawn.mjs`（进 `gate:static`） | 全表扫 112 图 561 条非普通怪：①官服抓包同帧 ≤1 ②同格只能 1 只 ③摆怪数 == 官方条数 + 任务补簇数。清单含 map/tid/分类/名称/摆怪数/官服同帧 max |
| `test/unit/b20b-nonnormal-spawn.test.mjs` | 5 条（含「instances 8 条 → 去重 1 条」「悬赏每点 1 只 / 普通仍 5 只」） |
| `test/behavior/b20b-bounty-boss-spawn.test.mjs` | 隔离服端到端：Xy1003101 只推 1 个实体 + 210 空 transferId 真的回 S2C_201(136,49) |
| 坏样本必红 | 把去重换回旧实现后 e2e 立刻红：`Xy1003101 必须只推 1 个实体（旧实现 8 个：M630366@136,49 … M633944@136,49）` |
## 20D Batch 小记：篝火升级 / 一键签到 / 训练营（本批只改本任务处）

**篝火（C2S_571 → S2C_571/573）**：服务端从没有篝火经验写入点，lv1 门槛 `exper=80` ⇒ 571 恒 `code=-1`。官服 6 份抓包 S2C_49 的 `gouHuoExp` 全是 `ConstantData.fireExp=5` 的整数倍（newbie 70 = 14×5，s1/c1 260，1948 240）⇒ 升级即按 fireExp 发经验。

- `core/progress.ts`：`ExpResult.gained` + `setLevelUpHook()`，`applyLevelCaps` 末尾在 `gained>0` 时触发（击杀/副本/任务/扫荡四条升级路径共用一个点）。
- `modules/activity/index.ts`：注册钩子 → `gouAddLevelExp` → `send(573,{it1:绝对值,it2:0})`（客户端 573 是覆盖赋值）。
- `miscact.ts`：篝火台账落 `PlayerRecord.gouHuo`（原来只在进程内 Map，重启即清零）；老档首次接管按 `(lv-1)×fireExp` 回填（**inferred**，精确命中官服 newbie 70）。

**一键签到（C2S_455）**：`QianDaoView.yiJianQinJiao` 发空体 + 回调 uuid，只判 `0==code`；msgmap 的 req/resp 都没有 455 ⇒ 只能 ack 空体帧。补 handler：按 `dailyState/totalState==2` 逐行发奖 → `ackCode(455,0,uuid)` → 补推 451 刷新（幂等）。

**训练营**：形状早已逐字对齐（`1a0408001000` 与官服同字节；官服 `xunLianYingInfo` 恒 `it1=0`，所以「只 1 格亮」是设计）。真异常是格子图标 **404 ×70** —— 部署侧 `cdnroot/remote_res/images/xunlianying/` 缺 18 张，本批不部署。

**普查（v01，窗口 00:46–01:30 CST：48h 不可得，容器 00:46 才启动）**：C2S_455 ×16（该实现，已补）、C2S_350 ×2（副本再次挑战刷新帧，已补 ack）、S2C_571 ×27（服务端 bug，已修）、S2C_2063 ×6（正常拒绝）、S2C_377/S2C_356 各 1（空列表防御性 -1，**不能改空包**：客户端读 `.length` 会 TypeError）。

**门禁（rebase 到 05c1b90 后的树，commit 264793e）**：

| 项 | 结果 |
|---|---|
| `npm run gate:static` | 绿（REFACTOR_MAP_OK handlers=1097 / PROTO_COMPAT_FULL_OK / ANSWER_UUID_GATE_GREEN） |
| `tools/check-coverage-hot.mjs` | `COVERAGE_GATE_GREEN`（handlers=1097 / sends=1229，BODYLESS_KNOWN +350/455） |
| `npm test` | **1967 pass / 0 fail** |
| `npm run loops` | **14/14** |
| 官服回放 | **4/4 GREEN**（s1 `REPLAY_PORT=9471` / 1948 / relogin / 1902 `REPLAY_PORT=9472`，各独立 `REPLAY_DIR`） |
| 验收 189（4 分片） | **185/4**：`configfit`（data 副本早于 20A/20B 基线，旧树同红）、`official_replay_1902`（验收内探针固定用共享 `replay-gate-1902`，清目录单独跑 GREEN）、`droploot_e2e`（:9392 EADDRINUSE）、`slot_sync_e2e`（S2C_8 件数 vs 存档 1672/1669，并发期 world 错位；单独跑 `SLOT_SYNC OK pass=71 fail=0`） |
## 8. r383 Batch 20C：圣焰 DoT 每跳 hit=0（C2S_111 像素 ↔ 逻辑格混用）

**现象（v01 实玩）**：`TRAP 31 trap60004001 at 7890,4050` → `DOT ADD r=2.5c` → 之后每跳 `hit=0 (no target in 2.5c)`；火圈也看不见。

**根因（客户端证据）**：
1. **C2S_111 的 selfX/releaseX/targetX 是像素**：`client-hot/SkillNetworkManager.ts doRequestSkill`：`selfX:m.x, selfY:-m.y, releaseX:N.x, releaseY:-N.y`（m = 自身 node.position；`N=m`，仅 `releaseRule===1` 时 `N=目标位置`）。圣焰 SkillData/TrapData `releaseRule` 均空 ⇒ **释放点 = 施法者脚下**（与 desc1「自身周围15码」一致），不是目标坐标；真机日志 releaseX==selfX、targetX 差 1 格也印证。
2. **19Y 把像素原样当逻辑格**：`dotAdd(.., releaseX, releaseY)` 与怪物 `m.x/m.y`（格）直接 `hypot` 比 2.5 ⇒ 6289,1150 vs 105,22 恒不在圈内；同一份像素还被写进 **S2C_31 的 x/y**，而客户端 `ThingTrap.init → setLogicPos(net_x, net_y)`、特效位置 `logicPos2PixesPos(net_x, net_y)` 把它当**逻辑格** ⇒ 火圈落在 (7890,4050) 格（地图外），**所有带 trap 模板的技能的陷阱实体都不可见**。
3. 判距口径（client `ThingManager.getAroundThings`）：`thing.node.position` 到释放点 `dist² <= (10*参数)²`，圣焰 TrapData 第 3 段 15 ⇒ 半径 **150px**（=2.5 格）；怪物格心像素 = `(m.x+0.5)*60`（`ThingUtils.logicPos2PixesPos`）。像素→格 = `floor(px/60), floor(|py|/60)`（`pixesPos2LogicPos`）。

**修法（3 个源文件）**：

| 文件 | 改动 |
|---|---|
| `modules/combat_scene/trapdot.ts` | 新增 `CELL_PX / pxToCell / cellCenterPx`（与客户端同口径）；`TrapDotInfo.radiusPx = 10×参数` |
| `modules/combat_scene/trapdotrun.ts` | `DotInstance` 同时存 `px/py`（像素，判距 + DoT 帧回放）与 `x/y`（逻辑格，sceneOthers）；命中按像素距离 ≤ `radiusPx`；DoT 帧 selfX/releaseX/targetX 改回像素（与 C2S_111 同口径） |
| `modules/combat_scene/index.ts` | 111 handler：`releaseX/Y`（缺省退回 selfX/Y，再缺省退回施法者格心）按 `pxToCell` 换格后交 `tpAdd`（S2C_31 落**逻辑格**），像素原值交 `dotAdd`；日志写 `at cell cx,cy (release px X,Y)` |

**验证**：
- `test/behavior/b20c-trap-units.test.mjs`（6 条，坐标取自真实 v01 日志）；**退回 19Y 旧代码 6/6 红**。b19y 旧用例原先传格坐标（与实现同错），已改成像素。
- 隔离服 e2e `tools/run-b19y-dot.sh`（探针改发像素；新增 S2C_31 x/y 为逻辑格的断言 + 副本图 f1001 用例）：新代码 **B19Y_GREEN 19/19**，原始帧每跳 hurt/curHp 递减；旧代码同探针 5 红且服务端日志复现 `TRAP 31 at 5490,2250 … hit=0 (no target in 2.5c)`。`tools/check-m1a-e2e.mjs` 同样改发像素（750,2070 = 格 12,34）。

**门禁（本批，主树 + `captures/backups` 软链）**：

| 项 | 结果 |
|---|---|
| `npm run gate:static` | PROTO_COMPAT_FULL_OK / PROTO_ADAPTER_OK / UNRESOLVED_SYMBOLS_OK / ANSWER_UUID_GATE_GREEN，RC=0 |
| `npm test` | **1973 pass / 0 fail / 0 skip** |
| `npm run loops` | **14/14** |
| `bash tools/acceptance-parallel.sh` | **188/189**；唯一红 = `configfit`（`CONFIGFIT_VERIFY_DRIFT drops`），**origin/master 上同样红**（20A `05c1b90` 起的基线漂移，非 20C）；其余 3 条在默认端口段跑时被别的会话占端口（9391–9393 等）⇒ 换独立 A 端口段（9560）复跑为绿 |
| 官服回放 | **4/4 OFFICIAL_REPLAY_GREEN**（s1 / 1948 / relogin / 1902，独立端口段） |

**同根审计（全仓，数据实测）**：
- 服务端消费 C2S_111 selfX/releaseX/targetX 的只有 111 handler 的陷阱/DoT 这一处；怪物出手帧（`index.ts` 1965 起）早已用 `(x+0.5)*60` 像素，无同病。
- TrapData **263 行 / 162 个能对上 SkillData.realId 的模板 / 97 个基础技能族**（可玩职业 14 族 79 个模板：暗影突袭、火焰陷阱、野性突袭、圣焰、电能释放、雷鸣图腾、闪电图腾、烈焰符文、龙卷风、月神之怒、野性蘑菇、死亡缠绕、火焰之雨、陨灭）——S2C_31 落点与判距全部走同一 handler/同一像素口径，本批一并修好。
- 判距用 `ctx.monsters === scene.monsters` 这一张场景实体表：野外 `m1003` 与单人副本 `f1001#p:<id>` 都验证过（`spawnForMap` 只往 `ctx.monsters` 里刷；111 直伤也用同一张表查怪）。
- **模板命名不匹配（非同根，未修）**：约 101 行 TrapData 的 id 是 `trap<基础id>00`（如 `trap2002100` 魔焰风暴），服务端 `trap+realId` 查不到 ⇒ 这些技能仍不下发 S2C_31。属 19Y 已写明的口径，不在本批范围。

**未做（非同根：功能缺失，非单位问题，见 19Y 边界 1）**：雷鸣图腾 70004 / 闪电图腾 70008 / 龙卷风 90004 / 月神之怒 90020 等仍无周期伤害；`DOT_ENABLED` 仍只圈定 `60004x`。另 `trap60004001.delayTime=0` ⇒ `lefttime=0`，客户端 `ThingTrap.update` 在 `lefttime+3s` 后移除实体，恰与 3 秒 DoT 吻合（无需改）。

## 9. r385 Batch 20L：副本没有小怪 + Boss 只会普攻（诊断 + 修复）

**现象**：用户 2026-12-08 09:30 朋友「白菜」lv6 实玩反馈「副本没有小怪以及副本 boss 似乎只会普通攻击」。

**根因（两条）**
1. 小怪：20A `05c1b90` 把 `spawnForMap` 副本分支的 `!pts.length &&` 守卫删了（提交说明还写着「保持旧的 !pts.length」），
   `pts = placed.map(...)` 只用 Boss 顶掉整张点名册 —— f1001 的 3 只鼠人 / f1002 的 1 只小怪被删（config-fit 基线同批删 34 行）。
2. 技能：怪物 AI 只有普攻（`index.ts` 原 1854/1981 起，skillId 恒 `MONSTER_SKILL=23001001`），副本 Boss 没有任何技能释放点。

**官方表证据**
- 副本小怪全表在 `MonsterData.txt` 的 `Fb<resId><seq>`（英雄 `S_Fb` / 秘境 `Dmj_Fb` / 团本 `T_Fb`）：
  `MonsterData.txt:864 Fb2001005\`魔焰虫\``、`:871 Fb2002009\`突变迅猛龙\``；`MapConfig.txt:32` f1001 resId=2001。
- 客户端**没有**副本刷怪点/只数：`TuiJianGuaJiData.txt:35-38` 对 f1001 只有 4 个 Boss 点；`MonsterPointData`/`TuijianGuajiMonster` 全表 f 图 0 行；
  `docs/p2-spawns.md:6` 已记「TaskData.monsterPoint 指向的表不存在 ⇒ 刷怪点由服务端定义」。⇒ 怪种=官方表，**点位/密度=本地设计值（秘境吃官方 `FubenConfig.monsterCount`）**。
- Boss 技能在 `SkillData.txt` 24001/24002 族，技能名逐 Boss 标注：`1979:24001002 蓄力攻击扇形（怒焰老1）`、`1999:24002002（怒焰老2）`、
  `2001:24002004（哀嚎老1）`、`2006:24002009（矿井老1）`。副本简称↔f1001..f1008 由 Boss 数（4/8/7/7/4/6/4/3）与等级序对齐。
- 官服同形帧（唯一可用样本）：`captures/official/20261123-1902` 稀有 Xy1005102 的 24001018 —— `startSing:1`（hurt=0）→ 3.2s 后 `startSing:0`（hurt=1427/death=1）。

**改法**：`core/dungeon-mobs.ts`（怪组→点位）、`core/monster-skill.ts`（24001/24002 解析+命中）、`index.ts`（副本分支改回合并且补小怪；`applyMonsterHit` 普攻/技能共用；Boss 起手/伤害帧；副本 `wildMap=false` 防 20A 官方 Boss 点把副本误判成野外图导致 Boss 排队不出手）。

**隔离服实测（PORT=9361，原始帧见 `docs/20L-dungeon-mobs-boss-skills.md`）**
| 图 | 小怪 | Boss | 技能起手 | 伤害帧 |
|---|---|---|---|---|
| f1001 | 7（Fb2001005..011） | 4 | 24001002 | hurt=32 |
| f1002 | 8（Fb2002009..016） | 8 | 24002004 | hurt=345 |
| f1003 | 14（Fb2003008..021） | 7 | 24002009 | hurt=891 |
| fmj1001 | 30（官方 monsterCount；Dmj_Fb×7 种） | 4 | 探针玩家被 lv60 Boss 打死，未取到帧（待复测） |

**门禁**：`gate:static` / `npm test` / `loops` / 验收 189 / 官服回放 4/4（数字见本批汇报）。
## 20M Batch（r391）小记：付费入口「点击直接获取」（免支付直发）

用户 2026-12-08 09:30 拍板：付费弹窗/按钮改成点击即得。诊断结论：客户端 91 个付费调用点（`client-hot` 73 + `client-js` 18）全部收敛到 `RechargeManager.sendRechargeById` → `C2S_474 Int3Str3Msg{intValue=RechargeData.id, intValue2=GiftData.id}`（`client-js/RechargeManager.ts@1762 sendRechargeMsg`），官服在这一帧之后才 `NativeManager.pay` 跳支付 SDK、等平台回调核销再推 `S2C_475` 发货。本服无支付平台 ⇒ 474 收到即结算。

- 纯服务端、**0 行客户端改动、0 个新协议号**。回执帧形逐字照官服拒绝分支（`captures/traffic-1795067545722.jsonl`：`msgId=474 code=-1 hex=""`），客户端 `NetClient.ts@26916 onDealMessage` 对 `code<0 + 空载荷` 既不弹错（只有 `a.length>0` 才解 S2C_20）也不进 `cc.sys.isNative` 的 `C.pay` ⇒ 不会拉起原生支付。
- 发货走 `GiftData.itemId`（客户端 `getGiftRewardByRechargeId` 显示的同一份），首充 type=4/38 **不直发**、只解锁槽位 0（奖励仍由 477/1611 领，避免双发）；累充 `recharge.total += rmb`；`GiftData.limit` 做永久限购、3s 同三元组幂等防连点。
- 新帧：`475`（任意 gift 类型，旧 `apRechargeOkPush` 只认 4/38 会吞礼包族）+ `601/602`（已购行 `status=1`，客户端 `getShortTimeGift` 只收 `status==0` ⇒ 买过不再弹）+ 2131/2138/1448/1856/1705/1763 刷新。
- 改动 4 文件：`shared/recharge/recharge.ts`（`rcFreeBuy` + `RcGiftRow.limit`）、`shared/recharge/wallet.ts`（`rcPushRechargeOkFree`）、`recharge_gift/timegift.ts`（`tgMarkBought` + `giftOf` 已购判定）、`shop/index.ts`（474 handler）。新增单测 `test/behavior/b20m-freepay.test.mjs`（9 条，含 4 条坏样本）与探针 `tools/check-b20m-freepay.mjs`（隔离服 18 项）。
- 诚实边界：474 只校验 `gift.price == RechargeData.rmb`、不校验 goodId 同源（同价档可互换，金额等价）；背包有 99999 代金券的号仍先弹代金券确认框（客户端分支）；真机未复测（本批不部署、不重启 v01）。
## 20N Batch（r391）小记：冒险团声望可以无限点（481/482/483 真实化 + 同服共享）

**现象（用户 2026-12-08 09:30 真机 + 截图 `/workspace/.tmp/20n/user-shengwang-0930.jpg`）**：星辉城名望显示 `lv.116`、贡献度条「下一级: 2047860 / 62916」，四档贡献道具与「快捷升级」都能一直点。v01 日志（`docker logs hardtime-v01`，UTC 01:28:10–01:28:13 = CST 09:28）**C2S_481 ×116，全部 `ok=1`**；01:32 的自动备份里该角色 `dashiguan['0'] = {lv:116, domate:2047860}`。

**根因（旧代码，`server/src/modules/activity/dashiguan.ts`）**：
1. `dgDomate()` 用**玩家等级**凭空折算名望（`lv*100 + verNum*50`）——没有捐献来源，lv6 的白菜一进场就有 600。
2. `dgUpgrade()` 不看 `type`/`ItemId`：客户端点贡献道具（`type=0`，`DaShiGuanUpLvDlg.sendBagItemMsg`）与点升级（`type=1`，`button_up`）都走同一个「升级」分支，**道具永不消耗**。
3. 升级成功执行 `st.domate = domate + need`（**加上去**而不是扣掉）⇒ 每升一级恰好又攒够下一级，可无限点。116 次点击 = lv0→116，domate = 600 + Σneed(1..116, DaShiGuanUpLvData) = **2,047,860**（与存档逐位吻合）。
4. 读错表：服务端用 `DaShiGuanUpLvData`，客户端 `getShengWangData` 在 tab0/1 分别读 `MaoXianShengWangData`/`HeroShengWangData`（`client-hot/DaShiGuanUpLvDlg.ts` 单行打包件 `refreshPanel/showSelect`）。两张表 **lv80 起分叉**：lv116 need 44940（DaShiGuan）vs **62916**（MaoXian，正是截图里的分母）。
5. 台账在角色存档 `p.dashiguan`，而客户端面板底部写明「同服共享·服务器下全角色共享」；官服 482 的 `type=2` 行 `playerId` 恒空、`vocation=0`，同一玩家 `type=3`（英雄名望）lv 与 `type=2` 不同（`captures/official/20261123-1902`：self type3 lv0 / type2 lv2）⇒ 冒险团=同服共享、英雄名望=角色级，是两份进度。

**修法**：
- `dashiguan.ts` 重写：门槛一律取「**当前 lv 那一行**的 need」= 客户端 `calNeed(getShengWangData(id, lv).need)`；`type=0` 只加 `DaShiGuanItemData.contribution` 不动等级；`type=1` 达线才升、升级**扣掉** need；上限 300；失败 reason `max|need|bad`（官服无 481 样本，扣减口径标 `inferred`，客户端表为准）。
- 冒险团声望落 **world 级** `world.embassy()`（`store.ts` 新增 `WorldFile.embassy` + `World.embassy()`，key = verNum），481 捐献/升级都读同一份 ⇒ 同服所有角色共享；角色存档 `p.dashiguan` 只保留旧档字段、**20N 起不再读写**（不清理用户数据）。
- 英雄名望改用角色级 `p.dashiguanHero`（482 type3 行 / 483），483 支持 `playerId` 目标（`world.byId`），回包 `playerId` 回显被升级者（客户端 `dealMsg_483 → setDashiGuanLv(e, 3)` 按它找行）。
- 482：`type=2` 行按官服形状下发 `playerId='' / vocation=0`，值取同服共享台账；`type=3` 行仍为本人角色级英雄名望。`typeLv` 的 `>=80` 保底是本地试玩设计值（官服=lv），本批**不改**、已在源码注释标注。
- 捐献走 `consumeItems(p,[{tempId,count:1}])` + `pushItemStock`（S2C_33），非贡献道具 → `code=-1`。

**证据**：
- 官服 482（两份样本）原始 hex 与解码：`captures/official/20261123-1902/frames-decoded.jsonl:14292`、`captures/official/20261206-0015-newbie-pal/frames-decoded.jsonl:148`（type2 `playerId=""`/`vocation=0`/`typeLv=lv`；type3 按 playerId+vocation 每 id 一行）。官服样本**没有 C2S_481**（没人捐过/升过）⇒ 捐献与扣减口径为客户端+表推断。
- 客户端：`client-hot/DaShiGuanUpLvDlg.ts`（单行）`sendBagItemMsg`（type:0/ItemId）、`onBtnClick case "button_up"`（type:1）、`showSelect/refreshPanel`（`domate / calNeed(t.need)`，t=当前 lv 行）、`getShengWangData`（tab0 MaoXian / tab1 Hero）；`client-hot/NetClient.ts` S2C_481 → `setDashiGuanLv(t,2)`；`client-hot/ChenyiManager.ts initDshiGuanData`（type2 行强写 playerId=selfId）。
- 表：`server/data/config/MaoXianShengWangData.txt:119`（`1116` → lv116 need **62916**）、`DaShiGuanUpLvData.txt:116`（lv16 need 1400，与 MaoXian 一致；lv80 后分叉）、`DaShiGuanItemData.txt`（I0100001=1 / I0100002=2 / I0100003=5 / I0100004=10）。
- v01 存档（只读核对，**未改动**）：`/vol2/hardtime-v01/data/world.json` 玩家 `白菜`（id `pmxdzi6g0ir`，lv6）`dashiguan={"0":{"lv":116,"domate":2047860},"1":{"lv":0,"domate":0}}`；备份序列 `world-20261208-012238.json` 还是 `{lv:0,domate:0}`、`013238.json` 已是 `{lv:116,domate:2047860}` ⇒ 116 级全部来自 09:28 那 3 秒的连点。

**门禁**：
| 项 | 结果 |
|---|---|
| `npm run gate:static` | **全绿（12 步，exit 0）**：STRIP_TYPES_OK 249/249 / MODULE_WIRING_OK / REFACTOR_MAP_OK handlers=1097 / NEGCODE_EMPTY 56-0 / PROTO_COMPAT_FULL_OK / PROTO_ADAPTER_OK / UNRESOLVED_SYMBOLS_OK / ANSWER_UUID_GATE_GREEN / nonnormal-spawn OK / quest-progress-display OK / signin-daily OK（`/workspace/.tmp/20n/gate-static5.log`） |
| 专项单测 | `test/behavior/b20n-embassy.test.mjs` **6/6**；**退回 r384 旧代码 6/6 红**（`/workspace/.tmp/20n/red-on-old.log`） |
| 探针 unit | `node tools/check-dashiguan.mjs --unit` **23/23** |
| 隔离服 e2e | `PORT=9106 WORLD_FILE=/workspace/.tmp/20n/world.json node tools/check-dashiguan.mjs` **19/19**（捐献扣道具、升级扣 need、升完立刻再点被拒、world.embassy 落盘、角色 dashiguan 未被改；原始帧见 `/workspace/.tmp/20n/e2e.log`） |
| `npm test` | **2026/2026**（pass 2026 / fail 0 / skip 0；rebase 到 r391 `22ec18d` 后实跑） |
| `npm run loops` | **14/14 OK**（L1–L14 全过，`loops_exit=0`，日志 `/workspace/.tmp/20n/loops.log`） |
| 全量验收 189 | **首跑 183/189**，6 红全为环境、逐项复跑绿：`coverage_gate`（worktree 缺 gitignore 的 `captures/`，软链后 **COVERAGE_GATE_GREEN**）、`teamfuben721`（同因，复跑 **16/16 PASS**）、`official_replay`/`official_replay_1902`（同因，回放 4/4 已覆盖 s1/1902）、`tuoguan404_e2e`（9331 被他会话占用，换 9431 复跑 **31/31 PASS**）、`coop_fuben`（时序 1 项，本批未改副本代码） |
| 官服四样本回放 | **4/4 OFFICIAL_REPLAY_ALL_GREEN**（s1 76s / 1948 76s / relogin 86s / 1902 110s，`/workspace/.tmp/20n/replay`） |

## 20S Batch：付费入口与充值页全扫（476 源晶抵扣 / 钻石页 / 首充送 / 获得面板）

**现象（用户 2026-12-08 12:40–12:56 真机 + 截图 `/workspace/.tmp/20t/`）**：
1. 点「传说符文限时礼包 128 元」→ 被弹到源晶充值页（`gift128-1240.png` → `yuanjing-1241.png`）；
2. 源晶页/钻石页每个档位「点了没反应」；
3. 12:56 新证据 `yuanjing-confirm-1256.png`：源晶足够（2326/128）时点礼包「确认」，弹框消失但**没有到账**；
   首充有反应；源晶充值能充进去但**没有获得动画/提示**。

**v01 日志实锤（56caaa5 之后，只读核对，未改存档）**：
- 04:55:44.966 UTC 玩家点礼包「确认」= `C2S_476 {intValue:4100,intValue2:400,intValue3:1,strValue:"timeGift1003"}` → **S2C_476 code=-1 空载荷**；
- 对照 04:55:20 UTC `C2S_476 {2406,201,1,""}` → code=0（首充档 type=4 能过）。

**根因（客户端 + 服务端各一半）**：
- 客户端 `client-hot/RechargeManager.ts:137-149 sendRechargeById`：`canUseYuanJing==1 && lv>=30` 时若源晶=0 →
  `showPop(rechargeYuanjingPop)`（取消才走 474）。所以「点 128 跳充值页」是**官方客户端的源晶闸门**，服务端无法拦截。
- 客户端 `client-hot/YuanjingRechargePopDlg.ts:57-62 onRecharge`：确认 → `C2S_476`（intValue3=1 源晶抵扣，strValue=tg 礼包 id）。
  服务端 20M 的 `rcApply`（`shared/recharge/recharge.ts`）**只放行 GiftData type 4/38**，礼包族（type 7/41/48…）一律 `bad-gift-type` ⇒ code=-1；
  且旧 `rcApply` 只加钱包、**不发 GiftData.itemId**（扣了源晶不给货）。
- 客户端 `client-hot/RechargeDlg.ts:41/43` 两个 tab：tab0=`ZuanRechargeDlg`（goodsType=1，`onBtnClick` 只传 rechargeId ⇒ giftId=0）、
  tab1=`YuanjingRechargeView`（goodsType=17，传 rechargeId+goodId）。服务端 474 对 giftId=0 **不发 475 也不发 479** ⇒ 页面零反馈。
- 全仓充值路径**没有 S2C_32 获得面板**（`grep send(32)` 只有 task / blacksmith），所以到账后没有「获得」提示。
- `rcClaimSlot` 把下一槽置 1，但 477/1611 只推本槽 ⇒ 首充下一槽要重登才亮。

**修法（纯服务端，0 新协议号，0 客户端改动）**：
1. `shared/recharge/recharge.ts`：`rcApply`/`rcFreeBuy` 合并成 `rcSettle`（474 free / 476 代金券·源晶 / GM 同一套）；
   - 赠品**不限类型**，且按 `GiftData.itemId` 真发（首充 type 4/38 仍只解锁槽位，奖励由 477/1611 领，不双发）；
   - **首充送**：`magic==='firstResource'` 的 `magicPars`（27 行：19 钻石档 + 8 源晶档）在该档首单额外发一份并记 `used`（S2C_479 隐藏角标）；
     其余 36 行（fundBuy/zunXiangBuy/vocationZlBuy/liuJinLiYuBuy）的 magicPars 是**业务参数**，不参与发奖；
   - 首充档也发 `RechargeData.gold/money`（与 476 同口径，旧 rcFreeBuy 恒 0）；限购 `GiftData.limit` 两条路径统一生效。
2. `shared/recharge/wallet.ts`：`rcPushRechargeOkFree(ctx,p,giftId,rechargeId)` 去掉 `giftId>0` 早退（giftId=0 仍**不发 475**，避免 0 字节/intValue=0 触发客户端 `getData(GiftData,'undefined').type` TypeError；479 有 used 就发）。
3. `shop/index.ts`：474/476 统一走同一套到账推送 + **新增 S2C_32 获得面板**（`rcGainItems`：真道具 + 10001/10003）；476 买完 tg 礼包补 `tgMarkBought` + 601/602（旧实现只有 474 会下架）。
4. `shop/index.ts` 477/1611：领取后**同帧补推被解锁的下一槽**（478/1612），不再等重登。

**全扫清单（付费/充值入口 → 路径 → 20S 结论）**：

| # | 入口 | 客户端定位 | C2S | 表 | 20S 结论 |
|---|---|---|---|---|---|
| 1 | 限时礼包「￥128」（传说符文/神器） | `client-hot/limitNormalGiftUI.ts onClickSingleGift` → `RechargeManager.ts:125/137` | 474 → (源晶够) 476 → (源晶=0) 弹充值页 | GiftData 400/432/427 → RechargeData 4100/4164/4153 | 474/476 均已直发；跳充值页是客户端闸门，见诚实边界 |
| 2 | 源晶抵扣确认框「确认」（限时/特殊礼包、双十一） | `client-hot/YuanjingRechargePopDlg.ts:57-62`；`limitSpecialGiftUI.ts:126/133` | 476 `{intValue,intValue2,intValue3=1,strValue=tgid}` | GiftData 任意 type | **本批根治**：任意类型 + 真发 itemId + S2C_32 + 601/602 |
| 3 | 钻石充值页 8/10 档 | `RechargeDlg.ts:41` → `ZuanRechargeDlg.ts:76` | 474 `{intValue, 0}` | RechargeData goodsType=1（19 行） | 发档位钻 + 首充送 + S2C_32 + 479；不发 475 |
| 4 | 源晶充值页 8 档 | `RechargeDlg.ts:43` → `YuanjingRechargeView.ts:73` | 474 `{intValue, goodId}` | goodsType=17（8 行）+ GiftData type17 | 发 12/30/… 源晶 + 首充送钻 + S2C_32 |
| 5 | 首充 6/30/68 | `client-hot/ShouChongDlg.ts` | 477 `{intValue=slot,strValue=giftId}` | GiftData type=4 | 真发该槽 + 补推下一槽 |
| 6 | TBC 首充 | 同上（1611） | 1611 | GiftData type=38 | 同上（1612） |
| 7 | 充值礼包第一页 | `client-hot/RechargeLiBaoView.ts` | 2134 tab0 | ChongZhiGift1Data | 原本就真扣 10001/10003 真发（非人民币档），**未改** |
| 8 | 充值礼包第二页（IAP） | 同上 tab1 | 2134 tab1 | ChongZhiGift2Data | 恒 `iap-only` 拒；**待定**（见诚实边界） |
| 9 | 累充礼包四族 | `RechargeTotalView`/`ElevenGiftDlg`/`AprilFoolsGiftDlg`/`MTGiftDlg` | 2137/1447/1865/1702/1762 | 各自 YuanJing 表 | 到账推送 1448/1856/1705/1763 已覆盖；累充真源 = recharge.total（20S 起含 476 首充送单） |
| 10 | 充值签到 | `RechargeQianDaoView` | 2131/2132 | ChongZhiSignData | 正常；广告补签无 SDK（既有边界） |
| 11 | 尊享/基金/战令/月卡/限时商城 | `ZunXiangView`/`JiJinView`/`ZhanLingDlg`/`SpringPassDlg` 等 81 处 `sendRechargeById` | 474/476 | GiftData → RechargeData | 走同一套 rcSettle，本批一次性覆盖 |
| 12 | 代金券确认框 | `client-hot/RechargePopDlg.ts:63-68` | 476 `intValue3=0` | 任意 | 同 rcSettle（扣 99999）；0 代金券玩家由客户端先走 474 |

**证据**：
- 客户端源码：`client-hot/RechargeManager.ts`（sendRecharge 125-136 / sendRechargeById 137-149 / sendRechargeMsg 103-124）、`YuanjingRechargePopDlg.ts:51-65`、`YuanjingRechargeView.ts:71-75`、`ZuanRechargeDlg.ts:74-77`、`RechargeDlg.ts:39-45`；旧包 `client-js/RechargeManager.ts` 同构。
- 表：`server/data/config/RechargeData.txt`（goodsType=1 19 行 / goodsType=17 8 行 / firstResource 27 行）、`GiftData.txt:2001201…`、`GiftData 400 price=128 goodId=67`。
- v01 日志帧：`C2S_476 {4100,400,1,"timeGift1003"}` → `S2C_476 code=-1`；隔离服同帧复现为 code=0 且真扣真发（`/workspace/.tmp/20s/e2e3/`）。
- 隔离服原始帧（`tools/check-b20s-pay.mjs`，44/44）：476 4100/400 → 扣 11003×128、发 I0090054×1/I0010007×5/1280 钻、32 帧含 I0090054；474 4164/432 → 不扣源晶、发 100/500/1000/2400；474 2001/0 → 发 100(+100) 钻、479、32；474 2001001/201201 → 12 源晶 + 120 钻；476 2406/201 → 扣 6、478×3；477 → `[[0,2],[1,1]]`。

**诚实边界**：
- 「点一下直接到账」在源晶=0 时仍会被**客户端**的 `rechargeYuanjingPop` 拦一次（`RechargeManager.ts:143`，官方逻辑：去充值/直接购买二选一）；纯服务端无法绕过，需客户端改动（本批不部署、不改客户端）。源晶>0 时点礼包 = 一次确认 + 到账。
- 476 回执仍是 `IdMsg{str=orderId}`，475 的 strValue 维持 20M 的 GiftData.id（已钉住的旧客户端契约），到账反馈统一由 S2C_32 承担。
- 2134 tab1（充值礼包第二页）是 IAP 直购列，`moneyType` 为空、无货币扣费依据；本轮保持 `iap-only` 拒绝，标 **inferred/待定**，未擅自改成免费。

**门禁**：

| 项 | 结果 |
|---|---|
| `npm run gate:static` | **EXIT=0（14 步，rebase 到 3a5a865 后复跑）**：STRIP_TYPES_OK 250/250 / MODULE_WIRING_OK / REFACTOR_MAP_OK handlers=1097 / NEGCODE_EMPTY / PROTO_COMPAT_FULL_OK / PROTO_ADAPTER_OK / UNRESOLVED_SYMBOLS_OK / ANSWER_UUID_GATE_GREEN / nonnormal-spawn OK / quest-progress-display OK / signin-daily OK / B20R_DEDUCT_GATE_GREEN / FAME_ATTRS_GATE_GREEN / **B20S_PAY_GATE_OK pass=26 fail=0**（`/workspace/.tmp/20s/gate-static2.log`） |
| 专项单测 | `test/behavior/b20s-pay.test.mjs` **10/10**；同一文件在基线 56caaa5 上 **3 pass / 7 fail**（`/workspace/.tmp/20s/red-on-baseline.log`）；`b20m-freepay` 9/9；`recharge-flows` 39/39；`check-recharge-unit` 133/133 |
| 隔离服 e2e | `PORT=9362 WORLD=… node tools/check-b20s-pay.mjs` → **B20S_PAY_OK pass=44 fail=0**（476 4100/400 扣 11003×128+发礼包+32；474 4164/432 免费；474 2001/0 钻+首充送；474 2001001 源晶+首充送；476 2406/201 三槽；477 `[[0,2],[1,1]]`；坏样本跨档拒；原始帧 `/workspace/.tmp/20s/e2e3/`） |
| `npm test` | **2067/2067 pass / 0 fail / 0 skip**（rebase 后复跑，EXIT=0，`/workspace/.tmp/20s/npm-test2.log`） |
| `npm run loops` | **14/14**（EXIT=0，`/workspace/.tmp/20s/loops.log`） |
| 全量验收 189 | **189/189 ACCEPTANCE_ALL_GREEN**（rebase 到 3a5a865 后复跑，4 分片 9600/19600 段，`/workspace/.tmp/20s/acc6/`；前一次 acc5 的 `worldboss` 单红已用新 HOT 单跑 60/60 证实为共享状态残影） |
| 官服四样本回放 | **4/4 OFFICIAL_REPLAY_ALL_GREEN**（rebase 后复跑：s1 75s / 1948 76s / relogin 86s / 1902 111s，`REPLAY_PORT=9650`，`/workspace/.tmp/20s/replay3.log`；首次用默认 9320 撞他会话 EADDRINUSE，换端口后全绿） |
| CI | **run 47998287821 success**（b665acb，`git push origin HEAD:master` 快进，未 force-push） |
- 2136 仍 0 发送点（礼包族进度帧），与 B20S 无关，保持归档。
---

## 20Q（r393）：福利页发奖/领取/货币到账全扫

v01 `56caaa5`（12:50 部署）实玩反馈四条全部定位到服务端「回了帧但没发奖/没闸门」，按 client-hot 真实帧与官服表逐条修（新增两本账，无新协议号）：

| 入口 | 帧 | 旧现状 | 新行为 |
|---|---|---|---|
| 尊享每日/每周 | C2S_498 `{it:cfg.id}`；494/811 | 498 纯回声；494/811 四档恒 `intValue2:0`（全员已购+可领） | 只下发已拥有档；498 真发 10003 钻石 / I0020001 / I0020006，id4 按 ISO 周、其余按日；重复/未购 ErrorMsg -1；成功后补推 494；激活只认 `RechargeData.magic=zunXiangBuy`（474/476 结算后 zxActivate） |
| 基金 | 491/492 | 客户端 it2 恒 -1 被当档位 id ⇒ 全拒 | it2<0 时按 it3 层级取第一条可领档；491 count 改进度值（官服 type1 lv18→18） |
| 广告 | 495/496/497 | times=-1 压成 0（签到补签永不发 452）；dianJin/refHuoZhan/qianDao 判 no-reward ⇒ 497 -1 | times<0 不限次；非 addItem 档只放行回 0（不写台账，避免与点金/火战双计）；497 只在真发物品时推红点 |
| 礼包 | 493/500 | 493 恒空 list；500 被 combat_scene 回声抢注、零发货 | 493 对 type1(日)/2(周) 下发行+已购次数+倒计时；500 只结算 price==0、真发 GiftData.itemId/gold、记 p.giftBought、按 limit 拒 |

账本：`p.zunxiang{since,last}`、`p.giftBought{id:count}`（老档缺省=未激活/0）。新模块 `shared/recharge/zunxiang.ts`、`shared/shop/libao.ts`；删 `combat_scene` 的 500 回声。

**门禁**（rebase 到 origin/master 5d57228＝r393 20S 后复跑）：`npm run gate:static` 全绿（新 `tools/check-claim-payouts.mjs` + 34/34 + B20R/FAME/B20S 各闸）；`npm test` **2078/2078**（新增 `test/behavior/b20q-claim-audit.test.mjs` 11 条，基线 7 红）；`npm run loops` 14/14；并行验收 **189/189 `ACCEPTANCE_ALL_GREEN`**（acc9，HOT 9420–9450 / OLD 19420–19450 / A 段 9660–9699，避开 9100/9200/9380）；官服回放 **4/4** `OFFICIAL_REPLAY_ALL_GREEN`（`REPLAY_PORT=9335`，日志 `/workspace/.tmp/20q/replay3`）。

**边界**：点金广告 C2S_472 仍按 `tuoguanex` 的 `ad-unsupported` 拒绝（无可验证 adToken，属既有设计，未在 20Q 开）；礼包 buyCondition 可见性与周重置、尊享月卡 strValue（无时长列）为 inferred；官服 494/498/500 均 0 帧。报告 `/workspace/.tmp/20q/report.md`。


# r398 Batch 20Z：副本小怪「一个 boss 身边就一只」→ 按依据成群（全副本排查）

> 用户 2026-12-08 18:36（v01=683109e）：「副本小怪梳理不对，一个 boss 身边就一只」；10:36 UTC 在 f1002 打 M300002/M300010/M300003，
> Boss 附近只有 1 只。根因是 20L 的口径把「官方怪组条目数」当成了整图只数（f1002 8 Boss×8 种 ⇒ round-robin 一轮 = 每 Boss 恰好 1 只）。

## 依据（先取证再动手）

- **官服抓包 6 份没有一张副本地图**：逐帧解 S2C_201 `MapChangeRes.mapId` 只有 m1003/m1005（野外），0 条 C2S_209；
  f1001/S_f/T_f/fmj 字样只出现在 S2C_721 `TeamFuBenStatus` 面板。⇒ 副本「每 Boss 周边几只」无官服样本。
  佐证：`/workspace/.tmp/20z/official/analysis.md`（`scan.mjs` 可复跑）。
- **客户端表没有每 Boss 只数**：`TuiJianGuaJiData` 对 f 图 490 行全是 Boss、0 行小怪、无数量列；
  `MonsterPointData`(17)/`TuijianGuajiMonster`(62)/`TbcMonsterPointData`(8) 对 f 图 0 行；
  `FubenConfig.monsterCount` **只有 23 张秘境有值**（25~65）。佐证：`/workspace/.tmp/20z/tables/tables.md`。
- 客户端 `NetClient` S2C_17 → `MapManager.addMonster` 只按 `monsterMsgList` 建实体，不查刷怪点表。

## 依据分层（每层写进 COPY MOBS 日志）

| 层 | 图数 | 依据 |
|---|---|---|
| `table` | 21 | 秘境 `FubenConfig.monsterCount`（25~65，按 Boss 数均分） |
| `table-twin` | 36 | 与秘境**同 MapConfig.resId（同一张物理地图）**的普通/英雄本吃该秘境表值（f1001=S_f1001=fmj1001，resId 2001） |
| `inferred` | 68 | 上文两层的每 Boss 平均密度 6.85（表实时算）× Boss 数（团本 resId 5001+ 无秘境孪生） |
| EXEMPT | 3 | S_f1019/1020/1021 走 `actFubenSpawns` 官方首领点分支，本批不改 |
| 表无怪组 | 43 | MonsterData 无对应 resId 的 Fb/S_Fb/Dmj_Fb/T_Fb 行 ⇒ 只刷 Boss |

刷新：副本小怪 `respawnSec=0`（一次性）。依据：官服无副本重刷样本 + 秘境 806 阈值就是 monsterCount。

## 实测（隔离服 PORT=9361，WORLD_FILE 副本，未碰 v01 / 未改 v01 存档）

128 张副本地图全进（`ENTRY=128/128`）：小怪 **1325 → 2948**；Boss 周边（≤7 格）≤1 只的图 **81 → 0**；运行时低于依据 **0 项**。
典型：f1001 `2/2/2/1 → 8/8/7/7`；f1002 `1×8 → 5/5/5/4/4/4/4/4`；f1003 `2×7 → 6/6/6/6/6/5/5`；T_f1001 `2/2/1/1 → 7/7/7/6`。

## 门禁（干净 worktree `683109e` + 仅本批 9 文件，避开同容器并行批次 21B 的 WIP）

| 项 | 结果 |
|---|---|
| `npm run gate:static` | **绿**（新增 `tools/check-b20z-dungeon-mobs.mjs`） |
| `npm test` | **2100 条 / 0 失败**（干净树 2052 pass + 48 skip 因缺 server/data；b20z 6 条改前 4 红） |
| `npm run loops` | **14/14** 主循环完整玩通（`LOOPS_SUMMARY /workspace/.tmp/b11a/mp5/loops/summary.json`） |
| 并行验收 189 | **175/189**，14 红：串行复跑 **9 项转绿**（coop_fuben 13/13、talent、slot_sync_e2e、wallet_attrs、hot_client、hot_table、hot_login_extend、rd_items_e2e、tuoguan 31/31）；余 **5 项在纯净 HEAD 上同样红**（环境：team_fuben/m4_tail 写死 :9100 被 v01 占用、scene_instance 需 `proto/gamepb.proto` 仓库无此目录、relay_chain 需中继、delivery 缺未入库基线产物） |
| 官服四样本回放 | **4/4** `OFFICIAL_REPLAY_ALL_GREEN`（s1 75s / 1948 77s / relogin 85s / 1902 111s，`REPLAY_PORT=9599`） |

## 改动（commit 10557dc）

`server/src/core/dungeon-mobs.ts`（+`dungeonMobBasis`/`dungeonMobPlan`/`dungeonMobMeanDensity`，每 Boss 各自一圈 3~5 格、同格唯一、不压 Boss 格、入口净空 8→6→4 渐进）、
`server/src/index.ts`（分支改 `dungeonMobPlan` + 日志增 `perBoss=`/`basis=`/`respawn=0`）、`tools/check-coop-fuben.mjs`（S2C_17 一只一帧 ⇒ 等名单稳定，修 20Z 暴露的 probe 抢跑）、
`test/unit/b20z-dungeon-mob-density.test.mjs`（新 6 条）、`tools/check-b20z-dungeon-mobs.mjs`（新门禁）、`test/unit/b20l-dungeon-mobs-skills.test.mjs`（只数口径断言按新依据更新）、`package.json`（gate:static 接新门禁）、`docs/20Z-dungeon-mob-density.md`。

**边界**：①② 是表值但「同 resId 秘境值用于普通本」属推断（同图同 Boss 点、容量相同）；③ 是表推导平均密度（团本无样本）；43 张图无怪组保持只刷 Boss；官服无副本片段故无副本回放 parity。报告 `/workspace/.tmp/20z/report.md`。

---

## 21E（r399）：全职业自身 buff 技能「冷却完就重放」一次性收口

现场：v01 `683109e` 里术士「邪甲术」100002001（cd 10s / duration 120s）自动战斗冷却一好就放。19Q（`23445f9`）只修了圣骑士 60002/60003，属同类未全扫。

**两条断点**：①解析层 19Q 只用「SkillData.name ↔ BuffData.name 唯一同名」兜底，官服 buff 行名普遍带职业后缀（自然武器-萨满 / 自然印记-德鲁伊）⇒ 25 个 duration>cd 的自身增益技能只 9 个命中；②发帧层（真机真因）`combat_scene/index.ts:2595` 只在「targets 里没怪」时发 S2C_112，而真机自动战斗 `client-hot/SkillControl.ts`（off 10502 `doRequestSkill(c,a,!1)`，a=`selectNearestTarget()`）+ `SkillNetworkManager.ts`（off 2358 `M.targetId=e.id`）恒带怪物 targetId ⇒ 112 帧全被吃掉 ⇒ `buffSkillId` 恒空 ⇒ `buffSkillCanUse()` 恒 true ⇒ 按 CD 重放。19Q 探针用 targetId=自己，正好绕过②。

**改法**：`core/skillbuff.ts` 查表加 ② `BuffData.buffEffect` 首列 == 基础技能 id（`xiejiashu` 的 `100002,0,1,2,0`）/ ②a `BuffData.icon` 逐字 == 基础 id（`zryj_dly` 的 `90002`），只对 skillPosition 含「增益」的技能开（防 30021 被神器 buff 借走），19Q 同名兜底原样保留；返回值加 `selfBuff`。`combat_scene` 发帧条件改 `sbf.selfBuff || !targets.some(monsters.has)`（自身增益不看目标都发，其余零回归）。

**实测**（隔离服，10 职业并发，客户端闸门逐字取自 `SkillManager.ts`，真机形状 B = targetId=怪物 + targetList=[自己]）：修前 **330 次 C2S_111 / 0 条 S2C_112 add 帧**；修后 **184 次 / 24 条**，120s buff 从 7~24 次降到 1 次，30s buff 中位间隔 30.11~30.12s；另用 200s 窗口实测三条 120s buff 重放间隔 **120.13s**。未解析的 9 条是表里没有对应自身 buff 行的 DoT（血痕/暗语·痛/噬魂夺命/暗影噬魂/自然震击/月焰/灾焰）与两条表歧义（真语·韧 10s、涂毒 2s），发帧反而是错的。

**门禁**：新单测 `test/unit/b21e-skillbuff-selfbuff.test.mjs` 8 项，退回 HEAD 后 4 红 / 恢复后 8 绿；`npm test` **2121/2121**；`gate:static` **EXIT=0**（hardtime + 干净 worktree 各一次）；`npm run loops` **13/14**，唯一红 `L10 装备：强化→穿戴` 为**既有基线红**（21A `931eb97` 把穿装备落点改成当前装备页 `p.equipUse`，loops 仍断言 `bag=2`，本笔只改 buff 解析与发帧条件）；189 验收 **187/189**（2 红均为 21A 装备页落点既有基线红：`equip_slot_e2e` / `s3_items_e2e` 期望 `bag=2`、实际 `bag=3`）；官服回放 **4/4 `OFFICIAL_REPLAY_ALL_GREEN`**（`REPLAY_PORT=9530`）。报告 `/workspace/.tmp/21e/report.md`。

---

## batch30a：技能符文行溢出 —— 只读诊断（2026-12-13）

真机截图：奈何桥暗影之怒详情、符文行左右溢出弹窗被裁。隔离 wire 探针 + 全表模拟 + 客户端预制体解码结论：**表行多于槽位 + 横向 Layout 无滚动**，非服务端重复下发——`100013` 表行 8 条与 983 实下发 8 条逐条对应（id 无重复），`fwRowsOfSkill` 的 `skill==||type==` 双口径在全表 150 技能上重复倍数恒 1.0×（两域交集为空、逐行 OR）。客户端 `fuwenContent` 为横向单行 `cc.Layout`（间距 22、8 格约 954px vs 可用区 447px），`onGetFuWenInfo` 按下发条数逐格渲染不分桶不去重；线上只读核奈何桥 `fuwen.runes={}` 与截图全 `lv0` 一致。本批零代码改动，台账登记 BG-017（OPEN，修复前须先取官服 983 抓包定案三分支，施工单见报告）。报告 `/workspace/.tmp/batch30a/report.md`。

---

## batch30c：召唤物换图保留 + 进图重推 46（修复 batch30b 根因，2026-12-13）

根因（batch30b）：`enterMapAt` 任意换图 `clearSummons` 删光台账且无重推，客户端 `removeAllThing` 后实体永不恢复（奈何桥宝宝 01:19:36 进无光矿坑被清实证）。修复：换图保留召唤物状态（hp/模板/到期），`joinScene` 切场景传 `leaveScene(ctx,true)` 只拆引用；`spawnForMap` 1600ms 点（21F 小伙伴同槽位、加载幕后）调 `repushSummonsForMap(ctx, changedMap)`——位置重置玩家身边（px+1,py 同 `spawnSummon` 式）后重推 46 恢复实体；同图转场（prevMap==mapId）短路不推、行为不变；限时型保留 `expiresAt`、到期/血量≤0 跳过重推由 `summonTick` expire 路径（46 death+21）收尾；断线离场（ws close 默认 `leaveScene`）与玩家死亡清场不变。召唤物换图重推 → **FIXED_VERIFIED**（`docs/21G-summon.md`、`docs/parity-matrix/INDEX.md` 天赋与战斗效果行同步）。wire 探针五项全过（常驻进副本/回主城、限时野外换图+到期、同图不变）；新单测 `test/behavior/batch30c-summon-mapkeep.test.mjs` 6 项；门禁：gate:static/exit 0、coverage GREEN、npm test 2364/2364、并行 188/189 与串行 188/189（coop_fuben 各掉不同子项、隔离复跑 13/13 绿定性偶发）、regress 24/16（hate 时序波动 HEAD 同红，余为 25/15 基线子集）、官服回放 4/4。报告 `/workspace/.tmp/batch30c/report.md`。

---

## batch30d：技能符文排序收口（BG-017 服务端侧）+ 客户端布局补丁可行性（2026-12-13）

服务端：`fwRowsOfSkill` 过滤收口为仅 `r.skill===skillId`（删 `type==` 分支）、排序由 `(quality,id)` 改 `(type,quality)`，每技能 8 条变两组连续块（如 `100013` 影怒/咒锁各四品质分块）；`fwUpgrade(all)` 共用同函数，客户端 983/985 一键均只传数字 skillId 已核，985 一键/单件护栏绿（新单测 `test/behavior/batch30d-fuwen-sort.test.mjs` 8 项：修前 5 红 3 绿→修后 8/8）；`tools/check-fuwen.mjs` 旧品质交错序断言同步新口径（`1,2,3,4,1,2,3,4`）。客户端补丁（只读调查，未改客户端）：预制体 `6732e97f-…json` 两份离线副本同 md5 `4820c744…`、`/workspace/.tmp/cdnroot` 无此文件（数据表 CDN，与预制体热更无关）；现行下发是 adb 覆盖 `update_res` 文件+manifest 条目、不抬版本号（1.0.486），最小改法为 GRID 两行（仅预制体 JSON Layout 字段+manifest 1 条目），横向 ScrollView/List 改动面大得多；风险为版本三处不一致触发全量重下、回滚靠 backup+restore。BG-017 排序收口 → FIXED_VERIFIED，横排溢出布局待客户端 GRID 预制体补丁施工定案。门禁（最终代码）：gate:static EXIT=0、coverage GREEN、npm test 2372/2372、并行 188/189（coop_fuben 隔离复跑 13/13 定性偶发）、regress 25/15 基线子集、串行 189/189、official replay 1902 首跑小样本 20.4% 超 0.4pp、隔离复跑 2.7% GREEN（3/4 首轮+复跑定性）。报告 `/workspace/.tmp/batch30d/report.md`。
---

## batch34：怪物行为对齐官服实测（攻击间隔/同时攻击者/脱战，2026-12-13）

对齐 batch31 报告 §4（f1001 官服录像 7039 帧）：① 普攻间隔新增 `monsterAttackCdMs`——表 attackSpeed=1.5 执行 **1600ms**（官服中位 1602ms，各怪种 1592-1614），其余表值无实测样本保持 ×1000 不外推，Boss 大招读条未动；② 同时攻击者 `AGGRO_MAX_HOSTILE` 2→4（非目标 4+目标 1=有效 **5**，§4.6 实测上限 5），且封顶拆分 `chasing`（仇恨/追击）与 `canHit`（出手名额）——只拦出手不拦仇恨/追击，排队怪照常追人；③ 脱战废除 6 格牵引绳硬脱战+追击预算+追不动三判定，改「仇恨消退（HATE_MS=30s 不变）→回巢寻路回出生点」，途中不回血、被打重战，卡死连续 3 次瞬移兜底打 `RETURN STUCK TELEPORT` 日志（§4.2 Boss4 追出 14.14 格回巢、§4.5 无脱战回血）。仅动 AI 节奏/同攻/脱战，未改伤害/点位/宝箱链。门禁：gate:static EXIT=0、coverage GREEN、npm test 2390/2390、acceptance-parallel 189/189、regress 基线对照 17/40（同集，probe-hate 时序抖动复跑 2/3 PASS）。**未部署**，待 Muse 核过后决定。详见 `docs/batch34-monster-behavior.md`。
---

## batch48：伙伴技能频率 + 残余瞬移 + 首杀红点（2026-12-16）

用户 09:31 真机视频三项：伙伴技能像没 CD、仍有掉队瞬移、四箱全开目标列表仍「!」。全部先取证再改，未新增猜测数值。

**伙伴技能频率**：官服 f1012 400s 录制按「施法起点」（`transient=1`/`startSing=1`，排除 `source=2/3` 的引导 tick）统计：洛瑞安 71 次/265s（战斗段 58–67/min）、塞勒纳斯 44 次/292s（41–47/min）；私服 v01 本局 84 次/181s 与 86 次/177s，问题技能为寒冰箭 9.5/min（官服 2.3）、奥术风暴 7.5（2.3）、圣焰 7.0（2.5）、光耀审判 5.3（官服 0）。根因：表内 cd + 固定 1s 节奏、读条期不阻塞下一发、quick 全量轮转（含官服 0 次的 60002/60017）、两伙伴同 tick 同起手。修复：`COMPANION_SKILL_CD_OBSERVED_MS` 以官服中位间隔为下限、`nextSkillAt=max(1s, castingTime)` + 伙伴 2 错峰 300ms、60002/60017 移出自动轮转（skillQuick 栏位保持 S2C_16 逐格一致）、主技能 60000 追加为兜底。隔离探针（PORT=9372，f1012 实打 37s）：洛瑞安 34/min、塞勒纳斯 25/min，逐技能间隔 60004 5.8s / 60001 4.8s / 20016 6.4s / 20004 6.4s / 20022 16.8s，60002/60017 为 0，两伙伴起手已错开。

**残余瞬移**：v01 日志 `WARP (89,16)->(67,37)` 等 28–34 格瞬移，对应玩家 C2S_13 `(90,15)->(68,36)` 的 30 格自动寻路长路径——服务端把 `ctx.px` 直接设到终点，伙伴按 24 格阈值判瞬移。修复：`Ctx.playerPath` 保留原始路点，`companionPlayerPosAt` 按 200ms/格插值跟随，路径走完回落终点；隔离探针 50 格长路径 0 次 WARP（改前同场景每 1–2s 一次）。

**首杀红点**：官方 firstKill 1→2 的唯一入口是手动 C2S_324（`FubenDropsDlg` 领取按钮）→ 服务端 S2C_323；官服 prison 录制该号历史已领、firstKill 全程 0，323 只在开箱 542 后推。私服本局日志全程无 C2S_324，故「!」不灭。按用户「正常打完一局 ! 消失」验收，改为 **542 开箱即自动结算该 boss 首杀**（静默发 firstDrops、写 `firstKillPaid/DoneDay`、323 推 2/0）；324 保留且幂等，未开箱拒绝分支仍推 323。隔离 wire 探针开 1 箱后 323 由 `1/1` 变 `2/0`；单测四箱全开最后一帧四行全 `2/0`。

**同类**：542 自动结算走 combat_scene 通用宝箱分支，f1001 等所有 box 图共用（单测用 f1001 四 boss）；无箱图仍走 324 手动；宠物/召唤物与本批无关，登记。

**门禁**：gate:static EXIT=0；coverage-hot GREEN；replay 4/4 `OFFICIAL_REPLAY_ALL_GREEN`；acceptance-parallel 188/189（唯一红 `player_menu` 25→isLook/currEquipUse，与 batch47 同一既有基线）；regress 23/17（与 batch47 逐项 diff 完全一致）；npm test 2828/2828；CI run 49697303280 success。报告 `/workspace/.tmp/batch48/report.md`。

---

## batch49：伙伴技能频率再收口（动作帧口径，2026-12-16）

用户第三次反馈「伙伴技能仍非常频繁」。先按官服 f1012 400s 录制重算，结论是**逐技能冷却已经对齐（batch48），多出来的是动作帧**。

**官服标尺（prison1215，399.4s／4 段战斗 84.5s）**：洛瑞安战斗段 46.2 次/分（其中普攻 20 次 = 14.2）、塞勒纳斯 29.8 次/分（**普攻 0 帧**）；脱战段 1.1 / 0.4 次/分（只有 120s 增益到期维护 + 打完最后 5~10s 的治疗尾）。**私服本局（10:07–10:10，41.2s 战斗）**：洛瑞安 56.8（技能 32.1＋普攻 24.8）、塞勒纳斯 45.2（技能 21.9＋普攻 23.3）。

**四处修复**：① 塞勒纳斯表内 `skillId=20004001(奥术风暴)` 被普攻分支当帧 skillId 用 ⇒ 每 1.6~2s 一条「假奥术风暴」S2C_111（官服 400s 里她只有 20004/20005/20007/20016/20018/20022，普攻 0 条）；新增 `companionHasBasicAttack()`（`SkillData.name==='普通攻击'` 才算有普攻）守发帧口。② 普攻表内 1700ms＋1s tick＝固定 2s，官服 60000001 是 2.2s/3.6s 交替 ⇒ `COMPANION_ATTACK_OBSERVED_MS=2200` 作下限（只抬高、不改表）。③ 脱战后仍按 5.8s 刷神光术 ⇒ `COMPANION_COMBAT_GRACE_MS=10000`＋`CompanionState.combatAt`，治疗只在交战宽限期内施放。④ 愤怒之剑表内 10s、官服 75s/134s ⇒ 观测下限 75000。

**探针**（f1012，`probe49b.mjs` 同脚本改前/改后，`analyze49.js` 同口径）：两人战斗段合计 80.3 → **72.5** 次/分（官服 76.0）；塞勒纳斯假奥术风暴 11.5 → **0**，洛瑞安普攻 23.0 → 15.5、技能 27.5 → 33.6。

**门禁**：gate:static EXIT=0（COMPANION/EXP_CAP/SUMMON 三绿）；`COVERAGE_GATE_GREEN`（handlers 1099 / sends 1233 未变）；npm test **2829/2829**；replay **4/4** `OFFICIAL_REPLAY_ALL_GREEN`；acceptance-parallel **187/189**（`killreward_e2e` 因 `server/data/world.json` 残留 `tuoguan.run.state=1` 误红，复位夹具后单跑 8/8 `KILLREWARD_GREEN`；`player_menu` 为 batch47/48 同一既有基线红）；regress **23/17**（同 batch48 档，唯一差异 `probe-ai` 在改动前后各跑两次都 FAIL，属既有抖动）；CI run **49703948723 success**。

**部署**：v01 备份 `backups/world-before-batch49-20261216-103737.json`（md5 66cd55af…），同步 index.ts＋companions.ts，重建镜像后 force-recreate，启动 14 modules/1099 handlers、无 ERROR。报告 `/workspace/.tmp/batch49/report.md`。
---

## batch50：塞勒纳斯暴风雪不释放（2026-12-16）

用户反馈「官服伙伴会放暴风雪（20022），私服似乎没有」。官服 f1012 录制逐帧复核：暴风雪同战斗段施法起点间隔 9.21/10.24/10.25s（7 次/84.5s 战斗 = 5.0 次/分），首放开战后 2.0~6.6s；batch48 的 16.84s 是把跨战斗空档 281.7→298.5 当冷却、又把 6s 引导叠进去。私服 v01 本局 2 次（跨两段战斗），同段首放正常但第二发被 16.8s 下限+1s tick/300ms 错峰推到 17~28s，短战斗看不到；且 `tpAdd` 拼 `trap20022001` 在 TrapData 不存在（表内只有 `trap2002200..2210`），官服 7/7 次暴风雪带的 `S2C_31 trap2002201/lefttime=6000` 从未下发，客户端无地面暴风雪。

**修复**：① `companions.ts` `COMPANION_SKILL_CD_OBSERVED_MS['20022001']` 16800→**9000**（表内 cd，同段 9.21~10.25s）；同类误算的 `['20016001']` 6400→**2800**（官服同段最小 2.79~2.82s，6.42 是 20004 的中位数误抄）。② `combat_scene/trappush.ts` 增加官服模板别名 `20022001→trap2002201` 与 lefttime 6000，`tpTemplateOf/tpAdd` 走后可正常下发 S2C_31。③ 其他大技能首放核查（20004/20018/20016/60005001/60004001）均与官服同区间，未系统性偏晚；初始 CD 全就绪、蓝量 800+ 不构成门槛。

**探针**（`probe50.mjs`：进 f1012→传送到 44,43 首领旁持续 35s，同一脚本 HEAD 改前/改后）：暴风雪首放 5.11s→**4.10s**（官服 1.96~6.65s）；战斗段 3.2→**5.3 次/分**（官服 5.0）；同段间隔 17.97s→**10.06/12.00s**；S2C_31 `trap2002201` 0→**3**（官服 7/7）。

**门禁**：gate:static EXIT=0（COMPANION/EXP_CAP/SUMMON 三绿）；`COVERAGE_GATE_GREEN`（handlers 1099 / sends 1233 未变）；npm test **2830/2830**；replay **4/4** `OFFICIAL_REPLAY_ALL_GREEN`；acceptance-parallel **187/189**（`player_menu` 既有基线红；`coop_fuben` 并行时序抖红，隔离复跑 **13/13 COOP_FUBEN_OK**）；regress **22/18**（默认 9100 表服；相对 HEAD 23/17 仅 `probe-ai/hate/single-loop` 转红、`probe-crit` 转绿，均为与 f1012 伙伴/20022001 路径无关的既有探针/环境项，单独复跑仍红，其余 17 条红逐项一致）；CI run **49712220356 success**（`e2d51c2`）。

**部署**：v01 备份 `backups/world-before-batch50-20261216-114235.json`（md5 66cd55af…，与线上一致），同步 companions.ts＋combat_scene/trappush.ts，重建镜像后 force-recreate，容器 healthy、14 modules/1099 handlers、listening 9100、无 ERROR/code=-1/no handler，world md5 前后一致（66cd55af…）。提交 `e2d51c2`。报告 `/workspace/.tmp/batch50/report.md`。
