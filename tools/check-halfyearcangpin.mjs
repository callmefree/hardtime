// tools/check-halfyearcangpin.mjs — 第 125 轮 半周年集卡（藏品）抽奖 1881/1882/1886 验证（可复跑）
// 用法：
//   node --experimental-strip-types tools/check-halfyearcangpin.mjs --unit
//   TABLE=hot PORT=9106 WORLD_FILE=/workspace/.tmp/.../world.json node tools/check-halfyearcangpin.mjs
// 说明：抽奖消耗与每日上限是真实存档语义，重复跑会累积 totalCount/消耗次数，断言按「当前存档」推导，
//       因此本探针对同一份存档可反复执行（免费/绑金次数耗尽时走 code=-1 分支且要求载荷结构合法）。
import WebSocket from 'ws';
import protobuf from 'protobufjs';
import { readFileSync } from 'node:fs';

const UNIT = process.argv.includes('--unit');
const TABLE = process.env.TABLE === 'old' ? 'old' : 'hot';
const DIR = TABLE === 'hot' ? 'proto/hot/' : 'proto/';
const PORT = Number(process.env.PORT ?? 9106);
const HOST = process.env.HOST ?? '127.0.0.1';
const WORLD = process.env.WORLD_FILE ?? 'server/data/world.json';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

