#!/usr/bin/env bash
# Batch 16A 门禁：账号接口 + 老账号迁移的隔离实例端到端（独立端口 + 独立 world 副本）。
# 用法：bash tools/run-account-e2e.sh
# 产物：/workspace/.tmp/b16b/acc-e2e/{world.json,server.log,probe.log}
# Batch 16B：本脚本**故意不设** ALLOW_TICKETLESS_LOGIN（默认关），用来验真实验票链路。
set -uo pipefail
cd "$(dirname "$0")/.." || exit 1

PORT="${ACC_E2E_PORT:-9357}"
BASE="${ACC_E2E_DIR:-/workspace/.tmp/b16b/acc-e2e}"
mkdir -p "$BASE" || exit 1
cp server/data/world.json "$BASE/world.json" || { echo "FAIL account-e2e: 无法复制 world.json"; exit 1; }
rm -f "$BASE/server.log" "$BASE/probe.log"

cleanup() {
  if [ -n "${SRV_PID:-}" ] && kill -0 "$SRV_PID" 2>/dev/null; then
    kill "$SRV_PID" 2>/dev/null
    for _ in $(seq 1 20); do kill -0 "$SRV_PID" 2>/dev/null || break; sleep 0.1; done
  fi
}
trap cleanup EXIT

PORT="$PORT" PROTO_DIR=hot WORLD_FILE="$BASE/world.json" \
  TRAFFIC_LOG="$BASE/traffic.jsonl" RES_PROXY_NO_UPSTREAM=1 RES_PROXY_ROOT="$BASE/cdn" \
  ALLOW_TICKETLESS_LOGIN=0 \
  node server/src/index.ts > "$BASE/server.log" 2>&1 &
SRV_PID=$!
for _ in $(seq 1 150); do
  grep -q "listening 0.0.0.0:$PORT" "$BASE/server.log" 2>/dev/null && break
  kill -0 "$SRV_PID" 2>/dev/null || { echo "FAIL account-e2e: 服务端启动失败"; tail -12 "$BASE/server.log"; exit 1; }
  sleep 0.2
done
if ! grep -q "listening 0.0.0.0:$PORT" "$BASE/server.log"; then
  echo "FAIL account-e2e: 等不到 :$PORT 监听"; tail -12 "$BASE/server.log"; exit 1
fi

PORT="$PORT" HOST=127.0.0.1 WORLD_FILE="$BASE/world.json" SERVER_LOG="$BASE/server.log" \
  node tools/check-account-e2e.mjs 2>&1 | tee "$BASE/probe.log"
rc=${PIPESTATUS[0]}
if [ "$rc" -ne 0 ]; then
  echo "FAIL account-e2e (rc=$rc) server.log=$BASE/server.log"
  grep -E '\[ACC\]|auth account|created ' "$BASE/server.log" | tail -20
  exit 1
fi

echo "ACCOUNT_E2E_GREEN port=$PORT base=$BASE"
exit 0