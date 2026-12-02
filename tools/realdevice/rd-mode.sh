#!/usr/bin/env bash
# 一键切换模拟器上的客户端模式（官服录制 / 私服可玩 / 查状态）。
#   bash tools/realdevice/rd-mode.sh status
#   bash tools/realdevice/rd-mode.sh official     # 卸私服包 → 装 input/yxmxt-base.apk（官方签名，可登官服）
#   bash tools/realdevice/rd-mode.sh rec          # official + 推 REC 只读录制补丁（tools/realdevice/rd-rec-setup.sh）
#   bash tools/realdevice/rd-mode.sh private      # 卸官服包 → 装备份私服包 + 还原试玩存档（可加 --serve 起服）
set -u
cd "$(dirname "$0")/../.." || exit 1
REPO=$(pwd)
ADB=${ADB:-/workspace/.tmp-adb/platform-tools/adb}
DEV=${RD_DEV:-192.168.1.221:5555}
PKG=com.yxmxt.hardtime.tt
ACT=$PKG/com.hd.gamesdk.common.utils_ui.activity.SplashActivity
BASE_APK=$REPO/input/yxmxt-base.apk
PRIV_APK=$REPO/backups/private-playable-20261123/yxmxt-clean-aligned-signed.apk
PRIV_WORLD=$REPO/backups/private-playable-20261123/world-rdserve.json
OFFICIAL_UR=$REPO/backups/official-full-20261123/files/update_res
PLAY_WORLD=/workspace/.tmp/rdserve/world.json
PRIV_CDN=${RD_CDN_URL:-http://192.168.1.36:9100/}
PRIV_SVR=${RD_SVR_PARAM:-192.168.1.36:9100&tok&xgame&1}
PRIV_ACC=${RD_ACCOUNT:-test1}
HOTFIX_STAGE=${RD_HOTFIX_STAGE:-/workspace/.tmp/rd-hotfix-10486}
MODE=status
if [ $# -ge 1 ]; then MODE=$1; fi

adbc() { "$ADB" -s "$DEV" "$@"; }

case "$MODE" in
  status)
    "$ADB" connect "$DEV" >/dev/null 2>&1
    echo "device: $(adbc get-state 2>&1)"
    echo "pkg:    $(adbc shell pm path $PKG 2>&1 | tr -d '\r')"
    export ADB DR_DEV="$DEV" DR_PKG="$PKG"
    . tools/deliver/device-rw.sh
    dr_detect >/dev/null 2>&1 || true
    echo "js:     $(dr_shell "md5sum /data/data/$PKG/files/update_res/assets/script/index.js 2>/dev/null" 2>/dev/null | tr -d '\r')"
    ;;
  official|rec)
    "$ADB" connect "$DEV" >/dev/null 2>&1
    adbc shell am force-stop $PKG >/dev/null 2>&1
    adbc uninstall $PKG 2>&1 | tail -1
    adbc install "$BASE_APK" 2>&1 | tail -1
    adbc shell am start -n $ACT >/dev/null 2>&1
    echo "installed official base, wait for hot-update to 1.0.486"
    if [ "$MODE" = rec ]; then
      bash tools/realdevice/rd-rec-setup.sh 2>&1 | tail -20
    fi
    ;;
  private)
    [ -d "$OFFICIAL_UR" ] || { echo "ABORT missing official update_res: $OFFICIAL_UR" >&2; exit 2; }
    mkdir -p "$HOTFIX_STAGE"
    python3 tools/realdevice/build-private-hotfix.py \
      --src-dir "$OFFICIAL_UR" \
      --out-dir "$HOTFIX_STAGE/patch" \
      --cdn "$PRIV_CDN" \
      --server "$PRIV_SVR" || exit 2
    HOTFIX_JS_MD5=$(md5sum "$HOTFIX_STAGE/patch/assets/script/index.js" | awk '{print $1}')

    "$ADB" connect "$DEV" >/dev/null 2>&1
    adbc shell am force-stop $PKG >/dev/null 2>&1
    adbc uninstall $PKG 2>&1 | tail -1
    adbc install "$PRIV_APK" 2>&1 | tail -1

    export ADB DR_DEV="$DEV" DR_PKG="$PKG"
    . tools/deliver/device-rw.sh
    dr_detect || { echo "ABORT root/run-as unavailable for $DEV" >&2; exit 3; }
    APP_IDS=$(dr_app_ids)

    # 预置隐私已同意标记，避免 SplashActivity 首次弹窗卡住启动
    cat > "$HOTFIX_STAGE/HDSDK.SpCache.xml" << 'XMLEOF'
<?xml version='1.0' encoding='utf-8' standalone='yes' ?>
<map>
    <string name="IsStartApp">1</string>
    <string name="channelid"></string>
