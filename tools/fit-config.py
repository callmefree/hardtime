import json, os, sys, hashlib, argparse, re
BT = chr(96)
NL = chr(10)
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA = os.path.join(ROOT, 'server', 'data')
CFG = os.path.join(DATA, 'config')
BASELINE = os.path.join(ROOT, 'tools', 'config-fit-baseline.json')

def read_text(fn):
    return open(fn, encoding='utf-8').read()

def table(name):
    L = read_text(os.path.join(CFG, name + '.txt')).split(NL)
    h = L[0].split(BT)
    rows = []
    for ln in L[2:]:
        if not ln.strip():
            continue
        rows.append(dict(zip(h, ln.split(BT))))
    return h, rows

def col0(name):
    L = read_text(os.path.join(CFG, name + '.txt')).split(NL)
    return set(x.split(BT)[0] for x in L[2:] if x.strip())

def sha(s):
    return hashlib.sha256(s.encode('utf-8')).hexdigest()

ITEM = col0('ItemData') | col0('EquipsData')
MONSTER_H, MONSTER_R = table('MonsterData')
MONSTER = dict((r.get('id', ''), r) for r in MONSTER_R)

# 从 MonsterData.lootId 内嵌的道具 id 提取可用于掉落池的真实 tId
EMB = set()
PAT = re.compile('(IE[0-9]+|I[0-9]+|E[0-9]+|F[0-9]+)')
LI = MONSTER_H.index('lootId')
for r in MONSTER_R:
    EMB.update(PAT.findall(r.get('lootId', '') or ''))
EMB = sorted(t for t in EMB if t in ITEM)

# baoXiangLvData 的真实产出道具（按 grade 分组）
_, BXL = table('baoXiangLvData')
GRADE_DROPS = {}
for r in BXL:
    g = r.get('grade', '')
    t = r.get('lootId', '')
    if t in ITEM:
        GRADE_DROPS.setdefault(g, [])
        if t not in GRADE_DROPS[g]:
            GRADE_DROPS[g].append(t)

_, FC = table('FubenConfig')
_, FBC = table('FubenBossConfig')
FC_BY_ID = dict((r.get('id', ''), r) for r in FC)
FB_BY_MAP = {}
for r in FBC:
    FB_BY_MAP.setdefault(r.get('mapId', ''), []).append(r)

def stable_pick(seed, n, pool):
    h = int(hashlib.md5(seed.encode('utf-8')).hexdigest(), 16)
    return [pool[(h + i * 7) % len(pool)] for i in range(n)]

def init_baseline():
    b = {}
    for name in ['drops', 'fuben', 'boxes', 'auction', 'spawns']:
        b[name] = json.loads(read_text(os.path.join(DATA, name + '.json')))
    open(BASELINE, 'w', encoding='utf-8').write(json.dumps(b, ensure_ascii=False, indent=1, sort_keys=True) + NL)
    print('BASELINE_INIT', BASELINE, 'bytes', os.path.getsize(BASELINE))
    for name in b:
        print('  ', name, type(b[name]).__name__, len(b[name]))

def fit_boxes(base):
    out = {}
    gmap = {'1': '0', '4': '1', '7': '2'}
    for k, v in base.items():
        if k == '_comment':
            out[k] = 'M2 拟合：pool 内无效 tId 用 baoXiangLvData 该 grade 的真实产出道具替换；name/quality/rolls 保留自拟基线（宝箱 lootId 私有）。所有产出 tId 均校验在 ItemData/EquipsData 内。'
            continue
        real = GRADE_DROPS.get(gmap.get(k, '0'), [])
        newpool = []
        for pair in v['pool']:
            tid, cnt = pair[0], pair[1]
            if tid in ITEM:
                newpool.append([tid, cnt])
            elif real:
                newpool.append([stable_pick(k + str(tid), 1, real)[0], cnt])
            else:
                newpool.append(['I0050001', cnt])
        for t in real[:2]:
            if not any(p[0] == t for p in newpool):
                newpool.append([t, 1])
        out[k] = {'name': v['name'], 'quality': v['quality'], 'rolls': v['rolls'], 'pool': newpool}
    return out

def fit_fuben(base):
    out = {}
    ids = sorted(k for k in FC_BY_ID if k.startswith('f1'))
    for mid in ids:
        cfg = FC_BY_ID[mid]
        bosses = FB_BY_MAP.get(mid, [])
        dt = []
        for b in bosses:
            for t in (b.get('drops', '') or '').split(';'):
                if t and t in ITEM and not t.isdigit() and t not in dt:
                    dt.append(t)
        ft = []
        seen_fc = []
        for b in bosses:
            for seg in (b.get('firstDrops', '') or '').split(';'):
                if seg:
                    parts = seg.split(',')
                    tid = parts[0]
                    cnt = int(parts[1]) if len(parts) > 1 and parts[1].isdigit() else 1
                    if tid in ITEM and tid not in seen_fc:
                        seen_fc.append(tid)
                        ft.append({'tId': tid, 'count': cnt})
        rewards = [{'tId': t, 'count': 1} for t in dt[:3]]
        if not rewards:
            rewards = [{'tId': t, 'count': 1} for t in (cfg.get('dropsGoods', '') or '').split(';') if t in ITEM][:3]
        old = base.get(mid)
        if old:
            exp = old.get('exp', 60)
            money = old.get('money', 300)
        else:
            try:
                rl = int(cfg.get('ReqLv', '') or 0)
            except ValueError:
                rl = 0
            exp = 60 + rl * 4
            money = 300 + rl * 20
        row = {'exp': exp, 'money': money, 'rewards': rewards}
        if old and old.get('firstClear'):
            row['firstClear'] = old['firstClear']
        elif ft:
            row['firstClear'] = ft[:1]
        out[mid] = row
    return out

