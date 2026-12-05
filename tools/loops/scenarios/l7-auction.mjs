// L7 拍卖：挂牌 164 → 列表 163/171 → 购买 162 → 卖家入账（156 邮件 + 169 成交记录）。
//
// 客户端依据：AuctionManager.sellItem 发 164；购买页读 S2C_163.pmUnionList（按 tempId 聚合）；
// 详情 171 拿挂牌 id；购买 162{str:挂牌 id}（无 S2C_162，客户端靠 163 刷新 + 10 背包增量）；
// 卖家入账在 11（money）与 156（邮件推送）/169（成交记录）。
import { readFileSync, writeFileSync } from 'node:fs';
import { MpClient, item, sleep, fmtFrame } from '../../mp5/lib.mjs';
import { tracker, waitWorld, byAcc, countOf, waitNewFrame } from '../lib.mjs';

export const meta = { id: 'L7', title: '拍卖：挂牌→购买→卖家入账' };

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
  tr.step('C2S_163 买家列表能看到该物品（跨玩家可见）', !!union, fmtFrame(f163) + ' union=' + JSON.stringify(union ?? null).slice(0, 100));
  B.clear();
  const u171 = await B.send(171, { itemId: ITEM }, { wait: 0 });
  const f171 = await B.waitCode(171, u171, 8000);
  const hit171 = (f171?.body?.pmList ?? []).find((x) => String(x.id) === listingId);
  tr.step('C2S_171 详情让买家拿到挂牌 id', !!hit171, fmtFrame(f171) + ' id=' + hit171?.id + ' seller=' + hit171?.sellerId);

  // ③ 购买 162（无回包，靠 10 背包增量 + 163 刷新 + 卖家 156/169）
  const sellerMoney0 = Number(byAcc(JSON.parse(readFileSync(env.worldPath, 'utf8')), 'test1')?.money ?? 0);
  const buyerMoney0 = Number(byAcc(JSON.parse(readFileSync(env.worldPath, 'utf8')), 'test2')?.money ?? 0);
  B.clear(); A.clear();
  const before10 = B.frames.filter((f) => f.id === 10).length;
  await B.send(162, { str: listingId, price: 100, ly: 0 }, { wait: 0 });
  const f10 = await waitNewFrame(B, 10, before10, 10000, (fr) =>
    [...(fr.body?.addList ?? []), ...(fr.body?.uptList ?? [])].some((x) => String(x.tempId) === ITEM));
  const touch = [...(f10?.body?.addList ?? []), ...(f10?.body?.uptList ?? [])].find((x) => String(x.tempId) === ITEM);
  tr.step('C2S_162 购买后买家收到 S2C_10 背包增量（新格 add 或叠堆 upt）', !!touch,
    fmtFrame(f10) + ' 命中=' + (touch ? touch.tempId + 'x' + touch.count : 'none'));
  const wAfter = await waitWorld(env.worldPath, (snap) => countOf(byAcc(snap, 'test2'), ITEM) >= 1, 10000);
  const buyerGot = countOf(byAcc(wAfter, 'test2'), ITEM);
  tr.step('存档：物品从卖家转到买家', buyerGot >= 1, '买家 ' + ITEM + '=' + buyerGot);

  // ④ 卖家入账：money 增长（扣税后）+ 156 邮件推送 + 169 成交记录
  await sleep(1200);
  const w2 = await waitWorld(env.worldPath, (snap) => Number(byAcc(snap, 'test1')?.money ?? 0) > sellerMoney0, 10000);
  const sellerMoney1 = Number(byAcc(w2, 'test1')?.money ?? 0);
  const buyerMoney1 = Number(byAcc(w2, 'test2')?.money ?? 0);
  tr.step('卖家货款到账（money 增长）', sellerMoney1 > sellerMoney0,
    '卖家 ' + sellerMoney0 + '→' + sellerMoney1 + '；买家 ' + buyerMoney0 + '→' + buyerMoney1);
  const f156 = A.of(156).find((f) => f.code === 0) ?? null;
  tr.step('卖家收到 S2C_156 成交邮件推送', !!f156, fmtFrame(f156));
  A.clear();
  const u169 = await A.send(169, { it: 0 }, { wait: 0 });
  const f169 = await A.waitCode(169, u169, 8000);
  const recs = (f169?.body?.recordsList ?? []);
  tr.step('C2S_169 卖家成交记录非空', f169?.code === 0 && recs.length >= 1, fmtFrame(f169) + ' records=' + recs.length);
  A.close(); B.close();
  return tr;
}