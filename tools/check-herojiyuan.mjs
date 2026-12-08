// tools/check-herojiyuan.mjs - 第 86 轮：英雄纪元 heroJiYuan 家族
//   C2S 14 号：1541/1542/1543/1544/1545/1546/1547/1548/1549/1550/1551/1552/1553/1556
//   S2C  2 号：1554 Int2Msg{it1,it2}（1547 里补推）、1555 Accepttask（1556 里补推）
// 用法：
//   node tools/check-herojiyuan.mjs --unit             纯逻辑单测 server/src/herojiyuan.ts（不起服务）
//   PROTO_DIR=hot PORT=9100 node tools/check-herojiyuan.mjs   端到端（A=test1 已登录，C 只连不登录）
// 断言依据（client-hot 里抠出来的消费者）：
//   heroJiYuanManager.dealMsg_1541  -> e.awards.some(x => 2 == x.state)，endtime = Number(e.hdEndTime)/1e3
//   heroJiYuanManager.dealMsg_1555  -> 2 == e.status 才置 taskRedPoint
//   heroJiYuanManager.onSetGoldTaskRed -> e.endTime == 0 直接 return，再扫 e.list[t].status == 2
//   heroJiYuanSignedView.getPanelReward -> e.strs 每项 getData(HeroJiYuanSignedData, s) 再取 s.item
//   heroJiYuanSignedView.getStatus   -> awards.find(qdIndex == id).state ?? 1
//   heroJiYuanGiftView.onSetGift1Red -> for (const s of t.list) buyNum > intValue 才亮红点
//   heroJiYuanShopDlg.showPanelData  -> shopDataMap.get(n.itemId)，o = n.type 当已购数
//   heroJiYuanGoldView.refreshBox1   -> t.list[t].status 1 未完成 / 2 可领取 / 3 已领取
//   heroJiYuanGoldView.refreshBox2   -> t.arenaRankPlayer、myRank、myScore
//   heroJiYuanEggsView.renderItem    -> getData(HeroEggGroupData, i.id)、i.list[].strValue 查 HeroEggData
//   heroJiYuanExchangeView           -> huodongdata[i].strValue 查 HeroJiYuanExchangeData
import WebSocket from 'ws';
import protobuf from 'protobufjs';
import { readFileSync } from 'node:fs';

const UNIT = process.argv.includes('--unit');

