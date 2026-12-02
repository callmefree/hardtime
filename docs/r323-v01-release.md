# R323 / Release v0.1 发布方案与施工记录

状态：S1/S2 完成；S3 完成（APK + Docker + 真机进世界）；S4 部分完成，因「背包/装备 UI 不显示」未封版。
基线：da6ad87（R322，189/189 + 回放 4/4）。

## 1. 拍板（D1-D6）

| 项 | 结论 |
| --- | --- |
| D1 地址 | 局域网 192.168.1.36:9100；APK 构建保留 --server/--cdn，公网版一条命令重打 |
| D2 GM | compose 默认 ALLOW_GM=0；GM_ACCS 逗号分隔 accId 白名单，命中即放行 |
| D3 账号 | enterRole 强制归属校验；ALLOW_ACC 留空=自由建号，非空=白名单 |
| D4 剧情 | 新号默认 plotDone=2（NEW_ROLE_SKIP_PLOT=1） |
| D5 APK | 1B 免 root 自包含，约 150MB（143MiB） |
| D6 部署 | fn36，数据根 /vol2/hardtime-v01/{data,backups,cdnroot} |

## 2. S1：发布脚手架（已提交 6e147cc）

- tools/release/build-apk-1b.py
  - 调 tools/realdevice/build-private-hotfix.py 产出 1.0.486 patch 后的 index.js + project.manifest；
  - 以 input/yxmxt-base.apk 为底，整棵 update_res（2055 文件 / 106.8MB）写入 assets/update_res/；
  - 在 R319 的 7 处补丁上再打 4 处（build-apk-1b.py 内，不改 R319 交付脚本）：
    H 公网/域名也直接进 main；I 无 lastAccount 时填 v01；J LoginTest.onLoad 1.2s 后自动登录；
    K 已有角色时自动选第一个并 C2S_3（内测号由 tools/release/seed-account.mjs 预置 1 级角色）。
  - 改写 assets/main.js：无条件 setSearchPaths("@assets/update_res/", 4 个 @assets 兜底)；
  - 去掉旧 HDGAME v1 签名，uber-apk-signer zipalign + v1/v2/v3 重签；
  - 回读校验 2055 个嵌入文件、index.js 字节一致、main.js 补丁存在。
- tools/release/prewarm-cdnroot.py
  - 复制 /workspace/.tmp/cdnroot，写 config.ver=94730，按 config.94730.json 补齐 hash.bin。
  - 实测输出 1499 文件 / 77.3MB（remote_res 1494 文件 / 69.4MB），并补回 config1 的 233384.bin。
- tools/release/verify-cdnroot.py
  - 断言 config.ver、config.94730.json 可解析、每个 hash.bin 存在且 magic 合法、remote_res 规模。
- docker/Dockerfile + docker/docker-compose.yml
  - Node 24 直跑 TS；PROTO_DIR=hot；WORLD_FILE=/data/world.json；RES_PROXY_ROOT=/cdnroot；
  - TRAFFIC_LOG=off；ALLOW_GM=0；NEW_ROLE_SKIP_PLOT=1；RES_PROXY_NO_UPSTREAM=1；
  - server + backup sidecar（10 分钟轮转 24 份）；json-file 日志 10m x3；stop_grace_period 30s。
- tools/release/deploy-fn36.sh：prewarm + verify + tar 同步源码/cdnroot + compose up --build + 健康检查。
- 冒烟：build/release 未入库；/workspace/.tmp 产物 150,210,066 B，签名 v1/v2/v3 verified。

## 3. S2：服务端最小补丁

### 3.1 环境变量

| 变量 | 代码默认 | compose | 语义 |
| --- | --- | --- | --- |
| ALLOW_GM | 1（保持旧门禁） | 0 | 0=关闭按网段的 GM 放行 |
| GM_ACCS | 空 | 空 | 逗号分隔；命中 accId 时不受 ALLOW_GM/网段限制 |
| ALLOW_ACC | 空 | 空 | 空=自由建号；非空=仅白名单 accId 可 C2S_1 |
| NEW_ROLE_SKIP_PLOT | 未设 | 1 | 1=新号 plotDone=2 |
| TRAFFIC_LOG | captures/traffic-*.jsonl | off | off/none/0//dev/null = 不序列化、不写盘 |
| RES_PROXY_NO_UPSTREAM | 未设 | 1 | 1=缓存未命中直接 404，不回源 |

