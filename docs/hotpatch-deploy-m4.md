# M4 热更重定向补丁集：让真机双开验收可直连本地多人服（离线全绿，2026-11-15）

> 状态：用户 m02589 已授权 M1–M4 全量自主推进；真机 --keep 双开验收门禁授权已到（m03102，批准部署并保留（--keep）（推荐），callId chatcmpl-tool-9791c31fc3082895:ptc:1）。**第 64 轮已执行已授权部署 PASS·补丁已保留**（见第 9 节与 `docs/evidence/hotpatch-m4-deploy-20261115/`），现停在用户人工双开验收；前半为离线三层验证 + deploy dryrun 6/6 全绿。

## 1. 背景：为什么 M1/M3 产物不足以支撑双开验收（GAP FINDING）

- 门禁到达时，tools/hotpatch-verify.sh 的 patch/index.js 是第 3 项取证归档版（仅双通道标记 273B），tools/build-hotpatch.py 的 M1 产物也只多引导遮罩关闭（+33B）。二者都**不含直连本地服 / 跳过 SDK 登录 / 自动进游戏**。
- 由于 update_res（jsb.sqlite HotUpdateSearchPaths）覆盖 APK 内脚本，直接部署这些产物后客户端仍连官方服，双开双方看不到 server/src/multiplayer.ts 的多人世界，验收无意义。
- 按用户预授权「M2–M4 按实际缺口自主补齐 repack.py 其余补丁语义、直接迭代提交、无需逐项请示」，先在离线把 M4 重定向补丁做对并充分验证，再用验证过的产物执行已授权的 --keep 部署，使授权真正有效。

## 2. 网络转发链（决定性前提，已铁证）

- 宿主 192.168.1.36:9100 常驻 /tmp/relay9100.py：LISTEN 0.0.0.0:9100 → TARGET 172.27.0.2:9100 双向 pipe 转发。
- 对比实验：容器 node :9100 UP 时宿主/容器 curl 127.0.0.1:9100 与 192.168.1.36:9100 均得 HTTP 426；DOWN 时 RC=56。设备 adb shell toybox nc 到宿主恒 OK 只证明到 relay 三次握手，是假阳性，不代表后端。
- 结论：设备 → 宿主 relay:9100 → 容器 node:9100 整链可用。**部署前必须在容器把多人服起在 PORT=9100 绑 0.0.0.0**，否则双开双方连不上。

## 3. M4 五补丁集（tools/hotpatch-patches-m4.json）

补丁对象：官方 1.0.482 热更基线 index.js 9827756B / 6ade…、project.manifest 409063B / 3c6f…。四条 replace 锚点在基线各 count=1、替换串各 count=0；append 必须最后。

- **P1 guide-6-rewrite**：锚点 `showGuideView(e,t=!0,i=null){const s=c.getData(v.GuideData2,e);`；注入 `if(!globalThis.__HT_GUIDE)return;`（+33B）默认关引导遮罩。
- **P2 islocaltest-pin**：锚点 `static isLocalTest(){return o.isNative||O.isMiniGame()?O._isLocalTest:O._isLocalTest||s}`；替换 `static isLocalTest(){return!0}` 强制走 loginTest 本地登录界面、绕开 SDK。
- **P3 login-ip-pin**：锚点 `h.localStorage.setItem("lastAccount",I.accountId);let e="";if(S.isEmpty(I.ip)){`；插 `I.ip="192.168.1.36:9100";`，onEnterGame 登录即钉死目标服，不受 resetData 清空影响。
- **P4 ws-pin**：锚点 `this._callBack=e,this._url=t,this.isCorrectIp(t.split(":")[0])`；替换 `this._callBack=e,this._url=t="192.168.1.36:9100",this.isCorrectIp(t.split(":")[0])`，底层 connect 双保险，isCorrectIp 通过走 ws://。
- **P5 dual-channel-marker**：顶层尾部 append 273B 执行标记（必须最后），冷启动双通道 logcat 判定加载。

