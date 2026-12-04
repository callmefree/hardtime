// tools/check-actfuben.mjs - 第 259 轮：TBC 活动副本（诅咒禁地 S_f1019 / S_f1020 / S_f1021）
// 用法：
//   node tools/check-actfuben.mjs --unit          纯逻辑单测 server/src/actfuben.ts（不起服务）
//   PORT=9100 node tools/check-actfuben.mjs       端到端（HOT 9100，world 默认 server/data/world.json）
//
// 为什么有这个模块（第 258/259 轮取证）：
//   三张图在 FubenConfig.txt:39/40/41 与 MapConfig.txt:45/46/47 都有完整行，但 id 前缀是 S_，
//   既不匹配 maps.isDungeonMap 的 /^f\d+/，也不是大秘境 ⇒ isCopyMap() 恒 false，
//   结果是「进得去、没怪、打不通、不结算」（第 258 轮实测 SPAWN 0 monsters）。
//   本轮不动 isCopyMap 本体（它有 S2C_320 视野副作用），只在 4 个判定点并上 isActFuBen。
//
// 口径决定（第 259 轮，R7 代理自决；详见 server/src/actfuben.ts 头注释）：
//   1. 不发 S2C_1504：it=0 会让 FubenMeetingView.checkFuBenTime 用 [id,0,0] 判恒真 ⇒ 三图被
//      splice 出列表；it=1 走 activityOpenTimeData.txt:17 的过期绝对窗口。不发 1504 时三图
//      作为 isShow=2 的普通副本行本来就能显示 ⇒「实现 1504」与「三图可玩」互斥，选可玩。
//   2. 刷怪坐标取 TuiJianGuaJiData.txt 的官方推荐挂机点（zuobiao="S_f1019,83,88"），不自己摆位。
import WebSocket from 'ws';
import protobuf from 'protobufjs';
import { readFileSync } from 'node:fs';

const UNIT = process.argv.includes('--unit');
const F = UNIT ? await import('../server/src/modules/shared/activity/actfuben.ts') : null;
const BT = String.fromCharCode(96);
const TBL = (name) =>
  readFileSync('server/data/config/' + name, 'utf8')
    .replace(/\r\n/g, '\n').split('\n').filter((l) => l.trim() !== '')
    .slice(2).map((l) => l.split(BT));
const IDS = ['S_f1019', 'S_f1020', 'S_f1021'];

if (UNIT) {
  const checks = [];
  const ck = (n, c) => checks.push([n, !!c]);
  const ids = [...F.actFubenIds()];

  // ---- 判定集合 ----
  ck('actFubenIds() 恰好 3 个活动图', ids.length === 3 && IDS.every((x) => ids.includes(x)));
  ck('isActFuBen 认三图', IDS.every((x) => F.isActFuBen(x) === true));
  ck('isActFuBen 不认普通图（m1001）', F.isActFuBen('m1001') === false);
  ck('isActFuBen 不认普通副本（f1001/fmt1001）', F.isActFuBen('f1001') === false && F.isActFuBen('fmt1001') === false);
  ck('isActFuBen 空/空白 → false', F.isActFuBen('') === false && F.isActFuBen('  ') === false);
  ck('isActFuBen 大小写敏感（s_f1019 → false）', F.isActFuBen('s_f1019') === false);
  ck('actFubenIds 有缓存（两次调用同一 Set 实例）', F.actFubenIds() === F.actFubenIds());

  // ---- 刷怪点：坐标必须来自官方表，不许自己摆位 ----
  const spawnTable = TBL('TuiJianGuaJiData.txt');
  const official = (mapId) =>
    spawnTable.filter((r) => String(r[1] ?? '').split(',')[0] === mapId)
      .map((r) => ({ tId: String(r[2]).trim(), x: Number(String(r[1]).split(',')[1]), y: Number(String(r[1]).split(',')[2]) }));
  for (const id of IDS) {
    const got = F.actFubenSpawns(id);
    const want = official(id);
    ck(id + ' 刷怪点 4 个且与 TuiJianGuaJiData 逐条一致',
      got.length === 4 && want.length === 4 && got.every((g, i) => g.tId === want[i].tId && g.x === want[i].x && g.y === want[i].y));
  }
  ck('S_f1019 首点坐标 == 官方 (83,88)', F.actFubenSpawns('S_f1019')[0]?.x === 83 && F.actFubenSpawns('S_f1019')[0]?.y === 88);
  ck('非活动图 actFubenSpawns → 空数组', F.actFubenSpawns('m1001').length === 0 && F.actFubenSpawns('f1001').length === 0);

  // ---- 与其它表的交叉一致性（防表漂移） ----
  const monIds = new Set(TBL('MonsterData.txt').map((r) => r[0]));
  const fubenRows = new Map(TBL('FubenConfig.txt').map((r) => [r[0], r]));
  const mapIds = new Set(TBL('MapConfig.txt').map((r) => r[0]));
  ck('三图都在 MapConfig（209 进得去）', IDS.every((x) => mapIds.has(x)));
  ck('三图都在 FubenConfig', IDS.every((x) => fubenRows.has(x)));
  ck('三图 FubenConfig.boss 列各 4 个首领', IDS.every((x) => String(fubenRows.get(x)?.[8] ?? '').split(';').filter(Boolean).length === 4));
  ck('刷怪点 tId 都在 MonsterData', IDS.every((x) => F.actFubenSpawns(x).every((s) => monIds.has(s.tId))));
  ck('刷怪点 tId 与 FubenConfig.boss 完全一致（不混入别的怪）', IDS.every((x) => {
    const boss = String(fubenRows.get(x)?.[8] ?? '').split(';').filter(Boolean).sort().join(',');
    return F.actFubenSpawns(x).map((s) => s.tId).sort().join(',') === boss;
  }));

  const pass = checks.filter(([, v]) => v).length;
  for (const [n, v] of checks) console.log((v ? '  ok ' : 'FAIL ') + n);
  console.log('unit ' + pass + '/' + checks.length);
  console.log(pass === checks.length ? 'PASS actfuben-unit' : 'FAIL actfuben-unit');
  process.exit(pass === checks.length ? 0 : 1);
}

