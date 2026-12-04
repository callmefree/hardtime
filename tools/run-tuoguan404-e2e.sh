#!/usr/bin/env bash
# r315 托管三态门禁（常驻验收项）：隔离服 + 秒级 cap，跑 `S2C_404` 0/1/2 状态机端到端。
#
# 为什么单独起服：探针会把 cap 压到秒级（GUAJI_CAP_MS）、并真的开/停托管改写存档，
# 不能打共享 HOT 服；也避免把 GUAJI_* 测试 env 带进其它探针的语境。
#
# 判据（全绿打印 TUOGUAN404_GREEN）：
#   ① tools/check-tuoguanstate.mjs：三态纯逻辑 41 项（归一化 / 上限 / 离线到期 / 载荷组装）；
#   ② tools/check-tuoguan404.mjs：e2e 31 项（0→1→2、主动推落点、去重、上限自动停、离线到期、覆盖回 1）。
# 用法：
#   bash tools/run-tuoguan404-e2e.sh
#   TUOGUAN404_PORT=9331 TUOGUAN404_CAP_MS=12000 bash tools/run-tuoguan404-e2e.sh
set -uo pipefail
cd "$(dirname "$0")/.." || exit 1

PORT="${TUOGUAN404_PORT:-9331}"
CAP="${TUOGUAN404_CAP_MS:-12000}"
DELAY="${TUOGUAN404_INFO_DELAY_MS:-800}"
BASE="${TUOGUAN404_DIR:-/workspace/.tmp/tuoguan404-gate}"
LOG_DIR="${TUOGUAN404_LOG_DIR:-$BASE}"

mkdir -p "$BASE" || exit 1
cp server/data/world.json "$BASE/world.json" || { echo "FAIL tuoguan404: 无法复制 world.json"; exit 1; }
rm -f "$BASE/server.log" "$LOG_DIR/probe.log"

cleanup() {
  if [ -n "${SRV_PID:-}" ] && kill -0 "$SRV_PID" 2>/dev/null; then
    kill "$SRV_PID" 2>/dev/null
    for _ in $(seq 1 20); do kill -0 "$SRV_PID" 2>/dev/null || break; sleep 0.1; done
  fi
}
trap cleanup EXIT

echo "== unit: tuoguanstate =="
if ! node tools/check-tuoguanstate.mjs > "$LOG_DIR/unit.log" 2>&1; then
  tail -6 "$LOG_DIR/unit.log"
  echo "FAIL tuoguan404-unit"; exit 1
fi
tail -2 "$LOG_DIR/unit.log"

echo "== e2e: :$PORT cap=${CAP}ms infoDelay=${DELAY}ms =="
GUAJI_CAP_MS="$CAP" GUAJI_INFO_DELAY_MS="$DELAY" PORT="$PORT" PROTO_DIR=hot \
  WORLD_FILE="$BASE/world.json" TRAFFIC_LOG="$BASE/traffic.jsonl" node server/src/index.ts > "$BASE/server.log" 2>&1 &
SRV_PID=$!
for _ in $(seq 1 150); do
  grep -q "listening 0.0.0.0:$PORT" "$BASE/server.log" 2>/dev/null && break
  kill -0 "$SRV_PID" 2>/dev/null || { echo "FAIL tuoguan404: 服务端启动失败"; tail -8 "$BASE/server.log"; exit 1; }
  sleep 0.2
done
if ! grep -q "listening 0.0.0.0:$PORT" "$BASE/server.log"; then
  echo "FAIL tuoguan404: 等不到 :$PORT 监听"; tail -8 "$BASE/server.log"; exit 1
fi

GUAJI_CAP_MS="$CAP" GUAJI_INFO_DELAY_MS="$DELAY" PORT="$PORT" HOST=127.0.0.1 \
  node tools/check-tuoguan404.mjs 2>&1 | tee "$LOG_DIR/probe.log"
rc=${PIPESTATUS[0]}
if [ "$rc" -ne 0 ]; then
  echo "FAIL tuoguan404-e2e (rc=$rc)  server.log=$BASE/server.log"
  exit 1
fi

echo "TUOGUAN404_GREEN port=$PORT cap=${CAP}ms base=$BASE"
exit 0
