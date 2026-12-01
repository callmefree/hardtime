# r316 方案：野外收益口径对齐 + 组队副本状态修复 + 面板差异收口

> 基线：`HEAD 7e83068`（r315 封版，162/162 全绿）。
> 本文分六部分：**§二 Stage 0 取证结论**（已交付 `44bf5b4`，0 改产品代码）、
> **§二·补 Stage 0.5 组队副本状态（P0，已实施）**、**§二·补2 Stage 1 野外收益（已实施）**、**§二·补3 Stage 2 掉落池+装备实例（已实施）**、
> **§三 Stage 2–4 实施计划（Stage 3/4 已实施并封版）**、**§四 验收总表**。
> 前序：`docs/r315-plan.md` §12、`docs/HANDOVER-20261130.md` §五（未收口 4/6 项）；封版交接见 `docs/HANDOVER-20261201.md`。

> **排期（2026-12-01 拍板，替代原 0→1→2→3→4）**
>
> `Stage 0`（取证，只读）✅ → **`Stage 0.5`（721 独立提交，P0 先修）✅** → **`Stage 1`（经验/绑金）✅** → **`Stage 2`（掉落池+装备实例）✅** → **`Stage 3`（941/699 收口）✅** → **`Stage 4`（门禁与封版）✅**。
> 理由：721 是**真机功能不可用**（团本页签闪关），与收益改动的经济影响性质不同，必须独立提交、独立回滚点；
> 收益与掉落仍留在 r316 内，不顺延成 r317。

---

## 一、范围与红线

**本轮做**

1. 野外单杀收益口径（经验 / 绑金 / 掉落）对齐官服实测；
2. **`S2C_721` 组队副本状态修复（本轮新发现的真机 P0：命名空间错误 + 缺 4 个 int 字段 + 配置表缺行）**；
3. `S2C_941` 梦境面板的 `items`/`profitPreview` 改由 `HuanjingConst` 真实驱动（少 1 格绑金 + 1 行预览）；
4. `S2C_699` 幻化整表换 14 行（含 `ItemData` 两行）。

**本轮不动**

- `504.leftRefreshCount` 值差（官服 `{2,3}` / 我方 `{3,0}`，配置表无对应键，无证据前不改）；
- `1336` 延迟批推时序（收益/风险不对等）；
- `1381/1562/1564/652/682/1003` 等剩余差异（排 r317）；
- 已归档 P3 存档差、无消费方帧（`151/356/621`）、关闭态等价帧（`1329/1177/1504`）。

**红线**

- 掉落/经验公式**禁止按 2 只怪硬编码覆盖表**，禁止对录包做数值拟合；
- 改协议形状前必须先有官服真帧（本轮 721 的 4 个字段语义已由 50 行 × 客户端 v115 配置表反解，见 §2.4）；
- **配置即数据源**：本轮三处修复都不允许写死数值，必须从 `FubenConfig` / `TuanBenCengData` / `HuanjingConst` / `SpecialHuanhuaData` 读；
- 任何夹具/调试开关必须显式 env，默认关。

---

## 二、Stage 0 取证结论（已完成）

### 2.1 真机「取消托管」：确认为 ADB 坐标未命中，已结案

设备 `192.168.1.223:5555`（SDY-AN00 / 720×1280 / 包 `com.yxmxt.hardtime.tt` v115），隔离服 `:9100`。

**单变量对照（同一面板、同一托管态、连续点击）**

| # | 动作 | 服务端帧 | 结果 |
| --- | --- | --- | --- |
| 1 | `input tap 366 1076`（prefab 命中框中心） | `00:50:46.043 <- C2S_402 {"it":1}` → `TUOGUAN 402 stop -> state=2` | **命中** |
| 2 | `input tap 360 1116`（r315 用的 y） | 无 `C2S_402` | 未命中 |
| 3 | `input tap 360 1112`（设置面板 `btnGo` 的 y） | 无 `C2S_402` | 未命中 |
| 4 | `input tap 366 1076`（复测） | `00:55:36.702 <- C2S_402 {"it":1}` → `TUOGUAN 402 stop -> state=2` | **命中** |

正例 2/2 命中、反例 0/2 命中，面板截图逐次留存（`/workspace/.tmp/r316-stage0/shots/s08/s12/s13/s14`）。

**命中框反解**（`backups/official-full-20261123` 里的 `TuoGuanInfoUI` packed prefab → `cocos-deser`）：

- `btnQuXiaoAI` UITransform **157×60**（设计像素），设计分辨率 750×1334 → 设备 720×1280，ratio 0.96；
- 屏幕命中框 **x[290.9, 441.7] × y[1047.5, 1105.1]**，中心 **(366.3, 1076.3)**；
- 父链 `TuoGuanInfoUI(750×1334, Widget alignFlags=45) → center(16.54, 23.82) → btnQuXiaoAI(-9.97, -478.32)`。

**排除项**

- 服务端条件：`index.ts:14150-14193` 的 402 handler 无前置 `return`，`14192` 无条件回帧 → 排除；
- 客户端门槛：`TuoGuanInfoDlg.onQuXiaoAIClick(){playClickSound(),sendMsg(C2S_402,{it:1})}` 零前置条件，Button 无 `_interactable` → 排除；
- 第二入口：`AIManager` 里另一处 `sendMsg(C2S_402,{it:1})` 受 `dealWXMJ()` 门控，**微信小游戏平台才成立，Android 恒 false** → Android 只有这一个入口。

**建议入档坐标（720×1280）**：`TuoGuanInfoDlg` 取消托管 `(366, 1076)`、关闭 `(635, 168)`；`GuaJiDlg` 开始托管 `(459, 1112)`、增加时长 `(261, 1112)`、关闭 `(693, 246)`。

> r315 §12.3 记录的「按钮在 `status=1` 下被禁用」假设**证伪**：托管态下同一坐标点击可正常停托管。

### 2.2 经验 `+1` 机制核查：查无机制，按拍板走「去惩罚 + 表值原值」

Stage 0 复查了官服四样本全部 `S2C_11`（属性流）/ `S2C_112`（buff）/ `S2C_49`（篝火）/ 客户端配置表，逐条排除：

| 候选机制 | 证据 | 判定 |
| --- | --- | --- |
| 属性加成（`S2C_11`） | 四样本 5391/8082/5597/1275 帧，键集为战斗属性 `1..33` + `3016/3017/3023/3024/100026`；**无 `20006 exp` / `20007 maxExp`**；`3023/3024`（副本经验次数）恒 `0` | 排除 |
| 暗能加成 `100026` | 恒 `"0.005"`（0.5%），且作用于暗能不是经验 | 排除（量级差 16 倍） |
| Buff（`S2C_112`） | 全部样本只有 `itemRecoveryHp / aszh（奥术智慧）/ ryhj（熔岩护甲）/ pvp_jianshang`，均 600s 战斗 buff，`BuffData.txt` 无经验相关 `pars` | 排除 |
| 篝火（`S2C_49.gouHuoInfo`） | 官服 `gouhuoLv=1`、`gouHuoExp=240~260`；`gouHuoData2.txt` 经验技能 lv1 = `promteRate exp 0.005`（**0.5%**） | 排除（量级差 17 倍） |
| 尊享 `zunXiangData.expJiaCheng` | 仅 id=1「精灵要塞补给」= `20`（20%）；`12×1.2=14.4→14 ≠ 13` | 不匹配 |
| 乘性因子 | 要同时满足 `12→13` 与 `6→7` 需 `k≥1.0834`；且 20%/8.34% 这类值不来自任何配置列 | 无证据 |

**关键事实**：客户端 `MonsterData.txt`（v115 bin 内）两只怪 `exp` 就是 **12 / 6**，而官服服务端在 `S2C_111.monsterExp` 下发的是 **13 / 7**
（3021 次击杀，`Δ=+1` 无一例外：`Mb1003001` 2831 杀、`Mb1003025` 190 杀）。
⇒ **`+1` 发生在服务端结算，机制无配置证据支撑，两点样本不足以定公式**（常数加法、`exp×1.083+0.4`、`exp+lv/10` 等均可拟合，禁止选一个当"官服公式"）。

**拍板结论**（按 §五 ①）：**去掉 `progress.ts:130` 的 `0.25` 低级怪惩罚 → 统一按 `MonsterData.exp` 原值发**，
`+1` 差值记入边界文档，不写覆盖表。

