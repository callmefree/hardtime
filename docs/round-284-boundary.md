# 第 284 轮边界文档（Slice 0 静态表清点 + Slice 1 首验）

> 口径沿用 r277/r283：只写**有证据**的结论；推断标注「推断」，本地设计值标注「本地设计值·非官方还原」。

## 0. 本轮范围

按 goal 契约（m12195）两件事：① Slice 0 静态数据地基**一轮内出清点结论**；② 立刻进入 Slice 1（登录初始化→站街/移动→切图→退出重登校验）。

本轮取证**全部只读**：两只子代理只读仓库与官方包，报告写在 `/workspace/.tmp/r284/`，未改动 `/workspace/hardtime` 任何一个字节；仓库唯一改动见 §4。

## 1. 取证来源

| 报告 | 内容 |
| --- | --- |
| `/workspace/.tmp/r284/client-tables.md`（1,629 行） | 官方 1.0.486 配置包（601 表）逐表体量、读取口径、S1–S5 表映射、8 个易踩点、MapConfig 38 列 / MonsterData 79 列逐列清单 |
| `/workspace/.tmp/r284/server-tables.md`（115 行 + 附录 A/B） | 服务端 375 张表 → `文件:行号` 的读取点映射、188 张零引用表、十大领域接入现状、写死面清单、最小改动性价比序 |

官方包真身：`/workspace/.tmp/cdnroot/remote_data/config/955c9618ae8a40d3c866ddda6c2abf6a.bin`（2,949,646 B，601 张 `.txt`，解压 21,031,459 B / 142,983 数据行）。
本地 `server/data/config` = 585 张，是它的**裁剪子集**，缺 16 张（WYW\* 12 + ZhanTuan\* 4，活动/战团，S1–S5 不依赖）。

## 2. Slice 0 结论 A：服务端接入现状

**不存在「服务端大量硬编码游戏数据」**。十大领域里 7 个真读表，2 个是官方缺表后的自拟 JSON，1 个只取 id：

| 领域 | 真读表 | 加载器 |
| --- | --- | --- |
| 地图 | MapConfig | `server/src/maps.ts:20 loadMaps`（id/name/resId/lv/inPoints/special） |
| 传送 | MapTransferData | `server/src/maps.ts:65 loadMapTransfers`（键 `mapId|id`） |
| 怪物 | MonsterData | `server/src/monsters.ts:77 loadMonsters`（16 列，44 列未用） |
| 物品 | ItemData | `server/src/items.ts:27 load`（13 列 + basicMP1Id/Par） |
| 装备 | EquipsData | `server/src/equips.ts:70 load`（24 列 + mainAttr_0..3 + specificAttr/appAttr） |
| 任务 | TaskData | `server/src/tasks.ts:52 loadTasks` → `server/src/tasks.ts:38 splitRows` |
| 商店 | ShopData | `server/src/shop.ts:44 loadShop`（29 列） |
| 掉落 | **官方无表** → `server/data/drops.json` | `server/src/drops.ts:11-13` / `drops.ts:23 rollDrops`（byMonster 仅 69/2413 怪 = 2.9%，其余走 default 池） |
| 刷怪点 | **官方无表** → `server/data/spawns.json` + `official-points.json` | `server/src/index.ts:15866 SPAWNS`（22 图/124 点/69 怪）、`index.ts:15873-15884 OFFICIAL_POINTS`（112 图/1205 点/1055 个 tId） |
| 技能 | SkillData 只取 id | `server/src/mzstat.ts:48`（按 vocation 拼 001）、`server/src/combatlog.ts:164`（战士普攻兜底）；**数值 0/2287 接入** |

裁剪比例即覆盖上限：MapConfig 166/194（85.6%）、MonsterData 2413/2700（89.4%）、ItemData 3649/4371（83.5%）、EquipsData 4779/5272（90.6%）、SkillData 2287/3300（69.3%）、TaskData 995/1095（90.9%）、BuffData 1221/1841（66.3%）。

写死面（4 处公式常量 + 1 个 bug）：

