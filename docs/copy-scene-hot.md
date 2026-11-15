# 副本内视野与宝箱（第 82 轮，AOI 深化）

本轮把「进副本之后」这条链补上：谁在场、我在哪、宝箱能不能领、大秘境面板与赛季、特殊副本的倒计时。
全部逻辑落在 `server/src/copyscene.ts`（纯函数）+ `server/src/index.ts`（25 个 handler）。服务端只据此推帧，不模拟战斗。

## 一、消息表（HOT 表实测）

| C2S | 请求类型 | S2C | 响应类型 | 服务端语义 |
| --- | --- | --- | --- | --- |
| 319 | IdMsg{str: tId} | 319 | Int2Msg{it1,it2} | 寻路坐标：先查本连接活怪，再查 SPAWNS[mapId]，兜底地图出生点 |
| 320 | IdMsg{str: mapId} | 320 | CopyMapViewPlayer | 普通副本在场名单（AOI 视野） |
| 789 | IdMsg{str: mapId} | 789 | CopyMapViewPlayer | 大秘境版名单，多带 floor / ischallenge / monsterNum |
| 330 | IdMsg{str: mapId} | 330 | TeamFuBenPlayer | 团本分车，一车最多 5 人 |
| 336 | — | 336 | IntMsg{it} | 自己的死亡次数 |
| 337 | IntMsg{it: verNumTab} | 337 | YiJianQinJiaoResult | 一键亲交结果（本地无可交，回空列表） |
| 338 | IntMsg{it: verNumTab} | 338 | IntMsg{it} | 一键亲交红点（0 = 没有） |
| 343 | — | 343 | CopyBoxList | 英雄副本宝箱（每 Boss 一格） |
| 727 | — | 727 | CopyBoxList | 团本宝箱（teamMode = 1） |
| 346 | — | 346 | Room | 再来一次 / 回放：有房回房态，单刷回最小 Room |
| 541 | IdMsg{str: menId} | 541 | IntStrMsg{intValue,strValue} | 采集：回显 menId 并置成功 |
| 277 | — | 277 | BangPaiBossMap | 帮派 Boss 地图页（lefttime 是剩余秒） |
| 752/1417/1496/1642/1786/1822/1843 | — | 同号 | NianShouMapMsg | 特殊副本倒计时（hpRate=100、closeTime 剩余秒） |
| 781 | IntMsg{it: verNumTab} | 781 | DaMiJingInfo | 大秘境面板：秘境币 / 23 张图 / 赛季 / 百分位 |
| 803 | IntMsg{it: 版本号} | 803 | IntStrMsg{intValue: 赛季} | 挑战图标旁显示的赛季号 |
| 1063 | — | 1063 | Int2Msg{it1,it2} | 团本在场刷新（it1 = 本场景人数） |
| 124 | IntMsg{it: 当前值} | 124 | IntMsg{it} | 激活开关，回包是「客户端将要取反的值」 |
| 1512 | — | 1512 | IdMsg{str:''} | 团本援战按钮，客户端只判 code |
| 2053 | IdMsg{str: tempId} | 2053 | —（无 resp 类型） | 投掷道具，只回空 ack |

## 二、客户端调用点

- `FubenView.ts`：`reqPlayersInfo()` → 大秘境图发 `789`、普通图发 `320`；两者都进 `updatePlayers(t)`，读 `players[]` / `dis[]` / `leaderId` / `floor` / `daoshi`，789 额外读 `ischallenge` 与 `onUpdateMiJingKillCOunt(t.monsterNum)`。`gotoTarget` 发 `319` 拿坐标；`onClickHandler(3)` 发 `541`；`showTiaoZhanIcon` 发 `803`；`exitFuBen` 发 `1063`。`MapConfig.special` 5/7/17/21/23/24/25/27 分别发 `277/752/1417/1496/1642/1786/1822/1843`。
- `TeamMapFubenView.ts`：`reqPlayersInfo()` → `330` + `336`；收到 `330` 后**每个回包都再发一次 `1063`**；`onAgainBtn()` 发 `346`；`onJiHuoClick()` 发 `124`；援战按钮发 `1512`；投掷发 `2053`。
- `FubenMeetingView.ts`：`781` → `onShowDaMiJingInfo`（`damijinglist[0].list` 是全部大秘境图，`strValue` 是副本 id、`intValue` 是开放、`intValue2` 是层数、`strValue2 == '0'` 才算双倍）；`338` 控一键亲交红点；`337` 打开 `FubenQingJiaoAllDlg`。

