import json, os, sys, hashlib, argparse, re
BT = chr(96)
NL = chr(10)
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA = os.path.join(ROOT, 'server', 'data')
CFG = os.path.join(DATA, 'config')
BASELINE = os.path.join(ROOT, 'tools', 'config-fit-baseline.json')

# —— r316 Stage 1：击杀绑金口径 ——
# 官服四样本实测「绑金/杀」= 1.009 / 1.0111 / 1.0115 / 1.0139，且与怪物等级无关：
#   Mb1003025 lv4（表内 exp 6）→ 1.0139 / 1.009；Mb1003001 lv9（表内 exp 12）→ 1.0115 / 1.0111。
# 两只怪经验差 2 倍而绑金差 0.4%（噪声），⇒ 官服的钱**不是**按 exp/等级派生的。
# M2 当年用的 [max(1,exp), max(2,exp*3)] 是纯自拟分级（69 条 byMonster 覆盖 3~24771 绑金/杀，
# 而 197 级强化一次才 4966），与服务端真实经济差 3 个数量级，故整条 exp→money 派生废弃。
MONEY_PER_KILL = 1

DROPS_COMMENT = (
    'r316 Stage 1 官服口径：money 恒 MONEY_PER_KILL=1/杀（四样本实测 1.009~1.0139，与怪物等级无关；'
    'M2 的「按 MonsterData.exp 派生分级」已废弃，见 docs/r316-plan.md §2.5/§2.9.4）；'
    'rolls 由 dropCreateRule 派生、pool.tempId 由 MonsterData.lootId 内嵌真实道具派生；'
    'chance/count 仍保留自拟（掉落概率私有，r316 Stage 2 再收）。'
)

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
    out = {'_comment': DROPS_COMMENT, 'default': base['default']}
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
            rule = int(m.get('dropCreateRule', '') or 1)
        except ValueError:
            rule = 1
        money = [MONEY_PER_KILL, MONEY_PER_KILL]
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
    # r316 Stage 1：`default` 兜底池以前**没有**做 tId 校验（只校验 byMonster）——
    #   而 default 恰好是「未单列怪」的唯一出口，Stage 2 要改的就是它的池子，
    #   所以把 default 一并纳入「掉落的每个 tempId 必须存在于 ItemData∪EquipsData」这条硬约束。
    dflt = out['drops']['default']
    for p in dflt['pool']:
        if p['tempId'] not in ITEM:
            errs.append('drops default ' + p['tempId'])
    if list(dflt['money']) != [MONEY_PER_KILL, MONEY_PER_KILL]:
        errs.append('drops default money %r != [%d,%d]' % (dflt['money'], MONEY_PER_KILL, MONEY_PER_KILL))
    for k, v in out['drops']['byMonster'].items():
        if k not in MONSTER:
            errs.append('drops unknown monster ' + k)
        for p in v['pool']:
            if p['tempId'] not in ITEM:
                errs.append('drops ' + k + ' ' + p['tempId'])
        if list(v['money']) != [MONEY_PER_KILL, MONEY_PER_KILL]:
            errs.append('drops ' + k + ' money %r != [%d,%d]' % (v['money'], MONEY_PER_KILL, MONEY_PER_KILL))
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
    ap.add_argument('--verify', action='store_true', help='断言 --out 目录下的 5 个 json 与可复现结果逐字节相同（漂移门禁）')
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
    texts = {}
    outs = {}
    for name in ['boxes', 'fuben', 'drops', 'spawns', 'auction']:
        s = json.dumps(out[name], ensure_ascii=False, indent=2) + NL
        texts[name] = s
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
        'honest_boundary': '拟合值只保证协议合法与客户端不崩，不宣称与官方数值一致；掉落概率/刷怪坐标/玩家升级曲线/成交行情为服务端私有，保留自拟。r316 Stage 1 例外：击杀绑金已按官服实测恒 1/杀（四样本 1.009~1.0139，与怪物等级无关），不再自拟。',
    }
    if a.verify:
        # r316 Stage 1 漂移门禁：磁盘上的 5 个 json 必须**逐字节等于**「tracked 基线 + 配置表」跑出来的结果。
        # 为什么需要它：server/data/ 整体在 .gitignore 里（配置层是本地运行产物，只入工具+基线+报告），
        # 所以任何「只改磁盘、不改基线」的手改都会在换机/回滚/git clean 后凭空消失。这里把
        # 「磁盘 == 可复现结果」钉成断言：改值先改 tools/config-fit-baseline.json，再跑本工具落地。
        drift = []
        for name in texts:
            fn = os.path.join(a.out, name + '.json')
            cur = read_text(fn) if os.path.exists(fn) else None
            if cur != texts[name]:
                drift.append(name + ('(missing)' if cur is None else ''))
        if drift:
            print('CONFIGFIT_VERIFY_DRIFT', ' '.join(drift), '-> 改 tools/config-fit-baseline.json 后重跑 tools/fit-config.py')
            sys.exit(2)
        print('CONFIGFIT_VERIFY_OK', ' '.join('%s:%s' % (n, outs[n]['sha256'][:16]) for n in outs))
        return
    if a.check_only:
        print('CHECK_ONLY_OK', json.dumps(report, ensure_ascii=False)[:900])
        return
    os.makedirs(a.out, exist_ok=True)
    for name in texts:
        open(os.path.join(a.out, name + '.json'), 'w', encoding='utf-8').write(texts[name])
    open(a.report, 'w', encoding='utf-8').write(json.dumps(report, ensure_ascii=False, indent=2) + NL)
    print('FIT_OK out=' + a.out)
    for name, v in outs.items():
        print('  ', name, v['entries'], v['sha256'][:16])

if __name__ == '__main__':
    main()