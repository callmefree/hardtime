// tools/check-guild-long.mjs - 第 84 轮：公会长队（GuildLong 1622–1638）与公会终极 Boss（1802–1818）
// 用法：
//   node tools/check-guild-long.mjs --unit     纯逻辑单测 server/src/guildlong.ts（不起服务）
//   PROTO_DIR=hot PORT=9100 node tools/check-guild-long.mjs
// 断言依据（client-hot 里抠出来的消费者）：
//   GuildManager.onShowGuildLongTeamInfoDlg → 1622{str mapId} 成功才开面板（longRoomData = 回包）
//   GuildLongTeamInfoDlg.findSelfTeamIndex  → ginfoList[i].gid === selfId 判 isSelfGroup
//   GuildLongTeamInfoDlg.renderList1Item    → i.vocations 每项 split(',') 取职业/种族图集
//   GuildLongTeamInfoDlg.initEvent          → 只监听 S2C_1633（viewType==1 才处理）
//   GuildLongBuffDlg.showBuffInfo           → endTime 是秒（0 = 无计时器）、buffList 按 buffId 覆盖配置
//   GuildUltBossTeamInfoDlg.showTeamInfo    → freeCount 决定「剩余免费次数 / 改收金币」
import WebSocket from 'ws';
import protobuf from 'protobufjs';
import { readFileSync } from 'node:fs';
import { partnerCatalog, setPartnerPoolProvider } from '../server/src/modules/shared/room/rooms.ts';

const UNIT = process.argv.includes('--unit');

