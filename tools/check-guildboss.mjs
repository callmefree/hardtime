// tools/check-guildboss.mjs - 第 257 轮：帮派 BOSS 家族（271 召唤 / 272 开宝箱 / 273 领伤害奖励 / 274 列表）
// 用法：
//   node tools/check-guildboss.mjs --unit                     纯逻辑单测 server/src/guildboss.ts（不起服务）
//   PORT=9100 node tools/check-guildboss.mjs                  端到端（HOT 9100，world 默认 server/data/world.json）
//
// 断言依据（全部来自 client-hot/GuildBossDlg.ts 的消费者代码）：
//   renderBossItem → const s = N.getData(GuildBossData, i.mapId)  ⇒ 274 的 mapId 必须是 GuildBossData.id，
//                    否则 s 是 undefined，紧接着 i.sumDamage/s.needDamage 抛异常（旧实现写死 'm1003' 就崩在这）
//   lbBoxCount     → i.lefttimeBox + '/' + s.maxChest           ⇒ lefttimeBox 是「剩余可开宝箱个数」
//   ProgressBar    → m.progress = i.sumDamage / s.needDamage    ⇒ needDamage 必须 > 0
//   行精灵帧       → ['guild_boss_box4','','guild_boss_box5'][i.myAwardStatus] ⇒ 0 未达成 / 1 可领 / 2 已领
//   挑战按钮       → A.active ? C2S_272{str:mapId} : C2S_209{str:mapId}（209 要求 mapId 在 MapConfig 里真实存在）
//   宝箱按钮       → myAwardStatus==1 且 guildInfo.weekJXNum>=s.awardsCondition 才发 C2S_273{str:mapId}
//   召唤按钮       → 0==i.enable 且（下标 0 或上一个 myAwardStatus>0）且公会 rank 1/2 才出现，
//                    发 C2S_271{intValue:1 帮派资金 / 0 绑钻, strValue:mapId}
import WebSocket from 'ws';
import protobuf from 'protobufjs';
import { readFileSync } from 'node:fs';

const UNIT = process.argv.includes('--unit');
// 只在 --unit 时 import 服务端模块：guildboss.ts 会连带加载 server/src/proto.ts，
// 而 proto.ts 也读 PROTO_DIR —— e2e 跑 OLD 表时两边会抢同一个环境变量（实测报
// ENOENT proto/proto/gamepb.proto）。e2e 只用到 GuildBossData 的几列，直接解析文本即可。
const G = UNIT ? await import('../server/src/guildboss.ts') : null;
const BT = String.fromCharCode(96);
const cfgRows = () =>
  readFileSync('server/data/config/GuildBossData.txt', 'utf8')
    .split(/\r?\n/).slice(2)
    .filter((l) => l.trim())
    .map((l) => {
      const c = l.split(BT);
      return {
        id: c[0], name: c[1], level: Number(c[2] ?? 0), mapId: c[3],
        maxChest: Number(c[8] ?? 0), needDamage: Number(c[9] ?? 0),
        awardsCondition: Number(c[12] ?? 0), cost1: Number(c[14] ?? 0), cost2: Number(c[15] ?? 0),
      };
    });
const ROWS = G ? G.gbRows() : cfgRows();
const ROW = ROWS[0]; // fbp001：level=2 / needDamage=4200000 / maxChest=60 / awardsCondition=10

