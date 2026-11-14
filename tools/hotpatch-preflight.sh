#!/usr/bin/env bash
# 第 3 项「热更补丁」真机验证 —— 只读预检（ZERO WRITE）。
# 与 tools/hotpatch-verify.sh 的 STEP 0 断言逐条一致，另加 3 项就绪检查：
#   patch/manifest md5、补丁执行标记存在、app/update_res_temp 状态（仅报告不强拦）。
# 绝不 push / chown / chmod / am / logcat -c / 冷启动；只连真实 adb 读状态。
# 用途：审批前确认补丁集未漂移、设备仍停在官方基线、root 可用。
# 用法: bash tools/hotpatch-preflight.sh   （exit 0=PASS / 2=ABORT）
set -Eeuo pipefail

ADB=/home/dsh/.dsh/plugins/rea-bundle/vendor/platform-tools/adb
DEV=192.168.1.221:5555
PKG=com.yxmxt.hardtime.tt
D=/data/data/com.yxmxt.hardtime.tt/files/update_res
ROOT=/workspace/.tmp/hotpatch-20261114
PATCH=$ROOT/patch
BACKUP=$ROOT/backup
MARK='patched index.js loaded OK'

PATCH_MD5=8e287811c8d89310dcc81bd242fffa26
PATCH_SIZE=9828029
BASE_JS_MD5=6ade9a4b07f993932999ed00fe6f1d85
BASE_MAN_MD5=3c6fa5c0157ad8087b32d30f48538a6b
PATCH_MAN_MD5=c1f62c72190353f255f1de54f58ea002

say(){ printf '[preflight] %s\n' "$*"; }
fail(){ printf '[preflight] ABORT: %s\n' "$*" >&2; exit 2; }
dev_md5(){ $ADB shell "md5sum $1" 2>/dev/null | awk '{print $1}'; }

$ADB connect "$DEV" >/dev/null 2>&1 || true
IDOUT=$($ADB shell id 2>&1)
echo "$IDOUT" | grep -q 'uid=0(root)' || fail "adb root 未生效: $IDOUT"
say "adb root OK"

for f in "$PATCH/index.js" "$PATCH/project.manifest" "$BACKUP/index.js" "$BACKUP/project.manifest" "$BACKUP/jsb.sqlite"; do
  [ -f "$f" ] || fail "缺文件 $f"
done
say "5 个必需文件齐全"

echo "$PATCH_MD5  $PATCH/index.js" | md5sum -c - >/dev/null || fail '补丁 index.js md5 不符'
[ "$(stat -c %s "$PATCH/index.js")" = "$PATCH_SIZE" ] || fail '补丁 index.js size 不符'
echo "$PATCH_MAN_MD5  $PATCH/project.manifest" | md5sum -c - >/dev/null || fail '补丁 manifest md5 不符'
echo "$BASE_JS_MD5  $BACKUP/index.js" | md5sum -c - >/dev/null || fail '备份 index.js md5 不符'
echo "$BASE_MAN_MD5  $BACKUP/project.manifest" | md5sum -c - >/dev/null || fail '备份 manifest md5 不符'
say "本地 md5/size 全匹配（patch 8e287811… / 9828029 B；backup 6ade… / 3c6f…）"

J0=$(dev_md5 "$D/assets/script/index.js"); M0=$(dev_md5 "$D/project.manifest")
say "device baseline: js=$J0 man=$M0"
[ "$J0" = "$BASE_JS_MD5" ] || fail '设备 js 不是官方基线，拒绝覆盖以免二次污染'
[ "$M0" = "$BASE_MAN_MD5" ] || fail '设备 manifest 不是官方基线'
say '设备停在官方基线（未被任何补丁/回滚污染）'

grep -qF -- "$MARK" "$PATCH/index.js" || fail "补丁缺少执行标记 $MARK"
say '补丁含双通道执行标记'

PID=$($ADB shell "pidof $PKG" 2>/dev/null || true)
if [ -z "$PID" ]; then say 'app = APP_NOT_RUNNING'; else say "app 运行中 pid=$PID（verify.sh STEP2 会先 force-stop，不影响）"; fi
TMP=$($ADB shell "ls -d /data/data/$PKG/files/update_res_temp 2>/dev/null" 2>/dev/null || true)
if [ -z "$TMP" ]; then say 'update_res_temp ABSENT'; else say "WARN 检测到 update_res_temp 残留: $TMP"; fi

say 'PASS 真机只读预检通过：补丁集完整未漂移 / 设备基线干净 / root 可用 / 标记存在'
say '下一步（需人工审批）：bash tools/hotpatch-verify.sh  [或 --keep]'
exit 0
