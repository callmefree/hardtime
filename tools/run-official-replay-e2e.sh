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
#   bash tools/run-official-replay-e2e.sh                     # 默认 profile=s1（行 1..3000，66.5s 官服窗口）
#   REPLAY_PROFILE=1902 bash tools/run-official-replay-e2e.sh  # 托管窗（自动带 --hosting 1 --hosting-age 2376 --hosting-seed ...）
#   REPLAY_PROFILE=relogin bash tools/run-official-replay-e2e.sh
#   REPLAY_FROM=1 REPLAY_TO=42888 bash tools/run-official-replay-e2e.sh   # 全段（世界态会跨会话漂移，见 docs）
#   bash tools/run-official-replay-all.sh                     # 四样本一次跑完（r318）
#
# r318 Stage 1：参数不再写死在本脚本里，改为从 tools/official-replay-profiles.json（四样本单一真源）取，
#   REPLAY_PROFILE 选样本、REPLAY_* 仍可逐个覆盖。1902 的三条 --hosting* 由此自动化（此前只能手抄，
#   因而从未进过常驻门禁）。起服前还会用 tools/check-official-segment.mjs 校验「行窗口不跨连接段」——
#   跨段窗口把两条连接的帧灌进同一会话，parity 既不能证明对也不能证明错。
set -uo pipefail
cd "$(dirname "$0")/.." || exit 1

PROFILE="${REPLAY_PROFILE:-s1}"
PROF="$(node tools/official-replay-profile.mjs "$PROFILE")" || { echo "FAIL official-replay: profile $PROFILE 不可用"; exit 1; }
eval "$PROF"

PORT="${REPLAY_PORT:-$PROF_PORT}"
BASE="${REPLAY_DIR:-/workspace/.tmp/replay-gate-$PROFILE}"
CAP="${REPLAY_CAP:-$PROF_CAP}"
FROM="${REPLAY_FROM:-$PROF_FROM}"
TO="${REPLAY_TO:-$PROF_TO}"
SPEED="${REPLAY_SPEED:-3}"
MAXGAP="${REPLAY_MAX_GAP:-400}"
MIN_ACTORS="${REPLAY_MIN_ACTORS:-0.75}"           # r311：自适应目标+吟唱起手对齐后短段实测 ~90%（官服 89.2%），收严到 0.75
ACC="${REPLAY_ACC:-test1}"
ROLE="${REPLAY_ROLE:-pmwoe916243a}"          # 官服公平基线：lv1 新号（不是 lv149 大号）
PIN="${REPLAY_PIN:-$PROF_PIN}"               # 官服会话起始位（各样本不同，见 profiles.json）
LV="${REPLAY_LV:-$PROF_LV}"                  # 官服 lv16
STATS="${REPLAY_STATS:-$PROF_STATS}"         # 官服 lv16 血蓝上限与护甲（S2C_3 attrs 18/23/2 实测）
# 官服 lv16 装备实例（S2C_1 players[0].items[].mainAttr 实测值，见 docs/official-parity-diff.md §四）：
# 法杖 minAtk53/maxAtk80 itemLv8、新兵防具 def35 itemLv8、腰带/短裤 def41 itemLv9。
EQUIP="${REPLAY_EQUIP:-$PROF_EQUIP}"
# 托管夹具（r314 Stage 4）：--hosting 1 时钉位后发 C2S_403 + C2S_402{it:0} 开托管，让 406/407 与官服同构。
HOSTING="${REPLAY_HOSTING:-$PROF_HOSTING}"
HOSTING_AGE="${REPLAY_HOSTING_AGE:-$PROF_AGE}"
HOSTING_SEED="${REPLAY_HOSTING_SEED:-$PROF_SEED}"

# r338 Batch 7A（P4 第一片）：回放确定性骰点。默认给固定种子 ⇒ 服务端 combat_scene 的
# mdice/crit 走可播种 PRNG（mulberry32），relogin 不会再因 6.5% 的闪避/招架整串缺号而抖。
# 显式传空串 `REPLAY_RNG_SEED= bash …` 可关闭播种，回到 Math.random 路径（对照用）。
RNG_SEED="${REPLAY_RNG_SEED-42}"

echo "PROFILE=$PROFILE cap=$CAP window=$FROM..$TO pin=$PIN lv=$LV hosting=$HOSTING age=$HOSTING_AGE seed=$HOSTING_SEED rng-seed=${RNG_SEED:-off}"

[ -r "$CAP" ] || { echo "FAIL official-replay: 官方实录缺失 $CAP"; exit 1; }
# 窗口完整性：先确认 from..to 落在允许的连接段形态里（single 必须单段），再起服。
node tools/check-official-segment.mjs --profile "$PROFILE" --cap "$CAP" --from "$FROM" --to "$TO" \
  || { echo "FAIL official-replay: 行窗口跨连接段/样本缺失，回放结论不可信，拒跑"; exit 1; }
rm -rf "$BASE"; mkdir -p "$BASE" || exit 1
cp server/data/world.json "$BASE/world.json" || exit 1

# 托管时服务端必须开 GM 钩子（默认关，避免测试钩子污染线上开托管逻辑）：只有开了它，
# 回放器发的 GM tuoguanSeed 才会预置「已挂秒数 + 累计基线」⇒ 406/407 与官服同构。
SRV_ENV=(TIME_SCALE="$SPEED" SYSOPEN_BYPASS=1 PORT="$PORT" PROTO_DIR=hot WORLD_FILE="$BASE/world.json" TRAFFIC_LOG="$BASE/server-traffic.jsonl" REPLAY_RNG_SEED="$RNG_SEED")
if [ "$HOSTING" = "1" ]; then SRV_ENV+=(REPLAY_HOSTING_SEED=1); fi
env "${SRV_ENV[@]}" node server/src/index.ts >"$BASE/server.log" 2>&1 &
SRV=$!
cleanup() { kill "$SRV" 2>/dev/null; wait "$SRV" 2>/dev/null; }
trap cleanup EXIT

ready=0
for _ in $(seq 1 60); do
  if node -e "const s=require('node:net').connect($PORT,'127.0.0.1');s.on('connect',()=>{s.destroy();process.exit(0)});s.on('error',()=>process.exit(1))" 2>/dev/null; then ready=1; break; fi
  sleep 0.25
done
[ "$ready" = "1" ] || { echo "FAIL official-replay: 服务未在 15s 内监听 $PORT"; tail -20 "$BASE/server.log"; exit 1; }

HOST_ARGS=()
if [ "$HOSTING" = "1" ]; then HOST_ARGS=(--hosting 1 --hosting-age "$HOSTING_AGE" --hosting-seed "$HOSTING_SEED"); fi
node tools/replay-official.mjs --in "$CAP" --out "$BASE/replay.jsonl" --url "ws://127.0.0.1:$PORT" \
  --acc "$ACC" --role "$ROLE" --pin "$PIN" --lv "$LV" --equip "$EQUIP" --stats "$STATS" \
  --auto-target "${REPLAY_AUTO_TARGET:-1}" --from "$FROM" --to "$TO" --speed "$SPEED" --max-gap "$MAXGAP" \
  ${HOST_ARGS[@]+"${HOST_ARGS[@]}"} >"$BASE/replay.log" 2>&1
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
echo "OFFICIAL_REPLAY_GREEN profile=$PROFILE from=$FROM to=$TO min-actors=$MIN_ACTORS hosting=$HOSTING base=$BASE"
exit 0
