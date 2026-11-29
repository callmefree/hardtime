# 第 292 轮边界：官服回放对拍落地（方案 C 复活）

> 日期：2026-11-29。本轮起验收方向从「自洽验证」升级为「官方保真验证」：官服抓包是唯一准绳，同输入对不出同输出就是缺陷，不以「结构上有字段」免责。

## 1. 交付总览（commit c456c72）

| 件 | 说明 |
| --- | --- |
| `tools/replay-official.mjs` | 官服 C2S 帧按时间轴灌入本地服。身份重映射（C2S_1 accId / C2S_3 roleId → 本地镜像）；`--pin m1003,85,27` 在 C2S_3 后补发 C2S_201 钉位（官服会话开始时玩家已在官服起始位，镜像默认在 m1001，不钉位则官服 targetId 全部落空）；`--lv 16` pin 后发 GM `setlv,16`（官服样本 lv16/17）；`--speed/--max-gap` 时间压缩 |
| `tools/compare-official.mjs` | 官服会话 vs 我方回放逐 S2C 号字段级 diff，三层：①回放完整性（官服 C2S 号我方是否都发了）②官服有我方无的 S2C 号 ③同号字段级差异 |
| `tools/extract-official-spawns.mjs` | 官服 S2C_17 → `server/data/spawns-official.json`：`maps`（tId→点位）+ `instances`（官服实例 id 原值）。当前 m1003 338 实例 / m1005 137 实例，54/54 tId 全部命中我方 MonsterData |
| `tools/check-official-parity.mjs` | 官服不变式门禁：111 startSing 值域 / actors 比例（门槛 0.6 过渡，官服基准 0.892）/ 13 点数下限。已进 `acceptance.sh`（输入取最近验收流量 `/workspace/.tmp/acc-*/hot-traffic.jsonl`） |
| `server/data/official-rules.json` | 官服规则（237,866 帧 / 268 号）。`gen-official-rules.mjs` 修复裸帧拆头：官服 frames.jsonl 无 msgId 字段、S2C 是 14B 头（ver 在偏移 4 不是 2），此前 237,874 帧全部解析成 NaN |

## 2. 产品代码修复（全部以官服实测为锚点）

1. **官方刷怪实例落地**（`index.ts` spawnForMap）：优先级 OFFICIAL_SPAWNS.instances > OFFICIAL_POINTS > AOI 环；怪实例 id 用官服原值（M787382 等），回放官服 C2S_111 targetId 命中率从 0% → 98.4%（提取表对官方 targetId 实测）。`aoiEnabledFor` 同步放行（否则 pts 被清空回退 AOI 合成怪——本轮实测踩过：338 官方实例被 `if (aoiMode) pts = []` 整段清掉，日志仍打 OFFICIAL SPAWNS，必须看 S2C_17 下发 id 才能识破）。
2. **重生节奏对齐官服**：OFFICIAL_RESPAWN_SEC 60→6（官服同实例重现间隔实测中位 5.45s，78 样本）。
3. **playerMsgOf 补 9 字段**（`playerview.ts`，影响 621 名人堂 / 631 竞技场 / 1471 声通三面板）：`currSkillIndex=0`（客户端查头像图集 0..2 合法）、`cyLv/cyStar` = chenshan 台账、`daoshiPost=''`、`maxZhanli=zhanli`（官服两者同源同值）、`junXianId=''`（官服样本空串，客户端 getJunxianIconUrl 空即隐藏图标）、`tbcLv=0`、`ascriptionSerId='hardtime_s1'`（客户端 ascriptionSerId?:serverId 二选一）、`shenqipifuId` = shenqiPifu 台账任一已选。
4. **GM setlv**（`index.ts` + `gmisc.ts` 白名单）：等级直置 + 经验归零 + 血量重算。官服对拍必需——镜像 lv110 一刀 719 秒杀 hp128 怪，官服 lv16 数刀杀一只，节奏完全对不上。
5. **P0-1 存盘改造顺带落地**：`store.ts` save() → markDirty+1s debounce 异步原子写（去缩进、flushSync 退出钩子、失败重试、flush 期间新改动不丢）；`check-bank.mjs` 554 落盘断言改有界轮询（纪律 1 既有修法）。

## 3. 首份官服对比报告（/workspace/.tmp/r292/diff-report2.md）

- 官服段：20261124-s1 行 1..42888（C2S 4390 / S2C 38498），我方回放 C2S 3798 / S2C 5256
- **①回放完整性**：官服 98 个 C2S 号只缺 1 个（C2S_1450，无 req 类型）
- **②官服有我方无**：42 号。大头是高频世界层推送：S2C_18 掉落物 3206 次 / S2C_24 参数变化 6371 / S2C_15 货币变化 2041 / S2C_411 任务列表 10679 / S2C_572 10086 / S2C_19 位置 9677 / S2C_22 复活面板 9675——这些是官服挂机 6 分钟的持续流，我方回放没有对应触发源（不是缺 handler，是缺同上下文）
- **③同号字段 diff**：98 同号 64 差异。已修 playerMsg 9 字段（621/631/1471）；S2C_111 缺 `actors[1..]`（官服一次 111 广播多目标，我方按 targetList 逐个但怪 dead 过滤）与我方多 `dispX/dispY/source/isTrigger/buffCount`（官服不填击退与击发标记）

## 4. 已知边界（下轮主线的量化依据）

| 指标 | 官服 | 我方回放 | 差因 |
| --- | --- | --- | --- |
| S2C_111 带 actors 比例 | **89.2%**（7292 中 6503） | 1.0% | ①回放 30x 压缩下怪死亡窗口主导（setTimeout(0) 重生也来不及，111 帧同步连发）②镜像装备 itemLv~110 攻击上千，官服 lv16 攻击 55 |
| hurt 中位 / p90 | **5 / 215** | 145 / 437 | 同上，数值面（装备+强化+等级）未对齐 |
| S2C_13 点数 | 2/3/4/5 点多点路径 | 恒 2 点 | 官服一次性下发完整路径；我方每 AI tick 发一步。结构合规（客户端只读 points[1]），节奏差异 |
| 111 坐标比例（selfPos） | ~90%+ | 19%→（修复中） | 已识别，随 actors 修复路径一起收敛 |

## 5. 方法学订正（本轮最重要的教训）

1. **「官服为准」的操作化**：判定缺陷的唯一标准是同输入→同输出；「字段在结构上有构造」不构成免责。S2C_111 actors 空最初被误判为「回放伪差」，用户纠偏后定性为世界层缺陷，直接催生官方刷怪表落地。
2. **看下发 id，别信日志行**：OFFICIAL SPAWNS 日志打了 338 但实际怪是 AOI 合成 id——`pts` 被后续 aoiMode 清空。验证必须解流量里的 S2C_17。
3. **uint64 疑云排除**：官方 targetId `1170858121729422624`（19 位）不是 roleId 截断，是官服挂机流里极少数打「玩家自己」的帧（S2C_24/15 有该 id 的属性流）。
4. **门禁样本要新鲜**：parity 用历史验收流量会把旧代码的缺陷（旧版 13 单点帧）算到当前头上；已改为取最近 acc 目录流量。
5. **官服重生节奏实测方法**：S2C_17 里同实例 id death=0 帧的 ms 差分（排除走图刷新，p90 2.79s 的长尾是切图重进）。
