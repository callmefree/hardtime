# r318 计划（官服补录不可用期的推进路线 · Stage 1 已交付 / Stage 2 待拍板）

> 立项前提：**手头没有官服高等级账号**，C1（单人副本首通）/C5（铁匠铺脱穿）两类官服包短期补不了。
> 底层战斗 / 野外 / 重连 / 托管已由 4 份官服包（`s1` / `1948` / `relogin` / `1902`）对齐稳住，
> 所以 r318 不再死等录包，改为「**client-hot 源码 + v115 配表 + 私服 MuMu 真机可玩性**」推进完整体验，
> 拿不准的官服数值细节一律标 `inferred`（本地推断值·非官方还原）。

---

## 一、Stage 1（轻基建清理）—— 已完成

### 1.1 四样本回放参数收敛成单一真源

新增 `tools/official-replay-profiles.json` + `tools/official-replay-profile.mjs`：

| profile | cap | 行窗口 | pin | 额外 |
| --- | --- | --- | --- | --- |
| `s1` | `20261124-s1` | `1..3000` | `m1003,85,27` | 门禁常驻段 |
| `1948` | `20261124-1948-session` | `1..3000` | `m1003,85,27` | 最干净冷启动样本 |
| `relogin` | `20261123-1920-relogin` | `17694..18575` | `m1003,148,7` | 纯重连窗（实测 11 段） |
| `1902` | `20261123-1902` | `48163..52000` | `m1003,149,8` | 托管窗 `hosting=1 age=2376 seed=1570,10857,1551,0` |

四者共用 8 件官服 lv16 装备实例（`S2C_1 players[0].items[].mainAttr` 实测值）。

**为什么必须做**：r317 的两次事故都出在「手抄参数」——
① 漏 `--equip` ⇒ `equips=0`、攻击退化成平砍 55、四技能 dev 一致偏 −25%；
② `--role` 抄成 lv149 大号 ⇒ 攻击被强化加成推到 434、dev 一致偏 +494%。
手抄一次错一次，且错了看起来像「伤害坏了」。

### 1.2 1902 托管窗自动化（本次最大收益）

此前 `tools/run-official-replay-e2e.sh` **根本不传 `--hosting*`**，1902 只能照 `docs/HANDOVER-20261201.md` §七.5 手抄命令跑，
因此这条**从未进过常驻门禁**。现在：

- 脚本按 profile 自动追加 `--hosting 1 --hosting-age 2376 --hosting-seed 1570,10857,1551,0`；
- 同时给**服务端**开 `REPLAY_HOSTING_SEED=1` —— 这是 GM `tuoguanSeed` 的开关（`server/src/index.ts:14886`，默认关，
  防止测试钩子污染线上开托管逻辑），不开则 406/407 的速率分母不会预置，回放流量与官服不同构；
- 登记为门禁项 `official_replay_1902`（隔离端口 9323，自建 world 副本）。

实测（r318 Stage 1）：

```
PROFILE=1902 window=48163..52000 hosting=1 age=2376 seed=1570,10857,1551,0
frames=6629 s2c111=2374 (actors 2344 = 98.7%) s2c13=758
REPLAY_DONE c2s-sent=260 s2c-recv=6366 wall=107.9s
四技能 dev：20002001 2.4% / 20004001 3.9% / 20015001 2.7% / 20017001 2.2%
VERDICT=OFFICIAL_PARITY_WARN fail=0
OFFICIAL_REPLAY_GREEN profile=1902 ...
```

与 r317 手抄结论（`2366` / **98.7%**）一致 ⇒ 自动化没有改变语义，只是把「靠人」变成「靠门禁」。

### 1.3 分段器接入（S1 遗留项）

`tools/segment-official.mjs`（r314 Stage 0）此前只是取证脚本，从没进过回放链路。本次：

