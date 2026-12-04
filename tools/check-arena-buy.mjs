// tools/check-arena-buy.mjs - 第 185 轮：竞技场里程碑 639 / 购买次数 641·971 / 生涯奖励 644（只读、可复跑）
// 用法：
//   node tools/check-arena-buy.mjs --unit                 纯逻辑单测（无需服务）
//   TABLE=hot PORT=9106 WORLD_FILE=/workspace/.tmp/r185/world.json node tools/check-arena-buy.mjs
//   TABLE=old PORT=9107 node tools/check-arena-buy.mjs
// 客户端契约：639/641/644 都是 sendMsgCallBack（无 resp 类型，只判 code）；971 只存在于热更表。
//   640.arenaReward[{count,rewardstate}] 驱动 ArenaThisSeverView 里程碑按钮；
//   643.shengyaList[{intValue:状态,strValue:arenaShengYaData.id}] 驱动 ArenaRankRewardDlg 生涯页。
//   641/971 价格 = 价格表末尾 window 求和，货币 10004 绑钻（p.gold）。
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
  const U = await import('../server/src/modules/arena/arenapvp.ts');
  const checks = [];
  const ck = (n, c) => checks.push([n, !!c]);
  U.resetPvp();
  const ms = U.arenaMilestones();
  ck('里程碑表非空且按 count 升序', ms.length >= 4 && ms.every((m, i) => i === 0 || m.count > ms[i - 1].count));
  ck('首个里程碑 count=5 且有奖励串', ms[0].count === 5 && ms[0].rewards.split(';').length >= 1);
  const sy = U.arenaShengyaRows();
  ck('生涯档 30 行', sy.length === 30);
  ck('生涯首档 jifen=60 且 id 非空', sy[0].jifen === 60 && sy[0].id.length > 0);
  const pr = U.arenaBuyPrices(false);
  const prc = U.arenaBuyPrices(true);
  ck('本服价格 10 档', pr.length === 10);
  ck('跨服价格 10 档', prc.length === 10);
  ck('本服末档价格 > 首档（阶梯涨价）', pr[pr.length - 1] > pr[0]);
  ck('奖励串解析 10004,20;I0030023,20', U.arenaRewardList('10004,20;I0030023,20').length === 2);
  ck('奖励串忽略非法段', U.arenaRewardList(';bad;10004,0;10004,5').length === 1);
  ck('新号 canBuyCount=10', U.canBuyCountOf('pX') === 10);
  const st0 = U.arenaStatusFor('pX', false);
  ck('640 初始 tiaozhanCount=5 / canBuyCount=10', st0.tiaozhanCount === 5 && st0.canBuyCount === 10);
  ck('640 arenaReward 行数 == 里程碑数且全未达', (st0.arenaReward ?? []).length === ms.length && st0.arenaReward.every((r) => r.rewardstate === 0));
  ck('640 OLD 无 type / HOT 有 type', !('type' in U.arenaStatusFor('pX', false)) && 'type' in U.arenaStatusFor('pX', true));
  const sy0 = U.shengyaFor('pX');
  ck('643 shengyaList 行数 == 生涯档数且全未达', (sy0.shengyaList ?? []).length === sy.length && sy0.shengyaList.every((r) => r.intValue === 0));
  ck('643 historyScore 初值 0', sy0.historyScore === 0);
  ck('未达标领里程碑 -> unmet', U.claimMilestone('pX', 5).reason === 'unmet');
  ck('未知里程碑 -> unknown', U.claimMilestone('pX', 7).reason === 'unknown');
  ck('空玩家领里程碑 -> no-player', U.claimMilestone('', 5).reason === 'no-player');
  ck('未达标领生涯 -> unmet', U.claimShengya('pX', sy[0].id).reason === 'unmet');
  ck('未知生涯档 -> unknown', U.claimShengya('pX', 'none').reason === 'unknown');
  ck('新号无空位可买 -> no-slot', U.buyChallenge('pX', false, 1, 9999).reason === 'no-slot');
  ck('购买次数非正 -> bad-count', (() => { const s = U.arenaStatusFor('pX', false); return s.tiaozhanCount === 5 && U.buyChallenge('pX', false, 0, 9999).reason === 'bad-count'; })());
  const A = { id: 'pX', name: '甲', lv: 50, vocation: 1 };
  for (let i = 0; i < 5; i++) U.resolveDuel(A, null, false);
  const st5 = U.arenaStatusFor('pX', false);
  ck('5 场后 tiaozhanCount=0 / winCount=5', st5.tiaozhanCount === 0 && st5.winCount === 5);
  ck('5 胜后里程碑 5 可领 (rewardstate=1)', (st5.arenaReward.find((r) => r.count === 5) ?? {}).rewardstate === 1);
  ck('钱不足买次数 -> no-money', U.buyChallenge('pX', false, 1, 0).reason === 'no-money');
  const buy2 = U.buyChallenge('pX', false, 2, 9999);
  ck('买 2 次成功并计价', buy2.ok && buy2.cost === pr[0] + pr[1] && buy2.count === 2);
  ck('买后 canBuyCount=8 / tiaozhanCount=2', buy2.canBuyCount === 8 && buy2.tiaozhanCount === 2);
  ck('超量购买 -> no-slot', U.buyChallenge('pX', false, 9, 9999).reason === 'no-slot');
  const claim5 = U.claimMilestone('pX', 5);
  ck('达标领里程碑成功且带奖励', claim5.ok && claim5.rewards.length > 0);
  ck('重复领里程碑 -> claimed', U.claimMilestone('pX', 5).reason === 'claimed');
  const st6 = U.arenaStatusFor('pX', false);
  ck('领后里程碑 5 rewardstate=2', (st6.arenaReward.find((r) => r.count === 5) ?? {}).rewardstate === 2);
  U.resolveDuel(A, null, false);
  const syAfter = U.shengyaFor('pX');
  ck('6 场后 historyScore>=60', syAfter.historyScore >= 60);
  ck('生涯首档变可领 (intValue=1)', (syAfter.shengyaList.find((r) => r.strValue === sy[0].id) ?? {}).intValue === 1);
  const cs = U.claimShengya('pX', sy[0].id);
  ck('生涯领奖成功且带奖励', cs.ok && cs.rewards.length > 0);
  ck('重复领生涯 -> claimed', U.claimShengya('pX', sy[0].id).reason === 'claimed');
  ck('领后生涯档 intValue=2', (U.shengyaFor('pX').shengyaList.find((r) => r.strValue === sy[0].id) ?? {}).intValue === 2);
  const canBuyBefore = U.canBuyCountOf('pX');
  const buyCross = U.buyChallenge('pX', true, 1, 9999);
  ck('跨服买 1 次走 crossTiaoZhanBuy 计价', buyCross.ok && buyCross.cost === prc[prc.length - canBuyBefore]);
  U.resetPvp();
  ck('resetPvp 复位 canBuyCount=10 与战绩', U.canBuyCountOf('pX') === 10 && U.arenaStatusFor('pX', false).winCount === 0);
  const pass = checks.filter(([, v]) => v).length;
  for (const [n, v] of checks) console.log((v ? '  ok ' : 'FAIL ') + n);
  console.log('unit ' + pass + '/' + checks.length);
  console.log(pass === checks.length ? 'PASS arena-buy-unit' : 'FAIL arena-buy-unit');
  process.exit(pass === checks.length ? 0 : 1);
}

