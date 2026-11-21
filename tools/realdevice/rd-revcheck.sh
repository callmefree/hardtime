#!/usr/bin/env bash
# rd-revcheck.sh — rd-check.mjs 判据反例夹具集（可反复运行，第 234 轮入库）
# 造 23 组合成证据（traffic/hot.log/logcat/cdn），逐组断言 rd-check 必须转红或保持绿：
# 只绿不红的判据等于没判据；本套件全绿才说明每条硬判据都能被反例证伪。
# 约束：只读 /workspace/hardtime/**（不写、不改、不启停服务、不用 adb）；只写 ${REV_ROOT:-/workspace/.tmp/rd-revcheck}/**
#
# 每个 case 在 rev/<case>/ 下生成四份合成证据：traffic.jsonl / hot.log / logcat.txt / cdn-proxy.log
# 再运行 node /workspace/hardtime/tools/realdevice/rd-check.mjs ... --json out/<case>.json，
# 断言 RD_SUMMARY 的 pass/fail/skip、指定项的 PASS|FAIL|SKIP、以及退出码（有 FAIL 必须 exit 1）。
#
# NEEDS_FLAG 机制：某 case 需要当前脚本尚未支持的开关时写 NEEDS_FLAG=--traffic-since；
# 运行期用 grep 探测 rd-check.mjs 是否已实现，未实现则打印 REV_SKIP 并继续（不计红）。
#
# 用法：bash tools/realdevice/rd-revcheck.sh [--case NAME]
#   REV_ROOT=/workspace/.tmp/xxx 可换输出目录（默认 /workspace/.tmp/rd-revcheck）
set -uo pipefail

ROOT="${REV_ROOT:-/workspace/.tmp/rd-revcheck}"
RDCHECK=/workspace/hardtime/tools/realdevice/rd-check.mjs
REV=$ROOT/rev
OUT=$ROOT/out
ONLY_CASE=""
if [ "${1:-}" = "--case" ]; then ONLY_CASE="${2:-}"; fi

