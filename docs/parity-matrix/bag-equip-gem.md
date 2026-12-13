# Module 3：背包/装备/宝石/铁匠铺 语义对齐矩阵（bag-equip-gem）

> 生成日期：2026-12-12 | 基线 HEAD：`744bf72` | 真源：`client-hot-486/` + `proto/hot/` + `server/data/config/` | **只读审计（未修改 `server/src/` 业务代码）**，本批仅产文档
> 工具基线：`docs/parity-matrix/proto-index.json`（`bag_equip_gem_forge` 域 134 号）、`ack-only.json`、`table-consume.json`；协议号范围 = INDEX.md「背包/装备/宝石/铁匠铺」行（C2S 133 / S2C 124，去重 134 号，含跨模块双归属）。
> 审计方法：三路并行只读取证（服务端 handler 逐号 / 客户端发送接收语义 / 配置表字段消费检索）+ 主线程复核候选行号。审计维度（七维）：协议语义、校验与扣减、发奖落盘、字段消费、状态机与持久化、数值公式与边界、表驱动效果覆盖（枚举/类型值级）。

## 1. 审计范围与结论摘要

- **范围**：134 个协议号（见附表 C 全清单）+ 通用背包/穿戴/强化/宝石镶嵌路径 + 相关配置表（EquipData/EquipsData、BaoShi* 14 表、GongMing/Suit、FuWen*、HechengData 等，以表实际存在为准）。服务端映射：`modules/bag_equip/*`、`modules/blacksmith/*`、`core/bagslot,itemframe,grant,items,equiprandom,progress`、`shared/equip/*`、`modules/shop/magicbox.ts`。已结算模块（发奖 RW、talents TC）的已修项仅复核不重报：20R 强化 53/54 消耗口径与库存回推、63 花费/上限/材料、553 两笔先校验再扣、23i 宝石默认属性（`BaoShiShouXingData` 定名 + `BaoShiData.mainAttrPars/specialAttrPars2`）均复核为现行已修。
- **缺陷统计**：BG-001/BG-002 已于 batch27b、BG-003/BG-004 已于 batch27c、BG-005/BG-006 已于 batch27d 修复 FIXED_VERIFIED；BG-009/010/011 已于 batch27e 修复 FIXED_VERIFIED、BG-008 FROZEN（无客户端入口）、BG-012 FIXED_VERIFIED（str 仅诊断透传登记）；BG-015/BG-016 已于 batch29d 修复 FIXED_VERIFIED（BG-016 保底真逻辑拆出另立项）；BG-017 已于 batch30a 只读诊断登记、batch30d 排序收口 FIXED_VERIFIED（布局待客户端预制体补丁定案）；余 BG-007 OPEN（已登记确认现状、定性待 BG-014 抓包），另 DEFERRED_CAPTURE 2 条（BG-013/014）、FROZEN 4 号（1291/1292/1303/1304，见 §4）、WONTFIX 2 类（装备随机词条数值与掉率，见 §4）。
- **最高风险**：BG-001（C2S_6 count 非数字 → NaN 落盘污染存档）为本模块唯一 P0：客户端正常路径 count 恒为数字，触发面是畸形/改包请求，但一旦落盘 `count=null` 后续所有背包逻辑读到 null 计数，属于存档完整性缺陷。
- **表驱动最大缺口**：BG-003/004/005 —— `EquipsSuitData`（331 行装备套装）、`EquipsGongMingData`（装备共鸣）、`BaoShiBWCiTiaoData`（部位洗练词缀效果）三表服务端零消费，客户端描述/展示均写明属性收益，玩家穿齐套装/攒满共鸣得不到任何加成。

## 2. 缺陷矩阵（BG-001 ~ BG-014）

