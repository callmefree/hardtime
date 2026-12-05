#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""【已停用 · Batch 15B】不再由 deploy-fn36.sh 调用；根因见 docs/STATUS.md「15A Batch」：
「出生围殴致死」不是怪多 —— AGGRO_MAX_HOSTILE=2 + 减伤校准后 lv1 站 6 只怪 60 秒不掉血。
m1001 现按 35185a1 逻辑吃官方点位 + 出生点 7 格净空（SPAWN_CLEARANCE），本脚本仅留作历史记录。

v0.1 新手区修正：m1001 出生点 (50,29) 周围不再叠 5 只怪。

问题（2026-12-03 MuMu 实测）：旧 m1001 刷怪点最近 5 格、5 只同时仇恨，1 级新号
出生 2 秒内被围殴致死，复活后原地继续死，无法完成「打怪掉落」验收。
修正：只保留 2 只 1 级怪在 9 格外的两个方向，另 2 只移到 16~20 格；
      不再在出生点 7 格内放 4 级狼。

用法：python3 tools/release/patch-m1001-spawns.py [spawns.json]
"""
import json
import sys
from pathlib import Path

REPO = Path(__file__).resolve().parents[2]
DEFAULT = REPO / 'server' / 'data' / 'spawns.json'
M1001 = [
    {'tId': 'Mb1001003', 'x': 58, 'y': 33, 'respawnSec': 12},
    {'tId': 'Mb1101001', 'x': 42, 'y': 25, 'respawnSec': 12},
    {'tId': 'Mb1001003', 'x': 66, 'y': 42, 'respawnSec': 15},
    {'tId': 'Mb1001004', 'x': 34, 'y': 16, 'respawnSec': 15},
]


def main() -> int:
    path = Path(sys.argv[1]) if len(sys.argv) > 1 else DEFAULT
    data = json.loads(path.read_text(encoding='utf-8'))
    before = json.dumps(data.get('m1001'), ensure_ascii=False)
    data['m1001'] = M1001
    path.write_text(json.dumps(data, ensure_ascii=False, indent=2) + chr(10), encoding='utf-8')
    print('M1001_SPAWNS_OK path=%s before=%s after=%s' % (path, before, json.dumps(M1001, ensure_ascii=False)))
    return 0


if __name__ == '__main__':
    sys.exit(main())
