#!/usr/bin/env bash
# 离线 dry-run：用 mock adb 跑 tools/hotpatch-verify.sh 的 STEP0-5 状态机。
# 不接触真机、不写设备私有目录、不冷启动 app；只验证三种判定分支与回滚是否正确。
# 每次运行用独立 mktemp 根，避免并发串扰。
# 用法: bash tools/hotpatch-verify-dryrun.sh
set -Eeuo pipefail
HOTPATCH_ROOT=${HOTPATCH_ROOT:-/workspace/.tmp/hotpatch-20261114}
TOOLS=${TOOLS:-$(cd "$(dirname "$0")" && pwd)}
DRYBASE=/workspace/.tmp/hotpatch-dryrun
mkdir -p "$DRYBASE"
T=$(mktemp -d "$DRYBASE/run-XXXXXXXX")
trap 'rm -rf "$T"' EXIT
DEV=$T/device
CASES=$T/cases
mkdir -p "$DEV/assets/script" "$CASES"

cat > "$T/mock-adb" <<'MOCK'
#!/usr/bin/env bash
set -u
MOCKROOT=${MOCKROOT:?}
DEV_PREFIX=/data/data/com.yxmxt.hardtime.tt/files/update_res
map_path(){
  case "$1" in
    "$DEV_PREFIX"*) echo "$MOCKROOT/${1#$DEV_PREFIX/}" ;;
    *) echo "$MOCKROOT/__unmapped__" ;;
  esac
}
case "${1:-}" in
  connect) exit 0 ;;
  push)
    src=${2:-}; dst=${3:-}; m=$(map_path "$dst")
    mkdir -p "$(dirname "$m")"; cp "$src" "$m"
    : > "$MOCKROOT/.push_done"
    exit 0 ;;
  logcat)
    if [ "${2:-}" = "-c" ]; then
      : > "$MOCKROOT/.logcat"; : > "$MOCKROOT/.armed"
      if [ "${MOCK_CDN_OVERWRITE:-0}" = "1" ]; then
        cp "$MOCKROOT/backup-index.js" "$(map_path "$DEV_PREFIX/assets/script/index.js")"
      fi
      exit 0
    fi
    if [ "${2:-}" = "-d" ]; then
      : > "$MOCKROOT/.in_step3"
      if [ "${MOCK_HANG:-0}" = "1" ]; then sleep 1; fi
      if [ -f "$MOCKROOT/.armed" ] && [ "${MOCK_MARK_MISS:-0}" != "1" ]; then
        printf '11-15 00:00:00.000 I/HOTPATCH-20261114: patched index.js loaded OK\n'
      fi
      cat "$MOCKROOT/.logcat" 2>/dev/null
      exit 0
    fi
    exit 0 ;;
  shell)
    cmd=${2:-}
    case "$cmd" in
      "md5sum "*)
        p=${cmd#md5sum }; m=$(map_path "$p")
        if [ -f "$MOCKROOT/.push_done" ] && [ "${MOCK_PUSH_MD5_BAD:-0}" = "1" ] && [ ! -f "$MOCKROOT/.fake_used" ] && [ "$p" = "$DEV_PREFIX/assets/script/index.js" ]; then
          : > "$MOCKROOT/.fake_used"; echo "deadbeefdeadbeefdeadbeefdeadbeef  $p"
        elif [ -f "$m" ]; then md5sum "$m" | awk -v o="$p" '{print $1"  "o}'; else echo "00000000000000000000000000000000  $p"; fi ;;
      "id"*) echo 'uid=0(root) gid=0(root) groups=0(root) context=u:r:su:s0' ;;
      "ps -A"*) echo '' ;;
      *) : ;;
    esac
    exit 0 ;;
  *) exit 0 ;;
esac
MOCK
chmod +x "$T/mock-adb"

export MOCKROOT=$DEV
BASE_JS=6c83ee6121b435d7813dea5e5e08ed44
BASE_MAN=ff230bc4ad3c53614ebe6cf2a5f8eef0
DEV_PREFIX=/data/data/com.yxmxt.hardtime.tt/files/update_res

for c in pass ambiguous fail abort_after_push sigterm_mid_poll keep_normal; do
  mkdir -p "$CASES/$c"
  ln -sfn "$HOTPATCH_ROOT/patch"  "$CASES/$c/patch"
  ln -sfn "$HOTPATCH_ROOT/backup" "$CASES/$c/backup"
