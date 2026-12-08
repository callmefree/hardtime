#!/usr/bin/env node
// r393 Batch 20R 门禁：强化/装备升级的「消耗口径」静态 + 纯逻辑守卫（不起服，CI 友好）。
//
// 为什么要有这条：20R 扫出两类「扣费不按官方」的根因，都是**代码与客户端查表口径分叉**——
//   ① C2S_53/54 强化恒读 StrenExpendLvData 的 verNum=0 行、用 (ver,weiDu,Lv) 做主键，
//      而客户端是 ConfigManager.getCostByLv(type, Lv, verNum)（type 决定表、行只看 Lv/verNum）；
//      ⇒ 英雄强化永远失败、TBC 线（verNum=1）拿黑铁残片顶星陨石且数量减半。
//   ② C2S_63 装备升级只扣 upgradeCostBindMoney，精气石（I0030030 / spiritItemV1）与
//      otherPlace 的 ×2、maxUpgradeJieji 卡顶全不生效；非默认版本线还按默认线取价。
// 这里把「表事实」与「调用口径」一起钉死：改回去任意一处即红。
import path from 'node:path';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(HERE, '..');
const checks = [];
const ck = (name, ok, extra = '') => checks.push([name, !!ok, extra]);

const HAVE_DATA = (() => {
  try { readFileSync(path.join(ROOT, 'server/data/config/StrenExpendLvData.txt'), 'utf8'); return true; } catch { return false; }
})();

// ── 1) 表事实（原文取样，表被悄悄改了就红） ──
if (HAVE_DATA) {
  const rows = (name) => readFileSync(path.join(ROOT, 'server/data/config/' + name), 'utf8')
    .replace(/\r\n/g, '\n').split('\n').filter((l) => l.trim()).slice(2).map((l) => l.split('`'));
  const eq = rows('StrenExpendLvData.txt');
  const hero = rows('HeroStrenExpendLvData.txt');
  const row = (t, lv, ver) => t.find((r) => Number(r[1]) === lv && Number(r[21]) === ver && Number(r[2]) === 2);
  const v0 = row(eq, 16, 0);
  const v1 = row(eq, 16, 1);
  ck('表：StrenExpendLvData ver0 lv16 part1 = I0020004;3', v0 && String(v0[4]).replace(/\r$/, '') === 'I0020004;3', v0 && String(v0[4]));
  ck('表：StrenExpendLvData ver1 lv16 part1 = I0020013;6（TBC 线换材料且翻倍）', v1 && String(v1[4]).replace(/\r$/, '') === 'I0020013;6', v1 && String(v1[4]));
  const h0 = row(hero, 0, 0);
  ck('表：HeroStrenExpendLvData ver0 lv0 part0 = I0020004;35 + gold 420', h0 && String(h0[3]).replace(/\r$/, '') === 'I0020004;35' && Number(h0[19]) === 420, h0 && String(h0[3]) + '/' + (h0 && h0[19]));
  ck('表：HeroStrenExpendLvData 只有 301 行/线（满级 300）', hero.filter((r) => Number(r[21]) === 0).length === 301);
  const up = readFileSync(path.join(ROOT, 'server/data/config/EquipsUpgradeData.txt'), 'utf8')
    .replace(/\r\n/g, '\n').split('\n').filter((l) => l.trim()).slice(2).map((l) => l.split('`'));
  ck('表：EquipsUpgradeData lv1 = 绑金 2000 + 精气 40', up.find((r) => r[0] === '1') && Number(up.find((r) => r[0] === '1')[1]) === 2000 && Number(up.find((r) => r[0] === '1')[2]) === 40);
  ck('表：EquipsUpgradeData 行 1..201（默认线 1..99 / 另一线 100..199）', up.length === 201 && up[99][0] === '100');
}

