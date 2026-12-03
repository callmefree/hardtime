# STATUS — hardtime 实时看板（唯一入口，每批收尾原地更新）

> 生成口径：`server/src` 源码 + 门禁实跑。数字不许手估，改动后重跑命令再更新本表。

## 1. 当前状态

| 项 | 值 | 更新于 |
|---|---|---|
| HEAD | 见 `git log --oneline -1`（本文件随同一次 commit 更新） | r327 Batch 4A 收尾 |
| 本地服 `index.ts` 行数 | 7,545 | r327 Batch 4A |
| 模块化进度 | 12 / 14 模块已搬（976 / 1065 handler，91.6%）；剩 `combat_scene`(78) + `auth`(11) | r327 Batch 4A |
| 覆盖率 | C2S 1002/1007（99.5%）、S2C 822/846（97.2%），handlers 1065 / sends 1201 | r327 Batch 4A（数值未变） |
| 全量验收 | **189/189** `ACCEPTANCE_ALL_GREEN` | r327 Batch 4A |
| 官服四样本回放 | **4/4** `OFFICIAL_REPLAY_ALL_GREEN`（s1 / 1948 / relogin / 1902） | r327 Batch 4A |
| 未实现唯一号 | 25（其中硬阻塞 20，C 类无行为 5） | r323 基线 |

## 2. 门禁基线（这几项绿 = 可以继续搬）

| 门禁 | 命令 | 期望 |
|---|---|---|
| 语法/类型剥离 | 逐文件 `stripTypeScriptTypes` | 全过（当前 209/209） |
| 模块接线 | `node tools/check-modules-wiring.mjs` | `MODULE_WIRING_OK` |
| 覆盖率 | `node tools/check-coverage-hot.mjs` | `VERDICT=COVERAGE_GATE_GREEN`，handlers 1065 / sends 1201 |
| 拆分清单 | `node tools/check-refactor-map.mjs` | `REFACTOR_MAP_OK handlers=1065 modules=14` |
| 协议兼容 | `node tools/check-proto-compat-full.mjs` | `PROTO_COMPAT_FULL_OK blocked_signals=0` |
| 负数/空帧 | `check-negcode-empty` / `check-empty-payload` | 162/162、20/20 |
| 全量联机 | `bash tools/acceptance.sh`（`RELAY_URL=ws://127.0.0.1:9100`） | 189/189 |
| 回放 | `bash tools/run-official-replay-all.sh` | 4/4 |

## 3. 模块拆分进度（14 模块 / 1065 handler）

| 模块 | handler | 状态 | commit / 备注 |
|---|---:|---|---|
| auth | 11 | 待搬 | 登录/建号主线，需与 kick/多端语义一起看 |
| gm | 24 | ✅ 已搬 | `5d0bdf8` |
| social | 50 | ✅ 已搬 | `5194671`（含 154 展开调用补绑定事故） |
| misc | 62 | ✅ 已搬 | `0fa3542` |
| shop | 91 | ✅ 已搬 | `63bf1b2`（997 `lastRawIds` 唯一例外） |
| blacksmith | 27 | ✅ 已搬 | `103d91d` |
| skill_talent | 52 | ✅ 已搬 | `5a9f569` |
| activity | 184 | ✅ 已搬 | `ec067d5`（r324 已从 245 拆出付费面） |
| recharge_gift | 61 | ✅ 已搬 | `0db90dc`（充值/首充/累充/VIP/尊享/限时礼包/战令/基金/购买次数） |
| bag_equip | 80 | ✅ 已搬 | `35c70d9`（89 `lastRawIds` 例外；51/52 在 blacksmith） |
| guild | 148 | ✅ 已搬 | `f7a7c90`（导出名 `registerGuildHandlers` 避重名） |
| task | 32 | ✅ 已搬 | `9377228`（含 `PLOT_HOME_MAP` 上移避 TDZ） |
| fuben_room | 165 | ✅ 已搬 | `ed07da3`（边界见 plan §13.1；`1833` 死代码已删） |
| combat_scene | 78 | 待搬 | `1833` 已在 fuben_room 批次处理完毕；本模块只剩地图/战斗本体 |

## 4. 冻结边界（已知不做 / 做不了，别顺手试）

| 项 | 结论 | 依据 |
|---|---|---|
| 魔盒转化/腐化（1291/1292/1303/1304） | 条件在仓库外，等官方随机属性数值或含实例的抓包 | GitHub #2、`docs/magicbox-implementation-proposal.md` |
| 年兽结算 751 | 无玩法本体（刷怪/伤害/结算触发点） | GitHub #7 |
| 跨服 42 / 43 | 需第二进程/跨服网关；只保留 `check-cross42-guard.mjs` 守卫 | GitHub #9（已收敛为只跟踪 42） |
| 技能运行时改造 114-122 | 无改造道具/效果表/玩家改造记录 | GitHub #5 |
| i18n 弹窗 1795 / 客服码 779 | 用户明确不做 / 无触发源 | GitHub #8、#10 |
| 团本许愿 724/725 | 配置表 0 数据行 | GitHub #9 邻居项（`docs/p2-fuben.md`） |
| 客户端天赋树空白 | 服务端已下发 `S2C_4.vTalents` + 20013 生效；`VocationTalentData` 缺 `profession==vocation && lv==1` 根行 ⇒ **服务端改不动** | `docs/r322-plan.md §10.2` |
| 集合石 303「查看」 | 无法构造可点「查看」的房间（列表只显示满足条件的房间）⇒ **未复测**，不等于已修 | `docs/r322-plan.md:197` |
| `1833` 重复 handler | ✅ 已处理（`ed07da3`）：死代码删除、生效项搬入 `modules/fuben_room.ts`，router 只注册一份 | `docs/refactor-modules-plan.md` §13.2 |

## 5. 下一步（入口）

1. ~~Batch 3B~~：`recharge_gift`（61）+ `activity`（184）已搬完（`0db90dc` / `ec067d5`），全量 189/189、回放 4/4。
2. **Batch 4A 已完成**：`task`（32）+ `fuben_room`（165），见 `9377228` / `ed07da3` 与 plan §13。
3. **Batch 4B**：`combat_scene`（78）→ `auth`（11，最敏感，最后做）；搬完 `index.ts` 只剩启动样板。
4. 每批收尾照旧：单模块门禁 → 全量 `acceptance.sh` + 四样本回放 → 回填本表 → push。
5. 收尾：`auth` 最后搬，搬完再统一刷新本表的门禁基线。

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