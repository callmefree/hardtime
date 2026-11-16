# 半周年活动 HalfYear（HOT 表 1311–1330 二十号）

第 101 轮落地。配置表 17 张全部是官方原表（HalfYearSignedData / SignedAwardData / PassData / ExchangeData / Gift1Data / Gift2Data / ZhuanPanData / ZhuanPanPrizeData / ConstData / CangPinRewardData 等），服务端 `server/src/halfyear.ts` 负责解析与状态推进，`server/src/index.ts` 负责 20 个消息号。

三套换皮活动（愚人节 apr / 半周年 hy / 十一活动 eve）原本共用 `server/src/activities.ts` 的只读结构桩；第 101 轮把 **半周年这一套**换成了真实实现（落存档、可领取），apr / eve 仍是桩。

## 消息表

| id | 方向 | 请求类型 | 响应类型 | 服务端语义 |
| --- | --- | --- | --- | --- |
| 1311 | C2S | 无 | QDInfo | 签到面板：`awards[]={qdIndex:day,state}`，state 3 已领 / 2 今天可领 / 6 漏签可补 / 1 未开放；`leiJiAwards[]={id,state}` 是累计 4 档 |
| 1312 | C2S | IntStrMsg | IntStrs | `strValue` = 档位 id、`intValue` 0 = 每日档（SignedData）/ 1 = 累计档（SignedAwardData）；回 `{id:档位, strs:已领 id}`，失败也回真 strs |
| 1313 | C2S | 无 | FundInfo | 战令：`list[]={it1:id,it2:免费档状态,it3:付费档状态}`，0 未达 / 1 可领 / 2 已领；`status` 1 = 已购进阶 |
| 1314 | C2S | Int2Msg | IntStrs | 领战令：只看 `it2`（0 免费 / 1 付费），取**第一条达标未领**的档位，回 `strs=[档位 id]` |
| 1315 | C2S | IntMsg | IntStrMsgList | 礼包：`it` 0 = Gift1Data、1 = Gift2Data；`list[]={strValue:id,intValue:已购次数}` |
| 1316 | C2S | IntStrMsg | IntMsg | 领免费礼包（只用 `intValue` 选组、`strValue` 选档），回 `it` = 领取后已购次数 |
| 1317 | C2S | 无 | NewYearInfo | 兑换：`huodongdata[]={strValue:id,intValue:已换次数}`、`ydcount` 今日已换、`ydAllcount` 背包庆典币实时数 |
| 1318 | C2S | IntStrMsg | 无 resp | 兑换结算：`intValue` 数量、`strValue` 档位；校验限购 / 每日上限 / 币量，只回空 ack 帧 |
| 1319 | C2S | 无 | IntMsg | 版本号兜底（客户端没有调用点），与 1330 同口径回 `{it:999}` |
| 1320 | C2S | 无 | ZhuanPanInfo | 翻牌盘面：`prize.list[]={intValue:pos,strValue:奖励 id}`、`bigRewardId`、`curLun` |
| 1321 | C2S | 无 | IntStrMsgList | 大奖档：`list[]={strValue:大奖 id,intValue:已获得次数}` |
| 1322 | C2S | IdMsg | IdMsg | 选大奖：`str` = 大奖 id，需 `lun<=curLun` 且累计翻牌数 >= `minCount` |
| 1323 | C2S | 无 | IntMsg | 重置一轮：清空牌面、`lun+1`、保留大奖选择，回新轮次 |
| 1324 | C2S | IntMsg | IdMsg | 翻一格：`it` = pos(1..35)，扣 1 张 I0120046，回奖励 id；`'18'` = 大奖格，同时推 S2C_44 |
| 1325 | C2S | 无 | Accepttask | 藏品积分档位（结构桩，客户端没有调用点） |
| 1326 | C2S | IntStrMsg | IntStrMsg | 任务奖励回显（结构桩，客户端没有调用点） |
| 1327 | C2S | 无 | RobotAccepttask | 源晶任务（第 85 轮既有桩，本轮未动） |
| 1328 | C2S | 无 | FundInfo | 战令刷新：客户端只借它触发 1313 重取，载荷与 1313 同源 |
| 1329 | C2S | 无 | IntMsg | 活动开关：`{it:1}`，HalfYearManager 只有收到 1 才 initData |
| 1330 | C2S | 无 | IntMsg | 版本号（第 85 轮既有桩） |

## 三条载荷不变量

