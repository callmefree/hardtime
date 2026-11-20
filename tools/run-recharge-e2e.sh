#!/usr/bin/env bash
# 第 226 轮：充值族「本地模拟充值」端到端回归（C2S_476/477/1611/2131/2132/2137/2138）。
# 为什么要单独起服（F13②/F13③）：e2e 会真扣代金券、真发货币、真写 recharge 台账；
# 直接打共享 HOT 服会把 server/data/world.json 写成带订单的状态，后续审计与全量验收都会漂。
# 流程：复制存档 → seed（清空 recharge + 发 400 张 99999）→ 独立端口起服 → 探针 → 杀服。
# 用法：bash tools/run-recharge-e2e.sh   （退出码 = 探针退出码；RECHARGE_E2E_PORT 可覆盖端口）
set -uo pipefail
cd "$(dirname "$0")/.." || exit 1
PORT="${RECHARGE_E2E_PORT:-9112}"
BASE="${RECHARGE_E2E_DIR:-/workspace/.tmp/recharge-e2e}"
rm -rf "$BASE"; mkdir -p "$BASE" || exit 1
cp server/data/world.json "$BASE/world.json" || exit 1
node tools/seed-recharge-e2e.mjs "$BASE/world.json" || { echo "FAIL recharge-e2e: seed 失败"; exit 1; }
# 必须与验收 HOT 服同表（proto/hot）：充值族 1612/2131/2133/2134/2136/2138 只在热更表存在，
# 且旧表编码的 S2C_4 与探针使用的 hot proto 不匹配（会误判成「解码失败」）。
PORT="$PORT" PROTO_DIR=hot WORLD_FILE="$BASE/world.json" TRAFFIC_LOG="$BASE/traffic.jsonl" node server/src/index.ts >"$BASE/server.log" 2>&1 &
SRV=$!
cleanup() { kill "$SRV" 2>/dev/null; wait "$SRV" 2>/dev/null; }
trap cleanup EXIT
ready=0
for _ in $(seq 1 60); do
  if node -e "const s=require('node:net').connect($PORT,'127.0.0.1');s.on('connect',()=>{s.destroy();process.exit(0)});s.on('error',()=>process.exit(1))" 2>/dev/null; then ready=1; break; fi
  sleep 0.25
done
if [ "$ready" != "1" ]; then echo "FAIL recharge-e2e: 服务未在 15s 内监听 $PORT"; tail -20 "$BASE/server.log"; exit 1; fi
PORT="$PORT" WORLD="$BASE/world.json" node tools/check-recharge-e2e.mjs
rc=$?
exit "$rc"
