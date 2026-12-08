# 20J：任务进度「0,2/3」→「2/3」——进度单槽化（服务端）+ 真实客户端 JS 门禁

## 1. 现象

玩家「白菜」lv2 主线 TM1001004「林中的群狼」HUD 显示「获得硬狼肉 0,2/3」，杀第 3 只狼即完成 —— 玩家读成
「0.2/3 却完成了」/「到 0.3 就完成」。截图：`/workspace/.tmp/20j/user-task0927.jpg`。

## 2. 根因：服务端按 tid 分槽 → 客户端 `%s` 拿到整个数组

客户端任务文案取 count 数组（`client-hot/TaskManager.ts`）：

    @13581  static getTaskText(t,e,s,n){... let e=this.getTaskConditions(s??0,t.finishCondition,t.finishConditionPars,t),n=i.split("%").length-1; return e=e.splice(0,n),a.formatStr(i,...e) ...}
    @14216  static getTaskConditions(t,e,a,s){return "F_KillMonsterByTid"==e||"F_KillMonRandomByTid"==e||... ?[t,a[1]] : ...}

即 `%s` 的实参就是 `count` 本身（数组），`a.formatStr` 是引擎 `js.formatStr`，`%s` 走 `String(arg)`。
TM1001004 的 desc（`server/data/config/TaskData.txt:51`）= `获得硬狼肉<color=#FF7878>%s</color>/3`，于是
`String([0,2])` = `0,2` ⇒ 显示「获得硬狼肉0,2/3」（截图里那个逗号就是数组分隔符）。

而进度本该只有一槽：`client-hot/TaskManager.ts @11611 addTaskById` 建任务时写死 `n.count=[0]`（@11776）。

服务端旧实现（本轮改掉的三处）：

- `server/src/modules/task/index.ts:225`：`count: new Array(Math.max(1, goal.tids.length)).fill(0)`（两个 tid ⇒ `[0,0]`）；
- `server/src/modules/combat_scene/index.ts:503-523`：`idx = goal.tids.indexOf(m.tId)` → `t.count[idx] = …`，
  且 `list: t.count.map((v,i)=>({it1:i,it2:v}))` ⇒ 推 `[{it1:0,it2:0},{it1:1,it2:2}]`；完成判据也按单槽 `t.count[idx] >= need`，
  所以只杀第二种狼 3 只就置 COMPLETE，而显示停在「0,3」；
- `server/src/modules/shared/auth/loginbatch.ts:316`：登录载荷 `acceptTasks[].list` 同样逐槽下发（重登复现）。

## 3. 官服口径

- 6 份抓包共 **1550 帧 S2C_423，全部 `{it1:0}`**（0 行 it1≠0）：`captures/official/20261123-1902/frames-decoded.jsonl:913/926/950`
  TH002 击杀数 301→302→303 单槽逐帧 +1，原始 hex `0a05080010ad0210011a055448303032`；
- 表里 31 条多 tid 击杀任务的 desc 全是「任杀」语义（TM1010016「干掉40只虫族劳工或虫族搬运者」、
  TZ1005004「干掉伊娜卡斯拉，巴尔斯，拉克兰恩和拉辛提斯」/4），need 是**合计**，不是每 tid 各 need；
- 官方抓包里没有 F_KillMonRandomByTid 类任务的进度帧（423 只有 TH002），故 pars 第 3 段语义与
  「是否掉任务物品」**无官服样本**，按 inferred 处理（见 §6）。

## 4. 改法（服务端，单槽 + 总和对齐）

- `server/src/modules/shared/task/tasks.ts`：新增 `TaskGoal.per`（pars 第 3 段，全表=1：每杀 1 只计 1 点；
  非 1 / 非法值按 1 兜底并由门禁报警）、`taskCountOf()`（多槽按总和折算，旧档迁移）、
  `advanceTaskCount()`（写回单槽 `[n]`、夹到 need、满且已 COMPLETE 返回 null）；
- `server/src/modules/task/index.ts:225`：接任务 `count:[0]`；
- `server/src/modules/combat_scene/index.ts:500-520`：命中任一 tid（或 kill-filter 命中）就累加一次，
  推 `list:[{it1:0,it2:next}]`，`next >= need` 才置 COMPLETE；
- `server/src/modules/shared/auth/loginbatch.ts:316`：登录 `acceptTasks[].list` 单槽（`taskCountOf(t.count)`）；
- 旧存档里被写坏的 `[0,2]`：下一杀直接折成 3（不丢进度、不回落 1）。

## 5. 门禁

- `tools/check-quest-progress-display.mjs`（并入 `gate:static`）：
  ① 源码形状锚点（接任务单槽 / 423 单槽 / 登录载荷单槽 / `advanceTaskCount` 写回单槽），锚点缺失即红；
  ② **跑 client-hot 真实 JS**：`tools/lib/client-tasktext.mjs` 按偏移切出 `getTaskText`/`getTaskConditions` 原文
     塞进 class 执行，断言 `count=[1]` 渲染「…1…/3」；坏样本 `count=[0,2]` 必须渲染出「0,2」且 ≠ 好样本；
  ③ 有 `server/data` 时全表 624 条击杀任务：第 3 段恒 1、跑满 need 后只剩 1 槽、渲染 == desc 里的 need。
- `test/unit/b20j-quest-progress-display.test.mjs`：5 条（真实渲染 / TM1001004 三杀 1→2→3 且第 3 杀才 COMPLETE /
  旧档迁移 / per 语义与兜底 / 全表扫描）。

反证（坏样本必红）：把三处服务端代码退回 HEAD 旧实现跑本门禁 ⇒ 退出码 1；
`count=[0,2]` 真实渲染出「<color=#FF7878>0,2</color>」与截图逐字一致。

## 6. 未做 / 风险（inferred 声明）

- pars 第 3 段：本地 355 行 F_KillMonRandomByTid + 3 行 F_KillMonsterByTid 全为 1，与「每次计 1 点」和「100% 掉落」
  在数值上不可区分；客户端 `getTaskConditions` 只取第 2 段当分母、从不读第 3 段 ⇒ 按「每次计点」实现，
  非 1 时门禁报警要求重新取证。
- 任务物品：本服**不**按击杀掉任务物品（`finishResult` 已在提交时发 `I0050001`「硬肉干」×10），
  进度纯按击杀计数；官方该类任务无样本，未观察到 S2C_10/32 发 I0050001（6 份抓包 0 次）。
- 客户端 `a.formatStr` 是引擎 `js.formatStr`（client-hot 里没有引擎包），门禁按已知语义 `%s ⇒ String()` 实现并自证
  （`formatStr("a%sb",[0,2]) === "a0,2b"`），不冒充客户端源码。

## 7. 门禁数字（本批实跑）

见 `/workspace/.tmp/20j/report.md`（gate:static / npm test / loops / 189 / 回放 4/4 的具体条数与日志路径）。
