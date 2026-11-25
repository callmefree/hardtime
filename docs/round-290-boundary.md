# 第 290 轮边界文档（Slice 5 起步：每日任务 / 活跃度接通 + 竞技场报名闭环）

契约：goal `goal-1cc3b93b-a43f-4ba1-9d9a-623fe13a467b`（m12195 / m12670），本片要求「外围系统按玩家体感排序，
每片走完 官服短录→源码交叉分级→自服真实实现→同场景对拍→MuMu 真端实测，且 DoD 四条全满足」。

## 1. 本轮范围

- **主交付**：每日任务（TaskData.type=3）+ 活跃度面板从「空桩」变成真数据驱动可领取可重登的闭环。
- **同时修**：竞技场 1v1 报名死锁（C2S_633 服务端零实现）与 S2C_640 报名字段语义反转（P0/P1，Slice 5 外围体感前置）。
- 不做：公会/帮派三处 P0（BOSS 血量口径、fbp001 进图校验、捐献表化）留到下一轮，理由见 §5 与 §8。

## 2. 代码改动（`/workspace/hardtime`）

### 2.1 新增 `server/src/dailytask.ts`（约 190 行）

每日任务台账，独立于 `p.tasks`（官服 424 的 listMeiri 恒 12 行、status 恒 1，说明日常不是「玩家接的任务」）。
导出：`dailyDayKey` / `dailyMsToReset` / `dailyDefs` / `dailyHydOf` / `dailyNeedOf` / `dailyStateOf` /
`dailyPanelRows` / `dailyOnKill` / `dailyOnEvent` / `dailyClaim`。

关键判据：
- 上线口径 = `type=3 && lv<99999999`（表里 TH007/TH010/TH014/TH015 是 lv=99999999 的隐藏行，官服不下发）；
- 活跃度数值 = `finishResultPars`（10/20），目标次数 = `finishResultCount`（kill 类用 `goalOf().need`）；
- 跨本地日（UTC+8 00:00）重置为「已接 + 0 进度」，`time` 回**距重置的剩余毫秒**。

### 2.2 `server/src/springdaily.ts`

- `hyStateOf` 删掉「按 `doneTasks.length*20` 种子化」：`doneTasks` 是全量历史、跨日不清，种子化会让面板首访虚高且过夜不归零
  （官服反证：TH002 已 1200/1200 但 dayHyd 仍 0 ⇒ hyd 只由领取累加）。
- 新增 `hyAddHyd(p, amount, now)`：领取日常时按 finishResultPars 累加日/周活跃度（各自封顶 100/600）。
- `hyPanel` 的 `listMeiri` 改为 `dailyPanelRows(p, now)` 真 12 行、`time` 改为 `dailyMsToReset(now)`。
  客户端 `MeiRiRenWuDlg.updatePanel` 逐字：`this.txt_timereset.startTimer(Number(this.mrrwData.time),-1,!0)` ⇒ 绝对时间戳会显示成天文数字。

### 2.3 `server/src/index.ts`

- `422` handler 顶部新增日常分支：`dailyClaim(p, id, now)` 命中即走独立路径（`reason!=='not-daily'`），
  成功推 `S2C_422{id}` + 主动补一帧 `S2C_424`（客户端 btnLingQu 用的是 `sendMsg`，无回调、不会自己再拉面板）+ `pushRedPoint`；
  失败（未完成/已领）回 `S2C_20{errorNum:-1}` 且零副作用。**必须先于** `p.tasks.find` —— 日常从不进 p.tasks。
- 击杀推进块（`onMonsterDead` 的任务进度循环之后）挂 `dailyOnKill`，命中即推 `S2C_423{id,status,list}`；
- `C2S_222` 购买成功后挂 `dailyOnEvent(p,'shop')`（TH006）；`C2S_53` 强化成功后挂 `dailyOnEvent(p,'strengthen')`（TH005）；
- `638` 竞技场结算后挂 `dailyOnEvent(p,'arena')`（TH016）。
- 新增 `633` handler：`pvpSignUp` → 推 `640`/`643` → `ackCode(633,0,uuid)`（客户端 `ArenaSignUpDlg` 是回调式，不回包就永远转圈）；
- `631`/`632` 回包后主动推 `640`+`643`（官服实测 631 → 约 2s 后服务端推 640(60B)+643(233B)，客户端从不主动请求这两帧）。

### 2.4 `server/src/arenapvp.ts`

- `PvpRecord` 增 `signedUp: boolean`、新增 `pvpSignUp(pid)`；
- `arenaStatusFor`：`isBaoMing` 由恒 0 改为 `signedUp ? 1 : -1`、`baomingCount` 改 `signedUp?1:0`、`leftTime` 改空串、HOT `type` 改 `signedUp?0:-1`。
  依据：客户端 `ArenaThisSeverView` 用 `-1==isBaoMing` 判「未报名就弹报名面板」，恒 0 会让挑战按钮跳过报名、
  且 `ArenaManager.onGetArenaBtnRed(2)` 永远不亮。