// ---- 纯逻辑单测 ----
if (UNIT) {
  const M = await import('../server/src/modules/misc/herojiyuan.ts');
  const checks = [];
  const ck = (n, c) => checks.push([n, !!c]);

  // 配置表行数（HeroEggGroupData 有 14 行，comb=1 六行 / comb=2 八行）
  const S = M.hjyTableSizes();
  ck('表行数 signed=7', S.signed === 7);
  ck('表行数 gift1=6 / gift2=9', S.gift1 === 6 && S.gift2 === 9);
  ck('表行数 shop=15 / exchange=27', S.shop === 15 && S.exchange === 27);
  ck('表行数 eggGroup=14 / egg=39 / task=4', S.eggGroup === 14 && S.egg === 39 && S.task === 4);

  // 1541 QDInfo
  const q = M.hjySignedPayload();
  ck('1541 awards 非空', Array.isArray(q.awards) && q.awards.length > 0);
  ck('1541 awards 行数 = 签到表行数', q.awards.length === S.signed);
  // 第 20O 轮：旧实现恒发 state=1 ⇒ 客户端按钮全灰（「纪元签到无法领取」）。
  // 现在按官服 20261202-c1 的 S2C_1541 同形：首日 2（今日可领），其余 1（未到）。
  ck('1541 首档 state=2（今日可领；旧实现恒为 1）', q.awards[0].state === 2);
  ck('1541 其余档 state=1（未到）', q.awards.slice(1).every((a) => a.state === 1));
  ck('1541 qdIndex 从 1 连续递增', q.awards.every((a, i) => i === 0 || a.qdIndex > q.awards[i - 1].qdIndex) && q.awards[0].qdIndex === 1);
  ck('1541 hdEndTime 是毫秒字符串且晚于现在', Number(q.hdEndTime) > Date.now());
  ck('1541 leiJiAwards 是数组', Array.isArray(q.leiJiAwards));

  // 第 20O 轮：1542 必须真发奖 + 落 p.hjy.signed + 同一天只能签一次
  {
    const pp = { id: 'u1', name: '记录者', lv: 30, items: [], hjy: {} };
    const c1 = M.hjySigninClaim(pp, '1');
    ck('1542 领第 1 天成功并给奖励', c1.ok === true && c1.strs[0] === '1' && c1.grants.length === 3);
    ck('1542 落 p.hjy.signed', (pp.hjy.signed ?? []).length === 1 && pp.hjy.signed[0] === '1');
    ck('1542 领完 1541 该档 state=3', M.hjySignedPayload(pp).awards[0].state === 3);
    ck('1542 同一天再领拒绝', M.hjySigninClaim(pp, '2').ok === false);
    const seq = ['1', '2', '3', '4', '5', '6', '7'].map((id) => M.hjySigninClaim({ id: 'u2', name: 'x', lv: 30, items: [], hjy: {} }, id).ok);
    ck('1542 同一天连点 7 次只成 1 次（无限领漏洞）', seq.filter(Boolean).length === 1);
    const pd = { id: 'u3', name: 'x', lv: 30, items: [], hjy: { signAnchor: M.hjyDayKey(new Date(Date.now() - 2 * 86400e3)) } };
    ck('1541 跨 2 天：第 1/2 天 state 6（漏签可补）', (() => { const a = M.hjySignedPayload(pd).awards; return a[0].state === 6 && a[1].state === 6 && a[2].state === 2; })());
    ck('1542 补签已过去的天成功', M.hjySigninClaim(pd, '2').ok === true && M.hjySigninClaim(pd, '2').ok === false);
  }

  // 1542 IntStrs
  const r1 = M.hjySignedRewardPayload('1');
  ck('1542 id=1 strs=[1]', r1.id === 1 && r1.strs.length === 1 && r1.strs[0] === '1');
  ck('1542 strs 每项都能在签到表里查到', M.hjySignedRewardPayload('2').strs.every((s) => s.length > 0));
  ck('1542 未知 id 回空 strs（客户端弹空面板而不是崩）', M.hjySignedRewardPayload('999').strs.length === 0);

  // 1543 / 1544 礼包
  const g1 = M.hjyGiftPayload(0);
  const g2 = M.hjyGiftPayload(1);
  ck('1543{it:0} 走 Gift1Data（6 行）', g1.list.length === 6);
  ck('1543{it:1} 走 Gift2Data（9 行）', g2.list.length === 9);
  ck('1543 list 项 strValue 非空、intValue=0', g1.list.every((r) => String(r.strValue).length > 0 && r.intValue === 0));
  ck('1543 hdEndTime 非零', Number(g1.hdEndTime) > 0 && Number(g2.hdEndTime) > 0);
  ck('1544 买 Gift1 id=1 回 intValue=1', M.hjyGiftBuyPayload(0, '1').intValue === 1);
  ck('1544 未知礼包 id 回 intValue=0', M.hjyGiftBuyPayload(0, '999').intValue === 0);
  ck('1544 回显 strValue', M.hjyGiftBuyPayload(1, '2').strValue === '2');

  // 1545 / 1546 商店
  const sh = M.hjyShopPayload();
  ck('1545 limitlist 15 行', sh.limitlist.length === 15);
  ck('1545 itemId 是 shopId 字符串', sh.limitlist.every((r) => String(r.itemId).length > 0));
  ck('1545 type（已购数）全 0', sh.limitlist.every((r) => r.type === 0));
  ck('1545 currentPeriodLimit / limitCount 取自 lifeMaxCount / buylv', sh.limitlist[0].currentPeriodLimit === 500 && sh.limitlist[0].limitCount === 1);
  ck('1545 itemlist 是数组、curYouQingLun 是数字', Array.isArray(sh.itemlist) && typeof sh.curYouQingLun === 'number');
  ck('1546 买 shop=1 数量 2 回 intValue=2', M.hjyShopBuyPayload('1', 2).intValue === 2);
  ck('1546 未知 shopId 回 intValue=0', M.hjyShopBuyPayload('9999', 1).intValue === 0);

  // 1547 / 1555 奖池与任务
  const gold = M.hjyGoldPayload();
  ck('1547 list = HeroGoldTaskData 行数（4）', gold.list.length === 4);
  ck('1547 每项 status=1（未完成）且 id 非空', gold.list.every((t) => t.status === 1 && String(t.id).length > 0));
  ck('1547 endTime 非零（客户端 0 直接 return）', Number(gold.endTime) > 0);
  ck('1547 poolNum 是数字', typeof gold.poolNum === 'number');
  const t5 = M.hjyTaskClaimPayload('2');
  ck('1555 回显 taskId 且 status=3（不亮红点）', t5.id === '2' && t5.status === 3);
  ck('1555 list 是数组', Array.isArray(t5.list));
  ck('1554 it1/it2 都是 1（活动页/兑换页开）', M.hjyActStatePayload().it1 === 1 && M.hjyActStatePayload().it2 === 1);

  // 1548 排行
  const rk = M.hjyRankPayload({ id: 'p1', name: '测试', lv: 30 });
  ck('1548 三名机器人 + 自己 = 4 行', rk.arenaRankPlayer.length === 4);
  ck('1548 机器人 rank 1..3 且 isRobot=1', rk.arenaRankPlayer.slice(0, 3).every((x, i) => x.rank === i + 1 && x.isRobot === 1));
  ck('1548 自己 rank=4、myRank=4', rk.arenaRankPlayer[3].rank === 4 && rk.myRank === 4 && rk.arenaRankPlayer[3].id === 'p1');
  ck('1548 头像/称号字段是空串（proto 是 string）', ['curTouxinag', 'curChenghao', 'curTouXiangKuang'].every((k) => rk.arenaRankPlayer.every((x) => x[k] === '')));
  ck('1548 无玩家时 myRank=0 且只有机器人', M.hjyRankPayload(null).myRank === 0 && M.hjyRankPayload(null).arenaRankPlayer.length === 3);

  // 1549 扭蛋：现在真读 HeroEggData 权重池，只接受 1/5/10 次，strs 长度必须等于次数
  const coinP = { id: 'p1', name: '测试', lv: 30, items: [{ tempId: 'I0120033', count: 20 }], hjy: {} };
  const d1 = M.hjyEggDraw(coinP, 1);
  ck('1549 抽 1 次：ok 且 strs 恰好 1 个', d1.ok === true && d1.strs.length === 1);
  ck('1549 抽 1 次真扣 1 个扭蛋币', d1.cost.length === 1 && d1.cost[0].tempId === 'I0120033' && d1.cost[0].count === 1);
  const d5 = M.hjyEggDraw(coinP, 5);
  ck('1549 抽 5 次：strs 恰好 5 个', d5.ok === true && d5.strs.length === 5);
  ck('1549 非法次数(3)被拒', M.hjyEggDraw(coinP, 3).ok === false);
  ck('1549 扭蛋币不足被拒', M.hjyEggDraw({ items: [{ tempId: 'I0120033', count: 2 }], hjy: {} }, 5).ok === false);
  ck('1549 strs 都是 HeroEggData 里存在的蛋 id', d5.strs.every((s) => Number(s) >= 1 && Number(s) <= 39));
  ck('1549 空蛋档(type=3)进 grants、蛋档进 eggIds', d5.eggIds.length + d5.grants.filter((g) => g[0] === 'I0120034').length >= 1);

  // 1550：status 0 未集齐 / 1 可领 / 2 已领；数量来自 p.hjy.eggs
  const c1 = M.hjyEggCollectPayload(null, 1);
  const c2 = M.hjyEggCollectPayload(null, 2);
  ck('1550{it:1} 六组（comb=1）', c1.list.length === 6);
  ck('1550{it:2} 八组（comb=2）', c2.list.length === 8);
  ck('1550 无蛋时每组 status=0（未集齐）', c1.list.every((g) => String(g.id).length > 0 && g.status === 0));
  ck('1550 拥有数量来自 p.hjy.eggs', M.hjyEggCollectPayload({ items: [], hjy: { eggs: { 1: 3 } } }, 1).list[0].list.find((e) => e.strValue === '1').intValue === 3);
  const pFull = { items: [], hjy: { eggs: {} } };
  const specs0 = c1.list[0].list.map((e) => e.strValue);
  for (const s of specs0) pFull.hjy.eggs[s] = 1;
  ck('1550 集齐后 status=1（可领）', M.hjyEggCollectPayload(pFull, 1).list[0].status === 1);
  ck('1550 niuDanChouNum = 扭蛋币数 / 每次消耗', M.hjyEggCollectPayload(coinP, 1).niuDanChouNum === 20);
  const claim1 = M.hjyEggClaim(pFull, c1.list[0].id);
  ck('1551 集齐后可领，奖励取 HeroEggGroupData.awards', claim1.ok === true && claim1.grants.length > 0);
  ck('1551 未集齐被拒且给原因', String(M.hjyEggClaim(null, c1.list[0].id).reason).length > 0);
  M.hjyEggClaimCommit(pFull, c1.list[0].id);
  ck('1551 领取后 status=2（已领）', M.hjyEggCollectPayload(pFull, 1).list[0].status === 2);
  ck('1551 重复领取被拒（limit）', M.hjyEggClaim(pFull, c1.list[0].id).reason === 'limit');

  // 1552 / 1553 兑换
  const ex = M.hjyExchangePayload(null);
  ck('1552 huodongdata 27 行', ex.huodongdata.length === 27);
  ck('1552 每项 strValue=兑换 id、intValue=已购数(0)', ex.huodongdata.every((r) => String(r.strValue).length > 0 && r.intValue === 0));
  ck('1552 hdEndTime 非零', Number(ex.hdEndTime) > 0);
  ck('1552 ydAllcount 读背包英魂', M.hjyExchangePayload({ items: [{ tempId: 'I0120034', count: 42 }], hjy: {} }).ydAllcount === 42);
  const buyP = { items: [{ tempId: 'I0120034', count: 100 }], hjy: {} };
  const b1 = M.hjyExchangeBuy(buyP, '1', 2);
  ck('1553 已知兑换 id 判定 ok 且数量=2', b1.ok === true && b1.n === 2);
  ck('1553 单价 currPrice=1 × 2 扣英魂', b1.cost.length === 1 && b1.cost[0].tempId === 'I0120034' && b1.cost[0].count === 2);
  ck('1553 未知兑换 id 判定 false', M.hjyExchangeBuy(buyP, 'nope', 1).ok === false);
  ck('1553 英魂不足被拒', M.hjyExchangeBuy({ items: [], hjy: {} }, '1', 1).reason === 'no-coin');
  ck('1553 限购夹取（id=2 buyNum=200）', M.hjyExchangeBuy({ items: [{ tempId: 'I0120034', count: 99999 }], hjy: {} }, '2', 999).n === 200);

  let pass = 0;
  for (const [n, c] of checks) { if (!c) console.log('  FAIL ' + n); else pass++; }
  console.log('unit ' + pass + '/' + checks.length);
  console.log(pass === checks.length ? 'PASS herojiyuan-unit' : 'FAIL herojiyuan-unit');
  process.exit(pass === checks.length ? 0 : 1);
}

