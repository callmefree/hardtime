# 5 人可玩性体检（Batch 11A / r347）

> 目的：回答用户 2026-12-05 定的目标——**约 5 个人的小群能不能稳定一起玩**。本批**只诊断**，不改 `server/src`。
> 跨服 42/43、`isHot`、OLD 协议表均为冻结项，未触碰（`teamfbactivity.ts` 已于 r348 Batch 11B 判定为孤儿占位并删除）。
>
> **一句话结论**：5 人「登录→同场景→聊天→好友→组队房间→进本→战斗→掉落→结算→公会 boss→竞技场互打→重启存档」这条主链路是通的（128 项检查 **106 ok / 9 partial / 13 broken**）；真正卡住「一起玩」的是 4 件事：**拍卖可被越权拿走别人的货、副本 310/312 匹配申请没回包、公会三条权限没校验、玩家间交易/邮件寄送根本不存在**。

## 0. 口径与环境

- **5 个号**：`test1`（`pmwfpcy8646b`，基线档 lv149）+ `test2..test5`（`pm5t2..pm5t5`，由 test1 克隆：同图 `m1001`、同等级、背包 uuid 加 `-pN` 后缀避免跨号冲突）。
- **隔离服**：9360–9368，每个场景**独立端口 + 独立 world 副本 + 独立 TRAFFIC_LOG**，HOT 表（1.0.486）。产物 `/workspace/.tmp/b11a/mp5/<场景>/{report.json,report.md,server.log,traffic.jsonl}`。
- **复跑**：`node tools/mp5/run.mjs`（全部）或 `node tools/mp5/run.mjs --only s5`；场景模块在 `tools/mp5/scenarios/`，底座在 `tools/mp5/lib.mjs`，5 号预置 `tools/mp5/seed5.mjs`。不接入 189 验收。
- **状态口径**：`ok` = 5 人链路真实可用；`partial` = 能走通但有明确缺口；`broken` = 关键一步不可用，或会破坏其他玩家的数据。
- **诚实边界**：副本战斗用 GM `setatk,99999999` 一击杀怪，只验证广播/结算链路，**不验证数值难度**；真机未上；跨服不测。

## 1. 总表（按「影响一起玩的程度」排序）

