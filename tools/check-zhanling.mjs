// tools/check-zhanling.mjs - 第 188 轮：战令 426 面板 / 427 领取 / 430 买活跃度
// 用法：
//   node --experimental-strip-types tools/check-zhanling.mjs --unit
//   TABLE=hot PORT=9106 WORLD_FILE=/workspace/.tmp/r188/world.json node tools/check-zhanling.mjs
//   TABLE=old PORT=9107 WORLD_FILE=/workspace/.tmp/r188/world-old.json node tools/check-zhanling.mjs
// 客户端契约（client-hot 实测，详见 server/src/zhanling.ts 顶部）：
//   426 ZhanLingPanel{status,time,zlHyd,list[Int3Msg],period}：time<=0 客户端直接关面板；period 决定取哪一期 26 档；
//        list 必须覆盖整期（长度不等会亮 richgoto），it1=档位 id、it2=免费轨状态、it3=付费轨状态（2 已领 / 1 可领 / 0 未达成）。
//   427 Int2Msg{it1:-1,it2:track}：只传轨，一次领完该轨全部可领档；回包 IntStrs{id:track,strs:[档位 id]}。
//   430 IntMsg{it:缺多少活跃度}：价格 = it × ZhanLingCLData.buyHuoYueDu(3)，货币 GOLD_B=10004（服务端 p.gold）。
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
  const Z = await import('../server/src/modules/recharge_gift/zhanling.ts');
  const checks = [];
  const ck = (n, c) => checks.push([n, !!c]);
  const mk = (over = {}) => ({ id: 'pm1', accountId: 'test1', name: '.r188', lv: 50, zhanli: 1000, vocation: 1, gold: 100000, money: 0, items: [], partners: [], equips: [], skills: [], tasks: [], doneTasks: [], bag: {}, ...over });
  const NOW = Date.UTC(2026, 0, 15, 3, 0, 0);

  const rows = Z.zlRows();
  ck('ZhanLingData 解析出 182 行', rows.length === 182);
  const types = [];
  for (let t = 1; t <= 7; t++) types.push(Z.zlRowsOf(t).length);
  ck('七期各 26 档', types.every((n) => n === 26));
  const p1rows = Z.zlRowsOf(1);
  ck('单期 hyd 严格递增', p1rows.every((r, i) => i === 0 || r.hyd > p1rows[i - 1].hyd));
  ck('单期最后一档 hyd=2400', Z.zlMaxHyd() === 2400 && p1rows[p1rows.length - 1].hyd === 2400);
  ck('每档 rewards 非空（客户端直接取 [0]）', p1rows.every((r) => r.rewards.length >= 1 && r.rewards[0][0] && r.rewards[0][1] > 0));
  ck('每档 superRewards 非空', p1rows.every((r) => r.superRewards.length >= 1));
  ck('ZhanLingCLData.buyHuoYueDu=3', Z.zlConst('buyHuoYueDu', -1) === 3);
  ck('ZhanLingCLData.lastDays=5', Z.zlConst('lastDays', -1) === 5);

  const fresh = mk();
  const pan0 = Z.zlPanel(fresh, NOW);
  ck('新玩家 status=0（未购付费轨）', pan0.status === 0);
  ck('新玩家 time 是距赛季结束的剩余毫秒（0<time<=30天）', Number(pan0.time) > 0 && Number(pan0.time) <= 30 * 86400000);
  ck('新玩家 period=1 且 list 覆盖整期 26 档', pan0.period === 1 && pan0.list.length === 26);
  ck('新玩家 zlHyd=0 且全档未达成', pan0.zlHyd === 0 && pan0.list.every((x) => x.it2 === 0 && x.it3 === 0));

  const seeded = mk({ doneTasks: Array.from({ length: 3 }, (_, i) => 'T' + i) });
  const panS = Z.zlPanel(seeded, NOW);
  ck('按 doneTasks 种子化：3 个任务 = 60 活跃度', panS.zlHyd === 60);
  ck('hyd=50 档可领、hyd=100 档未达成', panS.list.find((x) => x.it1 === 1001).it2 === 1 && panS.list.find((x) => x.it1 === 1002).it2 === 0);

  const cl = Z.zlClaim(seeded, 0, NOW);
  ck('免费轨领取成功且含 1001 档', cl.ok && cl.ids.includes('1001'));
  ck('免费轨发放 rewards 条目', cl.granted.length >= 1 && cl.granted[0][0].startsWith('I'));
  const panAfter = Z.zlPanel(seeded, NOW);
  ck('领后 426 该档 it2=2', panAfter.list.find((x) => x.it1 === 1001).it2 === 2);
  const cl2 = Z.zlClaim(seeded, 0, NOW);
  ck('重复领取同一轨被拒（reason=none）', !cl2.ok && cl2.reason === 'none');
  const cp = Z.zlClaim(seeded, 1, NOW);
  ck('未购付费轨领取被拒（reason=no-pass）', !cp.ok && cp.reason === 'no-pass');
  seeded.zhanling.passBought = true;
  const cp2 = Z.zlClaim(seeded, 1, NOW);
  ck('购后付费轨领取成功且发 superRewards', cp2.ok && cp2.granted.length >= 1);
  ck('付费轨领后 it3=2', Z.zlPanel(seeded, NOW).list.find((x) => x.it1 === 1001).it3 === 2);

  const before = Z.zlPanel(seeded, NOW).zlHyd;
  Z.zlAddPoints(seeded, NOW, 20);
  ck('完成任务加 20 活跃度', Z.zlPanel(seeded, NOW).zlHyd === before + 20);
  const buy = Z.zlBuyCheck(seeded, 40, NOW);
  ck('430 买活跃度价 = 缺口 × 3', buy.ok && buy.points === 40 && buy.cost === 120);
  Z.zlApplyBuy(seeded, buy.points, NOW);
  ck('买入后活跃度累加', Z.zlPanel(seeded, NOW).zlHyd === before + 60);
  const huge = Z.zlBuyCheck(seeded, 999999, NOW);
  ck('430 缺口超过本期上限时收窄到剩余空间', huge.ok && huge.points === 2400 - (before + 60));
  const bad = Z.zlBuyCheck(seeded, 0, NOW);
  ck('430 it<=0 被拒（reason=bad-need）', !bad.ok && bad.reason === 'bad-need');

  const full = mk({ doneTasks: Array.from({ length: 200 }, (_, i) => 'F' + i) });
  Z.zlStateOf(full, NOW);
  full.zhanling.points = 2400;
  const fullRes = Z.zlBuyCheck(full, 10, NOW);
  ck('满档后再买被拒（reason=full）', !fullRes.ok && fullRes.reason === 'full');
  const panP1 = Z.zlPanel(full, NOW);
  ck('2400 活跃度仍是第 1 期且 zlHyd=2400（末档可达）', panP1.period === 1 && panP1.zlHyd === 2400);
  ck('末档 hyd=2400 在满档时可领', panP1.list[panP1.list.length - 1].it2 === 1);
  full.zhanling.points = 2401;
  const panP2 = Z.zlPanel(full, NOW);
  ck('2401 活跃度进第 2 期且 zlHyd=1', panP2.period === 2 && panP2.zlHyd === 1 && panP2.list.length === 26);

  const stale = mk({ doneTasks: ['A'] });
  Z.zlStateOf(stale, NOW);
  stale.zhanling.seasonEnd = NOW - 1000;
  stale.zhanling.claimedFree = ['1:1001'];
  const panRoll = Z.zlPanel(stale, NOW);
  ck('赛季到期清零活跃度并顺延窗口', panRoll.zlHyd === 0 && Number(panRoll.time) > 0 && Number(panRoll.time) <= 30 * 86400000 && panRoll.list.every((x) => x.it2 !== 2));

  const pass = checks.filter(([, v]) => v).length;
  for (const [n, v] of checks) console.log((v ? '  ok ' : 'FAIL ') + n);
  console.log('unit ' + pass + '/' + checks.length);
  console.log(pass === checks.length ? 'PASS r188-unit' : 'FAIL r188-unit');
  process.exit(pass === checks.length ? 0 : 1);
}

