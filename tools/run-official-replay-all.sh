#!/usr/bin/env bash
# r318 Stage 1：官服四样本回放一次跑完（s1 / 1948 / relogin / 1902）。
#
# 为什么需要：r313~r317 的「四样本 fail=0」是一次次手工起服跑出来的 —— 每个样本的 cap/窗口/pin/等级/面板/
#   托管参数都靠从 docs/HANDOVER 表格手抄。r317 已因此出过事故（漏 --equip ⇒ 攻击退化成平砍 55、
#   四技能 dev 齐偏 -25%；--role 抄成 lv149 ⇒ +494%）。r318 起参数收敛到
#   tools/official-replay-profiles.json 单一真源，这条脚本只是按顺序把四个 profile 各跑一遍。
#
# 判据：每个 profile 各自跑 run-official-replay-e2e.sh（含「行窗口不跨连接段」自检 + parity 同号不变式），
#   四个都绿才打印 OFFICIAL_REPLAY_ALL_GREEN。
#
# 用法：
#   bash tools/run-official-replay-all.sh                      # 四样本（各用 profile 里的门禁窗口）
#   REPLAY_FULL=1 bash tools/run-official-replay-all.sh        # s1 走全段 1..49283（世界态会跨会话漂移，慢）
#   REPLAY_PROFILES="1902 s1" bash tools/run-official-replay-all.sh
#   REPLAY_LOG_DIR=/workspace/.tmp/replay-all bash tools/run-official-replay-all.sh
set -uo pipefail
cd "$(dirname "$0")/.." || exit 1

LOG_DIR="${REPLAY_LOG_DIR:-/workspace/.tmp/replay-all}"
read -r -a LIST <<<"${REPLAY_PROFILES:-s1 1948 relogin 1902}"
mkdir -p "$LOG_DIR" || exit 1

pass=0; fail=0; failed=""
for prof in "${LIST[@]}"; do
  t0=$(date +%s)
  env_args=(REPLAY_PROFILE="$prof" REPLAY_DIR="$LOG_DIR/$prof")
  # s1 全段（1..49283）：端到端更接近官服整场，但世界态会跨会话漂移，默认不开
  if [ "${REPLAY_FULL:-0}" = "1" ] && [ "$prof" = "s1" ]; then
    env_args+=(REPLAY_FROM=1 REPLAY_TO=49283)
  fi
  if env "${env_args[@]}" bash tools/run-official-replay-e2e.sh >"$LOG_DIR/$prof.log" 2>&1; then
    res=$(grep -o 'OFFICIAL_REPLAY_GREEN.*' "$LOG_DIR/$prof.log" | tail -1)
    actors=$(grep -o 'actors[^ ]* [0-9.]*%' "$LOG_DIR/$prof.log" | tail -1)
    echo "OK   $prof ($(($(date +%s)-t0))s) $actors"
    pass=$((pass+1))
  else
    echo "FAIL $prof ($(($(date +%s)-t0))s) log=$LOG_DIR/$prof.log"
    grep -m3 -E 'FAIL|OFFICIAL_REPLAY_FAIL|SEGMENT_WINDOW_FAIL' "$LOG_DIR/$prof.log" | sed 's/^/     /'
    fail=$((fail+1)); failed="$failed $prof"
  fi
done

if [ "$fail" != "0" ]; then
  echo "OFFICIAL_REPLAY_ALL_FAIL pass=$pass fail=$fail failed:$failed (logs=$LOG_DIR)"
  exit 1
fi
echo "OFFICIAL_REPLAY_ALL_GREEN pass=$pass fail=0 profiles=${LIST[*]} (logs=$LOG_DIR)"
exit 0
