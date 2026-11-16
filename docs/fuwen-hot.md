# 符文 FuWen（C2S 981–988 / S2C 981–988）

第 96 轮落地。符文是「技能 → 符文组 → 符文（品质 1..4）」三级结构的养成系统：
抽奖拿符文本体与碎片，激活后在技能界面挂载、升级、升阶、突破品质。

## 消息表

| 号 | 请求 | 响应 | 客户端调用点 | 服务端语义 |
| --- | --- | --- | --- | --- |
| 981 | 无 req | `FuWenChouJiangInfo` | `FuwenCallDlg.refresh` | 抽奖页首屏：免费/广告/绑金次数、9 个开放奖池（`prizeList`）、累计抽数里程碑（`leiJiAwards`） |
| 982 | `Int2StrMsg{strValue:prizeId,intValue:十连,intValue2:方式}` | `FuWenChouJiangRes` | `FuwenCallDlg.button_call/button_video/button_gold` | 抽奖：`intValue2` 0 免费 / 1 消耗符文卷(`I0120014`) / 2 广告 / 3 绑金 160·1600；两级加权（`assembly`→`weight`） |
| 983 | `IdMsg{str:skillId}` | `FuWenInfoList` | `SkillInfoDlgUI.showSkillFuwen` | 某技能下全部符文（`FuWenData.skill == skillId`），空技能回空 `list`（客户端会隐藏整块） |
| 984 | `IdMsg{str:fuwenId}` | `FuWenInfo` | `FuwenActivateDlg.button_activate` | 激活：消耗 1 件同 id 本体的道具（`tempId == fuwenId`），需 `playerLv`，成功后 `lv=1` |
| 985 | `IntStrMsg{intValue:0 单件/1 一键, strValue:fuwenId 或 skillId}` | `FuWenInfo` | `FuwenItemInfoDlg.button_upgrade` / `SkillInfoDlgUI.onUpgradeFuWen` | 升级：单件升 1 级（`intValue=0`，str 是 fuwenId）；一键（`intValue=1`，str 是 skillId）逐个升级该技能下所有可升级符文 |
| 986 | `IdMsg{str:fuwenId}` | `FuWenInfo` | `FuwenItemUpDlg（status 5）` | 升阶：`jieji+1`，消耗当前阶行的 `costCount[0]` 个 `FuWenData.costItem[0]` |
| 987 | `IntStrMsg{strValue:fuwenId,intValue:0 启用/1 卸下}` | `FuWenInfo` | `FuwenItemInfoDlg.button_enable` | 启用/卸下；启用时先把同技能其它符文的 `qiYong` 清零（单挂载） |
| 988 | `IdMsg{str:fuwenId}` | `FuWenInfo` | `FuwenItemUpDlg（status 4）` | 突破品质：吃 1 件同 `type`、品质 +1 的本体，切到新 id，保留 `lv`、阶归零 |

## 三条载荷不变量

1. **`FuWenInfo` 的 status/lv/jieji/canUpgrade/qiYong 必须是 number**。proto 里是 int32，传字符串会让 protobufjs `verify` 失败、整帧被丢（`PROTO_DROP`），客户端界面静默不刷新。
2. **失败也要回真值**。984/985/986/987/988 在 code=-1 时仍回该符文的完整 `FuWenInfo`（客户端 `dealMsg_986/988` 只在 code==0 时才关窗，其余分支要用回包重绘）；981/982/983 未登录或参数非法时回结构合法的兜底载荷，不能回 null。
3. **一日一重置的字段只在 `fwStateOf` 里推进**。`free/ad/today` 按 `todayKey()` 判定跨天，读与写都必须先拿 state，否则会把当天的免费次数与今日抽数冲掉。

## status 枚举（客户端 SkillInfoDlgUI 点击分派）

| status | 含义 | 点击后打开的界面 |
| --- | --- | --- |
| 0 | 未拥有，碎片不足 | `FuwenActivateDlg`（激活按钮置灰） |
| 1 | 未拥有，碎片/本体足够 | `FuwenActivateDlg` |
| 2 | 已激活，未挂载 | `FuwenItemInfoDlg` |
| 3 | 已激活，已挂载 | `FuwenItemInfoDlg` |
| 4 | 可突破品质 | `FuwenItemUpDlg`（突破页，发 988） |
| 5 | 可升阶 | `FuwenItemUpDlg`（升阶页，发 986） |

推导顺序：未拥有 → (0 或 1)；已拥有 → 先看突破目标（4），再看升阶行（5），否则 2/3。`canUpgrade` 独立计算（lv < 100 且材料够）。

## 配置表

- `FuWenData`（1080 行）：`skill` 是数值技能 id，`type` 是符文组键，quality 1..4，shard 形如 `IFW010101015,5`，costItem 每 4 行一组。
- `FuWenUpgradeData`（100 行，lv 1..100）：`mainMagicVal` 属性加成、`costCount` 升级材料数。
- `FuWenRankUpData`：主键 = `id + jieji` 字符串拼接；本地配置里**只有 IFW010101014 有升阶行**（0..9 阶）。
- `FuWenChouQuData`（10 行）：`open == '1'` 的 9 行进抽奖列表；第 4 行（chouType/open 皆空）是福利池，不下发。
- `FuWenAwardData`（1080 行）：按 `jiangChiType` 分池、按 weight 加权。
- `FuWenConstData`：freeCount=1、adCount=2、singleCall=1、tenCalls=10、singleGoldCall=160、tenGoldCalls=1600、exchangeItem=I0120014、maxGrade=20,40,60,100。

## 诚实边界

- 抽奖不实现官方保底（baodiType）与轮巡（lunXun）；只按 `assembly/proportion` 两级加权出奖，结果进程内确定性（不落随机种子）。
- `bindDrillCount` 恒 0（本地没有对应货币）；`prizeList` 的 `startTime/endTime` 恒 0（不做开服时间窗）。
- `S2C_989`（登录批量 `SkillFuWenInfoList`）仍未接：登录后要等客户端自己发 983 才会看到符文。
- 突破只校验「背包里有 1 件同 type 更高品质本体」，不做 `tpQuality` 列表的合法性校验；`skillEffect` 战斗加成尚未接入属性系统。

## 复现

regress: 40 passed, 0 failed -> docs/p2-regress.md

pass=59 fail=0 / ACCEPTANCE_ALL_GREEN

探针：`node tools/check-fuwen.mjs --unit`（80 断言，纯逻辑）；`PORT=9106 WORLD_FILE=<world> node tools/check-fuwen.mjs`（43 断言，e2e）。
测试数据：`node /workspace/.tmp/fw96/seed.mjs <world.json>` 会清掉并重种 IFW010101011/012/014 各 200、IFW010101015 3000、I0120014 200。
