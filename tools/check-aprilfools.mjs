// tools/check-aprilfools.mjs - 第 112 轮 愚人节寻宝 AprilFoolsXunBaoView 族 909/910/912/913/914 验证（只读、可复跑）
// 用法：
//   node tools/check-aprilfools.mjs --unit                              纯逻辑单测（无需服务）
//   TABLE=hot PORT=9106 WORLD_FILE=/workspace/.tmp/.../world.json node tools/check-aprilfools.mjs
// 客户端消费者：client-hot/AprilFoolsXunBaoView.ts(909/910/912/913/914) + AprilFoolsDrawAwardView.ts(913)
//   五号共用 XunBaoInfo：leijiReward>=5行(intValue!=2)、xunBaoNineGridInfo>=1行、items 空（停在抽卡面板）
import WebSocket from 'ws';
import protobuf from 'protobufjs';
import { readFileSync } from 'node:fs';

const UNIT = process.argv.includes('--unit');

const SEPAF = String.fromCharCode(96);
/** 按列名读 server/data/config/<name>.txt（缺表返回 []，不抛）。 */
const afRows = (name) => {
  let txt = '';
  try { txt = readFileSync('server/data/config/' + name + '.txt', 'utf8'); } catch { return []; }
  const ls = txt.replace(/\r\n/g, '\n').split('\n').filter((l) => l.trim());
  const head = (ls[0] ?? '').split(SEPAF).map((s) => s.trim());
  return ls.slice(2).map((line) => {
    const parts = line.split(SEPAF);
    const o = {};
    for (let i = 0; i < head.length; i++) o[head[i]] = parts[i] ?? '';
    return o;
  });
};
const afConstRaw = (key) => String(afRows('AprilFoolsConstData').find((r) => r.key === key)?.value ?? '');
const TABLE = process.env.TABLE === 'old' ? 'old' : 'hot';
const DIR = TABLE === 'hot' ? 'proto/hot/' : 'proto/';
const PORT = Number(process.env.PORT ?? 9106);
const HOST = process.env.HOST ?? '127.0.0.1';
const WORLD = process.env.WORLD_FILE ?? 'server/data/world.json';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---- 纯逻辑单测 ----
if (UNIT) {
  const m = await import('../server/src/modules/activity/aprilfools.ts');
  const checks = [];
  const ck = (n, c) => checks.push([n, !!c]);
  // ---- 配置读取（真表）----
  const rows = m.afLeijiRows();
  ck('leiji 10 档', rows.length === 10);
  ck('leiji 首档 id=1 count=15', rows[0]?.id === '1' && rows[0]?.count === 15);
  ck('leiji 按 count 升序', rows.every((r, i) => i === 0 || rows[i - 1].count <= r.count));
  ck('leiji 每档有奖励道具', rows.every((r) => Array.isArray(r.item) && r.item.length === 2));
  const stars = m.afStarRows();
  ck('星耀 7 级', stars.length === 7 && stars.every((r, i) => r.lv === i + 1));
  ck('星耀 needNum 20/40/60/100/150/200/200', stars.map((r) => r.needNum).join(',') === '20,40,60,100,150,200,200');
  ck('星耀 addNum 都解析成 1~3', stars.every((r) => r.addMin === 1 && r.addMax === 3));
  ck('星耀升级消耗 I0120059,1', stars.every((r) => r.cost?.[0] === 'I0120059' && r.cost?.[1] === 1));
  // P6-2：官方 1.0.486 把 AprilFoolsConstData.xunBaoCost 换成 I0120059,1（原 I0120055,1），
  // 断言改为「与表一致」+ 钉 486 官方值，两边都不许漂。
  const apCost = (k) => { const v = String(afConstRaw(k)).split(','); return [v[0], Number(v[1]) || 0]; };
  ck('抽 1 次消耗 = xunBaoCost', JSON.stringify(m.afDrawCost(1)) === JSON.stringify(apCost('xunBaoCost')));
  ck('抽 1 次消耗 I0120059,1（1.0.486 官方）', JSON.stringify(m.afDrawCost(1)) === JSON.stringify(['I0120059', 1]));
  ck('抽 10 次消耗 = xunBaoCost10', JSON.stringify(m.afDrawCost(10)) === JSON.stringify(apCost('xunBaoCost10')));
  ck('抽 10 次消耗 I0120059,10（1.0.486 官方）', JSON.stringify(m.afDrawCost(10)) === JSON.stringify(['I0120059', 10]));
  ck('首级=1 满级=7', m.afFirstLv() === 1 && m.afMaxLv() === 7);

  // ---- 空玩家回包（客户端渲染不变量）----
  const p = m.xunBaoPayload();
  ck('freeCount=3', p.freeCount === 3);
  ck('xunBaoSumCount=0', p.xunBaoSumCount === 0);
  ck('xunBaoState=0', p.xunBaoState === 0);
  ck('leijiReward 非空', Array.isArray(p.leijiReward) && p.leijiReward.length >= 5);
  ck('leijiReward[].strValue 为配置档位id', p.leijiReward.every((x) => String(x.strValue ?? '') !== ''));
  ck('leijiReward[].intValue!=2 不满档', p.leijiReward.every((x) => x.intValue !== 2));
  ck('xunBaoNineGridInfo 非空', Array.isArray(p.xunBaoNineGridInfo) && p.xunBaoNineGridInfo.length >= 1);
  ck('xunBaoNineGridInfo 9 行', p.xunBaoNineGridInfo.length === 9);
  ck('items 空数组停在抽卡面板', Array.isArray(p.items) && p.items.length === 0);
  ck('标量字段齐全', [p.baoXiangCount, p.baoXiangQuality, p.xunBaoDouble, p.starLv, p.starNum].every((v) => Number.isInteger(v)));
  ck('空玩家 starLv=1', p.starLv === 1);
  ck('afBody(null) 与旧导出同构', JSON.stringify(m.afBody(null)) === JSON.stringify(p));

  // ---- 抽取台账 ----
  ck('抽 2 次是非法档位', m.afDrawPlan(2).ok === false && m.afDrawPlan(2).reason === 'bad-count');
  ck('抽 0 次是非法档位', m.afDrawPlan(0).ok === false);
  ck('抽 1/10 次合法', m.afDrawPlan(1).ok && m.afDrawPlan(10).ok);
  ck('抽 1 次扣 1 张券', m.afDrawPlan(1).pay?.[1] === 1 && m.afDrawPlan(10).pay?.[1] === 10);
  const p1 = {};
  const d1 = m.afDrawApply(p1, 1, () => 0);
  ck('抽 1 次 gain=1(sum1/starNum1)', d1.ok && d1.gain === 1 && d1.state.sum === 1 && d1.state.starNum === 1);
  const d10 = m.afDrawApply(p1, 10, () => 0.999999);
  ck('抽 10 次 gain=30(取上限)', d10.gain === 30 && d10.state.sum === 11 && d10.state.starNum === 31);
  ck('无玩家抽取被拒', m.afDrawApply(null, 1).ok === false);
  ck('非法档位不写台账', m.afDrawApply(p1, 3).ok === false && p1.af.sum === 11);

  // ---- 累计档位 ----
  const notReady = m.afLeijiClaim(p1, '1');
  ck('次数不足不可领', notReady.ok === false && notReady.reason === 'not-ready');
  m.afDrawApply(p1, 10, () => 0);
  const body1 = m.afBody(p1);
  ck('达标后 leijiReward[0]=1 可领', body1.leijiReward[0].intValue === 1);
  ck('达标后 xunBaoState=1 亮红点', body1.xunBaoState === 1);
  const c1 = m.afLeijiClaim(p1, '1');
  ck('领取档位 1 成功', c1.ok === true && c1.row?.id === '1');
  ck('领取发 I0140162x1', c1.row?.item?.[0] === 'I0140162' && c1.row?.item?.[1] === 1);
  ck('领后 intValue=2 已领', m.afBody(p1).leijiReward[0].intValue === 2);
  ck('领后红点熄灭', m.afBody(p1).xunBaoState === 0);
  ck('重复领取被拒', m.afLeijiClaim(p1, '1').reason === 'already');
  ck('未知档位被拒', m.afLeijiClaim(p1, 'zzz').reason === 'unknown-id');
  ck('空档位被拒', m.afLeijiClaim(p1, '').reason === 'unknown-id');
  ck('无玩家领取被拒', m.afLeijiClaim(null, '1').ok === false);

  // ---- 星耀升星 ----
  const sp = m.afStarPlan(p1);
  ck('starNum 足够可升星', sp.ok === true && sp.lv === 1 && sp.nextLv === 2);
  const numBefore = m.afStateOf(p1).starNum;
  const up = m.afStarApply(p1);
  ck('升星后 lv=2 余量保留', up.state.starLv === 2 && up.state.starNum === numBefore - 20);
  ck('升星消耗 I0120059,1', sp.pay?.[0] === 'I0120059' && sp.pay?.[1] === 1);
  const p2 = { af: { sum: 0, starLv: 7, starNum: 9999, leiji: [] } };
  ck('满级不可再升', m.afStarPlan(p2).ok === false && m.afStarPlan(p2).reason === 'max-lv');
  const p3 = { af: { sum: 0, starLv: 3, starNum: 5, leiji: [] } };
  ck('星耀值不足不可升', m.afStarPlan(p3).reason === 'not-enough' && m.afStarApply(p3).state.starLv === 3);
  ck('无玩家升星被拒', m.afStarPlan(null).ok === false);

  // ---- 复位 ----
  ck('复位返回清掉的档数', m.afReset(p1) === 1);
  ck('复位后归零', m.afStateOf(p1).sum === 0 && m.afStateOf(p1).starLv === 1 && m.afStateOf(p1).leiji.length === 0);
  ck('空玩家复位不抛错', m.afReset(null) === 0);
  const pass = checks.filter(([, v]) => v).length;
  for (const [n, v] of checks) console.log((v ? '  ok ' : 'FAIL ') + n);
  console.log('unit ' + pass + '/' + checks.length);
  console.log(pass === checks.length ? 'PASS aprilfools-unit' : 'FAIL aprilfools-unit');
  process.exit(pass === checks.length ? 0 : 1);
}

