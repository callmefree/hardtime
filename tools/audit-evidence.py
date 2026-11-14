import os, json, glob
from collections import Counter
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CAP = os.path.join(ROOT, 'captures')
files = sorted(glob.glob(os.path.join(CAP, 'traffic-*.jsonl')))
GROWTH = [58, 62, 189, 190, 191, 192, 402, 498, 500, 642, 748]
EVID = [
    ('traffic-talent-echo-19100.jsonl', 12, [190, 191, 192]),
    ('traffic-s2c-echo-19100.jsonl', 5, [58, 189]),
    ('traffic-s2c-addevent-19100.jsonl', 6, [62, 402, 498, 500, 642, 748]),
]
all_s2c = set()
all_c2s = set()
real_ids = set()
empty_frames = 0
s2c_frames = 0
empty_by_file = Counter()
empty_ids = Counter()
lines_total = 0
for f in files:
    for ln in open(f, encoding='utf-8'):
        ln = ln.strip()
        if not ln:
            continue
        lines_total += 1
        try:
            o = json.loads(ln)
        except Exception:
            continue
        k = o.get('kind')
        mid = o.get('msgId')
        if k == 's2c':
            all_s2c.add(mid)
            s2c_frames += 1
            h = o.get('hex', '')
            if h:
                real_ids.add(mid)
            else:
                empty_frames += 1
                empty_by_file[os.path.basename(f)] += 1
                empty_ids[mid] += 1
        elif k == 'c2s':
            all_c2s.add(mid)
empty_only = sorted(all_s2c - real_ids)
print('=== S2C 证据链独立审计（tools/audit-evidence.py，不依赖 coverage.mjs）===')
print('[1] 全库: files=%d lines=%d' % (len(files), lines_total))
print('    distinct kind=s2c msgId = %d (文档口径 118/303)' % len(all_s2c))
print('    distinct kind=c2s msgId = %d (文档口径 seen=114)' % len(all_c2s))
print('    CHECK_S2C_EQ_118 =', len(all_s2c) == 118)
print('    CHECK_C2S_EQ_114 =', len(all_c2s) == 114)
print('[2] 真实值帧 vs 空载荷帧')
print('    s2c frames=%d  hex_nonempty=%d  hex_empty=%d' % (s2c_frames, s2c_frames - empty_frames, empty_frames))
print('    distinct 真实值 id = %d  仅空帧 id = %s' % (len(real_ids), empty_only))
print('[3] 本任务净增 11 个 id 取证支撑')
missing_real = [i for i in GROWTH if i not in real_ids]
print('    GROWTH_IDS =', GROWTH)
print('    全部有真实值帧 CHECK_GROWTH_REAL =', len(missing_real) == 0, missing_real)
print('    全部计入 118 CHECK_GROWTH_IN_SET =', set(GROWTH) <= all_s2c)
print('[4] 三份专项取证文件健全性')
for name, exp_n, exp_ids in EVID:
    p = os.path.join(CAP, name)
    if not os.path.exists(p):
        print('    MISSING', name)
        continue
    rows = [json.loads(x) for x in open(p, encoding='utf-8') if x.strip()]
    kinds = Counter(r.get('kind') for r in rows)
    eh = sum(1 for r in rows if not r.get('hex'))
    ids = sorted(set(r.get('msgId') for r in rows))
    ok = (len(rows) == exp_n and ids == exp_ids and eh == 0 and set(kinds) == {'s2c'})
    print('    %s rows=%d ids=%s empty_hex=%d CHECK=%s' % (name, len(rows), ids, eh, ok))
print('[5] 既有空帧基线（本任务之前 generic 兜底 era，不动）')
print('    空帧总数=%d 按文件 top:' % empty_frames, empty_by_file.most_common(5))
print('    按 msgId top:', empty_ids.most_common(8))
print('[6] 实时追加提示（9100 老服务，仅记录不影响 distinct）')
active = max(files, key=lambda f: os.stat(f).st_mtime)
print('    最新 mtime 文件 =', os.path.basename(active))
verdict_ok = (len(all_s2c) == 118 and len(all_c2s) == 114 and len(missing_real) == 0 and set(GROWTH) <= all_s2c)
print('VERDICT =', 'EVIDENCE_CHAIN_OK' if verdict_ok else 'NEEDS_REVIEW')
