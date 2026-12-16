# 21F：监狱副本（f1012）援助小伙伴 —— 洛瑞安 / 塞勒纳斯

> 结论先行：官服进监狱后**确实有两名友方单位跟随参战**（玩家形态，名字/血条/读条齐全）。
> 19T/19X「小吉/绯红只是剧情对话、监狱没有参战队友」的结论只对了一半：
> **小吉/绯红是对话立绘**，真正的援助小伙伴是另外两个人 —— **洛瑞安**与**塞勒纳斯**。

## 1. 新证据（用户 2026-12-08 20:43 提供）

官服录像 `/vol2/1000/QS官服录像/官服圣骑士-003.mp4`（监狱段约 140s–330s），关键帧：

- `/workspace/.tmp/21f/f145.jpg`：入口处小吉对话（SCRIPTFANYI001530「看那，绯红，有新的增援来了。」），
  玩家（霍金瑶 785/785）身边站着 **洛瑞安 1492/1492**、**塞勒纳斯 1471/1471**。
- `/workspace/.tmp/21f/f195.jpg`：两只友军与 boss 交战，各带出手读条 **1.61s / 1.72s**，对 boss 打出伤害。
- `/workspace/.tmp/21f/f255.jpg`：清怪后两只友军仍跟随玩家站在宝箱旁。

三者都是**玩家式**血条（名字+绿色血条+数值）与读条，不是怪物血条。

## 2. 为什么判定是「玩家形态」而不是怪物/召唤兽

客户端三条表现通道逐一排除（均为 client-hot 源码级）：

| 通道 | 客户端入口 | 名字来源 | 结论 |
| --- | --- | --- | --- |
| S2C_16 AroundPlayer | `MapManager.ts` addUsers（offset 5122 起）→ `NetDataManager.createByEyeUser` | **playerMsg.name**（服务端给） | ✅ 唯一能显示「洛瑞安/塞勒纳斯」且带玩家血条的通道 |
| S2C_46 AroundMonster（跟随兽） | `MapManager.ts` addEyePets（offset 10797） | 必须命中 `ZhaoHuanWuData` 行，否则整帧 return | ❌ 该表 1139 行全是宠物（黑斑豹/寒霜熊/小鬼…），无此二人 |
| S2C_17 AroundMonster（怪物） | `MapManager.ts` addMonster（offset 7311 起） | `MonsterData` 行的 `name`（`net_name=t.name`，offset 8466） | ❌ MonsterData 无此二人；且 `monsterName` 字段客户端不读 |

补充证据：
- `server/data/config/MonsterData.txt` / `NpcData.txt` / `ZhaoHuanWuData.txt` 全表 grep 无「洛瑞安 / 塞勒纳斯」。
- `MapConfig.txt:43` f1012 的 `yuanBing/yuanBingLv/yuanBingZhanLi` 三列全空、`FubenRobotData` 无 S_f1012
  ⇒ 也不是英雄副本那套「佣兵机器人」表。
- 官服抓包（6 份、242k 帧）**没有监狱片段**，S2C_17 的 1519 个 MonsterMsg 全部 belongTo 为空、
  33 个 tId 全在 MonsterData 且 faction=1（敌方）⇒ 抓包无法提供友军样本，录像才是本轮的硬证据。
- 小吉/绯红：客户端资源只有 `images/xinshou/xiaoji.png`、`feihong.png` 两张 80×80 2D 立绘，
  无 3D 模型/骨骼/prefab ⇒ 二者在官方就是对话立绘（见 `/workspace/.tmp/21f/evidence-assets.md`）。

## 3. 实现（本轮改动）

服务端单侧实现，客户端零改动、无新表下发：

1. 新表 `server/data/config/FubenCompanionData.txt`（本地设计值，见 §4）：
   `mapId/name/vocation/sex/lv/maxHp/attack/attackIntervalMs/followDistance`。
   ⚠ `server/data/` 在 `.gitignore` 里（配置表不进 git），所以模块内嵌了**同一份两行兜底**
   `FALLBACK`：干净 checkout/CI 直接刷得出，磁盘表存在时永远以表为准（改运营数值不用改代码）。
