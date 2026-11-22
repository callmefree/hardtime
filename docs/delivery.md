# 交付链单点真源（docs/delivery.md）

> 第 258 轮入库。此前「从官方资源到一台能连本地服的真机」的命令散落在三处且口径互相矛盾：
> `docs/00-overview.md` §3/§4（手敲 relay、APK「5 处补丁」）、`docs/real-device-acceptance.md` §8（4 步，第 2 步「起两个宿主中继」没有命令）、
> `docs/hotpatch-deploy-m4.md` §8（5 条命令、缺 `PROTO_DIR=hot`）。**现在以本文件为准**，其它三处只保留历史记录并指回这里。
>
> 本文件只描述「怎么串」。每一步的实际逻辑仍在原脚本里，本文件给出脚本 + 行号级入口，不复制实现。

## 0. 一条命令

```bash
bash tools/deliver.sh preflight         # 前置体检（PASS/WARN/FAIL；--offline 跳过端口/设备）
bash tools/deliver.sh all               # 热更路线 B 的三个构建产物：prepare + client + bundle
bash tools/deliver.sh serve             # 本地 CDN 9200 + rd-serve 起服，并打印宿主中继命令
bash tools/deliver.sh cycle c1          # 真机一轮：推 bundle → 冷启动 → 登录 → 进图 → 三证判据
bash tools/deliver.sh apk [install]     # 路线 A：APK 重打包 + 签名（install 会覆盖设备安装）
bash tools/deliver.sh print-constants    # 打印当前补丁常量（替代文档里手写的 md5）
```

工作根默认 `/workspace/.tmp`；`DELIVER_ROOT=<dir>` 换根后**所有**下游路径一起走（第 258 轮前是 6 处硬编码常量，
清理 `/workspace/.tmp` 就会让下游读到旧产物，见 `tools/realdevice/rd-cycle.sh:22-25` 的两道防线）。

## 1. 子命令与背后的脚本

| 子命令 | 做什么 | 调用的现有脚本 | 幂等 | 人工点 |
| --- | --- | --- | --- | --- |
| `preflight` | 基线 size/md5、spec、基线备份、APK、签名器、存档、端口、adb 设备 | 自身（不写任何文件） | 是 | 无 |
| `prepare` | 5 条补丁 + manifest 重算 + 七步自检（含两次构建字节一致） | `tools/build-hotpatch.py` | 是 | 无 |
| `client` | 平铺 deploy 根 + 从模板派生 M4 verify + 6 分支 dryrun | `tools/deploy-m4-prepare.py` → `tools/deploy-m4.sh --check-only` | 是（断言 3 常量 + 备份 md5） | 需先有官方基线备份（L0.4） |
| `bundle` | 真机夹具 bundle：cdnUrl 指 9200 + AIManager 守卫 + FORCE_SHOW | `tools/realdevice/rd-build-bundle.mjs` | 是（3 处未命中即 exit 1） | 无 |
| `serve` | 本地 CDN（9200，本地优先/回源/落盘）+ rd-serve 起服 | `tools/deliver/cdn-proxy.mjs`、`tools/realdevice/rd-serve.sh` | 是（pidfile + 就绪轮询） | 宿主中继要在宿主执行 |
| `cycle` | 一轮真机验收 + 自动判据 | `tools/realdevice/rd-cycle.sh`（内部 `rd-enter-game.sh` / `rd-check.mjs`） | 是（先删旧产物/旧截图） | 需真机 + 服务端已起 |
| `apk` | 9 处 JS 补丁重打包 + 调试证书签名（+ 装机） | `tools/repack.py`、`tools/bin/uber-apk-signer.jar` | 是（每次从 input 重生成） | 首次必须 `adb uninstall`（签名指纹不同） |
| `all` | prepare → client → bundle | 上面三项 | 是 | 无 |

## 2. 链路步骤

两条互斥路线，共用 L0。

### L0 网络与服务端前置