- 新增 `--window <from>-<to>`：按**帧键**反查每一行属于哪条连接段（去重会丢掉重复落盘行的 `line`，所以不能用行号直查）；
- 新增 `tools/check-official-segment.mjs`：读 profile，按 `windowCheck` 分级判定 ——
  `single` 必须单段；`multi` 允许跨段但段数必须等于冻结值（夹具被替换/编辑就先红在这里）；
- `run-official-replay-e2e.sh` **起服前**先跑这条自检，跨段直接拒跑（跨段窗口把两条连接的帧灌进同一会话，
  parity 数字既不能证明对也不能证明错）。

实测事实（此前没人算过）：

| 样本 | 行窗口 | 段数 | 说明 |
| --- | --- | --- | --- |
| `s1` | `1..3000` | 1 | 首段 `#1` |
| `1948` | `1..3000` | 1 | 首段 `#1` |
| `relogin` | `17694..18575` | **11** | `#2..#12`：10 次重连登录；r314 起回放器按 `C2S_3` 分段钉位，跨段是有意支持 |
| `1902` | `48163..52000` | 1 | `#12`，段内仍有 2 处 >60s 空档（录制缝，不切段） |

### 1.4 其它

- `tools/run-official-replay-all.sh`：四样本一条命令跑完（各自隔离端口/存档副本），全绿才 `OFFICIAL_REPLAY_ALL_GREEN`；
- 删除上个会话空转残留的空目录 `captures/official/20261201-c1`（0 帧、`stats.json` 只有壳）；
- `tools/acceptance.sh` **174 → 176 项**（新增 `official_replay_1902` + `official_segment`）；
- `docs/status.md` 从「第 265 轮 / 153 项」刷新到「第 318 轮 / 176 项」，并补 r256–r318 之间的口径差（只改滚动摘要头与轮次条目，历史小节不动）。

---

## 一之二、Stage 2a（已交付：425 验证 + 6 条日常接线 + 公会捐献 P0-3）

### 2a.1 `C2S_425` 领奖后补推 424（真 bug）

领活跃度档位后服务端只回 `S2C_425{strs:[档位 id]}`，但面板的「已领」形态（档位图标/进度条）**只认 424 的
`dayIndex/weekIndex`** —— 领完不重开面板仍显示「可领」，真机上表现为可以反复点。现在与 422 领取日常同一套做法：
回包后推 424。探针 E 组（`check-daily-task.mjs`）12 条断言，第一条就是
**无可领档位时必须回拒绝帧、且绝不能回空 `strs` 的成功帧**（proto3 下 0 字节 ⇒ 客户端 body=null ⇒
`MeiRiRenWuDlg.getPanelReward` 在 `.strs.length` 抛 TypeError，第 222 轮红过）：

```text
E1 无可领档位时回 S2C_20 拒绝（不回空 strs 成功帧）        ok
E1 无可领档位时绝不能收 S2C_425                           ok
E3 strs 只含已达标的日档（第一档 hyd=20）                  strs=[1]
E3 424.dayIndex = 已领档位最大 id（与 425 自洽）           dayIndex=1
E4 重复领取不产生第二个 425（不重复发奖）                  ok
重登后重复领取同档仍被拒（跨连接幂等）                      ok
```

### 2a.2 6 条日常接线

`index.ts` 新增 `dailyPush(ctx, key)`，把此前散在强化/购买/竞技场三处的 4 行内联块收敛成一处，事件键 → 行：

| 行 | 事件键 | 挂点 | 备注 |
| --- | --- | --- | --- |
| TH001 签到 1 次 | `signin` | `C2S_452` 领取每日签到（与追赶助力共用事件源） | |
| TH008 公会捐献 1 次 | `donate` | `C2S_239` 捐献成功（与 P0-3 同一链路，一起验） | |
| TH009 点石成金 5 次 | `dianjin` | `C2S_472` 真扣费成功 | |
| TH011 大使馆升名望 1 次 | `embassy` | `C2S_481` `dgUpgrade` 成功 | **`inferred`**：`F_EmbassyTypeVer` 无官服轨迹，按「本人 481 = 1 次」，483 不计 |
| TH012 货栈成交 1 次 | `huozhan` | `C2S_503` 成交成功 | |
| TH013 精造 3 次 | `forge` | `C2S_61` **`type=1` 落库分支** | 只挂落库：`type=0` 是扣费重掷，挂上会被重掷刷次数 |

