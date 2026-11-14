# 基金（HuoDongDlg → JiJinView）

福利面板第 2 个 tab「基金」，客户端 `client-js/JiJinView.ts`，配置 `fundData.txt`。

## 配置

```
id`type`conditionPara`rewards`superRewards`titleDisplay`type1
int`int`int`array;,`array;,`string`int
1`1`5`10004,10`10003,200``1
```

- `type` = 面板里的子 tab：`tabIndex+1` → 成长基金(1) / 猎人基金(2) / 副本基金(3) / 货币基金(4) / 补给基金(5)。
- `conditionPara` = **解锁等级**（type 1 是 `5,10,15,…,60` 共 12 档）。
- `rewards` = 基础奖励（免费档）、`superRewards` = 进阶奖励（购买基金后额外档）。
- 全表 812 行，type 还包含 6..15 / 1001..1005 / 2001..5001 / 6001 等其它子系统的档位。

## 协议

```
C2S_491 IntMsg{it:type}                    → S2C_491 FundInfo{status, type, count, list:[{it1,it2,it3}]}
C2S_492 Int3Msg{it1:type, it2:fundData.id, it3:0 基础/1 进阶} → S2C_492 Int2Strs{id:tier, type, strs:[configId]}
```

- `status`：0 未购买 / 1 已购买（客户端据此显示「购买」按钮或「已购买」角标）。
- `list` 每项：`it1` = 配置 id、`it2` = 基础档状态、`it3` = 进阶档状态；`1` 可领、`2` 已领。
- 领取后 `S2C_492.strs` 带回配置 id，客户端 `getPanelReward` 用 `getData(fundData, id)` 取奖励播「恭喜获得」。

## 服务端实现

`server/src/fund.ts`：`loadFundData()` 解析 `fundData.txt`（`rewards`/`superRewards` 按 `;` 拆、每段 `tempId,count`）。

`server/src/index.ts`：
- `fundRows(type)` 按 type 分组并给出 `id/conditionPara/items/superItems`。
- `491`：`status = boughtFund(p,type)`、`count` = 等级已达标且未领的档位数、`list` 按角色等级给状态。
- `492`：校验等级 → 校验已购买 → 已领去重 → 发奖（`grantSignItems`）→ 落盘 `p.fundClaimed` → 回 `S2C_492`。
- `PlayerRecord` 增 `funds?: Record<string, boolean>`、`fundClaimed?: string[]`（键 `type:cfgId[:1]`）。

## 离线替代（重要）

真实流程里「购买基金」走 `sendRechargeById()`（平台支付），单机没有支付通道，所以：

> `boughtFund(p,type)`：只要角色等级 ≥ 该基金最低档要求，就视为**已购买**。

这样面板能完整渲染、领取链路能真跑。想恢复严格语义，把 `boughtFund` 改成只读 `p.funds[type]` 即可。

## 验证

探针 `tools/probe-fund.mjs`：

```
491 {"type":1,"status":1,"count":0,"first":[{"it1":1,"it2":1,"it3":1},{"it1":2,"it2":1,"it3":1},{"it1":3,"it2":1,"it3":1}]}
492 {"id":0,"type":1,"strs":["1"]}      ← 基础档
492 {"id":1,"type":1,"strs":["1"]}      ← 进阶档
saved {"lv":40,"claimed":["1:1","1:1:1"],"gold":100202,"money":100910}
```

真机（福利 → 基金 tab，`(450,1534)`）：标题「基金」、「累计获得 2100」、「提升等级获得相应奖励」、右上**已购买**角标、5 个子 tab「成长/猎人/副本/货币/补给基金」、12 行双列（基础奖励 / 进阶奖励）按等级 5..60 排列，数据全部来自 `fundData`。

真机补拍（福利 → 基金 tab）：顶部「累计获得 2100」、右上「已购买」、左下「购买后立即获得 680」、5 个子 tab「成长/猎人/副本/货币/补给基金」、双列「基础奖励（10 钻）/ 进阶奖励（200 钻）」按等级 5..60 排列，全部来自 `fundData.txt`。

待办：面板里没找到「领取」按钮的命中区域（协议已由探针验证）。