| Defect ID | 协议号 / 表字段 | 缺陷类型 | 优先级 | 客户端证据（文件:符号:≤200字片段） | 服务端现状（文件:行号） | 存档影响 | 状态 |
|---|---|---|---|---|---|---|---|
| BG-001 | `6 UseItemReq.count` | 校验与扣减 + 状态机与持久化 | P0 | `client-hot-486/ItemManager.ts:sendUseItem`: `{tempId,count:e,uuid:t.uuid,indexNum:n}`，count 为使用数量（正常路径恒数字）；使用成功后 `0==e&&setCd` 才登记 CD | `server/src/modules/bag_equip/index.ts:1515` `const want = Math.max(1, Number(d?.count ?? 1));` 后 `:1531-1532` `const n = Math.min(want, it.count); it.count -= n;` —— count 非数字串时 want=NaN、n=NaN，`it.count` 变 NaN，JSON 落盘为 null，且 removed=false 走 uptList；全程未校验 canUse/整数范围 | 是（已污染存档的 count=null 行需修复时清洗） | FIXED_VERIFIED (batch27b) |
| BG-002 | `52 EquipPutOnReq` | 校验与扣减 | P1 | `client-hot-486/ItemManager.ts:putOnEquip`: `{currIndexX,currIndexY,tarIndexX,tarIndexY,uuid:t.uuid}`，uuid 语义为「要穿的那件装备」；52 客户端仅弹绑定二次确认，无非装备过滤 | `server/src/modules/blacksmith/index.ts:839` `const info = isEquipId(it.tempId) ? getEquip(it.tempId) : null;` 之后 `:849-859` 无条件 `it.bag = tx; it.slot = ty;` 并 save —— info 为 null（材料/道具/未配表 tempId）时 ty 回落 0，仍被写入已穿页（bag=2/3），后续战力统计只算 equipUse 页可能误计，装备页被非装备占用一格 | 是（误穿页的非装备行需修复时迁回装备包维度 4） | FIXED_VERIFIED (batch27b) |
| BG-003 | `EquipsSuitData` 全表 + `EquipsData.suitID` | 表驱动效果覆盖 | P1 | `client-hot-486/ConfigManager.ts:getEquipSuitDataBySuitId`: `static getEquipSuitDataBySuitId(a){let t=this.getAllData(p.EquipsSuitData),n=[];for(let e=0;e<t.length;e++){const i=t[e];i.type==a&&n.push(i)}return n}`；`EquipTipsBodyView.ts:showNormalSuit` 按 `suitID` 展示套装件数与属性（desc 如「（2）套装：+30攻击和法术强度」「（4）套装：使你的暴击几率提高3%」） | 服务端全仓检索 `EquipsSuitData`/`suitID` 在 `server/src` **0 命中**（转发 `StrenTaoZhuangData` 强化阶套装与本表无关）；331 行套装的 `equipIds/num/basicMP*Par/repel` 无任何结算路径，玩家穿齐得不到加成。batch27c 已接：新 `shared/equip/suitgongming.ts` 通用汇总（equipIds 明细计数+itemLv 门槛、只算 equipUse 页），`combatstat` 进攻击/护甲/面板键 5/6/7/8/9/12/16/17/28，暴击率并入施法判定；效果档 74 行、`baoJiVal` 等无公式字段登记不做 | 否（按已穿戴实时重算，无迁移） | FIXED_VERIFIED (batch27c) |
| BG-004 | `EquipsGongMingData` 全表 | 表驱动效果覆盖 | P1 | `client-hot-486/RoleEquipGongMingDlg.ts:refresh`: `c.getItemsInfo(g.bodyEquip1).filter((t=>t&&1==t.source))` 统计已穿件数后 `h.getAllData(m.EquipsGongMingData)` 渲染各档（3 件护甲+5%、5 件生命+5%、8 件攻击/法强+2%、10 件 +3%）；`RoleZhuangBeiView.ts:onLoad` 同样加载 `gongmingArr`（`R.getAllData(V.EquipsGongMingData)`） | 服务端全仓检索 `EquipsGongMingData`/`GongMing` 在 `server/src` **0 命中**；6 行共鸣档（syId/num/basicMP1Id/basicMP2Id）的百分比加成从未进入属性计算，Dlg 满档与面板不一致。batch27c 已接：已穿当前页件数达 3/5/8/10 档累计（表实际 4 行，任务书「6 档」与表不符已记疑问），`defenseRate` 进护甲、`hpRate` 进血上限、`attack/magicStrenRate` 进攻击段；`source==1` 客户端过滤因服务端从不下发 source 按已穿等价计数（推断，见报告） | 否（实时重算） | FIXED_VERIFIED (batch27c) |
| BG-005 | `BaoShiBWCiTiaoData` 全表（部位洗练词缀） | 表驱动效果覆盖 | P2 | `client-hot-486/BaoShiChaCaoView.ts:showChaCaoInfo`（节选）：`if(!n){const t=p.getData(x.BaoShiBWCiTiaoData,i.chaCaoAttr[0].strValue);l=t.desc}` —— 客户端先查词缀表 desc 展示词缀名（行例：`bs_bossDamage1`addBuffBySourceType`bs_bossDamage`-1`「对首领伤害增加2%」）；`BaoShiManager.ts:getLabelColor` 同表判色；1966 回包 `chaCaoAttr[0].strValue/strValue2` 即词缀键+数值 | 服务端全仓 `BaoShiBWCiTiaoData`/`BWCiTiao` **0 命中**（`server/src/modules/shared/equip/baoshi.ts` 只消费 `BaoShiBWXiLianLvData` 经验档做槽位经验，不消费词缀本身的 attr/attrVal/duration）；1970 洗练出的词缀只落展示值、对首领伤害等效果类词缀不结算。batch27d 已接：`bsCitaoBonusOf` 按已保存 attr 实时汇总（普通属性名进护甲/攻强/血上限/四维/减伤键、attackmagic/limingzhi 按色宝石等级和进攻强率/四维率），`combatstat/progress/playerview` 同源接线；boss/jingying/highHp/lowHp 条件效果与无公式字段登记不做（见报告） | 否（按槽位已落词缀实时结算） | FIXED_VERIFIED (batch27d) |
| BG-006 | `63 EquipUpgrade` 回包字段 | 字段消费 | P2 | `client-hot-486/EquipUpgradeDlg.ts:onEquipUpgrade` 发送 `{strValue:uuid,intValue:currIndexX}` 后 `onRefreshUpgrade` 读 `jieji/mainAttr/specificAttr` 写回 itemInfo 重绘（WXMJ 版 `EquipUpgradeView.ts:onRefreshUpgrade` 同） | `server/src/modules/blacksmith/index.ts:791` `ctx.send(63, { mainAttr: [], specificAttr: [], spirit: row.costSpirit, jieji: next, equipUUID: target.uuid, upgradeEquipLv: next }, 0, uuid)` —— mainAttr/specificAttr **恒空数组**；服务端 upLv 已落库且 S2C_10 带实例属性，但 63 回包喂空数组，升级后详情面板属性不刷新（须靠重拉 10 才恢复）。batch27d 已修：63 回包改走 `bagItemInfoOf` 同链取实例真值（random → 静态 → 表）填 mainAttr/specificAttr | 否 | FIXED_VERIFIED (batch27d) |
| BG-007 | `1965/1968` 宝石洗练计费时点 | 校验与扣减 + 数值公式 | P2 | `client-hot-486/BaoShiXiLianDlg.ts:onXiLianClick`：`sendMsg(I.C2S_1965,{strValue:chaCaoInfo.id,intValue:0}),this.isBaoCun=!1`（预览）；关闭未保存弹 001127（`BaoShiXiLianDlg.ts` 未保存二次确认）—— 客户端语义是「预览→决定保存/放弃」；同族 61/67 均 type=0 预览不落库、1 才保存 | `server/src/modules/bag_equip/index.ts:640-643` 1965 `bsGemRefine(p,d?.strValue,false)` 后即 `bsSpend(ctx,p,r.costs)` 并 `world.save()` 扣费；1968（`:665-668`）保存时无任何扣费。`baoshi.ts:411-420` 预览生成 pending 并返回 refine/refine2 costs。即每次点「洗练」预览都真实扣材料、放弃保存也不返还；与官服口径（预览扣费 or 保存扣费）未经实抓确认，语义与 61/67 两阶段惯例不一致，列为缺陷并入 BG-014 一并取证定性。batch27d 登记确认现状：1965 预览即扣（bsSpend 本帧）、1968 保存免费保持不变，`bag_equip/index.ts` 1965 头登记注释 + 行为测试锁定现状，定性待 BG-014 抓包后另批改计费时点 | 否（批27d未改扣费时点；后续修复时仅改计费时点，不改存档结构；已多扣材料不回溯补发，登记） | OPEN |
| BG-008 | `BaoShiHeChengData` 宝石合成表 | 表驱动效果覆盖 | P3 | `client-hot-486/ConfigManager.ts` 仅登记表名 `a.BaoShiHeChengData="BaoShiHeChengData"`，全仓客户端无玩法引用（61 行：`1`1001`1级红色宝石`50001;10002`10;1000`10`）；1054 合成口走 `HechengData`（藏品等，服务端 `shop/index.ts:900` 已接） | 服务端全仓 `BaoShiHeChengData` **0 命中**，且无任何协议以本表为真源。客户端亦无入口 ⇒ 当前无玩家可达路径，登记为低优覆盖缺口，待客户端入口取证后再定级 | 否 | FROZEN (batch27e：客户端无玩法入口，仅 ConfigManager 登记表名，1054 走 HechengData) |
| BG-009 | `1970 intValue2` 跳过动画参数 | 字段消费 | P3 | `client-hot-486/BaoShiChaCaoXiLianDlg.ts:onXiLianClick`: `sendMsg(m.C2S_1970,{strValue:buWeiAndIndex.strValue,intValue:buWeiAndIndex.intValue,intValue2:this.isSkip?1:2})`，intValue2=1 跳过/2 普通，响应读 `chaCaoLvExp/event`；`BaoShiChaCaoXiLianDlg.ts:showNextInfo2` 读 `chaCaoLvExp` | `server/src/modules/bag_equip/index.ts:676` 仅 `bsPartRoll(p, d?.strValue)`，intValue/intValue2 只进 log（`skip=`）不传结算；部位槽位 intValue 亦未参与。当前数值结果不受影响（经验按表结算），属参数丢弃登记，修复时透传 | 否 | FIXED_VERIFIED (batch27e：1970 intValue2∈{1,2} 透传校验、非域拒绝，数值结果不变) |
| BG-010 | `FuWenRankUpData.mainMagicPars` / `FuWenChouQuData.rewardCost` / `FuWenData.isLaunch` | 表驱动效果覆盖（值级） | P3 | `client-hot-486/FuWen*` 系列读 `FuWenData.mainMagic` 展示（服务端 `gm/attrstat.ts:65` 已消费 mainMagic）；`FuWenData` 1200 行中 802 行 `skillEffect` 非空（如 `buffEffectPromote,rfnzh#0#0#0#0#300;buffTime,rfnzh#120000;addBuffRandom,rfnzh#1`） | `mainMagicPars`（6300 行）服务端 **0 命中**；`rewardCost`（16 行均 I0020009）**0 命中**（现行走 FuWenChouQuData.assembly/proportion）；`isLaunch` **0 命中**；`skillEffect` 经 `fuwen.ts:42` 注释明示 client-only 设计（客户端 `SkillManager.getFuwenAttrChangeValue` 自行累加），本条不重复立项、仅登记其余三列待按表核价 | 否 | FIXED_VERIFIED (batch27e：990 并入升阶 pars 且只算启用符文；982 道具抽改扣符文券 I0020009 且 kind=1 不吃免费次数；isLaunch 全表空登记不做) |
| BG-011 | `BaoShiData.num` / `resetItem2`、`EquipsData` 价格列、`ItemData` 数量列 | 表驱动效果覆盖（值级） | P3 | `cp server/data/config/BaoShiData.txt`（60 行 num 恒 13；42 行 resetItem2 非空如 `10004,50`）；`EquipsData.guildPrice1/guildPrice2/dmjMinGoldPrice/syTransformCost/starUpgradeAttr`；`ItemData.canSynthesis/sumLimit/haveLimit/timeLimited` | 上述列服务端全仓 **0 命中**（`BaoShiData.costItem/quantity/costItem2/quantity2` 已消费，`resetItem2` 与上行第二材料未消费；`EquipsData.maxStarUpgrade` 仅 1 处解析无效果路径）。多数为展示/限购类列，是否进结算须逐列核客户端引用后分批处理，本批只登记列级清单不扩散定级 | 否 | FIXED_VERIFIED (batch27e：1967 重置扣 resetItem/resetItem2；268 存取结 guildPrice 帮贡；升星 zhiXu/hunLuan 进面板 507/508；num/dmjMinGoldPrice/syTransformCost/sumLimit/haveLimit/timeLimited 客户端无结算引用登记不做；canSynthesis 查实 1054 目标口径与材料口径不一致登记不加硬门禁) |
| BG-012 | `70` 装备对比筛选参数 | 字段消费 | P3 | `client-hot-486/EquipTipsBodyView.ts:onRoleCompare` 发送后读 `viewPlayer` 渲染对比列表 | `server/src/modules/bag_equip/index.ts:1690` 70 handler 收 `d.str` 仅 log，遍历 liveCtxs 返回 viewPlayer，未按 tempId/d.str 筛选候选。纯展示语义，误报成本低，登记低优 | 否 | FIXED_VERIFIED (batch27e：70 str 经 EquipCompareManager.getCompareData 查证仅诊断，候选集恒含本人不按 tempId 过滤，日志透传登记) |
| BG-013 | `1411` 预赛进入 / `1414` 正赛进入 | 协议语义 | P3 | `client-hot-486/GuildMoTaItem.ts:<anon>`: `case"button_enterPre":I.sendMsg(_.C2S_1411),A.isShowPreHint=!0;break;case"button_enterMain":I.sendMsg(_.C2S_1414),A.isNormalEnter=!0,A.isShowTransport=!0` —— 纯发送、本地置位，响应字段 proto-index 无记录 | 服务端 1411/1414 **无 handler**（全仓 0 命中）；1402 报名、1406/1407 排行已接。缺失后果：预赛/正赛进入无服务端相位校验，客户端本地置位后直接进场。相位机口径（报名窗/预赛期/正赛期）需官服时序取证，本批标 DEFERRED_CAPTURE 不猜 | 否 | DEFERRED_CAPTURE |
| BG-014 | `1965` 预览扣费官服口径（与 BG-007 关联） | 数值公式与边界 | P3 | 同 BG-007 客户端两阶段语义证据 | 服务端现行「预览即扣、保存免费」（`bag_equip/index.ts:640-643` vs `:665-668`）。孰对孰错取决于官服单次洗练的材料扣除帧序（1965 帧是否带 S2C_10 扣减推送），仓库内无样本。取证路径：官服抓包一次完整洗练（1965→1968）看扣减帧位置，或真机录屏材料数变化时点。未取证前 BG-007 不得按任一口径单方改动计费 | 否 | DEFERRED_CAPTURE |

