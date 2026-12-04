#!/usr/bin/env bash
# r322 Stage 1 门禁（常驻候选）：铁匠铺养成闭环 53/54/58/59/61/68，端到端。
#
# 为什么单独起服：要真扣钱、真改 16 部位等级、真分解装备，还要把某个部位顶到 598 验满级拦截 ——
# 这些写入绝不能打共享 HOT 服（会把 186 项验收的存档基线带偏）。
#
# 判据（全绿打印 FORGE_UNIT_GREEN）：
#   ① tools/check-strengthen.mjs --unit：42 项离线（StrenPlaceData 分流 / 阶阈值 / 当前装备页 / 战力口径）；
#   ② tools/check-decompose.mjs --unit：分解守卫 8 项（已穿/上锁/宝石/精造 一律不分解）；
#   ③ tools/check-forge-unit.mjs（e2e）：53 连升+满级拦截 / 54 16 部位真扣费+suitLv / 58 equipUse 落库且护甲按页 /
#      59 守卫+delList / 61 回推 S2C_10 与 20024 / 68 预览真值。
#
# 用法：
#   bash tools/run-forge-unit-e2e.sh
#   FORGE_PORT=9353 FORGE_ROLE=pm3test2 bash tools/run-forge-unit-e2e.sh
set -uo pipefail
cd "$(dirname "$0")/.." || exit 1

PORT="${FORGE_PORT:-9353}"
ROLE="${FORGE_ROLE:-pm3test2}"
ACC="${FORGE_ACC:-test2}"
BASE="${FORGE_DIR:-/workspace/.tmp/r322/forge}"

mkdir -p "$BASE" || exit 1
cp server/data/world.json "$BASE/world.json" || { echo "FAIL forge-unit: 无法复制 world.json"; exit 1; }

# 灌夹具：钱/强化材料/精造石/分解件/守卫件（守卫件四类干扰项 + 一件正常件）
node --experimental-strip-types --input-type=module - "$BASE/world.json" "$ROLE" <<'JS' || { echo "FAIL forge-unit: 夹具注入失败"; exit 1; }
import fs from 'node:fs';
const [file, role] = process.argv.slice(2);
const S = await import('./server/src/modules/shared/equip/strengthen.ts');
const T = await import('./server/src/modules/blacksmith/forge.ts');
const E = await import('./server/src/modules/shared/equip/equips.ts');

const w = JSON.parse(fs.readFileSync(file, 'utf8'));
const p = (w.players ?? []).find((x) => x.id === role);
if (!p) { console.error(`存档里没有 ${role}`); process.exit(1); }

// ① 清场：已穿装备全部挪进背包（保留台账），强化等级清零，钱给足
for (const it of p.items ?? []) if (Number(it.bag) === 2 || Number(it.bag) === 3) it.bag = 4;
p.items = (p.items ?? []).filter((it) => !String(it.uuid).startsWith('r322'));
p.strengLvs = {};
p.money = 50_000_000;
p.equipUse = undefined;

const used = new Set((p.items ?? []).map((it) => `${it.bag}#${it.slot}`));
let slot = 0;
const freeSlot = (bag) => { while (used.has(`${bag}#${slot}`)) slot += 1; used.add(`${bag}#${slot}`); return slot; };
const add = (rec) => { p.items.push({ count: 1, ...rec }); };

// ② 强化材料：把 0..45 级每个部位要的材料都给 999（54 两次推进要用到 40 级）
const mats = new Map();
for (let lv = 0; lv <= 45; lv++) {
  const row = S.costOf(2, lv);
  if (!row) continue;
  for (const part of row.parts) if (part) mats.set(part.tempId, 999);
}
// 一次 54 推进 20 级 × 16 部位，高级段单级要 90 个材料 ⇒ 每种给 99999（背包是 JSON fixture，不占真实存储）
for (const [tempId] of mats) add({ uuid: `r322mat-${tempId}`, tempId, bag: 4, slot: freeSlot(4), count: 99999 });

// ③ 精造石与分解材料（61 要用）
add({ uuid: 'r322stone', tempId: 'I0020005', bag: 4, slot: freeSlot(4), count: 9999 });
add({ uuid: 'r322mat2', tempId: 'I0100001', bag: 4, slot: freeSlot(4), count: 99 });

// ④ 护甲页判据：bag2 两件（各 41 护甲）/ bag3 一件（41 护甲）—— 切页后护甲必须明显不同
const defItem = (uuid, bag, def) => add({
  uuid, tempId: 'F02000008', bag, slot: freeSlot(bag), itemLv: 9,
  random: { mainAttr: [{ strValue: 'defenseVal', strValue2: String(def) }], specificAttr: [], appAttr: [], zhanli: 10 },
});
defItem('r322defA1', 2, 41);
defItem('r322defA2', 2, 41);
defItem('r322defB1', 3, 41);

