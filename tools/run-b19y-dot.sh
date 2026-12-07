#!/usr/bin/env bash
# tools/run-b19y-dot.sh — r381 Batch 19Y 端到端隔离服一键复现（分解 S2C_32 + 圣焰周期伤害）。
#
# 纪律（AGENTS.md §1.2）：显式 WORLD_FILE + TRAFFIC_LOG，端口只用 9350+ 隔离段，产物落 /workspace/.tmp/<任务>/。
# 与兄弟批次（19s/19v/19w）并发跑时用 PORT 错开端口，避免互撞。
#
# 用法：LOG_DIR=/workspace/.tmp/19y/e2e PORT=9372 bash tools/run-b19y-dot.sh
set -uo pipefail
cd "$(dirname "$0")/.." || exit 1

LOG_DIR="${LOG_DIR:-/workspace/.tmp/19y/e2e}"
PORT="${PORT:-9372}"
mkdir -p "$LOG_DIR" || exit 1
WORLD_FILE="$LOG_DIR/world.json"
cp server/data/world.json "$WORLD_FILE" || { echo "B19Y_FAIL cp world"; exit 1; }

# 副本里把 test1 改成圣骑士（60004001 是圣骑士技能，技能栏由登录时 ensureVocationSkills 按 roleLv 补齐）。
node tools/seed-b19q-paladin.mjs "$WORLD_FILE" 6 || { echo "B19Y_FAIL seed"; exit 1; }

PORT="$PORT" PROTO_DIR=hot WORLD_FILE="$WORLD_FILE" TRAFFIC_LOG="$LOG_DIR/traffic.jsonl" \
  node server/src/index.ts >"$LOG_DIR/server.log" 2>&1 &
SRV=$!
cleanup() { kill "$SRV" 2>/dev/null; wait "$SRV" 2>/dev/null; }
trap cleanup EXIT

for _ in $(seq 1 60); do
  if grep -q 'listening' "$LOG_DIR/server.log" 2>/dev/null; then break; fi
  sleep 0.5
done
grep -q 'listening' "$LOG_DIR/server.log" || { echo "B19Y_FAIL server boot"; tail -20 "$LOG_DIR/server.log"; exit 1; }

PORT="$PORT" ROLE="${ROLE:-pmwfpcy8646b}" node tools/check-b19y-dot.mjs
rc=$?
echo "B19Y logs: $LOG_DIR"
exit "$rc"
