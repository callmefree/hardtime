// tools/check-zhanlingshop.mjs - 第 189 轮：战令商店 228 列表余量 + 229 购买
// 用法：
//   node --experimental-strip-types tools/check-zhanlingshop.mjs --unit
//   TABLE=hot PORT=9106 WORLD_FILE=/workspace/.tmp/r189/world.json node tools/check-zhanlingshop.mjs
//   TABLE=old PORT=9107 WORLD_FILE=/workspace/.tmp/r189/world-old.json node tools/check-zhanlingshop.mjs
// 客户端契约（client-hot 实测，详见 server/src/zhanlingshop.ts 顶部）：
//   228 SMshopInfo.limitlist：type=终身剩余、currentPeriodLimit=本期剩余，任一为 0 → 显示"已售罄"并禁用购买；
//        ZhanlingShopView 直接 e.limitlist.filter(...).sort(...)，空 repeated 会 TypeError。
//   229 SImap{key=shopId,value=count,verNum} -> Int4StrMsg；客户端只认回调 code==0，成功后本地拼奖励面板。
import WebSocket from 'ws';
import protobuf from 'protobufjs';
import { readFileSync } from 'node:fs';

const UNIT = process.argv.includes('--unit');
const TABLE = process.env.TABLE === 'hot' ? 'hot' : 'old';
const DIR = TABLE === 'hot' ? 'proto/hot/' : 'proto/';
const PORT = Number(process.env.PORT ?? 9100);
const HOST = process.env.HOST ?? '127.0.0.1';
const WORLD = process.env.WORLD_FILE ?? 'server/data/world.json';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

if (UNIT) {
  const Z = await import('../server/src/modules/shop/zhanlingshop.ts');
  const checks = [];
  const ck = (n, c) => checks.push([n, !!c]);
  const mk = (over = {}) => ({ id: 'pm1', name: '.r189', lv: 52, gold: 1000, money: 0, items: [{ tempId: 'I0030041', count: 1000, bag: 0 }], ...over });
  const coin = (p) => Z.countItems(p, 'I0030041');
  const NOW = Date.UTC(2026, 1, 10, 3, 0, 0);

  const rows = Z.zlShopRows();
  ck('ZhanlingShopData 解析出 27 行', rows.length === 27);
  ck('货币全部是道具 I0030041（战令币）', rows.every((r) => r.isItem && r.currency === 'I0030041'));
  ck('价格只有 5 / 400 两档', rows.every((r) => r.price === 5 || r.price === 400));
  ck('verNum 0 组与 1 组都有行', Z.zlShopRowsOf(0).length > 0 && Z.zlShopRowsOf(1).length > 0);
  ck('每行 itemShowId 非空且 itemCount>=1', rows.every((r) => !!r.itemShowId && r.itemCount >= 1));
  // 表里 index 有重复（0 组 5 出现三次、1 组 10 出现多次），客户端只是稳定排序，故只校验取值合法。
  ck('index 均为正整数（客户端按 index 稳定排序）', rows.every((r) => Number.isInteger(r.index) && r.index >= 1));

  const limitedRow = rows.find((r) => r.shopId === 'ZL_2_IE03000001');
  const lifeRow = rows.find((r) => r.lifelongMax === 1);
  ck('存在本期限购 20 的 5 币行', !!limitedRow && limitedRow.price === 5 && limitedRow.phaseMax === 20);
  ck('存在终身限购 1 的行', !!lifeRow && lifeRow.price === 400);

  const p = mk();
  const b1 = Z.zlShopApply(p, limitedRow.shopId, 1, NOW);
  ck('229 买 1 件成功且扣 5 战令币', b1.ok && b1.code === 0 && b1.spendCount === 5 && coin(p) === 995);
  ck('229 发货 itemShowId × itemCount', b1.grantItem === limitedRow.itemShowId && b1.grantCount === limitedRow.itemCount);
  ck('买后本期剩余 19', b1.remain.period === 19 && b1.remain.lifelong === -1);
  const b20 = Z.zlShopApply(p, limitedRow.shopId, 20, NOW);
  ck('超出本期限购被拒且不扣币', !b20.ok && b20.code === -1 && coin(p) === 995);
  const b19 = Z.zlShopApply(p, limitedRow.shopId, 19, NOW);
  ck('剩余额度内一次买 19 件成功', b19.ok && coin(p) === 995 - 95);
  const sc1 = Z.zlShopScRow(p, limitedRow, NOW);
  ck('售罄后 228 回 currentPeriodLimit=0（客户端显示已售罄）', sc1.currentPeriodLimit === 0);
  ck('228 单条 count/countweek/monthCount 均非 0（0 会误判售罄）', sc1.count >= 1 && sc1.countweek >= 1 && sc1.monthCount >= 1);

  const p2 = mk();
  const l1 = Z.zlShopApply(p2, lifeRow.shopId, 1, NOW);
  ck('终身限购行首次可买', l1.ok && coin(p2) === 1000 - lifeRow.price);
  const l2 = Z.zlShopApply(p2, lifeRow.shopId, 1, NOW);
  ck('终身限购行二次被拒', !l2.ok && l2.code === -1);
  const scL = Z.zlShopScRow(p2, lifeRow, NOW);
  ck('终身售罄后 228 回 type=0', scL.type === 0 && scL.currentPeriodLimit === -1);

  const poor = mk({ items: [] });
  const bp = Z.zlShopApply(poor, limitedRow.shopId, 1, NOW);
  ck('战令币不足被拒且不记账', !bp.ok && bp.code === -1 && !poor.zhanlingShop);
  const badId = Z.zlShopApply(mk(), 'NOPE', 1, NOW);
  ck('未知 shopId 被拒', !badId.ok && badId.code === -1);

  const p3 = mk();
  Z.zlShopApply(p3, limitedRow.shopId, 1, NOW);
  const after = Z.zlShopApply(p3, limitedRow.shopId, 1, NOW + 31 * 86400000);
  ck('31 天后跨期清零，本期剩余回到 19', after.ok && after.remain.period === 19);
  ck('跨期后终身计数保留（-1 不限）', after.remain.lifelong === -1);

  const clamp = Z.zlShopApply(mk({ items: [{ tempId: 'I0030041', count: 5000, bag: 0 }] }), limitedRow.shopId, 999, NOW);
  ck('value 超 maxBuyCount 时按 20 收窄并扣满额 100', clamp.ok && clamp.count === 20 && clamp.spendCount === 100);

  const p4 = mk({ items: [{ tempId: 'I0030041', count: 3, bag: 0 }] });
  ck('spendItems 不足返回 false', Z.spendItems(p4, 'I0030041', 5) === false && coin(p4) === 3);
  p4.items.push({ tempId: 'I0030041', count: 3, bag: 1 });
  ck('countItems 只统计 bag=0', Z.countItems(p4, 'I0030041') === 3);
  ck('spendItems 足额时清空记录', Z.spendItems(mk(), 'I0030041', 1000) === true);

  const pass = checks.filter(([, v]) => v).length;
  for (const [n, v] of checks) console.log((v ? '  ok ' : 'FAIL ') + n);
  console.log('unit ' + pass + '/' + checks.length);
  console.log(pass === checks.length ? 'PASS r189-unit' : 'FAIL r189-unit');
  process.exit(pass === checks.length ? 0 : 1);
}

