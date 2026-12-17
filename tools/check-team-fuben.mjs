// tools/check-team-fuben.mjs - 第 79 轮：组队副本（HOT 表 TeamFuben 家族）端到端验证
// 用法：
//   node tools/check-team-fuben.mjs --unit           纯逻辑单测 server/src/rooms.ts（不起服务）
//   PROTO_DIR=hot PORT=9100 node tools/check-team-fuben.mjs
// 客户端消费者（读 bundle 得出，断言按它们的判据写）：
//   TeamFubenCreateRoomDlg.ts → C2S_702；TeamFubenManager.ts → S2C_703(ginfoList 自组校验)/S2C_708；
//   TeamFubenRoomDlg.ts → 704/705/706/707/709/716/717/719/720/1012/1013；
//   TeamFubenApplyDlg.ts → 712/713/714。
import WebSocket from 'ws';
import protobuf from 'protobufjs';
import { readFileSync } from 'node:fs';

const UNIT = process.argv.includes('--unit');

// ---- 纯逻辑单测：房间状态机（不需要服务进程） ----
if (UNIT) {
  const R = await import('../server/src/modules/shared/room/rooms.ts');
  const checks = [];
  const ck = (n, c) => checks.push([n, !!c]);
  const leader = { id: 'p1', name: '队长', lv: 10, vocation: 1, sex: 1 };
  const app = { id: 'p2', name: '队员', lv: 9, vocation: 2, sex: 1 };

  const room = R.createRoom('tf1001', R.memberOf(leader), { pwd: '8888', join: 1, teamMode: 1, magnificationCount: 2 });
  ck('createRoom 队长入队', room.members.length === 1 && room.leaderId === 'p1');
  ck('createRoom 人数上限 5', room.playersNum === 5);
  ck('createRoom join/teamMode/magnification 落地', room.join === 1 && room.teamMode === 1 && room.magnificationCount === 2);
  ck('createRoom roomId 形如 r<seq><ts>', /^r[0-9a-z]{2,}/.test(room.roomId));

  // 704 密码校验
  const bad = R.applyToRoom(room, app, { pwd: '0000' });
  ck('apply 错密码 -> code -1', bad.code === -1 && bad.reason === 'bad-pwd');
  const applied = R.applyToRoom(room, app, { pwd: '8888' });
  ck('apply 对密码 + join=1 -> 进申请列表', applied.code === 0 && applied.joined === false && applied.reason === 'applied');
  ck('applicantsOf 只回未处理的', R.applicantsOf(room).length === 1 && R.applicantsOf(room)[0].playerMsg.id === 'p2');

  // myApplyStatus 按人算：申请者 1、房主 0
  const forApp = R.roomPayload(room, 'p2');
  const forLeader = R.roomPayload(room, 'p1');
  ck('roomPayload myApplyStatus 申请者=1', forApp.myApplyStatus === 1);
  ck('roomPayload myApplyStatus 房主=0', forLeader.myApplyStatus === 0);
  ck('roomPayload pwd 是位数 + realPwd 明文', forLeader.pwd === 4 && forLeader.realPwd === '8888');
  ck('roomPayload playersNum = 当前人数', forLeader.playersNum === 1);
  ck('roomPayload ginfoList 一人一组 gid=玩家 id', forLeader.ginfoList.length === 1 && forLeader.ginfoList[0].gid === 'p1' && forLeader.ginfoList[0].isrobot === 0);

  // 712 同意
  const nAgree = R.dealApplies(room, 'p2', true);
  ck('dealApplies 同意 -> 入队 1 人', nAgree === 1 && R.isMember(room, 'p2'));
  ck('同意后申请列表清空', R.applicantsOf(room).length === 0);
  ck('同意后 ginfoList 2 组', R.roomPayload(room, 'p1').ginfoList.length === 2);
  ck('同意后 myApplyStatus 归零', R.roomPayload(room, 'p2').myApplyStatus === 0);

  // 705 准备（与 1.0.486 真客户端对齐：type=0 准备 / type=1 取消）
  ck('setReadyOf type=0 -> ready', R.setReadyOf(room, 'p2', 0) === true && room.ready.includes('p2'));
  ck('setReadyOf type=1 -> 取消', R.setReadyOf(room, 'p2', 1) === false && !room.ready.includes('p2'));
  ck('setReadyOf 无 type 取反', R.setReadyOf(room, 'p2') === true && R.setReadyOf(room, 'p2') === false);

  // 721/709 开始后拒绝新申请
  room.startedAt = Date.now();
  ck('开始后 apply -> code -1(started)', R.applyToRoom(room, { id: 'p3', name: 'x', lv: 1, vocation: 1, sex: 1 }, {}).reason === 'started');
  ck('开始后 canReady=0', R.roomPayload(room, 'p1').canReady === 0);
  room.startedAt = 0;

  // 1012 佣兵
  const alt = (id, name) => ({ id, accountId: 'accA', name, lv: 30, vocation: 1, sex: 1, race: 1, items: [], skills: [] });
  R.setPartnerPoolProvider(() => [alt('alt-1', '伙伴一'), alt('alt-2', '伙伴二'), alt('alt-3', '伙伴三')]);
  ck('partnerCatalog 3 个伙伴', R.partnerCatalog().length === 3);
  ck('partnerPlayers 是 ViewPlayer[]', R.partnerPlayers().length === 3 && R.partnerPlayers()[0].playerMsg.id === 'alt-1');
  ck('addRobotToRoom 未知 gid 失败', R.addRobotToRoom(room, 'nope') === false);
  ck('addRobotToRoom alt-1 成功', R.addRobotToRoom(room, 'alt-1') === true);
  const withRobot = R.roomPayload(room, 'p1');
  ck('佣兵进 ginfoList 且 isrobot=1', withRobot.ginfoList.length === 3 && withRobot.ginfoList.some((g) => g.gid === 'alt-1' && g.isrobot === 1));
  ck('佣兵进 playerInfo', withRobot.playerInfo.length === 3);
  ck('setFollow 改 followGid', R.setFollow(room, 'alt-1', 'p2') === true && R.roomPayload(room, 'p1').ginfoList.find((g) => g.gid === 'alt-1').followGid === 'p2');
  ck('setFollow 未知 gid 失败', R.setFollow(room, 'nope', 'p1') === false);
  ck('groupPlayers 佣兵组只回自己', R.groupPlayers(room, 'alt-1').length === 1);
  ck('removeRobotFromRoom 成功', R.removeRobotFromRoom(room, 'alt-1') === true && R.roomPayload(room, 'p1').ginfoList.length === 2);

  // 人数上限（佣兵也占位）
  for (const g of ['alt-1', 'alt-2', 'alt-3']) R.addRobotToRoom(room, g);
  ck('2 人 + 3 佣兵 = 满 5', R.isFull(room) === true);
  // 注意校验顺序：密码先于人数（错密码就回 bad-pwd），所以这里要带对密码才测到 full
  ck('满员后 apply -> code -1(full)', R.applyToRoom(room, { id: 'p9', name: 'y', lv: 1, vocation: 1, sex: 1 }, { pwd: '8888' }).reason === 'full');

  // 706 退出 / 707 踢人 / 房主离队解散
  ck('leaveRoom 普通成员 -> 不解散', R.leaveRoom(room, 'p2').dissolved === false && !R.isMember(room, 'p2'));
  ck('kickFromRoom 不存在的成员 -> false', R.kickFromRoom(room, 'nobody') === false);
  ck('leaveRoom 房主 -> 解散', R.leaveRoom(room, 'p1').dissolved === true);

  const pass = checks.filter(([, v]) => v).length;
  for (const [n, v] of checks) console.log((v ? '  ok ' : 'FAIL ') + n);
  console.log('unit ' + pass + '/' + checks.length);
  console.log(pass === checks.length ? 'PASS team-fuben-unit' : 'FAIL team-fuben-unit');
  process.exit(pass === checks.length ? 0 : 1);
}

