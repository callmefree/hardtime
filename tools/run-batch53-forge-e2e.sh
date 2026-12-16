#!/usr/bin/env bash
# batch53 精造隔离探针 runner：复制 world → 灌目标装备（无精造属性）→ 起隔离服 → 跑 check-batch53-forge.mjs。
set -uo pipefail
cd "$(dirname "$0")/.." || exit 1
PORT="${B53_PORT:-9354}"
ROLE="${B53_ROLE:-pm3test2}"
ACC="${B53_ACC:-test2}"
BASE="${B53_DIR:-/workspace/.tmp/batch53/e2e}"
mkdir -p "$BASE" || exit 1
cp server/data/world.json "$BASE/world.json" || { echo "FAIL batch53: 无法复制 world.json"; exit 1; }
node --input-type=module - "$BASE/world.json" "$ROLE" <<'JS' || { echo "FAIL batch53: 夹具注入失败"; exit 1; }
import fs from 'node:fs';
const [file, role] = process.argv.slice(2);
const w = JSON.parse(fs.readFileSync(file, 'utf8'));
const p = (w.players ?? []).find((x) => x.id === role);
if (!p) { console.error('存档里没有 ' + role); process.exit(1); }
// 清掉目标件与同格冲突，隔离本探针
p.items = (p.items ?? []).filter((it) => it.uuid !== 'b53-forge-eq' && !(Number(it.bag) === 3 && Number(it.slot) === 5));
p.items.push({ uuid: 'b53-forge-eq', tempId: 'E02010007', count: 1, bag: 3, slot: 5, itemLv: 15 });
p.items.push({ uuid: 'b53-stone', tempId: 'I0020005', count: 99999, bag: 0, slot: 90 });
p.items.push({ uuid: 'b53-reset-stone', tempId: 'I0030028', count: 10, bag: 0, slot: 91 });
p.items.push({ uuid: 'b53-reset-eq', tempId: 'E03030007', count: 1, bag: 4, slot: 92, itemLv: 42 });
p.money = 500000;
p.gold = 500000;
p.equipUse = 3;
if (Number(p.lv ?? 0) < 20) p.lv = 20;
p.hp = undefined; p.mp = undefined;
fs.writeFileSync(file, JSON.stringify(w));
console.log('seeded', role, 'lv=' + p.lv, 'equipUse=' + p.equipUse);
JS
cleanup() {
  if [ -n "${SRV_PID:-}" ] && kill -0 "$SRV_PID" 2>/dev/null; then
    kill "$SRV_PID" 2>/dev/null
    for _ in $(seq 1 20); do kill -0 "$SRV_PID" 2>/dev/null || break; sleep 0.1; done
  fi
}
trap cleanup EXIT
PORT="$PORT" PROTO_DIR=hot WORLD_FILE="$BASE/world.json" TRAFFIC_LOG="$BASE/traffic.jsonl" \
  node server/src/index.ts > "$BASE/server.log" 2>&1 &
SRV_PID=$!
for _ in $(seq 1 150); do
  grep -q "listening 0.0.0.0:$PORT" "$BASE/server.log" 2>/dev/null && break
  kill -0 "$SRV_PID" 2>/dev/null || { echo "FAIL batch53: 服务端启动失败"; tail -20 "$BASE/server.log"; exit 1; }
  sleep 0.2
done
if ! grep -q "listening 0.0.0.0:$PORT" "$BASE/server.log"; then echo "FAIL batch53: 等不到 :$PORT 监听"; tail -20 "$BASE/server.log"; exit 1; fi
PORT="$PORT" HOST=127.0.0.1 ACC="$ACC" ROLE="$ROLE" WORLD_FILE="$BASE/world.json" \
  node tools/check-batch53-forge.mjs 2>&1 | tee "$BASE/probe.log"
rc=${PIPESTATUS[0]}
if [ "$rc" -ne 0 ]; then echo "FAIL batch53-forge-e2e (rc=$rc) server.log=$BASE/server.log"; exit 1; fi
echo "BATCH53_PROBE_GREEN port=$PORT role=$ROLE base=$BASE"
exit 0