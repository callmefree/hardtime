// r364 Batch 18K：S2C_1 AuthPlayer.items 按槽位展开（选角页穿新兵套装）+ 官服同形断言。
//
// 依据：/workspace/.tmp/b18j/report.md §1（客户端 HomeEnterDlg 硬编码 currEquipUse:2，
//       UserModelComp.showPlayer 按 v[5](YIFU)/v[10](KUZI) 裸下标取模型 ⇒ 稀疏数组裸上身）；
//       captures/official/20261206-0015-newbie-pal（官服 16 项定长、下标=槽位、空槽空 ItemInfo）。
// 数据纪律：server/data 是 gitignored 的本地/线上表，CI 干净 checkout 没有它（同 b18a/b18d 的 HAS_DATA 口径）。
//   wornEquipSlots 会经 itemInfoOf → getEquip 读 EquipsData，所以依赖表的断言在干净树里 skip（而不是红）；
//   纯函数/源码锚点/官方抓包形状断言照常跑，不因缺表失去门禁。
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import protobuf from 'protobufjs';
import { reportUnit } from './_harness.mjs';

const ROOT = new URL('../../', import.meta.url);
const read = (p) => readFileSync(new URL(p, ROOT), 'utf8');
const at = (p) => path.join(fileURLToPath(ROOT), p);
const HAS_EQUIPS = existsSync(at('server/data/config/EquipsData.txt'));
const HAS_CAP = existsSync(at('captures/official/20261206-0015-newbie-pal/frames-decoded.jsonl'));
const PV = await import('../../server/src/core/playerview.ts');

const checks = [];
const ck = (n, c, extra) => checks.push([n, !!c, extra]);
/** 依赖 gitignored 表的断言：干净树（CI）里 skip，有表时照常断言。 */
const ckd = (n, c, extra) => checks.push([n, !!c, extra, HAS_EQUIPS ? undefined : 'no server/data']);

const worn = (items) => ({ id: 'p', accountId: 'a', name: 'n', race: 1, vocation: 6, sex: 0, lv: 7, exp: 0,
  mapId: 'm1001', mapX: 0, mapY: 0, money: 0, gold: 0, createdAt: 1, items, tasks: [], acceptable: [], doneTasks: [], equipUse: 3 });
const STARTER = [
  { uuid: 'u0', tempId: 'F01000001', count: 1, bag: 3, slot: 0 },
  { uuid: 'u5', tempId: 'F01000022', count: 1, bag: 3, slot: 5 },
  { uuid: 'u10', tempId: 'F01000027', count: 1, bag: 3, slot: 10 },
];

// ── 1. 槽位数常量：与客户端 BodyEquipParts 一致（client-hot/ItemConst.ts 的 16 个部位）──
ck('槽位数 = 16（客户端 BodyEquipParts：ZHUSHOU 0 … SHIPIN2 15）', PV.EQUIP_SLOT_COUNT === 16);

// ── 2. 页号口径（纯逻辑，不读表）：equipUse 优先；老档缺省按 bag 有货回退 ──
ck('equipUse=3 ⇒ 发 bag3', PV.wornEquipBag(worn(STARTER)) === 3);
ck('equipUse=2 ⇒ 发 bag2（冒险页）', PV.wornEquipBag({ ...worn([{ uuid: 'a', tempId: 'F01000008', count: 1, bag: 2, slot: 5 }]), equipUse: 2 }) === 2);
const legacy3 = worn(STARTER); delete legacy3.equipUse;
ck('老档无 equipUse 且 bag3 有货 ⇒ 3（与 20029=3 同源）', PV.wornEquipBag(legacy3) === 3);
const legacy2 = worn([{ uuid: 'a', tempId: 'F01000008', count: 1, bag: 2, slot: 5 }]); delete legacy2.equipUse;
ck('老档无 equipUse 且只有 bag2 ⇒ 2（不把冒险页装备发成空）', PV.wornEquipBag(legacy2) === 2);
const both = worn([...STARTER, { uuid: 'x', tempId: 'F02000005', count: 1, bag: 2, slot: 0 }]); delete both.equipUse;
ck('bag2+bag3 同时有货、无 equipUse ⇒ 3（官服 20029 口径）', PV.wornEquipBag(both) === 3);
ck('空 items 的号不抛错（bag 都空 ⇒ 3，发 16 个空槽）', PV.wornEquipBag(worn([])) === 3);

// ── 3. 槽位展开（读 EquipsData ⇒ 干净树 skip）──
const slots = HAS_EQUIPS ? PV.wornEquipSlots(worn(STARTER)) : null;
ckd('定长 16（官服 20261206-0015-newbie-pal 同长）', slots && slots.length === 16, 'len=' + slots?.length);
ckd('槽位 0/5/10 = F01000001/F01000022/F01000027（客户端 v[5]/v[10] 取得到）',
  slots && String(slots[0].tempId) === 'F01000001' && String(slots[5].tempId) === 'F01000022' && String(slots[10].tempId) === 'F01000027',
  slots ? [0, 5, 10].map((i) => i + ':' + slots[i].tempId).join(' ') : '');
ckd('实槽 currIndexX=3 / currIndexY=槽位（客户端建 NetData 装备表用）',
  slots && slots[5].currIndexX === 3 && slots[5].currIndexY === 5 && slots[10].currIndexY === 10);
ckd('空槽是空对象（无 tempId，不会把别的装备塞进空位）',
  slots && slots.filter((s) => !s.tempId).length === 13 && Object.keys(slots[1]).length === 0,
  'empty=' + slots?.filter((s) => !s.tempId).length);
