# 第 67 轮：M4 长尾 resp:352 聊天收件人分流（2026-11-15）

## 1 背景与定位
- 自动 goal_round 4/50，用户 m02589 已授权 M1–M4 全量自主推进；按「日常联调全走多并发虚拟客户端探针、不频繁操作真机」纪律离线推进 M4 长尾，全程零设备写入，收尾恢复 9100 HOT 验收服务（新代码）。
- 缺口：旧 `351` handler 对 `S2C_352` 无差别广播给 `liveCtxs` 全部在线连接，不分频道 / 场景 / 私聊目标；且 HOT 表（1.0.482）`LiaotianRes` 新增 `senderPid / senderRace / pfLv` 等字段未下发，客户端 `ChatManager.parsePrivate` 读 `senderPid / pfLv` 拿不到值。
- 目标：把「一条聊天消息的真实收件人」按客户端频道语义算出来，并让 HOT 表下 352 帧补齐客户端所需字段；OLD 表路径逐字节不变。

## 2 客户端消费者语义（client-hot/，只读测绘）
- `client-hot/Const.ts` `CHANNEL_TAG` = `{CURRENT:0, WORLD:1, GROUP:2, GUILD:3, PRIVATE:4, JIHESHI:5, BATTLEFRONT:6, MOTA:7, ALL:8}`。
- `client-hot/ChatManager.ts`：`this._eventProxy.addEvent(m.S2C_352, this._handleChatData, this)`（走 EventProxy，`NetClient.ts` 的 `netFun[ln.S2C_352]` 0 命中）；`pushChatData(e)` 按 `e.type` 分频道存 `chatHistroyMap`；`parsePrivate(e,t)` 读 `e.senderId / e.targetId / e.targetName / e.senderPid / e.pfLv`，调 `P.getPlatLogoName(e.senderPid, e.pfLv)`。
- `client-hot/DaTingChatView.ts` / `client-hot/FbChat.ts` 发 C2S_351 带 `type = curSendChannelTag`，私聊带 `playerId / name / svrId`。

## 3 表差异（resp 352 LiaotianRes）
- `proto/gamepb.proto:882` OLD：1..13 基础字段，`targetId=15` … `senderTouxiang=22`，`senderPid=24`。
- `proto/hot/gamepb.proto:1068` HOT：1..13 同，`senderPid=14`，`targetId=15`..`targetTouxiang=23` 同，`senderJunXian=24 / targetJunXian=25 / senderRace=26 / senderTouXiangKuang=27 / senderChatQiPao=28 / targetTouXiangKuang=29 / targetChatQiPao=30 / gmFlag=31`。
- 关键：`senderPid` 字段号 OLD=24 / HOT=14，HOT field 24 是 `senderJunXian` 不是 `senderPid`。`server/src/proto.ts` 的 coerce 按字段名匹配、拼错静默丢弃，故统一写字段名 `senderPid` 即可双表都对（不依赖字段号）。
- C2S_351 `LiaotianReq` OLD `idx=1 / type=2 / msg=3 / name=4 / svrId=5 / playerId=6 / voiceTime=7 / voiceUrl=8`，HOT 多 `isCloseCD=9`。

## 4 实现
### 4.1 `server/src/chat.ts`（新建，63 行，零循环依赖）
- `export interface ChatPeer { connId:number; player:PlayerRecord|null; roomId?:string; send(msgId:number, body:Record<string,unknown>|null, code?:number, uuid?:number):void; log(...args:unknown[]):void }` —— 仿 `multiplayer.ts` 结构化子集，`index.ts` 的 `Ctx` 结构上满足，无需 extends。
- `export const CHAT = { CURRENT:0, WORLD:1, GROUP:2, GUILD:3, PRIVATE:4, JIHESHI:5, BATTLEFRONT:6, MOTA:7, ALL:8 } as const;`
- `export function chatRecipients<T extends ChatPeer>(sender:T, all:Iterable<T>, type:number, targetId:string):T[]`：
  - `PRIVATE=4` → 命中 `tid !== '' && c.player?.id === tid`；
  - `GROUP=2` → 命中 `selfRoom !== '' && c.roomId === selfRoom`；
  - `GUILD=3` → 命中 `selfGuild !== '' && c.player?.guild?.id === selfGuild`；
  - default（0/1/5/6/7/8）→ 全体广播（兼容旧行为与 `tools/probe-chat.mjs`）；
  - 按 `connId` 去重；最后 `push(sender)` 保证发送者永远收到 `uuid` 回显（C2S_351 用 sendMsgCallBack）；
  - 无匹配目标时退化为「只有发送者」，不泄露给无关连接。

