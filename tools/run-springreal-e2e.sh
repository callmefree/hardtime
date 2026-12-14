#!/usr/bin/env bash
# 第 228 轮：回归兑换(1340/1341) + 巅峰榜(2042/2044/2046/2047) 的隔离 e2e。
# 探针会真买真领（改存档），所以复制一份 world.json 到 /workspace/.tmp/ 再起独立服。
set -uo pipefail
cd "$(dirname "$0")/.." || exit 1
PORT=${SPRINGREAL_E2E_PORT:-9118}
DIR=${SPRINGREAL_E2E_DIR:-/workspace/.tmp/springreal-e2e}
mkdir -p "$DIR" || exit 1
cp server/data/world.json "$DIR/world.json" || exit 1
node tools/seed-springreal-e2e.mjs "$DIR/world.json" || exit 1
PROTO_DIR=hot SYSOPEN_BYPASS=1 PORT=$PORT WORLD_FILE="$DIR/world.json" TRAFFIC_LOG="$DIR/traffic.jsonl" \
  node server/src/index.ts > "$DIR/server.log" 2>&1 &
SRV=$!
trap 'kill $SRV 2>/dev/null' EXIT
for _ in $(seq 1 80); do
  node -e "const n=require('net');const s=n.connect($PORT,'127.0.0.1');s.on('connect',()=>{s.destroy();process.exit(0)});s.on('error',()=>process.exit(1))" && break
  sleep 0.25
done
SPRINGREAL_E2E=1 PORT=$PORT WORLD_FILE="$DIR/world.json" PROTO_DIR=hot node tools/check-springreal.mjs
exit $?