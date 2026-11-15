# M4 长尾 · 拍卖行（交易）跨连接实时同步（第 69 轮，2026-11-15）

> 阶段：M1 ✅ / M2 ✅ / M3 ✅ / M4 长尾推进中。自动 goal_round 6/50，用户 m02589 已授权 M1–M4 全量自主推进。按「日常联调全走多并发虚拟客户端探针、不频繁操作真机」纪律离线推进，全程零设备写入。唯一暂停门禁已在第 64 轮达成（真机 --keep 部署 PASS + 《人工验收清单》已出），本轮不停。

## 1. 范围与选增量理由

- 目标：把 M3 总目标里的「交易」从单机内存模拟推进到「一份全局共享状态 + 跨连接实时刷新」。
- 公会（`server/src/guild.ts`）是 `p.guild` 挂在每个 PlayerRecord 上的独立单机态，test1 与 test2 各建各的、互不相干，跨连接同步没有真实语义，本轮放弃。
- 拍卖行天然全局共享 `world.auction()`（World.setAuction + 原子 save），且 164 上架 / 161 下架 / 162 购买改完共享表后只回触发者单连接，是聚焦、可用多并发虚拟客户端探针验证的缺口。

## 2. 客户端消费者级复核（决定推什么）

| 事实 | 位置 | 结论 |
|---|---|---|
| AuctionManager 监听 S2C_163 | `client-hot/AuctionManager.ts` initEvent 注册 `addEvent(h.S2C_163, ...buyInfoListUpdate)` | 服务端主动推 163 会刷新其他连接市场页 |
| 161/164/166/169/171 同为列表刷新 | 同文件 initEvent | 本轮统一用 163 作为扇出消息，语义最贴近 buyInfoListUpdate |
| buyInfoListUpdate 读 t.pmUnionList | `client-hot/AuctionManager.ts` | 新挂牌必须能被 pmUnionList 全量聚合看见（pmList 只切前 6 条，6 条 seeds 已占满） |
| 无 netFun 注册的消息以 msgId 为事件名 emit | `client-hot/NetClient.ts` dispatch `this.netFun[n]?this.netFun[n].call(this,e,o):c.instance.emit(n,e,o,l)` | NetClient.ts 的 netFun 注册 121 个 id，160-171 区间 auction_reg=[]（0 命中），故 163 走 EventCenter 事件，uuid=0 主动推送同样触发 |
| EventProxy.addEvent 用 EventCenter.instance.on | `client-hot/EventProxy.ts` | 与 dispatch 的 emit(n, ...) 对接 |

## 3. 消息表 OLD/HOT 交叉（全 SAME，无需双表适配）

| 消息 | OLD req / resp | HOT req / resp | 结论 |
|---|---|---|---|
| S2C_161 | IdMsg / PaiMaiList | 同 | SAME |
| S2C_162 | AuctionBuyReq / None | 同 | SAME |
| S2C_163 | PMSearch / PaiMaiList | 同（PMSearch 多 itemLvs=12 / verNum=13，不影响本增量） | SAME |
| S2C_164 | AuctionShelvesReq / PaiMaiList | 同 | SAME |
| S2C_166 | IntMsg / PaiMaiList | 同 | SAME |
| S2C_169 | 空 / RecordsList | 同 | SAME |
| S2C_170 | IdMsg / SJShowReq | 同 | SAME |
| S2C_171 | PMSearch / PaiMaiList | 同 | SAME |
| S2C_10 / S2C_20 | ItemsChangeResp / ErrorMsg | 同 | SAME |

- 10 项逐项 SAME，故拍卖增量没有 `isHot()` 双表适配需求；仍按纪律 TABLE=old / TABLE=hot 双跑端到端留证。
- proto 定义：`proto/gamepb.proto:654` AuctionShelvesReq、:665 AuctionBuyReq、:671 AuctionInfoRes、:685 PaiMaiList、:710 AuctionUnion、:721 PMSearch；`proto/hot/gamepb.proto:807-888` 同名同字段。

## 4. GAP 精确落点（改动前）

| 动作 | 改动前行号 | 现状 |
|---|---|---|
| 164 上架 | `server/src/index.ts:845` | 校验背包、扣 rec.count、生成 listing 并 `auctionAll().push` + `world.save()` 后 `ctx.send(164, auctionMine(ctx), 0, uuid);` 只回触发者 |
| 161 下架 | `server/src/index.ts:860` | splice 挂牌、退回背包、save 后 `ctx.send(161, auctionMine(ctx), 0, uuid);` 只回触发者 |
| 162 购买 | `server/src/index.ts:882` | 扣钱 / 加背包 / splice / save / pushAttrs 后 `ctx.send(163, page, 0, 0);` 只回触发者，无配对响应 |

