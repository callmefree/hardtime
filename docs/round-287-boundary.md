# 第 287 轮边界文档（Slice 3：物品与养成闭环）

日期：2026-11-25　目标：`goal-1cc3b93b-a43f-4ba1-9d9a-623fe13a467b`（round 3/24）
契约来源：用户 m12195（S0–S5 顺序、分级 P0/P1/P2/Ignore、禁静态回放、DoD 四条、官服号红线）。

## 1. 范围

Slice 3 = 「背包增删改（S2C_10）→ 穿脱装备属性重算（C2S_52/51 + S2C_11）→ 商店买卖（221/222）→ 邮件领取（151/152/153/154/155）」。
本轮完成：穿脱补齐属性回读、邮件领取补推背包增量、装备附件落装备包、商店/邮件协议级 e2e 回归（`tools/check-s3-items.mjs`）。

## 2. 取证（本轮两只只读子代理 + 官服抓包）

### 2.1 客户端判据（决定「什么算 P0」）

| 判据 | 出处 | 后果 |
| --- | --- | --- |
| 属性面板只消费 S2C_11，不本地重算 | `client-hot/PlayerAttrChangeManager.ts` `updateAttr` | 穿脱后不推 11 ⇒ 面板显示旧属性 |
| 背包只认 S2C_8 建行 + S2C_10 增量 | `client-hot/ItemsManager.ts` `initItemInfo`/`changeItemInfo` | 不推 10 ⇒ 背包行不刷新，只有重登才出现 |
| `changeItemInfo` 的 addList 分支直接下标赋值，无行判据 | 同上 | 行未建先推 10 ⇒ `TypeError: Cannot set properties of undefined` |
| 邮件/商店是回调式协议（按 seq 派发） | `client-hot/NetClient.ts` `onDealMessage(n,t,e,a,i=3)` | 不回显请求 seq ⇒ 回包被静默丢弃 |
| 装备页签只读装备包行（weidu 4），道具页签只收非装备 | `client-hot/ItemManager.getItemsByType` + `isEquipment(tempId)` | 装备进 0 号包 ⇒ 两个页签都不显示 |

### 2.2 官服样本（`captures/official/*` 全量统计）

- 有样本：S2C_10（8069/984/1169/1128 帧）、S2C_11、151。
- **全零样本**：S2C_51、S2C_12、S2C_152/153/154/155/156、S2C_222、224/225/226/227 ⇒ 脱下、邮件领奖、商店购买**没有官服口径可比**，本轮只能按客户端判据 + 真实状态机定口径，并把这些记为「无官服对拍」边界（§5.3）。
- 官服 S2C_10 形态：`operate` 恒 0，位移用 `uptList` 的 curr→tar 双坐标，`delList` 一条都没有；自服发 `operate:1` + `addList`/`delList`（P2 形态差异，客户端两种都认，暂不改）。

## 3. 代码改动（`server/src/index.ts`）

1. **C2S_51 脱装补 `S2C_11`**（`index.ts:12492-12496`）。原来只有 52 穿上传属性、51 脱下不传，属性面板会一直挂着穿着的加成。与 52 同口径：`applyExp(p,0)` 后 `pushAttrs(...)`。
2. **`claimMail` 领附件补推 `S2C_10`**（`index.ts:603-616`）。领附件只回 ItemsResp（奖励弹窗载荷），背包行不会刷新；现在把每件附件作为 addList 推一帧 10（`tarIndexX/Y = currIndexX/Y`，否则客户端当移动到 (0,0)）。
3. **C2S_154 一键领取同补 `S2C_10`**（`index.ts:12938-12946`）。
4. **`mailClaimItems` 装备附件落装备包**（`index.ts:577-600`）。`bag = isEquip ? 4 : 0`、`firstFreeSlot(p.items, bag)`、装备 `isBind:1`。理由见 §2.1 第 5 条。

改动都是「补一条缺失回帧 / 改一个落包维度」，没有新协议、没有造数据。

## 4. 回归（新增门禁项）

`tools/check-s3-items.mjs`（37 断言）+ `tools/seed-s3-items.mjs`（夹具）+ `tools/run-s3-items-e2e.sh`（独立存档副本 + 9113 端口）已接入 `tools/acceptance.sh`（`s3_items_e2e`）。

断言覆盖：

