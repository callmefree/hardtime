# 第 3 项：热更补丁路线验证方案（执行前静态方案 · 真机结论见 `docs/hotpatch-verify-result.md`）

> 对应 `docs/HANDOVER-next.md`「下一步」第 3 项；顶层目标见 `docs/00-overview.md:3`。
> 2026-11-15 整理（**执行前静态方案，历史**）。**✅ 2026-11-15 已获人工授权并真机执行：`verdict=PASS`（双通道标记命中 + 补丁未被 CDN 覆盖），取证后自动回滚到官方基线**。真机加载结论见 `docs/hotpatch-verify-result.md`；本文以下「待审批 / 未执行 / 缺口未补」表述均为执行前快照，已被结果文档取代。

## 状态（先说结论）

- 第 1/2/4 项已交付；第 3 项的补丁、`project.manifest`、一键验证脚本、回滚预案均已就绪并通过独立复核。
- ~~**真机执行尚未发生**~~（执行前快照，已作废）：按 `viking://user/dsh-local/memories/preferences/dsh-local/破坏性操作与重启控制偏好.md`，写设备私有目录 + 冷启动 app 属中断/破坏性操作，须先备份、先向用户汇报审批；自动 `goal_round` 不构成授权、`pending` 不是许可。**实际：2026-11-15 收到三条 `answer_to_pending_question` 授权（均选「批准并恢复原状」）后已真机 PASS 并回滚，见 `docs/hotpatch-verify-result.md`。**
- 因此本项验收要求的「真机加载结论」当时（执行前）缺口未补、本文结论均为静态检查或干跑；**该缺口已于 2026-11-15 补上**：真机 `PASS`、双通道 logcat 标记命中，结论见 `docs/hotpatch-verify-result.md`。

## 为什么要双通道执行标记

- 初版补丁只在 `index.js` 尾部追加 `console.log`。但 `console.log` 是否进 logcat **未定论**：当前 logcat 19523 行无 `jswrapper` / `Cocos` / `[JS]` 类 tag，可当时 app 未运行，证据不充分，不能反推「console 不进 logcat」。
- 更关键：`md5` 未被 CDN 覆盖只证明**文件存活**，不证明**脚本被执行**（客户端可能仍走 APK 内 assets）。若只凭 md5 判通过，会是假阳性。
- 故尾部改为双通道、共用子串 `patched index.js loaded OK`，供 `grep -F` 同时命中：
  1. **console 通道**：`console.log("[HOTPATCH-20261114] patched index.js loaded OK");`（Cocos jswrapper 可能路由 logcat）。
  2. **反射通道**：`jsb.reflection.callStaticMethod("android/util/Log","i","(Ljava/lang/String;Ljava/lang/String;)I","HOTPATCH-20261114","patched index.js loaded OK")` → 必进 logcat。
- 反射可行性有静态佐证：热更 bundle 内 `jsb.reflection.callStaticMethod` 共 56 处真实调用（如 `cn/gravity/engine/GravityEngineCocosCreatorAPI`），Android 分支签名风格为 `("类","方法","(参数)返回",args)`。仍用 `try{if(typeof jsb!=="undefined"&&jsb.reflection){...}}catch(e){}` 包裹：签名不匹配 / 类未加载 / 平台差异一律静默吞掉，不中断后续 `console.log`，也不影响官方主体。

## 补丁构造（字节级可复核）

官方基线 `backup/index.js` = 9827756 B，md5 `6ade9a4b07f993932999ed00fe6f1d85`。补丁只在**文件最末尾追加 273 B 顶层立即执行语句**，官方主体字节完全不变（`BODY_EQUALS_OFFICIAL=True`）：

| 项 | 基线 | 补丁 |
|---|---|---|
| `index.js` size | 9827756 | **9828029** |
| `index.js` md5 | `6ade9a4b07f993932999ed00fe6f1d85` | **`8e287811c8d89310dcc81bd242fffa26`** |
| `project.manifest` md5 | `3c6fa5c0157ad8087b32d30f48538a6b` | **`c1f62c72190353f255f1de54f58ea002`** |

