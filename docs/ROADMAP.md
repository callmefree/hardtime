# 项目路线图与现状（ROADMAP）

> 本文件由 `node tools/roadmap.mjs` 生成，**请勿手改**；数字全部来自 `tools/coverage-hot.mjs` 实测。
> 生成时间：2026-11-19 21:03:22 UTC · 生成器：`tools/roadmap.mjs`（`--check` 可校验是否过期）

## 一句话现状

C2S 已实现 **992/1007**（98.5%），S2C 已下发 **776/846**（91.7%）；去重后仍有 **74** 个协议号未实现，其中 **46** 个是缺外部条件的硬阻塞；其余 **28** 个经逐号审计为 **B 类 21 个（需先补数据模型）** 与 **C 类 7 个（客户端无行为，只能 ack）**。此前审计出的 **A 类 8 个有真实数据源，已在第 191 轮 B1 全部接线**；第 192–211 轮又补完 **44 个 B 类模型**（`315 225 31 120 429 2061 2062 2063 2064 2142 340 1416 1421 531 2143 2144 2145 2146 1857 1858 1859 1412 1640 1820 1351 1961 1962 1963 1964 1965 1966 1967 1968 1969 1970 1971 1972 1973 1974 1975 1976 1977 933 1781`）。其中 S2C 缺口里有 **21 个号属协议不可下发**（两表都没有 resp 类型，encodeResp 直接抛错），剔除后真正的待实现缺口是 **49** 个，可下发口径已下发 **94.1%**。

## 覆盖快照（实测）

| 指标 | 数值 |
| --- | --- |
| C2S 可达 / 已实现 / 缺口 | 1007 / **992**（98.5%） / 15 |
| S2C 有消费者 / 已下发 / 缺口 | 846 / **776**（91.7%） / 70 |
| S2C 协议不可下发 / 可下发缺口 | 21 / **49**（可下发口径已下发 94.1%） |
| keyed handler 数 | 1050 |
| 字面量下发点数 | 1001 |
| 未实现唯一号（去重） | 74 |
| 已完成 A 类（第 191 轮 B1） | 8 |
| 后续补模型已完成（第 192–211 轮） | 44 |
| 硬阻塞 / B 类需补模型 / C 类无行为 | 46 / 21 / 7 |

> 口径：C2S 可达 = client-hot 源码真实引用（排除 MessageProto.ts）；S2C 有消费者 = 有 netFun/addEvent 注册；已下发 = index.ts 里 `ctx.send(<字面量>)`。明细见 `docs/proto-coverage-hot.md`。

## 硬阻塞族（9 族 / 46 个唯一号）

| 族 | 唯一号 | C2S 命中 | S2C 命中 | 缺什么 |
| --- | --- | --- | --- | --- |
| [魔盒转化/腐化（MagicBox 族）无存储模型](github-issues/01-magicbox.md) | 4 | 4 | 4 | 确认转化/腐化的产物规则表是否在配置表内；建立玩家转化记录字段（一次性产出与冷却）。 |
| [充值到账链路缺平台回调](github-issues/02-pay-callback.md) | 11 | 5 | 8 | 一个可信订单来源：接平台服务端回调（需商户号与回调地址），或做仅测试环境的「模拟到账」开关（必须标注非生产）。 |
| [热更表缺 resp 类型，这些 S2C 帧物理上发不出去](github-issues/03-no-resp-type.md) | 21 | 1 | 21 | 新版热更表补齐这些号的 S2C 类型定义，或从客户端 bundle 反解字段结构后本地补 proto/hot/msgmap.json。 |
| [缺战斗回放/战报存储（1113、1908）](github-issues/04-combat-replay.md) | 2 | 0 | 2 | 一个最小回放存储：每场战斗记录（帧序列或摘要）+ 玩家维度最近 N 场索引。 |
| [年兽结算缺事件源（751）](github-issues/05-nianshou.md) | 1 | 0 | 1 | 年兽玩法本体（刷怪/伤害累计/结算触发点），或明确放弃该玩法。 |
| [两个领取函数恒失败（1703 / 1761）](github-issues/06-dead-functions.md) | 2 | 0 | 2 | 实现两个领取函数（校验档位-扣条件-发物品-落状态），或明确该礼包不开放。 |
| [三个号按纪律不可做（36 / 42 / 45）](github-issues/07-forbidden.md) | 3 | 0 | 3 | 若将来做跨服/多进程架构再评估；否则长期保持沉默。 |
| [跨服 3v3 快速挑战战斗日志（967）](github-issues/08-quick3v3.md) | 1 | 0 | 1 | 实现（跨服或本服）3v3 快速挑战匹配与对局结算，才有真实 CombatLog 可下发。 |
| [团本通行证缺战备积分来源（2148、2149）](github-issues/09-zhanqian-pass.md) | 2 | 2 | 2 | 确定战备积分的真实来源（最可能是战备任务 10202 战备币的累计值，或团本通关/战前签到次数），并在配置或客户端消费路径上找到显式绑定；在此之前不发 FundInfo 面板正文、不实现 2148/2149。 |