// ---- 纯逻辑单测 ----
if (UNIT) {
  const M = await import('../server/src/modules/guild/guildlong.ts');
  const checks = [];
  const ck = (n, c) => checks.push([n, !!c]);
  const vp = (id, name, lv, vocation, race) => ({ playerMsg: { id, name, lv, vocation: vocation ?? 1, race: race ?? 1, sex: 1, zhanli: 1000 + lv * 20, serverId: 's1' } });
  const guild = { id: 'g-unit', name: '长队公会', members: [{ id: 'u1', name: '会长', rank: 1 }, { id: 'u2', name: '成员', rank: 4 }] };
  const P = (id, name) => ({ id, name, lv: 30, vocation: 1, guild });
  const p1 = P('u1', '会长');
  const p2 = P('u2', '成员');
  const views = [vp('u1', '会长', 30, 1, 1), vp('u2', '成员', 28, 2, 2)];
  // batch62：伙伴池 = 同一账号其他真实角色；单测注入 3 个角色夹具。
  const alt = (id) => ({ id, accountId: 'accA', name: id, lv: 80, vocation: 1, sex: 1, race: 1, items: [], skills: [] });
  setPartnerPoolProvider(() => [alt('alt-1'), alt('alt-2'), alt('alt-3')]);
  const partnerId = partnerCatalog()[0].gid;

  // 配置
  ck('glCfg(long).mapId 取重复 key 的第一行 fns004', M.glCfg('long').mapId === 'fns004');
  ck('glCfg(long) maxLv=20 / freeCount=0', M.glCfg('long').maxLv === 20 && M.glCfg('long').freeCount === 0);
  ck('glCfg(ult) mapId=fbp006 / freeCount=3', M.glCfg('ult').mapId === 'fbp006' && M.glCfg('ult').freeCount === 3);
  ck('glCfg bossDelayTime=5000', M.glCfg('long').bossDelayTime === 5000 && M.glCfg('ult').bossDelayTime === 5000);
  const rows = M.glBuffRows('long');
  ck('glBuffRows(long) 非空且首行 id=100/buffLv=0', rows.length > 0 && rows[0].id === '100' && rows[0].buffLv === 0);
  ck('glBuffRows(long) levelUpCost = 道具,数量', /^\d+,\d+$/.test(rows[0].levelUpCost));
  ck('glBuffRows(ult) 首行消耗走 10004', M.glBuffRows('ult')[0].levelUpCost.indexOf('10004') === 0);
  const bp = M.glBuffPayload('long');
  ck('glBuffPayload buffList 只含 buffLv==0 的行', bp.buffList.length === rows.filter((r) => r.buffLv === 0).length && bp.buffList.every((b) => b.buffLv === 0));
  ck('glBuffPayload endTime=0 秒 / attrs 数组 / count=0', bp.endTime === '0' && Array.isArray(bp.attrs) && bp.count === 0 && bp.reCount === 0);

  // 空房兜底
  const empty = M.glEmptyRoom();
  ck('glEmptyRoom ginfoList/playerInfo 是空数组且 canReady=0', Array.isArray(empty.ginfoList) && empty.ginfoList.length === 0 && Array.isArray(empty.playerInfo) && empty.canReady === 0);
  ck('glEmptyRoom mapId 有值', String(empty.mapId).length > 0);

  // 房间生命周期
  M.glReset();
  ck('无公会 glEnsureRoom 返回 null', M.glEnsureRoom('long', { id: 'x', name: 'x', lv: 1 }) === null);
  ck('无公会 glRoomOf 返回 null', M.glRoomOf('long', { id: 'x', name: 'x', lv: 1, guild: { id: '', members: [] } }) === null);
  const room = M.glEnsureRoom('long', p1);
  ck('glEnsureRoom roomId = gl-<guildId>', room.roomId === 'gl-g-unit');
  ck('glEnsureRoom leaderId = 公会会长', room.leaderId === 'u1');
  ck('glEnsureRoom mapId 取配置', room.mapId === 'fns004');
  ck('glEnsureRoom 幂等（同一对象）', M.glEnsureRoom('long', p1) === room);
  ck('ult 房间号前缀 gu-', M.glEnsureRoom('ult', p1).roomId === 'gu-g-unit');

  const j1 = M.glJoin('long', p1);
  ck('glJoin 成功且reason=joined/队伍 1 支', j1.ok && room.teams.length === 1);
  ck('glJoin 队伍 5 个队位且首位是自己', room.teams[0].members.length === 5 && room.teams[0].members[0] === 'u1');
  ck('glJoin 队伍 gid = 自己 playerId', room.teams[0].gid === 'u1');
  ck('glJoin 幂等（already）', M.glJoin('long', p1).reason === 'already' && room.teams.length === 1);
  ck('glJoin 第二人成为第二队', M.glJoin('long', p2).ok && room.teams.length === 2);

  const pl = M.glRoomPayload(p1, room, views);
  ck('roomPayload ginfoList 与队伍同长', pl.ginfoList.length === 2);
  ck('roomPayload gid 按队伍拥有者', pl.ginfoList[0].gid === 'u1' && pl.ginfoList[1].gid === 'u2');
  ck('roomPayload iszhuzhan 只有会长队=1', pl.ginfoList[0].iszhuzhan === 1 && pl.ginfoList[1].iszhuzhan === 0);
  ck('roomPayload vocations 是「职业,种族」字符串', pl.ginfoList[0].vocations[0] === '1,1' && pl.ginfoList[1].vocations[0] === '2,2');
  ck('roomPayload zhanli 是队位战力之和', pl.ginfoList[0].zhanli >= 1600);
  ck('roomPayload playerInfo 只含真玩家', pl.playerInfo.length === 2 && pl.playerInfo.every((v) => !!v.playerMsg));
  ck('roomPayload roomId/mapId/canReady 正确', pl.roomId === 'gl-g-unit' && pl.mapId === 'fns004' && pl.canReady === 1);
  ck('roomPayload 空房走 glEmptyRoom', M.glRoomPayload(p1, null, views).canReady === 0);

  // 伙伴
  ck('glAddPartner 放进第一个空位', M.glAddPartner('long', p1, partnerId) === true && room.teams[0].members[1] === partnerId);
  ck('glAddPartner 未知伙伴返回 false', M.glAddPartner('long', p1, 'nope') === false);
  ck('glAddPartner 重复加入幂等', M.glAddPartner('long', p1, partnerId) === true && room.teams[0].members.filter((x) => x === partnerId).length === 1);
  const pl2 = M.glRoomPayload(p1, room, views);
  ck('加伙伴后该队 vocations 变 2 项', pl2.ginfoList[0].vocations.length === 2);
  ck('glTeamPlayers 返回真玩家 + 伙伴', M.glTeamPlayers('long', p1, views, 'u1').players.length === 2);
  ck('glTeamPlayers 未知队返回空数组', M.glTeamPlayers('long', p1, views, 'nope').players.length === 0);
  ck('glKickPartner 清空该队位', M.glKickPartner('long', p1, partnerId) === true && room.teams[0].members[1] === '');
  ck('glKickPartner 重复踢返回 false', M.glKickPartner('long', p1, partnerId) === false);

  // 退出 / 踢人 / 解散
  ck('glQuit 会长退出＝整队消失', M.glQuit('long', p1) === true && room.teams.length === 1 && room.teams[0].gid === 'u2');
  ck('glQuit 不在房里返回 false', M.glQuit('long', p1) === false);
  M.glJoin('long', p1);
  ck('glKick 踢人移除目标队', M.glKick('long', p1, 'u2').ok && room.teams.length === 1 && room.teams[0].gid === 'u1');
  ck('glKick 未知目标返回 ok=false', M.glKick('long', p1, 'nobody').ok === false);
  const dis = M.glKick('long', p1, '');
  ck('glKick 空 playerId = 解散', dis.ok && dis.disbanded && M.glRoomOf('long', p1) === null);

  // 开始 / 免费次数
  M.glReset();
  const r2 = M.glEnsureRoom('long', p1);
  M.glJoin('long', p1);
  M.glJoin('long', p2);
  ck('非会长不能开始', M.glStart('long', p2).ok === false && M.glStart('long', p2).reason === 'not-leader');
  ck('会长开始成功', M.glStart('long', p1).ok === true && r2.startedAt > 0);
  ck('开始后 canReady=0', M.glRoomPayload(p1, r2, views).canReady === 0);
  ck('已开始的房间不再接受入队', M.glJoin('long', p2).ok === false && M.glJoin('long', p2).reason === 'started');
  M.glReset();
  const ru = M.glEnsureRoom('ult', p1);
  M.glJoin('ult', p1);
  ck('终极 Boss 首次 freeCount 取配置 3', M.glRoomPayload(p1, ru, views).freeCount === 3);
  M.glStart('ult', p1);
  ck('开始一次后 freeCount 递减到 2', M.glRoomPayload(p1, ru, views).freeCount === 2);
  const emptyUlt = M.glRoomPayload(p1, null, views);
  ck('无公会终极 Boss 房 freeCount=0', emptyUlt.freeCount === 0);
  M.glReset();
  ck('glReset 清空所有房间', M.glAllRooms().length === 0);
  ck('满 5 队后拒绝第 6 人', (() => {
    const r = M.glEnsureRoom('long', p1);
    for (let i = 0; i < 5; i++) M.glJoin('long', { id: 'm' + i, name: 'm' + i, lv: 10, vocation: 1, guild });
    const six = M.glJoin('long', { id: 'm5', name: 'm5', lv: 10, vocation: 1, guild });
    return r.teams.length === 5 && six.ok === false && six.reason === 'full';
  })());

  const pass = checks.filter(([, v]) => v).length;
  for (const [n, v] of checks) console.log((v ? '  ok ' : 'FAIL ') + n);
  console.log('unit ' + pass + '/' + checks.length);
  console.log(pass === checks.length ? 'PASS guild-long-unit' : 'FAIL guild-long-unit');
  process.exit(pass === checks.length ? 0 : 1);
}

