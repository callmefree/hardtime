#!/usr/bin/env bash
# tools/run-21e-buffskill-all.sh — r399 21E：修前/修后两轮隔离服端到端探针（串行，端口 9460/9461）。
#
# 修前：/workspace/.tmp/21e/before-server/src（server/src 副本，只把 S2C_112 条件还原成 HEAD 原版）
# 修后：当前工作区 server/src（已落地 21E 修复）
# 两轮共用同一份 world 副本、同一探针、同一批角色/技能；只差那一行条件。
# 输出：/workspace/.tmp/21e/e2e/before.json 与 after.json。
# 收尾 kill 起服进程；不写 captures/ backups/；不改 server/src / 配置表 / 客户端。
set -uo pipefail
cd "$(dirname "$0")/.." || exit 1

BASE="${E2E_BASE:-/workspace/.tmp/21e}"
WORLD="$BASE/world.json"
mkdir -p "$BASE/e2e" "$BASE/cdn" "$BASE/before-server" || exit 1

# 0) 构造修前源码副本（不动 server/src）：cp -a server/src + data + proto，只回退 112 条件。
rm -rf "$BASE/before-server"
mkdir -p "$BASE/before-server" || exit 1
cp -a server/src "$BASE/before-server/src" || exit 1
cp -a server/data "$BASE/before-server/data" || exit 1
cp -a proto "$BASE/proto" || exit 1
E2E_BASE="$BASE" node --input-type=module - <<'NODE' || exit 1
import { readFileSync, writeFileSync } from 'node:fs';
const f = process.env.E2E_BASE + '/before-server/src/modules/combat_scene/index.ts';
const s = readFileSync(f, 'utf8');
const fix = 'if (sbf && (sbf.selfBuff || !targets.some((id) => ctx.monsters.has(id)))) {';
const old = 'if (!targets.some((id) => ctx.monsters.has(id))) {';
if (s.includes(fix)) {
  writeFileSync(f, s.replace(fix, old));
  console.log('BEFORE_SERVER: reverted 112 condition');
} else if (s.includes(old)) {
  console.log('BEFORE_SERVER: already old condition');
} else {
  console.error('BEFORE_SERVER: condition anchor missing'); process.exit(1);
}
NODE

# 1) 同一份 world 副本：seed 10 个角色（vocation 1..10，lv60，hp/mp 大，学全候选技能 lv1）
# 收尾/重跑保护：杀掉任何残留的 9460/9461 index.ts 进程（按 /proc cmdline 匹配，排除自身）
for p in /proc/[0-9]*; do
  pid=${p##*/}
  [ "$pid" = "$" ] && continue
  cmd=$(tr '\0' ' ' < "$p/cmdline" 2>/dev/null) || continue
  case "$cmd" in
    *"node src/index.ts"*|*"node server/src/index.ts"*) kill -9 "$pid" 2>/dev/null ;;
  esac
done
sleep 0.5
cp server/data/world.json "$WORLD" || exit 1
WORLD_FILE="$WORLD" node tools/check-21e-buffskill-all.mjs --seed || exit 1

cleanup() {
  for pid in ${SERVER_PID:-}; do
    kill -0 "$pid" 2>/dev/null && { kill "$pid" 2>/dev/null; for _ in $(seq 1 40); do kill -0 "$pid" 2>/dev/null || break; sleep 0.1; done; }
  done
  # 杀掉所有 index.ts 子进程（子 shell 的 node 不在 SERVER_PID 里）
  for p in /proc/[0-9]*; do
    pid=${p##*/}
    [ "$pid" = "$" ] && continue
    cmd=$(tr '\0' ' ' < "$p/cmdline" 2>/dev/null) || continue
    case "$cmd" in
      *"node src/index.ts"*|*"node server/src/index.ts"*) kill -9 "$pid" 2>/dev/null ;;
    esac
  done
}
trap cleanup EXIT

WINDOW_MS="${E2E_WINDOW_MS:-140000}"
WINDOW_S=$(( WINDOW_MS / 1000 + 30 ))

run_round() {
  label="$1"; src="$2"; port="$3"; out="$4"
  rm -f "$BASE/$label-server.log" "$BASE/$label-traffic.jsonl"
  ( cd "$src" && PORT="$port" PROTO_DIR=hot PROTO_DROP_AUDIT=1 WORLD_FILE="$WORLD" \
      ALLOW_TICKETLESS_LOGIN=1 TRAFFIC_LOG="$BASE/$label-traffic.jsonl" \
      RES_PROXY_NO_UPSTREAM=1 RES_PROXY_ROOT="$BASE/cdn" \
      node src/index.ts > "$BASE/$label-server.log" 2>&1 ) &
  SERVER_PID=$!
  ok=0
  for _ in $(seq 1 200); do
    grep -q "listening 0.0.0.0:$port" "$BASE/$label-server.log" 2>/dev/null && { ok=1; break; }
    kill -0 "$SERVER_PID" 2>/dev/null || break
    sleep 0.2
  done
  if [ "$ok" != 1 ]; then echo "FAIL $label: :$port 起不来"; tail -20 "$BASE/$label-server.log"; exit 1; fi
  echo "21E $label server listening :$port pid=$SERVER_PID"
  PORT="$port" E2E_OUT="$out" E2E_WINDOW_MS="$WINDOW_MS" \
    timeout "${WINDOW_S}s" node tools/check-21e-buffskill-all.mjs
  rc=$?
  kill "$SERVER_PID" 2>/dev/null; wait "$SERVER_PID" 2>/dev/null; SERVER_PID=''
  echo "21E_${label^^}_RC=$rc out=$out"
  return $rc
}

rc_b=0; rc_a=0
run_round before "$BASE/before-server" 9460 "$BASE/e2e/before.json" || rc_b=$?
run_round after "$PWD/server" 9461 "$BASE/e2e/after.json" || rc_a=$?
echo "21E_DONE before_rc=$rc_b after_rc=$rc_a"
exit $(( rc_b | rc_a ))
