// 第 160 轮探针：轮制活动 XunHuan 非 TBC 族 651 / 652 / 662 / 665 + 推送 653-661/667/668。
// e2e 幂等：651 的台账落档，断言按「读 652 得到的当前状态」分支，重复跑不假红。
import { readFileSync } from 'node:fs';
import WebSocket from 'ws';
import protobuf from 'protobufjs';

const SEP = String.fromCharCode(96);
const NL = String.fromCharCode(10);
function table(name) {
  return readFileSync(new URL('../server/data/config/' + name + '.txt', import.meta.url), 'utf8')
    .split(NL).slice(2).map((l) => l.replace(String.fromCharCode(13), ''))
    .filter((l) => l.trim().length > 0).map((l) => l.split(SEP));
}

const UNIT = process.argv.includes('--unit');
if (UNIT) {
  const m = await import('../server/src/modules/activity/lunzhi.ts');
  const checks = [];
  const ck = (n, c) => checks.push([n, !!c]);
  const a = m.lzAct();
  ck('活动 onlyId 取第 0 列', a.onlyId === 'lzhd_laobing_001');
  ck('活动 id 取第 2 列', a.id === 'laobing_01');
  ck('活动天数 >=1', a.days >= 1);
  ck('老兵币上限 30', m.lzMaxCoins() === 30);
  ck('老兵币币种 10021', m.LZ_COIN_ID === '10021');

  // batch60：目标/累计型按真实进度判 status（复用了 hgAct.mtype / hyTask.costAll / recharge.total 三本台账）。
  // 这里种一份达标台账，保持「首行 2、次行 1」的可领/进行中断言；不种时全部应为 1（见下策反断言）。
  const p0 = { id: 'probe-lz0' };
  const info0 = m.lzInfoPayload(p0);
  ck('无进度时目标一行1(未完成)', info0.lzhdreward1Info[0].status === 1);
  ck('无进度时目标二行1(未完成)', info0.lzhdreward2Info[0].status === 1);
  const p = { id: 'probe-lz', gold: 1000, money: 1000, hgAct: { mtype: { '2': 1 } }, hyTask: { costAll: { I0030001: 100 } }, recharge: { total: 6 } };
  const info = m.lzInfoPayload(p);
  ck('652 hdView=1', info.hdView === 1);
  ck('652 zhuHdId=onlyId', info.zhuHdId === 'lzhd_laobing_001');
  ck('652 结束时间是数字串', /^[0-9]+$/.test(info.lzhdEndTime));
  ck('652 目标一 >=1', info.lzhdreward1Info.length >= 1);
  ck('652 目标二 >=1', info.lzhdreward2Info.length >= 1);
  ck('652 累计消费 >=1', info.lzhdConsumeInfo.length >= 1);
  ck('652 累计赞助 >=1', info.lzhdSponsorInfo.length >= 1);
  ck('652 补给 >=1', info.lzhdSupplyInfo.length >= 1);
  ck('652 礼包 >=1', info.lzhdGiftInfo.length >= 1);
  ck('652 商城 >=1', info.lzhdShopInfo.length >= 1);
  ck('652 钓鱼商店 >=1', info.lzfishInfo.lzhdDyShop.length >= 1);
  ck('652 钓鱼状态 >=1', info.lzfishInfo.lzhdDyCost.lzhdDyStatus.length >= 1);
  ck('652 钓鱼计数 >=1', info.lzfishInfo.lzhdDyCost.lzhdDyItemCount.length >= 1);
  ck('652 老兵币是数字', typeof info.laobingbi === 'number');
  ck('Accepttask.list >=1', info.lzhdreward1Info[0].list.length >= 1);
  ck('首行可领(2)', info.lzhdreward1Info[0].status === 2);
  ck('次行进行中(1)', info.lzhdreward1Info[1].status === 1);

  const sup = table('LbBuJiData').filter((r) => r[2] === 'laobing_01').map((r) => r[0]);
  ck('补给条数=子表过滤条数', info.lzhdSupplyInfo.length === sup.length);
  ck('补给 id 全部落在本活动', info.lzhdSupplyInfo.every((r) => sup.includes(r.strValue)));
  const shop = table('LbLaoDaiXinData').filter((r) => r[2] === 'laobing_01').map((r) => r[0]);
  ck('商城条数=子表过滤条数', info.lzhdShopInfo.length === shop.length);
  ck('商城 id 全部落在本活动', info.lzhdShopInfo.every((r) => shop.includes(r.strValue)));

  const p2 = { id: 'probe-lz2', gold: 1000, money: 1000 };
  const r1 = m.lzClaim(p2, 1, '101101');
  ck('免费补给 101101 可领', r1.ok === true);
  ck('补给推送 655', !!r1.pushes.find((x) => x.id === 655 && x.body.intValue === 1));
  ck('补给推送 660', !!r1.pushes.find((x) => x.id === 660));
  ck('免费补给不扣货币', p2.gold === 1000 && p2.money === 1000);
  ck('补给 101101 二次售罄', m.lzClaim(p2, 1, '101101').reason === 'sold-out');
  const r1p = m.lzClaim(p2, 1, '101102');
  ck('付费补给 101102 扣 60 绑钻(10004)', r1p.ok === true && p2.gold === 940);
  ck('付费补给发老兵币(>=1)', m.lzStateOf(p2).coins >= 1);
  ck('礼包付费走充值(not-free)', m.lzClaim(p2, 2, '101102').reason === 'not-free');
  const p3 = { id: 'probe-lz3', gold: 0, money: 0 };
  ck('货币不足拒绝', m.lzClaim(p3, 1, '101102').reason === 'no-money');
  ck('未知 id 拒绝', m.lzClaim(p2, 1, '999999').reason === 'no-row');

  const r3 = m.lzClaim(p, 3, '101101');
  ck('目标一首次可领', r3.ok === true);
  ck('目标一推送 653 status=3', !!r3.pushes.find((x) => x.id === 653 && x.body.status === 3 && x.body.id === '101101'));
  ck('目标一重复领取拒绝', m.lzClaim(p, 3, '101101').reason === 'claimed');
  ck('目标二推送 654', m.lzClaim(p, 4, '101101').pushes.some((x) => x.id === 654));
  ck('累计消费推送 657', m.lzClaim(p, 5, '101101').pushes.some((x) => x.id === 657));
  ck('累计赞助推送 658', m.lzClaim(p, 6, '101101').pushes.some((x) => x.id === 658));

  const st = m.lzStateOf(p);
  st.coins = 20;
  const r7 = m.lzClaim(p, 7, '101103');
  ck('商城 101103 购买成功', r7.ok === true && r7.pushes.some((x) => x.id === 659));
  ck('商城扣币 10', m.lzStateOf(p).coins === 10);
  st.coins = 0;
  ck('商城余额不足拒绝', m.lzClaim(p, 7, '101103').reason === 'no-coin');
  ck('非法类型拒绝', m.lzClaim(p, 9, '101101').reason === 'bad-kind');
  ck('无 player 拒绝', m.lzClaim(null, 1, '101101').reason === 'no-player');

  const g = m.lzGuiNaPayload();
  ck('661 展示位', g.intValue === 1 && g.intValue3 === 1);
  const fc = m.lzFishCountPayload();
  ck('668 钓鱼计数条数=钓场数', fc.lzhdDyStatus.length === table('LbFishData').length);
  const fs = m.lzFishShopPayload('101101', 2);
  ck('667 钓场商店回显', fs.strValue === '101101' && fs.intValue === 2);
  const coin = m.lzCoinPayload({ act: '', claims: {}, buys: {}, coins: 7, today: 3, day: '' });
  ck('660 币值 it1/it2', coin.it1 === 7 && coin.it2 === 3);

  let n = 0; for (const [k, v] of checks) { n += v ? 1 : 0; console.log((v ? '  ok ' : 'FAIL ') + k); }
  console.log('unit ' + n + '/' + checks.length);
  console.log(n === checks.length ? 'PASS lunzhi-unit' : 'FAIL lunzhi-unit');
  process.exit(n === checks.length ? 0 : 1);
}

