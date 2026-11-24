#!/usr/bin/env bash
# 一键切换模拟器上的客户端模式（官服录制 / 私服可玩 / 查状态）。
#   bash tools/realdevice/rd-mode.sh status
#   bash tools/realdevice/rd-mode.sh official     # 卸私服包 → 装 input/yxmxt-base.apk（官方签名，可登官服）
#   bash tools/realdevice/rd-mode.sh rec          # official + 推 REC 只读录制补丁（tools/realdevice/rd-rec-setup.sh）
#   bash tools/realdevice/rd-mode.sh private      # 卸官服包 → 装备份私服包 + 还原试玩存档（可加 --serve 起服）
set -u
cd "$(dirname "$0")/../.." || exit 1
REPO=$(pwd)
ADB="/workspace/.tmp-adb/platform-tools/adb"
DEV=${RD_DEV:-192.168.1.221:5555}
PKG=com.yxmxt.hardtime.tt
ACT=$PKG/com.hd.gamesdk.common.utils_ui.activity.SplashActivity
BASE_APK=$REPO/input/yxmxt-base.apk
PRIV_APK=$REPO/backups/private-playable-20261123/yxmxt-clean-aligned-signed.apk
PRIV_WORLD=$REPO/backups/private-playable-20261123/world-rdserve.json
PLAY_WORLD=/workspace/.tmp/rdserve/world.json
MODE=status
if [ $# -ge 1 ]; then MODE=$1; fi

adbc() { "$ADB" -s "$DEV" "$@"; }

case "$MODE" in
  status)
    "$ADB" connect "$DEV" >/dev/null 2>&1
    echo "device: $(adbc get-state 2>&1)"
    echo "pkg:    $(adbc shell pm path $PKG 2>&1 | tr -d '\r')"
    adbc shell "md5sum /data/data/$PKG/files/update_res/assets/script/index.js 2>/dev/null" | tr -d '\r'
    ;;
  official|rec)
    "$ADB" connect "$DEV" >/dev/null 2>&1
    adbc shell am force-stop $PKG >/dev/null 2>&1
    adbc uninstall $PKG 2>&1 | tail -1
    adbc install "$BASE_APK" 2>&1 | tail -1
    adbc shell am start -n $ACT >/dev/null 2>&1
    echo "installed official base, wait for hot-update to 1.0.482"
    if [ "$MODE" = rec ]; then
      bash tools/realdevice/rd-rec-setup.sh 2>&1 | tail -20
    fi
    ;;
  private)
    "$ADB" connect "$DEV" >/dev/null 2>&1
    adbc shell am force-stop $PKG >/dev/null 2>&1
    adbc uninstall $PKG 2>&1 | tail -1
    adbc install "$PRIV_APK" 2>&1 | tail -1
    mkdir -p /workspace/.tmp/rdserve
    if [ -f "$PLAY_WORLD" ]; then cp -a "$PLAY_WORLD" "$PLAY_WORLD.bak-$(date +%s)"; fi
    cp -a "$PRIV_WORLD" "$PLAY_WORLD"
    echo "world restored: $PLAY_WORLD <- $PRIV_WORLD"
    if [ $# -ge 2 ] && [ "$2" = --serve ]; then
      bash tools/deliver.sh serve start 2>&1 | tail -5
    fi
    adbc shell am start -n $ACT >/dev/null 2>&1
    ;;
  *)
    sed -n '2,7p' "$0"; exit 2;;
esac
