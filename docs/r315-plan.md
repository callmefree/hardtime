# r315 方案（草案 · 待确认）：`S2C_404` 托管三态状态机 + 结算持久化

> 本轮**只读取证 + 方案设计**，未改任何产品代码。取证对象：官服四样本帧级实录
> （`captures/official/20261123-1902`、`20261123-1920-relogin`、`20261124-s1`、`20261124-1948-session`）
> 与 `client-hot/` 反编译产物。
> 前序：`docs/r314-plan.md` §9 待办 1（原 r314 Stage 2，因「要改存档结构」拆出）。

---

## 一、范围与红线

**做**：`S2C_404` 的 `status` 0/1/2 三态真正落地 + 托管运行态与结算持久化（进 `PlayerRecord`）。

**不动**（r314 已记证的无证边界，本轮严禁顺手改）：
`504.leftRefreshCount` 值差、`1336` 延迟批推时序、`406/407` 经验/掉落公式与 rate 斜率、
`1337/1338` 开启态无官服实录的 `it2` 推导、`1932`/`1867` 等无关号。

**纪律**：改 `PlayerRecord` 前必须先落迁移与「老档 + 老探针不红」的对照；官服无实录的语义一律标 `inferred`。

---

## 二、只读取证结论（本轮产出）

### 2.1 官服 `S2C_404` 三态实测载荷（帧级）

**A. `status=1` 起始态**（1902 `ms=1795431843946`，body 97B）

```
items=[]  logs=[]  status=1
startTime="1795431844407"                      // 毫秒字符串
logtj={money:0,moneyRate:0,exp:0,expRate:0,monsterNum:0,bossNum:0,expString:"0",expRateString:"0"}
mapId="m1003"   leftTime="7199967"             // 上限 2h=7,200,000ms 的剩余量
guajiSet={monsterId:["Xy1005102"],jumpBossId:[],mapId:"m1003",gjPoint:{it1:149,it2:10}}
beforeMap={mapId:"m1003",x:149,y:10}
```

**B. `status=1` 运行中**（1902 `ms=1795434222699`，body 4850B，start+39.6min）

```
items=18 行（tempId+count 聚合）   logs=100 条（已到上限）   leftTime="4829204"
logtj={money:1570,moneyRate:39,exp:10857,expRate:274,monsterNum:1551,bossNum:0,...}
```

**C. `status=2` 结算态**（1902 `ms=1795439044226`，body 4804B；s1 三帧同形）

```
items=19 行   logs=100 条   status=2
startTime 保留（本次 run 的开始毫秒）
logtj={money:5440,moneyRate:45,exp:37723,expRate:314,monsterNum:5389,bossNum:0,...}
leftTime **省略**   mapId **省略**   guajiSet.mapId **省略**   beforeMap 保留
```
s1 在 `1795520995756 / 1795523791975 / 1795524162846` 三次 `C2S_404` 都回**同一份 status=2**
（跨 53 分钟、items 恒 19）⇒ **`status=2` 不会自行消解，只能被玩家动作或新 run 改变**。

### 2.2 驱动时序（谁在什么时候发）

| 观测 | 数值 | 结论 |
| --- | --- | --- |
| 1902 最后一次 enterRole `S2C_3` | `1795434214322` → `S2C_404` `1795434222699` | **+8.38s 主动推**（此前无 `C2S_404`） |
| s1 三次登录 | `C2S_404` 在 enterRole **+0.30 / +0.33 / +0.60s**；`S2C_404` 在 **+10.17 / +7.78 / +8.06s** | 应答被**迟到 7.5~9.6s** 才下发 |
| 合计 | 一次登录**恰一帧** 404，落点 `enterRole+7.8~10.2s` | 主动推 or 迟到应答，二选一 |
| 2h 上限 | `startTime=1795431844407`，`S2C_402{it:1}` 于 `1795439044020`（start+7,199,613ms） | **服务端主动推 `S2C_402{it:1}` 停止托管**（`robotBossFreeTime=2` → `60*2*60*1000`） |
| 停止后的 404 | 客户端收 402 后 **+1ms** 发 `C2S_404`，`S2C_404 status=2` 于 **+206ms** | 停止 → 客户端立刻拉结算快照 |
| 406 日志 | 1902 全段 **5935 帧全是 `type=15`**，**没有 `type=17`** | 官方「托管时间已达上限」文案（`TuoGuanNoticeData.id=17`）**实际未下发**，别补 |

### 2.3 客户端消费契约（`client-hot/` 逐字核对）

