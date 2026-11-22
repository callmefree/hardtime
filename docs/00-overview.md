# 英雄冒险团（com.yxmxt.hardtime.tt）本地化工程总览

目标（里程碑口径，历史）：① P1 单机闭环（自建服务端 + 本地存档）② P2 完整前后端还原。
> **口径导航（2026-11-15）**：项目终极目标已正式锁定为「前后端完整复现（含多人联机）」，覆盖 C2S 727 / S2C 1064 全协议与联机系统，见 `docs/final-acceptance.md`「总目标（正式锁定）」；下一阶段 M1–M4 见 `docs/next-phase-plan.md`。本文以下仍为「怎么跑起来」的工程说明。
本文只讲**怎么跑起来**与**目录职责**，协议细节见 [protocol.md](protocol.md)，登录链路见 [p1-login-flow.md](p1-login-flow.md)。

## 1. 目录

| 路径 | 作用 |
| --- | --- |
| `input/` | 原始素材：`yxmxt-base.apk`（官方包）、`script-index.js`（从 APK 抠出的 3.3 MB 脚本） |
| `client-js/` | `script-index.js` 拆出的 591 个具名模块（可读源码，成员名与中文日志都在） |
| `client-hot/` | 官方热更包 `update_res/assets/script/index.js` 拆出的 1423 个具名模块（新逆向对象） |
| `proto/` | `gamepb.proto`（237 消息反生成）、`schema.json`、`msgmap.json`（C2S 226 / S2C 303） |
| `proto/hot/` | 官方热更包 1.0.482 隔离产物：`msgmap.json`（C2S 727 / S2C 1064）、`msgmap-diff.json`、`gamepb.proto`（562 消息）、`schema.json`；不覆盖旧运行时，详见 `docs/hot-msgmap-diff.md` |
| `server/` | Node 24 原生 TS 服务端（`server/src/*.ts`、存档 `server/data/world.json`） |
| `tools/` | 拆包、协议反生成与校验、APK 重打包、签名、重启脚本 |
| `build/` | 重打包产物与 keystore（不入库） |
| `captures/` | 每次连接的全量帧记录 `traffic-<ts>.jsonl` |

## 2. 一次性准备

```bash
cd /workspace/hardtime
npm i                       # protobufjs 7.6.6 + ws
python3 tools/extract_modules.py     # input/script-index.js -> client-js/（APK 包 591 模块，已生成可跳过）
node tools/gen_proto.mjs            # -> proto/gamepb.proto + proto/schema.json
node tools/verify_proto.mjs         # 237/237 字节一致性自检

# 官方热更包（1.0.482）拆分为 client-hot/，并与 APK 包做模块级 diff -> docs/hot-module-diff.md
python3 tools/extract_modules.py --input backups/cache-20261114-after/update_res/assets/script/index.js --outdir client-hot --diff client-js/_index.json --report docs/hot-module-diff.md

# 热更包消息号表重抽 + 比对（-> proto/hot/ 与 docs/hot-msgmap-diff.md，与旧运行时隔离）
GAME_BUNDLE=backups/cache-20261114-after/update_res/assets/script/index.js node tools/gen_proto.mjs proto/hot
python3 tools/extract_msgmap.py
```

`verify_proto.mjs` 是协议正确性的守门人：拿反生成的 .proto 与客户端自带的静态类对同一份样例编码做逐字节比对。

## 3. 运行服务端

> **第 258 轮起：交付链命令收敛到 [delivery.md](delivery.md)（单点真源）。**
> 本节与 §4 的手敲命令保留作历史记录；实际执行请用 `bash tools/deliver.sh serve`（本地 CDN 9200 + rd-serve 起服 + 宿主中继命令）
> 与 `bash tools/deliver.sh apk [install]`（APK 重打包 + 签名 + 装机）。宿主中继脚本现在随仓库提供：`tools/deliver/tcp-relay.py`。

```bash
bash tools/restart-server.sh        # pidfile /workspace/.tmp/server.pid，日志 /workspace/.tmp/server.log
tail -f /workspace/.tmp/server.log  # 每帧 both 方向都打印 msgId + 解码后的 JSON
```

监听 `0.0.0.0:9100`。容器在 bridge 网络（`172.27.0.2`），设备在 LAN 上无法直连，因此宿主 fn36 上常驻一个 TCP 中继：

```bash
# 宿主 /tmp/relay9100.py：LISTEN 0.0.0.0:9100 -> 172.27.0.2:9100
setsid nohup python3 /tmp/relay9100.py > /tmp/relay9100.log 2>&1 &
```

容器 IP 变化后要改中继目标。设备侧连的是 `192.168.1.36:9100`。

## 4. 打补丁客户端

```bash
bash tools/build.sh install          # repack -> uber-apk-signer -> adb install -r -> 启动
IP=192.168.1.36:9100 CDN=<配置 CDN> RES_CDN=<资源 CDN> bash tools/build.sh install
```

签名指纹与官方包不同，首次必须 `adb uninstall com.yxmxt.hardtime.tt` 再装；之后 `install -r` 可以覆盖（数据保留）。

补丁内容见 [p1-login-flow.md](p1-login-flow.md#客户端补丁)。**口径修正（第 258 轮）**：`tools/repack.py` 实际是 **9 个**补丁（原写「5 处」是更早的快照；`docs/final-acceptance.md` 的「9 个补丁」才与代码一致），
入口命令是 `bash tools/deliver.sh apk [install]`，常量与验证见 [delivery.md](delivery.md)。

## 5. 调试循环

```bash
ADB=/home/dsh/.dsh/plugins/rea-bundle/vendor/platform-tools/adb
$ADB logcat -c && $ADB shell input tap 450 1420       # 选角界面的「进入游戏」
$ADB logcat -d | grep -E "PAT\]|Cocos"
$ADB exec-out screencap -p > /workspace/.tmp/shots/x.png
```

- 客户端 JS 日志 tag 统一是 `D Cocos   : HH:MM:SS [DEBUG]: JS: ...`。
- 只要消息处理抛异常，补丁会打 `[PAT]dispatch <msgId> code <code> <message>` + `[PAT]stack`，**这是定位客户端崩溃的唯一可靠手段**（Cocos 原生默认只打模块源码不打印消息）。
- 服务端重启会踢掉客户端，客户端弹「网络连接已断开」，需要 force-stop 后重开并重新点「进入游戏」。

## 6. 已知坑

- `pkill -f <pattern>` / `awk /pattern/` 会匹配到执行它的 shell 自己（命令行里含同一字符串）→ 自杀。用 pidfile 或 `ps -eo pid,args | awk '$2=="node" && $3=="server/src/index.ts"'`。
- node 进程的 comm 显示为 `MainThread`，`pgrep -x node` 抓不到。
- 改完 `repack.py` 后先 `python3 -c` 从产物 apk 里抠出 index.js 跑 `node --check`，否则语法错误只会表现为黑屏 + `Unable to instantiate virtual:///prerequisite-imports/script`。
- 容器 `/home/dsh` 在 overlay（99G，余量小），工程必须留在 `/workspace/hardtime`。
