# 前线战场「场景内」（魔墟战场 AOI / 强据点 / 击杀播报 / 结算单）协议语义 — 第 103 轮

服务端实现：`server/src/bfscene.ts`（场景内存态 + 单位/据点/坐标 + 载荷）与 `server/src/index.ts` 的 4 个新 handler + 3 处复用改写（注释段「前线战场（魔墟战场 场景内 1155–1164）第 103 轮」）。
探针：`tools/check-bfscene.mjs`（`--unit` 60 断言 + 端到端 46 断言）。

## 一号一表（6 个新号 + 2 处复用号）

| id | 请求类型 | 响应类型 | 服务端语义 | 客户端调用点 |
| --- | --- | --- | --- | --- |
| 1155 | - | BattlefieldData | 战场实时数据：`battlefieldInfoList` 恒 **2 项**（type 1 红 / 2 蓝），每项 `teamData` 至少 1 条；`deathCount/cureCount/hurtCount` 是 int64 | BattlefrontRiZhiInfoDlg tab「战场数据」 |
| 1156 | - | BattlefieldStrongholdInfo | 强据点：5 个据点 key（redFarm/blueFarm/logging/smithy/mine）值只能 **0 中立 / 1 红 / 2 蓝**；`score.it1/it2` 是双资源；`leftime` 是**剩余秒数字符串** | BattlefrontView.refresh 与 MapShowDlg（fmxzc* 图） |
| 1157 | - | BattlefieldSA（**纯推送**） | 结算单：type 1 胜 / 2 负、`points/honor` 数字、`battlefieldData` 带两阵营、`pvpStartTime` 是 **int64 数字** | BattlefrontManager -> BattlefrontRiZhiInfoDlg(type=jieSuanShuJu) |
| 1159 | - | BattlefieldPosInfo | 进场 + 位置快照：`battlefieldPosInfoList` 含自己与全部场景单位（含 4 个合成佣兵），每项 type 1/2、`playerInfo.playerMsg.x/y` 是**场景坐标** | MapShowDlg._onAddPlayer（fmxzc / fzmtzs 图都发） |
| 1163 | MoveReq | MoveReq | 移动：回包 + 对**同场景其它连接**以 `uuid=0` 广播同一帧（AOI 视野）；坐标同步写回存档 mapX/mapY | NetClient.netFun[S2C_1163]（id != selfId 才播走路动画） |
| 1164 | - | PVPKillRankList | 击杀播报：按击杀降序，**必须至少 1 条非 0 击杀** | BattlefrontView.showKillPlayerInfo（全 0 会清空列表） |
| 1427 | IntStrMsg | Int2StrMsg | 跟随目标坐标：`intValue=x`、`intValue2=y`、`strValue=目标 id`；目标**有活连接**就用它的存档坐标（`mapX/mapY`），没有活连接（合成佣兵）才落场景 actor 坐标；都没命中回 `0,0` | BattlefrontView.onUpdateTargetPos（客户端 intValue 1 开始 / 2 结束） |
| 1151 | JoinRoom | IdsMsg | **复用**：全员准备当帧结算，新增 `push(1157, bfSceneSa(...))` 紧跟 1152 | BattlefrontMatchDlg.btnReady |

## 三条载荷不变量（都是踩出来的）

1. **强据点值只能是 0/1/2**：客户端 `getOccupyStrongholdCount(1|2)` 是 `value === 1` / `value === 2` 的严格相等筛选，给 3 或百分比会让「占领据点 N/5」永远显示 0。
2. **`leftime` 是剩余秒数的十进制字符串**：`this.timerComp.startTimer(Number(e.leftime), -1, true)` 直接当倒计时秒数用；给毫秒或时间戳会立刻倒计时归零。
3. **1164 必须有真实击杀**：`BattlefrontView.showKillPlayerInfo` 取 `rankInfo.map(r => r.killCount)` 的最大值，全 0 时直接清空列表 —— 所以场景里要常驻带击杀的合成佣兵（战场·炎刃 5 杀 / 战场·霜语 4 杀）。

另外两个必踩的类型坑：

- `BattlefieldSA.pvpStartTime`、`BattlefieldRoleData.deathCount/cureCount/hurtCount` 是 **int64**：发字符串会 `verify ...: integer|Long expected`，整帧丢失（客户端一个结算包都收不到）。
- 1159 的坐标写在 `playerInfo.playerMsg.x/y` 里（不是 `battlefieldPosInfoList[i].x`），因为客户端直接读 `playerMsg` 建立绘。

## 场景模型（server/src/bfscene.ts）

- 场景键 `bfSceneKeyOf(p)`：玩家在 fmxzc* 图就用自己图，否则回落到配置的 `mxzc.mapId = fmxzc10001` —— 一个人在大厅也能看到战场（客户端 MapShowDlg 对非战场图同样发 1159）。
- 每个场景常驻 **4 个合成佣兵**（红蓝各 2，id = 场景图 + '-bot-N'），保证 1155/1164/1159 永远非空。
- 节拍 `BF_SCENE_TICK_SEC = 20`：每 20 秒 `tick+1` 并按 `(tick*3+idx*7) % 11` 重算 5 个据点归属（<4 红、<8 蓝、否则中立），每个据点给所属方 +15 资源，封顶 `winningValue = 2000`。
- 一轮 `duration = 600` 秒；`now >= endsAt` 自动开新一轮（round+1、资源清零、leftime 回满）。
- 移动会把坐标写回 `p.mapX/mapY` 存档，所以重进 1159 看到的是最后位置。
- **坐标同源（第 103 轮修掉的真 bug）**：`1426` 回连接坐标 `ctx.px/py`、`1159` 回场景 actor 坐标、`1427` 回目标坐标，三者必须同源 —— C2S_13/14 移动同时写 `p.mapX/mapY`、`1163` 之后用 `p.mapX/mapY` 回填 `ctx.px/py`、登录时用存档坐标初始化 `ctx.px/py`。否则「在战场里走过路的玩家」这三个号会给出三种不同坐标（全量验收里就是 `FAIL 1427 坐标与 1159 一致` / `FAIL 1427 目标坐标 = B 的 1426 坐标`）。

## 诚实边界

- 场景与单位是**进程内内存态**（`Map<mapId, BfScene>`），重启即重置；玩家击杀/死亡只来自 `bfSceneKill()` 的内部计数与合成佣兵，没有真实的战斗演算。
- 1157 结算单里的积分/荣誉是确定性公式（胜 +30/+20、负 -10/0），不写货币背包，也不改军衔表。
- 1159 的 AOI 是**整场景广播**（一个 fmxzc 场景内的全部连接），没有做九宫格分片；分区视野仍是后续轮次的事。
- 1160/1162 的击杀播报走第 102 轮既有实现，本轮只补 1157 结算单与 1427 坐标。

## 复现

    node tools/check-bfscene.mjs --unit        # 60/60
    PORT=9106 WORLD_FILE=/workspace/.tmp/r35/world.json node tools/check-bfscene.mjs   # 46/46
    TALENT_STRICT=1 bash tools/regress.sh      # regress: 40 passed, 0 failed
    bash tools/acceptance.sh                   # pass=73 fail=0 / ACCEPTANCE_ALL_GREEN