| 排序 | 场景 | 状态 | 关键证据 | 修复规模 |
|---:|---|---|---|---|
| 1 | 拍卖：**任何人可下架并拿走别人的挂牌** | broken | `161` handler 只按挂牌 id 找记录、不校验 `sellerId`；C 用 A 的挂牌 id 下架后 `world` 里 C 背包 +1、A 背包 -1、挂牌消失（s7 #18） | 小（1 行校验 + 负向探针） |
| 2 | 副本：**310 匹配 / 312 申请回包被吞** | broken | 发 310/312 后客户端收帧 **0**；服务端 `!! encode S2C_310 failed: no response type for msgId 310`；房间其实已建出（311 能查到 roomId）（s5 ①②） | 小（2 处回包 + 房态广播） |
| 3 | 公会：**251 审批 / 238 花公会资金升级 / 249 改入会设置 均无 rank 校验** | broken | 非会长 rank4 发 251 → 申请人真入会（`GUILD APPLY agree … members=4`）；发 238 → 公会 lv1→2 扣 40000；发 249 → `auto=0 limitLv=50`（s6 #8/#12/#20） | 小（3 处 guard + 探针） |
| 4 | **玩家间直接交易 / 邮件寄送未实现** | broken | 189 项与两套 msgmap 里 trade/交易 = 0 个 C2S；邮件只有 151/152/153/154/155（列表/领取/删除/一键/详情），无「寄给某人」；服务端也没有造信写入（s7 #1/#2） | 大（新协议 + 客户端入口） |
| 5 | 公会 boss：**奖励门槛单位错，正常玩法领不到奖** | broken | `273` 判 `weekJXNum`（捐献**次数**，5 人各捐 1 次=5）≥ `awardsCondition=7500` → 永远 `reject week-jx short=5`（s6 #29） | 小（口径/配置对齐） |
| 6 | 拍卖：**卖家货款不到账、成交无通知、169 记录恒空** | broken | 成交后 A.money 319916→319916、B.money 102000→101900；A 侧 156 帧=0；169 `recordsList` 恒空（s7 #14/#15/#19） | 小（162 给卖家入账 + 通知） |
| 7 | 竞技场：**被挑战方全程无通知、PvP 积分不落盘、榜分两套、假 id/离线可打** | partial | 635 后 B 收帧 0；重启后 643 `historyScore` 由 -5 归 0；631 的 score 恒 `1000+lv*20` 与 643 无关；`target=no-such-player-xyz` 退化为机器人陪练（s8 #8/#13/#15/#16/#25） | 中（落盘 + 通知 + 榜分统一） |
| 8 | 组队：**没有队长转移** | broken | 5 人入房后 `leaderId` 恒为建房者；`msgmap.req` 无 leader/transfer 类号（s4） | 中（新 C2S + 客户端按钮） |
| 9 | 副本：**普通副本结算不读配表** | broken | `FUBEN CLEAR f1001 exp=50 money=200 items=I0050001x3`，而 `server/data/fuben.json` 的 f1001 是 `exp=60 money=300 E02010001..3`（s5 ⑧c） | 小（路径 1 行） |
| 10 | 公会：捐献每日次数按**公会**共享（5 人共 10 次/日） | partial | 5 人各捐 1 次后 `left=5`；`Familydonateitem.everyCount=10` 挂在公会对象上（s6 #15） | 小（按人计数） |
| 11 | 副本：5 人建房/入房/准备/开本/同实例/战斗/掉落/结算 | ok | 5 人 `playersNum=5`、201×5 同 `f1001`、320 互见 5 人、111 同帧、203/218 覆盖 5 人、202×5 各算各的、团本 318×5（s5 ③–⑧b） | — |
| 12 | 登录/同场景互见/移动同步/断线重连 | ok | 5 连接全 code=0；名册各见 4 人；19 扇出 4/4；AOI 远处不扇出/回视野恢复；断线 21×4；重连互见（s1 8/8） | — |
| 13 | 聊天：世界/私聊/公会/队伍 | ok | 世界 5/5 收 352；私聊只 sender+目标；公会 5/5；队伍仅同房 2 人；360 历史 1 条（s2 6/6） | — |
| 14 | 好友：加好友/在线状态/删除 | ok | 371→372→375→376 全通；377 `isOnLine=1`；对方下线后 0 且好友仍在；373→354（s3 6/6） | — |
| 15 | 存档：5 人各自进度/重启保留/并发不串号 | ok | 并发移动后各人坐标互不覆盖；重启后 5 人全可登录、名册 4/4、好友/公会仍在（s9 7/7） | — |

## 2. 逐场景明细

### 2.1 登录 / 同场景互见 / 移动 / 断线重连（s1：8/8 ok）

- 5 条 WS 同时连、`C2S_1`+`C2S_3` 全 `code=0`；`C2S_27` 名册各见其余 4 人（`players` 4 条）。
- 登录即双向 `S2C_16`；p1 移动 → 其余 4 人各收 `S2C_19`（x=110）。
- AOI 400：p1 跳到 (900,900) 后其余 4 人不再收 19，回到 (112,68) 恢复 4/4。
- p5 断线 → 其余 4 人收 `S2C_21 {strs:[pm5t5]}`；p5 重登后双向 16 互见。
- **结论**：这条是 5 人玩法最扎实的一环，无缺口。

### 2.2 聊天四频道（s2：6/6 ok）

| 频道 | 结果 | 证据 |
|---|---|---|
| 世界 `type=1` | ok | 5 端各收 1 条 352 |
| 私聊 `type=4` | ok | 收帧数 1,1,0,0,0（仅 sender+目标） |
| 公会 `type=3` | ok | 建会后 4 人入会成功 4/4，5 端各收 1 条 |
| 队伍 `type=2` | ok | 同房 2 人收、房外 3 人不收 |
| 私聊历史 `360` | ok | `code=0` 1 条 |

### 2.3 好友（s3：6/6 ok）

- `371` 申请 → 对方 `372`；`375` 同意 → 申请人 `376`；`377` 好友列表 `isOnLine=1`，非好友不在列表；对方断线后 `isOnLine=0` 且好友仍在；`373` 删除 → `354` 回显且列表移除。

