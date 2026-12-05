// L7 拍卖：挂牌 164 → 列表 163/171 → 购买 162 → 卖家入账（156 邮件 + 169 成交记录）。
//
// 客户端依据：AuctionManager.sellItem 发 164；购买页读 S2C_163.pmUnionList（按 tempId 聚合）；
// 详情 171 拿挂牌 id；购买 162{str:挂牌 id}（无 S2C_162，客户端靠 163 刷新 + 10 背包增量）；
// 卖家入账在 11（money）与 156（邮件推送）/169（成交记录）。
import { readFileSync, writeFileSync } from 'node:fs';
import { MpClient, item, sleep, fmtFrame } from '../../mp5/lib.mjs';
import { tracker, waitWorld, byAcc, countOf, waitNewFrame } from '../lib.mjs';

export const meta = {
  id: 'L7',
  title: '拍卖：挂牌→购买→卖家入账',
  // 夹具（非被测动作）：world 副本里给 test1 预置一件 uuid=loop-l7-sell 的可挂牌物品（I0050001×3）、
  //   清空 auctions/mails；基线 test2 背包已有 204×I0050001（所以「买家拿到」必须按差值断言）。
  // 被测动作：C2S_164 挂牌、163 列表、171 详情、162 购买、156 成交通知、169 成交记录。
  fixtures: ['预置 loop-l7-sell（I0050001×3）', '清空 test1.auctions/mails', 'test2 基线 204×I0050001'],
};