| 步 | 做什么 | 命令 | 证据/说明 |
| --- | --- | --- | --- |
| L0.1 | 起服务端（存档副本 + 机位钉死 + hot 表 + GM） | `bash tools/deliver.sh serve` | `tools/realdevice/rd-serve.sh:1-25,112-123`；60s 就绪轮询，pidfile 在 `$RD_BASE/server.pid` |
| L0.2 | 宿主 9100 TCP 中继（容器在 bridge `172.27.0.2`，手机连不到） | 宿主上执行 `python3 tools/deliver/tcp-relay.py --listen 9100 --target 172.27.0.2:9100` | 脚本随仓库提供（第 258 轮入库，此前只有宿主 `/tmp/relay9100.py`） |
| L0.3 | 本地 CDN 9200（本地优先 + 回源 + 落盘） | `bash tools/deliver.sh serve`（内部起 `tools/deliver/cdn-proxy.mjs`），宿主侧 9200 同上用 tcp-relay | 日志行数被 `rd-cycle.sh:32` 用作「本轮新增请求」判据 |
| L0.4 | 官方基线备份（4 件：index.js、project.manifest、jsb.sqlite、device-state.txt） | 首次接设备时从手机 `adb pull /data/data/com.yxmxt.hardtime.tt/files/update_res/{assets/script/index.js,project.manifest}` + `jsb.sqlite`，并记录 `device-state.txt` 到 `$DELIVER_ROOT/hotpatch-m4/backup/` | `tools/deploy-m4-prepare.py:34-38,44-45` 断言 index.js md5=`6ade9a4b…`、size=9827756 |

### 路线 A：APK 重打包（独立端，免 root；签名不同必须卸载重装）

| 步 | 做什么 | 命令 | 前置 |
| --- | --- | --- | --- |
| A1 | 官方基线 APK 放回 `input/yxmxt-base.apk`（64527274 B） | 人工（`input/` 被 `.gitignore:2` 忽略，不入库） | `preflight` 会给 WARN |
| A2-A3 | 9 处 JS 补丁 + 调试证书签名 | `bash tools/deliver.sh apk` | `tools/bin/uber-apk-signer.jar`、`build/debug.keystore` 已入库 |
| A4 | 装机（首次必须先 `adb uninstall com.yxmxt.hardtime.tt`，会清数据） | `bash tools/deliver.sh apk install` | 设备在线 |
| A5 | 首启自动进游戏 | 脚本末 `am start SplashActivity` | 补丁自动填 test1 并 1200ms 进游戏 |

### 路线 B：热更补丁覆盖（保官方签名，需 root；真机验收走这条）

| 步 | 做什么 | 命令 | 说明 |
| --- | --- | --- | --- |
| B1 | 官方热更基线 `backups/cache-20261114-after/update_res` | 已入库 | index.js 9827756 B / md5 `6ade9a4b…` |
| B2 | 5 条补丁 + manifest 重算 | `bash tools/deliver.sh prepare` | 七步自检，第 6 步专测两次构建字节一致 |
| B3 | 平铺 + 派生 M4 verify | `bash tools/deliver.sh client` | 只替换 3 行；`assert len(diff)==3` |
| B4 | 推上机 + 冷启动 + MARK 轮询 + 回滚 | `bash tools/deploy-m4.sh --keep`（人工授权）/ `--check-only` 离线 | EXIT trap 回滚；设备必须停在官方基线 |
| B5 | 真机夹具 bundle | `bash tools/deliver.sh bundle` | 三处硬失败，防止上游改名后静默产出坏包 |
| B6-B7 | 一轮真机验收 + 判据 | `bash tools/deliver.sh cycle c1` | 退出码透传 `rd-enter-game.sh`(2..9) 与 `rd-check.mjs`(1) |

## 3. 常量不再手写

