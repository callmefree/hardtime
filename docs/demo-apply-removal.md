# 删除 DEMO_APPLY：帮派申请列表不再有伪造申请者（第 221 轮）

> 归类：out-of-scope 之外的第一处「伪造数据清理」。DEMO_APPLY 不属任何 ROADMAP 缺口号，却会写脏真台账，属第 217 轮定义的「已下发但不真实」的一种。

## 一、结论

| 项 | 改前 | 改后 |
| --- | --- | --- |
| 新建帮派的申请列表 | 天生带一条 g-apply-1「想入会的旅人」 | 空数组，只记真实 232 申请 |
| S2C_233 的 list 字段 | 空时回落伪造行 | `g.applies ?? []`（真实空列表） |
| S2C_250 申请列表 | 空时下发伪造行；否则下发真实列表 | 空时**整帧不发**；非空时下发真实列表 |
| 251 审批 | 查不到真玩家时 push 一条 lv8/战力1200 的伪成员并 `world.save()` | 只对 `world.byId(id)` 命中的真玩家建档，其余只记日志 |
| 老存档 | g-apply-1 可能留在 applies 或 members | 启动时 `sanitizeLegacyGuilds()` 清掉并落盘一次 |

## 二、为什么必须整帧不发（不能回空列表）

protobuf 的 repeated 为空时编码 0 字节；`server/src/frame.ts` 的长度前缀随之写 0。客户端 `client-hot/SocketManager.ts` 用「长度 > 0」判定有无 body，于是 body 为 null，而 `client-hot/GuildManager.ts` 的处理器是

```
dealMsg_250(t,e){0==t&&(this.guildApplyList=[],e.list&&(this.guildApplyList=e.list))}
```

`e` 为 null 时读 `e.list` 直接抛 TypeError。所以「空申请」唯一安全的服务端表达是「不发 250」；空列表的信息由 S2C_233 承载——那里的 `list` 是同一帧的字段之一，整帧非空，字段缺失解码为 `[]`，而 `dealMsg_233` 的写法 `e.count&&(this.guildApplyList=e.list)` 得到的正是空数组。

## 三、改动清单

| 文件:行 | 改动 |
| --- | --- |
| `server/src/guild.ts:58` | 删除 `DEMO_APPLY` 定义，留注释说明原因与替代口径 |
| `server/src/guild.ts:104` | `guildInfoPayload` 的 `list` 改 `g.applies ?? []` |
| `server/src/guild.ts:121` | `newGuild` 的 `applies` 改 `[]` |
| `server/src/index.ts:59` | import 去掉 `DEMO_APPLY` |
| `server/src/index.ts:836-846` | `broadcastGuildState` 仅在 `g.applies.length` 时发 250 |
| `server/src/index.ts:1686-1690` | 250 handler：空列表记日志后直接返回，不发帧 |
| `server/src/index.ts:1697-1715` | 251 handler：只对真玩家 `approveIntoGuild`；伪 id 只记日志、不建成员；236/353 只对真通过者发 |
| `server/src/index.ts:1730` | 审批后的 250 同样按非空才发 |
| `server/src/guildsync.ts:32-52` | 新增 `sanitizeLegacyGuilds(players)`：清 applies/members 里的 `g-apply-1`，返回清理过的帮派数 |
| `server/src/index.ts:583-587` | 启动 `rechainGuilds` 后调用清洗，清了就 `world.save()` 并打日志 |

## 四、探针改动

| 探针 | 改动 |
| --- | --- |
| `tools/probe-guild.mjs:53-58` | 250 由「必须非空」改为「无回包才是正确」（发了却为空才判失败） |
| `tools/probe-guild.mjs:100-108` | 251 用一个不存在的 id 审批，断言成员仍为 1 且不含 `g-apply-1` |
| `tools/check-guild-sync.mjs:190` | 「B 收到 250 同步推送」改为「申请为空时不得推送空 250」 |
| `tools/check-guild-sync.mjs --unit` | 新增 4 条 `sanitizeLegacyGuilds` 断点（清理数=1、applies 清空、members 只剩真成员、二次调用返回 0） |

## 五、验证

| 项 | 结果 |
| --- | --- |
| `node --experimental-strip-types tools/check-guild-sync.mjs --unit` | `unit 23/23` `PASS guild-sync-unit` |
| `TABLE=hot PORT=9100` 起服后跑 `check-guild-sync.mjs` | `checks 29/29` `PASS guild-sync`（含新的「no bogus 250」断言） |
| 旧表服 9100 跑 `tools/probe-guild.mjs` | `250 -> NO FRAME (empty applies, expected)`、`251 -> 240 members=1`、`PASS guild` |
| `node --experimental-strip-types --check server/src/{index,guild,guildsync}.ts` | 全部 OK |
| `grep -rn DEMO_APPLY server/src/` | 只剩注释里的历史说明，无代码引用 |

## 七、全量验收（第 221 轮）

`HOT_PORT=9100 OLD_PORT=19100 bash tools/acceptance.sh` → `SUMMARY pass=97 fail=3 failed: tuanben bfscene hjzc`（日志 `/workspace/.tmp/acceptance-20261120-113529`）。三项与本改动无关，均为跨轮状态依赖（tuanben 的 1211 礼包计数、bfscene 的 1157 结算场次、hjzc 的当日进场次数 `enter=5/5 ok=false`）；套件结束后立刻单跑复验 `e2e 66/66`、`46/46`、`64/64` 全绿。套件内 `guild_sync`、`guild_war`、`guild_mine`、`guild_long` 全部 OK。

## 六、诚实边界

- 没有做真机验证：结论来自协议帧断言与客户端代码静态取证，未在 1.0.482 客户端实机上点过「申请列表」界面。
- 空列表时不发 250，客户端可能保留上一份申请列表直到下一次 S2C_233；这是「不发伪造数据」的代价，属可见但无害的陈旧显示。
- `sanitizeLegacyGuilds` 只清 id 恰为 `g-apply-1` 的条目；若历史存档里出现过别的伪造 id（本轮扫描未发现），不会被清。
- 232 申请 / 267 取消 / 251 审批的真链路本来就存在且都 `world.save()`，本轮没有改动其语义。
