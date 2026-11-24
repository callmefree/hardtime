# 第 283 轮诚实边界（含 r282 剧情闭环，一次性合并提交）

本轮目标：让官方 1.0.486 真机客户端能走完开场剧情并回到主城，同时把「免 SDK 登录」变成可复现的脚本化流程。

## 一、服务端改了什么

| 文件 | 改动 | 为什么 |
| --- | --- | --- |
| `server/src/plot.ts` | 新增 `PLOT_SCRIPT`（6s/0.6、12s/0.4、18s/0.2、26s/0）；文件头长注释标注「本地设计值·非官方还原」 | 官方剧情 BOSS 诺克蒂丝 lv75 / maxHP 90000 / atk 1367~1454，玩家 Lv1 约 100 HP、攻击 10；真实对打玩家必死且血线永远走不到 60%/40%/20%，客户端的血线对白（`THING_HP_CHANGE` → `getDialogueID`）永远不触发 |
| `server/src/index.ts` `C2S_319` | 玩家在剧情图点「攻击」后起跑时间轴 | 官方就是这个顺序：`skipBtn2` → `C2S_319(Xs_Bs000001)` → 自动寻路到 BOSS |
| `server/src/index.ts` `plotScriptStep()` | 按档位压 BOSS 血（只降不升）+ 推 `S2C_11` + `plotPushOnHp`；最后一档 `hp=0 / dead=true` → `onMonsterDead` → 既有 `S2C_1392` 分支 | 让客户端走到 `showOverDlg()`，进而 `C2S_1393` |
| `server/src/index.ts` 怪物伤害处 | 剧情图内每击伤害夹到「最多掉到 1 HP」 | 客户端 `showSecondStage` 会强写 `net_dead=false`，服务端真把玩家打死只会弹 953 复活面板把过场卡死 |
| `server/src/index.ts` `C2S_1391` | ack 后按 `str` 把玩家 `enterMapAt(jq1001)` | 客户端 `showSecondStage()` 收到 code=0 只做 `isBattle=true` + 播 10005 对白，**切图是服务端责任**；不切则玩家停在自己的 stage2 覆盖层（暗色模糊底图 + HUD），`skipBtn2` 的 `startAutoMoveToMap('jq1001',…)` 因 `curMapId≠jq1001` 走跨图寻路，`searchCrossMapPath(m1001→jq1001)` 必空 ⇒ 只弹一句 SCRIPTFANYI000453 静默卡死 |
| `server/src/index.ts` `C2S_1393` | 回满血 + `enterMapAt(m1001)` | 客户端 `plotOver()` 只做 `lookPlot=2 / closeDlg('PlotMainUI') / showDlg('MainUI')`，**不发切图**；留在 jq1001 就是一块黑图（resId 5006 官方无瓦片） |
| `server/src/index.ts` `C2S_1` | 登录兜底：`plotDone==2` 且 `mapId==jq1001` 的档拉回 m1001 官方落点 | 过场中杀进程/断线会留下永远黑屏的档 |
| `server/src/resproxy.ts` | ① 上游非 200 时同 URL 原地重试 1 次；② `/remote_data/config.ver` 固定应答官方 libfilename `94730`（`RES_CONFIG_VER` 可覆盖） | ① 官方 CDN 对同一瓦片会偶发一次 200 一次 404，客户端把 404 写进缓存 ⇒ 整块地图不渲染；② 见下节 |

## 二、配置包版本：UI 裸 key 的根因（本轮最重要的静态数据发现）

