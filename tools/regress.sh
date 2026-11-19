#!/usr/bin/env bash
# 全量探针回归：逐个跑 tools/probe-*.mjs，汇总成 docs/p2-regress.md
#
# 运行契约（重要）：40 个 probe-*.mjs 里只有 3 个读 PORT 环境变量，其余硬编码 ws://127.0.0.1:9100
# 并且一律用 proto/msgmap.json（默认表）编解码。因此本脚本必须在「9100 = 默认表服务」时跑：
#   - 正确：9100 由 `node server/src/index.ts`（无 PROTO_DIR=hot）启动 → 40/0
#   - 错误：9100 是 PROTO_DIR=hot 热更服务 → 两表同名号类型可能不同（例：S2C_266
#     OLD=IntStrMsgList / HOT=BattlefrontTeam），probe-guild 会在 decode 时抛
#     RangeError: index out of range（不是服务端缺陷，是查表口径不一致）
# 另外 probe-drops.mjs / probe-multi.mjs 会直接 readFileSync('server/data/world.json') 做前后对比，
# 所以 WORLD_FILE 也必须保持默认（不要指向副本），否则它们读到旧值 → 假红（第 76 轮实测：用副本导致 38/2）。
# 热更表的联机验证走 tools/acceptance.sh（HOT_PORT / OLD_PORT 双表）与 tools/check-*.mjs。
set -u
cd "$(dirname "$0")/.."
# 夹具自愈（第 190 轮）：probe-buff 每次吃掉 1 个 I0050001，重复回归会把存档吃空 → 假红 39/1。
# 开头幂等补回（已有就跳过），保证这份脚本可以反复运行。
node tools/regress-topup.mjs || true

out=docs/p2-regress.md
rows=()
pass=0; fail=0
for f in tools/probe-*.mjs; do
  name=$(basename "$f")
  log=$(mktemp)
  if timeout 25 node "$f" >"$log" 2>&1; then
    if grep -q '^timeout' "$log"; then st='⏱ 超时'; fail=$((fail+1));
    elif grep -qiE 'TypeError|Cannot read|MODULE_NOT_FOUND|EADDRINUSE|Unhandled' "$log"; then st='⚠ 异常'; fail=$((fail+1));
    else st='✅ 通过'; pass=$((pass+1)); fi
  else
    st='❌ 失败'; fail=$((fail+1))
  fi
  first=$(grep -v '^\s*$' "$log" | tail -1 | cut -c1-90 | tr '|' '/')
  rows+=("| \`$name\` | $st | \`$first\` |")
  rm -f "$log"
done
{
  echo "# 探针回归结果"
  echo
  echo "> 由 \`bash tools/regress.sh\` 生成：逐个运行 \`tools/probe-*.mjs\`（每个 25 s 超时），对同一份 \`server/data/world.json\`。"
  echo
  echo "- 通过 **$pass** / 失败 **$fail** / 共 **$((pass+fail))**"
  echo
  echo "| 探针 | 结果 | 最后一行输出（截断） |"
  echo "|---|---|---|"
  printf '%s\n' "${rows[@]}"
} > "$out"
echo "regress: $pass passed, $fail failed -> $out"
# 退出码必须反映失败数：否则 gate 脚本里的 REGRESS_RC 恒为 0，红会被吞掉。
[ "$fail" -eq 0 ]