## 3. 已核无差异（Verified No Differences）

- **强化链 53/54/72**：20R 已修口径复核无残留（`blacksmith/index.ts:921` 按 type/verNum 取价、`shared/equip/strengthen.ts` 库存回推）；`RoleQiangHuaWxmjView.ts:onClickQianghua` 只发 3 字段的双版本兼容，服务端以缺省补齐，复核可用。
- **宝石镶嵌主链 1961/1962/1963/1964/1966/1967/1972/1973/1974/1976/1977**：23i 已修（默认属性 `BaoShiShouXingData` 定名 + `mainAttrPars/specialAttrPars2`、槽 id 解析、阶段共用 id 塌陷）；1961 strs 批量激活、1963 槽 id 升级、1964 替换退料、视图重拉 1966/1977 联动均与客户端证据一致（发送/接收符号见附表 C）。
- **穿戴/脱下/移动/锁定 51/56/57/58**：51 uuid+坐标脱装备（`blacksmith/index.ts:893`）、56 gm 锁（`gm/index.ts:567`）、57 两格互换（`gm/index.ts:581`）、58 装备页切换（`blacksmith/index.ts:1027` 合法值门禁）复核合理；52 唯一缺口为 BG-002 非装备校验。
- **分解族 59/60/66/89、精造族 61/62/67/68/69、升级/精炼 63/64（除 BG-006 回包空数组）、升星 71**：守卫（已穿/锁/镶宝石/精造）、两阶段 pending、S2C_32 结算面板、S2C_65 设置同步、`takeLastRawIds` 兜底 89 列表均复核与现行一致。
- **银行 551-555**：20R 后 553 两笔先校验再扣复核无残留；551 存取、554 改名图标、555 清页均有校验+save+S2C_10 联动，与客户端 `Bank*` 发送符号一致。
- **陈毅/圣痕 561-569、坐骑 681-688、幻化 691-700、外观 521-526（526 客户端无引用、服务端已接卸下）、藏品 81-83、符文 981-988/991-997、合成 1054（HechengData）**：逐号复核校验/扣费/save/回执完整，未发现新的只回话桩；`ack-only` 在本域的疑似标记经逐号复核均为有载荷或有写入（宝石/银行/坐骑族），不另立项。
- **65（S2C-only DecomposeSet）与 88（无 req/resp，客户端取消时发后即关窗）**：服务端无 C2S handler 属预期（65 由 60 成功后推送、88 为 fire-and-forget），复核无差异。

