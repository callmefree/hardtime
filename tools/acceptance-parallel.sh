#!/usr/bin/env bash
# tools/acceptance-parallel.sh — Batch 6P 并行全量验收入口（结论与串行 tools/acceptance.sh 逐项一致）。
#
# 用法：
#   LOG_DIR=/workspace/.tmp/b6p/run1 bash tools/acceptance-parallel.sh          # 默认 SHARDS=4
#   SHARDS=4 LOG_DIR=... bash tools/acceptance-parallel.sh                      # 显式分片数（>=4，计划分片数）
#   SHARD_TIMEOUT=5400 bash tools/acceptance-parallel.sh                        # 可选总超时（秒，默认 90 分钟）
#
# 与串行的关系：
#   - 计划单一真源 tools/plan-parallel-acceptance.json；守卫/发射/汇总 tools/parallel-acceptance.mjs；
#   - 各分片起自己的 HOT/OLD 对（92x0/192x0 段 + 独立 world 副本 + 独立 TRAFFIC_LOG，全部在 LOG_DIR 下，不碰 captures/）；
#   - 单条探针 FAIL 不停分片（与串行同口径：继续跑完，汇总记 1 红）；只有分片自身致命
#     （服务器起不来 / 清单发射失败 / 被信号打断）才 TERM 其余分片（快停），汇总照常输出，退出码 1；
#   - 无论成败都回收本任务进程（分片自回收 + 总驱动端口级复检）；
#   - 汇总行与串行同格式：SUMMARY pass=… fail=… / ACCEPTANCE_ALL_GREEN；串行版仍是仲裁口径（见 AGENTS.md §4.2）。
set -uo pipefail
cd "$(dirname "$0")/.." || exit 1

SHARDS="${SHARDS:-4}"
LOG_DIR="${LOG_DIR:-/workspace/.tmp/acceptance-parallel-$(date +%Y%m%d-%H%M%S)}"
SHARD_TIMEOUT="${SHARD_TIMEOUT:-5400}"
mkdir -p "$LOG_DIR" || exit 1

echo "PARALLEL_START shards=$SHARDS log=$LOG_DIR $(date -Is)"
# 计划守卫：漂移（acceptance.sh 增删探针 / 计划顺序被改 / 旋钮不一致）即红，拒跑。
node tools/parallel-acceptance.mjs check --shards "$SHARDS" || exit 1

T0=$(date +%s)
declare -a CHILD=()
for s in 0 1 2 3; do
  [ "$s" -lt "$SHARDS" ] || continue
  hot=$((9200 + s * 10)); old=$((19200 + s * 10))
  LOG_ROOT="$LOG_DIR" SHARD="$s" HOT_PORT="$hot" OLD_PORT="$old" LOG_DIR="$LOG_DIR/shard-$s" \
    bash tools/acceptance-shard.sh >"$LOG_DIR/shard-$s.log" 2>&1 &
  CHILD+=($!)
done

any_alive() { local p; for p in "${CHILD[@]:-}"; do kill -0 "$p" 2>/dev/null && return 0; done; return 1; }
broadcast_fail() {
  # r351 Batch 13A：只对「分片自身致命」快停，不再匹配裸的探针 `FAIL <name>`。
  # 事故复盘（12A acc3 / 11B acc / acc-pre）：旧正则 `FAIL ` 命中任意单条探针失败后 TERM 本分片，
  # 剩余探针没执行却被 summarize 记为 FAIL（shard0 承担 100/189，一次随机掉落失败放大成 73 红）。
  # 单探针失败的正确口径与串行版一致：记 1 红、继续跑完本片、由 SHARD_SUMMARY/退出码决定红。
  # 只有分片服务器起不来（FAIL shard-server）/ 清单发射失败（FAIL emit-shard）/ 被信号打断时才快停。
  local i=0 p
  for p in "${CHILD[@]:-}"; do
    if kill -0 "$p" 2>/dev/null; then
      if grep -qE 'SIGNAL_RECEIVED|SHARD_SUMMARY pass=[0-9]+ fail=[1-9]|^FAIL (shard-server|emit-shard)' "$LOG_DIR/shard-$i.log" 2>/dev/null; then
        echo "PARALLEL_FASTSTOP shard=$i 分片自身失败 —— 通知其余分片退出"
        kill -TERM "$p" 2>/dev/null || true
      fi
    fi
    i=$((i + 1))
  done
}

alive=1; timedout=0
while [ "$alive" = "1" ]; do
  alive=0
  any_alive && alive=1
  [ "$alive" = "1" ] || break
  sleep 0.25; sleep 0.25; sleep 0.25; sleep 0.25   # 1s（前台暂停上限内分片轮询）
  broadcast_fail
  if [ $(( $(date +%s) - T0 )) -gt "$SHARD_TIMEOUT" ]; then
    echo "PARALLEL_TIMEOUT ${SHARD_TIMEOUT}s —— 回收全部分片"
    for p in "${CHILD[@]:-}"; do kill -TERM "$p" 2>/dev/null || true; done
    timedout=1
    break
  fi
done

shard_rc=0
for p in "${CHILD[@]:-}"; do
  wait "$p" 2>/dev/null; rc=$?
  [ "$rc" != "0" ] && shard_rc=1
done
WALL=$(($(date +%s) - T0))

# 端口级复检：8 个分片端口必须全部无监听（无论成败都要清理干净）。
leftover=0
for s in 0 1 2 3; do
  [ "$s" -lt "$SHARDS" ] || continue
  for port in $((9200 + s * 10)) $((19200 + s * 10)); do
    if node -e "const s=require('node:net').connect($port,'127.0.0.1');s.on('connect',()=>{s.destroy();process.exit(0)});s.on('error',()=>process.exit(1))" 2>/dev/null; then
      echo "WARN 端口 $port 仍被占用（非本任务残留则忽略）"
      leftover=1
    fi
  done
done

node tools/parallel-acceptance.mjs summarize --log-dir "$LOG_DIR" | tee "$LOG_DIR/summary.log"
sum_rc=${PIPESTATUS[0]}
echo "PARALLEL_DONE wall=${WALL}s shards=$SHARDS log=$LOG_DIR"
if [ "$sum_rc" != "0" ] || [ "$shard_rc" != "0" ] || [ "$timedout" != "0" ]; then exit 1; fi
exit 0