| 位置 | 行为 |
| --- | --- |
| `AIManager._init` 尾 | `sendMsg(C2S_404)` —— **冷启动必发一次**（对应 s1 的 +0.3~0.6s） |
| `AIManager` `S2C_402` | 先 `sendMsg(C2S_404)`，再按 `it` 置 `tuoGuanStatus`：`1` → 0 + `resetData()`；否则 → 1 + 起点/`startGuaJi()` |
| `AIManager` `SOCKET_RECONNECT_SUCCEED` | **仅当 `status==1`** 才发 `C2S_404`（进程重启后本地 status=0 ⇒ 重连不请求） |
| `AIManager.updateGuajiInfo` | `guaJiInfo=t; guajiLogs=t.logs; logtj=t.logtj; beforeMap=t.beforeMap; tuoGuanStatus=t.status; tuoGuanSet=t.guajiSet; tuoGuanBossIds=t.guajiSet.monsterId` —— **完全不读 `t.items`** |
| `TuoGuanInfoDlg.renderTongJiData` | 只读 `money / moneyRate / expString / expRateString / monsterNum / bossNum`（`expString`/`expRateString` 必须是可 `Number()` 的字符串） |
| `TuoGuanInfoDlg.renderDongTaiItem` | `getData(TuoGuanNoticeData, String(log.type)).des` 后按 `@` 分段 —— **`type` 不在 1..25 直接 TypeError** |
| `MainGuaJiBtnView` | `(bag7 数量>0 && status==2) \|\| status==1` → 开 `TuoGuanInfo`（结算/信息面板）；否则开 `TuoGuanGuaJi`（开托管面板） |
| `TuoGuanInfoDlg` 关闭 | 收到 `S2C_402{it:1}`：若 bag7 有物品 → 自动开 `TuoGuanBagDlg`，然后关自己 |
| `TuoGuanBagDlg.getAllItems` | `C2S_409{it: 是否分解}` → 回 `ItemsResp{items}` → `showRewardPanel(items)`；取空后 `ITEM_CHANGE` 自动关面板 |
| `MessageProto` | **只有 `S2C_405`，没有 `C2S_405`**；hot `msgmap.json` 里 405 也没有 req |

### 2.4 对我方三问的直接回答

1. **有没有「确认/领取托管结算」把 status 2 清回 0 的协议？**
   **没有专门的确认帧**。唯一领取入口是 `C2S_409`（取出/分解托管背包 bag7）。因此 `2 → 0` 只能由
   「**bag7 被取空**」或「**重新开托管 `C2S_402{it:0}`**」驱动。官服样本里没有任何 `C2S_409`，
   而 `status=2` 保持了 53 分钟 ⇒ 与「取空才清」自洽，但**无 409 官服帧**，判 `inferred`。
2. **`items` / `logs` / `logtj` 在面板怎么展示、上限多少？**
   - `items`：**客户端不读**。仅服务端结算台账口径（官服起始 0 行 → 中段 18 行 → 结算 19 行，按 `tempId` 聚合）。
   - `logs`：整体替换 `AIManager.guajiLogs` 后渲染动态列表；官服快照上限 **100 条**；`type` 必须在 `TuoGuanNoticeData`（1..25）。
   - `logtj`：统计块，**6 个字段必填**（`money/moneyRate/expString/expRateString/monsterNum/bossNum`），客户端只读这 6 个。
3. **存档膨胀怎么防？** —— 见 §六上限表（`logs` 环形 100、`items` 聚合 ≤60 行、`stats` 只存 4 个累计数，不存逐杀历史）。

### 2.5 我方现状差距（`server/src/index.ts`）

| 项 | 现状 | 差距 |
| --- | --- | --- |
| 状态载体 | `ctx.tuoGuanOn / tuoGuanAt / tuoGuanStats`（**连接内存**） | 断线/重登即丢 ⇒ `404` 永远 `status=0`；`status=2` 不可达 |
| `404` 载荷 | `items=[] logs=[] logtj={} leftTime='0' mapId=<当前图>` | 缺 `leftTime` 剩余毫秒、缺 logs/items/logtj、`status=2` 时 `mapId` 该省不省 |
| 推送 | 无 | 缺 `enterRole+7.8~10.2s` 那一帧 |
| 2h 上限 | 无 | 缺「到点主动 `S2C_402{it:1}`」 |
| `409` | 只列 bag7（`teBagItems`），不转移 | 缺「取出/分解 + 取空」结算动作 |
| 托管掉落 | 仍走 `S2C_18` 地面掉落 | 未入结算台账（官服 `404.items` 有 18~19 行） |
| 持久化 | `p.tuoguan` 只有 `claimed/addMs/kills`；`p.tuoGuanSet` 已落库 | 缺 run 三态 |

### 2.6 两项补充取证（2026-12-01，随 Q1/Q2 拍板复核）

**① 托管掉落到底进哪个背包？——帧级无法判定，但可判定「没进任何背包帧」**

- `proto/hot/gamepb.proto` 的 `ItemInfo`（28+ 字段）与 `ItemsChangeResp`（`addList/delList/uptList/operate`）
  **都没有 `bag` 字段**，背包只能由请求上下文（`C2S_8{it:bagId}` → `S2C_8`）隐含 ⇒ 无法从 S2C 帧反推 bag0/bag7。
- 可判事实：1902 全段 2h 托管期内 `S2C_10`(ItemsChangeResp) **带 `addList` 只有 5 帧**，
  tempId 集合 `{I0030012×2, 10002, 10011, 10010, I0100002, I0020004, I0100001, I0110101}`，
  与 `404.items` 那 19 行（`F0*` 装备/`I0*` 材料）**基本不重合**。
- ⇒ 官服托管期间**没有把掉落作为背包新增下发**，`404.items` 是纯服务端台账；配合「客户端从不读 `items`」，
  **本轮只做 loot 台账、不动 bag7 路由与 `S2C_10`**，与官服帧级行为一致。后续若要闭环 bag7，
  需真机对着托管背包面板逐格核对，留证。

