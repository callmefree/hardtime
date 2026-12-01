#!/usr/bin/env python3
"""sync-huanhua-tables.py —— 把 r316 Stage 3 需要的全身幻化表与关联道具从 v115 bin 同步到 server/data/config/。

背景
----
`server/data/` 整体在 .gitignore 里（配置层是本地运行产物），所以：
  1. `SpecialHuanhuaData.txt` 从 12 行同步为 v115 完整的 14 行（补齐 1000112 神龙尊者、1000113 魂蔷薇，
     并同步 1000106/1000107/1000110/1000111 的 vocation 职业放宽）；
  2. `ItemData.txt` 仅补充上述 14 行实际引用的缺失道具（I0140213 神龙尊者、I0140214 魂蔷薇），
     **不整表同步 ItemData**（遵守 r316 红线，存量 3649 行一个字节不改）。

用法
----
    # 1) 提取 v115 缓存表（若尚未提取）
    python3 tools/extract-cache-tables.py \\
        backups/official-full-20261123/files/gamecaches/17954311104472.bin \\
        /workspace/.tmp/v115-tables

    # 2) 试跑
    python3 tools/sync-huanhua-tables.py --src /workspace/.tmp/v115-tables --dry-run

    # 3) 落盘
    python3 tools/sync-huanhua-tables.py --src /workspace/.tmp/v115-tables

    # 4) 校验（不写盘，断言 SpecialHuanhuaData 与关联 ItemData 已对齐 v115）
    python3 tools/sync-huanhua-tables.py --src /workspace/.tmp/v115-tables --verify
"""
import argparse
import hashlib
import os
import re

BT = chr(96)


def read_lines(path):
    """按 CRLF/LF 原样切行，保留行尾风格与末尾换行标记。"""
    with open(path, 'rb') as f:
        buf = f.read()
    text = buf.decode('utf-8')
    eol = '\r\n' if '\r\n' in text else '\n'
    trailing = text.endswith('\n')
    lines = text.replace('\r\n', '\n').split('\n')
    if trailing and lines and lines[-1] == '':
        lines.pop()
    return lines, eol, trailing


def write_lines(path, lines, eol, trailing):
    body = eol.join(lines) + (eol if trailing else '')
    with open(path, 'wb') as f:
        f.write(body.encode('utf-8'))


def name_resolver(head):
    """按出现序把列名映射到 v115 下标。"""
    used = set()

    def resolve(name):
        for i, h in enumerate(head):
            if h != name or i in used:
                continue
            used.add(i)
            return i
        return -1

    return resolve


def md5_of(path):
    with open(path, 'rb') as f:
        return hashlib.md5(f.read()).hexdigest()


def data_rows(lines):
    return [l for l in lines[2:] if l.strip()]


def project_rows(off_lines, our_head):
    off_head = off_lines[0].split(BT)
    resolve = name_resolver(off_head)
    colmap = [resolve(h) for h in our_head]
    out = []
    for line in data_rows(off_lines):
        cols = line.split(BT)
        if not cols or not cols[0].strip():
            continue
        out.append(BT.join(cols[j] if 0 <= j < len(cols) else '' for j in colmap))
    return out


def collect_referenced_items(special_lines, head):
    """提取 SpecialHuanhuaData 引用的 itemId / showEquipId / tempIds（保持出现序去重）。"""
    idxs = [head.index(c) for c in ('itemId', 'showEquipId', 'tempIds') if c in head]
    seen = set()
    ordered = []
    for line in data_rows(special_lines):
        cols = line.split(BT)
        for idx in idxs:
            raw = cols[idx] if idx < len(cols) else ''
            for tok in re.split(r'[,;|]', raw):
                tid = tok.strip()
                if tid and tid not in seen:
                    seen.add(tid)
                    ordered.append(tid)
    return ordered


