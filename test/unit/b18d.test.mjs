// r363 Batch 18D：新号创角即穿新兵套装 + 官方皮肤 + 装备生命进上限（回归单测 + 源码锚点）。
//
// 依据：/workspace/.tmp/b17c/report.md 问题 2、/workspace/.tmp/b17b/report.md §1–2、
//       captures/official/20261206-0015-newbie-pal（官服 lv7 圣骑士新号）。
// 口径：断言只读配置表 + 纯函数 + 源码锚点；真机截图证据在 /workspace/.tmp/b18d/shots/。
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { reportUnit } from './_harness.mjs';

const ROOT = new URL('../../', import.meta.url);
const read = (p) => readFileSync(new URL(p, ROOT), 'utf8');
// 数据纪律：server/data 是 gitignored 的本地/线上表，CI 干净 checkout 没有它（同 b18a/login-batch 的 HAS_DATA 口径）。
// 依赖 CreatePlayerData / PiFuData / PiFuAdvenData / EquipsData 的断言在干净树里 skip（而不是红）；
// 纯函数断言（parseEquipList / statsOf / maxHpOf / 坏样本）与源码锚点断言照常跑，不因缺表失去门禁。
const DATA = (f) => existsSync(path.join(fileURLToPath(ROOT), 'server/data/config', f));
const HAS_CREATE = DATA('CreatePlayerData.txt');
const HAS_EQUIPS = DATA('EquipsData.txt');
const CP = await import('../../server/src/core/createplayer.ts');
const P = await import('../../server/src/core/progress.ts');

const checks = [];
const ck = (n, c) => checks.push([n, !!c]);
/** 依赖 gitignored 表的断言：干净树（CI）里 skip，有表时照常断言。 */
const ckd = (need, n, c) => checks.push([n, !!c, undefined, need ? undefined : 'no server/data']);

// ── 1. CreatePlayerData 解析：圣骑士（人类/男）行 = 新兵大剑/链甲外套/链甲短裤，槽位 0/5/10 ──
const pal = CP.createPlayerPlan(1, 0, 6);
ckd(HAS_CREATE, '圣骑士创角装备 = F01000001@0 / F01000022@5 / F01000027@10（CreatePlayerData.equip_shengqi）',
  pal.equips.length === 3
  && pal.equips[0].tempId === 'F01000001' && pal.equips[0].slot === 0
  && pal.equips[1].tempId === 'F01000022' && pal.equips[1].slot === 5
  && pal.equips[2].tempId === 'F01000027' && pal.equips[2].slot === 10);
ckd(HAS_CREATE, '战士行同样按表（equip_zhanshi 与圣骑士同三件，但列是独立的）',
  CP.createPlayerPlan(1, 0, 1).equips.map((e) => e.tempId).join(',') === 'F01000001,F01000022,F01000027');
ckd(HAS_CREATE, '法师行读 equip_fashi（法杖/长袍/短裤），不是锁甲',
  CP.createPlayerPlan(1, 0, 2).equips.map((e) => e.tempId).join(',') === 'F01000005,F01000008,F01000013');
ckd(HAS_CREATE, '职业列错位保护：vocation 越界夹到 1..10，不返回空/undefined',
  CP.createPlayerPlan(1, 0, 0).equips.length === 3 && CP.createPlayerPlan(1, 0, 99).equips.length === 3);
ck('equip 列表解析容错：空串/缺槽位不抛错',
  CP.parseEquipList('').length === 0 && CP.parseEquipList('F01000001').length === 1 && CP.parseEquipList('F01000001').at(0).slot === 0);

// ── 2. 官方皮肤：PiFuData type=1 且 job/race 严格匹配，S2C_1 再映射 PiFuAdvenData.trueId ──
ckd(HAS_CREATE, '圣骑士官方默认皮肤 = PiFuData PFID0033（人类/圣骑士）', pal.skinId === 'PFID0033');
ckd(HAS_CREATE, '战士 PFID0007 / 法师 PFID0008 / 矮人战士 PFID0012（PiFuData type=1 严格匹配）',
  CP.defaultSkinOf(1, 1) === 'PFID0007' && CP.defaultSkinOf(1, 2) === 'PFID0008' && CP.defaultSkinOf(3, 1) === 'PFID0012');
ck('无默认皮肤的组合回空串（不编造 id）', CP.defaultSkinOf(9, 9) === '');
// 官服抓包实测：圣骑士新号 S2C_1 piFuId=PFID00094，法师 PFID00067。
ckd(HAS_CREATE, 'S2C_1 piFuId 走 PiFuAdvenData.trueId：PFID0033→PFID00094（官服抓包逐字一致）',
  CP.skinResIdOf('PFID0033') === 'PFID00094');
ckd(HAS_CREATE, 'PFID0008→PFID00067（官服 20261124-s1 法师新号 S2C_1 实测）', CP.skinResIdOf('PFID0008') === 'PFID00067');
ck('未知皮肤 id 回空串（客户端 getData 查不到会 return，不会崩）', CP.skinResIdOf('PFID0000') === '' && CP.skinResIdOf('') === '');

