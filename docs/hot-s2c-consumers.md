# 热更客户端 S2C 消费者测绘与第 4 项补发清单（2026-11-15，第 57 轮三机制更正）

> 数据来源：官方热更包 1.0.482 的 `client-hot/`（1423 模块，拆自 `backups/cache-20261114-after/update_res/assets/script/index.js`）。
> 目的：用真实消费者替代猜测，定位「可安全补下发」的 S2C，并如实标注硬限制边界。
> 复跑：`python3 tools/scan-s2c-consumers.py [--json PATH]`（只读，`SELFCHECK OK` 为锚点自检）。

> **本轮更正（重要）**：第 56 轮清单只认 `netFun[S2C_N]` 一套消费者，据此得出「协议层原样回显路线已到头 / 真待办=[]」。
> 本轮源级复核发现客户端还有 `EventProxy.addEvent(S2C_N, cb)`（走 `EventCenter.emit` 回退层）与 `RECEIVE_MSG` 过滤层两套消费者；
> 补齐后 `addEvent` 层又找出 6 个可原样回显的候选并落地。第 4 项从 112/303 增至 **118/303**，第 56 轮的「到头」结论只在 M1 单机制内成立。

## 1. 本轮交付（第 4 项可取证增长）

| 项 | 结果 | 证据 |
|---|---|---|
| 新增 6 个原样回显 handler | `server/src/index.ts`：62(Id2Msg) / 402、498、748(IntMsg) / 500、642(IdMsg) | `node --check` OK；6 号均不在 `netFun` 注册表，响应走 `EventCenter.emit` 回退层被 `addEvent` 监听器消费 |
| 新增探针 `tools/probe-s2c-addevent.mjs` | 13 项断言（7 echo + 6 零值非空帧防呆） | `PORT=19100 TALENT_STRICT=1 node tools/probe-s2c-addevent.mjs` → PASS s2c-addevent |
| 隔离全量回归 | 38 passed / 0 failed | `TALENT_STRICT=1 PORT=19100 bash tools/regress.sh` → `docs/p2-regress.md`（37→38 探针） |
| 真实值取证 | 6 帧（62/402/498/500/642/748 各 1 帧非零真实值） | `captures/traffic-s2c-addevent-19100.jsonl`（仅 kind=s2c 真实值帧，不复制 c2s 帧） |
| coverage | handlers=145 / C2S seen=114 / S2C 未下发 185 / 303 → **已下发 118 / 303** | `node tools/coverage.mjs` → `docs/p2-coverage.md`；较上轮 112/303 净增 6 |

纪律：隔离端口 19100 起新代码服务（独立 `WORLD_FILE` / `TRAFFIC_LOG`），不重启 9100 老服务、不写真机；取证只留 kind=s2c 真实值帧，不把探针合成 c2s 计入「客户端实测 114」。

## 2. 【本轮更正】消费者模型从单机制升级为三机制

第 56 轮的 `tools/scan-s2c-consumers.py` 只解析 `netFun[ln.S2C_N]`，漏了后两层。本轮源级证实分发核心（`client-hot/NetClient.ts` 的 `onDealMessage(n,t,e,a,i=3)`）：

```
this.netFun[n]?this.netFun[n].call(this,e,o):c.instance.emit(n,e,o,l),c.instance.emit(u.RECEIVE_MSG,n)
```

- **M1 `netFun[S2C_N]`**：NetClient 内直接注册的函数表，命中时 `.call(this, code, body)`。共 **121** 个 id。
- **M2 `addEvent(S2C_N, cb)`**：`netFun` 无此 id 时按 msgId 作事件名 `c.instance.emit(n, code, body, errObj)` 回退。`client-hot/EventProxy.ts` 的 `addEvent(e,t,n,s){this._eventDispatcher.on(e,t,n,s)}` 默认绑定到 `EventCenter.instance`（全库无自定义 dispatcher 的 `EventProxy.create` 第二参）；`MessageProto.ts` 枚举 `S[S.S2C_62=62]=...` 的值就是数字 62 = msgId，故事件名与 `emit(n,...)` 对齐。`addEvent` 前缀别名 20+ 种（y/d/u/p/l/f/m/C/o/g/S/…/D），全部 `S2C_` 键为数字。共 **737** distinct。
- **M3 `RECEIVE_MSG` 过滤层**：`NetClient` 恒发 `RECEIVE_MSG` 通道，少量 Manager 在此按 msgId 过滤。窗口内命中 9 个 id。

回调签名统一：M1 `.call(this,e,o)` 与 M2 `emit(n,e,o,l)` 第一参=code、第二参=body。M1&M2 重叠仅 `[635]`，三机制并集 **860**（落旧 303 范围 = 229）。

