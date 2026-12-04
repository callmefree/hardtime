#!/usr/bin/env bash
# tools/run-official-replay-parallel.sh — Batch 6P：官服四样本回放并行入口（s1 / 1948 / relogin / 1902）。
#
# 与串行 tools/run-official-replay-all.sh 的关系：
#   - 同一套 profile 单一真源（tools/official-replay-profiles.json）、同一个被调脚本（run-official-replay-e2e.sh）、
#     同一套判据；唯一差异是四个样本各用独立端口（profile 端口 9320~9323 天然互不重叠）与独立输出目录并行跑。
#   - REPLAY_DIR=<LOG_DIR>/<profile>（串行版同构）；WARN 明细可与旧结果逐行比对（parity 输入 = 各自 server-traffic.jsonl）。
#   - 全绿打印 OFFICIAL_REPLAY_ALL_GREEN；任一失败退出码 1；无论成败回收全部子进程/端口。
#
# 用法：
#   REPLAY_LOG_DIR=/workspace/.tmp/b6p/replay bash tools/run-official-replay-parallel.sh
#   REPLAY_PROFILES="1902 s1" REPLAY_LOG_DIR=... bash tools/run-official-replay-parallel.sh   # 子集也并行
#   REPLAY_FULL=1 ... 与串行同义（s1 全段，慢）
set -uo pipefail
cd "$(dirname "$0")/.." || exit 1

LOG_DIR="${REPLAY_LOG_DIR:-/workspace/.tmp/replay-parallel-$(date +%Y%m%d-%H%M%S)}"
read -r -a LIST <<<"${REPLAY_PROFILES:-s1 1948 relogin 1902}"
SHARD_TIMEOUT="${REPLAY_TIMEOUT:-5400}"
mkdir -p "$LOG_DIR" || exit 1

echo "REPLAY_PARALLEL_START profiles=${LIST[*]} log=$LOG_DIR $(date -Is)"
T0=$(date +%s)
declare -A CHILD=()
i=0
for prof in "${LIST[@]}"; do
  # 端口 = profile 自带端口（9320/9321/9322/9323，互不重叠）；与串行版唯一差异是 REPLAY_DIR 显式指向本次 LOG_DIR。
  REPLAY_PROFILE="$prof" REPLAY_DIR="$LOG_DIR/$prof" \
    bash tools/run-official-replay-e2e.sh >"$LOG_DIR/$prof.log" 2>&1 &
  CHILD[$prof]=$!
  i=$((i + 1))
done

alive=1; timedout=0
while [ "$alive" = "1" ]; do
  alive=0
  for p in "${CHILD[@]}"; do kill -0 "$p" 2>/dev/null && alive=1; done
  [ "$alive" = "1" ] || break
  sleep 0.25; sleep 0.25; sleep 0.25; sleep 0.25
  if [ $(( $(date +%s) - T0 )) -gt "$SHARD_TIMEOUT" ]; then
    echo "REPLAY_PARALLEL_TIMEOUT ${SHARD_TIMEOUT}s —— 回收全部回放进程"
    for p in "${CHILD[@]}"; do kill -TERM "$p" 2>/dev/null || true; done
    timedout=1
    break
  fi
done

pass=0; fail=0; failed=""
for prof in "${LIST[@]}"; do
  p="${CHILD[$prof]}"
  wait "$p"; rc=$?
  if [ "$rc" = "0" ]; then
    actors=$(grep -o 'actors[^ ]* [0-9.]*%' "$LOG_DIR/$prof.log" | tail -1)
    echo "OK   $prof $actors"
    pass=$((pass + 1))
  else
    echo "FAIL $prof log=$LOG_DIR/$prof.log"
    grep -m3 -E 'FAIL|OFFICIAL_REPLAY_FAIL|SEGMENT_WINDOW_FAIL' "$LOG_DIR/$prof.log" | sed 's/^/     /'
    fail=$((fail + 1)); failed="$failed $prof"
  fi
done

# 端口级复检：profile 端口必须全部无监听。
leftover=0
for prof in "${LIST[@]}"; do
  port=$(node -e "process.stdout.write(String(JSON.parse(require('fs').readFileSync('tools/official-replay-profiles.json','utf8')).profiles['$prof']?.port ?? ''))")
  if [ -n "${port:-}" ] && node -e "const s=require('node:net').connect($port,'127.0.0.1');s.on('connect',()=>{s.destroy();process.exit(0)});s.on('error',()=>process.exit(1))" 2>/dev/null; then
    echo "WARN 端口 $port 仍被占用（非本任务残留则忽略）"
    leftover=1
  fi
done

WALL=$(($(date +%s) - T0))
echo "REPLAY_PARALLEL_DONE wall=${WALL}s log=$LOG_DIR"
if [ "$fail" != "0" ] || [ "$timedout" != "0" ]; then
  echo "OFFICIAL_REPLAY_ALL_FAIL pass=$pass fail=$fail failed:$failed (logs=$LOG_DIR)"
  exit 1
fi
echo "OFFICIAL_REPLAY_ALL_GREEN pass=$pass fail=0 profiles=${LIST[*]} (logs=$LOG_DIR)"
exit 0