- expect 断言：showGuideView("zhiyinfirstboss")=1 / static isMiniLogin(){if(O.client)=1 / onEnterGame(t){=1 / new WebSocket=2；absent：旧 GUIDE_ANCHOR=0、marker=0。
- 设计取舍：比 APK 版 repack.py 更稳——不依赖 initNative 是否被调用、不受 static resetData(){O.ip="",O.serverId=""} 清空 O.ip 影响；isLocalTest() 全库 28 处调用，核心登录/重连/改名分流改为走 loginTest。顶层双通道标记冷启动即命中（第 3 项已证），与登录流程无关。

## 4. 构建与三层验证（全绿）

- 七步：python3 tools/build-hotpatch.py --src backups/cache-20261114-after/update_res --out /workspace/.tmp/hotpatch-m4/patch --patches tools/hotpatch-patches-m4.json --emit-constants /workspace/.tmp/hotpatch-m4/constants.txt → VERDICT=BUILD_OK。
- 产物：PATCH_MD5=61630948858302b8041853cf08ac77dc / PATCH_SIZE=9828049 / delta=+293B；manifest PATCH_MAN_MD5=ff4fe57925e5358fa8808732ffdccb36，仅 assets/script/index.js 条目窗口 md5+size 两处变，version 1.0.482 / packageUrl 不变。
- 字节级：两连跑 index.js / manifest / report 逐文件 cmp identical；18 项独立断言 + undo() 逆替换 == 官方主体（no_cdn）；产物 node --check OK。
- 语义静态：4 条 replacement 各 1 次 / anchor 0 次；BODY_EQUALS_OFFICIAL True、MANIFEST_ROUNDTRIP True、IP_LITERAL_COUNT=2、SEMANTIC_ASSERT_OK。
- 执行级：从基线/产物抠真实 connect 方法体，new Function + mock WebSocket 实跑 → BASE 官方域名走 wss://，OUT 任意输入（官方域名 / 10.0.0.99:80 / 空串）全部 → ws://192.168.1.36:9100，EXEC_SEMANTIC_OK。

## 5. deploy 参数化（零侵入第 3 项取证工具链）

- 耦合：tools/hotpatch-verify.sh 用平铺布局且硬编码 PATCH_MD5=8e287811c8d89310dcc81bd242fffa26 / PATCH_SIZE=9828029；tools/rebuild-hotpatch.py:53-63 精确校验这两行常量，故**不能改已定稿 verify.sh 常量行**。
- 方案：新增 tools/deploy-m4-prepare.py，运行时从 verify.sh 模板派生 M4 版，只替换 3 行（ROOT / PATCH_MD5 / PATCH_SIZE），并把 build 产物 update_res 布局转平铺到独立 /workspace/.tmp/hotpatch-m4-deploy/{patch,backup}；派生文本仍含 verdict / seq 1 20 / MARK / BASE_JS_MD5 / BASE_MAN_MD5 / DIRTY / EXIT-trap 且无旧值泄漏。
- tools/deploy-m4.sh：--check-only / --dryrun 离线（prepare + dryrun 6/6 + bash -n，零设备交互）；--keep 真机保留；无参 真机部署后自动回滚。真机模式先 adb connect + 只读双 md5 断言设备必须官方基线，否则 ABORT exit 2。
- 离线验证 bash tools/deploy-m4.sh --check-only → DEPLOY_PREPARE_OK / DERIVED_LINE_DIFF=[11,17,18] / DEPLOY_SYNTAX_OK / DRYRUN_SELFTEST_OK (6/6 branches + rollback)（pass / ambiguous / fail / abort_after_push / sigterm_mid_poll / keep_normal）/ DEPLOY_OFFLINE_OK_zero_device_writes。

## 6. 部署前置与执行序列（衔接已授权部署）

1. 容器起多人服（managed job）：PORT=9100 TRAFFIC_LOG=/workspace/.tmp/m4/serve-traffic.jsonl WORLD_FILE=/workspace/.tmp/m4/serve-world.json node server/src/index.ts，日志出现 listening 0.0.0.0:9100 且宿主 curl 得 426 即就绪。
2. python3 tools/seed-multiplayer.py 幂等预置 test2（主端 test1 / pmwfpcy8646b，副端 test2 / pm3test2，同图 f1001）。
3. bash tools/deploy-m4.sh --keep：adb push M4 平铺产物 → chown/chmod → logcat -c + force-stop + 冷启动 → 轮询双通道 MARK 命中 → md5 存活 / 进程存活 / 无崩溃。
4. 判据 marker=HIT 且 md5_kept=YES → verdict=PASS；--keep 保留补丁态供用户双开。失败或中断由 EXIT-trap 自动回滚官方基线。
5. 输出精简《人工验收清单》（见 docs/multiplayer-m3.md 第 8 节，已更正为 M4 产物口径），停在门禁等用户人工双开实测。

## 7. 诚实边界

- 本行为第 63 轮离线交付快照（当时**未执行真机 --keep 部署、未冷启动、未写设备**，设备只读复核为官方基线）；第 64 轮已执行 PASS·补丁已保留，见第 9 节。保留原文以保可追溯。
- P2 强制 !0 会影响全库 28 处 isLocalTest() 调用（登录/重连/改名/广告/GM/红点等调试分流），目标环境为本地联调服，非官方线上，不宣称对官方行为无副作用。
- M4 整体目标（切热更 727/1064 + 长尾 S2C 清零 + update_res 前端交互修复）尚未完成；本轮只交付使 --keep 双开验收可直连本地多人服的重定向补丁集。
- 真机 PASS 只证明热更补丁路线可行且本次产物可被加载，不等于官方热更内容已还原；docs/final-acceptance.md 硬限制（私有掉落/刷怪/经验表、组队/公会/交易/PvP 实时同步未做等）继续如实保留。

## 8. 复现命令

> **第 258 轮起：以 [delivery.md](delivery.md) 为准。** 本节是第 63 轮的历史序列；等价的一条命令是
> `bash tools/deliver.sh prepare` + `bash tools/deliver.sh client`（后者内部即 `deploy-m4-prepare.py` → `deploy-m4.sh --check-only`）。
> 另：本节第 4 行的起服命令缺 `PROTO_DIR=hot`（真机验收口径要求 hot 表），用 `bash tools/deliver.sh serve` 起服可避免照抄错。

```bash
cd /workspace/hardtime
python3 tools/build-hotpatch.py --src backups/cache-20261114-after/update_res --out /workspace/.tmp/hotpatch-m4/patch --patches tools/hotpatch-patches-m4.json --emit-constants /workspace/.tmp/hotpatch-m4/constants.txt
bash tools/deploy-m4.sh --check-only
PORT=9100 TRAFFIC_LOG=/workspace/.tmp/m4/serve-traffic.jsonl WORLD_FILE=/workspace/.tmp/m4/serve-world.json node server/src/index.ts &
python3 tools/seed-multiplayer.py
bash tools/deploy-m4.sh --keep
```

## 9. 第 64 轮真机 --keep 部署结论（2026-11-15，已执行 PASS·补丁已保留）

> 本节覆盖第 7 节「诚实边界」里第 63 轮离线快照；授权 m03102（id=m3-keep-deploy，批准部署并保留（--keep）（推荐））已用于本次执行。

### 9.1 前置（全绿才部署）

- 容器多人服：`PORT=9100 TRAFFIC_LOG=/workspace/.tmp/m4-deploy/traffic.jsonl WORLD_FILE=/workspace/hardtime/server/data/world.json node server/src/index.ts`（job bash-6c90b4bd92f944f3 running，`curl 127.0.0.1:9100` 得 HTTP 426）。
- 宿主 relay9100.py pid 2080390（0.0.0.0:9100 → 172.27.0.2:9100），`curl 192.168.1.36:9100` 得 HTTP 426；`tools/_probe_relay.mjs` 经设备同入口 ws://192.168.1.36:9100 握手 → C2S_1 返回 test1 角色 → C2S_3 进游戏 PASS relay-ws。
- `world.json` 已含 test1(pmwfpcy8646b)/test2(pm3test2) 同图 f1001，备份至 `/workspace/.tmp/m4/world-predeploy-backup.json`；设备基线 js=6ade…/man=3c6f…、app pid 空。

### 9.2 执行与结果

`bash tools/deploy-m4.sh --keep`（job bash-cb65c5f88c064201 completed），日志 `docs/evidence/hotpatch-m4-deploy-20261115/verify-20261115-130758.log`：

| 步骤 | 结果 |
| --- | --- |
| STEP0 | preflight OK（基线/备份/relay 全绿） |
| STEP1 | push 后 js=61630948858302b8041853cf08ac77dc / man=ff4fe57925e5358fa8808732ffdccb36 |
| STEP2 | 冷启动 app |
| STEP3 | `PASS marker in logcat` 13:08:04.503 15231 15292 D Cocos : JS: [HOTPATCH-20261114] patched index.js loaded OK |
| STEP4 | md5 仍 616309…、进程 u0_a57 15231 存活 |
| STEP5 | `RESULT marker=HIT md5_kept=YES verdict=PASS` |
| 收尾 | KEEP 模式保留补丁版不回滚 |

### 9.3 独立复核 + 决定性证据

- logcat 双通道同刻 13:08:04.503 命中 2 条：原生 `I HOTPATCH-20261114: patched index.js loaded OK` + JS `D Cocos : … JS: [HOTPATCH-20261114] patched index.js loaded OK`（归档 `logcat-after.txt`）→ 顶层尾部真被加载执行，不只是文件落盘。
- 截屏 `login-screen.png`（900x1600）：游戏停在 loginTest 本地登录界面（tap 测试1 ✓ / tap 测试2、参数 IP&token&PID&ServerID、账号框、登录按钮）→ P2 `isLocalTest()=!0` 绕开 SDK 生效，等待手输 test1/test2。
- 设备现场：js=616309…/man=ff4fe…、进程 15231、update_res_temp ABSENT、无 FATAL/ANR/TypeError/ReferenceError；未改 APK 内 assets / jsb.sqlite / version / lastupdatever / packageUrl / 其它 2048 assets 条目。
- 归档 `docs/evidence/hotpatch-m4-deploy-20261115/`（6 文件，逐文件 md5 见 `MANIFEST.md`）；补丁主体字节由 `tools/build-hotpatch.py --patches tools/hotpatch-patches-m4.json` 完全复现，不重复归档。

### 9.4 诚实边界

- 9100 traffic 18 帧（归档 `traffic-predeploy-relay.jsonl`，两批 Agent relay 链路探针 05:06:42–05:06:44Z 与 05:24:41–05:24:44Z 各 9 帧）全为设备冷启动前的 Agent 侧探针，非设备业务流量；设备 13:08:04 才冷启动、停在登录界面未自动 connect，符合设计（M4 五补丁不含自动进游戏，需手输账号登录）。
- 真机 PASS 只证明热更补丁路线可行且本次产物可被加载，不等于官方热更内容已还原；多人 AOI 16/19/21 由 `tools/probe-multi.mjs` 7/7 虚拟客户端验证，真实多端同屏体验须用户人工双开验收。
- M4 整体目标（切热更 727/1064 + 长尾 S2C 清零 + update_res 前端交互修复）仍未完成；本轮只交付使 --keep 双开验收可直连本地多人服的重定向补丁集。final-acceptance 硬限制（私有掉落/刷怪/经验表、组队/公会/交易/PvP 实时同步未做等）继续如实保留。