### 2.3 `S2C_699` 客户端容错：档位 B（缺格不崩），且我方配置是**陈旧版**

- 客户端表不是 12 行：v115 bin 内 `SpecialHuanhuaData.txt` 有 **14 数据行**（md5 `2b809f73…`，1367B），
  第 13/14 行就是 `1000112 神龙尊者` / `1000113 魂蔷薇`；
- 我方 `server/data/config/SpecialHuanhuaData.txt` 只有 **12 数据行**（md5 `f90a1c65…`，1184B），
  与官更前快照 `backups/cache-20261114` 完全一致 ⇒ **是配置陈旧，不是客户端不支持**；
- 容错：`HuanhuaManager.initQSHuanhuaInfos` 里 `const n=I.getData(p.SpecialHuanhuaData,e.id); null!=n&&n.itemId&&…`（判空），
  `QuanShenHuanhua.updateView` 里 `if(!U)return;`（判空）；格子数由 `List.setData` 的 `numItems=t.length` 决定
  ⇒ **12 行 = 12 格，少 2 格而非 2 个空壳**；
- 官服 `699` 确实发 14 行（四样本全量，`huanHua` 长度恒 14，顺序被打乱、`state` 全 0）。

**额外代价**：`I0140213/I0140214` 不在 `qsLockHuanItems`，捡材料不会触发 `C2S_699` 补拉 ⇒ 这 2 件永远无法解锁。

**其它**：11-14 官更同时放宽了 `1000106/1000107/1000110/1000111` 的 `vocation`（各 +1~2 个职业）。
**只补 2 行会造成半新半旧**，必须整表换。

⇒ 本轮纳入 Stage 3，整表换 14 行 + 补 `ItemData` 两行 + 同步改 4 处探针断言（原来写死 12 行）。

### 2.4 【新发现 · P0】`S2C_721` 的 `strValue` 命名空间错误，真机组队副本面板打不开

**这条比原方案的「缺 4 个 int 字段」严重得多，且补 int 字段并不能修好它。**

**证据链**

1. 我方 `index.ts:10112-10120`：`const list = fubenIds().map((id) => ({ strValue: id }))`，
   `fubenIds()` = `server/data/fuben.json` 的键 = **`f1001…f1033`（裸前缀，17 个）**。
2. 客户端 `TeamFubenManager.getAllTeamFuBen()` 遍历 `FubenConfig` 里 `mainType` 非 0 的行来建面板（两个分组：
   `!isTuanBenSy` → `typeTeam`，`isTuanBenSy` → `syTypeTeam`），这些行在配置文件里**全部带 `T_` 前缀**
   （v115 bin 实测：50 个带 `mainType` 的 id，`T_` 前缀 50/50，裸前缀 0 个）。
3. 客户端 `getSingFuBenStatus(t)` 按 `strValue==t` 查 `teamFubenStatus` ⇒ 我方下发的 `f1001` 永远匹配不到 `T_f1001`，
   **恒返回 `null`**。实测我方 721 帧 17 行全部是裸前缀、`T_` 前缀 0 行；客户端行全部带 `T_`、裸前缀 0 条
   ⇒ **两边命名空间零重叠**（不是部分缺失）。
4. 消费方直接解引用：`TeamFuBenView.ts` `let Q=I.getInstance().getSingFuBenStatus(e.id); … let J=Q.intValue`、
   `TeamFubenAgainDlg.ts` `getSingFuBenStatus(this.roomData.mapId).intValue`、`TeamFubenCengDlg.ts` `statusSing.intValue4`
   ⇒ `null.intValue` 抛 `TypeError`，`cc.EventTarget.emit` 不 try/catch，`showSubView` 链断掉。
5. **真机实证**（`:9100` 隔离服 + v115 客户端）：进「战斗 → 集合石」面板后，
   点「副本」/「大秘境」标签切换正常；点「团本」标签 → **面板整体关闭**，可稳定复现 3 次。
   同期 logcat 无输出（发行包 `MyLog` 静音，`tools/realdevice/rd-common.sh:9`），故判据只认「面板可见性 + 帧」。

**行集与 4 个 int 字段的语义（Stage 0.5 已用官方 721 载荷逐字段复核，非拟合）**

官服四样本（`s1` / `1948` / `1902` / `relogin`）共 16 帧 `S2C_721`，**载荷逐字节相同**（⇒ 与玩家/进度无关，是纯配置投影），
行数 **50**：`T_f1001..T_f1031`（26 行）+ `T_syf1001..T_syf1031`（24 行）。
⚠️ 原 §2.4 写的「26 条组队行」是**只数了 `typeTeam` 分组**，`syTypeTeam`（双倍/英雄副本页签）同样调
`getSingFuBenStatus()` 裸读 `.intValue` ⇒ 少发 24 行会让双倍页签/建房面板照样抛 `TypeError`。**必须发满 50 行。**

| 字段 | 官方值来源 | 验证 | 置信 |
| --- | --- | --- | --- |
| `intValue` | `FubenConfig.challengeCount` | 50/50 行全等（取值 {0,1,2}，非恒定列） | **高** |
| `intValue3` | `FubenConfig.mainType` | 50/50 行全等（取值 1..9，非恒定列） | **高** |
| `intValue4` | `TuanBenCengData` 有该 `mapId` 的层行 ⇒ 1，否则 0 | 50/50 行全等（24 有 / 26 无） | **高** |
| `intValue2` | `FubenConfig.isTeamJdbyBuff` | 50/50 行全等，但**该列在这 50 行上恒为 0**（配置里唯一一个全 0 的列）⇒ 与「恒发 0」不可区分 | **低（inferred）** |

`intValue2` 的置信问题必须在实现里如实标注：本轮按 `isTeamJdbyBuff` 取配置真实值（当前恒 0，与官服一致），
但**不能宣称语义已证**；若后续拿到 `isTeamJdbyBuff=1` 的官服样本再复核。

`intValue5/intValue6` 官方恒 0（HOT-only 字段，`fubenpush.ts:408-422` 已按 hot 条件省略/补 0）。

**修复要点**（Stage 0.5 已按这个顺序实施，不能图省事直接改 `fubenIds()`）：

1. 新增独立函数 `teamFubenStatusRows()` / `teamFubenIds()`（`FubenConfig` 里 `mainType` 非 0 的行，**50 条**），
   **不要改 `fubenIds()`**：它被 326/337/339 亲交接线复用（`index.ts:3916 / 3930 / 10400`），
   那条链用的是单人副本 `mapId` 命名空间（`f1001` = 狱火裂隙），与组队行（`T_f1001` = 火焰之心(一区)）
   是**两条不同的配置行**，改共享函数会连带打断亲交。
2. 721/722 用 `teamFubenIds()`；4 个 int 按 §2.4 表由配置驱动（不是照抄 lv16 录包常数）。
3. `fubenpush.ts:404` 的 722 校验源同步从 `fuben.json` 换成 `teamFubenIds()`，否则 722 全被 `no-data` 拒发。

### 2.5 收益统计工具（本阶段产出）

新增 `tools/official-kill-stats.mjs`（只读，不参与验收门禁），把 §2.2/§2.4 的口径固化成可复跑命令：

```bash
node tools/official-kill-stats.mjs --in captures/official/20261124-s1/frames.jsonl
```

口径（踩坑记录写在脚本头注释里）：

- 击杀判据 `S2C_111` 里 `death==1 && monsterExp>0`（只判 `death` 会把重复播报算成 32 倍，1902 实测 6118 vs 183）；
- **必须过滤 `dir==='S2C'`**：`msgId 111` 两个方向都有（`C2S_111 ReleaseSkill` / `S2C_111 ReleaseSkillResp`），
  不过滤会产出 2534 个假解码失败；
- 绑金/道具按 `S2C_18.uuId` 去重（同件掉落会重复推）；
- `S2C_406` 按 `(ms|log)` 去重（**不是**按日志文本：文本只有秒级时间，同一秒多次击杀会撞车）。

**实测结果（官服四样本）**

⚠️ **必须先分清两种样本语境**，否则同一只怪会得到两个掉率：

| 语境 | 样本 | `S2C_111` 死亡帧 | `S2C_406` 日志 | 权威口径 |
| --- | --- | --- | --- | --- |
| 主动打怪 | `20261124-s1`、`20261124-1948-考研` | 1391 / 1440 | **0**（无托管） | `S2C_111` |
| 托管挂机 | `20261123-1902`、`20261123-1920-relogin` | 183 / 7（仅身边怪） | 5934 / 721 帧（`(ms\|log)` 去重 4346 / 721） | `S2C_406` |