def sync_special_huanhua(src_dir, dst_dir, dry_run, verify):
    src = os.path.join(src_dir, 'SpecialHuanhuaData.txt')
    dst = os.path.join(dst_dir, 'SpecialHuanhuaData.txt')
    if not os.path.exists(src):
        raise SystemExit('[FAIL] SpecialHuanhuaData: v115 源表不存在：%s' % src)
    if not os.path.exists(dst):
        raise SystemExit('[FAIL] SpecialHuanhuaData: 本地表不存在：%s' % dst)

    off_lines, _, _ = read_lines(src)
    our_lines, our_eol, our_trailing = read_lines(dst)
    our_head = our_lines[0].split(BT)
    projected = project_rows(off_lines, our_head)
    cur_rows = data_rows(our_lines)

    if verify:
        if cur_rows != projected:
            raise SystemExit('[FAIL] SpecialHuanhuaData: 与 v115 不一致（当前 %d 行 vs 期望 %d 行）' % (
                len(cur_rows), len(projected)))
        return len(cur_rows), projected, our_head

    before = len(cur_rows)
    md5_before = md5_of(dst)
    if not dry_run and cur_rows != projected:
        write_lines(dst, our_lines[:2] + projected, our_eol, our_trailing)
        after_lines, _, _ = read_lines(dst)
        assert data_rows(after_lines) == projected, 'SpecialHuanhuaData: 写入后自检失败'

    print('=== SpecialHuanhuaData')
    print('  行数      %d -> %d' % (before, len(projected)))
    print('  md5       前 %s' % md5_before)
    if not dry_run:
        print('            后 %s' % md5_of(dst))
    print()
    return len(projected), projected, our_head


def sync_referenced_items(src_dir, dst_dir, ref_ids, dry_run, verify):
    src = os.path.join(src_dir, 'ItemData.txt')
    dst = os.path.join(dst_dir, 'ItemData.txt')
    if not os.path.exists(src):
        raise SystemExit('[FAIL] ItemData: v115 源表不存在：%s' % src)
    if not os.path.exists(dst):
        raise SystemExit('[FAIL] ItemData: 本地表不存在：%s' % dst)

    off_lines, _, _ = read_lines(src)
    our_lines, our_eol, our_trailing = read_lines(dst)
    our_head = our_lines[0].split(BT)
    off_projected = {line.split(BT)[0]: line for line in project_rows(off_lines, our_head)}

    missing_in_v115 = [tid for tid in ref_ids if tid not in off_projected]
    if missing_in_v115:
        raise SystemExit('[FAIL] ItemData: v115 自身缺少引用道具：%s' % ', '.join(missing_in_v115))

    cur_rows = data_rows(our_lines)
    our_ids = {line.split(BT)[0] for line in cur_rows}
    to_add = [off_projected[tid] for tid in ref_ids if tid not in our_ids]

    if verify:
        if to_add:
            raise SystemExit('[FAIL] ItemData: 缺少引用道具：%s' % ', '.join(
                l.split(BT)[0] for l in to_add))
        return

    before = len(cur_rows)
    md5_before = md5_of(dst)
    if not dry_run and to_add:
        write_lines(dst, our_lines + to_add, our_eol, our_trailing)
        after_lines, _, _ = read_lines(dst)
        after_rows = data_rows(after_lines)
        assert after_rows[:before] == cur_rows, 'ItemData: 存量行被改动，拒绝'
        assert len(after_rows) == before + len(to_add), 'ItemData: 行数校验失败'

    print('=== ItemData (仅补 SpecialHuanhuaData 引用缺失项)')
    print('  行数      %d -> %d（新增 %d：%s）' % (
        before, before + len(to_add), len(to_add),
        ', '.join(l.split(BT)[0] for l in to_add) or '无'))
    print('  md5       前 %s' % md5_before)
    if not dry_run:
        print('            后 %s' % md5_of(dst))
    print()


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--src', required=True, help='extract-cache-tables.py 的输出目录（含 v115 的 *.txt）')
    ap.add_argument('--dst', default=os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))),
                                                  'server', 'data', 'config'))
    ap.add_argument('--dry-run', action='store_true')
    ap.add_argument('--verify', action='store_true')
    a = ap.parse_args()

    if not os.path.isdir(a.src):
        raise SystemExit('[FAIL] --src 不是目录：%s' % a.src)

    print('src = %s' % a.src)
    print('dst = %s' % a.dst)
    print('mode= %s' % ('VERIFY' if a.verify else ('DRY-RUN' if a.dry_run else 'WRITE')))
    print()

    _, projected_special, special_head = sync_special_huanhua(a.src, a.dst, a.dry_run, a.verify)
    ref_ids = collect_referenced_items(['', ''] + projected_special, special_head)
    sync_referenced_items(a.src, a.dst, ref_ids, a.dry_run, a.verify)

    if a.verify:
        print('VERIFY_HUANHUA_OK rows=%d refs=%d' % (len(projected_special), len(ref_ids)))
    elif a.dry_run:
        print('DRY-RUN 完成，未写盘。')
    else:
        print('SYNC_HUANHUA_OK')


if __name__ == '__main__':
    main()