- 客户端 `ConfigManager.loadAllConfig` 用 `u.downLoad("config/config")` 下 zip，逐表取 `<表名>.txt`，缺表打印 `缺少 config data: <表名>`；`decodeData` 里对 `UIFanYiData` / `ScriptFanYiData` 有特判（`p.setTextMap(...)`）——译文表**本该**来自这个 zip。
- 客户端取包版本走 `DownLoadManager.initRemoteConfig`：`GlobalData.bunderVer` 非空就用 `config.<bunderVer>.json`，为空才回退去读 `remote_data/config.ver`。
- 官方真机 `bunderVer` 来自热更配置：`https://open-bzdl.hardtime.cn:9012/sc-api/gameclient/getGameverisonBypid?pid=yxmxttap` 实测返回 `version=1.0.486, libfilename=94730, filename=11171834, url=https://bsy2.highgame.com.cn`。
- 我们此前的自服客户端走的是兜底分支，拿到 `031aa` 的配置包：**519 张表，且完全没有 UIFanYiData.txt / ScriptFanYiData.txt** ⇒ 左上体力/金币、底部按钮等全部显示裸 key（UIFANYI000840、UIFANYI001733…）。
- 官方 `config.94730.json` → `config/config = 955c9618ae8a40d3c866ddda6c2abf6a`，包体 2,949,646 B / **601 张表**，含 `UIFanYiData.txt`（570,353 B，表头 7 语列 `zh`en`ko`ru`ge`th`zhHans`，第 1 列即中文）。
- 官方 CDN 的 `remote_data/config.ver` 现在是 **404 NoSuchKey**（2026-11-24 实测），也就是说兜底分支在官方侧已经废了，只能走 libfilename。

## 三、验了什么（真机证据，MuMu 192.168.1.223:5555 + 自服 9100）

1. 剧情全流程：`C2S_319` → `PLOT SCRIPT start` → `step=2 hp=36000/90000` + `PLOT 1395 10010` → `step=3 hp=18000/90000` + `PLOT 1395 10011` → `PLOT SCRIPT boss defeat` + `PLOT 1392` → `C2S_1393` → 客户端关 PlotMainUI、开 MainUI、出现新手 NPC 对白。
2. 剧情进场：`C2S_1391 {str:jq1001}` → `ENTER MAP jq1001 … res=5006 at 88,43` → `PLOT SPAWN jq1001 n=1 tids=Xs_Bs000001@88,47`，客户端真实切图并显示诺克蒂丝。
3. 登录救档：`PLOT FIX stuck plot map player=pmwur6ftbfx -> m1001 at 50,29`，随后 `C2S_3` 进场景，HUD「落花无相依 Lv.1」、小地图 (48,25)、NPC 副指挥官西里斯对白、任务「剿灭鼠人」。
4. 地图瓦片：m1001 的 107 条 `[RES]` 全部 200（`r2_c8.jpg 56033B` 等），无 404。
5. 免 SDK 登录补丁可复现：`tools/realdevice/patch-client-login.py` 对官方原包（9,958,722 B / md5 `6c83ee6121b435d7813dea5e5e08ed44`）打三处补丁后得到 9,958,705 B / md5 `9ce72108e2b94a2e58dc19eb719c2332`，与设备上实际运行的包**逐字节一致**，`node --check` 通过。

## 四、故意没有对齐的部分（诚实边界）

- **剧情战斗数值不是官方还原**：官方 BOSS 75 级 90000 血、玩家 1 级 100 血，官方开场必然是「剧情杀」或给玩家剧情 buff，本轮没有取到该 buff 的协议/配置证据，因此用「血线时间轴 + 护体」在本地等效实现，满足客户端对白/流程的所有判据，但**数值路径与官方不同**。后续若从配置表里找到剧情 buff（例如 `BuffData` 里绑定 Xs_Bs000001 的无敌/减伤），要替换掉这段设计值。
- **jq1001 没有地图瓦片**：官方资源里 resId 5006 的瓦片就是缺的，客户端靠背景图撑；这不是自服代理的问题（代理会转发 404），也不打算伪造瓦片。
- **客户端补丁只存在于设备热更包**：仓库只保留 `patch-client-login.py` 与文档，不提交 9.9MB 的 index.js。重装 APK 后需要重新 pull → patch → push。
- **i18n 修复仅到数据层**：已证明 94730 包含译文表并让代理按官方 libfilename 应答，但**尚未在真机 UI 上复验**裸 key 是否消失（本轮结束时按用户要求停掉了 9100，下一轮起服后复验）。

## 五、工程副作用记录

- `tools/realdevice/rd-mode.sh` 的 `DEV` 改为 `RD_DEV` 可覆盖（默认仍是 192.168.1.221:5555），便于脚本化指定 MuMu。
- 新增 `tools/proto-diff.mjs`（协议对拍工具，见其文件头注释：按连接分段、按 seq 排序、只比同一玩法窗口，输出键级/包序/分级三类结论）。