**② `logtj` 的 `moneyRate/expRate` 单位：官方是「每**分钟**」，不是每小时（r314 边界②的真相）**

用 1902 全 6000+ 帧 407 序列拟合（`elapsed` 以本 run `startMs` 起算）：

| 采样点 | 官方值 | `值 / 已挂分钟` | `值 / 已挂小时` |
| --- | --- | --- | --- |
| el=145.6s | money=3 rate=1 | 1.24 ✓ | 74 ✗ |
| el=266.3s | exp=560 rate=125 | 126.2 ✓ | 7571 ✗ |
| el=2852.9s | exp=13419 rate=282 | 282.2 ✓ | 16933 ✗ |
| el=6220.2s | exp=32158 rate=310 | 310.2 ✓ | 18612 ✗ |
| 结算帧 | exp=37723 rate=314 | 120.1min → 314.0 ✓ | 18861 ✗ |

即 `rate = 累计值 / 已挂分钟数`（首刀 el≈0.12s 时 `7/0.002=3500` 同样成立，只是分母极小）。
我方 `guaJiStatsBody` 现在乘的是 **3600（每小时）⇒ 与官服差 60×**。r314 记的「疑似跨会话历史累计」
（`≈158905s≈44h`）是错误拟合，已由本轮证伪。
本项不影响任何门禁（`compare-official` / `check-official-parity` 均不比较 rate 数值），
但 404 结算面板要用同一份实现，故 **S1 统一为 per-minute**，并在提交信息里点明这处 60× 修正。

---

## 三、三态状态机规格

`state` 只从存档读，`ctx` 上的 `tuoGuanOn` 降级为「本连接是否在托管会话里」的加速缓存（可选，不作为真相）。

| 起点 | 事件 | 终点 | 副作用 |
| --- | --- | --- | --- |
| 0 | `C2S_402{it:0}` | 1 | 建 run：`startMs=now`、`mapId=p.mapId`、`beforeMap={mapId,x,y}`、`stats=0`、`logs=[]`、`loot={}`、`capMs=上限`；回 `S2C_402{it:0}` |
| 1 | `C2S_402{it:1}` | 2 | 结算：`endMs=now`（超过上限则 `endMs=startMs+capMs`）、冻结 `stats`、`logs` 快照（≤100）、**`mapId` 置空**、回 `S2C_402{it:1}` |
| 1 | 上限到点（服务端定时器） | 2 | 同上 + **先落盘 `state=2` 再主动推** `S2C_402{it:1}`（官服已实证；顺序不能反，客户端收到即发 `C2S_404`） |
| 1 | 离线到期（`state=1` 时下线，重登已过 `startMs+capMs`） | 2 | `enterRole` 里自动结算并落盘，`endMs = startMs + capMs`（不是 now），**不补推 `S2C_402`**，由 `enterRole+8.5s` 那帧 404 把 `status=2` 交付客户端 |
| 2 | `C2S_404` | 2 | 回结算快照（幂等；不得重复结算/重复发奖） |
| 2 | `C2S_402{it:0}` | 1 | **开新 run 并全量清零**（官服 1902 stop→start 口径：`items=[]`、`logs=[]`、`logtj` 全 0），**不并入上轮 `loot`** |
| 2 | `C2S_409` | 2 | 只列 bag7，**不改状态**（本轮不动 bag7 路由，`409` 不再作为 `2→0` 的触发点） |
| 任意 | 断线 / 重连 / `enterRole` | 不变 | 状态从存档恢复；**不重置、不结算**（离线到期除外，见上） |

约束：
- `status` 字段永远由存档 `state` 直接映射（0/1/2），**不许**再出现「随时编一个 2」。
- `state=1` 但 `startMs` 缺失或未来 → 归一化为 0（防脏档把面板锁在「托管中」）。
- `2→0` 本轮**没有**入口：只能被「`402{it:0}` 开新 run」覆盖成 1。这是保守拍板（官服无 `C2S_409` 实录、
  且本轮 bag7 不落账），代价是结算面板在玩家不开新托管时会一直保持 `status=2` —— 与官服 s1
  「跨 53 分钟仍是 2」的实测一致，不引入偏差。

---

## 四、存档结构与向后兼容

### 4.1 精确结构（`server/src/store.ts`，全部 optional）

```ts
tuoguan?: {
  claimed?: Record<string, number>;   // 既有：加时间任务领取台账
  addMs?: number;                     // 既有：累计加时长
  kills?: Record<string, number>;     // 既有：按怪物 tid 的击杀计数
  /** r315：托管运行态（三态状态机唯一真相；缺省 = state 0 = 未托管） */
  run?: {
    state: 0 | 1 | 2;
    startMs: number;                  // = 404.startTime（毫秒字符串的来源）
    endMs?: number;                   // state=2 时写，state=1 时 0 或缺省
    mapId?: string;                   // 开托管所在图（status=1 时 = 404.mapId/guajiSet.mapId）
    beforeMap?: { mapId: string; x: number; y: number };   // = 404.beforeMap
    capMs?: number;                   // 本次上限（robotBossFreeTime+特权+加时）*3600000
    stats?: { money: number; exp: number; monsterNum: number; bossNum: number };  // 累计（= 407 末值）
    loot?: Record<string, number>;    // tempId -> count（= 404.items 聚合源），上限 60 键
    logs?: Array<{ type: number; log: string }>;  // 环形缓冲，上限 100 条
  };
};
```

