# AGENTS.md — hardtime 工程宪章（硬规则，无需解释即执行）

> 本文件是仓库内的最高施工纪律，与用户口述指令冲突时以用户为准，其余情况以本文件为准。
> 违反其中任何一条，改动一律视为未完成（哪怕门禁是绿的）。

## 凭证红线（最高优先级，2026-12-05 起，用户明确要求）

**严禁检索、列出或读取任何本地凭证/密钥文件**：含 PAT、API key、`.env`、`secrets`、ssh key（`~/.ssh/**`）、git credential store（`~/.git-credentials` 及 `git config` 里的 credential 项）等。不许用 `ls`/`find`/`glob`/`grep`/`cat` 去「看看有没有」，也不许让脚本顺带读取；连「存放位置清单」都不列。

- 确认 CI 状态一律用 **GitHub 公开 API**（如 `curl -s https://api.github.com/repos/<owner>/<repo>/actions/runs?per_page=5`，公开仓库未认证即可读）或仓库页面；不得为查 CI 去翻本地凭证。
- 例外：使用**已配置好的** `git push` 推送本仓库不受影响——只允许执行推送本身，不得查看、导出、复述凭证的存放位置或内容。
- 汇报与文档里凭证只以 `{{ov_privacy:…}}` 占位符或「存放位置」描述出现（全局 A1）。

## 0. 三条总则

1. **一次只做一件事**：1 个模块 = 1 次独立 git commit；不夹带无关改动（格式化、顺手修 Bug、注释重排）。
2. **零行为变更**：结构搬运不改协议号、不改字段、不改发包顺序、不改数值判断。要改逻辑，另开一轮并写清依据。
3. **先证据后动手**：任何「客户端会/不会这么做」的判断，必须先给出 `client-hot/` 的**文件名 + 行号**；给不出就是假设，按推断标注。

## 1. 目录与环境隔离

1. 临时日志、隔离服存档副本、抓包、截图一律写 `/workspace/.tmp/<任务名>/`；**严禁写入 `captures/` 与 `backups/`**。
2. 起隔离服必须显式指定 `WORLD_FILE=<副本>` 与 `TRAFFIC_LOG=/workspace/.tmp/<任务名>/traffic.jsonl`；默认端口只用 9100(HOT)/19100(OLD) 或 9350+ 隔离段。
3. **全量 `tools/acceptance.sh` 运行期间，严禁并发手工跑任何 e2e 探针**：会争抢共享端口，并搅乱共享 HOT 服里的公会/房间/组队状态，制造假红（r324 已实测两次）。**`npm test` 同样不许并发**：r345 Batch 10A 实测，验收与 `npm test` 同时跑时 CPU 抢占让 `fate` 探针的 1524（读帧无等待窗口）拿到空帧 ⇒ 假红 + 4 分片 faststop（189 项只剩 104 pass / 85 fail）；清场复跑 189/189。
4. 收尾清理：停掉所有 `server/src/index.ts` 进程、删临时 worktree、`git status` 必须干净再汇报。
5. 容器内 `pgrep -x node` 不可靠（进程名是 `MainThread`）：按 `/proc/*/cmdline` 匹配，并**先排除 `$$`**，否则 kill 循环会杀掉自己。

6. **并行验收的快停只认「分片自身致命」**（r351 Batch 13A 复盘）：`acceptance-parallel.sh` 的 `broadcast_fail` 曾经用 `FAIL `
   匹配任意单条探针失败，命中后就 TERM 该分片；`acceptance-shard.sh` 被信号打断时不写 `SHARD_SUMMARY`，
   `parallel-acceptance.mjs summarize` 于是把「计划内、但 `probes.tsv` 没行」的探针全记 `FAIL (0s)`——
   12A acc3 的真实失败只有 1 项 `coop_combat`，却因此连坐成 73 红（shard-0 承担 100/189，跑到第 28 项被杀）。
   规则：单探针失败**不得**中止分片（与串行同口径，继续跑完、汇总记 1 红）；只有 `FAIL shard-server` /
   `FAIL emit-shard` / `SIGNAL_RECEIVED` / `SHARD_SUMMARY fail>0` 才算分片致命。看到「大面积 (0s) 红」先查是不是级联中止，
   不要当成共享状态或回归。

## 2. 模块化拆分铁律

