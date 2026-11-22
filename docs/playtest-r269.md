# 真机可玩性攻坚（第 269 轮）

本轮目标：让真机客户端不再"看得见走不动"，并把任务进度从"接了就算完成"改成按官方条件真算。
以下每条都是**真机 + 服务端日志**双证，命令可直接复制复现。

## 1. 副本/场景卡在 27%（根因：客户端远程资源全 404）

现象：进角色没进图时底部那根细进度条停在 27.x%，副本进去后地图是黑底、看不到怪；
服务端日志里 `SPAWN f1001 3 monsters` 明明成功了。

根因链路（客户端脚本 `assets/script/index.js`，文件名已确认）：

- `getRemoteUrl` 拼的是 `<cdnUrl> + "remote_res/"` / `<cdnUrl> + "remote_data/"`；
- 官方真实布局是 `https://bsy2.highgame.com.cn/azeroth_res/remote_res/<rel>`（注意多一层 `azeroth_res`），
  实测 `remote_res/spine/other/loading.png` → 200 / 166421 B；
- `cdn.highgame.com.cn` 只有 `azeroth_res/remote_data/config.ver` 是 200（5 B），remote_res 一律 404；
- 客户端原来指向 `192.168.1.36:9200`（从设备侧连不通）⇒ 所有 remote_res 404 ⇒ 地图瓦片
  `map/<resId>/rX_cY.jpg` 拿不到 ⇒ 场景不渲染，进度条也不动。

修法：`server/src/resproxy.ts` 的 `attachResourceProxy(wss)` 复用 ws 的 http server，
把 `/remote_data/*`、`/remote_res/*` 做「本地缓存 → 上游候选链」：

| 路径 | 上游候选（按序） |
| --- | --- |
| `/remote_res/*` | `https://bsy2.highgame.com.cn/azeroth_res` → `https://cdn.highgame.com.cn/azeroth_res` |
| `/remote_data/*` | `https://cdn.highgame.com.cn/azeroth_res` → `https://bsy2.highgame.com.cn/azeroth_res` |

- 缓存根 `RES_PROXY_ROOT`（默认 `/workspace/.tmp/cdnroot`），边回源边落盘（`.part` → rename），支持 206 Range；
- 日志：`[RES] 200 local|upstream <path> <bytes>B`、`[RES] 404 upstream <path>`；
- 其它路径仍回 426（这个端口不是通用 HTTP 服务）。

真机结果：同一批资源全部 200，登录/选角/进图正常；副本 `f1001 狱火裂隙`（10 级）

```
ENTER MAP f1001 狱火裂隙 res=2001 at 104,17
SPAWN f1001 3 monsters
C2S_111 targetId=Mb1001003-s0 / Mb1001004-s1
FUBEN CLEAR f1001 exp=60 money=300 items=E02010001x1,E02010002x1,E02010003x1 time=5s
```

27% 黑屏不再出现，怪看得见、打得死、正常结算。

## 2. 死亡循环（面板还在倒计时，人已经站起来又被咬死）

三个独立缺陷叠加：

1. 服务端 12 秒就 `auto-timeout` 复活，而客户端「安全复活」面板是 60 秒倒计时 ⇒ 观感是"无限死"。
   改为 60 秒，且**副本内按安全复活处理**（回 `returnMapId`，默认 `m1001`），野外仍原地复活。
2. `C2S_22` 的 `type!==0`（安全复活/回城）在副本里原来是原地站起来继续挨打。
   改为：副本/活动副本内 `type!==0` ⇒ 复活 + 退出到 `returnMapId`（日志 `RELIVE EXIT <map> -> <back>`）。
   真机实测：`19:47:07 PLAYER RELIVE (auto-timeout exit) at 69,95` → `ENTER MAP m1001 森林小教堂 res=1001 at 50,29`。
3. 复活后仇恨没清，刚站起来就被上一轮追着打的怪接着咬。`revivePlayer` 现在会 `m.hateUntil = 0` 清全图仇恨。

## 3. 任务进度：从"接了就算完成"改成按官方条件真算

`TaskData.txt` 全表 1005 行的条件分布（`node tools/check-task-conditions.mjs` 会打印并断言）：

| 条件 | 行数 | 处理 |
| --- | --- | --- |
| `F_KillMonsterByTid` / `F_KillMonRandomByTid` | 602 | 按 tid 精确计数（原有） |
| 空条件 | 224 | 接了即完成（无对话链路） |
| `F_SubmitItem` 69 / `F_PlayerLevel` 1 / `F_CopyMapSucc` 7 / `F_HydCount` 7 = **84** | 84 | **新增 state 类**：按背包数量 / 等级 / 副本通关次数 / 战备活跃度实时算，够了自动置可提交 |
| `F_KillMonsterSType` 4 / `MType` 2 / `ByQuality` 2 = **8** | 8 | **新增 kill-filter**：按 `MonsterData` 的 `subType/mainType/quality` 列比对 |
| 其余（装备/商店/抽卡/天赋/签到…） | 77 | 显式标 `auto`，兜底置可提交，但日志留 `TASK READY(auto) <id> cond=…` 审计行 |

