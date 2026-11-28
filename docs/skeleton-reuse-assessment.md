# 镇邪人 Go 端骨架 → hardtime 可用性评估

- 评估日期：2026-11-26
- 参照工程：`/vol2/1000/docker/zhenxieren/server/data/server`（宿主），本地副本 `/workspace/.tmp/zx/`
- 被评工程：`/workspace/hardtime/server/`（TypeScript，单区本地服）
- 目标：**单区可玩闭环**（不追多区/跨服/支付）

---

## 0. 一页结论

**骨架可用，但只能抄结构，不能抄代码。** 两套工程在语言、进程模型、配置表格式上没有一处能直接对接；能拿走的是 4 个模式 + 1 个已被验证的方向判断。

4 个模式：
1. **模块注册表**（`Module` 接口 + `ModuleContext` 依赖注入 + 禁止模块间直接 import）
2. **消息注册表 + 串行执行单元**（`Register` / `RegisterPlayer` 双注册 + mailbox）
3. **脏标记存盘**（整包序列化成一列，dirty 才写，先写后清）
4. **统一调度器**（tick + 每日定点，东八区）

1 个方向判断：**它自己也把玩家整包存成 `player.data` 一列 JSON**（`pkg/db/schema.go` + `game/player/saver.go`），说明 hardtime 现在的"整个世界一个 JSON"方向没错——不需要为了"像工程"去设计 200 张关系表。

可用性总表：

| # | 骨架组件 | 判定 | 优先级 | 预估成本 |
|---|---|---|---|---|
| 1 | Module 注册表 + ModuleContext | **可移植（模式）** | P0 | 2–3 人日 |
| 2 | Registry + mailbox 串行 | **可移植（部分）** | P0 | 2–3 人日 |
| 3 | 脏标记存盘 | **可移植（强烈推荐）** | P0 | 1 人日 |
| 4 | 统一调度器 | **可移植** | P0 | 1 人日 |
| 5 | DB schema（20 表）+ migrate | **半可移植** | P1 | 3–4 人日 |
| 6 | Gateway 分层加固 | **可移植（裁剪）** | P0 | 1–2 人日 |
| 7 | Combat 独立服 + worker pool | **只抄接口，不抄进程** | P1 | 2 人日 |
| 8 | Cross 跨服 | **不适用** | — | — |
| 9 | GM/后台/CDK/license | **不适用** | — | — |
| 10 | gameconfig JSON 装载 | **不适用** | — | — |

P0 合计约 **7–10 人日**；加 P1 约 **13–18 人日**。

---

## 1. 两套工程的事实底牌

| 维度 | 镇邪人（Go 端） | hardtime（TS 端） |
|---|---|---|
| 语言/运行时 | Go 1.x + Node（战斗）+ PHP（站点） | TypeScript / Node 22 |
| 服务端规模 | 679 文件 / **344,696 行**（含 146 个 `_test.go`） | 189 文件 / **69,767 行** |
| 单文件最大 | `game/module.go` 32KB | `server/src/index.ts` **17,853 行（25.6%）** |
| 模块化 | 48 个 `game/modules/*`，最大 guild 22,352 行 | 无模块层，散点文件 30 个 >500 行 |
| 进程模型 | 8 个二进制（game/gateway/combat/cross/gm…），gRPC 互通 | 单进程 Node |
| 持久化 | MySQL 20 表 + Redis（聊天 DB6）+ 雪花 ID | 单文件 `data/world.json`，`writeFileSync` 全量写 |
| 配置表 | 620 张 JSON（`pkg/gameconfig/`）+ `gamedata` loader | 1,342 个 txt（`server/data/config/`） |
| 战斗 | 独立 gRPC 服 + 4 个 node worker，跑 153,568 行 `battle_sim.js` | 服务端算 + 客户端表现（无独立战斗服） |
| 测试 | 146 个 `_test.go` | 探针脚本 + 真机自动化 |
| 运营痕迹 | 27 篇 `docs/*_操作记录.md`，开新区脚本、CDK 后台 | 无（本地服） |
| 协议覆盖 | 自有 | C2S 1002/1007、S2C 822/846（2026-11-28 门禁实测） |

---

## 2. 逐组件评估

### 2.1 Module 注册表 + ModuleContext

**它的实现**（`game/module.go:25-30`、`game/message/module.go:49-70`）：

```go
type Module interface {
    Name() string
    Init(mgr message.ModuleContext) error
    RegisterHandlers(r *message.Registry)
}
// 可选接口，按需实现：DailyResetter / WeeklyResetter / LoginDataBuilder
```