已解除的族（号全部实现，不再计入上表）：宝石系统（BaoShi 族）无服务端存储模型（16 号）、公会龙（GuildLong）缺伤害台账（2 号）；实现记录见下文「已完成 B 类补模型」。

### 魔盒转化/腐化（MagicBox 族）无存储模型

- 缺口号：`1291 1292 1303 1304`（C2S 4 个 / S2C 4 个）
- 为什么现在做不了：1291/1292 是装备转化、1303/1304 是腐化，都需要「转化产物表 + 玩家转化记录」；服务端两者都没有，§6 既定阻塞项。
- 解锁条件：确认转化/腐化的产物规则表是否在配置表内；建立玩家转化记录字段（一次性产出与冷却）。
- 解锁后：解锁 4 个 C2S + 3 个可编码 S2C（1304 无 resp 类型，仍需热更表补类型）。

### 充值到账链路缺平台回调

- 缺口号：`475 478 479 1612 2132 2133 2134 2135 2136 2137 2138`（C2S 5 个 / S2C 8 个）
- 为什么现在做不了：充值成功由客户端平台 SDK（微信/支付宝/AppStore）回调，本服收不到任何「订单已支付」事件；没有该事件，充值面板的已领取/已到账状态无法真实迁移。
- 解锁条件：一个可信订单来源：接平台服务端回调（需商户号与回调地址），或做仅测试环境的「模拟到账」开关（必须标注非生产）。
- 解锁后：解锁 475/478/479/1612 首充与累充面板、2132-2138 充值签到/礼包/累计的 S2C；C2S 侧领取动作才有真实状态可改。

### 热更表缺 resp 类型，这些 S2C 帧物理上发不出去

- 缺口号：`239 309 332 683 685 1054 1117 1304 1630 1631 1794 1811 1869 1870 1873 1955 1982 2016 2124 2125 2128`（C2S 1 个 / S2C 21 个）
- 为什么现在做不了：server/src/proto.ts 的 encodeResp 在 resp 缺失时抛 no response type for msgId，丢帧且客户端回调永远等不到。不是「还没写」，是「写了也发不出去」。
- 解锁条件：新版热更表补齐这些号的 S2C 类型定义，或从客户端 bundle 反解字段结构后本地补 proto/hot/msgmap.json。
- 解锁后：解锁后可按客户端消费者的字段需求实现下发；在此之前只能 ack（无 body）或保持沉默。

### 缺战斗回放/战报存储（1113、1908）

- 缺口号：`1113 1908`（C2S 0 个 / S2C 2 个）
- 为什么现在做不了：1908 下发战斗回放/战报列表，推空数组会覆盖客户端 combatList（等于删数据）。1113 是公会 PK 战报：GuildManager.dealMsg_1113 把 e.logInfo 存进 guildPKComList 并调 initCombatLit(e.logInfo[0].combatLogList)，同样要求逐场战斗日志（CombatLogList），本服没有该存储。
- 解锁条件：一个最小回放存储：每场战斗记录（帧序列或摘要）+ 玩家维度最近 N 场索引。
- 解锁后：解锁 1908，并为战报分享/复盘打底。

### 年兽结算缺事件源（751）

