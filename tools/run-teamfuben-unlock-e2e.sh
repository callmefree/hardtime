#!/usr/bin/env bash
# r322 Stage 0 门禁（常驻候选）：S2C_721/722 的 intValue2 按玩家解锁态分流，端到端。
#
# 为什么单独起服：要给 test2 真做 `setlv,60` + `wearEquip,EC01010002` ×4 才能把「低号全 0 → 达标 1」
# 的翻转跑出来；这类写入不能打共享 HOT 服（会把 186 项验收的存档基线带偏）。
#
# 判据（全绿打印 TEAMFUBEN_UNLOCK_GREEN）：
#   ① tools/check-teamfuben-unlock.mjs --unit：17 项离线（三判据 + TBC 线 + 缺 MapConfig 行 + 行集不变式）；
#   ② e2e：注入前 721/722 全 0（贴官服四样本）→ 注入后恰好 T_f1001/T_f1007 变 1、T_f1002 仍锁
#      → 722 与 721 逐 id 同值（整行替换不打架）→ 另 3 个 int 仍是配置投影。
#
# 用法：
#   bash tools/run-teamfuben-unlock-e2e.sh
#   TEAMFUBEN_PORT=9351 TEAMFUBEN_ROLE=pm3test2 bash tools/run-teamfuben-unlock-e2e.sh
set -uo pipefail
cd "$(dirname "$0")/.." || exit 1

PORT="${TEAMFUBEN_PORT:-9351}"
ROLE="${TEAMFUBEN_ROLE:-pm3test2}"
ACC="${TEAMFUBEN_ACC:-test2}"
BASE="${TEAMFUBEN_DIR:-/workspace/.tmp/r322/tf-unlock}"

mkdir -p "$BASE" || exit 1
cp server/data/world.json "$BASE/world.json" || { echo "FAIL teamfuben-unlock: 无法复制 world.json"; exit 1; }

# 夹具归零：把该号已穿（bag 2/3）清掉，保证「注入前装等 = 0」可复现；
# 注入仍走真 GM（setlv / wearEquip），不手改 items，避免把被测链路写成夹具直灌。
node --input-type=module - "$BASE/world.json" "$ROLE" <<'JS' || { echo "FAIL teamfuben-unlock: 夹具归零失败"; exit 1; }
import fs from 'node:fs';
const [file, role] = process.argv.slice(2);
const w = JSON.parse(fs.readFileSync(file, 'utf8'));
const p = (w.players ?? []).find((x) => x.id === role);
if (!p) { console.error(`存档里没有 ${role}`); process.exit(1); }
// bag 2/3 = 已穿戴；挪到 bag 4（背包）不删，避免影响背包类断言
let moved = 0;
for (const it of p.items ?? []) {
  if (Number(it.bag) === 2 || Number(it.bag) === 3) { it.bag = 4; moved += 1; }
}
// 去掉本门禁自己可能重复注入的戒指（幂等）
const before = p.items.length;
p.items = p.items.filter((it) => !String(it.tempId).startsWith('EC01010002'));
p.lv = 50;
p.strengLvs = {};
fs.writeFileSync(file, JSON.stringify(w));
console.log(`reset ${role}: moved worn -> bag4 (${moved}), dropped rings (${before - p.items.length}), lv=50`);
JS

cleanup() {
  if [ -n "${SRV_PID:-}" ] && kill -0 "$SRV_PID" 2>/dev/null; then
    kill "$SRV_PID" 2>/dev/null
    for _ in $(seq 1 20); do kill -0 "$SRV_PID" 2>/dev/null || break; sleep 0.1; done
  fi
}
trap cleanup EXIT

echo "== unit: teamfuben-unlock =="
if ! node --experimental-strip-types tools/check-teamfuben-unlock.mjs --unit > "$BASE/unit.log" 2>&1; then
  tail -8 "$BASE/unit.log"; echo "FAIL teamfuben-unlock-unit"; exit 1
fi
tail -2 "$BASE/unit.log"

echo "== e2e: :$PORT role=$ROLE =="
PORT="$PORT" PROTO_DIR=hot WORLD_FILE="$BASE/world.json" TRAFFIC_LOG="$BASE/traffic.jsonl" \
  node server/src/index.ts > "$BASE/server.log" 2>&1 &
SRV_PID=$!
for _ in $(seq 1 150); do
  grep -q "listening 0.0.0.0:$PORT" "$BASE/server.log" 2>/dev/null && break
  kill -0 "$SRV_PID" 2>/dev/null || { echo "FAIL teamfuben-unlock: 服务端启动失败"; tail -8 "$BASE/server.log"; exit 1; }
  sleep 0.2
done
if ! grep -q "listening 0.0.0.0:$PORT" "$BASE/server.log"; then
  echo "FAIL teamfuben-unlock: 等不到 :$PORT 监听"; tail -8 "$BASE/server.log"; exit 1
fi

PORT="$PORT" HOST=127.0.0.1 ACC="$ACC" ROLE="$ROLE" WORLD_FILE="$BASE/world.json" \
  node --experimental-strip-types tools/check-teamfuben-unlock.mjs 2>&1 | tee "$BASE/probe.log"
rc=${PIPESTATUS[0]}
if [ "$rc" -ne 0 ]; then
  echo "FAIL teamfuben-unlock-e2e (rc=$rc)  server.log=$BASE/server.log"
  exit 1
fi

echo "TEAMFUBEN_UNLOCK_GREEN port=$PORT role=$ROLE base=$BASE"
exit 0
