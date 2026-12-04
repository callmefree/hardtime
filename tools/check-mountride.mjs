// tools/check-mountride.mjs — 第 142 轮 坐骑骑乘族 685/686/687/688 + 682 载荷修正 验证（可复跑、幂等）
// 用法：
//   node --experimental-strip-types tools/check-mountride.mjs --unit
//   TABLE=hot PORT=9106 WORLD_FILE=/workspace/.tmp/r142/world.json node tools/check-mountride.mjs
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
  const m = await import('../server/src/modules/shared/mount/mountride.ts');
  const checks = [];
  const ck = (n, c) => checks.push([n, !!c]);
  const mk = (over = {}) => ({
    id: 'p1', accountId: 'acc1', name: '测试', lv: 51, vocation: 3, sex: 0, money: 999999, gold: 1000,
    race: 1, exp: 0, mapId: 'f1001', mapX: 0, mapY: 0, createdAt: 0,
    items: [
      { uuid: 'u1', tempId: 'I0130056', count: 1 },
      { uuid: 'u2', tempId: 'I0130065', count: 2 },
    ],
    mounts: ['5000001'],
    mountShowId: '5000001',
    tasks: [], acceptable: [], doneTasks: [],
    ...over,
  });

  // —— 表解析（MountSystemData 尾段列序 25 isRide / 27 term / 20 zuoQiRepGet）——
  const all = m.mountRows(mk({ mounts: [] }));
  ck('空坐骑玩家 mountRows 是空数组', Array.isArray(all) && all.length === 0);
  const goat = (await import('../server/src/modules/shared/mount/mounts.ts')).getMount('5000001');
  ck('5000001 可骑（isRide=1）', goat.isRide === 1);
  ck('5000001 永久（term=-1）', goat.term === -1);
  ck('5000001 重复返还 10004x300', !!goat.repGet && goat.repGet.tempId === '10004' && goat.repGet.count === 300);
  const temp = (await import('../server/src/modules/shared/mount/mounts.ts')).getMount('5000065');
  ck('5000065 是 30 天体验坐骑', temp.term === 30);

  // —— 等级与载荷 ——
  const p0 = mk({ mounts: ['5000001'] });
  ck('未拥有坐骑等级 0', m.mountLevelOf(p0, '5000002') === 0);
  ck('拥有但没记等级 = 1', m.mountLevelOf(p0, '5000001') === 1);
  p0.mountLvs = { '5000001': 5 };
  ck('显式等级 5 生效', m.mountLevelOf(p0, '5000001') === 5);
  const rows = m.mountRows(p0);
  ck('mountRows 每项是 strValue/intValue（682 必须是 repeated IntStrMsg）',
    rows.length === 1 && rows[0].strValue === '5000001' && rows[0].intValue === 5);
  ck('canjihuo 命中背包里的 5000056', m.mountActivatableIds(mk({ mounts: [] })).includes('5000056'));
  ck('已拥有不进 canjihuo', !m.mountActivatableIds(mk({ mounts: ['5000056'] })).includes('5000056'));
  const info = m.mountInfoPayload(p0);
  ck('682 mountIds 是数组', Array.isArray(info.mountIds) && info.mountIds.length === 1);
  ck('682 canjihuoMountIds 存在且 strs 是数组（客户端 e.canjihuoMountIds.strs 无空守卫）',
    !!info.canjihuoMountIds && Array.isArray(info.canjihuoMountIds.strs));
  ck('682 timeMount 是数组', Array.isArray(info.timeMount));
  ck('682 showId 透传展示坐骑', info.showId === '5000001');

  // —— 685 激活 ——
  const pa = mk({ mounts: [], mountShowId: '' });
  ck('685 未知 tempId 拒绝 no-cfg', m.mountActivate(pa, 'I9999999').reason === 'no-cfg');
  ck('685 空 tempId 拒绝 no-cfg', m.mountActivate(pa, '').reason === 'no-cfg');
  ck('685 没道具拒绝 no-item', m.mountActivate(mk({ mounts: [], items: [] }), 'I0130056').reason === 'no-item');
  const act = m.mountActivate(pa, 'I0130056');
  ck('685 成功激活 5000056', act.ok && act.def.id === '5000056');
  ck('685 扣掉 1 件道具并移除空记录', pa.items.find((x) => x.tempId === 'I0130056') === undefined);
  ck('685 激活后 1 级', m.mountLevelOf(pa, '5000056') === 1);
  const dup = m.mountActivate(pa, 'I0130056');
  // 5000056（魔法飞毯）的 zuoQiRepGet = 10004,500，所以重复获得返还 500 绑钻
  ck('685 重复获得返还 500 绑钻', dup.ok && dup.refund === 500 && pa.gold === 1500);
  const pt = mk({ mounts: [], items: [{ uuid: 'u9', tempId: 'I0130065', count: 2 }] });
  const actT = m.mountActivate(pt, 'I0130065');
  ck('685 体验坐骑激活成功', actT.ok && actT.def.term === 30);
  ck('685 体验坐骑写入到期时间戳', Number(pt.mountTerms['5000065']) > Date.now());
  const timeRows = m.mountTimeRows(pt);
  ck('682 timeMount 带体验坐骑', timeRows.length === 1 && timeRows[0].strValue === '5000065');

  // —— 686/687 骑乘 ——
  ck('686 没有坐骑拒绝 no-mount', m.mountSetRiding(mk({ mounts: [], mountShowId: '' }), true).reason === 'no-mount');
  const pr = mk();
  const ride = m.mountSetRiding(pr, true);
  ck('686 优先骑展示中的坐骑', ride.ok && ride.id === '5000001' && pr.ridingMount === '5000001');
  const pr2 = mk({ mountShowId: '5999999' });
  ck('686 展示 id 不在背包时回退到第一匹', m.mountSetRiding(pr2, true).id === '5000001');
  ck('687 下骑清空骑乘态', m.mountSetRiding(pr, false).ok && pr.ridingMount === '');

  // —— 688 进阶 ——
  const pu = mk();
  ck('688 未拥有拒绝 not-owned', m.mountUpgrade(pu, '5000002').reason === 'not-owned');
  ck('688 未知坐骑拒绝 no-cfg', m.mountUpgrade(pu, 'nope').reason === 'no-cfg');
  ck('688 1 级进阶价 300（repGet 300 × 1）', m.mountUpgradeCost(pu, '5000001').gold === 300);
  pu.mountLvs = { '5000001': 2 };
  ck('688 2 级进阶价 600', m.mountUpgradeCost(pu, '5000001').gold === 600);
  pu.gold = 100;
  ck('688 绑钻不足拒绝 no-gold', m.mountUpgrade(pu, '5000001').reason === 'no-gold');
  const pk = mk({ gold: 5000 });
  const up = m.mountUpgrade(pk, '5000001');
  ck('688 成功升到 2 级并扣 300 绑钻', up.ok && up.level === 2 && pk.gold === 4700 && m.mountLevelOf(pk, '5000001') === 2);
  const pMax = mk({ gold: 999999, mountLvs: { '5000001': m.MR_MAX_LV } });
  ck('688 满级拒绝 max-lv', m.mountUpgrade(pMax, '5000001').reason === 'max-lv');

  const pass = checks.filter(([, v]) => v).length;
  for (const [n, v] of checks) console.log((v ? '  ok ' : 'FAIL ') + n);
  console.log('unit ' + pass + '/' + checks.length);
  console.log(pass === checks.length ? 'PASS mountride-unit' : 'FAIL mountride-unit');
  process.exit(pass === checks.length ? 0 : 1);
}

