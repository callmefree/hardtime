# 第 3 项：热更补丁真机加载验证结论（PASS，2026-11-15）

> 对应 `docs/HANDOVER-next.md`「下一步」第 3 项；方案与静态证据见 `docs/hotpatch-verify-plan.md`。
> 本文是**真机加载结论**，取代此前所有「静态就绪 · 真机待审批」口径；各文档中的历次轮次快照为历史记录，保留原文不改，仅加导航注记。

## 1. 授权与执行

- 授权来源：两条 `answer_to_pending_question` 均明确选择「批准并恢复原状（推荐）」（`callId` 后缀 `a352f33680a997ca` / `a565b037f7fb8e8f`）。此前连续 7 轮自动 `goal_round` 未获人工许可、全程零设备写入。
- 执行时间：设备本地时间 2026-11-15 04:54:45 起（logcat 执行标记 04:54:55.040）。
- 命令：`cd /workspace/hardtime && bash tools/hotpatch-verify.sh`（默认模式，取证后自动回滚，不加 `--keep`）。
- 作业：`bash-1ef79d4b1227458b`（后台，`status=completed`）。
- 设备：真机 `192.168.1.221:5555`（model SDY_AN00），`adb root` uid=0(root) 生效；执行前 `js=6ade9a4b07f993932999ed00fe6f1d85` / `man=3c6fa5c0157ad8087b32d30f48538a6b` / app 未运行。

## 2. 判据与结果

| 判据 | 结果 | 含义 |
|---|---|---|
| `marker` | **HIT** | logcat 命中 `patched index.js loaded OK` |
| `md5_kept` | **YES** | 冷启动后 `index.js` 仍为补丁版 `8e287811c8d89310dcc81bd242fffa26`，未被 CDN 覆盖 |
| `verdict` | **PASS** | `marker=HIT` 且 `md5_kept=YES` |

脚本终局行：`RESULT marker=HIT md5_kept=YES verdict=PASS`。

诚实判据回顾：`md5_kept=YES` 单独出现**不**写加载成功（那是 `AMBIGUOUS`）；本次 `marker=HIT` 且**两条独立通道均命中**，故判 `PASS`，不是「文件只是被 push 进去」的歧义态。

## 3. 双通道执行标记（决定性证据）

`/workspace/.tmp/hotpatch-20261114/logcat-after.txt` 第 993–994 行，同一时刻 `04:54:55.040`、同一进程 `8976 / 9057`，命中总数 2：

- 原生通道（`jsb.reflection` → `android.util.Log.i`）：
  `11-15 04:54:55.040  8976  9057 I HOTPATCH-20261114: patched index.js loaded OK`
- JS 通道（`console.log` → Cocos JS 日志）：
  `11-15 04:54:55.040  8976  9057 D Cocos   : 04:54:55 [DEBUG]: JS: [HOTPATCH-20261114] patched index.js loaded OK`

两条独立通道同时命中，证明 `update_res/assets/script/index.js` **确实被游戏进程加载并执行到顶层尾部标记**，而不只是文件落在私有目录、也不只是 `project.manifest` 被读取。补丁主体（官方 1423 模块）字节完全未变，仅末尾追加 273 B 顶层立即执行尾部（`;try{...}catch(e){};console.log(...)`）。这也实证了此前「补丁尾部可达性」的静态论证。

## 4. 完整 STEP 日志要点

| STEP | 关键行 | 结果 |
|---|---|---|
| 0 preflight | `adb root OK`；`device baseline: js=6ade… man=3c6f…` | `preflight OK`（拒绝覆盖非基线设备） |
| 1 push patch | `device after push: js=8e2878… man=c1f62c…` | 补丁 md5 校验通过 |
| 2 cold start | `am force-stop` + `monkey` 拉起 | 冷启动 |
| 3 poll logcat | `PASS marker in logcat: … JS: [HOTPATCH-20261114] …` | 双通道命中（见第 3 节） |
| 4 integrity | `device index.js md5 after restart: 8e2878…`；`process: u0_a57 8976 … com.yxmxt.hardtime.tt` | 补丁未被覆盖、进程存活 |
| 5 verdict | `RESULT marker=HIT md5_kept=YES verdict=PASS` | PASS |
| restore | `RESTORE done: js=6ade… man=3c6f… app=stopped` | 已按批准选项回滚 |

## 5. 回滚确认（批准选项：恢复原状）

- `verify.sh` 内 `restore()`：`RESTORE done: js=6ade9a4b07f993932999ed00fe6f1d85 man=3c6fa5c0157ad8087b32d30f48538a6b app=stopped`。
- 独立 adb 只读复核（执行后）：`js=6ade9a4b07f993932999ed00fe6f1d85`、`man=3c6fa5c0157ad8087b32d30f48538a6b`、`pidof` 空、`update_res_temp ABSENT`。
- 补丁集 4 个文件 md5 仍完整：`patch/index.js=8e2878…`、`backup/index.js=6ade…`、`patch/project.manifest=c1f62c…`、`backup/project.manifest=3c6f…`。
- 全程**未改动**：APK 内 assets、`jsb.sqlite`、`version`、`lastupdatever`、`packageUrl`、其它 2048 个 assets 条目。

## 6. 产物与取证留存

- 运行日志：`/workspace/.tmp/hotpatch-20261114/verify-20261115-045445.log`
- 全量 logcat：`/workspace/.tmp/hotpatch-20261114/logcat-after.txt`（含第 993–994 行双通道标记）
- 补丁/备份：`/workspace/.tmp/hotpatch-20261114/{patch,backup}/`（暂存目录按全局约定不入库；可用 `python3 tools/rebuild-hotpatch.py` 从 `backup/` 幂等重建）

## 7. 对验收与 P2 的影响 · 诚实边界

- 第 3 项验收「真机加载结论」：**达成**（`PASS` + 双通道命中 + 已回滚基线）。连续 7 轮等待的人工授权门禁至此闭合。
- 结论：**「热更补丁路线」可行**——改 `update_res` 私有目录的 `index.js` + `project.manifest` md5/size 后，客户端冷启动会加载该脚本；据交接文档，这使后续热更开发循环从 ~2 分钟降到 ~10 秒。
- 不改变协议进度口径：`S2C 已下发 118/303`、`handler 145`、`38 探针` 均不受影响；本次只临时写设备文件且已回滚。
- **不等于**「热更官方内容已还原」：本次补丁仅追加执行标记，未改任何官方模块逻辑。热更包 727/1064 消息表、1423 模块 vs APK 591 模块的差异仍是静态取证（见 `docs/hot-module-diff.md`、`docs/hot-msgmap-diff.md`）；多人世界与业务 S2C 硬限制见 `docs/final-acceptance.md`。
- 本次**未**用 `--keep` 保留补丁（用户选择恢复原状）。若后续要继续热更开发循环，需重新授权后再跑 `bash tools/hotpatch-verify.sh --keep`。

## 8. 复现与审批纪律

- 只读预检（无需审批、零写入）：`bash tools/hotpatch-preflight.sh`
- 离线状态机自检（无需审批、不碰真机）：`bash tools/hotpatch-verify-dryrun.sh`（6/6 分支）
- 真机执行（**须人工审批**，`pending` 与自动 `goal_round` 均非授权）：`bash tools/hotpatch-verify.sh` / `--keep`
