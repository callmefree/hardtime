// tools/check-fuben-room.mjs - 第 81 轮：副本房间家族（大秘境 / 木桩 / 伙伴）端到端验证
// 用法：
//   node tools/check-fuben-room.mjs --unit      纯逻辑单测 server/src/fubenroom.ts（不起服务）
//   PROTO_DIR=hot PORT=9100 node tools/check-fuben-room.mjs
// 客户端消费者（client-hot，断言按它们的读取点写）：
//   FubenCreateRoom2Dlg.ts → 782 / 341；FubenRoomDlg.ts → 783/784/785/791/797/327/1072/329/334/1081；
//   FubenApplyDlg.ts → 786；FubenMeetingView.ts → 787；FubenHuobanView.ts → 200/328；
//   XunlianDlg.ts + TeamFubenMuZhuangView.ts → 1071/1073/1074/1075。
import WebSocket from 'ws';
import protobuf from 'protobufjs';
import { readFileSync } from 'node:fs';

const UNIT = process.argv.includes('--unit');

// ---- 纯逻辑单测：大秘境层数 / 伙伴方案 / 木桩队伍 ----
if (UNIT) {
  const F = await import('../server/src/modules/fuben_room/fubenroom.ts');
  const R = await import('../server/src/modules/shared/room/rooms.ts');
  const checks = [];
  const ck = (n, c) => checks.push([n, !!c]);
  const player = { id: 'p1', name: '甲', lv: 10, race: 1, vocation: 1, sex: 1, items: [], skills: [], cards: {}, mounts: [] };
  // batch62：伙伴池 = 同一账号其他真实角色；单测注入 3 个真实记录夹具。
  const alt = (id, name) => ({ id, accountId: 'accA', name, lv: 30, vocation: 1, sex: 1, race: 1, items: [], skills: [] });
  R.setPartnerPoolProvider(() => [alt('alt-1', '伙伴一'), alt('alt-2', '伙伴二'), alt('alt-3', '伙伴三')]);

  ck('mjMaxCeng(fmj1001) > 0（大秘境图）', F.mjMaxCeng('fmj1001') > 0);
  ck('mjMaxCeng(fxlc1001) === 0（木桩图不是大秘境）', F.mjMaxCeng('fxlc1001') === 0);
  ck('mjMaxCeng 未知图 === 0', F.mjMaxCeng('nope') === 0);
  const maps = F.mjMaps();
  ck('mjMaps 至少 6 张大秘境图', maps.length >= 6);
  ck('mjMaps 全部 maxCeng>0', maps.every((m) => F.mjMaxCeng(m) > 0));

  const partners = F.partnersPayload();
  const pIds = partners.players.map((v) => v.playerMsg.id);
  ck('Partners.players = 3 个伙伴', partners.players.length === 3);
  ck('Partners.skillPrograms 与 players 同长', partners.skillPrograms.length === partners.players.length);
  ck('skillPrograms[i].list 带 intValue/strValue', partners.skillPrograms.every((p) => p.list.length > 0 && typeof p.list[0].intValue === 'number' && typeof p.list[0].strValue === 'string'));

  ck('programIndexOf 默认 1', F.programIndexOf('p1', pIds[0]) === 1);
  ck('setProgramIndex 写入 2', F.setProgramIndex('p1', pIds[0], 2) === 2 && F.programIndexOf('p1', pIds[0]) === 2);
  ck('方案按玩家隔离', F.programIndexOf('p2', pIds[0]) === 1);

  const ys = F.skillYuShePayload('p1', [pIds[0], pIds[1]], 1);
  ck('SkillYuSheList 条数 = ids', ys.skillSetInfo.length === 2);
  ck('SkillYuSheInfo.id = 伙伴 id', ys.skillSetInfo[0].id === pIds[0] && ys.skillSetInfo[1].id === pIds[1]);
  ck('SkillYuSheInfo.skillIdx = 当前方案', ys.skillSetInfo[0].skillIdx === 2);
  ck('SkillYuSheInfo.skillPrograms 非空', ys.skillSetInfo[0].skillPrograms.length > 0);
  ck('SkillYuSheInfo.scene 透传', F.skillYuShePayload('p1', [pIds[0]], 4).skillSetInfo[0].scene === 4);
  ck('skillOpen/moheOpen = 1', ys.skillSetInfo[0].skillOpen === 1 && ys.skillSetInfo[0].moheOpen === 1);

  F.mjReset();
  const t0 = F.mzTeamPayload(player);
  ck('MzTeam 初始只有自己', t0.playerInfo.length === 1 && t0.playerInfo[0].playerMsg.id === 'p1');
  ck('MzTeam.leaderId = 自己', t0.leaderId === 'p1');
  ck('MzTeam.time 未开始 = 300', t0.time === '300');
  ck('mzAdd 未知伙伴 -> false', F.mzAdd(player, 'nope') === false);
  ck('mzAdd 伙伴成功', F.mzAdd(player, pIds[1]) === true);
  const t1 = F.mzTeamPayload(player);
  ck('MzTeam 加伙伴后 2 人', t1.playerInfo.length === 2 && t1.playerInfo[1].playerMsg.id === pIds[1]);
  ck('mzAdd 幂等', F.mzAdd(player, pIds[1]) === true && F.mzTeamPayload(player).playerInfo.length === 2);
  F.mzStart(player, 'fxlc1001');
  const t2 = F.mzTeamPayload(player);
  ck('mzStart 写 mzId', t2.mzId === 'fxlc1001');
  ck('mzStart 后 time 变秒数且 < 300', /^[0-9]+$/.test(t2.time) && Number(t2.time) < 300);
  ck('mzRemove 成功', F.mzRemove(player, pIds[1]) === true && F.mzTeamPayload(player).playerInfo.length === 1);
  ck('mzRemove 不存在的 -> false', F.mzRemove(player, pIds[1]) === false);
  const t3 = F.mzTeamPayload(player);
  ck('队伍清空后计时/mzId 归零（time 回 300）', t3.time === '300' && t3.mzId === '');

  const pass = checks.filter(([, v]) => v).length;
  for (const [n, v] of checks) console.log((v ? '  ok ' : 'FAIL ') + n);
  console.log('unit ' + pass + '/' + checks.length);
  console.log(pass === checks.length ? 'PASS fuben-room-unit' : 'FAIL fuben-room-unit');
  process.exit(pass === checks.length ? 0 : 1);
}