### 2.4 组队（s4：7 ok / 1 broken）

- **本作没有独立 party 系统**，组队 = 副本房间（`302` 建房 / `304` 按房号加入 / `313` 申请列表 / `305` 准备 / `309` 开本 / `306` 踢人）。
- ok：建房 `S2C_302` 带 `roomId/leaderId`；5 人 `304` 后房态 `playersNum=5` 且 5 端都收到 703；`313` 申请 4 人；`306` 踢出后 4 人、再 `304` 回满 5；`305` ready 5 人；`309`+`305` 后 5 人同时 `201` 进 `f1001`。
- **broken：队长转移**——`msgmap.req` 里没有转让队长/移交房主的号，`leaderId` 恒为建房者；`306` 只能踢人/解散，不能换队长。
- **partial：邀请**——没有「邀请入队」推送，只能把房号/房间列表给对方让他 `304`；对 5 人小群够用，但不是「点好友邀请」。

### 2.5 副本房间 / 5 人进本 / 战斗 / 掉落 / 结算（s5：11 ok / 3 broken）

**310 匹配 / 312 申请（broken，本批最影响新玩家的一处）**

```
00:21:48.631 [#5] <- C2S_310 RoomMatch {"mapId":"f1001","type":0}
00:21:48.631 [#5] !! encode S2C_310 failed: no response type for msgId 310
00:21:48.631 [#5] ROOM MATCH f1001 -> r13r2j
00:21:49.370 [#5] ROOM APPLY r13r2j pmwfpcy8646b -> 0
00:21:49.371 [#5] !! encode S2C_312 failed: no response type for msgId 312
```

- 现象：客户端 **0 帧** 310/312；`311` 立刻能查到 `roomId=r13r2j`，说明房间/申请在服务端已生效。TRAFFIC_LOG 三次跑批 `c2s 310=3 / s2c 310=0`、`c2s 312=3 / s2c 312=0`。
- 根因：`proto/hot/msgmap.json` 里 310 只有 req(`RoomMatch`)、312 只有 req(`IntStrMsg`)，无 resp；`core/proto.ts:159 encodeResp` 抛 `no response type`，`Ctx.send` 捕获后只打日志、**整帧丢弃**（`server/src/index.ts:2874-2888`）。
- 影响：玩家点「匹配」「申请加入」没有任何回包，UI 卡在原面板；只能走 `302` 建房/房号加入。
- 建议：310 建完房后 `broadcastRoom(room, ctx)` 让客户端靠 703/303 刷新（或改 `ctx.push` + 正确载荷类型）；312 改为 `ack` + `broadcastRoom`/`313`。**规模小**，不动协议表。

**5 人全链路（ok）**

| 步骤 | 证据 |
|---|---|
| 302 建房 | `S2C_302 code=0 roomId=r23sgk playersNum=1` |
| 5 人 304 入房 | 房态 `playersNum=5`、`ginfoList=5`，5 端都收到 703；`ROOM JOIN …（5/5）` |
| 309 开本 | 5/5 收 309 |
| 305 准备 | 5/5 收 201，`mapId=f1001`，`ROOM LAUNCH … peers=5` |
| 副本内互见 | 320 `players=5`、leaderId 一致 |
| 战斗同步 | 111 同一帧到达 5/5，`death=1 curHp=0`（GM 高攻脚手架） |
| 掉落分配 | 5 人各发 203，205/206/208/216 各 1；218 `teamInfo=5` 含 5 个 id |
| 普通结算 | 202×5 各算各的；11 帧 money 各 +200；`fubenClears 3→4` |
| 团本 T_f1001 | 202×5、318×5、`rlt=0` |

**⑧c 结算不读配表（broken）**：`FUBEN CLEAR f1001 exp=50 money=200 items=I0050001x3`，而 `server/data/fuben.json` 的 f1001 是 `exp=60 money=300 rewards=E02010001..3`。根因：`server/src/modules/combat_scene/index.ts:773` 写的是 `new URL('../data/fuben.json', import.meta.url)`，模块已下沉到 `modules/combat_scene/`，实际解析到 `server/src/modules/data/fuben.json`（不存在），异常被 `catch` 吞掉，**永远走兜底**。这正是 AGENTS §2.10 那类「下沉一层后相对路径没重算」的漏网。**规模小**（`../data` → `../../data` + 一条结算断言）。

