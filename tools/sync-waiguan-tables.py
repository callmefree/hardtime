#!/usr/bin/env python3
"""sync-waiguan-tables.py —— 把 v115 外观主表（6 张）+ 升级/幻化子表（2 张）及关联道具补齐到 server/data/config/。

背景
----
`server/data/` 整体在 .gitignore 里（配置层是本地运行产物），所以：
  1. 六张外观主表按列名投影追加 v115 缺失行（保留我方表头、行尾风格与存量行逐字节不变，
     不破坏 server/src/modules/bag_equip/waiguan.ts 的 SPECS 固定列下标）：
       TouXiangData      90 -> 104（+14；v115 多 group 列，按列名丢弃）
       ChengHaoData     122 -> 157（+35；v115 多 group 列）
       PiFuData          81 ->  99（+18；v115 多 group 列）
       TouXiangKuangData  6 ->  11（+5 ；v115 多 ignore 列）
       ChatQiPaoData      5 ->  10（+5）
       SkillEffectData   11 ->  18（+7 ；v115 多 effOffset/pet 列）
  2. 两张有增量的升级/幻化子表按列名投影追加 v115 缺失行：
       ChengHaoUplvData  49 ->  53（+4）
       PiFuAdvenData    341 -> 434（+93）
     （TouXiangUplvData 80、TouXiangKuangUplvData 2、ChatQiPaoUplvData 2 已与 v115 等行，不改。）
  3. `ItemData.txt` 仅追加上述新增行 `itemid` / `ConsMate` 实际引用的缺失 `I*` 道具（3651 -> 3727，+76），
     存量 3651 行一个字节不改。

用法
----
    # 1) 提取 v115 缓存表（若尚未提取）
    python3 tools/extract-cache-tables.py \\
        backups/official-full-20261123/files/gamecaches/17954311104472.bin \\
        /workspace/.tmp/r319/v115-tables

    # 2) 试跑
    python3 tools/sync-waiguan-tables.py --src /workspace/.tmp/r319/v115-tables --dry-run

    # 3) 落盘 + 刷新 fit-report.json
    python3 tools/sync-waiguan-tables.py --src /workspace/.tmp/r319/v115-tables
    python3 tools/fit-config.py

    # 4) 校验（不写盘，断言 8 张表与关联 ItemData 已补齐 v115 缺失项）
    python3 tools/sync-waiguan-tables.py --src /workspace/.tmp/r319/v115-tables --verify
"""
import argparse
import hashlib
import os
import re

BT = chr(96)

WAIGUAN_TABLES = (
    'TouXiangData',
    'ChengHaoData',
    'PiFuData',
    'TouXiangKuangData',
    'ChatQiPaoData',
    'SkillEffectData',
    'ChengHaoUplvData',
    'PiFuAdvenData',
)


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
    """按出现序把列名映射到 v115 下标；同名多列各自独立，不复用。"""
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
    unmapped = [our_head[i] for i, j in enumerate(colmap) if j < 0]
    dropped = [h for h in off_head if h not in our_head]
    out = []
    for line in data_rows(off_lines):
        cols = line.split(BT)
        if not cols or not cols[0].strip():
            continue
        out.append(BT.join(cols[j] if 0 <= j < len(cols) else '' for j in colmap))
    return out, dropped, unmapped


def collect_referenced_items(rows, head):
    """提取 itemid / ConsMate 引用的 I* 道具 ID（保持出现序去重）。"""
    idxs = [head.index(c) for c in ('itemid', 'ConsMate') if c in head]
    seen = set()
    ordered = []
    for line in rows:
        cols = line.split(BT)
        for idx in idxs:
            raw = cols[idx] if idx < len(cols) else ''
            for tok in re.split(r'[,;|]', raw):
                tid = tok.strip().split(':')[0].split('*')[0]
                if re.match(r'^I[0-9A-Za-z_]+$', tid) and tid not in seen:
                    seen.add(tid)
                    ordered.append(tid)
    return ordered