`loot` 用 `Record<tempId,count>` 而不是数组：天然按 `tempId` 聚合（官服 items 就是聚合行）、
序列化体积小、渲染 `404.items` 时按「先出现先排」的稳定顺序输出。

> **拍板口径（2026-12-01）**：`loot` 本轮是**展示台账**，不是「待领物品池」——
> 不写 bag7、不发 `S2C_10`、`C2S_409` 不改状态。因此 `402{it:0}` 开新 run 时**直接清零重开**
> （`items=[]`、`logs=[]`、`logtj` 全 0），不做上轮 `loot` 合并。

### 4.2 迁移与兼容（不改 `WorldFile.version`，不写迁移脚本）

1. **老档无 `tuoguan.run`** ⇒ 读侧一律 `state=0`；`404` 回 `status=0`、`items=[] logs=[]`，
   与 r314 行为**逐字节等价**（老探针 `check-b2batch` / `check-tuoguanex` 的 404 断言不受影响）。
2. **不启动即重写**：只有 `402/403/409` 与托管杀怪才 `world.save()`；避免「起服即全量改写 248KB world.json」
   （也是 `check-delivery`/回放基线不受扰的前提）。
3. **脏档归一化**（读时纯函数，无副作用）：`state` 非 0/1/2 → 0；`startMs` 非有限数 → 视为 0；
   `logs` 过滤 `type∉[1,25]` 或 `log` 非字符串，截断到 100；`loot` 丢 `tempId=''`/`count<=0`，截断到 60 键。
4. **旧字段语义不变**：`kills` 仍由 `tgKillNote` 写（加时间任务用），与 `run.loot` 互不影响。

---

## 五、推送时机与去重

| 场景 | 口径 |
| --- | --- |
| `enterRole` 后 | 若 `state(p) !== 0` 且 `isHot()`：排定 **一次** `S2C_404`，`delay = GUAJI_INFO_DELAY_MS ?? 8500`（落点 `enterRole+8.5s`，官服实测 7.8~10.2s 的中位） |
| 客户端主动 `C2S_404` | **立即回**，并置 `ctx.guaJiInfoServed = true`；此后本连接的定时推送**取消**（避免请求回包 + 主动推双帧） |
| 定时到点时 | 若 `ctx.guaJiInfoServed` 已 true / 连接已关 / 角色已换 → 直接丢弃；否则推送并置 `guaJiInfoServed = true` |
| 重连（`C2S_35→38` 的 `viaReconnect`） | **照推**（1902 #13 就是重连后 +8.4s 推的）；但因为它走 `enterRole`，`clearLoginTimers` 会先清旧定时器，保证一次登录最多一帧 |
| 重入 `enterRole`（同连接二次登录） | `clearLoginTimers(ctx)` 清掉旧定时器 + 复位 `guaJiInfoServed=false` |
| `ws close` | `clearLoginTimers` 已覆盖（新增 `pendingGuaJi` 一并清）；断线即 `world.save()` 把 run 落盘 |
| 上限到点定时器 | 单独一个 `pendingStop`，同样进 `clearLoginTimers`；到点先写 `state=2` 落盘，再推 `S2C_402{it:1}`（顺序不能反，客户端收到就立刻拉 404） |
| 离线到期 | `enterRole` 首段：`state=1 && now >= startMs+capMs` → 静默结算落盘（`endMs=startMs+capMs`），**不补推 402**；`404` 推送照常（客户端拿到 `status=2`），`leftTime` 因此永不为负 |
| 上限来源 | 默认 `robotBossFreeTime(2h) * 3600000`；`GUAJI_CAP_MS` 环境变量可覆盖（单测/E2E 秒级验证），生产不设 |
| 应答延迟（默认关） | `GUAJI_REPLY_DELAY_MS`，未设 = 立即回；设了才把 `C2S_404` 的应答延后 N ms（仅用于复现官服 7.5~9.6s 时序） |

**已知偏差（要记进交接文档）**：官服对 `C2S_404` 的应答会迟到 7.5~9.6s，我方**立即回**。
理由：真机上 8 秒白屏不可接受，且客户端对早到/晚到都无状态依赖（`updateGuajiInfo` 只覆盖字段）。
如需严格对齐，加 `GUAJI_REPLY_DELAY_MS` 即可，但默认关。

---

## 六、防膨胀上限

| 字段 | 上限 | 依据 |
| --- | --- | --- |
| `run.logs` | **100 条**（FIFO 环形） | 官服快照恒 ≤100（1902/s1 中段与结算都是 100） |
| `run.loot` | **60 键** | 官服 `items` 18~19 行，留 3× 余量；超限只累加已有键，新键丢弃并计数告警 |
| `run.stats` | 4 个 number | 与 407 载荷同构 |
| `run.logs[i].log` | 单条 ≤120 字符 | `406` 文案模板 + `@` 分段的实际长度上限（实测 50B 内） |
| `409` 转移 | 一次全量，不产生新字段 | bag7 本身受 `getPteBagMaxCount` 限制 |
| 存档增量 | ≤ 100×~60B + 60×~20B ≈ **8KB/角色** | 相对 248KB world.json 可忽略 |

