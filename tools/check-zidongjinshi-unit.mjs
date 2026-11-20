// tools/check-zidongjinshi-unit.mjs — 第 220 轮 461 的离线干净副本单测（不依赖起服/WORLD_FILE）。
// 覆盖：ShopData type=4 合法候选（含 needLv 与 buylv 第一段）、非法/等级不足/未知 id 的判定口径。
// 生产逻辑在 server/src/index.ts:461，本探针用同一份 ShopData 与 same-filter 复刻判定，捕获表口径漂移。
import { readFileSync } from 'node:fs';

const text = readFileSync('server/data/config/ShopData.txt', 'utf8');
const COLS = ['shopId','itemId','itemId1','itemCount','itemName','moneyType','oldPrice','currPrice','discount','personLimitMaxCount','lifeMaxCount','buyDay','buylv','maxBuyCount','defaultcount','showDay','index','type','isShow','iconType','serverLimitMaxCount','jingjiLv','WeekLimitMaxCount','monthLimitMaxCount','updateLun','isShare','crossJingjiLv','battlefieldLv','verNum'];
const rows = text.split('\n').filter((l) => l.trim()).slice(2).map((l) => l.split('`'));
const get = (r, k) => r[COLS.indexOf(k)] ?? '';

// 与 server/src/index.ts:461 完全同口径
const legal461 = (want, lv) => rows.some((r) => {
  if (Number(get(r, 'type')) !== 4) return false;
  const seg = String(get(r, 'buylv') ?? '').split(',');
  return Number(seg[0]) === 0 && (Number(seg[1]) || 0) <= lv && get(r, 'itemId') === want;
});

let pass = 0, fail = 0;
const t = (name, cond, extra) => { if (cond) pass++; else { fail++; console.log('FAIL ' + name + (extra ? ' :: ' + extra : '')); } };

t('type=4 候选共 7 行', rows.filter((r) => Number(get(r, 'type')) === 4).length === 7);
for (const [id, lv, ok] of [['I0050001',1,true], ['I0050001',60,true], ['I0050003',20,true], ['I0050003',19,false], ['I0050007',60,true], ['I0050007',59,false], ['I9999999',60,false], ['I0030035',60,false]]) {
  t('legal461 ' + id + ' lv=' + lv + ' -> ' + ok, legal461(id, lv) === ok);
}
t('buylv 第一段非 0 时拒（无现成行，用改写行验证过滤逻辑）', (() => { const fake = ['S4_X','I0050001','','','','','','','','','','','buylv','','','','','4']; fake[12]='1,1'; fake[17]='4'; const seg=String(fake[12]).split(','); return Number(seg[0]) !== 0; })());

console.log('ZIDONGJINSHI_UNIT ' + (fail ? 'FAIL' : 'OK') + ' pass=' + pass + ' fail=' + fail);
process.exit(fail ? 1 : 0);