// MapConfig 里真实存在的地图 id 集合（209 进图 + 274 的 mapId 都要命中）
const MAP_IDS = new Set(
  readFileSync('server/data/config/MapConfig.txt', 'utf8')
    .split(/\r?\n/).slice(2)
    .map((l) => l.split(String.fromCharCode(96))[0])
    .filter(Boolean),
);
// ============================ 纯逻辑单测 ============================
if (UNIT) {
  const checks = [];
  const ck = (n, c) => checks.push([n, !!c]);
  const rows = ROWS;
  const row = ROW;

  // ---- 配置表 ----
  ck('gbRows 5 行（fbp001..fbp005）', rows.length === 5 && rows[0].id === 'fbp001' && rows[4].id === 'fbp005');
  ck('每行 needDamage>0（274 进度条除数）', rows.every((r) => r.needDamage > 0));
  ck('每行 maxChest>0 且宝箱阶梯长度 == maxChest', rows.every((r) => r.maxChest > 0 && r.box.length === r.maxChest));
  ck('每行 mapId 在 MapConfig 里真实存在（209 要进得去）', rows.every((r) => MAP_IDS.has(r.mapId)));
  ck('gbItems 解析 11002,500;10002,10000;I0020005,20 得 3 项', G.gbItems('11002,500;10002,10000;I0020005,20').length === 3);
  ck('gbItems 丢弃非法段（x,0 / 空段 / 负数量）', G.gbItems('x,0;;10002,-5').length === 0);
  const ladder = G.gbBoxLadder('7500,I0040025;11250,I0040026;22500,I0040027');
  ck('gbBoxLadder 3 阶且成本递增', ladder.length === 3 && ladder[1].cost > ladder[0].cost && ladder[2].cost > ladder[1].cost);
  ck('gbRowOf 认配置 id', G.gbRowOf('fbp002')?.id === 'fbp002');
  ck('gbRowOf 未知 id 返回 null', G.gbRowOf('zzz') === null);

  // ---- 假玩家 ----
  const member = (id, name, lv, rank) => ({ id, name, lv, vocation: 1, rank, zhanli: 1000 + lv * 20, weekCount: 0, tatalContributor: 0 });
  const guild = (members, money = 0, lv = 2) => ({ id: 'g-gb', name: '帮派', lv, money, notice: '', members, donate: { money: 0, gold: 0 } });
  const P = (id, lv, g, gold = 0) => ({ id, name: '甲', lv, vocation: 1, gold, money: 0, items: [], skills: [], mounts: [], guild: g });

  // ---- 274 基线 ----
  const empty = G.gbListBody(null);
  ck('无公会时 274 仍出 5 行（客户端 setData 要非空）', empty.bossInfo.length === 5);
  ck('无公会时 enable=0 / myAwardStatus=0', empty.bossInfo.every((b) => b.enable === 0 && b.myAwardStatus === 0));
  ck('mapId 序列 == 配置 id 序列', empty.bossInfo.map((b) => b.mapId).join(',') === rows.map((r) => r.id).join(','));
  ck('未召唤时 lefttimeBox == maxChest（显示 60/60）', empty.bossInfo[0].lefttimeBox === rows[0].maxChest);

  // ---- 271 门槛 ----
  ck('无公会 → no-guild', G.gbSummon(null, 1, 'fbp001').reason === 'no-guild');
  ck('未知 mapId → unknown-id', G.gbSummon(P('u1', 30, guild([member('u1', '甲', 30, 1)], 999999, 1)), 1, 'zzz').reason === 'unknown-id');
  ck('公会等级不足 → guild-lv', G.gbSummon(P('u1', 30, guild([member('u1', '甲', 30, 1)], 999999, 1)), 1, 'fbp001').reason === 'guild-lv');
  ck('rank>2 → rank', G.gbSummon(P('u1', 30, guild([member('u1', '甲', 30, 3)], 999999, 2)), 1, 'fbp001').reason === 'rank');
  const poor = P('u1', 30, guild([member('u1', '甲', 30, 1)], 0, 2));
  const rPoor = G.gbSummon(poor, 1, 'fbp001');
  ck('帮派资金不足 → guild-money 且回 cost=cost1', rPoor.reason === 'guild-money' && rPoor.cost === row.cost1);
  ck('资金不足不落状态（money 不变、enable 仍 0）', poor.guild.money === 0 && G.gbListBody(poor).bossInfo[0].enable === 0);
  ck('绑钻不足 → gold', G.gbSummon(P('u1', 30, guild([member('u1', '甲', 30, 1)], 0, 2), 0), 0, 'fbp001').reason === 'gold');

  // ---- 271 成功（帮派资金） ----
  const g1 = guild([member('u1', '甲', 30, 1), member('u2', '乙', 28, 2)], row.cost1 + 500, 2);
  const p1 = P('u1', 30, g1);
  const r1 = G.gbSummon(p1, 1, 'fbp001');
  ck('召唤成功：ok + id + cost=cost1', r1.ok && r1.id === 'fbp001' && r1.cost === row.cost1);
  ck('召唤成功：帮派资金精确扣 cost1', g1.money === 500);
  const bl1 = G.gbListBody(p1).bossInfo[0];
  ck('召唤后 enable=1 / myAwardStatus=0 / myFreeCount=1', bl1.enable === 1 && bl1.myAwardStatus === 0 && bl1.myFreeCount === 1);
  ck('sumDamage == gbSumDamage(guild,row)', bl1.sumDamage === G.gbSumDamage(g1, row) && bl1.sumDamage > 0);
  ck('重复召唤 → alive', G.gbSummon(p1, 1, 'fbp001').reason === 'alive');
  ck('未击杀开箱 → not-killed', G.gbBox(p1, 'fbp001').reason === 'not-killed');
  ck('未击杀领奖 → not-killed', G.gbAward(p1, 'fbp001').reason === 'not-killed');

  // ---- 击杀 ----
  G.gbDamage(p1, 'fbp001', row.needDamage);
  const bl2 = G.gbListBody(p1).bossInfo[0];
  ck('击杀后 myAwardStatus=1 / myFreeCount=0', bl2.myAwardStatus === 1 && bl2.myFreeCount === 0);
  ck('击杀后 sumDamage >= needDamage', bl2.sumDamage >= row.needDamage);

  // ---- 272 宝箱阶梯 ----
  g1.money = row.box[0].cost + row.box[1].cost + 10;
  const b1 = G.gbBox(p1, 'fbp001');
  ck('开箱1：ok + cost=阶梯0 + boxItem=阶梯0 物品', b1.ok && b1.cost === row.box[0].cost && b1.boxItem === row.box[0].itemId);
  ck('开箱1：lefttimeBox = maxChest-1', G.gbListBody(p1).bossInfo[0].lefttimeBox === row.maxChest - 1);
  const b2 = G.gbBox(p1, 'fbp001');
  ck('开箱2：cost 走阶梯下标 1（递增）', b2.ok && b2.cost === row.box[1].cost);
  ck('开箱2：lefttimeBox = maxChest-2', G.gbListBody(p1).bossInfo[0].lefttimeBox === row.maxChest - 2);
  g1.money = 0;
  const bPoor = G.gbBox(p1, 'fbp001');
  ck('资金不足开箱 → guild-money 且不越扣', bPoor.reason === 'guild-money' && g1.money === 0);

  // ---- 273 奖励（周贡献门槛 + 每周一次） ----
  g1.donate = { money: 0, gold: 0 };
  const aw1 = G.gbAward(p1, 'fbp001');
  ck('周贡献不足 → week-jx 且回缺口 = awardsCondition', aw1.reason === 'week-jx' && aw1.cost === row.awardsCondition);
  g1.donate = { money: row.awardsCondition, gold: 0 };
  const aw2 = G.gbAward(p1, 'fbp001');
  ck('达标后领奖 ok 且逐件给出 awards', aw2.ok && (aw2.items ?? []).length === row.awards.length);
  const bl3 = G.gbListBody(p1).bossInfo[0];
  ck('领奖后 myAwardStatus=2（已领）且 enable 仍 1（还能开箱）', bl3.myAwardStatus === 2 && bl3.enable === 1);
  g1.money = 999999;
  // 模拟本周 Boss 窗口关闭后重新召唤：周键 claim 不能被抹掉，否则能重复领奖
  g1.boss['fbp001'].on = 0;
  g1.boss['fbp001'].dmg = 0;
  const rs2 = G.gbSummon(p1, 1, 'fbp001');
  ck('窗口关闭后可重新召唤', rs2.ok === true);
  // claim 判定在 killed 之前（guildboss.ts:264 先判 claim，265 才判 killed），所以重召唤后仍是 done
  ck('重新召唤不抹周键（273 仍判 done，不能重复领）', G.gbAward(p1, 'fbp001').reason === 'done');
  G.gbDamage(p1, 'fbp001', row.needDamage);
  ck('同周再击杀后领奖 → done（本周只一次）', G.gbAward(p1, 'fbp001').reason === 'done');

  // ---- GM 脚手架 ----
  ck('gbFund 加帮派资金回新余额', G.gbFund(p1, 1234) === g1.money);
  ck('gbFund 无公会 → -1', G.gbFund(null, 1) === -1);
  ck('gbReset 后全部 enable=0', G.gbReset(p1) >= 1 && G.gbListBody(p1).bossInfo.every((b) => b.enable === 0));

  const pass = checks.filter(([, v]) => v).length;
  for (const [n, v] of checks) console.log((v ? '  ok ' : 'FAIL ') + n);
  console.log('unit ' + pass + '/' + checks.length);
  console.log(pass === checks.length ? 'PASS guildboss-unit' : 'FAIL guildboss-unit');
  process.exit(pass === checks.length ? 0 : 1);
}
// ============================ 端到端 ============================
const DIR = (process.env.PROBE_DIR ?? 'proto/hot').replace(/\/?$/, '/');
const HOST = process.env.HOST ?? '127.0.0.1';
const PORT = Number(process.env.PORT ?? 9100);
const WORLD = process.env.WORLD_FILE ?? 'server/data/world.json';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const root = protobuf.loadSync(DIR + 'gamepb.proto');
const msgmap = JSON.parse(readFileSync(DIR + 'msgmap.json', 'utf8'));
// msgmap.json 的形状是 { req: { "271": "IntStrMsg", ... }, resp: { "274": "BangPaiBossListResp", ... } }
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
    const id = b.readUInt16LE(6), uuid = b.readUInt16LE(8), code = b.readInt32LE(10);
    st.resps.push({ id, uuid, code, body: b.subarray(14), at: Date.now() });
  });
  // 轮询 25ms、最多 1500ms：绝不用「固定 sleep + 累加等待」，否则串行负载下必假红且单条要 25s。
  const send = async (mid, obj) => {
    const before = st.resps.length; const want = typeOf(mid, 'resp') ? mid : -1;
    st.ws.send(frame(mid, (st.uuid = (st.uuid + 1) & 0xffff), enc(mid, obj ?? {})));
    const t0 = Date.now();
    while (Date.now() - t0 < 1500) {
      await sleep(25);
      const fresh = st.resps.slice(before);
      if (!fresh.length) continue;
      if (want < 0) return null;
      // 不区分 push/应答：本族多个回包（233 / 272 / 273 / 274）服务端是按 push 帧（uuid=0）发的
      const hit = fresh.find((r) => r.id === want);
      if (hit) return { ...hit, d: dec(want, hit.body) };
    }
    return null;
  };
  st.send = send;
  st.clear = () => { st.resps.length = 0; };
  // 注意：resps 里存的是原始帧，这里必须补解一次 d，否则 A.lastOf(233)?.d 恒 undefined
  st.lastOf = (mid) => {
    const r = [...st.resps].reverse().find((x) => x.id === mid);
    return r ? { ...r, d: dec(mid, r.body) } : null;
  };
  st.close = () => ws.close();
  return st;
}

