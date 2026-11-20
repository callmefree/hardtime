#!/bin/sh
# 真机验收公共环境与助手函数（POSIX sh，被同目录其它脚本 source）
#
# 关键坐标（900x1600，SDY_AN00 云机实测）：
#   登录按钮 (449,1400)；角色选择「进入游戏」(450,1345)
# 进图判定：服务端日志出现 COPY MAP MONSTER / C2S_350（客户端进入世界后才拉地图怪物）
# 说明：客户端 MyLog 在发行包被静音，无法用 JS 日志判断进图，必须用服务端帧/日志。
set -u
ADB=${ADB:-/workspace/.tmp-adb/platform-tools/adb}
RD_DEV=${RD_DEV:-192.168.1.221:5555}
PKG=${PKG:-com.yxmxt.hardtime.tt}
RD_OUT=${RD_OUT:-/workspace/.tmp/realdevice}
DEV_SCRIPT=/data/data/$PKG/files/update_res/assets/script/index.js
RD_TAP_LOGIN_X=${RD_TAP_LOGIN_X:-449}
RD_TAP_LOGIN_Y=${RD_TAP_LOGIN_Y:-1400}
RD_TAP_ENTER_X=${RD_TAP_ENTER_X:-450}
RD_TAP_ENTER_Y=${RD_TAP_ENTER_Y:-1345}

rd_sh() { $ADB -s "$RD_DEV" shell "$@"; }
rd_tap() { rd_sh input tap "$1" "$2" >/dev/null 2>&1; }
rd_shot() { $ADB -s "$RD_DEV" exec-out screencap -p > "$RD_OUT/$1.png" 2>/dev/null; echo "RD_SHOT $RD_OUT/$1.png"; }
rd_md5_dev() { rd_sh md5sum "$DEV_SCRIPT" | awk '{print $1}'; }

# rd_wait_log <file> <fixed-string> [timeout_s]
rd_wait_log() {
  _f=$1; _p=$2; _to=${3:-90}; _i=0
  while [ $_i -lt $_to ]; do
    if grep -qF "$_p" "$_f" 2>/dev/null; then echo "RD_WAIT OK [$_p] +${_i}s"; return 0; fi
    sleep 1; _i=$((_i+1))
  done
  echo "RD_WAIT TIMEOUT [$_p] +${_to}s"; return 1
}

# rd_wait_count <file> <fixed-string> <baseline> [timeout_s] —— 等出现次数超过基线
rd_wait_count() {
  _f=$1; _p=$2; _b=$3; _to=${4:-120}; _i=0
  while [ $_i -lt $_to ]; do
    _n=$(grep -cF "$_p" "$_f" 2>/dev/null || true)
    if [ "${_n:-0}" -gt "$_b" ]; then echo "RD_WAIT_COUNT OK [$_p] ${_b}->${_n} +${_i}s"; return 0; fi
    sleep 1; _i=$((_i+1))
  done
  echo "RD_WAIT_COUNT TIMEOUT [$_p] base=$_b +${_to}s"; return 1
}