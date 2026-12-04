# 项目路线图与现状（ROADMAP）

> 本文件由 `node tools/roadmap.mjs` 生成，**请勿手改**；数字全部来自 `tools/coverage-hot.mjs` 实测。
> 生成时间：2026-12-04 14:23:48 UTC · 生成器：`tools/roadmap.mjs`（`--check` 可校验是否过期）

## 一句话现状

C2S 已实现 **1002/1007**（99.5%），S2C 已下发 **822/846**（97.2%）；去重后仍有 **25** 个协议号未实现，其中 **20** 个是硬阻塞（归类见下方「复审归类」表）；其余 **5** 个已全部归位：**B 类清零**（原「缺数据模型」的号已于第 212 轮按根因登记为硬阻塞族，见下表），只剩 **C 类 5 个（客户端无行为，只能 ack）**。此前审计出的 **A 类 8 个有真实数据源，已在第 191 轮 B1 全部接线**；第 192–211 轮又补完 **44 个 B 类模型**（`315 225 31 120 429 2061 2062 2063 2064 2142 340 1416 1421 531 2143 2144 2145 2146 1857 1858 1859 1412 1640 1820 1351 1961 1962 1963 1964 1965 1966 1967 1968 1969 1970 1971 1972 1973 1974 1975 1976 1977 933 1781`）。其中 S2C 缺口里有 **0 个号属协议不可下发**（两表都没有 resp 类型，encodeResp 直接抛错），剔除后真正的待实现缺口是 **24** 个，可下发口径已下发 **97.2%**。

## 覆盖快照（实测）

| 指标 | 数值 |
| --- | --- |
| C2S 可达 / 已实现 / 缺口 | 1007 / **1002**（99.5%） / 5 |
| S2C 有消费者 / 已下发 / 缺口 | 846 / **822**（97.2%） / 24 |
| S2C 协议不可下发 / 可下发缺口 | 0 / **24**（可下发口径已下发 97.2%） |
| keyed handler 数 | 1065 |
| 字面量下发点数 | 1201 |
| 未实现唯一号（去重） | 25 |
| 已完成 A 类（第 191 轮 B1） | 8 |
| 后续补模型已完成（第 192–211 轮） | 44 |
| 硬阻塞 / B 类需补模型 / C 类无行为 | 20 / 0 / 5 |