2. 新模块 `server/src/modules/shared/fuben/companions.ts`：表读取、刷出状态、每帧决策（纯函数）。
3. `server/src/index.ts` 接线：
   - `spawnForMap` 末尾 / skip 分支：`spawnFubenCompanions(ctx)` → **S2C_16 AroundPlayer**（幂等）；
   - `playerTick`：`companionTick` → 跟随 **S2C_13 MoveReq** 两点路径帧（复用 `summonStepPoints` 格心 px/py；
     步频预算 180ms/步、单 tick 上限 5 步，与玩家 200ms/格匹配；>7 格掉队才补 **S2C_19 PositionResp** 兜底 + 13）、
     参战 **S2C_111 ReleaseSkillResp**（`startSing=-1`、真实扣血、死亡走 `onMonsterDead` 结算）；
   - `enterMapAt`：换图时 `clearFubenCompanions` → **S2C_21 IdsMsg** 清场。
4. 单测 `test/unit/b21f-f1012-companions.test.mjs`（7 项）+ 静态门禁
   `tools/check-21f-companions.mjs`（并入 `gate:static`）。

为什么不放 `enterMapAt` 当帧：201 之后客户端 `changeMap` 会 `removeAllThing`，
加载幕期间发的 16 必丢；官服录像里友军是随场景一起出现的，所以挂在 1600ms 的
`spawnForMap`（与 19X 修 321 同一个时序坑）。

## 4. 数值口径（必须标注）

| 项 | 值 | 来源 |
| --- | --- | --- |
| 名字 | 洛瑞安 / 塞勒纳斯 | 官服录像画面 |
| 血量 | 1492 / 1471 | 官服录像画面 |
| 出手间隔 | 1700ms / 1600ms | 录像读条 1.61s / 1.72s 附近 |
| 攻击力 | 46 / 52 | **本地设计值·非官方还原**（无官服伤害样本，量级刻意压低，不抢玩家输出） |
| 等级/职业 | lv5，vocation 2 / 5 | 本地设计值（只影响模型与名字颜色） |
| 跟随距离 | 3 格；>7 格瞬移归队（batch46B 对齐现行常量） | 本地设计值 |
| 移动帧 | S2C_13 两点路径（每点带 px/py），不常规发 S2C_14；S2C_19 仅掉队兜底 | 官服 f1012 抓包（32 条 S2C_13 全为 2 点、0 条伙伴 S2C_14；7 条 S2C_19） |
| 出生偏移 | 玩家两侧 x±1、y+1（94,14 → 93,15 / 95,15） | 官服 f1012 抓包；其他副本无样本，统一保持相对关系并登记 |

友军当前**不承伤**（怪物 AI 仍只选玩家为目标）；录像中它们满血，故本轮不做仇恨转移与治疗。

## 5. 验收

- `node --test test/unit/b21f-f1012-companions.test.mjs` → 7/7。
- `npm run gate:static` → 全绿（含 `check-21f-companions`）。
- 隔离服进 f1012：日志应出现
  `FUBEN COMPANION spawn f1012 n=2 [...]`、
  `FUBEN COMPANION MOVE ... move (x,y) -> (x,y) points=2`、
  `FUBEN COMPANION HIT ... -> M... dmg=...`、
  离图时 `FUBEN COMPANION clear f1012->m1001 n=2`。
- 端到端探针 `tools/check-21f-companion-move.mjs`（隔离服）：出生 (93,15)/(95,15)、
  玩家移动后出现 S2C_13 两点格心帧、无伙伴 S2C_14、未掉队无 S2C_19、>7 格出现 S2C_19+13。

## 6. 未做 / 风险

- 未在 v01 部署（本轮纪律：不部署、不重启、不改存档）。
- 官服录像无法给出精确的协议字段，本轮依据「客户端只能这么渲染」反推；若后续拿到官服 f1012 抓包，
  应核对 16 的 playerMsg 字段形状与 111 的 skillId/动作名。