if [ ! -f "$RDCHECK" ]; then echo "REV_ABORT 找不到被测脚本: $RDCHECK"; exit 2; fi
case "$ROOT" in /workspace/.tmp/*) ;; *) echo "REV_ABORT 拒绝清理非预期目录: $ROOT"; exit 2 ;; esac
rm -rf "$REV" "$OUT"; mkdir -p "$REV" "$OUT"
printf 'case\tresult\tpass\tfail\tskip\titems\n' > "$OUT/cases.tsv"

PASSN=0; FAILN=0; SKIPN=0; REDS=""
EXTRA_ARGS=""; NEEDS_FLAG=""; TRAFFIC_SINCE=0

# ---------- 毫秒 epoch -> ISO8601（.sssZ） ----------
iso_ms() {
  local s=$(( $1 / 1000 )) m=$(( $1 % 1000 ))
  printf '%s.%03dZ' "$(date -u -d "@$s" +%Y-%m-%dT%H:%M:%S)" "$m"
}
NOW_MS=$(date +%s%3N)
FRESH0=$(( NOW_MS - 60000 ))     # 正例心跳：脚本运行前 60 秒
STALE0=$(( NOW_MS - 3600000 ))   # 过期样本：1 小时前
# 世界层判据的五个夹具（第236轮）：缺任何一个都说明「正/负样本已被删」，自检会静默降级成假绿。
FIXTURE_DIR=/workspace/hardtime/tools/realdevice/fixtures
FIXTURE_REF=$FIXTURE_DIR/world-ref-900x1600.png
FIXTURE_REF2=$FIXTURE_DIR/world-ref2-900x1600.png
FIXTURE_EMPTY=$FIXTURE_DIR/world-empty-900x1600.png
FIXTURE_HUD=$FIXTURE_DIR/world-hudcity-900x1600.png
# audit-b：真实主城最低相关样本，守 TPL_THRESHOLD 上界（调回 0.9 会让 selftest 变红）
FIXTURE_EDGE=$FIXTURE_DIR/world-edge-900x1600.png

# ---------- traffic 生成器 ----------
# tj <path> <t_iso> <kind> <msgId> <code|null> <hex> [data-json]
tj() {
  local p=$1 t=$2 k=$3 id=$4 code=$5 hex=$6 data="${7:-}"
  local name
  name=$(printf '%s' "$k" | tr '[:lower:]' '[:upper:]')_$id
  if [ -n "$data" ]; then
    printf '{"t":"%s","kind":"%s","msgId":%s,"uuid":0,"code":%s,"name":"%s","hex":"%s","data":%s}\n' \
      "$t" "$k" "$id" "$code" "$name" "$hex" "$data" >> "$p"
  else
    printf '{"t":"%s","kind":"%s","msgId":%s,"uuid":0,"code":%s,"name":"%s","hex":"%s"}\n' \
      "$t" "$k" "$id" "$code" "$name" "$hex" >> "$p"
  fi
}
# traffic_login <path> <base_ms>：1/3 两段登录 + s2c4
traffic_login() {
  local p=$1 b=$2
  tj "$p" "$(iso_ms $((b + 0)))"   c2s 1 null 0a03313237
  tj "$p" "$(iso_ms $((b + 40)))"  s2c 1 0    08011001
  tj "$p" "$(iso_ms $((b + 120)))" c2s 3 null 0a0131
  tj "$p" "$(iso_ms $((b + 200)))" s2c 4 0    0801120131
}
# traffic_chat <path> <base_ms> <neg|real|fake|empty>
traffic_chat() {
  local p=$1 b=$2 mode=$3
  local real='{"type":1,"time":1795206100,"msg":"大家好","senderId":1001}'
  case "$mode" in
    neg)
      tj "$p" "$(iso_ms $((b + 300)))" c2s 356 null 0801
      tj "$p" "$(iso_ms $((b + 340)))" s2c 356 -1  0801 '{}'
      ;;
    real|fake|empty)
      tj "$p" "$(iso_ms $((b + 290)))" s2c 352 0 0a0f "$real"
      tj "$p" "$(iso_ms $((b + 340)))" c2s 356 null 0801
      local hist hex
      case "$mode" in
        real)  hist='[{"time":1795206100,"msg":"大家好","senderId":1001}]' ;;
        empty) hist='[{"time":1795206100,"msg":"大家好","senderId":1001}]' ;;
        fake)  hist='[{"time":1795206100,"msg":"大家好","senderId":1001},{"time":1795206101,"msg":"欢迎回来，世界频道已开启","senderId":"sys"}]' ;;
      esac
      hex='0a1f0a0d0a0b'; [ "$mode" = empty ] && hex=''
      tj "$p" "$(iso_ms $((b + 380)))" s2c 356 0 "$hex" '{"pushMessage":'"$hist"'}'
      ;;
  esac
}
# traffic_beats <path> <base_ms> <n> <resp 0|1>
traffic_beats() {
  local p=$1 b=$2 n=$3 resp=$4 i=0
  while [ "$i" -lt "$n" ]; do
    tj "$p" "$(iso_ms $((b + i * 100)))" c2s 5 null ''
    if [ "$resp" = 1 ]; then tj "$p" "$(iso_ms $((b + i * 100 + 30)))" s2c 5 0 0805; fi
    i=$((i + 1))
  done
}

# ---------- serverlog 生成器 ----------
# serverlog_write <path> <tag> <copy 0|1> <close 0|1> <hb 0|1>
serverlog_write() {
  local p=$1 tag=$2 copy=$3 close=$4 hb=$5
  {
    echo "20:44:20.100 [$tag] <- C2S_1 uid=0"
    echo "20:44:21.200 [$tag] <- C2S_3 str=1"
    echo "20:44:21.268 [$tag] S2C_4 ok role=咖啡一世"
    echo "20:44:22.762 [$tag] <- C2S_321 id=1001"
    if [ "$copy" = 1 ]; then echo "20:44:28.661 [$tag] COPY MAP MONSTER f1001 n=3"; fi
    if [ "$hb" = 1 ]; then
      echo "20:44:29.100 [$tag] <- C2S_5"
      echo "20:47:20.100 [$tag] <- C2S_5"
    fi
    if [ "$close" = 1 ]; then echo "20:47:40.937 [$tag] CLOSE"; fi
  } > "$p"
}

logcat_base() {
  cat <<'EOLC'
11-21 04:44:20.100 I/Cocos   (38187): enter game call back, load main ui
11-21 04:44:20.320 I/Cocos   (38187): [HexGameManager] : 地图加载实例完成!
11-21 04:44:21.000 I/ActivityManager(  900): Displayed com.yxmxt.hardtime.tt/.MainActivity: +1s200ms
11-21 04:44:25.500 I/Cocos   (38187): 04:44:25 [INFO]: JS: world channel history ok
EOLC
}

cdn_ok() {
  cat > "$1" <<'EOLC'
2026-11-20T16:20:59.534Z LOCAL GET /remote_res/images/maps/1001.jpg 102926
2026-11-20T16:20:59.612Z LOCAL GET /remote_res/images/ui/logo.png 4821
2026-11-20T16:21:02.310Z LOCAL GET /remote_res/images/ui/btn_ok.png 1877
EOLC
}

# ---------- 断言执行器 ----------
# assert_case <case-id> <expect-items> <expect-summary>
#   expect-items: "RD-0.1=FAIL RD-5.2=FAIL|SKIP"（| 表备选状态）
#   expect-summary: "pass=6 fail=1 skip=1"（值 * 表不校验）
assert_case() {
  local cid=$1 expitems=$2 expsum=$3
  if [ -n "$ONLY_CASE" ] && [ "$ONLY_CASE" != "$cid" ]; then return 0; fi
  local d=$REV/$cid outj=$OUT/$cid.json outt=$OUT/$cid.txt
  if [ -n "$NEEDS_FLAG" ] && ! grep -q -F -- "$NEEDS_FLAG" "$RDCHECK" 2>/dev/null; then
    echo "REV_SKIP $cid NEEDS_FLAG=$NEEDS_FLAG 当前 rd-check.mjs 未实现该开关（夹具已生成，实现后自动启用）"
    SKIPN=$((SKIPN + 1))
    printf '%s\tSKIP\t-\t-\t-\t%s\n' "$cid" "NEEDS_FLAG=$NEEDS_FLAG" >> "$OUT/cases.tsv"
    return 0
  fi
  local -a cmd=(node "$RDCHECK" --traffic "$d/traffic.jsonl" --serverlog "$d/hot.log" --logcat "$d/logcat.txt" --cdn "$d/cdn-proxy.log" --cdn-since 0 --json "$outj")
  cmd+=(--traffic-since "$TRAFFIC_SINCE")
  local x; for x in $EXTRA_ARGS; do cmd+=("$x"); done
  "${cmd[@]}" > "$outt" 2>&1
  local rc=$?

  local A_PASS=- A_FAIL=- A_SKIP=- parse=ok actline=""
  declare -gA ACT=()
  while IFS=$'\t' read -r k a b c; do
    case "$k" in
      ITEM) ACT[$a]=$b; actline="$actline $a=$b" ;;
      SUM)  A_PASS=$a; A_FAIL=$b; A_SKIP=$c ;;
      PARSE_FAIL) parse=fail ;;
    esac
  done < <(node -e '
const fs = require("fs");
let j = null;
try { j = JSON.parse(fs.readFileSync(process.argv[1], "utf8")); } catch (e) { j = null; }
if (!j || !Array.isArray(j.items)) { console.log("PARSE_FAIL\t-\t-\t-"); process.exit(0); }
for (const it of j.items) console.log("ITEM\t" + it.id + "\t" + it.status + "\t-");
console.log("SUM\t" + j.pass + "\t" + j.fail + "\t" + j.skip);
' "$outj")

  local ok=1 why="" kv id want got
  if [ "$parse" != ok ]; then ok=0; why="$why no-json;"; fi
  for kv in $expitems; do
    id=${kv%%=*}; want=${kv#*=}; got=${ACT[$id]-MISSING}
    case "|$want|" in *"|$got|"*) ;; *) ok=0; why="$why $id want=$want got=$got;" ;; esac
  done
  for kv in $expsum; do
    id=${kv%%=*}; want=${kv#*=}
    case "$id" in pass) got=$A_PASS;; fail) got=$A_FAIL;; skip) got=$A_SKIP;; *) got=none;; esac
    if [ "$want" != "*" ] && [ "$want" != "$got" ]; then ok=0; why="$why summary.$id want=$want got=$got;"; fi
  done
  if [ "$A_FAIL" != "-" ]; then
    local wantrc=0; if [ "$A_FAIL" -gt 0 ]; then wantrc=1; fi
    if [ "$rc" != "$wantrc" ]; then ok=0; why="$why exitcode got=$rc want=$wantrc;"; fi
  fi

  if [ "$ok" = 1 ]; then
    PASSN=$((PASSN + 1))
    echo "REV_CASE $cid PASS  summary pass=$A_PASS fail=$A_FAIL skip=$A_SKIP exit=$rc"
    printf '%s\tPASS\t%s\t%s\t%s\t%s\n' "$cid" "$A_PASS" "$A_FAIL" "$A_SKIP" "$actline" >> "$OUT/cases.tsv"
  else
    FAILN=$((FAILN + 1)); REDS="$REDS $cid"
    echo "REV_FAIL $cid expect=[$expitems] [$expsum] got=pass=$A_PASS fail=$A_FAIL skip=$A_SKIP exit=$rc"
    echo "         actual:$actline"
    echo "         why:$why"
    printf '%s\tFAIL\t%s\t%s\t%s\t%s\n' "$cid" "$A_PASS" "$A_FAIL" "$A_SKIP" "$actline" >> "$OUT/cases.tsv"
  fi
}

# ============ case1 正例基线：四证齐全·全部健康 -> 全绿 ============
echo "# case1 四证齐全·健康基线（期望 7 PASS / 0 FAIL / 1 SKIP）"
C=case1; D=$REV/$C; mkdir -p "$D"; : > "$D/traffic.jsonl"
traffic_login "$D/traffic.jsonl" $((FRESH0 - 30000))
traffic_chat  "$D/traffic.jsonl" $((FRESH0 - 29000)) neg
traffic_beats "$D/traffic.jsonl" "$FRESH0" 12 1
serverlog_write "$D/hot.log" "#117" 1 0 1
logcat_base > "$D/logcat.txt"; cdn_ok "$D/cdn-proxy.log"
EXTRA_ARGS=""; NEEDS_FLAG=""; TRAFFIC_SINCE=0
assert_case "$C" "RD-0.0a=PASS RD-0.0b=PASS RD-0.1=PASS RD-0.2=PASS RD-0.3=PASS RD-3A.1=PASS RD-5.2=PASS RD-3A.10=SKIP" "pass=7 fail=0 skip=1"

# ============ case2 证据文件不存在：对应项必须 FAIL ============
echo "# case2 traffic.jsonl / cdn-proxy.log 缺失（路径照传）"
C=case2; D=$REV/$C; mkdir -p "$D"
serverlog_write "$D/hot.log" "#117" 1 0 1
logcat_base > "$D/logcat.txt"
EXTRA_ARGS=""; NEEDS_FLAG=""; TRAFFIC_SINCE=0
assert_case "$C" "RD-0.1=FAIL RD-0.3=FAIL RD-3A.1=FAIL RD-5.2=FAIL RD-0.0a=PASS RD-0.2=PASS" "pass=3 fail=4 skip=1"

# ============ case3 裸 [ERROR] JS TypeError（无 Uncaught 字样） ============
echo "# case3 logcat 裸 [ERROR]: JS: TypeError reading 'buffData' + 栈帧"
C=case3; D=$REV/$C; mkdir -p "$D"; : > "$D/traffic.jsonl"
traffic_login "$D/traffic.jsonl" $((FRESH0 - 30000))
traffic_chat  "$D/traffic.jsonl" $((FRESH0 - 29000)) neg
traffic_beats "$D/traffic.jsonl" "$FRESH0" 12 1
serverlog_write "$D/hot.log" "#117" 1 0 1
logcat_base > "$D/logcat.txt"
cat >> "$D/logcat.txt" <<'EOLC'
11-21 04:45:10.500 E/Cocos   (38187): 04:45:10 [ERROR]: JS: TypeError: Cannot read properties of undefined (reading 'buffData')
11-21 04:45:10.501 E/Cocos   (38187):     at m.updateBuff (assets/script/index.js:1505:1058)
11-21 04:45:10.502 E/Cocos   (38187):     at m.onBuffChange (assets/script/index.js:2891:412)
11-21 04:45:10.503 E/Cocos   (38187):     at o.emit (assets/script/index.js:112:230)
EOLC
cdn_ok "$D/cdn-proxy.log"
EXTRA_ARGS=""; NEEDS_FLAG=""; TRAFFIC_SINCE=0
assert_case "$C" "RD-0.2=FAIL" "pass=6 fail=1 skip=1"

# ============ case4 LimitTimeGiftManager 异常不再豁免 -> 应 FAIL ============
# 第 234 轮：该异常就是世界层空白根因，白名单会让本修复永久失明，故已从 rd-check.mjs 删除。
echo "# case4 仅 LimitTimeGiftManager 异常（曾白名单）现在必须判红"
C=case4; D=$REV/$C; mkdir -p "$D"; : > "$D/traffic.jsonl"
traffic_login "$D/traffic.jsonl" $((FRESH0 - 30000))
traffic_chat  "$D/traffic.jsonl" $((FRESH0 - 29000)) neg
traffic_beats "$D/traffic.jsonl" "$FRESH0" 12 1
serverlog_write "$D/hot.log" "#117" 1 0 1
logcat_base > "$D/logcat.txt"
cat >> "$D/logcat.txt" <<'EOLC'
11-21 04:45:30.100 E/Cocos   (38187): 04:45:30 [ERROR]: JS: Uncaught Exception: TypeError: Cannot read properties of null (reading 'leftTime')
11-21 04:45:30.101 E/Cocos   (38187):     at LimitTimeGiftManager.checkState (assets/script/_virtual/LimitTimeGiftManager.ts:88:12)
11-21 04:45:30.102 E/Cocos   (38187):     at n.update (assets/script/index.js:4402:118)
EOLC
cdn_ok "$D/cdn-proxy.log"
EXTRA_ARGS=""; NEEDS_FLAG=""; TRAFFIC_SINCE=0
assert_case "$C" "RD-0.2=FAIL" "pass=6 fail=1 skip=1"

# ============ case5 FATAL EXCEPTION ============
echo "# case5 logcat 含 FATAL EXCEPTION"
C=case5; D=$REV/$C; mkdir -p "$D"; : > "$D/traffic.jsonl"
traffic_login "$D/traffic.jsonl" $((FRESH0 - 30000))
traffic_chat  "$D/traffic.jsonl" $((FRESH0 - 29000)) neg
traffic_beats "$D/traffic.jsonl" "$FRESH0" 12 1
serverlog_write "$D/hot.log" "#117" 1 0 1
logcat_base > "$D/logcat.txt"
cat >> "$D/logcat.txt" <<'EOLC'
11-21 04:45:50.100 E/AndroidRuntime(38187): FATAL EXCEPTION: main
11-21 04:45:50.101 E/AndroidRuntime(38187): Process: com.yxmxt.hardtime.tt, PID: 38187
11-21 04:45:50.102 E/AndroidRuntime(38187): java.lang.NullPointerException: Attempt to invoke virtual method 'int java.lang.String.length()' on a null object reference
11-21 04:45:50.103 E/AndroidRuntime(38187): 	at com.yxmxt.hardtime.tt.AppActivity.onResume(AppActivity.java:88)
EOLC
cdn_ok "$D/cdn-proxy.log"
EXTRA_ARGS=""; NEEDS_FLAG=""; TRAFFIC_SINCE=0
assert_case "$C" "RD-0.2=FAIL" "pass=6 fail=1 skip=1"

# ============ case6 cdn 有 PROXY 404 -> FAIL ============
echo "# case6 cdn-proxy 一条 PROXY GET /x.png 404"
C=case6; D=$REV/$C; mkdir -p "$D"; : > "$D/traffic.jsonl"
traffic_login "$D/traffic.jsonl" $((FRESH0 - 30000))
traffic_chat  "$D/traffic.jsonl" $((FRESH0 - 29000)) neg
traffic_beats "$D/traffic.jsonl" "$FRESH0" 12 1
serverlog_write "$D/hot.log" "#117" 1 0 1
logcat_base > "$D/logcat.txt"
{
  echo "2026-11-20T16:20:59.534Z LOCAL GET /remote_res/images/maps/1001.jpg 102926"
  echo "2026-11-20T16:21:10.000Z PROXY GET /remote_res/images/maps/x.png 404"
  echo "2026-11-20T16:21:11.500Z LOCAL GET /remote_res/images/ui/logo.png 4821"
} > "$D/cdn-proxy.log"
EXTRA_ARGS=""; NEEDS_FLAG=""; TRAFFIC_SINCE=0
assert_case "$C" "RD-0.3=FAIL" "pass=6 fail=1 skip=1"

# ============ case7 cdn 全 LOCAL 且带尺寸 -> PASS ============
echo "# case7 cdn-proxy 全 LOCAL + 数字尺寸"
C=case7; D=$REV/$C; mkdir -p "$D"; : > "$D/traffic.jsonl"
traffic_login "$D/traffic.jsonl" $((FRESH0 - 30000))
traffic_chat  "$D/traffic.jsonl" $((FRESH0 - 29000)) neg
traffic_beats "$D/traffic.jsonl" "$FRESH0" 12 1
serverlog_write "$D/hot.log" "#117" 1 0 1
logcat_base > "$D/logcat.txt"
{
  echo "2026-11-20T16:20:59.534Z LOCAL GET /remote_res/images/maps/1001.jpg 102926"
  echo "2026-11-20T16:21:02.310Z LOCAL GET /remote_res/images/ui/btn_ok.png 1877"
  echo "2026-11-20T16:21:05.010Z LOCAL GET /remote_res/images/ui/x.png 2048"
} > "$D/cdn-proxy.log"
EXTRA_ARGS=""; NEEDS_FLAG=""; TRAFFIC_SINCE=0
assert_case "$C" "RD-0.3=PASS" "pass=7 fail=0 skip=1"

# ============ case8 旧帧全在基线之前 -> RD-0.1 必须 FAIL ============
echo "# case8 登录四帧全在 --traffic-since 基线之前（NEEDS_FLAG=--traffic-since）"
C=case8; D=$REV/$C; mkdir -p "$D"; : > "$D/traffic.jsonl"
traffic_login "$D/traffic.jsonl" $((FRESH0 - 600000))
traffic_beats "$D/traffic.jsonl" $((FRESH0 - 599000)) 2 1
traffic_beats "$D/traffic.jsonl" "$FRESH0" 12 1
serverlog_write "$D/hot.log" "#117" 1 0 1
logcat_base > "$D/logcat.txt"; cdn_ok "$D/cdn-proxy.log"
EXTRA_ARGS=""; NEEDS_FLAG="--traffic-since"; TRAFFIC_SINCE=4
assert_case "$C" "RD-0.1=FAIL" "fail=1"

# ============ case9 两轮拼接：第二轮无 s2c356 -> SKIP ============
echo "# case9 两轮拼接：第一轮有合法 356，第二轮没有"
C=case9; D=$REV/$C; mkdir -p "$D"; : > "$D/traffic.jsonl"
traffic_login "$D/traffic.jsonl" $((FRESH0 - 600000))
traffic_chat  "$D/traffic.jsonl" $((FRESH0 - 599900)) real
traffic_beats "$D/traffic.jsonl" $((FRESH0 - 599000)) 12 1
traffic_login "$D/traffic.jsonl" $((FRESH0 - 30000))
traffic_beats "$D/traffic.jsonl" "$FRESH0" 12 1
cat > "$D/hot.log" <<'EOLC'
20:40:00.100 [#117] <- C2S_1 uid=0
20:40:01.200 [#117] <- C2S_3 str=1
20:40:01.268 [#117] S2C_4 ok
20:40:02.762 [#117] <- C2S_321 id=1001
20:40:08.661 [#117] COPY MAP MONSTER f1001 n=3
20:40:09.100 [#117] <- C2S_5
20:44:00.937 [#117] CLOSE
20:50:00.100 [#118] <- C2S_1 uid=0
20:50:01.200 [#118] <- C2S_3 str=1
20:50:01.268 [#118] S2C_4 ok
20:50:02.762 [#118] <- C2S_321 id=1002
20:50:08.661 [#118] COPY MAP MONSTER f1002 n=2
20:50:09.100 [#118] <- C2S_5
EOLC
logcat_base > "$D/logcat.txt"; cdn_ok "$D/cdn-proxy.log"
EXTRA_ARGS=""; NEEDS_FLAG="--traffic-since"; TRAFFIC_SINCE=31
assert_case "$C" "RD-3A.1=SKIP RD-0.1=PASS RD-0.0a=PASS" "pass=6 fail=0 skip=2"

# ============ case10 356 code=0 但 pushMessage 含编造行 -> FAIL ============
echo "# case10 356 回 code=0 且 pushMessage 含 senderId=sys 编造问候"
C=case10; D=$REV/$C; mkdir -p "$D"; : > "$D/traffic.jsonl"
traffic_login "$D/traffic.jsonl" $((FRESH0 - 30000))
traffic_chat  "$D/traffic.jsonl" $((FRESH0 - 29000)) fake
traffic_beats "$D/traffic.jsonl" "$FRESH0" 12 1
serverlog_write "$D/hot.log" "#117" 1 0 1
logcat_base > "$D/logcat.txt"; cdn_ok "$D/cdn-proxy.log"
EXTRA_ARGS=""; NEEDS_FLAG=""; TRAFFIC_SINCE=0
assert_case "$C" "RD-3A.1=FAIL" "pass=6 fail=1 skip=1"

# ============ case11a 心跳只有 2 条 -> RD-5.2 FAIL ============
echo "# case11a 心跳 2 条（<10）"
C=case11a; D=$REV/$C; mkdir -p "$D"; : > "$D/traffic.jsonl"
traffic_login "$D/traffic.jsonl" $((FRESH0 - 30000))
traffic_chat  "$D/traffic.jsonl" $((FRESH0 - 29000)) neg
traffic_beats "$D/traffic.jsonl" $((FRESH0 - 2000)) 2 1
serverlog_write "$D/hot.log" "#117" 1 0 1
logcat_base > "$D/logcat.txt"; cdn_ok "$D/cdn-proxy.log"
EXTRA_ARGS=""; NEEDS_FLAG=""; TRAFFIC_SINCE=0
assert_case "$C" "RD-5.2=FAIL" "pass=6 fail=1 skip=1"

# ============ case11b 心跳 20 条但本会话 CLOSE -> RD-5.2 FAIL ============
echo "# case11b 心跳 20 条 + serverlog 本会话 CLOSE"
C=case11b; D=$REV/$C; mkdir -p "$D"; : > "$D/traffic.jsonl"
traffic_login "$D/traffic.jsonl" $((FRESH0 - 30000))
traffic_chat  "$D/traffic.jsonl" $((FRESH0 - 29000)) neg
traffic_beats "$D/traffic.jsonl" "$FRESH0" 20 1
serverlog_write "$D/hot.log" "#117" 1 1 1
logcat_base > "$D/logcat.txt"; cdn_ok "$D/cdn-proxy.log"
EXTRA_ARGS=""; NEEDS_FLAG=""; TRAFFIC_SINCE=0
assert_case "$C" "RD-5.2=FAIL" "pass=6 fail=1 skip=1"

# ============ case12 无 CLOSE 且无正向存活证据 -> 绝不能 PASS ============
echo "# case12 20 条单向 c2s5（无 s2c5 回执、serverlog 无心跳行）+ 无 CLOSE + 时间戳过期"
C=case12; D=$REV/$C; mkdir -p "$D"; : > "$D/traffic.jsonl"
traffic_login "$D/traffic.jsonl" $((STALE0 - 30000))
traffic_chat  "$D/traffic.jsonl" $((STALE0 - 29000)) neg
traffic_beats "$D/traffic.jsonl" "$STALE0" 20 0
serverlog_write "$D/hot.log" "#117" 1 0 0
logcat_base > "$D/logcat.txt"; cdn_ok "$D/cdn-proxy.log"
EXTRA_ARGS=""; NEEDS_FLAG=""; TRAFFIC_SINCE=0
assert_case "$C" "RD-5.2=FAIL|SKIP" "pass=* fail=* skip=*"

# ============ bonus13 s2c356 code=0 但 0 字节 body -> FAIL ============
echo "# bonus13 s2c356 code=0 且 hex 为空（0 字节）"
C=bonus13; D=$REV/$C; mkdir -p "$D"; : > "$D/traffic.jsonl"
traffic_login "$D/traffic.jsonl" $((FRESH0 - 30000))
traffic_chat  "$D/traffic.jsonl" $((FRESH0 - 29000)) empty
traffic_beats "$D/traffic.jsonl" "$FRESH0" 12 1
serverlog_write "$D/hot.log" "#117" 1 0 1
logcat_base > "$D/logcat.txt"; cdn_ok "$D/cdn-proxy.log"
EXTRA_ARGS=""; NEEDS_FLAG=""; TRAFFIC_SINCE=0
assert_case "$C" "RD-3A.1=FAIL" "pass=6 fail=1 skip=1"

# ============ bonus14 COPY MAP MONSTER 只在旧会话 -> RD-0.0a FAIL ============
echo "# bonus14 COPY MAP MONSTER 只出现在上一会话"
C=bonus14; D=$REV/$C; mkdir -p "$D"; : > "$D/traffic.jsonl"
traffic_login "$D/traffic.jsonl" $((FRESH0 - 600000))
traffic_beats "$D/traffic.jsonl" $((FRESH0 - 599000)) 2 1
traffic_login "$D/traffic.jsonl" $((FRESH0 - 30000))
traffic_chat  "$D/traffic.jsonl" $((FRESH0 - 29000)) neg
traffic_beats "$D/traffic.jsonl" "$FRESH0" 12 1
cat > "$D/hot.log" <<'EOLC'
20:40:00.100 [#117] <- C2S_1 uid=0
20:40:01.200 [#117] <- C2S_3 str=1
20:40:01.268 [#117] S2C_4 ok
20:40:02.762 [#117] <- C2S_321 id=1001
20:40:08.661 [#117] COPY MAP MONSTER f1001 n=3
20:40:20.937 [#117] CLOSE
20:50:00.100 [#118] <- C2S_1 uid=0
20:50:01.200 [#118] <- C2S_3 str=1
20:50:01.268 [#118] S2C_4 ok
20:50:02.762 [#118] <- C2S_321 id=1002
20:50:09.100 [#118] <- C2S_5
EOLC
logcat_base > "$D/logcat.txt"; cdn_ok "$D/cdn-proxy.log"
EXTRA_ARGS=""; NEEDS_FLAG=""; TRAFFIC_SINCE=0
assert_case "$C" "RD-0.0a=FAIL" "pass=6 fail=1 skip=1"

# ============ bonus15 真实 352 夹在 c2s356 与 s2c356 之间 -> 不应误判伪造 ============
echo "# bonus15 真实 352 广播在 c2s356 与 s2c356 之间"
C=bonus15; D=$REV/$C; mkdir -p "$D"; : > "$D/traffic.jsonl"
traffic_login "$D/traffic.jsonl" $((FRESH0 - 30000))
tj "$D/traffic.jsonl" "$(iso_ms $((FRESH0 - 28700)))" c2s 356 null 0801
tj "$D/traffic.jsonl" "$(iso_ms $((FRESH0 - 28660)))" s2c 352 0 0a0f '{"type":1,"time":1795206100,"msg":"大家好","senderId":1001}'
tj "$D/traffic.jsonl" "$(iso_ms $((FRESH0 - 28620)))" s2c 356 0 0a1f0a0d0a0b '{"pushMessage":[{"type":1,"time":1795206100,"msg":"大家好","senderId":1001}]}'
traffic_beats "$D/traffic.jsonl" "$FRESH0" 12 1
serverlog_write "$D/hot.log" "#117" 1 0 1
logcat_base > "$D/logcat.txt"; cdn_ok "$D/cdn-proxy.log"
EXTRA_ARGS=""; NEEDS_FLAG=""; TRAFFIC_SINCE=0
assert_case "$C" "RD-3A.1=PASS" "pass=7 fail=0 skip=1"

# ============ bonus16 跨轮合法回放（D7）：真实 352 在上一轮，本轮 356 原样回放 ============
# server/src/chathist.ts 的历史是**进程内 Map**：服务端不重启时，上一轮真机会话里真实广播过的
# 352 仍留在内存，本轮 c2s356 原样回放它是合法行为。若判据只在本轮窗口（--traffic-since）里找
# 真实广播，就会把合法回放判成伪造 —— 这是第 234 轮审计发现的双向缺陷 D7。
# 期望：serverlog 无 listening 启动行（进程未重启）时，允许窗口外的真实 352 作为证据 ⇒ PASS。
echo "# bonus16 真实 352 在上一轮窗口，本轮 356 原样回放（跨轮合法回放，未重启）"
C=bonus16; D=$REV/$C; mkdir -p "$D"; : > "$D/traffic.jsonl"
CHAT_REAL='{"type":1,"time":1795206100,"msg":"大家好","senderId":1001}'
traffic_login "$D/traffic.jsonl" $((FRESH0 - 600000))
tj "$D/traffic.jsonl" "$(iso_ms $((FRESH0 - 500000)))" s2c 352 0 0a0f "$CHAT_REAL"
traffic_beats "$D/traffic.jsonl" $((FRESH0 - 400000)) 2 1
ROUND2=$(wc -l < "$D/traffic.jsonl")
traffic_login "$D/traffic.jsonl" $((FRESH0 - 30000))
tj "$D/traffic.jsonl" "$(iso_ms $((FRESH0 - 28700)))" c2s 356 null 0801
tj "$D/traffic.jsonl" "$(iso_ms $((FRESH0 - 28620)))" s2c 356 0 0a1f0a0d0a0b "{\"pushMessage\":[$CHAT_REAL]}"
traffic_beats "$D/traffic.jsonl" "$FRESH0" 12 1
serverlog_write "$D/hot.log" "#117" 1 0 1
logcat_base > "$D/logcat.txt"; cdn_ok "$D/cdn-proxy.log"
EXTRA_ARGS=""; NEEDS_FLAG=""; TRAFFIC_SINCE=$ROUND2
assert_case "$C" "RD-3A.1=PASS" "pass=7 fail=0 skip=1"

# ============ bonus17 服务端已重启，356 却回放旧进程消息 -> FAIL ============
# 依据 server/src/chathist.ts 头注释：只保存本进程内真实发生过的聊天，不落盘、不跨重启。
# serverlog 出现启动行 'listening 0.0.0.0:<port> …' 即进程已重启、历史已清空，
# 此时还能回放出窗口外的 body 就是伪造。这条是 bonus16 的对照：修 D7 时不能把它一起放绿。
echo "# bonus17 出现 listening 启动行后，356 回放旧进程真实 352 -> FAIL"
C=bonus17; D=$REV/$C; mkdir -p "$D"; : > "$D/traffic.jsonl"
traffic_login "$D/traffic.jsonl" $((FRESH0 - 600000))
tj "$D/traffic.jsonl" "$(iso_ms $((FRESH0 - 500000)))" s2c 352 0 0a0f "$CHAT_REAL"
traffic_beats "$D/traffic.jsonl" $((FRESH0 - 400000)) 2 1
ROUND2=$(wc -l < "$D/traffic.jsonl")
traffic_login "$D/traffic.jsonl" $((FRESH0 - 30000))
tj "$D/traffic.jsonl" "$(iso_ms $((FRESH0 - 28700)))" c2s 356 null 0801
tj "$D/traffic.jsonl" "$(iso_ms $((FRESH0 - 28620)))" s2c 356 0 0a1f0a0d0a0b "{\"pushMessage\":[$CHAT_REAL]}"
traffic_beats "$D/traffic.jsonl" "$FRESH0" 12 1
{
  printf '%s\n' "20:44:20.100 [#117] <- C2S_1 uid=0"
  printf '%s\n' "20:44:21.200 [#117] <- C2S_3 str=1"
  printf '%s\n' "20:44:21.268 [#117] S2C_4 ok"
  printf '%s\n' "20:44:20.937 [#117] CLOSE"
  printf '%s\n' "20:50:00.000 listening 0.0.0.0:9100 world=/workspace/.tmp/w.json"
  printf '%s\n' "20:50:01.200 [#118] <- C2S_3 str=1"
  printf '%s\n' "20:50:02.762 [#118] <- C2S_321 id=1002"
  printf '%s\n' "20:50:07.000 [#118] COPY MAP MONSTER f1002 n=2"
  printf '%s\n' "20:50:09.100 [#118] <- C2S_5"
} > "$D/hot.log"
logcat_base > "$D/logcat.txt"; cdn_ok "$D/cdn-proxy.log"
EXTRA_ARGS=""; NEEDS_FLAG=""; TRAFFIC_SINCE=$ROUND2
assert_case "$C" "RD-3A.1=FAIL" "pass=6 fail=1 skip=1"

# ============ bonus18 非副本图（主城）进图：无 321/无 COPY MAP MONSTER，靠 SPAWN 行 -> PASS ============
# 主城 m1001 的 Client 不发 321（只副本/BOSS 视图发），因此服务端永远没有 COPY MAP MONSTER 行。
# 判据改为：客户端进图标记 + 该图登录后 1.5s 的 `SPAWN <mapId> N monsters`（RD_EXPECT_MAP 指定）。
# 本 case 是正例：两个独立证据都在 ⇒ RD-0.0a 必须 PASS。
echo "# bonus18 主城 m1001：无 321/COPY MAP MONSTER，有 SPAWN m1001 -> PASS"
C=bonus18; D=$REV/$C; mkdir -p "$D"; : > "$D/traffic.jsonl"
traffic_login "$D/traffic.jsonl" $((FRESH0 - 30000))
traffic_chat  "$D/traffic.jsonl" $((FRESH0 - 29000)) neg
traffic_beats "$D/traffic.jsonl" "$FRESH0" 12 1
{
  printf '%s\n' "20:44:20.100 [#117] <- C2S_1 uid=0"
  printf '%s\n' "20:44:21.200 [#117] <- C2S_3 str=1"
  printf '%s\n' "20:44:21.268 [#117] S2C_4 ok role=咖啡一世"
  printf '%s\n' "20:44:21.300 [#117] M3 join map=m1001 peers=1"
  printf '%s\n' "20:44:22.800 [#117] SPAWN m1001 5 monsters"
  printf '%s\n' "20:44:29.100 [#117] <- C2S_5"
  printf '%s\n' "20:47:20.100 [#117] <- C2S_5"
} > "$D/hot.log"
logcat_base > "$D/logcat.txt"; cdn_ok "$D/cdn-proxy.log"
EXTRA_ARGS="--expect-map m1001"; NEEDS_FLAG="--expect-map"; TRAFFIC_SINCE=0
assert_case "$C" "RD-0.0a=PASS RD-0.1=PASS RD-0.2=PASS" "pass=6 fail=0 skip=2"

# ============ bonus19 同一场景但缺 SPAWN 行 -> RD-0.0a 必须 FAIL ============
# 反例：客户端标记在、登录帧在，但服务端没有任何该图的世界初始化证据（既无 321 回帧也无 SPAWN 行）。
# 这说明「进图成功」缺了一半证据，必须判红 —— 否则 RD_EXPECT_MAP 就成了新的「只绿不红」判据。
echo "# bonus19 主城 m1001：有登录帧与进图标记，但无 SPAWN m1001 -> FAIL"
C=bonus19; D=$REV/$C; mkdir -p "$D"; : > "$D/traffic.jsonl"
traffic_login "$D/traffic.jsonl" $((FRESH0 - 30000))
traffic_chat  "$D/traffic.jsonl" $((FRESH0 - 29000)) neg
traffic_beats "$D/traffic.jsonl" "$FRESH0" 12 1
{
  printf '%s\n' "20:44:20.100 [#117] <- C2S_1 uid=0"
  printf '%s\n' "20:44:21.200 [#117] <- C2S_3 str=1"
  printf '%s\n' "20:44:21.268 [#117] S2C_4 ok role=咖啡一世"
  printf '%s\n' "20:44:21.300 [#117] M3 join map=m1001 peers=1"
  printf '%s\n' "20:44:29.100 [#117] <- C2S_5"
  printf '%s\n' "20:47:20.100 [#117] <- C2S_5"
} > "$D/hot.log"
logcat_base > "$D/logcat.txt"; cdn_ok "$D/cdn-proxy.log"
EXTRA_ARGS="--expect-map m1001"; NEEDS_FLAG="--expect-map"; TRAFFIC_SINCE=0
assert_case "$C" "RD-0.0a=FAIL RD-0.1=PASS RD-0.2=PASS" "pass=5 fail=1 skip=2"

# ============ bonus20 上一连接刷过同图 SPAWN、本轮连接没刷 -> RD-0.0a 必须 FAIL ============
# 反例针对「按连接标签切窗」：老连接 [#117] 自己 SPAWN 过 m1001，本轮 [#118] 登录后没有任何 SPAWN。
# 若判据退化成全文件计数（或窗口不按标签过滤），RD-0.0a 会被别人的行喂绿 —— 本 case 就是那道闸。
echo "# bonus20 主城 m1001：老连接有 SPAWN、本轮连接没有 -> FAIL"
C=bonus20; D=$REV/$C; mkdir -p "$D"; : > "$D/traffic.jsonl"
traffic_login "$D/traffic.jsonl" $((FRESH0 - 30000))
traffic_chat  "$D/traffic.jsonl" $((FRESH0 - 29000)) neg
traffic_beats "$D/traffic.jsonl" "$FRESH0" 12 1
{
  printf '%s\n' "20:44:20.100 [#117] <- C2S_1 uid=0"
  printf '%s\n' "20:44:21.200 [#117] <- C2S_3 str=1"
  printf '%s\n' "20:44:22.800 [#117] SPAWN m1001 5 monsters"
  printf '%s\n' "20:44:29.100 [#117] <- C2S_5"
  printf '%s\n' "20:44:40.000 [#117] CLOSE"
  printf '%s\n' "20:50:00.000 listening 0.0.0.0:9100 world=/workspace/.tmp/w.json"
  printf '%s\n' "20:50:01.200 [#118] <- C2S_3 str=1"
  printf '%s\n' "20:50:01.268 [#118] S2C_4 ok role=咖啡一世"
  printf '%s\n' "20:50:09.100 [#118] <- C2S_5"
} > "$D/hot.log"
logcat_base > "$D/logcat.txt"; cdn_ok "$D/cdn-proxy.log"
EXTRA_ARGS="--expect-map m1001"; NEEDS_FLAG="--expect-map"; TRAFFIC_SINCE=0
assert_case "$C" "RD-0.0a=FAIL" "pass=5 fail=1 skip=2"
# ============ bonus21 截图过期：RD-3A.10 必须 FAIL（不进入判定） ============
# 第236轮审计 P0-1 后半：rd_shot 曾把 screencap 的 stderr 丢进 /dev/null，
# 失败时留下上一轮的旧图（而旧图恰好 RENDERED）⇒ 世界层判据静默假绿。
echo "# bonus21 旧截图（mtime 1 小时前）+ --expect-map -> RD-3A.10=FAIL"
C=bonus21; D=$REV/$C; mkdir -p "$D"; : > "$D/traffic.jsonl"
traffic_login "$D/traffic.jsonl" $((FRESH0 - 30000))
traffic_chat  "$D/traffic.jsonl" $((FRESH0 - 29000)) neg
traffic_beats "$D/traffic.jsonl" "$FRESH0" 12 1
serverlog_write "$D/hot.log" "#117" 1 0 1
logcat_base > "$D/logcat.txt"; cdn_ok "$D/cdn-proxy.log"
cp "$FIXTURE_REF" "$D/old-world.png"
touch -d '1 hour ago' "$D/old-world.png"
EXTRA_ARGS="--expect-map m1001 --shot $D/old-world.png"; NEEDS_FLAG="--expect-map"; TRAFFIC_SINCE=0
# 有截图时 RD-3A.10 不再 SKIP，故 skip 由 1 变 0（case1 基线是 pass=7/skip=1）。
assert_case "$C" "RD-3A.10=FAIL" "pass=7 fail=1 skip=0"

# ============ bonus22 新鲜截图：RD-3A.10 必须进入判定并 PASS ============
echo "# bonus22 新鲜截图 + --expect-map -> RD-3A.10=PASS（判定确实被执行）"
C=bonus22; D=$REV/$C; mkdir -p "$D"; : > "$D/traffic.jsonl"
traffic_login "$D/traffic.jsonl" $((FRESH0 - 30000))
traffic_chat  "$D/traffic.jsonl" $((FRESH0 - 29000)) neg
traffic_beats "$D/traffic.jsonl" "$FRESH0" 12 1
serverlog_write "$D/hot.log" "#117" 1 0 1
logcat_base > "$D/logcat.txt"; cdn_ok "$D/cdn-proxy.log"
cp "$FIXTURE_REF" "$D/new-world.png"
EXTRA_ARGS="--expect-map m1001 --shot $D/new-world.png"; NEEDS_FLAG="--expect-map"; TRAFFIC_SINCE=0
assert_case "$C" "RD-3A.10=PASS" "pass=8 fail=0 skip=0"

# ============ bonus23 空文件截图：必须在解码前拦住 ============
echo "# bonus23 0 字节截图 -> RD-3A.10=FAIL（报 shot=too_small，不是解码器越界）"
C=bonus23; D=$REV/$C; mkdir -p "$D"; : > "$D/traffic.jsonl"
traffic_login "$D/traffic.jsonl" $((FRESH0 - 30000))
traffic_chat  "$D/traffic.jsonl" $((FRESH0 - 29000)) neg
traffic_beats "$D/traffic.jsonl" "$FRESH0" 12 1
serverlog_write "$D/hot.log" "#117" 1 0 1
logcat_base > "$D/logcat.txt"; cdn_ok "$D/cdn-proxy.log"
: > "$D/empty-world.png"
EXTRA_ARGS="--expect-map m1001 --shot $D/empty-world.png"; NEEDS_FLAG="--expect-map"; TRAFFIC_SINCE=0
assert_case "$C" "RD-3A.10=FAIL" "pass=7 fail=1 skip=0"

# ============ 前置：判据自检与夹具必须存在 ============
# P0-2（第236轮审计）：夹具丢了 rd-worldjudge 会静默跳过正样本，自检仍「全绿」。
for _f in "$FIXTURE_REF" "$FIXTURE_REF2" "$FIXTURE_EMPTY" "$FIXTURE_HUD" "$FIXTURE_EDGE"; do
  if [ ! -s "$_f" ]; then
    FAILN=$((FAILN + 1)); REDS="$REDS fixture-missing"
    echo "REV_FAIL fixture-missing path=$_f"
  fi
done
if ! node "$(dirname "$0")/rd-worldjudge.mjs" --selftest > "$OUT/worldjudge.selftest.log" 2>&1; then
  FAILN=$((FAILN + 1)); REDS="$REDS worldjudge-selftest"
  echo "REV_FAIL worldjudge-selftest（见 $OUT/worldjudge.selftest.log）"
  tail -3 "$OUT/worldjudge.selftest.log"
fi

# ============ 汇总 ============
echo ""
echo "REV_SUMMARY pass=$PASSN fail=$FAILN skip=$SKIPN"
if [ "$FAILN" -gt 0 ]; then echo "REV_RED$REDS"; exit 1; fi
echo "REV_ALL_GREEN"
exit 0