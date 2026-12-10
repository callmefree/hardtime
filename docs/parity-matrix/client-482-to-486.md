# 客户端 1.0.482 → 1.0.486 模块差异清单

> 真源：`/workspace/.tmp/20k/apk/hardtime-generic-public.apk` 内 `assets/update_res/assets/script/index.js`（9,969,441 B，md5 `0c26f7230150688102728665b0cbc970`），拆出至 `client-hot-486/`（1,442 个模块）。
> 对照：`client-hot/`（1.0.482，1,423 个模块，来自 `backups/cache-20261114-after/update_res/assets/script/index.js`）。

## 1. 总体统计

| 指标 | 数量 | 说明 |
|---|---|---|
| 1.0.482 模块数 | 1,423 | `client-hot/`（保持不动） |
| 1.0.486 模块数 | 1,442 | `client-hot-486/`（gitignore，manifest 见 `tools/audit/client-hot-486.manifest`） |
| 新增模块 | 19 | 见 §2 |
| 删除模块 | 0 | 无删除 |
| 内容变化模块 | 49 | 含 7 个 20k APK 补丁模块（见 §3） |
| 完全一致模块 | 1,374 | — |

## 2. 新增模块（19 个，按业务域归类）

### 万妖王活动（WYWEve，12 个）
- `WYWEveManager.ts`：万妖王活动管理器（活动状态、计数、排行与协议收发）。
- `WYWEveDlg.ts`、`WYWEveBuyCountDlg.ts`、`WYWEveExchangeDlg.ts`、`WYWEveGiftDlg.ts`、`WYWEvePassDlg.ts`、`WYWEveRankDlg.ts`、`WYWEveReliveDlg.ts`、`WYWEveRuQinDlg.ts`：万妖王主界面、买次数、兑换、礼包、通行证、排行、复活、入侵弹窗。
- `WYWEvePlotView.ts`、`WYWEveRevelryView.ts`、`WYWEveSignView.ts`：剧情、狂欢、签到子视图。

### 战团（ZhanTuan / ZT，6 个）
- `ZTChallengeView.ts`、`ZTLiChengBeiView.ts`、`ZTZhuanChangView.ts`：战团挑战、里程碑、专场子视图。
- `ZhanTuanChuanChengView.ts`、`ZhanTuanTalentDlgUI.ts`、`ZhanTuanTalentItem.ts`：战团传承与战团天赋界面/条目。

### 暗影（AnYin，1 个）
- `AnYinNpcDlg.ts`：暗影 NPC 交互弹窗。

## 3. 内容变化模块（49 个，重点模块说明）

### 协议与核心基建
- `gamepb.js`（+10,990 B）：486 新增 protobuf 消息定义（对应 `proto/hot/msgmap.json` 新增 +21 C2S / +35 S2C）。
- `MessageProto.ts`（+4,201 B）：新增 486 请求/响应协议号映射（C2S 727→748，S2C 1064→1099）。
- `ConfigManager.ts`（+572 B）：新增 486 配置表加载注册。
- `RedPointManager.ts`（+1,505 B）：新增万妖王/战团等红点逻辑。
- `LanguageConst.ts`（+786 B）、`Const.ts`（+149 B）：新增 486 文本常量与枚举。
- `NetClient.ts`（+417 B）、`EventCenter.ts`（+364 B）、`script.js`（+533 B）。

### 业务 Manager / Dlg / View
- `ZhanTuanManager.ts`（+8,492 B）、`ZhanTuanDlg.ts`（+721 B）、`ZhanTuanRewardView.ts`（-319 B）：战团系统扩展（传承、天赋、里程碑、专场）。
- `FubenManager.ts`（+276 B）、`FubenRoomDlg.ts`（+583 B）、`FubenView.ts`（+573 B）、`FubenCreateRoom1Dlg.ts`（+434 B）：副本房间与创建流程调整。
- `BonFireSkillInfoDlgUI.ts`（+366 B）、`LikeDaoYingMapManager.ts`（+349 B）、`JingzaoView.ts`（+183 B）、`JingzaoDlg.ts`（+183 B）、`ItemManager.ts`（+155 B）、`KaoRouMainDlg.ts`（+123 B）、`KaoRouFormationDlg.ts`（+120 B）、`HJZCView.ts`（+118 B）、`HuiJinZhanChangDlg.ts`（+115 B）、`DianJinDlg.ts`（+109 B）、`AIManager.ts`（+100 B）、`GameUtils.ts`（+99 B）、`SpringBuyVitDlg.ts`（+89 B）。

### 20k APK 补丁模块（与官方 1.0.486 原版 `backups/official-full-20261123` 的唯一 7 处差异）
- `LoginTest.ts`（+10,689 B）：Patch L 登录页补丁与 20K 记住密码。
- `PlatformManager.ts`（-72 B）、`NativeLogin.ts`（-2 B）、`GuideManager.ts`（+37 B）、`ZunXiangView.ts`（+66 B）、`Relogin.ts`（+1 B）、`MyLog.ts`（0 B 字节数，仅日志调整）：均为已知客户端适配/重连/日志补丁，无未预期改动。
