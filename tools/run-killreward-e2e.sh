#!/usr/bin/env bash
# r316 Stage 1 收益口径门禁（常驻验收项）：隔离服 + 真杀两只怪，跑「经验/绑金」和「托管 406/407 同源」。
#
# 为什么单独起服：e2e 会用 GM 改 `pmwfpcy8646b` 的等级（lv1 → lv20）并临时穿一把 5000~9000 攻的武器
#   （只为把「数刀杀一只」压成「一刀」），共享 HOT 服上还有 35 个探针复用同一个号与同一份存档，
#   等级/装备被改会污染它们的语境（顺序相关假红），所以这里一律用独立端口 + world.json 副本。
#
# 判据（全绿打印 KILLREWARD_GREEN）：
#   ① --unit 21 项：expGain 与等级无关 / drops.json 全表 money==1 / 池子与 lootId 的 id 全在
#      ItemData∪EquipsData（同时是 Stage 2 的硬约束）/ 406 与击杀结算同源（静态）；
#   ② e2e：lv1 打 Mb1003001 得 12（旧公式 18）、lv20 打 Mb1003025 得 6（旧公式 2）、绑金恒 1、
#      S2C_406 文案 = `…@<tid>@10010,<exp>;10002,1`、S2C_407 的 logtj 累计等于同一次结算。
# 用法：
#   bash tools/run-killreward-e2e.sh
#   KILLREWARD_PORT=9332 bash tools/run-killreward-e2e.sh
set -uo pipefail
cd "$(dirname "$0")/.." || exit 1

PORT="${KILLREWARD_PORT:-9332}"
BASE="${KILLREWARD_DIR:-/workspace/.tmp/killreward-gate}"

mkdir -p "$BASE" || exit 1
cp server/data/world.json "$BASE/world.json" || { echo "FAIL killreward: 无法复制 world.json"; exit 1; }
rm -f "$BASE/server.log" "$BASE/unit.log" "$BASE/probe.log"

cleanup() {
  if [ -n "${SRV_PID:-}" ] && kill -0 "$SRV_PID" 2>/dev/null; then
    kill "$SRV_PID" 2>/dev/null
    for _ in $(seq 1 20); do kill -0 "$SRV_PID" 2>/dev/null || break; sleep 0.1; done
  fi
}
trap cleanup EXIT

echo "== unit: expGain / drops.json / 406 同源 =="
if ! node --experimental-strip-types tools/check-killreward.mjs --unit > "$BASE/unit.log" 2>&1; then
  tail -8 "$BASE/unit.log"
  echo "FAIL killreward-unit"; exit 1
fi
tail -2 "$BASE/unit.log"

echo "== e2e: :$PORT =="
PORT="$PORT" PROTO_DIR=hot WORLD_FILE="$BASE/world.json" TRAFFIC_LOG="$BASE/traffic.jsonl" \
  node server/src/index.ts > "$BASE/server.log" 2>&1 &
SRV_PID=$!
for _ in $(seq 1 150); do
  grep -q "listening 0.0.0.0:$PORT" "$BASE/server.log" 2>/dev/null && break
  kill -0 "$SRV_PID" 2>/dev/null || { echo "FAIL killreward: 服务端启动失败"; tail -8 "$BASE/server.log"; exit 1; }
  sleep 0.2
done
if ! grep -q "listening 0.0.0.0:$PORT" "$BASE/server.log"; then
  echo "FAIL killreward: 等不到 :$PORT 监听"; tail -8 "$BASE/server.log"; exit 1
fi

PORT="$PORT" HOST=127.0.0.1 node tools/check-killreward.mjs 2>&1 | tee "$BASE/probe.log"
rc=${PIPESTATUS[0]}
if [ "$rc" -ne 0 ]; then
  echo "FAIL killreward-e2e (rc=$rc)  server.log=$BASE/server.log"
  grep -E "DROP |LEVEL UP|TUOGUAN" "$BASE/server.log" | tail -12
  exit 1
fi

echo "KILLREWARD_GREEN port=$PORT base=$BASE"
exit 0