// ---- 端到端 ----
const DIR = 'proto/hot/';
const PORT = Number(process.env.PORT ?? 9100);
const HOST = process.env.HOST ?? '127.0.0.1';
const WORLD = process.env.WORLD_FILE ?? 'server/data/world.json';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const root = protobuf.loadSync(DIR + 'gamepb.proto');
const msgmap = JSON.parse(readFileSync(DIR + 'msgmap.json', 'utf8'));
const world = JSON.parse(readFileSync(WORLD, 'utf8'));
const p1 = world.players.find((x) => x.accountId === 'test1');
if (!p1) { console.log('FAIL herojiyuan (missing test1 in ' + WORLD + ')'); process.exit(1); }

const frame = (id, uuid, body) => {
  const b = Buffer.alloc(8 + body.length);
  b.writeInt16LE(body.length + 6, 0); b.writeInt16LE(3, 2); b.writeInt16LE(id, 4); b.writeInt16LE(uuid, 6);
  Buffer.from(body).copy(b, 8); return b;
};
const enc = (id, o) => {
  if (o === null || o === undefined) return Buffer.alloc(0);
  const n = msgmap.req[String(id)];
  if (!n) return Buffer.alloc(0);
  const t = root.lookupType(n);
  return Buffer.from(t.encode(t.fromObject(o)).finish());
};
const dec = (id, buf) => {
  const n = msgmap.resp[String(id)] ?? msgmap.req[String(id)];
  if (!n) return null;
  const t = root.lookupType(n);
  return t.toObject(t.decode(buf), { longs: Number, defaults: false });
};

