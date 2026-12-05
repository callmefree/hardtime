#!/usr/bin/env bash
# 交付链顶层编排（第 258 轮）——把散落在文档里的 5-6 条手敲命令收成一条。
#
# 只做编排：不重写任何构建逻辑。构建/部署仍由
#   tools/build-hotpatch.py（B2 热更补丁）→ tools/deploy-m4-prepare.py（B3 平铺 + 派生 verify）
#   → tools/deploy-m4.sh（B4 状态机 dryrun / 真机 --keep）→ tools/realdevice/rd-*.sh（B5-B7 真机一轮）
#   → tools/build.sh（路线 A：APK 重打包 + 签名）负责；本脚本只按真实顺序串起来 + 统一工作根。
# 完整链路与前置见 docs/delivery.md（单点真源）。
#
# 用法：
#   bash tools/deliver.sh preflight [--offline]      # L0 前置一次性检查（--offline 不碰端口/设备）
#   bash tools/deliver.sh prepare [--check-only]     # B2 补丁构建（七步自检；两次构建字节一致）
#   bash tools/deliver.sh client                     # B3 平铺 + 派生 M4 verify + dryrun 6/6 分支
#   bash tools/deliver.sh bundle                     # B5 真机夹具 bundle（CDN 指本地 9200）
#   bash tools/deliver.sh serve [start|stop|status]   # L0 本地 CDN 9200 + rd-serve 起服（+ 宿主中继提示）
#   bash tools/deliver.sh cycle [tag]                 # B6/B7 一轮真机验收（需设备 + 服务端已起）
#   bash tools/deliver.sh root-check                  # 真机提权体检（adbd root → su → run-as）+ 私有目录读写自测
#   bash tools/deliver.sh watch                       # 真机试玩监控（服务端日志 + 流量 + logcat，只报真错误）
#   bash tools/deliver.sh apk [install]               # 路线 A：重打包 + 签名（install 会覆盖设备安装）
#   bash tools/deliver.sh all                         # prepare + client + bundle
#   bash tools/deliver.sh print-constants             # 打印当前补丁常量（替代文档手写 md5）
#
# 环境变量（全部可选；默认值与第 257 轮之前的硬编码等价，向后兼容）：
#   DELIVER_ROOT  工作根，默认 /workspace/.tmp（其下 hotpatch-m4/、hotpatch-m4-deploy/、hotpatch-m4-tools/、rd/）
#   DELIVER_BASE  仓库根，默认本脚本的上一级
#   APK           官方基线 apk，默认 input/yxmxt-base.apk
#   CDN_PORT      本地 CDN 端口，默认 9200；CDN_UPSTREAM 默认官方资源域；CDN_ROOT 默认 ${DELIVER_ROOT}/cdn
#   ADB / DEV     真机工具链（透传给 deploy-m4.sh / build.sh）
#   RD_*          透传给 tools/realdevice/*（RD_OUT/RD_TRAFFIC/RD_SERVERLOG/RD_WORLD/RD_EXPECT_MAP…）
#
# 退出码：0 成功；2 前置/参数错；其余透传被编排脚本的退出码。
set -Eeuo pipefail

HERE=$(cd "$(dirname "$0")" && pwd)
BASE=${DELIVER_BASE:-$(cd "$HERE/.." && pwd)}
ROOT=${DELIVER_ROOT:-/workspace/.tmp}

HB=$ROOT/hotpatch-m4
HB_BUILD=$HB/patch
HB_BACKUP=$HB/backup
HB_CONST=$HB/constants.txt
DEPLOY=$ROOT/hotpatch-m4-deploy
TOOLS_M4=$ROOT/hotpatch-m4-tools
BUNDLE_OUT=${RD_BUNDLE_OUT:-$ROOT/rd/bundle/index.js}

