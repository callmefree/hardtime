#!/usr/bin/env bash
# Restart the local game server, keeping a pidfile so we never pkill our own shell.
set -u
cd /workspace/hardtime || exit 1
PIDFILE=/workspace/.tmp/server.pid
LOG=/workspace/.tmp/server.log

if [ -f "$PIDFILE" ]; then
  old=$(cat "$PIDFILE")
  if [ -n "${old:-}" ] && kill -0 "$old" 2>/dev/null; then
    kill "$old" 2>/dev/null
    sleep 0.6
    kill -9 "$old" 2>/dev/null
  fi
  rm -f "$PIDFILE"
fi

setsid nohup node server/src/index.ts >"$LOG" 2>&1 &
echo $! >"$PIDFILE"
sleep 2.2
tail -n "${1:-6}" "$LOG"
