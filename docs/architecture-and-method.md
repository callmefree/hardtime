# 《英雄冒险团》前后端复现工程：架构与方法论

> 面向外部读者的总览：这套工程做了什么、难在哪里、如何保证每一轮改动都可验证、可复现、可回归。
> 全部数字取自仓库当前状态（2026-11-18，第 165 轮提交 `29dbdd9`）。

## 0. 一句话概览

对一个只发布 APK + 热更资源、无任何服务端源码的手游，**从客户端逆向产物出发**重建一套协议兼容、状态一致、可被官方客户端直接连上的服务端，并用一套自动化门禁把「协议覆盖 → 回归 → 验收 → 取证 → 文档」固化成可重复的工程流程。

| 维度 | 数字 |
| --- | --- |
| 服务端 TypeScript 模块 | 118 个文件 / 39,923 行（server/src/） |
| 协议处理入口 | 870 个 handler / 732 个发送点（index.ts 11,325 行 + 117 个模块） |
| 逆向协议表（热更 1.0.482） | C2S 727 / S2C 1064 条消息（proto/hot/msgmap.json） |
| 逆向协议表（APK 原始） | C2S 226 / S2C 303（proto/msgmap.json） |
| 客户端模块（热更包） | **1,423** 个 TypeScript 模块（client-hot/，第 244 轮按 `_index.json` 校正，原记 1,418） |
| 官方配置表 | 523 张 / 44 MB（server/data/config/） |
| 验证工具 | 164 个 .mjs 探针 / 29,825 行（tools/） |
| 文档 | 90 篇 / 15,422 行（docs/） |
| 协议覆盖（热更表） | C2S 816 / 1007（81.0%），S2C 563 / 846（66.5%） |
| 提交数 | 200 |
| 单轮门禁 | 语法 + 单元 + 隔离服 e2e + 覆盖度 + 协议差分 + 回归 40 项 + 验收 77 项 + 四份文档 |

## 1. 系统分层

```
┌────────────────────────────────────────────────────────────────┐
│ 官方客户端（APK 1.0.4xx / 热更包 1.0.482）                      │
│   client-hot/ 1,423 个模块 = 唯一可信的「服务端需求说明书」     │
└──────────────┬─────────────────────────────────────────────────┘
               │ WebSocket（自定义二进制帧 + protobuf）
┌──────────────▼─────────────────────────────────────────────────┐
│ 协议层   server/src/frame.ts + proto.ts                        │
│   · C2S 8 字节头 / S2C 14 字节头，code + uuid 关联请求与回调    │
│   · 双表热更：PROTO_DIR=hot → proto/hot/（727/1064）             │
│               默认 → proto/（226/303）                          │
│   · coerce 丢弃审计（PROTO_DROP_AUDIT=1）                       │
├────────────────────────────────────────────────────────────────┤
│ 编排层   server/src/index.ts（handler 注册表 + 连接/场景/广播） │
│   · 870 handler：ctx.send / ctx.push / ctx.ack 三态             │
│   · 多连接：liveCtxs、scenePeersOf、AOI 视野与跨连接同步        │
├────────────────────────────────────────────────────────────────┤
│ 领域层   117 个模块（guildwar / damijing / hexfield / forge …） │
│   · 纯计算层（表 → 候选/成本/属性） + 状态机层（台账落档）      │
├────────────────────────────────────────────────────────────────┤
│ 数据层   server/src/store.ts（单文件 JSON 世界存档，原子写）    │
│   · PlayerRecord 逐轮扩展：背包/任务/公会/活动台账/铁匠铺/秘境  │
├────────────────────────────────────────────────────────────────┤
│ 配置层   server/data/config/ 523 张官方表（反引号分列 + 类型行）│
└──────────────┬─────────────────────────────────────────────────┘
               │
┌──────────────▼─────────────────────────────────────────────────┐
│ 质量门禁 tools/（164 探针 + 覆盖度棘轮 + 协议差分 + 回归 + 验收）│
│   · 每轮 8 步：语法 → 单元 → 隔离服 e2e → 覆盖度 → 协议差分     │
│                → 回归 40 → 验收 77 → 文档与提交                │
└────────────────────────────────────────────────────────────────┘
```