- `node --check patch/index.js` OK；尾部 `console_channel`/`jsb_channel`/`try_catch_guard`/`common_substr_in_tail` 四项独立复核均 True。
- `project.manifest` **仅** `assets/script/index.js` 条目窗口内 2 处字面量替换：`md5` `6ade…` → `8e28…`、`size` `9827756` → `9828029`；`MANIFEST_ONLY_ONE_SEG_CHANGED=True`（逐 assets 比对仅 1 项变化）。
- `version=1.0.482`、`packageUrl=https://bsy2.highgame.com.cn/azeroth/11091058/`、`assets=2049` 条、该条目 `downloadState=2` 全部不变。

## 不触发 CDN 重下载的论证

- 远端 `https://open-bzdl.hardtime.cn:9012/sc-api/gameclient/getGameverisonBypid?pid=bzdlms` → `version=1.0.482`、`filename=11091058`、`libversion=1`、`minVersion=1.0.0`。
- 设备 `jsb.sqlite`（只读）：`lastupdatever=1.0.482`，`HotUpdateSearchPaths[0]="/data/user/0/com.yxmxt.hardtime.tt/files/update_res/"`，后续才是 `@assets/...`。
- 补丁不抬高 `version`、不动 `lastupdatever`、不改 `packageUrl`、保持 `downloadState=2`；服务端版本与本地版本一致，不触发 `fixGame` 重下载。热更目录优先于 APK assets，故被加载的应是 `update_res/assets/script/index.js`。
- 这条论证是**推理**，仍需真机 marker 实证；`AMBIGUOUS` 判据就是为「推理未被证实」保留的诚实出口。

## 设备静态证据链（只读复核，未写设备）

| 检查 | 结果 |
|---|---|
| `adb shell id` | `uid=0(root)` `u:r:su:s0` |
| 设备 `update_res/assets/script/index.js` md5 | `6ade9a4b07f993932999ed00fe6f1d85`（=官方基线） |
| 设备 `update_res/project.manifest` md5 | `3c6fa5c0157ad8087b32d30f48538a6b`（=官方基线） |
| `files/update_res_temp` | ABSENT |
| app 进程 | APP_NOT_RUNNING |
| launcher | `com.yxmxt.hardtime.tt/com.hd.gamesdk.common.utils_ui.activity.SplashActivity` |

## 一键验证脚本（`tools/hotpatch-verify.sh`）

常量：`ADB=/home/dsh/.dsh/plugins/rea-bundle/vendor/platform-tools/adb`、`DEV=192.168.1.221:5555`、`PKG=com.yxmxt.hardtime.tt`、`D=/data/data/com.yxmxt.hardtime.tt/files/update_res`；`PATCH_MD5/PATCH_SIZE/BASE_JS_MD5/BASE_MAN_MD5` 与上表一致。

