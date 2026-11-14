# 真机取证归档清单（hotpatch-20261114）

> 来源：/workspace/.tmp/hotpatch-20261114/（运行时暂存，不入库）；归档日期 2026-11-15。
> 结论摘要见 docs/hotpatch-verify-result.md；本清单由归档脚本自动生成，md5 逐文件与源比对。

| 相对路径 | 字节 | md5 |
|---|---|---|
| backup/device-state.txt | 643 | 93a2d8f49c6bd3938e1eee412c976815 |
| backup/index.js | 9827756 | 6ade9a4b07f993932999ed00fe6f1d85 |
| backup/jsb.sqlite | 20480 | 5c784df3164624a7591056c94c853e8a |
| backup/project.manifest | 409063 | 3c6fa5c0157ad8087b32d30f48538a6b |
| logcat-after.txt | 179802 | 6523cd793193e0238a90665e5aa992c3 |
| patch/index.js | 9828029 | 8e287811c8d89310dcc81bd242fffa26 |
| patch/project.manifest | 409063 | c1f62c72190353f255f1de54f58ea002 |
| verify-20261115-045445.log | 1210 | b27230f1ca3133731f7ba15df61e8f5d |

关键基线：backup/index.js = 官方 1.0.482 原版 6ade9a4b07f993932999ed00fe6f1d85 / 9827756 B；
patch/index.js = 官方主体 + 273B 双通道执行标记 8e287811c8d89310dcc81bd242fffa26 / 9828029 B；
patch/project.manifest = c1f62c72190353f255f1de54f58ea002（仅 index.js 条目 md5/size 变化）。
补丁可由 python3 tools/rebuild-hotpatch.py 从 backup/ 幂等重建（见 tools/rebuild-hotpatch.py）。
取证后设备已按授权回滚到官方基线，本目录仅为离线证据副本。
