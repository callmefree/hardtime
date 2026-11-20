#!/usr/bin/env bash
# 第 228 轮：聊天历史去伪造端到端回归（C2S_264 帮派频道历史 / C2S_356 世界频道历史）。
# 为什么要单独起服（F13②/F13③）：e2e 会真发世界频道消息，消息会进本进程历史环并可能改动聊天相关状态；
# 直接打共享 HOT 服会污染 server/data/world.json 的聊天/好友台账，后续审计与全量验收都会漂。
# 流程：复制存档 → 独立端口起服 → 探针 → 杀服。
# 用法：bash tools/run-chathist-e2e.sh   （退出码 = 探针退出码；CHATHIST_E2E_PORT 可覆盖端口）
set -uo pipefail
cd "$(dirname "$0")/.." || exit 1
PORT="${CHATHIST_E2E_PORT:-9115}"
BASE="${CHATHIST_E2E_DIR:-/workspace/.tmp/chathist-e2e}"
rm -rf "$BASE"; mkdir -p "$BASE" || exit 1
cp server/data/world.json "$BASE/world.json" || exit 1
# 必须与验收 HOT 服同表（proto/hot）：264/356 的 resp 类型只在 hot 表里有 PushMessageResps 全字段。
PORT="$PORT" PROTO_DIR=hot WORLD_FILE="$BASE/world.json" TRAFFIC_LOG="$BASE/traffic.jsonl" node server/src/index.ts >"$BASE/server.log" 2>&1 &
SRV=$!
cleanup() { kill "$SRV" 2>/dev/null; wait "$SRV" 2>/dev/null; }
trap cleanup EXIT
ready=0
for _ in $(seq 1 60); do
  if node -e "const s=require('node:net').connect($PORT,'127.0.0.1');s.on('connect',()=>{s.destroy();process.exit(0)});s.on('error',()=>process.exit(1))" 2>/dev/null; then ready=1; break; fi
  sleep 0.25
done
if [ "$ready" != "1" ]; then echo "FAIL chathist-e2e: 服务未在 15s 内监听 $PORT"; tail -20 "$BASE/server.log"; exit 1; fi
PORT="$PORT" WORLD="$BASE/world.json" PROTO_DIR=hot CHATHIST_E2E=1 node tools/check-chathist.mjs
rc=$?
exit "$rc"