1. `server/src/progress.ts:11 maxExpOf(lv)=floor(50*lv^1.35)`、`progress.ts:16 statsOf={maxHp:100+(lv-1)*20, maxMp:50+(lv-1)*10, attack:10+(lv-1)*3, defense:2+(lv-1)}`（`progress.ts:35 applyExp`、`progress.ts:86 expGain`）。**585 本地表 + 601 官方表里都没有玩家等级/经验/基础属性表**，只能参数化，无法表驱动。
2. `server/src/combatstat.ts:97 const ARMOR_K=300` + `combatstat.ts:98 mitigate cut=d/(d+ARMOR_K)`；MonsterData 的 pDefense/magicDefense1-6 未接入。
3. `server/src/combatstat.ts:74-85` 装备 mainAttr 为空时的兜底公式（EquipRandomData 其实已由 `server/src/equiprandom.ts:10/64` 读取，兜底没走它）。
4. `server/src/index.ts:15395-15410` 16 个战斗常量：PATROL_RADIUS=3、ATTACK_RANGE=1.6、HATE_MS=30000、CRIT_RATE=0.2（env 可覆盖）、CRIT_RATE_MONSTER=0.1、CRIT_MUL=1.6、KNOCK_DISP=60、MONSTER_SKILL='23001001'、MONSTER_HIT=4、AOI_KEEP=3、AOI_NEAR=9、AOI_RING_MIN=3.0、AOI_RING_MAX=5.0、AGGRO_MAX_HOSTILE=2、AOI_AGGRO_R=2.5、AOI_RECYCLE=22。
5. **Bug B1（未修，下轮 P0）**：`server/src/tasks.ts:38 splitRows` 的循环从 `server/src/tasks.ts:43 for(i=1)` 起，而表第 1 行是类型声明行（首列 `string`）⇒ 每张任务表多造一条 `id="string"` 的假任务。其余加载器均从 i=2 起（`items.ts:30`/`equips.ts:73`/`maps.ts:26`/`monsters.ts:85`/`shop.ts:51`）。

另有 5 组「注释称缺表、实则本地就有」可销账：`server/src/zhantuan.ts:17`（ZhanTuanAttrData/ZhanTuanRewardData 实有 60/59 行 ⇒ `server/src/zhuantuan.ts:81 ZT_TASK_IDS`/`zhuantuan.ts:84 ZT_CARD_IDS` 用的是假 id）、`server/src/zhanlu.ts:609`（shengZhuShengHuaData 实有 50 行）、`server/src/hexfield.ts:39`/`hexfield.ts:172`+`server/src/guildmine.ts:572`（KuangChangSkillData 实有 54 行）、`server/src/b4misc.ts:6`（HalfYearTaskData 实有 53 行，且自己就在读）；只有 `server/src/guildjintie.ts:21` 称缺 GuildConstData 成立（确实不存在）。

## 3. Slice 0 结论 B：官方包读取口径与 S1–S5 表映射

- 读法：UTF-8、行分隔 CRLF、字段分隔**反引号 U+0060**、第 1 行列名 / 第 2 行类型 / 第 3 行起数据、首列即主键（与 `client-hot/ConfigManager.ts` 的 `decodeData` 完全一致）。
- i18n 取中文 = 0-based 索引 1（列名 `zh`），兜底索引 7（`zhHans`）；列序固定 `id,zh,en,ko,ru,ge,th,zhHans`（客户端写 `de`、表里是 `ge`，德语回落中文）。
- 表体量：MapConfig 194×38、MonsterData 2,700×79、ItemData 4,371×36、EquipsData 5,272×74、SkillData 3,300×99、TaskData 1,095×34、ShopData 194×29、NpcData 457×18、MapTransferData 46×10。
- **官方 601 表无任何掉落表**（MonsterData.lootId 有 745 行非空、197 个 id，但只是名字），与 `server/src/drops.ts:1-8` 注释一致 ⇒ 掉落只能自拟。
- S1 = MapConfig / MapTransferData / MapTransferEnterData / CreatePlayerData / ConstantData + 两张译文表；S2 = MonsterData / SkillData / SkillEffectData / BuffData / FubenConfig / FubenBossConfig / FbReviveTimeConfig；S3 = ItemData / ItemAttData / EquipsData / EquipsSuitData / ShopData / MailTitleAndBodyData；S4 = TaskData + NpcData + MonsterData + ItemData；S5 = arena\*（挑战 5/常量 7）+ Family\*（等级 10/权限 4/技能 1,510）。
- S4 门禁数字：`TaskData.finishCondition` 里 F_KillMonRandomByTid 355 + F_KillMonsterByTid 269 + F_SubmitItem 106 = 730/1,095 行 ⇒ 服务端必须先建「函数名 → 条件评估器」映射，否则 S4 只能覆盖 33%。
- 8 个易踩点：首列非 `id`（ShopData.shopId / EquipsData.tempId / SkillData.realId）；SkillData 是 (realId,lv) 多行；`MonsterData.mapId` 仅 32 行非空（刷怪靠 MonsterPointData 16 行）；`NpcData.npcFun` 401/457 为空；`MapConfig.resId` 有 `cczdz1001/cczdz1002` 非数字会算 NaN；ShopData 按 type 8/2/3/11 分而非按地图；`ChuanSongData` 是 0 行空表。
- 两端口径无运行时校验：`proto/hot/gamepb.proto`（4,433 行/562 message）与 `proto/gamepb.proto`（1,812 行/237 message）里 `^message .*(Config|Cfg|Table)` 零命中，表不进协议 ⇒ 表漂移只能靠真机异常暴露。**建议**（未做）启动期对 `server/data/config` 做 sha256 比对并打一行指纹日志。

## 4. 本轮唯一代码改动：断线即落档

**症状（实测）**：走到 (68,47) 后 `am force-stop`，服务端日志只有 `CLOSE`，`world.json` 里仍是 `mapX=68, mapY=43` —— 位置变更丢失，重登回到旧点。这直接违反 slice DoD 第 ③ 条「退出重登后本片产生的状态变更 100% 保留」。

