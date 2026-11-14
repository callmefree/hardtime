# 春节活动：礼包（734/735）与战令（736/737/750）

`SpringManager.initData()` 在**登录时**就会发一批春节相关请求，所以这几条是「进图即刻触发」的高频消息（734 在流量里出现 276 次，是此前最高频未实现项）：

```
C2S_731（签到）   C2S_736（战令）   C2S_743（）   C2S_746（）
C2S_734{it:0}     C2S_734{it:1}
```

## 礼包

```
C2S_734 IntMsg{it:0|1}                       → S2C_734 IntStrMsgList{list:[{intValue, strValue}]}
C2S_735 IntStrMsg{intValue:type, strValue:礼包id} → S2C_735 IntMsg
```

- `list` 的 `strValue` = 礼包 id，`intValue` = **已购买次数**。客户端 `onSetGift1Red/2Red` 把这对塞进 Map，再跟 `buyNum` 比，差值 >0 就点亮红点。
- it=0 → `SpringGift1Data.txt`（6 行），it=1 → `SpringGift2Data.txt`（9 行）。
- 配置列：`id moneyType oldPrice currPrice buyNum awards describe [limitShare/verNum]`（两张表 verNum 与 limitShare 的列序**相反**，用表头定位 verNum 才可靠）。
- `buyNum = -1` 表示不限购；`currPrice = 0` 是免费礼包（`oldPrice 20` 只是划线价）。

服务端（`server/src/springgift.ts` + `index.ts`）：
- `springGifts(type)` 解析两张表，按表头 `verNum` 过滤掉 `verNum=1` 的旧版行（否则同一礼包出现两次）。
- `734` 回购买次数；`735` 校验限购 → 扣 `p.gold`（`currPrice`）→ 发奖 → 落盘 `p.springGift["type:id"]` → 回 `S2C_735` 并补推一帧 734 刷新红点。

## 战令（SpringPassDlg）

```
C2S_736（空包）                    → S2C_736 FundInfo
C2S_737 Int2Msg{it1:id, it2:0基础/1进阶} → S2C_737 IntStrs{id:tier, strs:[id]}
C2S_750 IntMsg{it}                 → S2C_750 FundInfo（购买战令，客户端收到就刷新）
```

- `SpringPassData.txt`：`id type conditionPara rewards superRewards verNum`，`conditionPara` 是**解锁等级**（50/100/150/…，15 档）。和 `fundData` 结构一样，所以直接复用 `FundInfo`。
- `list` 每项 `it1`=id、`it2`=基础档状态（1 可领 / 2 已领 / 0 未达标）、`it3`=进阶档状态（未购买恒为 0）。
- 服务端逻辑与基金同构：`736` 给状态、`737` 校验等级与已购买后发奖、`750` 置 `p.springPass = true`。

## 存档字段

`PlayerRecord` 增 `springGift?: Record<string, number>`、`springPass?: boolean`、`springPassClaimed?: string[]`（键 `id` / `id:1`）。

## 验证

探针 `tools/probe-spring.mjs`（角色等级提到 50 才能摸到战令第一档）：

```
734 {"list":[{"intValue":0,"strValue":"1"},...]}
735 {"it":0}                                  ← 买礼包
734 {"list":[{"intValue":1,"strValue":"1"},...]}  ← 次数 +1，红点灭
736 {"status":0,...,"list":[{"it1":1,"it2":0,...
750 {"status":1,"type":1}                     ← 买战令
737 {"id":0,"strs":["1"]}                     ← 基础档
737 {"id":1,"strs":["1"]}                     ← 进阶档
saved {"gifts":{"0:1":1},"pass":true,"claimed":["1","1:1"]}
```

真机：登录后客户端自动发起 `736 / 734{it:0} / 734{it:1}`，服务端日志 `SPRING PASS INFO bought=true rows=15`、`SPRING GIFT LIST type=0 rows=6`、`type=1 rows=9`，**logcat 里 `[PAT]dispatch` 计数 0**（此前这些 id 走通用空包）。

待办：`743`（NewYearInfo）/ `746`（NianShouInfo）仍是通用兜底；春节礼包/战令的 UI 入口（`SpringDlg`）还没在真机上定位。
