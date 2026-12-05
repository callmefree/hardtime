#!/usr/bin/env bash
# S3：同步发布源 + cdnroot 快照到 fn36，构建并启动 v0.1 容器。
# 用法：tools/release/deploy-fn36.sh
# 前置：DSH 侧能执行 /workspace/dgame-deploy/scripts/fn36_ssh.sh；fn36 有 docker compose。
set -euo pipefail
REPO=$(cd "$(dirname "$0")/../.." && pwd)
TMP=/workspace/.tmp/release-v01
HT_HOME="${HT_HOME:-/vol2/hardtime-v01}"
HT_PORT="${HT_PORT:-9100}"
FN36=/workspace/dgame-deploy/scripts/fn36_ssh.sh
PY=python3

# r357 Batch 15B：第 0 步 patch-m1001-spawns.py 已停用并从这里移除。
# 15A 已查明「出生围殴致死」根因不是怪多（AGGRO_MAX_HOSTILE=2 + 减伤校准后 lv1 站 6 只怪 60 秒不掉血），
# 该脚本是基于错误根因的规避；m1001 现按 35185a1 逻辑走官方点位（+ 出生点 7 格净空），
# 不再改写 server/data/spawns.json。脚本文件保留备查，见 docs/STATUS.md 15A。

echo "[1/6] prewarm cdnroot -> $TMP/cdnroot"
"$PY" "$REPO/tools/release/prewarm-cdnroot.py" --src /workspace/.tmp/cdnroot --out "$TMP/cdnroot"

echo "[2/6] verify cdnroot"
"$PY" "$REPO/tools/release/verify-cdnroot.py" --root "$TMP/cdnroot"

echo "[3/6] sync source -> $HT_HOME/src"
tar -C "$REPO" -cf - \
  --exclude='./.git' --exclude='./captures' --exclude='./backups' \
  --exclude='./input' --exclude='./build' --exclude='./node_modules' \
  --exclude='./client-js' --exclude='./client-hot' --exclude='./docs/.tmp' \
  --exclude='./server/data/world.json' \
  package.json package-lock.json proto server tools/release docker .dockerignore \
  | "$FN36" "mkdir -p '$HT_HOME/src' && tar -xf - -C '$HT_HOME/src'"

echo "[4/6] sync cdnroot -> $HT_HOME/cdnroot"
tar -C "$TMP/cdnroot" -cf - . | "$FN36" "mkdir -p '$HT_HOME/cdnroot' && tar -xf - -C '$HT_HOME/cdnroot'"

echo "[5/6] dirs + compose up"
"$FN36" "mkdir -p '$HT_HOME/data' '$HT_HOME/backups' && echo HT_HOME=$HT_HOME > '$HT_HOME/src/docker/.env' && echo HT_PORT=$HT_PORT >> '$HT_HOME/src/docker/.env' && cd '$HT_HOME/src' && docker compose -f docker/docker-compose.yml up -d --build"

echo "[6/6] health check"
for i in $(seq 1 60); do
  if "$FN36" "curl -fsS --max-time 3 http://127.0.0.1:$HT_PORT/remote_data/config.ver" >/dev/null 2>&1; then
    echo "DEPLOY_OK http://192.168.1.36:$HT_PORT (cdn root '$HT_HOME/cdnroot')"
    exit 0
  fi
  sleep 2
done
echo "DEPLOY_FAIL health timeout" >&2
"$FN36" "cd '$HT_HOME/src' && docker compose -f docker/docker-compose.yml logs --tail=80" || true
exit 1
