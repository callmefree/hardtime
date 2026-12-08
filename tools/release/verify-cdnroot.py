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
  7. 地图资源（19O 新增）：config/<resId>.bin 的地图配置、map/<resId>/r*_c*.jpg|.astc 切片
     （按 bin 头里的网格逐格枚举，单图 100% 齐）、images/maps 的小地图/模糊地图、
     map/hexMapConfig 六角地图配置。19O 之前 map/ 只有 575 张零星切片却仍判绿，
     是线上「进图黑屏/切片 404」的漏检点。
  8. images/ 全子目录覆盖率（20F 新增）：按客户端资源清单（表列 + 客户端字面量）逐目录
     算期望值，要求 100% 齐；官方 CDN 本身 404 的 963 条记在
     cdnroot-images-official-missing.json 里跳过。20F 之前只有 6 类图标参与门禁，
     训练营 18 张图标（images/xunlianying）全 404（v01 日志 70 次）却仍判 CDNROOT_OK。
  9. spine 必需资产（20O 新增）：按 tools/release/cdnroot-spine-required.json 逐条校验
     path 存在 + 字节数一致 + sha256 一致，缺/不符一律判失败。首批收命运序章棋盘骰子
     spine/other/shaizi_01..06 的 {.json,.atlas,.png} 共 18 个（官方 CDN 全 200 实取）。
     20O 之前 spine/other 只按文件数兜底（>=100），6 套骰子整组缺失也判绿，正是线上
     「命运序章棋盘点击投掷没反应」的漏检点。

用法：
  python3 tools/release/verify-cdnroot.py --root /workspace/.tmp/cdnroot
  python3 tools/release/verify-cdnroot.py --root /workspace/.tmp/cdnroot --spine-only