PATCH_SPEC=tools/hotpatch-patches-m4.json
BASE_RES=backups/official-full-20261123/files/update_res
APK=${APK:-input/yxmxt-base.apk}
CDN_PORT=${CDN_PORT:-9200}
CDN_ROOT=${CDN_ROOT:-$ROOT/cdn}
CDN_UPSTREAM=${CDN_UPSTREAM:-https://bsy2.highgame.com.cn/azeroth_res}
CDN_LOG=$ROOT/cdn-proxy.log
CDN_PID=$ROOT/cdn-proxy.pid
BASE_JS_SIZE=9958722
BASE_JS_MD5=6c83ee6121b435d7813dea5e5e08ed44
BASE_MAN_MD5=ff230bc4ad3c53614ebe6cf2a5f8eef0

cd "$BASE"

# 子脚本共用的工作根：显式导出，避免「上游写 /workspace/.tmp、下游读另一个」的隐式契约。
export DELIVER_ROOT="$ROOT" DELIVER_BASE="$BASE"
export DELIVER_BUILD="$HB_BUILD" DELIVER_OFFICIAL="$HB_BACKUP" \
       DELIVER_DEPLOY="$DEPLOY" DELIVER_TOOLS_M4="$TOOLS_M4" DELIVER_CONSTANTS="$HB_CONST"

say() { printf '%s\n' "$*"; }
die() { printf 'DELIVER_FAIL %s\n' "$*" >&2; exit 2; }

md5of() { md5sum "$1" 2>/dev/null | awk '{print $1}'; }
size_of() { stat -c %s "$1" 2>/dev/null || echo 0; }
port_open() {
  node -e "const n=require('net');const s=n.connect(+process.argv[1],'127.0.0.1');s.on('connect',()=>{s.destroy();process.exit(0)});s.on('error',()=>process.exit(1));setTimeout(()=>process.exit(1),600)" "$1" 2>/dev/null
}

cmd_preflight() {
  local offline=0
  for a in "$@"; do [ "$a" = "--offline" ] && offline=1; done
  local fails=0 warns=0
  ok()  { say "  PASS  $*"; }
  warn(){ say "  WARN  $*"; warns=$((warns+1)); }
  bad() { say "  FAIL  $*"; fails=$((fails+1)); }
  say "DELIVER_PREFLIGHT root=$ROOT repo=$BASE offline=$offline"

  # L0.1 官方热更基线（B1）：仓库内已入库，尺寸 + md5 双断言（基线升级靠这里先红）
  local js=$BASE_RES/assets/script/index.js man=$BASE_RES/project.manifest
  if [ ! -f "$js" ]; then bad "缺热更基线 $BASE_RES/assets/script/index.js（仓库应入库）"
  else
    if [ "$(size_of "$js")" = "$BASE_JS_SIZE" ]; then ok "基线 index.js size=$BASE_JS_SIZE"; else bad "基线 index.js size=$(size_of "$js") != $BASE_JS_SIZE（基线被换？先更新 $PATCH_SPEC 的 src_expect）"; fi
    if [ "$(md5of "$js")" = "$BASE_JS_MD5" ]; then ok "基线 index.js md5=$BASE_JS_MD5"; else bad "基线 index.js md5=$(md5of "$js") != $BASE_JS_MD5"; fi
  fi
  if [ -f "$man" ]; then
    if [ "$(md5of "$man")" = "$BASE_MAN_MD5" ]; then ok "基线 project.manifest md5 OK"; else bad "基线 project.manifest md5=$(md5of "$man") != $BASE_MAN_MD5"; fi
  else bad "缺基线 project.manifest"; fi

  # B2 补丁 spec
  if [ -f "$PATCH_SPEC" ]; then ok "补丁 spec $PATCH_SPEC"; else bad "缺补丁 spec $PATCH_SPEC"; fi

  # L0.4 官方基线备份（deploy-m4-prepare.py 的输入，含回滚侧文件）
  local miss=0 f
  for f in index.js project.manifest jsb.sqlite device-state.txt; do
    if [ ! -f "$HB_BACKUP/$f" ]; then warn "缺官方基线备份 $HB_BACKUP/$f（首次接设备需从手机抓，见 docs/delivery.md L0.4；client 子命令需要它）"; miss=1; fi
  done
  if [ $miss -eq 0 ]; then ok "官方基线备份齐全 $HB_BACKUP"; fi

  # 路线 A 输入
  if [ -f "$APK" ]; then
    ok "官方 APK $APK size=$(size_of "$APK")"
    if [ "$(size_of "$APK")" = 64527274 ]; then ok "APK size=64527274（文档口径）"; else warn "APK size=$(size_of "$APK") != 64527274，文档口径过期或换了基线"; fi
  else warn "缺 $APK（路线 A 需要；input/ 被 .gitignore 忽略，新机器按 docs/delivery.md A1 放回）"; fi
  if [ -f tools/bin/uber-apk-signer.jar ]; then ok "签名器 tools/bin/uber-apk-signer.jar"; else warn "缺签名器（路线 A 需要）"; fi
  if [ -f build/debug.keystore ]; then ok "调试证书 build/debug.keystore"; else warn "缺调试证书（路线 A 需要）"; fi

  # L0.1 存档（rd-serve 默认读 server/data/world.json）
  local w=${RD_SRC_WORLD:-server/data/world.json}
  if [ -f "$w" ]; then ok "服务端存档 $w"; else bad "缺服务端存档 $w（rd-serve 起服需要；server/data/ 未入库，按 docs/delivery.md L0.1 生成）"; fi

  if [ $offline -eq 1 ]; then
    say "DELIVER_PREFLIGHT_DONE fails=$fails warns=$warns (offline：跳过端口/设备检查)"
  else
    if port_open "$CDN_PORT"; then warn "端口 $CDN_PORT 已被占用（本地 CDN 可能已在跑；serve start 会跳过启动）"; else ok "端口 $CDN_PORT 空闲"; fi
    if port_open 9100; then say "  INFO  9100 已在监听（服务端已起，rd-serve start 会拒起）"; else say "  INFO  9100 未监听（cycle 前必须 serve start）"; fi
    local adb=${ADB:-/home/dsh/.dsh/plugins/rea-bundle/vendor/platform-tools/adb}
    if [ -x "$adb" ]; then
      ok "adb $adb"
      local devs; devs=$("$adb" devices 2>/dev/null | awk 'NR>1 && $2=="device"{print $1}' | tr '\n' ' ')
      if [ -n "$devs" ]; then
        ok "adb 设备：$devs"
        # 第 266 轮：私有目录读写依赖提权，preflight 里先探一次，别等 cycle 才红
        local rmode; rmode=$(ADB="$adb" DR_DEV="${devs%% *}" bash -c '. tools/deliver/device-rw.sh; dr_detect' 2>/dev/null | tail -1)
        case "$rmode" in
          DR_MODE=none|"") warn "私有目录不可读写（$rmode）：热更路线 B 会用不了" ;;
          *) ok "私有目录提权：$rmode" ;;
        esac
      else warn "adb 无在线设备（deploy/cycle 需要真机）"; fi
    else warn "adb 不可执行：$adb（用 ADB=... 覆盖；deploy/cycle/apk install 需要）"; fi
    say "DELIVER_PREFLIGHT_DONE fails=$fails warns=$warns"
  fi
  if [ $fails -ne 0 ]; then die "preflight fails=$fails"; fi
  say DELIVER_PREFLIGHT_OK
}