def fit_drops(base, spawns_raw):
    out = {'_comment': 'M2 拟合：money 由 MonsterData.exp 派生、rolls 由 dropCreateRule 派生、pool.tempId 由 MonsterData.lootId 内嵌真实道具派生；chance/count 保留自拟（掉落概率私有）。', 'default': base['default']}
    spawn_tids = set()
    for k, arr in spawns_raw.items():
        if k == '_comment' or not isinstance(arr, list):
            continue
        for p in arr:
            spawn_tids.add(p['tId'])
    src = EMB if EMB else ['I0050001']
    bm = {}
    for tid in sorted(spawn_tids):
        m = MONSTER.get(tid, {})
        try:
            exp = int(m.get('exp', '') or 1)
        except ValueError:
            exp = 1
        try:
            rule = int(m.get('dropCreateRule', '') or 1)
        except ValueError:
            rule = 1
        money = [max(1, exp), max(2, exp * 3)]
        rolls = min(3, max(1, rule))
        picks = stable_pick(tid, 2, src)
        pool = [{'tempId': t, 'count': [1, 2], 'chance': 0.85} for t in picks]
        bm[tid] = {'money': money, 'rolls': rolls, 'pool': pool}
    out['byMonster'] = bm
    return out

def fit_spawns(base):
    out = dict(base)
    out['_comment'] = 'M2 拟合：官方 519 表中仅 CreatePlayerData 等出生点表含 x/y，刷怪点位表 MonsterPointData 无坐标列，故坐标保留自拟基线；仅校验每个 tId 存在于 MonsterData。刷怪坐标/密度在服务端私有。'
    return out

def fit_auction(base):
    return list(base)

def validate(out):
    errs = []
    for k, v in out['boxes'].items():
        if k == '_comment':
            continue
        for p in v['pool']:
            if p[0] not in ITEM:
                errs.append('boxes ' + k + ' ' + p[0])
    for k, v in out['fuben'].items():
        for r in v['rewards']:
            if r['tId'] not in ITEM:
                errs.append('fuben ' + k + ' ' + r['tId'])
        for r in v.get('firstClear', []):
            if r['tId'] not in ITEM:
                errs.append('fuben firstClear ' + k + ' ' + r['tId'])
    for k, v in out['drops']['byMonster'].items():
        if k not in MONSTER:
            errs.append('drops unknown monster ' + k)
        for p in v['pool']:
            if p['tempId'] not in ITEM:
                errs.append('drops ' + k + ' ' + p['tempId'])
    for k, arr in out['spawns'].items():
        if k == '_comment':
            continue
        for p in arr:
            if p['tId'] not in MONSTER:
                errs.append('spawns ' + k + ' ' + p['tId'])
    for a in out['auction']:
        if a['tempId'] not in ITEM:
            errs.append('auction ' + a['tempId'])
    return errs

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--init-baseline', action='store_true')
    ap.add_argument('--out', default=DATA)
    ap.add_argument('--check-only', action='store_true')
    ap.add_argument('--report', default=os.path.join(ROOT, 'tools', 'fit-report.json'))
    a = ap.parse_args()
    if a.init_baseline:
        init_baseline()
        return
    if not os.path.exists(BASELINE):
        print('ABORT no baseline; run --init-baseline first')
        sys.exit(2)
    base = json.loads(read_text(BASELINE))
    out = {
        'boxes': fit_boxes(base['boxes']),
        'fuben': fit_fuben(base['fuben']),
        'drops': fit_drops(base['drops'], base['spawns']),
        'spawns': fit_spawns(base['spawns']),
        'auction': fit_auction(base['auction']),
    }
    errs = validate(out)
    if errs:
        print('ABORT validate illegal tIds:', errs[:12])
        sys.exit(2)
    outs = {}
    for name in ['boxes', 'fuben', 'drops', 'spawns', 'auction']:
        s = json.dumps(out[name], ensure_ascii=False, indent=2) + NL
        outs[name] = {'sha256': sha(s), 'entries': len(out[name])}
    report = {
        'tool': 'fit-config.py',
        'sources': {
            'ItemData_EquipsData_union_ids': len(ITEM),
            'MonsterData_rows': len(MONSTER_R),
            'MonsterData_embedded_loot_tids': len(EMB),
            'baoXiangLvData_real_drops_by_grade': dict((g, len(v)) for g, v in GRADE_DROPS.items()),
            'FubenConfig_f1_maps': len([k for k in FC_BY_ID if k.startswith('f1')]),
            'FubenBossConfig_maps': len(FB_BY_MAP),
        },
        'outputs': outs,
        'validation': {'tids_all_legal': True, 'errors': []},
        'honest_boundary': '拟合值只保证协议合法与客户端不崩，不宣称与官方数值一致；掉落概率/刷怪坐标/玩家经验曲线/成交行情为服务端私有，保留自拟。',
    }
    if a.check_only:
        print('CHECK_ONLY_OK', json.dumps(report, ensure_ascii=False)[:900])
        return
    os.makedirs(a.out, exist_ok=True)
    for name in ['boxes', 'fuben', 'drops', 'spawns', 'auction']:
        s = json.dumps(out[name], ensure_ascii=False, indent=2) + NL
        open(os.path.join(a.out, name + '.json'), 'w', encoding='utf-8').write(s)
    open(a.report, 'w', encoding='utf-8').write(json.dumps(report, ensure_ascii=False, indent=2) + NL)
    print('FIT_OK out=' + a.out)
    for name, v in outs.items():
        print('  ', name, v['entries'], v['sha256'][:16])

if __name__ == '__main__':
    main()