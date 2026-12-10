# hardtime 客户端-服务端全量语义对齐排查与修复计划书（AUDIT_PLAN 正式版）

> 定稿 2026-12-10 20:18（用户拍板）。v1 = 用户 20:12 提交版；v2 = 大肥鱼按 fn36 实际仓库（HEAD 94bf1ef）核对的修订稿；本版 = v2 + 用户对三个待定项的决定。执行由大肥鱼全权把关。

## 0. 背景与目标（不变）
协议层覆盖已很高（check-coverage-hot r351：C2S 1002/1007、S2C 822/846，handlers 1095 / sends 1228），但实测暴露大量"协议通、语义没对齐"的缺陷。今天（12-10）一天暴露的典型：
- 只回 ack 不发东西：礼包、副本首通、结晶任务奖励
- 通用发奖函数把甲壳/结晶当货币折成银币
- 缺伴随推送：领奖弹窗消息、捐光后背包格清空
- 表里配了效果、服务端没实现：天赋 86 种效果规则只做了 12 种（~223/433 天赋无效）
- 客户端 ID 语义理解错：宝石"系列编号" vs 具体等级编号

目标：以**玩家手机上实际运行的客户端代码**为真源，系统审计 `server/src/`，清零所有能从客户端代码/配置表静态推出的语义缺陷。

## 0.5 Phase 0：真源版本对齐（新增，先于 Phase 1）
实测发现：
- `client-hot/` 是从 **1.0.482** 热更包拆出来的（STATUS.md 也写明"client-hot 仍是 1.0.482 源码"）。
- 玩家装的 APK（b16c generic-public）里 `assets/update_res/assets/script/index.js` 为 9,966,880 B、日期 11-23，对应 **1.0.486**（官方 486 原版 9,958,722 B，差额是我们的登录页补丁）。
- `proto/hot/` 已升 1.0.486（C2S 748 / S2C 1099）。

任务：
1. 用当前发布 APK 的 index.js 重新拆出 `client-hot-486/`（复用当初拆 482 的方法），只读；与 `client-hot/` 一样 gitignore，拆分脚本放 `tools/audit/` 可复现。
2. 出一份 482→486 模块差异清单（新增/改动的 Manager、Dlg、表结构）。
3. 审计真源 = `client-hot-486/` + `proto/hot/` + 486 配置表；`client-hot/`（482）与 `client-js/` 仅作对照。
4. **定稿：仓库原有 `client-hot/` 暂不动**（避免中途打乱 check-coverage-hot 分母）；是否整体升 486 等审计完成后另议。

## 1. 执行铁律
1. 查修分离（不变）：模块差异矩阵未完成前不改 `server/src/`。
2. 证据格式改为 **文件 + 符号 + 原文片段（≤200 字）**：`client-hot` 1425 个文件合计只有 2854 行（基本一个模块一行压缩代码），"行号"没有意义。服务端仍给 文件:行号。
3. 批次 ≤5 个强关联缺陷。**并发定稿**：只读审计（Phase 0–2）允许多个模块/会话并行；**代码修复阶段（Phase 4）全局严格串行**，同一时间只有一个修复 Batch（避免多会话同时改 STATUS.md、台账、抢测试环境）。
4. 单测护航（不变），位置按仓库现有惯例：`test/unit|behavior/*.test.mjs`（`npm test`）或 `tools/check-*.mjs`（需要进门禁的挂到 `gate:static`）。
5. 门禁不绿不提交（不变）。
6. 区分静态可推算与需官服实测（不变），并新增两种不进修复队列的状态：
   - `FROZEN`：已登记冻结（跨服 42/43、玩家交易/寄信、技能改造 114–122、团本许愿 724/725、年兽 751 等），矩阵里列出但不修。
   - `WONTFIX`：用户已明确不追的（如掉率/装备随机属性"掉率无所谓"），不登记为待抓包。
7. 存档影响：每个缺陷要写"是否需要补发/迁移已有存档"。需要的，迁移脚本必须在线上 world.json 的新副本上试跑、核数后再随部署执行。

## 2. 输入与输出目录
- 真源（只读）：`client-hot-486/`（Phase 0 产出）、`proto/hot/`、486 配置表；对照：`client-hot/`、`client-js/`
- 被测：`server/src/`（`index.ts` 4229 行、`core/`、`modules/` 18 个域 + `shared/` 61 文件 2.1 万行）
- 产出：`tools/audit/`、`docs/parity-matrix/INDEX.md`、`docs/parity-matrix/<module>.md`

## 3. 四阶段流程