if (UNIT) {
  const m = await import('../server/src/modules/activity/halfyearcangpin.ts');
  const checks = [];
  const ck = (n, c) => checks.push([n, !!c]);
  const mk = (over = {}) => ({
    id: 'p1', accountId: 'acc1', name: '测试', lv: 51, money: 1000000, gold: 5000, items: [], ...over,
  });

  const pool1 = m.hcPoolRows('1');
  ck('池 1 有 181 条', pool1.length === 181);
  ck('池 2 只有 1 条', m.hcPoolRows('2').length === 1);
  ck('未知池为空', m.hcPoolRows('9').length === 0);
  ck('产出全为配置物品（I/SC 前缀）', pool1.every((r) => /^(I|SC)[A-Z0-9]/.test(r.tempId) && r.count >= 1));
  ck('权重均 > 0', pool1.every((r) => r.weight > 0));

  const rw = m.hcRewardRows();
  ck('档位 3 条', rw.length === 3);
  ck('门槛 200/400/600', rw[0].need === 200 && rw[1].need === 400 && rw[2].need === 600);
  ck('一档发 SC0000069 x10', rw[0].items[0][0] === 'SC0000069' && rw[0].items[0][1] === 10);

  ck('每日免费 1', m.hcDailyFree() === 1);
  ck('每日广告 2', m.hcDailyAd() === 2);
  ck('绑金单价 3000', m.hcGoldPrice() === 3000);
  ck('绑钻单价 80', m.hcDrillPrice() === 80);
  ck('绑金日上限 20', m.hcGoldCap() === 20);
  ck('绑钻日上限 50', m.hcDrillCap() === 50);

  const p0 = mk();
  const info0 = m.hcInfoPayload(p0);
  ck('1881 prizeList 1 条', info0.prizeList.length === 1);
  ck('1881 初始 totalCount=0', Number(info0.prizeList[0].totalCount) === 0);
  ck('1881 初始 freeCount=1', Number(info0.freeCount) === 1);
  ck('1881 初始 adCount=2', Number(info0.adCount) === 2);
  ck('1881 档位 3 条且全未达标', info0.leiJiAwards.list.length === 3 && info0.leiJiAwards.list.every((x) => x.intValue === 0));
  ck('1881 兜底结构含 prizeList', m.hcBlankInfo().prizeList.length === 1);

  const DAY = m.hcStateOf(mk()).day;
  const p1 = mk({ halfyear: { cangpin: { day: DAY, total: 250 } } });
  const info1 = m.hcInfoPayload(p1);
  ck('1881 达标档位 intValue=1', info1.leiJiAwards.list[0].intValue === 1 && info1.leiJiAwards.list[1].intValue === 0);
  const p2 = mk({ halfyear: { cangpin: { day: DAY, total: 700, claimed: ['1', '2'] } } });
  const info2 = m.hcInfoPayload(p2);
  ck('1881 已领档位 intValue=2', info2.leiJiAwards.list[0].intValue === 2 && info2.leiJiAwards.list[2].intValue === 1);

  const pf = mk();
  const d1 = m.hcDraw(pf, '1', false, 0);
  ck('免费单抽成功', d1.ok && d1.times === 1 && d1.body.itemList.length === 1);
  ck('免费单抽必出一件', d1.ok && /^I/.test(d1.awards[0][0]) && d1.awards[0][1] >= 1);
  ck('免费次数 1->0', m.hcInfoPayload(pf).freeCount === 0);
  const d2 = m.hcDraw(pf, '1', false, 0);
  ck('免费次数耗尽被拒', !d2.ok && d2.reason === 'no-free' && d2.body.itemList.length === 0);
  const d3 = m.hcDraw(pf, '1', true, 0);
  ck('免费不支持十连', !d3.ok && d3.reason === 'free-single-only');
  const d4 = m.hcDraw(pf, '1', false, 1);
  ck('广告单抽成功且 ad 2->1', d4.ok && m.hcInfoPayload(pf).adCount === 1);
  const d5 = m.hcDraw(pf, '1', false, 9);
  ck('非法 kind 被拒', !d5.ok && d5.reason === 'bad-kind');

  const pg = mk();
  const d6 = m.hcDraw(pg, '1', true, 2);
  ck('绑金十连成功', d6.ok && d6.times === 10 && d6.body.itemList.length === 10);
  ck('绑金十连扣 30000 money', pg.money === 1000000 - 30000 && d6.costMoney === 30000);
  ck('十连后 total/today=10', Number(d6.body.totalCount) === 10 && Number(d6.body.todayCount) === 10);
  ck('绑金次数计 10', Number(d6.body.bindGoldCount) === 10);
  const pg2 = mk({ halfyear: { cangpin: { day: DAY, gold: 15, total: 15 } } });
  const d7 = m.hcDraw(pg2, '1', true, 2);
  ck('绑金超日上限被拒', !d7.ok && d7.reason === 'gold-cap');
  const pm = mk({ money: 100 });
  ck('金不够被拒', !m.hcDraw(pm, '1', false, 2).ok);

  const pz = mk();
  const d8 = m.hcDraw(pz, '1', true, 3);
  ck('绑钻十连扣 800 gold', d8.ok && pz.gold === 5000 - 800 && d8.costGold === 800);

  const pc = mk({ halfyear: { cangpin: { day: DAY, total: 199 } } });
  const c1 = m.hcClaim(pc, '1');
  ck('未达标不能领', !c1.ok && c1.reason === 'not-reached');
  const c2 = m.hcClaim(pc, '99');
  ck('非法档位 id 被拒', !c2.ok && c2.reason === 'bad-id');
  pc.halfyear.cangpin.total = 200;
  const c3 = m.hcClaim(pc, '1');
  ck('达标可领且发 SC 藏品', c3.ok && !c3.already && c3.items.length === 1 && c3.items[0][0] === 'SC0000069');
  const c4 = m.hcClaim(pc, '1');
  ck('重复领取幂等', c4.ok && c4.already === true && c4.items.length === 0);
  ck('已领进入 claimed', (pc.halfyear.cangpin.claimed ?? []).includes('1'));

  const pass = checks.filter(([, v]) => v).length;
  for (const [n, v] of checks) console.log((v ? '  ok ' : 'FAIL ') + n);
  console.log('unit ' + pass + '/' + checks.length);
  console.log(pass === checks.length ? 'PASS halfyearcangpin-unit' : 'FAIL halfyearcangpin-unit');
  process.exit(pass === checks.length ? 0 : 1);
}

const root = protobuf.loadSync(DIR + 'gamepb.proto');
const msgmap = JSON.parse(readFileSync(DIR + 'msgmap.json', 'utf8'));
const world = JSON.parse(readFileSync(WORLD, 'utf8'));
const hero = world.players.find((p) => p.accountId === 'test1');
if (!hero) { console.log('FAIL halfyearcangpin (missing test1 in ' + WORLD + ')'); process.exit(1); }