> 口径：C2S 可达 = client-hot 源码真实引用（排除 MessageProto.ts）；S2C 有消费者 = 有 netFun/addEvent 注册；已下发 = index.ts 里 `ctx.send(<字面量>)`。明细见 `docs/proto-coverage-hot.md`。
> 空帧口径补注（第 215 → 216 轮）：第 215 轮把 `ctx.ack` 计入下发后 21 个号从缺口转为「已下发」；第 216 轮逐个打开这些空帧背后的 handler，判出 **真实逻辑 16 号 / 设计如此 4 号（726 1869 2124 1955）/ 假完成 1 号（1054 装备合成）**，1054 已改成按 `HechengData.txt` 真扣真发。证据见 `docs/empty-ack-audit.md`。
> 「已下发但不真实」补注（第 217 轮）：覆盖率只统计有没有下发点，不统计下发的内容是否真实。抽查处帮派 BOSS 族：271 只把请求回显（不扣帮派资金/钻石）、272 回显地图 id（不发宝箱）、273 回显 mapId（不校验 weekJXNum、不发 awards、不写 myAwardStatus）、274 硬编码一条 mapId=`m1003` 的假条目（客户端按 mapId 查 `GuildBossData`，真实 mapId 是 fbp001..fbp004，查不到行）、275/276/281 用战力合成伤害；只有 277 真读配置。证据与三选项见 `docs/guildboss-audit.md`。**第 257 轮已闭环**：271/272/273/274 全部改成真状态（server/src/modules/guild/guildboss.ts）——271 真扣帮派资金(cost1)/绑钻(cost2)、272 按 box 成本阶梯发宝箱并累计 lefttimeBox、273 校验本周捐献 weekJXNum>=awardsCondition 且每周只领一次（保持 on=1 以便继续开箱）、274 的 mapId 直接取 GuildBossData.id（fbp001..fbp005，客户端 getData 不再取到 undefined）；探针 tools/check-guildboss.mjs（unit 43 + e2e 27，HOT/OLD 双表全绿）。
> 回显层补注（第 218 轮）：把「响应载荷完全由请求字段拼成、handler 不碰状态」的号自动筛出来（剥注释后 45 个候选），真回显只有 5 个：62 / 271 / 273 / 498 / 500。62 精造继承已按 client-hot JingzaoView 的 S2C_62 语义改成真互换（互换 forgeAttr/forgeScore/lucky/stone + 扣 ConstantData.InheritanceCostBM=500），证据见 `docs/echo-facade-audit.md`；498/500 属充值礼包族（R3 不做）、642 需战斗内核、748 无表无实体。第 219 轮补篇：筛选器漏掉的第 46 个是 402（托管开关）—— handler 把请求值绑到局部变量 v 导致别名逃出 allowlist；服务端没有托管会话（404 的 status 恒 0、store.ts 无运行中字段、bag 7 无产出方），故按客户端语义收紧成只回 1/0。证据见 `docs/echo-facade-audit.md` 第八节。
> 回显层补注（第 220 轮）：别名感知扫描（把 const v = d?.it 类别名并入 allowlist）后候选仍 45 个，但组成变化（removed 62/402、added 541/1012）。461 自动进食道具选择原为回显式假完成（handler 原样回显、登录写死 I0050001、重登必丢），已按 ShopData type=4 的 7 行候选校验改成真落库（store.ts 加 zidongjinshiId、登录读回），非法回 -1 零值非空帧；541 采集因无唯一实例台账按 R5 归档不修。证据见 `docs/echo-scan-alias.md`。
> 假数据清理补注（第 221 轮）：帮派申请列表的伪造行 `DEMO_APPLY`（`g-apply-1`「想入会的旅人」）已删除——新帮派不再天生带假申请；申请列表为空时 250 整帧不发（空 repeated 编码 0 字节会让客户端 GuildManager 读 e.list 抛 TypeError）；251 只批准 world.byId 命中的真实玩家；启动时 sanitizeLegacyGuilds() 清洗老存档并落盘。证据见 `docs/demo-apply-removal.md`。子代理扫描另列出好友链路 13 处伪造点（social.ts 的 DEMO_FRIENDS 与 makeFriend 按 id 末 4 位编造档案、371/375 不读 request.id、377 全空载荷崩客户端），第 223 轮已整条链路重做（见下一条补注）。
> 空载荷补注（第 222 轮）：「code=0 但载荷 0 字节」的帧客户端拿不到 body（`server/src/core/frame.ts` 把 len 写成 0 ⇒ `client-hot/SocketManager.ts` 只在 s>0 时置 body ⇒ NetClient 不解码，回调收到 null），而 protobufjs 里 1064 个响应类型有 **201 个** blank 编码就是 0 字节——「空列表」/「标量取默认值」都无法用 code=0 表达。字面量扫描的 17 处里只有 425 领奖真实可达（`server/src/modules/shared/activity/springdaily.ts:155-171` 的 hyClaim 在无可领档位时返回 ok:true / granted:[] ⇒ 客户端 `client-hot/MeiRiRenWuDlg.ts` 读 e.strs 抛 TypeError），已改为无可领就发 S2C_20 拒绝帧；发送层另挂 EMPTY0 运行时审计（默认只记日志，EMPTY0_GUARD=1 才降级成 -1；ctx.ack 豁免，那是 164 个 ack-only 号的既有语义），**审计又在验收流量里抓出 4 个函数返回型同类点**：983 符文空列表、1911 烤肉随从队伍恒空（每帧 0 字节）、1920 无待领收益、1922 当日买体力 0 次（IntMsg{it:0}），四者客户端都直接解引用 body ⇒ 统一改成「空就 code=-1」。豁免只剩两类：169 / 55「客户端先判 body 或没有消费点」；14 处 `if (!p)` 未登录兜底帧（1164 1837 1838 1832 1793 1141 1148 1149 1152 1155 1159 2091 552 1420）**保留 code=0**——它们现网不可达，但 check-mota / check-bfscene / check-hjzc 等探针专门构造未登录连接断言「code=0 且 d 可解码」，第 222 轮先把它们改成拒绝帧、直接打红 7 项验收后回退（教训：改不可达分支也会打破探针契约）。证据见 `docs/empty-payload-audit.md`。
> 空载荷补注（第 222 轮续）：EMPTY0 运行时审计在验收流量里共命中 12 个号——37 / 46 / 55 / 169 / 944 / 947 / 1141 / 1154 / 1159 / 1161 / 1164 / 1420 / 1912，其中只有 944 / 947 会让客户端解引用 null（`client-hot/HuanJingTiaoZhanDlg.ts` 的 updateTeamData 在 0==t 时直接读 e.players，而空队伍时 pkTeamPayload 的四个 repeated 全空 ⇒ 载荷 0 字节），已改成「空就 code=-1」；其余 10 个是客户端只看 code、没有消费点，或探针刻意构造的未登录兜底。
> 假好友清理补注（第 223 轮）：好友链路不再编造档案——`server/src/modules/social/logic.ts` 从 35 行重写为 89 行，删掉 `DEMO_FRIENDS`（夜风行者 lv12 / 月下独酌 lv23）、`ensureFriends`（首次访问写入存档）、`makeFriend`（按 id 末 4 位编造「玩家xxxx lv1 战力100」）；`server/src/core/store.ts` 删 `FriendRecord` 快照接口，改 `friends?: string[]` + 新增 `blacklist?: string[]`（好友是关系，展示按 id 查 PlayerRecord，查不到就不显示）；371 按 request.id 真写（id=1 只回 type=1「申请已发出」并推 372，id=0 拉黑且幂等）、373 按 intValue 真删（intValue=0 移黑名单 / =1 删好友，只有真删掉才推 354 清聊天行、removed 才 save）、375 同意时双向写好友、374/376/380 只回 -1 保帧（三个号在两版 msgmap 里都没有 C2S 请求类型，移黑名单真实走 373 intValue=0）；377 三列表全空必须 code=-1（空 repeated 编码 0 字节 ⇒ 客户端读 t.LianxiRen 抛 TypeError）；enterRole 惰性清洗老存档的假 id 前缀（f-npc- / f-demo- / g-apply-），上线/下线经 380 广播。验证：`tools/check-social.mjs` 20/20、`tools/probe-friend.mjs` 双端 15 条在 hot/old 两表均 PASS、已进 `tools/acceptance.sh`（套件 101 → 102）。已知缺口：Hot 表的三个申请列表未下发（FRIEND_APPLY 仅在内存，重登看不到自己的申请）、375 只读 strs[0]（客户端批量同意会丢其余 id）。证据见 `docs/p2-social.md`。
> 待拍板问题定案（第 220 轮，R7 授权代理自决）：q7 魔盒随机属性数值口径 → 归档 deferred-external（EquipRandomData 只有属性名+权重、EquipsData 的 random=1 模板 4088 行属性列全空、4.7GB 抓包 0 个随机实例样本，自造数值撞 R5）；q10 战斗内核 → 不立项，combat-replay 保持 deferred-internal 不占轮次；q13 帮派 BOSS → 归档等战斗内核。结论：第 223 轮收尾把本表同步到拍板——magicbox 与 no-resp-type 的 status 改 deferred-external（原先仍写 deferred-internal，属文档漂移），deferred-internal 只剩 combat-replay（第 256 轮更新：combatlog 内核 v0 + 642 战报回放 + 1113 公会 PK 战报 + 1908 烤肉回放全部落地，战斗内核自此是已交付能力而非待立项项；**第 259 轮订正**：逐条复核推翻三条「条件在仓库外」结论，deferred-internal 重新有 3 族——plot-content（1395 真门是 S2C_3.lookPlot + 1392/1393/1394 + jq1001）、tantan（1853 卡在服务端 ItemData.txt 缺 I0120061）、recharge-task（1446/1864 台账已在 recharge.ts，按第 225 轮 P7 口径本应 deferred-internal），详见下方第 259 轮订正补注）；后续轮次只投数据源与外部条件都在仓库内的号（62 / 461 / 1054 这一路）。
> 解禁口径重定义（第 225 轮，P7 卡片按 R8 自批准；用户明确选择「自设计值 + 模拟充值，统一标注本地设计值·非官方还原」）：①充值族（pay-callback 475/478/479/1612/2132-2138、dead-functions 1703/1761、recharge-task 1446/1864）从 out-of-scope 改为 deferred-internal——走本地模拟充值（GM 模拟到账 + recharge_orders 台账，标注未接支付平台），充值口径条件按台账流水真实判定；②forbidden 36 踢下线 → 复用现有 kickSameRole 本服语义、42 跨服请求 → 本服化实现、45 同步解禁；③跨服族（quick3v3 等）改为本服化对局；④归档不变项：i18n-pop 1795 / kefu-code 779（仓库内外部条件，无自设计依据）与 C 类 5 号（183/185/194/50/726/1505 中确认无客户端行为的部分）仅书面归档；⑤所有自设计值必须满足新 R5 三条：仓库内配置可推导 + 写明依据 + 探针可验证闭环，代码统一标注「本地设计值·非官方还原」。归类状态以 Phase 2 落地时逐族回改本生成器为准。
> 第 259 轮订正（据 r258 复核报告 /workspace/.tmp/r258/gap-recheck.md 与 r259 两份取证逐条复核，仅改口径不改号数）：①plot-content 原写「只有 TBCPlotData、无主线对白表」错——PoltData.txt 有 18 行主线对白（10000-10017），真门是 S2C_3.lookPlot 从未下发 + 1392/1393/1394 三个 handler 缺失 + jq1001 无刷怪点，改 deferred-internal；1504 判定「不该发」（客户端收到 0==e.it 会把三图移出副本列表），三图可玩已由 server/src/modules/shared/activity/actfuben.ts 落地（探针 unit 17 + e2e 9 全绿）。②tantan 原写「仓库不含客户端 bundle」错——backups/cache-20261114-after/gamecaches/17946534812492.bin 含 tanXianCost（I0120061,1），真卡点是服务端 ItemData.txt 缺 I0120061，改 deferred-internal。③recharge-task 原写「全仓无充值流水」错——server/src/modules/shared/recharge/recharge.ts 已有 orders 台账与 rcStateOf 累计；且「AprilFoolsGift3Data 不存在」张冠李戴（真实条件表是 AprilFoolsYuanJingData.txt），按第 225 轮 P7 口径本来就该是 deferred-internal，现回改。④1795 文案语义订正为「场景停留上限结算」提示（ScriptFanYiData.txt:2392），仍无触发源 ⇒ 维持 out-of-scope。⑤仍待订正的措辞（下一轮）：197 行号漂移、1501 可解锁 / 1791 应降 deferred-internal、1503 门实体与 1697 缺触发事件的表述。
> 第 260 轮订正（主线剧情战斗 1395 已落地，plot-content 整族 done）：①S2C_3 补 lookPlot（plotDone==2 ? 2 : 1）—— 客户端 LoadingUI/MainManager 判 lookPlot != 1 才进 PlotMainUI，此前从不下发 ⇒ 剧情 UI 永不打开，这是「1395 缺条件」的真正卡点，不是缺对白表；②server/src/modules/shared/task/plot.ts 真读 PoltConstantData.txt（0.99/0.9/0.8/0.6/0.4/0.2 六档血线）与 FubenConfig.boss / MapConfig.inPoints，plotCrossed 用左开右闭区间（cur <= blood < prev）保证同一血线只推一次；③jq1001 刷怪只有 FubenConfig.boss 那一只，落点 = 官方 inPoints(88,43) 沿 +y 偏移 4 格 —— 仓库内没有 jq1001 的官方刷怪点（TuiJianGuaJiData/MonsterPointData/FubenBossConfig 均无该图），偏移量标注「本地设计值·非官方还原」；④1392/1393/1394 在 msgmap 里连 resp 类型都没有 ⇒ 只能用 ctx.ack / ctx.push(id,null) 发空载荷帧（老表 proto/gamepb.proto 连 1395 类型都没有，带载荷的推送会走 encodePush「no message type」兜底被丢弃，旧客户端因此完全不受影响）；⑤1504 维持第 259 轮判定「不该发」；⑥319 补跨图寻路兜底（客户端在主城就发 319 请求 Xs_Bs000001 的落点，本图查不到时回 plotSpawns 坐标，否则 startAutoMoveToMap 走不到剧情图）、血线台账改在 enterMapAt 进出图复位（原先只在 plot 刷怪分支置 1，spawns.json 一旦补键就不复位）、1392 加 plotOverPushed 去重（BOSS respawnSec=0 会重生，二次击杀会二次弹结局框）、1395 加 isHot 门控（旧表无该类型，只推台账不推帧）。探针 tools/check-plot1395.mjs unit 35 + e2e 18（老表 12 条降级断言）全绿，验收 141 → 143 项。
> 第 261 轮订正（TBC 阵亡复活面板 1501/1502、1791/1792 已落地，tbc-relive 整族 done；仅改口径不改号数）：①tbc-relive 原判「无 TBC 前夕副本与世界 Boss 场景实体」错 —— TBC 三图 S_f1019/20/21 第 259 轮已真可玩、世界 Boss 图由 shiJieBossData.mapId 给出 fns005，真门只是「1501/1791 无 handler + 死亡点只推 953」；现由 server/src/modules/tbc/tbcrelive.ts + index.ts 死亡点分流落地，面板与 953 互斥、老表 isHot() 门控下两个都不推，退出号 1502/1792 复用 enterMapAt 的 S2C_201 带 uuid 回包（tools/check-tbcrelive.mjs unit 26/26、e2e hot 11/11 + 老表 8/8）。②1503 的原判「需真实传送门实体」不成立 —— 客户端只用它驱动 menNode.active（C2S_541 已纯回显），真卡点是 CollectData.txt 88 行 mapId/mapPoints/mapPointsicon/referPoints 全为空、没有官方开门时机依据。③1697 的原判「世界 Boss 广播」也不成立 —— 其 payload 客户端在真用（FubenView 当 menId、MTManager 播 mt_chuansongmen），卡点是魔塔副本首领 Mt_LDBS1000001..3 只存在于 MTConstData、MonsterData 无行。两者据实降为 deferred-internal（本地设计值可落地）。④197 行号漂移已订正（190/191/192 现为 index.ts:13630/13640/13645，VocationTalentData 1233 行、TalentOpenData 9 行），并补记唯一含 talentPoint 列的 ShenqiData 走 ShenQiManager 另一套 Map 不能复用。
> 第 262 轮订正（弹珠 1852/1853 落地，tantan 族 done；仅改口径不改号数）：①「AprilFoolsConstData 缺 tanXianCost ⇒ 弹珠页一开就 TypeError」不再成立 —— 新 bundle backups/cache-20261114-after/gamecaches/17946534812492.bin 的 CDN 配置本就含 tanXianCost/tanXianCost10/tanXianFreeCount/doubleProbability/fenLieProbability，本轮在 server/data/config/AprilFoolsConstData.txt 只追加这 5 行（整表替换会把 xunBaoCost 改成 I0120059,1 并打死 check-aprilfools.mjs 的 I0120055 断言）。②1852/1853 是热更表独有消息（老表 req/resp 皆无）⇒ handler 全部 isHot() 门控，老表只回 code 帧不带正文。③1851 从 activities.ts 静态桩（freeCount:3）换成 server/src/modules/shared/activity/tantan.ts 的 tanBody(p) 真台账（p.aft={sum,free,freeDay,leiji,grid}），抽完必须补推 1851 整面板 —— 客户端 freeCount/进度条只由 Msg_1851 更新，不补推则免费按钮长亮可反复点。④官方 RNG 归一/十连保底序列/稀有投放上限仍为 deferred-external（captures 里 1852/1853 样本为 0），本轮实现按表内原 weight + minCount=201 保底 + doubleProbability=0.1，已在 server/src/modules/shared/activity/tantan.ts 文件头标注本地设计值。
> 假完成真实化补注（第 228 轮 Phase 3）：覆盖率全绿只说明有下发点，不说明内容真实。重扫后剩余 12 个候选逐号定性/落地——264+356 删掉硬编码的系统欢迎语，改为本进程真实聊天历史（`server/src/modules/social/chathist.ts`，无历史回 code=-1 让客户端整段跳过，绝不伪造 senderId=sys 的行）；748 年兽捐献按 SpringConstData 真扣 juanXianCost / 真发 juanXianReward 并写 p.spring.nianDonate（每单位 +1% 是本地设计值）；1549-1553 英雄纪元改真存档（p.hjy：抽蛋扣 I0120033、strs 长度恒等于抽的次数、集齐领取写 claimed、兑换扣 I0120034）；1340/1341 回归兑换按 HuiGuiActDHData 真扣真发 + p.hgAct.dh 台账；2042/2044 巅峰榜按 rcStateOf(p.recharge).total 判进度并真发 SpringHuodongTaskData.awards，2047 领 SpringLiBaoData.dailyGift（hd_costgold 无累消台账 ⇒ 恒 0 标 unwired）；314 扫荡真结算（server/data/fuben.json 真表 + 315 次数账本，禁止走 fubenRewards() 的 I0050001x3 兜底；客户端 FubenSweepDlg 在发行包里无打开点 ⇒ 只算协议补全）；188 快捷栏改为 p.skillQuick 真台账（客户端上传整栏快照、登录载荷 tag11 回放，旧实现硬编码 skillId=10004 会顶掉玩家第 0 格）。仍归档不动：642 竞技场战报需战斗内核（CombatLog 无生产方）、2053 投掷次数与 321 副本时长在仓库内无数据源、493 属充值礼包族、170 出售行情无 sellPrice 列。