**根因**：托管时服务端把怪打死，但 `S2C_111` 只广播**玩家附近的怪**（1902 全窗口只命中 9 个 actor id），
而 `S2C_406` 是**全量击杀台账**（每杀一条）。两者时间跨度完全重叠（11:04–13:04）、密度差 32 倍，不是录制丢失。
按秒比对：`111` 活跃 68 秒、`406` 活跃 1523 秒，**共享秒数 0** ⇒ 两套日志记录的是不同事件集合，不能混算。

| 语境 | 怪 | n（权威） | 经验/杀 | 绑金/杀 | 道具/杀 |
| --- | --- | --- | --- | --- | --- |
| 主动 | `Mb1003001` lv9 | 1391（s1） | **13**（表 12，Δ+1） | **1.0115** | **0.3055** |
| 主动 | `Mb1003001` lv9 | 1440（1948） | 13 | 1.0111 | 0.3063 |
| 托管 | `Mb1003025` lv4 | 4346（1902 / 406） | **7**（表 6，Δ+1） | **1.009** | **0.3948** |
| 托管 | `Mb1003025` lv4 | 721（relogin / 406） | 7 | 1.0139 | 0.3994 |
| 托管 | `Mb1003025` lv4 | 183（1902 / 111，仅身边） | 7 | 1.0055 | 0.4481 |

**已回收的假异常（记录以免复现）**：最初把 406 按「日志文本」去重，得到 `2879 杀 / 0.578 件`，
据此误判「托管的 lv4 掉率比主动 lv9 高 89%」。真实原因是日志里带**秒级**时间戳：同一秒内的多次击杀文本完全相同，
被误合并。按帧算 `0.3982`、按 `(ms|log)` 去重算 `0.3948`，两者差 <1%，且与 lv9 的 `0.3055` 同一量级。

⇒ **结论：两种语境下掉率量级一致（0.30~0.40），`default.pool` 的 `0.85×1~2`（实际 1.275）确实离谱。**
Stage 2 的目标值定 **~0.35 件/杀、count=1**，比实测中位数略保守。

### 2.6 【新发现 · 配置陈旧】`FubenConfig` / `TuanBenCengData` 缺行，Stage 3 必须先补表

「按配置真实驱动」的前提是配置本身是 v115 的。实测我方两张表都比客户端 bin 旧：

| 表 | 客户端 v115 | 我方 | 差异 |
| --- | --- | --- | --- |
| `FubenConfig.txt` | 157 行 × 49 列 | 134 行 × 48 列 | 缺 23 行（`T_f1026~T_f1031` 6 条组队行 + `f2001/S_f2001/S_f2002/S_f2003/...` 活动行）、缺尾列 `tafang` |
| `TuanBenCengData.txt` | 360 行 | 270 行 | 缺 90 行（正好是 `T_f1026~T_f1031` 的层数据 6×15） |

列顺序在 0..47 区间逐列一致（只有尾部 `tafang` 列缺失 + 我方文件是 CRLF），所以**按列名取值的代码不受影响**，
但**缺行**会直接影响：`intValue4` 对这 6 个副本会算成 0（客户端有层数据应为 1）。

**补表时又挖出两个 schema/依赖问题（Stage 0.5 实测，必须在同一步一起处理）**

| 问题 | 事实 | 处理 |
| --- | --- | --- |
| `TuanBenCengData.pDefense` 重名 | v115 里 `pDefense` 出现**两次**（第 33/34 列，取值不同：`T_f1026_5` 是 `0.4` / `0.2`） | 列名→下标必须**按出现序配对并占用下标**，不能用 dict（后者覆盖前者） |
| `TuanBenCengData` 列集不同 | v115 有 `clearance`（第 26 列）；我方**没有**该列，却在第 24 列多一个 v115 全库不存在的 `luckyReward`（值全是 `TFX_*`）。按位置拼行会把 `clearance` 错填进 `reward`、整体左移一列 | 拼行**按列名**（`pDefense` 重名按出现序处理）；`luckyReward` 留空、`clearance` 投影掉（我方无消费方） |
| `fundData.txt` 也缺行 | v115 887 行 / 我方 812 行，缺的 75 行正是新增的**战令组 4003**（`T_f1026~T_f1028` 的 `teamZhanling=4003,305006` 带出来的新组） | 一并补到 887 行，否则 `S2C_431` 会多出一个「0 档位」的组（`check-fubenflow` 的「满级未购买 → 全组红点」立刻红） |

⇒ 子步骤顺序：**先补三张表到 v115（FubenConfig / TuanBenCengData / fundData）→ 再改 721 的驱动逻辑 → 再改 722 校验源**。

### 2.7 `S2C_941` 的数据源已证（可真实驱动，不必拟合）

官服 941 实测（四样本一致）：

```
items        = [{strValue:"10002", strValue2:"2000"}, {strValue:"I0020005", strValue2:"50"}]
profitPreview= [{strValue:"10002", strValue2:"0.0"},  {strValue:"I0020005", strValue2:"0.0"}]
```

客户端 v115 `HuanjingConst.txt`：

```
offlineItem      10002,2000;I0020005,50      ← items 逐字相同
offlineItemRate  10002,0;I0020005,0          ← profitPreview 逐字相同
offlineTime      7200000
maxOfflineTime   24
```

⇒ 两行都不是常数拟合，是 `HuanjingConst` 的两个键。我方 `server/src/hjx.ts:207-216` **已经在读这张表**（943 用），
941 只需复用同一份数据，不再用 `mainmanager.ts:63-75` 里写死的单行。
账本上「多一条绑金」也让 941 的奖励格从 1 变 2、预览行从 1 变 2，与官服对齐。

---

## 二·补 Stage 0.5：`S2C_721` 组队副本状态（P0，已实施）

> 独立提交、独立回滚点。只做 721，不碰经验/绑金/掉落（那些留在 Stage 1/2）。

### 2.8.1 一句结论

**我方 721 载荷现在与官服四样本逐字段完全相同**：50 行 × 4 个 int，行集也不多不少。
门禁 `tools/check-teamfuben721.mjs` 直接拿官服原始帧当锚点（不是自证自洽）。

### 2.8.2 表数据同步（三张，全部从 `client-hot` v115 bin 程序化提取，无手编）

提取源：`backups/official-full-20261123/files/gamecaches/17954311104472.bin`（601 张表）
→ `tools/extract-cache-tables.py` → 逐行按**列名**拼进我方表（`pDefense` 重名按出现序处理）。

| 表 | 前 | 后 | 增量 | 说明 |
| --- | --- | --- | --- | --- |
| `FubenConfig.txt` | 134 | **157** | +23 | 其中 12 行是组队/双倍页（`T_f1026~T_f1031` / `T_syf1026~T_syf1031`），其余是 `f2001` / `S_f200*` / `fhjzc*` / `fwlkqx001` 活动行 |
| `TuanBenCengData.txt` | 270 | **360** | +90 | 正好是 `T_f1026~T_f1031` 六图 × 15 层 ⇒ 这 6 个副本 `intValue4` 由 0 变 1 |
| `fundData.txt` | 812 | **887** | +75 | **依赖补表**：新增行带出新的战令组 `4003`，不补就会出现「有组无档位」 |

**两处 schema 投影（如实记录，不是丢失）**

- `FubenConfig.tafang`（v115 尾部第 49 列）：我方表没有该列，也不补——服务端无消费方，客户端读自己内置表；
- `TuanBenCengData.clearance`（v115 第 26 列）：我方表同样没有；反向地，我方第 24 列有个 v115 全库不存在的
  `luckyReward`（值全是 `TFX_*`）。两边列集不同 ⇒ **按位置拼行必然错位**（`clearance` 会被填进 `reward`），
  所以拼行一律按列名，新行的 `luckyReward` 留空。

**补表过程里我自己犯过一个错，已自查纠正（留档以免重犯）**

第一版拼行脚本的「列名→v115 下标」解析有 bug：查表时没有真正占用已用下标，导致
`pDefense` 这个**在 v115 里重名两次**的列（第 33/34 列，取值不同）两次都解析到第 33 列。
后果是 `TuanBenCengData` 新增的 84 行里第 34 列（第二个 `pDefense`）被填成了第一个的值（如 `T_f1026_5` 应为 `0.2`，被写成 `0.4`）。

