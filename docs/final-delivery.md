# 完全体方案最终交付对账（goal-e3d0a570 · 2026-11-20）

> 用户请求（m00002）：审查项目现状，给出一个「一次推进到底」的完全体 goal 方案，并把此前设定的「不许碰」范围也解禁纳入计划；用户确认（m00046）：立即激活并开始，口径=自设计值 + 模拟充值，统一标注「本地设计值·非官方还原」。
> 本文是该方案执行完毕后的逐阶段对账。**「完全体」的达成口径**：每个协议号都有明确处置（真实现 / 诚实拒绝 / 归档待外部条件），而不是「所有号都实现」——后者会撞 R5「不为覆盖率编造数据」。

## 〇、最终实测数字（唯一权威口径）

| 维度 | 值 | 取证 |
| --- | --- | --- |
| 全量验收 | 127/127 全绿 | `bash tools/acceptance.sh`（新起 HOT 9100 + OLD 19100） |
| 覆盖率 | c2s=998/1007 gap=9、s2c=806/846 gap=40、handlers=1056 sends=1180 | `node tools/check-coverage-hot.mjs` → COVERAGE_GATE_GREEN |
| 协议兼容 | blocked_signals=0 | `node tools/check-proto-compat-full.mjs` → PROTO_COMPAT_FULL_OK |
| 缺口归类 | GAPS union=41 hard=36 b=0 c=5、ISSUE_DRAFTS=19 | `node tools/roadmap.mjs --check` → ROADMAP_UP_TO_DATE |
| 存档 | players=3 items=2313；SAVEFIX overflow-slot 是容量硬约束下界 | `node tools/check-savefix.mjs` → SAVEFIX OK |

## 一、五阶段对账

### Phase 0 治理 ✅

- 分层验证：日常只跑「改动相关探针 + 三门禁」，里程碑才全量；`tools/acceptance.sh` 统一编排 127 项。
- `docs/status.md` 顶部滚动摘要头（实测数字 + 最近三轮 + 接手第一站）+ 文末逐轮明细。
- `docs/HANDOVER-next.md` 索引化：权威数字 → 最新交付 → 六条纪律 → 历史段落下沉标记。
- 纪律固化：探针有界轮询（已修 4 例固定 sleep 假红）、有成本写操作先 GM 补给、依赖状态起服前写副本、TRAFFIC_LOG 指文件、`git push origin master`、改文件用 tools.edit。
- 证据 commit：`95a5224`。

### Phase 1 存档修复 ✅

- `server/src/savefix.ts`：审计+幂等自愈缺 slot / 冲突 / 悬空拍卖指针 / legacy 键；SAVEFIX 默认关，开启前 `.bak-<ts>` 备份；越界 slot 按配置容量回收，不可回收部分不虚删。
- `server/src/bagslot.ts`：统一 S2C_8 登录视图与 S2C_10 增量坐标系（currIndexY 用真 slot、tarIndexX/Y 恒等 curr），修 delList 错删、uptList 被当成「移到 (0,0)」、分配器用 items.length 当 slot 三类活 bug；含 51/52 穿脱装备格位。
- 银行格号跨页全局序号（bankSlotCap=360）不压回 0..59。
- 探针：`check-savefix.mjs`（47 守恒断言）、`check-slot-sync.mjs` + 隔离 e2e、`check-equip-slot.mjs` + 隔离 e2e。
- 证据 commit：`5b8c06d` → `e89fb45`。

### Phase 2 解禁族 ✅（部分按 R5/R6 归档）

**真落地**：

