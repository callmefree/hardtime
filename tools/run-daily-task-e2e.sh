#!/usr/bin/env bash
# 第 290 轮（Slice 5）：每日任务 + 活跃度的隔离服端到端回归。
# 为什么单独起服：探针会真领日常、改存档（hyd 落盘），直接打共享服会污染
# server/data/world.json。这里 cp 一份到 /workspace/.tmp/ 再注入夹具后跑。
# 用法：bash tools/run-daily-task-e2e.sh   （退出码 = 探针退出码）
set -uo pipefail
cd "$(dirname "$0")/.." || exit 1
PORT="${DAILY_E2E_PORT:-9117}"
BASE="${DAILY_E2E_DIR:-/workspace/.tmp/daily-task-e2e}"
rm -rf "$BASE"; mkdir -p "$BASE" || exit 1
cp server/data/world.json "$BASE/world.json" || exit 1
# P6-2：官方 1.0.486 把 TH009 标成隐藏日常（lv=99999999），不再上线。
# 从当前 TaskData 里现挑一条上线且非 TH001 的日常做「第二条」样本，不写死 id。
CLAMT2="${CLAIM_TASK2:-$(node -e '
const fs=require("fs");const S=String.fromCharCode(96);
const t=fs.readFileSync("server/data/config/TaskData.txt","utf8").replace(/\r/g,"").split("\n").filter(l=>l.trim());
const h=t[0].split(S).map(s=>s.trim());
const rows=t.slice(2).map(l=>{const c=l.split(S);const o={};h.forEach((k,i)=>o[k]=c[i]??"");return o;});
const ids=rows.filter(r=>String(r.type)==="3"&&Number(r.lv)<99999999).sort((a,b)=>Number(a.order)-Number(b.order)).map(r=>String(r.id)).filter(id=>id!=="TH001");
process.stdout.write(ids[0]||"TH002");
')}"
WORLD="$BASE/world.json" CLAIM_TASK2="$CLAMT2" node tools/seed-daily-task.mjs || exit 1
# PROTO_DIR=hot 必须显式给（同 F-s4：不带它服务端用旧表编码，探针按热更表解码会解不出来）。
PORT="$PORT" PROTO_DIR=hot WORLD_FILE="$BASE/world.json" TRAFFIC_LOG="$BASE/traffic.jsonl" node server/src/index.ts >"$BASE/server.log" 2>&1 &
SRV=$!
cleanup() { kill "$SRV" 2>/dev/null; wait "$SRV" 2>/dev/null; }
trap cleanup EXIT
ready=0
for _ in $(seq 1 60); do
  if node -e "const s=require('node:net').connect($PORT,'127.0.0.1');s.on('connect',()=>{s.destroy();process.exit(0)});s.on('error',()=>process.exit(1))" 2>/dev/null; then ready=1; break; fi
  sleep 0.25
done
if [ "$ready" != "1" ]; then echo "FAIL daily-task-e2e: 服务未在 15s 内监听 $PORT"; tail -20 "$BASE/server.log"; exit 1; fi
PORT="$PORT" WORLD="$BASE/world.json" CLAIM_TASK2="$CLAMT2" node tools/check-daily-task.mjs
rc=$?
grep -E "DAILY (CLAIM|PROGRESS)" "$BASE/server.log" | head -20
exit "$rc"