- **STEP0 前置断言**（只读）：`adb root`、5 个必需文件、`patch/index.js` md5 + size、备份 2 份 md5、设备当前 js md5 必须等于基线，否则 `ABORT` 拒绝覆盖以防二次污染。
- **STEP1**：`adb push` 补丁版 `index.js` + `project.manifest`，`chown u0_a57:u0_a57` + `chmod 600` 复原属主权限，push 后复核 md5。
- **STEP2**：`logcat -c` + `am force-stop` + `monkey` 冷启动（失败回退 `am start -n .../SplashActivity`）。
- **STEP3**：`seq 1 20` 每次 `sleep 2`（共 40s）轮询 `logcat -d | grep -F` 找双通道共有标记；落地 `logcat-after.txt`。
- **STEP4**：复核设备 `index.js` md5 是否仍为补丁值、`ps -A` 进程、抓 `FATAL EXCEPTION` / `ANR` / `Fatal signal`。
- **STEP5**：输出 `RESULT marker=… md5_kept=… verdict=…`；默认 `restore()`，`--keep` 保留补丁版。
- 加固项：`bash -n` OK；STEP0 干跑（3 份 md5 -c + size + 只读 adb 基线）全 OK；`restore()` 末尾追加 `am force-stop $PKG`，回滚后回到 APP_NOT_RUNNING。
- 加固项（2026-11-15 第 59 轮）：① **补丁尾部可执行性**——官方 bundle 末行是闭合的 `});`（非无换行终止的 `//` 行注释），追加的 273B 顶层 `;try{...}` 经 `node` eval 尾段 + 「注释吞掉」对照验证 `TAIL_EVAL_FIRED=true` / `SWALLOW_CONTROL_FIRED=false` / `VERDICT=TAIL_EXECUTABLE`，整份 patch `node --check` OK → 双通道 marker 确会触发，排除「末尾注释吞掉」假阴性；② **中断兜底**——`verify.sh` 原仅 ERR trap，不覆盖显式 `exit 2` / SIGINT / SIGTERM；新增 `DIRTY` 标志 + `on_exit` EXIT trap + INT/TERM trap，`restore()` 受 DIRTY 守卫，任何退出路径（含作业被 kill）都兜底回滚或按 `--keep` 保留；③ 幂等 `rebuild-hotpatch.py` 连跑两次 `IDEMPOTENT_REBUILD_OK=True`，仓库 `tools/hotpatch-verify.sh` 与暂存 `verify.sh`、`tools/rebuild-hotpatch.py` 与暂存 `rebuild_patch.py` 经 md5 比对一致（旧临时副本已同步为带兜底新版）。
- **`tools/hotpatch-preflight.sh`（真实 adb 只读预检，2026-11-15 第 58 轮新增）**：把 STEP0 断言抽成独立脚本，连真实设备只读执行（无 push/chown/chmod/am/logcat -c/冷启动），逐条校验 `uid=0(root)`、5 必需文件、patch md5+size+manifest md5、backup js+man md5、设备 js/man 必须等于官方基线（否则 ABORT 拒绝覆盖防二次污染），另加 3 项就绪检查（补丁含双通道标记 `grep -qF`、`pidof $PKG`、`update_res_temp` 残留仅报告不强拦）。实测 `bash -n` OK、`PREFLIGHT_EXIT=0`、8 行 `[preflight] …` 全绿：设备 `js=6ade…` / `man=3c6f…`、`app APP_NOT_RUNNING`、`update_res_temp ABSENT`。这是审批前的零写入证据，仍**不构成真机加载结论**。
- **`tools/hotpatch-verify-dryrun.sh`（离线状态机自检，2026-11-15 新增）**：用 mock adb 在 `/workspace/.tmp/hotpatch-dryrun/run-XXXXXXXX`（`mktemp -d` 独立根）里跑 STEP0–5 全流程，只把 `ADB`/`ROOT` 指向 mock、`sleep 2`→`sleep 0`，判定逻辑一字不改；覆盖 `PASS`（marker HIT + md5 存活）/ `AMBIGUOUS`（marker MISS + md5 存活）/ `FAIL`（marker HIT + md5 被覆盖）三条正常判据 + `abort_after_push`/`sigterm_mid_poll`/`keep_normal` 三条中断/保留路径共 6 分支，且每例断言默认 `restore()` 后设备 js/man 均回到 `6ade…` / `3c6f…` 基线。单次 6/6 通过（含两条中断路径均兜底回滚到基线、`--keep` 零回滚），并发两次均 6/6 且互不影响。**不接触真机、不写设备私有目录、不冷启动**，属无风险自检；仍不能替代真机加载结论。

### 第 59 轮加固：尾部可达性与中断兜底（静态，零设备写入）

- **尾部可达性**：补丁只在官方 `index.js` 末尾追加 273B 顶层立即执行语句（首字节 `;`，官方末尾无换行、末行是闭合的 `});` 而非 `//` 行注释）。字节检查（`BACKUP_ENDS_WITH_NEWLINE=False` / `LASTLINE_HAS_LINE_COMMENT=False`）+ `node` eval 尾段与「`void 0; //comment` + 尾段」吞掉对照：`TAIL_EVAL_FIRED=true`、`SWALLOW_CONTROL_FIRED=false`、`VERDICT=TAIL_EXECUTABLE` → 追加语句确会执行，双通道 marker 可被触发。整份 patch `node --check` OK。
- **中断兜底**：`verify.sh` 现以 `DIRTY=1`（第一条 push 前置位）+ `trap on_exit EXIT` + `trap 'exit 130' INT` + `trap 'exit 143' TERM` 统一收口：正常结束按默认 `restore()` / `--keep` 处理，异常退出（断言失败 `exit 2`、作业被 kill、连接断开）一律兜底回滚到官方基线，`restore()` 成功再清 `DIRTY`。
- **离线自检 6/6**：`tools/hotpatch-verify-dryrun.sh` 在原 `PASS`/`AMBIGUOUS`/`FAIL` 之外新增 `abort_after_push`（push 后 md5 校验失败 `exit 2` → rc=2 回滚）、`sigterm_mid_poll`（轮询中 `kill -TERM` → rc=143 回滚）、`keep_normal`（`--keep` 正常完成 → 保留补丁态、零回滚）三例，终局 `DRYRUN_SELFTEST_OK (6/6 branches + rollback)`，回滚后设备 js/man 回到 `6ade…`/`3c6f…`。
- 验证脚本为临时产物（`/workspace/.tmp/hotpatch-tailcheck/`），结论与数值已固化于本节；脚本本身不入库，可据此节复现。