### 2.6 公会（s6：27 ok / 4 broken）

- ok：建会 237→233；4 人 232 申请→会长 250；251 审批；233/240 五人成员一致；公会频道 5/5；264 历史；1102/1101 活动报名 5 人后进战斗期；271 召唤；274 五人同一只 boss；共享血条/伤害台账/击杀/宝箱计数；273 奖励每周每公会 1 次。
- **broken 1：251 审批无 rank 校验**——`test2`（rank4）发 251 也能把人拉进会（`GUILD APPLY agree n=1 members=4`）。
- **broken 2：238 升级无 rank 校验**——`test2` 发 238 → 公会 lv1→2、扣 40000（`GUILD 238 up-lv lv=2 money=500`）。
- **broken 3：249 改入会设置无 rank 校验**——`test2` 发 249 → `auto=0 limitLv=50`。
- **broken 4：273 奖励门槛单位错**——`weekJXNum`（捐献次数）vs `awardsCondition=7500`，正常玩法不可达。
- partial：捐献每日次数挂在公会对象上，5 人合计 10 次/日（`left=5` after 5 donations）。
- r290 §5 三条旧风险现状：boss 血量已按 `GuildBossData.bossHp=1050000`（MonsterData 2e9 被覆盖），不再有 38 倍；未召唤/已击杀进 fbp001 已被拦（`S2C_20 code=-1`）；捐献按 `Familydonateitem` 走。

### 2.7 交易 / 邮件 / 拍卖（s7：15 ok / 5 broken）

| 项 | 状态 | 证据 |
|---|---|---|
| 玩家对玩家交易 | broken（未实现） | 两套 msgmap trade/交易=0；server/src 仅 `auctionsync.ts:1` 注释 |
| 玩家寄信 | broken（未实现） | 邮件 C2S 只有 151/152/153/154/155；无收件人字段、无造信写入 |
| 151/155/152/154 邮件读取与领取 | ok | 列表 2 封、详情、领取 `S2C_10`、一键领取 |
| 164 上架 / 163 广播 / 171 详情 | ok | 5 人里 B/C/D/E 各收 163；171 `pmList` 含挂牌 id |
| 162 购买 / 重复购买被拒 | ok | B 扣 100、物品 A→B；C 重复买回 `该商品已售出` |
| 161 下架 | ok（本人） | `S2C_161 code=0` + `S2C_10` 回包 |
| **161 越权下架** | **broken**（s7 原始报告记为 ok=现象复现成功，按可玩性判 broken） | C 用 A 的挂牌 id → `S2C_161 code=0`，C 背包 +1、A 背包 -1、挂牌消失 |
| 卖家货款 | broken | 成交后 A.money 不变、B 扣款；日志只有 `AUCTION BUY` 无卖家入账 |
| 成交通知 / 169 记录 | broken | A 侧 156 帧=0；169 `recordsList` 恒空 |

> 计数口径：s7 原始报告把「161 越权下架」记为 `ok`（=漏洞现象复现成功），所以 128 项总表里 broken=13；按可玩性它另算 1 个 P0。

### 2.8 竞技场 / 排行（s8：19 ok / 9 partial）

- ok：631 榜 5 人互相可见（rank 1..5、score 3980）；5 个视角同一张榜；633 报名 640 `isBaoMing=1`；635 挑战 200 行+637 预览；638 双端 `isattack=1/0` 同一 duelId；640/643 推送；636 战报双端共享；642 回放三帧；反向挑战；回放不二次结算。
- partial：①635 阶段被挑战方 0 帧，结算才知情；②被挑战方次数被扣；③638 `rank/ranktarget` 恒 1/2；④631 榜分与 PvP 积分两套；⑤PvP 状态只在内存，重启归零；⑥同分胜负按 id 字序（主号恒败）；⑦635 不校验 targetId（假 id → 机器人陪练）；⑧可挑战离线角色并改分，无通知；⑨对局不落 world.json。

### 2.9 存档（s9：7/7 ok）