### 3.2 改动点

- server/src/gmisc.ts：新增 gmAllowed(peer, accountId)；GM_ACCS 精确匹配优先，再看 ALLOW_GM 与 gmIsLocalAddr。
- server/src/index.ts
  - C2S_1：ALLOW_ACC 非空时拒绝非白名单 accId（S2C_1 code=-4），且不写 ctx.accountId；
  - C2S_2：NEW_ROLE_SKIP_PLOT=1 时新号 plotDone=2 并落盘；
  - C2S_35：重连只认存档 p.accountId，不再采信客户端 d.accId；
  - C2S_9：GM 闸门从 gmIsLocalAddr 改为 gmAllowed；
  - enterRole：无 accountId 或 p.accountId != ctx.accountId 一律 S2C_3 code=-4；
  - TRAFFIC_LOG=off：模块加载不建 captures 文件，record() 首行直接 return。
- server/src/resproxy.ts：RES_PROXY_NO_UPSTREAM=1 时未命中返回 404 并打 [RES] 404 offline。
- tools/check-gmisc.mjs：新增 v01 组 6 条（ALLOW_GM/GM_ACCS 精确匹配、缺省兼容）。
- tools/check-v01-guards.mjs + tools/run-v01-guards-e2e.sh：隔离服 15 条 e2e。

### 3.3 门禁结果（2026-12-03）

- 全量验收：`SUMMARY pass=189 fail=0` / `ACCEPTANCE_ALL_GREEN`（最终代码，HOT 9100 + OLD 19100 新起）。
- 官服回放：`official_replay` 75s 绿、`official_replay_1902` 111s 绿、`official_segment` 绿。
- S2 专项：`tools/run-v01-guards-e2e.sh` 17/17（ALLOW_ACC / 归属 / 35 重连洗白 / 新号剧情 / 离线 CDN）。
- gmisc 单测：78/78（含 v01 白名单 6 条）。

### 3.4 残余风险（必须写进发布说明）

C2S_1 的 accId 仍是客户端明文、无签名：能拿到某个 accId 的人仍可冒充该账号登录。
ALLOW_ACC 是 v0.1 的实际门禁；enterRole 归属校验只阻断「同一进程内跨号」与重连握手洗白，
不构成对公网陌生人的认证。公网发布前需加账号票据/口令（不在 v0.1 范围）。

## 4. S3 结果（已完成）

- APK：build/release/hardtime-v0.1-lan.apk，150,210,066 B，v1/v2/v3 签名 verified。
- MuMu（192.168.1.223:5555，Android 15）：adb uninstall -> adb install -r 成功；未 push
  jsb.sqlite / HDSDK.SpCache.xml，未使用 su。
- 首次启动：原生「个人信息保护指引」弹窗 -> 手点「同意并进入」；随后 LoginTest 自动填
  v01、自动登录（Patch I/J），服务端 19:39:26 auth account=v01。
- 进世界：S2C_3.lookPlot=2 -> MainUI；m1001 森林小教堂渲染正常，SPAWN m1001 4 monsters。
- 战斗/掉落：击杀 Mb1001003，服务端 DROP Mb1001003 money=1 items=I0110507x1,I0110606x1，
  任务进度 1/3，客户端飘字「获得：金币X1/经验X13」。
- Docker（fn36）：/vol2/hardtime-v01/{data,backups,cdnroot}；server + backup 均 Up；
  9100 健康，config.ver=94730，已知资源 200、缺失资源 404（RES_PROXY_NO_UPSTREAM=1）。
- 离线快照：verify-cdnroot 通过（1499 文件 / 77.3MB，remote_res 1494 / 69.4MB）。

### 4.1 为可玩性追加的 beta 开关（默认在 compose 打开）

- NEW_ROLE_STARTER_KIT=1：新号装备包(4)自带 训练用剑 E01000001（30~55 攻）+ 小盾牌 E00000004
  （4 防），需玩家在角色面板点穿；裸装攻击仅 10，1 级鼠人 30HP 要打 3 下。