// ---- 端到端 ----
const root = protobuf.loadSync(DIR + 'gamepb.proto');
const msgmap = JSON.parse(readFileSync(DIR + 'msgmap.json', 'utf8'));
const world = JSON.parse(readFileSync(WORLD, 'utf8'));
const p1 = world.players.find((p) => p.accountId === 'test1');
if (!p1) { console.log('FAIL arena-buy (missing test1 in ' + WORLD + ')'); process.exit(1); }
const WATCH = new Set([1, 3, 20, 631, 635, 638, 639, 640, 641, 643, 644, 971]);
const frame = (id, uuid, body) => {
  const b = Buffer.alloc(8 + body.length);
  b.writeInt16LE(body.length + 6, 0); b.writeInt16LE(3, 2); b.writeInt16LE(id, 4); b.writeInt16LE(uuid, 6);
  Buffer.from(body).copy(b, 8); return b;
};
const enc = (id, o) => { const n = msgmap.req[String(id)]; if (!n || o === null) return Buffer.alloc(0); const t = root.lookupType(n); return Buffer.from(t.encode(t.fromObject(o)).finish()); };
const dec = (id, buf) => { const n = msgmap.resp[String(id)]; if (!n) return null; const t = root.lookupType(n); return t.toObject(t.decode(buf), { longs: Number, defaults: false }); };
function client() {
  const ws = new WebSocket('ws://' + HOST + ':' + PORT);
  let seq = 700; let netError = false;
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
  const send = async (id, o) => { ws.send(frame(id, seq++, enc(id, o))); await sleep(340); };
  const waitLast = async (id, ms = 3000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { const f = got.filter((x) => x.id === id); if (f.length) return f[f.length - 1]; await sleep(40); } return null; };
  const clear = () => { got.length = 0; };
  return { ws, send, clear, got, opened, netError: () => netError, waitLast };
}
const a = client();
await a.opened;
if (a.netError()) { console.log('FAIL arena-buy (ws connect error ' + HOST + ':' + PORT + ')'); process.exit(1); }
const checks = [];
const ck = (n, v) => checks.push([n, !!v]);
const resps = (id) => a.got.filter((f) => f.id === id && f.uuid !== 0 && f.d);
const pushes = (id) => a.got.filter((f) => f.id === id && f.uuid === 0 && f.d);

