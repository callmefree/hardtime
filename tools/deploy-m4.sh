#!/usr/bin/env bash
# M4 重定向补丁 —— 部署编排（离线准备 + 状态机 dryrun 回归 + 真机 --keep/回滚）。
# 不改动已定稿的第 3 项取证工具链；运行时从模板派生 M4 版 verify（只替换 3 行）。
# 用法: bash tools/deploy-m4.sh --check-only   # 仅离线准备 + dryrun 6/6，零设备交互
#       bash tools/deploy-m4.sh --dryrun       # 同 --check-only
#       bash tools/deploy-m4.sh --keep         # 真机 --keep 部署（需显式授权）
#       bash tools/deploy-m4.sh                # 真机部署后自动回滚到官方基线
set -Eeuo pipefail
TOOLS=$(cd $(dirname $0) && pwd)
# 第 258 轮：工作根与工具链改成环境变量优先（DELIVER_* / ADB / DEV），缺省值与旧硬编码等价，
# 这样 tools/deliver.sh 能一条命令换根，而直接 bash tools/deploy-m4.sh 的行为不变。
DEPLOY=${DELIVER_DEPLOY:-/workspace/.tmp/hotpatch-m4-deploy}
TOOLS_M4=${DELIVER_TOOLS_M4:-/workspace/.tmp/hotpatch-m4-tools}
MODE=
if [ $# -gt 0 ]; then MODE=$1; fi
python3 $TOOLS/deploy-m4-prepare.py
bash -n $DEPLOY/verify-m4.sh
bash -n $TOOLS_M4/hotpatch-verify.sh
echo DEPLOY_SYNTAX_OK
echo RUN_dryrun_6_branch_M4
TOOLS=$TOOLS_M4 HOTPATCH_ROOT=$DEPLOY bash $TOOLS/hotpatch-verify-dryrun.sh
if [ $MODE = --check-only ] || [ $MODE = --dryrun ]; then
  echo DEPLOY_OFFLINE_OK_zero_device_writes
  exit 0
fi
ADB=${ADB:-/home/dsh/.dsh/plugins/rea-bundle/vendor/platform-tools/adb}
DEV=${DEV:-192.168.1.221:5555}
D=/data/data/com.yxmxt.hardtime.tt/files/update_res
$ADB connect $DEV >/dev/null 2>&1 || true
# 第 266 轮：这两个 md5 读的是私有目录，adbd 非 root 时裸 adb shell 会返回空串
# 从而把「没读到」误判成 ABORT_device_not_on_official_baseline。改走 device-rw.sh 提权读。
. "$(cd "$(dirname "$0")/deliver" && pwd)/device-rw.sh"
DR_DEV=$DEV
J0=$(dr_shell md5sum $D/assets/script/index.js 2>/dev/null | awk '{print $1}' | tail -1)
M0=$(dr_shell md5sum $D/project.manifest 2>/dev/null | awk '{print $1}' | tail -1)
echo DEVICE_PRECHECK_js=$J0 man=$M0
[ $J0 = 6c83ee6121b435d7813dea5e5e08ed44 ] || { echo ABORT_device_not_on_official_baseline; exit 2; }
[ $M0 = ff230bc4ad3c53614ebe6cf2a5f8eef0 ] || { echo ABORT_manifest_not_on_official_baseline; exit 2; }
echo DEPLOY_device_mode=$MODE ROOT=$DEPLOY
if [ -n $MODE ]; then
  exec bash $DEPLOY/verify-m4.sh $MODE
else
  exec bash $DEPLOY/verify-m4.sh
fi