- 缺口号：`751`（C2S 0 个 / S2C 1 个）
- 为什么现在做不了：751 是年兽结算帧，需要本场年兽伤害、掉落、关闭时间三个真实量；服务端既无 NianShouData 配置表也无年兽战斗实体。
- 解锁条件：年兽玩法本体（刷怪/伤害累计/结算触发点），或明确放弃该玩法。
- 解锁后：解锁 751；构造器 fpNianShouSettle 已就绪，只差事件源。

### 两个领取函数恒失败（1703 / 1761）

- 缺口号：`1703 1761`（C2S 0 个 / S2C 2 个）
- 为什么现在做不了：server/src/mt.ts 的 mtGift3Claim 与 server/src/labourday.ts 的 labourGift3Claim 恒 return ok:false, items:[]，状态永不迁移，S2C 1703/1761 没有可下发的真实状态。
- 解锁条件：实现两个领取函数（校验档位-扣条件-发物品-落状态），或明确该礼包不开放。
- 解锁后：解锁 1703/1761 的下发与对应 C2S 领取动作。

### 三个号按纪律不可做（36 / 42 / 45）

- 缺口号：`36 42 45`（C2S 0 个 / S2C 3 个）
- 为什么现在做不了：36 是踢下线（需跨连接强制断线语义，与单机验证冲突）；42 是跨服请求（本服无跨服链路）；45 只在 isLocalTest 下有效。三者不是「没写」，是设计上不该在本服实现。
- 解锁条件：若将来做跨服/多进程架构再评估；否则长期保持沉默。
- 解锁后：无（保持现状即正确）。

### 跨服 3v3 快速挑战战斗日志（967）

- 缺口号：`967`（C2S 0 个 / S2C 1 个）
- 为什么现在做不了：client-hot/NetClient.ts 的 S2C_967 处理是 P.initCombatLit(t) + P.onQuick3V3Challenge()，后者立刻发 C2S_968/C2S_964 并拉跨服排名；本服没有跨服 3v3 匹配与对局，CombatLogList 里的对局没有任何真实产生地。
- 解锁条件：实现（跨服或本服）3v3 快速挑战匹配与对局结算，才有真实 CombatLog 可下发。
- 解锁后：解锁 967 与同族 968/964 的对局日志链路。

### 团本通行证缺战备积分来源（2148、2149）

- 缺口号：`2148 2149`（C2S 2 个 / S2C 2 个）
- 为什么现在做不了：client-hot/TeamFbPassView.ts 用 S2C_2147/2148/2149 驱动通行证面板：`updatePanel` 读 FundInfo.count 作为当前战备积分、与 conditionPara 比较切「买等级」按钮，2148 领奖走 Int2Msg{it1,it2}、2149 走 SpringBuyVitDlg 的 `zhanqianActivity`。server/data/config/ZhanQianPassData.txt 20 档门槛（50→1500）与双轨奖励齐全，但 6 张 ZhanQian*.txt 里没有任何积分列（ZhanQianTaskData 只有 finishCondition/awards，ZhanQianConstData 13 行 key/value 只有 openCondition/openTimeDay/buyHuoYueDu 等），官方积分从哪来没有配置依据；2147 现有实现只是占位回包（teamFbFundPayload）。
- 解锁条件：确定战备积分的真实来源（最可能是战备任务 10202 战备币的累计值，或团本通关/战前签到次数），并在配置或客户端消费路径上找到显式绑定；在此之前不发 FundInfo 面板正文、不实现 2148/2149。
- 解锁后：解锁 2147 真面板 + 2148 领奖 + 2149 购买（三号都是 HOT-only，OLD 无 resp 类型）。

## 已完成 A 类（8 号，第 191 轮 B1）

| 号 | 结论 |
| --- | --- |
| `85 480 532 733 953 989 1079 1511` | 有真实配置/台账，已在第 191 轮 B1 接线并通过双表 e2e；明细见 `docs/status.md` 第 191 轮小节。 |

## 已完成 B 类补模型（44 号，第 192–211 轮）