1. 新模块统一导出 `const handlers: Record<number, Handler> = { ... }`，并在 `export function registerXxx(deps: ServerDeps)` 里 `registerHandlers(handlers, 'modules/xxx.ts')`。
2. 共享能力一律 `let foo = null as unknown as ServerDeps['foo'];` 在 `registerXxx` 里赋值；**处理器体与原 `index.ts` 逐字 0 差异**。
3. **严禁 `D.xxx` 前缀改写**：会改动处理器体，且打红按原文匹配的源码守卫探针（`check-negcode-empty`、`check-chathist` 等）。
4. **可变状态禁按值绑定**：凡 `index.ts` 里会被重新赋值的 `let`（如 `lastRawIds`），不得在 `register()` 时按值拷贝，必须经 `deps` 访问器函数读取（参考 `takeLastRawIds()`，这是 997 的唯一例外）。
5. **import 别名必须保留**：`import { a as b }` 要生成 `import { a as b }`，不能按本地名直写（否则启动即 `does not provide an export named`）。
6. 导出名用标准驼峰：`skill_talent` → `registerSkillTalent`（不是 `registerSkill_talent`）；若与既有导出重名（如 `guildsync.registerGuild`），改用 `registerXxxHandlers` 并在文件头注释写明原因。
7. `core/deps.ts`：只加**显式类型**字段，禁 `any`；禁把辅助函数复制粘贴进模块（要么进 deps，要么抽到 `core/`）。
8. 依赖方向只能是 `modules -> core <- index`；模块**不得 import `index.ts`**。
9. 搬完立刻从 `index.ts` 删除旧条目；同一号不得两处注册（router 遇到重复 msgId 直接抛错终止启动）。
10. **文件下沉一层 = 所有「以文件自身位置为锚」的路径一起重算**：除 import 外，`new URL('../data/config/…', import.meta.url)`、`path.join(HERE, …)` 这类字面量必须同步改深度（r331 Batch 6A 实测：漏改则配置表读到 `server/src/modules/data/…` 直接 ENOENT，静态门禁全绿但 unit 探针红）。r335 Batch 6D 补充：root → `modules/<域>/` 是**两层**（`../data` → `../../../data`），别机械 +1；反引号模板 URL 与 `T('server/src/x.ts')` / `new URL('../server/src/x.ts', import.meta.url)` 这类探针引用也要同步，改完必须真跑该探针（e2e 探针到 connect 阶段才算 import 解析通过）。
11. **模块末尾 export + 启动烟测**：index 反向 import 的下沉函数/常量，必须在目标模块文件末尾 `export { … }`（不改声明行）；strip / wiring / coverage 都不解析 ESM 命名导出，静态全绿也可能启动即 `SyntaxError: does not provide an export named`。每次搬完用 `WORLD_FILE=/workspace/.tmp/<任务>/world-smoke.json timeout 8 node server/src/index.ts` 确认输出 `listening` 后再 commit（r342 Batch 9A 实测：acceptance 首跑 4/4 shard boot 失败，`9689f1a` 修复）。

    r344 Batch 9G 起 `gate:static` 增加 `tools/check-unresolved-symbols.mjs`（tsc --noEmit）：漏 export 在静态阶段就以 TS2305 红，漏 import 以 TS2304 红，不用等启动/全量。**启动烟测仍保留**——它验的是注册顺序与运行期依赖（名字解析正确 ≠ 注册进 router），两者互补。

12. **下沉函数必须做自由标识符审计（r344 Batch 9D）**：只比对「index.ts 顶层声明」会漏掉 index 从别处 import 的名字。实测 `strengthVerPayload` 依赖的 `csStrengthVerList`、`afExchangeBuyHandler` 的 `afExchange*/join`、`fishShopBuy` 的 `nyFish*/lzFishShopPayload` 都属此类：静态门禁全绿、8s 启动烟测也没走到这些路径，acceptance 四片全崩（173/189）。规则：每搬一块，收集函数体标识符，减去目标模块的 import/顶层声明/deps 绑定，必须为空（脚本样例 `/workspace/.tmp/b9d/check-imports.mjs` 输出 `IMPORT_AUDIT_OK`），再跑启动烟测与全量。

    搬迁还会打断探针切片锚点（r344：`taskEnvOf` 搬走后 `check-tuoguanpersist` 的尾锚点一路吃到文件尾，负向断言假红）——搬完先 `grep` 被搬符号在 `tools/` 的锚点并逐个真跑。

    **r344 Batch 9G 起本条已自动化**：`tools/check-unresolved-symbols.mjs`（tsc --noEmit，只取 TS2304/2305/2307/2614/2724 + `Property 'x' does not exist on type 'ServerDeps'`）已接入 `gate:static` 与 CI，覆盖「漏 import / 漏 export / 路径错 / deps 字段已删还按字段取」四类，取代手工自由标识符审计。手工脚本只剩机器判不了的语义（deps 绑定值语义、运行期注册顺序）。首跑在 HEAD 上抓到 11 处真漏引用（其中 3 处是运行期 ReferenceError 隐患），见 `docs/refactor-modules-plan.md` §22.13。

## 3. 逆向与改动纪律

1. 协议/UI 行为改动前，先在 `client-hot/` 定位**精确行号**并在提交说明里写出；禁止「猜客户端会怎么处理」。
2. 官方样本没有覆盖到的数值/文案，一律标注「本地设计值·非官方还原」；无样本的逻辑标 `inferred`。
3. **严禁破坏四样本官服回放锚点**（`s1 / 1948 / relogin / 1902`）：改一处帧序就要跑 `tools/run-official-replay-all.sh` 证明 4/4。
4. 源码守卫探针按「原文匹配」断言，改文案/改调用形态都会红；**先改探针再改代码**，不许为了变绿删断言。