发现方式：把补表逻辑重写成可复跑的 `tools/sync-fuben-tables.py` 之后，用「先回退到补表前状态再重跑」的
方式做幂等校验，脚本产出与磁盘不一致 ⇒ 逐列 diff 定位到第 34 列。修正后 360 行里只剩
`newItem`(36 行) / `lootIdPerson`(28 行) 两类**已知**值差（见 §2.8.5 边界 4），`pDefense` 全部与 v115 对齐。

这件事的意义不在这个字段本身（`pDefense` 在服务端零消费方，不影响本轮 721），而在于：
**手工/一次性拼表不可验证**。所以本轮把补表固化成脚本，并让它的判据包含「存量行一个字节都不改」。

### 2.8.3 代码改动（2 个源码文件 + 1 个补表脚本）

| 文件 | 改动 |
| --- | --- |
| `tools/sync-fuben-tables.py`（**新增**） | 补表的唯一可执行记录。`server/data/` 整体在 `.gitignore` 里（配置层是本地运行产物），若只把结果留在磁盘上，换机/回滚就不可复现。脚本按**列名出现序**把 v115 缺失行投影进我方表，只追加不改存量，自带 `--dry-run` 与行数/存量不变自检 |
| `server/src/fubenflow.ts` | 新增 `TeamFubenStatusRow` / `teamFubenStatusRows()` / `teamFubenIds()`：行集 = `FubenConfig.mainType != 0` 的全部行（50），4 个 int 分别取 `challengeCount` / `isTeamJdbyBuff` / `mainType` / `TuanBenCengData 有无 mapId`。**不写任何常数**，配表一升级自动跟随 |
| `server/src/index.ts` | 721 handler 改用 `teamFubenStatusRows()`；722 逐行推**同一份 4 个 int**（原先传 `{}` 会把 721 刚设的值覆盖成 0） |
| `server/src/fubenpush.ts` | `fpTeamFubenStatus()` 的 `strValue` 校验源从 `fuben.json`（`f1001..f1033`）换成 `teamFubenIds()` |

**`fubenIds()` 一行未动**：它被 326/337/339 亲交链复用（`index.ts:3916 / 3930 / 10400`），
`f1001`（狱火裂隙）与 `T_f1001`（火焰之心(一区)）是两条不同配置行，合并即打断亲交。

### 2.8.4 验收（三级，全部通过）

| 级 | 内容 | 结果 |
| --- | --- | --- |
| 官服对拍 | `tools/check-teamfuben721.mjs`（**新增**）：4 样本 16 帧 721 → 载荷去重 1 种 / 50 行 / 行集相等 / 4 个 int 逐行相等 / `intValue5/6` 恒 0 | **14/14** |
| 单测 | `check-fubenflow --unit`（+12 条 721 断言：行数自洽配表、26+24 分组、与 `fuben.json` 零重叠、4 个 int 逐行比对、缺表降级）、`check-fubenpush`、`check-fubenpush-e2e`（+5 条真帧断言）、`check-hjx`、`check-tuanben`、`check-fuben-room`、`check-copy-scene`、`check-tbcgate`、`check-actfuben`、`check-tbcrelive`、`check-plot1395`、`check-redpoint`、`check-careerleichong` | 全绿 |
| 隔离 | `check-fubenclaim`（326/337/339 共 122 断言） | **PASS** |
| 协议 | `check-proto-compat-full` | `PROTO_COMPAT_FULL_OK` |
| 真机 | MuMu + v115 客户端：点「团本」页签不再关面板；「副本」「大秘境」无回归 | 见 §2.8.6 |

因补表而必须同步更新的**快照型断言**（都是「表行数 / 图数」这类，不是行为改变）：
`check-hjx`（层表 270→360、图 18→24、1513 行数）、`check-tuanben`（团本图 18→24、1216 status 18→24 ×3）、
`check-fubenpush`（FubenConfig 134→157、722 的 id 命名空间）、`check-fubenflow`（431 组 6→7，新增 `4003`）。

### 2.8.5 已知边界（记账，不掩盖）

1. **`intValue2` 语义仍未证**：`isTeamJdbyBuff` 在 50 行上恒 0，与「恒发 0」不可区分。代码里按配表真实值发（当前 0），
   注释明确标注 `低置信（inferred）`，门禁里也钉的是「全 0」而不是「等于某列」。
2. **`ItemData` 陈旧**：我方 3648 行 / v115 4370 行。新补的 6 条 `S_f200*` 活动行 `tickets=I0020146`，
   而 `I0020146` 不在我方 `ItemData`（**组队行 `T_f1026~T_f1031` 的票是 `I0020015/I0020012/I0020017/I0020016`，全部存在**）。
   影响面仅限尚未实现的 200* 活动副本，不进 721。整表同步 `ItemData` 单列 r317。
3. **`RechargeData` 缺 `305006`**（v115 有）：战令组 `4003` 的充值商品。我方无真实充值链路，431 只发光点，
   不构造购买 ⇒ 本轮不动。
4. **`TuanBenCengData` 存量 45 行与 v115 有值差**（只差 `newItem` / `lootIdPerson`，如 `I0045098` vs `I0030098`）。
   讽刺的是**旧值更悬空**：我方存量的 `I0045098/I0045099/I0045100/I0045101/I0045102/I0045103/I0045104`
   这 7 个 id 在**我方 `ItemData` 里全都不存在**，而 v115 的值只引用 1 个我方缺的 `I0030106`。
   本轮仍只补行、不改存量值——因为 `newItem` / `lootIdPerson` 在 `server/src` 里**零消费方**（`hjx.tfRows` 只读 `reward`），
   改它没有行为收益，却会让 diff 从「23+90 行纯新增」变成「45 行改值」，不利于独立回滚；
   等 `ItemData` 整表升版时一起对齐。

### 2.8.6 真机复验（MuMu / SDY-AN00 / v115 客户端 / `:9100` 隔离服）

**设备**：`192.168.1.223:5555`（720×1280，包 `com.yxmxt.hardtime.tt`）。
**登录方式**：LoginTest 调试场景，参数栏填 `192.168.1.36:9100&tok&xgame&1`（客户端 `LoginTest.ts` 里
`isLocalTest() && ip.includes("192.168") → enterScene(main)` 才连自服；不填参数会去连 `192.168.5.155:8869` 超时）。

| # | 动作 | 判据 | 结果 |
| --- | --- | --- | --- |
| 1 | 进「战斗 → 集合石」 | 面板正常打开（普通副本列表） | ✅ `e1` |
| 2 | 点「团本」页签 | **面板不关**、3 个章节 + 区服行渲染 | ✅ `e2`/`e3`（Stage 0 时同一动作必关面板，复现 3/3） |
| 3 | 展开「火焰之心」 | 两个区服行，挑战次数显示 **`2/3`**（= `challengeCount 2` + VIP 1） | ✅ `e3` |
| 4 | 切「副本」页签 | 无回归 | ✅ `e4` |
| 5 | 切「大秘境」页签 | 无回归（S1 赛季条 + 4 个秘境 + 最高层数） | ✅ `e5` |
| 6 | 切「英雄」页签（`T_syf*` 双倍组） | 无回归 —— 这一组是 Stage 0 分析里漏掉的 24 行，同样裸读 `.intValue` | ✅ `e6` |

**服务端同期帧**（真机 `:9100` 日志）：

```
03:51:43.965 [#3] <- C2S_721 ?? uuid=0 bytes=0
03:51:43.976 [#3] -> S2C_721 TeamFuBenStatus code=0 uuid=0 bytes=998
03:51:44.003 [#3] TEAM FUBEN LIST 721 50 rows -> 722
```

`bytes=998` 与官服四样本的 `len=998` **逐字节同长**，50 行；对照 Stage 0 修复前是 17 行裸前缀。

截图：`/workspace/.tmp/r316-device/evidence/e1..e6`。

### 2.8.7 一句话验收结论

**721 P0 已修复**：真机「团本」页签从「点开必关面板」变成正常渲染章节/层数/挑战次数，
并且载荷与官服 50 行 × 4 字段逐字段相同；「副本」「大秘境」「英雄」三个相邻页签均无回归；
亲交 326/337/339 的 122 条断言全绿（`fubenIds()` 未被污染）。

