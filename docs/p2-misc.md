# 收尾消息：Boss 面板 / 组队副本 / 幻化 / 快捷技能 / 秘境 / 副本 Boss

覆盖度从「实测 89 条里实现 80」推进到 **89/89**（handler 97 条）。这 9 条里有 5 条是「响应只有 repeated 字段」，空列表会编码成 0 字节 → 客户端收到 `null` 崩，所以每条都塞了最小非空内容。

> ⚠️ 本节为 97-handler 时代历史快照；M2（2026-11-15）当前 `handlers=145 / S2C 118/303`，见 `docs/config-fit-m2.md`。

| msgId | 请求 → 响应 | 实现要点 |
|---|---|---|
| 401 | `IntMsg{it:1}` → `BossPanelResp{repeated Int3StrMsg list}` | 数据源 `server/data/config/MonsterPointData.txt`（17 行稀有 Boss 点位）；`strValue`=点位 id（`Xy1003101`…），`intValue`=0 表示存活，`intValue2`=刷新秒，`intValue3`=次数。新建 `server/src/boss.ts` 的 `loadBossPoints()` |
| 721 | 无请求体 → `TeamFuBenStatus{repeated Int4StrMsg teamFubenlist}` | 每个本地副本 id 一条 `{strValue: fbId}`，够 `TeamFubenManager` 建状态表即可 |
| 696 | 无请求体 → `HuanHuaResp` | 没有真实幻化数据，发 `rewardState:[{}]` 保证帧非空（2 字节） |
| 188 | 无请求体 → `QuickMoveResp{repeated SkillQuick skillQuick}` | 回 `[{index:0,skillId:'10004'}]`，客户端 `initSkillQuickData()` 直接吃 |
| 326 | 无请求体 → `QinJiaoInfo{repeated QinJiao list}` | 每个副本一条 `{mapId,isFree:1,isSatisfy:1,count:0}`，`FubenMeetingView` 用它渲染秘境列表 |
| 321 | `IdMsg{str:mapId}` → `CopyMapMonster{bossInfo,leftime,boxCount}` | 先取当前地图活怪实例；没有实例时**按 `spawns.json` 临时造**（客户端进副本后立刻要，而刷怪在 1.5 s 后） |
| 7 / 23 / 182 | 无配对响应类型 | 只记录日志，避免落进通用兜底发出无意义帧 |

`intValue` 的语义全部来自客户端消费者（不是猜的）：

- `BossManager.updateBossData`：`i.status = 0==e.intValue`、`i.refreshTimes = e.intValue3`、`e.intValue2>0 ? i.time = 1000*e.intValue2 : 0`
- `FubenView`：`bossList.setData(e.bossInfo)` / `timer.startTimer(Number(e.leftime),-1,!0)` / `fbBoxCount = e.boxCount`
- `FubenMeetingView`：`fb_qingjiaoInfo = e.list`
- `NetClient`：`S2C_188 → initSkillQuickData(t.skillQuick)`、`S2C_696 → initHuanhuaInfos(t)`

验证：

- 探针 `tools/probe-misc2.mjs`：`401 list=16`、`721 n=7`、`696 rewardState=1`、`188 skillQuick=[{0,10004}]`、`326 n=7 first=f1001`、`321 bossInfo=3` → `PASS misc2`
- 真机：进 `f1001 烈焰裂隙` 后服务端日志 `<- C2S_321 IdMsg {"str":"f1001"}` → `COPY MAP MONSTER f1001 n=N`，副本界面右上角出现首领卡与倒计时，`[PAT]dispatch` 计数 0