// ---- 端到端：A(test1 房主) + B(test2 队员) + C(只连不登录) ----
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
if (!p1 || !p2) { console.log('FAIL fuben-room (missing test1/test2 in ' + WORLD + ')'); process.exit(1); }
// batch62：伙伴池 = 同一账号内其他角色（test1 账号下除自己外的真实角色）
const MATE = world.players.find((x) => x.accountId === 'test1' && x.id !== p1.id) || null;
const mateId = MATE ? String(MATE.id) : '';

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
// 有些号（如 1075）只有 req 类型、没有 resp 类型：推送正文按 req 结构解，否则读不到 str
const dec = (id, buf) => { const n = msgmap.resp[String(id)] ?? msgmap.req[String(id)]; if (!n) return null; const t = root.lookupType(n); return t.toObject(t.decode(buf), { longs: Number, defaults: false }); };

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
    if (len > 0) { try { d = dec(id, b.subarray(14)); } catch (e) { d = null; } }
    got.push({ id, uuid, code, len, d });
  });
  const send = async (id, o) => { ws.send(frame(id, seq++, enc(id, o))); await sleep(280); };
  const clear = () => { got.length = 0; };
  const hits = (mid) => got.filter((x) => x.id === mid);
  return { tag, ws, send, clear, hits, got, opened, netError: () => netError };
}
const login = async (c, accId, roleId) => { await c.send(1, { accId }); await c.send(3, { str: roleId }); };

const A = client('A'), B = client('B'), C = client('C');
await Promise.all([A.opened, B.opened, C.opened]);
if (A.netError() || B.netError() || C.netError()) { console.log('FAIL fuben-room (ws connect error ' + HOST + ':' + PORT + ')'); process.exit(1); }
await login(A, 'test1', p1.id);
await login(B, 'test2', p2.id);
// C 只连不登录：验证房间扇出不误发给无关连接
await sleep(700);

const checks = []; const ck = (n, c) => checks.push([n, !!c]);
const clearAll = () => { A.clear(); B.clear(); C.clear(); };
const last = (c, id) => { const h = c.hits(id); return h.length ? h[h.length - 1] : null; };
const code = (c, id) => { const x = last(c, id); return x ? Number(x.code) : NaN; };
// 40ms 步进有界轮询：等指定 code 的回包，避免固定 sleep 在验收负载下读旧帧（第 205 轮假红修复）
const waitCode = async (c, id, want, ms = 2500) => {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) { const x = last(c, id); if (x && Number(x.code) === want) return x; await sleep(40); }
  return last(c, id);
};