### Phase 1：只读静态索引
不从零写，**扩展已有工具**：
- `tools/scan-s2c-consumers.py`：已识别三套 S2C 消费机制（`netFun[S2C_N]`、`EventProxy.addEvent`、`RECEIVE_MSG`），补上字段级访问提取。
- `tools/check-coverage-hot.mjs` / `coverage-hot.mjs`：已有 handler/send 映射，补"每个号的 handler 所在文件:行号"。
- 已有审计 `docs/empty-ack-audit.md`、`echo-facade-audit.md`、`s2c-evidence-audit.md` 作为起点，不重复。

新增：
1. 每个 C2S/S2C：客户端发送点、接收回调、回调读取的字段列表。
2. 每个 C2S handler：是否只 ack（无状态写入、无伴随推送）——"疑似假完成"清单。
3. 配置表消费索引（新）：客户端配置表里"效果/奖励/规则"类字段（如 VocationTalentData.skillEffect、各奖励表 item 列），服务端是否有代码消费。今天的天赋、发奖问题都属于这一类，纯协议扫描查不出来。
4. 分组按**客户端业务域**（客户端 Manager/Dlg 归属），再映射回服务端文件；按 `server/src/modules/` 分组会漏掉 shared/core/index.ts 里的逻辑。

Checkpoint 1：汇报模块清单、每模块协议数、疑似假完成数、表字段未消费数，确认优先级。

### Phase 2：逐模块语义审计
六维不变（字段消费 / 联动推送 / 数值公式与边界 / 校验与扣减 / 状态机与持久化 / 配置与常量），加第七维：
7. **表驱动效果覆盖**：客户端表里配置、描述文字里写明的效果，服务端是否真实生效（天赋、套装、宝石、buff、奖励发放）。

矩阵格式加两列：`存档影响`、`冻结/决策依据`。状态枚举：`OPEN / IN_BATCH / FIXED_VERIFIED / DEFERRED_CAPTURE / FROZEN / WONTFIX`。

**优先顺序（定稿）**：
1. 发奖/领取/购买闭环（通用发奖函数、所有只 ack 的领取入口）
2. 天赋与战斗效果（与正在跑的 batch23k 合并，不重复）
3. 背包/装备/宝石/铁匠铺
4. 活动与运营类

### Phase 3：P0–P3 排期与切批（不变）
Checkpoint 2：输出 Batch 排期；涉及架构/数据模型变更的批次先确认方案。

### Phase 4：单 Batch 闭环
1. 先写失败测试（不变）
2. 最小范围修复，注意 `isHot()` 双表分叉（不变）
3. 门禁（按仓库实际命令修正）：
   - `npm run gate:static`（21 个静态检查串联，已含 check-proto-compat-full；不是 tsc）＋可选 `npx tsc -p tsconfig.gate.json --noEmit`
   - `node tools/check-coverage-hot.mjs` → `COVERAGE_GATE_GREEN`
   - `npm test`
   - `bash tools/regress.sh`：要求 9100 是**默认表（旧表）**服务、默认 world.json，和 acceptance 的 9100=热更服冲突，不能用同一组服连跑，按 STATUS.md 说明分别起服。
   - 全量验收：`bash tools/acceptance-parallel.sh`（4 分片，自起独立端口和存档副本），串行版 `tools/acceptance.sh` 作仲裁，189/189
   - 回放：`bash tools/run-official-replay-all.sh` → `OFFICIAL_REPLAY_ALL_GREEN`
   - **门禁分层（定稿）**：每个 Batch 跑 gate:static、check-coverage-hot、npm test、regress.sh 四项 + `acceptance-parallel.sh`；**每个模块收尾及每次部署前**，合起来跑一次完整串行 `acceptance.sh` + `run-official-replay-all.sh`，两者全绿才允许部署。
4. 更新台账（不变）
5. 交接文档改为 `docs/STATUS.md`（现在的唯一入口，每批原地更新）；`HANDOVER-next.md` 自 12-03 起已停更。
6. 提交与汇报（不变）。部署沿用现行规则：核过、CI 绿直接部署，先备份 world.json，部署前提醒用户。

## 4. 启动指令
先读 `AGENTS.md`、`docs/STATUS.md`、`docs/ROADMAP.md`，执行 Phase 0 与 Phase 1（只读，可并行：Phase 1 工具以 `--client <dir>` 参数化，先用 `client-hot/` 开发，Phase 0 产出后在 `client-hot-486/` 上出正式索引）。Checkpoint 1 汇报前不改 `server/src/`。
不打断正在进行的批次（天赋 batch23k 等），它们的结果直接导入对应模块矩阵。