**顺带修掉的落盘时序问题**：这 6 处以及原有的强化/购买都写在 `world.save()` **之后**，等于进度要等下一次存档才落盘
（竞技场那条路径自己根本不全量落盘）。现在统一改成「先推进台账 → 再 save」。

### 2a.3 公会捐献 P0-3 改读表

- 数值：`Familydonateitem` = 绑金 `500/贡献 50/资金 100/每日 10`、绑钻 `50/250/500/8`（原写死 `1000/100`、`100/200`）；
- 上限：`FamilyConstData.maxMoney=6720000` 夹住 `guild.money`；
- 每日次数：`GuildState.donateDay = {dayKey, counts}` **惰性初始化** —— 老 `world.json` 没有该字段时按「今日 0 次」重建，
  **不升 store 版本号、不迁移老档**（同一套做法见 `huoYue`）；
- `258` 剩余次数同步改按表（此前写死 `MAX=5`），顺手修掉 P1-10（客户端显示 500/+50 与服务端 1000/100 不一致）。

### 2a.4 门禁与验证

| 项 | 结果 |
| --- | --- |
| `tools/check-guilddonate.mjs --unit`（新增，34 断言） | `GUILD_DONATE_UNIT OK pass=34 fail=0` |
| `bash tools/run-daily-task-e2e.sh`（含 E 组） | `DAILY_TASK OK pass=46 fail=0`（原 33 条） |
| `TABLE=hot PORT=9100 node tools/check-guild-sync.mjs` | `checks 31/31`（新增 258 剩余次数 + TH008/423 联动） |
| huozhan / dashiguan / springdaily / guildboss / guild_long / guildmine / r186 / empty_payload | 40/40、17/17、12/12、PASS、PASS、56/56、16/16、20/20 |
| `check-forge` 36/38、`probe-guild` 崩、`b1push-e2e` 23/24、`b2batch` | **在 `1ec0e0e` 基线上同样红**（pristine worktree 对照复现），与本轮无关，未修 |
| `acceptance.sh` | 176 → **177 项**（新增 `guilddonate_unit`）；**全量留到 Stage 2b 封版** |

## 一之三、Stage 2b（已交付：P0-2 进图校验与刷 Boss + P0-1 真实扣血结算 + 272/273 打通）

### 2b.0 先解开数学死锁（口径重订）

你点出的死锁是真的，根因是**两个字段被当成同一个用**：

| 字段 | fbp001 | 真实语义（证据） |
| --- | --- | --- |
| `bossHp` | **1,050,000** | **单只 Boss 血量**。`box` 阶梯第一列是「每条血/每档的累计伤害阈值」，60 档累加 **恰好 == bossHp**，且 `maxChest=60` 与之 1:1；客户端 `TargetHeadView.getCurHpIdx(掉血量, box)` 对同一列做累加比较、`guildBossHp[a[0]%3]` 轮换血条贴图、`lbHpCount="a<n>"`，掉血超过 `bossHp` 才隐藏 Boss 背景 ⇒ **一管血的终点就是 bossHp** |
| `needDamage` | **4,200,000** | **本周累计伤害领奖线**（=4×bossHp）。客户端 `GuildBossDlg` 的 `w.string = sumDamage + "/" + needDamage`、`m.progress = sumDamage / needDamage` ⇒ 它是**进度条分母/领奖门槛**，不是一场的击杀线 |
| `box[i][0]` | 7500 / 11250 / … / 22500 | **累计伤害阈值**（r257 读成「开箱扣帮派资金」属误读） |
| 伤害来源 | — | 只能是 `C2S_111` 对 Boss 的**真实扣血**；`gbHarmFor()` 是 275/276/281 的榜单估算模型（`inferred`） |