cmd_prepare() {
  say "DELIVER prepare root=$ROOT spec=$PATCH_SPEC"
  python3 tools/build-hotpatch.py \
    --patches "$PATCH_SPEC" \
    --src "$BASE_RES" \
    --out "$HB_BUILD" \
    --emit-constants "$HB_CONST" "$@"
  if [ -s "$HB_CONST" ]; then say "DELIVER constants=$HB_CONST"; else die EMPTY_CONSTANTS; fi
  say DELIVER_PREPARE_OK
}

cmd_client() {
  local miss=0 f
  for f in index.js project.manifest jsb.sqlite device-state.txt; do [ -f "$HB_BACKUP/$f" ] || miss=1; done
  if [ $miss -eq 1 ]; then
    die "缺官方基线备份 $HB_BACKUP/{index.js,project.manifest,jsb.sqlite,device-state.txt}：client 是「平铺 + 派生 M4 verify」，必须先有官方基线备份（docs/delivery.md L0.4）"
  fi
  if [ ! -s "$HB_CONST" ]; then die "缺 $HB_CONST：先跑 deliver.sh prepare"; fi
  say "DELIVER client prepare+derive root=$DEPLOY"
  python3 tools/deploy-m4-prepare.py
  bash tools/deploy-m4.sh --check-only
  say DELIVER_CLIENT_OK
}

cmd_bundle() {
  local src=${RD_BUNDLE_SRC:-$DEPLOY/patch/index.js}
  if [ ! -s "$src" ]; then die "缺补丁产物 $src：先跑 deliver.sh prepare && deliver.sh client"; fi
  say "DELIVER bundle src=$src out=$BUNDLE_OUT"
  mkdir -p "$(dirname "$BUNDLE_OUT")"
  node tools/realdevice/rd-build-bundle.mjs "$src" "$BUNDLE_OUT"
  say DELIVER_BUNDLE_OK
}