const everIds = new Set();

function client(tag) {
  const ws = new WebSocket('ws://' + HOST + ':' + PORT);
  let seq = 900; let netError = false;
  const got = [];
  let resolveOpen; const opened = new Promise((r) => { resolveOpen = r; });
  ws.on('open', () => resolveOpen());
  ws.on('error', () => { netError = true; resolveOpen(); });
  ws.on('message', (raw) => {
    const b = Buffer.from(raw);
    const id = b.readUInt16LE(6); const uuid = b.readUInt16LE(8); const code = b.readInt32LE(10);
    let d = null;
    if (b.length >= 14 && (msgmap.resp[String(id)] || msgmap.req[String(id)])) { try { d = dec(id, b.subarray(14)); } catch (err) { d = null; } }
    everIds.add(id);
    got.push({ id, uuid, code, d });
  });
  // 第 232 轮（F13① 探针纪律）：原来固定 sleep(240) 取帧，验收全量并发跑时会被别的探针拖慢，
  // 导致 last() 读到空 ⇒ 整片假红（第 232 轮 acc 里 1541/1547/1548/1549 全 FAIL、单独重跑 46/46 全绿）。
  // 改成有界轮询：等自己这一帧（id+uuid 匹配）到了就继续，最多等 2000ms（2000/25=80 次）。
  const send = async (id, o) => {
    const u = seq++;
    ws.send(frame(id, u, enc(id, o)));
    const t0 = Date.now();
    while (Date.now() - t0 < 2000) {
      if (got.some((f) => f.id === id && f.uuid === u)) break;
      await sleep(25);
    }
    await sleep(150); // 给紧随其后的推送（1554/1555）留时间；实测 ack 与推送相差 <1ms
  };
  const clear = () => { got.length = 0; };
  const hits = (mid) => got.filter((x) => x.id === mid);
  const resps = (mid) => hits(mid).filter((x) => x.d !== null);
  const pushes = (mid) => hits(mid).filter((x) => x.uuid === 0 && x.d !== null);
  return { tag, ws, send, clear, hits, resps, pushes, got, opened, netError: () => netError };
}