const TABLE = process.env.TABLE === 'old' ? 'old' : 'hot';
const DIR = TABLE === 'hot' ? 'proto/hot/' : 'proto/';
const PORT = Number(process.env.PORT ?? 9106);
const HOST = process.env.HOST ?? '127.0.0.1';
const WORLD = process.env.WORLD_FILE ?? 'server/data/world.json';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const root = protobuf.loadSync(DIR + 'gamepb.proto');
const msgmap = JSON.parse(readFileSync(DIR + 'msgmap.json', 'utf8'));
const hero = JSON.parse(readFileSync(WORLD, 'utf8')).players.find((p) => p.accountId === 'test1');
const frame = (id, uuid, body) => {
  const b = Buffer.alloc(8 + body.length);
  b.writeInt16LE(body.length + 6, 0); b.writeInt16LE(3, 2); b.writeInt16LE(id, 4); b.writeInt16LE(uuid, 6);
  Buffer.from(body).copy(b, 8); return b;
};
const enc = (id, o) => { const n = msgmap.req[String(id)]; if (!n || o === null) return Buffer.alloc(0); const t = root.lookupType(n); return Buffer.from(t.encode(t.fromObject(o)).finish()); };
const dec = (id, buf) => { const n = msgmap.resp[String(id)]; if (!n) return null; const t = root.lookupType(n); return t.toObject(t.decode(buf), { longs: Number, defaults: false }); };
const WATCH = new Set([3, 20, 651, 652, 653, 654, 655, 656, 657, 658, 659, 660, 661, 662, 665, 667, 668]);
const c = { ws: new WebSocket('ws://' + HOST + ':' + PORT), seq: 16000, got: [], netError: false };
await new Promise((resolve) => { c.ws.on('open', resolve); c.ws.on('error', () => { c.netError = true; resolve(); }); });
if (c.netError) { console.log('FAIL lunzhi (ws connect ' + HOST + ':' + PORT + ')'); process.exit(1); }
c.ws.on('message', (raw) => {
  const b = Buffer.from(raw); const id = b.readUInt16LE(6);
  if (!WATCH.has(id)) return;
  let d = null; try { d = b.length > 14 ? dec(id, b.subarray(14)) : null; } catch { d = null; }
  c.got.push({ id, uuid: b.readUInt16LE(8), code: b.readInt32LE(10), bodyLen: b.length - 14, d });
});
const send = async (id, o) => { const u = c.seq++; c.ws.send(frame(id, u, enc(id, o))); return u; };
const waitF = async (fn, ms = 5000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { const r = fn(); if (r) return r; await sleep(40); } return null; };
const resp = (id, u) => c.got.find((f) => f.id === id && f.uuid === u);
const checks = [];
const ck = (n, v) => checks.push([n, !!v]);

