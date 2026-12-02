#!/usr/bin/env bash
# v0.1 S2 门禁：隔离服（9355）+ 隔离存档，验证 ALLOW_ACC / enterRole 归属 / 新号跳剧情 / 离线 CDN。
# 用法：bash tools/run-v01-guards-e2e.sh
set -uo pipefail
cd "$(dirname "$0")/.." || exit 1

PORT="${V01_GUARDS_PORT:-9355}"
BASE="${V01_GUARDS_DIR:-/workspace/.tmp/v01-guards}"
mkdir -p "$BASE" || exit 1
cp server/data/world.json "$BASE/world.json" || { echo "FAIL v01-guards: 无法复制 world.json"; exit 1; }
rm -f "$BASE/server.log" "$BASE/off"

cleanup() {
  if [ -n "${SRV_PID:-}" ] && kill -0 "$SRV_PID" 2>/dev/null; then
    kill "$SRV_PID" 2>/dev/null
    for _ in $(seq 1 20); do kill -0 "$SRV_PID" 2>/dev/null || break; sleep 0.1; done
  fi
}
trap cleanup EXIT

PORT="$PORT" PROTO_DIR=hot WORLD_FILE="$BASE/world.json" \
  ALLOW_ACC=test1 ALLOW_GM=0 NEW_ROLE_SKIP_PLOT=1 TRAFFIC_LOG=off RES_PROXY_NO_UPSTREAM=1 \
  node server/src/index.ts > "$BASE/server.log" 2>&1 &
SRV_PID=$!
for _ in $(seq 1 150); do
  grep -q "listening 0.0.0.0:$PORT" "$BASE/server.log" 2>/dev/null && break
  kill -0 "$SRV_PID" 2>/dev/null || { echo "FAIL v01-guards: 服务端启动失败"; tail -12 "$BASE/server.log"; exit 1; }
  sleep 0.2
done
if ! grep -q "listening 0.0.0.0:$PORT" "$BASE/server.log"; then
  echo "FAIL v01-guards: 等不到 :$PORT 监听"; tail -12 "$BASE/server.log"; exit 1
fi

PORT="$PORT" HOST=127.0.0.1 WORLD_FILE="$BASE/world.json" \
  node tools/check-v01-guards.mjs 2>&1 | tee "$BASE/probe.log"
rc=${PIPESTATUS[0]}
if [ "$rc" -ne 0 ]; then
  echo "FAIL v01-guards-e2e (rc=$rc) server.log=$BASE/server.log"
  grep -E "auth deny|enter role|404 offline|NEW ROLE" "$BASE/server.log" | tail -20
  exit 1
fi

echo "V01_GUARDS_GREEN port=$PORT base=$BASE"
exit 0