## 3. 消息表交叉（旧 APK 表 vs 热更表）

| 维度 | 旧 APK 表 | 热更表 1.0.482 |
|---|---|---|
| C2S | 226 | 727 |
| S2C | 303 | 1064 |

旧表是热更表的严格子集（`strict_superset=True`）：旧 303 个 S2C 号在新表全部存在，新表另有 761 个新号。详见 `docs/hot-msgmap-diff.md`。进度口径仍以旧表 303 为准。

## 4. 三机制权威计数（取证后复跑 `tools/scan-s2c-consumers.py`）

| 指标 | 值 |
|---|---|
| M1 netFun 注册 | 121 distinct（min=1 max=2089），∩新表 119、不在新表 `[43,792]`、∩旧 303 = 76、空回调 `[183,185,194]` |
| M2 addEvent 去重 | 737（min=37 max=2149），∩旧 303 = 152 |
| M3 RECEIVE_MSG | 9 个 id `[37,53,65,199,581,693,1147,1461,1781]`，∩旧 303 = `[37,53,65,581,693]` |
| 三机制并集 | 860，∩旧 303 = 229；M1&M2 重叠 `[635]` |
| handlers / 已下发 | 145 / s2c distinct 118 |
| 旧 303 未下发 | **185** |

**185 个未下发 S2C 按消费者重分类**：M1 netFun = 38 / M2 addEvent-only = 97 / M3-only = 1 / 三机制都无消费者 = **49** = `[25,26,27,39,40,56,57,61,153,181,186,187,198,215,244,247,262,269,278,281,316,319,327,351,355,403,408,409,474,499,501,502,541,542,543,564,591,611,651,672,673,694,695,702,714,717,720,740,742]`。

## 5. 协议层「请求→原样回显」路线：M1 到头，M2 补出 6 个

判据：有消费者 + 属旧 303 + 非空回调 + 旧/新 `req` 与旧/新 `resp` 四表同名（可安全原样回显、不构造业务数据）。

- **clean M1** = `[13,14,58,188,189,190,461]`（第 56 轮已穷尽，无 handler 真待办 = `[]`）。
- **clean M2** = `[62,272,373,402,498,500,642,748]`（本轮新增发现）。
- 已交付（有 handler 且有 s2c 取证）= `[13,58,62,188,189,190,373,402,461,498,500,642,748]`。
- 有 handler 但无独立 s2c 取证 = `[14,272]`：14 是 MoveReq 历史路径已下发、未落专用 capture；272 已有 ack handler（`server/src/index.ts:551`，`ctx.ack` 不写 traffic log 故无取证），属既有设计项，**本轮不改**。
- 373（IntStrMsg，四表同名）已有完整业务 handler（好友删除 `FRIEND DEL`，`ctx.send` 回 `{intValue,strValue}`，addEvent 消费者 `SocialManager.handleRemoveFriend`），非纯 echo 待办。
- 无 handler 真待办 = **[]**：M2 的 6 个无 handler 者（62/402/498/500/642/748）本轮已补。

另：191/192 不在四表同名集合（热更表把 191 的 IdMsg→IntStrMsg、192 的 IntMsg→Int2Msg 改了类型名），旧运行时按旧表已交付。

**结论**：第 4 项从 112/303 增至 **118/303** 不是伪造——6 个号都是真实客户端 UI 流程的 C2S 请求，响应被 `EventCenter` 层监听器消费（500/642/748 真用回显字段）。继续增长必须走「读消费者 → 定字段语义 → 造合法响应」的重路径；旧表剩余 185 个 S2C 里 49 个三机制全无消费者、其余需业务数据或真机/多人世界。

## 6. 【load-bearing】6 个新 handler 的设计分歧：缺值回零值非空帧，不能照搬空 ack

- `NetClient.onDealMessage` 前段 `let o=null,l=null;if(a)if(3==i)e>=0?o=rn.decode(n,a):...`；`SocketManager.ts:2304` `let o=t.slice(14),u=null;s>0&&(u=new Uint8Array(o))`。S2C 头 len=0 → `a=null` → `o=null` → M2 回调拿到 `body=null`。
- 58/189 是 **M1 netFun 层**，回调有 `0==n&&t` 守卫，缺值回空 ack 安全；但 M2 的 402（`0==t&&1==e.it`）、500（`let a=e.str`）、642（`c.huifangId=n.str`）、748（`numFloatDiv(e.it,100)`）**直接解引用 body 字段且无守卫**，空 ack 会触发 TypeError。
- 故 6 个新 handler 缺值路径回「零值非空帧」，与改前 GENERIC_RESP 兜底一致、body 非 null、监听器解引用安全：IntMsg `{it:0}`(hex `0800`,2B)、IdMsg `{str:''}`(hex `0a00`,2B)、Id2Msg `{str1:'',str2:''}`(hex `0a001200`,4B)。合法值路径仍原样回显。
- 实测（项目根内 protobufjs create+encode）以上零值帧全 `NONEMPTY=true`，`decode(defaults:false)` 能取回显式 0/空串键；探针 `checkZero` 要求 len>0 且解码为类型零值，防呆误用 `ctx.ack`。

