#!/bin/bash
# 真机验收起服：把 world 副本钉到参考机位后启动服务端（第 237 轮）。
#
# 为什么单独一个脚本：RD-3A.10 用单张参考图做模板相关判「世界层是否渲染」，判据只对
# 参考图机位成立。机位来自存档（server/src/store.ts:796-797 默认 m1001@50,29），而
# 真机跑多轮后存档会漂（实测 52,27），corr 从 0.9974 掉到 0.0885 ⇒ 渲染好的主城被判成
# 「世界层空白」。钉机位必须在服务端启动**之前**做：服务端启动即把 world 读进内存，
# 运行期改文件既不生效、还会被下一次 world.save() 覆盖。
#
# 用法：
#   RD_BASE=/workspace/.tmp/rdserve bash tools/realdevice/rd-serve.sh start
#   RD_BASE=... bash tools/realdevice/rd-serve.sh stop
#   RD_BASE=... bash tools/realdevice/rd-serve.sh status
#
# 环境变量：
#   RD_BASE     工作目录（放 world 副本与日志），默认 /workspace/.tmp/rdserve
#   RD_SRC_WORLD 源存档，默认 server/data/world.json（只读，脚本先复制再改副本）
#   PORT        服务端端口，默认 9100
#   PROTO_DIR   协议表目录，默认 hot
#   RD_ROLE     要钉的角色（id 或名字），默认取等级最高者
#   RD_PIN_MAP/X/Y 参考机位，默认 m1001 / 50 / 29
#   RD_GM       1 = 打开 GM（默认 1，真机验收需要）
#   RD_NO_PIN   1 = 不钉机位（只复制存档；用于对照实验，会在输出里显式告警）
#
# 退出码：0 成功；2 参数/前置错；3 钉机位失败；4 端口已被占用；5 服务端 60s 内未就绪。
set -u -o pipefail
HERE=$(cd "$(dirname "$0")" && pwd)
REPO=$(cd "$HERE/../.." && pwd)

BASE=${RD_BASE:-/workspace/.tmp/rdserve}
SRC_WORLD=${RD_SRC_WORLD:-$REPO/server/data/world.json}
PORT=${PORT:-9100}
PROTO_DIR=${PROTO_DIR:-hot}
GM=${RD_GM:-1}
NO_PIN=${RD_NO_PIN:-0}
PIN_MAP=${RD_PIN_MAP:-m1001}
PIN_X=${RD_PIN_X:-50}
PIN_Y=${RD_PIN_Y:-29}
WORLD="$BASE/world.json"
HOTLOG="$BASE/hot.log"
TRAFFIC="$BASE/hot-traffic.jsonl"
PIDFILE="$BASE/server.pid"

mkdir -p "$BASE"

# 端口是否已被监听（容器无 ss/netstat，用 node 试连，与就绪探针同源）
port_busy_dev() {
  node -e "const n=require('net');const s=n.connect($PORT,'127.0.0.1');s.on('connect',()=>{s.destroy();process.exit(0)});s.on('error',()=>process.exit(1));setTimeout(()=>process.exit(1),800)" 2>/dev/null
}

running_pid() {
  [ -f "$PIDFILE" ] || return 1
  local p; p=$(cat "$PIDFILE" 2>/dev/null || echo '')
  [ -n "$p" ] && kill -0 "$p" 2>/dev/null && { echo "$p"; return 0; }
  return 1
}

case "${1:-start}" in
  stop)
    if p=$(running_pid); then
      kill "$p" 2>/dev/null || true
      for _ in $(seq 1 40); do kill -0 "$p" 2>/dev/null || break; sleep 0.25; done
      kill -0 "$p" 2>/dev/null && kill -9 "$p" 2>/dev/null || true
      echo "RD_SERVE_STOP pid=$p"
    else
      echo "RD_SERVE_STOP none"
    fi
    rm -f "$PIDFILE"
    # 孤儿兜底（只报告不擅杀）：pidfile 丢了但端口仍被占时，盲目 kill 可能误伤别人的服。
    if port_busy_dev 2>/dev/null; then
      echo "RD_SERVE_WARN port_still_busy port=$PORT（pidfile 已清，可能有孤儿进程；用 ps -eo pid,args | grep server/src/index.ts 确认）"
    fi
    exit 0
    ;;
  status)
    if p=$(running_pid); then
      echo "RD_SERVE_STATUS running pid=$p port=$PORT world=$WORLD"
      node "$HERE/rd-pinpos.mjs" --world "$WORLD" --report --map "$PIN_MAP" --x "$PIN_X" --y "$PIN_Y" ${RD_ROLE:+--role "$RD_ROLE"} || true
    else
      echo "RD_SERVE_STATUS stopped"
    fi
    exit 0
    ;;
  start) : ;;
  *) echo "usage: rd-serve.sh [start|stop|status]"; exit 2 ;;
