#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""校验 cdnroot 快照能否离线自洽（不依赖回源外网）。

检查项：
  1. remote_data/config.ver == 配置版本（默认 94730）
  2. remote_data/config.<ver>.json 可解析，且每个 hash 对应的 .bin 存在、非空、magic 合法
  3. 必需 key（config/config）在映射里
  4. remote_res/ 文件数、总字节达到阈值，且无 0 字节文件
"""
import argparse
import json
import os
import sys
from pathlib import Path


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument('--root', required=True)
    ap.add_argument('--ver', default='94730')
    ap.add_argument('--min-res-files', type=int, default=1000)
    ap.add_argument('--min-res-bytes', type=int, default=60 * 1024 * 1024)
    ap.add_argument('--json', action='store_true')
    a = ap.parse_args()

    root = Path(a.root)
    errs = []
    warns = []

    def need(cond, msg):
        if not cond:
            errs.append(msg)

    if not root.is_dir():
        print('CDNROOT_FAIL root missing: %s' % root)
        return 1

    ver_file = root / 'remote_data' / 'config.ver'
    need(ver_file.is_file(), 'missing remote_data/config.ver')
    if ver_file.is_file():
        got = ver_file.read_text(encoding='utf-8', errors='replace').strip()
        need(got == a.ver, 'config.ver=%r != %r' % (got, a.ver))

    map_file = root / 'remote_data' / ('config.%s.json' % a.ver)
    need(map_file.is_file(), 'missing remote_data/config.%s.json' % a.ver)
    mapping = {}
    if map_file.is_file():
        try:
            mapping = json.loads(map_file.read_text(encoding='utf-8'))
        except Exception as e:
            errs.append('config.%s.json parse error: %s' % (a.ver, e))

    need('config/config' in mapping, 'missing map key config/config')
    for key, h in sorted(mapping.items()):
        p = root / 'remote_data' / 'config' / (str(h) + '.bin')
        if not p.is_file():
            errs.append('missing bin for %s: %s.bin' % (key, h))
            continue
        size = p.stat().st_size
        if size < 100000:
            errs.append('bin too small for %s: %d bytes' % (key, size))
        head = p.open('rb').read(8)
        if head[:2] != b'PK' and not head.startswith(b'tobenumb'):
            errs.append('bad magic for %s: %r' % (key, head))

    res = root / 'remote_res'
    n = 0
    total = 0
    zero = 0
    if not res.is_dir():
        errs.append('missing remote_res/')
    else:
        for dp, _, fs in os.walk(res):
            for f in fs:
                p = Path(dp) / f
                if not p.is_file():
                    continue
                s = p.stat().st_size
                n += 1
                total += s
                if s == 0:
                    zero += 1
    need(n >= a.min_res_files, 'remote_res files %d < %d' % (n, a.min_res_files))
    need(total >= a.min_res_bytes, 'remote_res bytes %.1fMB < %.1fMB' % (total / 1e6, a.min_res_bytes / 1e6))
    need(zero == 0, 'remote_res zero-byte files: %d' % zero)

    info = {'root': str(root), 'ver': a.ver, 'map_keys': sorted(mapping), 'res_files': n,
            'res_bytes': total, 'zero': zero, 'errors': errs}
    if a.json:
        print(json.dumps(info, ensure_ascii=False))
    if errs:
        print('CDNROOT_FAIL')
        for e in errs:
            print(' -', e)
        for w in warns:
            print(' ! ', w)
        return 1
    print('CDNROOT_OK ver=%s map=%d res_files=%d res_bytes=%.1fMB total=%.1fMB' % (
        a.ver, len(mapping), n, total / 1e6, (total + sum(p.stat().st_size for p in (root / 'remote_data' / 'config').glob('*.bin'))) / 1e6))
    return 0


if __name__ == '__main__':
    sys.exit(main())
