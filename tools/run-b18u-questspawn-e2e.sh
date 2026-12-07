#!/usr/bin/env bash
# r369 Batch 18U：任务目标怪刷在任务寻路点上的端到端门禁（隔离服 + 独立 world 副本）。
#
# 为什么单独起服：探针会把玩家挪到 m1001 (70,13)、改攻击力、真杀怪；共享 HOT 服上还有几十个探针复用
#   test1/test2 的同一份存档与场景，改动会污染它们的语境。这里一律独立端口 + world 副本。
#
# 判据（全绿打印 QUESTSPAWN_GATE_GREEN）：
#   ① 正向服（9381，默认判据）：(70,13) 屏内 Mb1001006 ≥3 / 击杀出 423 / 9s 内重生 / 鼠人与群狼点不变 / 挂机点簇保留；
#   ② 坏样本服（9382，QUEST_VISIBLE_HALF=1e9 ≡ 15C 旧判据）：同一条「(70,13) 屏内 ≥3」必须**红**。
#      第二条是这条门禁的意义所在：只有正向绿、坏样本红，才证明这条判据真的在守用户遇到的那个 bug。
#
# 用法：bash tools/run-b18u-questspawn-e2e.sh
set -uo pipefail
cd "$(dirname "$0")/.." || exit 1

BASE="${B18U_DIR:-/workspace/.tmp/b18u-gate}"
PORT_OK="${B18U_PORT:-9381}"
PORT_BAD="${B18U_BAD_PORT:-9382}"
mkdir -p "$BASE" || exit 1

PIDS=()
cleanup() {
  for pid in ${PIDS[@]+${PIDS[@]}}; do
    kill "$pid" 2>/dev/null
    for _ in $(seq 1 20); do kill -0 "$pid" 2>/dev/null || break; sleep 0.1; done
  done
}
trap cleanup EXIT

start() {  # start <port> <dir> <extra-env...>
  local port="$1"; local dir="$2"; shift 2
  mkdir -p "$dir" || return 1
  cp server/data/world.json "$dir/world.json" || return 1
  rm -f "$dir/server.log" "$dir/traffic.jsonl"
  env PORT="$port" PROTO_DIR=hot WORLD_FILE="$dir/world.json" TRAFFIC_LOG="$dir/traffic.jsonl" \
      ALLOW_TICKETLESS_LOGIN=1 "$@" node server/src/index.ts >"$dir/server.log" 2>&1 &
  local pid=$!
  PIDS+=("$pid")
  for _ in $(seq 1 150); do
    grep -q "listening 0.0.0.0:$port" "$dir/server.log" 2>/dev/null && return 0
    kill -0 "$pid" 2>/dev/null || { echo "FAIL 服务端 :$port 启动即退出"; tail -8 "$dir/server.log"; return 1; }
    sleep 0.2
  done
  echo "FAIL 等不到 :$port 监听"; tail -8 "$dir/server.log"; return 1
}

echo "== 正向：:${PORT_OK}（默认判据）=="
start "$PORT_OK" "$BASE/ok" || exit 1
PORT="$PORT_OK" node tools/check-b18u-questspawn.mjs 2>&1 | tee "$BASE/ok.log"
rc=${PIPESTATUS[0]}
if [ "$rc" -ne 0 ]; then
  echo "FAIL b18u-questspawn 正向 (rc=$rc) server.log=$BASE/ok/server.log"
  grep -E 'QUEST CLUSTERS|OFFICIAL POINTS|SPAWN m1001' "$BASE/ok/server.log" | head -8
  exit 1
fi
grep -E 'QUEST CLUSTERS|OFFICIAL POINTS|SPAWN m1001' "$BASE/ok/server.log" | head -8

echo "== 坏样本：:${PORT_BAD}（QUEST_VISIBLE_HALF=1e9 ≡ 15C 旧判据）=="
start "$PORT_BAD" "$BASE/bad" QUEST_VISIBLE_HALF=1e9 || exit 1
PORT="$PORT_BAD" node tools/check-b18u-questspawn.mjs > "$BASE/bad.log" 2>&1
rc_bad=$?
if [ "$rc_bad" -eq 0 ]; then
  echo "FAIL 坏样本必须红，但探针绿了（判据没有守住 (70,13)）：$BASE/bad.log"
  tail -10 "$BASE/bad.log"
  exit 1
fi
if ! grep -q '屏内 Mb1001006 ≥3' "$BASE/bad.log"; then
  echo "FAIL 坏样本红在别的地方（不是那条判据）：$BASE/bad.log"
  tail -10 "$BASE/bad.log"
  exit 1
fi
echo "坏样本如期转红：$(grep '屏内 Mb1001006' "$BASE/bad.log" | head -1)"

echo "QUESTSPAWN_GATE_GREEN ok=:$PORT_OK bad=:$PORT_BAD base=$BASE"
exit 0