于是「打满 1.05M 判死，却要 4.2M 才能领」并不是矛盾，而是**一周 4 轮**的设计。之前的实现有三处错位：
① `gbKilled` 用 `needDamage` 判死（4 倍 ⇒ 永远打不死）；② 进度条 `sumDamage` 叠了 `gbHarmFor` 估算（没打也有十几万）；
③ `slot.dmg` **每次召唤清零**，本周累计根本没有承载字段 ⇒ 4.2M **在数学上不可达**（这才是真死锁）。

### 2b.1 改动清单

- `server/src/guildboss.ts`
  - 新增 `GbSlot.weekDmg {key,dmg}`（周键隔离，**跨召唤保留**），`gbSumDamage` 改为「本周真实累计伤害」；
  - `gbKilled` 改为 `slot.dmg >= gbBossHp(row)`；`gbAward`(273) 改为 `weekDmg >= gbNeedDamage(row)`；
  - 新增 `gbAddDamage()`（真实扣血唯一入口）、`gbRungs()/gbRungsUnlocked()`（血条档位）、`gbEnterGate()`（进图闸门）、`gbRowOfMap()`；
  - `gbBox`(272) 改为「按已打掉档数解锁」，**不再扣帮派资金**；`gbSummon` 只清本轮不清周累计；
  - `GUILD_BOSS_HP_SCALE`（默认 **1**，同时缩放 bossHp / needDamage / 血条阈值）——生产忠于官服表，自动化隔离服可设小值秒测完整链路（同 r315 `GUAJI_CAP_MS` 做法）。
- `server/src/index.ts`
  - `C2S_209` 进 `fbp001` 前过 `gbEnterGate`：未召唤 / 本轮已击杀一律回 `S2C_20`（此前没召唤也能进空图）；
  - `spawnForMap` 按 `GuildBossData.bossTid` 刷真 Boss，血量 = `bossHp`（并把本轮已打伤害续上，中途退出再进不是满血重来）；
  - `C2S_111` 命中 Boss ⇒ `gbAddDamage` ⇒ 服务端权威血量回写 `m.hp/maxHp`，并在「打过一档血条 / 击杀」时推 `274`（避免每刀一帧）。
- `server/src/zhanqian.ts`：`zqtReset(p, now)` 支持注入时间（见 2b.4）。

### 2b.2 数学自洽校验（现在四条线同尺度）

| 检查 | 结果 |
| --- | --- |
| 血条阈值累加 == `bossHp` | ✅（unit 断言 `Σbox == bossHp`） |
| `needDamage == 4 × bossHp` | ✅（unit 断言） |
| 打满 `bossHp` ⇒ 击杀；本周需 4 轮累计才够 `needDamage` | ✅（unit：打满一只后 273 仍拒 `not-enough-damage`，补足周累计后 `myAwardStatus=1`） |
| 重召唤：`dmg` 归零、`weekDmg` 保留 | ✅（unit 两条断言） |
| 272 开箱：击杀后按档解锁、不扣资金 | ✅ |
| 死锁复现性 | ✅ 旧实现 `gbKilled` 用 4.2M ⇒ unit 里直接断言「打满 bossHp 即击杀」钉住 |

### 2b.3 探针

