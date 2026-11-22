#!/bin/bash
# 真机验收公共环境与助手函数（bash，被同目录其它脚本 source）
#
# 关键坐标（900x1600，SDY_AN00 云机实测）：
#   登录按钮 (449,1400)；角色选择「进入游戏」(450,1345)
# 进图判定：服务端日志出现 COPY MAP MONSTER（客户端进入世界后才拉地图怪物）。
#   副本/BOSS 视图的证据是 C2S_321；C2S_350 是另一条独立路径（FubenView.onShowSpecialFuben /
#   TeamMapFubenView 都会发），与 321 无先后保证，不能拿它当进图判据。
# 说明：客户端 MyLog 在发行包被静音（FORCE_SHOW=!1），JS 日志判断不了进图，只能用服务端帧/日志；
#   夹具包（rd-build-bundle.mjs）会把 FORCE_SHOW 改成 !0，那时 logcat 的进图标记才可用。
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

# 第 266 轮：私有目录读写统一走 tools/deliver/device-rw.sh（adbd root / su / run-as 自动探测），
# 不要再用裸 adb pull/push 打 /data/data（商业模拟器 adbd 非 root 会 Permission denied）。
. "$(cd "$(dirname "${BASH_SOURCE[0]}")/../deliver" && pwd)/device-rw.sh"
DR_DEV=$RD_DEV
DR_PKG=$PKG
rd_sh() { $ADB -s "$RD_DEV" shell "$@"; }
rd_root_shell() { dr_shell "$@"; }
rd_push_private() { dr_push "$1" "$2"; }
rd_pull_private() { dr_pull "$1" "$2"; }
rd_tap() { rd_sh input tap "$1" "$2" >/dev/null 2>&1; }
# 截图必须原子且可验：先写 .part，校验 PNG 头与最小体积后再 mv。
# 旧实现把 stderr 丢进 /dev/null 且不校验，screencap 失败会留下空文件或上一轮旧图，
# 让 RD-3A.10「世界层已渲染」变成恒真（第236轮审计 P0-1）。
rd_shot() {
  local _p="$RD_OUT/$1.png" _tmp="$RD_OUT/$1.png.part" _sz=0
  rm -f "$_p" "$_tmp"
  if ! $ADB -s "$RD_DEV" exec-out screencap -p > "$_tmp" 2>"$RD_OUT/$1.shot.err"; then
    rm -f "$_tmp"
    echo "RD_SHOT_FAIL $1 rc=screencap"
    return 1
  fi
  _sz=$(wc -c < "$_tmp" 2>/dev/null || echo 0)
  if [ "$_sz" -lt 20000 ] || [ "$(head -c 4 "$_tmp" | od -An -tx1 | tr -d ' \n')" != "89504e47" ]; then
    rm -f "$_tmp"
    echo "RD_SHOT_FAIL $1 bytes=$_sz (空文件或非 PNG)"
    return 1
  fi
  mv "$_tmp" "$_p"
  echo "RD_SHOT $_p bytes=$_sz"
}
rd_md5_dev() { dr_shell md5sum "$DEV_SCRIPT" 2>/dev/null | awk '{print $1}' | tail -1; }
# 设备上是否已装夹具包（MyLog.FORCE_SHOW=!0）。用字符串 grep，避免依赖本地文件副本。
rd_bundle_has_force_show() { dr_shell grep -q "FORCE_SHOW=!0" "$DEV_SCRIPT" >/dev/null 2>&1; }

# 进图标记二选一：任一标记计数 > 0 即算客户端已进主界面。
# 用 LC_ALL=C 做纯字节比对：脚本与 logcat 都是 UTF-8，避免 locale 影响中文匹配；
# grep -cF 是子串匹配，末行没换行也照样命中，不会漏判。
# 捕获文件由 rd-enter-game.sh 在 logcat -c 之后重新采集，不接受旧缓冲的历史命中。
rd_wait_enter_marker() {
  local _f=$1 _to=${2:-120} _i=0 _a=0 _x=0
  while [ $_i -lt $_to ]; do
    _a=$(LC_ALL=C grep -cF 'enter game call back, load main ui' "$_f" 2>/dev/null || true)
    _x=$(LC_ALL=C grep -cF '[HexGameManager] : 地图加载实例完成!' "$_f" 2>/dev/null || true)
    if [ "${_a:-0}" -gt 0 ] || [ "${_x:-0}" -gt 0 ]; then
      echo "RD_ENTER_MARKER OK (+$_i s) enter=$_a hex=$_x"; return 0
    fi
    sleep 1; _i=$((_i+1))
  done
  echo "RD_ENTER_MARKER TIMEOUT (+$_to s) enter=${_a:-0} hex=${_x:-0}"; return 1
}

# rd_wait_log <file> <fixed-string> [timeout_s]
rd_wait_log() {
  local _f=$1 _p=$2 _to=${3:-90} _i=0
  while [ $_i -lt $_to ]; do
    if grep -qF "$_p" "$_f" 2>/dev/null; then echo "RD_WAIT OK [$_p] +${_i}s"; return 0; fi
    sleep 1; _i=$((_i+1))
  done
  echo "RD_WAIT TIMEOUT [$_p] +${_to}s"; return 1
}

# rd_conn_tag <serverlog> —— 取最近一次登录的连接标签（纯数字，如 118）。
# 用途：只统计「本轮这个连接」产生的行。全文件计数会把别的连接（别的玩家、上一轮、副本/MOTA 分支）
# 的 SPAWN / COPY MAP MONSTER 也算进来，基线与增量一起漂移，假绿就是这么来的（第 234 轮审计）。
rd_conn_tag() {
  local _f=$1 _t=""
  _t=$(grep -oE '\[#[0-9]+\] <- C2S_3 ' "$_f" 2>/dev/null | tail -1 | grep -oE '[0-9]+' | head -1 || true)
  printf '%s' "${_t:-}"
}

# rd_wait_count <file> <fixed-string> <baseline> [timeout_s] —— 等出现次数超过基线
rd_wait_count() {
  local _f=$1 _p=$2 _b=$3 _to=${4:-120} _i=0 _n=0
  while [ $_i -lt $_to ]; do
    _n=$(grep -cF "$_p" "$_f" 2>/dev/null || true)
    if [ "${_n:-0}" -gt "$_b" ]; then echo "RD_WAIT_COUNT OK [$_p] ${_b}->${_n} +${_i}s"; return 0; fi
    sleep 1; _i=$((_i+1))
  done
  echo "RD_WAIT_COUNT TIMEOUT [$_p] base=$_b cur=${_n:-0} +${_to}s"; return 1
}