cmd_serve() {
  local sub=${1:-start}
  case "$sub" in
    start)
      if port_open "$CDN_PORT"; then
        say "DELIVER serve cdn already listening on $CDN_PORT"
      else
        mkdir -p "$CDN_ROOT"
        CDN_ROOT="$CDN_ROOT" CDN_UPSTREAM="$CDN_UPSTREAM" CDN_PORT="$CDN_PORT" CDN_HOST=0.0.0.0 \
          setsid nohup node tools/deliver/cdn-proxy.mjs >>"$CDN_LOG" 2>&1 < /dev/null &
        echo $! > "$CDN_PID"
        local i=0; while [ $i -lt 40 ]; do port_open "$CDN_PORT" && break; sleep 0.25; i=$((i+1)); done
        if ! port_open "$CDN_PORT"; then die "本地 CDN 未在 10s 内就绪（见 $CDN_LOG）"; fi
        say "DELIVER serve cdn listening $CDN_PORT root=$CDN_ROOT log=$CDN_LOG pid=$(cat "$CDN_PID")"
      fi
      say ""
      say "下一步（在宿主 192.168.1.36 上执行；容器不能替宿主监听 LAN 端口）："
      say "  python3 tools/deliver/tcp-relay.py --listen 9200 --target 172.27.0.2:$CDN_PORT"
      say "  python3 tools/deliver/tcp-relay.py --listen 9100 --target 172.27.0.2:9100"
      say "（容器 IP 用 hostname -i 确认；脚本随仓库提供，不再依赖 /tmp 里的隐式文件）"
      say ""
      say "DELIVER serve start-server"
      RD_BASE=${RD_BASE:-$ROOT/rdserve} PORT=${PORT:-9100} PROTO_DIR=${PROTO_DIR:-hot} \
        bash tools/realdevice/rd-serve.sh start
      ;;
    stop)
      if [ -f "$CDN_PID" ] && kill -0 "$(cat "$CDN_PID")" 2>/dev/null; then
        kill "$(cat "$CDN_PID")" && say "DELIVER serve cdn stopped pid=$(cat "$CDN_PID")"; rm -f "$CDN_PID"
      else say "DELIVER serve cdn not running"; fi
      RD_BASE=${RD_BASE:-$ROOT/rdserve} bash tools/realdevice/rd-serve.sh stop || true
      ;;
    status)
      if port_open "$CDN_PORT"; then say "DELIVER serve cdn up:$CDN_PORT"; else say "DELIVER serve cdn down:$CDN_PORT"; fi
      RD_BASE=${RD_BASE:-$ROOT/rdserve} bash tools/realdevice/rd-serve.sh status || true
      ;;
    *) die "serve 子命令只能是 start|stop|status" ;;
  esac
}

cmd_cycle() {
  local tag=${1:-cycle}
  if [ ! -s "$BUNDLE_OUT" ]; then die "缺 bundle $BUNDLE_OUT：先跑 deliver.sh bundle（或 all）"; fi
  say "DELIVER cycle tag=$tag"
  RD_OUT=${RD_OUT:-$ROOT/rd/out} \
  RD_BUNDLE_SRC=${RD_BUNDLE_SRC:-$DEPLOY/patch/index.js} \
  RD_CDN=${RD_CDN:-$CDN_LOG} \
  RD_WORLD=${RD_WORLD:-$ROOT/rdserve/world.json} \
  RD_TRAFFIC=${RD_TRAFFIC:-$ROOT/rdserve/hot-traffic.jsonl} \
  RD_SERVERLOG=${RD_SERVERLOG:-$ROOT/rdserve/hot.log} \
    bash tools/realdevice/rd-cycle.sh "$tag"
}

cmd_apk() {
  local mode=${1:-}
  if [ ! -f "$APK" ]; then die "缺官方 APK $APK（路线 A 第一步，见 docs/delivery.md A1）"; fi
  say "DELIVER apk mode=${mode:-build} apk=$APK"
  if [ "$mode" = "install" ]; then bash tools/build.sh install; else bash tools/build.sh; fi
  say DELIVER_APK_OK
}

