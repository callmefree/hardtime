#!/usr/bin/env bash
# 第 228 轮：748 年兽捐献端到端回归（真扣 juanXianCost、真发 juanXianReward、746 donate 同口径）。
# 为什么要单独起服（F13②/F13③）：e2e 会真扣背包材料并推进 p.spring.nianDonate，
# 直接打共享 HOT 服会把捐献进度永久写到 server/data/world.json（满 100 后其它轮次无法复验）。
# 流程：复制存档 → 独立端口起服 → 探针（用 GM C2S_9 在副本上补料）→ 杀服。
# 用法：bash tools/run-spring-donate-e2e.sh   （退出码 = 探针退出码；SPRING_DONATE_E2E_PORT 可覆盖端口）
set -uo pipefail
cd "$(dirname "$0")/.." || exit 1
PORT="${SPRING_DONATE_E2E_PORT:-9116}"
BASE="${SPRING_DONATE_E2E_DIR:-/workspace/.tmp/spring-donate-e2e}"
rm -rf "$BASE"; mkdir -p "$BASE" || exit 1
cp server/data/world.json "$BASE/world.json" || exit 1
# 起服前把捐献材料与进度写成已知初值（F13②）：GM addItem 不落盘，磁盘基线读不到。
WORLD="$BASE/world.json" node tools/seed-spring-donate-e2e.mjs || exit 1
# 必须与验收 HOT 服同表（proto/hot）：746/748 的 resp 类型 IntMsg 在两表都有，但客户端契约按 hot 口径验。
PORT="$PORT" SYSOPEN_BYPASS=1 PROTO_DIR=hot WORLD_FILE="$BASE/world.json" TRAFFIC_LOG="$BASE/traffic.jsonl" node server/src/index.ts >"$BASE/server.log" 2>&1 &
SRV=$!
cleanup() { kill "$SRV" 2>/dev/null; wait "$SRV" 2>/dev/null; }
trap cleanup EXIT
ready=0
for _ in $(seq 1 60); do
  if node -e "const s=require('node:net').connect($PORT,'127.0.0.1');s.on('connect',()=>{s.destroy();process.exit(0)});s.on('error',()=>process.exit(1))" 2>/dev/null; then ready=1; break; fi
  sleep 0.25
done
if [ "$ready" != "1" ]; then echo "FAIL spring-donate-e2e: 服务未在 15s 内监听 $PORT"; tail -20 "$BASE/server.log"; exit 1; fi
PORT="$PORT" WORLD="$BASE/world.json" PROTO_DIR=hot SPRING_DONATE_E2E=1 node tools/check-spring-donate.mjs
rc=$?
exit "$rc"