关键约束原文：`禁止模块间直接 import，跨模块调用走 ModuleManager 的类型安全 getter`。`ModuleContext` 提供 `GetDB/GetRedis/GetIDGen/GetPlayerMgr/GetGameData/GetQuestChecker/GetHeroUnlocker/GetSceneSpawner…`，接口定义在 `message` 包以避免 `modules ↔ game` 循环引用。

**hardtime 现状**：`index.ts` 17,853 行一个 `switch`，域函数（`guild.ts`/`fubenflow.ts`/`store.ts`）直接互相 import，`World` 单例到处传。没有"模块"这个概念，新增玩法 = 往 `index.ts` 里加分支。

**移植动作**：
- 建 `server/src/modules/<域>/index.ts`，导出 `{ name, init(ctx), handlers }` 或等价对象；
- 建 `ctx.ts` 定义 `Ctx`（world、proto、send、log、now、rng、config），只暴露 getter，域之间禁止直接 import；
- `index.ts` 只留 bootstrap + 注册表装配（目标 <300 行）。

**收益**：解决 17,853 行单文件的结构债；新增玩法不再改 `index.ts`；回归定位从"全局搜索"变成"打开一个模块"。
**成本**：2–3 人日（机械拆分）+ 每模块回归。
**风险**：拆错边界会让共享状态散落。**必须先产出一份"谁读写哪些 World 字段"的清单再动手**，否则拆分过程就是把全局变量换个地方藏。
**判定**：P0，最大单项收益。

### 2.2 消息注册表 + 串行执行单元（mailbox）

**它的实现**（`game/message/registry.go:53-110`）：
- `Register(msgID, Handler)`：在 gRPC 协程执行，只用于登录/心跳；
- `RegisterPlayer(msgID, PlayerHandler)`：**自动投递到该玩家的 mailbox 串行执行**，业务消息一律用这个；
- `Middleware` 链（`RecoverMiddleware` + `LogMiddleware`）；
- `SetPlayerFinder`：`playerID → (p, p.PostWait)`，handler 拿到 `p` 时已经在 mailbox 内。

`game/player/player.go:16-21`、`:591-605` 的 mailbox：`Msg{Fn, Done}`，`Post` 异步 / `PostWait` 同步等待。

**hardtime 现状**：Node 单线程 + 单 World，天然串行——**mailbox 这一层不需要移植**，这是 Go 的并发补丁，不是架构资产。
**要移植的只有注册表形态**：`msgId → handler` 的显式表 + 中间件（日志/异常/耗时）。收益是与你们已有的覆盖率门禁直接联动（覆盖率从表里生成，而不是扫 `switch` 的 case）。

**移植动作**：`handlers[msgId] = { fn, meta: { name, needPlayer, minRound } }`；中间件 `withLog/withTiming/withGuard`。
**成本**：2–3 人日。**风险**：低（纯机械），但要一次迁完，不能两套并存。
**判定**：P0。

### 2.3 脏标记存盘

**它的实现**（`game/player/saver.go:47-72`）：`SaveAll` 先 `if !p.dirty.Load() { return nil }`，序列化整包 → `UPDATE player SET … data=?` → 成功后才 `ClearDirty()`。注释明确"最坏情况多存一次，不会丢数据"。

**hardtime 现状**（问题最尖锐的一项）：`server/src/store.ts:858-862`

```ts
save(): void {
  const tmp = `${this.file}.tmp`;
  writeFileSync(tmp, JSON.stringify(this.data, null, 2)); // 全量 + 缩进 2
  renameSync(tmp, this.file);
}
```

- `world.save()` 共 **506 处调用点**；
- 当前 `data/world.json` 只有 **3 个玩家**就已经 **477KB**（缩进 2 撑大的）；
- 每次保存 = 同步 `stringify` 整个世界 + 同步写盘，阻塞事件循环。500 玩家时约 80MB，单次保存进入"秒级"，玩家会感到卡顿甚至心跳超时。

**移植动作**：
1. `world.dirty = Set<playerId | 'global'>`，`mark(id)` 替代 506 处直接 `save()`；
2. 调度器每 10s（或 200 条消息）flush：只序列化脏条目的分片（先按玩家分片，短期仍可写整包但去掉 `null, 2` 缩进）；
3. 落盘改 `fs.promises.writeFile` + 原子 rename，不阻塞主循环；
4. 下线/退出时强制 flush。

**收益**：直接解除规模天花板；顺带把 477KB 缩到 ~150KB。**成本 1 人日。风险低。**
**判定**：P0，性价比最高的一项。

### 2.4 统一调度器

**它的实现**（`game/scheduler/scheduler.go:1-40`、`game/message/module.go:17-33`）：`TickTask`（固定间隔）+ `DailyTask`（东八区定点，如 00:00 重置、23:59:50 锁榜）；注册必须在 `Start()` 之前完成；`Stop()` 用 `close(stopCh)` + `WaitGroup` 收敛；`TrackGoroutine` 追踪外部协程生命周期。

