# 回显层审计：45 个「响应只是把请求送回去」的号（第 218–219 轮）

对象：server/src/index.ts 的 C2S handler 中，响应载荷完全由请求字段拼成、且 handler 内不碰任何状态的号。
第 218 轮的产出：把 45 个候选逐号定性，并修掉其中唯一一个「客户端会因此显示成功、服务端不落盘」的假完成 —— 62 精造继承。
第 219 轮补篇：筛选器漏掉的第 46 个（402 托管开关，handler 把请求值绑到局部变量导致漏检）已完成定性，并把它的回显收紧成 1/0 两个语义值，见第八节。

## 一、结论摘要

| 号 | 请求/响应 | 定性 | 本轮处置 |
| --- | --- | --- | --- |
| 62 | Id2Msg → Id2Msg | 假完成：客户端本地互换精造石/属性并显示成功，服务端只回显不落盘 | **已修**：真互换 + 扣 ConstantData.InheritanceCostBM |
| 271 | IntStrMsg → IntStrMsg | 假完成（帮派 BOSS 购买次数），第 217 轮已判定 | 归档等战斗内核（docs/guildboss-audit.md） |
| 273 | IdMsg → IdMsg | 假完成（帮派 BOSS 领奖），第 217 轮已判定 | 同上 |
| 498 | IntMsg → 无 resp | 充值礼包领取，状态来自 S2C_494 充值信息 | 不做：R3 充值相关一律不做 |
| 500 | IdMsg → 无 resp | 礼包购买（price==0 免费领取分支） | 不做：同上，且无礼包领取台账 |
| 642 | IdMsg → 无 resp | 战报回放，依赖逐帧战斗数据 | 归档：docs/combat-replay-decision.md |
| 748 | IntMsg → 无 resp | 年兽活动，仓库无配置无实体 | deferred-external |
| 402 | IntMsg → IntMsg | 客户端开关确认（服务端没有托管会话），原先把任意 it 原样回显 | **第 219 轮收口**：只回 1/0；第 218 轮筛选器漏检，见第八节 |

其余 38 个候选经逐号读 handler 全部排除为误报，其中典型两类：

- **实际在改房间状态**：310 走 `createRoom(mapId, memberOf(p), { join: 0 })` + `mpJoin(ctx)`；312/316 写 `room.applies.set(target, ...)`。第一版变异过滤只认 `.money`/`world.save` 之类，漏了 `room.applies`，把它们误报成回显。
- **只读查询**：326/337/341/401/451/495/552/566/983/1490/1512/1513 等读表或读房间后组装结果，响应里出现请求字段只是因为入参就是筛选条件。

## 二、回显层是怎么来的

server/src/index.ts:12820-12833 的原始注释（第 218 轮之前的版本）逐字说明：

> C2S_62 / C2S_402 / C2S_498 / C2S_500 / C2S_642 / C2S_748：EventCenter.emit 回退层消费者。1.0.482 热更客户端的 NetClient.onDealMessage 分发是：netFun[n] 存在则走 netFun，否则 c.instance.emit(n, e, o, l)。这 6 个号都不在 netFun 的 121 条注册表里，而是 UI 经 EventProxy.addEvent(S2C_N, cb) 订阅。

> req/resp 四表同名（62 = Id2Msg{str1,str2}、402 / 498 / 748 = IntMsg{it}、500 / 642 = IdMsg{str}），所以这两个号不可能靠「不发帧」表达失败：不发帧回调永远不触发；而 body 为 null 时 onDealMessage 里 a = null 会让 o = null，回调一解引用就 TypeError。

也就是说，回显是给 addEvent 层一个「非 null body」，本身不是业务实现。第 218 轮把它们逐个打开看业务：只有 62 能凭仓库内的配置与字段做真；其余各自撞上充值口径、战斗内核或缺配置。

## 三、62 精造继承：证据链