关键实现：

- `server/src/tasks.ts`：`TaskGoal` 扩成 `kill | kill-filter | state | talk | auto`，新增
  `TaskEnv { bagCountOf, level, fubenClearCount, hydCount }` 与 `stateProgressOf(goal, env)`；
- `server/src/monsters.ts`：`MonsterDef` 补 `subType`/`quality`（官方列名，loader 里直接读），
  新增 `pickMonstersBy(field, value, lv, n, maxAtk)` —— 把"属性条件"翻译成"野外能刷的怪"；
- `server/src/index.ts`：接任务按类型给初值（`TASK READY(state)`）、击杀时 `kill-filter` 分支、
  副本通关记 `p.fubenClears[mapId]`、`aiStep` 每 2 秒 `refreshStateTasks`（变化才推 S2C_423）、
  AOI 池把 kill-filter 目标怪塞进野外（`AOI QUEST POOL`）；
- 计数夹到 `need`（原来会涨到 99/10、15/1，任务栏显示很难看）。

### 选怪的两条硬约束（血泪）

第一版按"最接近玩家等级"选，110 级角色接了个 `quality=0` 的测试任务，野外立刻刷出同等级怪，
**2 秒被咬死一轮**（死亡循环的真凶之一）。现在要求：

1. `lv <= 玩家等级`；
2. `maxAttack <= maxHp / 40`（挨 40 下才死）——官方 100 级怪 `minAttack` 已到 2596，而 110 级裸装只有 2280 血。

选怪按四档逐档放宽：① `Mb*` + 两条都满足 ② `Mb*` + 等级满足 ③ 任意前缀 + 两都满足 ④ 任意前缀 + 等级满足；
伤害测试木桩 `Mb6001*`（hp 9999999）永远排除。

真机证据（`/workspace/.tmp/rdserve/hot.log`）：

```
19:49:59 TASK PROGRESS TH014 11/1 COMPLETE [quality=0]
19:50:33 TASK PROGRESS TM120544 6/500 [subType=102]
19:50:34 TASK PROGRESS TM120544 7/500 [subType=102]
```

客户端任务栏同步显示「试炼一：野性大地 干掉500只野兽 6/500」，角色 HP 1960/2280 稳在野外，没有再触发死亡面板。

## 4. 试玩监控（`tools/realdevice/rd-watch.mjs`）

早前的 ad-hoc 监控把 `DROP Mb1003012 money=12`、流量 JSON 里 hex 帧的子串都当 reject，`issues.jsonl` 刷了 **9334 行假红**。
仓库内正式版规则：

- 服务端日志：先匹配"正常流水"白名单（C2S/S2C 流水、DROP、TASK PROGRESS/STATE、`[RES] 200`、AOI/SPAWN…），
  再匹配真错误（`Cannot read propert…`、TypeError、`decode: index out of range`、`[PAT]dispatch N code M`、unhandled…）；
- 流量 JSONL：**只信 `code` 字段**，hex 帧不参与判定；
- logcat：只留 Cocos/JS 异常与 CRASH/ANR/FATAL；
- 同类问题按归一化指纹 60 秒内只记一次（累计次数），`heartbeat` 每 15 秒写分类计数。

用法：

```bash
bash tools/deliver.sh watch        # 或 node tools/realdevice/rd-watch.mjs
RD_LOGCAT=0 RD_LOG=/path/hot.log node tools/realdevice/rd-watch.mjs   # 只盯服务端
```

自测（人造输入）：真 TypeError → `ERROR js-typeerror`；`DROP … money=` / `TASK PROGRESS` → 不算错；
流量 `code:-1` → `ERROR traffic-code--1`；`code:null` 的 hex 帧 → 不算错。

## 5. 本轮验收

- `node tools/check-task-conditions.mjs` → `TASK_CONDITIONS kinds={"kill":602,"kill-filter":8,"state":84,"talk":224,"auto":77} pass=2787 fail=0` `VERDICT=TASK_CONDITIONS_OK`
- 新增假客户端开关：`tools/probe-task.mjs` 支持 `PORT`/`WORLD`/`NO_SUBMIT=1`（只接不交，测 state 初值）
- 全量验收与三门禁数字见本轮提交信息