// ---- 端到端 ----
const root = protobuf.loadSync(DIR + 'gamepb.proto');
const msgmap = JSON.parse(readFileSync(DIR + 'msgmap.json', 'utf8'));
const world = JSON.parse(readFileSync(WORLD, 'utf8'));
const p1 = world.players.find((p) => p.accountId === 'test1');
if (!p1) { console.log('FAIL r188 (missing test1 in ' + WORLD + ')'); process.exit(1); }
// ZhanLingData（id`type`hyd`rewards`superRewards）：面板回包不带 hyd，买活跃度时要按配置算缺口。
const tlRows = readFileSync('server/data/config/ZhanLingData.txt', 'utf8')
  .replace(/\r\n/g, '\n')
  .split('\n')
  .filter((l) => l.length > 0)
  .slice(2)
  .map((l) => l.split('\u0060'))
  .map((c) => ({ id: Number(c[0]), type: Number(c[1]), hyd: Number(c[2]) }))
  .filter((r) => Number.isInteger(r.id) && Number.isInteger(r.type));
const WATCH = new Set([1, 3, 20, 426, 427, 430]);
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
  const waitAfter = async (id, from, ms = 3000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { const f = got.filter((x, i) => x.id === id && i >= from); if (f.length) return f[f.length - 1]; await sleep(40); } return null; };
  const clear = () => { got.length = 0; };
  return { ws, send, clear, got, opened, netError: () => netError, waitLast, waitAfter };
}