// ---- 端到端：A=test1（会长） B=test2（成员） C=未登录 ----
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
if (!p1 || !p2) { console.log('FAIL guild-long (missing test1/test2 in ' + WORLD + ')'); process.exit(1); }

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
  const send = async (id, o) => { ws.send(frame(id, seq++, enc(id, o))); await sleep(280); };
  const clear = () => { got.length = 0; };
  const hits = (mid) => got.filter((x) => x.id === mid);
  const resps = (mid) => hits(mid).filter((x) => x.d !== null);
  const pushes = (mid) => hits(mid).filter((x) => x.uuid === 0 && x.d !== null);
  return { tag, ws, send, clear, hits, resps, pushes, got, opened, netError: () => netError };
}
const login = async (c, accId, roleId) => { await c.send(1, { accId }); await c.send(3, { str: roleId }); };

const A = client('A'), B = client('B'), C = client('C');
await Promise.all([A.opened, B.opened, C.opened]);
if (A.netError() || B.netError() || C.netError()) { console.log('FAIL guild-long (ws connect error ' + HOST + ':' + PORT + ')'); process.exit(1); }

const checks = []; const ck = (n, c) => checks.push([n, !!c]);
const last = (c, mid) => { const h = c.resps(mid); return h.length ? h[h.length - 1] : null; };

