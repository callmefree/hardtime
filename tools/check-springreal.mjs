import { readServerSource } from './lib/server-src.mjs';
// tools/check-springreal.mjs - 第 228 轮：1340/1341 回归兑换、2042/2044 巅峰榜任务、2047 巅峰榜礼包的真实化验证
//   node tools/check-springreal.mjs --unit          离线纯函数 + 源码守卫
//   SPRINGREAL_E2E=1 PORT=9118 WORLD_FILE=... node tools/check-springreal.mjs   连隔离服跑 e2e
import { readFileSync } from 'node:fs';

const UNIT = process.argv.includes('--unit');
const R = await import('../server/src/modules/shared/activity/returnactivity.ts');
const SP = await import('../server/src/modules/activity/springpeak.ts');
const SH = await import('../server/src/modules/activity/springharm.ts');

if (UNIT) {
  const checks = [];
  const ck = (n, c) => checks.push([n, !!c]);
  const rows = R.hgDhRows();
  ck('1341 表行数 180（HuiGuiActDHData）', rows.length === 180);
  ck('1341 货币 = HuiGuiActCLData.exChangeItemId', R.hgDhCurrency() === 'I0120020');
  const p = { items: [{ tempId: 'I0120020', count: 10 }], hgAct: {} };
  ck('1341 未知行被拒', R.hgDhQuote(p, 'nope', 1).reason === 'no-row');
  ck('1341 份数 0 被拒', R.hgDhQuote(p, '1', 0).reason === 'bad-count');
  const limited = rows.find((r) => r.buyNum > 0 && r.buyNum <= 70 && r.price <= 10) ?? null;
  ck('1341 表里有小限购行（供 over-limit 用例）', !!limited);
  if (limited) ck('1341 超过限购被拒', R.hgDhQuote(p, limited.id, limited.buyNum + 1).reason === 'over-limit');
  ck('1341 货币不足被拒', R.hgDhQuote({ items: [], hgAct: {} }, '1', 1).reason === 'no-money');
  const q = R.hgDhQuote(p, '1', 2);
  ck('1341 报价：单价 1 × 2 份、奖励 ×2', q.ok === true && q.cost.count === 2 && q.grants[0].count === 1600 && q.grants[0].tempId === '10002');
  const ap = R.hgDhApply(p, '1', 2);
  ck('1341 结算真扣货币', ap.ok === true && p.items[0].count === 8);
  ck('1341 结算记台账 p.hgAct.dh', R.hgDhBought(p, '1') === 2);
  ck('1341 记账不碰 startAt（不改签到起算日）', p.hgAct.startAt === undefined);
  const ny = R.hgNewYearPayload(p);
  ck('1340 intValue = 已购份数', Number(ny.huodongdata.find((r) => r.strValue === '1')?.intValue) === 2);
  ck('1340 ydcount = 累计已购', ny.ydcount === 2);
  ck('1340 ydAllcount = 背包真实货币数', ny.ydAllcount === 8);
  if (limited) {
    const p2 = { items: [{ tempId: 'I0120020', count: 99999 }], hgAct: { dh: { [limited.id]: limited.buyNum } } };
    ck('1341 达上限后 sold-out', R.hgDhQuote(p2, limited.id, 1).reason === 'sold-out');
  }
  const rich = { items: [], hgAct: {}, recharge: { total: 150 }, springPeakTask: {} };
  ck('2042 hd_chongqian 进度 = 476 累计充值 rmb', SP.springPeakScoreOf(rich, 'hd_chongqian').score === 150);
  const cg = SP.springPeakScoreOf(rich, 'hd_costgold');
  ck('2042 hd_costgold 读 p.diamondSpent（source=spend）', cg.score === 0 && cg.source === 'spend');
  const cg2 = SP.springPeakScoreOf({ diamondSpent: 250 }, 'hd_costgold');
  ck('2042 hd_costgold 累计消费 250 ⇒ 积分 250', cg2.score === 250 && cg2.source === 'spend');
  const st = SP.springPeakTaskState(rich, 'hd_chongqian');
  ck('2042 首个未领任务 + taskScore 是真实进度', st.taskId === 'kaifu_task_10001' && st.taskScore === '150');
  ck('2042 达标 ⇒ taskStatus=1 可领', st.taskStatus === 1);
  const cl = SP.springPeakTaskClaim(rich, 'kaifu_task_10001');
  ck('2044 达标可领且发货取表', cl.ok === true && cl.grants.length === 2 && cl.grants[0].tempId === '10003');
  ck('2044 写台账 springPeakTask', rich.springPeakTask.kaifu_task_10001 === 1);
  ck('2044 重复领取被拒', SP.springPeakTaskClaim(rich, 'kaifu_task_10001').reason === 'claimed');
  ck('2044 未达标被拒', SP.springPeakTaskClaim({ recharge: { total: 0 }, springPeakTask: {} }, 'kaifu_task_10001').reason === 'not-ready');
  ck('2044 未知任务被拒', SP.springPeakTaskClaim(rich, 'nope').reason === 'no-row');
  const st2 = SP.springPeakTaskState(rich, 'hd_chongqian');
  ck('2044 领完换下一个任务', st2.taskId === 'kaifu_task_10002');
  const gp = {};
  const g1 = SH.springPeakGiftGrant(gp, 'hd_chongqian');
  ck('2047 首次领取成功且发货取 SpringLiBaoData.dailyGift', g1.ok === true && g1.grants[0].tempId === '10004' && g1.grants[0].count === 10);
  ck('2047 重复领取被拒', SH.springPeakGiftGrant(gp, 'hd_chongqian').reason === 'claimed');
  ck('2047 未知榜被拒', SH.springPeakGiftGrant(gp, 'bogus').reason === 'bad-rank');
  ck('2046 领取后 intValue=1', SH.springPeakGiftPayload(gp).list.find((x) => x.strValue === 'hd_chongqian').intValue === 1);

  // 源码守卫：假完成回归
  const idx = readServerSource();
  const code = idx.split('\n').filter((l) => !/^\s*\/\//.test(l)).join('\n');
  ck('源码：1341 走 hgDhApply', /1341: \(d, ctx, uuid\) => \{[\s\S]{0,900}hgDhApply\(p, id, d\?\.intValue\)/.test(code));
  ck('源码：1341 真发货 + 落盘', /hgDhApply\(p, id, d\?\.intValue\)[\s\S]{0,900}springGrantAwards\(ctx, r\.grants[\s\S]{0,300}world\.save\(\)/.test(code));
  ck('源码：2044 走 springPeakTaskClaim', /2044: \(d, ctx, uuid\) => \{[\s\S]{0,600}springPeakTaskClaim\(p, id\)/.test(code));
  ck('源码：2047 走 springPeakGiftGrant', /2047: \(d, ctx, uuid\) => \{[\s\S]{0,600}springPeakGiftGrant\(p, rank\)/.test(code));
  ck('源码：2042 把玩家与全部玩家传进 springRankPayload', /springRankPayload\(d\?\.str, Date\.now\(\), ctx\.player, world\.allPlayers\(\)\)/.test(code));
  ck('源码：1340 把玩家传进 hgNewYearPayload', /hgNewYearPayload\(ctx\.player\)/.test(code));
  ck('源码：不再用配置天数冒充货币数', !/ydAllcount: Math\.max\(1, intOf\(cl\('exChangeDay'\)/.test(code));
  ck('源码：2044/2047 不再是 ctx.push(id,null) 空帧', !/2044: \(_d, ctx, uuid\) => ctx\.push\(2044, null/.test(code) && !/2047: \(_d, ctx, uuid\) => ctx\.push\(2047, null/.test(code));

  let pass = 0;
  for (const [n, c] of checks) { if (!c) console.log('  FAIL ' + n); else pass++; }
  console.log('unit ' + pass + '/' + checks.length);
  console.log(pass === checks.length ? 'PASS springreal-unit' : 'FAIL springreal-unit');
  process.exit(pass === checks.length ? 0 : 1);
}

// ---- 端到端（隔离服，存档副本）----
import protobuf from 'protobufjs';
import { WebSocket } from 'ws';
const DIR = 'proto/hot/';
const PORT = Number(process.env.PORT ?? 9100);
const HOST = process.env.HOST ?? '127.0.0.1';
const WORLD = process.env.WORLD_FILE ?? 'server/data/world.json';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const root = protobuf.loadSync(DIR + 'gamepb.proto');
const msgmap = JSON.parse(readFileSync(DIR + 'msgmap.json', 'utf8'));
const world = JSON.parse(readFileSync(WORLD, 'utf8'));
let p1 = null;
for (const x of world.players) if (x.accountId === 'test1' && (!p1 || (x.items ?? []).length > (p1.items ?? []).length)) p1 = x;
if (!p1) { console.log('FAIL springreal (missing test1)'); process.exit(1); }
const frame = (id, uuid, body) => { const b = Buffer.alloc(8 + body.length); b.writeInt16LE(body.length + 6, 0); b.writeInt16LE(3, 2); b.writeInt16LE(id, 4); b.writeInt16LE(uuid, 6); Buffer.from(body).copy(b, 8); return b; };
const enc = (id, o) => { if (o == null) return Buffer.alloc(0); const n = msgmap.req[String(id)]; if (!n) return Buffer.alloc(0); const t = root.lookupType(n); return Buffer.from(t.encode(t.fromObject(o)).finish()); };
const dec = (id, buf) => { const n = msgmap.resp[String(id)] ?? msgmap.req[String(id)]; if (!n) return null; const t = root.lookupType(n); try { return t.toObject(t.decode(buf), { longs: Number, defaults: false }); } catch { return null; } };
const ws = new WebSocket('ws://' + HOST + ':' + PORT);
let seq = 900; const got = [];
await new Promise((res, rej) => { ws.on('open', res); ws.on('error', rej); });
ws.on('message', (raw) => { const b = Buffer.from(raw); const id = b.readUInt16LE(6); const uuid = b.readUInt16LE(8); const code = b.readInt32LE(10); let d = null; if (b.length >= 14) d = dec(id, b.subarray(14)); got.push({ id, uuid, code, d }); });
const send = async (id, o) => { ws.send(frame(id, seq++, enc(id, o))); await sleep(160); };
const waitF = async (id, pred = () => true, ms = 4000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { const h = got.filter((x) => x.id === id && pred(x)); if (h.length) return h[h.length - 1]; await sleep(40); } return null; };
const waitMore = async (id, n, ms = 3000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { const h = got.filter((x) => x.id === id); if (h.length >= n) return h; await sleep(40); } return got.filter((x) => x.id === id); };
const ck = (n, c) => checks.push([n, !!c]);
const checks = [];
const attrVal = (key) => { const h = got.filter((x) => x.id === 15 && Array.isArray(x.d?.attrs)); const last = h.length ? h[h.length - 1] : null; const row = (last?.d?.attrs ?? []).filter((a) => Number(a.key) === key); return row.length ? Number(row[row.length - 1].value) : null; };

await send(1, { accId: 'test1' });
await send(3, { str: p1.id });
await sleep(400);

// 1) 1340 兑换面板：货币/已购都取真台账
await send(1340, null);
const ny0 = (await waitF(1340))?.d ?? {};
ck('1340 code=0 且 180 行 huodongdata', (await waitF(1340))?.code === 0 && (ny0.huodongdata ?? []).length === 180);
ck('1340 ydAllcount = 背包真实 I0120020（seed=40）', Number(ny0.ydAllcount) === 40);
ck('1340 初始已购全 0', (ny0.huodongdata ?? []).every((r) => Number(r.intValue) === 0));

// 2) 1341 真买：id=1 单价 1、奖励 10002×800/份
const money0 = attrVal(10001);
await send(1341, { intValue: 2, strValue: '1' });
ck('1341 购买成功 code=0', (await waitF(1341))?.code === 0);
await send(1340, null);
const ny1 = (await waitF(1340, (x) => (x.d?.huodongdata ?? []).some((r) => Number(r.intValue) === 2)))?.d ?? {};
ck('1341 已购数 +2（1340.intValue）', Number((ny1.huodongdata ?? []).find((r) => r.strValue === '1')?.intValue) === 2);
ck('1341 真扣货币 2 个（ydAllcount 40→38）', Number(ny1.ydAllcount) === 38);
ck('1341 奖励真入钱袋（10002×800×2 ⇒ 钱 +1600）', money0 === null || attrVal(10001) === money0 + 1600);
await send(1341, { intValue: 1, strValue: 'nope' });
ck('1341 未知行被拒 code=-1', (await waitF(1341, (x) => x.code === -1))?.code === -1);
await send(1341, { intValue: 71, strValue: String(world.__limitedId ?? '21') });
ck('1341 超限购被拒 code=-1（id=21 buyNum=70）', (await waitF(1341, (x) => x.code === -1))?.code === -1);

// 3) 2042 任务进度来自 476 累计充值（seed total=150）
await send(2042, { str: 'hd_chongqian' });
const rk0 = (await waitF(2042))?.d ?? {};
ck('2042 hd_chongqian taskScore=150（真实进度）', String(rk0.taskScore ?? '') === '150' && String(rk0.myScore ?? '') === '150');
ck('2042 达标 ⇒ taskStatus=1', Number(rk0.taskStatus) === 1);
ck('2042 taskId = 首个未领任务', rk0.taskId === 'kaifu_task_10001');

// 4) 2044 领取（真发货 10003×20）
const gold0 = attrVal(10003);
await send(2044, { str: 'kaifu_task_10001' });
ck('2044 领取成功 code=0', (await waitF(2044))?.code === 0);
await send(2044, { str: 'kaifu_task_10001' });
ck('2044 重复领取被拒 code=-1', (await waitF(2044, (x) => x.code === -1))?.code === -1);
ck('2044 奖励真入账（10003 +20）', gold0 === null || attrVal(10003) === gold0 + 20);
await send(2042, { str: 'hd_chongqian' });
const rk1 = (await waitF(2042, (x) => x.d?.taskId === 'kaifu_task_10002'))?.d ?? {};
ck('2042 领取后推进到下一个任务', rk1.taskId === 'kaifu_task_10002');

// 5) 2047 礼包（每榜 1 次）+ 2046 台账
await send(2047, { str: 'hd_chongqian' });
ck('2047 礼包领取成功 code=0', (await waitF(2047))?.code === 0);
await send(2046, null);
const gift = (await waitF(2046))?.d ?? {};
ck('2046 领取后 hd_chongqian intValue=1', Number((gift.list ?? []).find((x) => x.strValue === 'hd_chongqian')?.intValue) === 1);
await send(2047, { str: 'hd_chongqian' });
ck('2047 重复领取被拒 code=-1', (await waitF(2047, (x) => x.code === -1))?.code === -1);
await send(2047, { str: 'bogus' });
ck('2047 未知榜被拒 code=-1', (await waitF(2047, (x) => x.code === -1))?.code === -1);

// 6) hd_costgold 无台账 ⇒ 进度 0、未达成（不编造）
await send(2042, { str: 'hd_costgold' });
const rk2 = (await waitF(2042, (x) => x.d?.rankId === 'hd_costgold'))?.d ?? {};
ck('2042 hd_costgold taskScore=0 且 taskStatus=0', String(rk2.taskScore ?? '') === '0' && Number(rk2.taskStatus) === 0);
ck('2042 hd_costgold myScore=0（无累消台账）', String(rk2.myScore ?? '') === '0');

let pass = 0;
for (const [n, c] of checks) { if (!c) console.log('  FAIL ' + n); else pass++; }
console.log('e2e ' + pass + '/' + checks.length);
console.log(pass === checks.length ? 'PASS springreal' : 'FAIL springreal');
process.exit(pass === checks.length ? 0 : 1);