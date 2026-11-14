#!/usr/bin/env bash
# 从「断开提示 / 选角界面」一路点进地图：断开确定(464,904) → 进入游戏(450,1470)
set -u
ADB=/home/dsh/.dsh/plugins/rea-bundle/vendor/platform-tools/adb
$ADB shell input tap 464 904; sleep 7
$ADB shell input tap 450 1470; sleep 14
echo "into-game done"