// ---- 端到端：A(房主) + B(队员) + C(未登录旁观) ----
const DIR = 'proto/hot/'; // TeamFuben 只在热更表存在
const PORT = Number(process.env.PORT ?? 9100);
const HOST = process.env.HOST ?? '127.0.0.1';
const WORLD = process.env.WORLD_FILE ?? 'server/data/world.json';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const root = protobuf.loadSync(DIR + 'gamepb.proto');
const msgmap = JSON.parse(readFileSync(DIR + 'msgmap.json', 'utf8'));
const world = JSON.parse(readFileSync(WORLD, 'utf8'));
const p1 = world.players.find((x) => x.accountId === 'test1');
const p2 = world.players.find((x) => x.accountId === 'test2');
if (!p1 || !p2) { console.log('FAIL team-fuben (missing test1/test2 in ' + WORLD + ')'); process.exit(1); }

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
const dec = (id, buf) => { const n = msgmap.resp[String(id)]; if (!n) return null; const t = root.lookupType(n); return t.toObject(t.decode(buf), { longs: Number, defaults: false }); };

// 扇出统计：所有连接收到的 S2C_703 推送（uuid=0），跨 clear() 累计
const fanouts = [];
const collect = () => fanouts;
function client(tag) {
  const ws = new WebSocket('ws://' + HOST + ':' + PORT);
  let seq = 900; let netError = false;
  const got = [];
  let resolveOpen; const opened = new Promise((r) => { resolveOpen = r; });
  ws.on('open', () => resolveOpen());
  ws.on('error', () => { netError = true; resolveOpen(); });
  ws.on('message', (raw) => {
    const b = Buffer.from(raw);
    const len = b.readInt32LE(0); const id = b.readUInt16LE(6);
    const uuid = b.readUInt16LE(8); const code = b.readInt32LE(10);
    let d = null;
    if (len > 0 && msgmap.resp[String(id)]) { try { d = dec(id, b.subarray(14)); } catch (e) { d = null; } }
    got.push({ id, uuid, code, len, d });
    if (id === 703 && uuid === 0) fanouts.push({ tag, uuid, code });
  });
  const send = async (id, o) => { ws.send(frame(id, seq++, enc(id, o))); await sleep(280); };
  const clear = () => { got.length = 0; };
  const hits = (mid) => got.filter((x) => x.id === mid);
  return { tag, ws, send, clear, hits, got, opened, netError: () => netError };
}
const login = async (c, accId, roleId) => { await c.send(1, { accId }); await c.send(3, { str: roleId }); };

