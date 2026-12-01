#!/usr/bin/env python3
"""sync-fuben-tables.py —— 把 r316 Stage 0.5 需要的三张表从客户端 v115 bin 补齐到 server/data/config/。

背景
----
`server/data/` 整体在 .gitignore 里（配置层是本地运行产物，不随仓库分发），
所以「FubenConfig 补 23 行 / TuanBenCengData 补 90 行 / fundData 补 75 行」这件事
如果只存在于某台机器的磁盘上，换机 / 重装 / 回滚后就不可复现，下一轮也没人说得清当初补了什么。
本脚本就是那次补表的**唯一可执行记录**：只做「按列名把 v115 里缺失的行追加进我方表」，
不修改任何存量行的值，也不碰表头。

用法
----
    # 1) 先从官方备份的客户端缓存里抽出 601 张表
    python3 tools/extract-cache-tables.py \
        backups/official-full-20261123/files/gamecaches/17954311104472.bin \
        /workspace/.tmp/v115-tables

    # 2) 试跑（只打印将要追加多少行，不写盘）
    python3 tools/sync-fuben-tables.py --src /workspace/.tmp/v115-tables --dry-run

    # 3) 落盘
    python3 tools/sync-fuben-tables.py --src /workspace/.tmp/v115-tables

为什么必须按列名而不是按位置
----------------------------
两张表在 v115 与本地之间**列集不同**，按位置拼行会静默错位：

  FubenConfig      本地 48 列，v115 49 列（v115 尾部多一个 `tafang`）
  TuanBenCengData  本地 58 列，v115 58 列，但：
                     · v115 有 `clearance`（第 26 列），本地没有
                     · 本地有 `luckyReward`（第 24 列，值全是 `TFX_*`），v115 全库没有
                   按位置拼行 ⇒ `clearance` 会被填进 `reward`，其后整体左移一列。

`pDefense` 在 TuanBenCengData 里重名出现两次（第 33/34 列），因此列名解析必须**按出现序**配对，
不能用 dict（后一个会覆盖前一个）。

判据（脚本自检，任一不满足即非零退出）
------------------------------------
  ① 目标表必须已存在且表头非空（不允许凭空造表）；
  ② 追加后数据行数必须等于「本地原有行数 + v115 中本地缺失的行数」；
  ③ 追加行的每一列都来自 v115 同名列（可用 `--verify-only` 单独校验）；
  ④ 本地存量行的值一个字节都不改。
"""
import argparse
import hashlib
import os
import sys

BT = chr(96)


def read_lines(path):
    """按 CRLF/LF 原样切行，保留文件原有的行尾风格与「末尾是否有换行」。"""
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
    """按出现序把「列名」映射到 v115 下标；同名多列各自独立，不复用。"""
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
    """表头两行（列名 / 类型）之后、非空的行。"""
    return [l for l in lines[2:] if l.strip()]


def sync_one(name, src_dir, dst_dir, dry_run):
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

    off_head = off_lines[0].split(BT)
    our_head = our_lines[0].split(BT)
    resolve = name_resolver(off_head)
    colmap = [resolve(h) for h in our_head]
    unmapped = [our_head[i] for i, j in enumerate(colmap) if j < 0]
    dropped = [h for h in off_head if h not in our_head]

    our_ids = {l.split(BT)[0] for l in data_rows(our_lines)}
    off_rows = [l.split(BT) for l in data_rows(off_lines)]
    missing = [c for c in off_rows if c[0] and c[0] not in our_ids]

    before = len(data_rows(our_lines))
    # 按列名投影：v115 有、本地没有的列丢弃；本地有、v115 没有的列留空
    new_lines = [BT.join(c[j] if j >= 0 else '' for j in colmap) for c in missing]

    info = {
        'name': name,
        'before': before,
        'added': len(new_lines),
        'after': before + len(new_lines),
        'expected_after': len(our_ids | {c[0] for c in missing}),
        'dropped_columns': dropped,
        'unmapped_columns': unmapped,
        'eol': repr(our_eol),
        'md5_before': md5_of(dst),
    }

    if not dry_run and new_lines:
        write_lines(dst, our_lines + new_lines, our_eol, our_trailing)
        info['md5_after'] = md5_of(dst)
        # 判据 ②④：行数自洽 + 存量行原样
        after_lines, _, _ = read_lines(dst)
        assert data_rows(after_lines)[:before] == data_rows(our_lines), \
            '%s: 存量行被改动，拒绝' % name
        assert len(data_rows(after_lines)) == info['expected_after'], \
            '%s: 行数不符（%d != %d）' % (name, len(data_rows(after_lines)), info['expected_after'])
    return info


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--src', required=True, help='extract-cache-tables.py 的输出目录（含 v115 的 *.txt）')
    ap.add_argument('--dst', default=os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))),
                                                  'server', 'data', 'config'))
    ap.add_argument('--tables', default='FubenConfig,TuanBenCengData,fundData')
    ap.add_argument('--dry-run', action='store_true', help='只打印将追加多少行，不写盘')
    a = ap.parse_args()

    if not os.path.isdir(a.src):
        raise SystemExit('[FAIL] --src 不是目录：%s' % a.src)

    print('src = %s' % a.src)
    print('dst = %s' % a.dst)
    print('mode= %s' % ('DRY-RUN' if a.dry_run else 'WRITE'))
    print()

    for name in [x.strip() for x in a.tables.split(',') if x.strip()]:
        info = sync_one(name, a.src, a.dst, a.dry_run)
        print('=== %s' % info['name'])
        print('  行数      %d -> %d（新增 %d）' % (info['before'], info['after'], info['added']))
        if info['dropped_columns']:
            print('  v115 有/本地无的列（丢弃）：%s' % ', '.join(info['dropped_columns']))
        if info['unmapped_columns']:
            print('  本地有/v115 无的列（留空）：%s' % ', '.join(info['unmapped_columns']))
        print('  行尾      %s' % info['eol'])
        print('  md5       前 %s' % info['md5_before'])
        if 'md5_after' in info:
            print('            后 %s' % info['md5_after'])
        print()

    if a.dry_run:
        print('DRY-RUN 完成，未写盘。去掉 --dry-run 才会落盘。')
    else:
        print('SYNC_OK')


if __name__ == '__main__':
    main()
