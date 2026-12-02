#!/usr/bin/env bash
# v0.1 真机验收小工具（只用 adb，不 root、不 push 应用数据）。
# 用法：
#   tools/release/device.sh install [apk]
#   tools/release/device.sh start|stop|shot <name>|logcat <name>|dump <name>|tap X Y|text STR
set -euo pipefail
ADB="${ADB:-/home/dsh/.dsh/plugins/rea-bundle/vendor/platform-tools/adb}"
SERIAL="${SERIAL:-192.168.1.223:5555}"
PKG="com.yxmxt.hardtime.tt"
ACT="com.yxmxt.hardtime.tt/com.hd.gamesdk.common.utils_ui.activity.SplashActivity"
OUT="${OUT:-/workspace/.tmp/release-v01}"
mkdir -p "$OUT/shots" "$OUT/logs"
cmd="${1:-}"; shift || true
case "$cmd" in
  install)
    apk="${1:-build/release/hardtime-v0.1-lan.apk}"
    "$ADB" -s "$SERIAL" uninstall "$PKG" >/dev/null 2>&1 || true
    "$ADB" -s "$SERIAL" install -r "$apk" | tail -2
    "$ADB" -s "$SERIAL" logcat -c
    ;;
  start)
    "$ADB" -s "$SERIAL" shell am start -n "$ACT" | tail -2
    ;;
  stop)
    "$ADB" -s "$SERIAL" shell am force-stop "$PKG"
    ;;
  shot)
    name="${1:-shot}"
    "$ADB" -s "$SERIAL" exec-out screencap -p > "$OUT/shots/$name.png"
    echo "$OUT/shots/$name.png"
    ;;
  logcat)
    name="${1:-logcat}"
    "$ADB" -s "$SERIAL" logcat -d > "$OUT/logs/$name.txt"
    wc -l "$OUT/logs/$name.txt"
    ;;
  dump)
    name="${1:-ui}"
    "$ADB" -s "$SERIAL" shell uiautomator dump /sdcard/v01ui.xml >/dev/null 2>&1
    "$ADB" -s "$SERIAL" pull /sdcard/v01ui.xml "$OUT/logs/$name.xml" >/dev/null 2>&1
    echo "$OUT/logs/$name.xml"
    ;;
  tap)
    "$ADB" -s "$SERIAL" shell input tap "${1:?x}" "${2:?y}"
    ;;
  text)
    "$ADB" -s "$SERIAL" shell input text "${1:?text}"
    ;;
  *)
    echo "usage: device.sh install [apk] | start | stop | shot <name> | logcat <name> | dump <name> | tap X Y | text STR" >&2
    exit 2
    ;;
esac
