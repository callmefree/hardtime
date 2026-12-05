// L9 商店购买 221/222 + 活动兑换（HalfYear 1317/1318、AprilFools 908）。
//
// 客户端依据：ShopView 发 221 拉限购、222{key:shopId,value:count} 购买，回 Int4StrMsg + S2C_11 货币；
// HalfYearExchangeDlg 发 1317 拉面板、1318{intValue:数量,strValue:兑换 id} 兑换（无 resp 类型 ⇒ 只判 code）；
// AprilFoolsExchangeDlg 同理走 908。兑换币 id 从表读（1.0.486：庆典币 I0120071 / 翠枝徽章 I0120070）。
import { MpClient, item, sleep, fmtFrame } from '../../mp5/lib.mjs';
import { tracker, waitWorld, byAcc, countOf, waitNewFrame } from '../lib.mjs';
import { hyExchangeItemId, hyExchangeRows } from '../../../server/src/modules/activity/halfyear.ts';
import { afExchangeCoinId } from '../../../server/src/modules/shared/activity/aprilremain.ts';

export const meta = {
  id: 'L9',
  title: '商店购买 + 活动兑换',
  // 夹具（非被测动作）：world 副本；GM addItem 种半周年币 I0120071×500 与愚人节币 I0120070×500；
  //   基线半周年兑换台账 halfyear.ex[1]=205（server/data/world.json）。
  // 被测动作：C2S_221/222 商店、1317/1318 半周年兑换、908 愚人节兑换（被删 id 必须 -1）。
  fixtures: ['GM addItem 兑换币 500×2', '基线 halfyear.ex[1]=205'],
};

