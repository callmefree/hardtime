# 新手活动 XinShou（HOT 表 1171–1188 十八号）

第 100 轮落地。配置表 10 张全是官方原表（XinShouActData / SignedData / Task1Data / Task2Data / Gift1Data / Gift2Data / ExchangeData / PrizeData / BigPrizeData），服务端 `server/src/xinshou.ts` 负责解析与状态推进，`server/src/index.ts` 负责 18 个消息号。

## 消息表

| id | 方向 | 请求类型 | 响应类型 | 服务端语义 |
| --- | --- | --- | --- | --- |
| 1171 | C2S | 无 | QDInfo | 签到面板：`awards[]={qdIndex,state}`，state 3 已领 / 2 可领 / 1 未解锁 |
| 1172 | C2S | IntStrMsg | IntStrs | `strValue` = XinShouSignedData.id；按 id 顺序解锁，跳号必失败；成功回 `strs` = 全部已领 id |
| 1173 | C2S | IntMsg | IntStrMsgList | `it` 0 = 扬帆礼包（Gift1Data），1 = 启航礼包（Gift2Data）；`list[]={strValue:礼包 id,intValue:已购次数}` |
| 1174 | C2S | IntStrMsg | IntMsg | 领取免费档：只结 `currPrice==0` 的档，受 `buyNum` 限购；付费档一律 code=-1 |
| 1175 | C2S | 无 | NewYearInfo | 兑换面板：`huodongdata[]={strValue:id,intValue:已换次数}`、`ydcount` 今日次数、`ydAllcount` 背包兑换币实时数 |
| 1176 | C2S | IntStrMsg | 无 resp | 兑换：`intValue` = 数量、`strValue` = 档位 id；校验 buyNum 与币量，扣币后奖励按数量翻倍 |
| 1177 | C2S | 无 | Int2Msg | 活动开关：`it1` 签到页、`it2` 兑换页，本服恒 1/1 |
| 1178 | C2S | 无 | ZhuanPanInfo | 翻牌盘面：`prize.list[]={intValue:pos,strValue:奖励 id}`、`bigRewardId`、`curLun` |
| 1179 | C2S | 无 | IntStrMsgList | 大奖档：`list[]={strValue:大奖 id,intValue:min(changeCount,已翻张数)}` |
| 1180 | C2S | IdMsg | IdMsg | 选定大奖档：`str` = 大奖 id，需 `lun<=curLun` 且已翻张数 >= minCount |
| 1181 | C2S | 无 | IntMsg | 本轮翻满后重置：清空牌面、`lun+1`，回新轮次 |
| 1182 | C2S | IntMsg | IdMsg | 翻一张：`it` = pos(1..35)，扣 1 张 I0120015，回奖励 id；已翻位再翻回同一 id 且不扣费 |
| 1183 | C2S | 无 | Accepttask | 任务 1 红点：`status` 2 = 有可领 |
| 1184 | C2S | 无 | RobotAccepttask | 任务 1 列表（XinShouTask1Data）：`robotTask[]={id,status,list:[{it1:0,it2:进度}]}` |
| 1185 | C2S | IntStrMsg | IntStrMsg | 领任务 1 奖励：`strValue` = 任务 id，回 `intValue` 1 成功 / 0 失败 |
| 1186 | C2S | 无 | Accepttask | 任务 2 红点 |
| 1187 | C2S | 无 | RobotAccepttask | 任务 2 列表（XinShouTask2Data） |
| 1188 | C2S | IntStrMsg | IntStrMsg | 领任务 2 奖励 |

## 三条载荷不变量

