# 空 ack 背后的真实性审计（第 216 轮）

> 触发：第 215 轮把 `ctx.ack` 计入下发点后，21 个号从「S2C 缺口」变成「已下发」。但**「发了空帧」只证明服务端回了 code，不证明功能真的做了**。本轮逐个打开 handler 读实际效果、对照客户端消费者，给出三档判定，并修掉唯一一处假完成。

## 一、判定方法

- handler 抽取：按 `\n  <id>: \(` 抓 `server/src/index.ts` 里的 handler 块（截到下一个 `<数字>: (`）。
- 客户端消费者：在 `client-hot/` 里按 `S2C_<id>`、`dealMsg_<id>`、`netFun[<id>]` 找真实消费点，判断客户端要的是 body 还是只看 code。
- 三档判定：**真实逻辑**（handler 有真实读写，客户端只读 code 也能闭环）／**设计如此**（该号本身是提示型、刷新型或领取走别的推送，空帧正确）／**假完成**（handler 什么都不做，客户端却当成成功）。

## 二、结论：21 号三档分布（真实 16 / 设计如此 4 / 假完成 1）

| 判定 | 号 | 依据（handler 实际效果 + 客户端消费方式） |
| --- | --- | --- |
| 真实逻辑（16） | 239 309 332 683 685 1117 1630 1631 1811 1794 1870 1873 1982 2016 2125 2128 | 239 公会捐献扣货币并写 `g.money`/`g.donate`/成员贡献；309 副本开局 `room.join=1` + 广播房间；332 `fwClaimKey`/`fwRewardItems`/`grantFwItem`；683 坐骑展示写 `p.mountShowId` + `pushMountInfo`；685 `mountActivate`；1117 `gwOpenBox` 并推 1116；1630/1631/1811 `glReady`/`glStartReq`；1794 `sjGiftBuy` + `grantSignItems`；1870/2125 `rkTaskClaim`；1873/2128 `rkGiftClaim`；1982 `gmSign`/`gmCancelSign`；2016 `gmClaimHof`。客户端消费点全部只读 code，空帧即可。 |
| 设计如此（4） | 726 1869 2124 1955 | 726 是 C 类号、客户端无任何行为，handler 就是 `ctx.ack(726, uuid)`（`server/src/index.ts:9234`）；1869/2124 是「刷新排行榜」请求（客户端 `refreshRankHandler` 只发 `{str:curRankId}`，响应处理器只 `showText(SCRIPTFANYI002058)`）；1955 是公会津贴的**提示帧**，`server/src/guildjintie.ts:15` 明写「1955 {str:类型 id} -> 无 resp 类型，只回 code 帧（ChatItem 点击聊天里的津贴链接后先 1955 再 1954）」，真领取走服务端推送 1956 → `GuildManager.dealMsg_1956`。 |
| 假完成（1，本轮修复） | 1054 | 修复前 handler 只有 `ackCode(ctx, 1054, 0, uuid)` + 日志，注释自认「合成表（HeChengData）与消耗/产出建模留待后续轮次」；客户端 `HeChengDlg.updateView(e,t)` 只判 `0==e` 就 `changeInput(1)` + `showMaterialNodes(...)`，等于告诉玩家合成成功而背包没变。 |

## 三、1054 假完成：证据与修复

### 3.1 修复前

```
// server/src/index.ts:10493-10498（第 216 轮前）
// 1054 装备合成：HOT 表连响应类型都没有（只有 IntStrMsg 请求），本轮只回空 ack，
// 合成表（HeChengData）与消耗/产出建模留待后续轮次，docs 已记诚实边界。
1054: (d, ctx, uuid) => {
  ackCode(ctx, 1054, 0, uuid);
  ctx.log("MAINUI 1054 hecheng count=" + String(d?.intValue ?? -1) + " id=" + String(d?.strValue ?? ''));
},
```

注释原文即承认「HOT 表连响应类型都没有（只有 IntStrMsg 请求），本轮只回空 ack」。这是第 215 轮口径纠偏后**唯一一处「有真实数据源、却被空 ack 顶替」**的号：`server/data/config/HechengData.txt` 60 行成本/上限配置一直在仓库里。

### 3.2 客户端契约（从 `client-hot` 反推）

- `client-hot/HeChengDlg.ts`：`button_hecheng` 发 `C2S_1054 {intValue:this.count, strValue:this.curHeChengItem.id}`；`updateView(e,t){ 0==e && (this.changeInput(1), this.showMaterialNodes(this.curHeChengItem.synthesisWupin)) }` —— **只判 code 就重画材料**。
- `getMaxCount()`：`getData(I.HechengData, id)` → 对每个 `synthesisWupin` 项算 `floor(拥有/需求)` 取最小，再被 `synthesisCeiling` 夹住 ⇒ 次数上限语义 = `min(材料上限, ceiling)`。
- `client-hot/HeChengTargetDlg.ts`：`refresh()` 用 `getAllData(HechengData)` 整表铺目标（mainType 1/2/3 分页），选中行直接当 `curHeChengItem` ⇒ **产物不必先拥有**，目标就是表行。
- `ItemData.txt` 的 `canSynthesis` 列只用于筛背包物品（`checkCanSynthesis`），与 `HechengData` 60 行仅重叠 2 件，说明面板主路径是整表选择。

### 3.3 配置事实：`server/data/config/HechengData.txt`

