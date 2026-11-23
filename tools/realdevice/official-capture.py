#!/usr/bin/env python3
"""官服 TCP 层只读抓包中继（容器侧落地，第 276 轮）。

为什么不继续走 JS 打点：官服登录瞬间会下发 1,279,834 B 的大帧，按 「每 chunk 一行 logcat」
打点需要 2000+ 行/帧且高频重发，logcat 直接丢行（实测同一 seq 只留 2/2134 chunk），
大帧永远拼不全。改在 TCP 层录制：设备 /system/etc/hosts 把网关域名指向宿主，
宿主 tcp-relay.py 转到容器 18866，本脚本再连真实网关并原样记账。

用法（容器内）：
  python3 tools/realdevice/official-capture.py --listen 18866 \
      --target 122.51.164.117:8866 --out /workspace/.tmp/ofcap
产物：<out>/<ts>_<idx>/{c2s.bin,s2c.bin,timeline.jsonl,meta.json}
  timeline.jsonl 每行 {"t":<epoch_ms>,"dir":"c2s|s2c","off":<字节偏移>,"len":<本次读到的字节数>}
"""
import argparse
import json
import os
import socket
import threading
import time

def now_ms():
    return int(time.time() * 1000)

def pipe(src, dst, path, tl, meta, lock, idx):
    off = 0
    with open(path, 'wb') as f:
        while True:
            try:
                d = src.recv(262144)
            except Exception:
                break
            if not d:
                break
            f.write(d)
            f.flush()
            with lock:
                tl.write(json.dumps({'t': now_ms(), 'dir': idx, 'off': off, 'len': len(d)}) + '\n')
                tl.flush()
            off += len(d)
            try:
                dst.sendall(d)
            except Exception:
                break
    try:
        dst.shutdown(socket.SHUT_WR)
    except Exception:
        pass

def handle(client, addr, target, out, n):
    ts = time.strftime('%Y%m%d-%H%M%S')
    d = os.path.join(out, '%s_%02d' % (ts, n))
    os.makedirs(d, exist_ok=True)
    try:
        up = socket.create_connection(target, timeout=8)
        up.setsockopt(socket.IPPROTO_TCP, socket.TCP_NODELAY, 1)
        client.setsockopt(socket.IPPROTO_TCP, socket.TCP_NODELAY, 1)
    except Exception as e:
        print('[cap] upstream fail %s: %s' % (target, e), flush=True)
        try:
            client.close()
        except Exception:
            pass
        return
    meta = {'conn': n, 'peer': '%s:%s' % addr, 'target': '%s:%s' % target, 'startedAt': now_ms()}
    with open(os.path.join(d, 'meta.json'), 'w') as f:
        json.dump(meta, f)
    tl = open(os.path.join(d, 'timeline.jsonl'), 'w')
    lock = threading.Lock()
    print('[cap] conn %02d %s:%s -> %s:%s  dir=%s' % ((n,) + addr + target + (d,)), flush=True)
    t1 = threading.Thread(target=pipe, args=(client, up, os.path.join(d, 'c2s.bin'), tl, meta, lock, 'c2s'), daemon=True)
    t2 = threading.Thread(target=pipe, args=(up, client, os.path.join(d, 's2c.bin'), tl, meta, lock, 's2c'), daemon=True)
    t1.start(); t2.start(); t1.join(); t2.join()
    try:
        tl.close()
        client.close(); up.close()
    except Exception:
        pass
    print('[cap] conn %02d closed c2s=%dB s2c=%dB' % (
        n, os.path.getsize(os.path.join(d, 'c2s.bin')), os.path.getsize(os.path.join(d, 's2c.bin'))), flush=True)

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--listen', type=int, default=18866)
    ap.add_argument('--target', default='122.51.164.117:8866')
    ap.add_argument('--out', default='/workspace/.tmp/ofcap')
    a = ap.parse_args()
    host, port = a.target.rsplit(':', 1)
    target = (host, int(port))
    os.makedirs(a.out, exist_ok=True)
    srv = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    srv.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
    srv.bind(('0.0.0.0', a.listen))
    srv.listen(64)
    print('[cap] listening 0.0.0.0:%d -> %s:%d out=%s' % (a.listen, target[0], target[1], a.out), flush=True)
    n = 0
    while True:
        c, addr = srv.accept()
        n += 1
        threading.Thread(target=handle, args=(c, addr, target, a.out, n), daemon=True).start()

if __name__ == '__main__':
    main()