const a = client();
await a.opened;
if (a.netError()) { console.log('FAIL r188 (ws connect error ' + HOST + ':' + PORT + ')'); process.exit(1); }
const checks = [];
const ck = (n, v) => checks.push([n, !!v]);

await a.send(1, { accId: 'test1' });
await a.send(3, { str: p1.id });
await sleep(500);
a.clear();

await a.send(426, null);
const pan = await a.waitLast(426);

if (TABLE === 'hot') {
  ck('HOT 426 code=0', pan?.code === 0);
  ck('HOT 426 time 是剩余毫秒（<=0 会关面板，且不得是 1.8e12 绝对时间戳）', Number(pan?.d?.time) > 0 && Number(pan?.d?.time) <= 30 * 86400000);
  ck('HOT 426 list 覆盖整期 26 档（长度不等会亮 richgoto）', (pan?.d?.list ?? []).length === 26);
  ck('HOT 426 period 在 1..7', Number(pan?.d?.period) >= 1 && Number(pan?.d?.period) <= 7);
  ck('HOT 426 zlHyd 是非负整数', Number.isInteger(Number(pan?.d?.zlHyd)) && Number(pan?.d?.zlHyd) >= 0);
  ck('HOT 426 status ∈ {0,1}', [0, 1].includes(Number(pan?.d?.status)));
  ck('HOT 426 每档 it1 是数值 id', (pan?.d?.list ?? []).every((x) => Number.isInteger(Number(x.it1)) && Number(x.it1) > 0));

  let list = pan?.d?.list ?? [];
  let claimable = list.filter((x) => Number(x.it2) === 1);
  // 没有可领档时先买活跃度（照 ZhanLingBuyCountDlg 的算法：it = 下一档 hyd − 当前 zlHyd），
  // 让每次运行都能走到 427 的领取分支；hyd 来自 ZhanLingData，面板回包里不带。
  if (claimable.length === 0 && list.length > 0) {
    const hyd = Number(pan?.d?.zlHyd ?? 0);
    const period = Number(pan?.d?.period ?? 1);
    const cfg = tlRows.filter((r) => r.type === period).sort((x, y) => x.id - y.id);
    const next = cfg.find((r) => r.hyd > hyd);
    const needRaw = next ? Math.max(1, next.hyd - hyd) : 50;
    a.clear();
    await a.send(430, { it: needRaw });
    const ack = await a.waitLast(430);
    const repush = await a.waitLast(426);
    ck('HOT 430 code=0 且回推 426', ack?.code === 0 && !!repush);
    ck('HOT 430 回推活跃度增加 ' + needRaw, Number(repush?.d?.zlHyd ?? -1) === hyd + needRaw || Number(repush?.d?.period ?? 0) > period);
    list = repush?.d?.list ?? list;
    claimable = list.filter((x) => Number(x.it2) === 1);
  }

  a.clear();
  await a.send(427, { it1: -1, it2: 0 });
  const clFree = await a.waitLast(427);
  const errFree = (a.got ?? []).filter((x) => x.id === 20);
  if (claimable.length > 0) {
    ck('HOT 427 免费轨 code=0', clFree?.code === 0);
    ck('HOT 427 回包 id=0（免费轨）', Number(clFree?.d?.id) === 0);
    ck('HOT 427 回包 strs >= 1 个档位 id', (clFree?.d?.strs ?? []).length >= 1);
    const refreshed = await a.waitLast(426);
    ck('HOT 427 领后推送 426', !!refreshed);
    const claimedIds = new Set((clFree?.d?.strs ?? []).map(String));
    const stillOpen = (refreshed?.d?.list ?? []).filter((x) => claimedIds.has(String(x.it1)) && Number(x.it2) !== 2);
    ck('HOT 427 领过的档刷新为 it2=2', stillOpen.length === 0 && claimedIds.size > 0);
  } else {
    ck('HOT 427 无可领档时回错误帧', errFree.length >= 1 && errFree[errFree.length - 1].code === -1);
  }

  a.clear();
  await a.send(427, { it1: -1, it2: 1 });
  await sleep(200);
  const clPaid = (a.got ?? []).filter((x) => x.id === 427);
  const errPaid = (a.got ?? []).filter((x) => x.id === 20);
  if (Number(pan?.d?.status) === 0) {
    ck('HOT 427 未购付费轨被拒（错误帧 code=-1）', errPaid.length >= 1 && errPaid[errPaid.length - 1].code === -1 && clPaid.length === 0);
  } else {
    ck('HOT 427 已购付费轨 code=0 且 id=1', clPaid.length >= 1 && clPaid[clPaid.length - 1].d?.id === 1);
  }

  const goldBefore = Number(p1.gold ?? 0);
  a.clear();
  await a.send(430, { it: 10 });
  const ackBuy = await a.waitLast(430);
  const pushBuy = await a.waitLast(426);
  if (goldBefore >= 30) {
    ck('HOT 430 code=0', ackBuy?.code === 0);
    ck('HOT 430 扣 10×3 绑钻后回推 426', !!pushBuy && Number(pushBuy?.d?.zlHyd ?? -1) >= 0);
  } else {
    ck('HOT 430 绑钻不足时回 -1', ackBuy?.code === -1);
  }
} else {
  ck('OLD 426 code=0 且带 ZhanLingPanel', pan?.code === 0 && !!pan?.d);
  ck('OLD 426 list 26 档', (pan?.d?.list ?? []).length === 26);
  ck('OLD 426 time 是剩余毫秒（0<time<=30天）', Number(pan?.d?.time) > 0 && Number(pan?.d?.time) <= 30 * 86400000);
  a.clear();
  await a.send(427, { it1: -1, it2: 0 });
  await sleep(300);
  const old427 = (a.got ?? []).filter((x) => x.id === 427);
  const oldErr = (a.got ?? []).filter((x) => x.id === 20);
  ck('OLD 427 免费轨 code=0 或按错误帧拒绝', (old427.length >= 1 && old427[old427.length - 1].code === 0) || (oldErr.length >= 1 && oldErr[oldErr.length - 1].code === -1));
  a.clear();
  await a.send(430, { it: 10 });
  const old430 = await a.waitLast(430);
  ck('OLD 430 空 ack code=0', !!old430 && old430.code === 0 && !old430.d);
}

a.ws.close();
const pass = checks.filter(([, v]) => v).length;
for (const [n, v] of checks) console.log((v ? '  ok ' : 'FAIL ') + n);
console.log('unit ' + pass + '/' + checks.length);
console.log(pass === checks.length ? 'PASS r188 (' + TABLE + ')' : 'FAIL r188 (' + TABLE + ')');
process.exit(pass === checks.length ? 0 : 1);