- 61 行 = 2 行表头 + 59~60 数据；列 `tempId`synthesisWupin`synthesisCeiling`mainType`mainTypeName`subType`subTypeName`needLv`verNum`（反引号分隔）。
- `synthesisWupin` 形如 `I0030035,50;10002,200`（多项用分号分隔，「物品 id,数量」）。成本 id 分布：`10002`×43（货币）、`10004`×3（金币）、其余 `I*` 物品。
- 产物全部是 `I` 前缀（走 0 号背包）；**无自吃自己行**。样例：`I0090005 = I0030035,50;10002,200` ceiling 99；`I0090137 = I0030092,50;10002,500` needLv 1000；`I0010007 = I0010062,1`。

### 3.4 修复后（新增 `server/src/hecheng.ts` + 重写 handler）

帧序（实测解码结果）：

```
S2C_15  {id, attrs:[{key:10001, value:'<扣后 money>'}]}          // 货币变化才发
S2C_10  {uptList:[{tempId:'I0030035', uuid, count:<扣后数量>}], operate:1}   // 数量变化
S2C_10  {delList:[{tempId, uuid, count:<扣前数量>}]}              // 整摞扣光
S2C_10  {addList|uptList:[{tempId:'I0090005', count:<累积后>}]} + S2C_33  // 产物（pushBag0 自带）
S2C_1054 code=0                                                   // 空帧，客户端收到后才重画
```

- 校验：`hcCheck()` 依次判 `no-config`（表里没有该 tempId）/`no-cost`（行无成本）/`bad-count`（次数 ≤0 或非法）/`not-enough`（`max=N`，N 取 `min(材料上限, ceiling)`）；失败回 `code=-1` 并记 `HECHENG 1054 reject`。
- 扣费：`hcSpend()` 先全量校验再原子扣（货币 `10001/10002`→`money`、`10003/10004`→`gold`，与 `magicbox.ts` 的 `mbCurrencyField` 同口径；物品按摞顺序扣、清零摞移除）。
- 产物：`addItemToBag(ctx, tempId, n)`，自带 S2C_10 增量与 S2C_33 获得提示；随后 `world.save()` 落盘再 ack。
- 材料增量帧与既有 `server/src/index.ts:1337` 的 `delList.push({uuid, tempId, count: s.count, ...})` 同口径（`count` 报扣前数量）。

### 3.5 边界口径（不编造）

- **`needLv` 不拦截**：本表取值只有 `-1` 或 `1000+`（`I0090137`=1000），客户端合成面板不读它，其它表也无同名语义可印证 ⇒ 只进日志、不据此拒绝。
- **`ceiling` 严格按客户端 `getMaxCount()` 语义**夹上限，不额外放宽。
- **未改客户端**：`C2S_1054` 在旧协议表里连请求类型都没有（`proto/msgmap.json` 的 `req['1054']` 为 null），该号只由热更表提供；因此旧表 e2e 直接 SKIP 并说明原因，不伪造覆盖。

## 四、验证

| 项 | 命令 | 结果 |
| --- | --- | --- |
| 纯逻辑（38 项：解析/货币映射/上限/校验/原子扣费/多摞顺序扣/无自吃行） | `node tools/check-hecheng.mjs` | `HECHENG_PROBE OK pass=38 fail=0` |
| 端到端（15 项：登录→GM 发料→合成 2 次→帧序→落盘→超上限/0 次/未知配置拒绝） | `TABLE=hot PORT=9131 WORLD_FILE=… node tools/check-hecheng-e2e.mjs` | `HECHENG_E2E OK table=hot pass=15 fail=0` |
| 旧表（无 C2S_1054 请求类型） | `TABLE=old …` | `HECHENG_E2E SKIP table=old reason=msgmap.req[1054] 不存在` |
| 语法 | `node --experimental-strip-types --check server/src/hecheng.ts`（与 `index.ts`） | 均通过 |
| 覆盖率门禁 | `node tools/check-coverage-hot.mjs` | `c2s=992/1007 gap=15 s2c=797/846 gap=49 sends=1168` / `COVERAGE_GATE_GREEN`（与第 215 轮逐项相同） |
| 协议兼容 | `node tools/check-proto-compat-full.mjs` | `PROTO_COMPAT_FULL_OK blocked_signals=0`（`SEND_KEY_DROP_OLD=1/2`、`SEND_NO_OLD_RESP=249`） |
| ROADMAP | `node tools/roadmap.mjs --check` | `ROADMAP_UP_TO_DATE`（union 53 / hard 47 / b 0 / c 6 不变） |

**为什么覆盖率数字不变**：1054 从第 215 轮起就已被 `ack` 计入下发（空帧口径），本轮只是让它真干活；S2C 侧新增的 `10`/`15`/`33` 帧都已有下发点，不产生新的 id。

## 五、诚实边界

- 未做真机验证：本轮只跑服务端探针（含真实 WebSocket 登录、GM 发料、落盘断言），未在真机点合成面板。
- 客户端 `HeChengDlg` 的 `getMaxCount()` 与 `HeChengTargetDlg` 的整表刷新路径是反推契约，未在真机复验「合成后材料节点重画是否与新增帧一致」。
- 本族之外的 20 个号的判定是**静态代码阅读结论**，未逐号写 e2e；其中 16 个「真实逻辑」的证据是 handler 内的写入语句 + 客户端只读 code 的消费点，属静态取证。
