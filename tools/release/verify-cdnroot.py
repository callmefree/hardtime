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
  6. 技能特效 / 音效 / 翻译图覆盖率（19I 新增）：按客户端 EffectSpineComponent.play 的
     spine/effect/<名>（源码 updateModel("effect/"+t)）、AudioManager.loadAudioClip 的
     sound/<名>（源码 "sound/"+t）、DownLoadManager.getFanYiUrl 的
     imgtranslate/<lang>/<名>.png 规则，用 SkillData/SkillEffectData/TrapData/BuffData/
     HuanhuaData 的特效字段与 SkillData/SkillEffectData/MapConfig/PoltData 的音效字段建期望值：
       - spine/effect 三件套（.json+.atlas+.png）存在率 >= 95%（硬门禁）；
       - sound 存在率 >= 95%（硬门禁）；
       - spine/other、spine/mapeffect、imgtranslate/<lang> 只做兜底：文件数低于
         AUX_DIR_FLOORS 的下限判失败（防整目录被删），低于告警线只告警——
         这三类的名字大量由客户端动态拼接，表推不全，不能按表算覆盖率。
     19I 之前圣骑士技能特效全 404（spine/effect 仅 36 个文件）却仍判 CDNROOT_OK，
     正是线上「圣焰有伤害没动画」的漏检点。