</map>
XMLEOF
    dr_push "$HOTFIX_STAGE/HDSDK.SpCache.xml" "/data/data/$PKG/shared_prefs/HDSDK.SpCache.xml" || { echo "ABORT push HDSDK.SpCache.xml" >&2; exit 4; }
    dr_shell "chmod 771 /data/data/$PKG/shared_prefs && chmod 660 /data/data/$PKG/shared_prefs/HDSDK.SpCache.xml" >/dev/null 2>&1 || true

    # 打包并推送完整 1.0.486 update_res + 私服补丁（tar 单包推送，避免 2500 次 adb push）
    UR_BASE_TAR="$HOTFIX_STAGE/update_res_base.tar.gz"
    UR_PATCH_TAR="$HOTFIX_STAGE/update_res_patch.tar.gz"
    tar -czf "$UR_BASE_TAR" --exclude='./assets/script/index.js' --exclude='./project.manifest' -C "$OFFICIAL_UR" .
    tar -czf "$UR_PATCH_TAR" -C "$HOTFIX_STAGE/patch" .
    adbc shell mkdir -p /sdcard/tmp >/dev/null 2>&1
    adbc push "$UR_BASE_TAR" /sdcard/tmp/ur_base.tar.gz >/dev/null || { echo "ABORT push ur_base" >&2; exit 4; }
    adbc push "$UR_PATCH_TAR" /sdcard/tmp/ur_patch.tar.gz >/dev/null || { echo "ABORT push ur_patch" >&2; exit 4; }
    UR_REMOTE="/data/data/$PKG/files/update_res"
    dr_shell "rm -rf $UR_REMOTE && mkdir -p $UR_REMOTE && tar -xzf /sdcard/tmp/ur_base.tar.gz -C $UR_REMOTE && tar -xzf /sdcard/tmp/ur_patch.tar.gz -C $UR_REMOTE && rm -f /sdcard/tmp/ur_base.tar.gz /sdcard/tmp/ur_patch.tar.gz" || { echo "ABORT unpack update_res" >&2; exit 4; }
    if [ -n "$APP_IDS" ]; then
      dr_shell "chown -R $APP_IDS /data/data/$PKG/files" >/dev/null 2>&1 || true
    fi
    DEV_MD5=$(dr_shell "md5sum $UR_REMOTE/assets/script/index.js" 2>/dev/null | tr -d '\r' | awk '{print $1}')
    [ "$DEV_MD5" = "$HOTFIX_JS_MD5" ] || { echo "ABORT device index.js md5 $DEV_MD5 != $HOTFIX_JS_MD5" >&2; exit 4; }

    # 生成或更新 jsb.sqlite：注入 HotUpdateSearchPaths + lastupdatever + 默认账号
    SQL_REMOTE="/data/data/$PKG/databases/jsb.sqlite"
    rm -f "$HOTFIX_STAGE/jsb.sqlite"
    dr_pull "$SQL_REMOTE" "$HOTFIX_STAGE/jsb.sqlite" >/dev/null 2>&1 || true
    python3 - "$HOTFIX_STAGE/jsb.sqlite" "$PRIV_ACC" << 'PYEOF'
import json, sqlite3, sys
db_path, acc = sys.argv[1], sys.argv[2]
search_paths = json.dumps([
    "/data/user/0/com.yxmxt.hardtime.tt/files/update_res/",
    "@assets/assets/resources/native/cd/",
    "@assets/data/",
    "@assets/Resources/",
    "@assets/",
], separators=(',', ':'))
con = sqlite3.connect(db_path)
con.execute("CREATE TABLE IF NOT EXISTS android_metadata (locale TEXT)")
if not con.execute("SELECT 1 FROM android_metadata LIMIT 1").fetchone():
    con.execute("INSERT INTO android_metadata(locale) VALUES ('en_US')")
con.execute("CREATE TABLE IF NOT EXISTS data(key TEXT PRIMARY KEY, value TEXT)")
con.execute("INSERT OR REPLACE INTO data(key, value) VALUES (?, ?)", ("HotUpdateSearchPaths", search_paths))
con.execute("INSERT OR REPLACE INTO data(key, value) VALUES (?, ?)", ("lastupdatever", "1.0.486"))
cur_acc = con.execute("SELECT value FROM data WHERE key='lastAccount'").fetchone()
if not cur_acc or not cur_acc[0]:
    con.execute("INSERT OR REPLACE INTO data(key, value) VALUES (?, ?)", ("lastAccount", acc))
con.commit()
con.close()
PYEOF
    dr_push "$HOTFIX_STAGE/jsb.sqlite" "$SQL_REMOTE" || { echo "ABORT push jsb.sqlite" >&2; exit 5; }
    dr_shell "chmod 771 /data/data/$PKG/databases && chmod 660 $SQL_REMOTE && rm -f ${SQL_REMOTE}-journal" >/dev/null 2>&1 || true
    echo "hotfix 1.0.486 deployed: md5=$DEV_MD5"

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