---

## 七、实施拆分（确认后按此提交粒度落地）

| 步 | 内容 | 提交 |
| --- | --- | --- |
| S1 | `server/src/tuoguanstate.ts` 纯逻辑层：三态机 + 归一化 + `404` 载荷组装（`items/logs/logtj/leftTime/mapId`）+ 结算（含离线到期）+ `logtj` per-minute 口径；**不动 `index.ts`** | `r315 s1: tuoguan state machine (pure)` |
| S2 | `index.ts` 接线：`402/404/409` 改走新层、掉落入 `loot`、`enterRole` 排定推送、上限定时器、`clearLoginTimers` 扩容 | `r315 s2: wire 404 state machine + push` |
| S3 | `store.ts` 字段 + 老档兼容对照（老 world.json 跑全量探针零差异） | 并入 S1/S2 之一（字段与读侧同提交更安全） |
| S4 | 测试：`tools/check-tuoguanstate.mjs`（unit）+ `check-tuoguan404.mjs`（e2e `0→1→2`、`402{it:0}` 覆盖回 1、离线到期、2h 上限 `GUAJI_CAP_MS` 秒级）+ 更新 `check-tuoguanex` / `check-b2batch` 基线 | `r315 s4: gates` |
| S5 | 官服对拍：`replay-official --hosting` 扩成「预置 run 三态」夹具，跑 1902/s1 两段零差异 | `r315 s5: parity` |

---

## 八、验证矩阵（含实测结果）

| 门 | 命令 | 期望 |
| --- | --- | --- |
| unit | `node tools/check-tuoguanstate.mjs --unit` | 三态转移 / 归一化 / 上限截断 全绿 |
| e2e | `bash tools/run-tuoguan404-e2e.sh`（自起隔离服，cap=12s） | **31/31 PASS**：`0→1→2` 全链、主动推落点 `enterRole+800ms±`、先问则不推、上限 `+12s` 推 `S2C_402{it:1}`、离线到期仍 `status=2`、`402{it:0}` 覆盖回 1 且 `items/logs/logtj` 清零 |
| 老探针 | `check-tuoguanex` / `check-b2batch` | 404 字段集与 r314 逐字节一致（state=0 路径） |
| 协议 | `check-proto-compat-full` / `check-coverage-hot` | 仍 `blocked_signals=0` / `GREEN` |
| 对拍 | `replay-official`（1902 48163..52000 含 `402` 开托管段） | `406/407` 帧数与 status 序列零差异 |
| 真机 | MuMu：开托管 → 杀后台 → 杀进程重启 → 回面板 | `status` 从 1 恢复；2h 到点自动结算；取空后回 0 |

---

## 九、风险与回滚

| 风险 | 缓解 |
| --- | --- |
| 改 `404` 载荷打断既有 6 个探针 | S1 先做纯函数 + 旧路径默认等价；老档 state=0 时载荷逐字节不变 |
| 推送与请求回包双帧 | `guaJiInfoServed` 单标志 + `clearLoginTimers` 双保险 |
| 上限定时器泄漏到已关连接 | 定时器回调首行判 `liveCtxs.has(ctx)` |
| 结算重复发奖 | 结算只在 `1→2` 转移里做一次，`2` 态 `C2S_404` 纯快照 |
| 存档膨胀 | §六上限 + `world.json` 增量 <8KB |
| 回滚 | 三个提交各自独立 `git revert`；`tuoguan.run` 为纯增量字段，回滚后残留字段被旧代码忽略 |

---

## 十、拍板结果（2026-12-01 已确认，按此实施）

| # | 议题 | 决议 |
| --- | --- | --- |
| Q1 | `status 2 → 0` 触发点 | **保守**：本轮**不设** `2→0` 入口。`C2S_409` 只列 bag7、不改状态；`2` 只能被 `C2S_402{it:0}` 开新 run **覆盖**成 1（新 run 全量清零，不并入上轮 loot）。与官服 s1「跨 53 分钟仍为 2」一致 |
| Q2 | 托管掉落路由 | **只做 loot 台账**，不动 bag7 路由、不发 `S2C_10`、不动 `409` 语义（§2.6① 已证官服托管期也不发背包新增帧） |
| Q3 | 2h 上限自动停 | **本轮做**：`pendingStop` 定时器 → 先落盘 `state=2` → 再主动推 `S2C_402{it:1}`；上限默认 `robotBossFreeTime*3600000`，`GUAJI_CAP_MS` 可覆盖 |
| Q4 | `C2S_404` 应答延迟 | **默认立即回**；延迟做成 `GUAJI_REPLY_DELAY_MS`（不设即关），仅用于复现官服时序 |
| 边界① | 离线到期 | `state=1` 下线、重登已过 `startMs+capMs` ⇒ `enterRole` 自动结算落盘，`endMs = startMs + capMs`，不补推 402；`leftTime` 永不为负 |
| 边界② | 新 run 清零 | `2 → 402{it:0} → 1` 按官服 1902 stop→start 口径：`items=[]`、`logs=[]`、`logtj` 全 0 |

