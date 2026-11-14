#!/usr/bin/env bash
# 进入游戏并连续放技能，用于单机闭环真机验证。
# 用法: bash tools/play.sh [次数] [间隔ms]
set -u
ADB=/home/dsh/.dsh/plugins/rea-bundle/vendor/platform-tools/adb
N="${1:-6}"
GAP="${2:-1800}"
$ADB shell am force-stop com.yxmxt.hardtime.tt
$ADB shell am start -n com.yxmxt.hardtime.tt/com.hd.gamesdk.common.utils_ui.activity.SplashActivity >/dev/null
sleep 28
$ADB shell input tap 450 1420      # 进入游戏
sleep 14
for i in $(seq 1 "$N"); do
  $ADB shell input tap 270 1268    # 技能 1
  sleep "$(echo "scale=3; $GAP/1000" | bc)"
done
echo "taps done: $N"