> 第 263 轮订正（传送门 1503 / 魔塔 1697 落地，gate-boss 族 done；号数 31→29）：①1503 与 1697 都不需要「新场景实体」—— 1503 客户端只做 menId=i.str + menNode.active=!0，1697 的 payload 就是门要挂的图 id（MTConstData.huodongfuben = S_f1022），原「Mt_LDBS1000001..3 在 MonsterData 无行」与 1697 无关。②1503 的开门时机在官方配置里仍无依据（CollectData 的 mapId/referPoints/mapPoints/mapPointsicon 87 行全空）⇒ 取「进 TBC 活动图后随 spawnForMap 推送」= 本地设计值·非官方还原，已逐条写进 server/src/modules/tbc/tbcgate.ts 文件头。③542 的召唤首领 = TBCConstData.huodongCopyMapBossId（Hd_tbc0000501）去末两位命中 MonsterData 的 Hd_tbc00005（2/2 样本成立，定性「官方锚点 + 本地推导」）；坐标 = MapConfig.inPoints（官方 12,115）+ GATE_BOSS_OFFSET_Y=4（本地设计值）；respawnSec 必须 >0，0 会被重生定时器当场复活。④541 从「非空即成功」收紧为「CollectData 里真有该 id」，连带把 tools/check-copy-scene.mjs 的 Bs2001001 断言改成 intValue=0（未收录的采集 id 不再伪造成功）。⑤注意 TBCConstData.huodongfuben 是三个 TBC 活动图（S_f1019,S_f1020,S_f1021），MTConstData.huodongfuben 才是 S_f1022，两者同名不同表，不许混用（actfuben.ts 读前者、mota.ts 的 mtGateFubenMapId 读后者）。
> 第 264 轮订正（源晶累充礼包 1446/1864 落地，recharge-task 族 done；号数 29→27；并据 ext-review 校准六族措辞）：①recharge-task 不再 deferred-internal —— server/src/modules/shared/recharge/yuanjing.ts（322 行）真读 ElevenGift3Data.txt / AprilFoolsYuanJingData.txt 两表各 16 行，条件判定接 recharge 台账 rcStateOf(p.recharge).total（C2S_476 真扣真记 ⇒ total 真实可达），1448/1856 快照换真台账、1447/1865 真校验真发奖、领取后推单行 1446/1864；探针 unit 49/49 + e2e hot 20/20 + 老表 3/3。②no-resp-type 改 done：1304 的 handler 与发送点都已是 code 帧（index.ts:7854-7865 / :16467），缺的只是 proto/hot/msgmap.json 的 resp 类型声明，而该文件由 tools/gen_proto.mjs 从客户端 gamepb.js 反生成、禁止手改，空帧走 ctx.ack 不经 encodeResp ⇒ 不阻塞；本族保留动态 noresp 口径作探测器。③magicbox 归档理由升级为「官方同样缺数值」：官方 EquipRandomData.txt 681,048B / 4,536 行也只有属性名+权重，631 个 isRandomAttr:1 抓包样本全是 random=0 的配置回放（E02010001 与 EquipsData 固定值逐字一致），全仓无装备实例 random 赋值 ⇒ 模型在（store.ts:710）、生产者不在。④nianshou 订正「无战斗实体」：tbc.ts:510 tbcNianPayload / :566 tbcNianKill / index.ts:4009 replyNianShou 都在，真缺 NianShouData 掉落表与逐场伤害台账。⑤forbidden 收窄：43 在两版 msgmap 均无条目、CrossRequest 系列 0 命中；45 已无任何发送点（HaredInfo / isLocalTest 均 0 命中）⇒ 从 ids 移出、按归档不发处理。⑥skill-runtime / talent-point / team-wish 校准：118 的消费端 charstate.ts:485 csDragonSkillPath 已存在（缺飞行路径产生源）；天赋三件套真实行号是 index.ts:13704/13714/13719（旧记 13630 系漂移 74 行）；团本许愿在官方两版包里 fubenZhuFuData.txt 同样 124B / 0 数据行，且 TeamFubenWishPreDlg 读 e.maxRevive 无 null 守卫。⑦待补一轮（dead-functions 改 deferred-internal）：1703/1761 的条件表 MTLeiChongData.txt / LabourDayGift3Data.txt 都在仓库，恒 false 的真因是 mt.ts:175 读错表（LeiChongData）、:547 用 row.awardId 且 list 为空、:566 无条件失败，labourday.ts:476-478 同理；当前 1705 面板会因 list[0].it2 未定义而 TypeError。
> 第 265 轮订正（累充礼包四族统一引擎，dead-functions 族 done；号数 27→25，deferred-internal 清零）：①1703/1761 不再是「两个恒失败领取函数」—— 真因是接线错位而非缺支付流水：mt.ts 旧实现读的是 LeiChongData（列 awardId|huodongId|awards|dayNum，另一套表），下发 a001..a006 这类非 gift3 id，客户端 MTGiftDlg 拿它反查 MTLeiChongData 取不到行；gift3 真表是 MTLeiChongData.txt（与 ElevenGift3Data / AprilFoolsYuanJingData / LabourDayGift3Data 结构完全同构，各 16 行 = 15 累充档 + 1 循环档）。②server/src/modules/shared/recharge/yuanjing.ts 的引擎扩到四族（eve/apr/mt/ld），parseRow 改成通用位次法：键名含 Loop 即循环档（pars 末位 = 步长、倒数第二位 = 上限），否则累充档（pars 末位 = 门槛元数），因此 F_YuanjingRecharge / F_HdYuanjingRecharge / F_MtYuanjingRecharge / f_NewYuanjingRecharge 四类键名与四类 Loop 键名全部无需特判；台账 shape 扩成 p.yj.{eve,apr,mt,ld}。③mt.ts 的 mtGift3Rows 改读 MTLeiChongData，mtGift3Entry/mtGift3Payload/mtGift3One/mtGift3Claim 与 labourday.ts 的 gift3 四函数全部委托 yuanjing（保持导出签名，内部走 yjTaskRowOf/yjSnapshot/yjClaim），无自留台账。④index.ts：1705/1763 快照改传 ctx.player；1704/1762 按 1447 模板重写（isHot 门控 → yjClaim → b4Commit → world.save → 回执 → push 单行 1703/1761）；476 充值成功后除 1448/1856 外追加推 1705/1763 全量帧（漏了这一步会让领取成功但面板红点不刷新，探针首跑即抓到）。⑤探针 tools/check-gift3.mjs：unit 40/40 + e2e hot 21/21 + 老表 3/3；同时修两处既有断言 —— check-mt 的 1703 id 从 row.awardId 改 row.id（并新增「id 为纯数字 1..16」与「未知档失败」），check-labourday 的 1762 断言改为按服务端刚给的 status 分支（累计充值 total 是存档级状态，前面探针与复跑都会改变它，写死 code=-1 会假红）。
## 复审归类（第 213 轮：10 族 / 20 个唯一号）