"""
import argparse
import json
import os
import re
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

# 19I：技能特效（spine/effect）取值来源。单元格是 "名字,偏移,层级,顺序,镜像" 这类
# 逗号分段串，多段用 ';' 连接，每段首字段才是 spine 名（EffectDataSelector 只挑字段，
# 真正路径由 EffectSpineComponent.updateModel("effect/"+t) 拼出）。
EFFECT_SOURCES = (
    ('SkillData.txt', ('selfEffect', 'teamEffect', 'hitEffect', 'areaEffect', 'bulletEffect')),
    ('SkillEffectData.txt', ('selfEffect', 'teamEffect', 'hitEffect', 'areaEffect',
                             'bulletEffect', 'bottomEffect', 'topEffect', 'buffEffect')),
    ('TrapData.txt', ('bottomEffect', 'onAddEffect', 'onDelEffect', 'topEffect')),
    ('BuffData.txt', ('buffEffect', 'hitEffect', 'removeEffect')),
    ('HuanhuaData.txt', ('equipEffect', 'fightEffect')),
)
EFFECT_EXTS = ('.json', '.atlas', '.png')

# 19I：音效（sound/）取值来源，AudioManager.loadAudioClip 走 "sound/"+t。
SOUND_SOURCES = (
    ('SkillData.txt', ('sound',)),
    ('SkillEffectData.txt', ('sound',)),
    ('MapConfig.txt', ('bgsound',)),
    ('PoltData.txt', ('sound',)),
)

SKIP_CELLS = ('', 'string', 'array;', 'array;,', 'int')

# 19I：spine 其余子目录的取值来源。这三类的名字 100% 来自表，但官方 CDN 对少数
# 已废弃 id 本身 404（mounts 21 条、player 13 条），所以只按「兜底 5% 判失败、
# 不足 95% 告警」处理，与图标类别同口径。
SPINE_SOURCES = (
    ('spine/monster', (('MonsterData.txt', 'resId'),)),
    ('spine/pifu', (('PiFuAdvenData.txt', 'avatarSpine'),)),
    ('spine/player', (('PiFuAdvenData.txt', 'avatarSpine'),)),
    ('spine/mounts', (('MountSystemData.txt', 'resId'), ('ZhaoHuanWuData.txt', 'resId'))),
    ('spine/shenqi', (('ShenqiPiFuShopData.txt', 'avatarIcon'),)),
)

# 19I：兜底目录阈值（按官方 CDN 实际体量定档）。三元组 = (目录, 判失败下限, 告警下限)；
# mapeffect 全站只有 chuansongzhen 一套三件套，告警线不能按 other 的档给。
AUX_DIR_FLOORS = (
    ('spine/other', 100, 300),
    ('spine/mapeffect', 3, 3),
    ('imgtranslate/zh', 60, 180),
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


def read_rows(cfg_dir, table):
    """读整表为 dict 列表；表不存在返回 None。"""
    path = Path(cfg_dir) / table
    if not path.is_file():
        return None
    rows = []
    with path.open(encoding='utf-8', errors='replace') as fh:
        header = fh.readline().rstrip('\n').split(SEP)
        for line in fh:
            parts = line.rstrip('\n').split(SEP)
            if len(parts) < 2:
                continue
            rows.append(dict(zip(header, parts)))
    return rows


def split_effect_cell(cell):
    """把 "a,0,1,2,0;b,100,0,2,1" 拆成 spine 名列表（只取每段首字段）。"""
    names = []
    for chunk in re.split(r'[;|]', cell or ''):
        name = chunk.strip().split(',')[0].strip()
        if not name or name in ('array', 'string', 'int'):
            continue
        # 只收纯名字；带空格/斜杠的是官方表里的脏值（上游同样 404）
        if re.match(r'^[A-Za-z0-9_-]+$', name):
            names.append(name)
    return names


def collect_effects(cfg_dir, warns):
    """返回 ({spine 名: set(来源)}, 脏值列表)。"""
    expected = {}
    dirty = []
    for table, columns in EFFECT_SOURCES:
        rows = read_rows(cfg_dir, table)
        if rows is None:
            warns.append('effect coverage: 跳过 %s（表不存在）' % table)
            continue
        for column in columns:
            for row in rows:
                cell = (row.get(column) or '').strip()
                if not cell or cell in SKIP_CELLS:
                    continue
                names = split_effect_cell(cell)
                if not names:
                    dirty.append('%s.%s=%r' % (table, column, cell[:40]))
                    continue
                for name in names:
                    expected.setdefault(name, set()).add('%s.%s' % (table, column))
    return expected, dirty


def collect_sounds(cfg_dir, warns):
    expected = {}
    for table, columns in SOUND_SOURCES:
        rows = read_rows(cfg_dir, table)
        if rows is None:
            warns.append('sound coverage: 跳过 %s（表不存在）' % table)
            continue
        for column in columns:
            for row in rows:
                cell = (row.get(column) or '').strip()
                if not cell or cell in SKIP_CELLS:
                    continue
                for chunk in re.split(r'[;|,]', cell):
                    name = chunk.strip()
                    if not name or name in ('array', 'string', 'int'):
                        continue
                    if not re.match(r'^[A-Za-z0-9_.-]+$', name):
                        continue
                    if not name.lower().endswith('.mp3'):
                        name += '.mp3'
                    expected.setdefault(name, set()).add('%s.%s' % (table, column))
    return expected


def check_effects(root, cfg_dir, ap, errs, warns):
    """19I：spine/effect 三件套 + sound + spine/other|mapeffect + imgtranslate 覆盖率。"""
    res = Path(root) / 'remote_res'
    effects, dirty = collect_effects(cfg_dir, warns)
    for d in sorted(set(dirty)):
        warns.append('effect coverage: 跳过脏值 %s（官方 CDN 同样 404）' % d)
    sounds = collect_sounds(cfg_dir, warns)

    if not effects:
        errs.append('effect coverage: 无可比对特效期望值（--cfg-dir=%s）' % cfg_dir)
    if not sounds:
        errs.append('sound coverage: 无可比对音效期望值（--cfg-dir=%s）' % cfg_dir)

    eff_dir = res / 'spine' / 'effect'
    present = []
    missing = []
    for name in sorted(effects):
        ok = all((eff_dir / (name + ext)).is_file() for ext in EFFECT_EXTS)
        (present if ok else missing).append(name)
    eff_ratio = len(present) / float(len(effects)) if effects else 1.0
    if eff_ratio < ap.min_effect_coverage:
        errs.append('spine/effect 覆盖率 %.1f%% (%d/%d) < %.1f%%: 例 %s' % (
            eff_ratio * 100, len(present), len(effects), ap.min_effect_coverage * 100,
            ', '.join(missing[:5])))

    snd_dir = res / 'sound'
    snd_have = [n for n in sorted(sounds) if (snd_dir / n).is_file()]
    snd_miss = [n for n in sorted(sounds) if not (snd_dir / n).is_file()]
    snd_ratio = len(snd_have) / float(len(sounds)) if sounds else 1.0
    if snd_ratio < ap.min_sound_coverage:
        errs.append('sound 覆盖率 %.1f%% (%d/%d) < %.1f%%: 例 %s' % (
            snd_ratio * 100, len(snd_have), len(sounds), ap.min_sound_coverage * 100,
            ', '.join(snd_miss[:5])))

    # 兜底：这几个目录的名字大量由客户端动态拼接，表推不全，只防「整目录被删」。
    # 阈值按官方 CDN 实际体量分档（mapeffect 全站只有 chuansongzhen 一套，不能按 other 的档）。
    aux = {}
    for sub, floor, warn_at in AUX_DIR_FLOORS:
        d = res / sub
        aux[sub] = sum(1 for p in d.iterdir() if p.is_file()) if d.is_dir() else 0
        if aux[sub] < floor:
            errs.append('%s 仅 %d 个文件 < 兜底 %d（疑似整目录缺失）' % (sub, aux[sub], floor))
        elif aux[sub] < warn_at:
            warns.append('%s 仅 %d 个文件（< %d，客户端动态拼接名可能未备齐）' % (
                sub, aux[sub], warn_at))

    # 其余 spine 子目录：表推名字 + 三件套完整性，5%/95% 双阈值（同图标口径）。
    spine = {}
    for sub, sources in SPINE_SOURCES:
        names = set()
        for table, column in sources:
            rows = read_rows(cfg_dir, table)
            if rows is None:
                warns.append('spine coverage: 跳过 %s.%s（表不存在）' % (table, column))
                continue
            for row in rows:
                v = (row.get(column) or '').strip()
                if v and v not in SKIP_CELLS and '/' not in v and '\\' not in v:
                    names.add(v)
        if not names:
            continue
        d = res / sub
        ok_n = 0
        miss = []
        for name in sorted(names):
            if all((d / (name + ext)).is_file() for ext in EFFECT_EXTS):
                ok_n += 1
            else:
                miss.append(name)
        ratio = ok_n / float(len(names))
        spine[sub] = {'expected': len(names), 'present': ok_n, 'coverage': ratio,
                      'missing_sample': miss[:20]}
        if ratio < ap.min_aux_coverage:
            errs.append('%s 覆盖率 %.1f%% (%d/%d) < 兜底 %.0f%%（疑似整目录缺失）' % (
                sub, ratio * 100, ok_n, len(names), ap.min_aux_coverage * 100))
        elif ratio < ap.min_effect_coverage:
            warns.append('%s 覆盖率 %.1f%% (%d/%d)，低于 %.0f%%（官方 CDN 本身缺该 id）' % (
                sub, ratio * 100, ok_n, len(names), ap.min_effect_coverage * 100))

    return {'effect_expected': len(effects), 'effect_present': len(present),
            'effect_coverage': eff_ratio, 'effect_missing_sample': missing[:20],
            'sound_expected': len(sounds), 'sound_present': len(snd_have),
            'sound_coverage': snd_ratio, 'sound_missing_sample': snd_miss[:20],
            'aux_dirs': aux, 'spine_dirs': spine}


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
    ap.add_argument('--min-effect-coverage', type=float, default=0.95,
                    help='表内技能特效（spine/effect 三件套）覆盖率硬门禁')
    ap.add_argument('--min-sound-coverage', type=float, default=0.95,
                    help='表内音效（sound/*.mp3）覆盖率硬门禁')
    ap.add_argument('--no-effect-check', action='store_true')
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

    effects = {'effect_expected': 0, 'effect_present': 0, 'effect_coverage': None,
               'sound_expected': 0, 'sound_present': 0, 'sound_coverage': None,
               'aux_dirs': {}}
    if not a.no_effect_check:
        effects = check_effects(root, cfg_dir, a, errs, warns)

    info = {'root': str(root), 'ver': a.ver, 'map_keys': sorted(mapping), 'res_files': n,
            'res_bytes': total, 'zero': zero, 'cfg_dir': cfg_dir, 'icons': icons,
            'effects': effects, 'errors': errs, 'warnings': warns}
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
    eff = ('effect_coverage=%.1f%% (%d/%d) sound_coverage=%.1f%% (%d/%d)' % (
        effects['effect_coverage'] * 100, effects['effect_present'], effects['effect_expected'],
        effects['sound_coverage'] * 100, effects['sound_present'], effects['sound_expected'])) \
        if effects['effect_expected'] else 'effect_coverage=skipped'
    print('CDNROOT_OK ver=%s map=%d res_files=%d res_bytes=%.1fMB %s %s total=%.1fMB' % (
        a.ver, len(mapping), n, total / 1e6, cov, eff,
        (total + sum(p.stat().st_size for p in (root / 'remote_data' / 'config').glob('*.bin'))) / 1e6))
    for w in warns:
        print(' ! ', w)
    return 0


if __name__ == '__main__':
    sys.exit(main())