### 4.2 `server/src/index.ts` 351 handler（:274-318 整块重写）
- `:32` 新增 `import { chatRecipients } from ./chat.ts;`。
- `:280` `const targetId = String(d?.playerId ?? '');`；body 改为 `Record<string, unknown>` 且 `targetId` 用该变量。
- `:303-313` `if (isHot()) Object.assign(body, { senderPid: String(p.accountId || 'local'), senderRace: Number(p.race ?? 0), pfLv: 1, senderJunXian: '', targetJunXian: '', senderTouXiangKuang: '', gmFlag: 0 });` —— **本地拟合值，不是官方平台数据**；OLD 表路径不加任何字段，逐字节保持旧协议帧。
- `:314` `ctx.log('CHAT type=' + type + ' ' + p.name + ': ' + msg);`（字符串拼接，避免模板字面量）。
- `:315-317` `for (const c of chatRecipients(ctx, liveCtxs, type, targetId)) { c.send(352, body, 0, c === ctx ? uuid : 0); }`。

## 5 探针 `tools/check-chat-routing.mjs`（`check-*` 前缀不被 `regress.sh` 收录）
- `--unit`：纯逻辑单测 4 个 mock peer，覆盖 PRIVATE（ghost / 空目标 / 正向）、GUILD / GROUP 正向与无 guild / room 退化、WORLD / CURRENT 全体、dedup → 10/10 `PASS chat-routing-unit`。
- 端到端：`TABLE=old|hot`、`PORT=`（默认 9100）、`HOST=`、`WORLD_FILE=` 可覆盖；双 ws A=test1(`pmwfpcy8646b`)、B=test2(`pm3test2`)，只收 `id===352` 帧，用 `msg` 字段做标签区分各次 trial。
- 断言：OLD 6 条（PRIVATE ghost → A 收 B 静默 / PRIVATE to test2 → A+B / B 帧 `targetId===p2.id` / GUILD 无帮派 → B 静默 / GROUP 无队伍 → B 静默 / WORLD → A+B）；HOT 追加 3 条（`senderRace===Number(p1.race)`、`senderPid==='test1'`、`pfLv===1`）。

## 6 验证（全绿）
- **OLD 表 9100 新代码**：`TABLE=old PORT=9100 node tools/check-chat-routing.mjs` → 6/6 `PASS chat-routing`；全量 `TALENT_STRICT=1 bash tools/regress.sh` → **40 passed, 0 failed**（默认路径不回退）。
- **HOT 表 19101 隔离服务**（`WORLD_FILE` 独立副本，避免与 9100 同写存档）：chat-routing 9/9、`check-talent-echo` 5/5、`check-m4-tail-adapter` 4/4、`check-hot-client` 7/7 `VERDICT=HOT_TABLE_SWITCH_FIXES_HOT_CLIENT`、`--audit` 静态跨表字段矩阵 OK。
- **恢复 9100 `PROTO_DIR=hot` 新代码验收服务**（job `bash-f9a0a5b5f2904470`）后复核：chat-routing 9/9、check-hot-client 7/7、talent-echo 5/5、`check-relay-chain` PASS；curl loopback 与 relay 均 426。
- **设备只读复核**：`JS=61630948858302b8041853cf08ac77dc` / `MAN=ff4fe57925e5358fa8808732ffdccb36` / `PID=15231` / `update_res_temp ABSENT`，M4 `--keep` 补丁保持原状；本轮未做任何 adb 写入 / 冷启动 / 改 APK 内 assets。
- **coverage**：`handlers=146 seen=114 seenTodo=0`、`S2C 已下发 122/303`（352 原本已下发，本轮不新增 msgId）。