const frame = (id, uuid, body) => {
  const b = Buffer.alloc(8 + body.length);
  b.writeInt16LE(body.length + 6, 0); b.writeInt16LE(3, 2); b.writeInt16LE(id, 4); b.writeInt16LE(uuid, 6);
  Buffer.from(body).copy(b, 8); return b;
};
const enc = (id, o) => { const n = msgmap.req[String(id)]; if (!n || o === null) return Buffer.alloc(0); const t = root.lookupType(n); return Buffer.from(t.encode(t.fromObject(o)).finish()); };
const dec = (id, buf) => { const n = msgmap.resp[String(id)]; if (!n) return null; const t = root.lookupType(n); return t.toObject(t.decode(buf), { longs: Number, defaults: false }); };
const WATCH = new Set([1881, 1882, 1886]);
function client() {
  const ws = new WebSocket('ws://' + HOST + ':' + PORT);
  let seq = 1881; let netError = false;
  const got = [];
  let resolveOpen; const opened = new Promise((r) => { resolveOpen = r; });
  ws.on('open', () => resolveOpen());
  ws.on('error', () => { netError = true; resolveOpen(); });
  ws.on('message', (raw) => {
    const b = Buffer.from(raw); const id = b.readUInt16LE(6);
    if (!WATCH.has(id)) return;
    let d = null; try { d = b.length > 14 ? dec(id, b.subarray(14)) : null; } catch (e) { d = null; }
    got.push({ id, uuid: b.readUInt16LE(8), code: b.readInt32LE(10), d });
  });
  const send = async (id, o) => { const u = seq++; ws.send(frame(id, u, enc(id, o))); return u; };
  const clear = () => { got.length = 0; };
  return { ws, send, clear, got, opened, netError: () => netError };
}
const waitF = async (fn, ms = 4000) => {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) { const r = fn(); if (r) return r; await sleep(40); }
  return null;
};
const resp = (c, id, uuid) => c.got.find((f) => f.id === id && f.uuid === uuid && f.code === 0);
const anyOf = (c, id, uuid) => c.got.find((f) => f.id === id && f.uuid === uuid);

const a = client();
await a.opened;
if (a.netError()) { console.log('FAIL halfyearcangpin (ws connect error ' + HOST + ':' + PORT + ')'); process.exit(1); }
const checks = [];
const ck = (n, v) => checks.push([n, !!v]);

await a.send(1, { accId: 'test1' });
await a.send(3, { str: hero.id });
await waitF(() => a.got.length > 0);
await sleep(250);

// 1881 基线
a.clear(); let u = await a.send(1881, null); let f = await waitF(() => resp(a, 1881, u));
ck('1881 code=0', !!f);
const prize = (f?.d?.prizeList ?? [])[0] ?? {};
ck('1881 prizeList 非空', (f?.d?.prizeList ?? []).length >= 1);
ck('1881 totalCount 是数字', Number.isFinite(Number(prize.totalCount)));
ck('1881 endTime 有效', Number(prize.endTime) > Date.now() - 864e5);
ck('1881 leiJiAwards 非空', (f?.d?.leiJiAwards?.list ?? []).length >= 1);
ck('1881 档位 intValue 合法', (f?.d?.leiJiAwards?.list ?? []).every((x) => [0, 1, 2].includes(Number(x.intValue))));
const free0 = Number(f?.d?.freeCount ?? 0);
const ad0 = Number(f?.d?.adCount ?? 0);
const gold0 = Number(f?.d?.bindGoldCount ?? 0);
let total = Number(prize.totalCount ?? 0);

// 1882 免费单抽（免费次数耗尽时走拒绝分支）
a.clear(); u = await a.send(1882, { strValue: '1', intValue: 0, intValue2: 0 }); f = await waitF(() => anyOf(a, 1882, u));
if (free0 > 0) {
  ck('1882 免费单抽 code=0', f && f.code === 0);
  ck('1882 免费单抽 itemList 非空', (f?.d?.itemList ?? []).length === 1);
  ck('1882 免费单抽产出 id/数量合法', (f?.d?.itemList ?? []).every((it) => String(it.fuwenId ?? '').length > 1 && Number(it.fuwenCount ?? 0) >= 1));
  ck('1882 免费单抽 total+1', Number(f?.d?.totalCount ?? 0) === total + 1);
  total = Number(f?.d?.totalCount ?? total);
} else {
  ck('1882 免费次数耗尽回 code=-1', f && f.code === -1);
  ck('1882 免费拒绝时载荷结构合法', !!f && Array.isArray(f.d?.itemList ?? []));
  ck('1882 免费拒绝不改 total', Number(f?.d?.totalCount ?? 0) === total);
  ck('1882 免费拒绝带 freeCount', Number(f?.d?.freeCount ?? -1) === 0);
}