## 1.5 从 APK 到源码/协议：逆向链路（第 244 轮补）

上图的顶层「官方客户端」不是天上掉下来的：`client-hot/`、`client-js/`、`proto/hot/` 都是从 APK 与热更包里**自己解出来的**。这条链路此前只存在于操作历史里，第 244 轮把它落成文档（`docs/refs/`），每层都有可复现命令与硬证据。

| 层 | 输入 | 做法 | 产物 | 证据强度 |
| --- | --- | --- | --- | --- |
| L0 输入冻结 | `build/signed/yxmxt-local-aligned-signed.apk`（64,514,990 B）+ `backups/cache-20261114-after/update_res/`（1.0.482） | 记 sha256、版本链、9 处本地补丁台账 | `docs/refs/re-baseline.md` | hash 可复算；`versionName` 未取到（诚实边界） |
| L1 脚本 | APK `assets/assets/script/index.js`（3.35 MB）、热更同名文件（9.83 MB） | 3.8.4 是明文 **SystemJS**，按 `System.register("chunks:///_virtual/` 单行切分，保留 `_RF.push` 的 uuid | `client-js/`（591）、`client-hot/`（1,423） | **无损**：逐模块 sha256 全等 + 模块字节和与 bundle 大小完全相等（`docs/refs/verify-scripts.md`） |
| L2 资源 | 各 bundle 的 `cc.config.json` + `import/**/*.json`（PackedJson） | 解 `uuids`/`paths`/`packs`/`redirect` + PackedJson 的 `deps` 表，建 uuid↔bundle↔path 主表 | `docs/refs/asset-map.md` | **闭合**：9,204 行 / 7,609 uuid，deps 悬空 0，1,054 行「无文件」全部归因为跨包 redirect |
| L3 协议 | `captures/` 677 个真机抓包（3,310,651 帧） | 自写 wire 解析器逐字段走查，与 `proto/hot` 声明比对（只用 `hex` 不用 `data`） | `docs/refs/verify-proto.md` | **有硬伤**：97.7% 解析通过，但 2 条消息 hot 形状不对、9 组同号异义、1.577% 帧未声明 |
| L4 配置表 | APK/热更内的官方表 | 表头/类型行解析 → `server/data/config/` 523 张 | 见 §4 | 逐表可回查原始行 |

**为什么不需要「解密」**：本项目客户端脚本**未加密**（无 `.jsc`、无 XXTEA），所以外部工具（cc-reverse 等）的解密/重打包链路一律不引入；它们的价值在格式文档（`docs/refs/cocos38-build-format.md`）。同理不碰 Unity IL2CPP、不碰 smali/native 层 —— 服务端复现只需协议与配置（见 `docs/refs/android-game-re-toolchain.md` §七）。

**读法**：要判断「某条结论能不能信」，先看对应文档的「诚实边界」节；那是显式列出的推断项，不是免责声明。

## 2. 协议层：把「不可见」变成「可枚举、可断言」

### 2.1 帧格式（server/src/frame.ts:1-40）

- C2S：int16 len | int16 type | int16 msgId | int16 uuid | payload
- S2C：int32 len | uint16 type | uint16 msgId | uint16 uuid | int32 code | payload
- uuid 是请求/回调关联键：客户端 sendMsgCallBack 只认「同 uuid 的 code」，因此服务端必须区分三种发送语义：
  - ctx.send(msgId, body, code, uuid) —— 有响应类型的正式回包；
  - ctx.push(msgId, body, code, uuid) —— 主动推送，或该 msgId 只有请求类型时的回退编码；
  - ctx.ack(msgId, uuid) —— 该 msgId 根本没有响应类型，只回空载荷帧触发回调。