await send(1, { accId: 'test1' });
const ul = await send(3, { str: hero.id });
await waitF(() => c.got.some((f) => f.id === 3 && f.uuid === ul));
ck('登录成功', !!c.got.find((f) => f.id === 3 && f.uuid === ul && f.code === 0));
c.got.length = 0;

// 652 主面板
const u652 = await send(652, null);
const r652 = await waitF(() => resp(652, u652));
ck('S2C_652 有回帧', !!r652 && r652.code === 0);
const info = r652 ? r652.d || {} : {};
ck('652 hdView=1', info.hdView === 1);
ck('652 zhuHdId 是 onlyId', String(info.zhuHdId || '') === 'lzhd_laobing_001');
ck('652 目标一/二 >=1', (info.lzhdreward1Info || []).length >= 1 && (info.lzhdreward2Info || []).length >= 1);
ck('652 补给/礼包 >=1', (info.lzhdSupplyInfo || []).length >= 1 && (info.lzhdGiftInfo || []).length >= 1);
ck('652 消费/赞助 >=1', (info.lzhdConsumeInfo || []).length >= 1 && (info.lzhdSponsorInfo || []).length >= 1);
ck('652 商城 >=1', (info.lzhdShopInfo || []).length >= 1);
ck('652 老兵币数字', typeof info.laobingbi === 'number');
ck('652 钓鱼商店 >=1', ((info.lzfishInfo || {}).lzhdDyShop || []).length >= 1);
ck('652 钓鱼状态 >=1', (((info.lzfishInfo || {}).lzhdDyCost || {}).lzhdDyStatus || []).length >= 1);
const p667 = await waitF(() => c.got.find((f) => f.id === 667 && f.d && !!f.d.strValue));
ck('652 之后补推 667 钓场商店行', !!p667);

const supplyBefore = ((info.lzhdSupplyInfo || []).find((r) => r.strValue === '101101') || {}).intValue || 0;
const rewardBefore = ((info.lzhdreward1Info || []).find((r) => r.id === '101101') || {}).status || 0;
const coinsBefore = typeof info.laobingbi === 'number' ? info.laobingbi : 0;