// ---- 端到端 ----
const root = protobuf.loadSync(DIR + 'gamepb.proto');
const msgmap = JSON.parse(readFileSync(DIR + 'msgmap.json', 'utf8'));
const world = JSON.parse(readFileSync(WORLD, 'utf8'));
const hero = world.players.find((p) => p.accountId === 'test1');
if (!hero) { console.log('FAIL aprilfools (missing test1 in ' + WORLD + ')'); process.exit(1); }

const frame = (id, uuid, body) => {
  const b = Buffer.alloc(8 + body.length);
  b.writeInt16LE(body.length + 6, 0); b.writeInt16LE(3, 2); b.writeInt16LE(id, 4); b.writeInt16LE(uuid, 6);
  Buffer.from(body).copy(b, 8); return b;
};
const enc = (id, o) => { const n = msgmap.req[String(id)]; if (!n || o === null) return Buffer.alloc(0); const t = root.lookupType(n); return Buffer.from(t.encode(t.fromObject(o)).finish()); };
const dec = (id, buf) => { const n = msgmap.resp[String(id)]; if (!n) return null; const t = root.lookupType(n); return t.toObject(t.decode(buf), { longs: Number, defaults: false }); };
const WATCH = new Set([9, 10, 909, 910, 912, 913, 914, 1857, 1858, 1859]);
function client() {
  const ws = new WebSocket('ws://' + HOST + ':' + PORT);
  let seq = 920; let netError = false;
  const got = [];
  let resolveOpen; const opened = new Promise((r) => { resolveOpen = r; });
  ws.on('open', () => resolveOpen());
  ws.on('error', () => { netError = true; resolveOpen(); });
  ws.on('message', (raw) => {
    const b = Buffer.from(raw); const id = b.readUInt16LE(6);
    if (!WATCH.has(id)) return;
    let d = null; try { d = b.length > 14 ? dec(id, b.subarray(14)) : null; } catch (e) { d = null; }
    got.push({ id, uuid: b.readUInt16LE(8), code: b.readInt32LE(10), len: b.length, d });
  });
  const send = async (id, o) => { ws.send(frame(id, seq++, enc(id, o))); };
  const clear = () => { got.length = 0; };
  return { ws, send, clear, got, opened, netError: () => netError };
}
const waitF = async (fn, ms = 3000) => {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) { const r = fn(); if (r) return r; await sleep(40); }
  return null;
};
const resps = (c, id) => c.got.filter((f) => f.id === id && f.uuid !== 0 && f.code === 0);

