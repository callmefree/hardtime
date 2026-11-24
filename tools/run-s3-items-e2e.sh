#!/usr/bin/env bash
# 第 287 轮（Slice 3）：背包 / 穿脱 / 邮件领取 / 商店购买 的隔离服端到端回归。
# 为什么单独起服：探针会真改存档（穿脱装备、领邮件、花钱买东西），直接打共享 HOT 服会污染
# server/data/world.json（同 F13②）。这里 cp 一份到 /workspace/.tmp/ 再注入夹具后跑。
# 用法：bash tools/run-s3-items-e2e.sh   （退出码 = 探针退出码）
set -uo pipefail
cd "$(dirname "$0")/.." || exit 1
PORT="${S3_E2E_PORT:-9113}"
BASE="${S3_E2E_DIR:-/workspace/.tmp/s3-items-e2e}"
rm -rf "$BASE"; mkdir -p "$BASE" || exit 1
cp server/data/world.json "$BASE/world.json" || exit 1
WORLD="$BASE/world.json" node tools/seed-s3-items.mjs || exit 1
PORT="$PORT" WORLD_FILE="$BASE/world.json" TRAFFIC_LOG="$BASE/traffic.jsonl" node server/src/index.ts >"$BASE/server.log" 2>&1 &
SRV=$!
cleanup() { kill "$SRV" 2>/dev/null; wait "$SRV" 2>/dev/null; }
trap cleanup EXIT
ready=0
for _ in $(seq 1 60); do
  if node -e "const s=require('node:net').connect($PORT,'127.0.0.1');s.on('connect',()=>{s.destroy();process.exit(0)});s.on('error',()=>process.exit(1))" 2>/dev/null; then ready=1; break; fi
  sleep 0.25
done
if [ "$ready" != "1" ]; then echo "FAIL s3-items-e2e: 服务未在 15s 内监听 $PORT"; tail -20 "$BASE/server.log"; exit 1; fi
PORT="$PORT" WORLD="$BASE/world.json" node tools/check-s3-items.mjs
rc=$?
sed -n "1,80p" "$BASE/server.log" | grep -E "MAIL|EQUIP|SHOP|SAVEFIX" | head -20
exit "$rc"