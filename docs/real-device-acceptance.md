# 真机验收（real device acceptance）

> 第 230 轮（2026-11-20）。目标：把 docs/manual-acceptance.md 里「必须真机/肉眼/双端」的项，尽可能变成可重复、可自动判定的流程，并如实标注做不到的部分。
> 本文只记录**实测过**的内容；未执行的项一律标 blocked / evidence-only 并写原因，不写「应该可以」。

## 1. 结论速览

| 项 | 结果 | 证据 |
| --- | --- | --- |
| 客户端能否登录进图 | **能（已打通）** | 截图 c1-world.png：狱火裂隙(f1001) 世界界面，副本目标/血条 639(57%)/技能栏/战斗按钮全部渲染 |
| 自动判据 | **7 PASS / 0 FAIL / 0 SKIP**（副本图；主城流程 8 项） | rd-check.mjs 输出 RD_SUMMARY（第 5 节） |
| 可重复性 | **两轮连续通过** | c1、c2 两次冷启动各自 5/5 PASS |
| 双端项（9 项） | **blocked** | 线上只有 1 台设备（192.168.1.221），且用户在用；不伪造 |
| 肉眼项（8 项） | **evidence-only** | 已产出截图，判定留人工；未接 OCR |
| 314 副本扫荡 | **blocked** | 客户端 FubenSweepDlg 发行包内无打开点（无桌面入口、无实例化） |

## 2. 环境与链路（实测值）

| 组件 | 值 |
| --- | --- |
| 设备 | 192.168.1.221:5555，SDY_AN00（云机 mumuscreen000），900x1600 density 240，root 可用 |
| adb | /workspace/.tmp-adb/platform-tools/adb（仓库脚本里用 ADB 环境变量覆盖） |
| 包名 | com.yxmxt.hardtime.tt |
| 服务端 | PORT=9100 PROTO_DIR=hot PROTO_DROP_AUDIT=1，WORLD_FILE 指向存档副本，TRAFFIC_LOG 指向文件路径 |
| 宿主中转 | /tmp/relay9100.py（0.0.0.0:9100 -> 容器 172.27.0.2:9100，纯 TCP 双 pipe） |
| 本地 CDN | 容器 node /workspace/.tmp/r230/cdn-proxy.mjs（9200，本地优先 /workspace/.tmp/r230/cdn，未命中回源 https://bsy2.highgame.com.cn/azeroth_res 并落盘）+ 宿主 /tmp/relay9200.py |
| 登录链路 | 客户端把 ip 钉死为 192.168.1.36:9100（M4 补丁），明文 ws://（192.168.x 走 isCorrectIp 分支） |

客户端登录序列（服务端 TRAFFIC_LOG 实测）：C2S_1 LoginAuthReq{accId} → S2C_1(players) → 配置下载解码（init bundle end / init config end / init bin config end）→ 角色选择 → C2S_3 IdMsg{str:roleId} → S2C_3 + S2C_4 + S2C_17/612 → 进入世界。

**进图判定不能用进度条**：LoadingUI 的进度条是 1~3 秒随机循环的假动画（client-hot/LoadingUI.ts 的 update 逻辑）。可靠信号是服务端日志出现 COPY MAP MONSTER / C2S_350（客户端进世界后才拉地图怪物）。

**但 COPY MAP MONSTER 只对副本图成立**：它由 `server/src/index.ts` 的 C2S_321 handler 打印，而 321 只由副本/BOSS 视图发送（`TeamMapFubenView.reqBossInfo` 等）。主城等非副本图永远没有这一行 —— 第 234 轮真机就因此卡了 120 秒后 exit 6，而服务端其实已经 `M3 join map=m1001` + `SPAWN m1001 5 monsters`。非副本图请传 `RD_EXPECT_MAP=m1001`，判据改为该地图的刷怪行计数增量（见 §5 RD-0.0a）。

## 3. 客户端测试夹具（必须如实标注）

### 3.1 为什么需要补丁

设备上的官方包（基线 index.js md5=6ade9a4b07f993932999ed00fe6f1d85）在本地环境下有两个硬问题：

1. **美术资源指向官方外网**：PlatformManager 的 cdnUrl 默认 http://192.168.5.77/Azeroth/Game/subres/（内网地址，公网不可达），且官方 remote_res 目录布局与本地缓存假设不同（remote_res/maps/ 目录根本不存在，正确是 remote_res/images/maps/）。
2. **登录后永久停在加载页**：client-hot 的 loginTest 测试入口直接 enterScene(main)，此时世界实体还没创建，AIManager 注册 AUTOMOVE_END 监听时读 p.player.node 抛 TypeError；cc.EventTarget.emit 不 try/catch，异常把 loginTest 的 ENTER_GAME 回调链整条打断，LoadingUI 永不销毁。

### 3.2 两处改动（tools/realdevice/rd-build-bundle.mjs 可复现）