const waitRespNew = async (c, mid, before, ms = 8000) => {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    const hit = c.resps.slice(before).find((r) => r.id === mid);
    if (hit) return { ...hit, d: dec(mid, hit.body) };
    await sleep(40);
  }
  return null;
};

const world = JSON.parse(readFileSync(WORLD, 'utf8'));
const me = world.players.find((x) => x.accountId === 'test1') ?? world.players[0];
if (!me) { console.log('FAIL guildboss-e2e (world 里没有玩家)'); process.exit(1); }

const checks = [];
const ck = (n, c) => checks.push([n, !!c]);
const A = client('A');
await A.opened;
const login = async (c, accId, roleId) => { await c.send(1, { accId }); await c.send(3, { str: roleId }); };
await login(A, me.accountId, me.id);

// ---- 0. 公会准备：有会 + 等级够 fbp001 ----------------
A.clear();
await A.send(233, {});
let gi = A.lastOf(233)?.d ?? {};
if (!gi.guildId) {
  await A.send(237, { strValue: '帮派BOSS测试团', strValue2: 'check-guildboss' });
  await A.send(233, {});
  gi = A.lastOf(233)?.d ?? {};
}
ck('已处于某个帮派中', !!gi.guildId);
const lv0 = Number(gi.lv ?? 0);
await A.send(9, { str: 'gbFund,400000' });
let upCode = -1;
for (let i = 0; i < 6 && lv0 + i < ROW.level; i++) {
  A.clear();
  const r = await A.send(238, {});
  upCode = r?.code ?? -1;
  await A.send(233, {});
  gi = A.lastOf(233)?.d ?? {};
}
ck('帮派等级 >= fbp001.level(2)', Number(gi.lv ?? 0) >= ROW.level);