| 归类 | 族数 | 号数（含跨族重复） | 含义 |
| --- | --- | --- | --- |
| 用户明确不做 / 纪律禁止（`out-of-scope`） | 2 | 2 | 无真实数据源或纪律禁止：无来源的运营弹窗/客服码（779/1795）、1703/1761 已于第 265 轮真接通（dead-functions 族 done）；充值族与 36 已于第 226 轮解禁，967 已于第 229 轮本服化落地（done）；42/43/45 仍属 deferred-external |
| 条件在仓库外（`deferred-external`） | 5 | 16 | 缺官方配置表/玩法实体/客户端常量/真机双开条件，拿到条件即可开工 |
| 条件在仓库内、后续可做（`deferred-internal`） | 0 | 0 | 数据源与客户端契约都在仓库，阻塞点是内部模型改造或多轮工程 |
| C 类无行为号（`out-of-scope`） | — | 5 | 客户端不发该号，ack 即正确；按口径②纪律禁止，归入 `out-of-scope` |

> 口径来历：用户 2026-11-20 指令——不为覆盖率编造数据；第 225 轮 P7（R8 自批准）解禁充值族为「本地模拟充值 + 自设计值统一标注」，第 226 轮 36 顶号通知落地、42/43/45 由 out-of-scope 改判 deferred-external（缺跨服第二会话架构）；第 229 轮按用户批准的 P7/R4 补 967 本服化（combatlog.ts，逐帧载荷属本地设计值·非官方还原）。C 类无行为号仍按 C 类口径不投入；标记口径经用户复核确认为三类（`out-of-scope` / `deferred-internal` / `deferred-external`），C 类归入 `out-of-scope`。归类写进 `tools/roadmap.mjs` 的 `status`/`basis` 字段，重生成后本表与各节同步。

