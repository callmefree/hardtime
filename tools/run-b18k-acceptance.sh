#!/usr/bin/env bash
# r364 Batch 18K：起 HOT(9100)/OLD(19100) 一对干净隔离服并跑全量 189 项验收。
# 用法：bash tools/run-b18k-acceptance.sh
# 口径与 tools/acceptance.sh 头注释一致：独立 world 副本、TRAFFIC_LOG 落 /workspace/.tmp/、两个服都新起。
set -uo pipefail
cd "$(dirname "$0")/.." || exit 1

BASE="${B18K_ACC_DIR:-/workspace/.tmp/b18k/acc}"
mkdir -p "$BASE" || exit 1
cp server/data/world.json "$BASE/world-hot.json" || exit 1
cp server/data/world.json "$BASE/world-old.json" || exit 1
rm -f "$BASE/hot.log" "$BASE/old.log"

cleanup() {
  for pid in ${HOT_PID:-} ${OLD_PID:-}; do
    kill -0 "$pid" 2>/dev/null && { kill "$pid" 2>/dev/null; for _ in $(seq 1 30); do kill -0 "$pid" 2>/dev/null || break; sleep 0.1; done; }
  done
}
trap cleanup EXIT

PORT=9100 PROTO_DIR=hot PROTO_DROP_AUDIT=1 WORLD_FILE="$BASE/world-hot.json" \
  ALLOW_TICKETLESS_LOGIN=1 TRAFFIC_LOG="$BASE/hot-traffic.jsonl" \
  RES_PROXY_NO_UPSTREAM=1 RES_PROXY_ROOT="$BASE/cdn" \
  node server/src/index.ts > "$BASE/hot.log" 2>&1 &
HOT_PID=$!
PORT=19100 PROTO_DIR=hot PROTO_DROP_AUDIT=1 WORLD_FILE="$BASE/world-old.json" \
  ALLOW_TICKETLESS_LOGIN=1 TRAFFIC_LOG="$BASE/old-traffic.jsonl" \
  RES_PROXY_NO_UPSTREAM=1 RES_PROXY_ROOT="$BASE/cdn" \
  node server/src/index.ts > "$BASE/old.log" 2>&1 &
OLD_PID=$!

for pair in "9100:$HOT_PID:$BASE/hot.log" "19100:$OLD_PID:$BASE/old.log"; do
  port=${pair%%:*}; rest=${pair#*:}; pid=${rest%%:*}; log=${rest#*:}
  ok=0
  for _ in $(seq 1 200); do
    grep -q "listening 0.0.0.0:$port" "$log" 2>/dev/null && { ok=1; break; }
    kill -0 "$pid" 2>/dev/null || break
    sleep 0.2
  done
  [ "$ok" = 1 ] || { echo "FAIL b18k-acc: :$port 起不来"; tail -15 "$log"; exit 1; }
done

WORLD_FILE="$BASE/world-hot.json" LOG_DIR="$BASE/logs" bash tools/acceptance.sh
rc=$?
echo "B18K_ACCEPTANCE_RC=$rc base=$BASE"
exit $rc