**执行顺序**：S1（纯逻辑层，本步开工）→ S2（接线）→ S4（门禁）→ S5（官服对拍），每步先跑对应单测/探针再进下一步。

---

## 十一、实施结果（2026-12-01，S1→S2→S4→S5 已完成）

| 步骤 | 提交 | 内容 | 验证 |
| --- | --- | --- | --- |
| S1 | `b45c02e` | `server/src/tuoguanstate.ts` 纯逻辑层 + `store.ts` 字段 + `tools/check-tuoguanstate.mjs` | unit **41/41**；老档探针 `check-tuoguanex` 78/78、`check-b2batch` --unit 13/13、`check-tuoguanzhushou` 57/57 |
| S2 | `61268f3` | `index.ts` 接线（402/404/406/407 + enterRole + 定时器 + seed 夹具） | 隔离服实测：`0→1→2`、push404 落点 +1190ms、cap +4003ms 推 `it=1`、离线到期 `endMs=startMs+4000`、`404` 跨会话保持 `items/logs=100`；`check-b2batch` 404 四项全过（31/33 与基线同） |
| S4 | 本提交 | `tools/check-tuoguan404.mjs`（31 项 e2e）+ `tools/run-tuoguan404-e2e.sh`（自起隔离服）+ 注册进 `tools/acceptance.sh` | `TUOGUAN404_GREEN` 31/31 |
| S5 | 本提交 | 官服对拍复核 + `--hosting-age` **重标定** | 406/407 字段集与官服**逐字相同**；`407` 速率与官服窗口首帧对齐（我方 39/273 vs 官服 39/274） |

### 11.1 `--hosting-age` 为什么要重标定（rate 单位换成 per-minute 的连带）

旧夹具用 `--hosting-age 158905`（≈44h）+ `--hosting-seed 1774,12264,1752,0`，那是为了在 **per-hour** 公式下
凑出官服的 rate。S1 把公式改成 per-minute 后，同样的 age 会让速率塌成 1~4。按官服元数据反解：

- 窗口起点官服 `404.logtj = {money:1570, moneyRate:39, exp:10857, expRate:274, monsterNum:1551}`；
- `1570/39 ≈ 40.3min`、`10857/274 ≈ 39.6min` ⇒ 已挂 **≈2376s**；
- ⇒ 重标定为 `--hosting-age 2376 --hosting-seed 1570,10857,1551,0`，复跑后我方首帧 `407` 为
  `moneyRate=39 / expRate=273`（与官服 39/274 差 1，来自种子时间取整）。

**406/407 字段集**（1902 全段 vs 我方回放）：
`406 = {log,type}`、`407 = {bossNum,exp,expRate,expRateString,expString,money,moneyRate,monsterNum}` —— 两侧 `SAME`。

### 11.2 本轮已知偏差（有意保留，均已在代码注释里标注）

1. `C2S_404` **立即回**（官服迟到 7.5~9.6s）：`GUAJI_REPLY_DELAY_MS` 可复现，默认关（Q4 拍板）。
2. `loot` 只做台账、不落 bag7、不发 `S2C_10`、`C2S_409` 不改状态（Q2/Q1 拍板）；`2→0` 无入口。
3. 单杀收益公式差异（官 7exp/1money/0.37 件 vs 我 2exp/6money/1.2 件）是 r313 遗留，本轮不动。
4. `logs`/`loot` 在运行期只进内存，随既有 `world.save()` 落盘（不在每次击杀强制刷盘，避免 2h 内每 1s 写满盘）。

### 11.3 复跑命令

```bash
# 单测（纯逻辑，41 项）
node tools/check-tuoguanstate.mjs
# 端到端（自起隔离服 :9331，cap 12s，31 项；跑完即杀）
bash tools/run-tuoguan404-e2e.sh
# 老档兼容（共享 HOT 服即可，state=0 路径）
TABLE=hot PORT=9100 WORLD_FILE=<world 副本> node tools/check-b2batch.mjs
# 官服对拍（1902 托管窗口，重标定后的夹具）
REPLAY_HOSTING_SEED=1 PORT=9331 PROTO_DIR=hot TIME_SCALE=3 WORLD_FILE=<副本> node server/src/index.ts &
node tools/replay-official.mjs --in captures/official/20261123-1902/frames.jsonl --out <out>.jsonl \
  --url ws://127.0.0.1:9331 --acc test1 --role pmwoe916243a --pin m1003,149,8 --lv 16 --stats 1488,1000,418 \
  --equip "F02000005:3:8:53:80:0,F02000008:3:8:0:0:35,F02000009:3:8:0:0:35,F02000010:3:8:0:0:35,F02000011:3:8:0:0:35,F02000014:3:8:0:0:35,F03000012:3:9:0:0:41,F03000013:3:9:0:0:41" \
  --hosting 1 --hosting-age 2376 --hosting-seed 1570,10857,1551,0 --from 48163 --to 52000 --speed 3
# r317 订正：① 上面这条**必须带 `--equip`**（漏了会 equip=0、攻击退化成平砍 55，四技能 dev 一致偏 −25%）；
#   ② `--role` 用 lv1 干净号 `pmwoe916243a`（r315 原文写 `pmwfpcy8646b` = lv149 有强化号，攻击被强化加成推到 434，
#   四技能 dev 会一致偏 +494%，与 lv16 锚点不可比）。用本轮参数实测 dev 2.4 / 2.6 / 2.7 / 6.2%、actors 98.7%。
```

