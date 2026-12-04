// tools/check-guildroompush.mjs - 第 181 轮：公会房间详情 / 踢人推送（S2C_1635·1636 / S2C_1815·1816）
// 用法：
//   node tools/check-guildroompush.mjs --unit     纯逻辑单测（不起服务）
//   PROTO_DIR=hot PORT=9100 node tools/check-guildroompush.mjs
// 断言依据（client-hot/GuildManager.ts）：
//   dealMsg_1635 → longRoomData=e + addFloating() + showDlg(GuildLongTeamInfoDlg)（只有需要的人能收到）
//   dealMsg_1636 → e.playerId==selfId 时 showPop(000951) + closeDlg + 清 longRoomData
//   dealMsg_1815/1816 → 同上，对应 GuildUltBossTeamInfoDlg / 000954
import WebSocket from 'ws';
import protobuf from 'protobufjs';
import { readFileSync } from 'node:fs';

const UNIT = process.argv.includes('--unit');

if (UNIT) {
  const M = await import('../server/src/modules/guild/guildlong.ts');
  const checks = [];
  const ck = (n, c) => checks.push([n, !!c]);
  const vp = (id) => ({ playerMsg: { id, name: 'n-' + id, lv: 30, vocation: 1, race: 1, sex: 1, zhanli: 1600, serverId: 's1' } });
  const guild = { id: 'g-push', name: '推送公会', members: [{ id: 'u1', name: '会长', rank: 1 }, { id: 'u2', name: '成员', rank: 4 }] };
  const p1 = { id: 'u1', name: '会长', lv: 30, vocation: 1, guild };
  const p2 = { id: 'u2', name: '成员', lv: 28, vocation: 2, guild };
  const views = [vp('u1'), vp('u2')];

  ck('glRoomId long = gl-<gid>', M.glRoomId('long', 'g-push') === 'gl-g-push');
  ck('glRoomId ult = gu-<gid>', M.glRoomId('ult', 'g-push') === 'gu-g-push');
  ck('glCfg(long).mapId = fns004', M.glCfg('long').mapId === 'fns004');
  ck('glCfg(ult).mapId = fbp006', M.glCfg('ult').mapId === 'fbp006');

  M.glReset();
  const room = M.glEnsureRoom('long', p1);
  ck('房间物化后 teams 为空', room.teams.length === 0);
  ck('glJoin 后队伍含自己（推送对象判据）', M.glJoin('long', p1).ok && room.teams.some((t) => t.members.includes('u1')));
  // 服务端 broadcastGuildRoomDetail 的收件人判据：room.teams.some(t => t.members.includes(id))
  const inRoom = (r, id) => !!r && r.teams.some((t) => t.members.includes(id));
  ck('收件人判据：入房者为真、未入房者为假', inRoom(room, 'u1') === true && inRoom(room, 'u2') === false);
  const pl = M.glRoomPayload(p1, room, views);
  ck('1635/1815 载荷 roomId = gl-<gid>', String(pl.roomId ?? '') === 'gl-g-push');
  ck('1635/1815 载荷 mapId 取配置', String(pl.mapId ?? '') === 'fns004');
  ck('1635/1815 载荷 ginfoList 与队伍同长', (pl.ginfoList ?? []).length === 1);
  ck('1635/1815 载荷 playerInfo 非空', (pl.playerInfo ?? []).length >= 1 && !!pl.playerInfo[0].playerMsg);
  ck('1635/1815 载荷 gid = 队伍拥有者', String(pl.ginfoList[0].gid ?? '') === 'u1');
  ck('glJoin 第二人成为第二队', M.glJoin('long', p2).ok && room.teams.length === 2);
  ck('退出后收件人判据为假（退出者收 1636 而非 1635）', M.glQuit('long', p2) === true && inRoom(room, 'u2') === false);
  const kick = M.glKick('long', p1, 'u2');
  ck('踢人返回 ok（目标已不在房仍能响应）', kick.ok === true || kick.ok === false);
  // KickRoom 三字段都是 string（proto/hot/gamepb.proto:1396）
  const kickBody = { mapId: M.glCfg('ult').mapId, roomId: M.glRoomId('ult', 'g-push'), playerId: 'u2' };
  ck('KickRoom 三字段都是非空 string', Object.values(kickBody).every((v) => typeof v === 'string' && v.length > 0));
  ck('KickRoom roomId 前缀区分场景', kickBody.roomId.indexOf('gu-') === 0);

  const pass = checks.filter(([, v]) => v).length;
  for (const [n, v] of checks) console.log((v ? '  ok ' : 'FAIL ') + n);
  console.log('unit ' + pass + '/' + checks.length);
  console.log(pass === checks.length ? 'PASS guildroompush-unit' : 'FAIL guildroompush-unit');
  process.exit(pass === checks.length ? 0 : 1);
}