- 友军不承伤、不施法（只有普攻）；若官服录像显示它们会吃伤害/放技能，另开一轮。

## 7. batch47：跟随帧节奏与「只会瞬移」根因（2026-12-16）

用户真机复测（f1012 全程）反馈两点：伙伴不跟随、只会瞬移；开箱后目标列表仍带「!」。
第一点在本节定位并修复；第二点见 `docs/batch33-boss-box.md` §batch47（那是 323 首杀红点，不是宝箱状态）。

### 7.1 根因（日志实证）

v01 日志（`docker logs hardtime-v01`，08:29–08:34）里伙伴移动是固定节奏：

```
00:29:33.566 FUBEN COMPANION MOVE Cp_f1012_1 move (86,19) -> (84,21) points=2   # 2 格
00:29:35.568 FUBEN COMPANION MOVE Cp_f1012_1 move (84,21) -> (81,24) points=2   # 3 格
00:29:36.568 FUBEN COMPANION WARP Cp_f1012_1 (81,24) -> (61,38)                 # 1 秒后瞬移
00:29:40.655 FUBEN COMPANION WARP Cp_f1012_1 (61,38) -> (45,45)
```

两条叠加原因：

1. **走到 `followDistance` 就停**（`companionStep` 旧循环 `if (hypot(player-c) <= followDistance) break`）：
   玩家 5 格/秒，伙伴每次决策只把距离压到 3 格，实际每秒只前进 2~3 格 ⇒ 距离每秒涨 2~3，
   1~2 秒后必然 >7 格触发 `S2C_19`。真机看到的就是「走两步 → 闪一下」。
2. **决策节奏 1 秒 1 次**（`companionTick` 挂在 `playerTick`，`AI_TICK=1000`）：一帧 5 格，
   客户端虽然会插值，但帧与帧之间是「停 1 秒 → 滑 5 格」，视觉上顿挫、掉队。

客户端口径（`client-hot` 逐条核过，见 batch47 报告 §1）：`Thing.addWalkPath` 只取 `points[1]`，
`notifyWalk → ActionComponentEx.move2Pos` 直接重放 tween（`TweenPos.play` 会清旧 timer，**不排队**），
时长 = 像素距离 ÷ (playerMsg.speed/100) ⇒ speed=30 时 **200ms/格**。所以「200ms 一帧、每帧 1 格」
正好与玩家自身 C2S_13 步频同频，可连续跟随、且高频重发不会堆队列。

### 7.2 改动

- `companionStep` 的目标由「玩家格」改为 **站位格** `companionStandCell(i, player)` = 玩家两侧 `x±1, y+1`
  （与出生同格），并**删掉 followDistance 提前停**；到站位格即停，不贴到玩家身上。
- 新增 `COMPANION_FOLLOW_MS = 200` 与 `startPlayerTick` 里的独立跟随定时器 `companionFollowTick`：
  只做归队走点（`companionStep(..., { attack: false })`），出手/技能仍在 1s tick（`{ move: false }`），
  互不重复。
- `COMPANION_WARP_DIST` 7 → **24**：普通跑动/走楼梯一律发 `S2C_13` 长路径（官服同形：35 格直线、
  下一帧 6.8s 后才来），只有跨层/脚本级大跳才 `S2C_19`。
- 走点帧统一由 `sendCompanionMove` 下发；日志每 2s 记一条（200ms 一帧全打会刷爆日志）。

### 7.3 验证

- `test/unit/b21f-f1012-companions.test.mjs`、`test/behavior/b46b-companion-move.test.mjs` 按新口径更新；
- 新增 `test/behavior/b47-chest-firstkill-sync.test.mjs` 第 4 项钉「跟随帧不出手 / 出手帧不走点」；
- 隔离服探针 `tools/check-21f-companion-move.mjs` 新增「1.6s ≥4 帧（200ms 节奏）」「20 格楼梯只发 13 不发 19」。