// ---- 1. 274 基线 --------------------------------------
await A.send(9, { str: 'gbReset' });
A.clear();
let r274 = await A.send(274, {});
let list = r274?.d ?? {};
ck('274 code=0 且 5 行', r274?.code === 0 && (list.bossInfo ?? []).length === 5);
ck('274 mapId 全在 MapConfig（getData 一定取得到行）', (list.bossInfo ?? []).every((b) => MAP_IDS.has(b.mapId)));
ck('274 每行 enable=0 / myAwardStatus=0', (list.bossInfo ?? []).every((b) => b.enable === 0 && b.myAwardStatus === 0));
ck('274 lefttimeBox == 对应 maxChest', (list.bossInfo ?? []).every((b, i) => b.lefttimeBox === ROWS[i].maxChest));

// ---- 2. 271 召唤 ---------------------------------------
await A.send(9, { str: 'gbFund,30000' });
A.clear();
const r271 = await A.send(271, { intValue: 1, strValue: 'fbp001' });
ck('271 召唤 code=0', r271?.code === 0);
A.clear();
r274 = await A.send(274, {});
list = r274?.d ?? {};
let b0 = (list.bossInfo ?? [])[0] ?? {};
ck('274 fbp001 enable=1', b0.enable === 1);
ck('274 sumDamage>0（进度条分母 needDamage 已在配置里）', Number(b0.sumDamage) > 0);
ck('274 召唤后 myFreeCount=1 / myAwardStatus=0', b0.myFreeCount === 1 && b0.myAwardStatus === 0);
ck('271 成功回 strValue=fbp001', r271?.d?.strValue === 'fbp001');