// ---- 前置：把上一轮跑剩的房间与木桩队伍清干净（同一服务进程多跑几次必须幂等） ----
const roomsOfMine = async () => {
  await A.send(787, { mapId: '' });
  const list = last(A, 787)?.d?.room ?? [];
  return list.filter((r) => String(r.leaderId) === p1.id);
};
for (const r of await roomsOfMine()) await A.send(791, { mapId: String(r.mapId), roomId: String(r.roomId) });
if (mateId) await A.send(1074, { strValue: mateId });
await sleep(200);

// 1) 782 ceng 上限：ceng=999 夹到 FubenConfig.maxCeng；非大秘境图（木桩）强制 0
clearAll();
await A.send(782, { mapId: 'fmj1001', ceng: 999, join: 0 });
const cap = last(A, 782);
const capRoom = String(cap?.d?.roomId ?? '');
ck('782 ceng=999 被夹到 maxCeng 以内', Number(cap?.d?.ceng ?? 0) > 0 && Number(cap?.d?.ceng ?? 0) < 999);
await A.send(782, { mapId: 'fxlc1001', ceng: 5, join: 0 });
const mzRoom = last(A, 782);
ck('782 木桩图 ceng 强制 0', Number(mzRoom?.d?.ceng ?? -1) === 0);
// 清掉这两个临时房，让 A 的连接重新落回「无房」
await A.send(791, { mapId: 'fmj1001', roomId: capRoom });
await A.send(791, { mapId: 'fxlc1001', roomId: String(mzRoom?.d?.roomId ?? '') });
await sleep(200);

// 2) 782 建房（大秘境 fmj1001，3 层，挑战模式，自由加入）
clearAll();
await A.send(782, { mapId: 'fmj1001', ceng: 3, pwd: '1234', join: 0, allocationType: 0, teamMode: 0, isChallenge: 1 });
const c782 = last(A, 782);
const room1 = String(c782?.d?.roomId ?? '');
ck('782 建房 code=0', Number(c782?.code ?? -1) === 0);
ck('782 回包 roomId 非空', !!room1);
ck('782 mapId 回显', String(c782?.d?.mapId ?? '') === 'fmj1001');
ck('782 ceng=3 落库并回显', Number(c782?.d?.ceng ?? -1) === 3);
ck('782 isChallenge=1 回显', Number(c782?.d?.isChallenge ?? -1) === 1);
ck('782 playersNum = 当前人数 1', Number(c782?.d?.playersNum ?? -1) === 1);
ck('782 leaderId=自己', String(c782?.d?.leaderId ?? '') === p1.id);
ck('782 pwd=4 位且 realPwd 明文', Number(c782?.d?.pwd ?? -1) === 4 && String(c782?.d?.realPwd ?? '') === '1234');
ck('782 建 B/C 无误推', B.hits(303).length === 0 && C.hits(303).length === 0);

// 3) 341 组队入口开关：it1 = 我在该图房间的当前人数（1 人 → 客户端提示还需 4 人）
clearAll();
await A.send(341, { str: 'fmj1001' });
const t341a = last(A, 341);
ck('341 code=0', Number(t341a?.code ?? -1) === 0);
ck('341 it1 = 当前 1 人', Number(t341a?.d?.it1 ?? -1) === 1);
ck('341 it2 = 0', Number(t341a?.d?.it2 ?? -1) === 0);

// 4) 783 带密码加入（join=0 → 直接进队）
clearAll();
await B.send(783, { mapId: 'fmj1001', roomId: room1, pwd: '1234' });
ck('783 加入 code=0', code(B, 783) === 0);
const a303b = last(A, 303);
ck('783 A 侧收到 303 且人数 2', !!a303b && Number(a303b.d?.playersNum ?? -1) === 2);
ck('783 A 侧 ginfoList 2 组', Array.isArray(a303b?.d?.ginfoList) && a303b.d.ginfoList.length === 2);
ck('783 A 侧 ginfoList 含 B', (a303b?.d?.ginfoList ?? []).some((g) => String(g.gid) === p2.id));
ck('783 B 侧 myApplyStatus 归零', Number(last(B, 303)?.d?.myApplyStatus ?? -1) === 0);