## 十二、收尾封版（2026-12-01：假红清理 + 落盘加固 + 真机冒烟）

### 12.1 `check-socialstate.mjs` 的 r314 滞后断言（假红，非本轮回归）

| 项 | 内容 |
| --- | --- |
| 现象 | `node tools/check-socialstate.mjs --unit` = 14/15，红两项：`406 log 用 @ 分隔且首段是时间`、`406 time 是 HH:mm:ss` |
| 根因 | r314 Stage 4 按官服实测去掉了 `406.time`（1902 全段 5934 条 `type=15` 的 fields 只有 `type,log`，时间在 `log` 首段），单测断言仍在读 `r.time` ⇒ 断言与实现脱节 |
| 改法 | **只改断言**（零产品代码改动）：①首段改判 `HH:mm:ss` 正则；②新增反向断言「字段集只有 `type,log`」，把「不发 time」这名额钉住，防有人把字段加回来 |
| 结果 | **15/15 PASS**（406 仍是 12 项，未减少覆盖） |

### 12.2 状态切换点必须「真落盘」（`world.save()` 已是 1s debounce 的连带）

P0-1 之后 `world.save()` 的语义是 `markDirty + 1s debounce 异步原子写`。运行期每杀**不**额外刷盘是对的
（2h 内每秒写盘没必要），但**状态切换点**若只 markDirty，进程被硬杀就会丢托管状态。
新增探针 [`tools/check-tuoguanpersist.mjs`](../tools/check-tuoguanpersist.mjs)：在切换点后 **120ms** 用
`SIGKILL`（不给 `SIGTERM` 钩子里 `flushSync` 的机会）打掉进程，再重启重登读 `S2C_404`。

| 探针项 | 改前 | 改后 |
| --- | --- | --- |
| P1 `0→1` 硬杀后存档 `state=1` | 侥幸通过（登录期的 markDirty 定时器恰好落在切换后） | 通过 |
| P2 `1→2` 手动停 硬杀后 `state=2` + `endMs` | **FAIL**（存档仍是 `state=1`、无 `endMs`） | 通过 |
| P3 `1→2` 上限到点 硬杀后 `state=2` + `endMs=start+cap` | **FAIL**（同上） | 通过 |
| P4 离线到期重登后结算落盘 + `TUOGUAN offline settle` 日志 | **FAIL**（读到的还是上一轮的旧 `state`） | 通过 |
| P5 战报路径不含 `world.save/flush`（每杀不强刷盘） | 通过 | 通过 |
| 合计 | **10/19** | **19/19 `TUOGUANPERSIST_GREEN`** |

改法：4 个切换点在 `save()` 后补 `flushNow()`（只此一处风险面，低频人工/定时动作，多一次原子写无成本）：

1. `C2S_402{it:1}` 手动停 → `gjSettle` 后；
2. `C2S_402{it:0}` 开托管 → `gjStart` 后；
3. `armGuaJiStop` 到点自动停（**先落盘再推 `S2C_402{it:1}`**，客户端一收 402 就发 404，反序会拿到旧快照）；
4. `enterRole` 里的 `gjSettleExpired`（离线到期）。

已注册进 [`tools/acceptance.sh`](../tools/acceptance.sh) 作为常驻项 `tuoguanpersist`。

### 12.3 MuMu 真机冒烟（`GUAJI_CAP_MS=60000`）

环境：MuMu `192.168.1.223:5555`（SDY-AN00 / Android，包 `com.yxmxt.hardtime.tt` v115）；隔离调试服
容器 `:9100`（`PROTO_DIR=hot`、世界副本 `/workspace/.tmp/r315-device/world.json`、`GUAJI_CAP_MS=60000`）；
宿主中继 `0.0.0.0:9100 → 172.27.0.2:9100`（`curl` 得 426 已验）。

**连服方式（本轮新增的可复现做法，零设备侧改动）**：客户端原生 `loginTest` 场景的「参数」框按
`onEnterGame` 的契约填 `192.168.1.36:9100&tok&xgame&1`（`I.ip=t[0]`，`isCorrectIp` 命中 IPv4 ⇒ 走明文
`ws://`），账号框 `test1`。**没有**改 prefab、没有重打 APK、没有写设备上的任何文件 —— 真机连本地服的
最小代价路径。