### 2.2 双表热更：一次切换保住两套客户端

server/src/proto.ts:15-24 用环境变量切换协议目录：PROTO_DIR=hot 走热更表（727/1064），空值走 APK 原始表（226/303）。
这带来一个反复出现的约束：**同一个 msgId 在两表里的字段集不同**（旧表常少 1~3 个字段，甚至整段不存在）。于是形成固定模式：

```ts
if (!isHot()) return ctx.ack(msgId, uuid);   // 旧表连请求类型都没有 → 只回 code
ctx.send(msgId, body, 0, uuid);              // 热更表走完整载荷
```

反向做法是只在热更表追加新字段，避免旧表 coerce 静默丢字段（会记 SEND_KEY_DROP_OLD）。

### 2.3 丢弃审计：让「静默失败」显形

protobufjs 在 defaults:false 下有两类静默行为，全都踩过：

1. 响应类型里不存在的键被静默丢弃 → PROTO_DROP_AUDIT=1 时打印 PROTO_DROP ... keys=，把「服务端算了却发不出去」变成可查日志；
2. 空 repeated 字段被整体省略 → 客户端拿到 undefined，随后 .length / .map / 裸下标直接 TypeError。

由此形成铁律：**客户端会裸解引用的 repeated 字段，服务端至少发 1 行**（榜单、商店列表、方案列表、战报、属性数组……）。

## 3. 服务端：从「能登录」到「多人联机」

### 3.1 handler 注册与状态归属

- 全部 C2S 入口集中在 server/src/index.ts:1034 起的 handlers 表，签名统一 (d, ctx, uuid)；
- ctx.player 可空：旧表缺失的号、或未登录下的号，必须自己兜底；
- 世界状态只有一个来源：world（server/src/store.ts），改动后 world.save()；
- 单文件 JSON 存档是刻意选择：原子写、可直接 diff、测试探针能读能改（fixture 即测试夹具）。

### 3.2 多连接与场景实例

- liveCtxs 记录在线连接；scenePeersOf(ctx) 给出同场景玩家，公会/队伍/竞技场/PvP 的跨连接同步都基于它；
- 场景实例有独立生命周期（副本 / 矿场 / 幻境 / 秘境），退出与重连要重新广播在场名单；
- 推送型系统（排行、红点、货币、属性）统一走 ctx.push，并由探针断言「帧号 + code + 载荷非空」。

### 3.3 领域模块的两种形态

| 形态 | 例子 | 职责 |
| --- | --- | --- |
| 纯计算层 | forge.ts / decompose.ts / equips.ts / arenarank.ts | 表 → 候选池/成本/属性/评分，无副作用，可单测 |
| 状态机层 | hexfield.ts / guildmine.ts / damijing.ts / tbcminigame.ts | 台账落档、跨日重置、阶段推进、结算 |

这种切分让「配置表拟合」与「业务状态」可以分别验证：单元测试打纯计算层，e2e 打状态机层。

## 4. 配置表拟合：523 张表的现实约束

- 表格式：反引号分隔（代码里统一 String.fromCharCode(96)），第 1 行列名、第 2 行类型、第 3 行起数据；
- 常见坑：CRLF 行尾让最后一列表头带上回车符（曾使整列查表恒空）、同名列多语义、数值列混字符串、缺表时客户端仍会读；
- 统一做法：模块内 Map 缓存 + try/catch 缺表回空 + 列名常量集中声明；缺表时降级为「可解释的占位」并在文档写明边界。

## 5. 客户端契约驱动的实现纪律

服务端写什么字段，完全由客户端读什么决定。逆向出的契约清单（每轮都在扩充）：

