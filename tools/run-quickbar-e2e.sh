#!/usr/bin/env bash
# tools/run-quickbar-e2e.sh — 第228轮 C2S_188 快捷技能栏 e2e：复制存档、独立端口起服、跑探针、收尾杀服。
set -uo pipefail
cd "$(dirname "$0")/.."
TMP=/workspace/.tmp/quickbar-e2e
PORT=${QUICKBAR_E2E_PORT:-9120}
rm -rf "$TMP"; mkdir -p "$TMP"
cp server/data/world.json "$TMP/world.json"
PROTO_DIR=hot PORT="$PORT" WORLD_FILE="$TMP/world.json" TRAFFIC_LOG="$TMP/traffic.jsonl" node server/src/index.ts > "$TMP/server.log" 2>&1 &
SRV=$!
trap 'kill $SRV 2>/dev/null' EXIT
P="$PORT" node -e "const net=require('net');let n=0;const t=()=>{const s=net.connect(Number(process.env.P),'127.0.0.1');s.on('connect',()=>{s.destroy();process.exit(0)});s.on('error',()=>{s.destroy();if(++n>60)process.exit(1);setTimeout(t,250)})};t()" || { echo 'FAIL quickbar e2e (server not listening)'; tail -20 "$TMP/server.log"; exit 1; }
QUICKBAR_E2E=1 PORT="$PORT" PROTO_DIR=hot WORLD_FILE="$TMP/world.json" node tools/check-quickbar.mjs
RC=$?
if [ $RC -ne 0 ]; then echo '--- server.log tail ---'; tail -30 "$TMP/server.log"; fi
exit $RC