/** 落盘重路径（1324/1109/1622/1983 等）实测可达 2.2s 甚至 3.4s，固定 sleep 会读空；
 *  改为按帧数有界轮询（40ms 步进，上限 8s），只有新帧到达才继续。 */
const waitRespNew = async (c, mid, before, ms = 8000) => {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    const h = c.resps(mid);
    if (h.length > before) return h[h.length - 1];
    await sleep(40);
  }
  return last(c, mid);
};
/** 无 resp 类型的号（1628/1809/2016 等）按原始帧计数等。 */
const waitHitsNew = async (c, mid, before, ms = 8000) => {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    const h = c.hits(mid);
    if (h.length > before) return h[h.length - 1];
    await sleep(40);
  }
  const h = c.hits(mid);
  return h.length ? h[h.length - 1] : null;
};
// 无 resp 类型的号（1624/1625/1627/1628/1629/1631 及 +800 镜像）只能从原始帧读 code
const lastF = (c, mid) => { const h = c.hits(mid); return h.length ? h[h.length - 1] : null; };
const clearAll = () => { A.clear(); B.clear(); C.clear(); };

// 0) 前置：清掉可能残留的公会，保证从「无公会」起步
const leaveAny = async (c) => { await c.send(233, null); if (last(c, 233)?.d?.guildId) { await c.send(248, null); await sleep(350); } };
await login(A, 'test1', p1.id);
await login(B, 'test2', p2.id);
await leaveAny(A);
await leaveAny(B);
await sleep(300);

// 1) A 建会 + B 申请 + A 审批（会长 rank=1，成员 rank=4）
clearAll();
await A.send(237, { strValue: '长队公会', strValue2: '公会长队测试' });
await sleep(800); // 建会要 world.save + 竞技场榜同步，280ms 的 send sleep 不够
const gid = String(last(A, 233)?.d?.guildId ?? '');
ck('前置：A 建会成功（gid 非空）', !!gid);
await B.send(232, { strValue: gid, intValue: 1 });
await A.send(251, { id: 0, strs: [p2.id] });
await sleep(400);
await B.send(233, null);
ck('前置：B 入会后 233 的 count>=2', Number(last(B, 233)?.d?.count ?? 0) >= 2);

const LONG_ROOM = 'gl-' + gid;
const ULT_ROOM = 'gu-' + gid;

// 2) 1622 打开长队面板（物化公会房间）
clearAll();
await A.send(1622, { str: 'fns004' });
const r22 = last(A, 1622)?.d ?? {};
ck('1622 code=0', Number(last(A, 1622)?.code ?? -1) === 0);
ck('1622 roomId = gl-<guildId>', String(r22.roomId ?? '') === LONG_ROOM);
ck('1622 mapId 取配置 fns004', String(r22.mapId ?? '') === 'fns004');
ck('1622 leaderId = 会长 playerId', String(r22.leaderId ?? '') === String(p1.id));
// 空 repeated 在 protobufjs { defaults: false } 下不落键（客户端静态解码器会补 []），故按 (x ?? []) 判
ck('1622 ginfoList 是数组（基线 0 支）', Array.isArray(r22.ginfoList ?? []) && (r22.ginfoList ?? []).length === 0);

// 3) 1623 伙伴列表
clearAll();
await A.send(1623, null);
const pts = last(A, 1623)?.d ?? {};
ck('1623 code=0 且 players>=1', Number(last(A, 1623)?.code ?? -1) === 0 && (pts.players ?? []).length >= 1);
ck('1623 players 都是 ViewPlayer', (pts.players ?? []).every((v) => !!v.playerMsg && String(v.playerMsg.name ?? '').length > 0));
ck('1623 skillPrograms 与 players 同长', (pts.skillPrograms ?? []).length === (pts.players ?? []).length);
const partner1 = String((pts.players ?? [])[0]?.playerMsg?.id ?? '');
// batch62：伙伴池 = 同一账号其他角色（test1 只有 hero 一个）；没有第二个时复用 partner1
const partner2 = String((pts.players ?? [])[1]?.playerMsg?.id ?? '') || partner1;

