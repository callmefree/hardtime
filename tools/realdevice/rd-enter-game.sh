#!/bin/bash
# 真机自动进入游戏：冷启动 -> 登录 -> 选角 -> 进图，并采集三证（logcat / 截图 / 服务端帧）
#
# 用法：RD_TRAFFIC=/path/hot-traffic.jsonl RD_SERVERLOG=/path/hot.log bash tools/realdevice/rd-enter-game.sh [tag]
#   RD_PUSH_BUNDLE=1 时先把 rd-build-bundle.mjs 产出的 bundle 推到设备（会先 force-stop）
#   RD_VERIFY_INWORLD=1（默认）等 COPY MAP MONSTER / C2S_350 作为进图证据
set -u
HERE=$(cd "$(dirname "$0")" && pwd)
. "$HERE/rd-common.sh"
TAG=${1:-run}
mkdir -p "$RD_OUT"
LOG="$RD_OUT/$TAG.logcat.txt"
RD_TRAFFIC=${RD_TRAFFIC:-}
RD_SERVERLOG=${RD_SERVERLOG:-}
rm -f "$LOG"
pkill -f 'adb logcat' >/dev/null 2>&1 || true

BASELINE_C3=0; BASELINE_MAP=0; BASELINE_ROWS=0
if [ -n "$RD_SERVERLOG" ] && [ -f "$RD_SERVERLOG" ]; then
  BASELINE_C3=$(grep -c 'C2S_3 ' "$RD_SERVERLOG" || true)
  BASELINE_MAP=$(grep -c 'COPY MAP MONSTER' "$RD_SERVERLOG" || true)
fi
if [ -n "$RD_TRAFFIC" ] && [ -f "$RD_TRAFFIC" ]; then BASELINE_ROWS=$(wc -l < "$RD_TRAFFIC"); fi
echo "RD_BASELINE c2s3=$BASELINE_C3 map=$BASELINE_MAP traffic_rows=$BASELINE_ROWS"

rd_sh am force-stop "$PKG" >/dev/null 2>&1; sleep 2
if [ "${RD_PUSH_BUNDLE:-0}" = "1" ]; then
  $ADB -s "$RD_DEV" push "$RD_OUT/bundle/index.js" "$DEV_SCRIPT" >/dev/null 2>&1
  echo "RD_BUNDLE_MD5 $(rd_md5_dev)"
fi
$ADB -s "$RD_DEV" logcat -c
nohup $ADB -s "$RD_DEV" logcat -v time > "$LOG" 2>&1 &
sleep 1
rd_sh monkey -p "$PKG" -c android.intent.category.LAUNCHER 1 >/dev/null 2>&1
rd_wait_log "$LOG" '初始化 native-login scene' 90 || exit 2
sleep 2
rd_tap "$RD_TAP_LOGIN_X" "$RD_TAP_LOGIN_Y"
echo 'RD_TAP login'
rd_wait_log "$LOG" 'init bin config end' 180 || exit 3
sleep 4
rd_tap "$RD_TAP_ENTER_X" "$RD_TAP_ENTER_Y"; sleep 3; rd_tap "$RD_TAP_ENTER_X" "$RD_TAP_ENTER_Y"
echo 'RD_TAP enter'
if [ -n "$RD_SERVERLOG" ] && [ -f "$RD_SERVERLOG" ]; then
  rd_wait_count "$RD_SERVERLOG" 'C2S_3 ' "$BASELINE_C3" 120 || exit 4
  if [ "${RD_VERIFY_INWORLD:-1}" = "1" ]; then
    rd_wait_count "$RD_SERVERLOG" 'COPY MAP MONSTER' "$BASELINE_MAP" 120 || exit 5
  fi
fi
sleep 6
rd_shot "$TAG-world"
echo 'RD_FLOW_OK'