const root = protobuf.loadSync(DIR + 'gamepb.proto');
const msgmap = JSON.parse(readFileSync(DIR + 'msgmap.json', 'utf8'));
const worldData = JSON.parse(readFileSync(WORLD, 'utf8'));
const hero = worldData.players.find((p) => p.accountId === 'test1');
const peer = worldData.players.find((p) => p.accountId === 'test2');
if (!hero) { console.log('FAIL mountride (missing test1 in ' + WORLD + ')'); process.exit(1); }
if (!peer) { console.log('FAIL mountride (missing test2 in ' + WORLD + ')'); process.exit(1); }

const frame = (id, uuid, body) => {
  const b = Buffer.alloc(8 + body.length);
  b.writeInt16LE(body.length + 6, 0); b.writeInt16LE(3, 2); b.writeInt16LE(id, 4); b.writeInt16LE(uuid, 6);
  Buffer.from(body).copy(b, 8); return b;
};
const enc = (id, o) => { const n = msgmap.req[String(id)]; if (!n || o === null) return Buffer.alloc(0); const t = root.lookupType(n); return Buffer.from(t.encode(t.fromObject(o)).finish()); };
const dec = (id, buf) => { const n = msgmap.resp[String(id)]; if (!n) return null; const t = root.lookupType(n); return t.toObject(t.decode(buf), { longs: Number, defaults: false }); };
const WATCH = new Set([3, 10, 11, 15, 20, 682, 684, 685, 686, 687, 688]);

