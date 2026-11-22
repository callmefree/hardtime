#!/bin/bash
# 真机验收一轮：构建/推送 bundle -> 冷启动进图 -> 三证采集 -> 自动判据
#
# 用法：
#   RD_OUT=/workspace/.tmp/r230/rd RD_TRAFFIC=/path/hot-traffic.jsonl RD_SERVERLOG=/path/hot.log
#     bash tools/realdevice/rd-cycle.sh [tag]
# 前置：服务端已起（PORT=9100 PROTO_DIR=hot，TRAFFIC_LOG 指文件），本地 CDN 代理在 9200。
#
# 退出码：3 = 构建失败/产物为空；其余透传 rd-enter-game.sh（2..9）与 rd-check.mjs（1 = 有 FAIL 项）。
# 为什么加 pipefail：原实现 'node ... | sed ...' 的管道状态取最后一个命令（sed），
# 构建脚本失败也是 0，叠加「无命中不报错」会直接把上一轮旧 bundle 推上机（审计 D12）。
set -u -o pipefail
HERE=$(cd "$(dirname "$0")" && pwd)
. "$HERE/rd-common.sh"
TAG=${1:-cycle}
mkdir -p "$RD_OUT/bundle"
LOG="$RD_OUT/$TAG.logcat.txt"
TRAFFIC=${RD_TRAFFIC:-}
SERVERLOG=${RD_SERVERLOG:-}
# 第 258 轮：日志默认跟着 DELIVER_ROOT 走（tools/deliver.sh serve 就写这里），不再钉死在 r230 目录。
CDN=${RD_CDN:-${DELIVER_ROOT:-/workspace/.tmp}/cdn-proxy.log}

# 产物先删掉：构建失败时不能靠上一轮的旧文件蒙混过关
rm -f "$RD_OUT/bundle/index.js"
# 截图同理：旧图会让 RD-3A.10 的「世界层已渲染」变成不可证伪的恒真（审计 P0-1）
rm -f "$RD_OUT/$TAG-world.png" "$RD_OUT/$TAG-world.png.part"
echo '--- build bundle'
if ! node "$HERE/rd-build-bundle.mjs" "${RD_BUNDLE_SRC:-/workspace/.tmp/hotpatch-m4-deploy/patch/index.js}" "$RD_OUT/bundle/index.js" | sed 's/^/    /'; then
  echo 'RD_CYCLE_FAIL build'
  exit 3
fi
[ -s "$RD_OUT/bundle/index.js" ] || { echo 'RD_CYCLE_FAIL build_empty'; exit 3; }
CDN_SINCE=$( [ -f "$CDN" ] && wc -l < "$CDN" || echo 0 )
echo "RD_CDN_SINCE $CDN_SINCE"

# 机位取证（第 237 轮）：RD-3A.10 的模板判据只对参考图机位（默认 m1001@50,29）成立。
# 服务端启动时就把 world 读进内存，运行期再钉无效 ⇒ 这里只读打印，供判据侧解释 corr 偏低。
# RD_WORLD 指服务端实际使用的 world 文件；未设则跳过（不假装取证过）。
if [ -n "${RD_WORLD:-}" ] && [ -f "${RD_WORLD:-}" ]; then
  _pin_args=(--world "$RD_WORLD" --report)
  [ -n "${RD_ROLE:-}" ] && _pin_args+=(--role "$RD_ROLE")
  _pin_out=$(node "$HERE/rd-pinpos.mjs" "${_pin_args[@]}" 2>&1) || true
  echo "$_pin_out" | sed 's/^/    /'
  case "$_pin_out" in
    *match=1*) : ;;
    *match=0*) echo '    RD_PINPOS_DRIFT 服务端机位与参考机位不一致：RD-3A.10 的模板相关可能偏低，先钉机位再判红' ;;
    *) echo '    RD_PINPOS_UNKNOWN 机位取证失败，RD-3A.10 的低相关不能直接当世界层空白' ;;
  esac
else
  echo '    RD_PINPOS_SKIP 未设 RD_WORLD，未取证机位'
fi

echo '--- enter game'
# RD_EXPECT_MAP 透传（非副本图的主城进图判据，见 rd-enter-game.sh 头注释）
RD_PUSH_BUNDLE=1 RD_TRAFFIC="$TRAFFIC" RD_SERVERLOG="$SERVERLOG" RD_EXPECT_MAP="${RD_EXPECT_MAP:-}" \
  bash "$HERE/rd-enter-game.sh" "$TAG" | tee "$RD_OUT/$TAG.enter.log"
EG=${PIPESTATUS[0]}
TRAFFIC_BASELINE=$(sed -n 's/^RD_BASELINE .*traffic_rows=\([0-9]*\).*/\1/p' "$RD_OUT/$TAG.enter.log" | tail -1)
[ -n "$TRAFFIC_BASELINE" ] || TRAFFIC_BASELINE=0
echo "RD_TRAFFIC_SINCE $TRAFFIC_BASELINE"
if [ $EG -ne 0 ]; then
  WHY=$(case $EG in
    2) echo start_no_native_login_scene;;
    3) echo start_no_init_bin_config_end;;
    4) echo server_no_c2s3;;
    5) echo no_c2s321_fuben_view;;
    6) echo "no_copy_map_monster_or_spawn ${RD_EXPECT_MAP:-(expect_map unset)}";;
    7) echo no_enter_marker_logcat;;
    8) echo need_serverlog;;
    9) echo fixture_or_env_precondition;;
    *) echo unknown;;
  esac)
  echo "RD_CYCLE_FAIL enter-game code=$EG reason=$WHY"
  exit $EG
fi

echo '--- check'
# --shot 指向 rd-enter-game.sh 末尾 rd_shot 产出的世界层截图：RD-3A.10 用它做
# 「世界层是否真的渲染」判定（第 236 轮由固定 SKIP 升级）。
node "$HERE/rd-check.mjs" --traffic "$TRAFFIC" --traffic-since "${TRAFFIC_BASELINE:-0}" --serverlog "$SERVERLOG" --logcat "$LOG" --cdn "$CDN" --cdn-since "$CDN_SINCE" \
  --expect-map "${RD_EXPECT_MAP:-}" --shot "$RD_OUT/$TAG-world.png" \
  --json "$RD_OUT/$TAG.check.json"
RC=$?
if [ $RC -ne 0 ] && [ -f "$RD_OUT/$TAG.check.json" ]; then
  echo "RD_CYCLE_FAILS $(grep -o '"id": "[^"]*",' "$RD_OUT/$TAG.check.json" | head -20 | tr '\n' ' ')"
fi
echo "RD_CYCLE_DONE rc=$RC"
exit $RC
