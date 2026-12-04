#!/usr/bin/env bash
# r317 门禁（常驻候选）：装备实例属性 → 战斗聚合（防御）+ 穿脱回包实例字段，端到端。
#
# 为什么单独起服：要往存档里注入「带 random 实例的装备」，还要真穿真脱改写 bag/slot，
# 不能打共享 HOT 服；也不把夹具留在共享存档里。
#
# 判据（全绿打印 EQUIPSTAT_GREEN）：
#   ① tools/check-equipstat.mjs --unit：14 项离线（基线钉死 / 实例防御两条来源 / 攻击不变式 / 老档兼容 / 表事实）；
#   ② tools/check-equipstat.mjs（e2e）：穿 1 件带 random 的实例 → S2C_10 带回 itemLv/zhanli/mainAttr/
#      specificAttr/appAttr → S2C_11 的 net_defense == 存档重算值；脱装同样带全且护甲回落；
#      老档装备（无 random/mainAttr/itemLv）穿脱不崩、字段与表一致。
#
# 用法：
#   bash tools/run-equipstat-e2e.sh
#   EQUIPSTAT_PORT=9347 EQUIPSTAT_ROLE=pmwfpcy8646b bash tools/run-equipstat-e2e.sh
set -uo pipefail
cd "$(dirname "$0")/.." || exit 1

PORT="${EQUIPSTAT_PORT:-9347}"
ROLE="${EQUIPSTAT_ROLE:-pmwfpcy8646b}"
BASE="${EQUIPSTAT_DIR:-/workspace/.tmp/equipstat-gate}"

mkdir -p "$BASE" || exit 1
cp server/data/world.json "$BASE/world.json" || { echo "FAIL equipstat: 无法复制 world.json"; exit 1; }

# 注入两件夹具（只写副本，不动仓库存档）：
#   r317rnd1：带 random 的防具实例（lv9 / defenseVal 41 / specific×2 / app×2 / zhanli 37），bag4#slot0
#   r317old1：老档形状（无 random / mainAttr / itemLv）的武器，bag4#slot1
node --input-type=module - "$BASE/world.json" "$ROLE" <<'JS' || { echo "FAIL equipstat: 夹具注入失败"; exit 1; }
import fs from 'node:fs';
const [file, role] = process.argv.slice(2);
const w = JSON.parse(fs.readFileSync(file, 'utf8'));
const p = (w.players ?? []).find((x) => x.id === role);
if (!p) { console.error(`存档里没有 ${role}`); process.exit(1); }
p.items = (p.items ?? []).filter((it) => !['r317rnd1', 'r317old1'].includes(it.uuid));
const used = new Set(p.items.filter((it) => Number(it.bag) === 4).map((it) => Number(it.slot)));
const free = [];
for (let s = 0; s < 5000 && free.length < 2; s++) if (!used.has(s)) free.push(s);
p.items.push({
  uuid: 'r317rnd1', tempId: 'F02000008', count: 1, bag: 4, slot: free[0], itemLv: 9,
  random: {
    mainAttr: [{ strValue: 'defenseVal', strValue2: '41' }],
    specificAttr: [{ strValue: 'naiLiVal', strValue2: '18' }, { strValue: 'zhiLiVal', strValue2: '13' }],
    appAttr: [{ strValue: 'zhaoJiaVal', strValue2: '9' }, { strValue: 'renXingVal', strValue2: '8' }],
    zhanli: 37,
  },
});
p.items.push({ uuid: 'r317old1', tempId: 'F02000005', count: 1, bag: 4, slot: free[1] });
fs.writeFileSync(file, JSON.stringify(w));
console.log(`seeded ${role}: rnd1 slot ${free[0]} / old1 slot ${free[1]}`);
JS

cleanup() {
  if [ -n "${SRV_PID:-}" ] && kill -0 "$SRV_PID" 2>/dev/null; then
    kill "$SRV_PID" 2>/dev/null
    for _ in $(seq 1 20); do kill -0 "$SRV_PID" 2>/dev/null || break; sleep 0.1; done
  fi
}
trap cleanup EXIT

echo "== unit: equipstat =="
if ! node --experimental-strip-types tools/check-equipstat.mjs --unit > "$BASE/unit.log" 2>&1; then
  tail -8 "$BASE/unit.log"; echo "FAIL equipstat-unit"; exit 1
fi
tail -2 "$BASE/unit.log"

echo "== e2e: :$PORT role=$ROLE =="
PORT="$PORT" PROTO_DIR=hot WORLD_FILE="$BASE/world.json" TRAFFIC_LOG="$BASE/traffic.jsonl" \
  node server/src/index.ts > "$BASE/server.log" 2>&1 &
SRV_PID=$!
for _ in $(seq 1 150); do
  grep -q "listening 0.0.0.0:$PORT" "$BASE/server.log" 2>/dev/null && break
  kill -0 "$SRV_PID" 2>/dev/null || { echo "FAIL equipstat: 服务端启动失败"; tail -8 "$BASE/server.log"; exit 1; }
  sleep 0.2
done
if ! grep -q "listening 0.0.0.0:$PORT" "$BASE/server.log"; then
  echo "FAIL equipstat: 等不到 :$PORT 监听"; tail -8 "$BASE/server.log"; exit 1
fi

PORT="$PORT" HOST=127.0.0.1 ROLE="$ROLE" WORLD_FILE="$BASE/world.json" \
  node --experimental-strip-types tools/check-equipstat.mjs 2>&1 | tee "$BASE/probe.log"
rc=${PIPESTATUS[0]}
if [ "$rc" -ne 0 ]; then
  echo "FAIL equipstat-e2e (rc=$rc)  server.log=$BASE/server.log"
  exit 1
fi

echo "EQUIPSTAT_GREEN port=$PORT role=$ROLE base=$BASE"
exit 0
