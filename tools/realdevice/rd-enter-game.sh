#!/bin/bash
# 真机自动进入游戏：冷启动 -> 登录 -> 选角 -> 进图，并采集三证（logcat / 截图 / 服务端帧）
#
# 用法：RD_TRAFFIC=/path/hot-traffic.jsonl RD_SERVERLOG=/path/hot.log bash tools/realdevice/rd-enter-game.sh [tag]
#   RD_PUSH_BUNDLE=1 时先把 rd-build-bundle.mjs 产出的 bundle 推到设备（会先 force-stop，并比对本地/远端 md5）
#   RD_VERIFY_INWORLD=1（默认）等 COPY MAP MONSTER + logcat 进图标记；缺 RD_SERVERLOG 直接 exit 8（参数错，白等一整轮）
#   RD_EXPECT_FUBEN=1 时额外要求 C2S_321（该帧只由副本/BOSS 视图发送，普通地图进图不会有）
#   RD_EXPECT_MAP=<mapId>（如 m1001 主城）时改用该图专属的世界初始化证据：
#     服务端「M3 join map=<mapId>」后 1.5s 的 `SPAWN <mapId> N monsters` 行。
#     理由：COPY MAP MONSTER 只在客户端发 321 时打，而 321 只来自副本/BOSS 视图，
#     非副本图（主城）恒无该行 —— 拿它当判据会把「主城正常进图」判成失败（第 234 轮真机实测）。
#
# 退出码语义（2026-11-21 第 232 轮审计后分层，每层只有一个根因）：
#   2 启动阶段未见 '初始化 native-login scene'（NativeLogin.onLoad；只证明启动，不证明点中登录）
#   3 启动阶段未见 'init bin config end'（LoadingUI.preloadBinEnd；同上）
#   4 服务端未见 C2S_3 —— 客户端没走到选角/进图
#   5 RD_EXPECT_FUBEN=1 但未见 C2S_321（副本 BOSS 视图未打开）
#   6 未见 COPY MAP MONSTER 增量
#   7 logcat 未见进图标记（仅在已装夹具包 FORCE_SHOW=!0 时才有意义）
#   8 缺 RD_SERVERLOG（或文件不存在）—— 参数错误，进图前即可判定
#   9 环境/夹具前置不满足：push 失败、本地与设备 md5 不一致、设备未装夹具包、321 skip 缺刷怪配置
set -u
HERE=$(cd "$(dirname "$0")" && pwd)
. "$HERE/rd-common.sh"
TAG=${1:-run}
mkdir -p "$RD_OUT"
LOG="$RD_OUT/$TAG.logcat.txt"
PIDFILE="$RD_OUT/$TAG.logcat.pid"
RD_TRAFFIC=${RD_TRAFFIC:-}
RD_SERVERLOG=${RD_SERVERLOG:-}
VERIFY=${RD_VERIFY_INWORLD:-1}
EXPECT_FUBEN=${RD_EXPECT_FUBEN:-0}
EXPECT_MAP=${RD_EXPECT_MAP:-}

# 参数闸前移（原实现排在两次 tap 之后，真机上白等 90+180 秒才报参数错）
if [ "$VERIFY" = "1" ] && { [ -z "$RD_SERVERLOG" ] || [ ! -f "$RD_SERVERLOG" ]; }; then
  echo 'RD_FAIL need RD_SERVERLOG for in-world evidence (RD_VERIFY_INWORLD=1)'
  exit 8
fi
if [ "$EXPECT_FUBEN" = "1" ] && { [ -z "$RD_SERVERLOG" ] || [ ! -f "$RD_SERVERLOG" ]; }; then
  echo 'RD_FAIL RD_EXPECT_FUBEN=1 needs RD_SERVERLOG'
  exit 8
fi

rm -f "$LOG"
pkill -f "adb -s $RD_DEV logcat" >/dev/null 2>&1 || true

BASELINE_C3=0; BASELINE_COPYMAP=0; BASELINE_C321=0; BASELINE_ROWS=0; BASELINE_SPAWN=0
if [ -n "$RD_SERVERLOG" ] && [ -f "$RD_SERVERLOG" ]; then
  BASELINE_C3=$(grep -c 'C2S_3 ' "$RD_SERVERLOG" || true)
  BASELINE_COPYMAP=$(grep -c 'COPY MAP MONSTER' "$RD_SERVERLOG" || true)
  BASELINE_C321=$(grep -c 'C2S_321 ' "$RD_SERVERLOG" || true)
  # SPAWN 行的 mapId 必须带尾随空格再匹配，否则 m1001 会命中 m10011 之类前缀
  [ -n "$EXPECT_MAP" ] && BASELINE_SPAWN=$(grep -cF "SPAWN $EXPECT_MAP " "$RD_SERVERLOG" || true)
fi
if [ -n "$RD_TRAFFIC" ] && [ -f "$RD_TRAFFIC" ]; then BASELINE_ROWS=$(wc -l < "$RD_TRAFFIC"); fi
echo "RD_BASELINE c2s3=$BASELINE_C3 copy_map=$BASELINE_COPYMAP c321=$BASELINE_C321 spawn=$BASELINE_SPAWN map=${EXPECT_MAP:--} traffic_rows=$BASELINE_ROWS"