- `auctionPage(ctx, d)` 先 `auctionAll().filter(l => l.sellerId !== me)` 再切 pmList 前 6 条 + pmUnionList 全量聚合，故**每个连接的 163 载荷必须单独算**（否则 A 会看到自己挂牌，B 会漏看 A 的）。

## 5. 实现

### 5.1 `server/src/auctionsync.ts`（新建，40 行，纯逻辑零循环依赖）

- `export interface AuctionPeer { connId:number; player:PlayerRecord|null; send(msgId, body, code?, uuid?):void; log(...args):void }` —— 只依赖 Ctx 结构子集，避免与 `index.ts` 循环 import。
- `export function auctionPeers<T extends AuctionPeer>(trigger:T, all:Iterable<T>):T[]`：排除 `c.connId===trigger.connId`、排除 `!c.player`（未进游戏）、按 connId 去重、保持输入顺序。
- 文件头注释记录客户端机制（AuctionManager initEvent 监听 163 / NetClient dispatch 对无 netFun 注册消息 emit(n, ...)），便于后续维护。

### 5.2 `server/src/index.ts` 5 处原子编辑（OLD / 默认路径逐字节不变）

| 位置 | 改动 |
|---|---|
| `:33` 后 | 加 `import { auctionPeers } from ./auctionsync.ts;` |
| `:273-275`（auctionMine 后、handlers 前） | 新增 helper `broadcastAuction(trigger:Ctx)`：`for (const c of auctionPeers(trigger, liveCtxs)) c.send(163, auctionPage(c, {}), 0, 0);` + `trigger.log(...)` 记录扇出数 |
| `:855-856`（164 上架） | `ctx.send(164, auctionMine(ctx), 0, uuid);` 后加 `broadcastAuction(ctx);` |
| `:871`（161 下架成功分支内） | `if(p && idx>=0){... world.save(); broadcastAuction(ctx); ctx.log(...); }` —— **无效下架（id 不存在）不误推给其他连接**；末尾 `:873` 仍保留 `ctx.send(161, auctionMine(ctx), 0, uuid);` |
| `:894-895`（162 购买） | 把 `const page=auctionPage(ctx,{}); ctx.send(163,page,0,0);` 改为 `ctx.send(163, auctionPage(ctx, {}), 0, 0); broadcastAuction(ctx);` |

- `node --check server/src/index.ts` 与 `node --check server/src/auctionsync.ts` 均 NODE_CHECK_OK exit=0。

## 6. 多并发探针 `tools/check-auction-sync.mjs`（新建，check-* 前缀不被 regress.sh 收录）

- `--unit`：纯逻辑 9 断言（exclude trigger by connId / exclude player=null / dedup by connId / empty all / all peers selected / trigger repeated still excluded / player object counts as logged in / keeps input order / only null-player others → empty）。
- 端到端 A/B/C 三 ws：A=test1(pmwfpcy8646b)、B=test2(pm3test2)、C 只 open 不登录（player=null 旁观）；`TABLE=old|hot` + `PORT` + `HOST` + `WORLD_FILE` 可配；X_TID=it-1→I0050001、Y_TID=it-3→I0020133。
- 6 步 22 断言：① A 上架 X → A 拿 164 uuid 回显 / B 收 163 且 union 含 X / C 静默 / A 也收 163；② B 上架 Y → A 收 163 且 union 含 Y 但 **EXCLUDES X**（个性化载荷证据）；③ 无效下架 ghost → A 拿 161 但 B 无 163（不误推）；④ B 买 A 的 X（162）→ A/B 均收 163、C 静默；⑤ B 下架 Y（161 成功）→ A 收 163、C 静默；⑥ 所有 163 帧 uuid=0 / code=0 / PaiMaiList 可解码 / totalCount 为 number。
- `unionIds(f)=f.d.pmUnionList.map(g=>String(g.id))`；末行 `PASS|FAIL auction-sync` + process.exit。

## 7. 验证（全绿）