esac

# 已在运行就必须显式判红：旧服的内存副本是钉机位前的，真机连上去仍然机位漂移
# ⇒ 看起来像「钉了没用」。而且旧实现会覆盖 pidfile，stop 只杀新进程、留下孤儿
# （第 237 轮实测遗留 pid 489308 占着端口）。
if p=$(running_pid); then
  echo "RD_SERVE_FAIL already_running pid=$p（先 rd-serve.sh stop；pidfile=$PIDFILE）"
  exit 4
fi

# 端口占用同样判红。注意：容器里没有 ss/netstat，用 ss 检测会静默跳过 ——
# 第 237 轮实测就是这样假绿的（第二次 start 报 RD_SERVE_OK，其实是连上了旧服）。
# 所以用 node 直接试连，与就绪探针同源。
port_busy() {
  node -e "const n=require('net');const s=n.connect($PORT,'127.0.0.1');s.on('connect',()=>{s.destroy();process.exit(0)});s.on('error',()=>process.exit(1));setTimeout(()=>process.exit(1),800)" 2>/dev/null
}
if port_busy; then
  echo "RD_SERVE_FAIL port_in_use port=$PORT（先 rd-serve.sh stop 或换 PORT）"
  exit 4
fi

if [ ! -f "$SRC_WORLD" ]; then echo "RD_SERVE_FAIL src_world_missing $SRC_WORLD"; exit 2; fi
cp "$SRC_WORLD" "$WORLD" || { echo "RD_SERVE_FAIL copy_world"; exit 2; }

if [ "$NO_PIN" = "1" ]; then
  echo "RD_SERVE_WARN no_pin=1 未钉机位（对照实验用；RD-3A.10 的模板相关会因机位漂移而偏低）"
  node "$HERE/rd-pinpos.mjs" --world "$WORLD" --report --map "$PIN_MAP" --x "$PIN_X" --y "$PIN_Y" || true
else
  if ! node "$HERE/rd-pinpos.mjs" --world "$WORLD" --map "$PIN_MAP" --x "$PIN_X" --y "$PIN_Y" ${RD_ROLE:+--role "$RD_ROLE"}; then
    echo "RD_SERVE_FAIL pinpos"
    exit 3
  fi
fi

: > "$TRAFFIC"
(
  cd "$REPO" || exit 1
  PORT="$PORT" PROTO_DIR="$PROTO_DIR" WORLD_FILE="$WORLD" RD_GM="$GM" TRAFFIC_LOG="$TRAFFIC" \
    exec node server/src/index.ts >>"$HOTLOG" 2>&1
) &
SPID=$!
echo "$SPID" > "$PIDFILE"

# 就绪判定：端口能连上（WS 握手会回 426 Upgrade Required，不是错误）。容器里没有 ss，
# 所以用 node 直接尝试 TCP 连接。上面的 port_busy 已确认启动前端口空闲，故此刻能连上
# 的就是我们刚起的这个进程；同时每轮仍检查 SPID 存活，避免子进程秒退后连到别的东西。
ready=0
for _ in $(seq 1 120); do
  if ! kill -0 "$SPID" 2>/dev/null; then break; fi
  if port_busy; then ready=1; break; fi
  sleep 0.5
done
if [ "$ready" != "1" ]; then
  echo "RD_SERVE_FAIL not_ready port=$PORT（见 $HOTLOG）"
  tail -5 "$HOTLOG" 2>/dev/null | sed 's/^/    /'
  exit 5
fi

echo "RD_SERVE_OK pid=$SPID port=$PORT world=$WORLD gm=$GM traffic=$TRAFFIC log=$HOTLOG"
node "$HERE/rd-pinpos.mjs" --world "$WORLD" --report --map "$PIN_MAP" --x "$PIN_X" --y "$PIN_Y" ${RD_ROLE:+--role "$RD_ROLE"} || true
exit 0