| 号 | 模型 | 数据源与结论 |
| --- | --- | --- |
| 315 | 副本免费次数 | `FubenConfig.freeTimes`（现网全 0）+ GM 授予 + C2S_209 消费；登录 S2C_4.fbFreeEnterCount 与 S2C_315 单图更新。见 `docs/status.md` 第 192 轮。 |
| 225 | 声望等级 | `MonsterData.shengWang`（448 只怪，type/amount/chance 百分比）+ `ShengWangData.need` 累计阈值；击杀结算推 S2C_11 点数与 S2C_225 升级行，登录带 shengWangLv。见 `docs/status.md` 第 193 轮。 |
| 31 | 陷阱实体 | `TrapData` 的 id 为 `trap+技能realId`；C2S_111 施法命中模板即落陷阱并推 S2C_31，进图推快照，同图玩家同步可见。见 `docs/status.md` 第 194 轮。 |
| 120 | 技能 CD | `SkillData.cd`（毫秒）落玩家台账；施法推 S2C_120，登录 S2C_193.skillList[0].cdTime 续接剩余 CD。见 `docs/status.md` 第 194 轮。 |
| 429 | 猎人补给 | `lieRenConfigData` 的 beginTime/endTime（Unix 秒）与 levelRequset；窗口内且等级达标推 S2C_429（intValue=0，strValue=结束毫秒）。见 `docs/status.md` 第 194 轮。 |
| 2142 | 战前签到 | `ZhanQianSignData` 14 天与 `ZhanQianConstData.openTimeDay`；2141 QDInfo（今天可领/过去可补签/已签=3）、2142 领取与补签，奖励含 10202 数字货币走 p.wallets + S2C_11。见 `docs/status.md` 第 196 轮。 |
| 2061–2064 | 追赶助力（ZGZL） | `TbJiaSuTaskData` 35 条任务（7 Stage × 5）与 `TbMeiRiGiftData` 7 档每日奖励；登录 2061 入口、2062 面板、2063 领任务、2064 领每日奖励，签到与击杀真实计数。见 `docs/status.md` 第 195 轮。 |
| 340 | 副本伤害统计 | 服务端 C2S_111 的真实扣血 + 玩家死亡事件落 `PlayerRecord.fubenStat`（进副本复位，只统计 FubenConfig 登记图）；214 退出时推 S2C_340 HurtTongjiResp，一个玩家一组、isZhujiao=1。见 `docs/status.md` 第 197 轮。 |
| 531 | 活动红点聚合 | 客户端 deal531 的 `type=1` 是全量 18 格快照（先清 0 再逐格写）；只填有真实台账的 5 格——签到 `QianDaoDayRewardData`、广告 `advertData`、战令 426 面板、猎人补给 429 窗口、职业基金 931 count，其余 13 格恒 0（基金 type 与红点下标无配置依据，不猜）。见 `docs/status.md` 第 200 轮。 |
| 1421 | 纷争魔塔晋级 | 真实晋升 = 同一跃迁里 `MotaState.ceng` 递增（3→1 回绕不算）；名次取同层所有公会按积分降序（同分按 guildId 稳定），推 S2C_1421 {intValue:名次, strValue:层数}，客户端填 `guild_mota_txt1`（SCRIPTFANYI000540）。见 `docs/status.md` 第 199 轮。 |
| 2143–2146 | 团本战备任务与礼包 | `ZhanQianTaskData` 13 条（4 族有真实台账：F_HdSign / F_KillMonsterByTid / F_KillMonsterMType 取 `MonsterData.mainType` / F_Hyd）、`ZhanQianGift2Data` 5 档货币礼包与 `ZhanQianGift1Data` 7 档充值礼包；2143 全量面板、2144 领任务、2145 列表、2146 购买，五族无模型条件恒 0、付费档无支付回调一律拒绝。见 `docs/status.md` 第 201 轮。 |
| 1857–1859 | 愚人节星耀寻宝（+ 909 族实化） | `AprilFoolsXingYaoYLData` 7 级星耀（needNum 20/40/60/100/150/200/200、addNum `1~3`、升级消耗 I0120059×1）、`AprilFoolsConstData` 的 xunBaoCost/xunBaoCost10（I0120055）、`AprilFoolsXunBaoData` 10 档累计次数奖励；1858 拉状态、1859 抽 1/10（扣券）、1857 升星（扣 I0120059、扣本级 needNum、余量保留）。909/910/912/913/914 五个旧占位改接同一台账（910 领累计档按次数门槛）。九宫格逐格进度与宝箱质量仍占位（客户端语义未确认），items 恒空。见 `docs/status.md` 第 203 轮。 |
| 1412 | 魔塔预伤害弹窗 | 客户端 `GuildMoTaPreHurtDlg.refresh` 读 strValue=累计伤害、intValue=秒级倒计时，到点发 C2S_1415；服务端伤害取魔塔层图（`fzmtzs_00N`，此前无自动刷怪，本轮按 `FubenConfig.boss` 真实刷怪）内 C2S_111 的实际扣血，倒计时取 `MotaState.phaseEndsAt` 剩余秒，阶段推进整份重置。见 `docs/status.md` 第 204 轮。 |
| 1416 | 纷争魔塔跑马灯 | 事件源是 `MotaState` 的真实阶段跃迁（进 SIGN / 进 REST）与 1404 审批结果，零新增台账；`MOTA_NOTICE_*` 1 必播报开报名（strValue 毫秒）/ 2 报名开启 / 3 入队 / 4 被拒 / 5 被移出，只推当事人。见 `docs/status.md` 第 198 轮。 |
| 1640/1820 | 公会龙 / 终极 Boss 伤害飘字 | `FubenBossConfig` 的真实 Boss 行补刷怪（长队 `fns004/fns003` → Mt_Bs5003001，终极 `fbp006` → G_bp002001..004），C2S_111 的实际扣血落进程内台账，1631/1811 进图复位，214 离开时推 S2C_1640/1820 strValue=本场真实累计伤害；HOT-only，OLD 保持沉默。见 `docs/status.md` 第 207 轮。 |
| 1961–1977 | 宝石系统（插槽 / 镶嵌 / 升级 / 洗练 / 部位洗练 / 多彩 / 改造） | `BaoShiData` 60 + `BaoShiChaCaoData` 43 槽 + `BaoShiBuWeiChaCaoData` 63 部位 + `BaoShiXiLianData` 60 + `BaoShiDuoCaiData`/`BaoShiDuoCaiUpData`/`BaoShiDuoCaiGaiZaoData` + `BaoShiConstData` 等 14 张真表 657 行；16 C2S / 14 S2C 全接（1967/1969 无 resp 走 ack + 1966 补推），OLD 表整族 ack。见 `docs/status.md` 第 210 轮。 |
| 933 | 职业战令开启通知 | 客户端 `SysOpenManager.checkCfgCondition` 对 `so_zhiyezhanling` 要求 `playerData.zhiyeZhanlingOver` 为真才显示系统，而该字段默认 false、只由 S2C_933 写入（`intValue!=1` 才是开启态，=1 是结束并关面板）⇒ 此前 931/932 有 handler 但面板没有入口。服务端在登录 `pushExtend` 里按真实台账推 `{intValue:0, strValue:''}`：`activityOpenTimeData` 无职业战令行、`fundData` 无日期列 ⇒ 不编造赛季倒计时，`careerfund.ts cfEndNotice` 给空串。
| 1781 | TBC 世界 Boss 开闭播报 | 客户端 `ActManager` 收到 `S2C_1781` 后按 `intValue==1 && (intValue2==1||intValue2==2) && isOpenById("so_anyingzhizhan")` 置 `tbcWorldBossIsOpen` 并自拉 `C2S_1793` 商店（`SystemOpenData.so_anyingzhizhan` 开放条件 F_V1PlayerLv 20）；服务端此前零 push 站点。状态源取 `worldboss.ts` 的 `sjPhase()` 真实当日窗口（openWeek/openTime/endTime，state 0 未开 / 1 准备 / 2 进行中 / 3 已结束），登录 pushExtend 下 `{strValue:remain 秒, intValue: 1|0, intValue2: state}`；`SJBOSS_FORCE_OPEN=1` 联调钩子仍生效。无公告文案源，不造假播报正文。 |