- 充值族：`server/src/recharge.ts` 本地模拟充值台账（每单 `sim:1` 机器可读标记），476 代金券 99999 / 源晶 11003 真扣真发、3 秒幂等窗口、477/1611 三页签领取、2131/2132/2134/2137/2138 签到累计礼包、礼包族 2133/2135；474 保持不进真实支付 SDK。
- 魔盒 1304：真扣 EquipsStageData.jinghua、删 item.fuhua、落盘；1291/1292/1303 归档（随机数值规则在仓库外）。
- 36 顶号通知：`kickSameRole` 在 `announceLeave` 前 `emit(q, 36, { it: 2 })`，客户端自行断线关重连。
- 货币口径：`pushMoneyAll`/`pushGoldAll`/`pushWalletAll` + attrsOf 四键镜像（10001+10002 / 10003+10004），修 13 处错推与资金缺陷。
- 跨服 3v3 快速挑战 967（第 229 轮按 R4 补做）：`server/src/combatlog.ts` 产出逐帧 CombatLogList（PLAYER 帧注册角色 + STATE 帧血线归一，本地设计值·非官方还原），接入 965（名单 → 967 逐帧，**不再主动推 968**，否则结算框盖住战斗界面）与 968 pending 幂等（`acTakePending` 防二次结算；快速挑战 `acSettle(..., { markPending: false })` 不写 pending，避免被下一次 968 吞掉）、本服 1v1 635/637 同步接线（637 先于 635）；跨队重名 id 由 `clDedupeTeamIds` 就地改写（首次保留原 id，否则客户端 threeGroup 查不到人）。探针 `tools/check-combatlog.mjs`（unit 49 + e2e 20）。
**按 R5/R6 归档（不编造）**：

- 42/43 跨服：判 deferred-external，`check-cross42-guard.mjs` 守卫，绝不发 code=0+空 address（会让客户端永久卡 _connected_kuafu）。
- 战斗内核 v0 + 回放 1113/1908、团本通行证 2147-2149、技能改造 114-122、天赋点 197、帮派 BOSS 271-281、采集 541/1012：均缺仓库内真实数据源或需多轮内核工程，逐族写进 ROADMAP 解锁条件。真战斗逐帧回放（MOVE/SKILL/BUFF）需 1113/1908 内核，当前 967 只做自设计血线闭环。
- 证据 commit：`61bcb02`、`d021b42`、`3b21a57`；第 229 轮 967 本服化（含复核 P1 修正）与 acc19 全量 129 项全绿见 `docs/status.md` 第 229 轮小节。

### Phase 3 残余假完成清理 ✅

- 方法论修正：旧回显扫描器把 handler 表当连续区间、遇花括号失步只扫 601/1057；改为按缩进枚举起点重扫全部 1057 条，逐号定性。
- 真实现：264/356（`server/src/chathist.ts` 只记真实广播、无历史 code=-1）、748 年兽捐献、1549-1553 英雄纪元、1340/1341 回归兑换、2042-2047 春节巅峰、314 副本扫荡（协议补全）、188 快捷栏真台账。
- 诚实拒绝：642 竞技场战报（无 CombatLog 生产方，code=-1 不回显）。
- EMPTY0 口径：code=0 + 0 字节=body=null 会崩客户端的号统一改 -1 或保帧豁免；`check-empty-payload.mjs` 守门。
- 独立复核 2 个子代理 → 3 处 P1/P2 修正（314 SC 藏品走 addCangPinItem、196 下发真 skillQuick、188 空栏拒绝零副作用）。
- 证据 commit：`d021b42`、`3b21a57`。

### Phase 4 收尾 ✅

- 全量验收从 103 项扩到 **129 项**，全绿（acc18 = 129/129；967 复核修正与 f13 探针硬化后 acc19 重跑）；三门禁绿；ROADMAP 重生成并纠正归类（pay-callback done、36 解禁、**967 done**、42/43/45 仍 deferred-external）。
- 人工真机验收清单 `docs/manual-acceptance.md`（119 行）：3A 十项真存档复核 + 3B 四项本地模拟充值，每项带失败取证 grep。
- 证据 commit：`d1cdfa6`、`95a5224`、`3b21a57`。

## 二、诚实边界（对外必须说明）

- **本地模拟充值不是真实支付**：所有订单 `sim:1`，来自 GM 或代金券/源晶，未接任何支付平台。
- **自设计值**：年兽 1% / 上限 100、英雄纪元 buyNum<0 归一为 1、扫荡按次扣次数、快捷栏过滤区间等，代码注释与 status 均已标注「本地设计值·非官方还原」。
- **容量硬约束**：存档 2313 件里 1593 件 overflow-slot 物理不可见，是件数超配置容量的下界，不为覆盖率虚删。
- **协议补全 ≠ 客户端可达**：314 的 FubenSweepDlg 在发行包内无打开点，正常客户端进不去。
- **真机双开人工验收尚未执行**：清单已交付，需真人在双端按 3A/3B 逐项判定（离线探针验不了界面刷新）。

## 三、接手路径

`docs/status.md` 滚动摘要头 → `docs/ROADMAP.md` → `docs/HANDOVER-next.md` → 本文件。所有数字以命令实测为准，不手改。