`bash tools/deliver.sh print-constants` 现场打印 `PATCH_MD5` / `PATCH_SIZE` / `RD_BUNDLE_MD5`。
文档里的 md5 一律以这条命令的输出为准（第 258 轮前有两套 md5 并存：旧夹具 `175dd1c4…` 与当前 `c9186d64…`，
另有「APK 5 处补丁」与「9 个补丁」两种口径 —— 现统一为 bundle 实测值 + `tools/repack.py` 的 9 处）。

## 4. 门禁：`node tools/check-delivery.mjs`

进全量验收（`tools/acceptance.sh` 的 `delivery` 项）。只读仓库内已入库的基线，1 秒内跑完，覆盖：

1. `src_expect`：基线 index.js / project.manifest 的 size + md5；
2. `patches[]`：replace 锚点在基线里命中、`absent` 列表确实不存在、append 未重复注入；
3. bundle 锚点：AIManager / MyLog / `p.player.node.on(` / `FORCE_SHOW=!1` / 出厂 CDN 域名 —— 既要在基线里存在，也要在 `rd-build-bundle.mjs` 源码里命中（防「改了脚本没改门禁」）；
4. 交付脚本齐备（含本文件）；
5. 参数化未回退（`DELIVER_*` / `ADB` / `APK` / `RD_BUNDLE_SRC` 必须仍在脚本里）。

基线升级或 spec 漂移时**先红在这里**，而不是等人手动跑到构建腿才发现。

## 5. 故障排查

| 症状 | 原因 | 处置 |
| --- | --- | --- |
| `DELIVER_FAIL preflight fails=N` | 基线 size/md5 变了或存档缺失 | 基线换了就更新 `tools/hotpatch-patches-m4.json` 的 `src_expect`；存档缺失按 L0.1 生成 |
| `ABORT_device_not_on_official_baseline` | 设备上还留着上一轮补丁 | 先回滚（`tools/hotpatch-verify.sh` 的 restore 分支）再部署 |
| `DELIVER_FAIL 缺补丁产物` | 跳过了 `prepare`/`client` | `bash tools/deliver.sh all` |
| `RD_BUNDLE_FAIL ...未命中` | 上游包改了（AIManager 段 / FORCE_SHOW / CDN 域名） | 先修 `tools/realdevice/rd-build-bundle.mjs` 的锚点，再看 `check-delivery` |
| 真机整轮全红、CDN 全 404 | 9200 侧车没起或宿主中继没起 | `bash tools/deliver.sh serve`；宿主执行 tcp-relay |
| `cycle` 报世界层空白（corr 低） | 机位漂移 | `RD_WORLD` 指服务端实际存档，`rd-pinpos.mjs` 先核对机位 |

## 6. 第 258 轮改动清单

- 新增：`tools/deliver.sh`（顶层编排）、`tools/deliver/cdn-proxy.mjs`（本地 CDN，原只在 `/workspace/.tmp/r230/`）、`tools/deliver/tcp-relay.py`（宿主中继，原只在宿主 `/tmp/`）、`tools/check-delivery.mjs`（门禁）、本文件。
- 参数化（缺省值等价旧硬编码，向后兼容）：`tools/deploy-m4-prepare.py`（`DELIVER_BASE/ROOT/BUILD/OFFICIAL/DEPLOY/TOOLS_M4/CONSTANTS`）、`tools/deploy-m4.sh`（`DELIVER_DEPLOY/TOOLS_M4`、`ADB`、`DEV`）、`tools/build.sh`（`JDK/ADB/APK/OUT_APK/SIGNED`）、`tools/realdevice/rd-build-bundle.mjs`（`RD_BUNDLE_SRC/RD_BUNDLE_OUT`）、`tools/realdevice/rd-cycle.sh`（CDN 日志默认跟 `DELIVER_ROOT`）。
- 诚实边界（未取证）：路线 A 装到 192.168.1.221 后能否连本地服（本轮未 install、未碰设备）；`server/data/world.json` 缺失时服务端是否自建空世界；`docs/hotpatch-deploy-m4.md` 那条不带 `PROTO_DIR=hot` 的命令对登录链路的影响。