## 二·补2 Stage 1：野外收益口径（经验 / 绑金，已实施）

> 独立提交、独立回滚点。只做收益公式与绑金口径，**不碰掉落池**（池子在 Stage 2）。

### 2.9.1 一句结论

单杀经验 = `MonsterData.exp` **原值**，与玩家等级、怪等级都无关；单杀绑金 = **1**。
野外击杀与托管 `S2C_406/407` 走的是**同一个结算结果**（不是两套公式），e2e 用真帧钉住了这件事。

### 2.9.2 改了什么

| 文件 | 改动 |
| --- | --- |
| `server/src/progress.ts` | `expGain` 删掉 `Math.min(2, Math.max(0.25, 1 + diff/15))`，直接返回 `Math.max(1, Math.round(baseExp))`。**两头都删**：0.25 的惩罚与 2 倍的越级加成同样没有官服证据（见 §2.2），留下的效果是「收益只由怪决定」 |
| `tools/fit-config.py` | 新增 `MONEY_PER_KILL = 1`；`fit_drops` 不再用 `exp` 派生 money（`[max(1,exp), exp*3]` → `[1,1]`）；`validate()` 增加 ① `default` 池的 tempId 校验（**以前只校验 byMonster，而 default 恰是未单列怪的唯一出口**）② 全表 money 必须是 `[1,1]`；新增 `--verify` 漂移门禁 |
| `tools/config-fit-baseline.json` | `drops.default.money` `[3,9]` → **`[1,1]`**（这是 tracked 的输入源，见 §2.9.3） |
| `server/src/index.ts` | `moneyCap` 的注释改写：护栏**保留但已不触发**（`10+lv*3` 最小 13 > 1），并说明留着是为了挡「将来有人把某只怪写成高额固定值」 |
| `server/src/drops.ts` | 头注释：「按分级自拟」的表述修正 + 声明该文件由 `fit-config.py` 生成、禁止手改磁盘 |
| `tools/check-killreward.mjs`（新增） | 21 项离线断言 + 8 项 e2e：`expGain` 等级无关性、drops 全表 money、池子/lootId 的 id 合法性、406 同源（静态 + 真帧） |
| `tools/run-killreward-e2e.sh`（新增） | 隔离服（:9332）+ 真杀两只 `Mb1003001`（lv1 一刀 → 12；lv20 托管态一刀 → 12） |
| `tools/acceptance.sh` | 注册 `killreward_unit` / `killreward_e2e` / `configfit` 三项 |

### 2.9.3 「配置文件是不是 git 孤本」的核查结论：**没有入库，但比入库更严**

先给事实，再给选择：

- `server/data/` **整体**在 `.gitignore:9`，从第一个 P1 提交 `aac416e` 起就是这样，`drops.json` 从未被跟踪；
- 但它**不是孤本**：`drops.json` 等 5 个 json 全部由 `python3 tools/fit-config.py` 从 **tracked 的**
  `tools/config-fit-baseline.json` + `server/data/config/*.txt`（v115 表，由 tracked 的 `tools/extract-cache-tables.py` 提取）
  生成。本轮实测：**重新生成的 5 个文件与磁盘逐字节相同**（`boxes/fuben/drops/spawns/auction` 全 IDENTICAL）。
- `server/data/` 里唯一不可复现的是 `world.json`（玩家存档），它必须永远留在 git 外。

所以本轮**没有**去改 `.gitignore` 把 `drops.json` 塞进 git（那会推翻 `docs/config-fit-m2.md` 里
「工具+基线+报告入库、产物复现」的既有约定，并制造双份真相），而是：

1. 把数值改动做进 **tracked 的基线**（`config-fit-baseline.json` 的 diff 就是这次经济改动的 review 面）；
2. 新增 `--verify` 漂移门禁并进 acceptance（`configfit`）：断言磁盘上的 5 个 json **逐字节等于**可复现结果。
   手改磁盘、回滚基线、忘了重跑工具 —— 三种情况都会被当场判红。

> 判断依据：**「能不能重建」比「在不在 git 里」更本质**。入库只保证「有一份副本」，
> 门禁保证「唯有一份真相」。前者防丢失，后者防漂移；这轮两个都拿到了，代价是 0 行 `.gitignore` 改动。

### 2.9.4 绑金为什么改成**全表** 1，而不是只改 `default`

原计划只写 `default.money [3,9] → [1,1]`，因为两只实测怪都不在 `byMonster` 里。但那样会留下一个自相矛盾的表：

| 事实 | 数值 |
| --- | --- |
| 官服 `Mb1003025` lv4（表内 exp 6） | 绑金/杀 **1.0139 / 1.009** |
| 官服 `Mb1003001` lv9（表内 exp 12） | 绑金/杀 **1.0115 / 1.0111** |
| 经验差 **2 倍**，绑金差 **0.4%**（噪声量级） | ⇒ 官服的钱**不按经验/等级派生** |
| 我方剩余 69 条 `byMonster`（旧拟合） | **3 ~ 24771** 绑金/杀（高等级怪就是 `[8257,24771]`；`moneyCap` 封到 10+3lv） |

只改 `default` = 让「未单列的怪给 1、单列的怪给几百」并存。既然 `exp → money` 这条派生链本身就是 M2 的
自拟拟合、且已被两个不同等级的样本直接否证，就把整条链废弃（`MONEY_PER_KILL`），**用一个口径覆盖全表**。

**这不是「拿 2 只怪覆盖表」**（红线）：没有为某只怪写任何常数，改的是**公式**（钱不再来自 exp），
2 只怪只是提供了「钱与等级无关」这一条否证。反过来说，`byMonster` 的旧值**从来就没有任何官服样本**，
它们才是无证据的那一侧。

> **r316 Stage 2 补注（拍板 ⑭）**：`byMonster` 旧 3~24771 的来源查清了——`fit-config.py` 旧逻辑
> `money=[max(1,exp), max(2,exp*3)]`，即按 `MonsterData.exp` 的**纯公式拟合**，没有任何 BOSS/高阶怪
> 机制证据（四样本反而证明官服的钱与等级无关）。维持 1/杀现状；**高阶怪/BOSS 绑金待后续高阶录包标定**。

### 2.9.5 已知边界（如实记账）

1. **对官服 Δ = −1**：官服发「表值+1」（13 / 7），我方发**表值原值**（12 / 6）。按拍板 ① 不写覆盖表，判据定为
   `exp/杀 == MonsterData.exp`（对表值 Δ=0），**不是**对官服 Δ=0。
2. **越级加成也一并去掉**：`min(2, …)` 的上限同样无证据。后果是打高级怪不再有额外收益 —— 这是有意的行为变更，
   不是遗漏。
3. **绑金收紧是真实的经济变更**：低等级怪从 3~9 降到 1/杀，`byMonster` 的怪从数百降到 1。回滚点 = 单个 commit。
4. **`Mb1003025` 的 lv4 口径只有 unit 覆盖**：它在 m1003 的 (119,7)，不在登录点 AOI 帧里（实测 AOI 只有 5 种 tId，
   含 `Mb1003001`×20、不含 `Mb1003025`），e2e 用 `Mb1003001` 的 lv1 / lv20 两个方向覆盖「无越级加成 / 无低级惩罚」，
   lv4 那一档由 `expGain(20,4,6)===6` 的纯函数断言兜住。
5. **`moneyCap` 变成死代码路径**：保留为护栏。money 恒 1，而 cap 最小 13 ⇒ 结构性不可能触发；
   真触发会打 `DROP money clamp` 日志，便于日后有人改表时立刻发现。

### 2.9.6 托管 406/407 同源（用户点名要核的那条）

结构上早就是同源：`index.ts` 的击杀结算算出 `gain` 与 `roll.money`，`S2C_111/18` 用它们，
`tuoguanKillReport(ctx, m.tId, gain, roll.money, roll.items)` 也用它们 —— 全仓**只有 1 个调用点**，
且 `expGain` 在 `index.ts` 里**只有 1 处调用**（两条都进了 `killreward_unit` 的静态断言，防止将来被拆成两套）。

e2e 真帧（`:9332` 隔离服，lv20 托管态一刀杀 `Mb1003001`）：

```
[lv1]      monsterExp=12 money=1 406=""                                        ← 未托管严格不发 406
[lv20 托管] monsterExp=12 money=1 406="13:13:46@Mb1003001@10010,12;10002,1"
           407 logtj = {"money":1,"exp":12,"monsterNum":1,...}
```

