#!/usr/bin/env bash
# v0.1 存档轮转备份（宿主 cron / 手动；compose 内已有等价 sidecar）
# 用法：tools/release/backup-world.sh [data_dir] [backup_dir]
set -euo pipefail
DATA_DIR="${1:-/vol2/hardtime-v01/data}"
BK_DIR="${2:-/vol2/hardtime-v01/backups}"
INTERVAL="${INTERVAL:-600}"
KEEP="${KEEP:-24}"
mkdir -p "$BK_DIR"
echo "[backup] data=$DATA_DIR backups=$BK_DIR interval=${INTERVAL}s keep=$KEEP"
while :; do
  if [ -f "$DATA_DIR/world.json" ]; then
    cp -f "$DATA_DIR/world.json" "$BK_DIR/world-$(date +%Y%m%d-%H%M%S).json" || true
    ls -1t "$BK_DIR"/world-*.json 2>/dev/null | tail -n +$((KEEP + 1)) | xargs -r rm -f
  fi
  sleep "$INTERVAL"
done
