// tools/check-b20u-deduct.mjs — Batch 20U 消耗/门槛回归静态门禁
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const ROOT = new URL('../', import.meta.url).pathname;
const src = (rel) => readFileSync(ROOT + rel, 'utf8');

let checks = 0;
const ck = (msg, cond) => {
  checks += 1;
  assert.ok(cond, msg);
};

// 1. strengthen.ts 英雄属性分流
const stren = src('server/src/modules/shared/equip/strengthen.ts');
ck('strengthen.ts 引用 HeroStrenLvData.txt', stren.includes('HeroStrenLvData.txt'));
ck('strengthen.ts 引用 HeroStrenPlaceData.txt', stren.includes('HeroStrenPlaceData.txt'));
ck('strenTaoBonus 传入 STREN_TYPE_HERO', stren.includes('taoZhuangRows(weidu, ty)'));

// 2. C2S_64 洗练不再是空桩
const bs = src('server/src/modules/blacksmith/index.ts');
ck('blacksmith/index.ts 引入 planEquipRefine', bs.includes('planEquipRefine'));
ck('64: 不再硬编码 jieji: 1 空回', !bs.includes('ctx.send(64, { appAttr: [], jieji: 1'));

// 3. C2S_83 藏品升星扣 CangPinXingData
const bag = src('server/src/modules/bag_equip/index.ts');
ck('bag_equip/index.ts 引入 starCostOf', bag.includes('starCostOf'));

// 4. 圣珠不再 material-log-only
const zl = src('server/src/modules/skill_talent/zhanlu.ts');
ck('zhanlu.ts 移除 material-log-only', !zl.includes('material-log-only'));
ck('zhanlu.ts 调用 payCostAndItems', zl.includes('payCostAndItems'));

// 5. 神秘商店 227 不再回落到 money；地晶商店 2032 走 wallet:10063
const shop = src('server/src/modules/shop/index.ts');
ck('shop/index.ts 227 无 purseOf ?? money 回落', !shop.includes("purseOf(row.moneyType) ?? 'money'"));
ck('shop/index.ts 2032 传入 wallets', shop.includes('wallets: p.wallets'));
const b4 = src('server/src/modules/shared/misc/b4misc.ts');
ck('b4misc.ts 处理 10063 wallet', b4.includes("wallet:' + key"));

// 6. 世界 BOSS 1787 校验 ticket；副本 fubenStart 校验 ffConsumeFubenTickets
const wb = src('server/src/modules/shared/combat/worldboss.ts');
ck('worldboss.ts sjJoin 校验 no-ticket', wb.includes("reason: 'no-ticket'"));
const fr = src('server/src/modules/fuben_room/index.ts');
ck('fuben_room/index.ts 调用 ffConsumeFubenTickets', fr.includes('ffConsumeFubenTickets'));

// 7. 钓鱼 669 校验 fishFeed；西游 215 校验 refreshCost
const ap = src('server/src/modules/shared/activity/actplay.ts');
ck('actplay.ts 读取 LbFishData.txt', ap.includes('LbFishData.txt'));
const gm = src('server/src/modules/gm/index.ts');
ck('gm/index.ts 215 校验 refreshCost', gm.includes('st.refreshCost'));

console.log(`B20U_DEDUCT_GATE_GREEN checks=${checks}`);