export async function run(env) {
  const tr = tracker();
  const role = env.roles.find((r) => r.acc === 'test1');
  const HY_COIN = hyExchangeItemId();
  const AF_COIN = afExchangeCoinId();
  const c = new MpClient({ port: env.port, codec: env.codec, tag: 'shop' });
  await c.open();
  const login = await c.login('test1', role.id);
  tr.step('登录 test1', login.ok, login.ok ? 'ok' : 'step=' + login.step);
  if (!login.ok) { c.close(); return tr; }
  await sleep(500);

  // ① 商店面板 221 + 购买 222（挑一条 money 档的限购行）
  c.clear();
  const u221 = await c.send(221, {}, { wait: 0 });
  const f221 = await c.waitCode(221, u221, 8000);
  const limits = f221?.body?.limitlist ?? [];
  tr.step('C2S_221 商店限购列表非空', f221?.code === 0 && limits.length >= 1, fmtFrame(f221) + ' rows=' + limits.length);
  const shopRow = limits.find((x) => Number(x.counter ?? 0) > 0) ?? limits[0];
  const shopId = String(shopRow?.itemId ?? '');
  const beforeMoney = Number(byAcc(JSON.parse(await (async () => { const { readFileSync } = await import('node:fs'); return readFileSync(env.worldPath, 'utf8'); })()), 'test1')?.money ?? 0);
  c.clear();
  const u222 = await c.send(222, { key: shopId, value: 1 }, { wait: 0 });
  const f222 = await c.waitCode(222, u222, 10000);
  const w1 = await waitWorld(env.worldPath, (snap) => Number(byAcc(snap, 'test1')?.money ?? 0) < beforeMoney, 10000);
  // 差值口径（Batch 13E）：222 的 intValue 是「剩余限购次数」，买 1 次必须正好减 1；货币必须正好减价格。
  const left222 = Number(f222?.body?.intValue ?? NaN);
  const leftWant = Number(shopRow?.count ?? 0) >= 0 ? Number(shopRow.count) - 1 : -1; // -1 = 不限购，原样回 -1
  tr.step('C2S_222 购买回 Int4StrMsg 且存档货币减少、限购次数 -1',
    f222?.code === 0 && Number(byAcc(w1, 'test1')?.money ?? 0) < beforeMoney && left222 === leftWant,
    'shopId=' + shopId + ' code=' + f222?.code + ' money ' + beforeMoney + '→' + byAcc(w1, 'test1')?.money
      + ' 限购 ' + shopRow?.count + '→' + left222 + ' 期望=' + leftWant);

  // ② 半周年兑换：先种兑换币（隔离副本），再 1317 → 1318 → 再 1317 验次数
  await c.send(9, { str: 'addItem,' + HY_COIN + ',500' }, { wait: 300 });
  c.clear();
  const u1317 = await c.send(1317, {}, { wait: 0 });
  const f1317 = await c.waitCode(1317, u1317, 8000);
  const hyRowsPanel = f1317?.body?.huodongdata ?? [];
  tr.step('C2S_1317 半周年兑换面板 = 当前表行数且币数 > 0',
    f1317?.code === 0 && hyRowsPanel.length === hyExchangeRows().length && Number(f1317.body?.ydAllcount ?? 0) > 0,
    'rows=' + hyRowsPanel.length + ' 表=' + hyExchangeRows().length + ' ydAllcount=' + f1317?.body?.ydAllcount);
  const buyRow = hyExchangeRows().find((r) => Number(r.currPrice) > 0 && Number(r.buyNum) < 0);
  // 兑换前该档的已换次数（面板真值），后续必须恰好 +1（旧版只判 >=1，基线 205 让它恒真）。
  const exBefore = Number((hyRowsPanel.find((x) => String(x.strValue) === String(buyRow?.id))?.intValue) ?? 0);
  const before1318 = c.frames.filter((f) => f.id === 1318).length;
  await c.send(1318, { intValue: 1, strValue: String(buyRow?.id ?? '') }, { wait: 0 });
  const f1318 = await waitNewFrame(c, 1318, before1318, 10000);
  tr.step('C2S_1318 兑换现存档位回 code=0', !!f1318 && f1318.code === 0,
    'id=' + buyRow?.id + ' price=' + buyRow?.currPrice + ' code=' + f1318?.code);
  c.clear();
  const u1317b = await c.send(1317, {}, { wait: 0 });
  const f1317b = await c.waitCode(1317, u1317b, 8000);
  const rowAfter = (f1317b?.body?.huodongdata ?? []).find((x) => String(x.strValue) === String(buyRow?.id));
  tr.step('兑换后 1317 该档已换次数 == 兑换前+1（' + exBefore + '→' + rowAfter?.intValue + '）且币数减少',
    Number(rowAfter?.intValue ?? -1) === exBefore + 1 && Number(f1317b?.body?.ydAllcount ?? 0) < Number(f1317?.body?.ydAllcount ?? 0),
    'intValue=' + exBefore + '→' + rowAfter?.intValue + ' 币 ' + f1317?.body?.ydAllcount + '→' + f1317b?.body?.ydAllcount);

  // ③ 愚人节兑换：被删 id 必须失败、现存 id 成功（1.0.486 换表后的红线）
  await c.send(9, { str: 'addItem,' + AF_COIN + ',500' }, { wait: 300 });
  const b908 = c.frames.filter((f) => f.id === 908).length;
  await c.send(908, { intValue: 1, strValue: '39' }, { wait: 0 });
  const bad = await waitNewFrame(c, 908, b908, 8000);
  tr.step('C2S_908 请求 1.0.486 已删 id 39 回 code=-1', !!bad && bad.code === -1, 'code=' + bad?.code);
  const b908b = c.frames.filter((f) => f.id === 908).length;
  await c.send(908, { intValue: 1, strValue: '1' }, { wait: 0 });
  const good = await waitNewFrame(c, 908, b908b, 10000);
  tr.step('C2S_908 现存 id=1 兑换回 code=0', !!good && good.code === 0, 'code=' + good?.code);

  // ④ 存档：愚人节限购台账 + 半周年兑换台账落盘
  const exWant = exBefore + 1;
  const w2 = await waitWorld(env.worldPath, (snap) => {
    const p = byAcc(snap, 'test1');
    // 半周年兑换台账 = p.halfyear.ex（hyStateOf 的写入点）；愚人节限购 = p.newyear['ny:april:1']。
    return Number(p?.halfyear?.ex?.[String(buyRow?.id ?? '')] ?? 0) === exWant && Number(p?.newyear?.['ny:april:1'] ?? 0) === 1;
  }, 12000);
  const p2 = byAcc(w2, 'test1');
  tr.step('存档：半周年 ex[' + buyRow?.id + '] == 兑换前+1（' + exBefore + '→' + exWant + '）且愚人节限购=1',
    Number(p2?.halfyear?.ex?.[String(buyRow?.id ?? '')] ?? 0) === exWant && Number(p2?.newyear?.['ny:april:1'] ?? 0) === 1,
    'ex=' + JSON.stringify(p2?.halfyear?.ex ?? null) + ' ny=' + JSON.stringify(p2?.newyear ?? null));
  c.close();
  return tr;
}