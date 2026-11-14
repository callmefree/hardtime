# 第 3 项真机取证归档（hotpatch-20261114，2026-11-15）

> 权威性说明：本目录是 /workspace/.tmp/hotpatch-20261114/ 的离线只读副本。docs/hotpatch-verify-result.md 是结论文档，本目录是支撑它的原始字节证据。

## 来源与结论

- 三条人工授权（均选「批准并恢复原状」）后执行 bash tools/hotpatch-verify.sh（默认模式，不加 --keep）。
- RESULT marker=HIT md5_kept=YES verdict=PASS：console.log(Cocos JS) 与 jsb.reflection(android.util.Log) 双通道执行标记在 logcat-after.txt:993-994 同刻命中；补丁冷启动后未被 CDN 覆盖。
- 取证后自动 RESTORE done: js=6ade9a4b07f993932999ed00fe6f1d85 man=3c6fa5c0157ad8087b32d30f48538a6b app=stopped；独立 adb 复核 pid 空、update_res_temp ABSENT。
- 结论只证明「热更补丁路线可行」，不等于热更官方内容已还原；不改变 118/303 协议进度口径。

## 目录内容

| 路径 | 说明 |
|---|---|
| logcat-after.txt | 冷启动后全量 logcat；第 993–994 行为双通道执行标记（决定性证据） |
| verify-20261115-045445.log | 一键脚本 STEP0–5 + 回滚的完整运行日志 |
| patch/index.js | 验证时推送的补丁版脚本（官方主体 + 273B 双通道尾部） |
| patch/project.manifest | 与补丁配套的 manifest（仅 index.js 条目 md5/size 变化） |
| backup/index.js | 官方 1.0.482 原版脚本（回滚基线） |
| backup/project.manifest | 官方原版 manifest（回滚基线） |
| backup/jsb.sqlite | 设备侧热更搜索路径/版本记录的只读快照 |
| backup/device-state.txt | 执行前设备状态快照 |
| MANIFEST.md | 逐文件字节数 + md5（归档脚本自动生成，与源逐文件比对） |

未归档的暂存文件：verify.sh、rebuild_patch.py 是仓库内 tools/hotpatch-verify.sh、tools/rebuild-hotpatch.py 的等价副本，已在版本库中，无需重复入库。

## 复现

```bash
cd /workspace/hardtime
bash tools/hotpatch-preflight.sh          # 只读预检，零写入
bash tools/hotpatch-verify-dryrun.sh      # 离线状态机自检 6/6，不碰真机
python3 tools/rebuild-hotpatch.py         # 从本目录 backup/ 幂等重建 patch/
# 真机执行须人工授权：bash tools/hotpatch-verify.sh [--keep]
```

## 审批纪律

写设备私有目录 + 冷启动 app 属中断/破坏性操作，按偏好须先备份 + 人工授权；自动 goal_round 与 ask_user_question 的 pending 均非授权。设备当前已恢复官方原状。
