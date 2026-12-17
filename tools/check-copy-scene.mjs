// tools/check-copy-scene.mjs - 第 82 轮：副本内视野与宝箱（AOI 深化）验证
// 用法：
//   node tools/check-copy-scene.mjs --unit       纯逻辑单测 server/src/modules/shared/fuben/copyscene.ts（不起服务）
//   PROTO_DIR=hot PORT=9100 node tools/check-copy-scene.mjs
// 客户端消费者（client-hot，断言按它们的读取点写）：
//   FubenView.ts → 320/789（updatePlayers）、319（gotoTarget）、277、343、346、541、803、
//   special 5/7/17/21/23/24/25/27 → 277/752/1417/1496/1642/1786/1822/1843；
//   TeamMapFubenView.ts → 330/336/727/346/124/1512/2053；FubenMeetingView.ts → 781/337/338。
import WebSocket from 'ws';
import protobuf from 'protobufjs';
import { readFileSync } from 'node:fs';

const UNIT = process.argv.includes('--unit');

// ---- 纯逻辑单测 ----
if (UNIT) {
  const C = await import('../server/src/modules/shared/fuben/copyscene.ts');
  const checks = [];
  const ck = (n, c) => checks.push([n, !!c]);
  const mkPlayer = (id, name, lv) => ({
    id, name, lv, race: 1, vocation: 1, sex: 1, items: [], skills: [], cards: {}, mounts: [],
  });

  ck('fubenRowOf(f1001) 有 Boss 列表', (C.fubenRowOf('f1001')?.boss ?? []).length === 4);
  ck('fubenRowOf(未知) === null', C.fubenRowOf('nope') === null);
  ck('isBigMiJingMap(fmj1001) 为真', C.isBigMiJingMap('fmj1001') === true);
  ck('isBigMiJingMap(f1001) 为假', C.isBigMiJingMap('f1001') === false);
  const mjIds = C.miJingFubenIds();
  ck('miJingFubenIds 23 张大秘境图', mjIds.length === 23);
  ck('大秘境图全是 fmj 前缀', mjIds.every((id) => id.startsWith('fmj')));
  ck('curSeason >= 1', C.curSeason() >= 1);
  ck('seasonBody().intValue = curSeason()', C.seasonBody().intValue === C.curSeason());

  const self = { player: mkPlayer('p1', '甲', 10), px: 0, py: 0 };
  const near = { player: mkPlayer('p2', '乙', 12), px: 2, py: 2 };
  const far = { player: mkPlayer('p3', '丙', 14), px: 400, py: 400 };
  const dead = { player: mkPlayer('p4', '丁', 16), px: 1, py: 0, dead: true };
  const view = C.copyViewBody(self, [self, far, near, dead], { floor: 7, isChallenge: 1, bossKill: 2, monsterKill: 9, leaderId: 'p1' });
  ck('CopyMapViewPlayer.players 4 人', view.players.length === 4);
  ck('dis 与 players 同长', view.dis.length === view.players.length);
  ck('自己排第一', view.players[0].playerMsg.id === 'p1');
  ck('自己 dis === 1', view.dis[0] === 1);
  ck('其余按距离升序（最近的 p4 排第二）', view.players[1].playerMsg.id === 'p4');
  ck('近的同伴 dis === 1（视距内）', view.dis[2] === 1);
  ck('远的同伴 dis === 2（视距外）', view.dis[3] === 2);
  ck('leaderId 透传', view.leaderId === 'p1');
  ck('floor / ischallenge 透传', view.floor === 7 && view.ischallenge === 1);
  ck('monsterNum = 击杀 Boss/小怪', view.monsterNum.it1 === 2 && view.monsterNum.it2 === 9);
  ck('touxiangId 是空串不是 undefined', view.players.every((v) => v.playerMsg.touxiangId === '' && v.playerMsg.touxiangKuangId === ''));
  const deadView = C.copyViewBody(self, [self, dead], {});
  ck('死亡同伴 playerMsg.death === 1', deadView.players[1].playerMsg.death === 1);
  const soloView = C.copyViewBody(self, [self], {});
  ck('只有自己时 dis = [1]', soloView.dis.length === 1 && soloView.dis[0] === 1);

  const team = C.teamFubenBody(self, [self, near, far], 'p1');
  ck('TeamFuBenPlayer 一车', team.players.length === 1);
  ck('teamGroup 3 人', team.players[0].teamGroup.length === 3);
  ck('teamGroup[0].id = 自己', team.players[0].teamGroup[0].id === 'p1');
  ck('iszhuzhan 默认 0', team.players[0].iszhuzhan === 0);
  ck('teamGroup 带全 11 字段', Object.keys(team.players[0].teamGroup[0]).length === 11);
  const many = [self];
  for (let i = 0; i < 8; i++) many.push({ player: mkPlayer('x' + i, 'x' + i, 1), px: i, py: 0 });
  ck('一车最多 5 人', C.teamFubenBody(self, many, 'p1').players[0].teamGroup.length === 5);

  const empty = C.boxListBody('nope', []);
  ck('未知图的宝箱列表为空', empty.boxes.length === 0);
  const box = C.boxListBody('f1001', [0], { playerId: 'p1', teamMode: 1, allocationType: 0 });
  ck('每个 Boss 一格宝箱', box.boxes.length === 4);
  ck('opened 下标 state = 2（已领）', box.boxes[0].state === 2 && box.boxes[0].boxCount === 0);
  ck('未击杀 Boss state = 0（UNCLAIMED）', box.boxes[1].state === 0 && box.boxes[1].boxCount === 0);
  const deadIds = box.boxes.map((b) => b.bossId);
  const boxDead = C.boxListBody('f1001', [], { playerId: 'p1', deadBoss: [deadIds[1]], openedBoss: [deadIds[2]], teamMode: 0, allocationType: 4 });
  ck('已击杀未开 state = 1（CLAIMABLE）+ boxCount=1', boxDead.boxes[1].state === 1 && boxDead.boxes[1].boxCount === 1);
  ck('已开 state = 2（CLAIMED）', boxDead.boxes[2].state === 2 && boxDead.boxes[2].boxCount === 0);
  ck('其余未击杀 state = 0', boxDead.boxes[0].state === 0 && boxDead.boxes[3].state === 0);
  ck('bossId 取自 FubenConfig.boss', box.boxes[0].bossId.startsWith('Bs'));
  ck('teamMode / playerId 透传', box.teamMode === 1 && box.playerId === 'p1');

  C.resetEventWindows();
  const ns = C.nianShouBody('f1001', 1000);
  ck('年兽 hpRate = 100', ns.hpRate === 100);
  ck('年兽 closeTime 是剩余秒（<= 1800）', ns.closeTime > 0 && ns.closeTime <= 1800);
  ck('倒计时按场次复用（同一 key 稳定）', C.nianShouBody('f1001', 1000).closeTime === ns.closeTime);

  const gb = C.guildBossMapBody(1);
  ck('帮派 Boss currHp > 0', Number(gb.currHp) > 0);
  ck('帮派 Boss boxNum >= surplusBoxNum', Number(gb.boxNum) >= Number(gb.surplusBoxNum));
  ck('帮派 Boss lefttime 是毫秒（<= 1800000）', Number(gb.lefttime) >= 60000 && Number(gb.lefttime) <= 1800000);

  const dm = C.daMiJingBody(0);
  ck('DaMiJingInfo 一张列表', dm.damijinglist.length === 1);
  ck('列表 = 23 张大秘境图', dm.damijinglist[0].list.length === 23);
  ck('每项带 isOpen/ceng/双倍标记', dm.damijinglist[0].list.every((x) => x.intValue === 1 && typeof x.intValue2 === 'number' && typeof x.strValue2 === 'string'));
  ck('mijingBiCount = 2000', Number(dm.miJingBiCount) === 2000);
  ck('curSeason >= 1', Number(dm.curSeason) >= 1);
  ck('verNum=1 时不回列表', C.daMiJingBody(1).damijinglist[0].list.length === 0);
  ck('mijingBiRace 是百分数字符串', dm.mijingBiRace === '100');

  const pass = checks.filter(([, v]) => v).length;
  for (const [n, v] of checks) console.log((v ? '  ok ' : 'FAIL ') + n);
  console.log('unit ' + pass + '/' + checks.length);
  console.log(pass === checks.length ? 'PASS copy-scene-unit' : 'FAIL copy-scene-unit');
  process.exit(pass === checks.length ? 0 : 1);
}