// ---- 端到端 ----
const root = protobuf.loadSync(DIR + 'gamepb.proto');
const msgmap = JSON.parse(readFileSync(DIR + 'msgmap.json', 'utf8'));
const world = JSON.parse(readFileSync(WORLD, 'utf8'));
const p1 = world.players.find((p) => p.accountId === 'test1');
if (!p1) { console.log('FAIL r189 (missing test1 in ' + WORLD + ')'); process.exit(1); }
const WATCH = new Set([1, 3, 10, 20, 228, 229]);
const frame = (id, uuid, body) => {
  const b = Buffer.alloc(8 + body.length);
  b.writeInt16LE(body.length + 6, 0); b.writeInt16LE(3, 2); b.writeInt16LE(id, 4); b.writeInt16LE(uuid, 6);
  Buffer.from(body).copy(b, 8); return b;
};
const enc = (id, o) => { const n = msgmap.req[String(id)]; if (!n || o === null) return Buffer.alloc(0); const t = root.lookupType(n); return Buffer.from(t.encode(t.fromObject(o)).finish()); };
const dec = (id, buf) => { const n = msgmap.resp[String(id)]; if (!n) return null; const t = root.lookupType(n); return t.toObject(t.decode(buf), { longs: Number, defaults: false }); };
function client() {
  const ws = new WebSocket('ws://' + HOST + ':' + PORT);
  let seq = 900; let netError = false;
  const got = [];
  let resolveOpen; const opened = new Promise((r) => { resolveOpen = r; });
  ws.on('open', () => resolveOpen());
  ws.on('error', () => { netError = true; resolveOpen(); });
  ws.on('message', (raw) => {
    const b = Buffer.from(raw); const id = b.readUInt16LE(6); const len = b.readInt32LE(0);
    if (!WATCH.has(id)) return;
    let d = null; try { d = len > 0 ? dec(id, b.subarray(14)) : null; } catch (e) { d = null; }
    got.push({ id, uuid: b.readUInt16LE(8), code: b.readInt32LE(10), d });
  });
  const send = async (id, o) => { ws.send(frame(id, seq++, enc(id, o))); await sleep(320); };
  const waitLast = async (id, ms = 3000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { const f = got.filter((x) => x.id === id); if (f.length) return f[f.length - 1]; await sleep(40); } return null; };
  const clear = () => { got.length = 0; };
  return { ws, send, clear, got, opened, netError: () => netError, waitLast };
}