- NEWBIE_SHIELD=1：1~3 级受伤 x0.25，避免出生点/自动战斗连续死亡。
- tools/release/patch-m1001-spawns.py：m1001 出生点 7 格内不再放 4 级狼，5 只怪改为
  2 只 1 级在 9 格外 + 2 只 16~20 格外；否则 1 级新号出生 2 秒被围死（MuMu 实测）。

## 5. S4 结果与阻塞（未封版）

已完成：隐私弹窗手点、自动填号、自动进 1 级角色、m1001 主城渲染、野外击杀与掉落。

未通过：
1. **背包已修、装备槽仍空**：
   - 定位：客户端装备背包维度是 pteEquipBag=4（2/3 是 bodyEquip1/2 已穿页）。新手礼包原先放
     bag 2，C2S_8 it=4 自然空；改放 bag 4 并重启服务端（直接改 world.json 必须 stop->edit->up，
     否则内存态把文件覆盖回去）后，角色面板「装备」页已显示 2 件（剩余空间 2/48，截图 46）。
   - 仍空：12 个装备槽与角色模型。用 C2S_52 真穿（tools/release/equip-kit.mjs：
     kit-w 从 (4,0)->(2,0)、kit-s 从 (4,1)->(2,11)）返回 EQUIP_OK，服务端 bag2 已有两件，
     重登后装备页回到 0/48、模型仍裸。
   - 已试且无效：AuthPlayer.items 改为 12 槽下标数组（空槽 {} 占位）+ currEquipUse=2；
     itemInfoOf 带 currEquip/currIndexX=bag；bagItemInfoOf 带 currEquip。均未改变 UI，
     已回退这些未验证改动，避免污染 189/回放基线。
   - 下一步（P0）：在客户端 PlayerData/EquipRoleSelector 打点，确认自身装备槽到底读
     S2C_1 AuthPlayer.items 还是 S2C_8 it=2 的 itemsInfo[2]；再用官服 20261124-s1 的
     S2C_1 players[0].items 原始帧逐字段比对（这是仓库里唯一可信的槽位形状真值）。
2. **自动战斗会持续送死**：即使有 starter kit + shield，AFK 仍会被 1 级怪磨死；
   验收时需手动移动/喝药。是否把「自动战斗默认关」或「低血自动喝药」纳入 v0.1 需拍板。
3. **弹窗噪音**：每次登录/复活弹「元旦限时礼包」「冒险指南」，自动化验收会被遮挡；
   建议 v0.1 服务端关闭 601/指南推送，或在客户端加 beta 关闭开关。
4. 原生隐私弹窗无 root 必须手点一次（已按预期执行）。

结论：v0.1 **未打 tag、未发布**。需先修 1（背包/装备 UI），2/3 做产品取舍。

证据目录：/workspace/.tmp/release-v01/shots/（01 隐私、03 进世界、11 战斗、13 掉落、
20 击杀、46 装备包 2 件可见、53~56 穿后装备槽仍空）；日志 /workspace/.tmp/release-v01/logs/。

补充测试口径：189/189 跑在 S2 代码上；S3 后 starter kit/shield/spawn 均为 beta 开关或数据，
官服回放 4/4 与 equipstat/charstate 单测在最终代码上补跑通过；**全量 189 尚未在最终代码复跑**。

## 6. 原 S3/S4 执行清单（留档）

1) 构建：python3 tools/release/build-apk-1b.py（默认 LAN）。
2) 部署：tools/release/deploy-fn36.sh；健康检查返回 94730。
3) MuMu：adb uninstall com.yxmxt.hardtime.tt -> adb install -r build/release/hardtime-v0.1-lan.apk
   （不 push jsb.sqlite / HDSDK.SpCache.xml，不 root）。
4) 手点隐私弹窗 -> 自动填号 -> 新号（plotDone=2）-> m1001 -> 打怪掉落到背包 -> 穿装备 ->
   强杀重登验证持久化；logcat 无 FATAL/AndroidRuntime/TypeError。
5) 离线校验：容器保持 RES_PROXY_NO_UPSTREAM=1，断外网仍能进图；缺资源日志应为 404 offline。

## 7. 回滚

- 容器：cd /vol2/hardtime-v01/src && docker compose -f docker/docker-compose.yml down
- 存档：/vol2/hardtime-v01/backups/world-*.json 覆盖 data/world.json 后重启
- 代码：git revert 对应提交；APK 回退到 build/release 上一版（不入库，需保留产物）