| 步骤 | 帧级证据（服务端日志） | 客户端画面 |
| --- | --- | --- |
| ① 开托管 → `status=1` | `23:17:09.130 TUOGUAN 402 start -> state=1 capMs=60000 map=m1001 at 50,29` → `C2S_404` → `404 status=1 logs=0 loot=0 left=59935` | `托管信息` 面板：地图 `森林小教堂`、两条日志（`07:17:11` 紫尾猪 经验+1/绑金+9/森林蜘蛛×1、`07:17:12` 疲倦鼠人 经验+1/绑金+7/金尼亚斯兵×2）、`统计信息 金币16 / 经验2 / 普通怪2`、**`金币效率 260/分` / `经验效率 32/分`**（per-minute 口径在客户端侧显示自洽；旧 per-hour 公式会显示 ×60） |
| ② 杀客户端 → 重启 → 重登 | `23:31:11` force-stop；`23:31:37.627 [#4] C2S_3` → 服务端**主动推** `404 status=1 logs=1 loot=1 left=8191`（不是 60000，说明**续算**）；另一轮 `23:34:58.015 C2S_3` → `404 status=1 logs=2 loot=2 left=54169` | 重登后 `托管信息` 面板：`07:38:51`/`07:38:52` 两条日志仍在、`统计 金币17/经验3/普通怪3`、右上角计时 `15:28:18 → 15:27:51` 继续走 |
| ③ 上限到点 → `status=2` | `23:18:09.138 TUOGUAN cap reached -> state=2 endMs=1796080689131` → `-> S2C_402 IntMsg`（主动推 `it=1`）→ 客户端 `404 status=2 logs=2 loot=2 left=0`。**60s 上限三次复现**（23:18:09 / 23:31:46 / 23:35:53，均 = `startMs+capMs`） | 托管态被踢出；回主城再开面板，`托管挂机` 弹窗出现 **`上次挂机点: 森林小教堂(50,29)  立即前往`** —— 这是 `status=2` 载荷里 `beforeMap` 的冻结值 |
| ④ 再开托管（`2→1`）清零重开 | `23:43:16.734 C2S_402{it:0}` → `402 start -> state=1` → `404 status=1 logs=0 loot=0 left=299939` | `托管信息` 面板只剩新的一行 `07:43:17` 击杀，统计从 `7/1/1` 重新起算；上一轮 `17/3/3` 与三条日志**没有并入** |
| 补充：离线到期（客户端已杀、cap 已过再进服） | `23:22:04` / `23:25:14` / `23:27:29` 三次 `TUOGUAN offline settle endMs=…`，`endMs` 均 = `startMs + capMs`，且**不给客户端补推 `S2C_402`** | 进服即 `status=2`，`leftTime` 是 `0`（不是负数） |

**真机侧未取到的一条（如实记录）**：面板上的 `取消托管` 按钮（客户端 `onQuXiaoAIClick` → `C2S_402{it:1}`）
在 MuMu 上多次 `input tap`/`swipe` 都不触发，服务端收不到 `C2S_402{it:1}`。因此**手动停**的真机帧证据仍缺
一条；该路径由 `check-tuoguan404.mjs`（`1→2 手动停`）与 `check-tuoguanpersist.mjs` P2（硬杀下 `state=2`
落盘）覆盖，真机侧 `1→2` 只有「上限到点」与「离线到期」两条。**这是待查项，不是已修项**（未定位是
坐标/层级还是按钮在 `status=1` 下被禁用；下轮真机再跟）。

另两条口径说明：

- 面板右上角的计时是客户端自己按 `startTime` 算的「剩余可托管时长」，**不消费**我们 `404.leftTime` 字段
  （r315 §2.3 已核）；所以「`leftTime` 接着倒数」的真值证据是服务端帧里的 `left=8191 / 54169`。
- 为在 60s 窗口内完成「杀 → 冷启动 → 重登 → 截图」，第 ② 轮把调试服的 `GUAJI_INFO_DELAY_MS` 从默认
  8500 调到 2000（**只改调试服 env，60s cap 未改**）；默认 8500 的推送时序由 `check-tuoguan404.mjs` 守着。

### 12.4 全量验收（封版口径）

`HOT :9100`（`PROTO_DIR=hot PROTO_DROP_AUDIT=1`）+ `OLD :19100` **全新起服**、各自世界副本、
`LOG_DIR=/workspace/.tmp/r315-s6/acc`：

```
SUMMARY pass=162 fail=0 failed:
ACCEPTANCE_ALL_GREEN
```

本轮新增/相关的常驻项（均在全量里绿）：

| 项 | 耗时 | 判定 |
| --- | --- | --- |
| `tuoguanstate_unit` | 0s | 41/41（纯逻辑） |
| `tuoguan404_e2e` | 39s | `TUOGUAN404_GREEN port=9331 cap=12000ms`（31/31） |
| `tuoguanpersist` | 27s | `TUOGUANPERSIST_GREEN`（19/19，SIGKILL 落盘） |
| `official_replay` | 75s | `OFFICIAL_REPLAY_GREEN from=1 to=3000 min-actors=0.75` |

**s1 负向基线（未开托管不发 406/407）无回归**：`tools/check-a3social.mjs`（不在全量套件内，单独跑）
→ `ok 未开托管：404 只回面板，406/407 一帧都不发`、`ok 停托管后 406/407 又不下发（开关是唯一门控）`；
整体 26/27，唯一红项是 `272 回显刷新地图` —— 该假红 `docs/round-301-boundary.md:266` 已用 `git stash`
在 HEAD 复现并归档（与本轮无关）。

顺带修掉该探针里一条因 r315 变语义而恒假的断言：原 `未开托管：404 的 status 如实给 0` 在「这个号托管过
一次」的世界恒红（Q1 拍板 `2` 没有回 `0` 的入口）⇒ 改为 `status 不是 1`（「1 才是客户端认定的托管中」
才是这条断言的本意），并注明理由。