- `tools/check-guildboss.mjs`：unit **54/54**、e2e **34/34**（新增：未召唤拒进图 / 进图 `S2C_17` 真刷出 `G_bp001001` 且 `maxHp==bossHp` / 普通技能真扣血 → `274.sumDamage>0` 且 actor `curHp` 下降 / 272 不扣资金 / 273 需要周累计达标 / 重召唤保留周累计）。
- 受影响既有探针：`daily_task_e2e 46/46`、`guilddonate_unit 34/34`、`guild_sync 31/31`、`guildlong`、`guildmine 56/56`、`r186 16/16`、`huozhan 40/40`、`dashiguan 17/17`、`springdaily 12/12`、`empty_payload 20/20`。

### 2b.4 顺带修掉的既有假红（不是本轮引入，但被本轮踩到）

`tools/check-zqt.mjs` 的 `zqtReset` 断言用固定 `NOW`（2026-11-19）造状态，却调用**不带时间**的 `zqtReset(p3)` —— 后者按真实时钟取「14 天战前签到窗口」，窗口一滚动就把状态判成跨窗重置，返回 0、签到记录归零。实测该断言在 `f72ac73`（r317 封版）上同样红，属**时间炸弹**。修法：`zqtReset(p, now = Date.now())` 可注入时间 + 探针显式传 `NOW`，`zqt-unit` 恢复 75/75。

### 2b.5 真机（MuMu）验证：**仍被客户端缺陷挡住，本轮没做**

按计划应在 MuMu（`192.168.1.223:5555`）上完成 2a（425 领取即时变已领 / 捐献 500·+50·次数递减）与 2b（召唤→进 `fbp001`→真刷 Boss→打掉血→GM 冲伤害→272/273）。
实际把私服包切回、注入夹具世界、起 `rd-serve` 后，客户端**卡在加载页 70%~75% 再也进不去世界**，logcat 稳定复现 r317 §7.4 的同一条崩溃：

```
E Cocos: at y.getShowCfgByType (assets/script/index.js:1143:3967)
E Cocos: [PAT]dispatch 8 code 0 Cannot read properties of null (reading 'length')
```

即 `S2C_8`/`S2C_4` 之后的 `waiGuans` 空桶 → `getShowCfgByType` 对 null 取 `.length`，与 r317 定位的两条客户端缺陷（N1 表口径 / N2 空桶守卫）完全一致。**这不是 Stage 2b 代码引入的**（r317 当时也进不去世界，所以才用 `equipstat_e2e` 证明服务链），但在修掉 N1/N2 之前，任何 MuMu 面板级验收都无法进行。

⇒ 本轮真机项按 **blocked** 记录（与 r317 视觉项同口径），2a/2b 的结论全部由自动化给出（隔离服 e2e + unit + 全量验收）。修 N1/N2 建议作为 r319 第一项（它同时是外观面板、头像框、以及所有 MuMu 验收的前置）。

## 二、Stage 2 评估（2a / 2b 均已交付，见 §一之二、§一之三）

### 2.1 活跃度档位领取（C2S_425 / `dayIndex` / `weekIndex`）

**现状**：`server/src/springdaily.ts` 已真读 `HuoYueDuData`（日档/周档/团队档），`425` 一次性领完所有「达标且本周期未领」档位，
`424.dayIndex/weekIndex = 已领档位里最大 id`。r290 已在 MuMu 验过 `422` 领取 → `dayHyd/weekHyd` 从 0 变 10、行转「已完成」、
强杀重登保留，但**425 面板档位领取从未上机**。

**改动清单**（都是小改，无新表）：

| # | 改动 | 位置 |
| --- | --- | --- |
| 1 | 补 `check-daily-task.mjs` 的 E 组断言：425 幂等（重复领同一档 `granted=[]` → 必回错误帧而非空 `strs`）、`424.dayIndex` 与 `425.granted` 自洽 | `tools/check-daily-task.mjs` |
| 2 | 真机：面板点「领取」→ 看档位图标转已领、活跃度条不跳变 → 强杀重登再看 `dayIndex` 保留 | MuMu 单开 |