**hardtime 现状**：全仓只有一个业务定时器（`index.ts:15685` 的 AI 计时器）；每日重置靠 59 处功能内 `dayKey()` 懒判定（`smbz.ts:141`、`tantan.ts:143`、`tbcminigame.ts:64`…），逻辑重复、易漏、无法统一观测。

**移植动作**：`scheduler.ts`：`addTick(name, ms, fn)` + `addDaily(h, m, s, fn)`；把 59 处 `dayKey` 收敛为"登录时 `dailyReset(p)` 钩子 + 零点全服 tick"两条路径。
**收益**：自动存盘、每日重置、排行榜结算都有统一位置；可观测（每次执行打点）。
**成本**：1 人日 + 收敛 59 处约 1 人日。**风险**：收敛时容易改变"惰性重置"语义导致跨天重复领奖，需要逐处比对。
**判定**：P0（调度器本体）/ P1（59 处收敛）。

### 2.5 DB schema + migrate

**它的实现**：`pkg/db/schema.go` 20 张表，`CREATE TABLE IF NOT EXISTS` 启动即迁移；其中有明显的"通用 KV"逃逸口：`player_module_state`、`player_daily_field`——业务模块不必为每个功能建表。`player` 表只有 11 个索引列 + `data` 整包 JSON。

**对 hardtime 的价值**：证明"JSON 一列 + 少量索引列"是运营级工程的选择，不是偷懒。若将来要落库，最小集合是：`player`(JSON 列) / `player_mail` / `player_module_state` / `global_kv`，**4 张表起步**，不是 20 张。
**不建议现在做**：单区本地服 + 单机存档是产品特性（可备份、可 diff、可手改），换成 MySQL 只增加部署负担。
**判定**：P1，且只在"要开多区/多端共享"时才做。

### 2.6 Gateway 分层加固

**它的实现**（`gateway/session.go:1-12` 注释即清单）：
- 心跳**在网关本地应答**，不转发 gRPC（省约 50% 调用）；
- 登录前白名单：只放 `LoginReq(20103)` / `ReconnectReq(20105)`；
- `clientSign` 时效 + 防重放；`ReconnectReq` 限频；
- 15 秒未登录踢；`readLimit 64KB`、`sendCh 256`、`grpcTimeout 15s`；
- 顶号：`KickSession` 通过推送流踢旧连接；总连接数与单 IP 连接数上限（`gateway/server.go:42-50`，默认单 IP 上限 50，见 `:65`）。

**hardtime 现状**：无 ticket 层（改包直连），无明显限频/空连接超时；顶号逻辑已有（`multiplayer.ts:70 kickSameRole`）。

**移植动作（裁剪版）**：心跳本地回 + 单连接"未登录前只允许 2 个 msgId" + 每连接 QPS 上限 + 60s 空连接超时 + 单 IP 连接上限。**ticket/签名/防重放不做**（本地服无账号体系）。
**成本**：1–2 人日。**风险**：限频阈值设错会把正常连招/批量操作打断，需要可配置 + 只记录不拒绝的观察期。
**判定**：P0（前 4 项）/ 不做（ticket 部分）。

### 2.7 Combat 独立服 + worker pool

**它的实现**：`combat/service.go:17-30` 是 gRPC 服务，`//go:embed battle_sim.js`（7.9MB / 153,568 行）释放到临时目录，`engine.Pool` 起 4 个 node worker，`Submit(data, 30*time.Second)`；请求优先带 `raw_battle_json`，注释写明"与前端 battleJson 完全一致，包含 skillExtras/chariotInfo 等"。

**可抄的只有接口形状**：`Simulate(req) → resp` 纯函数边界 + 超时 + worker 数可配 + 请求/响应全 JSON。
**不要抄的**：独立进程、gRPC。hardtime 单进程里一个 `simulateBattle(json): json` 函数就够；等单场战斗 >50ms 再考虑 worker_threads。
**收益**：把战斗从"散在 handler 里的计算"变成可单测、可回放、可压测的边界。
**成本**：2 人日。**判定**：P1。

### 2.8 Cross 跨服 / 2.9 GM、CDK、license / 2.10 gameconfig

- **Cross**（`cross/*.go`，arena/chat/rank/team/silenthill/oilwar/doomsdayduel…，约 1.2 万行）：单区不需要，**不适用**。
- **GM/CDK/license**（`gmservice/`、`pkg/license/keys.go`、`php` 站点）：是商业授权 + 支付链路，**不适用**，且引入会有合规与法律噪音。
- **gameconfig**（620 张 JSON + `pkg/gamedata/loader.go`）：格式绑定它自己的游戏数值，**不适用**；但"启动时一次性加载全部配置 + 强类型 refs"这个做法值得看一眼（你们现在 1,342 个 txt 是懒加载）。

