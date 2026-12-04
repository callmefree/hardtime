#!/usr/bin/env bash
# r322 Stage 2 门禁（常驻候选）：技能升级（182 → 193）与职业天赋（190/191/192 + S2C_4 tag14/15 + 20013）。
#
# 为什么单独起服：要真加点、真重置扣绑金、真升级技能扣绑金，这些写入绝不能打共享 HOT 服
# （会把 186 项验收的存档基线带偏）。
#
# 判据（全绿打印 TALENT_GREEN）：
#   ① tools/check-talent.mjs --unit：25 项离线（点数曲线 / 加点六类拒绝 / 重置计费与归零 / vTalents 形状 / SkillData 计费）；
#   ② tools/check-talent.mjs --e2e：16 项真服真帧（20013=等级×1、tag14/15、191 落库+封顶+前置拒绝、
#      190 落库、192 归零、182 扣费+193 新等级、杀端重登 tag15/currSkillIndex/技能等级持久）。
#
# 用法：
#   bash tools/run-talent-e2e.sh
#   TALENT_PORT=9354 TALENT_ROLE=pm3test2 bash tools/run-talent-e2e.sh
set -uo pipefail
cd "$(dirname "$0")/.." || exit 1

PORT="${TALENT_PORT:-9354}"
ROLE="${TALENT_ROLE:-pm3test2}"
ACC="${TALENT_ACC:-test2}"
BASE="${TALENT_DIR:-/workspace/.tmp/r322/talent}"

mkdir -p "$BASE" || exit 1
cp server/data/world.json "$BASE/world.json" || { echo "FAIL talent: 无法复制 world.json"; exit 1; }

# 灌夹具：lv20（≥ TalentUnlockLevel 10，且 ≥ 方案 3 的 openLv 16）、钱给足、技能 10004 lv1、天赋清空
node --experimental-strip-types --input-type=module - "$BASE/world.json" "$ROLE" <<'JS' || { echo "FAIL talent: 夹具注入失败"; exit 1; }
import fs from 'node:fs';
const [file, role] = process.argv.slice(2);
const w = JSON.parse(fs.readFileSync(file, 'utf8'));
const p = (w.players ?? []).find((x) => x.id === role);
if (!p) { console.error(`存档里没有 ${role}`); process.exit(1); }
p.lv = 20;
p.exp = 0;
p.money = 100000;
p.gold = 100000;
p.talents = {};
p.talentIndex = undefined;
p.talentExtra = 0;
p.skills = [{ id: '10004', lv: 1 }, { id: '10000', lv: 1 }];
fs.writeFileSync(file, JSON.stringify(w));
console.log(`seeded ${role}: lv=${p.lv} money=${p.money} skills=${p.skills.map((s) => s.id + '@' + s.lv).join(',')}`);
JS

cleanup() {
  if [ -n "${SRV_PID:-}" ] && kill -0 "$SRV_PID" 2>/dev/null; then
    kill "$SRV_PID" 2>/dev/null
    for _ in $(seq 1 20); do kill -0 "$SRV_PID" 2>/dev/null || break; sleep 0.1; done
  fi
}
trap cleanup EXIT

echo "== unit: talent/skillup =="
if ! node --experimental-strip-types tools/check-talent.mjs --unit > "$BASE/unit.log" 2>&1; then
  tail -10 "$BASE/unit.log"; echo "FAIL talent-unit"; exit 1
fi
tail -1 "$BASE/unit.log"

echo "== e2e: :$PORT role=$ROLE =="
PORT="$PORT" PROTO_DIR=hot WORLD_FILE="$BASE/world.json" TRAFFIC_LOG="$BASE/traffic.jsonl" \
  node server/src/index.ts > "$BASE/server.log" 2>&1 &
SRV_PID=$!
for _ in $(seq 1 150); do
  grep -q "listening 0.0.0.0:$PORT" "$BASE/server.log" 2>/dev/null && break
  kill -0 "$SRV_PID" 2>/dev/null || { echo "FAIL talent: 服务端启动失败"; tail -8 "$BASE/server.log"; exit 1; }
  sleep 0.2
done
if ! grep -q "listening 0.0.0.0:$PORT" "$BASE/server.log"; then
  echo "FAIL talent: 等不到 :$PORT 监听"; tail -8 "$BASE/server.log"; exit 1
fi

PORT="$PORT" HOST=127.0.0.1 ACC="$ACC" ROLE="$ROLE" WORLD_FILE="$BASE/world.json" \
  node --experimental-strip-types tools/check-talent.mjs --e2e 2>&1 | tee "$BASE/probe.log"
rc=${PIPESTATUS[0]}
if [ "$rc" -ne 0 ]; then
  echo "FAIL talent-e2e (rc=$rc)  server.log=$BASE/server.log"
  exit 1
fi

echo "TALENT_GREEN port=$PORT role=$ROLE base=$BASE"
exit 0