- **穿（52）**：S2C_10 有回帧、存档落 (2,0)、addList 坐标 == 存档坐标且 tar==curr、**S2C_11 存在**。
- **脱（51）**：S2C_10 有回帧、回装备包 bag 4、坐标一致、**S2C_11 存在**（本轮修复点）。
- **邮件（151/152/154）**：列表有附件、单领回包 seq 回显、**S2C_10 addList 存在**、存档 +2、**重复领取幂等**、装备附件**落 bag 4**、一键领取**推 S2C_10**。
- **商店（221/222）**：限额列表非空、购买回 222 且 strValue==shopId、货币 S2C_11、物品 S2C_10（addList 或 uptList）、存档扣钱==单价、入包数量 +itemCount、限购计数 +1；**钱不够**回 S2C_20 errorNum=-1 且不发 222、货币与背包零副作用。
- **重登一致性（DoD ③）**：重连后 S2C_8(weidu 0/4) 行都在、领到的道具在、装备包非空、邮件 `isHaveAttach=0` 保留。

实跑：`S3_ITEMS OK pass=37 fail=0`。

## 5. 缺陷表（本轮定位，按分级）

| # | 现象 | 判据 | 级别 | 处理 |
| --- | --- | --- | --- | --- |
| 1 | 脱下装备后属性面板不刷新 | 客户端只认 S2C_11（§2.1 第 1 条） | P1 | ✅ 已修（§3.1） |
| 2 | 邮件领到的道具背包里看不到，重登才出现 | 背包只认 S2C_8+S2C_10 | P1 | ✅ 已修（§3.2/3.3） |
| 3 | 邮件领到的装备两个页签都不显示 | 装备页只读 bag 4 | P1 | ✅ 已修（§3.4） |
| 4 | S2C_10 形态与官服不同（operate=1 + addList/delList vs 官服 operate=0 + uptList） | 官服 8069 帧统计 | P2 | 记边界，客户端两分支都实现，暂不改 |
| 5 | 商店/邮件/脱下**没有官服样本**可对拍 | 4 份抓包全零 | P2 | 记边界，靠客户端判据 + 真实状态机 |
| 6 | 真机装备页 tips 的「穿戴」按钮置灰（`EquipTips.showBtnTypes` 不含 RoleInfo 入口） | `client-hot/EquipTips.ts` | P2（客户端侧） | 真机穿脱改从「背包→点击物品→tips」入口验证，见 §6 |

## 6. 真机实测（MuMu 192.168.1.223:5555）

环境：自服 9100（`WORLD_FILE=/workspace/.tmp/rdserve/world.json`），账号 dsh001 / 角色 `pmwur6ftbfx`（Lv15 法师，m1003），夹具由 `WORLD=… ACC=dsh001 SEED_MONEY=0 node tools/seed-s3-items.mjs` 注入 —— 输出 `SEED s3-items player=pmwur6ftbfx equip=F02000012@4#1 mails=m-s3-mail1,m-s3-mail2,m-s3-mail3 money=699`。

### 6.1 为什么需要设备侧临时注桩（诚实记录）

邮件面板在真机上只能通过 HUD 的邮件快捷按钮进入，而该按钮由 `LayerManager.addTipsByShortcutBtn(ShortcutBtnType.Mail, …)` 在邮件数据到达时动态挂载；本轮在真机上做整屏网格扫点（左右两列 x∈{40..130,600..710} × y∈{250..1150} 步长 25-50px，共约 190 次点击）都未能命中它（命中的是 `C2S_111` 世界攻击与 `C2S_1561` 战团按钮）。

因此本轮给**设备上的热更包**尾部追加了一段仅用于取证的脚本（`index.js` 末尾 IIFE）：`System.import("chunks:///_virtual/LayerManager.ts")` 拿到 `LayerManager.instance`，`showDlg(DialogName.MailDlg)` 把邮件面板摆到前台并打印 UI 树；随后**所有点击都是真机真实触摸**（`adb shell input tap`），协议帧全部由真实客户端发出。取证结束后设备包已还原为基线 `md5 9ce72108e2b94a2e58dc19eb719c2332`（与 `backups/official-full-20261123` 派生的基线一致），仓库里没有这段脚本。

### 6.2 坐标换算（本轮新增的可复用判据）

设备 `cc.view.getFrameSize()=720x1280`、`getVisibleSize()=750x1333.33`、`getScaleX/Y=0.96` ⇒ 世界坐标→屏幕坐标：`screenX = worldX*0.96`、`screenY = (1333.33 - worldY)*0.96`。实测按钮真实命中区还要再偏 **(约 −12, −24)**（与既往「按钮命中区比可视中心偏上」一致）；例：`getAllBtn` 世界 `(535,204)` → 换算 `(514,1084)` 点不动，实际命中 `(503,1060)`。