---

## 3. 明确不可移植清单（附理由）

| 项 | 理由 |
|---|---|
| 48 个业务模块代码 | 两个游戏，玩法不对应；抄了只会增加"看起来像但跑不通"的死代码 |
| 620 张 gameconfig JSON | 数值完全不同 |
| mailbox / 协程 / WaitGroup | Node 单线程本就串行，引入等于自造复杂度 |
| gRPC + 8 进程 | 单区本地服拆进程 = 运维成本 >> 收益 |
| 跨服、CDK 支付、license、GM 后台 | 超出"单区可玩闭环"范围，且有合规风险 |
| `battle_sim.js` 本体 | 那是镇邪人客户端的战斗 JS，与 hardtime 无关 |

---

## 4. 单区可玩闭环的最小改造集（P0）

按依赖顺序，每步都能独立验收、独立回滚：

**P0-1 存盘改造**（1 人日，先做，因为它不改结构）
- 动作：`dirty` 集合 + 10s flush + 去掉缩进 + 异步原子写
- 验收：500 玩家压测，保存不再阻塞主循环 >20ms；进程 kill -9 后重放，存档无丢失（flush 间隔内最多丢 10s）

**P0-2 调度器**（1 人日）
- 动作：`scheduler.ts`，接 P0-1 的 flush、每日 00:00 全服重置、23:59:50 锁榜
- 验收：注入假时钟单测覆盖 00:00:00.000 与 23:59:59.999 两个边界；连续跑 72h 无漂移

**P0-3 handler 注册表 + 中间件**（2–3 人日）
- 动作：`switch` → `handlers[msgId]` 表 + `withLog/withTiming/withGuard`
- 验收：覆盖率门禁改为从表生成，数字与改造前逐条对齐（998/1007 不变）；每条消息日志含 msgId/耗时/playerID

**P0-4 模块化拆分**（2–3 人日）
- 前置：产出"World 字段 × 读/写方"清单
- 动作：按域抽 `modules/*`，`index.ts` <300 行，域间只走 `Ctx`
- 验收：`index.ts` 行数达标；全量探针回归 + 真机 22 PASS 不变；`grep -c 'world\.' modules/*` 收敛到 Ctx 暴露的字段

**P0-5 连接层加固**（1–2 人日）
- 动作：心跳本地回、登录前白名单、每连接 QPS、60s 空连接、单 IP 上限
- 验收：压测工具模拟 200 连接刷包，服务端不崩、日志可定位；正常玩法零误伤（观察期只记不拒）

合计 **7–10 人日**。完成后 hardtime 服务端具备：结构可扩展、存档可扩展、行为可观测——即"工程感"的来源，而不是行数。

---

## 5. 成本与收益对照

| 阶段 | 人日 | 得到什么 | 没有得到什么 |
|---|---|---|---|
| P0（上表 5 项） | 7–10 | 可维护骨架、规模上限解除、行为可观测 | 跨服、支付、多区 |
| P1（combat 边界 + 落库 + 59 处 dayKey 收敛） | 6–8 | 战斗可单测、存档可迁移、重置语义统一 | 仍然是单区 |
| 参照工程全量（镇邪人现状） | 数百人日 | 48 模块 + 跨服 + CDK + 多区运营 | — |

---

## 6. 反模式（照抄会踩的坑）

1. **把 mailbox 搬进 Node**——单线程已串行，加队列只增加延迟与死锁面。
2. **把 gRPC 搬进单进程**——序列化 + 网络栈换不来任何隔离，只换来 p99 抖动。
3. **一上来拆多进程**——`gateway/game/combat/cross` 四进程对单区是纯运维负担；要拆只在"战斗 CPU 打满主循环"时拆 `combat`。
4. **抄模块名不抄边界**——它 48 个模块名对应它的玩法；照抄名字会得到一堆空壳目录。要抄的是"一个模块能自己注册 handler + 自己声明登录数据"这个能力。
5. **为了"像工程"去拆 200 张表**——它自己都用 `player.data` 一列 JSON + `player_module_state` KV 逃逸口。关系化不是工程感，可演进才是。

---

## 7. 一句话

> 这套 Go 端值得抄的是**约束**（模块不许互相 import、handler 必须注册、存盘必须过 dirty、定时必须进调度器），不是**代码**。约束抄过来，7 万行 TS 就能长成工程；代码抄过来，只会得到一份跑不通的 Go。