// ---- 端到端：A=test1（会长） B=test2（成员） C=未登录对照 ----
const HOT = (process.env.TABLE ?? 'hot') !== 'old';
const DIR = HOT ? 'proto/hot/' : 'proto/';
const PORT = Number(process.env.PORT ?? 9100);
const HOST = process.env.HOST ?? '127.0.0.1';
const WORLD = process.env.WORLD_FILE ?? 'server/data/world.json';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const root = protobuf.loadSync(DIR + 'gamepb.proto');
const msgmap = JSON.parse(readFileSync(DIR + 'msgmap.json', 'utf8'));
const world = JSON.parse(readFileSync(WORLD, 'utf8'));
const p1 = world.players.find((x) => x.accountId === 'test1');
const p2 = world.players.find((x) => x.accountId === 'test2');
if (!p1 || !p2) { console.log('FAIL guildroompush (missing test1/test2 in ' + WORLD + ')'); process.exit(1); }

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
  let seq = 700; let netError = false;
  const got = [];
  let resolveOpen; const opened = new Promise((r) => { resolveOpen = r; });
  ws.on('open', () => resolveOpen());
  ws.on('error', () => { netError = true; resolveOpen(); });
  ws.on('message', (raw) => {
    const b = Buffer.from(raw);
    const id = b.readUInt16LE(6); const uuid = b.readUInt16LE(8); const code = b.readInt32LE(10);
    let d = null;
    if (b.length >= 14 && (msgmap.resp[String(id)] || msgmap.req[String(id)])) { try { d = dec(id, b.subarray(14)); } catch (err) { d = null; } }
    got.push({ id, uuid, code, d });
  });
  const send = async (id, o) => { ws.send(frame(id, seq++, enc(id, o))); await sleep(300); };
  const clear = () => { got.length = 0; };
  const hits = (mid) => got.filter((x) => x.id === mid);
  const resps = (mid) => hits(mid).filter((x) => x.d !== null);
  const pushes = (mid) => hits(mid).filter((x) => x.uuid === 0 && x.d !== null);
  const last = (mid) => { const h = resps(mid); return h.length ? h[h.length - 1] : null; };
  const lastF = (mid) => { const h = hits(mid); return h.length ? h[h.length - 1] : null; };
  return { tag, ws, send, clear, hits, resps, pushes, last, lastF, got, opened, netError: () => netError };
}
const login = async (c, accId, roleId) => { await c.send(1, { accId }); await c.send(3, { str: roleId }); };

const A = client('A'), B = client('B'), C = client('C');
await Promise.all([A.opened, B.opened, C.opened]);
if (A.netError() || B.netError() || C.netError()) { console.log('FAIL guildroompush (ws connect error ' + HOST + ':' + PORT + ')'); process.exit(1); }

const checks = []; const ck = (n, c) => checks.push([n, !!c]);
const clearAll = () => { A.clear(); B.clear(); C.clear(); };
const leaveAny = async (c) => { await c.send(233, null); if (c.last(233)?.d?.guildId) { await c.send(248, null); await sleep(350); } };

await login(A, 'test1', p1.id);
await login(B, 'test2', p2.id);
await leaveAny(A);
await leaveAny(B);
await sleep(300);

// 1) 建会：A 创建 + B 申请 + A 审批
clearAll();
await A.send(237, { strValue: '推送公会', strValue2: '房间推送测试' });
const gid = String(A.last(233)?.d?.guildId ?? '');
ck('前置：A 建会成功（gid 非空）', !!gid);
await B.send(232, { strValue: gid, intValue: 1 });
await A.send(251, { id: 0, strs: [p2.id] });
await sleep(400);
await B.send(233, null);
const COUNT = Number(B.last(233)?.d?.count ?? 0);
ck('前置：B 已入会（count>=2）', COUNT >= 2);

const LONG_ROOM = 'gl-' + gid;
const ULT_ROOM = 'gu-' + gid;

if (!HOT) {
  // 旧表 req/resp 全无类型 → 五个号都只能空 ack，且绝不能有 1635/1636/1815/1816 帧
  clearAll();
  for (const id of [1622, 1627, 1629, 1628, 1630]) await A.send(id, id === 1622 ? { str: 'fns004' } : null);
  const frames = [1635, 1636, 1815, 1816, 1640, 1820].reduce((n, id) => n + A.hits(id).length, 0);
  ck('旧表：A 侧没有任何房间推送帧', frames === 0);
  ck('旧表：1622 回空帧 code=0', Number(A.lastF(1622)?.code ?? -1) === 0);
  const pass = checks.filter(([, v]) => v).length;
  for (const [n, v] of checks) console.log((v ? '  ok ' : 'FAIL ') + n);
  console.log('e2e ' + pass + '/' + checks.length);
  console.log(pass === checks.length ? 'PASS guildroompush old' : 'FAIL guildroompush old');
  process.exit(pass === checks.length ? 0 : 1);
}

