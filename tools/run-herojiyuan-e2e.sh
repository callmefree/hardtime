#!/usr/bin/env bash
# 第 228 轮：英雄纪元 1549/1550/1551/1552/1553 的隔离开放式 e2e。
# 为什么必须独立起服：探针要真抽蛋、真兑换（GM 加币 → 消耗 → 校验台账），
# 会污染 server/data/world.json；这里复制一份存档到 /workspace/.tmp/ 下再跑。
set -uo pipefail
cd "$(dirname "$0")/.." || exit 1
PORT=${HJY_E2E_PORT:-9117}
DIR=${HJY_E2E_DIR:-/workspace/.tmp/herojiyuan-e2e}
mkdir -p "$DIR" || exit 1
cp server/data/world.json "$DIR/world.json" || exit 1
TRAFFIC_LOG="$DIR/traffic.jsonl"
PROTO_DIR=hot PORT=$PORT WORLD_FILE="$DIR/world.json" TRAFFIC_LOG=$TRAFFIC_LOG \
  node server/src/index.ts > "$DIR/server.log" 2>&1 &
SRV=$!
trap 'kill $SRV 2>/dev/null' EXIT
for _ in $(seq 1 80); do
  node -e "const n=require('net');const s=n.connect($PORT,'127.0.0.1');s.on('connect',()=>{s.destroy();process.exit(0)});s.on('error',()=>process.exit(1))" && break
  sleep 0.25
done
HJY_E2E=1 PORT=$PORT WORLD_FILE="$DIR/world.json" PROTO_DIR=hot node tools/check-herojiyuan.mjs
RC=$?
exit $RC