// tools/check-coop-room.mjs - r321 Stage 1：多人组队准备 → 统一切图 → 断线/重连/退房生命周期门禁
// 用法：
//   node tools/check-coop-room.mjs --unit
//   PROTO_DIR=hot PORT=9100 WORLD_FILE=server/data/world.json node tools/check-coop-room.mjs
import WebSocket from 'ws';
import protobuf from 'protobufjs';
import { readFileSync } from 'node:fs';

const UNIT = process.argv.includes('--unit');
const checks = [];
const ck = (name, ok, extra = '') => checks.push([name, !!ok, extra]);

if (UNIT) {
  const R = await import('../server/src/modules/shared/room/rooms.ts');
  const C = await import('../server/src/modules/shared/fuben/copyscene.ts');
  const F = await import('../server/src/modules/fuben_room/fubenflow.ts');
  const T = await import('../server/src/modules/fuben_room/teamfb.ts');

  const p1 = { id: 'p1', name: '甲', lv: 65, vocation: 1, sex: 1 };
  const p2 = { id: 'p2', name: '乙', lv: 65, vocation: 2, sex: 1 };
  const room = R.createRoom('T_f1001', R.memberOf(p1), { join: 0 });
  R.applyToRoom(room, p2, {});
  R.addRobotToRoom(room, 'rb-tf-1');

  ck('type=0 置准备', R.setReadyOf(room, 'p1', 0) === true && room.ready.includes('p1'));
  ck('重复 type=0 保持已准备（不反向取消）', R.setReadyOf(room, 'p1', 0) === true && room.ready.includes('p1'));
  ck('type=1 取消准备', R.setReadyOf(room, 'p1', 1) === false && !room.ready.includes('p1'));

  R.setReadyOf(room, 'p1', 0);
  ck('仅 p1 就绪时 isAllReady=false（忽略佣兵但等待 p2）', R.isAllReady(room, new Set(['p1', 'p2'])) === false);
  R.setReadyOf(room, 'p2', 0);
  ck('p1+p2 就绪且含佣兵时 isAllReady=true', R.isAllReady(room, new Set(['p1', 'p2'])) === true);

  // 大厅房主掉线：移交房主，剩余人全部就绪不卡死
  const rLobby = R.createRoom('f1001', R.memberOf(p1), { join: 0 });
  R.applyToRoom(rLobby, p2, {});
  rLobby.startedAt = Date.now();
  R.setReadyOf(rLobby, 'p2', 0);
  const d1 = R.disconnectFromRoom(rLobby, 'p1', new Set(['p2']));
  ck('大厅房主掉线移除 p1 且移交房主给 p2', !d1.empty && d1.removed && d1.leaderChanged && rLobby.leaderId === 'p2');
  ck('掉线后剩余在线全员已就绪 isAllReady=true', R.isAllReady(rLobby, new Set(['p2'])) === true);
  const d2 = R.disconnectFromRoom(rLobby, 'p2', new Set());
  ck('最后成员掉线 empty=true', d2.empty === true);

  // 已开本（launchedAt>0）掉线：保留占位；全员离线才回收
  const rLive = R.createRoom('fmj1001', R.memberOf(p1), { join: 0 });
  R.applyToRoom(rLive, p2, {});
  rLive.startedAt = Date.now();
  rLive.launchedAt = Date.now();
  const dl1 = R.disconnectFromRoom(rLive, 'p1', new Set(['p2']));
  ck('局中房主掉线保留成员占位并移交在线队友 p2', !dl1.empty && !dl1.removed && dl1.leaderChanged && rLive.leaderId === 'p2' && rLive.members.length === 2);
  const dl2 = R.disconnectFromRoom(rLive, 'p2', new Set());
  ck('局中全员均离线时 empty=true 可回收', dl2.empty === true);

  // ffParse348 proto3 默认 0（undefined）兼容性
  ck('ffParse348 缺 type 按 0(ready) 解析', F.ffParse348({ roomId: 'r1' }).ok === true && F.ffParse348({ roomId: 'r1' }).action === 'ready');
  ck('ffParse348 type=9 仍拒绝', F.ffParse348({ roomId: 'r1', type: 9 }).reason === 'bad_type');

  // teamFubenBody dis 按视距真实计算 + tfbIsTeamMap
  const self = { player: { ...p1, race: 1, items: [], skills: [], cards: {}, mounts: [] }, px: 10, py: 10 };
  const near = { player: { ...p2, race: 1, items: [], skills: [], cards: {}, mounts: [] }, px: 12, py: 12 };
  const far = { player: { id: 'p3', name: '丙', lv: 65, vocation: 3, sex: 1, race: 1, items: [], skills: [], cards: {}, mounts: [] }, px: 900, py: 900 };
  const tb = C.teamFubenBody(self, [self, near, far], 'p1');
  ck('teamFubenBody 近处队友 dis=1、远处 dis=2', tb.players[0].teamGroup[1].dis === 1 && tb.players[0].teamGroup[2].dis === 2);
  ck('tfbIsTeamMap 识别 T_f1001 且不误判 f1001/fmj1001', T.tfbIsTeamMap('T_f1001') === true && T.tfbIsTeamMap('f1001') === false && T.tfbIsTeamMap('fmj1001') === false);
} else {
  const HOST = process.env.HOST ?? '127.0.0.1';
  const PORT = Number(process.env.PORT ?? 9100);
  const DIR = (process.env.PROTO_DIR ?? 'hot') === 'hot' ? 'proto/hot/' : 'proto/';
  const WORLD = process.env.WORLD_FILE ?? 'server/data/world.json';
  const root = protobuf.loadSync(DIR + 'gamepb.proto');
  const msgmap = JSON.parse(readFileSync(DIR + 'msgmap.json', 'utf8'));
  const world = JSON.parse(readFileSync(WORLD, 'utf8'));
  const p1 = world.players.find((x) => x.accountId === 'test1');
  const p2 = world.players.find((x) => x.accountId === 'test2');
  if (!p1 || !p2) { console.log('FAIL coop-room missing test1/test2'); process.exit(1); }

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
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
    const ws = new WebSocket(`ws://${HOST}:${PORT}`);
    let seq = 6100;
    const got = [];
    let err = false;
    const opened = new Promise((r) => { ws.once('open', r); ws.once('error', () => { err = true; r(); }); });
    ws.on('message', (raw) => {
      const b = Buffer.from(raw);
      const len = b.readInt32LE(0), id = b.readUInt16LE(6), uuid = b.readUInt16LE(8), code = b.readInt32LE(10);
      let d = null;
      if (len > 6) { try { d = dec(id, b.subarray(14)); } catch {} }
      got.push({ id, uuid, code, d });
    });
    const send = async (id, o) => { ws.send(frame(id, seq++, enc(id, o))); await sleep(220); };
    const waitF = async (id, pred = () => true, ms = 4000) => {
      const end = Date.now() + ms;
      while (Date.now() < end) {
        const hit = got.find((x) => x.id === id && pred(x));
        if (hit) return hit;
        await sleep(40);
      }
      return null;
    };
    const clear = () => { got.length = 0; };
    const close = () => { try { ws.close(); } catch {} };
    return { tag, ws, opened, send, waitF, clear, got, close, isErr: () => err };
  }

  let A = client('A'), B = client('B');
  await Promise.all([A.opened, B.opened]);
  if (A.isErr() || B.isErr()) { console.log('FAIL coop-room connect error'); process.exit(1); }
  await A.send(1, { accId: 'test1' }); await A.send(3, { str: p1.id });
  await B.send(1, { accId: 'test2' }); await B.send(3, { str: p2.id });
  await sleep(600);

  // 1) 普通副本 f1001：302/304/309/305(type=0) 全员准备统一切入 f1001#r:<roomId> 互见 320
  A.clear(); B.clear();
  await A.send(302, { mapId: 'f1001', zhanli: 5000, pwd: '', allocationType: 0, join: 0 });
  const r1 = String(A.got.find((x) => x.id === 302)?.d?.roomId ?? '');
  await B.send(304, { mapId: 'f1001', roomId: r1, pwd: '', type: 0 });
  A.clear(); B.clear();
  await A.send(309, { mapId: 'f1001', roomId: r1 });
  const b309 = await B.waitF(309, (x) => x.code === 0);
  ck('f1001: 309 开本双方均收到 S2C_309 打开准备框', !!A.got.find((x) => x.id === 309) && !!b309);
  A.clear(); B.clear();
  await A.send(305, { mapId: 'f1001', roomId: r1, type: 0 });
  await sleep(200);
  ck('f1001: 仅 A 准备时不提前切图', !A.got.some((x) => x.id === 201) && !B.got.some((x) => x.id === 201));
  await B.send(305, { mapId: 'f1001', roomId: r1, type: 0 });
  const a201 = await A.waitF(201, (x) => x.d?.mapId === 'f1001');
  const b201 = await B.waitF(201, (x) => x.d?.mapId === 'f1001');
  const a320 = await A.waitF(320, (x) => (x.d?.players ?? []).length >= 2);
  ck('f1001: 全员 type=0 准备后双端同步进图 S2C_201 并互见 320', !!a201 && !!b201 && !!a320);

  // 局中掉线 + C2S_35/38 重连恢复到同一房间实例
  B.close();
  await sleep(400);
  B = client('B-re');
  await B.opened;
  await B.send(35, { reconnetUseId: p2.id, accId: 'test2' });
  await B.waitF(37, (x) => x.code === 0);
  await B.send(38, { str: p2.id });
  await B.waitF(38, (x) => x.code === 0);
  B.clear();
  await B.send(320, { str: 'f1001' });
  const bRe320 = await B.waitF(320, (x) => (x.d?.players ?? []).length >= 2);
  ck('f1001: B 局中重连 C2S_38 后仍在同一房间 f1001#r:<roomId> 见 A', !!bRe320);

  await A.send(214, { str: 'f1001' });
  await B.send(214, { str: 'f1001' });
  await sleep(300);
  A.clear();
  await A.send(303, { str: r1 });
  const gone1 = await A.waitF(303, (x) => x.code !== 0);
  ck('f1001: 全员退出后房间自动回收（303 code=-1）', !!gone1);

  // 2) 大秘境 fmj1001：782/783/797/793(type=0) 统一切入 fmj1001#r:<roomId> 互见 789
  A.clear(); B.clear();
  await A.send(782, { mapId: 'fmj1001', ceng: 2, allocationType: 0, teamMode: 0, join: 0 });
  const r2 = String(A.got.find((x) => x.id === 782)?.d?.roomId ?? '');
  await B.send(783, { mapId: 'fmj1001', roomId: r2, pwd: '' });
  await A.send(797, { mapId: 'fmj1001', roomId: r2 });
  await A.waitF(797); await B.waitF(797);
  A.clear(); B.clear();
  await A.send(793, { mapId: 'fmj1001', roomId: r2, pwd: '', type: 0 });
  await B.send(793, { mapId: 'fmj1001', roomId: r2, pwd: '', type: 0 });
  const mjA201 = await A.waitF(201, (x) => x.d?.mapId === 'fmj1001');
  const mjB201 = await B.waitF(201, (x) => x.d?.mapId === 'fmj1001');
  const mjA789 = await A.waitF(789, (x) => (x.d?.players ?? []).length >= 2);
  ck('fmj1001: 797/793 全员准备同步进图且互见 789', !!mjA201 && !!mjB201 && !!mjA789);
  await A.send(214, { str: 'fmj1001' });
  await B.send(214, { str: 'fmj1001' });
  await sleep(300);

  // 3) 团本 T_f1001：702/704/709/705(type=0) 统一切入 T_f1001#r:<roomId> 并推 S2C_330
  A.clear(); B.clear();
  await A.send(702, { mapId: 'T_f1001', pwd: '', join: 0, teamMode: 1, Magnification: 0 });
  const r3 = String(A.got.find((x) => x.id === 702)?.d?.roomId ?? '');
  await B.send(704, { roomId: r3, pwd: '', iszhuzhan: 0, magnificationCount: 0 });
  await A.send(709, { mapId: 'T_f1001', roomId: r3 });
  await A.waitF(709); await B.waitF(709);
  A.clear(); B.clear();
  await A.send(705, { mapId: 'T_f1001', roomId: r3, type: 0 });
  await B.send(705, { mapId: 'T_f1001', roomId: r3, type: 0 });
  const tbA201 = await A.waitF(201, (x) => x.d?.mapId === 'T_f1001');
  const tbB201 = await B.waitF(201, (x) => x.d?.mapId === 'T_f1001');
  const tbA330 = await A.waitF(330, (x) => (x.d?.players?.[0]?.teamGroup ?? []).length >= 2);
  ck('T_f1001: 709/705 全员准备同步进图且推 S2C_330 含 2 人', !!tbA201 && !!tbB201 && !!tbA330);
  await A.send(214, { str: 'T_f1001' });
  await B.send(214, { str: 'T_f1001' });
  await sleep(300);

  // 4) 准备窗内掉线防卡死：A+B 开本，A 已准备、B 掉线 -> A 自动切图不卡死
  A.clear(); B.clear();
  await A.send(302, { mapId: 'f1001', zhanli: 5000, pwd: '', allocationType: 0, join: 0 });
  const r4 = String(A.got.find((x) => x.id === 302)?.d?.roomId ?? '');
  await B.send(304, { mapId: 'f1001', roomId: r4, pwd: '', type: 0 });
  await A.send(309, { mapId: 'f1001', roomId: r4 });
  await A.waitF(309);
  A.clear();
  await A.send(305, { mapId: 'f1001', roomId: r4, type: 0 });
  B.close();
  const autoA201 = await A.waitF(201, (x) => x.d?.mapId === 'f1001', 4000);
  ck('准备窗 B 掉线不卡死 A：A 自动触发进图 S2C_201', !!autoA201);
  await A.send(214, { str: 'f1001' });
  A.close();
}

const bad = checks.filter(([, ok]) => !ok);
for (const [n, ok, ex] of checks) console.log(`${ok ? '  ok  ' : '  FAIL'} ${n}${ex ? ' [' + ex + ']' : ''}`);
console.log(`\n${UNIT ? 'UNIT' : 'E2E'} ${checks.length - bad.length}/${checks.length} ${bad.length ? 'COOP_ROOM_FAIL' : 'COOP_ROOM_OK'}`);
process.exit(bad.length ? 1 : 0);
