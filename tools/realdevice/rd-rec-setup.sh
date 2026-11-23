#!/bin/bash
# rd-rec-setup.sh — 把「官服只读录制」补丁装进真机客户端的已热更脚本（第 272 轮入库）
#
# 为什么要走这条路：重打包会换签名，官服 SDK 可能直接拒绝登录；改用「原始官方包 +
# 官方热更 + root 推送已热更脚本的补丁版」可以保留原签名，登录行为完全不变。
#
# 做的事：
#   1) adb root（复用 device-rw.sh 的 dr_detect：adbd-root -> su -> run-as）
#   2) 等 /data/data/<pkg>/files/update_res/assets/script/index.js 出现（官方热更完成）
#   3) 拉回 index.js + project.manifest，打 REC 补丁（只加日志，不改逻辑）
#   4) 推回、修属主，并把 project.manifest 里该文件的 md5 改成补丁后的值（避免热更校验回滚）
#   5) 校验设备侧 md5 一致，停服
#
# 用法：
#   ADB=/workspace/.tmp-adb/platform-tools/adb RD_DEV=192.168.1.221:5555 bash tools/realdevice/rd-rec-setup.sh
#   ... --verify-only     只校验设备现状
set -uo pipefail
cd "$(dirname "$0")/../.."
ADB=${ADB:-/workspace/.tmp-adb/platform-tools/adb}
DR_DEV=${DR_DEV:-192.168.1.221:5555}
DR_PKG=${DR_PKG:-com.yxmxt.hardtime.tt}
export ADB DR_DEV DR_PKG
. tools/deliver/device-rw.sh

RES="/data/data/$DR_PKG/files/update_res"
JS="$RES/assets/script/index.js"
MAN="$RES/project.manifest"
STAMP=$(date +%Y%m%d-%H%M%S)
WORK=${WORK:-/workspace/.tmp/rec/$STAMP}
mkdir -p "$WORK"

say() { printf '%s\n' "$*"; }
die() { printf 'ABORT %s\n' "$*" >&2; exit 1; }

MODE=${1-}
"$ADB" connect "$DR_DEV" >/dev/null 2>&1 || true
"$ADB" -s "$DR_DEV" wait-for-device || die "设备不可达 $DR_DEV"
DR_MODE=""; dr_detect || die "无提权（DR_MODE=none）"

if [ "$MODE" = "--verify-only" ]; then
  dr_shell "ls -la $JS $MAN" || die "缺 $JS 或 $MAN"
  say "device md5: $(dr_shell md5sum $JS | tr -d '\r')"
  say "patched-count: $(dr_shell "grep -c 'globalThis.__REC' $JS" | tr -d '\r')"
  exit 0
fi

# 1) 等热更脚本落盘
if ! dr_shell "test -s $JS && echo yes" 2>/dev/null | grep -q yes; then
  say "update_res 还没有 index.js：启动一次官方客户端触发热更（最多等 180s）"
  "$ADB" -s "$DR_DEV" shell am force-stop "$DR_PKG" >/dev/null 2>&1
  "$ADB" -s "$DR_DEV" shell am start -n "$DR_PKG/com.hd.gamesdk.common.utils_ui.activity.SplashActivity" >/dev/null 2>&1
  for i in $(seq 1 60); do
    sleep 3
    if dr_shell "test -s $JS && echo yes" 2>/dev/null | grep -q yes; then say "热更脚本已落盘（约 $((i*3))s）"; break; fi
  done
fi
dr_shell "test -s $JS && echo yes" 2>/dev/null | grep -q yes || die "热更脚本仍不存在：$JS"

# 2) 拉回
dr_pull "$JS" "$WORK/index.js" || die "pull index.js 失败"
dr_pull "$MAN" "$WORK/project.manifest" || die "pull project.manifest 失败"
say "pulled: $(wc -c < "$WORK/index.js") bytes js / $(wc -c < "$WORK/project.manifest") bytes manifest"

if grep -q 'globalThis.__REC' "$WORK/index.js"; then
  say "SKIP 已打过 REC 补丁（设备侧已是录制版）"
  PATCHED="$WORK/index.js"
else
  python3 tools/rec-patch.py "$WORK/index.js" "$WORK/index.rec.js" || die "rec-patch 失败"
  node --check "$WORK/index.rec.js" || die "补丁后语法检查失败"
  PATCHED="$WORK/index.rec.js"
fi
MD5=$(md5sum "$PATCHED" | awk '{print $1}')
say "patched md5=$MD5"

# 3) manifest md5 同步（避免热更把补丁覆盖回去）
cp -a "$WORK/project.manifest" "$WORK/project.manifest.new"
JS_SIZE=$(wc -c < "$PATCHED")
python3 tools/rec-patch.py --manifest "$WORK/project.manifest.new" --md5 "$MD5" --size "$JS_SIZE" --path assets/script/index.js || die "manifest md5 改写失败"
MAN_MD5=$(md5sum "$WORK/project.manifest.new" | awk '{print $1}')

# 4) 推回
dr_push "$PATCHED" "$JS" || die "push index.js 失败"
dr_push "$WORK/project.manifest.new" "$MAN" || die "push project.manifest 失败"

# 5) 校验
DEV_JS_MD5=$(dr_shell md5sum "$JS" | tr -d '\r' | awk '{print $1}')
[ "$DEV_JS_MD5" = "$MD5" ] || die "设备侧 index.js md5 $DEV_JS_MD5 != $MD5"
DEV_MAN_MD5=$(dr_shell md5sum "$MAN" | tr -d '\r' | awk '{print $1}')
[ "$DEV_MAN_MD5" = "$MAN_MD5" ] || die "设备侧 manifest md5 $DEV_MAN_MD5 != $MAN_MD5"
say "REC_SETUP_OK js_md5=$MD5 man_md5=$MAN_MD5 work=$WORK"
"$ADB" -s "$DR_DEV" shell am force-stop "$DR_PKG" >/dev/null 2>&1 || true
