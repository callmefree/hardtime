#!/usr/bin/env bash
# 第 225 轮：slot_sync 的真实端到端分支（登录全量 S2C_8 坐标 + 用道具 S2C_10 增量帧）。
# 为什么单独起服：e2e 会真用掉一件道具，直接打共享 HOT 服会消耗 server/data/world.json
# 并让重复跑出现计数漂移（F13②）。这里复制一份存档、起独立端口、跑完即杀。
# 用法：bash tools/run-slot-sync-e2e.sh   （退出码 = 探针退出码）
set -uo pipefail
cd "$(dirname "$0")/.." || exit 1
PORT="${SLOT_E2E_PORT:-9110}"
BASE="${SLOT_E2E_DIR:-/workspace/.tmp/slot-sync-e2e}"
rm -rf "$BASE"; mkdir -p "$BASE" || exit 1
cp server/data/world.json "$BASE/world.json" || exit 1
HOT_TRAFFIC="$BASE/traffic.jsonl"
PORT="$PORT" WORLD_FILE="$BASE/world.json" TRAFFIC_LOG="$HOT_TRAFFIC" node server/src/index.ts >"$BASE/server.log" 2>&1 &
SRV=$!
cleanup() { kill "$SRV" 2>/dev/null; wait "$SRV" 2>/dev/null; }
trap cleanup EXIT
ready=0
for _ in $(seq 1 60); do
  if node -e "const s=require('node:net').connect($PORT,'127.0.0.1');s.on('connect',()=>{s.destroy();process.exit(0)});s.on('error',()=>process.exit(1))" 2>/dev/null; then ready=1; break; fi
  sleep 0.25
done
if [ "$ready" != "1" ]; then echo "FAIL slot-sync-e2e: 服务未在 15s 内监听 $PORT"; tail -20 "$BASE/server.log"; exit 1; fi
PORT="$PORT" WORLD="$BASE/world.json" SLOT_SYNC_E2E=1 node tools/check-slot-sync.mjs
rc=$?
exit "$rc"