## 4. 冻结与不追踪登记（FROZEN / WONTFIX）

| 项 | 依据 | 登记状态 |
|---|---|---|
| 魔盒转化 `1291` / `1292` | `SelExtendEquipDlg.ts:onBtnClick` 发 `{str:uuid}`、`MagicZhuanHuaView.ts:onClickEvent` 发 `{str:uuid}`；服务端无 handler，`shop/magicbox.ts:34` 明示「1291/1292（转化）与 1303/1304（腐化）没做」 | FROZEN（docs/STATUS.md 冻结边界：等官服随机属性数值或含实例抓包） |
| 魔盒腐化生成 `1303` | `MagicCorruptionView.ts:onClickEvent` 发 `{str:uuid}`，回包读 `result/forgeAttr`；`blacksmith/forge.ts:41` 载明 1303 侧消耗 `EquipsStageData.fuhua` 列、生成侧 deferred-external | FROZEN（同上；1304 清腐化已实现且只清状态不生成数值，维持现状） |
| 掉率 / 装备随机属性数值（`EquipRandomData` 词条数值池、洗练权重 `BaoShiXiLianData.weight`、精造幸运 `jingZaoLucky` 分布） | 用户决定不追（AUDIT_PLAN §1.6 WONTFIX 口径）；服务端 `core/equiprandom.ts` 消费链存在，本批不审数值分布 | WONTFIX |
| 玩家交易 / 玩家寄信（无 C2S 入口）、跨服 42/43、技能改造 114-122、团本许愿 724/725、年兽 751、客服码 779、i18n 弹窗 1795 | docs/STATUS.md §4 冻结边界（不在本模块 134 号内，仅交叉声明避免误报） | FROZEN |

