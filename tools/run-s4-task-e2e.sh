#!/usr/bin/env bash
# 第 288 轮（Slice 4）：任务接取 / 进度 / 提交 / 发奖 / 升级 的隔离服端到端回归。
# 为什么单独起服：探针会真改存档（接任务、交物品、发经验升级），直接打共享服会污染
# server/data/world.json（同 F13②）。这里 cp 一份到 /workspace/.tmp/ 再注入夹具后跑。
# 用法：bash tools/run-s4-task-e2e.sh   （退出码 = 探针退出码）
set -uo pipefail
cd "$(dirname "$0")/.." || exit 1
PORT="${S4_E2E_PORT:-9114}"
BASE="${S4_E2E_DIR:-/workspace/.tmp/s4-task-e2e}"
rm -rf "$BASE"; mkdir -p "$BASE" || exit 1
cp server/data/world.json "$BASE/world.json" || exit 1
WORLD="$BASE/world.json" node tools/seed-s4-task.mjs || exit 1
# PROTO_DIR=hot 必须显式给：不带它服务端会用旧表 proto/gamepb.proto 编码，
# 而客户端与探针都按热更表 proto/hot 解码 —— S2C_4 这类大消息会直接解不出来
# （实测：LoginPlayerExtendRes 解到 Accepttask 内层就 index out of range）。
PORT="$PORT" PROTO_DIR=hot WORLD_FILE="$BASE/world.json" TRAFFIC_LOG="$BASE/traffic.jsonl" node server/src/index.ts >"$BASE/server.log" 2>&1 &
SRV=$!
cleanup() { kill "$SRV" 2>/dev/null; wait "$SRV" 2>/dev/null; }
trap cleanup EXIT
ready=0
for _ in $(seq 1 60); do
  if node -e "const s=require('node:net').connect($PORT,'127.0.0.1');s.on('connect',()=>{s.destroy();process.exit(0)});s.on('error',()=>process.exit(1))" 2>/dev/null; then ready=1; break; fi
  sleep 0.25
done
if [ "$ready" != "1" ]; then echo "FAIL s4-task-e2e: 服务未在 15s 内监听 $PORT"; tail -20 "$BASE/server.log"; exit 1; fi
PORT="$PORT" WORLD="$BASE/world.json" node tools/check-s4-task.mjs
rc=$?
grep -E "TASK (ACCEPT|AUTOTAKE|SUBMIT|PROGRESS|READY)" "$BASE/server.log" | head -20
exit "$rc"