// ---- 3. 重复召唤 / 未击杀开箱 / 未击杀领奖均拒绝 -------
A.clear();
const r271b = await A.send(271, { intValue: 1, strValue: 'fbp001' });
ck('重复召唤 code=-1', r271b?.code === -1);
A.clear();
const r272b = await A.send(272, { str: 'fbp001' });
ck('未击杀开箱 code=-1', r272b?.code === -1);
A.clear();
const r273b = await A.send(273, { str: 'fbp001' });
ck('未击杀领奖 code=-1', r273b?.code === -1);

// ---- 4. 打到击杀 ---------------------------------------
await A.send(9, { str: 'gbDamage,fbp001,5000000' });
A.clear();
r274 = await A.send(274, {});
list = r274?.d ?? {};
b0 = (list.bossInfo ?? [])[0] ?? {};
ck('击杀后 myAwardStatus=1（宝箱帧 guild_boss_box5 可领）', b0.myAwardStatus === 1);
ck('击杀后 myFreeCount=0', b0.myFreeCount === 0);

// ---- 5. 272 开宝箱 -------------------------------------
await A.send(9, { str: 'gbFund,30000' });
const beforeBox = Number(b0.lefttimeBox ?? -1);
A.clear();
const r272 = await A.send(272, { str: 'fbp001' });
ck('272 开箱 code=0 且回 str=fbp001', r272?.code === 0 && r272?.d?.str === 'fbp001');
A.clear();
r274 = await A.send(274, {});
list = r274?.d ?? {};
b0 = (list.bossInfo ?? [])[0] ?? {};
ck('开箱后 lefttimeBox 精确减 1', Number(b0.lefttimeBox) === beforeBox - 1);

