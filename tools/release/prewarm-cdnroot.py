#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""生成发布用 cdnroot 快照：复制预热缓存 + 补齐 config 链缺失文件。

默认从 /workspace/.tmp/cdnroot（139MB、1494 个 remote_res 文件）复制到
/workspace/.tmp/release-v01/cdnroot，写 remote_data/config.ver，
再按 config.94730.json 的 hash 清单补齐缺失 .bin（回源官方 CDN，仅构建期使用）。
"""
import argparse
import json
import shutil
import sys
import time
import urllib.request
from pathlib import Path

HOSTS = ('https://bsy2.highgame.com.cn/azeroth_res', 'https://cdn.highgame.com.cn/azeroth_res')
UA = 'Mozilla/5.0 (Linux; Android 13)'


def fetch(url: str, dest: Path, retries: int = 3) -> int:
    dest.parent.mkdir(parents=True, exist_ok=True)
    tmp = dest.with_suffix(dest.suffix + '.part')
    last = None
    for i in range(retries):
        try:
            req = urllib.request.Request(url, headers={'User-Agent': UA})
            with urllib.request.urlopen(req, timeout=60) as r, open(tmp, 'wb') as f:
                shutil.copyfileobj(r, f, 1 << 20)
            if tmp.stat().st_size == 0:
                raise IOError('empty response')
            tmp.replace(dest)
            return dest.stat().st_size
        except Exception as e:
            last = e
            if tmp.exists():
                tmp.unlink()
            time.sleep(0.8 * (i + 1))
    raise SystemExit('fetch failed %s: %s' % (url, last))


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument('--src', default='/workspace/.tmp/cdnroot')
    ap.add_argument('--out', default='/workspace/.tmp/release-v01/cdnroot')
    ap.add_argument('--ver', default='94730')
    ap.add_argument('--no-fetch', action='store_true')
    a = ap.parse_args()

    src = Path(a.src)
    out = Path(a.out)
    if not src.is_dir():
        raise SystemExit('[FAIL] 源缓存不存在：%s' % src)
    out.mkdir(parents=True, exist_ok=True)
    shutil.copytree(src, out, dirs_exist_ok=True)

    (out / 'remote_data').mkdir(parents=True, exist_ok=True)
    (out / 'remote_data' / 'config.ver').write_text(a.ver, encoding='utf-8')

    map_file = out / 'remote_data' / ('config.%s.json' % a.ver)
    if not map_file.is_file():
        if a.no_fetch:
            raise SystemExit('[FAIL] 缺少 %s 且 --no-fetch' % map_file)
        for host in HOSTS:
            try:
                fetch(host + '/remote_data/config.%s.json' % a.ver, map_file)
                break
            except SystemExit:
                continue
        if not map_file.is_file():
            raise SystemExit('[FAIL] 无法获取 config.%s.json' % a.ver)

    mapping = json.loads(map_file.read_text(encoding='utf-8'))
    fetched = []
    for key, h in sorted(mapping.items()):
        p = out / 'remote_data' / 'config' / (str(h) + '.bin')
        if p.is_file() and p.stat().st_size > 100000:
            continue
        if a.no_fetch:
            raise SystemExit('[FAIL] 缺少 %s.bin 且 --no-fetch' % h)
        for host in HOSTS:
            try:
                size = fetch(host + '/remote_data/config/' + str(h) + '.bin', p)
                fetched.append((str(h), size))
                break
            except SystemExit:
                continue
        if not p.is_file():
            raise SystemExit('[FAIL] 无法获取 %s.bin' % h)

    total = sum(p.stat().st_size for p in out.rglob('*') if p.is_file())
    print('PREWARM_OK out=%s files=%d bytes=%.1fMB fetched=%s' % (
        out, sum(1 for p in out.rglob('*') if p.is_file()), total / 1e6, fetched))
    return 0


if __name__ == '__main__':
    sys.exit(main())