1. **所有 `hdEndTime` 都是毫秒字符串**：QDInfo / FundInfo / IntStrMsgList / NewYearInfo / ZhuanPanInfo 的该字段在 proto 里是 `string`，客户端统一 `Number(hdEndTime)` 当毫秒。写成数字会被 protobuf 校验拒绝，整帧丢失。
2. **1312 的 IntStrs.id 是档位而不是成功标志**：客户端 `getPanelReward` 用 `0==e.id ? HalfYearSignedData : HalfYearSignedAwardData` 选表，再遍历 `e.strs` 反查道具。所以领累计档必须回 `id:1`，领每日档必须回 `id:0`，且失败时也要回真实 strs（客户端拿它重绘）。
3. **战令只发档位 id + 两个状态**：1313 的 `it1` 是档位 id（不是序号），`it2`/`it3` 分免费与付费两条赛道。1314 的请求里没有档位 id（客户端只发 `{it1:-1,it2:lane}`），服务端必须自己按 `conditionPara` 升序找第一条达标未领的档，否则客户端会「点了没反应」。

## 客户端调用点

- `HalfYearManager`：`_init` 监听 1329，`it==1` 才 `actIsOpen=true` 并 `initData()`；initData 固定发 1311 / 1313 / 1317 / 1330 / 1881 / 1883 / 1887 / 1315{it:0} / 1315{it:1} / 1327。红点全由回包算（`awards.some(state==2)`、`list[].it2==1`、`ydAllcount>0`）。
- `HalfYearSignedDlg` / `HalfYearSignedView`：点击可领档发 `1312{strValue:id}`；漏签档（state 6）看广告后发 `1312{strValue:id,intValue:0}`；累计档发 `intValue:1`。
- `HalfYearPassDlg`：`getReward` **只发 1314{it1:-1,it2:lane}`**；1314 回包只用来触发重发 1313。
- `HalfYearGiftDlg`：`sendMsgCallBack(1315,{it:type})`；购买回调 `sendMsgCallBack(1316,{intValue:type,strValue:id})`，成功后自己重发 1315。
- `HalfYearExchangeDlg`：`getNewData()` 恒发 1317；免费档 `1318{intValue:buyNum,strValue:id}`，付费档先弹 HalfYearBuyCountDlg 再发同号（`intValue` = 购买数量）。
- `HalfYearPrizeDrawDlg`：进界面发 1320；点牌 `1324{it:pos}`，回 `str` 决定奖励（`'18'` 走大奖分支）；选大奖 `1322{str:id}`；换一轮 `1323` 后**自动再发 1320**。
- `HalfYearSelBigPrizeDlg`：发 1321，用 `changeCount - count` 判「可换/已获得」。

## 存档与幂等

- 存档在 `PlayerRecord.halfyear`（`hyStateOf()` 惰性创建、`hyReset()` 删键）：startAt / signed / days / leiji / passBought / passFree / passPaid / passCount / gift1 / gift2 / ex / exDay / exToday / lun / flipped / bigPrize / won / flips。
- 签到按 `day===days+1` 解锁当天、`day<=days` 视为漏签（可补），领取后 `days=max(days,day)` 并给战令积分 +10。
- 兑换的 `exToday` 按日重置；`flipped` 是 `pos -> 奖励 id` 字典，重复翻同一格直接回原值、不扣票、不重复发奖。
- 大奖的 `won` 跨轮累计（1321 的 `intValue`），`flips` 也是跨轮累计，`1323` 只清 `flipped`。
- 活动窗口读 `activityOpenTimeData.banzhounian_huodong.endtime`（秒），本地已过期时服务端顺延 7 天，避免面板直接关门。

## 诚实边界

- **没有计费**：礼包的人民币档（`currPrice!=0`）一律 code=-1，不产生订单；战令的 `passBought` 只能靠手工存档或后续充值回调置位。
- **1325 / 1326 是结构桩**：藏品积分任务只回结构合法的 `Accepttask`，不推进、不发奖（客户端全仓没有这两号的调用点，全服 grep 只命中 MessageProto 枚举）。
- **翻牌奖励按本地 weight 抽**：普通格从 `HalfYearZhuanPanData` 里 `type==0` 且 `award` 非空的行加权抽，大奖格固定 pos 18；奖品直接进背包，不发邮件。
- **无跨连接共享态**：签到 / 战令 / 礼包 / 兑换 / 翻牌全是 per-player（同角色两条连接才互相看见），排行榜与公会维度不在本族。
- **广告档不播广告**：1312 的 `intValue:0` 只当普通领取。

## 复现

- 单测：`node tools/check-halfyear.mjs --unit`（86 断言，纯 `server/src/halfyear.ts`）
- 端到端：隔离服 `PORT=9106 PROTO_DIR=hot PROTO_DROP_AUDIT=1 WORLD_FILE=/workspace/.tmp/hy101/world.json node --experimental-strip-types server/src/index.ts`，再 `PORT=9106 WORLD_FILE=/workspace/.tmp/hy101/world.json node tools/check-halfyear.mjs`（68 断言，连跑两遍幂等）
- 全量：`bash tools/acceptance.sh`（69 项，含 halfyear / halfyear_unit）