const weird = HAS_EQUIPS ? PV.wornEquipSlots(worn([
  { uuid: 'a', tempId: 'F01000022', count: 1, bag: 3, slot: 5 },
  { uuid: 'b', tempId: 'F01000099', count: 1, bag: 3, slot: 5 },
  { uuid: 'c', tempId: 'F01000088', count: 1, bag: 3, slot: 99 },
])) : null;
ckd('同槽多件保留第一件、越界槽位丢弃（不撑爆 16）',
  weird && weird.length === 16 && String(weird[5].tempId) === 'F01000022' && !weird.some((s) => String(s.tempId) === 'F01000088'));

// ── 4. 坏样本：稀疏拼接（旧实现）下 v[5]/v[10] 必然落空 ⇒ 判据能抓住回归 ──
const sparse = STARTER.map((it) => ({ tempId: it.tempId, currIndexY: it.slot }));
ck('坏样本：稀疏数组 v[5]/v[10] 取不到（旧实现裸上身）', !sparse[5]?.tempId && !sparse[10]?.tempId, 'sparseLen=' + sparse.length);

// ── 5. 编码形状：空槽在线上是 3a00（tag7 + 长度 0 的空 ItemInfo），与官服逐字节同形 ──
const root = protobuf.loadSync(at('proto/hot/gamepb.proto'));
const AT = root.lookupType('AuthPlayer');
// 用最小合法 ItemInfo 构造（不读表），只验形状与空槽编码。
const fakeSlots = Array.from({ length: 16 }, () => ({}));
fakeSlots[5] = { tempId: 'F01000022', uuid: 'u5', count: 1, currIndexX: 3, currIndexY: 5 };
fakeSlots[10] = { tempId: 'F01000027', uuid: 'u10', count: 1, currIndexX: 3, currIndexY: 10 };
const body = { lv: 7, race: 1, vocation: 6, id: 'x', name: 'n', items: fakeSlots, currEquipUse: 3, piFuId: 'PFID00094', tbcLv: 0, qsHuanHuaId: '' };
const hex = Buffer.from(AT.encode(AT.create(body)).finish()).toString('hex');
const back = AT.toObject(AT.decode(Buffer.from(hex, 'hex')), { longs: String, defaults: false, arrays: true });
ck('编码后仍是 16 项、槽位 5/10 保留',
  back.items.length === 16 && back.items[5].tempId === 'F01000022' && back.items[10].tempId === 'F01000027');
ck('空槽在线上是 3a00（空 ItemInfo 子消息，官服同形）',
  (hex.match(/3a00/g) ?? []).length === 14, 'count=' + (hex.match(/3a00/g) ?? []).length);

// ── 6. 官服抓包形状对拍（抓包是 gitignored 夹具，干净树 skip）──
let official = null;
if (HAS_CAP) {
  const LT = root.lookupType('LoginAuthRes');
  const hit = readFileSync(at('captures/official/20261206-0015-newbie-pal/frames-decoded.jsonl'), 'utf8')
    .split('\n').filter(Boolean).map(JSON.parse).find((r) => r.name === 'LoginAuthRes');
  if (hit) official = LT.toObject(LT.decode(Buffer.from(hit.hex, 'hex')), { longs: String, defaults: false, arrays: true });
}
const pal = official?.players?.[0] ?? null;
const capc = (n, c, extra) => checks.push([n, !!c, extra, HAS_CAP ? undefined : 'no captures/official']);
capc('官服 S2C_1 圣骑士新号 items 也是定长 16', !!pal && (pal.items ?? []).length === 16, 'len=' + (pal?.items ?? []).length);
capc('官服同槽位：v[0]/v[5]/v[10] = F01000001/F01000022/F01000027（与我方同形）',
  !!pal && String(pal.items[0].tempId) === 'F01000001' && String(pal.items[5].tempId) === 'F01000022' && String(pal.items[10].tempId) === 'F01000027');
capc('官服实槽 currIndexX 恒 3（已穿页口径一致）',
  !!pal && pal.items.filter((i) => i.tempId).every((i) => i.currIndexX === 3),
  'x=' + (pal?.items ?? []).filter((i) => i.tempId).map((i) => i.currIndexX).join(','));
capc('官服空槽无 tempId（空 ItemInfo，不是缺项）',
  !!pal && pal.items.filter((i) => !i.tempId).length === 4, 'empty=' + (pal?.items ?? []).filter((i) => !i.tempId).length);
capc('官服 piFuId 恒有值（PFID00094）', !!pal && String(pal.piFuId) === 'PFID00094', 'piFuId=' + pal?.piFuId);

// ── 7. 源码锚点：authPlayer 走槽位展开，不再 bag2+bag3 稀疏拼接 ──
const auth = read('server/src/modules/auth/index.ts');
ck('authPlayer.items 走 wornEquipSlots（按槽位展开）', auth.includes('items: wornEquipSlots(p),'));
ck('authPlayer 不再 bag2+bag3 稀疏拼接', !auth.includes('...equipListOf(p, 2), ...equipListOf(p, 3)'));
ck('authPlayer.currEquipUse 仍与 equipUse 同源（18D 口径不回退）', auth.includes('=== 3 ? 3 : 2'));
ck('authPlayer.piFuId 仍走 PiFuAdvenData.trueId 映射', auth.includes('skinResIdOf(p.waiGuan?.using?.[\'2\']'));
ck('piFuId 缺皮肤位时回落到同职业默认皮肤（老档不迁移也有皮肤）', auth.includes('|| skinResIdOf(defaultSkinOf(p.race, p.vocation))'));
ck('playerview 导出了槽位展开入口（wornEquipSlots / wornEquipBag）',
  read('server/src/core/playerview.ts').includes('export function wornEquipSlots('));

reportUnit(checks, 'b18k');