// ---- 6. 273 领伤害奖励（周贡献门槛） -------------------
// 先归零周贡献（GM gbJx，等价于 donate.money+gold），再验证拒绝路径，然后拉到门槛
await A.send(9, { str: 'gbJx,0' });
A.clear();
await A.send(233, {});
let weekJX = Number(A.lastOf(233)?.d?.weekJXNum ?? 0);
ck('gbJx,0 后 weekJXNum=0', weekJX === 0);
A.clear();
const r0 = await A.send(273, { str: 'fbp001' });
ck('周贡献不足时 273 被拒 code=-1', r0?.code === -1);
await A.send(9, { str: 'gbJx,' + ROW.awardsCondition });
A.clear();
await A.send(233, {});
weekJX = Number(A.lastOf(233)?.d?.weekJXNum ?? 0);
ck('gbJx 后 weekJXNum >= awardsCondition', weekJX >= ROW.awardsCondition);
A.clear();
const r273 = await A.send(273, { str: 'fbp001' });
ck('273 领奖 code=0 且回 str=fbp001', r273?.code === 0 && r273?.d?.str === 'fbp001');
A.clear();
r274 = await A.send(274, {});
list = r274?.d ?? {};
b0 = (list.bossInfo ?? [])[0] ?? {};
ck('领奖后 myAwardStatus=2（已领帧 guild_boss_box5 变灰）', b0.myAwardStatus === 2);
ck('领奖后 enable 仍 1（Boss 未重置，还能继续开箱）', b0.enable === 1);
A.clear();
const r273c = await A.send(273, { str: 'fbp001' });
ck('同周重复领奖 code=-1', r273c?.code === -1);

// ---- 7. 未知 mapId -------------------------------------
A.clear();
const r271u = await A.send(271, { intValue: 1, strValue: 'zzz' });
ck('未知 mapId 召唤 code=-1', r271u?.code === -1);

// ---- 8. 复位 -------------------------------------------
await A.send(9, { str: 'gbReset' });
A.clear();
r274 = await A.send(274, {});
list = r274?.d ?? {};
ck('gbReset 后 enable 全 0', (list.bossInfo ?? []).every((b) => b.enable === 0));
// 收尾复位：本探针把本周捐献次数改成过 awardsCondition，留着会影响后续读 weekJXNum 的探针
await A.send(9, { str: 'gbJx,0' });
A.clear();
await A.send(233, {});
ck('收尾复位 weekJXNum=0（不污染后续探针）', Number(A.lastOf(233)?.d?.weekJXNum ?? -1) === 0);

A.close();
const pass = checks.filter(([, v]) => v).length;
for (const [n, v] of checks) console.log((v ? '  ok ' : 'FAIL ') + n);
console.log('e2e ' + pass + '/' + checks.length);
console.log(pass === checks.length ? 'PASS guildboss-e2e' : 'FAIL guildboss-e2e');
process.exit(pass === checks.length ? 0 : 1);