## 硬阻塞族（10 族 / 20 个唯一号）

| 族 | 归类 | 唯一号 | C2S 命中 | S2C 命中 | 缺什么 |
| --- | --- | --- | --- | --- | --- |
| [魔盒转化/腐化（MagicBox 族）无存储模型](github-issues/01-magicbox.md) | 条件在仓库外 | 3 | 3 | 3 | 等官方随机属性数值规则（或含随机实例的服务端抓包样本）到位；在此之前不为覆盖率编造数值。解锁后按 docs/magicbox-implementation-proposal.md 分两期：实例模型 → 四号接线。 |
| [充值族（平台回调缺位 → 本地模拟充值已解禁）](github-issues/02-pay-callback.md) | 已解除 | 11 | 0 | 1 | 一个可信订单来源：接平台服务端回调（需商户号与回调地址），或做仅测试环境的「模拟到账」开关（必须标注非生产）。 |
| [年兽结算缺事件源（751）](github-issues/03-nianshou.md) | 条件在仓库外 | 1 | 0 | 1 | 年兽玩法本体（刷怪/伤害累计/结算触发点），或明确放弃该玩法。 |
| [跨服/顶号族（36 已解禁；42/43 需跨服链路；45 归档）](github-issues/04-forbidden.md) | 条件在仓库外 | 3 | 0 | 2 | 42/43 需跨服第二会话架构（独立 KU_PORT 监听 + 单次票据 + 回迁协议 43），属于多轮工程；在此之前只保留 tools/check-cross42-guard.mjs 守卫，绝不发 code=0 + 空 address 那种会让客户端永久卡 _connected_kuafu 的帧。 |
| [技能运行时改造无发放源（114–122 七号）](github-issues/05-skill-runtime.md) | 条件在仓库外 | 7 | 0 | 7 | 技能改造系统本体：改造道具或天赋来源 + 改造效果表 + 玩家改造记录（吟唱缩短/消耗改变/CD 重置/无视条件/无视血量），以及龙技能的路径数据。 |
| [职业天赋点缺台账与学习协议（197）](github-issues/06-talent-point.md) | 已解除 | 1 | 0 | 1 | 天赋点来源与天赋学习台账（已学节点 + 已用点数），并把 190/191/192 从回显改成真校验。 |
| [主线剧情战斗 1395 触发链（S2C_3.lookPlot + 血线 1395 + 1392/1393；1504 判定不该发）](github-issues/07-plot-content.md) | 已解除 | 2 | 0 | 1 | 第 260 轮已落地：①S2C_3 补 lookPlot（plotDone==2 ? 2 : 1）；②plotPushOnHp 用左开右闭区间推 1395 并自带去重（ctx.plotRate），只推客户端认的 10009/10010/10011；③BOSS 死亡推 1392、补 1393（置 plotDone=2）/1394（空 ack）；④jq1001 刷怪走 server/src/modules/shared/task/plot.ts 的 plotSpawns（FubenConfig.boss 官方 id + MapConfig.inPoints 官方落点，+y 偏移为本地设计值）。 |
| [通用 i18n 弹窗无配置源（1795）](github-issues/08-i18n-pop.md) | 用户明确不做 | 1 | 0 | 1 | 该弹窗的真实触发场景（运营公告表 / 活动开启提示 / 系统维护通知等）。 |
| [团本许愿配置表 0 数据行（724 725）](github-issues/09-team-wish.md) | 条件在仓库外 | 2 | 2 | 1 | 团本许愿的真实配置（可许愿的 Boss/掉落池与许愿次数规则），或确认该玩法不在本版本开放。 |
| [客服码弹窗无触发源（779）](github-issues/10-kefu-code.md) | 用户明确不做 | 1 | 0 | 1 | 客服码的真实来源（工单系统对接或运营下发的码表）。 |

已解除的族（号全部实现，不再计入上表）：宝石系统（BaoShi 族）无服务端存储模型（16 号）、空帧型 S2C 缺 resp 类型（1304 已闭环，保留作自动探测器）（0 号）、公会龙（GuildLong）缺伤害台账（2 号）、战斗回放/战报存储（1113 公会 PK + 1908 烤肉回放）（1 号）、两个领取函数恒失败（1703 / 1761，第 265 轮已真接通）（2 号）、跨服 3v3 快速挑战战斗日志（967，本服化落地）（1 号）、团本通行证 2147/2148/2149（战备积分族）（2 号）、TBC 活动图 / 世界 Boss 图阵亡复活面板（1501/1502、1791/1792）（2 号）、传送门 1503 与魔塔传送门广播 1697（含 542 采集召唤首领、541 采集判定收紧）（2 号）、弹珠抽奖与累计档（1852、1853，1851 换真台账）（2 号）、充值类任务缺支付流水（1446、1864）（2 号）；实现记录见下文「已完成 B 类补模型」。