**风险**：低。坑只有一个，且已被 r222 钉死 —— **无可领档位时不能回 `{strs: []}`**（proto3 下编码 0 字节 ⇒ 客户端 body=null ⇒
`MeiRiRenWuDlg.getPanelReward` 在 `e.strs.length` 抛 TypeError），现有实现按「回拒绝帧」处理，验证时不要改回去。

**`inferred` 标记点**：`dayIndex/weekIndex` 取「最大已领 id」而不是「连续已领的最后档」；官服样本里没有跨档跳领的反例，
两种口径在正常玩法下等价，标 `inferred`。

### 2.2 6 条未接线日常事件（不是 7 类）

`server/src/dailytask.ts` 的 `EVENT_BY_COND` 有 11 个事件键，但目前只有 4 处推进点（击杀 / 商店购买 / 装备强化 / 竞技场）。
把 `TaskData.type=3` 的 16 行逐条对表后，**上线且未接线的是 6 行**（矩阵里写的「7 类」把隐藏行 TH007 `F_OpenBox` 也算进去了，
而 TH007/TH010/TH014/TH015 的 `lv=99999999` ⇒ 官服永不下发，接它没有意义）：

| 行 | 条件 | 目标 | 现成事件源（已验证存在） | 风险 |
| --- | --- | --- | --- | --- |
| TH001 | `F_EverydaySignin` | 签到 1 次 | `index.ts:13768` `C2S_452` 领取每日签到（已调 `zgOnSignin`） | 低 |
| TH008 | `F_GuildJXCount` | 公会捐献 1 次 | `index.ts:2153` `C2S_239` 捐献成功分支 | 低（但会被 P0-3 的数值问题连带） |
| TH009 | `F_Dianjin` | 点石成金 5 次 | `index.ts:11936` `C2S_472` 成功分支 | 低 |
| TH011 | `F_EmbassyTypeVer` | 大使馆升级名望 1 次 | `index.ts:11127/11148` `dgUpgrade` 成功分支 | **中**：条件名带 `TypeVer`，官服可能只在特定 `verNum` 计，`inferred` |
| TH012 | `F_Finish_Huozhan` | 完成 1 次货栈订单 | `index.ts:8673` `C2S_503` 成交成功 | 低 |
| TH013 | `F_EquipForgeNum` | 完成 3 次装备精造 | `index.ts:10885-10926` `C2S_61` 落库分支（`type=1` 才落库，别挂到重掷） | 低 |

改动模式与 `index.ts:12916`（强化）完全同构：成功分支里 `for (const drow of dailyOnEvent(p,'<key>',Date.now())) { ctx.send(423, ...) }`，
不新增台账、不改表、不动 424/425。**验证**：隔离服探针逐条打真帧断言 `S2C_423` 进度 +1（可挂进 `check-daily-task.mjs` 的 E 组），
再 MuMu 单开抽 2~3 条看面板进度变化。

### 2.3 公会 / 帮派 3 处 P0（P0-3 ⇒ Stage 2a 已交付；P0-2 / P0-1 ⇒ Stage 2b）

出处：`/workspace/.tmp/r290/guild.md`（r290 只读取证，行号仍有效）。

