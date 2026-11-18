# 幻境战场（HJZC）——HOT 表 2091 / 2093 / 2094 / 2096 / 2098 / 2099 / 2100 / 2101 / 2102 / 2104 / 2105

> 第 104 轮落地，第 174 轮补 2093 任务领奖与 2105 选服列表（并把 2102 的 it3 改成「关闭标记」语义）。
> 服务端实现见 `server/src/hjzc.ts`，接入点见 `server/src/index.ts` 的「幻境战场」段；
> 探针 `tools/check-hjzc.mjs`（`--unit` 88 断言 + e2e 67 断言，隔离服 2 秒冷却时另跑领奖成功分支）。

## 1. 消息一览

| 号 | 方向/请求类型 | 响应类型 | 服务端语义 | 客户端调用点 |
| --- | --- | --- | --- | --- |
| 2091 | 无 req | RobotAccepttask | 五个任务（boss/ore/box/pk/jy）的进度与状态；`status=2` 表示达标 | HJZCView.showBossInfo / HuiJinBattleManager.initData / HJZCMuBiaoDlg.refresh |
| 2094 | IdMsg{str=mapId} | Partners | 同场景**其它真人**的 ViewPlayer + 等长空 skillPrograms | HJZCRoomDlg.refresh |
| 2096 | Id2Msg{str1=mapId,str2=playerId} | 无 resp | 队长踢人；队长=场景队首 | HJZCRoomDlg.btnTi |
| 2098 | IntStrMsg{intValue=fuId,strValue=mapId} | 无 resp | 进场：计次 + 占位 + 补推 2102 | HJZCRoomDlg.btn7 |
| 2099 | IdMsg{str=mapId} | MzTeam | 场景队伍（playerInfo / leaderId / time / mzId） | HJZCRoomDlg.refresh |
| 2100 | 无 req | MapObjPositionInfo | 12 个 Cj* 节点：4 宝箱 + 3 矿石 + 5 据点 | HJZCView.refresh / HuiJinBattleManager.initData |
| 2101 | 无 req | HuiJinInfo | 五个任务计数 + 场景剩余秒 + 三类节点下次刷新秒 | HJZCView.refresh |
| 2102 | 无 req | Int3Msg | it1=能量（10×已完成采集数，上限 100）、it2=今日进场次数、it3=**关闭标记**（0 开放 / 1 已结束，按 HJZCConstData.openTime 判定；人数上限由客户端自己读 playerMaxNum） | HJZCView.refresh / 2098 补推 / 采集补推 |
| 2093 | IdMsg{str=taskId} | IdMsg{str=taskId} | 任务领奖：-1 任务不存在 / -2 未达标 / -3 今日已领；成功按 HJZCTaskData.awards 真实入包并回推 2091 | HJZCMuBiaoDlg 领奖按钮（收到 S2C_2093 只重拉 2091） |
| 2105 | IdMsg{str=mapId} | IntStrList{list,str} | 选服列表：`list[0]={intValue:该场在线人数,strValue:分线号 1}`，恒给 1 行（空 repeated 在 defaults:false 下会被省略成 undefined 让客户端 unshift 崩） | HuiJinZhanChangDlg.getXianData |
| 2104 | IntMsg{it} | 无 resp | 公会属性开关（it 是取反指令，服务端 toggle 并存 guildAtt） | HJZCRoomDlg.refresh |

## 2. 三条载荷不变量

1. **2100 只发 `Cj*` 采集物/据点，绝不发 Boss。**  `client-hot/MapShowDlg.ts` 的 `showHuiJinZCInfo`
   对 `tid.includes('Hjzc_boss_')` 走 `getData(MonsterData, tid)` 且**不判空**；而
   `server/data/config/MonsterData.txt`（2413 行）里没有任何 `Hjzc*` 行，发出去客户端必抛 TypeError。
2. **倒计时字段一律是「剩余秒数」不是时间戳。**  `leftime` / `boxRefTime` / `jyRefTime` / `oreRefTime` /
   `MzTeam.time` 全部供 `startTimer` 直接用；刷新秒用 `Math.ceil` 取整，剩 0.4 秒回 1 而不是 0——
   客户端对 `>0` 才显示倒计时，回 0 会被误解成「已刷新」。
3. **ViewPlayer 的 `serverId` 必须是 `sN` 形态。**  `playerview.playerMsgOf` 发的是裸 `'1'`，
   客户端多处 `match(/s(\d+)/)[1]`，所以 2094/2099 统一过 `hjViewPlayer()` 归一。

## 3. 场景模型

