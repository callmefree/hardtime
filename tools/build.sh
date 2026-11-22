#!/usr/bin/env bash
# Repack + sign + (optionally) install the patched client.
#   tools/build.sh            -> build build/signed/*.apk
#   tools/build.sh install    -> also adb install + launch
set -euo pipefail
cd "$(dirname "$0")/.."
IP=${IP:-192.168.1.36:9100}
CDN=${CDN:-https://cdn.highgame.com.cn/azeroth_res/}
RES_CDN=${RES_CDN:-https://bsy2.highgame.com.cn/azeroth_res/}
# 第 258 轮：工具链与基线 apk 改成环境变量优先（JDK/ADB/APK），缺省值等价旧硬编码，
# 换机器时不必改源码；tools/deliver.sh apk 也走这里。
JDK=${JDK:-/home/dsh/.dsh/plugins/rea-bundle/vendor/jdk/bin}
ADB=${ADB:-/home/dsh/.dsh/plugins/rea-bundle/vendor/platform-tools/adb}
APK=${APK:-input/yxmxt-base.apk}
OUT_APK=${OUT_APK:-build/yxmxt-local.apk}
SIGNED=${SIGNED:-build/signed/$(basename "${OUT_APK%.apk}")-aligned-signed.apk}
python3 tools/repack.py "$APK" "$OUT_APK" --ip "$IP" --cdn "$CDN" --res-cdn "$RES_CDN"
PATH=$JDK:$PATH java -jar tools/bin/uber-apk-signer.jar -a "$OUT_APK" \
  --ks build/debug.keystore --ksAlias hardtime --ksPass android --ksKeyPass android \
  -o build/signed 2>&1 | grep -E "zipalign success|sign success|verified|rror" || true
if [ "${1:-}" = "install" ]; then
  $ADB install -r "$SIGNED" | tail -1
  $ADB shell am force-stop com.yxmxt.hardtime.tt
  $ADB logcat -c
  $ADB shell am start -n com.yxmxt.hardtime.tt/com.hd.gamesdk.common.utils_ui.activity.SplashActivity | tail -1
fi
