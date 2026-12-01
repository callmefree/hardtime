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

## 二、Stage 2 只读评估（待拍板，拍板后在 r318 内做完 + 单开 ADB 验证）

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

### 2.3 公会 / 帮派 3 处 P0

出处：`/workspace/.tmp/r290/guild.md`（r290 只读取证，行号仍有效）。

| # | 问题 | 证据 | 改法 | 风险 |
| --- | --- | --- | --- | --- |
| P0-1 | 帮派 BOSS 永远打不死 ⇒ `273` 领奖 / `272` 开箱永久不可达 | `GuildBossData.fbp001 needDamage=4200000`，而全帮 8 人合计 ≈11 万，差 38 倍 | **不改表**（表是官服真值）：改 `guildboss.ts` 的 `gbKilled` 判据为按 `bossHp` 比例，或把 `gbHarmFor` 基数提到伤害量级 | 中：动的是「结算口径」，必须标 `inferred` 并留 GM 直改通道复核 |
| P0-2 | 进 `fbp001` 不校验召唤态/门票，且图内无怪 | `index.ts:13010` 只做 `fbFreeConsume`+`enterMapAt`；`MapConfig.conditionMagicList=checkGuildBoss` 服务端 0 命中；`guildboss.ts` 解析出的 `bossTid` 无任何刷怪使用点 | 进图前加 `guildBossRowFor(p)` 校验（未召唤/已击杀回 `S2C_20`），并在 `copyscene.ts` 进图钩子按 `row.bossTid` 刷 Boss | 中：跨模块（进图 + 刷怪），需 e2e 覆盖「未召唤被拒 / 已召唤可打」 |
| P0-3 | 捐献数值写死 + 无每日次数 + 无资金上限 ⇒ 资金可无限刷 | `guild.ts:127-129` 写死 `1000/100`；`index.ts:2153` 不查次数；`Familydonateitem` 真值「扣 500 / 贡献 +50 / 资金 +100 / 每日 10 次」，`FamilyConstData.maxMoney=6720000` 零引用 | 改读 `Familydonateitem`（type→cost/contribute/money/everyCount），`GuildState` 加 `donatedDay` 做每日限额，`g.money` 夹 `maxMoney` | **低-中**：纯本地表驱动，顺手修掉 P1-10（客户端 `GuildJuanXianUI` 显示「捐 500/+50」与服务端 1000/100 不一致） |

**建议顺序**：P0-3（最安全、真机立刻可见、顺手消一条 P1）→ P0-2（面板/进图能验）→ P0-1（结算口径，最容易过拟合，最后做且标 `inferred`）。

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