// ---- 端到端：A(test1) + B(test2) 同进同一副本实例 ----
const DIR = 'proto/hot/';
const PORT = Number(process.env.PORT ?? 9100);
const HOST = process.env.HOST ?? '127.0.0.1';
const WORLD = process.env.WORLD_FILE ?? 'server/data/world.json';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const root = protobuf.loadSync(DIR + 'gamepb.proto');
const msgmap = JSON.parse(readFileSync(DIR + 'msgmap.json', 'utf8'));
const world = JSON.parse(readFileSync(WORLD, 'utf8'));
const p1 = world.players.find((x) => x.accountId === 'test1');
const p2 = world.players.find((x) => x.accountId === 'test2');
if (!p1 || !p2) { console.log('FAIL copy-scene (missing test1/test2 in ' + WORLD + ')'); process.exit(1); }

const frame = (id, uuid, body) => {
  const b = Buffer.alloc(8 + body.length);
  b.writeInt16LE(body.length + 6, 0); b.writeInt16LE(3, 2); b.writeInt16LE(id, 4); b.writeInt16LE(uuid, 6);
  Buffer.from(body).copy(b, 8); return b;
};
const enc = (id, o) => {
  if (o === null || o === undefined) return Buffer.alloc(0);
  const n = msgmap.req[String(id)];
  if (!n) return Buffer.alloc(0);
  const t = root.lookupType(n);
  return Buffer.from(t.encode(t.fromObject(o)).finish());
};
const dec = (id, buf) => {
  const n = msgmap.resp[String(id)] ?? msgmap.req[String(id)];
  if (!n) return null;
  const t = root.lookupType(n);
  return t.toObject(t.decode(buf), { longs: Number, defaults: false });
};

