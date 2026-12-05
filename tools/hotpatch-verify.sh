#!/usr/bin/env bash
# 第 3 项「热更补丁路线」真机验证 —— 审批通过后执行。
# 用法: bash verify.sh          # 取证后用 backup/ 恢复设备到官方 1.0.486 原状（推荐）
#       bash verify.sh --keep   # 取证后保留补丁版
# 全程不改 APK、不改 jsb.sqlite、不抬高 version / lastupdatever（不触发 fixGame）。
set -Eeuo pipefail

ADB=/home/dsh/.dsh/plugins/rea-bundle/vendor/platform-tools/adb
DEV=192.168.1.221:5555
PKG=com.yxmxt.hardtime.tt
D=/data/data/com.yxmxt.hardtime.tt/files/update_res
ROOT=/workspace/.tmp/hotpatch-20261114
PATCH=$ROOT/patch
BACKUP=$ROOT/backup
LOG=$ROOT/verify-$(date +%Y%m%d-%H%M%S).log
MARK='patched index.js loaded OK'

PATCH_MD5=8e287811c8d89310dcc81bd242fffa26
PATCH_SIZE=9828029
BASE_JS_MD5=6c83ee6121b435d7813dea5e5e08ed44
BASE_MAN_MD5=ff230bc4ad3c53614ebe6cf2a5f8eef0