function client(startSeq) {
  const ws = new WebSocket('ws://' + HOST + ':' + PORT);
  let seq = startSeq; let netError = false;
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
const errFrame = (c) => c.got.find((f) => f.id === 20 && f.code !== 0);
const outcome = async (c, id, uuid, ms = 2500) => {
  const f = await waitF(() => c.got.find((x) => (x.id === id && x.uuid === uuid) || (x.id === 20 && x.code !== 0)), ms);
  if (!f) return null;
  if (f.id === id && f.code === 0) return 'ok';
  return 'err';
};

const a = client(4200);
await a.opened;
if (a.netError()) { console.log('FAIL mountride (ws connect error ' + HOST + ':' + PORT + ')'); process.exit(1); }
const checks = [];
const ck = (n, v) => checks.push([n, !!v]);

await a.send(1, { accId: 'test1' });
const uLogin = await a.send(3, { str: hero.id });
await waitF(() => a.got.length > 0);
await sleep(250);
const loginF = a.got.find((f) => f.id === 3 && f.uuid === uLogin);
ck('登录包 code=0', !!loginF && loginF.code === 0);

const read682 = async (c) => {
  c.clear();
  const u = await c.send(682, { it: 0 });
  const f = await waitF(() => resp(c, 682, u), 5000);
  return { f, d: f?.d ?? {}, uuid: u };
};

let r682 = await read682(a);
ck('682 回显 uuid', r682.f?.uuid === r682.uuid);
ck('682 mountIds 是数组（本轮修正的回归点）', Array.isArray(r682.d.mountIds));
const selfRow = (r682.d.mountIds ?? []).find((x) => String(x.strValue) === '5000001');
ck('682 mountIds 含 5000001 且带等级', !!selfRow && Number(selfRow.intValue) >= 1);
ck('682 showId 是 5000001', String(r682.d.showId ?? '') === '5000001');
// canjihuoMountIds 必须存在（客户端无空守卫直接读 .strs，new Set(undefined) 才是安全的空集）
ck('682 canjihuoMountIds 存在且 strs 是数组或空', !!r682.d.canjihuoMountIds
  && (r682.d.canjihuoMountIds.strs === undefined || Array.isArray(r682.d.canjihuoMountIds.strs)));
// 没有体验坐骑时 repeated 字段被 protobufjs 省略成 undefined，客户端 e.timeMount && ... 有空守卫
ck('682 timeMount 是数组或省略', r682.d.timeMount === undefined || Array.isArray(r682.d.timeMount));

// 685：先用未知道具验拒绝分支，再按 canjihuo 列表决定「首次激活」或「重复获得返还」
a.clear();
let u = await a.send(685, { str: 'I9999999' });
ck('685 未知道具回 S2C_20 code=-1', (await outcome(a, 685, u)) === 'err');
a.clear();
u = await a.send(685, { str: 'I0130056' });
ck('685 使用坐骑道具 code=0（首次激活 / 重复返还都算成功）', (await outcome(a, 685, u)) === 'ok');
r682 = await read682(a);
ck('685 之后 682 里 5000056 已拥有', (r682.d.mountIds ?? []).some((x) => String(x.strValue) === '5000056'));
ck('685 之后 5000056 不在 canjihuo（已拥有）', !(r682.d.canjihuoMountIds?.strs ?? []).some((x) => String(x) === '5000056'));

// 686/687：本体回包 + 同图连接广播
const b = client(5200);
await b.opened;
await b.send(1, { accId: 'test2' });
const uPeerLogin = await b.send(3, { str: peer.id });
await waitF(() => b.got.some((f) => f.id === 3 && f.uuid === uPeerLogin));
await sleep(300);
a.clear(); b.clear();
u = await a.send(686, null);
let rideF = await waitF(() => resp(a, 686, u), 4000);
ck('686 回包 code=0', !!rideF);
ck('686 strs 含自己玩家 id', (rideF?.d?.strs ?? []).some((x) => String(x) === hero.id));
const peerRide = await waitF(() => b.got.find((f) => f.id === 686), 3000);
ck('686 广播到同图其它连接', !!peerRide && (peerRide.d?.strs ?? []).some((x) => String(x) === hero.id));
a.clear(); b.clear();
u = await a.send(687, null);
const unrideF = await waitF(() => resp(a, 687, u), 4000);
ck('687 回包 code=0', !!unrideF);
ck('687 strs 含自己玩家 id', (unrideF?.d?.strs ?? []).some((x) => String(x) === hero.id));
const peerUnride = await waitF(() => b.got.find((f) => f.id === 687), 3000);
ck('687 广播到同图其它连接', !!peerUnride && (peerUnride.d?.strs ?? []).some((x) => String(x) === hero.id));

// 688：按当前等级断言（满级走拒绝分支），保证可反复运行
const lv0 = Number((r682.d.mountIds ?? []).find((x) => String(x.strValue) === '5000001')?.intValue ?? 1);
a.clear();
u = await a.send(688, { str: '5000001' });
const upF = await waitF(() => a.got.find((f) => f.id === 688 && f.uuid === u), 4000);
if (lv0 >= 10) {
  ck('688 满级回 S2C_20 code=-1', (await outcome(a, 688, u)) === 'err');
} else {
  ck('688 回显坐骑 id', String(upF?.d?.strValue ?? '') === '5000001');
  ck('688 新等级 = 旧等级 + 1', Number(upF?.d?.intValue ?? 0) === lv0 + 1);
  r682 = await read682(a);
  ck('688 之后 682 等级同步', Number((r682.d.mountIds ?? []).find((x) => String(x.strValue) === '5000001')?.intValue ?? 0) === lv0 + 1);
}

const pass = checks.filter(([, v]) => v).length;
for (const [n, v] of checks) console.log((v ? '  ok ' : 'FAIL ') + n);
console.log('e2e ' + pass + '/' + checks.length);
console.log(pass === checks.length ? 'PASS mountride' : 'FAIL mountride');
a.ws.close(); b.ws.close();
process.exit(pass === checks.length ? 0 : 1);