#!/usr/bin/env bash
# tools/run-b19q-buffskill.sh — r379 Batch 19Q 端到端隔离服一键复现。
#
# 起一个独立端口/独立 world 副本/独立 TRAFFIC_LOG 的隔离服，跑 tools/check-b19q-buffskill.mjs，跑完停服。
# 纪律（AGENTS.md §1.2）：显式 WORLD_FILE + TRAFFIC_LOG，端口只用 9350+ 隔离段，产物落 /workspace/.tmp/<任务>/。
#
# 用法：LOG_DIR=/workspace/.tmp/19q/e2e PORT=9360 bash tools/run-b19q-buffskill.sh
set -uo pipefail
cd "$(dirname "$0")/.." || exit 1

LOG_DIR="${LOG_DIR:-/workspace/.tmp/19q/e2e}"
PORT="${PORT:-9360}"
mkdir -p "$LOG_DIR" || exit 1
WORLD_FILE="$LOG_DIR/world.json"
cp server/data/world.json "$WORLD_FILE" || { echo "B19Q_FAIL cp world"; exit 1; }

# 隔离副本里把 test1 改成圣骑士：19M 现场就是圣骑士的 60002001/60003001。
# 只动副本，不碰 server/data/world.json；技能由登录时 ensureVocationSkills 按 roleLv 自动补齐。
node tools/seed-b19q-paladin.mjs "$WORLD_FILE" "${B19Q_VOC:-6}" || { echo "B19Q_FAIL seed"; exit 1; }

PORT="$PORT" PROTO_DIR=hot WORLD_FILE="$WORLD_FILE" TRAFFIC_LOG="$LOG_DIR/traffic.jsonl" \
  node server/src/index.ts >"$LOG_DIR/server.log" 2>&1 &
SRV=$!
cleanup() { kill "$SRV" 2>/dev/null; wait "$SRV" 2>/dev/null; }
trap cleanup EXIT

for _ in $(seq 1 60); do
  if grep -q 'listening' "$LOG_DIR/server.log" 2>/dev/null; then break; fi
  sleep 0.5
done
grep -q 'listening' "$LOG_DIR/server.log" || { echo "B19Q_FAIL server boot"; tail -20 "$LOG_DIR/server.log"; exit 1; }

PORT="$PORT" node tools/check-b19q-buffskill.mjs
rc=$?
echo "B19Q logs: $LOG_DIR"
exit "$rc"
