#!/usr/bin/env bash
# tools/run-b19j-mpregen.sh — r374 Batch 19J 端到端隔离服一键复现。
#
# 起一个独立端口/独立 world 副本/独立 TRAFFIC_LOG 的隔离服，跑 tools/check-b19j-mpregen.mjs，跑完停服。
# 纪律（AGENTS.md §1.2）：显式 WORLD_FILE + TRAFFIC_LOG，端口只用 9350+ 隔离段，产物落 /workspace/.tmp/<任务>/。
#
# 用法：LOG_DIR=/workspace/.tmp/19j/b19j PORT=9353 bash tools/run-b19j-mpregen.sh
set -uo pipefail
cd "$(dirname "$0")/.." || exit 1

LOG_DIR="${LOG_DIR:-/workspace/.tmp/19j/b19j}"
PORT="${PORT:-9353}"
mkdir -p "$LOG_DIR" || exit 1
WORLD_FILE="$LOG_DIR/world.json"
cp server/data/world.json "$WORLD_FILE" || { echo "B19J_FAIL cp world"; exit 1; }

PORT="$PORT" PROTO_DIR=hot WORLD_FILE="$WORLD_FILE" TRAFFIC_LOG="$LOG_DIR/traffic.jsonl" \
  node server/src/index.ts >"$LOG_DIR/server.log" 2>&1 &
SRV=$!
cleanup() { kill "$SRV" 2>/dev/null; wait "$SRV" 2>/dev/null; }
trap cleanup EXIT

for _ in $(seq 1 60); do
  if grep -q 'listening' "$LOG_DIR/server.log" 2>/dev/null; then break; fi
  sleep 0.5
done
grep -q 'listening' "$LOG_DIR/server.log" || { echo "B19J_FAIL server boot"; tail -20 "$LOG_DIR/server.log"; exit 1; }

PORT="$PORT" node tools/check-b19j-mpregen.mjs
rc=$?
echo "B19J logs: $LOG_DIR"
exit "$rc"