## 5. 附表 A：本模块配置表消费盘点（已确认消费，排除误报）

| 表 | 已消费列/路径 |
|---|---|
| `EquipRandomData` | `mainAttrName_*/specificName/specificRate/appAttrName/appAttrRate` → `core/equiprandom.ts:57-60,100,153` |
| `EquipsUpgradeData` / `EquipsRefineData` / `EquipsStageData` | `upgradeAttr_typeN`（`blacksmith/upgrade.ts`）、`refineAddattr/refineAddattr1`（`blacksmith/refine.ts:91`）、`jingZaoCost/jingZaoLucky/fuhua/jinghua/chongzhi_*`（`blacksmith/forge.ts`、魔盒 1304） |
| `BaoShiData` / `BaoShiShouXingData` / `BaoShiXiLianData` | `mainAttrPars/specialAttrPars2/costItem/quantity/costItem2/quantity2`（23i 默认属性）、洗练池 `weight/refine/refine2`（仅洗练路径消费） |
| `FuWenData` / `FuWenUpgradeData` / `FuWenRankUpData.mainMagic` / `FuWenChouQuData` / `FuWenAwardData` / `FuWenChooseData` / `FuWenFuliData` / `FuWenDuihuanData` | → `bag_equip/fuwen.ts`、`shop/fwdsp.ts`、`gm/attrstat.ts:65` |
| `HechengData.synthesisCeiling`、`StrenTaoZhuangData.magicsPars` | → `shop/hecheng.ts:86`、`shared/equip/strengthen.ts:296` |