## 待补模型（B 类，21 号）

| 客户端族 | 号数 | 号 |
| --- | --- | --- |
| NetClient.ts | 11 | `114 115 116 117 118 119 122 197 1501 1791 1795` |
| FubenView.ts | 2 | `1503 1697` |
| TanTanView.ts | 2 | `1852 1853` |
| TeamFubenWishDlg.ts | 1 | `724` |
| RedPointManager.ts | 1 | `779` |
| PlotMainUI.ts | 1 | `1395` |
| ElevenActManager.ts | 1 | `1446` |
| TBCEveManager.ts | 1 | `1504` |
| AprilFoolsManager.ts | 1 | `1864` |

这些号不是缺 handler，而是缺数据模型：直接编一个状态下发就是假实现。逐号缺什么见审计报告与对应 issue。

## 无客户端行为（C 类，7 号）

| 客户端族 | 号数 | 号 |
| --- | --- | --- |
| NetClient.ts | 3 | `183 185 194` |
| TeamFubenManager.ts | 2 | `50 726` |
| TeamFubenWishDlg.ts | 1 | `725` |
| TBCEveManager.ts | 1 | `1505` |

C 类客户端 `netFun` 是空函数或只 log，接了对玩家零收益；若要清覆盖率，只能按号回空 ack 并标记 ack-only，不计入功能实现。