1. **四类 `hdEndTime` 都是毫秒字符串**：QDInfo / NewYearInfo / IntStrMsgList / ZhuanPanInfo 的 `hdEndTime` 在 proto 里是 `string`，客户端统一 `Number(hdEndTime)/1000` 当秒用，写数字会被 protobuf 校验拒绝（`verify ... string expected`）。
2. **状态由客户端推导，服务端只给原始量**：礼包的 `intValue` 是「已购次数」不是布尔，客户端的 `status` 由 `currPrice==0` / `buyNum` 现算；任务同理，`robotTask[].status` 只发 1/2/3，进度放 `list[0].it2`。
3. **翻牌顺序与大奖解锁是两套计数**：`1178.prize` 回的是「已翻开的位」（pos 升序），`1179.list[].intValue` 回的是 `min(changeCount, 已翻张数)`，客户端用 `changeCount - count <= 0` 判「可换」。所以 `1180` 的校验必须用**累计翻牌数 flips**（不是当轮牌面长度），重置一轮不清 flips。

## 客户端调用点

- `XinShouActManager.initData()` 一次发 1171 / 1175 / 1184 / 1187 / 1173{it:0} / 1173{it:1}，红点全由回包算。
- `XinShouSignedView` 1172 成功后遍历 `strs` 反查 XinShouSignedData.item；广告档发 `intValue:0`，服务端与普通领取同路。
- `XinShouGiftView` 1174 回调 code=0 才重新拉 1173，所以 1174 必须回包（无 resp 类型时只能回空 ack 帧，客户端靠 code 判成败）。
- `XinShouPrizeDrawDlg` 点牌发 1182，回包 `str` 为空视为失败；`'18'` 走大奖分支并触发 1179 刷新。35 位翻完后发 1181，再自动 1178。
- `XinShouBigPrizeDlg` 选中档位后直接发 1180，成功后自己维护 `bigRewardId` 并重绘。
- `XinShouTaskView` 1185/1188 成功后重发 1184/1187（不是 1183/1186）。

## 存档与幂等

- 存档在 `PlayerRecord.xinshou`（`xsStateOf()` 惰性创建，`xsReset()` 删键），字段：startAt / signed / task1 / task2 / gift1 / gift2 / ex / exDay / exToday / lun / flipped / bigPrize / bigCount / flips。
- 活动窗口是 `startAt + 14 天`（首次进界面落 startAt），过期后 `xsEndMs()` 顺延 7 天，避免本地赛季过期后面板直接关门。
- `exToday` 按日重置（`xsExchangePayload` 里比对日期串），`flipped` 是 `pos -> 奖励 id` 的字典，重复翻牌直接回原值、不扣票。

## 诚实边界

- **没有计费**：礼包 2 的 20039–20046 人民币档、免费档以外的所有档位一律 code=-1，不产生订单，也不发奖。
- **任务进度是本地近似**：`F_CreatePlayerCount` 用同账号角色数，`F_EquipSuitAllPlayer` 用各角色装备 `upLv` 之和；官方是按「穿戴整套」算的，这里不可能精确。
- **翻牌奖励是本地加权的**：34 个普通格按 weight 加权抽，大奖格固定为 XinShouPrizeData 里 type=1 的那一行（id/pos 18）；奖品直接进背包，不发邮件。
- **无跨连接共享态**：新手活动全是 per-player（签到 / 礼包 / 兑换 / 翻牌 / 任务），两个连接登同一角色才会互相看见，跨角色不共享。
- **广告档不播广告**：1172 的 `intValue` 只当普通领取，直接发奖。

## 复现

- 单测：`node tools/check-xinshou.mjs --unit`（69 断言，纯 `server/src/xinshou.ts`）
- 端到端：隔离服 `PORT=9106 PROTO_DIR=hot PROTO_DROP_AUDIT=1 WORLD_FILE=/workspace/.tmp/xs100/world.json node --experimental-strip-types server/src/index.ts`，再 `PORT=9106 PROTO_DIR=hot WORLD_FILE=/workspace/.tmp/xs100/world.json node tools/check-xinshou.mjs`（50 断言，连跑两遍幂等）
- 全量：`bash tools/acceptance.sh`（67 项，含 xinshou / xinshou_unit）
