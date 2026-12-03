# 英雄冒险团 · 前后端复现工程（hardtime）

对一个已上线手游的**服务端与客户端协议做完整复现**：用 Node 24 原生 TypeScript 重写游戏服务端，按客户端真实协议（C2S / S2C）逐个消息号实现，目标是「官方客户端能连上自建服务端并把游戏玩通」。

## 现在到哪了

| 指标 | 数值 |
| --- | --- |
| C2S 已实现 | **1002 / 1007**（99.5%） |
| S2C 已下发 | **822 / 846**（97.2%；两表均无 resp 类型的 0 个，可下发口径已下发 97.2%） |
| 未实现唯一协议号 | **25**（硬阻塞 20 / B 类待补模型 0 / C 类无行为 5） |
| 全量验收 | 189/189 绿（9100 HOT + 19100 OLD 双表） |

> 数字由 `node tools/roadmap.mjs` 从覆盖率工具实时生成，**以 [docs/ROADMAP.md](docs/ROADMAP.md) 为准**；本表可能落后于最新提交。

**接手第一站 → [docs/ROADMAP.md](docs/ROADMAP.md)**：一页看完现状、剩余缺口与 10 个硬阻塞族（B 类已于第 212 轮清零；每族的解锁条件见 [docs/github-issues/](docs/github-issues/)）。

## 快速开始

```bash
npm i                                              # protobufjs + ws
node --experimental-strip-types server/src/index.ts   # 默认监听 9100（PORT 可覆盖）

# 门禁（改完代码跑这几条）
node tools/check-coverage-hot.mjs          # 覆盖率门禁 → COVERAGE_GATE_GREEN
node tools/check-proto-compat-full.mjs     # 双表协议兼容 → PROTO_COMPAT_FULL_OK
bash tools/regress.sh                      # 默认表全量回归（需先起 9100）
HOT_PORT=9100 OLD_PORT=19100 bash tools/acceptance.sh   # 完整八步 189 项
bash tools/run-official-replay-all.sh                     # 官服四样本回放一次跑完（独立起服，不需要 9100/19100）
```

服务端同时支持两张协议表：默认表（APK 包）与热更表（1.0.482），代码里用 `isHot()` 分叉；`PROTO_DIR=hot` 切到热更表运行。

## 目录

| 路径 | 作用 |
| --- | --- |
| `server/src/` | 服务端（Node 24 原生 TS）：`index.ts` 为启动入口 + 剩余 handler 表；`core/` 是共享骨架（类型/路由/依赖注入），`modules/` 按玩法迁出 handler（Stage 1 进行中） |
| `proto/` `proto/hot/` | 两套协议描述（`msgmap.json` 消息号→类型、`schema.json`、`gamepb.proto`） |
| `client-hot/` `client-js/` | 官方热更包 / APK 包拆出的具名 JS 模块（协议消费者的判断依据） |
| `tools/` | 拆包、协议反生成、覆盖率测绘、门禁、探针、验收脚本 |
| `docs/` | 全部工程文档（路线图、逐轮验收记录、各玩法模块说明） |

## 文档地图

- [docs/ROADMAP.md](docs/ROADMAP.md) —— 现状与剩余工作（生成物）
- [docs/00-overview.md](docs/00-overview.md) —— 怎么跑起来、目录职责
- [docs/final-acceptance.md](docs/final-acceptance.md) —— 逐轮决定、决定性数字与每条「诚实边界」
- [docs/HANDOVER-next.md](docs/HANDOVER-next.md) —— 交接（首部「最新状态」）
- [docs/manual-acceptance.md](docs/manual-acceptance.md) —— 人工真机/双开验收清单（离线探针覆盖不到的部分）
- [docs/proto-coverage-hot.md](docs/proto-coverage-hot.md) —— 协议覆盖明细（生成物）
- [docs/next-phase-plan.md](docs/next-phase-plan.md) —— 里程碑 M1–M4 计划与交付状态

## 免责声明

本仓库用于**个人学习与技术研究**（协议逆向、服务端架构复现），不含官方安装包、美术资源与商业素材的分发；`input/`、`build/`、`captures/` 等目录默认不入库。请勿将本项目用于任何商业用途或侵犯版权方的权益。