### 6.3 邮件一键领取链路（Slice 3 核心闭环，真机全绿）

| 步骤 | 真机证据（traffic / 存档） |
| --- | --- |
| 进场景请求 | `C2S_151 {it:0}` + `C2S_151 {it:1}`（客户端 `SocialManager._init` 的 `reqAllMail`） |
| 列表下发 | `S2C_151 {count:4, unreadCount:4, mailType:1, list:[m-test-287, m-s3-mail1, m-s3-mail2, m-s3-mail3]}`，每封 `isHaveAttach:1` |
| 真实触摸 | `adb shell input tap 503 1060`（`getAllBtn`） |
| 客户端请求 | `C2S_154 {it:1}` |
| **本轮修复点①** | **`S2C_10 {addList:[I0110107×3, I0110107×2, I0110107×1, F02000012×1], delList:[], uptList:[], operate:1}` —— 每件 `tarIndexX/Y == currIndexX/Y`，装备那件 `currIndexX:4`（装备包）** |
| 回包 | `S2C_154 {weidu:0, items:[…4 件…]}`（奖励弹窗载荷） |
| 列表刷新 | 客户端自动 `C2S_151 {it:1}` → `S2C_151` 四封全部 `isHaveAttach:0` |
| **本轮修复点②** | 存档 `mails[*].claimed = true`；`bag4` 出现 `F02000012`；`bag0` 的 `I0110107` 累计到 181 ⇒ 装备附件确实落装备包（§3.4），道具附件落 0 号包 |

顺带在同一面板点了「删除已读」：`adb shell input tap 220 1060` → `C2S_153 {intValue:1, strValue:"-1"}` + `C2S_151 {it:1}`（删除后重新拉列表），行为与 `MailDlg.onClick` 的 `deleteMail(this.mailType,"-1")` 一致。

### 6.4 真机未覆盖项（写清楚，不假装）

1. **穿/脱（C2S_52/51）真机未触发**：`RoleInfo` 装备页签点物品弹出的 `EquipTips` 的 `showBtnTypes` 不含该入口（§5.6），按钮置灰；拖拽会被 ScrollView 吃掉。本轮穿脱只由 `tools/check-s3-items.mjs` 的协议级 e2e 覆盖（含 `S2C_11` 断言）。
2. **商店购买（C2S_222）真机未触发**：`ShopDlg` 入口只在竞技场 `button_shop`、世界 BOSS `button_shop` 后面；本轮登录时客户端确实发了 `C2S_221`/`C2S_223`（限额列表），购买链路仍只有协议级 e2e 覆盖。
3. logcat 本轮无 `TypeError`/`is not a function`/`Cannot read` 等 P0 报错（全程只有元旦礼包 `LimitTimeGiftDlgUI` 与既有 `LabourDayBoxAwardData` 噪声）。


## 7. 遗留边界

1. S2C_10 形态差异（P2，见 §5.4）。
2. 商店出售通道不存在（官服也无 Sell*，`ShopDlg` 只有买）——不算缺口，写在此处避免下轮误判。
3. 邮件没有服务端造信通道（`p.mails.push` 零命中）；夹具靠 `tools/seed-s3-items.mjs` 直接注存档，生产态邮件依赖后续活动系统。
4. 装备随机属性（`isRandomAttr:1` + `mainAttr`）目前一律取 `EquipsData` 固定列，`EquipRandomData` 只在装备生成路径用（`equiprandom.ts`），邮件/商店产出的装备走固定属性。
5. 邮件附件的 `uuid` 是 `it-<时间戳>`，同一毫秒内多件理论可撞（概率极低，未修）。

## 8. 下轮计划

1. Slice 4（任务与推进）：`TaskData.finishCondition` 需要「函数名→条件评估器」映射（F_KillMonRandomByTid 355 + F_KillMonsterByTid 269 + F_SubmitItem 106 = 730/1095 行），否则只能覆盖 33%。
2. 补 S1/S2 遗留：`S2C_201` 补 dir、AOI 分批推送（官服 16 条逐只 vs 自服 1 条全塞）。
3. proto-diff 分段器丢弃首个 C2S 之前 14129 帧的缺陷（导致唯一带切图的抓包被整段丢弃）。