KEEP_ARG=''
if [ $# -gt 0 ]; then KEEP_ARG=$1; fi
KEEP=0
if [ "$KEEP_ARG" = "--keep" ]; then KEEP=1; fi

log(){ printf '[verify] %s\n' "$*" | tee -a "$LOG"; }
dev_md5(){ $ADB shell "md5sum $1" 2>/dev/null | awk '{print $1}'; }

DIRTY=0   # 置 1 = 设备已 push 补丁，任何退出路径都必须兜底回滚
restore(){
  [ "$DIRTY" = 1 ] || { log 'RESTORE skipped: 设备仍在官方基线'; return 0; }
  log 'RESTORE: 用 backup/ 回滚 index.js 与 project.manifest'
  $ADB push "$BACKUP/index.js"         "$D/assets/script/index.js" >/dev/null
  $ADB push "$BACKUP/project.manifest" "$D/project.manifest"       >/dev/null
  $ADB shell "chown u0_a57:u0_a57 $D/assets/script/index.js $D/project.manifest; chmod 600 $D/assets/script/index.js $D/project.manifest"
  $ADB shell "am force-stop $PKG" >/dev/null 2>&1 || true
  DIRTY=0
  log "RESTORE done: js=$(dev_md5 $D/assets/script/index.js) man=$(dev_md5 $D/project.manifest) app=stopped"
}
# ERR trap 只覆盖命令失败；显式 exit 2、SIGINT、SIGTERM 都不触发它。
# 因此把回滚统一交给 EXIT trap，覆盖全部退出路径（含作业被 kill / 连接断开）。
on_exit(){
  local rc=$?
  trap - EXIT ERR INT TERM
  if [ "$DIRTY" = 1 ]; then
    if [ "$rc" = 0 ] && [ "$KEEP" = 1 ]; then
      :   # --keep 正常完成：按用户选择保留补丁态
    elif [ "$KEEP" = 1 ]; then
      log "ABNORMAL EXIT rc=$rc: KEEP mode，设备保留补丁态（请人工确认后续）"
    else
      log "ABNORMAL EXIT rc=$rc: 执行兜底回滚（中断/断言失败不影响设备原状）"
      restore || log 'WARN 兜底回滚失败，请人工用 backup/ 恢复设备'
    fi
  fi
  exit $rc
}
on_err(){ local rc=$?; log "FAILED rc=$rc (line $1)"; exit $rc; }
trap 'on_err $LINENO' ERR
trap on_exit EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

# 0. 前置断言（只读，绝不误覆盖非基线设备）
log 'STEP 0 preflight'
$ADB connect "$DEV" >/dev/null 2>&1 || true
IDOUT=$($ADB shell id 2>&1)
echo "$IDOUT" | grep -q 'uid=0(root)' || { log "ABORT: adb root 未生效: $IDOUT"; exit 2; }
log "adb root OK"
for f in "$PATCH/index.js" "$PATCH/project.manifest" "$BACKUP/index.js" "$BACKUP/project.manifest" "$BACKUP/jsb.sqlite"; do
  [ -f "$f" ] || { log "ABORT: 缺文件 $f"; exit 2; }
done
echo "$PATCH_MD5  $PATCH/index.js" | md5sum -c - >/dev/null || { log 'ABORT: 补丁 index.js md5 不符'; exit 2; }
[ "$(stat -c %s "$PATCH/index.js")" = "$PATCH_SIZE" ] || { log 'ABORT: 补丁 index.js size 不符'; exit 2; }
echo "$BASE_JS_MD5  $BACKUP/index.js" | md5sum -c - >/dev/null || { log 'ABORT: 备份 index.js md5 不符'; exit 2; }
echo "$BASE_MAN_MD5  $BACKUP/project.manifest" | md5sum -c - >/dev/null || { log 'ABORT: 备份 manifest md5 不符'; exit 2; }
J0=$(dev_md5 $D/assets/script/index.js); M0=$(dev_md5 $D/project.manifest)
log "device baseline: js=$J0 man=$M0"
[ "$J0" = "$BASE_JS_MD5" ] || { log 'ABORT: 设备当前不是官方基线，拒绝覆盖以免二次污染'; exit 2; }
log 'preflight OK'

# 1. push 补丁 + 复原属主/权限
log 'STEP 1 push patch'
DIRTY=1   # 保守置位：从第一条 push 起，任何退出都必须兜底回滚
$ADB push "$PATCH/index.js"         "$D/assets/script/index.js" >/dev/null
$ADB push "$PATCH/project.manifest" "$D/project.manifest"       >/dev/null
$ADB shell "chown u0_a57:u0_a57 $D/assets/script/index.js $D/project.manifest; chmod 600 $D/assets/script/index.js $D/project.manifest"
J1=$(dev_md5 $D/assets/script/index.js); M1=$(dev_md5 $D/project.manifest)
log "device after push: js=$J1 man=$M1"
[ "$J1" = "$PATCH_MD5" ] || { log 'ABORT: push 后 md5 不符'; exit 2; }

# 2. 清 logcat + 冷启动 app
log 'STEP 2 cold start'
$ADB logcat -c
$ADB shell "am force-stop $PKG"
$ADB shell "monkey -p $PKG -c android.intent.category.LAUNCHER 1" >/dev/null 2>&1 || \
  $ADB shell "am start -n $PKG/com.hd.gamesdk.common.utils_ui.activity.SplashActivity" >/dev/null 2>&1 || true

# 3. 轮询 logcat 取证（每次 2s，最多 40s；双标记 console.log / jsb.reflection→android.util.Log）
log 'STEP 3 poll logcat for marker (dual channel)'
HIT=''
for i in $(seq 1 20); do
  LINE=$($ADB logcat -d 2>/dev/null | grep -F -- "$MARK" | tail -1 || true)
  if [ -n "$LINE" ]; then HIT="$LINE"; break; fi
  sleep 2
done
if [ -n "$HIT" ]; then log "PASS marker in logcat: $HIT"; else log 'WARN marker NOT found in logcat'; fi
$ADB logcat -d > "$ROOT/logcat-after.txt" 2>&1 || true

# 4. 核对未被 CDN 覆盖 + 进程/崩溃
log 'STEP 4 integrity'
J2=$(dev_md5 $D/assets/script/index.js)
log "device index.js md5 after restart: $J2"
if [ "$J2" = "$PATCH_MD5" ]; then log 'PASS 补丁版未被 CDN 覆盖'; else log "WARN md5 changed: $J2"; fi
PS=$($ADB shell "ps -A | grep $PKG" 2>&1 || true)
if [ -n "$PS" ]; then log "process: $PS"; else log 'process: NONE'; fi
$ADB logcat -d 2>/dev/null | grep -iE 'FATAL EXCEPTION|ANR |Fatal signal' | tail -10 >> "$LOG" || true

# 5. 结论 + 按选项回滚
if [ -n "$HIT" ]; then MR=HIT; else MR=MISS; fi
if [ "$J2" = "$PATCH_MD5" ]; then KP=YES; else KP=NO; fi
if [ "$MR" = HIT ] && [ "$KP" = YES ]; then V=PASS; elif [ "$KP" = YES ]; then V=AMBIGUOUS; else V=FAIL; fi
log "RESULT marker=$MR md5_kept=$KP verdict=$V"
log "VERDICT PASS=脚本已执行且补丁未被覆盖 / AMBIGUOUS=文件存活但无执行标记 / FAIL=补丁被 CDN 覆盖"
if [ "$KEEP" = 1 ]; then
  log 'KEEP mode: 保留补丁版，不回滚'
else
  restore
fi
log "log file: $LOG"