## 4. 强制门禁（每一步都要真跑，不许口头声称）

### 4.1 单个模块搬完（缺一不可）

1. `node --experimental-strip-types --check` 或 strip 全量（当前 203/203 全过）；
2. `node tools/check-modules-wiring.mjs` → `MODULE_WIRING_OK`；
3. `node tools/check-coverage-hot.mjs` → `VERDICT=COVERAGE_GATE_GREEN`（handlers 1065 / sends 1201 不得变）；
4. `node tools/check-refactor-map.mjs` → `REFACTOR_MAP_OK`；
5. `node tools/check-proto-compat-full.mjs` → `PROTO_COMPAT_FULL_OK`；
6. 该模块的专项探针全绿；
7. 逐字校验：模块内 handler 文本 vs 迁移前 `HEAD:index.ts`，差异必须为 0（例外须单独说明并写入文档）。
8. **探针切片必须自检**（r340 Batch 7C）：凡断言「某 handler / 某函数体里有什么」的探针，一律按 `rel` 后缀在 `serverSources()` 里定位文件 + 括号配平取体（`tools/lib/server-src.mjs` 的 `sourceBySuffix` / `findHandlerBody`，或 `tools/lib/probe-anchor.mjs` 的 `guarded`）；锚点/切片失败必须**红**并打印 `anchor missing`，禁止把空串喂给 `!includes(...)` 这类负向断言（空串上恒真 = 假绿）。新增/改动探针必须附「把锚点改坏 ⇒ 必须红」的反证。

### 4.2 每 2～3 个模块（批次关口）

1. 起干净 HOT/OLD 服（各自独立 world 副本）后跑全量：
   `RELAY_URL=ws://127.0.0.1:9100 HOT_PORT=9100 OLD_PORT=19100 LOG_DIR=/workspace/.tmp/<任务名>/acc bash tools/acceptance.sh`，必须 **189/189 且 `ACCEPTANCE_ALL_GREEN`**；
2. `REPLAY_LOG_DIR=/workspace/.tmp/<任务名>/replay bash tools/run-official-replay-all.sh`，必须 **4/4**；
3. 两项都绿才允许 push；红项必须定位到「回归 / 基线既有 / 环境」之一并写进汇报。
4. **并行入口（Batch 6P 起，可选加速）**：`LOG_DIR=/workspace/.tmp/<任务名>/acc-parallel bash tools/acceptance-parallel.sh`（默认 4 分片，可 `SHARDS=N`；各分片自起 92x0/192x0 独立 HOT/OLD 对 + 独立 world 副本与 TRAFFIC_LOG，全部落在 LOG_DIR 下）；回放并行：`REPLAY_LOG_DIR=… bash tools/run-official-replay-parallel.sh`。计划单一真源 `tools/plan-parallel-acceptance.json`，由 `node tools/parallel-acceptance.mjs check` 守卫（acceptance.sh 增删探针/计划漂移即红，拒跑）。**串行版 `tools/acceptance.sh` / `run-official-replay-all.sh` 仍保留作仲裁**：并行与串行逐项结论不一致时以串行为准；两者都绿才允许 push。

### 4.3 真机口径

1. **禁止只靠静态截图判通过**。真机结论必须同时具备：
   - 流量序列（`TRAFFIC_LOG` 里的 c2s/s2c 帧序列）或 `captures/` 对照；
   - `logcat` 零异常（无 JS TypeError / 无 SIGSEGV）；
   - 重登 / 冷启动后的存档对账（`world.json` 字段与客户端显示一致）。
2. 真机不通过就如实报「未复测/未通过」，不许用「应该没问题」结案。

## 5. 汇报与文档

1. 每轮汇报 ≤1000 字（防上游截断）：只写结论、commit、门禁数字、风险与下一步；细节进 `docs/`。
2. 每批收尾只原地更新 `docs/STATUS.md`（唯一实时看板），不新开多份进度文档。
3. 提交信息格式：`rNNN Sx: <动词> <对象> (<规模>), <保证>`，例：
   `r324 S1: move shop module (91 handlers) out of index.ts, zero behavior change`。
4. 发现新的踩坑结论（工具坑、探针假红、命名坑）→ 追加到 `docs/refactor-modules-plan.md` 对应批次小节，并在 `AGENTS.md` 里补一条硬规则。

## 6. 已知不可做（冻结，不许「顺手」试试）

1. 魔盒随机属性、年兽结算、跨服 42/43、技能改造 114-122、i18n 1795、客服码 779、团本许愿 724/725：**条件在仓库外或用户明确不做**，保持沉默即正确。
2. 客户端天赋树空白、集合石 303「查看」：服务端已尽力，属客户端/样本侧限制，见 `docs/STATUS.md`「冻结边界」。
3. `1833` 重复 handler：留到 `combat_scene` 批次统一处理，此前不许动。