const a = client();
await a.opened;
if (a.netError()) { console.log('FAIL aprilfools (ws connect error ' + HOST + ':' + PORT + ')'); process.exit(1); }
const checks = [];
const ck = (n, v) => checks.push([n, !!v]);

await a.send(1, { accId: 'test1' });
await a.send(3, { str: hero.id });
await waitF(() => a.got.length > 0);
await sleep(150);

// 909 面板刷新（bodyless）
// ---- 第 203 轮：真实台账（1857/1858/1859 与 909 族共用 p.af）----
const gm = async (c, text) => {
  c.clear();
  await c.send(9, { str: text });
  return await waitF(() => c.got.find((f) => f.id === 9));
};
const cli = async (c, id, body) => {
  c.clear();
  await c.send(id, body);
  const f = await waitF(() => c.got.find((x) => x.id === id) ?? null);
  return f;
};

if (TABLE === 'old') {
  // 旧表两表 msgmap 里九号全无 req/resp ⇒ 只能 14 字节空 ack（code=0），绝不能带 body。
  await gm(a, 'afReset');
  for (const id of [909, 910, 912, 913, 914, 1857, 1858, 1859]) {
    const f = await cli(a, id, id === 910 ? { str: '1' } : id === 912 || id === 1859 ? { it1: 1, it2: 0 } : id === 913 ? { it: 1 } : null);
    ck(id + ' 旧表空 ack code=0', !!f && f.code === 0);
    ck(id + ' 旧表 ack 无 body', !!f && f.len === 14 && !f.d);
  }
} else {
  await gm(a, 'afReset');
  await gm(a, 'afGive,I0120055,40');
  await gm(a, 'afGive,I0120059,5');

  // 909 面板刷新（bodyless）→ 空台账
  const d909 = (await cli(a, 909, null))?.d;
  ck('909 resp XunBaoInfo', !!d909 && d909.xunBaoSumCount === 0);
  ck('909 leijiReward 10 档', (d909?.leijiReward ?? []).length === 10);
  ck('909 leijiReward 全 0（未达）', (d909?.leijiReward ?? []).every((x) => x.intValue === 0));
  ck('909 starLv=1 starNum=0', d909?.starLv === 1 && d909?.starNum === 0);
  ck('909 nineGrid 9 行', (d909?.xunBaoNineGridInfo ?? []).length === 9);

  // 910 次数不足不可领（sum=0 < 15）
  const f910bad = await cli(a, 910, { str: '1' });
  ck('910 次数不足回 code=-1', f910bad?.code === -1);
  ck('910 失败不带 body', f910bad?.len === 14);

  // 912 抽 1 次
  const d912 = (await cli(a, 912, { it1: 1, it2: 0 }))?.d;
  ck('912 抽取后 sum=1', d912?.xunBaoSumCount === 1);
  ck('912 starNum 落在 1..3', d912?.starNum >= 1 && d912?.starNum <= 3);
  ck('912 nineGrid 9 行', (d912?.xunBaoNineGridInfo ?? []).length === 9);

  // 913 继续抽 1 次（IntMsg{it}）
  const d913 = (await cli(a, 913, { it: 1 }))?.d;
  ck('913 继续抽 sum=2', d913?.xunBaoSumCount === 2);
  ck('913 leijiReward 非空', (d913?.leijiReward ?? []).length >= 5);

  // 914 继续（bodyless）
  const d914 = (await cli(a, 914, null))?.d;
  ck('914 freeCount=3', d914?.freeCount === 3);
  ck('914 items 空（停在抽卡面板）', !d914?.items || (d914?.items ?? []).length === 0);
  ck('914 与 913 同台账 sum=2', d914?.xunBaoSumCount === 2);

  // 912 非法档位（3）被拒
  const f912bad = await cli(a, 912, { it1: 3, it2: 0 });
  ck('912 非法档位回 code=-1', f912bad?.code === -1);

  // 1858 星耀面板拉状态
  const d1858 = (await cli(a, 1858, null))?.d;
  ck('1858 与 912 共用台账 sum=2', d1858?.xunBaoSumCount === 2);
  ck('1858 starLv=1', d1858?.starLv === 1);

  // 1859 十连（Int2Msg{it1:10,it2:skip}）
  const d1859 = (await cli(a, 1859, { it1: 10, it2: 1 }))?.d;
  ck('1859 十连后 sum=12', d1859?.xunBaoSumCount === 12);
  ck('1859 starNum 随抽取增长', d1859?.starNum >= 12);

  // GM afStar,50 → 1857 升星（needNum=20）
  await gm(a, 'afStar,50');
  const d1857 = (await cli(a, 1857, null))?.d;
  ck('1857 升星 lv=2', d1857?.starLv === 2);
  ck('1857 升星扣掉 needNum=20', d1857?.starNum === 30);

  // 再十连到 22 次 → 累计档 1（15 次）可领
  const d1859b = (await cli(a, 1859, { it1: 10, it2: 0 }))?.d;
  ck('再十连累计 22 次', d1859b?.xunBaoSumCount === 22);
  ck('档位 1 变可领(1)', (d1859b?.leijiReward ?? []).find((x) => x.strValue === '1')?.intValue === 1);
  ck('档位 2 仍未达(0)', ((d1859b?.leijiReward ?? []).find((x) => x.strValue === '2')?.intValue ?? 0) === 0);
  ck('可领时 xunBaoState=1', d1859b?.xunBaoState === 1);

  // 910 领取档位 1
  a.clear();
  await a.send(910, { str: '1' });
  const d910 = await waitF(() => resps(a, 910)[0]?.d);
  ck('910 领取成功 intValue=2', (d910?.leijiReward ?? []).find((x) => x.strValue === '1')?.intValue === 2);
  ck('910 领取后红点熄灭', d910?.xunBaoState === 0);
  ck('910 领取发道具 S2C_10', a.got.some((f) => f.id === 10));

  // 重复领取被拒
  const f910dup = await cli(a, 910, { str: '1' });
  ck('910 重复领取 code=-1', f910dup?.code === -1);
}

const pass = checks.filter(([, v]) => v).length;
for (const [n, v] of checks) console.log((v ? '  ok ' : 'FAIL ') + n);
console.log('TABLE=' + TABLE + ' HOST=' + HOST + ':' + PORT + ' checks ' + pass + '/' + checks.length);
const ok = pass === checks.length && !a.netError();
console.log(ok ? 'PASS aprilfools' : 'FAIL aprilfools');
a.ws.close();
process.exit(ok ? 0 : 1);
