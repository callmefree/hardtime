# M4 热更重定向补丁集：让真机双开验收可直连本地多人服（离线全绿，2026-11-15）

> 状态：用户 m02589 已授权 M1–M4 全量自主推进；真机 --keep 双开验收门禁授权已到（m03102，批准部署并保留（--keep）（推荐），callId chatcmpl-tool-9791c31fc3082895:ptc:1）。本交付全程离线、零设备写入；产物三层验证 + deploy dryrun 6/6 全绿，待起容器 9100 多人服并预置双角色后执行已授权部署。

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

- 本轮全部为离线产物 / 脚本 / 文档验证，**未执行真机 --keep 部署、未冷启动、未写设备**；设备只读复核仍为官方基线 js=6ade… / man=3c6f…、app pid 空、update_res_temp ABSENT。
- P2 强制 !0 会影响全库 28 处 isLocalTest() 调用（登录/重连/改名/广告/GM/红点等调试分流），目标环境为本地联调服，非官方线上，不宣称对官方行为无副作用。
- M4 整体目标（切热更 727/1064 + 长尾 S2C 清零 + update_res 前端交互修复）尚未完成；本轮只交付使 --keep 双开验收可直连本地多人服的重定向补丁集。
- 真机 PASS 只证明热更补丁路线可行且本次产物可被加载，不等于官方热更内容已还原；docs/final-acceptance.md 硬限制（私有掉落/刷怪/经验表、组队/公会/交易/PvP 实时同步未做等）继续如实保留。

## 8. 复现命令

```bash
cd /workspace/hardtime
python3 tools/build-hotpatch.py --src backups/cache-20261114-after/update_res --out /workspace/.tmp/hotpatch-m4/patch --patches tools/hotpatch-patches-m4.json --emit-constants /workspace/.tmp/hotpatch-m4/constants.txt
bash tools/deploy-m4.sh --check-only
PORT=9100 TRAFFIC_LOG=/workspace/.tmp/m4/serve-traffic.jsonl WORLD_FILE=/workspace/.tmp/m4/serve-world.json node server/src/index.ts &
python3 tools/seed-multiplayer.py
bash tools/deploy-m4.sh --keep
```
