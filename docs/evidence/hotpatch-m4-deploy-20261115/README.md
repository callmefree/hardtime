# M4 --keep 真机部署决定性取证清单（2026-11-15）

本目录归档第 64 轮 `bash tools/deploy-m4.sh --keep` 的可独立复核证据。
补丁字节本身不重复归档：由 `tools/build-hotpatch.py --patches tools/hotpatch-patches-m4.json` 完全复现
（产物 index.js md5 61630948858302b8041853cf08ac77dc / 9828049 B；project.manifest md5 ff4fe57925e5358fa8808732ffdccb36）。

| 文件 | 字节 | md5 |
| --- | --- | --- |
| verify-20261115-130758.log | 见 README | e34291415db3769dcd1623d782b2e4dc |
| login-screen.png | 38349 | 9d0134d13203eff81e28ea741b3aac63 |
| logcat-after.txt | 210 | ac58bd338732449e78ffb29df894e0a7 |
| device-state.txt | 见下 | 见 git |
| README.md | 本说明 | 见 git |

## 关键结论

- `verdict=PASS marker=HIT md5_kept=YES`（verify 日志 STEP 5）。
- 双通道标记同刻 13:08:04.503 命中 2 条：原生 `I HOTPATCH-20261114` + JS `D Cocos` → 顶层尾部真被执行，不只是文件落盘。
- 设备 `index.js=616309…` / `project.manifest=ff4fe…`，进程 15231 存活，update_res_temp ABSENT，--keep 未回滚。
- `login-screen.png`：游戏停在 loginTest 本地登录界面（tap 测试1/测试2、参数 IP&token&PID&ServerID、账号框、登录按钮），证明 P2 `isLocalTest()=!0` 绕开 SDK 生效、等待手输 test1/test2。
- 9100 traffic 18 帧（两批 Agent relay 链路探针 05:06:42–05:06:44Z 与 05:24:41–05:24:44Z 各 9 帧）全为设备冷启动前的 Agent 侧探针（原始帧见 `traffic-predeploy-relay.jsonl`）；设备 13:08:04 才冷启动、停在登录界面未自动 connect，符合设计。

## 回滚（如需恢复官方原版）

`adb shell` 把备份基线 6ade…/3c6f… 推回 `update_res/`，或重跑 `bash tools/hotpatch-verify.sh`
（默认模式自带 restore()）；M4 归档补丁不自动回滚，需显式操作。