## 诚实判据（不冒称通过）

| verdict | 条件 | 含义 |
|---|---|---|
| `PASS` | `marker=HIT` 且 `md5_kept=YES` | 脚本已执行且补丁未被覆盖 → 可写「真机加载结论」 |
| `AMBIGUOUS` | `marker=MISS` 但 `md5_kept=YES` | 文件存活但无执行标记：可能是 console/反射未路由，也可能是客户端根本没加载 `update_res`。**不算通过**，需人工查 `logcat-after.txt` 或换标记重试 |
| `FAIL` | `md5_kept=NO` | 补丁被 CDN 覆盖 / 被还原，路线不成立 |

`md5_kept=YES` 单独出现绝不写成「加载成功」。

## 回滚预案与不改动面

- 默认 `restore()`：`adb push` 回 `backup/index.js` + `backup/project.manifest`，`chown/chmod` 复原，`am force-stop` 停 app；日志记 `RESTORE done: js=… man=… app=stopped`。
- `--keep`：保留补丁版不回滚，便于后续开发循环（成功后调试循环可从 ~2 分钟降到 ~10 秒）。
- **全程不改**：APK 内 assets、`jsb.sqlite`、`version`、`lastupdatever`、`packageUrl`、其它 2048 个 assets 条目。
- 备份齐全：`backup/{index.js,project.manifest,jsb.sqlite,device-state.txt}`。

## 复现方式

- `python3 tools/rebuild-hotpatch.py`（**幂等**，连跑两次结果一致）：从 `/workspace/.tmp/hotpatch-20261114/backup/` 重建双标记补丁与 manifest（依赖该暂存目录），并**校验** `tools/hotpatch-verify.sh` 与暂存 `verify.sh` 的 `PATCH_MD5` / `PATCH_SIZE` / `MARK` / `verdict` / `seq 1 20` 常量与本补丁一致；不改写已定稿的验证脚本。产物自校验含 `BODY_EQUALS_OFFICIAL`、`MANIFEST_ONLY_ONE_SEG_CHANGED`、`version/packageUrl` 不变。
- `bash tools/hotpatch-preflight.sh`：真实 adb **只读**预检（零写入、无需审批；审批前随时可跑，确认补丁集未漂移/设备基线干净/root 可用）。
- `bash tools/hotpatch-verify-dryrun.sh`：离线状态机自检 6/6 分支（含尾部可达性与中断兜底，无需审批、不碰真机，随时可跑）。
- `bash tools/hotpatch-verify.sh`（或 `--keep`）：**须在人工审批通过后**执行。
- 两份脚本与 `/workspace/.tmp/hotpatch-20261114/verify.sh`、`rebuild_patch.py` 经 md5 比对一致（暂存目录为运行时工作区，按全局约定不入库）。

## 执行结论（2026-11-15 已完成，取代原「待办与验收缺口」）

1. 审批：已通过三条 `answer_to_pending_question`（均选「批准并恢复原状（推荐）」）取得人工授权；自动 `goal_round` / `pending` 均非授权。
2. 真机执行：`bash tools/hotpatch-verify.sh`（默认模式）→ `RESULT marker=HIT md5_kept=YES verdict=PASS`；`console.log`(Cocos JS) 与 `jsb.reflection`(`android.util.Log`) 双通道标记在 `logcat-after.txt:993-994` 同刻命中，补丁冷启动后未被 CDN 覆盖。
3. 回滚：按批准选项自动 `RESTORE done: js=6ade… man=3c6f… app=stopped`；独立 adb 复核基线干净、app 已停、`update_res_temp ABSENT`。
4. 结论回填：`docs/hotpatch-verify-result.md`（主结论），并同步 `docs/HANDOVER-next.md` 第 3 项、`docs/status.md`、`docs/p2-progress.md`、`docs/final-acceptance.md`。