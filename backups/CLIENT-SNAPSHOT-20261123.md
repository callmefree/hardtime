# 客户端备份清单（MuMu 重置前核对）· 2026-11-23

物理位置：fn36（192.168.1.36）宿主 vol2 —— 容器内 `/workspace/hardtime` 就是宿主
`/vol2/1000/docker/dsh/workspace/hardtime`（docker inspect dsh 的 Mounts 实测）。
两者是同一份数据，容器重建不会丢，模拟器重置也不会丢。

## 一、成套备份（含脚本/资源，非仅 APK）

| 路径（相对 hardtime） | 体积 | 内容 | 用途 |
|---|---|---|---|
| `backups/cache-20261114/` | 50M | 设备私有目录快照（2026-11-14 18:47 官更前）：gamecaches 47.0M（jpg191/png144/ver143/json61/atlas59/mp3 10/bin4）、shared_prefs 2.1M、ext-files 0.5M、temp 0.1M，附 MANIFEST.md + index.tsv + 关键文件 sha256 | 复位后还原"账号/本地配置/资源缓存"参考；已确认缓存里没有热更脚本（JS 全在 APK 内） |
| `backups/cache-20261114-after/` | 266M | 官更后的 gamecaches + `update_res/`（HOT 基线，含 `assets/script/index.js` 9,827,756 B / md5 6ade9a4b07f993932999ed00fe6f1d85） | 热更代码（HOT 表）基线；做客户端补丁/对比必须用它 |
| `backups/private-playable-20261123/` | 63M | `yxmxt-clean-aligned-signed.apk`（可玩私服包）+ `world-rdserve.json`（试玩存档，角色 定心丸千雁 lv110） | 重置后一键恢复"能进游戏打怪"的现场 |

## 二、安装包（APK）

| 路径 | 体积 | md5 | 说明 |
|---|---|---|---|
| `input/yxmxt-base.apk` | 62M | c5f7e7d8f97cd21287634149007aa3bf | **官方原包**（未改，官方签名），登录受 OAID 阻断 |
| `build/signed/yxmxt-clean-aligned-signed.apk` | 62M | c6486fd68928d755ffea1a8313933ced | **可用私服包**（CDN/服务器指向 192.168.1.36:9100），可玩闭环已验证 |
| `build/signed/yxmxt-proxy-aligned-signed.apk` | 62M | c6486fd68928d755ffea1a8313933ced | 与 clean 同包（资源代理版） |
| `build/signed/yxmxt-hot-aligned-signed.apk` | 63M | cb1940406b68cb5bc780e624be93d902 | HOT 表客户端（热更脚本内置） |
| `build/signed/yxmxt-local-aligned-signed.apk` | 62M | e2bccb13709b4cabf51af0b967dd621c | 本地化首版 |
| `build/signed/yxmxt-dbgact-aligned-signed.apk` | 62M | 1598174b1c5f1fee19efbf72e982c675 | 探针包（DBG_ACT 战斗动画日志），**只用于排障** |
| `build/signed/yxmxt-dbgatk-aligned-signed.apk` | 62M | c418dee1e84514ef63d5126e4424c60a | 探针包（DBG_ATK 普攻门禁日志），**只用于排障** |
| `input/script-index.js` | 3.3M | 见 .md5 | 官方包内置 OLD 表脚本（3,346,915 B） |
| `backups/private-playable-20261123/yxmxt-clean-aligned-signed.apk` | 62M | c6486fd68928d755ffea1a8313933ced | 同上 clean 包副本 |

校验文件：`backups/CLIENT-SNAPSHOT-20261123.md5`（`cd /workspace/hardtime && md5sum -c backups/CLIENT-SNAPSHOT-20261123.md5`）。

## 三、还有哪些"客户端的料"在 fn36（但不是备份目录）

- `captures/` 4.8G：历史流量 jsonl（含官服录制样例 traffic-*.jsonl）。
- `client-js/`（591 模块，OLD 表逆出的 SystemJS 明文）、`client-hot/`（1423 模块，HOT 表）。
- `docs/refs/` 7 篇逆向/交付文档（README、re-baseline、verify-scripts、verify-proto、official-replay 等）。
- `/workspace/.tmp/cdnroot/` 36M：客户端 remote_res 本地缓存（资源代理回源落盘，可重新拉）。
- `/workspace/.tmp/r273/` 868M：官方包 apktool 反编译产物 + smali 补丁工作区（可重建）。

## 四、**没有**备份、重置即丢的东西

- 设备当前状态：2026-11-23 18:36 实测 `adb connect 192.168.1.221:5555` → `No route to host`，模拟器已不可达，
  `/data/data/com.yxmxt.hardtime.tt/files/`（含已装的 `update_res` 补丁 bundle、gamecaches 571 文件）、
  shared_prefs 里的登录账号（test1 等）、`/sdcard/Android/data/.../DB`（SQLite）**都没有现在这一版快照**；
  能还原到的最近状态是 11-14 的 `cache-20261114`。
- 如需保留当前这版，请在重置前把 MuMu 开机并告知，我 5 分钟内 pull 一份到 `backups/device-20261123/`。

## 五、重置后恢复步骤（30 分钟）

1. MuMu 设置里打开 ADB 调试（默认 127.0.0.1:7555 或 192.168.1.221:5555），`adb connect` 通；
2. `adb root`（该模拟器 adbd 可提权，无 su 也能 uid=0）；
3. 装包：`adb install -r /workspace/hardtime/build/signed/yxmxt-clean-aligned-signed.apk`；
4. 起服：`cd /workspace/hardtime && bash tools/deliver.sh serve start`（9100 世界服 + 9200 CDN 代理）；
5. 宿主中继确认：9100/9200 → 172.27.0.2（`tools/deliver/tcp-relay.py`，宿主 pid 归属见 tools/deliver.md）；
6. 客户端启动 → 隐私弹窗点 (640,1150) → 自动登录 → 角色选择点 (450,1438) 进游戏；
7. 提权自检：`bash tools/deliver.sh root-check` → 期望 `DR_MODE=adbd-root` / `ROOT_CHECK_OK`。