// 5) 341 人数变化后再读
clearAll();
await A.send(341, { str: 'fmj1001' });
ck('341 两人后 it1 = 2', Number(last(A, 341)?.d?.it1 ?? -1) === 2);

// 6) 327 伙伴列表（Partners：同一账号其他角色，按副本等级要求过滤）
//    fmj1001 checkPartnerLv=60，test1 唯一其他角色 hero Lv1 不达标 → 空态（不再下发假佣兵）
clearAll();
await A.send(327, null);
const pr = last(A, 327);
ck('327 code=0', Number(pr?.code ?? -1) === 0);
ck('327 players 空态（同账号其他角色未达 fmj1001 等级要求）', (pr?.d?.players ?? []).length === 0);
ck('327 skillPrograms 与 players 同长', (pr?.d?.skillPrograms ?? []).length === (pr?.d?.players ?? []).length);

// 7) 200 技能预设（房间里没有佣兵 → 全量伙伴名册；fmj1001 过滤后为空）
clearAll();
await A.send(200, { it: 1 });
const ys1 = last(A, 200);
ck('200 code=0', Number(ys1?.code ?? -1) === 0);
ck('200 skillSetInfo 空态（与 327 同口径）', (ys1?.d?.skillSetInfo ?? []).length === 0);

// 8) 328 伙伴入队：不达 fmj1001 等级要求 → 拒绝
clearAll();
await A.send(328, { strValue: mateId, intValue: 2 });
ck('328 入队不达标伙伴 code=-1', code(A, 328) === -1);
clearAll();
await A.send(303, { str: room1 });
ck('328 拒绝后房内仍是 A+B 两组', (last(A, 303)?.d?.ginfoList ?? []).length === 2);

// 9) 334/1081 切方案仅回 ack；329 移出不存在的伙伴 → -1
clearAll();
await A.send(334, { strValue: mateId, intValue: 1 });
ck('334 切换方案 code=0', code(A, 334) === 0);
await A.send(1081, { strValue: mateId, intValue: 2 });
ck('1081 木桩切换方案 code=0', code(A, 1081) === 0);
await A.send(329, { str: mateId });
ck('329 离队（不在房内）code=-1', code(A, 329) === -1);

// 10) 787 集结列表（RoomList）
clearAll();
await A.send(787, { mapId: 'fmj1001' });
const rl = last(A, 787);
ck('787 code=0', Number(rl?.code ?? -1) === 0);
ck('787 mapId 回显', String(rl?.d?.mapId ?? '') === 'fmj1001');
ck('787 列表含刚建的房', (rl?.d?.room ?? []).some((r) => String(r.roomId) === room1));

// 11) 784 退出房间（B）→ A 侧人数回落，B 收 308
clearAll();
await B.send(784, { mapId: 'fmj1001', roomId: room1, playerId: p2.id });
ck('784 退出 code=0', code(B, 784) === 0);
ck('784 B 收到 308 关界面', !!last(B, 308) && Number(last(B, 308)?.code ?? -1) === 0);
ck('784 A 侧人数回 1', Number(last(A, 303)?.d?.playersNum ?? -1) === 1);

// 12) 328 无房间 → -1（B 已退出，连接上没有 roomId）
clearAll();
await B.send(328, { strValue: 'rb-tf-1', intValue: 2 });
ck('328 无房间时失败 code=-1', code(B, 328) === -1);

// 13) 797 开始副本 → 全员收 S2C_797，房态 canReady=0
clearAll();
await A.send(797, { mapId: 'fmj1001', roomId: room1 });
ck('797 开始 code=0', code(A, 797) === 0);
ck('797 开始后 canReady=0', Number(last(A, 303)?.d?.canReady ?? -1) === 0);

