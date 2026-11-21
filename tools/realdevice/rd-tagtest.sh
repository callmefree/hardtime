#!/usr/bin/env bash
# rd-tagtest.sh — 「服务端证据按连接标签统计」的反例自检（第 234 轮入库）
#
# 背景：rd-enter-game.sh 判「本轮登录已进图」靠服务端日志增量。若按全文件 grep -cF 计数，
# 别的连接（别的玩家、上一轮、MOTA/帮派副本分支）打出的同名字样会喂满基线，本轮没进图也判绿。
# 第 234 轮审计实测过这种假绿（untagged 4 行 / 本轮连接 1 行）。修法是 rd_conn_tag 取最近一次
# `[#N] <- C2S_3` 的 N，之后只数 `[#N] SPAWN <mapId> ` 与 `[#N] COPY MAP MONSTER`。
#
# 本套件造合成日志断言三件事，任何一件不成立就说明防护退回假绿：
#   A. 老连接有 SPAWN、新登录没有  ⇒ 全文件计数 > 0（旧写法假绿），带标签计数 = 0（新写法不绿）
#   B. 新连接自己有 SPAWN        ⇒ 带标签计数 = 1（新写法不能把真进图判红，避免矫枉过正）
#   C. 取不到登录标签 / mapId 前缀扩展（m10011）⇒ 必须 fail-closed（空标签、不串号）
#
# 约束：只写 ${RD_TAGTEST_DIR:-/workspace/.tmp/rd-tagtest}/，不启停服务、不用 adb。
set -uo pipefail

HERE=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
# shellcheck source=/dev/null
. "$HERE/rd-common.sh"

DIR="${RD_TAGTEST_DIR:-/workspace/.tmp/rd-tagtest}"
case "$DIR" in /workspace/.tmp/*) ;; *) echo "RD_TAGTEST_ABORT 拒绝清理非预期目录: $DIR"; exit 2 ;; esac
rm -rf "$DIR"; mkdir -p "$DIR"

PASS=0; FAIL=0
ck() { # ck <名称> <期望> <实际>
  local n=$1 e=$2 a=$3
  if [ "$e" = "$a" ]; then
    PASS=$((PASS+1)); echo "RD_TAGTEST OK   $n expect=$e got=$a"
  else
    FAIL=$((FAIL+1)); echo "RD_TAGTEST FAIL $n expect=$e got=$a"
  fi
}
cnt() { grep -cF "$1" "$2" 2>/dev/null || true; }

# ---------- A. 老连接有 SPAWN、新登录没有 ----------
L1=$DIR/a-old-conn.log
printf '%s\n' \
  "20:44:20.100 [#1] <- C2S_1 uid=0" \
  "20:44:21.200 [#1] <- C2S_3 str=1" \
  "20:44:22.800 [#1] SPAWN m1001 5 monsters" \
  "20:44:29.100 [#1] CLOSE" \
  "20:50:00.000 listening 0.0.0.0:9100 world=/workspace/.tmp/w.json" \
  "20:50:01.200 [#2] <- C2S_3 str=1" \
  "20:50:02.762 [#2] <- C2S_321 id=1002" > "$L1"
T=$(rd_conn_tag "$L1")
ck "A/tag-is-latest-login(2)" "2" "$T"
ck "A/untagged-count-old-writer(1)" "1" "$(cnt "SPAWN m1001 " "$L1")"
ck "A/tagged-count-this-conn(0)" "0" "$(cnt "[#$T] SPAWN m1001 " "$L1")"
# 旧写法（基线 = untagged 计数）会因为老连接那一行立即「等到增量」；这里把该结论写成显式断言。
ck "A/old-approach-would-green(1)" "1" "$(cnt "SPAWN m1001 " "$L1")"

# ---------- B. 新连接自己有 SPAWN（不能矫枉过正） ----------
L2=$DIR/b-new-conn.log
printf '%s\n' \
  "20:44:22.800 [#1] SPAWN m1001 5 monsters" \
  "20:52:01.200 [#3] <- C2S_3 str=1" \
  "20:52:02.800 [#3] SPAWN m1001 7 monsters" > "$L2"
T2=$(rd_conn_tag "$L2")
ck "B/tag-is-latest-login(3)" "3" "$T2"
ck "B/tagged-count-this-conn(1)" "1" "$(cnt "[#$T2] SPAWN m1001 " "$L2")"

# ---------- C. fail-closed 与 mapId 边界 ----------
L3=$DIR/c-no-login.log
printf '%s\n' "20:52:00.000 [#9] <- C2S_1 uid=0" "20:52:01.000 [#9] SPAWN m1001 3 monsters" > "$L3"
ck "C/tag-empty-when-no-login" "" "$(rd_conn_tag "$L3")"
L4=$DIR/d-mapid-prefix.log
printf '%s\n' "20:52:00.000 [#4] SPAWN m10011 9 monsters" "20:52:01.000 [#4] SPAWN m1001 5 monsters" > "$L4"
ck "C/mapid-prefix-not-confused(1)" "1" "$(cnt "[#4] SPAWN m1001 " "$L4")"
ck "C/mapid-bare-substring-would-confuse(2)" "2" "$(cnt "SPAWN m1001" "$L4")"

echo ""
echo "RD_TAGTEST_SUMMARY pass=$PASS fail=$FAIL dir=$DIR"
if [ "$FAIL" -gt 0 ]; then echo "RD_TAGTEST_RED"; exit 1; fi
echo "RD_TAGTEST_GREEN"
exit 0
