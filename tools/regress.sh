#!/usr/bin/env bash
# 全量探针回归：逐个跑 tools/probe-*.mjs，汇总成 docs/p2-regress.md
set -u
cd "$(dirname "$0")/.."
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