const a = client();
await a.opened;
if (a.netError()) { console.log('FAIL r189 (ws connect error ' + HOST + ':' + PORT + ')'); process.exit(1); }
const checks = [];
const ck = (n, v) => checks.push([n, !!v]);

await a.send(1, { accId: 'test1' });
await a.send(3, { str: p1.id });
await sleep(500);
a.clear();

const TARGET = 'ZL_2_IE03000001';
const ITEM = 'IE03000001'; // 该行 itemId/itemShowId
await a.send(228, { it: 0 });
const shop = await a.waitLast(228);

if (TABLE === 'hot') {
  const list = shop?.d?.limitlist ?? [];
  ck('HOT 228 code=0', shop?.code === 0);
  ck('HOT 228 limitlist >= 1 行（空 repeated 客户端必崩）', list.length >= 1);
  ck('HOT 228 每行带 shopId 与两个剩余字段', list.every((x) => !!x.itemId && x.type !== undefined && x.currentPeriodLimit !== undefined));
  const t0 = list.find((x) => x.itemId === TARGET);
  ck('HOT 228 含战令币 5 币行 ' + TARGET, !!t0);
  const remain0 = Number(t0?.currentPeriodLimit ?? 0);

  a.clear();
  await a.send(229, { key: TARGET, value: 1, verNum: 0 });
  const buy = await a.waitLast(229);
  const err = a.got.filter((x) => x.id === 20);
  if (remain0 > 0) {
    ck('HOT 229 购买 code=0', buy?.code === 0 && !err.length);
    ck('HOT 229 回包 strValue=shopId 且 count=1', String(buy?.d?.strValue ?? '') === TARGET && Number(buy?.d?.intValue ?? 0) === 1);
    ck('HOT 229 回包剩余次数 = ' + (remain0 - 1), Number(buy?.d?.intValue3 ?? -1) === remain0 - 1);
    const p10 = a.got.filter((x) => x.id === 10);
    const coinPush = p10.some((f) => [...(f.d?.delList ?? []), ...(f.d?.uptList ?? [])].some((e) => e.tempId === 'I0030041'));
    const itemPush = p10.some((f) => [...(f.d?.addList ?? []), ...(f.d?.uptList ?? [])].some((e) => e.tempId === ITEM));
    ck('HOT 229 推 S2C_10 扣战令币', coinPush);
    ck('HOT 229 推 S2C_10 发货 ' + ITEM, itemPush);
    a.clear();
    await a.send(228, { it: 0 });
    const shop2 = await a.waitLast(228);
    const t1 = (shop2?.d?.limitlist ?? []).find((x) => x.itemId === TARGET);
    ck('HOT 228 刷新后剩余次数减 1（' + remain0 + '->' + (remain0 - 1) + '）', Number(t1?.currentPeriodLimit ?? -9) === remain0 - 1);
  } else {
    ck('HOT 229 本期售罄后购买回错误帧 -1', buy?.code === -1 || (err.length > 0 && err[err.length - 1].code === -1));
  }

  // ackCode(code<>0) 走 ctx.push(msgId,null,-1,uuid)：拒绝帧的 id 就是 229（个别路径也可能落 S2C_20）。
  const rejected = (id) => a.got.some((x) => x.code === -1 && (x.id === id || x.id === 20));

  a.clear();
  await a.send(229, { key: TARGET, value: 99, verNum: 0 });
  await sleep(250);
  ck('HOT 229 超本期额度（value=99 收窄到 20 > 剩余）被拒 -1', rejected(229) && !a.got.some((x) => x.id === 229 && x.code === 0));

  a.clear();
  await a.send(229, { key: 'NOPE', value: 1, verNum: 0 });
  await sleep(250);
  ck('HOT 229 未知 shopId 回 -1', rejected(229));
} else {
  ck('OLD 228 空 ack code=0（旧表无 SMshopInfo resp）', shop?.code === 0 && !shop?.d);
  a.clear();
  await a.send(229, { key: TARGET, value: 1, verNum: 0 });
  await sleep(250);
  const old229 = a.got.filter((x) => x.id === 229);
  const oldErr = a.got.filter((x) => x.id === 20);
  ck('OLD 229 空 ack code=0 或 -1 拒绝，绝不 literal send', (old229.length >= 1 && old229[old229.length - 1].code === 0 && !old229[old229.length - 1].d) || (oldErr.length >= 1 && oldErr[oldErr.length - 1].code === -1));
}

a.ws.close();
const pass = checks.filter(([, v]) => v).length;
for (const [n, v] of checks) console.log((v ? '  ok ' : 'FAIL ') + n);
console.log('unit ' + pass + '/' + checks.length);
console.log(pass === checks.length ? 'PASS r189 (' + TABLE + ')' : 'FAIL r189 (' + TABLE + ')');
process.exit(pass === checks.length ? 0 : 1);