### 魔盒转化/腐化（MagicBox 族）无存储模型

- 缺口号：`1291 1292 1303`（C2S 3 个 / S2C 3 个）
- 归类：**条件在仓库外**。第 220 轮 R7 授权自决 q7 魔盒数值口径 → 归档 deferred-external：EquipRandomData.txt 4089 行只有属性名+权重（mainAttrName_0..3 / specificName / appAttrName，无任何数值），EquipsData.txt 的 random=1 模板 4088 行属性列全空，677 个抓包文件 4.7GB 扫到 0 个随机实例样本——数值规则既不在仓库也不在线上流量，自造数值撞 R5。第 213 轮产出实现建议文档 docs/magicbox-implementation-proposal.md；第 214 轮落地第一期地基（server/src/core/equiprandom.ts 加载器 + ItemRecord.random/fuhua + itemInfoOf 实例优先，覆盖率数字不变），但四号接线无真实数值可算，维持归档。1304 另缺 resp 类型，与 no-resp-type 族同源。**第 226 轮：1304（清腐化）已真实化并从本族移出** —— 客户端只读 code 不读 body，消耗可直接由 EquipsStageData 的 jinghua/fuhua 列推导（真实扣费后才删 fuhua 标记），不依赖缺失的随机属性数值；剩下 1291/1292/1303 仍然等数值口径。**第 264 轮复核：这条口径在官方侧同样成立** —— 官方 EquipRandomData.txt（681,048B / 4,536 数据行）也只给属性名+权重、无数值列；631 个 isRandomAttr:1 抓包样本逐条比对全是 random=0 的配置回放（E02010001 与 EquipsData 固定值逐字一致）；全仓搜「装备实例 random 赋值语句」0 命中 ⇒ 随机属性「模型在（store.ts:710）、生产者不在」。归档理由因此从「本仓缺数值」升级为「官方包与线上样本都没有数值」，自造数值仍撞 R5。
- 为什么现在做不了：1291/1292 是装备转化、1303/1304 是腐化，都需要「转化产物表 + 玩家转化记录」；服务端两者都没有，§6 既定阻塞项。
- 解锁条件：等官方随机属性数值规则（或含随机实例的服务端抓包样本）到位；在此之前不为覆盖率编造数值。解锁后按 docs/magicbox-implementation-proposal.md 分两期：实例模型 → 四号接线。
- 解锁后：解锁剩余 3 个 C2S（1291/1292/1303）；1304 已于第 226 轮解锁（ack 无 body，客户端只读 code）。

### 充值族（平台回调缺位 → 本地模拟充值已解禁）

- 缺口号：`475 478 479 1612 2132 2133 2134 2135 2136 2137 2138`（C2S 0 个 / S2C 1 个）
- 归类：**已解除**。**已解除（第 226/227 轮，项目卡 P7：用户 2026-11-20 授权把「充值一律不做」改成「本地模拟充值」）**。原口径「用户口径①：充值相关一律不做」已被 P7 取代：不接任何支付平台、不生成可进支付 SDK 的订单号，只做「玩家用自己的代金券 99999 / 源晶 11003 兑换 → 服务端真扣真发 → 落真实台账」的闭环，每单带机器可读标记 sim=1 = 本地设计值·非官方还原（docs/status.md 第 226/227 轮有完整口径与诚实边界）。落地：server/src/modules/shared/recharge/recharge.ts（476 下单真扣 + 477/1611 领槽 + 2131/2132 充值签到 + 2137/2138 累计 + 2133/2134 礼包 + 2135 版本标记），接线 server/src/index.ts，探针 check-recharge-unit/e2e + check-gift2133-unit/e2e 全绿。仍未做且不属于本族：真实支付回调、广告补签/翻倍（无广告 SDK）、跨服充值同步、平台订单核对、VIP 体系（不在仓库）。
- 为什么现在做不了：充值成功由客户端平台 SDK（微信/支付宝/AppStore）回调，本服收不到任何「订单已支付」事件；没有该事件，充值面板的已领取/已到账状态无法真实迁移。
- 解锁条件：一个可信订单来源：接平台服务端回调（需商户号与回调地址），或做仅测试环境的「模拟到账」开关（必须标注非生产）。
- 解锁后：475/478/479/1612 首充与累充面板、2131-2138 充值签到/礼包/累计的 S2C 均已按本地模拟台账下发；2133/2134 礼包第一/二页真扣真发，第三页因客户端取值键错配恒空。

### 年兽结算缺事件源（751）

- 缺口号：`751`（C2S 0 个 / S2C 1 个）
- 归类：**条件在仓库外**。缺的是掉落表与逐场台账，不是战斗实体：server/data/config 无 NianShou/年兽表（只有 HalfYear*/NewYear* 活动表）。**第 264 轮复核订正**：年兽战斗实体其实存在（server/src/modules/tbc/tbc.ts:510 tbcNianPayload 按参与人数合成血量、tbc.ts:566 tbcNianKill 记击杀、index.ts:4009-4011 replyNianShou 回包），结算构造器 server/src/modules/fuben_room/fubenpush.ts:443 fpNianShouSettle 也已就绪；真正缺的是 NianShouData 掉落表与「逐场伤害/击杀」台账（现只有全局计数）。
- 为什么现在做不了：751 是年兽结算帧，需要本场年兽伤害、掉落、关闭时间三个真实量；服务端有战斗实体与全局计数，但没有 NianShouData 掉落表，也没有「本场」伤害/击杀的分场台账，硬造等于编数据。
- 解锁条件：年兽玩法本体（刷怪/伤害累计/结算触发点），或明确放弃该玩法。
- 解锁后：解锁 751；构造器 fpNianShouSettle 已就绪，只差事件源。

### 跨服/顶号族（36 已解禁；42/43 需跨服链路；45 归档）