const A = client('A'), C = client('C');
await Promise.all([A.opened, C.opened]);
if (A.netError() || C.netError()) { console.log('FAIL herojiyuan (ws connect error ' + HOST + ':' + PORT + ')'); process.exit(1); }

const checks = []; const ck = (n, c) => checks.push([n, !!c]);
const last = (c, mid) => { const h = c.resps(mid); return h.length ? h[h.length - 1] : null; };
const lastF = (c, mid) => { const h = c.hits(mid); return h.length ? h[h.length - 1] : null; };
const lastPush = (c, mid) => { const h = c.pushes(mid); return h.length ? h[h.length - 1] : null; };

await A.send(1, { accId: 'test1' });
await A.send(3, { str: p1.id });
await sleep(200);

// 1) 1541 签到主面板
A.clear();
await A.send(1541, null);
const q = last(A, 1541)?.d ?? {};
ck('1541 code=0', Number(last(A, 1541)?.code ?? -1) === 0);
ck('1541 awards 非空（客户端 .some 不判空）', Array.isArray(q.awards) && q.awards.length > 0);
ck('1541 四态编码 + qdIndex 从 1 起', q.awards.every((a) => [1, 2, 3, 6].includes(a.state)) && q.awards[0].qdIndex === 1);
ck('1541 首档 state=2（今日可领；旧实现恒 1 ⇒ 按钮全灰）', q.awards[0].state === 2);
ck('1541 hdEndTime 是毫秒（> 1e12）', Number(q.hdEndTime) > 1e12);

// 2) 1542 领签到奖
await A.send(1542, { strValue: '1' });
const rw = last(A, 1542)?.d ?? {};
ck('1542 code=0', Number(last(A, 1542)?.code ?? -1) === 0);
ck('1542 strs 非空且含 id 1', Array.isArray(rw.strs) && rw.strs.includes('1'));
ck('1542 id 回显 1', Number(rw.id ?? -1) === 1);
await A.send(1542, { strValue: '2' });
ck('1542 同一天再领另一档 code=-1', Number(last(A, 1542)?.code ?? 0) === -1);

// 3) 1543 / 1544 礼包
await A.send(1543, { it: 0 });
const gA = last(A, 1543)?.d ?? {};
await A.send(1543, { it: 1 });
const gB = last(A, 1543)?.d ?? {};
ck('1543{it:0} list 非空', Array.isArray(gA.list) && gA.list.length > 0);
ck('1543{it:1} list 非空且行数不同', Array.isArray(gB.list) && gB.list.length > 0 && gB.list.length !== gA.list.length);
ck('1543 intValue 全 0', gA.list.every((r) => r.intValue === 0));
await A.send(1544, { intValue: 0, strValue: '1' });
// 1544 的响应类型是 IntMsg（只有 it）；客户端只判 code，正文 it=1 表示成功。
ck('1544 code=0 且正文是 IntMsg{it:1}', Number(last(A, 1544)?.code ?? -1) === 0 && Number(last(A, 1544)?.d?.it ?? -1) === 1);

