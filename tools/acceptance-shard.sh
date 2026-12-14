#!/usr/bin/env bash
# tools/acceptance-shard.sh — Batch 6P 单分片驱动：起自己的 HOT/OLD 服对 + 顺序跑本分片探针 TSV。
#
# 由 tools/acceptance-parallel.sh 调起；也可单独调试：
#   LOG_ROOT=/workspace/.tmp/b6p/run1 SHARD=1 HOT_PORT=9210 OLD_PORT=19210 \
#     LOG_DIR=/workspace/.tmp/b6p/run1/shard-1 bash tools/acceptance-shard.sh
#
# 环境（全部必填）：SHARD / HOT_PORT / OLD_PORT / LOG_DIR / LOG_ROOT。
# 行为：
#   1. emit-shard 生成本分片 probes.cmd.tsv（A 项旋钮已烘焙：PORT_*=<9360+S*10+i>、DIR_*=<LOG_ROOT>/shard-S/acc/<name>）；
#   2. cp server/data/world.json 到 <LOG_DIR>/servers/ 独立副本，起 HOT(PROTO_DIR=hot)/OLD 两服，
#      TRAFFIC_LOG/RES_PROXY_ROOT 全部落 <LOG_DIR>/ —— 严禁写 captures/（AGENTS.md §1.1）；
#   3. 逐条按 TSV 顺序跑（每条独立会话/进程组，A 项的子服务随之同组，收尾/信号时整组回收）；
#      FAIL 后立即向兄弟分片广播的通道由总驱动负责（本脚本只写 probes.tsv 与日志）。
#   4. 收尾无论成败：SIGTERM→1s→SIGKILL 整组回收 + 按 /proc environ 兜底清理本分片两个 world 路径的漏网服，
#      写 SHARD_SUMMARY 行；fail>0 退出码 1。
set -uo pipefail
cd "$(dirname "$0")/.." || exit 1

SHARD="${SHARD:?SHARD=id}"
HOT_PORT="${HOT_PORT:?HOT_PORT=92x0}"
OLD_PORT="${OLD_PORT:?OLD_PORT=192x0}"
LOG_DIR="${LOG_DIR:?LOG_DIR=<root>/shard-S}"
LOG_ROOT="${LOG_ROOT:?LOG_ROOT=<root>}"
PA_CLI="${PA_CLI:-node tools/parallel-acceptance.mjs}"   # 试点/调试可指向别处的 CLI（默认仓库内）
SVR_DIR="$LOG_DIR/servers"
mkdir -p "$SVR_DIR" "$LOG_DIR/logs" "$LOG_DIR/tmp"

PIDS_FILE="$LOG_DIR/pids.txt"; : > "$PIDS_FILE"
CURRENT_PID=""
T0=$(date +%s)

note_pid()   { echo "$1" >> "$PIDS_FILE"; }
forget_pid() { sed -i "/^${1}\$/d" "$PIDS_FILE" 2>/dev/null || true; }

# AGENTS.md §1.5：容器里 pgrep -x node 不可靠 —— 按 cmdline 匹配 + 排除自身，再按 environ 里的 world 路径精确识别本分片服。
kill_leakers() {
  local pat="$1" sig="$2" pid
  for pid in $(pgrep -f 'server/src/index.ts' 2>/dev/null); do
    [ "$pid" = "$$" ] && continue
    [ -r "/proc/$pid/environ" ] || continue
    if tr '\0' '\n' < "/proc/$pid/environ" 2>/dev/null | grep -qF "$pat"; then
      kill -"$sig" "$pid" 2>/dev/null || true
      echo "CLEANUP leak pid=$pid ($pat) sig=$sig"
    fi
  done
}

cleanup_groups() {
  local sig="$1" pid
  if [ -s "$PIDS_FILE" ]; then
    while read -r pid; do [ -n "$pid" ] && kill -"$sig" -- -"$pid" 2>/dev/null || true; done < "$PIDS_FILE"
  fi
  [ -n "$CURRENT_PID" ] && kill -"$sig" -- -"$CURRENT_PID" 2>/dev/null || true
}

on_exit() {
  local rc=$?
  trap - EXIT INT TERM
  cleanup_groups TERM
  kill_leakers "WORLD_FILE=$SVR_DIR/world-hot.json" TERM
  kill_leakers "WORLD_FILE=$SVR_DIR/world-old.json" TERM
  sleep 1
  cleanup_groups KILL
  kill_leakers "WORLD_FILE=$SVR_DIR/world-hot.json" KILL
  kill_leakers "WORLD_FILE=$SVR_DIR/world-old.json" KILL
  exit "$rc"
}
trap on_exit EXIT
on_signal() {
  local sig="$1"
  echo "SIGNAL_RECEIVED shard=$SHARD sig=$sig —— 回收本分片进程组后退出" >&2
  trap - EXIT INT TERM
  cleanup_groups TERM
  kill_leakers "WORLD_FILE=$SVR_DIR/world-hot.json" TERM
  kill_leakers "WORLD_FILE=$SVR_DIR/world-old.json" TERM
  sleep 1
  cleanup_groups KILL
  kill_leakers "WORLD_FILE=$SVR_DIR/world-hot.json" KILL
  kill_leakers "WORLD_FILE=$SVR_DIR/world-old.json" KILL
  exit $((128 + sig))
}
trap 'on_signal 15' TERM
trap 'on_signal 2' INT