- 缺口号：`42 43 45`（C2S 0 个 / S2C 2 个）
- 归类：**条件在仓库外**。第 226 轮拆分：36 已真实化（顶号通知，复用既有 kickSameRole）；42/43 跨服请求需第二 socket 换轨与独立监听，判定 deferred-external 并加静态守卫；45 归档（唯一行为是 isLocalTest 里一行 warn）。
- 为什么现在做不了：36 已于第 226 轮落地：server/src/core/multiplayer.ts 的 kickSameRole 在 announceLeave 之前 emit(q, 36, { it: 2 })，客户端 NetClient 的 netFun[S2C_36] 收 it=2 自行断线并关重连（服务端不主动 ws.close，强关会走意外断线分支触发 doReconnect）；探针 tools/check-kick36-unit.mjs 7 条断言。42 仍是跨服请求 CrossRequest{tchToken,address,port}（没有 it 字段）：客户端只有 code==0 且 body!=null 才 destroyInstance + connectKuaFu，一旦连通会把全部流量切到 kua socket ⇒ 必须实现一个完整可玩的第二会话（票据单次消费 + TTL + 绑 playerId），且不能把 kua 地址指向主端口（会被 kickSameRole 踢自己）。三条高危：36 与 kua 互斥（onSocketConnectClosed(2) 会销毁两条 socket）、ctx 闭包捕获局部 ws、同 player 两 ctx 会被算两个在线。**第 264 轮复核订正**：43（回迁请求）在两版 msgmap 里都没有条目，全仓搜 CrossRequest / KU_PORT / kuaSocket 三关键字 0 命中（42 的 request 类型只存在于 proto 定义）；45 的旧说法「唯一行为是 isLocalTest 里一行 warn」与代码不符 —— 全仓搜 HaredInfo / isLocalTest 同样 0 命中，已无任何发送点 ⇒ 45 按「已无发送点 · 归档不发」处理（保留在 ids 里登记，不投入实装，也不该被当成待实现项）。
- 解锁条件：42/43 需跨服第二会话架构（独立 KU_PORT 监听 + 单次票据 + 回迁协议 43），属于多轮工程；在此之前只保留 tools/check-cross42-guard.mjs 守卫，绝不发 code=0 + 空 address 那种会让客户端永久卡 _connected_kuafu 的帧。
- 解锁后：36 已解锁（见上）；42/43 解锁跨服 3v3 与跨服战报链路。

### 技能运行时改造无发放源（114–122 七号）