// 1882 免费十连必须被拒（客户端只有 freeCount==0 时才把单/十抽切到付费）
a.clear(); u = await a.send(1882, { strValue: '1', intValue: 1, intValue2: 0 }); f = await waitF(() => anyOf(a, 1882, u));
ck('1882 免费十连被拒', !!f && f.code === -1);

// 1882 非法 kind
a.clear(); u = await a.send(1882, { strValue: '1', intValue: 0, intValue2: 9 }); f = await waitF(() => anyOf(a, 1882, u));
ck('1882 非法 kind 被拒', !!f && f.code === -1);

// 1882 绑金十连（日上限 20：已用 + 10 超限则必须拒绝）
a.clear();
const beforeInfo = (await (async () => { const uu = await a.send(1881, null); return await waitF(() => resp(a, 1881, uu)); })());
const goldUsed = Number(beforeInfo?.d?.bindGoldCount ?? 0);
a.clear(); u = await a.send(1882, { strValue: '1', intValue: 1, intValue2: 2 }); f = await waitF(() => anyOf(a, 1882, u));
if (goldUsed + 10 <= 20 && Number(hero.money ?? 0) >= 30000) {
  ck('1882 绑金十连 code=0', f && f.code === 0);
  ck('1882 绑金十连 10 件', (f?.d?.itemList ?? []).length === 10);
  ck('1882 绑金十连 total+10', Number(f?.d?.totalCount ?? 0) === total + 10);
  ck('1882 绑金计数 +10', Number(f?.d?.bindGoldCount ?? 0) === goldUsed + 10);
  total = Number(f?.d?.totalCount ?? total);
} else {
  ck('1882 绑金超限回 code=-1', f && f.code === -1);
  ck('1882 绑金超限 total 不变', Number(f?.d?.totalCount ?? 0) === total);
  ck('1882 绑金超限不计次', Number(f?.d?.bindGoldCount ?? 0) === goldUsed);
  ck('1882 绑金超限结构合法', !!f && Array.isArray(f.d?.itemList ?? []));
}

// 1886 档位领取：total>=200 时可领，之后幂等
a.clear(); u = await a.send(1886, { str: '99' }); f = await waitF(() => anyOf(a, 1886, u));
ck('1886 非法 id 被拒', !!f && f.code === -1);
ck('1886 非法 id 仍回面板', (f?.d?.prizeList ?? []).length >= 1);

a.clear(); u = await a.send(1886, { str: '1' }); f = await waitF(() => anyOf(a, 1886, u));
if (total >= 200) {
  ck('1886 达标可领 code=0', !!f && f.code === 0);
  a.clear(); u = await a.send(1886, { str: '1' }); const f2 = await waitF(() => anyOf(a, 1886, u));
  ck('1886 重复领取仍 code=0', !!f2 && f2.code === 0);
  ck('1886 重复领取 total 不变', Number(f2?.d?.prizeList?.[0]?.totalCount ?? -1) === Number(f?.d?.prizeList?.[0]?.totalCount ?? -2));
} else {
  ck('1886 未达标被拒', !!f && f.code === -1);
  ck('1886 未达标仍回面板', (f?.d?.prizeList ?? []).length >= 1);
  ck('1886 未达标不改 total', Number(f?.d?.prizeList?.[0]?.totalCount ?? 0) === total);
}

// 收尾：1881 再读一次，totalCount 必须与最后一次抽奖结果一致
a.clear(); u = await a.send(1881, null); f = await waitF(() => resp(a, 1881, u));
ck('1881 totalCount 与抽奖一致', Number(f?.d?.prizeList?.[0]?.totalCount ?? -1) === total);
ck('1881 档位最少 3 条', (f?.d?.leiJiAwards?.list ?? []).length >= 3);

const pass = checks.filter(([, v]) => v).length;
for (const [n, v] of checks) console.log((v ? '  ok ' : 'FAIL ') + n);
console.log('e2e ' + pass + '/' + checks.length);
const ok = pass === checks.length;
console.log(ok ? 'PASS halfyearcangpin' : 'FAIL halfyearcangpin');
try { a.ws.close(); } catch (e) {}
process.exit(ok ? 0 : 1);