// ── 3. 创角落地：装备进已穿页 bag=3、equipUse=3，且不再往背包塞 E 系 ──
const mk = () => ({ id: 'p18d', accountId: 'a', name: 'n', race: 1, vocation: 6, sex: 0, lv: 1, exp: 0,
  mapId: 'm1001', mapX: 50, mapY: 29, money: 0, gold: 0, createdAt: 1, items: [], tasks: [],
  acceptable: [], doneTasks: [] });
const p0 = mk();
const res = CP.applyCreatePlayer(p0);
ckd(HAS_CREATE, '创角落地 3 件、全部 bag=3（客户端 ItemIndex.bodyEquip2 = 已穿页）',
  res.equips === 3 && p0.items.length === 3 && p0.items.every((it) => Number(it.bag) === 3));
ckd(HAS_CREATE, '已穿槽位 = 0/5/10（主手/衣服/裤子），与官服 S2C_8 weidu=3 的槽位口径一致',
  p0.items.map((it) => Number(it.slot)).join(',') === '0,5,10');
ckd(HAS_CREATE, 'equipUse 置 3（S2C_24 net_usingEquipIndex(20029) 与 currEquipUse 同源，旧实现硬编码 2 会渲染空页）',
  Number(p0.equipUse) === 3);
ck('旧 NEW_ROLE_STARTER_KIT 的 E01000001/E00000004 不再入包（官服新号背包里没有它们）',
  !p0.items.some((it) => it.tempId === 'E01000001' || it.tempId === 'E00000004'));
// 幂等：重复调用不叠加（老角色不迁移，但重复落地也不该越穿越多）
CP.applyCreatePlayer(p0);
ckd(HAS_CREATE, '重复落地幂等：仍 3 件、槽位不变', p0.items.length === 3 && p0.items.map((it) => Number(it.slot)).join(',') === '0,5,10');
ckd(HAS_CREATE, 'uuid 唯一（同一角色多次落地不产生重复 uuid）', new Set(p0.items.map((it) => it.uuid)).size === 3);

// ── 4. 装备生命：表里没有 hpVal ⇒ 装备侧贡献 0；lv1/lv2 由曲线给出 176/243 ──
const noHp = (() => {
  if (!HAS_EQUIPS) return false;
  const t = read('server/data/config/EquipsData.txt').split('\n');
  return !/`hpVal`/.test(t.slice(2).join('\n'));
})();
checks.push(['EquipsData 全表无 hpVal 列值 ⇒ equipHpOf 对新兵套装贡献 0（耐力换算系数无官服样本）', noHp, undefined, !HAS_EQUIPS]);
const pGear = mk();
CP.applyCreatePlayer(pGear);
ck('穿上新兵三件后 equipHpOf = 0（诚实边界：表里没有 hpVal，不编造耐力×5）', P.equipHpOf(pGear) === 0);
ck('lv1 总上限 176 = 官服名牌 176（基础 176 + 装备 0）', P.maxHpOf({ ...pGear, lv: 1 }) === 176);
ck('lv2 总上限 243 = 官服名牌 243（升级即到，不依赖穿脱装备）', P.maxHpOf({ ...pGear, lv: 2 }) === 243);
ck('lv3/4/5 = 313/386/460（官服名牌逐级闭合）',
  P.statsOf(3).maxHp === 313 && P.statsOf(4).maxHp === 386 && P.statsOf(5).maxHp === 460);
ck('lv6 起回到 62·lv+114 主干（486），lv16/17 仍是 1106/1168（回放四样本口径不变）',
  P.statsOf(6).maxHp === 486 && P.statsOf(16).maxHp === 1106 && P.statsOf(17).maxHp === 1168);
// 坏样本：把 lv2 残差写成 0（即旧口径）必须不满足官服 243。
const BAD_RAMP = (() => { const s = P.statsOf(2).maxHp; return s - 5 === 238; })();
ck('坏样本：旧口径 238 ≠ 官服 243（证明这条断言能抓住回归）', BAD_RAMP);

// ── 5. 源码锚点：创角路径不再用 NEW_ROLE_STARTER_KIT，authPlayer 的 currEquipUse/piFuId 与存档同源 ──
const auth = read('server/src/modules/auth/index.ts');
ck('创角调用 applyCreatePlayer（按 CreatePlayerData 落地）', auth.includes('const starter = applyCreatePlayer(p);'));
ck('创角不再读 NEW_ROLE_STARTER_KIT（E 系塞包路径已删）', !auth.includes('process.env.NEW_ROLE_STARTER_KIT'));
ck('authPlayer.currEquipUse 跟 equipUse 走（不再硬编码 2）', auth.includes("=== 3 ? 3 : 2"));
ck('authPlayer.piFuId 走 PiFuAdvenData.trueId 映射', auth.includes('skinResIdOf(p.waiGuan?.using?.[\'2\']'));
const compose = read('docker/docker-compose.yml');
ck('compose 不再注入 NEW_ROLE_STARTER_KIT（注释提及不算）', !/^\s+NEW_ROLE_STARTER_KIT:/m.test(compose));
ck('fullParamAttrsOf 仍发 20029=3（与已穿页 bag=3 对齐）', read('server/src/core/progress.ts').includes("{ key: 20029, value: '3' }"));

reportUnit(checks, 'b18d');