- 5 人并发移动 5 轮后同时断线：world 里各人 `mapX/mapY` 等于自己的终点（204,104 / 211,107 / 218,110 / 225,113 / 232,116），身份/名字不串。
- 好友（p1-p2）与公会（p1 建、p3 入）落盘；重启后 5 人全可登录、名册 4/4、好友/公会仍在、world 5 个角色齐全。
- 结论：5 人并发写盘**没有串号/覆盖**（world 是整档原子写，最后写者包含全部内存玩家）。

## 3. 189 项验收的多人交互覆盖（s10 静态扫描）

- 189 个 `run` 条目 → 201 个探针实例 / 138 个去重探针文件。
- **multi（≥2 条真实 WS + ≥2 个登录号 + 跨连接断言）= 36 项**：33 项同场/同房/同队真交互 + 3 项只做跨号隔离断言；**dualish（弱多人）= 1 项**（`combatlog_e2e`，3v3 另外 5 人是服务端模拟）；**single = 152 项**。
- **登录号数最大值 = 2**：189 项里没有任何一项让 3 个以上账号同时登录；第 3 条连接一律「只连不登录」做负向对照。另有 17 项是「≥2 连接但同一个号」（重连/顶号/同号并发），不算多人交互。
- **完全没覆盖的多人场景**：≥3 人同场；5 人同房/满员/第 3 人加入与踢人；5 人组队副本/大秘境共斗；5 人公会 boss 伤害分摊；玩家间直接交易；玩家→玩家邮件；5 人竞技场互打/3v3 真实多连接；≥3 人公会同时在线广播；拍卖多买家竞价/世界 boss 多人分摊；多人断线重连（第 3 人视角/房主切换）。
- 结论：**189 项是「1–2 人协议验收」，不是「5 人可玩性验收」**。它能证明每条协议有回包，但证明不了 5 个人一起玩不打架；本批 5 人体检补的正是这块。

## 4. 修复清单（按优先级 / 规模 / 落点）

| P | 问题 | 落点 | 规模 |
|---|---|---|---|
| P0 | 161 越权下架 | `server/src/modules/shop/index.ts:744-760` 加 `l.sellerId === p.id` | 小 |
| P0 | 310/312 回包被吞 | `server/src/modules/fuben_room/index.ts:705-732` 改回包/广播 | 小 |
| P0 | 251/238/249 缺 rank 校验 | `server/src/modules/guild/index.ts` 三处 guard | 小 |
| P0 | 玩家交易 / 邮件寄送 | 新 C2S + 客户端入口（协议表 + UI） | 大 |
| P1 | 273 奖励门槛 | `guildboss` 口径统一（次数 vs 7500） | 小 |
| P1 | 162 卖家货款 / 156 通知 / 169 记录 | `server/src/modules/activity/index.ts:1594-1615` + shop | 小 |
| P1 | 竞技场单方挑战/不落盘/榜分两套 | `server/src/modules/arena/arenapvp.ts` 落盘 + 通知 + 631 统一 | 中 |
| P1 | 队长转移 | 新 C2S + `fuben_room` + 客户端按钮 | 中 |
| P1 | f1001 结算不读配表 | `server/src/modules/combat_scene/index.ts:773` 路径 `../data` → `../../data` | 小 |
| P2 | 捐献次数按公会 | `guild` 计数器改按人 | 小 |

## 5. 复跑与产物

```bash
node tools/mp5/run.mjs                 # 9 个场景全跑（每个场景独立端口/world 副本）
node tools/mp5/run.mjs --only s5,s7    # 单跑
node tools/mp5/coverage-scan.mjs       # 189 项多人覆盖统计
```

- 产物：`/workspace/.tmp/b11a/mp5/<s1..s9>/{report.md,report.json,server.log,traffic.jsonl,world.json}`；总表 `/workspace/.tmp/b11a/mp5/summary.json`。
- 场景代码：`tools/mp5/scenarios/s1-login-scene.mjs` … `s9-persist.mjs`；底座 `tools/mp5/lib.mjs`；预置 `tools/mp5/seed5.mjs`；覆盖扫描 `tools/mp5/coverage-scan.mjs`。
- 本批不接入 `tools/acceptance.sh`，不改任何既有断言。