| # | 问题 | 证据 | 改法 | 风险 |
| --- | --- | --- | --- | --- |
| ~~P0-1~~ | **已交付（Stage 2b，见 §一之三）**：真实扣血 + `bossHp` 判死 + `needDamage` 作本周领奖线 | `GuildBossData.fbp001 needDamage=4200000`，而全帮 8 人合计 ≈11 万，差 38 倍 | **不改表**（表是官服真值）：改 `guildboss.ts` 的 `gbKilled` 判据为按 `bossHp` 比例，或把 `gbHarmFor` 基数提到伤害量级 | 中：动的是「结算口径」，必须标 `inferred` 并留 GM 直改通道复核 |
| ~~P0-2~~ | **已交付（Stage 2b，见 §一之三）**：进图校验 + 按 `bossTid` 刷真 Boss | `index.ts:13010` 只做 `fbFreeConsume`+`enterMapAt`；`MapConfig.conditionMagicList=checkGuildBoss` 服务端 0 命中；`guildboss.ts` 解析出的 `bossTid` 无任何刷怪使用点 | 进图前加 `guildBossRowFor(p)` 校验（未召唤/已击杀回 `S2C_20`），并在 `copyscene.ts` 进图钩子按 `row.bossTid` 刷 Boss | 中：跨模块（进图 + 刷怪），需 e2e 覆盖「未召唤被拒 / 已召唤可打」 |
| ~~P0-3~~ | **已交付（Stage 2a，见 §一之二.2a.3）**：改读 Familydonateitem + maxMoney 夹取 + 每日次数 + 老档惰性初始化 | `guild.ts:127-129` 写死 `1000/100`；`index.ts:2153` 不查次数；`Familydonateitem` 真值「扣 500 / 贡献 +50 / 资金 +100 / 每日 10 次」，`FamilyConstData.maxMoney=6720000` 零引用 | 改读 `Familydonateitem`（type→cost/contribute/money/everyCount），`GuildState` 加 `donatedDay` 做每日限额，`g.money` 夹 `maxMoney` | **低-中**：纯本地表驱动，顺手修掉 P1-10（客户端 `GuildJuanXianUI` 显示「捐 500/+50」与服务端 1000/100 不一致） |

**建议顺序**：P0-3（最安全、真机立刻可见、顺手消一条 P1）→ P0-2（面板/进图能验）→ P0-1（结算口径，最容易过拟合，最后做且标 `inferred`）。

### 2.3b Stage 2b 口径（P0-2 刷怪血量 ↔ P0-1 结算）—— 待拍板

先摆实测事实（`GuildBossData.txt` 表头 + `fbp001` 行 + `guildboss.ts` 现状）：

| 字段 | fbp001 值 | 现在被谁用 |
| --- | --- | --- |
| `bossTid` / `bossRid` | `G_bp001001` / `G_Rbbp001001` | 只被解析进 payload，**没有任何刷怪使用点**（P0-2 的根因） |
| `bossHp` | **1,050,000** | 解析了但**从不参与判死** |
| `needDamage` | **4,200,000**（= 4 × bossHp） | `gbKilled()` 拿它当「血量」判死（`guildboss.ts:186`、`:197`） |
| `maxDamage` | `40;10` | 未用（推断是单次伤害上限/百分比档，官服无样本） |
| `maxChest` = 60 / `box` 串 | 60 个宝箱档 | 272 开箱按已开个数取档 |
| 伤害来源 | `gbHarmFor()` 确定性模型（单人约 1.4 万） | 275 榜 / 276 战报 / 判死全用它 |

⇒ **割裂的确切成因**：判死门槛用的是「领奖线 `needDamage`」而不是「实体血量 `bossHp`」，同时伤害来自
「模型估算 `gbHarmFor`」而不是「真实战斗扣血」。于是 P0-1（38 倍打不死）与 P0-2（进图没怪）其实是同一个坑的两端。

Stage 2b 的打通方案（**三条必须同时成立，缺一条就会出现你担心的割裂**）：

1. **血量唯一来源 = `bossHp`**：进图按 `bossTid` 刷一只 Boss，血量取 `bossHp`（1.05M），不取 `needDamage`。
2. **伤害唯一来源 = 真实战斗**：`C2S_111` 命中 `bossTid` ⇒ 真实扣血 ⇒ 记入**公会级累加器 `slot.dmg`**（已存在，
   现在只给 GM `gbDamage` 用）⇒ 推 `S2C_46` 血条 + `274` 进度。判死判据同步改为 `slot.dmg >= bossHp`。
   `gbHarmFor` 退为「离线成员的榜单估算」，**不再进判死**、也**不再叠加进血量**。
