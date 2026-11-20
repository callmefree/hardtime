# 魔盒族（1291 / 1292 / 1303 / 1304）实现建议（第 213 轮复审）

> 归类：**条件在仓库内、后续可做（deferred-internal）**，不是「本轮可做」。本文件只给评估建议，不在文档轮写产品代码；真要开工须单独立项并走轻量门禁 + 完整八步。生成时间：第 213 轮（2026-11-20）。

## 一、为什么它是唯一「数据在仓库内」的候选族

- 随机属性池真实存在：`server/data/config/EquipRandomData.txt` **4089 行**（表头 `tempId`name`mainAttrName_0..3`specificName`specificRate`appAttrName`appAttrRate`role`；例 `F01000001`新兵大剑`minAttackVal`maxAttackVal```naiLiVal;liLiangVal`0.6;0.4```双手`）。
- 转化成本真实存在：`server/data/config/moHeZhuanHuaData.txt` 15 行 `place/costBase`（`mohe_0..15`，例 `10004,15` = 货币 10004 × 15），且 `client-hot/MagicZhuanHuaView.onShowCost()` 已按 `itemCfg.place` 选 `mohe_N`、按 `5*a+floor(a*(showLv-60)/2)` 算钱。
- 装备本体已有 `syTransformCost` 列（`EquipsData.txt` 第 70 列）与 `place/mainAttr_*/specific_*/appAttr_*`；`server/src/equips.ts` 已解析 `mainAttr` / `specificAttr` / `appAttr`，`random` 标志=1 表示走随机池。
- 反观 19 族里唯一「外部数据也齐」的就是这族；其余要么用户明确不做（充值/跨服/no-resp）、要么缺玩法实体或配置（年兽、战备积分、主线对白、tanXianCost 等）、要么需产品决策（战斗回放）。

## 二、确切阻塞点（不是「表缺失」，是「实例模型缺失」）

1. `server/src/magicbox.ts:33-38` 顶部诚实边界：1291/1292（转化）与 1303/1304（腐化）没做，原因是客户端 `MagicZhuanHuaView.updateNextBaseAttrs` 直接读 `this.itemInfo.mainAttr[s].strValue2`，而服务端 `ItemInfo` 恒发 `isRandomAttr:1 / mainAttr:[]`，`ItemRecord` 没有随机属性字段。
2. `ItemInfo` 的 `mainAttr/specificAttr/appAttr` 在 `proto/gamepb.proto:349-369` 是 `repeated Str2Msg`；`strValue` 是属性名（如 `minAttackVal`），`strValue2` 是数值字符串。`server/src/playerview.ts:91` 的 `itemInfoOf()` 只从 `cfg?.mainAttr` 取配置表固定值（`EquipDef.mainAttr`），不知道「这件装备实例」的随机结果。
3. `ItemRecord`（`server/src/store.ts:692-735`）已有 `forgeAttr/forgeScore/lucky/stone/appAttr/refineJieji/...`，但**没有** `mainAttr/specificAttr/randomSeed/fuhuaAttr/fuhuaType`，所以存档层没有地方落「转化后新属性」与「腐化结果」。
4. 全仓还有 14 处 `mainAttr:[]` 硬编码（`server/src/index.ts:546/551/9305/11329/11384/11836/11882/11887/13871/13930`、`playerview.ts:107`、`guildwar.ts:518`、`actpush7.ts:332`、`huozhan.ts:402`）——这是**编码面广**的由来，也是不能当普通小修的原因。
5. 1304 另有一个独立缺口：`proto/hot/msgmap.json` 的 `resp['1304']=null`，`encodeResp` 会抛 `no response type`。本族归类不是「用户明确不做」，但 1304 在热更表补 resp 前只能保持沉默（noop/ack）。

## 三、四条号的真实契约（逐条核对过客户端）

| 号 | 客户端发送 | 客户端消费 | 载荷与语义 |
| --- | --- | --- | --- |
| C2S 1291 | `SelExtendEquipDlg.onBtnClick`：`sendMsg(1291,{str: selItem.uuid})`（仅在 `isZhuanHua` 为 true 时） | `MagicZhuanHuaView.onShowZhuanHuaEquipAttr` 收到 S2C 1291（resp=`AttrTypeReq`，`mainAttr/specificAttr/appAttr`） | 请求「这件装备转化后的属性预览」；返回三组属性数组，客户端与当前 `itemInfo` 逐项比大小画升降箭头。 |
| C2S 1292 | `MagicZhuanHuaView.onClickEvent` 的 `button_zhuanhua`：`sendMsg(1292,{str: itemInfo.uuid})` | S2C 1292（resp=`IdMsg`）只触发 `onReSet()` | 真正执行转化；成功后客户端重置面板，属性来自下次登录/背包下发的 `ItemInfo`。 |
| C2S 1303 | `MagicCorruptionView` 的腐化按钮（`{str: uuid}`） | S2C 1303（resp=`FuhuaResp`）：`result==0` 时 `itemInfo.fuhuaAttr=[e.forgeAttr]`、`fuhuaType=1`（成功），否则 `fuhuaType=2`（失败） | 腐化执行 + 结果展示；`ForgeAttr={attrName,attrParam,quality}`。 |
| C2S 1304 | 同视图重置按钮 | S2C 1304（resp=null）：`fuhuaType=0`、`fuhuaAttr=[]` | 清除腐化结果（非 success/fail 文案）。**热更表无 resp 类型，物理上发不出去**，只能让客户端本地已有分支生效。 |

> 另注：`EquipTipsBodyView` / `EquipTipsBodyBigView` 已读 `itemInfo.fuhuaType>0` 时遍历 `fuhuaAttr` 显示腐化属性 => 1303 的结果必须落进 `ItemInfo`，不能只在 1303 回包里画一次动画。

## 四、如果决定开工：分两期，别混在一起

### 第一期：随机属性装备实例模型（先打地基，4 号全靠它）

1. `server/src/store.ts`：`ItemRecord` 新增可选字段 `random?: {mainAttr: Str2[]; specificAttr: Str2[]; appAttr: Str2[]}`（键为属性名、值为数字字符串）以及 `fuhua?: {type: number; attr: ForgeAttr[]}`。老存档缺字段时按「没有随机实例」处理，不迁移旧装备。
2. `server/src/equips.ts`：加一个 `randomAttrsFor(tempId, uuid?): {mainAttr, specificAttr, appAttr}`，按 `EquipRandomData` 的 `mainAttrName_0..3` 过滤空串、`specificName/specificRate`（`0.6;0.4`）与 `appAttrName/appAttrRate` 做确定性抽取（建议以 `uuid` 为种子哈希，避免每次登录属性漂移，也便于复现测试）。纯展示用途（1291 预览）用同一函数但传「假 uuid」或固定种子；实际转化落库时才用真 uuid。
3. `server/src/playerview.ts:91` 的 `itemInfoOf()`：优先级改为「实例随机属性 > `cfg.mainAttr`」，即 `it.random?.mainAttr ?? cfg?.mainAttr ?? []`；`isRandomAttr` 保持 1（客户端靠它决定走 `mainAttr` 数组分支）。`specificAttr/appAttr` 同理。这一处改完，全仓 `mainAttr:[]` 硬编码才不会继续制造空数组；14 处硬编码要逐处审：只有「展示真实背包装备」的路径才换 `itemInfoOf()`，邮件/奖励预览等没有实例的继续保持空数组，不要为凑覆盖率乱填。
4. 合同不变式：`proto/gamepb.proto:349-369` 的字段顺序与 `Str2Msg{strValue,strValue2}` 名字不改；`forgeAttr/appAttr` 当前「repeated 不能为空」的约束（`playerview.ts:86-88` 注释）继续遵守。

### 第二期：四条号接线（地基通过后再做）

1. 1291：按 `itemInfo.uuid` 找 `ItemRecord` → 取 `getEquip(tempId).syTransformCost` 与 `place` 对应的 `moHeZhuanHuaData.costBase` → 用第一期函数生成「+1 跃升等级」的预览属性 → 回 `AttrTypeReq`。不扣费、不改存档（纯预览）。
2. 1292：同一校验 + 扣货币/道具（客户端 `MagicZhuanHuaView.onShowCost` 已展示 `costBase`，服务端按同一公式算钱，别再编一个）→ 把预览属性写进 `ItemRecord.random`、`itemLv+1`（或按 `syTransformCost` 的区间表推进）→ 回 `IdMsg{str: uuid}` → 登录/背包推送的 `ItemInfo` 才有真属性。
3. 1303：腐化成本同样来自 `moHeZhuanHuaData.costBase`（若客户端另有腐化成本表，先核实 `server/data/config` 再写）；成功时确定性抽一条 `ForgeAttr` 写入 `ItemRecord.fuhua`，回 `FuhuaResp{result:0,forgeAttr}`；失败回 `{result:1}` 且不动存档。
4. 1304：客户端本地就能清 `fuhuaType`/`fuhuaAttr`；服务端只需 `ack`（无 body），但 `resp['1304']=null` 会让 `encodeResp` 抛错 ⇒ 必须在 `proto/hot/msgmap.json` 补 resp 类型（如 `IdMsg`）后再实现，或维持沉默并在 ROADMAP 保留 1304 为「协议不可下发」。**本轮不擅自改协议表。**

## 五、验收门槛（开工前先登记，防止「做完不算」）

- 轻量门禁：语法检查 + 随机属性函数单测（同 uuid 两次结果一致、不同 uuid 会变、`mainAttrName` 空串被跳过）+ 隔离服 HOT/OLD e2e 各两轮 + 默认表 regress 40/0 + `COVERAGE_GATE_GREEN` + `PROTO_COMPAT_FULL_OK` + `roadmap --check`。
- 完整八步：真机前必须按用户授权走 `--keep` 部署 + 人工验收；不能只靠离线探针宣称完成。
- 数字预期：第一期做完 S2C / sends 不变（只是 `ItemInfo` 值变真）；第二期若 1291/1292/1303 都接通，C2S gap 15→12、S2C gap 70→67；1304 只有补 resp 类型后才计入（再 -1）。**不要提前改数字凑覆盖率。**
- 反例保护：向 `itemInfoOf()` 注入一个 `ItemRecord.random`，断言 `mainAttr[0].strValue2` 变成非 0 数值且客户端 `parseInt` 不再 NaN；断言腐化成功后 `EquipTipsBodyView` 能读到 `fuhuaAttr[0].attrName`；断言 1304 在 resp 仍为 null 时不发帧、不抛 `no response type`。

## 六、本轮不建议做的原因（诚实边界）

- 改 `ItemRecord` / `ItemInfo` 会动所有装备展示路径（背包、邮件、奖励、公会战、精造），属于**多轮工程**，不是一轮文档改动能覆盖。
- 1304 的协议表缺口涉及热更表修正，属于用户口径②「协议不可下发默认不投入」的范围，除非先补表并重新评估。
- 本轮用户要求「先复审归类、无安全可实现号则归档收口」，因此只出建议，不改产品代码。
## 七、第一期落地记录（第 214 轮，产品代码）

- `server/src/equiprandom.ts`（新增）：加载 `server/data/config/EquipRandomData.txt`，导出 `equipRandomOf(tempId)` / `allEquipRandom()` / `pickByRate(names, rates, seed)` / `pickRandomNames(def, uuid)`。**只产出属性名，不产出数值**——数值口径由调用方决定（见下条）。
- `server/src/store.ts`：`ItemRecord` 新增 `random?: { mainAttr, specificAttr, appAttr }` 与 `fuhua?: { type, attr }`。老存档没有这两字段 ⇒ 回落配置固定属性，与第 213 轮之前的行为逐字节等价。
- `server/src/playerview.ts`：`itemInfoOf()` 改为「实例优先、配置回落」（`mainAttr`/`specificAttr`/`appAttr` 三处），热更分支新增 `fuhuaType` / `fuhuaAttr`；旧表不发这两个字段，避免把 `SEND_KEY_DROP_OLD` 从 1 推到 2。
- `tools/check-equiprandom.mjs`（新增）：旧表 16 项 / `PROTO_DIR=hot` 17 项断言，覆盖配置解析（`F01000001` main=`minAttackVal,maxAttackVal`、specific=`naiLiVal,liLiangVal` 权重 0.6/0.4）、确定性（同 uuid 恒定）、权重分布（2000 次实测 0.55–0.65）、单元素池与空池边界、实例优先与模板回落、`fuhua` 只在热更表出现。
- 抓包对照（`captures/traffic-*.jsonl`）：官方 `S2C_10` 里 `E02010001` 发 `itemLv=10`（= `needLv`），配置 `itemLv=15` ⇒ **`itemLv` 保持 needLv 语义，不改成配置 itemLv**；`random=1` 模板（如 `F01000001`）在抓包里只出现过一次且属性为空，**没有任何官方随机实例数值样本**。

### 14 处手写 `mainAttr: []` 审计结论

| 位置 | 用途 | 本期处理 |
| --- | --- | --- |
| `server/src/index.ts:546`/`551`、`:11882`/`:11887`、`:11389`/`:11410`、`:13375`、`:11836` | 邮件/宝箱/奖励落包，手里有真实 `ItemRecord` | 本应走 `itemInfoOf()`，但它的 `itemLv` 取配置 `itemLv`，与官方抓包的 `needLv` 语义不一致；直接切换会改变线上下发值 ⇒ 数值口径定案后统一改（同时把 `itemLv` 语义一并对齐） |
| `server/src/index.ts:9978`/`9983`/`9998`/`10016` | S2C 68/63 升阶、突破预览包 | 服务端自算预览，不涉及背包实例 ⇒ 保持空数组 |
| `server/src/guildwar.ts:518`、`actpush7.ts:332`、`huozhan.ts:402`、`worldview.ts:266`、`kaorou.ts:691`、`returnactivity.ts:179` | 战斗/活动快照里的展示装备 | 无实例归属（他人或临时构造）⇒ 保持空数组 |
| `server/src/index.ts:9305`、`:14943` | 一次性构造的展示包 | 同上 ⇒ 保持空数组 |

结论：`random` 一旦在发放时写入，**任何改走 `itemInfoOf()` 的路径会自动带真属性**；未改造路径仍发空数组，与今天完全一致。这次改动是「加了一条数据通路」，没有改任何现有下发值。

### 仍然阻塞的：随机属性数值基准

`EquipRandomData.txt` 只有属性名与权重，没有数值；`EquipsData.txt` 里 `random=1` 的 4088 行属性列全空；`JingzaoData.txt` 的 `attrKey` 全集不含 `minAttackVal`/`maxAttackVal`。因此「洗出来的属性到底是多少」必须选一个基准，否则 1291 的预览、1292 的写入、1303 的腐化都没有可算的值。

### 抓包全量扫描（2026-11-20，第一期的决定性证据）

- 范围：`captures/traffic-*.jsonl` **677 个文件 / 4.7 GB / 3,310,652 行**，逐行扫（`node /workspace/.tmp/scan_captures.mjs`，临时脚本未入库）。
- 结果：带非空 `mainAttr` 的只有 **631 行**，覆盖 **11 个 tempId**，逐个比对 `EquipsData.txt` 的 `random` 列 —— **全部是 `random=0` 的固定属性装备，`random=1` 模板命中 0 个**；这 11 个 tempId 在配置里全都存在（没有未知 id）。
- 结论：官方服务端从未在这批流量里下发过随机属性装备的实例数值。配合「`EquipRandomData.txt` 只有属性名与权重」「`EquipsData.txt` 的 `random=1` 4088 行属性列全空」「`JingzaoData.txt` 的 `attrKey` 不含 `minAttackVal/maxAttackVal`」，可以判定：**随机属性的数值规则既不在仓库里，也不在抓包里**。
- 影响：1291 的「转化后属性」没有可算的值 → 1292 写不进实例、1303 的腐化属性同理。第一期地基（实例模型 + 下发优先级）因此是这条链路上**唯一能在本地验证的部分**，再往下要么拿官方数值规则，要么明确采用标注过的本地近似口径。