function client(tag) {
  const ws = new WebSocket('ws://' + HOST + ':' + PORT);
  let seq = 900;
  const got = [];
  let resolveOpen; const opened = new Promise((r) => { resolveOpen = r; });
  let netError = false;
  ws.on('open', () => resolveOpen());
  ws.on('error', () => { netError = true; resolveOpen(); });
  ws.on('message', (raw) => {
    const b = Buffer.from(raw);
    const len = b.readInt32LE(0); const id = b.readUInt16LE(6);
    const uuid = b.readUInt16LE(8); const code = b.readInt32LE(10);
    let d = null;
    if (len > 0) { try { d = dec(id, b.subarray(14)); } catch (e) { d = null; } }
    got.push({ id, uuid, code, len, d });
  });
  const send = async (id, o) => { ws.send(frame(id, seq++, enc(id, o))); await sleep(280); };
  const clear = () => { got.length = 0; };
  const hits = (mid) => got.filter((x) => x.id === mid);
  const pushes = (mid) => got.filter((x) => x.id === mid && x.uuid === 0 && x.d);
  const last = (mid) => { const h = hits(mid); return h.length ? h[h.length - 1] : null; };
  // 固定 sleep 在验收负载下必假红（实测 124 首帧延迟 580ms）⇒ 40ms 步进有界轮询。
  const waitF = async (mid, pred = () => true, ms = 2500) => {
    const end = Date.now() + ms;
    for (;;) {
      const f = last(mid);
      if (f && pred(f)) return f;
      if (Date.now() >= end) return f;
      await sleep(40);
    }
  };
  return { tag, ws, send, clear, hits, pushes, last, waitF, got, opened, isErr: () => netError };
}

const checks = [];
const ck = (n, c) => { checks.push([n, !!c]); console.log((c ? '  ok ' : 'FAIL ') + n); };
// 第 229 轮 f13-audit P1：跨连接/跨事件断言一律有界轮询，不用固定 sleep（负载下会假红/假绿）
const waitUntil = async (fn, ms = 4000) => {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) { if (fn()) return true; await sleep(40); }
  return !!fn();
};

const A = client('A');
const B = client('B');
await A.opened; await B.opened;
if (A.isErr() || B.isErr()) { console.log('FAIL copy-scene (connect ' + HOST + ':' + PORT + ')'); process.exit(1); }

const login = async (c, accId, roleId) => { await c.send(1, { accId }); await c.send(3, { str: roleId }); };
await login(A, 'test1', p1.id);
await login(B, 'test2', p2.id);
ck('A 登录拿到玩家', !!A.last(3)?.d);
ck('B 登录拿到玩家', !!B.last(3)?.d);

// r321：无房间 209 单人进本按 #p:<id> 隔离（互不可见）；同房 302/304/309/305 才共进 f1001#r:<roomId> 互见
await A.send(209, { str: 'f1001' });
await A.waitF(201, (f) => f.d?.mapId === 'f1001', 5000);
await B.send(209, { str: 'f1001' });
await B.waitF(201, (f) => f.d?.mapId === 'f1001', 5000);
A.clear();
await A.send(320, { str: 'f1001' });
ck('单人 209 进 f1001 互不串入 320（solo #p 隔离）', (A.last(320)?.d?.players ?? []).length === 1);