done

sed -e "s|^ADB=.*|ADB=$T/mock-adb|" \
    -e "s|^ROOT=.*|ROOT=$CASES/__CASE__|" \
    -e 's|^[[:space:]]*sleep 2$|sleep 0|' \
    "$TOOLS/hotpatch-verify.sh" > "$T/verify.tpl"
grep -q '__CASE__' "$T/verify.tpl" || { echo 'FATAL: ROOT 占位符未注入'; exit 2; }

reset_device(){
  cp "$HOTPATCH_ROOT/backup/index.js"         "$DEV/assets/script/index.js"
  cp "$HOTPATCH_ROOT/backup/project.manifest" "$DEV/project.manifest"
  cp "$HOTPATCH_ROOT/backup/index.js"         "$DEV/backup-index.js"
  : > "$DEV/.logcat"; rm -f "$DEV/.armed" "$DEV/.push_done" "$DEV/.fake_used" "$DEV/.in_step3"
}

FAILED=0
run_case(){
  name=$1; miss=$2; cdn=$3; want=$4
  reset_device
  sed "s|__CASE__|$name|g" "$T/verify.tpl" > "$CASES/$name/verify.sh"
  chmod +x "$CASES/$name/verify.sh"
  MOCK_MARK_MISS=$miss MOCK_CDN_OVERWRITE=$cdn \
    bash "$CASES/$name/verify.sh" > "$CASES/$name/stdout.txt" 2>&1
  rc=$?
  RESULT=$(grep -F 'RESULT marker=' "$CASES/$name/stdout.txt" | tail -1 || true)
  RESTORE=$(grep -F 'RESTORE done:' "$CASES/$name/stdout.txt" | tail -1 || true)
  FJS=$(md5sum "$DEV/assets/script/index.js" | awk '{print $1}')
  FMAN=$(md5sum "$DEV/project.manifest" | awk '{print $1}')
  v=$(echo "$RESULT" | sed -n 's/.*verdict=\([A-Z]*\).*/\1/p')
  echo "CASE $name (miss=$miss cdn=$cdn rc=$rc): $RESULT"
  echo "        $RESTORE"
  echo "        final_device js=$FJS man=$FMAN"
  if [ "$rc" != 0 ] || [ "$v" != "$want" ] || [ "$FJS" != "$BASE_JS" ] || [ "$FMAN" != "$BASE_MAN" ] || [ -z "$RESTORE" ]; then
    echo "        MISMATCH (want verdict=$want rc=0 restored=YES)"; FAILED=1
  else
    echo "        OK (verdict=$v, restored-to-baseline=YES)"
  fi
}
# 4. push 后断言失败（显式 exit 2）：ERR trap 不覆盖，必须靠 EXIT trap 兜底回滚
run_abort_case(){
  name=abort_after_push
  reset_device
  sed "s|__CASE__|$name|g" "$T/verify.tpl" > "$CASES/$name/verify.sh"
  chmod +x "$CASES/$name/verify.sh"
  set +e
  MOCK_PUSH_MD5_BAD=1 bash "$CASES/$name/verify.sh" > "$CASES/$name/stdout.txt" 2>&1
  rc=$?
  set -e
  ABN=$(grep -F 'ABNORMAL EXIT' "$CASES/$name/stdout.txt" | tail -1 || true)
  REST=$(grep -F 'RESTORE done:' "$CASES/$name/stdout.txt" | tail -1 || true)
  FJS=$(md5sum "$DEV/assets/script/index.js" | awk '{print $1}')
  FMAN=$(md5sum "$DEV/project.manifest" | awk '{print $1}')
  echo "CASE $name (rc=$rc): explicit exit 2 after push"
  echo "        $ABN"
  echo "        $REST"
  echo "        final_device js=$FJS man=$FMAN"
  if [ "$rc" != 2 ] || [ -z "$ABN" ] || [ -z "$REST" ] || [ "$FJS" != "$BASE_JS" ] || [ "$FMAN" != "$BASE_MAN" ]; then
    echo '        MISMATCH (want rc=2 + ABNORMAL EXIT + RESTORE + baseline)'; FAILED=1
  else
    echo '        OK (exit 2 中断仍回滚到基线)'
  fi
}