// ============================ 端到端 ============================
const DIR = (process.env.PROBE_DIR ?? 'proto/hot').replace(/\/?$/, '/');
const HOST = process.env.HOST ?? '127.0.0.1';
const PORT = Number(process.env.PORT ?? 9100);
const WORLD = process.env.WORLD_FILE ?? 'server/data/world.json';
const MAP = process.env.ACT_MAP ?? 'S_f1019';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const root = protobuf.loadSync(DIR + 'gamepb.proto');
const msgmap = JSON.parse(readFileSync(DIR + 'msgmap.json', 'utf8'));
const T = (mid, dir) => {
  const name = msgmap[dir]?.[String(mid)];
  return name ? root.lookupType(name) : null;
};
const types = { req: {}, resp: {} };
const typeOf = (mid, dir) => (types[dir][mid] ??= T(mid, dir));
const frame = (id, uuid, body) => {
  const b = Buffer.alloc(8 + body.length);
  b.writeInt16LE(body.length + 6, 0); b.writeInt16LE(3, 2); b.writeInt16LE(id, 4); b.writeInt16LE(uuid, 6);
  body.copy(b, 8); return b;
};
const enc = (mid, obj) => { const t = typeOf(mid, 'req'); return t ? Buffer.from(t.encode(t.fromObject(obj)).finish()) : Buffer.alloc(0); };
const dec = (mid, buf) => { const t = typeOf(mid, 'resp'); return t && buf.length ? t.toObject(t.decode(buf), { longs: Number, defaults: false }) : {}; };

function client(tag) {
  const ws = new WebSocket('ws://' + HOST + ':' + PORT + '/');
  const st = { tag, ws, opened: null, uuid: 1, resps: [] };
  st.opened = new Promise((res, rej) => { ws.once('open', res); ws.once('error', rej); });
  ws.on('message', (raw) => {
    const b = Buffer.isBuffer(raw) ? raw : Buffer.from(raw);
    if (b.length < 14) return;
    st.resps.push({ id: b.readUInt16LE(6), uuid: b.readUInt16LE(8), code: b.readInt32LE(10), body: b.subarray(14), at: Date.now() });
  });
  st.send = async (mid, obj, waitMs = 1500) => {
    const before = st.resps.length; const want = typeOf(mid, 'resp') ? mid : -1;
    st.ws.send(frame(mid, (st.uuid = (st.uuid + 1) & 0xffff), enc(mid, obj ?? {})));
    const t0 = Date.now();
    while (Date.now() - t0 < waitMs) {
      await sleep(25);
      const fresh = st.resps.slice(before);
      if (!fresh.length) continue;
      if (want < 0) return null;
      const hit = fresh.find((r) => r.id === want);
      if (hit) return { ...hit, d: dec(want, hit.body) };
    }
    return null;
  };
  st.fire = (mid, obj) => { st.ws.send(frame(mid, (st.uuid = (st.uuid + 1) & 0xffff), enc(mid, obj ?? {}))); };
  st.lastOf = (mid) => {
    const r = [...st.resps].reverse().find((x) => x.id === mid);
    return r ? { ...r, d: dec(mid, r.body) } : null;
  };
  st.allOf = (mid) => st.resps.filter((x) => x.id === mid).map((r) => ({ ...r, d: dec(mid, r.body) }));
  st.close = () => ws.close();
  return st;
}

const world = JSON.parse(readFileSync(WORLD, 'utf8'));
const me = world.players.find((x) => x.accountId === 'test1') ?? world.players[0];
if (!me) { console.log('FAIL actfuben-e2e (world 里没有玩家)'); process.exit(1); }