A.clear(); B.clear();
await A.send(302, { mapId: 'f1001', zhanli: 5000, pwd: '', allocationType: 0, join: 0 });
const fRoom = String(A.last(302)?.d?.roomId ?? '');
await B.send(304, { mapId: 'f1001', roomId: fRoom, pwd: '', type: 0 });
await A.send(309, { mapId: 'f1001', roomId: fRoom });
A.clear(); B.clear();
await A.send(305, { mapId: 'f1001', roomId: fRoom, type: 0 });
await B.send(305, { mapId: 'f1001', roomId: fRoom, type: 0 });
await A.waitF(201, (f) => f.d?.mapId === 'f1001', 5000);
await B.waitF(201, (f) => f.d?.mapId === 'f1001', 5000);
ck('A 进入副本（201 回图号）', A.last(201)?.d?.mapId === 'f1001');
ck('B 进入副本', B.last(201)?.d?.mapId === 'f1001');
await waitUntil(() => A.pushes(320).some((f) => (f.d?.players ?? []).length >= 2), 5000);
const enterPush = A.pushes(320);
ck('A 收到 S2C_320 扇出（有人进本）', enterPush.length >= 1);
ck('扇出载荷含 2 人', (enterPush[enterPush.length - 1]?.d?.players ?? []).length >= 2);

// 320 视野
A.clear();
await A.send(320, { str: 'f1001' });
const v320 = A.last(320)?.d;
ck('S2C_320 回包 code=0', A.last(320)?.code === 0);
ck('320.players >= 2（同实例两人）', (v320?.players ?? []).length >= 2);
ck('320.dis 与 players 同长', (v320?.dis ?? []).length === (v320?.players ?? []).length);
ck('320.players[0] 是自己', v320?.players?.[0]?.playerMsg?.id === p1.id);
ck('320.dis[0] === 1', v320?.dis?.[0] === 1);
ck('320 每个 ViewPlayer 有 playerMsg', (v320?.players ?? []).every((v) => v.playerMsg && typeof v.playerMsg.lv === 'number'));
// 第 129 轮起外观上线：登录会按 wgDefault 种出默认头像（TXID0022），playerMsg.touxiangId 不再是空串，
// 这里只断言字段类型是字符串（空串或真实头像 id 都合法）。
ck('320 头像字段是字符串', (v320?.players ?? []).every((v) => typeof v.playerMsg.touxiangId === 'string'));
ck('320.leaderId 非空', !!v320?.leaderId);
ck('320.monsterNum 结构在', typeof v320?.monsterNum?.it1 === 'number' && typeof v320?.monsterNum?.it2 === 'number');

// 789 大秘境视野（同结构 + ischallenge）
A.clear();
await A.send(789, { str: 'f1001' });
const v789 = A.last(789)?.d;
ck('S2C_789 回包 code=0', A.last(789)?.code === 0);
ck('789.players 与 320 同口径', (v789?.players ?? []).length >= 2 && v789?.players?.[0]?.playerMsg?.id === p1.id);
ck('789.ischallenge 是数字', typeof v789?.ischallenge === 'number');

// 330 团本分车
A.clear();
await A.send(330, { str: 'f1001' });
const v330 = A.last(330)?.d;
ck('S2C_330 回包 code=0', A.last(330)?.code === 0);
ck('330 一车', (v330?.players ?? []).length === 1);
ck('330.teamGroup 有自己', v330?.players?.[0]?.teamGroup?.[0]?.id === p1.id);
ck('330.teamGroup 11 字段', Object.keys(v330?.players?.[0]?.teamGroup?.[0] ?? {}).length === 11);
ck('330.leaderId 非空', !!v330?.leaderId);

// 336 / 1063
A.clear();
await A.send(336, null);
ck('S2C_336 IntMsg{it} 是数字', typeof A.last(336)?.d?.it === 'number');
A.clear();
await A.send(1063, null);
ck('S2C_1063 回在场人数 >= 2', Number(A.last(1063)?.d?.it1 ?? 0) >= 2);