// 4) 1627 A 加入 → 1622 出现自己的队伍
clearAll();
await A.send(1627, { str: LONG_ROOM });
ck('1627 A 加入 code=0（空 ack）', Number(lastF(A, 1627)?.code ?? -1) === 0);
clearAll();
await A.send(1622, { str: 'fns004' });
const joined = last(A, 1622)?.d ?? {};
ck('1622 入队后 ginfoList 1 支', (joined.ginfoList ?? []).length === 1);
ck('1622 该队 gid = 自己 playerId', String((joined.ginfoList ?? [])[0]?.gid ?? '') === String(p1.id));
ck('1622 会长队 iszhuzhan=1', Number((joined.ginfoList ?? [])[0]?.iszhuzhan ?? 0) === 1);
ck('1622 vocations[0] 是「职业,种族」', /^\d+,\d+$/.test(String((joined.ginfoList ?? [])[0]?.vocations?.[0] ?? '')));
ck('1622 playerInfo 含自己', (joined.playerInfo ?? []).some((v) => String(v.playerMsg?.id ?? '') === String(p1.id)));
ck('1622 canReady=1（未开始）', Number(joined.canReady ?? 0) === 1);

// 5) B 加入 → A 收 1633 推送（跨连接）
clearAll();
await B.send(1627, { str: LONG_ROOM });
ck('1627 B 加入 code=0', Number(lastF(B, 1627)?.code ?? -1) === 0);
await sleep(300);
const pushA = A.pushes(1633);
ck('B 入队后 A 收到 1633 推送', pushA.length >= 1);
ck('推送的 1633 ginfoList>=2（跨连接可见）', pushA.some((f) => (f.d?.ginfoList ?? []).length >= 2));
clearAll();
await A.send(1622, { str: 'fns004' });
const two = last(A, 1622)?.d ?? {};
ck('1622 现在 2 支队伍', (two.ginfoList ?? []).length === 2);
ck('1622 第二支队伍属于 B', (two.ginfoList ?? []).some((g) => String(g.gid ?? '') === String(p2.id)));
ck('1622 非会长队 iszhuzhan=0', Number((two.ginfoList ?? []).find((g) => String(g.gid ?? '') === String(p2.id))?.iszhuzhan ?? -1) === 0);

// 6) 1624/1625 伙伴进出队位
clearAll();
await A.send(1624, { intValue: 1, strValue: partner1 });
ck('1624 放伙伴 code=0', Number(lastF(A, 1624)?.code ?? -1) === 0);
clearAll();
await A.send(1622, { str: 'fns004' });
ck('1624 后会长队 vocations>=2', ((last(A, 1622)?.d?.ginfoList ?? [])[0]?.vocations ?? []).length >= 2);
clearAll();
await A.send(1625, { str: partner1 });
ck('1625 踢伙伴 code=0', Number(lastF(A, 1625)?.code ?? -1) === 0);
clearAll();
await A.send(1622, { str: 'fns004' });
ck('1625 后会长队 vocations 回到 1', ((last(A, 1622)?.d?.ginfoList ?? [])[0]?.vocations ?? []).length === 1);

// 7) 1634 某队 5 个队位 / 1637 Buff / 1633 拉取
clearAll();
await A.send(1634, { str1: p1.id, str2: LONG_ROOM });
const ar = last(A, 1634)?.d ?? {};
ck('1634 code=0 且 players>=1', Number(last(A, 1634)?.code ?? -1) === 0 && (ar.players ?? []).length >= 1);
ck('1634 首项是自己', String((ar.players ?? [])[0]?.playerMsg?.id ?? '') === String(p1.id));
clearAll();
await A.send(1634, { str1: p2.id, str2: LONG_ROOM });
ck('1634 B 的队伍首项是 B', String((last(A, 1634)?.d?.players ?? [])[0]?.playerMsg?.id ?? '') === String(p2.id));
clearAll();
await A.send(1637, null);
const buff = last(A, 1637)?.d ?? {};
ck('1637 code=0 且 buffList>=1', Number(last(A, 1637)?.code ?? -1) === 0 && (buff.buffList ?? []).length >= 1);
ck('1637 buffId 是字符串 / endTime=0 秒 / attrs 数组', String((buff.buffList ?? [])[0]?.buffId ?? '').length > 0 && String(buff.endTime ?? 'x') === '0' && Array.isArray(buff.attrs ?? []));
clearAll();
await A.send(1633, { str: LONG_ROOM });
ck('1633 拉取 code=0 且 ginfoList=2', Number(last(A, 1633)?.code ?? -1) === 0 && (last(A, 1633)?.d?.ginfoList ?? []).length === 2);

