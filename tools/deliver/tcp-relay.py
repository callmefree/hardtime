#!/usr/bin/env python3
"""宿主侧 TCP 中继（第 258 轮入库；原实现只在宿主 /tmp/relay9100.py、/tmp/relay9200.py，
仓库里没有副本 —— 换机器/清 /tmp 后「手机连不上本地服」无法复现）。

为什么需要它：dsh 容器在 bridge 网络里（172.27.0.2），手机按 IP 直连的是宿主 192.168.1.36，
宿主的 LAN 端口没有进程监听。本脚本在宿主上把 9100/9200 转发进容器。

用法（在宿主 192.168.1.36 上执行，容器内跑不了）：
  python3 tools/deliver/tcp-relay.py --listen 9200 --target 172.27.0.2:9200
  python3 tools/deliver/tcp-relay.py --listen 9100,9200 --target 172.27.0.2:9100   # 同前缀端口
  python3 tools/deliver/tcp-relay.py --listen 9100 --target 172.27.0.2:9100 --listen 9200 --target 172.27.0.2:9200

退出码：0 正常；2 参数错。
"""
import argparse
import socket
import sys
import threading


def pipe(a, b):
    try:
        while True:
            d = a.recv(65536)
            if not d:
                break
            b.sendall(d)
    except Exception:
        pass
    try:
        b.shutdown(socket.SHUT_WR)
    except Exception:
        pass


def handle(client, target):
    try:
        upstream = socket.create_connection(target, timeout=5)
    except Exception:
        client.close()
        return
    threading.Thread(target=pipe, args=(client, upstream), daemon=True).start()
    threading.Thread(target=pipe, args=(upstream, client), daemon=True).start()


def serve(listen_port, target):
    s = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    s.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
    s.bind(("0.0.0.0", listen_port))
    s.listen(128)
    print("tcp-relay listening 0.0.0.0:%d -> %s:%d" % (listen_port, target[0], target[1]), flush=True)
    while True:
        c, _ = s.accept()
        threading.Thread(target=handle, args=(c, target), daemon=True).start()


def main():
    ap = argparse.ArgumentParser(description="宿主侧 TCP 中继（容器端口转发给 LAN）")
    ap.add_argument("--listen", action="append", required=True, help="监听端口，可重复或逗号分隔")
    ap.add_argument("--target", action="append", required=True, help="容器目标 host:port，可重复（与 --listen 一一对应）")
    a = ap.parse_args()
    ports, targets = [], []
    for item in a.listen:
        ports += [int(x) for x in item.split(",") if x.strip()]
    for item in a.target:
        host, _, port = item.rpartition(":")
        if not host:
            print("bad --target %r (want host:port)" % item, file=sys.stderr)
            return 2
        targets.append((host, int(port)))
    if len(targets) == 1 and len(ports) > 1:
        targets = targets * len(ports)
    if len(ports) != len(targets):
        print("--listen 与 --target 数量不匹配 (%d vs %d)" % (len(ports), len(targets)), file=sys.stderr)
        return 2
    for i in range(1, len(ports)):
        threading.Thread(target=serve, args=(ports[i], targets[i]), daemon=True).start()
    serve(ports[0], targets[0])
    return 0


if __name__ == "__main__":
    sys.exit(main())