## 6. 附表 B：按客户端业务域的协议复核计数

- 134 号中：有 handler 且复核无差异 119 号；有 handler 但存在 BG 缺陷 11 号（6/52/63/70/1965/1968/1970 + 符文/价格列涉及的 981-988 中 3 号以列级登记）；无 handler 且客户端有期望 1411/1414（BG-013）；无 handler 且属冻结 1291/1292/1303（§4）；S2C-only/无请求 65/88 复核无差异。
- 疑似只回话（`ack-only.json`）在本域的标记（1961-1977 宝石族、551-555 银行族、681-688 坐骑座、981-988 符文族等）经逐号复核均为有载荷回包或有状态写入，不构成缺陷（仅 1969 礼盒为纯 ack 已知桩，客户端收到后自重发 1966，`shop/index.ts:471`，低优观察不立项）。

## 7. 附表 C：134 个协议号全清单（域 `bag_equip_gem_forge`）

6, 12, 51, 52, 53, 54, 55, 56, 57, 58, 59, 60, 61, 62, 63, 64, 65, 66, 67, 68, 69, 70, 71, 72, 81, 82, 83, 88, 89, 103, 188, 222, 268, 269, 371, 375, 409, 413, 421, 422, 461, 481, 501, 502, 503, 504, 526, 551, 552, 553, 554, 555, 561, 562, 564, 565, 566, 567, 568, 569, 581, 681, 682, 683, 684, 685, 686, 687, 688, 691, 692, 694, 695, 696, 697, 698, 699, 700, 981, 982, 983, 984, 985, 986, 987, 988, 991, 992, 994, 997, 1054, 1207, 1216, 1291, 1292, 1293, 1294, 1295, 1299, 1302, 1303, 1304, 1402, 1406, 1407, 1411, 1414, 1581, 1591, 1627, 1807, 1888, 1912, 1913, 1955, 1961, 1962, 1963, 1964, 1965, 1966, 1967, 1968, 1969, 1970, 1971, 1972, 1973, 1974, 1975, 1976, 1977, 2000, 2144