## 3. 取证来源

| 结论 | 来源 |
| --- | --- |
| 424 listMeiri 恒 12 行 / status 恒 1 / time 是剩余毫秒 | `/workspace/.tmp/r290/daily.md`（官服 4 份 frames.jsonl + client-hot 逐字） |
| dayHyd 只由领取累加 | 同上（TH002 1200/1200 而 dayHyd=0） |
| 领取 = C2S_422、行留列表并置 status=3 | `client-hot/MeiRiRenWuDlg.ts` `renderTaskListItem`/`btnLingQu` 逐字 |
| 633 报名死锁 / 640 报名字段 / 631 后推 640+643 | `/workspace/.tmp/r290/arena.md`（server/src 全文 633 零命中 + 官服时序） |
| 公会/帮派三处 P0 | `/workspace/.tmp/r290/guild.md` |

## 4. 新增门禁

- `tools/seed-daily-task.mjs`：注入「12 行全已接 + TH001 可领 + 活跃度清零」夹具（`SEED_CLEAR_TASKS=0` 保留主线进度，真机取证用）。
- `tools/check-daily-task.mjs`（28 断言）：
  A 静态表 6 条（12 条上线 / order 集合 / 隐藏行不下发 / 每条有活跃度 / 击杀推进 / 跨日重置）；
  B 424 面板 8 条（12 行 / id 集合 / list 结构 / 可领行 / 其余已接 / time 毫秒区间 / dayHyd 起点 0）；
  C 领取 7 条（S2C_422 回显 / 主动推 424 / dayHyd +10 / 行 status=3 / 存档 status=3 / huoYue.day=10 / 重复领取拒绝且零副作用）；
  D 重登 3 条（12 行 / dayHyd 保留 / 已领行仍 status=3）。实跑 `DAILY_TASK OK pass=28 fail=0`。
- `tools/run-daily-task-e2e.sh`：隔离服 9117（`DAILY_E2E_PORT`/`DAILY_E2E_DIR` 可覆盖，`PROTO_DIR=hot` 必须显式给）。
- `tools/acceptance.sh` 第 254 行新增 `run daily_task_e2e bash tools/run-daily-task-e2e.sh`（155 → 156 项基准随轮次变动）。
- `tools/check-arena-pvp.mjs` 新增 6 条（631 后推 640 / 未报名 isBaoMing=-1 / baomingCount=0 / 推 643 / 633 后 isBaoMing=1 / baomingCount=1），36 → 42 断言。
## 5. 缺陷表

| # | 级别 | 现象 | 判定 | 处置 |
| --- | --- | --- | --- | --- |
| 1 | P0 | 每日任务面板恒空、活跃度恒 0、`time` 显示天文数字 | `springdaily.ts:191` listMeiri 硬编码 `[]`、`hyStateOf` 用 `doneTasks.length*20` 种子化、`time: String(now)` | 已修（§2） |
| 2 | P0 | 日常领不了奖（点「领取」无反应、无奖励） | 422 handler 只查 `p.tasks`，日常从不进 p.tasks ⇒ 直接走「任务不存在」分支 | 已修（§2.3 日常分支前置） |
| 3 | P0 | 竞技场 1v1 报名永远转圈 | C2S_633 服务端零 handler，`respName(633)` 为 null ⇒ 直接 return 不回包 | 已修（新增 633 handler + `pvpSignUp`） |
| 4 | P1 | 竞技场挑战按钮跳过报名、红点不亮 | S2C_640 `isBaoMing` 恒 0、`type` 恒 0 | 已修（`-1`/`0` 按 `signedUp`） |
| 5 | P1 | 打开竞技场面板看不到自己的报名/积分刷新 | 631/632 只回包，不补推 640/643（官服 2s 后主动推） | 已修（631/632 回包后 `ctx.push(640/643)`） |
| 6 | P2 | 每日面板首次打开时标题/按钮显示裸 key（`UIFANYI001777` 等） | 面板在 `init config end` 之前被打开（本仓库注桩每 5s 强开导致）；配置加载完成后正常显示「每日任务」 | 不改代码；注桩取证手段的副作用，已记录 |
| 7 | P2 | `S2C_424` 只有 226B（官服 12 行同量级），但 `dayIndex/weekIndex` 恒 0 | 活跃度档位领取（C2S_425）本轮未做，`hyClaim` 已有但档位推进未验 | 记边界（§7） |

## 6. 真机实测（MuMu 192.168.1.223:5555，自服 9100，1.0.486 热更包 + 设备侧补丁）

### 6.1 面板真数据

注桩 `/workspace/.tmp/r290/patch-daily2.py`（基线 `index.patched.js` 尾部追加 IIFE，每 5s 关 `LimitGiftDlg` 并按名字找 `MeiRi` 节点，dump 子树；`sx=wx*0.96-12`、`sy=(1333.333-wy)*0.96-24`）在 logcat 打出：