## 建议分批（只覆盖 B 类，每批 <=12 号，整族优先）

> 下表 M1–M4 是按审计重排的「模型批次」，与 `docs/auto-plan.md` 里的历史 B1–B6 编号不是同一套；历史 B1 已完成，见 `docs/status.md` 第 191 轮。

| 批 | 号数 | 族 | 号 |
| --- | --- | --- | --- |
| M1 | 11 | NetClient.ts | `114 115 116 117 118 119 122 197 1501 1791 1795` |
| M2 | 10 | FubenView.ts、TanTanView.ts、TeamFubenWishDlg.ts、RedPointManager.ts、PlotMainUI.ts、ElevenActManager.ts、TBCEveManager.ts、AprilFoolsManager.ts | `1503 1697 1852 1853 724 779 1395 1446 1504 1864` |

节奏：每批走**轻量门禁**（语法 + unit + 隔离服 e2e + 默认表 regress + coverage + proto-compat）即提交；每 3 批走一次**完整八步**（加 9100/19100 全量 acceptance 77 项 + 四份长文档同步 + 覆盖率文档再生）。

## 非协议未完成（不靠加 handler 解决）

| 事项 | 现状 | 谁来做 |
| --- | --- | --- |
| [真机双开人工验收](github-issues/10-device-dual-login.md)（HANDOVER §6 阻塞 3） | 热更补丁已部署 PASS 并保留，等人工双开 | **用户** |
| 只读占位转真实现 | 大量历史号只回只读占位（无存档、无发物、无结算），逐条诚实边界见 `docs/final-acceptance.md` | agent（工程量大） |
| 官方私有数据 3 类 | 掉落池概率 / 刷怪坐标 / 玩家经验曲线，只能拟合 | agent |

## 门禁命令速查

```bash
node tools/check-coverage-hot.mjs                            # 期望 COVERAGE_GATE_GREEN
node tools/check-proto-compat-full.mjs                        # 期望 PROTO_COMPAT_FULL_OK
bash tools/regress.sh                                         # 默认表全量回归 40/0（需先起 9100）
HOT_PORT=9100 OLD_PORT=19100 bash tools/acceptance.sh          # 完整八步 77 项
node tools/coverage-hot.mjs --md docs/proto-coverage-hot.md    # 再生覆盖率文档
node tools/roadmap.mjs                                        # 再生本文件与 issue 草稿
```

## 历史在哪里看

- 逐轮决定与数字：`docs/final-acceptance.md`（每轮一节，含决定性数字与诚实边界）
- 交接：`docs/HANDOVER-next.md`（接手先读首部最新状态）
- 进度表：`docs/p2-progress.md`、`docs/status.md`
- 协议覆盖明细：`docs/proto-coverage-hot.md`（生成物）