"""
import argparse
import hashlib
import json
import os
import re
import struct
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

# 19O：地图远端资源。地图资源有 5 类，全部按 MapConfig.resId 展开：
#   1) config/<resId>.bin          —— 地图配置（MapBgLayer.initMap: downLoad('config/'+resId+'.bin')）。
#      这个 bin 同时给出切片网格（imgW/imgH/tileW/tileH），是切片清单的唯一依据。
#   2) map/<resId>/r<r>_c<c>.jpg  —— 地图切片（MapTile.render: 'map/'+mapRes+'/'+
#      'r'+(row+1)+'_c'+(col+1)+ext），网格 = ceil(imgW/tileW) x ceil(imgH/tileH)。
#      扩展名由 DownLoadManager.mapTextureExt 决定：微信/支付宝/抖音小游戏用 .astc，其余 .jpg。
#   3) images/maps/<resId>.jpg    —— 小地图（DownLoadUtils.getSmallMapUrl）。
#   4) images/maps/<resId>_m.jpg  —— 模糊地图（DownLoadUtils.getBlurMapUrl）。
#   5) map/hexMapConfig/<id>.json —— 六角地图配置（HexGameManager.loadMapConfig）。
# 19O 之前 map/ 目录只有日志点到的零星切片（575 个文件），门禁也不看地图切片，
# 于是玩家走到未预热的格子必 404（v01 近 20 分钟 105 条 [RES] 404 offline）。
MAP_TILE_EXTS = ('.jpg', '.astc')

# 19O：地图资源里官方 CDN 本身就没有的（19O 回源实测上游 404，29 条）。
#   - config/1033.bin、config/a01.bin、config/b02.bin：这三个 resId 没有地图配置 bin
#     （a01/b02 走 hexMapConfig 六角体系，不是 r*_c* 切片体系）；
#   - images/maps/1033.*、7002.*、a01.*、b02.*：上游没有小地图/模糊地图；
#   - images/maps/2012_m.*：上游没有 2012 的模糊地图；
#   - images/maps/{1030,1031,1032,1033,11001,7002,a01,b02}.astc：上游没有这些图的 astc 小地图。
# 这些记在 MAP_UPSTREAM_MISSING，按「跳过 + 告警」处理，不判失败。
MAP_UPSTREAM_MISSING = {
    'config/1033.bin', 'config/a01.bin', 'config/b02.bin',
    'images/maps/1030.astc', 'images/maps/1030_m.astc',
    'images/maps/1031.astc', 'images/maps/1031_m.astc',
    'images/maps/1032.astc', 'images/maps/1032_m.astc',
    'images/maps/1033.astc', 'images/maps/1033.jpg',
    'images/maps/1033_m.astc', 'images/maps/1033_m.jpg',
    'images/maps/11001.astc', 'images/maps/11001_m.astc',
    'images/maps/2012_m.astc', 'images/maps/2012_m.jpg',
    'images/maps/7002.astc', 'images/maps/7002.jpg',
    'images/maps/7002_m.astc', 'images/maps/7002_m.jpg',
    'images/maps/a01.astc', 'images/maps/a01.jpg',
    'images/maps/a01_m.astc', 'images/maps/a01_m.jpg',
    'images/maps/b02.astc', 'images/maps/b02.jpg',
    'images/maps/b02_m.astc', 'images/maps/b02_m.jpg',
}

# 20F：images/ 各子目录的期望值来源（客户端资源清单）。
# 客户端所有图片都走 DownLoadUtils.getImgUrl(name, '.png', 类型) —— DownLoadManager.ts 里
# 拼成 remote_res/images/<子目录>/<name>.png（"images/"+类型前缀+t+e）。每个子目录的 name
# 来自它真正的数据源：
#   - 图标类：配置表的 icon 列（调用点形如 getImgUrl(行.iconId, '.png', X_ICON)）；
#   - xunlianying：XunlianItem.ts 的 getImgUrl('xunlianying/'+行.iconId, '.png')（训练营 16 格）；
#   - weapon：EquipsData.modelId，但只对武器类 equipMainType 有图——护甲/首饰类的 modelId
#     在官方 weapon/ 下根本没有（20F 实测 1084 条 404），所以必须按装备大类过滤。
# 20F 之前门禁只查了 itemicon 等 6 类图标，训练营 18 张图标全 404（v01 日志 404×70）却仍判
# CDNROOT_OK —— 正是用户看到的「训练营格子只剩底框+数字」的漏检点。
IMAGE_DIR_SOURCES = (
    ('images/xunlianying', (('XunlianData1.txt', 'iconId'), ('XunlianData2.txt', 'iconId'))),
    ('images/itemicon', (('ItemData.txt', 'iconId'), ('EquipsData.txt', 'iconId'))),
    ('images/skillicon', (('SkillData.txt', 'skillImg'),)),
    ('images/monsterhead', (('MonsterData.txt', 'monsteHead'),)),
    ('images/npchead', (('NpcData.txt', 'npcHead'),)),
    ('images/bufficon', (('BuffData.txt', 'icon'),)),
    ('images/talenticon', (('TBCTalentData.txt', 'iconId'), ('VocationTalentData.txt', 'iconId'))),
    ('images/shenqitianfu', (('ShenqiTalentData.txt', 'iconId'),)),
    ('images/shenqihexin', (('ShenqiCoreData.txt', 'icon'),)),
    ('images/xingtu', (('XingTuData.txt', 'icon'),)),
    ('images/huanhua', (('HuanhuaData.txt', 'baseIcon'),)),
    ('images/shilianlingyu', (('worldBossData.txt', 'resId'),)),
    ('images/gouhuoicon', (('gouHuoData2.txt', 'icon'),)),
    ('images/gonghuiimg', (('GuildFlagData.txt', 'icon'),)),
    ('images/waiguan', (('ChengHaoData.txt', 'avatarIcon'), ('TouXiangData.txt', 'avatarIcon'))),
    ('images/weapon', (('EquipsData.txt', 'modelId'),)),
    # 强势引导：同一目录被 4 个入口共用（系统开放预告 / 角色信息 / 自动日常 / 战斗指引），
    # 只取 SystemOpenData 会漏 19 张（20F 实测删 ZY08 时旧口径判绿）。
    ('images/StrongerGuid', (('SystemOpenData.txt', 'iconForetell'),
                             ('JueSeXinXICfgData.txt', 'icon'),
                             ('ziDongRiChang.txt', 'avatarIcon'),
                             ('ZhanDouZhiYinData1.txt', 'icon'))),
    ('images/pubimg', (('DaShiGuanOpenData.txt', 'iconImg'),
                       ('DaShiGuanOpenData.txt', 'figure'),
                       ('DaShiGuanOpenData.txt', 'tribefigure'),
                       ('DaShiGuanOpenData.txt', 'tribeiconImg'))),
)

# 20F：EquipsData.equipMainType 里带武器模型图的装备大类（其余大类的 modelId 在官方
# weapon/ 目录下 404，属护甲/首饰外观模型，不在 images/weapon 里）。
IMAGE_WEAPON_MAIN_TYPES = {'1', '2', '3', '4', '5', '6', '7', '8', '9', '10', '12', '14', '15', '16'}

# 20F：名字在客户端代码里是字面量的目录（表推不出来），逐条抄自 client-hot 的
# getImgUrl("dir/name") / "images/dir/name.png" 调用点。
IMAGE_STATIC_NAMES = {
    'images/bg': ('dashiguan_bg0', 'dashiguan_bg00', 'majiu_bg_00', 'maoxianStrength',
                  'roleBg1', 'roleBg2', 'roleBg3', 'roleBg4', 'roleBgTbc1', 'roleBgTbc2',
                  'roleBg_wxmj1', 'roleBg_wxmj2', 'tuoguan_addTime_bg_01',
                  'wxshare_baner_1', 'wxshare_baner_2', 'xbTrain_bg_00', 'youxiquan_bg'),
    'images/huodong': ('dianjin', 'huozhan', 'mohe_big_bg_01'),
    'images/ZhuiGanZhuLi': ('zhuli_bg_02', 'zhuli_bg_03', 'zhuli_bg_04'),
    'images/weapon': ('changbing1', 'gong1'),
    'images/other': ('qipao_bg_01',),
}

# 20F：每个 images 子目录的文件数下限 = 20F 补齐后的实测文件数（口径同 19I 的
# AUX_DIR_FLOORS）：名字层面已按表/字面量逐条校验，这里再防「目录里另有名字算不出来的
# 文件被删/整目录被删」（20F 坏样本实测：只删 StrongerGuid/ZY08 时命名口径判绿，靠这条判红）。
IMAGE_DIR_FLOORS = (
    ('images/Mt', 3),
    ('images/StrongerGuid', 61),
    ('images/ZhuiGanZhuLi', 3),
    ('images/bg', 47),
    ('images/bufficon', 323),
    ('images/gonghuiimg', 27),
    ('images/gouhuoicon', 14),
    ('images/huanhua', 9),
    ('images/huodong', 15),
    ('images/itemicon', 5837),
    ('images/maps', 394),
    ('images/monsterhead', 636),
    ('images/npchead', 66),
    ('images/other', 1),
    ('images/pubimg', 6),
    ('images/shenqi', 65),
    ('images/shenqihexin', 240),
    ('images/shenqitianfu', 271),
    ('images/shilianlingyu', 5),
    ('images/skillicon', 301),
    ('images/talenticon', 493),
    ('images/title', 15),
    ('images/waiguan', 277),
    ('images/weapon', 655),
    ('images/xingtu', 39),
    ('images/xinshou', 14),
    ('images/xunlianying', 18),
    ('images/zhantuan', 2),
)

# 20F：images/ 目录里官方 CDN 自己就没有的文件（HEAD 探测 11492 个候选，963 条 404），
# 单独存成数据文件，按「跳过 + 告警」处理（线上客户端同样取不到）。
IMAGE_OFFICIAL_MISSING_FILE = 'cdnroot-images-official-missing.json'

# 20O：spine 必需资产清单（path/bytes/sha256/source）。与上面的「整目录覆盖率」不同，
# 这里逐文件按字节数与 sha256 钉死——骰子这类「客户端用字面量拼名字、表里推不出来、
# 少了整组也照样能过文件数兜底」的资产，只有哈希级门禁才抓得住。
SPINE_REQUIRED_FILE = 'cdnroot-spine-required.json'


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


def map_res_ids(cfg_dir):
    """MapConfig.resId 的去重列表（地图远端资源的唯一来源）。"""
    path = Path(cfg_dir) / 'MapConfig.txt'
    if not path.is_file():
        return []
    out = []
    seen = set()
    with path.open(encoding='utf-8', errors='replace') as fh:
        header = fh.readline().rstrip('\n').split(SEP)
        if 'resId' not in header:
            return []
        idx = header.index('resId')
        for line in fh:
            parts = line.rstrip('\n').split(SEP)
            if len(parts) <= idx:
                continue
            v = parts[idx].strip()
            if not v or v in SKIP_CELLS or v in seen:
                continue
            seen.add(v)
            out.append(v)
    return out


def parse_map_bin(data):
    """解析 config/<resId>.bin 的头部，取出切片网格。

    布局（client-hot/MapBgLayer.ts decodeData，小端）：
      int16 ver, int32, u16 imgW, imgH, tileW, tileH, cellCols, cellRows
    网格 = ceil(imgW/tileW) x ceil(imgH/tileH)（MapTile.colCount/rowCount）。
    """
    if len(data) < 18:
        return None
    ver = struct.unpack_from('<h', data, 0)[0]
    if ver not in (6, 7, 8):
        return None
    img_w, img_h, tile_w, tile_h, _cell_cols, _cell_rows = struct.unpack_from('<6H', data, 6)
    if not tile_w or not tile_h:
        return None
    return {'ver': ver, 'imgW': img_w, 'imgH': img_h,
            'tileW': tile_w, 'tileH': tile_h,
            'colCount': -(-img_w // tile_w), 'rowCount': -(-img_h // tile_h)}


def check_maps(root, cfg_dir, ap, errs, warns):
    """19O：地图配置 bin / 切片 / 小地图 / 模糊地图 / 六角地图配置覆盖率门禁。

    切片期望值不能从表推（网格藏在 config/<resId>.bin 里），所以直接读快照里的 bin：
    bin 在 -> 按网格枚举 r<r>_c<c>；bin 不在 -> 该地图整体缺失（硬门禁）。
    """
    res = Path(root) / 'remote_res'
    resids = map_res_ids(cfg_dir)
    if not resids:
        errs.append('map coverage: 无可比对地图期望值（--cfg-dir=%s 的 MapConfig.txt 读不到 resId）' % cfg_dir)
        return {'maps': 0, 'tiles_expected': 0, 'tiles_present': 0, 'tile_coverage': None,
                'missing_sample': []}

    tile_exp = tile_have = 0
    tile_missing = []
    bin_missing = []
    no_astc_maps = []
    grid_ok = 0
    per_map = {}

    for rid in resids:
        bin_rel = 'config/%s.bin' % rid
        bin_path = res / bin_rel
        grid = None
        if bin_path.is_file() and bin_path.stat().st_size > 0:
            try:
                grid = parse_map_bin(bin_path.read_bytes())
            except Exception:
                grid = None
        if grid is None:
            if bin_rel not in MAP_UPSTREAM_MISSING:
                bin_missing.append(rid)
                per_map[rid] = {'grid': None, 'expected': 0, 'present': 0, 'coverage': None}
                continue
            warns.append('map %s 无地图配置 bin（官方 CDN 同样 404，已跳过）' % rid)
            continue
        grid_ok += 1
        exp = 0
        have = 0
        # .jpg 是原生端（Android/iOS/浏览器）的实际格式（mapTextureExt 默认 .jpg，
        # 只有微信/支付宝/抖音小游戏才切 .astc），所以 .jpg 永远是硬期望值。
        # .astc 上游并不齐全（实测 1030/1031/1032/11001 全图没有 .astc），
        # 因此按「该地图只要有任意一张 .astc，就认为这张图应该有全套」判定：
        # 全图 0 张 .astc -> 该图上游不提供，跳过（告警）；
        # 有 .astc 但缺一部分 -> 真缺口，判失败。
        astc_probe = any((res / ('map/%s/r%d_c1.astc' % (rid, r))).is_file()
                         for r in range(1, min(grid['rowCount'], 3) + 1))
        exts = ('.jpg',) if not astc_probe else ('.jpg', '.astc')
        if not astc_probe:
            no_astc_maps.append(rid)
        for r in range(1, grid['rowCount'] + 1):
            for c in range(1, grid['colCount'] + 1):
                for ext in exts:
                    rel = 'map/%s/r%d_c%d%s' % (rid, r, c, ext)
                    exp += 1
                    if (res / rel).is_file():
                        have += 1
                    elif len(tile_missing) < 40:
                        tile_missing.append(rel)
        tile_exp += exp
        tile_have += have
        per_map[rid] = {'grid': '%dx%d' % (grid['rowCount'], grid['colCount']),
                        'expected': exp, 'present': have,
                        'coverage': have / float(exp) if exp else 1.0}

    if bin_missing:
        errs.append('map 地图配置 bin 缺失 %d 个（示例 %s）——地图根本加载不出来' % (
            len(bin_missing), ', '.join(sorted(bin_missing)[:5])))

    tile_ratio = tile_have / float(tile_exp) if tile_exp else 1.0
    if tile_ratio < ap.min_map_coverage:
        errs.append('map 切片覆盖率 %.1f%% (%d/%d) < %.1f%%: 例 %s' % (
            tile_ratio * 100, tile_have, tile_exp, ap.min_map_coverage * 100,
            ', '.join(tile_missing[:5])))
    # 单张地图也必须是齐的：全局 95% 会被其它地图的富余掩盖掉「某张图整片缺格」。
    # 玩家踩到那张图的空格一样黑屏，所以按 per-map 100% 判失败（上游本身没有的图已在上游跳过）。
    gap_maps = sorted(rid for rid, m in per_map.items()
                      if m['coverage'] is not None and m['coverage'] < 1.0)
    if gap_maps:
        details = []
        for rid in gap_maps[:5]:
            m = per_map[rid]
            details.append('%s %d/%d' % (rid, m['present'], m['expected']))
        errs.append('map 单图切片不齐 %d 张（玩家踩到即黑屏）: %s' % (len(gap_maps), ', '.join(details)))
    for rid in no_astc_maps:
        warns.append('map %s 上游没有 .astc 切片（官方 CDN 同样 404，已按 .jpg 口径校验）' % rid)

    # 小地图 / 模糊地图：按 resId 展开，上游 404 的记在 MAP_UPSTREAM_MISSING 里跳过。
    mm_exp = mm_have = 0
    mm_missing = []
    for rid in resids:
        cands = ['images/maps/%s.jpg' % rid, 'images/maps/%s_m.jpg' % rid]
        if any((res / c).is_file() for c in ('images/maps/%s.astc' % rid,
                                             'images/maps/%s_m.astc' % rid)):
            cands += ['images/maps/%s.astc' % rid, 'images/maps/%s_m.astc' % rid]
        for rel in cands:
            if rel in MAP_UPSTREAM_MISSING:
                continue
            mm_exp += 1
            if (res / rel).is_file():
                mm_have += 1
            elif len(mm_missing) < 20:
                mm_missing.append(rel)
    mm_ratio = mm_have / float(mm_exp) if mm_exp else 1.0
    if mm_ratio < ap.min_map_coverage:
        errs.append('map 小地图/模糊地图覆盖率 %.1f%% (%d/%d) < %.1f%%: 例 %s' % (
            mm_ratio * 100, mm_have, mm_exp, ap.min_map_coverage * 100,
            ', '.join(mm_missing[:5])))

    # 六角地图配置：只有 hex 地图的 resId 才有（上游实测只有 a01/b02）。
    hex_exp = hex_have = 0
    for rid in resids:
        rel = 'map/hexMapConfig/%s.json' % rid
        if rid not in ('a01', 'b02'):
            continue
        hex_exp += 1
        if (res / rel).is_file():
            hex_have += 1
        else:
            errs.append('map 六角地图配置缺失: %s' % rel)

    return {'maps': len(resids), 'maps_with_grid': grid_ok, 'maps_missing_bin': sorted(bin_missing),
            'maps_without_astc': sorted(no_astc_maps),
            'maps_with_gaps': gap_maps,
            'tiles_expected': tile_exp, 'tiles_present': tile_have,
            'tile_coverage': tile_ratio, 'tile_missing_sample': tile_missing[:20],
            'minimap_expected': mm_exp, 'minimap_present': mm_have,
            'minimap_coverage': mm_ratio, 'minimap_missing_sample': mm_missing[:10],
            'hex_expected': hex_exp, 'hex_present': hex_have,
                                            'per_map': per_map}


def load_image_official_missing(ap, warns):
    """20F：读官方缺失清单（images/ 下官方 CDN 本身 404 的文件），不计入期望值。"""
    custom = getattr(ap, 'image_missing_file', None)
    path = Path(custom) if custom else Path(__file__).resolve().parent / IMAGE_OFFICIAL_MISSING_FILE
    if not path.is_file():
        warns.append('images coverage: 缺官方缺失清单 %s（按全量期望值校验，官方缺图会判失败）'
                     % path.name)
        return set()
    try:
        data = json.loads(path.read_text(encoding='utf-8'))
    except Exception as exc:
        warns.append('images coverage: %s 解析失败 %s（按全量期望值校验）' % (path.name, exc))
        return set()
    return set(data.get('paths') or [])


def image_names(cfg_dir, sub, sources, warns):
    """20F：按 (表, 列) 取某个 images 子目录的期望文件名集合。"""
    names = set()
    for table, column in sources:
        rows = read_rows(cfg_dir, table)
        if rows is None:
            warns.append('images coverage: 跳过 %s.%s（表不存在）' % (table, column))
            continue
        for row in rows:
            v = (row.get(column) or '').strip()
            if not v or v in SKIP_CELLS or '/' in v or '\\' in v:
                continue
            if sub == 'images/weapon' and (row.get('equipMainType') or '').strip() not in IMAGE_WEAPON_MAIN_TYPES:
                continue
            names.add(v)
    return names


def check_images(root, cfg_dir, ap, errs, warns):
    """20F：images/ 全子目录覆盖率（客户端资源清单口径，逐目录 100% 齐）。

    期望值 = 配置表 icon 列 + 客户端字面量（IMAGE_STATIC_NAMES）；官方 CDN 自己 404 的
    963 条在 cdnroot-images-official-missing.json 里跳过。判据：**任一目录缺一个就判失败**
    （与 19O 的「单图切片 100% 齐」同思路——全局覆盖率会被其它目录的富余掩盖）。
    """
    res = Path(root) / 'remote_res'
    official_missing = load_image_official_missing(ap, warns)
    covered = set(sub for sub, _ in IMAGE_DIR_SOURCES) | set(IMAGE_STATIC_NAMES) | \
        set(sub for sub, _ in IMAGE_DIR_FLOORS) | {'images/maps'}

    per_dir = {}
    total_exp = total_have = total_official = 0

    def scan(sub, names):
        exp = have = skipped = 0
        miss = []
        for name in sorted(names):
            rel = '%s/%s.png' % (sub, name)
            if rel in official_missing:
                skipped += 1
                continue
            exp += 1
            if (res / rel).is_file():
                have += 1
            elif len(miss) < 40:
                miss.append(name)
        per_dir[sub] = {'expected': exp, 'present': have, 'official_missing': skipped,
                        'coverage': have / float(exp) if exp else 1.0,
                        'missing_sample': miss[:20]}
        if exp and have < exp:
            errs.append('%s 缺 %d 张图（%d/%d，官方 CDN 有图）: 例 %s' % (
                sub, exp - have, have, exp, ', '.join(miss[:5])))
        return exp, have, skipped

    for sub, sources in IMAGE_DIR_SOURCES:
        names = image_names(cfg_dir, sub, sources, warns) | set(IMAGE_STATIC_NAMES.get(sub, ()))
        if not names:
            warns.append('images coverage: %s 无可比对期望值（数据源为空）' % sub)
            continue
        e, h, s = scan(sub, names)
        total_exp += e; total_have += h; total_official += s

    covered_by_sources = set(sub for sub, _ in IMAGE_DIR_SOURCES)
    for sub, names in sorted(IMAGE_STATIC_NAMES.items()):
        if sub in covered_by_sources:
            continue
        e, h, s = scan(sub, names)
        total_exp += e; total_have += h; total_official += s

    floors = {}
    for sub, floor in IMAGE_DIR_FLOORS:
        d = res / sub
        n = sum(1 for p in d.iterdir() if p.is_file()) if d.is_dir() else 0
        floors[sub] = n
        if n < floor:
            errs.append('%s 仅 %d 个文件 < 兜底 %d（疑似整目录缺失）' % (sub, n, floor))

    img_dir = res / 'images'
    if img_dir.is_dir():
        for d in sorted(p for p in img_dir.iterdir() if p.is_dir()):
            if 'images/%s' % d.name not in covered:
                warns.append('images coverage: 目录 images/%s 未纳入期望值口径（名字由客户端动态拼接）'
                             % d.name)

    ratio = total_have / float(total_exp) if total_exp else 1.0
    if total_exp and ratio < ap.min_image_coverage:
        errs.append('images/ 覆盖率 %.1f%% (%d/%d) < %.1f%%' % (
            ratio * 100, total_have, total_exp, ap.min_image_coverage * 100))
    return {'dirs': len(per_dir), 'expected': total_exp, 'present': total_have,
            'coverage': ratio, 'per_dir': per_dir, 'floors': floors,
            'official_missing': total_official}


def load_spine_required(ap, warns):
    """20O：读 spine 必需资产清单（path/bytes/sha256/source）。返回 (assets, path)。"""
    custom = getattr(ap, 'spine_manifest_file', None)
    path = Path(custom) if custom else Path(__file__).resolve().parent / SPINE_REQUIRED_FILE
    if not path.is_file():
        warns.append('spine required: 缺必需资产清单 %s（逐文件哈希门禁未生效）' % path.name)
        return None, path
    try:
        data = json.loads(path.read_text(encoding='utf-8'))
    except Exception as exc:
        warns.append('spine required: %s 解析失败 %s（逐文件哈希门禁未生效）' % (path.name, exc))
        return None, path
    assets = data.get('assets')
    if not isinstance(assets, list) or not assets:
        warns.append('spine required: %s 的 assets 为空（逐文件哈希门禁未生效）' % path.name)
        return None, path
    return assets, path


def check_spine(root, ap, errs, warns):
    """20O：spine 必需资产逐文件硬门禁（存在 + 字节数 + sha256 三者全等）。

    与 check_images 的「按名字算覆盖率」互补：这里不看名字来源，只看清单里的文件是否
    一字不差地落在快照里。清单见 cdnroot-spine-required.json，首批 18 条（命运序章棋盘
    骰子 spine/other/shaizi_01..06 的 .json/.atlas/.png）。
    """
    res = Path(root) / 'remote_res'
    assets, mpath = load_spine_required(ap, warns)
    if assets is None:
        return {'manifest': mpath.name, 'expected': 0, 'present': 0, 'missing': [],
                'size_mismatch': [], 'hash_mismatch': [], 'bytes_expected': 0,
                'bytes_present': 0, 'skipped': True}

    missing, size_bad, hash_bad, unreadable = [], [], [], []
    ok = 0
    bytes_exp = bytes_have = 0
    for item in assets:
        rel = str(item.get('path') or '')
        exp_size = int(item.get('bytes') or 0)
        exp_hash = str(item.get('sha256') or '').lower()
        bytes_exp += exp_size
        if not rel:
            errs.append('spine required: 清单条目的 path 为空')
            continue
        p = res / rel
        if not p.is_file():
            missing.append(rel)
            continue
        size = p.stat().st_size
        bytes_have += size
        try:
            got_hash = hashlib.sha256(p.read_bytes()).hexdigest()
        except Exception as exc:
            unreadable.append('%s (%s)' % (rel, exc))
            continue
        good = True
        if size != exp_size:
            size_bad.append('%s %d != %d' % (rel, size, exp_size))
            good = False
        if got_hash != exp_hash:
            hash_bad.append('%s %s != %s' % (rel, got_hash[:12], exp_hash[:12]))
            good = False
        if good:
            ok += 1

    if missing:
        errs.append('spine 必需资产缺 %d 个: %s' % (len(missing), ', '.join(missing[:6])))
    if size_bad:
        errs.append('spine 必需资产字节数不符 %d 个: %s' % (len(size_bad), ', '.join(size_bad[:6])))
    if hash_bad:
        errs.append('spine 必需资产 sha256 不符 %d 个: %s' % (len(hash_bad), ', '.join(hash_bad[:6])))
    if unreadable:
        errs.append('spine 必需资产读取失败 %d 个: %s' % (len(unreadable), ', '.join(unreadable[:6])))

    return {'manifest': mpath.name, 'expected': len(assets), 'present': ok,
            'missing': missing, 'size_mismatch': size_bad, 'hash_mismatch': hash_bad,
            'unreadable': unreadable, 'bytes_expected': bytes_exp,
            'bytes_present': bytes_have, 'skipped': False,
            'coverage': ok / float(len(assets)) if assets else 1.0}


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
    ap.add_argument('--min-map-coverage', type=float, default=0.95,
                    help='地图切片（map/<resId>/r*_c*.jpg|.astc）与小地图覆盖率硬门禁（19O）')
    ap.add_argument('--no-map-check', action='store_true')
    ap.add_argument('--min-image-coverage', type=float, default=1.0,
                    help='images/ 各子目录覆盖率（客户端资源清单口径，20F 默认要求 100%%）')
    ap.add_argument('--no-image-check', action='store_true')
    ap.add_argument('--image-missing-file', default=None,
                    help='官方缺失清单 JSON（默认与脚本同目录的 cdnroot-images-official-missing.json）')
    ap.add_argument('--no-spine-check', action='store_true')
    ap.add_argument('--spine-only', action='store_true',
                    help='只跑 spine 必需资产门禁（cdnroot-spine-required.json 的 18 条，'
                         '存在/字节数/sha256），不跑其余检查')
    ap.add_argument('--spine-manifest-file', default=None,
                    help='spine 必需资产清单 JSON（默认与脚本同目录的 cdnroot-spine-required.json）')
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

    # 20O：--spine-only 只跑「spine 必需资产」这一条硬门禁，便于发布前单独核对骰子这类
    # 无法按表推导的资产（存在 / 字节数 / sha256）。
    if a.spine_only:
        sp = check_spine(root, a, errs, warns)
        if a.json:
            print(json.dumps({'root': str(root), 'spine_required': sp,
                              'errors': errs, 'warnings': warns}, ensure_ascii=False))
        if errs:
            print('CDNROOT_FAIL')
            for e in errs:
                print(' -', e)
            for w in warns:
                print(' ! ', w)
            return 1
        line = ('spine_required=%d/%d bytes=%.1fMB manifest=%s' % (
            sp['present'], sp['expected'], sp['bytes_present'] / 1e6, sp['manifest'])) \
            if sp['expected'] else 'spine_required=skipped'
        print('CDNROOT_OK %s' % line)
        for w in warns:
            print(' ! ', w)
        return 0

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

    maps = {'maps': 0, 'tiles_expected': 0, 'tiles_present': 0, 'tile_coverage': None,
            'missing_sample': []}
    if not a.no_map_check:
        maps = check_maps(root, cfg_dir, a, errs, warns)

    imgs = {'dirs': 0, 'expected': 0, 'present': 0, 'coverage': None, 'per_dir': {}}
    if not a.no_image_check:
        imgs = check_images(root, cfg_dir, a, errs, warns)

    spine = {'manifest': None, 'expected': 0, 'present': 0, 'missing': [],
             'size_mismatch': [], 'hash_mismatch': [], 'bytes_expected': 0,
             'bytes_present': 0, 'coverage': None, 'skipped': True}
    if not a.no_spine_check:
        spine = check_spine(root, a, errs, warns)

    info = {'root': str(root), 'ver': a.ver, 'map_keys': sorted(mapping), 'res_files': n,
            'res_bytes': total, 'zero': zero, 'cfg_dir': cfg_dir, 'icons': icons,
            'effects': effects, 'maps': maps, 'images': imgs, 'spine_required': spine,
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
    eff = ('effect_coverage=%.1f%% (%d/%d) sound_coverage=%.1f%% (%d/%d)' % (
        effects['effect_coverage'] * 100, effects['effect_present'], effects['effect_expected'],
        effects['sound_coverage'] * 100, effects['sound_present'], effects['sound_expected'])) \
        if effects['effect_expected'] else 'effect_coverage=skipped'
    mp = ('map_tile_coverage=%.1f%% (%d/%d) map_minimap_coverage=%.1f%% (%d/%d)' % (
        maps['tile_coverage'] * 100, maps['tiles_present'], maps['tiles_expected'],
        maps['minimap_coverage'] * 100, maps['minimap_present'], maps['minimap_expected'])) \
        if maps['tiles_expected'] else 'map_tile_coverage=skipped'
    img = ('images_coverage=%.1f%% (%d/%d) images_dirs=%d official_missing=%d' % (
        imgs['coverage'] * 100, imgs['present'], imgs['expected'], imgs['dirs'],
        imgs['official_missing'])) if imgs['expected'] else 'images_coverage=skipped'
    sp = ('spine_required=%d/%d (bytes=%.1fMB)' % (
        spine['present'], spine['expected'], spine['bytes_present'] / 1e6)) \
        if spine['expected'] else 'spine_required=skipped'
    print('CDNROOT_OK ver=%s map=%d res_files=%d res_bytes=%.1fMB %s %s %s %s %s total=%.1fMB' % (
        a.ver, len(mapping), n, total / 1e6, cov, eff, mp, img, sp,
        (total + sum(p.stat().st_size for p in (root / 'remote_data' / 'config').glob('*.bin'))) / 1e6))
    for w in warns:
        print(' ! ', w)
    return 0


if __name__ == '__main__':
    sys.exit(main())
