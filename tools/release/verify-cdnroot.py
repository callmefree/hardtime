#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""校验 cdnroot 快照能否离线自洽（不依赖回源外网）。

检查项：
  1. remote_data/config.ver == 配置版本（默认 94730）
  2. remote_data/config.<ver>.json 可解析，且每个 hash 对应的 .bin 存在、非空、magic 合法
  3. 必需 key（config/config）在映射里
  4. remote_res/ 文件数、总字节达到阈值，且无 0 字节文件
  5. 表内 iconId 覆盖率 >= 95%（硬门禁）：按客户端 DownLoadUtils.getImgUrl 的
     images/<子目录>/<值>.png 规则，校验 EquipsData.iconId / ItemData.iconId（物品图标）
     在快照里是否齐备；skillicon/monsterhead/npchead/bufficon/talenticon 另设兜底：
     目录不得缺失或近乎为空（<5% 判失败），不足 95% 只告警——这些类别官方 CDN 本身
     就缺一部分图（见 b18c missing-upstream.tsv），不能据此判发布失败。
     18C 之前 107/5965 也能过门禁，是线上「物品图标全 404」的漏检点。
"""
import argparse
import json
import os
import sys
from pathlib import Path

SEP = chr(96)

# (配置表, 列, remote_res 下的子目录, 是否硬门禁)
ICON_SOURCES = (
    ('EquipsData.txt', 'iconId', 'images/itemicon', True),
    ('ItemData.txt', 'iconId', 'images/itemicon', True),
    ('SkillData.txt', 'skillImg', 'images/skillicon', False),
    ('MonsterData.txt', 'monsteHead', 'images/monsterhead', False),
    ('NpcData.txt', 'npcHead', 'images/npchead', False),
    ('BuffData.txt', 'icon', 'images/bufficon', False),
    ('TBCTalentData.txt', 'iconId', 'images/talenticon', False),
    ('VocationTalentData.txt', 'iconId', 'images/talenticon', False),
)


def read_col(cfg_dir, table, column):
    path = Path(cfg_dir) / table
    if not path.is_file():
        return None
    vals = set()
    with path.open(encoding='utf-8', errors='replace') as fh:
        header = fh.readline().rstrip('\n').split(SEP)
        if column not in header:
            return None
        idx = header.index(column)
        for line in fh:
            parts = line.rstrip('\n').split(SEP)
            if len(parts) <= idx:
                continue
            v = parts[idx].strip()
            if v and v != 'string':
                vals.add(v)
    return vals


def collect(cfg_dir, warns):
    """返回 {relpath: {'hard': bool, 'src': set()}}。"""
    expected = {}
    for table, column, sub, hard in ICON_SOURCES:
        vals = read_col(cfg_dir, table, column)
        if vals is None:
            warns.append('icon coverage: 跳过 %s.%s（表/列不存在）' % (table, column))
            continue
        for v in vals:
            if '/' in v or '\\' in v:
                warns.append('icon coverage: 跳过脏值 %s.%s=%r（官方 CDN 同样 404）' % (table, column, v))
                continue
            rel = '%s/%s.png' % (sub, v)
            slot = expected.setdefault(rel, {'hard': False, 'src': set()})
            slot['hard'] = slot['hard'] or hard
            slot['src'].add('%s.%s' % (table, column))
    return expected


def check_icons(root, cfg_dir, ap, errs, warns):
    res = Path(root) / 'remote_res'
    expected = collect(cfg_dir, warns)
    if not expected:
        errs.append('icon coverage: 无可比对图标期望值（--cfg-dir=%s）' % cfg_dir)
        return {'expected': 0, 'present': 0, 'coverage': None, 'per_dir': {}, 'missing_sample': []}

    per_dir = {}
    missing = []
    hard_total = hard_present = 0
    for rel, slot in expected.items():
        d = rel.rsplit('/', 1)[0]
        bucket = per_dir.setdefault(d, {'expected': 0, 'present': 0, 'hard': slot['hard']})
        bucket['expected'] += 1
        ok = (res / rel).is_file()
        if ok:
            bucket['present'] += 1
        else:
            missing.append(rel)
        if slot['hard']:
            hard_total += 1
            if ok:
                hard_present += 1

    hard_ratio = hard_present / float(hard_total) if hard_total else 1.0
    missing.sort()
    if hard_ratio < ap.min_icon_coverage:
        errs.append('iconId 覆盖率 %.1f%% (%d/%d) < %.1f%%: 例 %s' % (
            hard_ratio * 100, hard_present, hard_total, ap.min_icon_coverage * 100, ', '.join(missing[:5])))

    for d, b in sorted(per_dir.items()):
        ratio = b['present'] / float(b['expected']) if b['expected'] else 1.0
        if ratio < ap.min_aux_coverage:
            errs.append('%s 覆盖率 %.1f%% (%d/%d) < 兜底 %.0f%%（疑似整目录缺失）' % (
                d, ratio * 100, b['present'], b['expected'], ap.min_aux_coverage * 100))
        elif not b['hard'] and ratio < ap.min_icon_coverage:
            warns.append('%s 覆盖率 %.1f%% (%d/%d)，低于 %.0f%%（官方 CDN 本身缺图，见 missing-upstream.tsv）' % (
                d, ratio * 100, b['present'], b['expected'], ap.min_icon_coverage * 100))

    total = len(expected)
    present = total - len(missing)
    return {'expected': total, 'present': present, 'coverage': present / float(total),
            'hard_expected': hard_total, 'hard_present': hard_present, 'hard_coverage': hard_ratio,
            'per_dir': per_dir, 'missing_sample': missing[:20]}


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument('--root', required=True)
    ap.add_argument('--ver', default='94730')
    ap.add_argument('--min-res-files', type=int, default=1000)
    ap.add_argument('--min-res-bytes', type=int, default=60 * 1024 * 1024)
    ap.add_argument('--cfg-dir', default=None,
                    help='服务端配置表目录（默认 <repo>/server/data/config）')
    ap.add_argument('--min-icon-coverage', type=float, default=0.95,
                    help='表内 iconId（EquipsData/ItemData）覆盖率硬门禁')
    ap.add_argument('--min-aux-coverage', type=float, default=0.05,
                    help='其余图标类别兜底阈值（防整目录缺失）')
    ap.add_argument('--no-icon-check', action='store_true')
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

    cfg_dir = a.cfg_dir or str(Path(__file__).resolve().parents[2] / 'server' / 'data' / 'config')
    icons = {'expected': 0, 'present': 0, 'coverage': None, 'per_dir': {}, 'missing_sample': []}
    if not a.no_icon_check:
        icons = check_icons(root, cfg_dir, a, errs, warns)

    info = {'root': str(root), 'ver': a.ver, 'map_keys': sorted(mapping), 'res_files': n,
            'res_bytes': total, 'zero': zero, 'cfg_dir': cfg_dir, 'icons': icons,
            'errors': errs, 'warnings': warns}
    if a.json:
        print(json.dumps(info, ensure_ascii=False))
    if errs:
        print('CDNROOT_FAIL')
        for e in errs:
            print(' -', e)
        for w in warns:
            print(' ! ', w)
        return 1
    cov = ('iconId_coverage=%.1f%% (%d/%d)' % (icons['hard_coverage'] * 100,
                                                icons['hard_present'], icons['hard_expected'])) \
        if icons['expected'] else 'iconId_coverage=skipped'
    print('CDNROOT_OK ver=%s map=%d res_files=%d res_bytes=%.1fMB %s total=%.1fMB' % (
        a.ver, len(mapping), n, total / 1e6, cov,
        (total + sum(p.stat().st_size for p in (root / 'remote_data' / 'config').glob('*.bin'))) / 1e6))
    for w in warns:
        print(' ! ', w)
    return 0


if __name__ == '__main__':
    sys.exit(main())