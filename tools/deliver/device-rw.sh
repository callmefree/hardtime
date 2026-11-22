#!/bin/bash
# device-rw.sh — 真机/模拟器私有目录读写（第 266 轮入库）
#
# 为什么需要它：商业模拟器 adbd 默认是 shell 身份，`adb pull /data/data/<pkg>/...` 会
# Permission denied；热更路线 B 又必须读写 /data/data/<pkg>/files/update_res。
# 本脚本按固定顺序探测提权方式，并把「push 到 /sdcard/tmp + 提权 cp + 修属主」封装成函数，
# 供 rd-common.sh / rd-enter-game.sh / deploy-m4.sh 复用。
#
# 探测顺序（第一个成功即生效）：
#   1) adbd 直接 root：`adb root` 后 `adb shell id` 为 uid=0（MuMu 开 ROOT 后通常就是这条）
#   2) su 三种写法：`su -c id` / `su 0 id` / `/system/xbin/su -c id`
#   3) run-as（要求 APK android:debuggable=true，DBG_DEBUGGABLE=1 tools/build.sh 才打进去）
#   4) none：不可读写，调用方必须显式失败，不允许静默产出空结果
#
# 用法：
#   . tools/deliver/device-rw.sh
#   dr_detect
#   dr_shell "ls -la /data/data/com.yxmxt.hardtime.tt/files"
#   dr_push 本地文件 /data/data/<pkg>/files/update_res/assets/script/index.js
#   dr_pull /data/data/<pkg>/files/update_res/project.manifest ./project.manifest
#
# 环境变量：ADB、DR_DEV（-s 设备）、DR_PKG（默认 com.yxmxt.hardtime.tt）

ADB=${ADB:-/home/dsh/.dsh/plugins/rea-bundle/vendor/platform-tools/adb}
DR_PKG=${DR_PKG:-com.yxmxt.hardtime.tt}
DR_DEV=${DR_DEV:-}
DR_MODE=${DR_MODE:-}

_dr_adb() { if [ -n "$DR_DEV" ]; then $ADB -s "$DR_DEV" "$@"; else $ADB "$@"; fi; }

dr_detect() {
  if [ -n "$DR_MODE" ]; then echo "DR_MODE=$DR_MODE"; return 0; fi
  _dr_adb root >/dev/null 2>&1 || true
  _dr_adb wait-for-device >/dev/null 2>&1 || true
  if _dr_adb shell id 2>/dev/null | grep -q 'uid=0'; then
    DR_MODE=adbd-root; echo "DR_MODE=adbd-root"; return 0
  fi
  for cand in "su -c" "su 0" "/system/xbin/su -c"; do
    if _dr_adb shell "$cand id" 2>/dev/null | grep -q 'uid=0'; then
      DR_MODE="su:$cand"; echo "DR_MODE=$DR_MODE"; return 0
    fi
  done
  if _dr_adb shell run-as "$DR_PKG" id 2>/dev/null | grep -q 'uid='; then
    DR_MODE=run-as; echo "DR_MODE=run-as"; return 0
  fi
  DR_MODE=none; echo "DR_MODE=none"; return 1
}

dr_shell() {
  dr_detect >/dev/null 2>&1 || true
  case "$DR_MODE" in
    adbd-root) _dr_adb shell "$@" ;;
    su:*) _dr_adb shell "${DR_MODE#su:} $*" ;;
    run-as) _dr_adb shell run-as "$DR_PKG" "$@" ;;
    *) echo "DR_FAIL 私有目录不可读写（DR_MODE=none）" >&2; return 3 ;;
  esac
}

dr_app_ids() {
  dr_shell "stat -c %u:%g /data/data/$DR_PKG" 2>/dev/null | tr -d '\r' | tail -1
}

# 私有目录 push：push /sdcard/tmp → 提权 cp 到目标 → chown app uid:gid → chmod 600
dr_push() {
  local src=$1 dst=$2
  local tmp="/sdcard/tmp/dr-push-$$"
  _dr_adb shell mkdir -p /sdcard/tmp >/dev/null 2>&1
  _dr_adb push "$src" "$tmp" >/dev/null 2>&1 || { echo "DR_FAIL push /sdcard/tmp" >&2; return 4; }
  local ids; ids=$(dr_app_ids)
  local dir; dir=$(dirname "$dst")
  dr_shell "mkdir -p $dir" >/dev/null || { echo "DR_FAIL mkdir $dir" >&2; return 5; }
  # 逐级把新建目录的属主改回 app（mkdir -p 建的中间目录默认 root:root）
  if [ -n "$ids" ]; then
    local cur="$dir" stop="/data/data/$DR_PKG/files"
    while [ "$cur" != "$stop" ] && [ "$cur" != "/" ] && [ "$cur" != "." ]; do
      dr_shell "chown $ids $cur" >/dev/null 2>&1 || true
      cur=$(dirname "$cur")
    done
  fi
  dr_shell "cp -f $tmp $dst" >/dev/null || { echo "DR_FAIL cp $dst" >&2; return 5; }
  if [ -n "$ids" ]; then dr_shell "chown $ids $dst" >/dev/null 2>&1 || true; fi
  dr_shell "chmod 600 $dst" >/dev/null 2>&1 || true
  dr_shell "rm -f $tmp" >/dev/null 2>&1 || true
  return 0
}

# 私有目录 pull：提权 cp 到 /sdcard/tmp → adb pull
dr_pull() {
  local remote=$1 local=$2
  local tmp="/sdcard/tmp/dr-pull-$$"
  dr_shell "cp -f $remote $tmp" >/dev/null || { echo "DR_FAIL 提权读取 $remote" >&2; return 6; }
  dr_shell "chmod 644 $tmp" >/dev/null 2>&1 || true
  _dr_adb pull "$tmp" "$local" >/dev/null 2>&1 || { echo "DR_FAIL pull $tmp" >&2; return 7; }
  dr_shell "rm -f $tmp" >/dev/null 2>&1 || true
  return 0
}