## 三、三条载荷不变量

1. **`CopyMapViewPlayer.players` 与 `dis` 必须同长同序**，自己排第一且 `dis[0] === 1`；其余按与自己的距离升序，视距内（`COPY_VIEW_RANGE = 12` 格）为 1、视距外为 2。客户端用 `dis` 决定头像进 `fb_yuan`（视野内）还是 `fb_li`（视野外）。
2. **`playerMsg.touxiangId` / `touxiangKuangId` 必须是字符串**（空串可以、`undefined` 不行）：客户端判的是 `'' != s.playerMsg.touxiangId`，字段缺失会走进 `UIPlayerHead.init` 分支。`sceneViewOf()` 统一补空串。
3. **所有倒计时字段都是「剩余秒数」**（`NianShouMapMsg.closeTime`、`BangPaiBossMap.lefttime`），客户端直接 `startTimer(n, -1, true)` 倒计，不是时间戳。宝箱 `state` 用 `RewardState`：0 未领 / 1 可领 / 2 已领。

## 四、副本图判定（本轮修的坑）

`maps.ts` 的 `isDungeonMap()` 只认 `/^f[0-9]+/`，**大秘境图 `fmj1001..fmj1025` 不在其中**（它们是 `MapConfig.special == 8`）。本轮在 `index.ts` 补了 `isCopyMap(mapId) = isDungeonMap(mapId) || isBigMiJingMap(mapId)`，并用到三个地方：

- `enterMapAt()` 的 `returnMapId` 与 `fubenEnterAt` 记录（否则秘境图退出后回不到主城记录）；
- `spawnForMap()` 的兜底摆位（否则秘境图一只怪都没有，`319`/`321` 全空）；
- `broadcastCopyViewAt()` 的扇出判定（否则进秘境不推 `789`）。

## 五、视野扇出时机

`broadcastCopyViewAt(mapId, roomId)` 按 `sceneKeyOf(mapId, roomId)` 找同场景连接，逐连接生成载荷后 `push(msgId, body, 0, 0)`（`uuid = 0`）扇出；普通图推 `320`、秘境图推 `789`。触发点三处：

1. `enterMapAt()` 进入副本后（新场景）；
2. `enterMapAt()` 发现上一张图也是副本时，**再扇一次旧场景**，让留下的人看到有人离开；
3. 连接 `close` 时（`ctx` 已从 `liveCtxs` 移除，不会算进 peers）。

## 六、诚实边界

- 视野是**同场景广播**，不是逐玩家精确 AOI：同一 `sceneKey` 的人一律进名单，`dis` 只按距离标 1/2，不做九宫格裁剪、不做分帧。
- 宝箱只有「每个 Boss 一格」的静态列表；`player.fubenBoxes` 目前不会因战斗自动增长（没有掉落结算），`state=2` 只由历史记录决定。领取动作的客户端号（`344/345`）未接。
- 大秘境只回面板数据：`intValue2`（层数）恒 0，`strValue2='1'`，**不校验赛季/层数解锁**，也不下发词缀（`damiJingCiZhuiData`）与挑战列表（`dmjChallengelist` 恒空）。
- 特殊副本倒计时按 `mapId` 维护一个 30 分钟窗口（`EVENT_WINDOW_MS`），过期自动续一场；没有真实年兽血量与集结人数，`hpRate` 恒 100。
- `541` 采集只回显 menId、不发产出；`2053` 投掷只 ack；`337/338` 恒空（本地没有任务可交）。
- 副本实例本身仍是进程内内存态（`ctx.roomId` 与会话绑定），重启后清空。

## 七、复现

```bash
node tools/check-copy-scene.mjs --unit          # 46 断言，纯逻辑
PORT=9107 WORLD_FILE=/workspace/.tmp/cs82/world.json node tools/check-copy-scene.mjs   # e2e 68 断言
node tools/check-coverage-hot.mjs               # 棘轮门禁
```

e2e 需要 HOT 表服务与含 test1/test2 两个账号的世界文件；探针自己把两个连接送进 f1001，再送进 fmj1001 验证跨连接的 320/789 扇出。
