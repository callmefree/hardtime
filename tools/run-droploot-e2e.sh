#!/usr/bin/env bash
# r316 Stage 2 掉落链路门禁（常驻验收项）：隔离服 + 真杀怪，跑「官服实测掉落池 → S2C_18 → 拾取 S2C_10
# （装备实例字段全套、不堆叠）→ S2C_90 藏品卡增量 → 托管 406/407 同源」。
#
# 为什么单独起服：e2e 用 GM 改 `pmwfpcy8646b` 等级/装备，且共享 HOT 服上有 35 个探针复用同一存档，
#   掉落率统计需要干净的击杀序列 —— 一律独立端口 + world.json 副本（与 run-killreward-e2e.sh 同模式）。
#
# 判据（全绿打印 DROPLOOT_GREEN）：
#   ① --unit 36 项：官服精确池（0.28~0.42 带宽 / count 恒 1 / money 恒 1 / id 合法）+ tier 外推池
#      + lootId 尾缀映射 + default 收敛 + MC 12 万杀带宽 + 装备实例掷属性（六槽位官服校准）；
#   ② e2e：真杀 Mb1003001 ≥12 次，S2C_18 掉落 ⊆ 官服 20 件族、money 恒 1、406 同源；
#      拾取入包 S2C_10 装备实例（itemLv=怪lv、main/specific/app、zhanli、28 键无缺字段、不堆叠）；
#      藏品卡拾取 → S2C_90 数量增量。
# 用法：
#   bash tools/run-droploot-e2e.sh
#   DROPLOOT_PORT=9338 bash tools/run-droploot-e2e.sh
set -uo pipefail
cd "$(dirname "$0")/.." || exit 1

PORT="${DROPLOOT_PORT:-9338}"
BASE="${DROPLOOT_DIR:-/workspace/.tmp/droploot-gate}"

mkdir -p "$BASE" || exit 1
cp server/data/world.json "$BASE/world.json" || { echo "FAIL droploot: 无法复制 world.json"; exit 1; }
rm -f "$BASE/server.log" "$BASE/unit.log" "$BASE/probe.log"

cleanup() {
  if [ -n "${SRV_PID:-}" ] && kill -0 "$SRV_PID" 2>/dev/null; then
    kill "$SRV_PID" 2>/dev/null
    for _ in $(seq 1 20); do kill -0 "$SRV_PID" 2>/dev/null || break; sleep 0.1; done
  fi
}
trap cleanup EXIT

echo "== unit: drops 池 / MC 带宽 / 装备实例 =="
if ! node --experimental-strip-types tools/check-droploot.mjs --unit > "$BASE/unit.log" 2>&1; then
  tail -8 "$BASE/unit.log"
  echo "FAIL droploot-unit"; exit 1
fi
tail -2 "$BASE/unit.log"

echo "== e2e: :$PORT =="
PORT="$PORT" PROTO_DIR=hot WORLD_FILE="$BASE/world.json" TRAFFIC_LOG="$BASE/traffic.jsonl" \
  node server/src/index.ts > "$BASE/server.log" 2>&1 &
SRV_PID=$!
for _ in $(seq 1 150); do
  grep -q "listening 0.0.0.0:$PORT" "$BASE/server.log" 2>/dev/null && break
  kill -0 "$SRV_PID" 2>/dev/null || { echo "FAIL droploot: 服务端启动失败"; tail -8 "$BASE/server.log"; exit 1; }
  sleep 0.2
done
if ! grep -q "listening 0.0.0.0:$PORT" "$BASE/server.log"; then
  echo "FAIL droploot: 等不到 :$PORT 监听"; tail -8 "$BASE/server.log"; exit 1
fi

PORT="$PORT" HOST=127.0.0.1 node --experimental-strip-types tools/check-droploot.mjs 2>&1 | tee "$BASE/probe.log"
rc=${PIPESTATUS[0]}
if [ "$rc" -ne 0 ]; then
  echo "FAIL droploot-e2e (rc=$rc)  server.log=$BASE/server.log"
  grep -E "DROP |LEVEL UP|TUOGUAN" "$BASE/server.log" | tail -12
  exit 1
fi

echo "DROPLOOT_GREEN port=$PORT base=$BASE"
exit 0