// 343 / 727 宝箱
A.clear();
await A.send(343, null);
const b343 = A.last(343)?.d;
ck('S2C_343 回包 code=0', A.last(343)?.code === 0);
ck('343 每 Boss 一格（f1001 4 格）', (b343?.boxes ?? []).length === 4);
ck('343 开局未击杀 Boss → state=0（UNCLAIMED）', (b343?.boxes ?? []).every((b) => b.state === 0 && b.boxCount === 0));
ck('343.playerId = 自己', b343?.playerId === p1.id);
ck('343.allocationType = 4（个人）', Number(b343?.allocationType) === 4);
A.clear();
await A.send(727, null);
const b727 = A.last(727)?.d;
ck('S2C_727 回包 code=0', A.last(727)?.code === 0);
ck('727.teamMode = 1（团本）', Number(b727?.teamMode) === 1);
ck('727 宝箱格数同 343', (b727?.boxes ?? []).length === (b343?.boxes ?? []).length);

// 346 回放 / 再来一次（单刷无房 → 最小 Room）
A.clear();
await A.send(346, null);
ck('S2C_346 回 leaderId = 自己', A.last(346)?.d?.leaderId === p1.id);

// 541 采集 / 319 寻路
//   第 263 轮收紧：541 的 intValue=1 现在要求 id 真在 CollectData 里（官方采集物表 88 个 id）。
//   Bs2001001 不在该表 ⇒ 按新口径回 intValue=0，仍回显同一 menId（客户端 collectResp 不读回包，零回归）。
A.clear();
await A.send(541, { str: 'Bs2001001' });
ck('S2C_541 回显 menId 且 intValue=0（Bs2001001 不在 CollectData，不再伪造成功）',
  A.last(541)?.d?.strValue === 'Bs2001001' && Number(A.last(541)?.d?.intValue) === 0);
A.clear();
await A.send(319, { str: 'Bs2001001' });
const pt = A.last(319)?.d;
ck('S2C_319 回坐标 it1/it2', typeof pt?.it1 === 'number' && typeof pt?.it2 === 'number');
ck('S2C_319 坐标非零（本图刷怪点）', Number(pt?.it1) !== 0 || Number(pt?.it2) !== 0);

// 倒计时族 752/1417/1496/1642/1786/1822/1843
for (const mid of [752, 1417, 1496, 1642, 1786, 1822, 1843]) {
  A.clear();
  await A.send(mid, null);
  const d = A.last(mid)?.d;
  ck('S2C_' + mid + ' hpRate=100 且 closeTime>0', d?.hpRate === 100 && Number(d?.closeTime) > 0);
}

// 277 帮派 Boss
A.clear();
await A.send(277, null);
const gb = A.last(277)?.d;
ck('S2C_277 currHp > 0', Number(gb?.currHp) > 0);
ck('S2C_277 boxNum >= surplusBoxNum', Number(gb?.boxNum) >= Number(gb?.surplusBoxNum));
ck('S2C_277 lefttime 是毫秒（<= 1800000）', Number(gb?.lefttime) >= 60000 && Number(gb?.lefttime) <= 1800000);

// 781 / 803 / 337 / 338
A.clear();
await A.send(781, { it: 0 });
const dm = A.last(781)?.d;
ck('S2C_781 一张列表', (dm?.damijinglist ?? []).length === 1);
ck('S2C_781 列表 23 张图', (dm?.damijinglist?.[0]?.list ?? []).length === 23);
ck('S2C_781 curSeason >= 1', Number(dm?.curSeason) >= 1);
ck('S2C_781 mijingBiCount = 2000', Number(dm?.miJingBiCount) === 2000);
A.clear();
await A.send(781, { it: 1 });
ck('S2C_781 verNum=1 不回列表', (A.last(781)?.d?.damijinglist?.[0]?.list ?? []).length === 0);
A.clear();
await A.send(803, { it: 3 });
ck('S2C_803 intValue = 赛季号', Number(A.last(803)?.d?.intValue) >= 1);
A.clear();
await A.send(337, { it: 0 });
// 第 210 轮：337 要汇总 17 行结果（700B body），实测回包超过 send() 固定 280ms；有界轮询防假红。
await A.waitF(337, (f) => !!f.d);
// 第 189 轮 B2 起 337 由账本驱动：无数据时 1 行占位，有亲交记录时回真实行。
// 旧断言要求空列表已不适用（客户端 FubenMeetingView.onShowQingJiaoResult 只判 code==0 就弹结果面板）。
ck('S2C_337 state=0 且结果列表结构合法（占位或真实行）', (() => {
  const d = A.last(337)?.d;
  if (!d || Number(d.state) !== 0) return false;
  const rows = d.qinjiaoResult ?? [];
  if (!Array.isArray(rows) || rows.length < 1) return false;
  return rows.every((r) => Array.isArray(r.resultList ?? []));
})());
A.clear();
await A.send(338, { it: 0 });
// 第 161 轮起 338 不再回显请求值，而是返回当日清剿红点状态（0/1）。
ck('S2C_338 it 是 0/1 红点状态', [0, 1].includes(Number(A.last(338)?.d?.it)));

