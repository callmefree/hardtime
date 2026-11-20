# 真机验收（real device acceptance）

> 第 230 轮（2026-11-20）。目标：把 docs/manual-acceptance.md 里「必须真机/肉眼/双端」的项，尽可能变成可重复、可自动判定的流程，并如实标注做不到的部分。
> 本文只记录**实测过**的内容；未执行的项一律标 blocked / evidence-only 并写原因，不写「应该可以」。

## 1. 结论速览

| 项 | 结果 | 证据 |
| --- | --- | --- |
| 客户端能否登录进图 | **能（已打通）** | 截图 c1-world.png：狱火裂隙(f1001) 世界界面，副本目标/血条 639(57%)/技能栏/战斗按钮全部渲染 |
| 自动判据 | **5 PASS / 0 FAIL / 1 SKIP** | rd-check.mjs 输出 RD_SUMMARY（第 5 节） |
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
- 加守卫后：客户端进入世界，服务端日志出现 COPY MAP MONSTER f1001 n=3 / C2S_350，截图渲染完整 HUD，剩余异常只有无关的 LimitTimeGiftManager（index.js:1453:5957）。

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
| tools/realdevice/rd-build-bundle.mjs | 从 M4 补丁构建真机夹具包（两处替换，打印 md5） |
| tools/realdevice/rd-common.sh | 设备/包名/坐标/等待助手（有界轮询，不用固定 sleep） |
| tools/realdevice/rd-enter-game.sh | 冷启动 → 登录 → 选角 → 进图，等 COPY MAP MONSTER，产出截图与 logcat |
| tools/realdevice/rd-check.mjs | 三证合一判据（TRAFFIC_LOG + 服务端日志 + logcat/CDN 日志），输出 RD_ITEM/RD_SUMMARY |
| tools/realdevice/rd-cycle.sh | 一轮完整跑：构建 → 推送 → 进图 → 判据 |

固定坐标（900x1600 实测）：登录按钮 (449,1400)、角色选择「进入游戏」(450,1345)。可用 RD_TAP_LOGIN_X/Y、RD_TAP_ENTER_X/Y 覆盖。

用法：

```
RD_OUT=/workspace/.tmp/r230/rd \
RD_TRAFFIC=/workspace/.tmp/r230/device/hot-traffic3.jsonl \
RD_SERVERLOG=/workspace/.tmp/r230/device/hot3.log \
bash tools/realdevice/rd-cycle.sh c1
```

## 5. 自动判据与实测结果

| 判据 | 断言 | 结果（c1/c2） |
| --- | --- | --- |
| RD-0.1 环境与登录 | TRAFFIC_LOG 有 c2s 1、c2s 3、s2c 4(code=0) | PASS |
| RD-0.2 稳定性 | logcat 无 FATAL EXCEPTION / ANR in 包名；JS 异常除 LimitTimeGiftManager 外为 0 | PASS（本轮 unexpected_js=none） |
| RD-0.3 资源 | 本轮窗口内 CDN 日志无 404 / MISS | PASS（cdn_lines=3，bad=0） |
| RD-3A.1 聊天不伪造 | 客户端请求 356 后，s2c 356 首帧 code=-1；不存在 code=0 且 0 字节的帧 | PASS（s2c356=2，first_code=-1，code0_empty=0） |
| RD-5.2 存活 | C2S_5 心跳 ≥10 次；登录后服务端日志无 CLOSE | PASS（c2s5=140，close_after_login=false） |
| RD-3A.10 钱包四键 HUD | 需肉眼/OCR 看四个数值 | SKIP（截图留证） |

## 6. 覆盖边界（48 项怎么分）

分配依据见 /workspace/.tmp/r230/acceptance-map.md（逐编号四列表）。

- **已自动（本文件第 5 节）**：0.1 / 0.2 / 0.3 / 3A.1 / 5.2，加 3A.10 的截图取证。
- **可自动但尚未接入（需 UI 导航或额外 fixture）**：0.4 GM 通道、1.4 单人副本、2.4–2.6 MOTA、3.2 红点、3.3 签到、3.4 战令、3.5 日常刷新、3.9 宝石、3.10 快捷栏开关、3A.2/3A.4/3A.5/3A.6/3A.7/3A.8、3B.1–3B.3、4.1/4.3/4.4、5.1/5.3/5.4。每项都需要点开对应界面或改一处 fixture 后重登，脚本框架已就绪但坐标/界面流程尚未逐项标定。
- **双端 blocked（9）**：0.3 公网 GM、1.1 同图互见、1.2 建房、1.3 双方进图、1.5 掉线重连、2.1 建会审批、2.2 公会日志、2.3 阶段 REST、4.2 陷阱可见。
- **肉眼 evidence-only（8）**：3.1 广告福利槽、3.6 愚人节寻宝、3.7 副本次数、3.8 宝石槽渲染、3A.3 抽蛋动画、3A.10 钱包 HUD、3A.11 跨服 3v3 战场、3B.4 充值三页签。
- **无客户端入口（1）**：3A.9 副本扫荡（314）。

## 7. 已知限制

1. 发行包把 MyLog 静音（FORCE_SHOW=!1），客户端 JS 日志几乎拿不到，判定只能靠服务端帧 + 截图；因此 [PAT]dispatch 之类打包期探针不可作为判据。
2. 截图判据未接 OCR，「HUD 数值变化」「动画次数」这类只能人工看；本轮只保证截图可复核。
3. 双端项物理不可做：只有 1 台在线设备，且用户在用（前台曾出现淘宝），不做分身/多实例代替验证。
4. 战斗相关（967/637 战场回放、竞技场战报）需要导航到竞技场界面并打完一场，本轮未标定坐标。

## 8. 复现步骤（最短路径）

1. 起服务端（容器内）：PORT=9100 PROTO_DIR=hot PROTO_DROP_AUDIT=1 WORLD_FILE=<存档副本> TRAFFIC_LOG=<文件路径> node server/src/index.ts
2. 起本地 CDN 代理与两个宿主中继（9200/9100 或按实际端口）。
3. 设备侧：bash tools/realdevice/rd-cycle.sh c1（会自动构建补丁包、推送、冷启动、登录、进图、判据）。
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