| 契约 | 事故形态 | 处理 |
| --- | --- | --- |
| 空 repeated | undefined.length / .sort() TypeError | 至少 1 行占位 |
| 裸下标 | arr[i] 越界 | 定长下发（8 项战力、4 行品质设置等） |
| 服务器号 | serverId.match(/s(\d+)/)[1] 无空守卫 | 统一 sN 形状 |
| 时间单位 | 秒/毫秒混用 | 用客户端算术反推（endTime - now） |
| 字段拼写 | curTouxinag、guildHramRank 等原样拼错 | 严格照抄 proto |
| 回调式响应 | 只判 code，不读载荷 | ctx.ack，并确认不进 S2C 覆盖口径 |
| 双表字段差 | 旧表少字段被静默丢弃 | isHot() 分流 |

## 6. 质量门禁：把「我觉得对」换成「机器证明」

每轮固定 8 步，缺一步不算完成：

| # | 步骤 | 工具 | 通过判据 |
| --- | --- | --- | --- |
| 1 | 语法 | node --check / --experimental-strip-types --check | 全部 OK |
| 2 | 单元 | tools/check-*.mjs --unit | 断言全绿（纯计算层） |
| 3 | 隔离服 e2e | PORT=9106 PROTO_DIR=hot | 帧级断言全绿，连跑两次幂等，日志零 error |
| 4 | 覆盖度棘轮 | tools/check-coverage-hot.mjs | C2S/S2C 不低于基线（只升不降） |
| 5 | 协议差分 | tools/check-proto-compat-full.mjs | PROTO_COMPAT_FULL_OK、blocked_signals=0 |
| 6 | 回归 | tools/regress.sh（默认表 9100） | 40 / 0 |
| 7 | 验收 | tools/acceptance.sh（9100 热更 + 19100 旧表） | 77 / 0、ACCEPTANCE_ALL_GREEN |
| 8 | 文档与提交 | 四份文档 + 覆盖度文档 + 语义化 commit | 段落唯一、数字一致、工作树干净 |

### 6.1 覆盖度棘轮（ratchet）

tools/check-coverage-hot.mjs 同时做三件事：