```
VDAILY list listTask@348,580 | view | content
  item@348,648  txt_hyd=10活跃度  txt_pro=1/1   RICHTEXT_CHILD=签到1次  btnLingQu(active)=领取
  item@348,782  txt_hyd=10活跃度  txt_pro=0/1200 RICHTEXT_CHILD=干掉1200只普通怪物  nodeUnfinished=未完成
  item@348,916  txt_hyd=10活跃度  txt_pro=0/8    RICHTEXT_CHILD=干掉8只稀有BOSS      btnGo=前往
  item@348,1051 txt_hyd=20活跃度  txt_pro=0/10   RICHTEXT_CHILD=击败10只副本BOSS     btnGo=前往
  item@348,1185 txt_hyd=10活跃度  txt_pro=0/5    RICHTEXT_CHILD=强化5次装备          btnGo=前往
  txt_day@71,526=0  txt_week@71,360=0  txt_timereset@607,1180=15时46分08秒
```

⇒ 12 行日常按 `order` 渲染、活跃度数值来自 `finishResultPars`、`time` 是剩余毫秒（客户端格式化成「15时46分08秒」）、可领行按钮为「领取」。
截图 `/workspace/.tmp/r290/daily-panel.png`（礼包遮罩压暗）、`/workspace/.tmp/r290/daily-after.png`（关礼包后：日活跃 10 / 周活跃 10，档位条 20/40/60/80/100 与 120…600 正常）。

### 6.2 领取链路（真机铁证）

`input tap 588 648`（`btnLingQu` 命中区）→ 服务端：

```
00:14:46.256 [#2] <- C2S_422 IdMsg uuid=0 bytes=7 {"str":"TH001"}
00:14:46.272 [#2] -> S2C_424 MeiRiRenWuPanel code=0 uuid=0 bytes=226
00:14:46.273 [#2] DAILY CLAIM TH001 hyd+10 => day=10 week=10
00:14:46.315 [#2] -> S2C_424 MeiRiRenWuPanel code=0 uuid=0 bytes=226
```

traffic 解码确认 `S2C_424 {dayHyd:10, weekHyd:10, listMeiri:[{id:'TH001',status:3,...},{TH002..},…]}`。

### 6.3 断线重登（DoD ③）

`am force-stop` → `SAVE on close player=pmwur6ftbfx map=m1001 at 70,13` → world.json：
`daily.rows.TH001 = {"status":3,"count":1}`、`huoYue = {"dayKey":"2026-11-25","weekKey":"2026-W48","day":10,"week":10,...}`。
重登后注桩输出 `txt_day=10 / txt_week=10`，TH001 行 `btnLingQu(off)`、`lbBtn(off)`（status=3 走 `txtFull=已完成`）⇒ 领取结果 100% 保留。

### 6.4 竞技场（协议级，未上真机）

本轮只在隔离服 9118 上跑通协议闭环（`tools/check-arena-pvp.mjs` 42/42）；真机入口需先进竞技场面板，本轮时间用在日常面板取证上，留到下轮。

## 7. 遗留边界（诚实记录）

1. 活跃度档位领取（C2S_425 / `hyClaim`）未在真机验；`dayIndex/weekIndex` 恒 0，面板档位图标始终为「未领取」形态。
2. 日常「前往」按钮走客户端 `TaskManager.doTaskAction`，其自动寻路在 r289 已判为 P2 不稳定（HUD 亮「自动寻路中」但角色可能原地），本轮未复验。
3. 日常进度只在「击杀 / 购买 / 强化 / 竞技场结算」四类事件推进；`F_EverydaySignin`（TH001）、`F_GuildJXCount`（TH008）、`F_Dianjin`（TH009）、`F_Advert`（TH011）、`F_EmbassyTypeVer`（TH012）、`F_Finish_Huozhan`（TH013）对应事件尚未接线，需按系统逐个挂 `dailyOnEvent`。
4. 日常与主线共用 `S2C_422`，服务端按「id 是否 TH 开头且命中 dailyDefs」分流；若将来出现非 TH 前缀的日常 id 需同步改判据。
5. 竞技场真机入口（ArenaThisSeverView 报名弹窗）未上机验证，仅协议级 + 源码级。
6. 元旦限时礼包仍是全屏遮罩且约每 60s 重开一次，真机取证必须先点 (670,349) 关闭；本轮注桩每 5s 自动关一次。
7. 设备注桩包已还原基线（md5 `9ce72108e2b94a2e58dc19eb719c2332`），仓库不含任何客户端改动。

## 8. 下轮计划

1. 公会/帮派三处 P0（`guildboss.ts` BOSS 血量口径差 38 倍、fbp001 进图不校验召唤态/不刷 BOSS、捐献写死且无每日次数）——`/workspace/.tmp/r290/guild.md` 已给出改法与行号。
2. 活跃度档位领取 + `dayIndex/weekIndex` 推进，补 `check-daily-task` 的 E 组断言。
3. 竞技场真机入口取证（程序化 `showDlg(ArenaDlg)` + 报名按钮命中区）。
4. 日常事件接线（签到/公会捐献/点石成金/大使馆/货栈/精造/开箱）。