// ⑤ 分解守卫夹具：已穿 / 上锁 / 镶宝石 / 精造升星 / 正常件
add({ uuid: 'r322worn1', tempId: 'E00000002', bag: 3, slot: freeSlot(3), itemLv: 1 });
add({ uuid: 'r322lock1', tempId: 'E00000003', bag: 4, slot: freeSlot(4), itemLv: 1, lock: 1 });
add({ uuid: 'r322gem1', tempId: 'E00000004', bag: 4, slot: freeSlot(4), itemLv: 1 });
add({ uuid: 'r322forge1', tempId: 'F02000008', bag: 4, slot: freeSlot(4), itemLv: 9, stone: 3, star: 1,
  random: { mainAttr: [{ strValue: 'defenseVal', strValue2: '41' }], specificAttr: [{ strValue: 'naiLiVal', strValue2: '18' }], appAttr: [{ strValue: 'zhaoJiaVal', strValue2: '9' }], zhanli: 37 } });
add({ uuid: 'r322ok1', tempId: 'E00000001', bag: 4, slot: freeSlot(4), itemLv: 1 });

// ⑥ 宝石台账挂到 r322gem1（守卫第三类）
p.baoshi = { slots: { '0': { uuid: 'r322gem1', gemId: 'I0090001' } } };

// ⑦ 68 突魄需要一个 maxTzUpgrade>0 的件：从表里挑第一个，单独放一件
let leapItem = null;
const all = E.allEquips ? E.allEquips() : null;
for (const id of (all ? all.map((x) => x.tempId) : ['F02000005'])) {
  const cfg = E.getEquip(id);
  if (cfg && Number(cfg.maxTzUpgrade ?? 0) > 0) { leapItem = id; break; }
}
if (leapItem) {
  add({ uuid: 'r322leap1', tempId: leapItem, bag: 4, slot: freeSlot(4), itemLv: 9,
    random: { mainAttr: [{ strValue: 'defenseVal', strValue2: '12' }], specificAttr: [{ strValue: 'naiLiVal', strValue2: '7' }], appAttr: [{ strValue: 'zhaoJiaVal', strValue2: '5' }], zhanli: 21 } });
}
// 61 用 r322forge1 之前先要它「没精造过」才能被 59 挡住 —— 它 stone=3 就够触发守卫，61 也能跑（精造对任何件都行）

fs.writeFileSync(file, JSON.stringify(w));
console.log(`seeded ${role}: mats=${mats.size} money=${p.money} leapItem=${leapItem ?? 'none'} items=${p.items.length}`);
JS

cleanup() {
  if [ -n "${SRV_PID:-}" ] && kill -0 "$SRV_PID" 2>/dev/null; then
    kill "$SRV_PID" 2>/dev/null
    for _ in $(seq 1 20); do kill -0 "$SRV_PID" 2>/dev/null || break; sleep 0.1; done
  fi
}
trap cleanup EXIT

echo "== unit: strengthen =="
if ! node --experimental-strip-types tools/check-strengthen.mjs --unit > "$BASE/unit-stren.log" 2>&1; then
  tail -8 "$BASE/unit-stren.log"; echo "FAIL strengthen-unit"; exit 1
fi
tail -2 "$BASE/unit-stren.log"

echo "== unit: decompose =="
if ! node --experimental-strip-types tools/check-decompose.mjs --unit > "$BASE/unit-dec.log" 2>&1; then
  tail -8 "$BASE/unit-dec.log"; echo "FAIL decompose-unit"; exit 1
fi
tail -2 "$BASE/unit-dec.log"

echo "== e2e: :$PORT role=$ROLE =="
PORT="$PORT" PROTO_DIR=hot WORLD_FILE="$BASE/world.json" TRAFFIC_LOG="$BASE/traffic.jsonl" \
  node server/src/index.ts > "$BASE/server.log" 2>&1 &
SRV_PID=$!
for _ in $(seq 1 150); do
  grep -q "listening 0.0.0.0:$PORT" "$BASE/server.log" 2>/dev/null && break
  kill -0 "$SRV_PID" 2>/dev/null || { echo "FAIL forge-unit: 服务端启动失败"; tail -8 "$BASE/server.log"; exit 1; }
  sleep 0.2
done
if ! grep -q "listening 0.0.0.0:$PORT" "$BASE/server.log"; then
  echo "FAIL forge-unit: 等不到 :$PORT 监听"; tail -8 "$BASE/server.log"; exit 1
fi

PORT="$PORT" HOST=127.0.0.1 ACC="$ACC" ROLE="$ROLE" WORLD_FILE="$BASE/world.json" \
  node --experimental-strip-types tools/check-forge-unit.mjs 2>&1 | tee "$BASE/probe.log"
rc=${PIPESTATUS[0]}
if [ "$rc" -ne 0 ]; then
  echo "FAIL forge-unit-e2e (rc=$rc)  server.log=$BASE/server.log"
  exit 1
fi

echo "FORGE_UNIT_GREEN port=$PORT role=$ROLE base=$BASE"
exit 0
