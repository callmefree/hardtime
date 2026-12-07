#!/usr/bin/env bash
# tools/run-b19q-acceptance.sh — r379 Batch 19Q：起一对**独立端口**的干净隔离服并跑全量 189 项验收。
#
# 为什么要自带端口：19K/19P 批次与本批次同时改代码，`acceptance-parallel.sh` 固定用 92x0 段，
# 两个批次一起跑就 EADDRINUSE（实测 killreward_e2e 直接「服务端启动失败」）。
# 本脚本固定用 9400/19400（离 91x0/92x0/93x0 都远），并允许用 B19Q_HOT_PORT/B19Q_OLD_PORT 覆盖。
#
# 口径与 tools/acceptance.sh 头注释一致：独立 world 副本、TRAFFIC_LOG 落 /workspace/.tmp/、两个服都新起。
# 用法：bash tools/run-b19q-acceptance.sh
set -uo pipefail
cd "$(dirname "$0")/.." || exit 1

BASE="${B19Q_ACC_DIR:-/workspace/.tmp/19q/acc}"
HOT_PORT="${B19Q_HOT_PORT:-9400}"
OLD_PORT="${B19Q_OLD_PORT:-19400}"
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

PORT="$HOT_PORT" PROTO_DIR=hot PROTO_DROP_AUDIT=1 WORLD_FILE="$BASE/world-hot.json" \
  ALLOW_TICKETLESS_LOGIN=1 TRAFFIC_LOG="$BASE/hot-traffic.jsonl" \
  RES_PROXY_NO_UPSTREAM=1 RES_PROXY_ROOT="$BASE/cdn" \
  node server/src/index.ts > "$BASE/hot.log" 2>&1 &
HOT_PID=$!
PORT="$OLD_PORT" PROTO_DIR=hot PROTO_DROP_AUDIT=1 WORLD_FILE="$BASE/world-old.json" \
  ALLOW_TICKETLESS_LOGIN=1 TRAFFIC_LOG="$BASE/old-traffic.jsonl" \
  RES_PROXY_NO_UPSTREAM=1 RES_PROXY_ROOT="$BASE/cdn" \
  node server/src/index.ts > "$BASE/old.log" 2>&1 &
OLD_PID=$!

for pair in "$HOT_PORT:$HOT_PID:$BASE/hot.log" "$OLD_PORT:$OLD_PID:$BASE/old.log"; do
  port=${pair%%:*}; rest=${pair#*:}; pid=${rest%%:*}; log=${rest#*:}
  ok=0
  for _ in $(seq 1 200); do
    grep -q "listening 0.0.0.0:$port" "$log" 2>/dev/null && { ok=1; break; }
    kill -0 "$pid" 2>/dev/null || break
    sleep 0.2
  done
  [ "$ok" = 1 ] || { echo "FAIL b19q-acc: :$port 起不来"; tail -15 "$log"; exit 1; }
done

# 夹具复位（与 tools/seed-acceptance-e2e.mjs 头注释同口径）：world.json 是跨轮复用的活存档，
# 跑过若干轮后初值会漂移（翻牌票耗尽 / 公会矿报名态残留 / 组队副本通关台账），造成与代码无关的假红。
# 两个副本各跑一次，幂等。
for w in "$BASE/world-hot.json" "$BASE/world-old.json"; do
  WORLD="$w" node tools/seed-acceptance-e2e.mjs || { echo "FAIL b19q-acc: seed $w"; exit 1; }
done

RELAY_URL="ws://127.0.0.1:$HOT_PORT" HOT_PORT="$HOT_PORT" OLD_PORT="$OLD_PORT" \
  WORLD_FILE="$BASE/world-hot.json" LOG_DIR="$BASE/logs" bash tools/acceptance.sh
rc=$?
echo "B19Q_ACCEPTANCE_RC=$rc base=$BASE"
exit $rc