- 缺口号：`114 115 116 117 118 119 122`（C2S 0 个 / S2C 7 个）
- 归类：**条件在仓库外**。服务端与配置无来源：singChange / expendChange / ignoreCondition / ignoreHP 在 server/src 与 server/data/config 全 0 命中（本轮复核），118 还需龙骑路径几何。
- 为什么现在做不了：客户端 NetClient 把这七号分别接到 onSingAttrChanged（114 吟唱）、resetCd（115 批量重置 CD）、onExpendChanged（116 消耗）、onCDChanged（117 冷却变更）、onDragonSkillPath（118 龙技能路径 PathReq）、onIgnoreCondition（119 无视条件）、onIgnoreHP（122 无视血量）。服务端与配置侧**没有任何产生这些状态的来源**：server/src/*.ts 与 server/data/config 里 singChange / expendChange / ignoreCondition / ignoreHP 全部 0 命中（grep 实测），skillcd.ts 的台账只有单技能剩余毫秒，没有 115 的批量重置语义；118 的消费端已具备——第 264 轮复核发现 server/src/modules/gm/charstate.ts:485 的 csDragonSkillPath 已存在（PathReq 形状校验，目前只有 tools/check-charstate.mjs 调用），缺的是「谁在什么时候飞」这个产生源，本服无龙骑飞行玩法。
- 解锁条件：技能改造系统本体：改造道具或天赋来源 + 改造效果表 + 玩家改造记录（吟唱缩短/消耗改变/CD 重置/无视条件/无视血量），以及龙技能的路径数据。
- 解锁后：解锁 7 个 S2C 下发点；在此之前这 7 号保持沉默即正确（客户端消费处都有 t&& 守卫，不发不会崩）。

### 职业天赋点缺台账与学习协议（197）

- 缺口号：`197`（C2S 0 个 / S2C 1 个）
- 归类：**已解除**。**r322 Stage 2 已落地**：server/src/modules/skill_talent/talent.ts（点数曲线 + 加点六类校验 + 重置计费）+ server/src/modules/skill_talent/skillup.ts（SkillData 逐级计费）；190/191/192 从「原样回显」改成真校验真落库（191 = 加点入口、192 = 重置扣费、190 = 方案切换），S2C_4 tag14/15 与 20013 真下发，门禁 tools/check-talent.mjs unit 25/25 + e2e 16/16（含杀端重登 tag15 持久）。旧记录依据（「net_talent_point 零命中 + 三 handler 全回显」）已随之失效。
- 为什么现在做不了：S2C_197 是 TalentManager.updateExtraTalent：把 {it1:职业, it2:额外点数} 写进 vocationExtraTalentPoint（it3 非 0 走 TBC 那套）。服务端有 C2S_190/191/192 天赋三件套 handler，但三个 handler 都是**原样回显**（index.ts:13704/13714/13719，注释写明是为了让客户端面板不崩；第 264 轮复核：旧记的 13630/13640/13645 已漂移 74 行），PlayerRecord 里没有天赋点字段，playerview.ts:141 的 talentPoint: 0 是 SkillMsg 里逐技能字段、与 197 无关；也没有「学习/重置天赋」的 C2S。唯一含 talentPoint 列的 ShenqiData/ShenqiPiFuData 走 ShenQiManager 另一套 Map（shenqi.ts:465-471 不读该列），不能复用。
- 解锁条件：天赋点来源与天赋学习台账（已学节点 + 已用点数），并把 190/191/192 从回显改成真校验。
- 解锁后：已交付：点数 = 等级×1（inferred）+ GM addtalent；台账 PlayerRecord.talents/talentIndex/talentExtra；S2C_197 仍按「额外点数」语义不发（本地无额外来源），但 20013 已下发真实总点数，天赋面板可加点/可重置/可重登恢复。

### 主线剧情战斗 1395 触发链（S2C_3.lookPlot + 血线 1395 + 1392/1393；1504 判定不该发）

- 缺口号：`1395 1504`（C2S 0 个 / S2C 1 个）
- 归类：**已解除**。第 260 轮已全部落地（server/src/modules/shared/task/plot.ts + index.ts 接线 + tools/check-plot1395.mjs unit 35/35、e2e hot 18/18 + 老表 12/12）：S2C_3 补 lookPlot、jq1001 刷剧本 BOSS、扣血点按 0.6/0.4/0.2 推 1395、BOSS 死推 1392、1393/1394 回 ack。第 259 轮复核推翻原判：server/data/config/PoltData.txt 有 18 行真实主线对白（id 10000-10017，列 id|headIcon|name|stage|text|sound|bgImg|playTime|isSkip），真门是 S2C_3.lookPlot 从未下发 + 1392/1393/1394 三个 handler 缺失 + jq1001 无刷怪点；1504 反而判定「不该发」。
- 为什么现在做不了：S2C_1395 是 PlotMainUI.showFightDialogue2(e.str)，只认 "10009"/"10010"/"10011" 三个字符串（对应 PoltConstantData 的 60%/40%/20% 血线对白），其它值静默丢弃；前置门是 S2C_3.lookPlot=1（gamepb.proto:75 int32 lookPlot=19），而 server/src/index.ts 的 ctx.send(3,...) 没有该字段（grep lookPlot server/src 命中 0）⇒ PlotMainUI 永不打开；剧本 BOSS 图 jq1001 既不匹配 isDungeonMap(/^f[0-9]+/) 也不在 spawns.json ⇒ 进图 0 怪。1504 侧：客户端 TBCEveManager 收 0==e.it 会调 addHuoDongFuBen() 给三图生成 [id,0,0]，FubenMeetingView.checkFuBenTime 的 (n>=i[1]||n<i[2]) 恒真 ⇒ 三图被移出副本列表；不发 1504 时三图本来就能显示 ⇒ 第 259 轮改走「让三图真可玩」（server/src/modules/shared/activity/actfuben.ts，探针 17+9 断言全绿）。
- 解锁条件：第 260 轮已落地：①S2C_3 补 lookPlot（plotDone==2 ? 2 : 1）；②plotPushOnHp 用左开右闭区间推 1395 并自带去重（ctx.plotRate），只推客户端认的 10009/10010/10011；③BOSS 死亡推 1392、补 1393（置 plotDone=2）/1394（空 ack）；④jq1001 刷怪走 server/src/modules/shared/task/plot.ts 的 plotSpawns（FubenConfig.boss 官方 id + MapConfig.inPoints 官方落点，+y 偏移为本地设计值）。
- 解锁后：解锁 1395 剧情战斗对白；1504 不再实现（实现即关功能，见 why）。

### 通用 i18n 弹窗无配置源（1795）

- 缺口号：`1795`（C2S 0 个 / S2C 1 个）
- 归类：**用户明确不做**。文案 SCRIPTFANYI002475 在 ScriptFanYiData 里，但仓库没有任何触发场景配置；给字符串等于编造运营动作（口径③）。
- 为什么现在做不了：S2C_1795 在客户端是 showPop(formatStr(getText("SCRIPTFANYI002475"), t.str))——纯文案弹窗，t.str 由服务端给。第 259 轮订正文案语义：SCRIPTFANYI002475 = "您在场景中的停留时间已达上限<br/>本次造成伤害：%s"（ScriptFanYiData.txt:2392），是**场景停留上限结算**提示，不是运营公告；但仓库仍没有任何「该上限何时触发」的配置或状态源（服务端场景层没有停留计时结算），给字符串等于编造结算动作。
- 解锁条件：该弹窗的真实触发场景（运营公告表 / 活动开启提示 / 系统维护通知等）。
- 解锁后：解锁 1795；在此之前保持沉默。

### 团本许愿配置表 0 数据行（724 725）

- 缺口号：`724 725`（C2S 2 个 / S2C 1 个）
- 归类：**条件在仓库外**。fubenZhuFuData.txt 只有表头 1 行、0 条数据（本轮已核）；**第 264 轮升级证据**：官方两版包内的 fubenZhuFuData.txt 均 124B / 2 行 = 0 数据行，不是本仓抄漏；无其它同义许愿表。第 220 轮补入 725（原被误记为 C 类无客户端行为，实测 TeamFubenWishDlg.onUpLvBtn() 真实发 C2S_725），与 724 同一张表阻塞。
- 为什么现在做不了：TeamFubenWishDlg 的 S2C_724 要下发许愿列表（e.list），但 server/data/config/fubenZhuFuData.txt 只有表头 1 行、**0 条数据**（官方包同样空）；更硬的一层：client-hot/TeamFubenWishPreDlg.ts 读 `e.maxRevive` **无 null 守卫**，表空时客户端先 TypeError，724 根本发不出去；仓库也没有其它许愿/祝福表（NewYearZhuFuData/QingRenZhuFuData 是春节/情人节的祝福语，语义不同）。
- 解锁条件：团本许愿的真实配置（可许愿的 Boss/掉落池与许愿次数规则），或确认该玩法不在本版本开放。
- 解锁后：解锁 724 与对应 C2S 许愿动作。

### 客服码弹窗无触发源（779）

- 缺口号：`779`（C2S 0 个 / S2C 1 个）
- 归类：**用户明确不做**。本服没有工单系统与客服码生成规则；编造客服码违反口径③。
- 为什么现在做不了：RedPointManager 收到 S2C_779 后 showDlg(LianXiCodeDlg, code)——这是客服联系码/工单码弹窗，码由服务端给。本服没有工单系统、没有客服码生成规则，也没有任何触发该弹窗的运营配置；编一个码只会让玩家看到无效信息。
- 解锁条件：客服码的真实来源（工单系统对接或运营下发的码表）。
- 解锁后：解锁 779；在此之前保持沉默。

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

## 待补模型（B 类，0 号）

无。原 B 类号已按根因登记进上表硬阻塞族：技能运行时改造、天赋点、TBC 复活/传送门/剧情、i18n 弹窗、弹珠常量、团本许愿、客服码、充值流水。每族的「为什么做不了 / 解锁条件 / 解锁后」见对应小节与 `docs/github-issues/` 草稿。

## 无客户端行为（C 类，5 号）

| 客户端族 | 号数 | 号 |
| --- | --- | --- |
| NetClient.ts | 3 | `183 185 194` |
| TeamFubenManager.ts | 1 | `50` |
| TBCEveManager.ts | 1 | `1505` |

C 类客户端 `netFun` 是空函数或只 log，接了对玩家零收益；若要清覆盖率，只能按号回空 ack 并标记 ack-only，不计入功能实现。

## 建议分批（只覆盖 B 类，每批 <=12 号，整族优先）

无。B 类已清零，剩余缺口全部归属硬阻塞族——它们按三类口径分属 out-of-scope / deferred-external / deferred-internal（见上方归类表）；除 out-of-scope 外，拿到条件（充值流水、客户端常量、内容实体、配置列）后按族开工即可。

## 非协议未完成（不靠加 handler 解决）

| 事项 | 现状 | 谁来做 |
| --- | --- | --- |
| [真机双开人工验收](github-issues/11-device-dual-login.md)（HANDOVER §6 阻塞 3） | 热更补丁已部署 PASS 并保留，等人工双开 | **用户** |
| 只读占位转真实现 | 大量历史号只回只读占位（无存档、无发物、无结算），逐条诚实边界见 `docs/final-acceptance.md` | agent（工程量大） |
| 官方私有数据 3 类 | 掉落池概率 / 刷怪坐标 / 玩家经验曲线，只能拟合 | agent |

## 门禁命令速查

```bash
node tools/check-coverage-hot.mjs                            # 期望 COVERAGE_GATE_GREEN
node tools/check-proto-compat-full.mjs                        # 期望 PROTO_COMPAT_FULL_OK
bash tools/regress.sh                                         # 默认表全量回归 40/0（需先起 9100）
HOT_PORT=9100 OLD_PORT=19100 bash tools/acceptance.sh          # 完整八步 189 项
bash tools/run-official-replay-all.sh                          # 官服四样本回放（s1/1948/relogin/1902，各自隔离端口）
node tools/coverage-hot.mjs --md docs/proto-coverage-hot.md    # 再生覆盖率文档
node tools/roadmap.mjs                                        # 再生本文件与 issue 草稿
```

## 历史在哪里看

- 逐轮决定与数字：`docs/final-acceptance.md`（每轮一节，含决定性数字与诚实边界）
- 交接：`docs/HANDOVER-next.md`（接手先读首部最新状态）
- 进度表：`docs/p2-progress.md`、`docs/status.md`
- 协议覆盖明细：`docs/proto-coverage-hot.md`（生成物）