// 8) 1631 开始：非会长 -1 / 会长 0 → canReady=0
clearAll();
await B.send(1631, { mapId: 'fns004', roomId: LONG_ROOM });
ck('1631 非会长开始 -> code=-1', Number(lastF(B, 1631)?.code ?? 0) === -1);
clearAll();
await A.send(1631, { mapId: 'fns004', roomId: LONG_ROOM });
ck('1631 会长开始 -> code=0', Number(lastF(A, 1631)?.code ?? -1) === 0);
clearAll();
const n1622a = A.resps(1622).length;
await A.send(1622, { str: 'fns004' });
await waitRespNew(A, 1622, n1622a);
ck('开始后 canReady=0', Number(last(A, 1622)?.d?.canReady ?? -1) === 0);

// 9) 1628 B 退出 → A 收 1633；1627 B 回归；1629 踢人/解散
clearAll();
const n1628 = B.hits(1628).length;
await B.send(1628, { mapId: 'fns004', roomId: LONG_ROOM, playerId: p2.id });
await waitHitsNew(B, 1628, n1628);
ck('1628 B 退出 code=0', Number(lastF(B, 1628)?.code ?? -1) === 0);
for (let i = 0; i < 200 && A.pushes(1633).length < 1; i++) await sleep(40);
ck('B 退出后 A 收到 1633 推送', A.pushes(1633).length >= 1);
clearAll();
const n1622b = A.resps(1622).length;
await A.send(1622, { str: 'fns004' });
await waitRespNew(A, 1622, n1622b);
ck('B 退出后只剩 1 支队伍', (last(A, 1622)?.d?.ginfoList ?? []).length === 1);
await B.send(1627, { str: LONG_ROOM });
ck('1627 已开始的房间拒绝入队', Number(lastF(B, 1627)?.code ?? 0) === -1);
// 解散后重新物化，才能再验证踢人
clearAll();
await A.send(1629, { mapId: 'fns004', roomId: LONG_ROOM, playerId: '' });
ck('1629 解散 code=0', Number(lastF(A, 1629)?.code ?? -1) === 0);
clearAll();
await A.send(1622, { str: 'fns004' });
ck('解散后房间回到 0 支队伍', (last(A, 1622)?.d?.ginfoList ?? []).length === 0);
await A.send(1627, { str: LONG_ROOM });
await B.send(1627, { str: LONG_ROOM });
clearAll();
await A.send(1629, { mapId: 'fns004', roomId: LONG_ROOM, playerId: p2.id });
ck('1629 踢人 code=0', Number(lastF(A, 1629)?.code ?? -1) === 0);
clearAll();
await A.send(1622, { str: 'fns004' });
ck('踢人后只剩会长队且不含 B', (last(A, 1622)?.d?.ginfoList ?? []).length === 1 && !(last(A, 1622)?.d?.ginfoList ?? []).some((g) => String(g.gid ?? '') === String(p2.id)));