cmd_print_constants() {
  say "DELIVER_CONSTANTS root=$ROOT"
  if [ -s "$HB_CONST" ]; then sed 's/^/  /' "$HB_CONST"; else say "  (无 $HB_CONST：先跑 deliver.sh prepare)"; fi
  if [ -s "$BUNDLE_OUT" ]; then
    say "  RD_BUNDLE_MD5=$(md5of "$BUNDLE_OUT")"
    say "  RD_BUNDLE_SIZE=$(size_of "$BUNDLE_OUT")"
  else say "  (无 $BUNDLE_OUT：先跑 deliver.sh bundle)"; fi
}

cmd_all() {
  cmd_prepare
  cmd_client
  cmd_bundle
  say DELIVER_ALL_OK
  say "下一步：bash tools/deliver.sh serve（起 CDN + 服务端）→ bash tools/deliver.sh cycle c1（真机一轮）"
}

cmd_root_check() {
  local adb=${ADB:-/home/dsh/.dsh/plugins/rea-bundle/vendor/platform-tools/adb}
  [ -x "$adb" ] || die "adb 不可执行：$adb"
  local dev=${DR_DEV:-}
  if [ -z "$dev" ]; then dev=$("$adb" devices 2>/dev/null | awk 'NR>1 && $2=="device"{print $1; exit}'); fi
  [ -n "$dev" ] || die "无在线设备（先 adb connect）"
  say "DELIVER root-check dev=$dev"
  export ADB="$adb" DR_DEV="$dev"
  . tools/deliver/device-rw.sh
  if ! dr_detect >/dev/null; then say "ROOT_CHECK_FAIL 提权不可用（adbd root / su / run-as 全失败）"; exit 3; fi
  say "  mode=$DR_MODE uid=$(dr_shell id 2>/dev/null | head -1 | cut -d' ' -f1)"
  local dir=/data/data/$DR_PKG/files/update_res
  local probe=/workspace/.tmp/root-check-probe.txt back=/workspace/.tmp/root-check-back.txt
  printf 'probe\n' > "$probe"
  dr_push "$probe" "$dir/.root-check" || { say "ROOT_CHECK_FAIL 写入 $dir 失败"; exit 4; }
  dr_pull "$dir/.root-check" "$back" >/dev/null 2>&1 || { say "ROOT_CHECK_FAIL 读回失败"; exit 5; }
  grep -q probe "$back" 2>/dev/null || { say "ROOT_CHECK_FAIL 读回内容不一致"; exit 6; }
  dr_shell rm -f "$dir/.root-check" >/dev/null 2>&1 || true
  say "  update_res $(dr_shell ls -ld $dir 2>/dev/null | awk '{print $1, $3":"$4}')"
  say "  gamecaches $(dr_shell ls /data/data/$DR_PKG/files/gamecaches 2>/dev/null | wc -l) files"
  say "ROOT_CHECK_OK mode=$DR_MODE dev=$dev"
}

# 第 269 轮：真机试玩监控（仓库正式版 rd-watch.mjs，替代 ad-hoc 的 /workspace/.tmp/play/monitor.mjs）
cmd_watch() {
  local adb=${ADB:-/home/dsh/.dsh/plugins/rea-bundle/vendor/platform-tools/adb}
  local dev=${DR_DEV:-}
  if [ -z "$dev" ] && [ -x "$adb" ]; then dev=$("$adb" devices 2>/dev/null | awk 'NR>1 && $2=="device"{print $1; exit}'); fi
  say "DELIVER watch dev=${dev:-none} log=${RD_LOG:-/workspace/.tmp/rdserve/hot.log} out=${RD_OUT:-/workspace/.tmp/play}"
  RD_ADB="$adb" RD_DEV="$dev" exec node tools/realdevice/rd-watch.mjs
}

case ${1:-help} in
  preflight) shift; cmd_preflight "$@" ;;
  prepare)   shift; cmd_prepare "$@" ;;
  client)    shift; cmd_client "$@" ;;
  bundle)    shift; cmd_bundle "$@" ;;
  serve)     shift; cmd_serve "$@" ;;
  cycle)     shift; cmd_cycle "$@" ;;
  root-check) cmd_root_check ;;
  watch)     shift; cmd_watch ;;
  apk)       shift; cmd_apk "$@" ;;
  all)       shift; cmd_all ;;
  print-constants) cmd_print_constants ;;
  help|-h|--help) sed -n '2,40p' "$0" | sed 's/^#//; s/^ //' ;;
  *) die "未知子命令 $1（用 help 看用法）" ;;
esac
