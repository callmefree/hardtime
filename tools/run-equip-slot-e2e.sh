#!/usr/bin/env bash
# 第 225 轮：装备穿/脱格子号回归（C2S_52 / C2S_51）的真实端到端分支。
# 为什么单独起服：e2e 会真改存档（穿上/换下/脱下），直接打共享 HOT 服会污染 server/data/world.json（F13②）。
# 用法：bash tools/run-equip-slot-e2e.sh   （退出码 = 探针退出码）
set -uo pipefail
cd "$(dirname "$0")/.." || exit 1
PORT="${EQUIP_E2E_PORT:-9111}"
BASE="${EQUIP_E2E_DIR:-/workspace/.tmp/equip-slot-e2e}"
rm -rf "$BASE"; mkdir -p "$BASE" || exit 1
cp server/data/world.json "$BASE/world.json" || exit 1
PORT="$PORT" WORLD_FILE="$BASE/world.json" TRAFFIC_LOG="$BASE/traffic.jsonl" node server/src/index.ts >"$BASE/server.log" 2>&1 &
SRV=$!
cleanup() { kill "$SRV" 2>/dev/null; wait "$SRV" 2>/dev/null; }
trap cleanup EXIT
ready=0
for _ in $(seq 1 60); do
  if node -e "const s=require('node:net').connect($PORT,'127.0.0.1');s.on('connect',()=>{s.destroy();process.exit(0)});s.on('error',()=>process.exit(1))" 2>/dev/null; then ready=1; break; fi
  sleep 0.25
done
if [ "$ready" != "1" ]; then echo "FAIL equip-slot-e2e: 服务未在 15s 内监听 $PORT"; tail -20 "$BASE/server.log"; exit 1; fi
PORT="$PORT" WORLD="$BASE/world.json" node tools/check-equip-slot.mjs
rc=$?
exit "$rc"