即：111 的 `monsterExp`、18 的 `money`、406 的 `10010,12;10002,1`、407 的 `logtj` 是**同一个 12 与 1**。

### 2.9.7 给 Stage 2 的硬约束（已机械化，不靠自觉）

> **所有进入掉落池、或由 `MonsterData.lootId` 解析出的物品 ID，必须存在于当前 `ItemData ∪ EquipsData`。**

这条已经在**两条路径**上钉住：

1. `tools/fit-config.py` 的 `validate()`：`byMonster` 池 + **`default` 池**（本轮补上，之前是漏的）逐条查 `tempId ∈ ITEM`；
2. `tools/check-killreward.mjs --unit`：实测覆盖 drops 表全部 **139** 个池内 tempId + `MonsterData.lootId` 内嵌的
   **496** 个 id，全部命中（`Mb1003001 → monster_1_I0110108`、`Mb1003025 → monster_1_I0110101` 均可解析且在表内）。

**但要说清它的边界**：这条是**必要非充分**。它防的是「掉出客户端查不到的空道具」，
不保证「掉出的是官服同款」——`ItemData` 仍滞后 v115（我方 3648 / v115 4370，见 §2.8.5），
所以 Stage 2 若要从 v115 新引入 item，必须先补表再进池，否则门禁会（正确地）判红。

---

## 二·补3 Stage 2：掉落池官服标定 + 装备实例（已实施）

> 独立提交、独立回滚点。只做掉落池与装备实例，**不碰收益公式**（Stage 1 已定）与**不碰穿戴战斗聚合**（combatstat 保持 r267 口径）。

### 2.10.1 一句结论

野外掉落从「自拟 0.85×[1,2] 硬肉干」切换为**官服四样本逐 tempId 实测池**（两只实测怪 19 件/池、
期望件数 0.306/0.396 落在官服带内）；装备掉落不再是零属性空壳——击杀时按官服实例口径掷
`itemLv=怪等级 + main + specific×2 + app×2 + zhanli`，拾取入包 S2C_10 带全套 28 键实例字段、
不堆叠；藏品卡拾取照常触发 S2C_90 数量增量。

### 2.10.2 官服掉落池证据（本阶段新增取证）

四样本合并 **7898 杀**，用 `official-kill-stats.mjs --json` 按**每怪**聚合（s1+1948=2831 杀
Mb1003001 / 1902+relogin=5067 杀 Mb1003025）：

| | Mb1003001（111 口径） | Mb1003025（406 口径） |
| --- | --- | --- |
| 期望件数/杀 | **0.3058** | **0.3954** |
| 黑铁残片 I0020004 | 0.0456 | 0.0406 |
| 藏品卡（lootId 尾缀） | I0110108 **0.0155** | I0110101 **0.0096** |
| 蓝水晶 I0030012 | 0.0007 | 0.0006 |
| F01 新兵 8 件（各件） | 0.018~0.028（合计 0.221） | 0.026~0.035（合计 0.241） |
| F02 新兵 8 件（各件） | 0.005~0.011（合计 0.055） | 0.010~0.016（合计 0.104） |

两池**完全同构**：同样 19 件、只有卡尾缀不同、各件 ±0.01 抖动。生成常量固化在
`tools/fit-config.py`（`OFFICIAL_POOL_MB1003001/25`），每杀期望经 `validate()` 机械钉在
**[0.28, 0.42]**（acceptance 判据）。

**掉落件数分布**（1902 的 406 逐帧段数）：0 件 61.6% / 1 件 37.0% / 2 件 1.4%；两件组合全部是
「材料|卡 + 装备」，从无装备+装备。二项校验：`p(材料 0.046)×p(装备 0.259) ≈ 1.2%` 与 1.4% 吻合
⇒ 材料与装备是**两个独立来源**。当前实现以「每件独立掷 + count 恒 1」近似（P(≥1) = 1-∏(1-chance)
与官服期望一致），1.4% 双件尾损失记边界 ④。

### 2.10.3 装备实例模型（补上「第 214 轮模型没有写入方」的缺口）

官服拾取帧（s1 全部 23+25 件 addList）实测形状：

| 字段 | 官服实测 | 我方实现 |
| --- | --- | --- |
| `itemLv` | **8~9（≈怪等级）**，模板表恒 1 | `rollDrops(tId, 怪lv)` → `ctx.drops` 带 `itemLv`，拾取写进 `ItemRecord`（1/32 概率 -1，对齐官服 22/23 样本） |
| `mainAttr` | 1~2 条恒定无抖动：防具 `defenseVal=41`（8/8）、杖 `min/max=60/90` | `4.55×lv` / `6.67×lv` / `10×lv`（lv9 精确命中 41 / 60 / 90） |
| `specificAttr` | **恒 2 条**：naiLi 11~21 / zhiLi 8~15，比值 0.6/0.4 | 槽位总值表 ×0.6/0.4 分值（披风 12/8、胸 21/13 与官服逐件一致） |
| `appAttr` | **恒 2 条**：8~19（F02 池 4~8 名中取 2） | 池内取 2 个不同名，总值 ≈ specific 总值（官服比值 0.95~1.04） |
| `zhanli` | 29~51 随槽位 | 六槽位最小二乘：`main×0.01 + spec×1.146 + app×0.252 + lv×0.201`——**六件全部命中 ±3**（披风 29/官服 30、胸 47/50、杖 45/48、靴 36/37、手 34/36.5、腕 29/30） |
| 不堆叠 | 每次 addList 独立行、`count=1`、uuid 独立 | 拾取路径每件独立 `ItemRecord`（e2e 断言 uuid 全唯一） |

槽位基准表按 `EquipsData.equipType1`（背部/胸部/…/双手）查表驱动；F01（quality 1）在
EquipRandomData **没有 app 池** → `appAttr=[]`（官服无 F01 拾取样本，按表驱动，记边界）。
属性名/权重全部来自 `EquipRandomData` 真实驱动，**没有发明任何属性名**。

写入方：`equiprandom.rollEquipInstance(tempId, monLv, seed?)`（只对 `random=1` 装备生效，
固定属性装备返回 `null` 保持原行为）→ `rollDrops` 在击杀时掷好 → `ctx.drops` 带实例 →
拾取 55 handler 落进 `ItemRecord` → `bagItemInfoOf` 优先读实例（`zhanli` 新增实例优先级）。
**GM addDrop / wearEquip 夹具路径不变**（回放稳定性优先）。

### 2.10.4 落点与已知边界（如实记账）

1. **精确池只覆盖 2 只实测怪**（拍板 ③）：`Mb1003001`/`Mb1003025` 在 `drops.json` 有 19 件精确池。
   ⚠ 这两只**不在 spawns.json**（官服实例怪，AOI 重放刷出），所以精确池按怪表生成、不依赖刷怪点。
2. **其他 monster_* 怪 = tier 外推池**（46 只）：材料 0.045 + **自己 lootId 的卡尾缀**（拍板 ③
   「lootId 尾缀映射」）+ 蓝水晶 0.0007 + 16 件新兵装备（tier 权重从官服 tier1 实测值向上外推，
   单怪期望 0.35~0.42）。**装备系只标定了 tier1**——tier5+ 该掉哪个装备族无样本，本阶段沿用
   新兵系并明记自拟；高阶装备族待后续高阶录包标定。
3. **空 lootId / boss_ / TbcMonster_ 怪（23 只）保持旧生成**（0.85×[1,2] 稳定抽取 2 件自拟池）：
   无官服样本可标定，`default` 兜底收敛到 0.35×[1,1]（硬肉干在官服 7898 杀里 **0 次出现**，但它是
   任务链/宝箱的自拟素材，兜底池保留）；这 23 只怪的掉落仍属自拟边界。
4. **双件掉落未复刻**：官服 1.4% 的杀会出现「材料+装备」两件，我方每杀最多 1 件（每件独立掷的
   期望与官服一致）。要复刻需把池拆成双来源 schema，收益是 1.4% 尾部保真——不值得动 schema。
5. **穿戴战斗聚合不变**：`combatstat.ts` 仍按 r267 口径（random=1 装备用本地设计值 + itemLv）。
   装备实例属性目前是**展示层**（背包/拾取 tips / 406 文案 / zhanli）；把实例属性接入穿戴战斗
   会改 hurt 分布 → 影响官服回放 parity 门禁，留到有独立拍板的阶段。
