#!/usr/bin/env bash
# r364 Batch 18K 门禁：隔离端口新号登录，S2C_1 AuthPlayer.items 按槽位展开（选角页穿新兵套装）。
# 用法：bash tools/run-b18k-login-items-e2e.sh
# 产物：/workspace/.tmp/b18k/login-items/{world.json,server.log,probe.log}
set -uo pipefail
cd "$(dirname "$0")/.." || exit 1

PORT="${B18K_PORT:-9367}"
BASE="${B18K_DIR:-/workspace/.tmp/b18k/login-items}"
mkdir -p "$BASE" || exit 1
cp server/data/world.json "$BASE/world.json" || { echo "FAIL b18k: 无法复制 world.json"; exit 1; }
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
  ALLOW_TICKETLESS_LOGIN=1 \
  node server/src/index.ts > "$BASE/server.log" 2>&1 &
SRV_PID=$!
for _ in $(seq 1 150); do
  grep -q "listening 0.0.0.0:$PORT" "$BASE/server.log" 2>/dev/null && break
  kill -0 "$SRV_PID" 2>/dev/null || { echo "FAIL b18k: 服务端启动失败"; tail -12 "$BASE/server.log"; exit 1; }
  sleep 0.2
done
if ! grep -q "listening 0.0.0.0:$PORT" "$BASE/server.log"; then
  echo "FAIL b18k: 等不到 :$PORT 监听"; tail -12 "$BASE/server.log"; exit 1
fi

PORT="$PORT" HOST=127.0.0.1 WORLD_FILE="$BASE/world.json" \
  node tools/check-b18k-login-items.mjs 2>&1 | tee "$BASE/probe.log"
rc=${PIPESTATUS[0]}
if [ "$rc" -ne 0 ]; then
  echo "FAIL b18k (rc=$rc) server.log=$BASE/server.log"
  tail -20 "$BASE/server.log"
  exit 1
fi

echo "B18K_LOGIN_ITEMS_GREEN port=$PORT base=$BASE"
exit 0