## 8. 下批修复排期建议（Phase 4 串行，每批 ≤5）

| 批次 | 包含 | 主题 | 存档影响 |
|---|---|---|---|
| 27b | BG-001、BG-002 | 输入校验收口（count 整数门禁、52 非装备拒绝）+ 存档清洗 dry-run | 是（count=null 清洗、误穿页迁回） |
| 27c | BG-003、BG-004 | 套装 + 共鸣通用结算（按已穿戴实时重算进 combatStats） | 否 |
| 27d | BG-006、BG-009、BG-012 | 字段丢弃修复（63 回包属性、1970 透传、70 筛选） | 否 |
| 27e | BG-008~012（BG-005 已在 27d 完成） | 列级核价收尾：重置扣费/符文升阶与抽奖券/升星面板/公会仓价格/1970 透传/70 诊断登记 | 否（1967/268 扣费为既有存档字段内扣减，无结构变更） |

> 本批为只读审计批：未改 `server/src/`、未起服、未跑门禁（门禁属修复批职责）；`server/data/world.json` 前后 md5 一致（见批报告）。

## 9. Batch29C 只读诊断增补（2026-12-13，符文召唤不落背包）

| Defect ID | 协议号 / 表字段 | 缺陷类型 | 优先级 | 客户端证据 | 服务端现状 | 存档影响 | 状态 |
|---|---|---|---|---|---|---|---|
| BG-015 | `982` 抽中符文落包 + `8` 号 9 号包下发（`ItemData.packageType=9`） | 落盘包号错 + 查询过滤错 | P1 | `FuwenPackageDlg.ts:refresh` 只读 `getItemsByItemType(0,runePackage=9)` 且按 `vocation` 过滤；`ItemConst.ts ItemIndex{runePackage:9}`；`ItemManager.getCountByIndexX(9)=getConstantIntVal('runePackage')=1200`；`NetClient.ts` S2C_3 回包遍历 11 维含 9 逐个 C2S_8；ItemData mainType=20 共 1500 行 packageType 全 9 | batch29d 已修（待提交号回填）：`core/bagslot.ts effectiveBag` 增 packageType=9⇒9 归一、`grantBagOf` 按 packageType 分流；`index.ts pushBag0` 一处收口（5→foodBag、9→runePackage、余→0，抽奖/邮件/任务/活动发奖全入口同口径），新件写存档 bag=目标包、slot 取目标包空位（`firstFreeSlot` 改按 effectiveBag 统计，未迁移存量不撞格）；`bag_equip/index.ts BAG_IDS=[1..9]` 登录齐套含 9。`test/behavior/batch29d-fuwen-bag9.test.mjs` 18 项（8/10/982/984 逐号锁，修前 12 红修后 18/18 绿）；wire 实测（9929 隔离服）：单抽符文 S2C_10 `currIndexX=9`、抽后 8(0) IFW=0 / 8(9)=11 件、落盘全 bag=9 slot 0..10。存量迁移 `tools/migrate-29d-fuwen-bag9.mjs`（默认 dry-run、幂等、`--world/--apply/--in-place`）：线上奈何桥副本 dry-run 57 行/73 件→bag9（另夜雨飘雪 1 行/1 件），apply 后 slot 0..56 唯一、非 IFW 79 行与券 19 不动、复跑 0 迁移；未对线上 world.json 执行（待主线程批准后另跑，不部署） | 是（存量已脚本化，线上执行另批） | FIXED_VERIFIED（batch29d，见 STATUS） |
| BG-016 | `981/982` 四计数 `zhjCount/zhaoHuanCount/csCount/totalCount` + `todayCount` 文案位 | 回包缺字段语义错（计数同源） | P2 | `FuwenCallDlg.ts:onUpdateView`：`lbCallHint` 直显 `zhaoHuanCount/csCount`（距保底剩余，SCRIPTFANYI000501/000502「再召唤%s次必出史诗+/传说」）、`lbMaxCallCount` 直显 `todayCount`（每日最多文案位）、`lbGoldCallCount` 直显 `bindGoldCount`（今日剩余文案位，73290 即余额，客户端公式缺陷服务端保持真值不改绑金字段）；`totalCountValue=floor(t/100)%2`（t=0→0 显示 hint1、100..199→1 显示 hint2）；红点判 `zhjCount>=singleCallCount(1)` | batch29d 已修计数语义（待提交号回填）：`fuwen.ts fwCountsOf` 统一——`zhaoHuanCount=100-(total%100)`（周期 safetyTip=100，偏 0 为 100）、`csCount=200-(total%200)`（safetyTip2=200，偏 0 为 200）、`zhjCount=cnt(I0020009)` 券余额、`totalCount/total` 与 `todayCount/today` 保留；981/982 经 `fwInfoPayload/fwDraw` 同口径，982 handler 在扣券后复算 `zhjCount` 保证与随后 981 逐字段一致。边界已按客户端分段核（total=0/1/99/100/101/199/200/201 八例锁）。保底抽取本身（到点必出史诗+/传说）本批不做：`rollOne` 仍纯权重，safetyTip/safetyTip2 仅周期常量消费，待官服抓包取证后另批立项（拆出登记） | 否（纯回包值语义） | FIXED_VERIFIED（batch29d，计数语义；保底真逻辑拆出另立项） |