## 7. 本轮 6 帧真实值取证（`captures/traffic-s2c-addevent-19100.jsonl`）

| id | 类型 | hex | data | uuid |
|---|---|---|---|---|
| 62 | Id2Msg | `0a036162631203646566` | `{str1:'abc',str2:'def'}` | 902 |
| 402 | IntMsg | `0801` | `{it:1}` | 903 |
| 498 | IntMsg | `08944e` | `{it:10004}` | 905 |
| 500 | IdMsg | `0a0431303031` | `{str:'1001'}` | 907 |
| 642 | IdMsg | `0a0472696439` | `{str:'rid9'}` | 908 |
| 748 | IntMsg | `0832` | `{it:50}` | 906 |

独立解码校验 DECODE_MATCH 6/6（dec==data 且 re-encode roundtrip==hex）。全 code=0。

## 8. M1 38 候选逐行分类表（第 56 轮遗留，仍有效）

下表由 `tools/scan-s2c-consumers.py --json` 生成，是「M1 netFun 消费者 ∩ 旧 303 ∩ 未下发」的 38 个候选。`-` 表示该号在旧/新 req 表中无对应请求（纯推送型 S2C，无请求可回显）。

| id | req(旧) | req(新) | resp(旧) | resp(新) | 空回调 | 分类 |
|---|---|---|---|---|---|---|
| 14 | MoveReq | MoveReq | MoveReq | MoveReq | 否 | 同型回显（已有 handler，暂无独立取证帧） |
| 16 | - | - | AroundPlayer | AroundPlayer | 否 | 纯推送，需构造业务数据 |
| 19 | - | - | PositionResp | PositionResp | 否 | 纯推送，需构造业务数据 |
| 21 | - | - | IdsMsg | IdsMsg | 否 | 纯推送，需构造业务数据 |
| 24 | - | - | ParamChangeResp | ParamChangeResp | 否 | 纯推送，需构造业务数据 |
| 28 | - | - | IdMsg | IdMsg | 否 | 纯推送，需构造业务数据 |
| 31 | - | - | AroundTrap | AroundTrap | 否 | 纯推送，需构造业务数据 |
| 32 | - | - | ItemsResp | ItemsResp | 否 | 纯推送，需构造业务数据 |
| 33 | - | - | Int2Msg | Int2Msg | 否 | 纯推送，需构造业务数据 |
| 34 | - | - | PlayerStyle | PlayerStyle | 否 | 纯推送，需构造业务数据 |
| 36 | - | - | IntMsg | IntMsg | 否 | 纯推送，需构造业务数据 |
| 42 | - | - | CrossRequest | CrossRequest | 否 | 纯推送，需构造业务数据 |
| 65 | - | - | DecomposeSet | DecomposeSet | 否 | 纯推送，需构造业务数据 |
| 85 | IdMsg | IdMsgVer | CardSjResp | CardSjResp | 否 | 请求类型热更改名 + 响应≠请求，需适配并构造数据 |
| 101 | IntMsg | IntMsg | Boxjf | Boxjf | 否 | 响应≠请求，需构造数据 |
| 113 | - | - | IdsMsg | IdsMsg | 否 | 纯推送，需构造业务数据 |
| 114 | - | - | Id2Msg | Int2Str2Msg | 否 | 响应类型热更改名，需适配并构造数据 |
| 115 | - | - | IdsMsg | IdsMsg | 否 | 纯推送，需构造业务数据 |
| 116 | - | - | IntStrMsg | IntStrMsg | 否 | 纯推送，需构造业务数据 |
| 117 | - | - | Int2StrMsg | Int2StrMsg | 否 | 纯推送，需构造业务数据 |
| 183 | IdMsg | IdMsg | TalentMsg | TalentMsg | 是 | 空回调，客户端无消费 → 不实现 |
| 185 | IdMsg | IdMsg | IntMsg | IntMsg | 是 | 空回调，客户端无消费 → 不实现 |
| 194 | IdMsg | IdMsg | Id2Msg | Id2Msg | 是 | 空回调，客户端无消费 → 不实现 |
| 197 | - | - | Int2Msg | Int3Msg | 否 | 响应类型热更改名，需构造数据 |
| 225 | - | - | Int2Msg | Int2Msg | 否 | 纯推送，需构造业务数据 |
| 315 | - | - | SImap | SImap | 否 | 纯推送，需构造业务数据 |
| 391 | IntMsg | IntMsg | RankResp | RankResp | 否 | 响应≠请求，需构造数据 |
| 472 | IntStrMsg | IntStr2Msg | BindMoneyInfo | BindMoneyInfo | 否 | 请求类型热更改名 + 响应≠请求，需适配并构造数据 |
| 476 | Int2Str2Msg | Int3Str2Msg | IdMsg | IdMsg | 否 | 请求类型热更改名 + 响应≠请求，需适配并构造数据 |
| 480 | - | - | IntMsg | IntMsg | 否 | 纯推送，需构造业务数据 |
| 481 | Embassy | Embassy | DomateReturn | DomateReturn | 否 | 响应≠请求，需构造数据 |
| 524 | - | - | WaiGuans | WaiGuans | 否 | 纯推送，需构造业务数据 |
| 561 | - | - | IntMsg | IntMsg | 否 | 纯推送，需构造业务数据 |
| 562 | - | - | IntMsg | IntMsg | 否 | 纯推送，需构造业务数据 |
| 563 | - | - | Int2Msg | Int2Msg | 否 | 纯推送，需构造业务数据 |
| 635 | Id2Msg | Id2Msg | ArenaRankInfo | ArenaRankInfo | 否 | 响应≠请求，需构造数据 |
| 637 | - | - | CombatLogList | CombatLogList | 否 | 纯推送，需构造业务数据 |
| 733 | - | - | IntStrMsg | IntStrMsg | 否 | 纯推送，需构造业务数据 |