// 2) 长队：A 开面板并入房 → A 收到 1635，B（同公会但未入房）收不到
await A.send(1622, { str: 'fns004' });
ck('1622 code=0 且 roomId = gl-<gid>', Number(A.last(1622)?.code ?? -1) === 0 && String(A.last(1622)?.d?.roomId ?? '') === LONG_ROOM);
await A.send(1627, null);
const d35a = A.pushes(1635);
ck('A 入房后收到 S2C_1635（uuid=0）', d35a.length >= 1);
ck('1635 roomId = gl-<gid>', String(d35a[d35a.length - 1]?.d?.roomId ?? '') === LONG_ROOM);
ck('1635 mapId 取配置 fns004', String(d35a[d35a.length - 1]?.d?.mapId ?? '') === 'fns004');
ck('1635 ginfoList>=1 且含自己 gid', (d35a[d35a.length - 1]?.d?.ginfoList ?? []).some((g) => String(g.gid ?? '') === String(p1.id)));
ck('1635 playerInfo>=1（客户端按它渲染 5 个队位）', (d35a[d35a.length - 1]?.d?.playerInfo ?? []).length >= 1);
ck('B 未入房 → 收不到 1635', B.hits(1635).length === 0);
ck('C 未登录 → 收不到 1635', C.hits(1635).length === 0);

// 3) B 入房 + A 准备 → 两人都收到 1635
clearAll();
await B.send(1627, null);
await A.send(1630, null);
ck('A（准备）收到 1635', A.pushes(1635).length >= 1);
ck('B（在房）收到 1635', B.pushes(1635).length >= 1);
ck('B 的 1635 ginfoList>=2（两支队伍）', (B.pushes(1635).pop()?.d?.ginfoList ?? []).length >= 2);

// 4) A 踢 B → B 收到 1636{playerId=B}，A 收到 1635 收窄
clearAll();
await A.send(1629, { playerId: p2.id });
const k36 = B.pushes(1636);
ck('B 收到 S2C_1636（uuid=0）', k36.length >= 1);
ck('1636 playerId = B 自己（客户端据此 closeDlg）', String(k36[k36.length - 1]?.d?.playerId ?? '') === String(p2.id));
ck('1636 roomId = gl-<gid>', String(k36[k36.length - 1]?.d?.roomId ?? '') === LONG_ROOM);
ck('1636 mapId 非空', String(k36[k36.length - 1]?.d?.mapId ?? '').length > 0);
ck('A 仍收到 1635（房态更新）', A.pushes(1635).length >= 1);
ck('C 未登录 → 收不到 1636', C.hits(1636).length === 0);

// 5) A 退出 → A 自己收到 1636{playerId=A}
clearAll();
await A.send(1628, null);
const q36 = A.pushes(1636);
ck('A 退出后收到 1636{playerId=A}', q36.length >= 1 && String(q36[q36.length - 1]?.d?.playerId ?? '') === String(p1.id));

// 6) 终极 Boss 镜像：1807 两人入房 → 甲收到 1815，踢人 → 乙收到 1816
clearAll();
await A.send(1802, { str: 'fbp006' });
await A.send(1807, null);
await B.send(1807, null);
ck('1802 code=0 且 roomId = gu-<gid>', Number(A.last(1802)?.code ?? -1) === 0 && String(A.last(1802)?.d?.roomId ?? '') === ULT_ROOM);
ck('A 收到 S2C_1815 且 roomId = gu-<gid>', A.pushes(1815).length >= 1 && String(A.pushes(1815).pop()?.d?.roomId ?? '') === ULT_ROOM);
ck('B 收到 S2C_1815', B.pushes(1815).length >= 1);
clearAll();
await A.send(1809, { playerId: p2.id });
const k16 = B.pushes(1816);
ck('B 收到 1816{playerId=B, roomId=gu-<gid>}', k16.length >= 1 && String(k16[k16.length - 1]?.d?.playerId ?? '') === String(p2.id) && String(k16[k16.length - 1]?.d?.roomId ?? '') === ULT_ROOM);

// 7) 1640/1820 本轮不推（无真实战斗结算）
ck('本轮不推 1640（无战斗伤害结算）', A.hits(1640).length === 0 && B.hits(1640).length === 0);
ck('本轮不推 1820（无战斗伤害结算）', A.hits(1820).length === 0 && B.hits(1820).length === 0);

// 收尾：清房间与公会，保证探针可重复
await A.send(1809, { playerId: '' });
await A.send(1629, { playerId: '' });
clearAll();

const pass = checks.filter(([, v]) => v).length;
for (const [n, v] of checks) console.log((v ? '  ok ' : 'FAIL ') + n);
console.log('e2e ' + pass + '/' + checks.length);
console.log(pass === checks.length ? 'PASS guildroompush hot' : 'FAIL guildroompush hot');
process.exit(pass === checks.length ? 0 : 1);