1. 客户端发送点：`client-hot/JingzaoView.ts` 的 `onSendJiCheng(){ this.selItemInfo ? x.sendMsg(T.C2S_62, { str1: this.itemInfo.uuid, str2: this.selItemInfo.uuid }) : ... }`，按钮 `case "btnExtend"`；`client-hot/JingzaoDlg.ts` 同名方法同报文。
2. 客户端接收：S2C_62 只在 `code == 0` 时把 `this.itemInfo` 与 `this.selItemInfo` 的 `stone` / `lucky` / `forgeAttr` / `forgeScore` 就地互换，然后 `updatePreAtts`/`updateCurAttrs` 并播 `jingzaojicheng` 动画。
3. 官方文案：server/data/config/ScriptFanYiData.txt 的 `SCRIPTFANYI001258` =「继承成功后两件装备消耗的精造石和精造属性会互换」。
4. 花费：客户端读 `getConstantIntVal("InheritanceCostBM")` 并用 `d.MONEY_B` 图标显示；server/data/config/ConstantData.txt 里 `InheritanceCostBM` = 500。
5. 货币口径：client-hot/Const.ts 枚举 `MONEY = 10001 / MONEY_B = 10002 / GOLD = 10003 / GOLD_B = 10004`；本仓库把 10002 映射到 `p.money`（先例：server/src/index.ts:10830 点金 472 的 `pushAttrs(ctx, p.id, [{ key: 10002, value: String(p.money) }, { key: 10003, value: String(p.gold) }], uuid)`；server/src/hecheng.ts 的 `hcCurrencyField` 同样 10001/10002 → money）。
6. 字段齐备：server/src/store.ts 的 `ItemRecord` 本就有 `forgeAttr` / `forgeScore` / `lucky` / `stone` / `pendingForge`。

## 四、修复内容（产品代码）

server/src/forge.ts 新增两个导出：

- `export interface ForgeCarrier { forgeAttr?: ForgeAttr[]; forgeScore?: number[]; lucky?: number; stone?: number; pendingForge?: ForgeAttr[] }`
- `export function fgInheritCost(): number`：读 ConstantData.txt 的 `InheritanceCostBM`，缺键返回 0（不凭空造价）。
- `export function fgSwapForge(a: ForgeCarrier, b: ForgeCarrier): boolean`：同对象/空参返回 false，否则互换四组字段并 `delete a.pendingForge; delete b.pendingForge`（互换后旧预览失真，与 69 重置同口径）。

server/src/index.ts 的 62 handler（原 6 行回显）改为：

1. 失败仍回非空零帧，但 code = -1（`const zeros = () => ctx.send(62, { str1: '', str2: '' }, -1, uuid)`），保留 EventCenter 回调不崩的特性。
2. 校验：两个 uuid 都是非空字符串且不相同、玩家在线、两件装备都能在背包里找到且是装备。
3. 花费：`const cost = fgInheritCost(); if (p.money < cost) return zeros();`。
4. `fgSwapForge(ia, ib)` → 扣钱 → `world.save()` → 回 `{ str1, str2 }` code=0 → `pushAttrs(ctx, p.id, [{ key: 10002, value: String(p.money) }], uuid)`。
5. 日志：`FORGE 62 jicheng <tempId>(<uuid>) <-> <tempId>(<uuid>) stone=<a>/<b>`。

帧序（hot）：S2C_62 {str1, str2} code=0 → S2C_15 attrs[{key:10002, value:<扣后 money>}]。

## 五、验证

| 探针 | 命令 | 结果 |
| --- | --- | --- |
| 单元 | `node --experimental-strip-types tools/check-forge.mjs --unit` | `unit 40/40 PASS forge-unit` |
| 端到端（热更表） | `TABLE=hot PORT=9132 WORLD_FILE=... node --experimental-strip-types tools/check-forge.mjs` | `e2e 38/38 hot PASS forge hot` |
| 端到端（旧表） | `TABLE=old PORT=9133 WORLD_FILE=... node --experimental-strip-types tools/check-forge.mjs` | `e2e 12/12 old PASS forge old` |

端到端断言覆盖：code=0、两个 uuid 回显、落盘 stone / forgeAttr / lucky 互换、金钱恰好少 500、同一件装备回 -1、未知 uuid 回 -1；旧表另验「不依赖热更字段也能互换落盘」。

## 六、其余四个回显号为什么不改

- **498 / 500**：礼包与充值礼包领取。状态来自充值信息（S2C_494）或 GiftData 的 price 列，仓库没有订单/流水表，做不出「真实领取台账」；按 R3，充值相关一律不做。
- **642**：战报回放 `huifangId`，需要逐帧战斗数据；本仓库没有 tick 级战斗内核（docs/combat-replay-decision.md），1113/1908 同因归档。
- **748**：年兽活动，server/data/config 里没有对应表、也没有怪物实体；属 deferred-external。

## 七、诚实边界