| 项目 | 服务 | 结果 |
|---|---|---|
| 全量回归 `TALENT_STRICT=1 bash tools/regress.sh` | 9100 OLD 新代码（server/data/world.json 正本，回归前从备份恢复） | **40 passed, 0 failed** → docs/p2-regress.md |
| `TABLE=old PORT=19101 node tools/check-auction-sync.mjs` | 19101 OLD 新代码 + 独立 world-old.json | **22/22** `PASS auction-sync`（fanoutFrames=5） |
| `node tools/check-auction-sync.mjs --unit` | 纯逻辑 | **9/9** `PASS auction-sync-unit` |
| `TABLE=hot PORT=19102 node tools/check-auction-sync.mjs` | 19102 PROTO_DIR=hot 新代码 + 独立 world-hot.json | **22/22** `PASS auction-sync`（fanoutFrames=5） |
| `node tools/coverage.mjs` | 静态 | handlers=146 / seen=114 / seenTodo=0 / S2C 已下发 **122/303**（163 原本已下发，本轮不新增 msgId） |
| 取证独立解码 | 19102 HOT traffic | `DECODE_MATCH 3/3`（roundtrip hex + toObject 字段对等） |

- 三个服务（9100 / 19101 / 19102）均为**改代码后重启**加载新代码，curl 均 HTTP 426 就绪；19100 旧服务全程不动。

## 8. 决定性取证 `captures/traffic-auction-sync-m4.jsonl`

- 从 19102 HOT traffic（40 行）筛 `kind=s2c && msgId=163 && uuid=0` 得 5 帧，按 hex 去重写 **3 帧**（14592 B / md5 9f6a4ef055f5207f4aed97fd59279a8e）。
| # | name | code | uuid | hexlen | pmList | totalCount | pmUnionList |
|---|---|---|---|---|---|---|---|
| 1 | PaiMaiList | 0 | 0 | 2024 | 6 | 6 | 6 |
| 2 | PaiMaiList | 0 | 0 | 1998 | 6 | 6 | 6 |
| 3 | PaiMaiList | 0 | 0 | 1614 | 5 | 5 | 5 |
- **hexlen 三种不同值**证明扇出载荷按连接个性化（auctionPage 各自过滤自己挂牌），不是同一份广播；全部 uuid=0 / code=0 证明是服务端主动推送而非请求回显。
- 受 `.gitignore:7` 的 `**captures/*.jsonl` 忽略、不进 git；由隔离 HOT 服务（`PROTO_DIR=hot PORT=19102` + 独立 WORLD_FILE 副本）复现。

## 9. 设备零写入复核

- `JS=61630948858302b8041853cf08ac77dc` / `MAN=ff4fe57925e5358fa8808732ffdccb36` / `PID=15231` / `update_res_temp ABSENT`，M4 --keep 补丁保持原状；本轮未做任何 adb 写入 / 冷启动 / 改 APK 内 assets。

## 10. 诚实边界

- 只销账「164/161/162 三动作后 S2C_163 扇出给其他在线连接、按连接个性化过滤自己挂牌、无效下架不误推、未登录连接不收」这一块，**不等于完整交易系统还原**：无跨服 / 无离线成交记录持久化 / 无公会商店 / 价格与税率为本地拟合值，不宣称官方一致。
- 公会仍是 `p.guild` 每玩家独立单机态（跨连接同步无真实意义，本轮放弃）；PvP、多场景实例、C2S 727 / S2C 1064 全协议、长尾 S2C 清零、`update_res` 前端交互修复仍未完成，均受 `docs/final-acceptance.md` 硬限制约束。
- 扇出正确性由多并发虚拟客户端探针验证，**真机双端同屏仍须用户人工双开验收**，Agent 不代填通过；《人工验收清单》见 `docs/multiplayer-m3.md` 第 8 节。
- 第 65/66/67/68 轮把「交易未接 liveCtxs」列为未完成是当时快照，本轮已在自动化探针层就拍卖行部分销账（按纪律保留原文不删改）。

## 11. 复现命令

```bash
cd /workspace/hardtime
node tools/check-auction-sync.mjs --unit                     # 纯逻辑 9/9
PROTO_DIR=hot PORT=19102 WORLD_FILE=/workspace/.tmp/m4-r69/world-hot.json \
  TRAFFIC_LOG=/workspace/.tmp/m4-r69/regress/traffic-19102.jsonl node server/src/index.ts &
TABLE=hot PORT=19102 WORLD_FILE=/workspace/.tmp/m4-r69/world-hot.json node tools/check-auction-sync.mjs   # 22/22
TABLE=old PORT=19101 WORLD_FILE=/workspace/.tmp/m4-r69/world-old.json node tools/check-auction-sync.mjs   # 22/22
TALENT_STRICT=1 bash tools/regress.sh                        # 40/0（需 9100 OLD 新代码服务）
node tools/coverage.mjs                                      # 146 / 122-of-303
```