6. **回放夹具路径不变**：`addDrop` 注入的官服掉落没有实例属性（拾取回落配置表）——回放 parity
   门禁不比对 S2C_10 内容（已核：只查消息面 + 111/13/17 结构），官服-我方 10 帧内容差异本就存在。
7. **篝火 572 联动**：`I0020004` 现在真实掉落（4.1~4.6%/杀），`WILD_BONFIRE_DROP_SKILLS` 的
   30000 计数开始按官服频率推进——这正是 r312 按官服实现的口径，非回归。
8. **绑金溯源补注**（拍板 ⑭）：`byMonster` 旧 3~24771 绑金是 M2 按 `exp` 的无证拟合（见
   `fit-config.py` 头注释），无 BOSS/高阶机制证据 → 维持 1/杀；**高阶怪/BOSS 绑金待后续高阶
   录包标定**。

### 2.10.5 改动文件与门禁

| 文件 | 改动 |
| --- | --- |
| `tools/fit-config.py` | `OFFICIAL_POOL_MB1003001/25` 精确池常量 + `TIER_EQUIP_WEIGHTS` 外推表 + `fit_drops` 重写（精确/tier/legacy 三分支）+ `validate()` 新增：精确怪 count 恒 [1,1]、chance∈(0,1]、期望 ∈ [0.28,0.42] |
| `tools/config-fit-baseline.json` | `drops.default.pool` 0.85×[1,2] → **0.35×[1,1]**（唯一改的基线值；byMonster 全部由工具生成） |
| `server/src/drops.ts` | `rollDrops(tId, monLv)`：每件独立掷 + 装备掉落掷实例（`rollEquipInstance`），`DropResult.items` 带 `itemLv/random` |
| `server/src/equiprandom.ts` | 新增 `rollEquipInstance`（槽位基准表 + 官服 zhanli 公式）+ `pairFrom`；import `getEquip` |
| `server/src/equips.ts` | `EquipDef` 补 `equipType1` 解析（槽位表键） |
| `server/src/store.ts` | `ItemRecord.random` 补 `zhanli?` |
| `server/src/index.ts` | `ctx.drops` 类型扩展 `itemLv/random`；击杀写入；拾取 55 装备分支落实例；`bagItemInfoOf` zhanli 实例优先 |
| `tools/check-droploot.mjs`（新增） | unit 36 项：池结构/带宽/id 合法/tier 卡映射/default 收敛/lootId 硬约束/MC 12 万杀（items-per-kill 带宽 + count + money + 装备卡都真掉）/实例六槽位校准/确定性；e2e 27 项：真杀 20 次 → S2C_18 ⊆ 官服族 → 406 同源 → S2C_10 实例 28 键 → 不堆叠 → S2C_90 |
| `tools/run-droploot-e2e.sh`（新增） | 隔离服 :9338 + world 副本，打印 `DROPLOOT_GREEN` |
| `tools/acceptance.sh` | 注册 `droploot_unit` / `droploot_e2e`（总项数 166→168） |

**e2e 实录**（:9338 隔离服，lv20 托管态真杀 20 只 Mb1003001）：掉落率 6/20（带宽内）、money 恒 1、
406 串 `10010,12;10002,1;I0020004,1;F02000005,1` 与 S2C_18 逐件同源；拾取 F01000005 得
`main [min 60, max 90]` + `spec [naiLi 19, zhiLi 13]` + `itemLv 9` + `zhanli 40`（官服 F02 杖 48，
F01 无 app 池故低 8，表驱动）+ 28 键无缺字段 + uuid 全唯一。

### 2.10.6 一句话验收结论

**官服实测的两只怪，掉什么、掉多常，都按四样本逐件标定**（0.306/0.396 ∈ [0.28,0.42]、count 恒 1、
money 恒 1）；装备掉落从零属性空壳变为官服口径实例（itemLv=怪等级、六槽位 zhanli 全命中）；
藏品卡链路 S2C_90 不断且量级对齐；全程走 baseline+工具+漂移门禁，20 件池内道具全部在表。

---

## 三、Stage 2–4 实施计划

### Stage 1 — 野外收益公式（经验 + 绑金）✅ 已实施

见 **§二·补2**（`2.9.1 ~ 2.9.7`）。一句话：`expGain` 改为表值原值（与等级无关）、绑金全表 `1/杀`、
托管 406/407 与野外结算同源，新增 `killreward_unit`(21) / `killreward_e2e`(8) / `configfit`(漂移) 三项门禁。

### Stage 2 — 掉落表（池子 + 兜底）✅ 已实施

见 **§二·补3**（`2.10.1 ~ 2.10.6`）。一句话：两只实测怪按四样本逐 tempId 精确池（0.306/0.396 ∈
[0.28,0.42]、count 恒 1）；其余 monster_* 怪走 tier 外推池 + 自己 lootId 卡尾缀；default 收敛
0.35×[1,1]；装备掉落掷官服口径实例（itemLv=怪lv / main / specific×2 / app×2 / zhanli 六槽位校准）；
藏品卡 S2C_90 联动 e2e 核实。新增 `droploot_unit`(36) / `droploot_e2e`(27) 两项门禁（总 168）。

### Stage 3 — 面板差异（941 / 699）✅ 已实施

> **721 / 722 已提前到 Stage 0.5 独立完成并提交**（见 §二·补）。本节完成 941 / 699，提交 `13906d6`。

| 项 | 改动 | 判据 |
| --- | --- | --- |
| **941** | `hjx.ts` 新增 `hjParseStr2List` 并在 `hjBoxConst()` 补读 `offlineItemRate`；`mainmanager.ts` 的 `dreamPanelPayload()` 直接复用 `hjBoxConst()` 真实驱动 `items`/`profitPreview`（保留 `HuanjingConst` 原始值 `'0'`，不硬编码拟合 `'0.0'`） | 官服 941 字段全齐（`items[0..1]`、`profitPreview[0..1]`），四样本 `compare-official` 零差异；MuMu 实机 `HuanJingBoxDlg` 渲染 2 格奖励（绑金 2000 / 精造石 50）+ 2 行预览（0.00/时）无报错 |
| **699** | 新增 `tools/sync-huanhua-tables.py`（可复现脚本，含 `--dry-run`/`--verify`）：`SpecialHuanhuaData.txt` 整表同步 v115 的 14 行（补齐 `1000112` 神龙尊者、`1000113` 魂蔷薇及 4 行 `vocation` 放宽），`ItemData.txt` 仅追加引用的 `I0140213`/`I0140214`（3649→3651，不整表同步 `ItemData`）；`fit-report.json` 更新 `8428→8430` | `699` 下发 14 行且全部解锁/展示道具在 `ItemData` 内；`check-qshuanhua`（40/40 unit、22/22 e2e）、`check-fubenpush`（50/50 unit）全绿；MuMu 特殊幻化面板 14 格渲染完整无报错 |

**699 的探针同步**：已同步 `check-qshuanhua.mjs`（12→14 断言、补 `1000112/1000113` 与 `ItemData` 全引用校验，动态按 `hero.lv` 计算 698 费用）及 `check-fubenpush.mjs:33`（`ItemData 3649→3651`）。

### Stage 4 — 门禁与封版 ✅ 已实施

- 回放四样本 `OFFICIAL_REPLAY_GREEN`：`20261124-s1`（`1..49283` 全段，actors **89.0%**）、`20261124-1948`（`1..3000`，actors **92.9%**）、`20261123-1920-relogin`（`17694..18575`，actors **99.9%**）、`20261123-1902`（`48163..52000` 托管夹具，actors **98.7%**）四样本 `fail=0`，且 `721 / 941 / 699 / 504 / 1336 / 1337 / 1338 / 406 / 407` **全部不在 `compare-official` 缺号与字段差异清单**；
- 全量 `bash tools/acceptance.sh` **168/168 `ACCEPTANCE_ALL_GREEN`**（HOT `:9100` + OLD `:19100` 全新起服、独立世界副本）；
- 真机冒烟（MuMu `192.168.1.223:5555` / 隔离服 `:9100`）：特殊幻化 14 格、幻境宝箱 941（2 格奖励 + 2 行预览）、托管开/停（`366,1076` 命中）与 `经验+6 / 绑金+1`、野外 `m1003` 新兵装备 `F01/F02` 掉落入包 `S2C_10`（11 件带 `itemLv`/`mainAttr`/`specificAttr`/`appAttr`/`zhanli` 且 `count=1`）全部实证通过；
- 文档：`docs/HANDOVER-20261201.md` 落盘 + 本文件转「已实施」封版，明确记录留待后续拍板的边界（穿戴战斗聚合 / 双件掉落尾 / 高阶怪绑金与装备族 / 整表同步 ItemData 等）。