| # | 改动 | 原因 |
| --- | --- | --- |
| 1 | cdnUrl: http://192.168.5.77/Azeroth/Game/subres/ → http://192.168.1.36:9200/ | 指向本地 CDN 代理；代理本地优先 + 回源 + 落盘，31 个登录期美术文件与地图瓦片全部命中 |
| 2 | AIManager: p.player.node.on( → p.player&&p.player.node.on( | 实体未创建时跳过挂机 AI 的监听注册，让登录链继续走完 |

产物 md5=175dd1c4eb78b3aa7aa8fe33e4808f2e（9828044 字节），构建命令：

```
node tools/realdevice/rd-build-bundle.mjs /workspace/.tmp/hotpatch-m4-deploy/patch/index.js /workspace/.tmp/r230/rd/bundle/index.js
```

### 3.3 根因取证链

- 现象：C2S_3 之后客户端进入加载页，心跳正常（C2S_5 每 3 秒），但永不进入世界；截图停在进度条。
- logcat：Uncaught Exception，位置 assets/script/index.js:17:5546；该偏移反解出来正是 AIManager 模块里的 p.player.node.on(i.AUTOMOVE_END, ...)。
- 对照组：VERINFO_DELAY_MS=4000 让 S2C_49 晚 4 秒到，异常位置同一条（17:5546），因此不是「帧到得太早」的时序问题，而是玩家实体在这个入口下根本不创建。
- 加守卫后：客户端进入世界，服务端日志出现 COPY MAP MONSTER f1001 n=3 / C2S_350，截图渲染完整 HUD。
- **第 234 轮更正**：当时把 LimitTimeGiftManager 的异常记为「无关」是错的。该异常（Cannot read properties of undefined (reading 'leftTime')，发生在 S2C_4 的逗号表达式里）会中断同一处理器后续的 doEnterMap / GlobalData.player 赋值 ⇒ 地图层永不创建、世界区空白。它已由 server/src/timegift.ts 的 giftOf 过期兜底修复，并已从 rd-check.mjs 的白名单删除（豁免它等于让本修复永久失明）。rd_revcheck 的 case4 就是这条判据的反例夹具。

### 3.4 保真声明（重要）

- 这是**测试夹具**，不是产品改动；它掩盖的是客户端自身的时序假设（世界实体应先于 AI 管理器存在）。
- 由于守卫只在玩家实体缺失时生效，验收期间所有协议、存档、货币、活动行为仍由真实服务端与真实客户端逻辑驱动，**服务端代码除下述诊断开关外未改**。
- 服务端唯一相关改动：enterRole 末尾推 S2C_49 的延迟改为可配（server/src/index.ts，VERINFO_DELAY_MS，默认 700ms 不变），用于区分「时序」与「缺实体」两种假设。

### 3.5 回滚

| 目标 | md5 | 说明 |
| --- | --- | --- |
| 官方基线 | 6ade9a4b07f993932999ed00fe6f1d85 | 备份在 /workspace/hardtime/backups/cache-20261114-after/update_res |
| M4 补丁（本地 CDN 未改） | 61630948858302b8041853cf08ac77dc | /workspace/.tmp/hotpatch-m4-deploy/patch/index.js |
| 本地 CDN + 空指针守卫（本验收用） | 175dd1c4eb78b3aa7aa8fe33e4808f2e | 由 rd-build-bundle.mjs 生成 |

回滚命令：adb -s 192.168.1.221:5555 push <基线 index.js> /data/data/com.yxmxt.hardtime.tt/files/update_res/assets/script/index.js，然后 am force-stop 再启动。

## 4. 自动流程与脚本

| 文件 | 作用 |
| --- | --- |
| tools/realdevice/rd-build-bundle.mjs | 从 M4 补丁构建真机夹具包（**三处**替换：cdnUrl、AIManager 守卫、MyLog FORCE_SHOW=!0），打印 md5 与三处命中数 |
| tools/realdevice/rd-common.sh | 设备/包名/坐标/等待助手（有界轮询，不用固定 sleep）；含 rd_wait_enter_marker |
| tools/realdevice/rd-enter-game.sh | 冷启动 → 登录 → 选角 → 进图，分 7 段校验（见 4.2），产出截图与 logcat |
| tools/realdevice/rd-check.mjs | 三证合一判据（TRAFFIC_LOG + 服务端日志 + logcat/CDN 日志），输出 RD_ITEM/RD_SUMMARY，含 RD-0.0 进图项 |
| tools/realdevice/rd-cycle.sh | 一轮完整跑：构建 → 推送 → 进图 → 判据 |
| tools/realdevice/rd-proto.mjs | WS 客户端（默认 hot/9100），供 rdcases 直接发帧取证 |
| tools/realdevice/rd-case-lib.mjs | 用例公共库：configRows / readTraffic / readWorld / walletOf / bagCount / parseItems |
| tools/realdevice/rd-items.mjs | **23 项**自动用例执行器（--only/--list/--json），输出 RD_SUMMARY；mutates:true 用例在共享存档上自动降级 SKIP |
| tools/realdevice/rdcases/p1-basic.mjs | 0.4 / 3.2 / 3.3 / 3.9 / 3.10 用例 |
| tools/realdevice/rdcases/p2-gm.mjs | 3B.1–3B.3 / 3A.2 / 3A.5 / 3A.6 / 3.4 / 3.5 / 5.1 / 5.2 用例 |
| tools/run-rd-items-e2e.sh | 独立端口 9119 + 独立存档副本跑上述 23 项，已注册进 tools/acceptance.sh |
| tools/realdevice/rdcases/p4-remaining.mjs | 第 236 轮新增：1.4 副本分配 / 3A.4a 大米精层链 / 3A.4b 英魂兑换 / 5.3 断线重连 |
| tools/realdevice/rd-worldjudge.mjs | 零依赖世界层判据（手写 PNG 解码；**16×24 亮度模板 Pearson 为唯一判据、阈值 0.75**，8 ROI 结构降为辅助日志），`--selftest` **12 条断言**，已注册进 tools/acceptance.sh |
| tools/realdevice/rd-tagtest.sh | SPAWN 必须按 `[#N] <- C2S_3` 连接标签统计的 9 条断言（第 235 轮） |

固定坐标（900x1600 实测）：登录按钮 (449,1400)、角色选择「进入游戏」(450,1345)。可用 RD_TAP_LOGIN_X/Y、RD_TAP_ENTER_X/Y 覆盖。

### 4.2 进图判据（第 232 轮重做）

**为什么必须重做**：发行包把 `MyLog` 静音（bundle 内 `l.FORCE_SHOW=!1`，`static log(...)` 直接短路），
而 `LoadingUI` 的 `enter game call back, load main ui` 与 `HexGameManager` 的 `[HexGameManager] : 地图加载实例完成!` 都走 `MyLog.log`，
所以**在原始发行包上这两条 logcat 标记永远不出现**。实测 9 份真机 logcat 两标记命中全 0，同批 `init bin config end` 命中 1~7 次 ⇒ 采集链路正常，是静音所致。
夹具包因此新增第三处替换 `FORCE_SHOW=!1 → !0`，只用于测试夹具，不改产品代码。

**九段退出码**（rd-enter-game.sh，第 232 轮审计后每个码只对应一个根因）：

| 码 | 含义 | 判据来源 |
| --- | --- | --- |
| 2 | 启动阶段未出现 `初始化 native-login scene`（`NativeLogin.onLoad`）| logcat |
| 3 | 启动阶段未出现 `init bin config end`（`LoadingUI.preloadBinEnd`）| logcat |
| 4 | 服务端没收到 `C2S_3`（登录报文）| 服务端日志计数增量 |
| 5 | `RD_EXPECT_FUBEN=1` 但没收到 `C2S_321` | 服务端日志计数增量 |
| 6 | 服务端没有该图的世界初始化证据：副本图看 `COPY MAP MONSTER` 增量，`RD_EXPECT_MAP=<mapId>` 时看 `SPAWN <mapId> ` 增量 | 服务端日志计数增量 |
| 7 | logcat 无进图标记（两标记皆 0）| `rd_wait_enter_marker` |
| 8 | 缺 `RD_SERVERLOG`（参数错，进图前即判定，不再白等一整轮）| 前置检查 |
| 9 | 环境/夹具前置不满足：`adb push` 失败、本地与设备 md5 不一致、设备未装夹具包（`FORCE_SHOW=!0`）、服务端日志有 `321 skip:` | 前置检查 |

三条语义要点（原先混在一个码里，靠退出码分不出根因）：

- **2 / 3 只证明「启动流水线到达」，不证明「点中了登录按钮」**：两个标记分别在冷启动后 24 秒内必然出现，点空了也照过；真正的登录断言由 4 承担。
- **5 只在 `RD_EXPECT_FUBEN=1` 时检查**：`C2S_321` 只由副本/世界 BOSS 视图发送（`TeamMapFubenView.reqBossInfo` / `FubenBossTreasureDlg` / `FubenManager` 副本分支），普通地图进图不会发，写死成「进图必经帧」会把整条流程锁死在副本入口。
- **7 之前先查夹具包**：两个进图标记都走 `MyLog`，出厂包 `FORCE_SHOW=!1` 会整条吞掉，未推夹具包时 exit 7 是必然而非「没进图」⇒ 现在先 `grep -q 'FORCE_SHOW=!0'` 设备脚本，不满足直接 exit 9。
- **6 之前先读 `321 skip:`**：321 到了但该地图没有刷怪配置时，服务端打 `321 skip: <mapId> 没有刷怪配置` 后 return（不刷怪也不回帧），这条日志能把「配置缺失」和「客户端没进图」分开。
- **6 的两条路互斥**：副本图（不传 `RD_EXPECT_MAP`）只认 `COPY MAP MONSTER`；非副本图（传 `RD_EXPECT_MAP`）只认 `SPAWN <mapId> `，两侧都不是「任一即可」，避免主城因 321 缺失被永久判红、或因别的玩家刷怪被误判成自己进图成功。`MAP_MONSTER.txt` 决定刷怪行是否出现：主城 m1001 在该表里 0 行，服务端仍会走 `SPAWN m1001 5 monsters` 兜底刷怪。

`RD_VERIFY_INWORLD=1` 时缺 `RD_SERVERLOG` 直接 exit 8：原实现把整段判据包在 `if [ -n "$RD_SERVERLOG" ]` 里，
不传变量就静默跳过全部校验、仍打印 `RD_FLOW_OK`，等于把「没取证」报成「进图成功」。

**为什么不能只看进度条**：LoadingUI 是 0.2–3s 随机循环的假动画，与服务端是否真的进图无关。
**为什么计数增量而不是 grep**：`adb logcat` 会先把 64K 旧环形缓冲吐出来，绝对存在性判断会被上一轮残留命中，必须用 `rd_wait_count` 的增量口径。

用法：

```
RD_OUT=/workspace/.tmp/r230/rd \
RD_TRAFFIC=/workspace/.tmp/r230/device/hot-traffic3.jsonl \
RD_SERVERLOG=/workspace/.tmp/r230/device/hot3.log \
bash tools/realdevice/rd-cycle.sh c1
```

### 4.3 流程审计修掉的 16 条（第 232 轮，报告 /workspace/.tmp/r232/rdflow-audit.md）

审计方法是给每条判据找反例：「把实现改成 X，这条断言是否仍然为真」。最危险的一类不是断言错，而是**静默产出错误产物**或**必然假红**。修完的要点：

| 源 | 缺陷 | 修法 |
| --- | --- | --- |
| D9 | 构建脚本三处替换只打印命中数、不判失败 ⇒ 上游包一改就产出缺补丁的 bundle，下游拿到「卡加载页」或「进图判据必然超时」的假现象，排查方向被带偏 | `n1/hits2/hits3` 断言 + `process.exit(1)`；反向验证：喂不含补丁的源包 → `RC=1 RD_BUNDLE_FAIL cdnUrl 未命中` |
| D12 | `node ... \| sed ...` 无 `pipefail` ⇒ 构建失败也是 0，叠加 D9 会把**上一轮旧 bundle** 推上机跑验收 | `set -u -o pipefail`；构建前 `rm -f` 产物、构建后 `[ -s ]` 判空；`exit 3` 专属构建失败 |
| D14 | `adb push` 失败被 `>/dev/null 2>&1` 吞掉，`RD_BUNDLE_MD5` 打印的是设备上**旧文件**的 md5 | push 判失败 `exit 9`；本地/设备 md5 相等断言，不等 `exit 9` |
| D1 | `exit 7` 与「推过夹具包」强耦合：出厂包 MyLog 静音时，完美进图也必然 exit 7 | 进图标记前先 `rd_bundle_has_force_show`（设备 `grep -q 'FORCE_SHOW=!0'`），不满足 `exit 9` |
| D7 | RD-0.0 切窗用裸 `lastIndexOf('C2S_3 ')`，不锚连接；旧连接在登录后仍刷怪会被算进本次 ⇒ **假 PASS**（已构造样本复现） | `sessionWindow()`：锚 `[#N]`、窗口截到该连接 `CLOSE` 或下一次登录、只统计带该标签的行；`uuid` 不可用于切窗（`msgId=3` 的 uuid 恒 0） |
| D8 | RD-0.0 强制 `C2S_321`，而 321 只来自副本/BOSS 视图 ⇒ 把「进图成功」绑死在副本路径 | 拆成 0.0a 进图（不要求 321）与 0.0b 副本 BOSS 视图（`RD_EXPECT_FUBEN` 控制必过/跳过） |
| D2 | `exit 6` 同时代表「客户端没进图」与「该地图没刷怪配置」 | 失败时先读 `321 skip:`，命中则 `exit 9`（配置缺失），否则 `exit 6` |
| D4 | `RD_VERIFY_INWORLD=0` 且不传 `RD_SERVERLOG` 时仍打印 `RD_FLOW_OK`（零证据报成功，只修了一半） | 缺 `RD_SERVERLOG` 一律 `exit 8`；`RD_VERIFY_INWORLD` 只控制进图三项 |
| D5 | `exit 8` 的参数闸排在两次 tap 之后，真机白等 90+180 秒 | 参数闸前移到脚本开头 |
| D10 | `FORCE_SHOW` 全文 `split/join`，与 AIManager 的段限定做法不一致 | 限定在 `chunks:///_virtual/MyLog.ts` 段内，断言段内命中恰为 1 |
| D11 | `mkdir -p` 写死 `/workspace/.tmp/r230/rd-bundle`，与 `OUT` 无关 ⇒ 自定义输出路径会 ENOENT | `fs.mkdirSync(path.dirname(OUT))` |
| D6 | `rd-common.sh` 是 `#!/bin/sh`，三个等待函数共用非 local 变量 `_f/_to/_i`（定时炸弹） | 改 `#!/bin/bash` + `local` |
| D15 | `pkill -f 'adb logcat'` 会杀掉本机所有采集进程 | `pkill -f "adb -s $RD_DEV logcat"`，logcat PID 写 `$RD_OUT/$TAG.logcat.pid` |
| D16 | 文档/变量名写 `C2S_350`，代码用 `C2S_321` | 注释统一 321，变量改 `BASELINE_COPYMAP` / `BASELINE_C321` |
| D3 | `exit 2/3` 命名暗示「登录成功」，实际只证明启动流水线到达 | 文档标明「只证明启动阶段」，真正登录断言是 4 |
| D13 | `rd-cycle.sh` 把 exit 4–9 全压成 1，看不出根因 | 透传退出码 + 打印 `RD_CYCLE_FAIL ... reason=`；`rd-check` 保持 0/1（明细在 json） |

反向验证（离线桩 + 构造样本，未动真机）：`sessionWindow` 四场景实测 —— SCEN_A（新连接登录后无事件）FAIL、SCEN_B（**旧连接**刷怪+321，即审计构造的假 PASS）FAIL（naive 版会 PASS）、SCEN_C（新连接自己刷怪+321）PASS、SCEN_D（刷怪后 CLOSE）`endedBy=closed-or-relogin` 且 RD-5.2 判 close。构建脚本负向用例 `RC=1`。

## 5. 自动判据与实测结果

| 判据 | 断言 | 结果 |
| --- | --- | --- |
| RD-0.0a 进图成功 | 以最后一次 `[#N] <- C2S_3` 锚定会话（截止到该连接 `CLOSE` 或下一次登录），同标签行内**服务端世界初始化证据** >0（副本图看 `COPY MAP MONSTER`；传 `RD_EXPECT_MAP=<mapId>` 时看 `SPAWN <mapId> `，带尾随空格防 `m1001` 命中 `m10011`）且 logcat 两标记任一>0。**不要求 `C2S_321`** | 副本图 PASS ×2（第 233 轮：`copy_map_monster=1`）；主城 PASS（第 234 轮：`spawn=m1001:1 copy_map_monster=0`，`RD_EXPECT_MAP=m1001`） |
| RD-0.0b 副本 BOSS 视图 | 同会话内 `C2S_321`>0；`RD_EXPECT_FUBEN=1` 时由 SKIP 升级为必过 | PASS ×2（`c2s321=1`，两轮都自然出现了副本 BOSS 视图请求） |
| RD-0.1 环境与登录 | TRAFFIC_LOG 有 c2s 1、c2s 3、s2c 4(code=0) | PASS |
| RD-0.2 稳定性 | logcat 无 FATAL EXCEPTION / ANR in 包名；**任何** JS 异常（含曾豁免的 LimitTimeGiftManager）都算失败 | 第 233 轮 PASS（unexpected_js=none，但该轮白名单尚未删除）；第 234 轮修 timegift 后副本图 PASS；主城第一轮 **FAIL**（神契 / 冒险红点两条，见 §7.5）；**第 235 轮治本后主城两轮均 PASS（unexpected_js=none）** |
| RD-0.3 资源 | 本轮窗口内 CDN 日志无 404 / MISS | PASS（cdn_lines=3，bad=0） |
| RD-3A.1 聊天不伪造 | 双向：无真实世界广播时 356 必须 code=-1（不许编造欢迎语）；有真实广播时必须 code=0 且 `pushMessage` 非空；回给客户端的**每一行**都要能对上一条本进程真实广播的 S2C_352（`time|msg|senderId` 三元组）；任何 code=0 帧不得 0 字节 | PASS（`s2c356=2 code=0 hist=2 real_world_352=2 code0_empty=0 no_fabricate=true not_dropped=true all_real=true`） |
| RD-5.2 存活 | C2S_5 心跳 ≥10 次；登录后服务端日志无 CLOSE | PASS（c2s5=113，close_after_login=false） |
| RD-3A.10 世界层渲染 | **模板唯一判据**：16×24 亮度模板 Pearson（阈值 0.75）；8 ROI 结构（边缘密度 ≥0.12 + 色彩多样性）仅为辅助日志，不再单独决定 RENDERED。RENDERED 一律 PASS；EMPTY + `--expect-map`（主城流程）判 FAIL；EMPTY 无 `--expect-map` 判 SKIP（副本低纹理不该误判）；PNG 解码失败 `decode-error` 降级 SKIP（取证失败不判产品红）。截图新鲜度先过闸：体积 <20000 / 非文件 / PNG 头非 `89504e47` / mtime 超 `--shot-max-age-ms`（默认 900000）/ 超前 60s / 早于 logcat ⇒ **直接 FAIL 且不进入判定** | PASS（主城 `verdict=RENDERED hits=7/8 corr=0.9962`；反例：修复前空世界 `EMPTY 0/8 corr=-0.0586`、HUD 齐全但世界未渲染 `EMPTY 1/8 corr=-0.1457`）。375 张真机真值：TP=52/55 FP=0/318 prec=1.000 rec=0.945。HUD 四键数值本身仍需肉眼/OCR |

## 6. 覆盖边界（48 项怎么分）

分配依据见 /workspace/.tmp/r230/acceptance-map.md（逐编号四列表）。

- **设备无关自动（第 5 节，7 项）**：RD-0.0a 进图 / RD-0.0b 副本 BOSS 视图 / RD-0.1 / RD-0.2 / RD-0.3 / RD-3A.1 / RD-5.2，加 3A.10 的截图取证。（第 233 轮副本图连续两轮 `RD_SUMMARY pass=7 fail=0 skip=1`；第 234 轮主城 `RD_EXPECT_MAP=m1001` 一轮 `pass=5 fail=1 skip=2`，FAIL 只有 RD-0.2 的两条神契/红点异常，0.0b 因无副本视图自然 SKIP）
  判据本身另有 **24 组**反例夹具 `bash tools/realdevice/rd-revcheck.sh`（`REV_SUMMARY pass=24 fail=0`），其中 bonus18/bonus19 专测 `RD_EXPECT_MAP`：主城缺 `SPAWN` 行时 RD-0.0a 必须转红；bonus20 专测「锚错登录」——旧连接有 `SPAWN`、新连接没有时 RD-0.0a 必须转红；bonus21/22/23 专测截图新鲜度——旧图（mtime 1h 前）与 0 字节文件必须让 RD-3A.10 转红，新图必须 PASS。末尾还会检查**五个**夹具存在性（`world-ref` / `world-ref2` / `world-empty` / `world-hudcity` / `world-edge`）与 `rd-worldjudge --selftest` 全绿，任一不满足即 `REV_FAIL`。
  **SPAWN 必须按连接标签统计**（第 235 轮修）：`rd-common.sh` 新增 `rd_conn_tag`（取最近一次 `[#N] <- C2S_3` 的 N），`rd-enter-game.sh` 用 `[#N] SPAWN <mapId> ` 计数；裸全文件 `grep -cF "SPAWN m1001 "` 会把别的连接（上一轮登录、MOTA、GuildLong）的行算进本次 ⇒ 假绿。该口径由 `bash tools/realdevice/rd-tagtest.sh`（9 条断言，`RD_TAGTEST_GREEN`）守护并已注册进全量验收。
- **协议层自动（走 rd-items.mjs，不驱动设备，第 236 轮已 23 项）**：第 232 轮的 15 项（0.4 GM 通道、3.2 战令、3.3 签到、3.4 团本战前、3.5 追赶助力、3.9 英雄基金、3.10 世界 Boss、3B.1 / 3B.2 / 3B.3 模拟充值、3A.2 年兽捐献、3A.5 回归兑换、3A.6 春节巅峰、5.1 重复领取、5.2 畸形参数）+ 第 236 轮新增 4 项（1.4 副本分配 203→208、3A.4a 大米精层链 1514、3A.4b 英魂兑换 1553、5.3 断线重连快照）+ 第 235 轮的 3A.7 快捷栏 188、3A.8 战报 642、4.1 技能 CD、4.4 声望。
  这 23 项用 `tools/realdevice/rd-proto.mjs` 直接对服务端发帧取证，**证明的是服务端行为闭环（真扣真发、台账落盘、重复拒绝），不是客户端界面渲染**；界面可见性仍需第 6 节末尾的肉眼项。
  已注册进全量验收：`run rd_items_e2e bash tools/run-rd-items-e2e.sh`（独立端口 9119 + 独立存档副本，避免污染主存档与覆盖率夹具）。
  **执行序契约（第 238 轮 order-audit §8）**：`rd-items.mjs` 的 `ITEMS = [...p1, ...p2, ...p3, ...p4]` 顺序是一条隐式契约，不得重排。p2 内部必须保持 `3B.1→3B.2→3B.3→3A.5→3A.6→…→5.1`：3A.6 依赖前三条模拟充值造出的 `recharge.total`，5.1 的 2044 通道依赖 3A.6 的 `springPeakTask`、2063 通道依赖 3.5 的 `zgzl.claimed`（缺口时 5.1 诚实 SKIP，见 p2-gm.mjs 对应 note）。重排会让 3A.6 转假红、5.1 从「前置不足 SKIP」退化成误判。
- **尚未接入（3 项）**：2.4 MOTA 晋级 1421 与 2.5 进层 1412（`server/src/mota.ts:305` 的 states 是**进程内 Map**，且必须先 `C2S_237` 建公会 ⇒ 共享副本会污染存档，需独立夹具）、2.6 倒计时 C2S_1415（partial）、4.3 退副本 214/340（partial）、5.4 跨日重置（partial，各模块独立 dayKey，无统一 DAY ROLL 命令）。
- **双端 blocked（9）**：0.3 公网 GM、1.1 同图互见、1.2 建房、1.3 双方进图、1.5 掉线重连、2.1 建会审批、2.2 公会日志、2.3 阶段 REST、4.2 陷阱可见。
- **肉眼 evidence-only（8）**：3.1 广告福利槽、3.6 愚人节寻宝、3.7 副本次数、3.8 宝石槽渲染、3A.3 抽蛋动画、3A.10 钱包 HUD、3A.11 跨服 3v3 战场、3B.4 充值三页签。
- **无客户端入口（1）**：3A.9 副本扫荡（314）。

## 7. 已知限制

1. ~~发行包把 MyLog 静音（FORCE_SHOW=!1）~~ — 第 232 轮起夹具包打开 `FORCE_SHOW=!0`（`rd-build-bundle.mjs` 第三处替换），
   进图标记因此可取；但**该替换只存在于夹具包**，直接用官方基线包时这条标记仍然拿不到，判定要回落到服务端帧 + 截图。
   其余 JS 日志同理：夹具包可看，基线包不可看，所以任何「靠日志证明客户端行为」的判据都要注明依赖夹具包。
2. 截图判据未接 OCR，「HUD 数值变化」「动画次数」这类只能人工看；本轮只保证截图可复核。
3. 双端项物理不可做：只有 1 台在线设备，且用户在用（前台曾出现淘宝），不做分身/多实例代替验证。
4. 战斗相关（967/637 战场回放、竞技场战报）需要导航到竞技场界面并打完一场，本轮未标定坐标。
5. ~~**RD-0.2 红：神契/冒险红点两条客户端异常**~~ — 第 235 轮已治本，两轮真机复测 `unexpected_js=none`：
   ① `ShenQiManager index.js:2031:7386`：旧 2071 下发 `hl_00N001`，而客户端 `ShenqiTypeData` 主键是
   `10001..10020`（每职业 2 行），`getTypeFromRealId(id)` 返回 undefined 后读 `.ascription` 抛错。
   现按 `p.vocation` 只发本职业那 2 行 realId，老存档 `hl_00N001` 由 `sqMigrateState` 搬迁；
   ② `d.isRedPoint index.js:1547:2461`：登录 S2C_4 的 `maoxianInfo` 恒空 ⇒ `maoxianInfo.get(id)` 为
   undefined 塞进数组后读 `.status` 抛错。现登录载荷带 222 行冒险任务全量快照（约 4.4KB）。
   两条都从「只发 id」升级为「发客户端能对上的真实数据」，非客户端静默兜底。
6. **服务端证据必须按连接标签统计**：`rd-enter-game.sh` 用 `rd_conn_tag` 取本轮 `[#N] <- C2S_3` 的 N，
   `SPAWN <mapId> ` 与 `COPY MAP MONSTER` 都只数 `[#N]` 行（基线 0）。全文件计数会被别的连接/上一轮的行顶成假绿，
   第 234 轮审计实测：同一份日志全文件 `SPAWN m1001 ` 计数 1，本轮标签行计数 0。

7. **世界层判据的边界（第 236 轮 audit-b 后定稿）**：`rd-worldjudge.mjs` 判的是「世界区是否渲染」，不是「渲染是否正确」；判据是 **16×24 亮度模板 Pearson（阈值 0.75）为唯一裁决**，8 ROI 结构仅作辅助日志。
   audit-b 用 375 张 9:16 真机截图（真值世界内 55 / 非世界 318）测得 TP=52/55、FP=0/318、precision=1.000、recall=0.945；漏判 3 张全是合成对抗样本，真实截图 49/49 全过。原结构分支在选角/创建角色/充值页也 8/8 命中（356 张非世界内 128 张假绿），故降级。
   **判据依赖同地图同机位**：同图仅站位不同 corr≈0.870/0.878 已接近 0.75；换地图城堡/村庄/夜间仅 0.129/-0.126/0.331 ⇒ 换图必须新增对应夹具，否则只能人工目视；该判据只作「回到已知主城机位」的回归断言，不单独证明世界渲染正确。
   独立性实验：`TPL_BOX=[64,96,640,480]` 覆盖前 6 个 ROI，所以「涂掉 6/8 ROI」会同时打穿结构与模板，不能用来证明分支独立；可用的是盒式模糊 r=10（只打穿结构，`hits=0 tplOk=true corr=0.9803`）与 6/8 ROI 换随机噪声（只打穿模板，`corr=0.7119`）。
   阈值上界由 `fixtures/world-edge-900x1600.png`（真实主城低相关样本 corr=0.870）守护：把 TPL 阈值调回 0.9 时 `--selftest` 转红。坏 PNG（非 0-4 filter / 隔行 / 未知 colorType）返回 `decode-error` 并降级 SKIP，不中断整批扫描。
8. **旧截图会让世界判据恒真**：因此 `rd-check.mjs` 先过 `shotStale()`（体积 <20000、PNG 头非 `89504e47`、
   mtime 超 `--shot-max-age-ms`、超前 60s、早于 logcat、非文件任一命中即 FAIL），`rd_shot` 也改原子写入（`.png.part` → 校验 → `mv`），
   `rd-cycle.sh` 起跑先删本轮截图。没有这三道，上一轮的「已渲染」截图会被当成本轮证据。

## 8. 复现步骤（最短路径）

> **第 258 轮起：以 [delivery.md](delivery.md) 为准。** 本节保留历史手敲序列；一条命令版本是
> `bash tools/deliver.sh preflight` → `bash tools/deliver.sh all` → `bash tools/deliver.sh serve` → `bash tools/deliver.sh cycle c1`。
> §1 表格里的「宿主中转 /tmp/relay9100.py」「本地 CDN /workspace/.tmp/r230/cdn-proxy.mjs」两个仓库外依赖已入库为
> `tools/deliver/tcp-relay.py` 与 `tools/deliver/cdn-proxy.mjs`（默认根跟着 `DELIVER_ROOT` 走）。

1. 起服务端（容器内）：PORT=9100 PROTO_DIR=hot PROTO_DROP_AUDIT=1 WORLD_FILE=<存档副本> TRAFFIC_LOG=<文件路径> node server/src/index.ts
2. 起本地 CDN 代理与两个宿主中继（9200/9100 或按实际端口）。
3. 设备侧：bash tools/realdevice/rd-cycle.sh c1（会自动构建补丁包、推送、冷启动、登录、进图、判据）。
   非副本图必须带地图：`RD_EXPECT_MAP=m1001 RD_OUT=... RD_TRAFFIC=... RD_SERVERLOG=... bash tools/realdevice/rd-cycle.sh c1`。
4. 证据落盘：$RD_OUT/c1-world.png、$RD_OUT/c1.logcat.txt、$RD_OUT/c1.check.json。
## 9. GM 通道与设备 UI 标定（第 231 轮）

### 9.1 GM 通道：服务端开关 RD_GM

- 客户端 GM 面板有三道闸门（详见 /workspace/.tmp/r231/gm-entry.md）：显示需 isLocalTest() 或 playerData.gm>0；点击打开只认 gm>0；执行端 server/src/index.ts:13749 用 gmIsLocalAddr(ctx.peer)，设备内网地址天然放行。
- 服务端登录载荷原来硬编码 gm: 0，现改为 process.env.RD_GM === "1" ? 1 : 0（server/src/index.ts:15323）。默认 0，生产行为不变；真机验收起服时带 RD_GM=1。
- 实测：RD_GM=1 起服后设备登录，S2C_3 载荷 gm=1，mapId=m1001（主城森林小教堂）。
- 副作用：gm>0 会放开客户端充值二次确认的 10 秒冷却（orig-index.js@7011961）。验收时按此前提解读充值流程。
- GM 子命令 30 条写法 / 26 个行为，其中 addItem/addDiamond/addGold 走 grantFwItem 不落盘（重启即丢），afGive 例外带 save，其余 22 条 world.save()。

### 9.2 新增工具（tools/realdevice/）

- rd-frame.mjs：直接解析 adb exec-out screencap 原始帧（12 字节头 + w*h*4），子命令 info / diff；diff 输出 RD_FRAME CHANGED=0|1 ratio meanAbs，用于判断界面是否真的刷新（替代肉眼）。
- rd-png.mjs：原始帧转 PNG（纯 node + zlib，无第三方依赖），实测与 PIL 转换逐像素一致。
- rd-traffic.mjs：TRAFFIC_LOG 查询，子命令 count / since / find，支持 --kind c2s|s2c、--msg <id>、--limit、--json。

### 9.3 设备 UI 实测坐标（900x1600，主城 m1001）

| 区域 | 视觉位置 | 实测结果 |
|---|---|---|
| 设置齿轮 | (845,405) | 可点 |
| 回归活动 | (845,555) | 可点 |
| 聊天 | (845,825) | 可点 |
| 仓库/背包图标 | (830,1035) | 本轮点击无响应 |
| 快捷食物槽 | (845,1225) | 可点，打开「设置快捷食物」面板 |
| 方案一 | (845,1350) | 未单独验证 |
| 底部 5 个 tab | x=90/250/450/620/790，y=1470~1560 | 全部无响应（15 点扫描，帧差异均 <0.7%） |
| 头像 | (45,50) | 无响应 |
| 返回键 | keyevent 4 | 弹「需要退出游戏吗」，取消 (300,840) 可关 |

结论：底部 MainBottom 的 tab 在本 HUD 上点不动，GM 面板（MoneyTopView 的 gmNode 或 RoleZhuangBeiView 的 node_zd）因此尚未在真机上打开。下一步用 prefab 节点坐标（解包资源 /workspace/.tmp/yxmxt/app-assets/assets/assets/）计算精确命中区，工具与坐标表由子代理产出到 /workspace/.tmp/r231/uimap/coords.json。

### 9.4 复现注意

- 世界副本里改 p.mapId 后必须重启服务端才生效（内存副本），设备重登才会进新城；S2C_3 的 mapId 直接取存档字段（server/src/index.ts:15322）。
- 主城 m1001 有主动怪，角色可能被打死并卡在「失败/原地复活」弹层：点「原地复活」不发任何 C2S 帧（本轮未定性，待查复活协议）。规避办法是把存档 mapX/mapY 挪到角落并重启。


## 10 真机 GM 面板与顶栏坐标标定

> 第 232 轮（2026-11-21）。承接第 9 节：第 231 轮用 prefab 静态坐标点击 GM 节点未命中，本节给出真机截图标定后的坐标、GM 面板输入行的命令语义，以及端到端生效证据。全部为 900x1600 设备上实测值。

### 10.1 顶栏坐标偏移（prefab → 真机）

截图实测顶栏整体比 prefab 静态坐标上移约 55px。名字条与货币条的对照如下：

| 元素 | prefab 静态坐标 | 真机截图实测 | 偏移 |
| --- | --- | --- | --- |
| 名字条 | y=78–112 | y≈22–60 | 上移约 55px |
| 货币条 | (693,117) / (849,117) | x≈430–880 / y≈30–130 | 上移约 55px |

结论：`uimap` 的 px 坐标在真机上需要减去约 55 的 Y 偏移后才是有效点击位置；按 prefab 原始 Y 值直接点击会落在热区下方。第 9.3 节的 GM 节点坐标即因此未命中。

### 10.2 GM 面板入口与热区

| 项 | 坐标 | 实测结果 |
| --- | --- | --- |
| GM 热区 | (135,66) | 可点开 GM 面板 |
| 旧热区 | (135,121) | 无效，点击无响应 |
| 「直接输入 / 完整hh命令」行输入框 | (450,375) | 框体 x290–616、y355–396 |
| 该行「应用」按钮 | (800,370) / (740,372) | 两点均可提交 |

### 10.3 GM 面板输入行 y 带

输入框横向范围统一为 x290–616；十行的纵向热区如下（自上而下）：

| 行 | y 带 | 输入框 x 范围 |
| --- | --- | --- |
| 1（直接输入） | 355–396 | 290–616 |
| 2 | 475–516 | 290–616 |
| 3 | 595–636 | 290–616 |
| 4 | 716–756 | 290–616 |
| 5 | ~840 | 290–616 |
| 6 | 956–964 | 290–616 |
| 7 | 988–996 | 290–616 |
| 8 | 1075–1116 | 290–616 |
| 9 | 1195–1236 | 290–616 |
| 10 | 1315–1356 | 290–616 |

### 10.4 「直接输入」行的命令语义

该行的 cmd 是 `hh`。`GmDlg.renderItem` 对 hh 分支执行 `sendMsg(M.C2S_9,{str:e})`，输入框内容被原样整条发给服务端；只有非 hh 分支才拼 `cmd+","+e`。因此该行必须键入完整命令，例如：

```
addItem,10002,777
```

若只输入参数（如 `10002,777`），服务端收到的将是参数本身而非带命令名的整条指令，不会命中 GM 分发。

### 10.5 gmNode 显示与打开条件

- `MoneyTopView.start()` 用 `isLocalTest()||playerData.gm>0` 决定 `gmNode.active`，而 `isLocalTest()` 恒 true，故 GM 节点恒显示。
- `onBtnClick` 中 `GmDlg` 仍要求 `playerData.gm>0` 才打开，节点显示不等于面板可开；第 9.1 节的 `RD_GM=1` 起服参数仍是打开面板的前提。

### 10.6 端到端证据

在「直接输入」行提交 `addItem,10002,777` 后，两侧日志同时出现：

服务端 `hot.log`：

```
GM 定心丸千雁 level=write known=1 cmd=addItem args=10002|777 act=give 10002x777
```

TRAFFIC_LOG（同一条命令命中 2 帧，帧内容如下）：

```json
{"msgId":9,"name":"IdMsg","data":{"str":"addItem,10002,777"}}
```

**教训**：TRAFFIC_LOG 的字段名是 `msgId` 而不是 `msg`。用 `grep '"msg":9'` 查询会得到 0 条并造成「命令未发出」的误判；正确写法是：

```
grep -c '"msgId":9,' <traffic-file>
```

### 10.7 设备资源与缓存注意

| 项 | 值 |
| --- | --- |
| 设备热更资源目录 | `/data/data/com.yxmxt.hardtime.tt/files/update_res`（105MB） |
| 设备脚本 md5 | `175dd1c4eb78b3aa7aa8fe33e4808f2e`（与第 3.2 节夹具包一致） |
| 设备版 MoneyTop prefab | `resources/import/03/0328d41b4.json` |
| APK 内置版 MoneyTop prefab | `resources/import/07/07c0cbd8b.json` |
| GM 节点初始状态 | prefab 内未激活，由 `MoneyTopView.start()` 激活 |

`uimap` 会写 `.prefab-map.json` 缓存；切换 `YX_ASSETS`（设备版与 APK 内置版 prefab 路径不同）之前必须先移走该缓存文件，否则坐标表仍指向上一套资源，标定结果失效。

## 11 机位固定：RD-3A.10 假红的根因与前置条件（第 237 轮）

### 11.1 现象与根因

第 237 轮首次跑真机时 `RD-3A.10 FAIL verdict=EMPTY struct=6/8 corr=0.0885`，但同一张截图肉眼看是完整主城（草地/沙路/建筑/小地图地形全在）。逐层排查后确定：

**判据没错，是存档机位漂了。** `server/data/world.json` 里 `定心丸千雁` 是 `mapX=52 mapY=27`，而参考图机位是 `(50,29)`。模板判据 `TPL_BOX=[64,96,640,480]` 比的是固定屏幕区域的像素块，机位一变，同一块屏幕里就是**另一片地形**，相关自然掉到 0.09。把机位钉回 `(50,29)` 后同一判据给 `corr=0.9974 PASS`。

**平移搜索救不回来**（这是关键，不要再试）：`/workspace/.tmp/r274/shift.mjs` 在 ox/oy 各 ±160、步长 4 上全搜，最佳只有 `corr=0.2288 @ ox=-4 oy=144`。原因是换机位会渲染出不同的地形内容，不是同一张图平移。子代理 drift-metrics 在全 373 张语料上复核同一结论：空白世界 best 上限 0.4629，而「已渲染但换了区域」的正类最低 0.0836，两类区间交叠，**不存在能分开两者的阈值**。

### 11.2 正确解法：把机位钉成启动前置条件

不做「让判据容忍漂移」，而是让真机验收每次都在同一机位起跑。两个工具：

| 文件 | 作用 |
| --- | --- |
| tools/realdevice/rd-pinpos.mjs | 把 world 副本里目标角色的 `mapId/mapX/mapY` 钉到参考机位；`--report` 只读打印 `PINPOS STATE ... match=0|1`；`--selftest` 19 项断言 |
| tools/realdevice/rd-serve.sh | `start|stop|status`：cp world 副本 → rd-pinpos 钉位 → 起服 → 就绪轮询（顺序不可颠倒，见 11.3）|

用法（推荐路径）：

```
RD_BASE=/workspace/.tmp/rdserve PORT=9100 PROTO_DIR=hot RD_GM=1 \
  TRAFFIC_LOG=/workspace/.tmp/rdserve/hot-traffic.jsonl \
  bash tools/realdevice/rd-serve.sh start
RD_OUT=/workspace/.tmp/rdserve/rd RD_WORLD=/workspace/.tmp/rdserve/world.json \
  RD_EXPECT_MAP=m1001 RD_TRAFFIC=... RD_SERVERLOG=... bash tools/realdevice/rd-cycle.sh c1
bash tools/realdevice/rd-serve.sh stop
```

env：`RD_BASE`(默认 /workspace/.tmp/rdserve) / `RD_SRC_WORLD` / `PORT`(9100) / `PROTO_DIR`(hot) / `RD_ROLE` / `RD_PIN_MAP|X|Y` / `RD_GM`(1) / `RD_NO_PIN`(0，对照实验用)。
退出码：0 成功 / 2 参数前置 / 3 钉位失败 / 4 已在运行或端口占用 / 5 60s 未就绪。

### 11.3 为什么必须「先钉后起服」

坐标权威是 `world.json` 玩家记录的 `mapId/mapX/mapY` 三个字段：

- `server/src/index.ts:15293` `if (Number.isFinite(p.mapX) && Number(p.mapX) > 0) ctx.px = Number(p.mapX);`（:15294 同 mapY）
- `server/src/index.ts:15343` `mapId: String(p.mapId), mapX: p.mapX, mapY: p.mapY,` —— 进 S2C_3，客户端 `NetDataManager.initMainData` 收成 net_x/net_y，S2C_4 再 `doEnterMap`
- `server/src/store.ts:841-845` `save()` 会 `JSON.stringify(this.data)` **整份回写** ⇒ 起服后再钉会被内存副本覆盖

`C2S_209` 只带地图 id、不带坐标（`server/src/index.ts:12497` `const mapId = String(d?.str ?? '');`、`:12507` `enterMapAt(ctx, mapId, NaN, NaN, uuid);`），会走 `:15144-15145` 的 `x > 0 ? x : def.x` 默认分支把 `ctx.px/py` 重置为地图默认点（m1001 = `(50,29)`，`MapConfig.txt:3`）。真正带坐标的是 `C2S_201`（`:12673-12674`）。客户端**不听 localStorage**：全仓 grep `lastMapId` 无命中，`MapManager.mLastMapId` 只是内存字段。

### 11.4 rd-cycle 侧只做诊断，不改判

`tools/realdevice/rd-cycle.sh` 在 enter game 之前读 `RD_WORLD`（可选 `RD_ROLE`）跑一次 `rd-pinpos --report`，打三种标记：

| 标记 | 含义 |
| --- | --- |
| `RD_PINPOS_DRIFT` | `match=0`，机位与参考不一致 ⇒ 后续 RD-3A.10 若判 EMPTY 优先怀疑这里 |
| `RD_PINPOS_UNKNOWN` | report 执行失败（world 不存在 / 角色找不到）|
| `RD_PINPOS_SKIP` | 没传 `RD_WORLD`（只做真机不判世界的跑法）|

**它不参与 PASS/FAIL 判定**：机位漂移是环境前置问题，不是被测行为；把它做成判据会让「判据自己给自己修环境」。诊断只负责在判红时指出方向。

### 11.5 一条被否掉的方案（别重犯）

子代理 drift-metrics 建议给模板分支加「`bvStd < 8 || uniq < 50` ⇒ EMPTY」的退化守卫，理由是 d2/d3/d4 三张图块均值 std 只有 0.57~2.60 却 `corr≈0.83` 被判 RENDERED，属假绿。

**这条不采纳，因为它的前提是错的**：我把 d2 全图打开看过 —— 森林小教堂的建筑、NPC「骑士副指挥官西里斯」「高阶祭司玛尔蒂」、右上小地图地形全在，只是被「失败 / 死亡复活」弹层压暗了。`d1/ga/k7` 同理（bvStd 7.8~9.2）。它们**本来就该判 RENDERED**。

真正该记的教训是相反的：**压暗的弹层帧在世界区会损失几乎全部结构对比（`hits=0/8`），但块均值模板依然有效**。所以「结构 ROI 命中数」不能拿来当 RENDERED 的必要条件（这正是第 236 轮把结构降为辅助的原因），同理「块均值标准差」也不能。判据只保留模板相关，是当前唯一在真机语料上既有召回又无误报的做法。

（若要提高召回，方向是「按地图分参考图 / 多机位参考集」，不是平移搜索，也不是退化守卫。）

### 11.6 用 rd-serve 时证据路径必须对齐（一次假红）

`rd-serve.sh` 把 world 副本、`hot.log`、`hot-traffic.jsonl` 全写在 `$RD_BASE` 下（默认 `/workspace/.tmp/rdserve`）。若调用方自己另设 `TRAFFIC_LOG=$BASE/hot-traffic.jsonl` 再传给 `rd-cycle.sh` 的 `RD_TRAFFIC`，两处路径不同，`rd-check` 读不到帧，会报 `evidence=traffic=missing`。

第 237 轮首次全项复跑就是这样：`RD-0.1` / `RD-3A.1` / `RD-5.2` 三项同时报 `traffic=missing`，看着像产品回归，实际是验证脚本的路径写错。正确写法：

```bash
export RD_BASE=/workspace/.tmp/rdserve
bash tools/realdevice/rd-serve.sh start
RD_OUT=$RD_BASE/rd RD_WORLD=$RD_BASE/world.json RD_EXPECT_MAP=m1001 \
  RD_TRAFFIC=$RD_BASE/hot-traffic.jsonl RD_SERVERLOG=$RD_BASE/hot.log \
  bash tools/realdevice/rd-cycle.sh c1
bash tools/realdevice/rd-serve.sh stop
```

**识别口径**：三项以上同时 `traffic=missing`（尤其含不依赖世界的 RD-0.1/RD-5.2）优先查路径，不要先怀疑代码。改对路径后实测 `RD_SUMMARY pass=7 fail=0 skip=1`、`RD-3A.10 corr=0.9815`。