3. **领奖线与血条解耦**：272/273 的前置统一成「实体血量归零（`slot.dmg >= bossHp`）」，
   `needDamage` 只作 273 的「伤害达标」附加判断（不达标回「伤害不足」，而不是「未击杀」）。

需要你在下面两条里选一条（**这是唯一需要拍板的点**）：

| 选项 | 做法 | 后果 |
| --- | --- | --- |
| **A 忠于官服表** | 实体血量就是 1.05M，不加任何缩放 | 单人 MuMu 打不死（lv16 一下几百伤，要打上万下）；验收只能靠 GM `gbDamage` 冲伤害验 272/273，真机只能看「有 Boss / 会掉血 / 血条同步」 |
| **B 私服可玩性缩放（推荐）** | 新增 `GUILD_BOSS_HP_SCALE`（默认 0.02 ⇒ 约 2.1 万血，单人 lv16 数分钟可杀），`needDamage` 按**同一比例**折算，血条与领奖线永远同尺度 | 能完整走通「召唤 → 进图 → 打 → 死 → 272 开箱 → 273 领奖」；缩放系数标 `inferred`（本地设计值·非官方还原），官服样本回来看只需改这一个常量 |

两条都必须诚实标注的边界：

- **多人不共享 Boss 实体**：`ctx.monsters` 是 per-connection，A 打的 Boss 在 B 那边不掉血。r318 Stage 2b 的验收口径明确是
  **单人/单实例**；多人共享实体属 r319 联机主干（见会话里的联机缺口清单），不在 r318 假装完成。
- 若走 B，则在 `docs/status.md` 与本文件同标 `inferred`，且 GM `gbDamage` 保留（回归用）。

### 2.4 Stage 2 总工作量与验证方式

- 代码改动：`dailytask` 6 处 hook（每处 ~6 行）+ 公会 P0-3（~40 行）+ P0-2（~60 行）+ P0-1（~20 行）；
- 新增/扩展探针：`check-daily-task.mjs` E 组（425 幂等 + 6 条事件进度），`check-guildboss` 侧加「未召唤拒进 / 已召唤能打」；
- 门禁：按 r317 的轻量原则**只跑受影响项**（`daily-task` / `guildboss` / `official_segment` / `official_replay` 四条 + 新增门禁），
  不跑 176 项全量；封版时再跑一次全量；
- 真机：单开 ADB（MuMu `192.168.1.223:5555`）验三处 —— 日常面板 6 条进度、公会捐献数值与次数、帮派 BOSS 召唤→进图→击杀。

---

## 三、`inferred` 标注约定（r318 起强制）

凡与官服数值/口径相关但**没有官服样本可对拍**的实现，必须：

1. 代码注释里写 `inferred`（本地推断值·非官方还原）+ 推断依据（哪张表/哪段客户端源码）；
2. `docs/status.md` 对应轮次条目里同标；
3. 能写成「端点不变式」的（如 dayIndex 单调、捐献次数上限、BOSS 判据比例）都补进离线门禁，
   这样将来有了官服样本，改的是判据常量而不是发现「原来一直算错」。

---

## 四、本轮明确不做

| 项 | 原因 |
| --- | --- |
| 装备**攻击**接入实例属性 / `specificAttr`·`appAttr` 聚合 / 基础攻击曲线重标定 / 回放 `setatk` | 都等 C5 官服 `S2C_11` 脱穿差值；没样本就做属过拟合（HANDOVER §七.6 的 D1=B / D5 / D2 / D3） |
| C1 / C5 官服补录 | 账号等级不够，短期内补不了 |
| 私服客户端两条缺陷（N1 `S2C_4` wire type / N2 `waiGuans` 空桶） | 需要切私服包 + A/B 全量回放回归，属单独立项（规划答复见会话记录） |
| 公会 P1 十条（权限表、人数上限、升级收益、免费次数…） | 非断链问题，r318 只做 P0 |