// 14) 木桩：1071 / 1072 / 1073 / 1081 / 1074 / 1075（1071 的 MzTeam 就是客户端的「房间」）
clearAll();
await A.send(1071, { it: 5 });
const mz0 = last(A, 1071);
ck('1071 code=0', Number(mz0?.code ?? -1) === 0);
ck('1071 清空后只有自己', (mz0?.d?.playerInfo ?? []).length === 1 && String((mz0?.d?.playerInfo ?? [])[0]?.playerMsg?.id ?? '') === p1.id);
ck('1071 leaderId=自己', String(mz0?.d?.leaderId ?? '') === p1.id);
ck('1071 time 未开始 = 300', String(mz0?.d?.time ?? '') === '300');
clearAll();
await A.send(1072, null);
ck('1072 木桩伙伴列表 1 个', (last(A, 1072)?.d?.players ?? []).length === (mateId ? 1 : 0));
clearAll();
await A.send(1073, { strValue: mateId, intValue: 5, intValue2: 2 });
const mz1 = last(A, 1073);
ck('1073 加伙伴 code=0', Number(mz1?.code ?? -1) === 0);
ck('1073 队伍变 2 人', (mz1?.d?.playerInfo ?? []).length === 2);
ck('1073 第 2 人是同账号其他角色', String((mz1?.d?.playerInfo ?? [])[1]?.playerMsg?.id ?? '') === mateId);
await A.send(1073, { strValue: 'nope', intValue: 5 });
ck('1073 未知伙伴 code=-1', code(A, 1073) === -1);
clearAll();
await A.send(1074, { strValue: mateId });
const mz2 = last(A, 1074);
ck('1074 移出伙伴 code=0', Number(mz2?.code ?? -1) === 0);
ck('1074 队伍回 1 人', (mz2?.d?.playerInfo ?? []).length === 1);
await A.send(1074, { strValue: mateId });
const dup1074 = await waitCode(A, 1074, -1);
ck('1074 重复移出 code=-1', Number(dup1074?.code ?? NaN) === -1);
await A.send(1073, { strValue: mateId, intValue: 5 });
clearAll();
await A.send(1075, { str: 'fxlc1001' });
ck('1075 开打 code=0', code(A, 1075) === 0);
ck('1075 A 收到 S2C_1075 推送（正文 str=mapId）', A.hits(1075).some((x) => x.uuid === 0 && Number(x.code) === 0 && String(x.d?.str ?? '') === 'fxlc1001'));
clearAll();
await A.send(1071, { it: 5 });
const mz3 = last(A, 1071);
ck('1075 后 1071 mzId = fxlc1001', String(mz3?.d?.mzId ?? '') === 'fxlc1001');
ck('1075 后 1071 time 变秒数', /^[0-9]+$/.test(String(mz3?.d?.time ?? '')) && Number(mz3?.d?.time ?? 300) < 300);

// 15) 申请链：782(join=1) → 785 申请 → 786 列表 → 794 同意（大秘境房真正的审批号）→ 796 切加入方式 → 322 再申请
clearAll();
await A.send(782, { mapId: 'fmj1002', ceng: 2, join: 1 });
const room2 = String(last(A, 782)?.d?.roomId ?? '');
ck('782 建申请制房 roomId 非空', !!room2);
clearAll();
await B.send(785, { str: room2 });
ck('785 申请 code=0', code(B, 785) === 0);
ck('785 申请者收 303 myApplyStatus=1', Number(last(B, 303)?.d?.myApplyStatus ?? 0) === 1);
ck('785 房主收 786 红点 1 人', (last(A, 786)?.d?.playerInfo ?? []).length === 1);
clearAll();
await A.send(786, { str: room2 });
ck('786 申请列表含 B', (last(A, 786)?.d?.playerInfo ?? []).some((x) => String(x.playerMsg?.id) === p2.id));
clearAll();
await A.send(794, { strValue: p2.id, intValue: 0 });
ck('794 同意 code=0', code(A, 794) === 0);
ck('794 同意后 B 侧人数 2', Number(last(B, 303)?.d?.playersNum ?? -1) === 2);
clearAll();
await A.send(796, { strValue: room2, intValue: 0 });
const jm = last(A, 796);
ck('796 切自由加入 code=0 且回显 join=0', Number(jm?.code ?? -1) === 0 && Number(jm?.d?.intValue ?? 1) === 0);
clearAll();
await A.send(796, { strValue: room2, intValue: 1 });
ck('796 切回申请制 回显 join=1', Number(last(A, 796)?.d?.intValue ?? 0) === 1);
await B.send(784, { mapId: 'fmj1002', roomId: room2, playerId: p2.id });
ck('784 退出申请房 code=0', code(B, 784) === 0);
clearAll();
await B.send(322, { str: room2 });
ck('322 普通房申请 code=0', code(B, 322) === 0);
ck('322 后房主收 786 红点 1 人', (last(A, 786)?.d?.playerInfo ?? []).length === 1);