- 未做真机/客户端联调：客户端逻辑是读 client-hot 源码得到的，未在游戏内点过「继承」按钮。
- `pendingForge` 在互换后清空，是「预览失真就丢弃」的推断，客户端没有明确要求；若后续发现预览应当跟随属性走，需要改成一起互换。
- 继承只换精造四组字段；`appAttr`（重铸）与第 214 轮新增的 `random`（随机属性实例）不参与 —— 客户端互换逻辑里也只有这四个字段。
- 10002 → `p.money` 是本仓库既有约定（点金 472、合成 hcCurrencyField），不是从抓包或官方配置得到的证据；若将来引入绑金/绑定钻石两套钱包，这里是第一个要改的点。
- 花费键缺表时按 0 处理（不扣钱也不报错），避免配置缺失导致玩家无法继承；该分支无探针覆盖（当前表里键存在）。

## 八、402：扫描器漏检的别名形态（第 219 轮）

第 218 轮的筛选器要求响应 payload 里出现的标识符全部直接来自请求字段（`d.xxx` / `d?.xxx`）。402 的 handler 先把请求值绑到局部变量：

```ts
402: (d, ctx, uuid) => {
  const v = d ? d.it : undefined;
  if (typeof v !== 'number') { ctx.send(402, { it: 0 }, 0, uuid); return; }
  ctx.send(402, { it: v }, 0, uuid);
},
```

payload 里出现的是 `v`，allowlist 不认，于是漏检。教训：别名（`const v = d?.it`、`const s = String(d.str)`）必须跟随，否则「回显」会被系统性低估。

### 定性：客户端开关确认，不是状态查询

- **客户端发送点只有两个值**：`client-hot/TuoGuanInfoDlg.ts` 的 `onQuXiaoAIClick(){ m.sendMsg(L.C2S_402,{it:1}) }`（取消托管）、`client-hot/TuoGuanGuaJiDlg.ts` 保存设置回调里 `c.sendMsg(_.C2S_402,{it:0})`（此时 403 已落库，402 只是通知）。
- **客户端怎么消费 S2C_402**：`client-hot/AIManager.ts` 的 `addEvent(T.S2C_402, (t,e)=>{ if(f.sendMsg(T.C2S_404,null), 0==t) if(1==e.it) p.playerData.tuoGuanStatus=0, O.getInstance().checkTuoguanBagRed(), ... })` —— 只在 `1==e.it` 时清本地托管状态；`client-hot/TuoGuanInfoDlg.ts` 也只在 `1==e.it` 且有托管背包物品时收面板。`it=0` 分支在客户端无副作用。
- **服务端没有托管会话**：`server/src/tuoguanex.ts` 的 `teGuaJiInfoResp(set, opts)` 恒返回 `status: teInt(opts.status, 0)`，`server/src/index.ts` 的 404 handler 调用时只传 `{ player: p, now: Date.now() }`（不给 status ⇒ 0）；`server/src/store.ts` 的 PlayerRecord 只有 `tuoguan`（410 加时间台账）与 `tuoGuanSet`（GuaJiSet），没有「托管运行中」字段；全仓没有往 bag 7（`TE_TUOGUAN_BAG = 7`，server/src/tuoguanex.ts:183）写产出的地方，`teBagItems` 只读它。

所以「托管是否在跑」在本仓库只有客户端一侧，服务端没有任何可写的真状态：404 的 `status` 恒 0 是事实陈述（服务端确实没有托管会话在跑），不是漏做。

### 处置：把回显收紧成两个语义值

改成只回 `1` / `0`（1 = 确认取消托管，其它与缺值 = 不取消），不再把任意数值原样送回：客户端只有 `1` 会被当成「取消」，原样回显 7 之类会让 `it` 落进没有消费者的死分支。仍保持「零值非空帧」——addEvent 层回调直接解引用 `e.it`，空 ack 会让 body=null 抛 TypeError。

### 为什么不新增服务端托管状态

`GuaJiSet`（proto 两表同构）只有 `autoTransfer / autoBuyDrug / monsterId / mapId / gjPoint / jumpBossId` 六个字段，没有 status；`GuaJiInfoResp.status` 是响应字段，无处持久化。要把它做成服务端权威，必须同时：给 PlayerRecord 加托管会话字段、让 404 的 status 反映它、给 bag 7 建立产出与结算链路。那已经是「托管系统」本体，不是回显层修复；本轮按最小改动收口，结论写进本文档。

### 验证

- `tools/probe-s2c-addevent.mjs`：新增 `402 foreign it=7 -> 0` 断言，并把 62 的断言从「回显 ids」改成「code=-1 + 零值帧」（第 218 轮起 62 已是真互换）。
- 注册进 `tools/acceptance.sh`：`run s2c_addevent env S2C_ADDEVENT_STRICT=1 node tools/probe-s2c-addevent.mjs`（此前只在文档里手动跑过）。
- 门禁复跑：roadmap --check / check-coverage-hot / check-proto-compat-full / 98+1 项全量验收。
