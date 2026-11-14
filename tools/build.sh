#!/usr/bin/env bash
# Repack + sign + (optionally) install the patched client.
#   tools/build.sh            -> build build/signed/*.apk
#   tools/build.sh install    -> also adb install + launch
set -euo pipefail
cd "$(dirname "$0")/.."
IP=${IP:-192.168.1.36:9100}
CDN=${CDN:-https://cdn.highgame.com.cn/azeroth_res/}
RES_CDN=${RES_CDN:-https://bsy2.highgame.com.cn/azeroth_res/}
JDK=/home/dsh/.dsh/plugins/rea-bundle/vendor/jdk/bin
ADB=/home/dsh/.dsh/plugins/rea-bundle/vendor/platform-tools/adb
python3 tools/repack.py input/yxmxt-base.apk build/yxmxt-local.apk --ip "$IP" --cdn "$CDN" --res-cdn "$RES_CDN"
PATH=$JDK:$PATH java -jar tools/bin/uber-apk-signer.jar -a build/yxmxt-local.apk \
  --ks build/debug.keystore --ksAlias hardtime --ksPass android --ksKeyPass android \
  -o build/signed 2>&1 | grep -E "zipalign success|sign success|verified|rror" || true
if [ "${1:-}" = "install" ]; then
  $ADB install -r build/signed/yxmxt-local-aligned-signed.apk | tail -1
  $ADB shell am force-stop com.yxmxt.hardtime.tt
  $ADB logcat -c
  $ADB shell am start -n com.yxmxt.hardtime.tt/com.hd.gamesdk.common.utils_ui.activity.SplashActivity | tail -1
fi
