// 第 226 轮：1304（魔盒清腐化）离线单测。
// 客户端 client-hot/MagicCorruptionView 的 mohe_btn_03 确认弹窗用 EquipsStageData.jinghua 列显示消耗，
// S2C_1304 只读 code（0=成功）不读 body ⇒ 服务端必须真扣这笔消耗并删掉 ItemRecord.fuhua。
// 腐化属性数值本身没有仓库内数据源（1303 生成侧仍 deferred-external），本测只验「清除 + 真扣费 + 幂等拒绝」。
import { mbClear } from '../server/src/modules/shop/magicbox.ts';
import { fgStageOf } from '../server/src/modules/blacksmith/forge.ts';

const fails = [];
let pass = 0;
const ck = (name, cond, extra = '') => {
  if (cond) pass++; else fails.push(name);
  console.log((cond ? 'ok   ' : 'FAIL ') + name + (extra ? '  ' + extra : ''));
};

const FUHUA = { type: 1, attr: [{ attrName: 'atk', attrParam: '10', quality: 3 }] };
const mkItem = (over = {}) => ({ uuid: 'u-1304', tempId: 'E1010001', count: 1, bag: 0, slot: 3, itemLv: 1, fuhua: FUHUA, ...over });
const mkPlayer = (items) => ({ id: 'role-1304', name: 'p-1304', lv: 100, items });

// A) 档位表：真实配置值（第 1 行 I0030104,1 精华 / I0030098,1 腐化）
const s1 = fgStageOf(1);
ck('档位 1 的 jinghuaCost 取自 EquipsStageData（I0030104x1）', s1.jinghuaCost?.tempId === 'I0030104' && s1.jinghuaCost?.count === 1, JSON.stringify(s1.jinghuaCost));
ck('档位 1 的 fuhuaCost 归 1303 侧（I0030098x1，1304 不扣）', s1.fuhuaCost?.tempId === 'I0030098' && s1.fuhuaCost?.count === 1, JSON.stringify(s1.fuhuaCost));
ck('越界等级走最后一档（不会抛/不会空）', fgStageOf(9999).jinghuaCost?.tempId === 'I0030104', JSON.stringify(fgStageOf(9999).jinghuaCost));

// B) 拒绝路径：无 uuid / 无道具 / 无腐化 / 无消耗道具
ck('空 uuid -> no_uuid', mbClear(mkPlayer([mkItem()]), '').msg === 'no_uuid');
ck('道具不存在 -> no_item', mbClear(mkPlayer([mkItem()]), 'u-none').msg === 'no_item');
ck('没有腐化 -> no_fuhua（不白扣）', mbClear(mkPlayer([mkItem({ fuhua: undefined })]), 'u-1304').msg === 'no_fuhua');
const poor = mkPlayer([mkItem()]);
const rPoor = mbClear(poor, 'u-1304');
ck('缺精华道具 -> not_enough_I0030104', rPoor.msg === 'not_enough_I0030104' && rPoor.ok === false, String(rPoor.msg));
ck('扣费失败时腐化状态原样保留', poor.items[0].fuhua !== undefined);

// C) 成功路径：真扣 1 个精华，腐化清除，其它字段一字不动
const it = mkItem({ random: { mainAttr: [], specificAttr: [], appAttr: [] } });
const p = mkPlayer([it, { uuid: 'u-jh', tempId: 'I0030104', count: 2, bag: 0, slot: 4 }]);
const r = mbClear(p, 'u-1304');
ck('成功返回 ok + 真实消耗', r.ok === true && r.cost?.tempId === 'I0030104' && r.cost?.count === 1, JSON.stringify(r.cost));
ck('腐化被清除（fuhua === undefined）', it.fuhua === undefined);
ck('精华道具真扣 1（2 -> 1）', p.items.find((x) => x.uuid === 'u-jh').count === 1, 'count=' + p.items.find((x) => x.uuid === 'u-jh').count);
ck('道具本身仍存在（uuid/tempId/count/bag/slot 不变）', it.uuid === 'u-1304' && it.tempId === 'E1010001' && it.count === 1 && it.bag === 0 && it.slot === 3);
ck('random 属性不被 1304 动', it.random && Array.isArray(it.random.mainAttr));

// D) 幂等：清完再发一次必须是 no_fuhua（客户端连点不会白扣第二笔）
const r2 = mbClear(p, 'u-1304');
ck('已清过再发 -> no_fuhua 且不再扣费', r2.ok === false && r2.msg === 'no_fuhua' && p.items.find((x) => x.uuid === 'u-jh').count === 1, String(r2.msg));

// E) 精华刚好用完时道具行被移除（consumeN 语义），不残留 count=0 行
const it2 = mkItem({ uuid: 'u-1304-b' });
const p2 = mkPlayer([it2, { uuid: 'u-jh2', tempId: 'I0030104', count: 1, bag: 0, slot: 5 }]);
const r3 = mbClear(p2, 'u-1304-b');
ck('精华刚好 1 个时也能清（边界）', r3.ok === true);
ck('扣到 0 的道具行被移除（不留 count=0）', !p2.items.some((x) => x.uuid === 'u-jh2'), JSON.stringify(p2.items.map((x) => x.tempId + 'x' + x.count)));

// F) 货币型消耗走钱包字段（按 EquipsStageData 现值应为道具，这里只做语义守卫）
ck('当前所有档位的 jinghua 都是道具而非货币（若不是，本测需补钱包分支）', (() => {
  for (const lv of [1, 25, 45, 75, 115, 155, 195, 999]) {
    const c = fgStageOf(lv).jinghuaCost;
    if (!c || /^[0-9]/.test(c.tempId)) return false;
  }
  return true;
})());

console.log('');
if (fails.length) { console.log('MAGICBOX1304_UNIT FAIL pass=' + pass + ' fail=' + fails.length + ' ' + fails.slice(0, 8).join(' | ')); process.exit(1); }
console.log('MAGICBOX1304_UNIT OK pass=' + pass + ' fail=0');