// ── 2) 纯逻辑：costOfType / maxStrenLvOf / strenNeedLvOk / spiritItemIdOf ──
if (HAVE_DATA) {
  const S = await import(path.join(ROOT, 'server/src/modules/shared/equip/strengthen.ts'));
  const U = await import(path.join(ROOT, 'server/src/modules/blacksmith/upgrade.ts'));
  ck('costOfType(2,15,0) = I0020004×3 / 绑金 16', (() => { const r = S.costOfType(2, 15, 0); return r && r.gold === 16 && r.parts[0].tempId === 'I0020004' && r.parts[0].count === 3; })());
  ck('costOfType(2,16,1) 走 TBC 线 = I0020013×6', (() => { const r = S.costOfType(2, 16, 1); return r && r.ver === 1 && r.parts[1].tempId === 'I0020013' && r.parts[1].count === 6; })());
  ck('costOfType(3,0,0) 走英雄表 = I0020004×35 / 绑金 420', (() => { const r = S.costOfType(3, 0, 0); return r && r.gold === 420 && r.parts[0].count === 35; })());
  ck('满级哨兵 = 装备 600 / 英雄 300', S.maxStrenLvOf(2) === 600 && S.maxStrenLvOf(3) === 300, S.maxStrenLvOf(2) + '/' + S.maxStrenLvOf(3));
  ck('costOfType(3,301,0) 越界 = undefined（英雄不得升过 300）', S.costOfType(3, 301, 0) === undefined);
  ck('门槛：ver0 比角色等级、ver1 比 TBC 等级', S.strenNeedLvOk(S.costOfType(2, 15, 0), 60, 0) && !S.strenNeedLvOk(S.costOfType(2, 15, 0), 7, 0)
    && !S.strenNeedLvOk(S.costOfType(2, 16, 1), 60, 0) && S.strenNeedLvOk(S.costOfType(2, 16, 1), 60, 1));
  ck('精气石：ver0 = I0030030，ver1 = ConstantData.spiritItemV1', U.spiritItemIdOf(0) === 'I0030030' && U.spiritItemIdOf(1) === 'I0030083', U.spiritItemIdOf(0) + '/' + U.spiritItemIdOf(1));
  ck('升级行：默认线 jieji+1，另一线 jieji+1+99', (() => { const a = U.upgradeRowFor(0, 0); const b = U.upgradeRowFor(1, 0); return a && b && a.lv === 1 && b.lv === 100; })());
  const E = await import(path.join(ROOT, 'server/src/modules/shared/equip/equips.ts'));
  ck('EquipsData.verNum 解析到（表头 \\r 已 trim）：F06020001 = 1', E.getEquip('F06020001') && E.getEquip('F06020001').verNum === 1, E.getEquip('F06020001') && String(E.getEquip('F06020001').verNum));
}

// ── 3) 源码守卫（rel 后缀切片；锚点坏了必红） ──
const { sourceBySuffix, handlerBodyOf } = await import(path.join(ROOT, 'tools/lib/server-src.mjs'));
const bs = sourceBySuffix('modules/blacksmith/index.ts');
ck('anchor: modules/blacksmith/index.ts 可定位', !!bs);
if (bs) {
  for (const id of ['53', '54']) {
    const hit = handlerBodyOf(bs.src, id);
    ck('handler ' + id + ' 可切片', !!hit && hit.body.length > 200);
    const body = hit ? hit.body : '';
    ck('handler ' + id + ' 用 costOfType(type, Lv, verNum)', body.includes('costOfType('));
    ck('handler ' + id + ' 用 strenNeedLvOk 双门槛', body.includes('strenNeedLvOk('));
    ck('handler ' + id + ' 不得回退老签名 costOf(', !/\bcostOf\(/.test(body));
    ck('handler ' + id + ' 不得裸比 needLv > p.lv', !/row\.needLv\s*>\s*p\.lv/.test(body));
  }
  const b53 = handlerBodyOf(bs.src, '53');
  ck('53 成功路径回推库存帧（黑铁残片数量要看得见）', !!b53 && b53.body.includes('pushItemStock(ctx, p, tempId)'));
  const b63 = handlerBodyOf(bs.src, '63');
  ck('63 扣精气石（consumeItems + pushItemStock）', !!b63 && b63.body.includes('consumeItems(p, [{ tempId: spiritItem, count: spiritNeed }])') && b63.body.includes('pushItemStock(ctx, p, spiritItem)'));
  ck('63 乘 otherPlace 的 ×2', !!b63 && b63.body.includes('const mult = cfg?.otherPlace === 1 ? 2 : 1'));
  ck('63 卡 maxUpgradeJieji', !!b63 && b63.body.includes('maxUpgradeJieji'));
  ck('63 按 verNum 取行与精气石', !!b63 && b63.body.includes('upgradeRowFor(verNum, curJieji)') && b63.body.includes('spiritItemIdOf(verNum)'));
}
const st = sourceBySuffix('modules/shared/equip/strengthen.ts');
ck('strengthen.ts 导出 STREN_TYPE_HERO / maxStrenLvOf / strenNeedLvOk',
  !!st && st.src.includes('STREN_TYPE_HERO') && st.src.includes('export function maxStrenLvOf') && st.src.includes('export function strenNeedLvOk'));
ck('strengthen.ts 主键不再含 weiDu（(ver, Lv)）', !!st && !/const key = \(ver: number, weidu/.test(st.src));
const eqsrc = sourceBySuffix('modules/shared/equip/equips.ts');
ck('equips.ts 表头 trim（防最后一列被 \\r 吃掉）', !!eqsrc && eqsrc.src.includes('idx.set(h.trim(), i)'));

let pass = 0; const fails = [];
for (const [n, ok, extra] of checks) { if (ok) pass++; else fails.push(n + (extra ? ' [' + extra + ']' : '')); }
for (const f of fails) console.log('FAIL ' + f);
console.log('checks ' + pass + '/' + checks.length);
console.log(fails.length === 0 ? 'VERDICT=B20R_DEDUCT_GATE_GREEN' : 'VERDICT=B20R_DEDUCT_GATE_RED');
process.exit(fails.length === 0 ? 0 : 1);