// 4) 1545 / 1546 商店
await A.send(1545, null);
const shop = last(A, 1545)?.d ?? {};
ck('1545 limitlist 非空', Array.isArray(shop.limitlist) && shop.limitlist.length > 0);
ck('1545 每项 itemId 非空（shopDataMap key）', shop.limitlist.every((r) => String(r.itemId).length > 0));
await A.send(1546, { intValue: 1, strValue: '1' });
ck('1546 code=0', Number(last(A, 1546)?.code ?? -1) === 0);
ck('1546 回 intValue>0', Number(last(A, 1546)?.d?.intValue ?? 0) > 0);

// 5) 1547 奖池/任务 + 1554 补推
await A.send(1547, null);
const gold = last(A, 1547)?.d ?? {};
ck('1547 list 非空', Array.isArray(gold.list) && gold.list.length > 0);
ck('1547 endTime 非零（客户端 0 直接 return）', Number(gold.endTime) > 0);
const act1554 = lastPush(A, 1554);
ck('1547 顺带推 1554（Int2Msg）', !!act1554 && act1554.uuid === 0 && Number(act1554.d?.it1 ?? -1) === 1 && Number(act1554.d?.it2 ?? -1) === 1);

// 6) 1548 排行
await A.send(1548, null);
const rank = last(A, 1548)?.d ?? {};
ck('1548 arenaRankPlayer 非空', Array.isArray(rank.arenaRankPlayer) && rank.arenaRankPlayer.length > 0);
ck('1548 含自己（rank = 行数）', rank.arenaRankPlayer.some((x) => x.id === p1.id));
ck('1548 myRank > 0', Number(rank.myRank ?? 0) > 0);
ck('1548 头像字段是空串（proto string）', rank.arenaRankPlayer.every((x) => (x.curTouxinag ?? '') === ''));

// 7) 1549 / 1550 / 1551 扭蛋：真扣扭蛋币、真写 p.hjy.eggs
await A.send(9, { str: 'addItem,I0120033,10' });
await sleep(200);
A.clear();
await A.send(1550, { it: 1 });
const c0 = last(A, 1550)?.d ?? {};
const coins0 = Number(c0.niuDanChouNum ?? -1);
await A.send(1549, { it: 1 });
const dA = last(A, 1549)?.d ?? {};
ck('1549{it:1} code=0 且 strs 恰好 1 个', Number(last(A, 1549)?.code ?? -1) === 0 && Array.isArray(dA.strs) && dA.strs.length === 1);
ck('1549 strs 是真蛋 id（HeroEggData 1..39）', (dA.strs ?? []).every((s) => Number(s) >= 1 && Number(s) <= 39));
await A.send(1549, { it: 3 });
ck('1549 非法次数(3) 被拒 code=-1', Number(lastF(A, 1549)?.code ?? 0) === -1);
await A.send(1550, { it: 1 });
const cA = last(A, 1550)?.d ?? {};
ck('1549 抽一次后扭蛋币 -1（niuDanChouNum 真读背包）', coins0 >= 1 && Number(cA.niuDanChouNum) === coins0 - 1);
ck('1550{it:1} 六组且每组 id/list 合法', Array.isArray(cA.list) && cA.list.length === 6 && cA.list.every((g) => String(g.id).length > 0 && Array.isArray(g.list) && g.list.length > 0));
await A.send(1550, { it: 2 });
const cB = last(A, 1550)?.d ?? {};
ck('1550{it:2} 八组且与 it:1 分组不同', Array.isArray(cB.list) && cB.list.length === 8 && cB.list.length !== cA.list.length);
const notReady = (cA.list ?? []).filter((g) => g.status === 0).map((g) => String(g.id))[0] ?? '999';
await A.send(1551, { str: notReady });
ck('1551 未集齐被拒 code=-1（结果只走帧头 code）', Number(lastF(A, 1551)?.code ?? 0) === -1);