const A = client('A'), B = client('B'), C = client('C');
await Promise.all([A.opened, B.opened, C.opened]);
if (A.netError() || B.netError() || C.netError()) { console.log('FAIL team-fuben (ws connect error ' + HOST + ':' + PORT + ')'); process.exit(1); }
await login(A, 'test1', p1.id);
await login(B, 'test2', p2.id);
// C 只连不登录：player=null 且没有 roomId，验证房间扇出不误发给无关连接
await sleep(700);

const checks = []; const ck = (n, c) => checks.push([n, !!c]);
const clearAll = () => { A.clear(); B.clear(); C.clear(); };
// 条件轮询（第 262 轮加固）：帧到达时刻不受 send() 内部 sleep 保证，读推送前用它代替裸读
const waitFor = async (fn, ms = 1500) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (fn()) return true; await sleep(25); } return !!fn(); };
const last = (c, id) => { const h = c.hits(id); return h.length ? h[h.length - 1] : null; };

// 1) 702 建房（带密码 + 申请加入 + 分组模式）：回包 Room 必须自带「我自己」的 ginfoList 组
clearAll();
await A.send(702, { mapId: 'tf1001', pwd: '8888', join: 1, teamMode: 1, Magnification: 2, allocationType: 0 });
const create = last(A, 702);
const roomId = create && create.d ? String(create.d.roomId ?? '') : '';
ck('702 建房返回 code=0', !!create && create.code === 0);
ck('702 回包 roomId 非空', !!roomId);
const ginfo = (create && create.d?.ginfoList) ?? [];
ck('702 ginfoList 只有自己一组', ginfo.length === 1 && String(ginfo[0]?.gid ?? '') === p1.id);
ck('702 ginfoList isrobot=0', Number(ginfo[0]?.isrobot ?? -1) === 0);
ck('702 playersNum=1（当前人数，不是上限）', Number(create?.d?.playersNum ?? -1) === 1);
ck('702 leaderId=自己', String(create?.d?.leaderId ?? '') === p1.id);
ck('702 pwd=4 位且 realPwd 明文', Number(create?.d?.pwd ?? -1) === 4 && String(create?.d?.realPwd ?? '') === '8888');
ck('702 join=1（申请加入）teamMode=1', Number(create?.d?.join ?? -1) === 1 && Number(create?.d?.teamMode ?? -1) === 1);
ck('702 magnificationCount=2 回显', Number(create?.d?.magnificationCount ?? -1) === 2);
ck('702 建 B/C 无误推', B.hits(703).length === 0 && C.hits(703).length === 0);

