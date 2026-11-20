#!/bin/bash
# 真机验收一轮：构建/推送 bundle -> 冷启动进图 -> 三证采集 -> 自动判据
#
# 用法：
#   RD_OUT=/workspace/.tmp/r230/rd RD_TRAFFIC=/path/hot-traffic.jsonl RD_SERVERLOG=/path/hot.log \
#     bash tools/realdevice/rd-cycle.sh [tag]
# 前置：服务端已起（PORT=9100 PROTO_DIR=hot，TRAFFIC_LOG 指文件），本地 CDN 代理在 9200。
set -u
HERE=$(cd "$(dirname "$0")" && pwd)
. "$HERE/rd-common.sh"
TAG=${1:-cycle}
mkdir -p "$RD_OUT/bundle"
LOG="$RD_OUT/$TAG.logcat.txt"
TRAFFIC=${RD_TRAFFIC:-}
SERVERLOG=${RD_SERVERLOG:-}
CDN=${RD_CDN:-/workspace/.tmp/r230/cdn-proxy.log}

echo '--- build bundle'
node "$HERE/rd-build-bundle.mjs" "${RD_BUNDLE_SRC:-/workspace/.tmp/hotpatch-m4-deploy/patch/index.js}" "$RD_OUT/bundle/index.js" | sed 's/^/    /'
CDN_SINCE=$( [ -f "$CDN" ] && wc -l < "$CDN" || echo 0 )
echo "RD_CDN_SINCE $CDN_SINCE"

echo '--- enter game'
RD_PUSH_BUNDLE=1 RD_TRAFFIC="$TRAFFIC" RD_SERVERLOG="$SERVERLOG" bash "$HERE/rd-enter-game.sh" "$TAG" || { echo RD_CYCLE_FAIL enter-game; exit 1; }

echo '--- check'
node "$HERE/rd-check.mjs" --traffic "$TRAFFIC" --serverlog "$SERVERLOG" --logcat "$LOG" --cdn "$CDN" --cdn-since "$CDN_SINCE" \
  --json "$RD_OUT/$TAG.check.json"
RC=$?
echo "RD_CYCLE_DONE rc=$RC"
exit $RC