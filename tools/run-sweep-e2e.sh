#!/usr/bin/env bash
# tools/run-sweep-e2e.sh — 第228轮 C2S_314 扫荡 e2e：复制存档到 /workspace/.tmp、独立端口起服、跑探针、收尾杀服。
# 纪律：绝不写回 server/data/world.json；TRAFFIC_LOG 必须指文件；PROTO_DIR=hot 必给（314 的 IdMsg 两表一致，但 202/315 字段按 hot 解）。
set -uo pipefail
cd "$(dirname "$0")/.."
TMP=/workspace/.tmp/sweep-e2e
PORT=${SWEEP_E2E_PORT:-9119}
rm -rf "$TMP"; mkdir -p "$TMP"
cp server/data/world.json "$TMP/world.json"
PROTO_DIR=hot PORT="$PORT" WORLD_FILE="$TMP/world.json" TRAFFIC_LOG="$TMP/traffic.jsonl" node server/src/index.ts > "$TMP/server.log" 2>&1 &
SRV=$!
trap 'kill $SRV 2>/dev/null' EXIT
P="$PORT" node -e "const net=require('net');let n=0;const t=()=>{const s=net.connect(Number(process.env.P),'127.0.0.1');s.on('connect',()=>{s.destroy();process.exit(0)});s.on('error',()=>{s.destroy();if(++n>60)process.exit(1);setTimeout(t,250)})};t()" || { echo 'FAIL sweep e2e (server not listening)'; tail -20 "$TMP/server.log"; exit 1; }
SWEEP_E2E=1 PORT="$PORT" PROTO_DIR=hot WORLD_FILE="$TMP/world.json" node tools/check-sweep.mjs
RC=$?
if [ $RC -ne 0 ]; then echo '--- server.log tail ---'; tail -30 "$TMP/server.log"; fi
exit $RC