- 节点坐标由 `nodePos(i) = { x: 240 + (i % 8) * 24, y: 260 + floor(i / 8) * 24 }` 生成，探针用同一公式。
- **2098 只登记「战场场景标记」（`hjStateOf(p).map`），不改 `p.mapId`**：`fhjzc*` 三张图并不在
  `MapConfig.txt` 里（真实客户端进战场也是走活动逻辑而非普通换图），把 `p.mapId` 写成 `fhjzc*`
  会让 `enterMapAt` 记录的 `returnMapId` 指向「幽灵地图」，之后 `C2S_214` 退出副本会 `MAP NOT FOUND`
  并被客户端判成没退出。走动时的采集场景以 `C2S_13/14` 载荷里的 `mapId` 为准（`hjHarvestTick(ctx, mapId)`），
  其它接口取 `hjPlayerMap(p)`（标记优先、其次真实地图）。
- 采集判定：与最近节点曼哈顿距离 `<= 2` 且该节点距上次 `takenAt` 超过冷却（默认 60s，
  `HJ_NODE_CD_MS` 可覆盖，隔离服常用 2000ms 反复跑）；据点（flag）不参与采集。
- 采集成功 → 对该连接补推 2092（单条 Accumulated）+ 2102，并向同场景其它连接推 2100 刷节点。
- 场景 90 分钟一轮（`HJ_SCENE_MS`），`hjSceneOf` 懒建；进程内 `scenes` Map，重启即清空。
- 每日进场次数上限 `dayEnterCount=5`（HJZCConstData）；重复进场同图不拦（只计次），否则单机会把自己锁死。

## 4. 配置表（`server/data/config/`，server/data/ 被 .gitignore 忽略，不进提交）

| 表 | 行数 | 关键列 |
| --- | --- | --- |
| HJZCConstData | 7 | unlock_1/2/3、openTime、power=100、dayEnterCount=5、playerMaxNum=20 |
| HJZCMapData | 3 | fhjzc10001 赤红前线 / fhjzc10002 荆棘争霸 / fhjzc10003 黑门死斗 |
| HJZCTaskData | 5 | HJ0001..HJ0005：awards、finishCondition（boss/ore/box/pk/jy）、finishConditionPars |
| HJZCGiftData | 1 | 灰烬战场体力补给礼包 |

## 5. 诚实边界

- 场景、节点冷却、队伍都是**进程内内存态**，重启即归零；只有 `enter/counts/guildAtt/day` 落在玩家存档。
- 节点只覆盖 12 个固定位置，没有走位/仇恨/伤害计算；Boss 战（2103/2105 相关）未实现。
- `2092` 只在本连接采集成功时推送，没有跨连接任务广播（他人采集不会推进你的任务）。
- `2096` 踢人只从场景队伍里移除，不影响地图位置；`2099` 的 `time` 是本场**剩余**秒数（`hjSceneLeft`）。
- 2095 / 2097 / 2103 仍未实现（2095/2097 在两表都没有类型、也不在协议缺口里；2103 是 HJZCBossYLDlg 的 boss 列表，
  目前只被 MessageProto 引用、无 netFun 消费者，所以不在覆盖率缺口里）。
- 2105 只按**进程内连接数**报人数、分线恒 1 条；2093 领奖后不做跨天补偿（跨日 claimed 与进度一起清空）。
- 选完服进 BossYL 面板仍为空（2103 未实现），不能声称「战场全通」。
- `fhjzc*` 不在 `MapConfig.txt`，服务端**不做真实换图**：进战场靠 2098 登记场景标记，因此没有
  地图资源、没有出生点、也没有副本进出流程；`C2S_214` 对未知 `returnMapId` 回主城 `m1001` 兜底。

## 6. 复现

```bash
# 单测（纯逻辑）
node tools/check-hjzc.mjs --unit

# 端到端：隔离服（快速冷却，重复采集路径）
PORT=9106 PROTO_DIR=hot PROTO_DROP_AUDIT=1 HJ_NODE_CD_MS=2000 \
  WORLD_FILE=/workspace/.tmp/r42/world.json node --experimental-strip-types server/src/index.ts &
PORT=9106 WORLD_FILE=/workspace/.tmp/r42/world.json node tools/check-hjzc.mjs

# 端到端：默认 60 秒冷却（acceptance 口径，走「换节点」分支）
PORT=9100 WORLD_FILE=server/data/world.json node tools/check-hjzc.mjs
```

- regress：40 passed, 0 failed（默认表 9100 + 默认 world）
- acceptance：75 项全绿（9100 HOT + 19100 OLD）
