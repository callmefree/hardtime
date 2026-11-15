# 第 74 轮：聊天 / 公会 / 组队三系统端到端集成正向验证（多并发虚拟客户端探针）

- 轮次：goal_round 11/50（goal-03baa055… active armed），用户 m02589 已授权 M1–M4 全量自主推进。
- 定位：门禁期间离线增量，全程零设备写入、不停 9100 HOT 验收服务，**本轮零 server/src/*.ts 业务代码改动**：只补「集成正向路径」的多并发虚拟客户端探针与取证，验证既有三系统能否端到端协同。

## 1 背景与决策
- 前序：第 67 轮交付 `server/src/chat.ts` 的 `chatRecipients`（351 聊天按频道 / 场景 / 私聊目标分流），第 68 轮 `server/src/roomsync.ts` 让 `302/304` 建房 / 加入写 `ctx.roomId`，第 71 轮 `server/src/guildsync.ts` 让公会 canon 引用跨连接共享。
- 缺口：`docs/chat-routing-m4.md:57` 诚实边界明确写「GROUP / GUILD 分流的正向路径仅在 --unit 纯逻辑层验证（当前 test1 / test2 均无 guild / room）」，三者从未端到端串起来验证过，真实同公会 / 同房间的双端分流是否正确是未验证缺口。
- 决策：不伪造空包下发，改为补一条多并发集成正向探针，把「建会 → 申请 → 审批 → 同公会聊天」「建房 → 加入 → 同房间聊天」两条正向链路跑通，暴露 bug 则修。

## 2 三系统集成点（决定性引用链）
- `server/src/index.ts:2981` `const p = world.byId(id); ctx.player = p;`（enterRole 与审批共用同一对象引用）。
- `server/src/index.ts:454-456` 251 审批 `const real = world.byId(id); if (real && !real.guild) approveIntoGuild(g, real);`。
- `server/src/guildsync.ts:80` `applicant.guild = g;` 把 canon 挂到申请者 PlayerRecord，是跨连接共享关键。
- `server/src/store.ts:209-213` `save()` 只 `JSON.stringify` 不重建对象树，故上述引用共享不会被序列化打断。
- `server/src/index.ts:700 / :719` 302 / 304 均 `ctx.roomId = room.roomId;` 后 `mpJoin(ctx)`。
- `server/src/index.ts:3173` `liveCtxs.add(ctx)` 在登录前，故未登录旁观连接 C 也在全体广播表内。
- `server/src/chat.ts` `chatRecipients`：PRIVATE=4 命中 `player.id===targetId`、GROUP=2 命中同非空 `roomId`、GUILD=3 命中同非空 `player.guild.id`、其余频道走 default 全体，按 `connId` 去重，末尾 `push(sender)` 保证 uuid 回显。

## 3 探针设计
- 新建 `tools/check-chat-integrated.mjs`（140 行，`check-*` 前缀不被 `tools/regress.sh` 收录）。CLI：`TABLE=old|hot PORT=... WORLD_FILE=... HOST=...`。
- 三客户端：A = test1（会长 / 房主）、B = test2（申请者 / 加入者）、C = 只 open 不登录的旁观者。
- 22 断言分 5 步：
  - step1 清旧帮派 → 237 建会拿 gid → 232 申请 → 251 审批 → B 查 233 确认同 gid（canon 共享落地）。
  - step2 GUILD 正向 / 反向 A↔B 双向 4 条 + C 静默 2 条。
  - step3 302 建房拿 roomId → 304 加入 → GROUP 正向 / 反向双向 4 条 + C 静默 2 条。
  - step4 WORLD 到 A+B+C、PRIVATE 到 B（A+B）、PRIVATE 幽灵目标只 A。
  - step5 B 退会后 GUILD 退化只自己 + 末尾 A 退会清理。
- 末行 `PASS|FAIL chat-integrated` + `process.exit`。

## 4 双表隔离验证
- 起两个隔离服务（均 listening）：OLD = `PORT=19101`（不设 PROTO_DIR，用默认旧表 303）、HOT = `PROTO_DIR=hot PORT=19102`（热更表 1064），各用独立 `WORLD_FILE` 与 `TRAFFIC_LOG` 副本。
- `TABLE=old PORT=19101 node tools/check-chat-integrated.mjs` → **22/22 PASS chat-integrated**（gid=ghxwxk4，roomId=r1wzwz）。
- `TABLE=hot PORT=19102 node tools/check-chat-integrated.mjs` → **22/22 PASS chat-integrated**（gid=ghxx7fk，roomId=r1x9sj）。
- 结论：三系统端到端确实协同，历轮「GUILD / GROUP 正向仅 --unit 验证」的诚实边界由集成正向探针销账，**未发现 bug，无需改 server/src**。

## 5 16 项全套验收
- `/workspace/.tmp/m4-r74/acceptance/suite.sh`（第 73 轮 15 项 + 新增 `chat_integrated` 共 16 项），作业 `bash-abe92d89b20b4b87` completed exit=0：`ACCEPTANCE_RESULT pass=16 fail=0` / `ACCEPTANCE_ALL_GREEN`，逐项 `_EXIT=0`（pvp 26/26 + guild 29/29 + arena 18/18 + auction 22/22 + room 17/17 + chat 9/9 + chat_integrated 22/22 + m4-tail 4/4 + talent 5/5 + scene 13/13 + hot-client loopback / relay 双 7/7 + relay-chain PASS）。

## 6 决定性取证
- `captures/traffic-chat-integrated-m4.jsonl`：从 HOT 19102 隔离服务的 85 帧 traffic 按 `kind=s2c` 且 `msgId=352` 提取 **15 帧 / 11647 B / md5 `1bb485ca2768a8ba437cd251dbdaa335`**。
- 8 类 tag 分布：`guild-pos` 2 / `guild-rev` 2 / `group-pos` 2 / `group-rev` 2 / `world-all` 3 / `priv-ok` 2 / `priv-ghost` 1 / `guild-degrade` 1（OLD / HOT iso traffic 各 85 帧完全一致）。
- 新建 `tools/check-chat-integrated-evidence.mjs`（用 `proto/hot/` 的 `LiaotianRes` 解码，校验 roundtrip hex + msg / type 字段对等）→ `DECODE_MATCH 15/15`。
- 受 `.gitignore:7` 的 `**captures/*.jsonl` 忽略、由隔离 HOT 服务复现。

## 7 诚实边界
- 只销账「三系统端到端协同 + GUILD / GROUP 正向分流」这一块，不等于完整聊天还原（无离线消息持久化、无跨服分区、无语音，`pfLv / senderRace / senderPid / gmFlag` 为本地拟合值不宣称官方一致）。
- 覆盖度不变：`node tools/coverage.mjs` → handlers=156 / seen=114 / seenTodo=0 / S2C 已下发 **127-of-303**（352 原本已下发，本轮零业务代码改动不新增 msgId）。
- C2S 727 / S2C 1064 全协议、长尾 S2C 清零、`update_res` 前端交互修复仍未达成，拟合配置值不宣称与官方一致。
- **真机双端同屏仍须用户人工双开验收**（唯一暂停门禁，《人工验收清单》见 `docs/multiplayer-m3.md` 第 8 节），Agent 不代填通过。

## 8 复现命令
- 双表端到端：`TABLE=old PORT=19101 node tools/check-chat-integrated.mjs` 与 `TABLE=hot PORT=19102 ...`（须先起对应隔离服务）。
- 9100 HOT 全套：`TABLE=hot PORT=9100 node tools/check-chat-integrated.mjs`。
- 取证解码：`node tools/check-chat-integrated-evidence.mjs`。
- 全量回归：`TALENT_STRICT=1 bash tools/regress.sh`（须 OLD 表 9100，40 passed 0 failed）。
- 16 项验收套件：`bash /workspace/.tmp/m4-r74/acceptance/suite.sh`。

## 9 纪律与状态
- 本轮零 `server/src/*.ts` 改动，`node --check` 两个新脚本 OK，收尾恢复干净 world `8ba94ee568f0e0cc31131bbb9c81418b` 并重启 9100 `PROTO_DIR=hot` 最终验收服务（job `bash-386043b16da94218`，9100=426 / relay 192.168.1.36:9100=426）。
- 设备零写入：`JS=61630948858302b8041853cf08ac77dc` / `MAN=ff4fe57925e5358fa8808732ffdccb36` / `PID=15231` / `update_res_temp ABSENT`，M4 `--keep` 补丁保持原状。
- 历次轮次快照（第 65–73 轮文档段）按纪律保留原文不删改，以本文件与各轮追加段作导航。
