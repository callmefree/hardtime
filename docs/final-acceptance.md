# 交付验收（P0 / P1 / P2）

> 结论先行：**P0 完成、P1 完成（可玩闭环）、P2 部分完成（72/226，内容按系统逐个铺开）**。
> 本文只记录可取证的事实；未达成的部分直接列在最后一节，不并入"已完成"。

## P0 地基（完成）

| 交付物 | 证据 |
|---|---|
| 反生成的 `.proto` | `proto/gamepb.proto`，`grep -c '^message '` = **237**，32 406 B |
| MsgId 号表 | `proto/msgmap.json`：C2S **226**（另有 17 条无请求体）+ S2C **303** |
| 与客户端字节级一致的编解码器 | `tools/verify_proto.mjs` → `byte-identical: 237/237`（237 个消息类型，含 repeated 双元素与嵌套递归深度 2）|
| 客户端可读源码 | `client-js/` **591** 个具名模块（`_index.json` 记模块名/字节数/sha256），成员名与中文日志均保留 |

方法：从 `assets/assets/script/index.js` 抠出 gamepb 的 CJS factory 文本 → `new Function` 注入 no-op exports → 交给 npm `protobufjs 7.6.6` 运行；再以 **decode 的 switch-case 表**反生成 schema（比 encode 好解析），最后用 protobufjs 反射复编码比对。

## P1 单机闭环（完成，真机可玩）

链路：**改包客户端 → 自建 Node+TS 服务端 → 登录 → 建角/选角 → 进森林小教堂 → 移动 → 战斗 → 掉落 → 拾取 → 经验升级 → 任务接/交 → 装备穿/脱 → 使用道具 → 死亡复活 → 断线重连 → 本地 JSON 存档**

- 服务端：`server/src/` 20 个模块（`index.ts` + `proto/frame/store/progress/tasks/items/equips/monsters/strengthen/upgrade/fund/signin/springgift/cards/cang/boxes/shop/maps/mounts`），Node 24 直接跑 `.ts`，无编译步骤。
- 客户端：`tools/repack.py` 9 个补丁（本地测试开关、绕过 SDK 登录、自动进游戏、dispatch 异常探针、CDN 双基址、引导关闭、新技能横幅自动关、藏品/冒险红点兜底），`tools/build.sh` 一条命令 repack→uber-apk-signer→装机。
- 存档：`server/data/world.json` —— `定心丸千雁`、`lv 50`、`items 24`、`doneTasks 4`（TM1001002…1001005）、`money 95593`。
- 回归：`bash tools/regress.sh` → **22/22 探针通过**（见 `docs/p2-regress.md`）。

## P2 完整还原（部分完成）

- 已写 handler **71** 条；客户端实测发过 **76** 条 → 已实现 **66**、未实现 **10**（321 被主动跳过，见下）。
- 已还原的系统：登录/角色、地图与移动、战斗与伤害、怪物 AI、掉落与拾取、经验升级、任务（接/交/进度/奖励）、装备（穿脱/强化/升级/洗练协议）、背包与使用道具、死亡复活、商店（金币/钻石/声望/神秘）、邮件、签到（两套）、基金、春节礼包与战令、藏品（激活/升级）、宝箱、副本结算、尊享特权、名人堂、竞技场排名、每日任务/战令/轮值活动面板。
- 未实现 **10** 条：其中 9 条是「响应只有 repeated 字段」的消息（`356/377/401/696/721/326` 等）：空列表编码 0 字节会被客户端当 `null`，假数据又会让 UI 渲染空行，故保持「通用兜底 → 空包跳过」，**不计入已实现**；另 1 条 `321 副本 Boss 面板` 客户端要读 `bossInfo[0].tId`，而 `FubenConfig.boss` 列全为空、官方 Boss 表在服务端私有，造不出合法条目，已显式加入 `GENERIC_SKIP`。
- 全量待办 **245** 条、按客户端发送点归入 82 个模块，见 `docs/p2-backlog.md`（含推进顺序）。

## 未达成项（明确记录）

1. **P2 只覆盖 71/226 条消息**，距离"237 条全实现"仍有 **154 条**差距（其中 115 条客户端根本不发，属服务端推送/弃用）。
2. **内容还原不完整**：装备强化/升级不校验材料、掉落表为自拟、怪物刷点为自拟（`server/data/spawns.json`），官方掉落/刷怪表在服务端私有、本地无法取得。
3. **骑马外观未还原**：世界角色不走 `UserModelComp.setMount`，`net_mountId` 只驱动 UI 与属性。
4. **商城购买走离线替代**：`boughtFund()` 按等级视为已购买（真实流程需平台支付）。
5. **队伍/公会/好友/拍卖行等社交系统未做**（协议已知，属 backlog 的 1–4 优先级）。
6. **强化属性只在服务端结算生效**，客户端面板数值来自本地配置，两边不保证一致。

## 文档索引

| 文件 | 内容 |
|---|---|
| `docs/00-overview.md` | 目录职责、一次性准备、调试循环、已知坑 |
| `docs/protocol.md` | 帧格式、msgmap、反生成方法、隐性约定表、通用兜底陷阱 |
| `docs/p1-login-flow.md` | 5 处客户端补丁、登录时序、CDN 双 host |
| `docs/p1-combat.md` | 技能下发、伤害结算、怪物 AI、升级、编码兜底、刷怪配置化 |
| `docs/p1-quest.md` | 任务协议、状态机、装备奖励、穿戴协议 |
| `docs/p1-items.md` | C2S_6 使用道具与效果列 |
| `docs/status.md` | 能力矩阵与已知缺口 |
| `docs/p2-*.md` | 各系统（商店/邮件/签到/基金/春节/藏品/宝箱/声望/副本/尊享/排行/强化）|
| `docs/p2-coverage.md` / `docs/p2-backlog.md` / `docs/p2-regress.md` | 覆盖度、待办（按模块）、探针回归 |