## 9. 硬限制边界（三机制模型下仍成立，如实标注，不伪造）

| 目标项 | 消费者状态 | 判定 |
|---|---|---|
| 16 / 19 / 21（多人世界） | 有 M1 netFun（`addUsers` / 位置纠正 / `removeThings`） | `MapManager.addUsers` 走 `F.createByEyeUser(e)` 有主副手槽崩溃风险；`removeThings` 需 `e.strs`；单机空集合无意义 → 不实现 |
| 27 / 181 | 三机制全无消费者（仅 `MessageProto.ts` 枚举字面量） | 热更包佐证：客户端根本没注册消费者 → 不实现 |
| 183 / 185 / 194 | M1 空回调 `function(n,t){}` | 客户端无消费 → 不实现 |
| 190 / 191 / 192 | 有 M1 netFun，消费值 | 第 4 项初轮已补原样回显 handler |
| 58 / 189 | 有 M1 netFun，消费值 | 第 56 轮已补原样回显 handler |
| 62 / 402 / 498 / 500 / 642 / 748 | 有 M2 addEvent，消费值 | 本轮已补原样回显 handler |

多人世界仍未做；官方私有掉落/刷怪/经验表不可得（详见 `docs/final-acceptance.md`:33-40）。

## 10. 下一步方向（需业务数据 / 真机，非低风险）

1. 第 8 节与 M2 的 97 个 addEvent-only 候选：逐个读客户端消费者 → 定字段语义 → 造合法响应 → 探针 → 回归。工作量与风险显著高于原样回显。
2. **第 3 项真机热更补丁验证：✅ 已完成（2026-11-15 真机 PASS、验完回滚）**——三条人工授权选「批准并恢复原状」，`bash tools/hotpatch-verify.sh` 双通道标记均命中、`verdict=PASS`、补丁未被 CDN 覆盖。结论见 `docs/hotpatch-verify-result.md`；方案见 `docs/hotpatch-verify-plan.md`。
3. 切换到热更 1064 表前：整体接入 + 重跑全量探针（现 38 个）。

## 11. 复现命令

```bash
python3 tools/scan-s2c-consumers.py --json /workspace/.tmp/s2c-map/scan.json
node --check server/src/index.ts
node tools/coverage.mjs
PORT=19100 TALENT_STRICT=1 node tools/probe-s2c-echo.mjs
PORT=19100 TALENT_STRICT=1 node tools/probe-s2c-addevent.mjs
```

## 12. 纪律

- 取证只留 kind=s2c 真实值帧；空 ack 不写 traffic log（`ctx.ack` 只发 0 字节帧）。M2 的 6 个新 handler 缺值回零值非空帧，不用空 ack（见第 6 节）。
- 改 `server/src/*.ts` 后 `node --check`；隔离端口取证，不碰 9100 老服务、不碰真机。
- 硬限制如实标注，不伪造完成；`docs/final-acceptance.md` 的未达成项保持有效。