1. 扫描 server/src/** 统计「有 handler 的 C2S 号」与「实际发出的 S2C 号」；
2. 扫描 client-hot/** 统计「客户端真的有消费者的 S2C 号」，据此判定某号是否计入覆盖；
3. 与 BASELINE 比较，下降即失败 —— 于是每轮只能抬基线，不能悄悄退化。

口径细节都写进了工具注释：回调式响应（只在 MessageProto.ts 出现、无 netFun/addEvent 消费者）不计入 S2C；无响应类型的号只 ack。

### 6.2 探针幂等：可重复才有意义

- 读 fixture 当前状态判分支，而不是假设初始状态（例如重铸次数已达上限时断言 -1 分支）；
- 需要干净基线时用显式复位脚本（reset-*.cjs），不做隐式假设；
- 只信「帧级断言 + 服务端日志」，不信固定 sleep：多次踩到 300ms 不够、ack 实际 333ms 才到的竞态，统一改成有界轮询 waitAck / waitF。

### 6.3 取证与重放

- 服务端把每帧写进 captures/traffic-*.jsonl（record()，含 msgId/uuid/code/hex）；
- 固定命名的取证 fixture（如 traffic-arena-pvp-m4.jsonl）由 tools/audit-evidence.py 与 tools/check-*-evidence.mjs 校验 DECODE_MATCH；
- 事故教训：曾误删 7 个固定取证 fixture（captures/ 不入库），处置是「用原探针在隔离服重放 → 按 msgId 过滤重建 → 重新自检」，并把抓包扫描从整文件读取改为 4MB 分块流式读取，避免大日志撞 ERR_STRING_TOO_LONG。

## 7. 单轮闭环方法论

```
选族 → 读契约 → 写代码 → 快门禁(1-5) → 慢门禁(6-7) → 文档 → 提交
  │        │          │            │              │           └ 四份文档 + 覆盖度 + commit
  │        │          │            │              └ 回归 40/0、验收 77/77（互斥串行）
  │        │          │            └ 语法/单元/隔离服/覆盖度/协议差分
  │        │          └ 计算层 + 状态机层 + handler + 探针
  │        └ client-hot 逐文件核对：谁发、谁收、读哪些字段
  └ 缺口清单 → 按「配置齐全度 × 客户端可达性 × 复用度」排序
```

关键取舍：

- **选族优先「能真跑」**：配置表齐全、客户端有真实入口、能复用既有 helper 的族先做；配置缺失的（如 BaoShi 1961-1977）明确列为阻塞不动；
- **诚实边界写进文档**：每轮写清「没建模什么」（不写背包、不扣道具、不做属性预览……），避免把占位当实现；
- **失败先分诊**：探针红 ≠ 代码错。固定 sleep 抖动、多连接竞态、fixture 漂移、宿主 relay 掉线，都先单跑复现再决定改代码还是改环境。

## 8. 复杂度来自哪里

1. **契约不可见**：没有接口文档，只能从 1,423 个模块里反推字段语义，且字段名常拼错、单位不统一；
2. **双表并存**：同一份代码要同时满足 APK 表与热更表，字段差会被静默丢弃，只有差分工具能发现；
3. **空值与裸下标**：protobuf 省略空 repeated，客户端却裸解引用，任何「省一行」都会在真机上炸；
4. **状态耦合**：一个号往往同时改背包、货币、台账、红点、推送，任一处不落档就会在下次登录回归；
5. **验证成本**：77 项验收串行 30-60 分钟、40 项回归约 4 分钟，探针之间会互相污染 fixture，必须严格串行与复位；
6. **跨连接**：组队/公会/竞技场/PvP 的断言需要多连接编排，固定等待必然抖动，只能有界轮询。

## 9. 当前数据看板

| 指标 | 数值 | 说明 |
| --- | --- | --- |
| C2S 覆盖 | 816 / 1007（81.0%） | 缺口 191，集中在深层战斗/时装/赛季系统 |
| S2C 覆盖 | 563 / 846（66.5%） | 缺口 283，含回调式与表外号 |
| handler / 发送点 | 870 / 732 | DEAD_SENDS=0 |
| 回归 | 40 / 0 | 默认表 9100 |
| 验收 | 77 / 0 | 热更表 9100 + 旧表 19100 |
| 协议差分 | PROTO_COMPAT_FULL_OK | blocked_signals=0 |
| 单轮文档 | 4 + 1 | status / final-acceptance / p2-progress / HANDOVER-next + 覆盖度 |

## 10. 已知阻塞与边界（不动）

- BaoShi 1961-1977：配置表缺失，无表可拟合；
- MagicBox 1291/1292/1303/1304：随机属性模型缺表，客户端行为不可判定；
- 真机双开验收：需要物理设备与冷启动，非自动化可覆盖。

## 11. 复现路径（最常用命令）

```bash
# 起热更表服务（验收用）
PORT=9100 PROTO_DIR=hot WORLD_FILE=server/data/world.json node --experimental-strip-types server/src/index.ts
# 起旧表服务
PORT=19100 WORLD_FILE=/workspace/.tmp/m4-hot-switch/world-old2.json node --experimental-strip-types server/src/index.ts
# 单探针（隔离服）
PORT=9106 PROTO_DIR=hot WORLD_FILE=/workspace/.tmp/<round>/world.json node tools/check-forge.mjs
# 覆盖度 / 协议差分 / 回归 / 验收
node tools/check-coverage-hot.mjs
node tools/check-proto-compat-full.mjs
bash tools/regress.sh
LOG_DIR=/workspace/.tmp/<round>/logs bash tools/acceptance.sh
```

## 12. 一页结论

这套工程的价值不在「实现了多少个号」，而在**把不可见的协议契约变成可枚举、可断言、可回归的资产**：每个号都有 handler、探针、覆盖度口径、文档段落与提交记录；任一改动都能在 8 步门禁里被机器判定「有没有变坏」。

因此它可以长期、增量、可审计地推进 —— 这正是面对「无服务端源码 + 双表并存 + 千级消息」时唯一可行的工程姿势。