# 5. STEP3 轮询期间收到 SIGTERM：信号中断也必须兜底回滚
run_signal_case(){
  name=sigterm_mid_poll
  reset_device
  sed "s|__CASE__|$name|g" "$T/verify.tpl" > "$CASES/$name/verify.sh"
  chmod +x "$CASES/$name/verify.sh"
  MOCK_HANG=1 MOCK_MARK_MISS=1 bash "$CASES/$name/verify.sh" > "$CASES/$name/stdout.txt" 2>&1 &
  VPID=$!
  for i in $(seq 1 100); do [ -f "$DEV/.in_step3" ] && break; sleep 0.05; done
  kill -TERM "$VPID" 2>/dev/null || true
  set +e
  wait "$VPID"
  rc=$?
  set -e
  ABN=$(grep -F 'ABNORMAL EXIT' "$CASES/$name/stdout.txt" | tail -1 || true)
  REST=$(grep -F 'RESTORE done:' "$CASES/$name/stdout.txt" | tail -1 || true)
  FJS=$(md5sum "$DEV/assets/script/index.js" | awk '{print $1}')
  FMAN=$(md5sum "$DEV/project.manifest" | awk '{print $1}')
  echo "CASE $name (rc=$rc): SIGTERM during STEP3"
  echo "        $ABN"
  echo "        $REST"
  echo "        final_device js=$FJS man=$FMAN"
  if [ "$rc" != 143 ] || [ -z "$ABN" ] || [ -z "$REST" ] || [ "$FJS" != "$BASE_JS" ] || [ "$FMAN" != "$BASE_MAN" ]; then
    echo '        MISMATCH (want rc=143 + ABNORMAL EXIT + RESTORE + baseline)'; FAILED=1
  else
    echo '        OK (SIGTERM 中断仍回滚到基线)'
  fi
}

# 6. --keep 正常完成：EXIT trap 的 KEEP 正常分支应保留补丁、绝不回滚
run_keep_case(){
  name=keep_normal
  reset_device
  sed "s|__CASE__|$name|g" "$T/verify.tpl" > "$CASES/$name/verify.sh"
  chmod +x "$CASES/$name/verify.sh"
  PJS=$(md5sum "$HOTPATCH_ROOT/patch/index.js" | awk '{print $1}')
  PMAN=$(md5sum "$HOTPATCH_ROOT/patch/project.manifest" | awk '{print $1}')
  set +e
  bash "$CASES/$name/verify.sh" --keep > "$CASES/$name/stdout.txt" 2>&1
  rc=$?
  set -e
  RESULT=$(grep -F 'RESULT marker=' "$CASES/$name/stdout.txt" | tail -1 || true)
  REST=$(grep -cF 'RESTORE done:' "$CASES/$name/stdout.txt" || true)
  ABN=$(grep -cF 'ABNORMAL EXIT' "$CASES/$name/stdout.txt" || true)
  FJS=$(md5sum "$DEV/assets/script/index.js" | awk '{print $1}')
  FMAN=$(md5sum "$DEV/project.manifest" | awk '{print $1}')
  echo "CASE $name (rc=$rc): --keep normal completion"
  echo "        $RESULT"
  echo "        RESTORE_count=$REST ABNORMAL_count=$ABN final_device js=$FJS man=$FMAN"
  if [ "$rc" != 0 ] || [ "$REST" != 0 ] || [ "$ABN" != 0 ] || [ "$FJS" != "$PJS" ] || [ "$FMAN" != "$PMAN" ]; then
    echo '        MISMATCH (want rc=0 + 无回滚 + 设备保留补丁态)'; FAILED=1
  else
    echo '        OK (--keep 正常完成保留补丁，未误回滚)'
  fi
  reset_device   # 复位，避免影响终局设备状态读取
}

run_case pass      0 0 PASS
run_case ambiguous 1 0 AMBIGUOUS
run_case fail      0 1 FAIL
run_abort_case
run_signal_case
run_keep_case

if [ "$FAILED" = 0 ]; then echo 'DRYRUN_SELFTEST_OK (6/6 branches + rollback)'; else echo 'DRYRUN_SELFTEST_FAILED'; exit 1; fi