> 与 BG-007/BG-013/BG-014 无重叠（013=公会矿场进入、014=1965 预览扣费官服口径，见 §2）；BG-015/016 编号顺延登记。完整证据、复现明细与分步修复建议见 `/workspace/.tmp/batch29c/report.md`。本增补为只读登记，未改协议处理、未跑门禁（属修复批职责）。


## 10. Batch30a 只读诊断增补（2026-12-13，技能符文行溢出）

| Defect ID | 协议号 / 表字段 | 缺陷类型 | 优先级 | 客户端证据 | 服务端现状 | 存档影响 | 状态 |
|---|---|---|---|---|---|---|---|
| BG-017 | `983` FuWenInfoList 下发条数与 `SkillInfoDlgUI.fuwenContent` 横排布局 | 表行多于单行槽位（8 格横排溢出弹窗） | P1 | `SkillInfoDlgUI.ts:showSkillFuwen` 发 `983{str:数字skillId}`、`onGetFuWenInfo` 按 `e.list` 长度逐格克隆渲染不分桶不去重；预制体 `6732e97f-…json` 中 `fuwenContent` 为 `cc.Layout` 横向单行（`_layoutType=1`、`_spacingX=22`、容器自适应无滚动），8 格总宽约 954px 超 447px 可用区 | `fuwen.ts:143 fwRowsOfSkill` 原用 `skill==||type==` 过滤（全表两域交集为空、逐行 OR 不重复，全 150 技能模拟重复倍数恒 1.0×）；`100013` 实下发 8 条与 `FuWenData` 表行一一对应（影怒/咒锁各四品质）。batch30d 已收口：过滤仅 `r.skill===skillId`、排序 `(quality,id)`→`(type,quality)` 成两组连续块（100013 序 `021,022,023,024,011,012,013,014`，type 字符串序 shushi10 在前）；`fwUpgrade(all)` 共用同函数，985 一键（客户端只传数字 skillId）护栏绿、单件不经此函数。客户端布局补丁只读调查：预制体两份离线副本同 md5 `4820c744…`、cdnroot 无此文件、最小同步=文件+manifest 1 条目、GRID 两行改法风险最低（详见 batch30d 报告 §三），本批未改客户端 | 否（无存档结构变更，排序/过滤纯下发口径） | FIXED_VERIFIED（batch30d：服务端排序收口；横排溢出布局待客户端 GRID 预制体补丁施工定案） |

> 批次报告：`/workspace/.tmp/batch30a/report.md`（含预制体类表解码、整类扫量化、线上存档只读核）。本增补仅登记，未改协议处理、未跑门禁（属修复批职责）。