await a.send(1, { accId: 'test1' });
await a.send(3, { str: p1.id });
await sleep(500);
a.clear();

// step1：640 / 643 面板基线
await a.send(640, null);
await a.send(643, null);
const st0 = (await a.waitLast(640))?.d ?? {};
const sy0 = (await a.waitLast(643))?.d ?? {};
ck('640 tiaozhanCount in 0..5', Number(st0.tiaozhanCount) >= 0 && Number(st0.tiaozhanCount) <= 5);
ck('640 canBuyCount in 0..10', Number(st0.canBuyCount) >= 0 && Number(st0.canBuyCount) <= 10);
ck('640 arenaReward 非空且状态合法', (st0.arenaReward ?? []).length >= 4 && st0.arenaReward.every((r) => r.rewardstate >= 0 && r.rewardstate <= 2));
ck('643 shengyaList 行数 >= 5（真实生涯档）', (sy0.shengyaList ?? []).length >= 5);
ck('643 shengyaList 状态合法且 strValue 非空', sy0.shengyaList.every((r) => r.intValue >= 0 && r.intValue <= 2 && String(r.strValue ?? '').length > 0));
ck('643 historyScore 是数字', typeof sy0.historyScore === 'number');

// step2：把挑战次数打到 0（多余次数也消耗掉，保证后续 buy 有槽位）
let st = st0;
let duels = 0;
while (Number(st.tiaozhanCount) > 0 && duels < 6) {
  await a.send(635, { str1: '' });
  await a.send(638, { str: '' });
  const f = await a.waitLast(640);
  st = f?.d ?? st;
  duels++;
}
const stAfter = (await a.waitLast(640))?.d ?? st;
ck('打满后 tiaozhanCount=0 且 winCount>=1', Number(stAfter.tiaozhanCount) === 0 && Number(stAfter.winCount) >= 1);

// step3：641 购买次数（原样按 canBuyCount 与金币分支）
a.clear();
await a.send(641, { it: 1 });
const r641 = await a.waitLast(641);
const buyOk = r641?.code === 0;
ck('641 回包 code in {0,-1}', r641 !== null && (r641.code === 0 || r641.code === -1));
if (buyOk) {
  const f = await a.waitLast(640);
  ck('641 成功后推 640：tiaozhanCount=1', Number(f?.d?.tiaozhanCount) === 1);
  ck('641 成功后 canBuyCount 递减 1', Number(f?.d?.canBuyCount) === Number(st0.canBuyCount) - 1);
}

// step4：再打一场（把生涯分推到 >=60），然后领里程碑 639
if (buyOk && Number((await a.waitLast(640))?.d?.tiaozhanCount) > 0) {
  await a.send(635, { str1: '' });
  await a.send(638, { str: '' });
  await sleep(300);
}
a.clear();
await a.send(639, { it: 5 });
const r639 = await a.waitLast(639);
ck('639 回包 code in {0,-1}', r639 !== null && (r639.code === 0 || r639.code === -1));
if (r639?.code === 0) {
  const f = await a.waitLast(640);
  ck('639 成功后推 640：里程碑 5 rewardstate=2', Number((f?.d?.arenaReward ?? []).find((r) => r.count === 5)?.rewardstate) === 2);
  await a.send(639, { it: 5 });
  ck('639 重复领取 code=-1', (await a.waitLast(639))?.code === -1);
}

// step5：644 生涯奖励（historyScore 达标时成功）
a.clear();
await a.send(643, null);
const syNow = (await a.waitLast(643))?.d ?? {};
const claimable = (syNow.shengyaList ?? []).find((r) => r.intValue === 1);
await a.send(644, { str: claimable ? claimable.strValue : '1' });
const r644 = await a.waitLast(644);
ck('644 回包 code in {0,-1}', r644 !== null && (r644.code === 0 || r644.code === -1));
if (r644?.code === 0) {
  const f = await a.waitLast(643);
  ck('644 成功后推 643：该档 intValue=2', (f?.d?.shengyaList ?? []).some((r) => r.intValue === 2));
}

// step6：971 跨服（仅热更表有该号）
a.clear();
await a.send(971, { it: 1 });
const r971 = await a.waitLast(971);
if (TABLE === 'hot') {
  ck('HOT 971 回包 code in {0,-1}', r971 !== null && (r971.code === 0 || r971.code === -1));
} else {
  ck('OLD 971 空 ack code=0', r971 !== null && r971.code === 0);
}

a.ws.close();
const pass = checks.filter(([, v]) => v).length;
for (const [n, v] of checks) console.log((v ? '  ok ' : 'FAIL ') + n);
console.log('e2e ' + pass + '/' + checks.length + ' ' + TABLE);
console.log(pass === checks.length ? 'PASS arena-buy ' + TABLE : 'FAIL arena-buy ' + TABLE);
process.exit(pass === checks.length ? 0 : 1);