def sync_table(name, src_dir, dst_dir, dry_run, verify):
    src = os.path.join(src_dir, name + '.txt')
    dst = os.path.join(dst_dir, name + '.txt')
    if not os.path.exists(src):
        raise SystemExit('[FAIL] %s: v115 源表不存在：%s' % (name, src))
    if not os.path.exists(dst):
        raise SystemExit('[FAIL] %s: 本地表不存在（本脚本只补行，不造表）：%s' % (name, dst))

    off_lines, _, _ = read_lines(src)
    our_lines, our_eol, our_trailing = read_lines(dst)
    if len(off_lines) < 3 or len(our_lines) < 3:
        raise SystemExit('[FAIL] %s: 表太短，拒绝处理' % name)

    our_head = our_lines[0].split(BT)
    projected, dropped, unmapped = project_rows(off_lines, our_head)
    cur_rows = data_rows(our_lines)
    our_ids = {line.split(BT)[0] for line in cur_rows}
    to_add = [line for line in projected if line.split(BT)[0] not in our_ids]

    if verify:
        if to_add:
            raise SystemExit('[FAIL] %s: 仍缺 %d 行（当前 %d 行，缺如 %s）' % (
                name, len(to_add), len(cur_rows), to_add[0].split(BT)[0]))
        cur_by_id = {line.split(BT)[0]: line for line in cur_rows}
        off_by_id = {line.split(BT)[0]: line for line in projected}
        for k, v in off_by_id.items():
            if k not in cur_by_id:
                raise SystemExit('[FAIL] %s: 缺行 %s' % (name, k))
        return cur_rows, our_head, collect_referenced_items(cur_rows, our_head)

    before = len(cur_rows)
    md5_before = md5_of(dst)
    if not dry_run and to_add:
        write_lines(dst, our_lines + to_add, our_eol, our_trailing)
        after_lines, _, _ = read_lines(dst)
        after_rows = data_rows(after_lines)
        assert after_rows[:before] == cur_rows, '%s: 存量行被改动，拒绝' % name
        assert len(after_rows) == before + len(to_add), '%s: 行数校验失败' % name

    print('=== %s' % name)
    print('  行数      %d -> %d（新增 %d）' % (before, before + len(to_add), len(to_add)))
    if dropped:
        print('  v115 有/本地无的列（丢弃）：%s' % ', '.join(dropped))
    if unmapped:
        print('  本地有/v115 无的列（留空）：%s' % ', '.join(unmapped))
    print('  md5       前 %s' % md5_before)
    if not dry_run:
        print('            后 %s' % md5_of(dst))
    print()
    return to_add, our_head, collect_referenced_items(to_add, our_head)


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
    projected, _, _ = project_rows(off_lines, our_head)
    off_projected = {line.split(BT)[0]: line for line in projected}

    cur_rows = data_rows(our_lines)
    our_ids = {line.split(BT)[0] for line in cur_rows}
    missing_refs = [tid for tid in ref_ids if tid not in our_ids]
    missing_in_v115 = [tid for tid in missing_refs if tid not in off_projected]
    if missing_in_v115:
        raise SystemExit('[FAIL] ItemData: v115 自身缺少引用道具：%s' % ', '.join(missing_in_v115))

    to_add = [off_projected[tid] for tid in missing_refs]

    if verify:
        if to_add:
            raise SystemExit('[FAIL] ItemData: 缺少 %d 个引用道具（首个：%s）' % (
                len(to_add), to_add[0].split(BT)[0]))
        return 0

    before = len(cur_rows)
    md5_before = md5_of(dst)
    if not dry_run and to_add:
        write_lines(dst, our_lines + to_add, our_eol, our_trailing)
        after_lines, _, _ = read_lines(dst)
        after_rows = data_rows(after_lines)
        assert after_rows[:before] == cur_rows, 'ItemData: 存量行被改动，拒绝'
        assert len(after_rows) == before + len(to_add), 'ItemData: 行数校验失败'

    print('=== ItemData (仅补外观新增行引用缺失项)')
    print('  行数      %d -> %d（新增 %d）' % (before, before + len(to_add), len(to_add)))
    print('  md5       前 %s' % md5_before)
    if not dry_run:
        print('            后 %s' % md5_of(dst))
    print()
    return len(to_add)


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

    all_refs = []
    seen = set()
    total_added = 0
    for name in WAIGUAN_TABLES:
        added_rows, _, refs = sync_table(name, a.src, a.dst, a.dry_run, a.verify)
        total_added += len(added_rows) if not a.verify else 0
        for tid in refs:
            if tid not in seen:
                seen.add(tid)
                all_refs.append(tid)

    # 排除既有占位符（如 CHID0056/0998/0999 的 I9999999）——仅在 --verify 模式下跳过已知哨兵
    if a.verify:
        all_refs = [tid for tid in all_refs if tid != 'I9999999']

    item_added = sync_referenced_items(a.src, a.dst, all_refs, a.dry_run, a.verify)

    if a.verify:
        print('VERIFY_WAIGUAN_OK tables=%d refs=%d' % (len(WAIGUAN_TABLES), len(all_refs)))
    elif a.dry_run:
        print('DRY-RUN 完成（拟新增外观行 %d / 道具行 %d），未写盘。' % (total_added, item_added))
    else:
        print('SYNC_WAIGUAN_OK added_rows=%d added_items=%d' % (total_added, item_added))


if __name__ == '__main__':
    main()