export async function run(env) {
  const tr = tracker();
  const roles = env.roles.slice(0, 2);
  // 预置：给卖家一件可挂牌的普通物品（隔离副本，不动真实存档）。
  await env.stop();
  const ITEM = 'I0050001';
  {
    const w = JSON.parse(readFileSync(env.worldPath, 'utf8'));
    const a = byAcc(w, 'test1');
    a.items = (a.items ?? []).filter((i) => String(i.tempId) !== ITEM);
    a.items.push({ uuid: 'loop-l7-sell', tempId: ITEM, count: 3, bag: 0, slot: 300 });
    a.auctions = [];
    a.mails = [];
    writeFileSync(env.worldPath, JSON.stringify(w, null, 2));
  }
  await env.start();

  const A = new MpClient({ port: env.port, codec: env.codec, tag: 'seller' });
  const B = new MpClient({ port: env.port, codec: env.codec, tag: 'buyer' });
  await Promise.all([A.open(), B.open()]);
  const la = await A.login(roles[0].acc, roles[0].id);
  const lb = await B.login(roles[1].acc, roles[1].id);
  tr.step('卖家/买家登录', la.ok && lb.ok, 'A=' + la.ok + ' B=' + lb.ok);
  if (!(la.ok && lb.ok)) { A.close(); B.close(); return tr; }
  await sleep(400);

  // ① 挂牌
  A.clear();
  const u164 = await A.send(164, { id: 'loop-l7-sell', count: 1, type: 0, ykPrice: 100, itemName: ITEM, itemX: 0, itemY: 300, sellType: 0 }, { wait: 0 });
  const f164 = await A.waitCode(164, u164, 8000);
  const listing = ((f164?.body?.pmList ?? [])[0]) ?? null;
  const listingId = String(listing?.id ?? '');
  tr.step('C2S_164 挂牌回 PaiMaiList（拿到挂牌 id）', f164?.code === 0 && !!listingId,
    fmtFrame(f164) + ' listingId=' + listingId + ' price=' + listing?.price);
  if (!listingId) { A.close(); B.close(); return tr; }

  // ② 买家看列表（163 主动拉）与详情（171）
  B.clear();
  const u163 = await B.send(163, { currentPage: 0 }, { wait: 0 });
  const f163 = await B.waitCode(163, u163, 8000);
  const union = (f163?.body?.pmUnionList ?? []).find((g) => String(g.id) === ITEM);
  // 旧版只判「有 I0050001 这一组」，但种子挂单里本来就有别人卖的 I0050001 ⇒ 假绿。
  // 现在要求该组的 lessCost 等于本次挂牌价 100（即包含本场挂牌）。
  tr.step('C2S_163 买家列表能看到本场挂牌（同 tempId 聚合里最低价=100）',
    !!union && Number(union.lessCost) === 100,
    fmtFrame(f163) + ' union=' + JSON.stringify(union ?? null).slice(0, 120));
  B.clear();
  const u171 = await B.send(171, { itemId: ITEM }, { wait: 0 });
  const f171 = await B.waitCode(171, u171, 8000);
  const hit171 = (f171?.body?.pmList ?? []).find((x) => String(x.id) === listingId);
  tr.step('C2S_171 详情让买家拿到挂牌 id', !!hit171, fmtFrame(f171) + ' id=' + hit171?.id + ' seller=' + hit171?.sellerId);

  // ③ 购买 162（无回包，靠 10 背包增量 + 163 刷新 + 卖家 156/169）
  const sellerMoney0 = Number(byAcc(JSON.parse(readFileSync(env.worldPath, 'utf8')), 'test1')?.money ?? 0);
  const buyerMoney0 = Number(byAcc(JSON.parse(readFileSync(env.worldPath, 'utf8')), 'test2')?.money ?? 0);
  const buyer0 = countOf(byAcc(JSON.parse(readFileSync(env.worldPath, 'utf8')), 'test2'), ITEM);
  B.clear(); A.clear();
  const before10 = B.frames.filter((f) => f.id === 10).length;
  await B.send(162, { str: listingId, price: 100, ly: 0 }, { wait: 0 });
  const f10 = await waitNewFrame(B, 10, before10, 10000, (fr) =>
    [...(fr.body?.addList ?? []), ...(fr.body?.uptList ?? [])].some((x) => String(x.tempId) === ITEM));
  const touch = [...(f10?.body?.addList ?? []), ...(f10?.body?.uptList ?? [])].find((x) => String(x.tempId) === ITEM);
  tr.step('C2S_162 购买后买家收到 S2C_10 背包增量（新格 add 或叠堆 upt）', !!touch,
    fmtFrame(f10) + ' 命中=' + (touch ? touch.tempId + 'x' + touch.count : 'none'));
  // 差值断言：买家基线 204，成交 1 件 ⇒ 恰好 205；卖家 3 件挂 1 件后剩 2 件 ⇒ 恰好 2。
  const wAfter = await waitWorld(env.worldPath, (snap) => countOf(byAcc(snap, 'test2'), ITEM) === buyer0 + 1, 10000);
  const buyerGot = countOf(byAcc(wAfter, 'test2'), ITEM);
  const sellerLeft = countOf(byAcc(wAfter, 'test1'), ITEM);
  tr.step('存档：物品从卖家转到买家（买家 ' + buyer0 + '→' + buyerGot + '，卖家剩 ' + sellerLeft + '）',
    buyerGot === buyer0 + 1 && sellerLeft === 2,
    '买家 ' + ITEM + '=' + buyer0 + '→' + buyerGot + '；卖家剩=' + sellerLeft);

  // ④ 卖家入账：money 增长（扣税后）+ 156 邮件推送 + 169 成交记录
  await sleep(1200);
  const w2 = await waitWorld(env.worldPath, (snap) => Number(byAcc(snap, 'test1')?.money ?? 0) > sellerMoney0, 10000);
  const sellerMoney1 = Number(byAcc(w2, 'test1')?.money ?? 0);
  const buyerMoney1 = Number(byAcc(w2, 'test2')?.money ?? 0);
  // 差额钉死：挂牌价 100 ⇒ 卖家 +100、买家 -100（旧版只判「卖家涨了」，买家是否真扣款没证）。
  tr.step('卖家货款到账（+100）且买家扣款（-100）',
    sellerMoney1 === sellerMoney0 + 100 && buyerMoney1 === buyerMoney0 - 100,
    '卖家 ' + sellerMoney0 + '→' + sellerMoney1 + '；买家 ' + buyerMoney0 + '→' + buyerMoney1);
  const f156 = A.of(156).find((f) => f.code === 0) ?? null;
  // 只判「有 156」不够：成交邮件必须带本场挂牌 id（au-sold-<listingId>）与 title=market_title。
  const soldMail = (f156?.body?.list ?? []).find((m) => String(m.id) === 'au-sold-' + listingId);
  tr.step('卖家收到 S2C_156 成交邮件推送（id=au-sold-' + listingId + '）',
    !!f156 && !!soldMail && String(soldMail.title) === 'market_title',
    fmtFrame(f156) + ' 命中=' + JSON.stringify(soldMail ?? null).slice(0, 120));
  A.clear();
  const u169 = await A.send(169, { it: 0 }, { wait: 0 });
  const f169 = await A.waitCode(169, u169, 8000);
  const recs = (f169?.body?.recordsList ?? []);
  // 成交记录必须对上本场：type=1（卖家侧）、id=ITEM、nobindMoney=100（旧版只判 length>=1）。
  const rec = recs.find((x) => String(x.id) === ITEM && Number(x.type) === 1 && Number(x.nobindMoney) === 100);
  tr.step('C2S_169 卖家成交记录含本场（' + ITEM + ' type=1 nobindMoney=100）',
    f169?.code === 0 && !!rec, fmtFrame(f169) + ' records=' + recs.length + ' 命中=' + JSON.stringify(rec ?? null).slice(0, 100));
  A.close(); B.close();
  return tr;
}