---

## 四、验收总表

| Stage | 判据 | 复跑命令 |
| --- | --- | --- |
| **0** ✅ | 单变量对照 2/2 vs 0/2；`+1` 无机制证据；699 档位 B；721 命名空间 0/17 重叠 | `tools/official-kill-stats.mjs`（已固化） |
| **0.5** ✅ | 721 载荷与官服**逐字段相同**（50 行 × 4 int，14/14）；真机「团本」不再关面板且三页签无回归；326/337/339 零污染；全量 163/163 全绿 | `node --experimental-strip-types tools/check-teamfuben721.mjs` |
| **1** ✅ | `exp/杀 == MonsterData.exp`（lv1/lv20 同值 12，与等级无关）；`绑金/杀 == 1`；406/407 与野外结算同源；全量 **166/166** 全绿 | `bash tools/run-killreward-e2e.sh` / `python3 tools/fit-config.py --verify` |
| **2** ✅ | `期望件数/杀` ∈ **[0.28,0.42]**（官服 0.306/0.396，MC 12 万杀 + e2e 20 杀双口径）；`count` 恒 1；装备实例 28 键不缺字段、不堆叠、zhanli 六槽位命中；`droploot` 36+27 全绿 | `bash tools/run-droploot-e2e.sh` |
| **3** ✅ | 941 由 `HuanjingConst` 真实驱动（2 格奖励 + 2 行预览）；699 同步 v115 14 行 + `I0140213/I0140214`；探针/协议兼容/配置漂移/快速回放全绿 | `python3 tools/sync-huanhua-tables.py --src /workspace/.tmp/v115-tables --verify` / `node --experimental-strip-types tools/check-qshuanhua.mjs --unit` / `node --experimental-strip-types tools/check-hjx.mjs --unit` |
| **4** ✅ | 四样本对拍 `721/941/699` 零差异；MuMu 实机面板与掉落正常；`ACCEPTANCE_ALL_GREEN` **168/168**（原 162 + `teamfuben721` + `killreward_unit/e2e` + `configfit` + `droploot_unit/e2e`） | `bash tools/acceptance.sh` |

---

## 五、决策记录（2026-12-01 拍板）

| # | 决策 | 结论 |
| --- | --- | --- |
| ① | 经验口径 | **不写 2 只怪覆盖表**。查 `S2C_11/112` 无加成机制证据 ⇒ 去掉 `progress.ts` 的 0.25 惩罚、按表值原值发，`+1` 记边界 |
| ② | 绑金 `6→1` | 接受，对齐官服真实产出与托管速率口径；改码前核查经济/商店/背包探针（已核，无假红） |
| ③ | 掉落表 | 只对 2 只实测怪精确标定；`default.pool` 的 `0.85×1~2` 收敛到 ~0.35×1，未测怪优先走 `lootId` |
| ④ | `S2C_699` | 先核后定 ⇒ 已核为档位 B（不崩）且属**配置陈旧**（非存档差）⇒ **本轮做**，整表 14 行 |
| ⑤ | 文档与节奏 | 方案落盘 → Stage 0 提交 → 汇报 → 批准后进 Stage 1 |

**2026-12-01 第二次拍板（排期）**

| # | 决策 | 结论 |
| --- | --- | --- |
| ⑥ | Stage 0.5 插队 | **721 单独提前做、独立提交、独立回滚点**（采纳「Stage 0.5」建议）；收益与掉落仍留在 r316 内，不顺延 r317 |
| ⑦ | 表同步纪律 | `FubenConfig` 23 行 / `TuanBenCengData` 90 行**严格从 `client-hot` v115 提取，不手编**；`teamFubenIds()` 与 `fubenIds()` **严格隔离**，不得污染 326/337/339、单人副本、大秘境探针 |
| ⑧ | 字段口径 | `challengeCount` / `mainType` / 层数据标志按真实数据驱动；`intValue2` **保持 0 并在注释标注 inferred**，不做无证据推测 |
| ⑨ | 双验收 | 先跑相关单测 + 协议兼容门禁 + 副本探针，再上真机复验「团本不闪关 / 章节层数正常 / 副本·大秘境无回归」 |

**2026-12-01 第三次拍板（Stage 1 执行约束）**

| # | 决策 | 结论 |
| --- | --- | --- |
| ⑩ | 经验口径 | 去掉 `progress.ts` 的 0.25 惩罚，**统一按表值原值**；接受对官服 Δ=−1，**不写 2 只怪覆盖表**；同时确认不影响越级打怪/升级链路 |
| ⑪ | 托管联动 | 野外击杀与托管 `S2C_406/407` 必须**同一套收益口径**；改前先查经济/背包/托管/回放探针，区分「真回归」与「旧高产出断言」 |
| ⑫ | 文件边界 | 核实改动的配置（如 `drops.json`）**不是 `.gitignore` 落盘孤本**；结论见 §2.9.3（改为「基线 + 漂移门禁」而非入库） |
| ⑬ | Stage 2 硬约束 | 进池或由 `lootId` 解析出的 item 必须存在于当前 `ItemData`，**禁止掉出缺表物品**（已机械化为两道门禁，见 §2.9.7） |

**2026-12-01 第四次拍板（Stage 2 执行约束）**

| # | 决策 | 结论 |
| --- | --- | --- |
| ⑭ | byMonster 绑金溯源 | 原 `byMonster` 3~24771 是 M2 按 `MonsterData.exp` 的**无证拟合**（`[max(1,exp), exp*3]`，无 BOSS/高阶机制证据，四样本已证钱与等级无关）→ 维持 1/杀，**高阶怪/BOSS 绑金待后续高阶录包标定**（补注 §2.9.4） |
| ⑮ | 装备掉落实测 | F01/F02 + 黑铁残片 + lootId 卡进池后，**端到端实测** S2C_18 → S2C_10（实例字段全套、不堆叠）→ 406/407；不得触发序列化缺字段或背包探针回归 |
| ⑯ | 藏品卡联动 | `S2C_90` 数量增量随拾取触发，官服量级 s1 x22（1391 杀）/ 1902 x3；卡 chance 用官服实测（0.0155/0.0096），拾取链路已核（e2e） |
| ⑰ | 配置边界 | 池子改动**全部走 baseline + fit-config.py**，`--verify` + `ItemData∪EquipsData` 门禁全绿；官服掉落物**全部 20 件已在表内**，无需补表；缺表物先记证不进池 |

**Stage 0 交付**：本文 + `tools/official-kill-stats.mjs`（只读工具）。
**Stage 0.5 交付**：§二·补 + 三张 v115 表 + `server/src/{fubenflow,index,fubenpush}.ts` 改动 + `tools/check-teamfuben721.mjs`（官服对拍门禁）。
**Stage 1 交付**：§二·补2 + `server/src/{progress,index,drops}.ts` 改动 + `tools/config-fit-baseline.json`（`[3,9]→[1,1]`）+ `tools/fit-config.py`（`MONEY_PER_KILL` / `default` 池校验 / `--verify`）+ `tools/check-killreward.mjs` + `tools/run-killreward-e2e.sh` + acceptance 3 项。
**Stage 2 交付**：§二·补3 + `server/src/{drops,equiprandom,equips,store,index}.ts` 改动 + `tools/fit-config.py`（精确/外推池）+ `tools/config-fit-baseline.json` + `tools/check-droploot.mjs` + `tools/run-droploot-e2e.sh` + acceptance 2 项（166→168）。
**Stage 3 交付**：`server/src/{hjx,mainmanager,qshuanhua}.ts` 改动 + `tools/sync-huanhua-tables.py`（v115 `SpecialHuanhuaData` 14 行 + `ItemData` 仅补 `I0140213/I0140214`）+ `tools/{check-qshuanhua,check-hjx,check-mainmanager,check-fubenpush}.mjs` + `tools/fit-report.json`。
**Stage 4 交付**：四样本回放对拍 + MuMu ADB 实机复核 + 全量 `acceptance.sh` 168/168 全绿 + `docs/HANDOVER-20261201.md` + 本文封版。