## 7 决定性取证帧
- `captures/traffic-chat-routing-m4.jsonl` 5 帧（按 `msg + targetId` 去重，源自 `/workspace/.tmp/m4-r67/traffic-hot.jsonl` 的 7 条 `s2c` 352）：`priv-none`（type=4，targetId=ghost-no-such-player，仅发送者 `uuid=902` 收到 = 分流生效）、`priv-ok`（type=4，targetId=pm3test2，A/B 双帧）、`guild`（type=3）、`group`（type=2）、`world`（type=1）。
- 每帧 `name=LiaotianRes` 且含 `senderPid=test1 / senderRace=1 / pfLv=1 / senderJunXian / targetJunXian / senderTouXiangKuang / gmFlag`，证明 HOT 表新字段确实随 352 下发。
- 文件受 `.gitignore` 的 `**captures/*.jsonl` 忽略，不进 git；由 `bash tools/regress.sh` 之外的 check 探针 + 隔离 HOT 服务复现。

## 8 诚实边界
- 只销账「S2C_352 按频道 / 场景 / 私聊目标分流 + HOT 表新字段下发」这一块，**不等于完整聊天系统还原**：无离线消息持久化、无跨服 / 世界频道真实分区、无语音（`voiceUrl / voiceTime`）；`gmFlag / pfLv / senderRace / senderPid` 等均为本地拟合值，不宣称与官方平台数据一致。
- 组队 / 公会 / 交易 / PvP 仍是单机内存模拟，未接 `liveCtxs` 做实时多连接同步；GROUP / GUILD 分流的正向路径仅在 `--unit` 纯逻辑层验证（当前 test1 / test2 均无 guild / room），真实同 guild / room 双端须用户人工验收。
- C2S 727 / S2C 1064 全协议、长尾 S2C 清零、`update_res` 前端交互修复、多场景实例仍受 `docs/final-acceptance.md` 硬限制约束；**真机双端同屏仍须用户人工双开验收**，Agent 不代填通过。

## 9 复现命令
- 单测：`node tools/check-chat-routing.mjs --unit`
- OLD：`TABLE=old PORT=9100 node tools/check-chat-routing.mjs`
- HOT：`TABLE=hot PORT=9100 node tools/check-chat-routing.mjs`
- 全量回归：`TALENT_STRICT=1 bash tools/regress.sh`（须 OLD 表 9100）
- 隔离 HOT 服务：`PROTO_DIR=hot PORT=19101 WORLD_FILE=<副本> node server/src/index.ts`，再跑 `TABLE=hot PORT=19101` 系列 check 探针。

## 10 纪律
- 改 `server/src/*.ts` 后 `node --check`；新系统固定动作链（读客户端消费者 → 定字段语义 → 实现 handler / 推送 → check / probe → regress → 补 docs）；临时 / 中间产物一律 `/workspace/.tmp/m4-r67/`；每轮合理粒度 git commit；收尾恢复 9100 HOT 验收服务；零设备写入。
- 历次轮次快照（第 65 / 66 轮文档段）按纪律保留原文不删改，以本文件与第 67 轮追加段作导航。

## 11 第 74 轮导航注记（集成正向验证销账）

- 本节为导航注记，**第 1–10 节（含第 8 节诚实边界）按纪律保留原文不删改**。
- 第 74 轮新增 `tools/check-chat-integrated.mjs`（三 ws A / B / C，22 断言）与 `docs/chat-integrated-m4.md`，用多并发虚拟客户端端到端跑通「同公会 GUILD 聊天」「同房间 GROUP 聊天」正向路径：OLD 19101 / HOT 19102 各 22/22、9100 HOT 16 项全套 `ACCEPTANCE_ALL_GREEN`、取证 `captures/traffic-chat-integrated-m4.jsonl` 15 帧 `DECODE_MATCH 15/15`。
- 因此第 8 节「GROUP / GUILD 正向路径仅在 --unit 纯逻辑层验证（当前 test1 / test2 均无 guild / room）」这一历史快照已被集成正向探针销账：本轮探针自行 `237/232/251` 建会审批、`302/304` 建房加入使双端具备同 guild / room，再验证 `352` 分流正确（GUILD 命中 canon 共享、GROUP 命中 `ctx.roomId`）。**真机双端同屏仍须用户人工双开验收**（唯一暂停门禁，《人工验收清单》见 `docs/multiplayer-m3.md` 第 8 节），本注记不代填通过。
