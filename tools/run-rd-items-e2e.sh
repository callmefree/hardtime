#!/usr/bin/env bash
# 第 232 轮：真机验收「可自动项」15 条端到端回归（tools/realdevice/rd-items.mjs）。
# 为什么要单独起服（F13②/F13③）：这 15 项会真扣代金券/源晶、真写充值台账、推进年兽捐献与
# 战备/追赶领取、改签到台账；直接打共享 HOT 服会把 server/data/world.json 推到不可复验状态。
# 干净副本即可全绿：用例自己用 GM C2S_9 造数（addItem/bsAdd/zqtReset/zgzlReset），无需预置。
# 流程：复制存档 → RD_GM=1 独立端口起服 → rd-items 15 项 → 解析 RD_SUMMARY → 杀服。
# 用法：bash tools/run-rd-items-e2e.sh   （RD_ITEMS_E2E_PORT 可覆盖端口）
set -uo pipefail
cd "$(dirname "$0")/.." || exit 1
PORT="${RD_ITEMS_E2E_PORT:-9119}"
BASE="${RD_ITEMS_E2E_DIR:-/workspace/.tmp/rd-items-e2e}"
rm -rf "$BASE"; mkdir -p "$BASE" || exit 1
cp server/data/world.json "$BASE/world.json" || exit 1
# RD_GM=1 只影响登录载荷 gm 字段（生产默认 0）；用例依赖客户端同款 GM 造数通道。
PORT="$PORT" SYSOPEN_BYPASS=1 PROTO_DIR=hot WORLD_FILE="$BASE/world.json" RD_GM=1 \
  TRAFFIC_LOG="$BASE/traffic.jsonl" node server/src/index.ts >"$BASE/server.log" 2>&1 &
SRV=$!
cleanup() { kill "$SRV" 2>/dev/null; wait "$SRV" 2>/dev/null; }
trap cleanup EXIT
ready=0
for _ in $(seq 1 60); do
  if node -e "const s=require('node:net').connect($PORT,'127.0.0.1');s.on('connect',()=>{s.destroy();process.exit(0)});s.on('error',()=>process.exit(1))" 2>/dev/null; then ready=1; break; fi
  sleep 0.25
done
if [ "$ready" != "1" ]; then echo "FAIL rd-items-e2e: 服务未在 15s 内监听 $PORT"; tail -20 "$BASE/server.log"; exit 1; fi
OUT="$BASE/rd-items.log"
PORT="$PORT" SYSOPEN_BYPASS=1 HOST=127.0.0.1 PROTO_DIR=hot WORLD_FILE="$BASE/world.json" \
  TRAFFIC_LOG="$BASE/traffic.jsonl" SERVER_LOG="$BASE/server.log" \
  node tools/realdevice/rd-items.mjs >"$OUT" 2>&1
RC=$?
tail -60 "$OUT"
# 双保险：即使退出码被外层吞掉，也必须看到 fail=0，且 SKIP 只允许白名单内的 3A.8。
LINE=$(grep -E "^RD_SUMMARY " "$OUT" | tail -1)
echo "RD_ITEMS_RESULT $LINE rc=$RC"
case "$LINE" in *"fail=0"*) ;; *) echo "FAIL rd-items-e2e: $LINE"; exit 1;; esac
# 第 236 轮：3A.8（竞技场战报 642）在无真实 battleId 生产方时是诚实 SKIP，其余项一律不许 SKIP。
SKIPS=$(grep -E "^RD_ITEM .* SKIP" "$OUT" | awk '{print $2}' | tr "\n" ",")
BAD=""
for id in $(echo "$SKIPS" | tr "," " "); do case "$id" in 3A.8) ;; *) BAD="$BAD $id";; esac; done
if [ -n "$BAD" ]; then echo "FAIL rd-items-e2e: 非白名单项被 SKIP:$BAD"; exit 1; fi
# 白名单只豁免「有真实占位行但无真战报」这一种 SKIP。若 966 整体坏掉（不回帧、回空 singleLog、
# 或回的行没有 aclog-empty 占位），3A.8 会以「966 无战报行」为由 SKIP —— 那是缺陷不是诚实跳过，
# 必须判红，否则白名单连 966 的回归一起豁免了。
if echo "$SKIPS" | tr "," "\n" | grep -qx "3A.8"; then
  BLOCK=$(awk '/^RD_ITEM 3A\.8 /{f=1;print;next} /^RD_ITEM /{f=0} f' "$OUT")
  if ! printf '%s' "$BLOCK" | grep -q "aclog-empty"; then
    echo "FAIL rd-items-e2e: 3A.8 的 SKIP 缺少 966 占位行证据（966 可能整体坏掉），拒绝豁免"
    printf '%s\n' "$BLOCK" | head -8
    exit 1
  fi
fi
exit "$RC"