// 16) 791 解散（无 playerId）
clearAll();
await A.send(791, { mapId: 'fmj1002', roomId: room2 });
ck('791 解散 code=0', code(A, 791) === 0);
ck('791 解散后 A 收 308', !!last(A, 308));
clearAll();
await A.send(787, { mapId: 'fmj1002' });
ck('791 解散后列表不含该房', !(last(A, 787)?.d?.room ?? []).some((r) => String(r.roomId) === room2));

// 17) 791 踢人（房主踢 B）
clearAll();
await A.send(782, { mapId: 'fmj1003', ceng: 1, join: 0 });
const room3 = String(last(A, 782)?.d?.roomId ?? '');
await B.send(783, { mapId: 'fmj1003', roomId: room3, pwd: '' });
ck('783 自由加入 code=0', code(B, 783) === 0);
clearAll();
await A.send(791, { mapId: 'fmj1003', roomId: room3, playerId: p2.id });
ck('791 踢人 code=0', code(A, 791) === 0);
ck('791 被踢者收 308', !!last(B, 308));
ck('791 踢人后房内 1 人', Number(last(A, 303)?.d?.playersNum ?? -1) === 1);

// 17b) 伙伴入队/切换/离队全链：建一张 fxlc1001 房（partnerLvRequest=1，hero Lv1 达标）
clearAll();
await A.send(782, { mapId: 'fxlc1001', ceng: 0, join: 0 });
const room4 = String(last(A, 782)?.d?.roomId ?? '');
ck('17b 建房 roomId 非空', !!room4);
clearAll();
await A.send(327, null);
const pr4 = last(A, 327);
ck('17b 327 players 1 个伙伴', (pr4?.d?.players ?? []).length === (mateId ? 1 : 0));
ck('17b 327 伙伴 id = 同账号其他角色', !mateId || String((pr4?.d?.players ?? [])[0]?.playerMsg?.id ?? '') === mateId);
ck('17b 327 伙伴带真实 playerMsg.zhanli/equiplv', (pr4?.d?.players ?? []).every((v) => Number(v.playerMsg?.zhanli) > 0 && v.playerMsg?.equiplv !== undefined));
clearAll();
await A.send(328, { strValue: mateId, intValue: 2 });
ck('17b 328 入队 code=0', code(A, 328) === 0);
const a303r = last(A, 303);
ck('17b 328 入队后 ginfoList 含 isrobot=1 组', (a303r?.d?.ginfoList ?? []).some((g) => String(g.gid) === mateId && Number(g.isrobot) === 1));
await A.send(200, { it: 1 });
const ys2 = last(A, 200);
ck('17b 200 房内佣兵只回 1 条', (ys2?.d?.skillSetInfo ?? []).length === 1);
ck('17b 200 skillIdx = 328 写入的 2', Number((ys2?.d?.skillSetInfo ?? [])[0]?.skillIdx ?? -1) === 2);
await A.send(334, { strValue: mateId, intValue: 1 });
ck('17b 334 切换方案 code=0', code(A, 334) === 0);
await A.send(200, { it: 1 });
ck('17b 334 后 skillIdx 回到 1', Number((last(A, 200)?.d?.skillSetInfo ?? [])[0]?.skillIdx ?? -1) === 1);
clearAll();
await A.send(329, { str: mateId });
ck('17b 329 离队 code=0', code(A, 329) === 0);
ck('17b 329 后佣兵出列（剩 A 一组）', (last(A, 303)?.d?.ginfoList ?? []).length === 1 && !(last(A, 303)?.d?.ginfoList ?? []).some((g) => String(g.gid) === mateId));

// 18) 未登录连接全程静默
ck('C 全程未收到 303 房间推送', C.hits(303).length === 0);
ck('C 全程未收到 786 申请红点', C.hits(786).length === 0);
ck('C 全程未收到 797 开始推送', C.hits(797).length === 0);

// 19) 收尾：把本轮建的房与木桩队伍清掉，便于同一服务进程反复跑
for (const r of await roomsOfMine()) await A.send(791, { mapId: String(r.mapId), roomId: String(r.roomId) });
if (mateId) await A.send(1074, { strValue: mateId });

const pass = checks.filter(([, v]) => v).length;
for (const [n, v] of checks) console.log((v ? '  ok ' : 'FAIL ') + n);
console.log('e2e ' + pass + '/' + checks.length);
console.log(pass === checks.length ? 'PASS fuben-room' : 'FAIL fuben-room');
process.exit(pass === checks.length ? 0 : 1);