// 2) 704 错密码 -> code -1
clearAll();
await B.send(704, { roomId, pwd: '0000', iszhuzhan: 0, magnificationCount: 2 });
ck('704 错密码 -> code=-1', Number(last(B, 704)?.code ?? 0) === -1);
ck('704 错密码 B 不收 703', B.hits(703).length === 0);

// 3) 704 对密码 -> 进申请列表；申请者收 703(myApplyStatus=1)，房主收 703 + 713 红点
clearAll();
await B.send(704, { roomId, pwd: '8888', iszhuzhan: 0, magnificationCount: 2 });
ck('704 申请 -> code=0', Number(last(B, 704)?.code ?? -1) === 0);
const b703 = last(B, 703);
ck('704 申请 B 收到 703 myApplyStatus=1', !!b703 && Number(b703.d?.myApplyStatus ?? 0) === 1);
ck('704 申请 B 尚未进 ginfoList', Array.isArray(b703?.d?.ginfoList) && b703.d.ginfoList.length === 1);
const a903 = last(A, 703);
ck('704 申请 A 收到 703（人数不变）', !!a903 && Number(a903.d?.playersNum ?? -1) === 1);
const a713 = last(A, 713);
ck('704 申请 A 收到 713 红点（1 人）', !!a713 && (a713.d?.playerInfo ?? []).length === 1);
ck('704 申请 A 的 myApplyStatus=0', Number(a903?.d?.myApplyStatus ?? -1) === 0);
ck('704 申请 C 静默', C.hits(703).length === 0);

// 4) 713 拉申请列表
clearAll();
await A.send(713, { str: roomId });
const list = last(A, 713);
ck('713 申请列表 code=0', Number(list?.code ?? -1) === 0);
ck('713 申请列表含 B 且带 playerMsg.id', (list?.d?.playerInfo ?? []).length === 1 && String(list.d.playerInfo[0]?.playerMsg?.id ?? '') === p2.id);

// 5) 712 同意（单人）-> 双端 703 都变成 2 组
clearAll();
await A.send(712, { strValue: p2.id, intValue: 0 });
ck('712 同意 -> code=0', Number(last(A, 712)?.code ?? -1) === 0);
const a703b = last(A, 703);
ck('712 同意 A 侧 playersNum=2', !!a703b && Number(a703b.d?.playersNum ?? -1) === 2);
ck('712 同意 A 侧 ginfoList=2', Array.isArray(a703b?.d?.ginfoList) && a703b.d.ginfoList.length === 2);
const b703j = last(B, 703);
ck('712 同意 B 侧收到 703 且含自己组', !!b703j && (b703j.d?.ginfoList ?? []).some((g) => String(g.gid) === p2.id && Number(g.isrobot) === 0));
ck('712 同意 B 侧 myApplyStatus 归零', Number(b703j?.d?.myApplyStatus ?? -1) === 0);
ck('712 同意后 A 收 713 空列表', (last(A, 713)?.d?.playerInfo ?? []).length === 0);

// 6) 705 准备 / 取消准备（跨连接 ready 列表；与 1.0.486 对齐：type=0 准备 / type=1 取消）
clearAll();
await B.send(705, { mapId: 'tf1001', roomId, type: 0 });
ck('705 准备(type=0) -> code=0', Number(last(B, 705)?.code ?? -1) === 0);
ck('705 准备 A 侧 ready 含 B', (last(A, 703)?.d?.ready ?? []).map(String).includes(p2.id));
clearAll();
await B.send(705, { mapId: 'tf1001', roomId, type: 1 });
ck('705 取消准备(type=1) A 侧 ready 清空', (last(A, 703)?.d?.ready ?? []).length === 0);

// 7) 717 伙伴/佣兵列表（batch62：同一账号内其他角色；test1 只有 hero 一个其他角色）
clearAll();
await A.send(717, null);
const partners = last(A, 717);
const mateId = String(partners?.d?.players?.[0]?.playerMsg?.id ?? '');
ck('717 code=0 且 1 个角色伙伴', Number(partners?.code ?? -1) === 0 && (partners?.d?.players ?? []).length === 1);
ck('717 players 带 playerMsg.id', mateId.length > 0 && mateId !== p1.id);