const checks = [];
const ck = (n, c) => checks.push([n, !!c]);
const A = client('A');
await A.opened;
await A.send(1, { accId: me.accountId });
await A.send(3, { str: me.id });

// ---- 0. 先回城，保证从普通图进副本（returnMapId 才有效） ----
A.fire(209, { str: 'm1001' });
await A.send(0, {}, 300).catch(() => {});
await sleep(600);

// ---- 1. 进活动副本 ----
A.resps.length = 0;
const enterFrames = [];
A.ws.on('message', (raw) => {
  const b = Buffer.isBuffer(raw) ? raw : Buffer.from(raw);
  if (b.length < 14) return;
  const id = b.readUInt16LE(6);
  if (id === 17 || id === 201 || id === 202) enterFrames.push({ id, body: b.subarray(14) });
});
await A.send(209, { str: MAP });
await sleep(2600); // spawnForMap 在进图后 1600ms 触发
const m201 = enterFrames.filter((f) => f.id === 201).map((f) => dec(201, f.body)).pop();
ck('209 进 ' + MAP + ' → S2C_201 mapId 正确', m201?.mapId === MAP);
const spawns = enterFrames.filter((f) => f.id === 17).map((f) => dec(17, f.body)).pop();
const monList = spawns?.monsterMsgList ?? [];
ck('进图后 S2C_17 刷出 4 只官方首领', monList.length === 4);
ck('刷出的 tId == FubenConfig.boss 四首领', monList.map((m) => m.tId).sort().join(',') ===
  ['S_Bs20211001', 'S_Bs20211002', 'S_Bs20211003', 'S_Bs20211004'].join(','));
ck('刷出坐标 == TuiJianGuaJiData 官方坐标（83,88 首点）',
  monList.some((m) => Number(m.x) === 83 && Number(m.y) === 88));
ck('怪物血量 > 0（不是空壳实体）', monList.every((m) => Number(m.curHp) > 0 && Number(m.maxHp) > 0));

// ---- 2. 真打：C2S_111 逐轮点名所有活着的怪，直到全灭 ----
// MonsterMsg 的血量字段是字符串 curHp/maxHp（proto 10/11），不是数字 hp
const alive = new Map(monList.map((m) => [m.id, { id: m.id, hp: Number(m.curHp) || Number(m.maxHp), tId: m.tId }]));
let rounds = 0;
const t0 = Date.now();
while ([...alive.values()].some((m) => m.hp > 0) && rounds < 4000 && Date.now() - t0 < 90000) {
  rounds++;
  const ids = [...alive.values()].filter((m) => m.hp > 0).map((m) => m.id);
  // r292 官服对齐：官服 S2C_111 只结算 targetId 主目标（单帧 actors 平均 1.07），
  // 探针改为逐怪单发并收集窗口内全部回包（每帧只含主目标的 actor）。
  const before = A.allOf(111).length;
  for (const tid of ids) A.fire(111, { targetId: tid, targetList: [tid], skillId: '10000001', mapId: MAP, attackSpeed: 0 });
  await sleep(6);
  const frames = A.allOf(111).slice(before);
  for (const fr of frames) for (const a of fr?.d?.actors ?? []) {
    const cur = alive.get(a.id);
    if (cur) cur.hp = Number(a.curHp ?? 0);
  }
}
ck('真打 ' + MAP + '：' + rounds + ' 轮 C2S_111 后全灭', ![...alive.values()].some((m) => m.hp > 0));
const killSec = Math.round((Date.now() - t0) / 1000);
await sleep(800);

// ---- 3. 全灭 → 结算面板 202 ----
const settle = A.lastOf(202);
// S2C_202 是 LootAllocationList：items 里至少有一条 money 结算项（maybeFubenClear 的 fb-money-*）
ck('全灭后下发 S2C_202 结算面板（' + killSec + 's）', !!settle);
ck('结算面板 type=1 且 items 非空（含 money 结算项）',
  !!settle && Number(settle.d?.type) === 1 && Array.isArray(settle.d?.items) && settle.d.items.length > 0);

// ---- 4. 退出副本 → 回到进图前的普通图 ----
A.resps.length = 0;
A.fire(214, { str: MAP });
await sleep(1200);
const back = A.lastOf(201);
ck('214 退出后 S2C_201 回到普通图（非 S_）', !!back && !String(back.d?.mapId ?? '').startsWith('S_'));

const pass = checks.filter(([, v]) => v).length;
for (const [n, v] of checks) console.log((v ? '  ok ' : 'FAIL ') + n);
console.log('e2e ' + pass + '/' + checks.length);
console.log(pass === checks.length ? 'PASS actfuben-e2e' : 'FAIL actfuben-e2e');
A.close();
process.exit(pass === checks.length ? 0 : 1);