// 651 kind=1 福利补给（buyNum=1，幂等分支）
const u1 = await send(651, { intValue: 1, strValue: '101101' });
const r1 = await waitF(() => resp(651, u1));
ck('S2C_651 有回帧', !!r1);
if (supplyBefore < 1) {
  ck('651 补给成功 code=0', !!r1 && r1.code === 0);
  const p655 = await waitF(() => c.got.find((f) => f.id === 655 && f.d && f.d.strValue === '101101'));
  ck('推送 655 已购=1', !!p655 && p655.d.intValue === 1);
  const p660 = await waitF(() => c.got.find((f) => f.id === 660));
  ck('推送 660 老兵币', !!p660 && typeof p660.d.it1 === 'number');
} else {
  ck('651 补给二次售罄 code=-1', !!r1 && r1.code === -1);
}

// 651 kind=3 目标一
const u3 = await send(651, { intValue: 3, strValue: '101101' });
const r3 = await waitF(() => resp(651, u3));
if (rewardBefore === 2) {
  ck('651 目标一成功 code=0', !!r3 && r3.code === 0);
  const p653 = await waitF(() => c.got.find((f) => f.id === 653 && f.d && f.d.id === '101101'));
  ck('推送 653 status=3', !!p653 && p653.d.status === 3);
} else {
  // batch60：真实进度未达标（1）或已领（3）均拒领。
  ck('651 目标一不可领/重复领取 code=-1', !!r3 && r3.code === -1);
}

// 651 kind=9 非法类型
const u9 = await send(651, { intValue: 9, strValue: '101101' });
const r9 = await waitF(() => resp(651, u9));
ck('651 非法类型 code=-1', !!r9 && r9.code === -1);

// 651 kind=7 商城（101103 售价 10 老兵币）
const u7 = await send(651, { intValue: 7, strValue: '101103' });
const r7 = await waitF(() => resp(651, u7));
ck('S2C_651 商城有回帧', !!r7);
if (coinsBefore >= 10) {
  ck('651 商城购买 code=0', r7.code === 0);
  const p659 = await waitF(() => c.got.find((f) => f.id === 659 && f.d && f.d.strValue === '101103'));
  ck('推送 659 商城', !!p659);
} else {
  ck('651 商城余额不足 code=-1', r7.code === -1);
}

// 663/664 归纳：成功后推 661（isShowGuiNa/guiNaCostCount/isShowQuickTz/guiNaFreeCount）
await send(663, { it: 1 });
const u664 = await send(664, { str: '30' });
await waitF(() => resp(664, u664));
ck('归纳后推送 661', !!c.got.find((f) => f.id === 661 && f.d && typeof f.d.intValue4 === 'number'));

// 669/670 钓鱼：成功后推 668（钓场状态 + 计数）
await send(669, { intValue: 1, strValue: '1', strValue2: '0' });
const u670 = await send(670, { intValue: 1, strValue: '1', strValue2: '0' });
await waitF(() => resp(670, u670));
ck('钓鱼后推送 668 计数', !!c.got.find((f) => f.id === 668 && f.d && (f.d.lzhdDyStatus || []).length >= 1));

// 662 归纳榜 / 665 钓鱼榜
for (const id of [662, 665]) {
  const u = await send(id, null);
  const r = await waitF(() => resp(id, u));
  ck('S2C_' + id + ' 有回帧', !!r && r.code === 0);
  ck('S2C_' + id + ' rankplayer >=1', !!r && ((r.d || {}).rankplayer || []).length >= 1);
  ck('S2C_' + id + ' 名次 >=1', !!r && (r.d || {}).diaoyuRank >= 1);
  ck('S2C_' + id + ' rankplayer[0].name', !!r && typeof (((r.d || {}).rankplayer || [])[0] || {}).name === 'string');
}

ck('无 S2C_20 错误帧', !c.got.some((f) => f.id === 20 && f.code !== 0));
let n = 0; for (const [k, v] of checks) { n += v ? 1 : 0; console.log((v ? '  ok ' : 'FAIL ') + k); }
console.log('e2e ' + n + '/' + checks.length + ' (' + TABLE + ')');
console.log(n === checks.length ? 'PASS lunzhi-' + TABLE : 'FAIL lunzhi-' + TABLE);
c.ws.close();
process.exit(n === checks.length ? 0 : 1);
