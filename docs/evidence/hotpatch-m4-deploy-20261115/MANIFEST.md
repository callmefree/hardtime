# M4 --keep 真机部署取证 · 文件清单（2026-11-15）

| 文件 | 字节 | md5 |
| --- | --- | --- |
| README.md | 1859 | 6bc901f961fff6e41fd79aa5b40d59ae |
| device-state.txt | 638 | c2029a922cde8c14f66ce294154a781a |
| logcat-after.txt | 191 | ac58bd338732449e78ffb29df894e0a7 |
| login-screen.png | 38349 | 9d0134d13203eff81e28ea741b3aac63 |
| traffic-predeploy-relay.jsonl | 267624 | efe98f4be1d645b14a91e1324dd024bb |
| verify-20261115-130758.log | 1084 | e34291415db3769dcd1623d782b2e4dc |

生成方式：逐文件读取字节后 md5；`MANIFEST.md` 自身不计入。
补丁主体字节不重复归档：由 `tools/build-hotpatch.py --patches tools/hotpatch-patches-m4.json` 复现
（index.js md5 61630948858302b8041853cf08ac77dc / 9828049 B；project.manifest md5 ff4fe57925e5358fa8808732ffdccb36 / 409063 B）。

## 结论索引

- 验证结论与回滚说明见 `README.md`。
- 设备现场快照见 `device-state.txt`。
- 冷启动双通道标记见 `logcat-after.txt`（2 行，同刻 13:08:04.503）。
- 完整部署流水见 `verify-20261115-130758.log`。
- 本地登录界面截屏见 `login-screen.png`。
- 部署前 relay 探针流量见 `traffic-predeploy-relay.jsonl`（18 帧 = 两批各 9 帧，05:06:42–05:06:44Z + 05:24:41–05:24:44Z，均为设备冷启动前 Agent 侧探针，非设备业务流量）。
