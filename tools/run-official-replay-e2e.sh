#!/usr/bin/env bash
# r301 官服保真回放门禁（常驻验收项）：隔离服 + 官服 C2S 时间轴灌入 + 同号不变式对拍。
#
# 为什么单独起服：回放会真改存档（钉位/改等级/穿装备/杀怪），不能打共享 HOT 服。
# 为什么必须单独一段语境：parity 门禁的「四态分布 / SUCCESS hurt 区间」只在
#   「官服同构流量」（官服装备 + 官服等级 + 官服起始位）下才成立，验收探针流量（lv1 裸号）
#   拿官服锚点判必然假红（红线 10）。所以这一条就是回放语境的常驻入口。
#
# 判据（全绿打印 OFFICIAL_REPLAY_GREEN）：
#   ① tools/check-official-parity.mjs --replay：111 startSing 值域 / actors 比例 ≥ REPLAY_MIN_ACTORS /
#      attackResult 四态分布 ±8pp / SUCCESS hurt 中位 [100,500] / 13 单点帧；缺号仅 WARN。
#   ② 回放存活：C2S 帧 100% 送达（replay 退出码 0）且我方 S2C 有 111 帧。
# 用法：
#   bash tools/run-official-replay-e2e.sh            # 默认行 1..3000（66.5s 官服窗口）
#   REPLAY_FROM=1 REPLAY_TO=42888 bash tools/run-official-replay-e2e.sh   # 全段（世界态会跨会话漂移，见 docs）
#   REPLAY_PORT=9321 REPLAY_MIN_ACTORS=0.8 bash tools/run-official-replay-e2e.sh
set -uo pipefail
cd "$(dirname "$0")/.." || exit 1

PORT="${REPLAY_PORT:-9320}"
BASE="${REPLAY_DIR:-/workspace/.tmp/replay-gate}"
CAP="${REPLAY_CAP:-captures/official/20261124-s1/frames.jsonl}"
FROM="${REPLAY_FROM:-1}"
TO="${REPLAY_TO:-3000}"
SPEED="${REPLAY_SPEED:-3}"
MAXGAP="${REPLAY_MAX_GAP:-400}"
MIN_ACTORS="${REPLAY_MIN_ACTORS:-0.75}"           # r311：自适应目标+吟唱起手对齐后短段实测 ~90%（官服 89.2%），收严到 0.75
ACC="${REPLAY_ACC:-test1}"
ROLE="${REPLAY_ROLE:-pmwoe916243a}"          # 官服公平基线：lv1 新号（不是 lv149 大号）
PIN="${REPLAY_PIN:-m1003,85,27}"             # 官服会话起始位（20261124-s1）
LV="${REPLAY_LV:-16}"                        # 官服 lv16
STATS="${REPLAY_STATS:-1488,1000,418}"           # 官服 lv16 血蓝上限与护甲（S2C_3 attrs 18/23/2 实测）
# 官服 lv16 装备实例（S2C_1 players[0].items[].mainAttr 实测值，见 docs/official-parity-diff.md §四）：
# 法杖 minAtk53/maxAtk80 itemLv8、新兵防具 def35 itemLv8、腰带/短裤 def41 itemLv9。
EQUIP="${REPLAY_EQUIP:-F02000005:3:8:53:80:0,F02000008:3:8:0:0:35,F02000009:3:8:0:0:35,F02000010:3:8:0:0:35,F02000011:3:8:0:0:35,F02000014:3:8:0:0:35,F03000012:3:9:0:0:41,F03000013:3:9:0:0:41}"

[ -r "$CAP" ] || { echo "FAIL official-replay: 官方实录缺失 $CAP"; exit 1; }
rm -rf "$BASE"; mkdir -p "$BASE" || exit 1
cp server/data/world.json "$BASE/world.json" || exit 1

TIME_SCALE="$SPEED" PORT="$PORT" PROTO_DIR=hot WORLD_FILE="$BASE/world.json" TRAFFIC_LOG="$BASE/server-traffic.jsonl" \
  node server/src/index.ts >"$BASE/server.log" 2>&1 &
SRV=$!
cleanup() { kill "$SRV" 2>/dev/null; wait "$SRV" 2>/dev/null; }
trap cleanup EXIT

ready=0
for _ in $(seq 1 60); do
  if node -e "const s=require('node:net').connect($PORT,'127.0.0.1');s.on('connect',()=>{s.destroy();process.exit(0)});s.on('error',()=>process.exit(1))" 2>/dev/null; then ready=1; break; fi
  sleep 0.25
done
[ "$ready" = "1" ] || { echo "FAIL official-replay: 服务未在 15s 内监听 $PORT"; tail -20 "$BASE/server.log"; exit 1; }

node tools/replay-official.mjs --in "$CAP" --out "$BASE/replay.jsonl" --url "ws://127.0.0.1:$PORT" \
  --acc "$ACC" --role "$ROLE" --pin "$PIN" --lv "$LV" --equip "$EQUIP" --stats "$STATS" \
  --auto-target "${REPLAY_AUTO_TARGET:-1}" --from "$FROM" --to "$TO" --speed "$SPEED" --max-gap "$MAXGAP" >"$BASE/replay.log" 2>&1
rc=$?
tail -3 "$BASE/replay.log"
if [ "$rc" != "0" ]; then echo "FAIL official-replay: replay-official 退出码 $rc"; exit 1; fi

# 回放存活：我方必须真收到怪物/战斗流，否则「全绿」只是因为没打起来
s2c111=$(grep -c '"dir":"S2C","seq"' "$BASE/replay.jsonl" 2>/dev/null || true)
if [ "${s2c111:-0}" = "0" ]; then echo "FAIL official-replay: 回放期间我方 S2C 帧为 0（连接/登录失败）"; exit 1; fi

PARITY_MIN_ACTORS="$MIN_ACTORS" ${REPLAY_ACTORS_FLOOR:+REPLAY_FLOOR_X=1} node tools/check-official-parity.mjs --in "$BASE/server-traffic.jsonl" --replay ${REPLAY_ACTORS_FLOOR:+--replay-actors-floor "$REPLAY_ACTORS_FLOOR"}
p=$?
if [ "$p" != "0" ]; then
  echo "OFFICIAL_REPLAY_FAIL (parity fail; base=$BASE)"
  exit 1
fi
echo "OFFICIAL_REPLAY_GREEN from=$FROM to=$TO min-actors=$MIN_ACTORS base=$BASE"
exit 0