// 124 激活开关（客户端取反）/ 1512 / 2053
A.clear();
await A.send(124, { it: 1 });
const f124a = await A.waitF(124, (f) => f?.d?.it === 1);
ck('S2C_124 回 1 时客户端存 0', f124a?.d?.it === 1);
A.clear();
await A.send(124, { it: 0 });
const f124b = await A.waitF(124, (f) => f?.d?.it === 0);
ck('S2C_124 回 0 时客户端存 1', f124b?.d?.it === 0);
A.clear();
await A.send(1512, null);
ck('S2C_1512 code=0 且 str 为空串', A.last(1512)?.code === 0 && A.last(1512)?.d?.str === '');
A.clear();
await A.send(2053, { str: 'I0020004' });
ck('S2C_2053 只回空 ack（code=0）', A.last(2053)?.code === 0);

// 大秘境图：单人 209 隔离；同房 782/783/797/793 进 fmj1001 推 S2C_789 互见；A 退出 → B 收到 789 缩回自己
await A.send(214, { str: 'f1001' });
await B.send(214, { str: 'f1001' });
await sleep(300);
A.clear();
await A.send(209, { str: 'fmj1001' });
await A.waitF(201, (f) => f.d?.mapId === 'fmj1001', 5000);
await waitUntil(() => A.pushes(789).length >= 1, 5000);
ck('A 进入大秘境图', A.last(201)?.d?.mapId === 'fmj1001');
ck('大秘境进本推 S2C_789', A.pushes(789).length >= 1);
A.clear();
await A.send(789, { str: 'fmj1001' });
ck('大秘境 789 回包含自己', A.last(789)?.d?.players?.[0]?.playerMsg?.id === p1.id);

A.clear(); B.clear();
await A.send(214, { str: 'fmj1001' });
await sleep(250);
await A.send(782, { mapId: 'fmj1001', ceng: 1, allocationType: 0, teamMode: 0, join: 0 });
const mjRoom = String(A.last(782)?.d?.roomId ?? '');
await B.send(783, { mapId: 'fmj1001', roomId: mjRoom, pwd: '' });
await A.send(797, { mapId: 'fmj1001', roomId: mjRoom });
A.clear(); B.clear();
await A.send(793, { mapId: 'fmj1001', roomId: mjRoom, pwd: '', type: 0 });
await B.send(793, { mapId: 'fmj1001', roomId: mjRoom, pwd: '', type: 0 });
await B.waitF(201, (f) => f.d?.mapId === 'fmj1001', 5000);
await waitUntil(() => (A.pushes(789).at(-1)?.d?.players ?? []).length >= 2, 5000);
ck('B 也进入大秘境图', B.last(201)?.d?.mapId === 'fmj1001');
ck('A 收到 B 进本的 S2C_789 扇出', A.pushes(789).length >= 1);
ck('扇出名单含 2 人', (A.pushes(789).at(-1)?.d?.players ?? []).length >= 2);
B.clear();
await A.send(214, { str: 'fmj1001' });
await A.waitF(201, (f) => f.d?.mapId !== 'fmj1001', 4000);
await waitUntil(() => B.pushes(789).some((f) => (f.d?.players ?? []).every((v) => v.playerMsg?.id !== p1.id)), 5000);
ck('A 退出副本回主城', A.last(201)?.d?.mapId !== 'fmj1001');
ck('B 收到 A 离开的 S2C_789 扇出', B.pushes(789).length >= 1);
const bView = B.pushes(789);
ck('扇出名单里已无 A', (bView[bView.length - 1]?.d?.players ?? []).every((v) => v.playerMsg?.id !== p1.id));
await B.send(214, { str: 'fmj1001' });
await sleep(250);

// 收尾归位：把两个角色放回普通副本 f1001，避免改变后续探针（check-scene-instance）的基线前置
await A.send(209, { str: 'f1001' });
await B.send(209, { str: 'f1001' });
await sleep(600);

A.ws.close(); B.ws.close();
await sleep(300);
const pass = checks.filter(([, v]) => v).length;
console.log('e2e ' + pass + '/' + checks.length);
console.log(pass === checks.length ? 'PASS copy-scene' : 'FAIL copy-scene');
process.exit(pass === checks.length ? 0 : 1);