// 10) 终极 Boss 族（+800 镜像）
clearAll();
await A.send(1802, { str: 'fbp006' });
const u2 = last(A, 1802)?.d ?? {};
ck('1802 code=0 且 roomId = gu-<guildId>', Number(last(A, 1802)?.code ?? -1) === 0 && String(u2.roomId ?? '') === ULT_ROOM);
ck('1802 mapId=fbp006 / freeCount=3', String(u2.mapId ?? '') === 'fbp006' && Number(u2.freeCount ?? -1) === 3);
ck('1802 leaderId = 会长', String(u2.leaderId ?? '') === String(p1.id));
clearAll();
await A.send(1803, null);
ck('1803 伙伴列表非空', Number(last(A, 1803)?.code ?? -1) === 0 && (last(A, 1803)?.d?.players ?? []).length >= 1);
clearAll();
await A.send(1807, { str: ULT_ROOM });
ck('1807 加入 code=0', Number(lastF(A, 1807)?.code ?? -1) === 0);
await A.send(1804, { intValue: 1, strValue: partner2 });
ck('1804 放伙伴 code=0', Number(lastF(A, 1804)?.code ?? -1) === 0);
await A.send(1805, { str: partner2 });
ck('1805 踢伙伴 code=0', Number(lastF(A, 1805)?.code ?? -1) === 0);
clearAll();
await A.send(1814, { str1: p1.id, str2: ULT_ROOM });
ck('1814 队位 players>=1', (last(A, 1814)?.d?.players ?? []).length >= 1);
clearAll();
const n1817 = A.resps(1817).length;
await A.send(1817, null);
await waitRespNew(A, 1817, n1817);
ck('1817 code=0 且 buffList>=1', Number(last(A, 1817)?.code ?? -1) === 0 && (last(A, 1817)?.d?.buffList ?? []).length >= 1);
clearAll();
await A.send(1813, { str: ULT_ROOM });
ck('1813 拉取 ginfoList=1', (last(A, 1813)?.d?.ginfoList ?? []).length === 1);
clearAll();
await A.send(1811, { mapId: 'fbp006', roomId: ULT_ROOM });
ck('1811 会长开始 code=0', Number(lastF(A, 1811)?.code ?? -1) === 0);
clearAll();
const n1802a = A.resps(1802).length;
await A.send(1802, { str: 'fbp006' });
await waitRespNew(A, 1802, n1802a);
ck('开始一次后 freeCount=2 且 canReady=0', Number(last(A, 1802)?.d?.freeCount ?? -1) === 2 && Number(last(A, 1802)?.d?.canReady ?? -1) === 0);
clearAll();
const n1809 = A.hits(1809).length;
await A.send(1809, { mapId: 'fbp006', roomId: ULT_ROOM, playerId: '' });
await waitHitsNew(A, 1809, n1809);
ck('1809 解散 code=0', Number(lastF(A, 1809)?.code ?? -1) === 0);
clearAll();
const n1802b = A.resps(1802).length;
await A.send(1802, { str: 'fbp006' });
await waitRespNew(A, 1802, n1802b);
ck('1809 解散后 0 支队伍', (last(A, 1802)?.d?.ginfoList ?? []).length === 0);
await A.send(1807, { str: ULT_ROOM });
ck('1807 重新加入 code=0', Number(lastF(A, 1807)?.code ?? -1) === 0);
clearAll();
await A.send(1808, { mapId: 'fbp006', roomId: ULT_ROOM, playerId: p1.id });
ck('1808 退出 code=0', Number(lastF(A, 1808)?.code ?? -1) === 0);
clearAll();
await A.send(1802, { str: 'fbp006' });
ck('1808 退出后 0 支队伍', (last(A, 1802)?.d?.ginfoList ?? []).length === 0);

// 11) 未登录连接：必须回结构合法载荷，且不收任何推送
clearAll();
await C.send(1622, { str: 'fns004' });
const c22 = last(C, 1622)?.d ?? {};
ck('C（未登录）1622 code=0 且 roomId 空', Number(last(C, 1622)?.code ?? -1) === 0 && String(c22.roomId ?? 'x') === '');
ck('C（未登录）1622 ginfoList 仍是数组', Array.isArray(c22.ginfoList ?? []) && Array.isArray(c22.playerInfo ?? []));
clearAll();
await C.send(1637, null);
ck('C（未登录）1637 code=0 且 buffList 是数组', Number(last(C, 1637)?.code ?? -1) === 0 && Array.isArray(last(C, 1637)?.d?.buffList));
ck('C 全程未收到 1633 推送', C.pushes(1633).length === 0);
ck('C 全程未收到 1813 推送', C.pushes(1813).length === 0);

// 12) 收尾：先 243 踢 B 再 248 退会（quittingGuild 只在成员清零时删会）
clearAll();
await A.send(243, { strValue: p2.id });
await sleep(400);
await A.send(248, null);
await sleep(400);
await A.send(233, null);
await B.send(233, null);
ck('收尾：A 233 已无公会', String(last(A, 233)?.d?.guildId ?? 'x') === '');
ck('收尾：B 233 已无公会', String(last(B, 233)?.d?.guildId ?? 'x') === '');

const pass = checks.filter(([, v]) => v).length;
for (const [n, v] of checks) console.log((v ? '  ok ' : 'FAIL ') + n);
console.log('e2e ' + pass + '/' + checks.length);
console.log(pass === checks.length ? 'PASS guild-long' : 'FAIL guild-long');
A.ws.close(); B.ws.close(); C.ws.close();
process.exit(pass === checks.length ? 0 : 1);
