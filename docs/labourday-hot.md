# 五一活动 LabourDay（HOT 表 916–927 / 1762 / 1763，第 94 轮）

服务端实现：server/src/labourday.ts（配置表读取 + 存档 + 全部载荷/结算），handler 在 server/src/index.ts 的
「---- 五一活动（LabourDay…）第 94 轮」段；存档字段是 PlayerRecord.labour（server/src/store.ts）。
探针：tools/check-labourday.mjs（--unit 109 断言 / e2e 51 断言）。

## 一、十三号消息表

| 号 | 客户端调用点 | 请求 | 服务端语义 |
| --- | --- | --- | --- |
| 916 | LabourDayManager.initData / LabourDaySignedView.refresh | 无 | 回 QDInfo：awards = LabourDaySignedData 14 档，state 3 已领 / 2 可领 / 1 未开启；leiJiAwards 恒空 |
| 917 | LabourDaySignedView 领奖 | IntStrMsg{strValue: 档位 id} | 顺序解锁（day ≤ 已签数 + 1），成功回 IntStrs{id:1, strs:[档位 id]} 并推 916 |
| 918 | LabourDayPassView.refresh | 无 | 回 FundInfo：status = 是否购买战令，count = 当前活跃度，list = 12 档 {it1:id, it2:普通档, it3:超级档} |
| 919 | LabourDayPassView 领奖 | Int2Msg{it1:-1, it2:0 普通 / 1 超级} | 客户端不传档位 id，服务端自选第一个未领且活跃度达标的行，回 IntStrs 并推 918 |
| 920 | SpringBuyVitDlg 买活跃度 | IntMsg{it: 缺口点数} | 1 点 = 1 绑钻（p.gold 即 10004），回 FundInfo 并推 918 |
| 921 | LabourDayGiftView.refresh | IntMsg{it:0 普通礼包 / 1 荣誉礼包} | 回 IntStrMsgList{list:[{strValue:礼包 id, intValue:已购次数}]} |
| 922 | LabourDayGiftView 购买 | IntStrMsg{intValue:0/1 组, strValue:礼包 id} | 免费档直接发；绑钻档扣 p.gold；人民币档（moneyType 20028）拒绝 |
| 923 | LabourDayExchangeView.refresh | 无 | 回 NewYearInfo：huodongdata 35 条 {strValue:兑换 id, intValue:今日次数}，ydAllcount = 背包福字实时数量 |
| 924 | LabourDayExchangeView 兑换 | IntStrMsg{intValue:数量, strValue:兑换 id} | 按 currPrice × 数量扣福字，无 resp 类型 → 只回空 ack 的 code |
| 926 | LabourDayXunBaoView.refresh | 无 | 回 TanBaoInfo：tanBaoJiangChi 覆盖当前轮 treasureType 的每一行奖池 |
| 927 | LabourDayXunBaoView 单抽 / 十连 | IntMsg{it:1 或 10} | 扣 LabourDayConstData.xunBaoCost(10)，回 TanBaoInfo（items 直接弹奖励）并推 926 |
| 1762 | LabourDayNewGiftView 领循环礼包 | IntStrMsg{intValue, strValue:id} | 依赖累计充值（f_NewYuanjingRecharge），本地无充值流水 → 恒 code -1 |
| 1763 | LabourDayNewGiftView.refresh | 无 | 回 RobotAccepttask：robotTask 16 条 {id, status:1, list:[]} |

## 二、三条载荷不变量

1. **倒计时/时间字段一律毫秒字符串**：916.hdEndTime、923.hdEndTime 是毫秒字符串（客户端 Date 直接吃）。
   活动表 activityOpenTimeData.wuYi_huodong.endtime 是**秒**，已过期时服务端给 now + 7 天，保证面板可跑。
2. **签到/战令的 state 编码是 3/2/1**：3 = 已领、2 = 可领、1 = 未开启。客户端按 state 决定按钮与红点，
   回 0/1 的布尔语义会让「已领」显示成「可领」。
3. **926.tanBaoJiangChi 必须覆盖当前轮每一行奖池**：客户端按 id 回写格子且不判空，只回中奖行会抛异常；
   本轮次 treasureType 1 覆盖 15 行、type 2 覆盖 25 行，strValue 是**该格累计中奖次数**。

## 三、配置表（server/data/config，Tab 分行 / 反引号分列 / 前两行是表头与类型）

| 表 | 数据行 | 备注 |
| --- | --- | --- |
| LabourDaySignedData | 14 | id / day (=1..14) / item(array;,) |
| LabourDayPassData | 12 | conditionPara = 50/100/…/1500 活跃度门槛；rewards 普通档、superRewards 超级档 |
| LabourDayGiftData | 6 | moneyType 10004 绑钻档 / currPrice 0 免费档，buyNum 为限购 |
| LabourDayHonorGiftData | 10 | 含 giftId 20028 人民币档（服务端拒绝） |
| LabourDayGift3Data | 16 | finishCondition = f_NewYuanjingRecharge，本地恒不达成 |
| LabourDayExchangeData | 35 | currPrice 福字单价 × buyNum 限购（-1 不限） |
| LabourDayXunBaoData | 100 | 轮次表：treasureType 与 changeDrawNum（抽满即进下一轮） |
| LabourDayJackpotData | 40 | type1 15 行 / type2 25 行，weight 加权，changeCount 全 -1 |
| LabourDayConstData | 8 键 | xunBaoCost / xunBaoCost10 / exChangeItemId=I0120040 / buyHuoYueDu |
| activityOpenTimeData | — | wuYi_huodong / wuYi_duihuan 两个时间窗（秒） |

## 四、抽奖的确定性

十连与单抽共用同一套种子推进：seed = sum × 7919 + 12345，nextSeed = (seed × 1103515245 + 12345) % 2147483647，
按 weight 加权选奖池行，再按 changeDrawNum 推进轮次。同一玩家同一次抽数序列**可复现**，探针因此能断言
「抽数 +1 / +10」与「跨轮后奖池行数从 15 变 25」。

## 五、诚实边界

- 存档在 world.json 的 PlayerRecord.labour（sign / pass / gift1 / gift2 / ex / day / xb），跨重启保留，但没有跨进程锁；
- 1762 循环礼包的累计充值条件永不达成（无充值流水），只回结构合法的空载荷；
- 924 兑换只扣福字、发奖励，不做「今日总次数上限」以外的节流（LabourDayConstData 里没有 wuYiTodayMax 行）；
- 917 领奖的奖励直接进背包（grantSignItems），不校验背包容量；
- 活动时间窗过期后仍照常服务面板（本地验收需要面板可点），只用 hdEndTime 提示已结束。

## 六、复现

    node tools/check-labourday.mjs --unit
    PORT=9108 PROTO_DIR=hot WORLD_FILE=/workspace/.tmp/r21/world.json node --experimental-strip-types server/src/index.ts &
    PORT=9108 WORLD_FILE=/workspace/.tmp/r21/world.json node tools/check-labourday.mjs

默认 world 的 test1 需要预置 I0120040（福字）与 I0120041（寻宝券），脚本见 /workspace/.tmp/r21/seed.mjs；
server/data/ 被 .gitignore 整目录忽略，配置与存档改动都不进提交。