rd_sh am force-stop "$PKG" >/dev/null 2>&1; sleep 2
if [ "${RD_PUSH_BUNDLE:-0}" = "1" ]; then
  # 第 266 轮：私有目录 push 走 device-rw.sh（adbd root → su → run-as 自动提权 + 修属主），
  # 裸 adb push 在 adbd 非 root 的商业模拟器上必然 Permission denied。
  if ! rd_push_private "$RD_OUT/bundle/index.js" "$DEV_SCRIPT" >/dev/null 2>&1; then
    echo 'RD_FAIL 私有目录 push 失败（提权方式/设备目录/空间/连接）'
    exit 9
  fi
  LOCAL_MD5=$(md5sum "$RD_OUT/bundle/index.js" | awk '{print $1}')
  DEV_MD5=$(rd_md5_dev)
  echo "RD_BUNDLE_MD5 local=$LOCAL_MD5 dev=$DEV_MD5"
  if [ "$LOCAL_MD5" != "$DEV_MD5" ]; then
    echo 'RD_FAIL 设备 bundle 与本地不一致（push 未生效）'
    exit 9
  fi
fi
$ADB -s "$RD_DEV" logcat -c
nohup $ADB -s "$RD_DEV" logcat -v time > "$LOG" 2>&1 &
echo $! > "$PIDFILE"
sleep 1
rd_sh monkey -p "$PKG" -c android.intent.category.LAUNCHER 1 >/dev/null 2>&1
rd_wait_log "$LOG" '初始化 native-login scene' 90 || exit 2
sleep 2
rd_tap "$RD_TAP_LOGIN_X" "$RD_TAP_LOGIN_Y"
echo 'RD_TAP login'
rd_wait_log "$LOG" 'init bin config end' 180 || exit 3
sleep 4
rd_tap "$RD_TAP_ENTER_X" "$RD_TAP_ENTER_Y"; sleep 3; rd_tap "$RD_TAP_ENTER_X" "$RD_TAP_ENTER_Y"
echo 'RD_TAP enter'

# 进图判据一律要求三证齐全；原实现整段被 if [ -n RD_SERVERLOG ] 包住，
# 不传变量就静默跳过全部校验、仍打印 RD_FLOW_OK，等于把「没取证」报成「进图成功」。
if [ -n "$RD_SERVERLOG" ] && [ -f "$RD_SERVERLOG" ]; then
  rd_wait_count "$RD_SERVERLOG" 'C2S_3 ' "$BASELINE_C3" 120 || exit 4
  # 本轮连接标签：下面所有「世界初始化证据」都只认这个标签的行。
  # 用全文件计数时，别的连接/上一轮/副本分支留下的 SPAWN 会让计数早已 >0，等待瞬间返回 ⇒ 假绿。
  LOOK_TAG=$(rd_conn_tag "$RD_SERVERLOG")
  if [ -z "$LOOK_TAG" ]; then
    echo 'RD_FAIL 服务端日志里取不到本轮连接标签（没有 [#N] <- C2S_3 行）'
    exit 4
  fi
  if [ "$EXPECT_FUBEN" = "1" ]; then
    rd_wait_count "$RD_SERVERLOG" 'C2S_321 ' "$BASELINE_C321" 120 || exit 5
  fi
  if [ "$VERIFY" = "1" ]; then
    if [ -n "$EXPECT_MAP" ]; then
      # 非副本图（主城）没有 321 ⇒ 没有 COPY MAP MONSTER。等价证据是该图登录后的刷怪行，
      # 它同样发生在 M3 join 之后、由服务端在世界初始化完成时打出（第 234 轮实测 +1.5s）。
      if ! rd_wait_count "$RD_SERVERLOG" "[#$LOOK_TAG] SPAWN $EXPECT_MAP " 0 120; then
        echo "RD_FAIL 120s 内无 SPAWN $EXPECT_MAP（该图未刷怪或客户端未进图）"
        exit 6
      fi
      echo "RD_INWORLD_MAP $EXPECT_MAP"
    elif ! rd_wait_count "$RD_SERVERLOG" "[#$LOOK_TAG] COPY MAP MONSTER" 0 120; then
      # 321 到了但该地图没有刷怪配置时，服务端打 '321 skip:' 后 return，不会刷怪也不会回帧。
      # 这条现成日志能把「配置缺失」和「客户端没进图」分开，不必共用 exit 6。
      if grep -qF '321 skip:' "$RD_SERVERLOG"; then
        echo 'RD_FAIL 321 到达但该地图无刷怪配置（server log 有 321 skip）'
        exit 9
      fi
      echo 'RD_FAIL 120s 内无 COPY MAP MONSTER'
      exit 6
    fi
    # 进图标记走 MyLog，出厂包 FORCE_SHOW=!1 会整条吞掉；未装夹具包时必然超时，属假红。
    if ! rd_bundle_has_force_show; then
      echo 'RD_FAIL 设备 bundle 未开启 MyLog.FORCE_SHOW，logcat 不可能有进图标记（请走 rd-cycle.sh 或 RD_PUSH_BUNDLE=1）'
      exit 9
    fi
    rd_wait_enter_marker "$LOG" 120 || exit 7
  fi
fi
sleep 6
rd_shot "$TAG-world"
echo 'RD_FLOW_OK'
