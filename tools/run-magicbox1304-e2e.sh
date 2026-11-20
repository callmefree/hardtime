#!/usr/bin/env bash
# 第 226 轮：1304（魔盒清腐化）的真实端到端分支。
# 为什么单独起服：1304 会真扣精华道具 + 删 ItemRecord.fuhua + world.save()，直接打共享 HOT 服会污染 server/data/world.json（F13②）。
# 夹具：往副本里塞一条带腐化的装备（u-e2e-1304）+ 2 个精华 I0030104（u-e2e-1304-jh），见 tools/seed-magicbox1304-e2e.mjs。
# 用法：bash tools/run-magicbox1304-e2e.sh   （退出码 = 探针退出码）
set -uo pipefail
cd "$(dirname "$0")/.." || exit 1
PORT="${MB1304_E2E_PORT:-9114}"
BASE="${MB1304_E2E_DIR:-/workspace/.tmp/magicbox1304-e2e}"
rm -rf "$BASE"; mkdir -p "$BASE" || exit 1
cp server/data/world.json "$BASE/world.json" || exit 1
SEED=$(node tools/seed-magicbox1304-e2e.mjs "$BASE/world.json" 2>&1) || { echo "FAIL magicbox1304-e2e: seed 失败"; echo "$SEED"; exit 1; }
echo "$SEED"
# PROTO_DIR=hot 必须给：1304 的 req 类型只在热更表里（旧表缺 IdMsg 映射会让探针编码空 body）。
PORT="$PORT" PROTO_DIR=hot WORLD_FILE="$BASE/world.json" TRAFFIC_LOG="$BASE/traffic.jsonl" node server/src/index.ts >"$BASE/server.log" 2>&1 &
SRV=$!
cleanup() { kill "$SRV" 2>/dev/null; wait "$SRV" 2>/dev/null; }
trap cleanup EXIT
ready=0
for _ in $(seq 1 60); do
  if node -e "const s=require('node:net').connect($PORT,'127.0.0.1');s.on('connect',()=>{s.destroy();process.exit(0)});s.on('error',()=>process.exit(1))" 2>/dev/null; then ready=1; break; fi
  sleep 0.25
done
if [ "$ready" != "1" ]; then echo "FAIL magicbox1304-e2e: 服务未在 15s 内监听 $PORT"; tail -20 "$BASE/server.log"; exit 1; fi
PORT="$PORT" WORLD="$BASE/world.json" node tools/check-magicbox-1304.mjs
rc=$?
if [ "$rc" != "0" ]; then echo '--- server.log tail ---'; tail -20 "$BASE/server.log"; fi
exit "$rc"