**根因**：`server/src/index.ts` 的 `ws.on('close')`（约 17007 行）只做 `liveCtxs.delete` / `mpLeave` / 广播副本视图与竞技场榜 / 社交下线广播，**从不 `world.save()`**；而 `C2S_13/14` 的 handler（`server/src/index.ts:13751-13785`）只把坐标写进内存记录 `ctx.player.mapX/mapY`。落档只发生在少数业务回执里，纯走路不触发。

**修复**（+19 行，含注释）：close 回调里若 `ctx.player` 存在，先 `world.save()` 再打一行 `SAVE on close player=<id> map=<mapId> at <x>,<y>`，失败只记日志不抛。量级 = 一次 `world.json` 序列化（约 500KB）。

**验证（同一轮内闭环）**：

| 步骤 | 证据 |
| --- | --- |
| 重登后落在存档点 | 小地图 `(68,43)`（= 存档旧值，说明登录侧读档正确） |
| 摇杆移动 | 服务端 `C2S_13 MoveReq` 逐格 `{"points":[{"x":68,"y":43,...},{"x":68,"y":42,...}]}` |
| 走到新点 | 小地图 `(85,46)` |
| 强杀进程 | `15:30:16.804 [#1] SAVE on close player=pmwur6ftbfx map=m1001 at 85,46` |
| 存档落盘 | `world.json` `{'mapId':'m1001','mapX':85,'mapY':46,'hp':100}`（此前 `mapX=68`、`hp=5`） |
| 重登复现 | 小地图 `(85,46)` ⇒ 位置持久化闭环成立 |

顺带修掉一个隐性脏数据：该号存档里 `hp=5`（r282 剧情护体的残留），close 落档后归一为 `hp=100`。

## 5. Slice 1 当前状态

| 子项 | 状态 | 证据/边界 |
| --- | --- | --- |
| 登录初始化 | ✅ | `auth account=dsh001 players=1` → 选角页全中文 → 进 m1001 HUD 正常 |
| 站街/移动 | ✅ | 摇杆拖动 → `C2S_13`（**不是 C2S_14**；`client-hot/ThingPlayer.ts` 的 `doMoveAction` 发 13、`notifyStopMove` 才发 14） |
| 退出重登持久化 | ✅（移动/坐标） | §4 六步闭环 |
| 切图 | ⬜ 未验 | 需要 `C2S_211 Str2Msg{strValue:mapId, strValue2:'7'}` → `S2C_201`；本轮未做真机切图 |
| 与官服短录对拍 | ⬜ 未做 | `captures/official/20261124-s1/` 已有切图 8 步帧；本轮未接 `tools/proto-diff.mjs` |

## 6. 遗留边界（诚实记录）

1. **元旦限时礼包弹窗每次登录必弹**（客户端活动面板，倒计时 1 分钟），且**盖在新手对白之上**：必须先点对白推进（`(400,845)` 两次）再点右上 X `(668,349)` 才能关；否则所有点击被吞，摇杆/按钮全无响应。这是纯客户端行为（官方同样会弹），不是服务端缺陷，但**真机自动化必须先处理它**。
2. **选角页角色裸体**（无装备模型）：本地新号没有装备，服务端装备列表为空，属 P2 视觉，未阻塞。
3. **i18n 修复依赖 `CONFIG_VER=94730`**（`server/src/resproxy.ts` 对 `/remote_data/config.ver` 直接应答）。官方 CDN 的 `config.ver` 已 404，所以这条路是唯一可用的，但如果官方换 libfilename 需要同步改常量或 `RES_CONFIG_VER`。
4. **jq1001（剧情诺克蒂丝）官方无地图瓦片**（resId 5006，上游 404），剧情场景靠背景图撑；剧本 BOSS 血线是**本地设计值·非官方还原**（`server/src/plot.ts PLOT_SCRIPT`）。
5. **技能数值 0/2287 接入**、**MonsterData 的 44 列未用**、**怪物防御列未接入**：S2 会撞到，本轮不动。
6. `hp` 存档语义：存档存的是绝对血量，登录不重置（本轮靠 close 落档把脏值冲掉了，但没有「登录按 maxHp 归一」的逻辑）。

## 7. 下轮计划（Slice 1 收尾）

1. **P0（5 分钟）**：修 `server/src/tasks.ts:43 for(i=1)` → `i=2`（去掉 `id="string"` 假任务），跑一次任务列表回归。
2. **切图真机闭环**：m1001 → m1002（`C2S_211` + `C2S_493`），记录包序与 `S2C_201`，与 `captures/official/20261124-s1/` 的 8 步骨架对拍（`tools/proto-diff.mjs`）。
3. **重登一致性扩面**：把「背包新得物品」「任务进度」也纳入断线落档验收（close 落档已覆盖，需造数据验证）。
4. `docs/playability-matrix.md` 同步 S0 = ✅、S1 = 部分通过。