// 8) 720 组内玩家
clearAll();
await A.send(720, { strValue: p1.id, strValue2: roomId });
const grp = last(A, 720);
ck('720 组内玩家 code=0 且 1 人', Number(grp?.code ?? -1) === 0 && (grp?.d?.players ?? []).length === 1);
ck('720 返回的就是 gid 那位', String(grp?.d?.players?.[0]?.playerMsg?.id ?? '') === p1.id);

// 9) 1012 佣兵入队 -> ginfoList 3 组（含 isrobot=1）
clearAll();
await A.send(1012, { strValue: mateId, intValue: 0 });
ck('1012 入队 code=0 且回 gid', Number(last(A, 1012)?.code ?? -1) === 0 && String(last(A, 1012)?.d?.str ?? '') === mateId);
const a703r = last(A, 703);
ck('1012 入队后 ginfoList=3', (a703r?.d?.ginfoList ?? []).length === 3);
ck('1012 入队后存在 isrobot=1 组', (a703r?.d?.ginfoList ?? []).some((g) => String(g.gid) === mateId && Number(g.isrobot) === 1));
ck('1012 入队后 playerInfo=3', (a703r?.d?.playerInfo ?? []).length === 3);

// 10) 1013 设置跟随
clearAll();
await A.send(1013, { strValue: mateId, strValue2: p2.id });
ck('1013 设置跟随 code=0', Number(last(A, 1013)?.code ?? -1) === 0);
ck('1013 后佣兵组 followGid=B', (last(A, 703)?.d?.ginfoList ?? []).some((g) => String(g.gid) === mateId && String(g.followGid) === p2.id));

// 11) 1012 佣兵离队
clearAll();
await A.send(1012, { strValue: mateId, intValue: 1 });
ck('1012 离队 code=0 且 ginfoList 回到 2', Number(last(A, 1012)?.code ?? -1) === 0 && (last(A, 703)?.d?.ginfoList ?? []).length === 2);

// 12) 703 查房（TeamFubenManager.openFBRoom 路径）
clearAll();
await B.send(703, { str: roomId });
const q = last(B, 703);
ck('703 查房 code=0 且 roomId 一致', Number(q?.code ?? -1) === 0 && String(q?.d?.roomId ?? '') === roomId);
await B.send(703, { str: 'r-not-exist' });
ck('703 查不存在房 -> code=-1', Number(last(B, 703)?.code ?? 0) === -1);

// 13) 714 切换加入方式（申请加入 -> 自由加入）
clearAll();
await A.send(714, { strValue: roomId, intValue: 0 });
const jm = last(A, 714);
ck('714 回包 intValue=0', Number(jm?.code ?? -1) === 0 && Number(jm?.d?.intValue ?? -1) === 0);
ck('714 后 703 join=0', Number(last(A, 703)?.d?.join ?? -1) === 0);

// 14) 719 邀请：回 code=0，被邀请方收到房间
clearAll();
await A.send(719, { str: p2.id });
ck('719 邀请 code=0', Number(last(A, 719)?.code ?? -1) === 0);
ck('719 后 B 收到房间 703', last(B, 703) !== null);

// 16) 709 开始副本 -> 全房都收到 709（客户端 0==code 关界面）
clearAll();
await A.send(709, { mapId: 'tf1001', roomId });
ck('709 开始 -> A 收到 709 code=0', last(A, 709) !== null && Number(last(A, 709).code) === 0);
ck('709 开始 -> B 同房收到 709', last(B, 709) !== null && Number(last(B, 709).code) === 0);
ck('709 开始后 A 侧 canReady=0', Number(last(A, 703)?.d?.canReady ?? -1) === 0);

// 16) 706 B 退出 -> B 收 708，A 侧人数回落
clearAll();
await B.send(706, { mapId: 'tf1001', roomId, playerId: p2.id });
ck('706 退出 code=0', Number(last(B, 706)?.code ?? -1) === 0);
const b708 = last(B, 708);
ck('706 退出 B 收 708(playerId=B)', !!b708 && String(b708.d?.playerId ?? '') === p2.id);
ck('706 退出 A 侧 playersNum=1', Number(last(A, 703)?.d?.playersNum ?? -1) === 1);