echo "SHARD_START shard=$SHARD hot=$HOT_PORT old=$OLD_PORT log=$LOG_DIR $(date -Is)"

# 1) 生成本分片探针清单（A 项旋钮已烘焙）
$PA_CLI emit-shard --shard "$SHARD" --log-dir "$LOG_ROOT" > "$LOG_DIR/probes.cmd.tsv" \
  || { echo "FAIL emit-shard shard=$SHARD"; exit 1; }
[ -s "$LOG_DIR/probes.cmd.tsv" ] || { echo "FAIL emit-shard empty shard=$SHARD"; exit 1; }

# 2) 独立 world 副本（186 个探针启动即读它找 test1/test2，必须 cp 而不是指回 server/data/world.json）
cp server/data/world.json "$SVR_DIR/world-hot.json" || exit 1
cp server/data/world.json "$SVR_DIR/world-old.json" || exit 1

wait_port() {
  local port="$1" label="$2" i
  for i in $(seq 1 240); do
    if node -e "const s=require('node:net').connect($port,'127.0.0.1');s.on('connect',()=>{s.destroy();process.exit(0)});s.on('error',()=>process.exit(1))" 2>/dev/null; then
      echo "READY $label port=$port"; return 0
    fi
    sleep 0.25
  done
  echo "FAIL shard-server: $label 未在 60s 内监听 $port"; return 1
}

# 3) 起本分片 HOT/OLD 对（端口段 92x0/192x0 互不重叠；world/TRAFFIC_LOG/RES 缓存全在分片目录内）
env PROTO_DIR=hot SYSOPEN_BYPASS=1 PORT="$HOT_PORT" WORLD_FILE="$SVR_DIR/world-hot.json" \
  TRAFFIC_LOG="$SVR_DIR/hot-traffic.jsonl" RES_PROXY_ROOT="$SVR_DIR/rescache-hot" \
  setsid node server/src/index.ts >"$SVR_DIR/hot.log" 2>&1 &
note_pid $!
env SYSOPEN_BYPASS=1 PORT="$OLD_PORT" WORLD_FILE="$SVR_DIR/world-old.json" \
  TRAFFIC_LOG="$SVR_DIR/old-traffic.jsonl" RES_PROXY_ROOT="$SVR_DIR/rescache-old" \
  setsid node server/src/index.ts >"$SVR_DIR/old.log" 2>&1 &
note_pid $!

wait_port "$HOT_PORT" "shard$SHARD-HOT" || { echo "SHARD_SUMMARY pass=0 fail=1 aborted=server-boot log=$LOG_DIR"; exit 1; }
wait_port "$OLD_PORT" "shard$SHARD-OLD" || { echo "SHARD_SUMMARY pass=0 fail=1 aborted=server-boot log=$LOG_DIR"; exit 1; }

# 4) 与串行版同口径的探针环境（对照 acceptance.sh: export WORLD/WORLD_FILE/TABLE/PORT/HOT_PORT/OLD_PORT）
export WORLD_FILE="$SVR_DIR/world-hot.json"
export WORLD="$WORLD_FILE"
export TABLE=hot PORT="$HOT_PORT"
export HOT_PORT OLD_PORT
export RELAY_URL="ws://127.0.0.1:$HOT_PORT"
export TMPDIR="$LOG_DIR/tmp"

pass=0; fail=0; failed=""
while IFS=$'\t' read -r name cmd; do
  [ -n "${name:-}" ] || continue
  t0=$(date +%s)
  setsid bash -c "$cmd" >"$LOG_DIR/logs/$name.log" 2>&1 < /dev/null &
  pid=$!
  note_pid "$pid"; CURRENT_PID="$pid"
  wait "$pid"; rc=$?
  CURRENT_PID=""; forget_pid "$pid"
  secs=$(($(date +%s) - t0))
  if [ "$rc" = "0" ]; then
    printf '%s\tOK\t%s\n' "$name" "$secs" >> "$LOG_DIR/probes.tsv"
    echo "OK   $name (${secs}s)"
    pass=$((pass + 1))
  else
    printf '%s\tFAIL\t%s\n' "$name" "$secs" >> "$LOG_DIR/probes.tsv"
    echo "FAIL $name (${secs}s) rc=$rc log=$LOG_DIR/logs/$name.log"
    failed="$failed $name"
    fail=$((fail + 1))
  fi
done < "$LOG_DIR/probes.cmd.tsv"

WALL=$(($(date +%s) - T0))
echo "SHARD_SUMMARY pass=$pass fail=$fail failed:$failed wall=${WALL}s log=$LOG_DIR"
if [ "$fail" = "0" ]; then echo SHARD_GREEN; exit 0; fi
exit 1