// 8) 1552 / 1553 兑换：真扣英魂、真写 p.hjy.exch
await A.send(9, { str: 'addItem,I0120034,20' });
await sleep(200);
await A.send(1552, null);
const ex0 = last(A, 1552)?.d ?? {};
const yd0 = Number(ex0.ydAllcount ?? -1);
ck('1552 huodongdata 27 行', Array.isArray(ex0.huodongdata) && ex0.huodongdata.length === 27);
ck('1552 每项 strValue 非空', (ex0.huodongdata ?? []).every((r) => String(r.strValue).length > 0));
ck('1552 ydAllcount 读到手上英魂', yd0 >= 20);
const exId = String((ex0.huodongdata ?? [])[0]?.strValue ?? '1');
const bought0 = Number(((ex0.huodongdata ?? []).find((r) => String(r.strValue) === exId) ?? {}).intValue ?? 0);
const attrVal = (key) => { const h = A.hits(15).filter((x) => Array.isArray(x.d?.attrs)); const last = h.length ? h[h.length - 1] : null; const row = (last?.d?.attrs ?? []).filter((a) => Number(a.key) === key); return row.length ? Number(row[row.length - 1].value) : null; };
const moneyBefore = attrVal(10001);
await A.send(1553, { intValue: 2, strValue: exId });
ck('1553 兑换成功 code=0', Number(lastF(A, 1553)?.code ?? -1) === 0);
await A.send(1552, null);
const ex1 = last(A, 1552)?.d ?? {};
ck('1553 真扣英魂 2 个（ydAllcount -2）', Number(ex1.ydAllcount) === yd0 - 2);
ck('1553 已购数 +2（huodongdata.intValue）', Number(((ex1.huodongdata ?? []).find((r) => String(r.strValue) === exId) ?? {}).intValue ?? -1) === bought0 + 2);
ck('1553 奖励真入账（id=1 发 10002×80/份 ⇒ 钱袋 +160）', moneyBefore === null || attrVal(10001) === moneyBefore + 160);
await A.send(1553, { intValue: 1, strValue: 'nope' });
ck('1553 未知兑换 id 被拒 code=-1', Number(lastF(A, 1553)?.code ?? 0) === -1);

// 9) 1556 领任务 + 1555 补推
await A.send(1556, { str: '1' });
ck('1556 空 ack code=0', Number(lastF(A, 1556)?.code ?? -1) === 0);
const task1555 = lastPush(A, 1555);
ck('1556 顺带推 1555（Accepttask）', !!task1555 && task1555.uuid === 0 && String(task1555.d?.id ?? '') === '1');
ck('1555 status=3（不亮红点，客户端只认 2）', Number(task1555?.d?.status ?? -1) === 3);

// 10) 只连不登录：结构合法兜底（客户端不判空）
C.clear();
await C.send(1541, null);
const cq = last(C, 1541)?.d ?? {};
ck('C 未登录 1541 code=0 且 awards 非空', Number(last(C, 1541)?.code ?? -1) === 0 && Array.isArray(cq.awards) && cq.awards.length > 0);
await C.send(1547, null);
ck('C 未登录 1547 code=0 且 list 是数组', Number(last(C, 1547)?.code ?? -1) === 0 && Array.isArray(last(C, 1547)?.d?.list));
await C.send(1548, null);
const crank = last(C, 1548)?.d ?? {};
ck('C 未登录 1548 只回机器人（myRank=0）', Number(crank.myRank ?? -1) === 0 && Array.isArray(crank.arenaRankPlayer) && crank.arenaRankPlayer.length === 3);
await C.send(1549, { it: 1 });
ck('C 未登录 1549 被拒 code=-1（不伪造抽奖）', Number(lastF(C, 1549)?.code ?? 0) === -1);

// 11) 覆盖面：14 号 C2S 都出现过回包，1554/1555 是推送
const need = [1541, 1542, 1543, 1544, 1545, 1546, 1547, 1548, 1549, 1550, 1551, 1552, 1553, 1556];
ck('14 号 C2S 全部有回包', need.every((id) => everIds.has(id)));
ck('1554 / 1555 两条推送都到过', everIds.has(1554) && everIds.has(1555));

let pass = 0;
for (const [n, c] of checks) { if (!c) console.log('  FAIL ' + n); else pass++; }
console.log('e2e ' + pass + '/' + checks.length);
console.log(pass === checks.length ? 'PASS herojiyuan' : 'FAIL herojiyuan');
process.exit(pass === checks.length ? 0 : 1);