// 17) 712 拒绝 -> 申请人被拉黑，再申请直接 -1
clearAll();
await A.send(714, { strValue: roomId, intValue: 1 });           // 切回申请加入
await B.send(704, { roomId, pwd: '8888', iszhuzhan: 0, magnificationCount: 2 });
const reapply = last(B, 704);
ck('709 之后 B 再申请 -> code=-1(started)', Number(reapply?.code ?? 0) === -1);
// 清掉 startedAt 的影响：换一个新房间专门测拒绝（旧房已开始，关闭申请）
await A.send(707, { mapId: 'tf1001', roomId });
await sleep(200);
clearAll();
await A.send(702, { mapId: 'tf1002', pwd: '', join: 1, teamMode: 0, Magnification: 0 });
const rid2 = String(last(A, 702)?.d?.roomId ?? '');
ck('重开房（tf1002）roomId 非空', !!rid2 && rid2 !== roomId);
await B.send(704, { roomId: rid2, pwd: '', iszhuzhan: 0, magnificationCount: 0 });
ck('新房 B 申请 -> code=0', Number(last(B, 704)?.code ?? -1) === 0);
await A.send(712, { strValue: p2.id, intValue: 1 });
// 第 262 轮加固：ack 与随后的 713 空列表推送是两个独立帧，机器负载高时可能晚于 sleep(280) 到达。
// 原写法读 last(A,712)/last(A,713) 会读到 null 或上一轮的「有申请人」列表 ⇒ 假红（acceptance-r262 命中过）。
// 改为按条件轮询，不放宽断言本身（仍要求 code=0 且列表为空）。
await waitFor(() => Number(last(A, 712)?.code ?? -1) === 0 && (last(A, 713)?.d?.playerInfo ?? []).length === 0, 2000);
const rej712 = last(A, 712);
const rej713 = last(A, 713);
ck('712 拒绝 -> code=0' + (Number(rej712?.code ?? -1) === 0 ? '' : ' (got code=' + String(rej712?.code) + ' frames=' + A.hits(712).length + ')'), Number(rej712?.code ?? -1) === 0);
ck('712 拒绝后申请列表空' + ((rej713?.d?.playerInfo ?? []).length === 0 ? '' : ' (got n=' + (rej713?.d?.playerInfo ?? []).length + ')'), (rej713?.d?.playerInfo ?? []).length === 0);
await B.send(704, { roomId: rid2, pwd: '', iszhuzhan: 0, magnificationCount: 0 });
ck('被拒后再申请 -> code=-1(rejected)', Number(last(B, 704)?.code ?? 0) === -1);
clearAll();
await A.send(707, { mapId: 'tf1002', roomId: rid2 });
ck('tf1002 解散 code=0', Number(last(A, 707)?.code ?? -1) === 0);

// 18) 707 解散 -> A 收 708
clearAll();
await A.send(707, { mapId: 'tf1001', roomId });
ck('707 解散已删除的旧房 -> code=-1', Number(last(A, 707)?.code ?? 0) === -1);
ck('707 解散 C 全程静默', C.got.length === 0);

// 17) 扇出帧特征：uuid=0 且 code=0（区别于请求-响应）
const pushes = collect();
ck('扇出 703 累计收到（>=10 帧）', pushes.length >= 10);
ck('扇出 703 全部 uuid=0', pushes.length > 0 && pushes.every((x) => x.uuid === 0));
ck('扇出 703 全部 code=0', pushes.every((x) => x.code === 0));
ck('扇出只发给了房间内连接（C 从未收到）', pushes.every((x) => x.tag !== 'C'));

const pass = checks.filter(([, v]) => v).length;
for (const [n, v] of checks) console.log((v ? '  ok ' : 'FAIL ') + n);
console.log('HOST=' + HOST + ':' + PORT + ' roomId=' + roomId + ' fanout=' + pushes.length + ' checks ' + pass + '/' + checks.length);
const ok = pass === checks.length && !A.netError() && !B.netError() && !C.netError();
console.log(ok ? 'PASS team-fuben' : 'FAIL team-fuben');
A.ws.close(); B.ws.close(); C.ws.close();
process.exit(ok ? 0 : 1);
