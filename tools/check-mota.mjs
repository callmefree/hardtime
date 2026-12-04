// tools/check-mota.mjs - 第 83 轮：纷争魔塔（HOT 表 GuildMoTa 家族）端到端验证
// 用法：
//   node tools/check-mota.mjs --unit          纯逻辑单测 server/src/modules/shared/guild/mota.ts（不起服务）
//   PROTO_DIR=hot PORT=9100 node tools/check-mota.mjs
// 断言依据（都是 client-hot bundle 里抠出来的消费者）：
//   GuildMoTaItem.setData  → 1401 的 phase 必须落在 GuildMoTaStage 枚举（0 sign /1 preMatch /2 mainMatch /3 rest /4 mainReady）
//   GuildMoTaItem.onShowDate→ closeTime 是「剩余毫秒」，且必须 < 30 分钟（e=30-closeTime/6e4 做进度）
//   GuildMoTaMainView      → 进场连发 1418/1426/1164/1420；showBroadcast 直接读 guildMoTaBroadcast.length（不判空）
//                            leftime 走 startTimer(秒)；onUpdateTargetPos 读 intValue/intValue2 当坐标
//   GuildMoTaManager       → dealMsg_1403 读 infoType==1 && players.length；updatePlayerPos(1426) 读 strValue/strValue2
//   GuildMoTaApplyDlg      → 1403{it:1} 的 players 按 3 个一组切页
//   GuildMoTaDataDlg       → 1424 的 guildHramRank
import WebSocket from 'ws';
import protobuf from 'protobufjs';
import { readFileSync } from 'node:fs';

const UNIT = process.argv.includes('--unit');

// ---- 纯逻辑单测 ----
if (UNIT) {
  const M = await import('../server/src/modules/shared/guild/mota.ts');
  const checks = [];
  const ck = (n, c) => checks.push([n, !!c]);
  const vp = (id, name, lv, vocation) => ({ playerMsg: { id, name, lv, vocation: vocation ?? 1, sex: 1, serverId: '1' } });
  const guild = { id: 'g-unit', name: '魔塔公会', members: [{ id: 'u1', name: '会长', rank: 1 }, { id: 'u2', name: '成员', rank: 4 }] };
  const P = (id, name) => ({ id, name, lv: 30, vocation: 1, guild });
  const p1 = P('u1', '会长');
  const p2 = P('u2', '成员');
  const views = [vp('u1', '会长', 30, 1), vp('u2', '成员', 28, 2)];
  const peers = [
    { player: { id: 'u1', name: '会长', lv: 30, vocation: 1 }, x: 10, y: 20 },
    { player: { id: 'u2', name: '成员', lv: 28, vocation: 2 }, x: 30, y: 40 },
  ];

  // 配置表
  ck('motaRow.mapId = fzmt001', M.motaRow().mapId === 'fzmt001');
  ck('motaRow 三层图都没配漏', [M.motaRow().firstFloorMap, M.motaRow().secondFloorMap, M.motaRow().threeFloorMap].every((s) => s.length > 0));
  ck('motaConstInt guildBattlePlayers=5', M.motaConstInt('guildBattlePlayers', 0) === 5);
  ck('motaConstInt moTaReadyTime=180000', M.motaConstInt('moTaReadyTime', 0) === 180000);
  ck('motaPoint firstFloorRandomBirth[0] = 62,42', M.motaPoint('firstFloorRandomBirth', 0).join(',') === '62,42');
  ck('motaBossRowsOf(fzmtzs_001) 至少 1 个 Boss', M.motaBossRowsOf('fzmtzs_001').length >= 1);
  ck('motaBossRowsOf(fzmtzs_001)[0] 名字含「BOSS」', /BOSS|boss/.test(String(M.motaBossRowsOf('fzmtzs_001')[0]?.name ?? '')));
  ck('motaBossRowsOf(fzmtzs_002) 至少 2 个 Boss', M.motaBossRowsOf('fzmtzs_002').length >= 2);
  ck('motaCollectRows 一层至少 4 个资源点', M.motaCollectRows().filter((c) => c.layer === 1).length >= 4);
  ck('isMoTaMap 认 fzmtzs_002、不认 map1', M.isMoTaMap('fzmtzs_002') === true && M.isMoTaMap('map1') === false);
  ck('motaFloorMap(2)=fzmtzs_002 / motaFloorMap(9)=fzmtzs_003', M.motaFloorMap(2) === 'fzmtzs_002' && M.motaFloorMap(9) === 'fzmtzs_003');

  // 状态机
  M.motaReset();
  const st = M.motaStateOf(p1);
  ck('motaStateOf 默认 phase=sign(0)', st.phase === M.MOTA_SIGN);
  ck('motaStateOf 默认无报名、ceng=1', st.signPlayers.length === 0 && st.guildSign === false && st.ceng === 1);
  ck('motaStateOf 无公会返回 null', M.motaStateOf({ id: 'x' }) === null && M.motaStateOf(null) === null);
  ck('motaEmptyState guildId 为空且 phase 合法', M.motaEmptyState().guildId === '' && M.motaEmptyState().phase === M.MOTA_SIGN);

  // 报名规则
  ck('未做公会报名时玩家报名失败', M.motaSign(p2, st, false) === false);
  ck('公会报名成功且自己入列 +100 分', M.motaSign(p1, st, true) === true && st.guildSign === true && st.signPlayers.includes('u1') && st.guildScore === 100);
  ck('重复公会报名失败', M.motaSign(p1, st, true) === false);
  ck('公会报名后玩家报名成功', M.motaSign(p2, st, false) === true && st.signPlayers.includes('u2') && st.guildScore === 200);
  ck('重复玩家报名失败', M.motaSign(p2, st, false) === false);
  const stMatch = M.motaEmptyState();
  stMatch.phase = M.MOTA_MATCH;
  ck('正赛期不接受报名', M.motaSign(p1, stMatch, true) === false && M.motaSign(p1, stMatch, false) === false);
  ck('正赛期 motaIsInGame 按报名名单', (() => { const s = M.motaEmptyState(); s.phase = M.MOTA_MATCH; s.signPlayers.push('u1'); return M.motaIsInGame(s, 'u1') === true && M.motaIsInGame(s, 'u2') === false; })());

  // 阶段推进
  M.motaReset();
  const stT = M.motaStateOf(p1);
  const seen = [];
  for (let i = 0; i < 6; i++) { stT.phaseEndsAt = Date.now() - 1; M.motaTick(stT); seen.push(stT.phase); }
  ck('motaTick 顺序 PRE→READY→MATCH→REST→SIGN→PRE', seen.join(',') === [1, 4, 2, 3, 0, 1].join(','));
  ck('motaTick 返回是否变化', (() => { const s = M.motaEmptyState(); s.phaseEndsAt = Date.now() + 60000; return M.motaTick(s) === false; })());
  const stC = M.motaEmptyState();
  stC.phase = M.MOTA_MATCH; stC.phaseEndsAt = Date.now() - 1;
  M.motaTick(stC);
  ck('离开正赛：matchCount+1 且 ceng 1→2', stC.matchCount === 1 && stC.ceng === 2);
  const stC3 = M.motaEmptyState();
  stC3.phase = M.MOTA_MATCH; stC3.ceng = 3; stC3.phaseEndsAt = Date.now() - 1;
  M.motaTick(stC3);
  ck('三层打完 ceng 回 1（循环）', stC3.ceng === 1);
  const stNew = M.motaEmptyState();
  stNew.phase = M.MOTA_REST; stNew.phaseEndsAt = Date.now() - 1; stNew.guildSign = true; stNew.signPlayers.push('u1');
  M.motaTick(stNew);
  ck('回到报名期会清空报名', stNew.phase === M.MOTA_SIGN && stNew.guildSign === false && stNew.signPlayers.length === 0);

  // 1401 载荷
  M.motaReset();
  const st4 = M.motaStateOf(p1);
  M.motaSign(p1, st4, true);
  M.motaSign(p2, st4, false);
  const act = M.motaActivityPayload(p1, st4, 2);
  ck('1401 phase 是数字且在 0..4', typeof act.phase === 'number' && act.phase >= 0 && act.phase <= 4);
  ck('1401 closeTime 是剩余毫秒字符串且 < 30 分钟', Number(act.closeTime) > 0 && Number(act.closeTime) <= 30 * 60 * 1000);
  ck('1401 isGuildSignUp/signUpCount/isPlayerSignUp 与实际一致', act.isGuildSignUp === 1 && act.signUpCount === 2 && act.isPlayerSignUp === 1);
  ck('1401 guildRank 是 1..8 的字符串', /^[1-8]$/.test(String(act.guildRank)));
  ck('1401 activeMembers/isJinJi 有值', Number(act.activeMembers) === 2 && Number(act.isJinJi) === 1);
  ck('1401 未报名者 isPlayerSignUp=0', M.motaActivityPayload({ id: 'zz' }, st4, 2).isPlayerSignUp === 0);

  // 1403 载荷
  const info = M.motaPlayerInfoPayload(p1, st4, views, 1);
  ck('1403 players 非空且带 playerMsg', info.players.length === 2 && !!info.players[0].playerMsg);
  ck('1403 infoType 回显 1', info.infoType === 1);
  ck('1403 bonusBeilv 三条且 strValue/intValue 都有', info.bonusBeilv.length === 3 && info.bonusBeilv.every((b) => typeof b.strValue === 'string' && typeof b.intValue === 'number'));
  ck('1403 rankInfo 与报名名单同长', info.rankInfo.length === st4.signPlayers.length);

  // 1418 载荷
  const boss = M.motaBossPayload(p1, st4, peers);
  ck('1418 bossInfo 非空且坐标是数字', boss.bossInfo.length >= 1 && boss.bossInfo.every((b) => Number.isFinite(b.x) && Number.isFinite(b.y)));
  ck('1418 ResInfo 是数组且元素带坐标', Array.isArray(boss.ResInfo) && boss.ResInfo.every((r) => Number.isFinite(r.x) && Number.isFinite(r.y)));
  ck('1418 leftime 是剩余秒字符串', /^\d+$/.test(String(boss.leftime)));
  ck('1418 moTaCeng 在 1..3', boss.moTaCeng >= 1 && boss.moTaCeng <= 3);
  ck('1418 playerInfo 与 peers 同长', boss.playerInfo.length === peers.length);
  ck('1418 guildMoTaHarmList 每个 Boss 一条且带 guildHarm', boss.guildMoTaHarmList.length === boss.bossInfo.length && boss.guildMoTaHarmList.every((h) => (h.guildHarmInfo ?? []).length >= 1 && typeof h.guildHarmInfo[0].guildId === 'string'));
  ck('1418 guildPlayerHarmInfo 覆盖报名玩家', (boss.guildMoTaHarmList[0].guildHarmInfo[0].guildPlayerHarmInfo ?? []).length === st4.signPlayers.length);

  // 1420 载荷（客户端不判空）
  const bc0 = M.motaBroadcastPayload(p1, st4, peers);
  ck('1420 报名期也返回数组（可能为空）', Array.isArray(bc0.guildMoTaBroadcast));
  const stReady = M.motaEmptyState(); stReady.phase = M.MOTA_READY;
  ck('1420 准备期带 type=1 倒计时条目', (M.motaBroadcastPayload(p1, stReady, peers).guildMoTaBroadcast ?? []).some((x) => x.type === 1));
  const stMatch2 = M.motaEmptyState(); stMatch2.phase = M.MOTA_MATCH;
  ck('1420 正赛期带 type=2 战局条目', (M.motaBroadcastPayload(p1, stMatch2, peers).guildMoTaBroadcast ?? []).some((x) => x.type === 2));

  // 1422 / 1424 / 1426 / 1427 / 1164
  const team = M.motaTeamPayload(p1, views);
  ck('1422 一车最多 5 人且 teamGroup 与 views 对齐', team.players.length === 1 && team.players[0].teamGroup.length === 2);
  ck('1422 leaderId 是自己', team.leaderId === 'u1');
  const settle = M.motaSettlePayload(p1, st4, views);
  ck('1424 guildHramRank 与名册同长且名次连续', settle.guildHramRank.length === 2 && settle.guildHramRank.map((r) => r.rank).join(',') === '1,2');
  ck('1424 分数降序且前三名分数字段自洽', settle.guildHramRank[0].score >= settle.guildHramRank[1].score && settle.playerScoreFirst >= settle.playerScoreSecond);
  ck('1424 curCeng 与状态一致', settle.curCeng === st4.ceng && settle.guildHramRank.every((r) => r.ceng === st4.ceng));
  const pos = M.motaPosPayload(12.7, 34.2);
  ck('1426 坐标是 strValue/strValue2 字符串', pos.strValue === '12' && pos.strValue2 === '34');
  const tgt = M.motaTargetPayload(56.9, 78.1, 'u2');
  ck('1427 坐标是 intValue/intValue2 数字且带 strValue', tgt.intValue === 56 && tgt.intValue2 === 78 && tgt.strValue === 'u2');
  const kr = M.motaKillRankPayload(st4, peers);
  ck('1164 rankInfo 与 peers 同长且 killCount 是数字', kr.rankInfo.length === 2 && kr.rankInfo.every((r) => typeof r.killCount === 'number'));

  const pass = checks.filter(([, v]) => v).length;
  for (const [n, v] of checks) console.log((v ? '  ok ' : 'FAIL ') + n);
  console.log('unit ' + pass + '/' + checks.length);
  console.log(pass === checks.length ? 'PASS mota-unit' : 'FAIL mota-unit');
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
if (!p1 || !p2) { console.log('FAIL mota (missing test1/test2 in ' + WORLD + ')'); process.exit(1); }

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

function client(tag) {
  const ws = new WebSocket('ws://' + HOST + ':' + PORT);
  let seq = 700; let netError = false;
  const got = [];
  let resolveOpen; const opened = new Promise((r) => { resolveOpen = r; });
  ws.on('open', () => resolveOpen());
  ws.on('error', () => { netError = true; resolveOpen(); });
  ws.on('message', (raw) => {
    const b = Buffer.from(raw);
    const len = b.readInt32LE(0); const id = b.readUInt16LE(6);
    const uuid = b.readUInt16LE(8); const code = b.readInt32LE(10);
    let d = null;
    // 空 repeated 的响应正文可以是 0 字节（如 1420 无广播时），有 resp 类型就解，别用 len>0 挡
    if (msgmap.resp[String(id)] && b.length >= 14) { try { d = dec(id, b.subarray(14)); } catch (e) { d = null; } }
    got.push({ id, uuid, code, len, d });
  });
  const send = async (id, o) => { ws.send(frame(id, seq++, enc(id, o))); await sleep(300); };
  const clear = () => { got.length = 0; };
  const hits = (mid) => got.filter((x) => x.id === mid);
  const resps = (mid) => hits(mid).filter((x) => x.d !== null);
  const pushes = (mid) => hits(mid).filter((x) => x.uuid === 0 && x.d !== null);
  return { tag, ws, send, clear, hits, resps, pushes, got, opened, netError: () => netError };
}
const login = async (c, accId, roleId) => { await c.send(1, { accId }); await c.send(3, { str: roleId }); };

const A = client('A'), B = client('B'), C = client('C');
await Promise.all([A.opened, B.opened, C.opened]);
if (A.netError() || B.netError() || C.netError()) { console.log('FAIL mota (ws connect error ' + HOST + ':' + PORT + ')'); process.exit(1); }

const checks = []; const ck = (n, c) => checks.push([n, !!c]);
const last = (c, mid) => { const h = c.resps(mid); return h.length ? h[h.length - 1] : null; };
// 负载下 1402 的成功分支要 consume/广播/save 后才回包（实测 510ms），固定 300ms 会读不到首帧。
const waitNew = async (c, mid, ms = 3000) => {
  const n = c.hits(mid).length; const t0 = Date.now();
  while (Date.now() - t0 < ms) { if (c.hits(mid).length > n) return true; await sleep(50); }
  return false;
};
const clearAll = () => { A.clear(); B.clear(); C.clear(); };

// 0) 前置：清掉 world 里可能残留的公会（保证从「无公会」起步）
const leaveAny = async (c) => { await c.send(233, null); if (last(c, 233)?.d?.guildId) { await c.send(248, null); await sleep(350); } };
await login(A, 'test1', p1.id);
await login(B, 'test2', p2.id);
await leaveAny(A);
await leaveAny(B);
await sleep(300);

// 1) A 建会（237）+ B 申请（232）+ A 审批（251）
clearAll();
await A.send(237, { strValue: '魔塔公会', strValue2: '纷争魔塔测试' });
await waitNew(A, 233); // 建会要 world.save + 竞技场榜同步，实测可超 320ms
const gid = String(last(A, 233)?.d?.guildId ?? '');
ck('前置：A 建会成功（gid 非空）', !!gid);
await B.send(232, { strValue: gid, intValue: 1 });
await A.send(251, { id: 0, strs: [p2.id] });
await sleep(400);
await B.send(233, null);
ck('前置：B 入会后 233 的 count>=2', Number(last(B, 233)?.d?.count ?? 0) >= 2);

// 2) 1401 活动信息基线（报名期、未报名）
clearAll();
await A.send(1401, { str: gid });
const act0 = last(A, 1401)?.d ?? {};
ck('1401 code=0', Number(last(A, 1401)?.code ?? -1) === 0);
ck('1401 phase 落在 GuildMoTaStage 0..4', Number(act0.phase ?? -1) >= 0 && Number(act0.phase ?? -1) <= 4);
ck('1401 closeTime 是剩余毫秒（0 < x <= 30 分钟）', Number(act0.closeTime ?? 0) > 0 && Number(act0.closeTime ?? 0) <= 30 * 60 * 1000);
ck('1401 guildRank 是 1..8 的字符串', /^[1-8]$/.test(String(act0.guildRank ?? '')));
ck('1401 基线未报名（isGuildSignUp=0 / signUpCount=0）', Number(act0.isGuildSignUp ?? -1) === 0 && Number(act0.signUpCount ?? -1) === 0);
ck('1401 activeMembers >= 2', Number(act0.activeMembers ?? 0) >= 2);

// 3) 1402{it:0} 公会报名 → B 收 1401 扇出（跨连接）
clearAll();
await A.send(1402, { it: 0 });
await waitNew(A, 1402);
const sign0 = last(A, 1402)?.d ?? {};
ck('1402{it:0} code=0', Number(last(A, 1402)?.code ?? -1) === 0);
ck('1402 公会报名后 isGuildSignUp=1 / signUpCount=1', Number(sign0.isGuildSignUp ?? -1) === 1 && Number(sign0.signUpCount ?? -1) === 1);
ck('1402 isPlayerSignUp=1（会长自己入列）', Number(sign0.isPlayerSignUp ?? -1) === 1);
ck('1402 closeTime 是剩余毫秒字符串', Number(sign0.closeTime ?? 0) > 0);
await sleep(300);
const bAct = B.pushes(1401);
ck('1402 后 B 收到 1401 扇出（跨连接）', bAct.length >= 1);
ck('扇出的 1401 里 isGuildSignUp=1', bAct.some((f) => Number(f.d?.isGuildSignUp ?? -1) === 1));

// 4) B 玩家报名 + B 不能代替会长做公会报名
clearAll();
await B.send(1402, { it: 1 });
await waitNew(B, 1402);
ck('1402{it:1} B 报名 code=0 且 signUpCount=2', Number(last(B, 1402)?.code ?? -1) === 0 && Number(last(B, 1402)?.d?.signUpCount ?? -1) === 2);
clearAll();
await B.send(1402, { it: 0 });
await waitNew(B, 1402);
ck('1402{it:0} 非会长 -> code=-1', Number(last(B, 1402)?.code ?? 0) === -1);
clearAll();
await B.send(1402, { it: 1 });
await waitNew(B, 1402);
ck('1402{it:1} 重复报名 -> code=-1', Number(last(B, 1402)?.code ?? 0) === -1);
clearAll();
await A.send(1401, { str: gid });
ck('1401 刷新后 signUpCount=2 且 isPlayerSignUp=1', Number(last(A, 1401)?.d?.signUpCount ?? -1) === 2 && Number(last(A, 1401)?.d?.isPlayerSignUp ?? -1) === 1);

// 5) 1403 申请列表（infoType=1 才有 players）/ 关闭（infoType=0）
clearAll();
await A.send(1403, { it: 1 });
const info = last(A, 1403)?.d ?? {};
ck('1403{it:1} code=0 且 players>=2', Number(last(A, 1403)?.code ?? -1) === 0 && (info.players ?? []).length >= 2);
ck('1403 players 带 playerMsg（ViewPlayer）', (info.players ?? []).every((v) => !!v.playerMsg));
ck('1403 infoType=1', Number(info.infoType ?? 0) === 1);
ck('1403 bonusBeilv 三条带 strValue', (info.bonusBeilv ?? []).length === 3 && (info.bonusBeilv ?? []).every((b) => String(b.strValue ?? '').length > 0));
clearAll();
await A.send(1403, { it: 0 });
ck('1403{it:0} 关闭面板 players 为空', Number(last(A, 1403)?.code ?? -1) === 0 && (last(A, 1403)?.d?.players ?? []).length === 0);

// 6) 1418 战场信息
clearAll();
await A.send(1418, null);
const boss = last(A, 1418)?.d ?? {};
ck('1418 code=0 且 bossInfo 非空', Number(last(A, 1418)?.code ?? -1) === 0 && (boss.bossInfo ?? []).length >= 1);
ck('1418 bossInfo 带 id/monsterName/坐标', (boss.bossInfo ?? []).every((b) => String(b.id ?? '').length > 0 && String(b.monsterName ?? '').length > 0 && Number.isFinite(Number(b.x)) && Number.isFinite(Number(b.y))));
ck('1418 ResInfo 是数组且带坐标', Array.isArray(boss.ResInfo) && (boss.ResInfo ?? []).every((r) => Number.isFinite(Number(r.x)) && Number.isFinite(Number(r.y))));
ck('1418 leftime 是剩余秒字符串（客户端 startTimer 秒）', /^\d+$/.test(String(boss.leftime ?? '')));
ck('1418 moTaCeng 在 1..3', Number(boss.moTaCeng ?? 0) >= 1 && Number(boss.moTaCeng ?? 0) <= 3);
ck('1418 playerInfo 含 A 与 B（跨连接）', (boss.playerInfo ?? []).some((x) => String(x.playerId) === String(p1.id)) && (boss.playerInfo ?? []).some((x) => String(x.playerId) === String(p2.id)));
ck('1418 guildMoTaHarmList 每个 Boss 一条', (boss.guildMoTaHarmList ?? []).length === (boss.bossInfo ?? []).length);
ck('1418 guildHarmInfo 带 guildId 与玩家伤害', (() => { const h = (boss.guildMoTaHarmList ?? [])[0]?.guildHarmInfo?.[0]; return !!h && String(h.guildId ?? '').length > 0 && (h.guildPlayerHarmInfo ?? []).length >= 2; })());

// 7) 1420 广播（客户端直接读 .length → 必须数组）
clearAll();
await A.send(1420, null);
const bc = last(A, 1420)?.d ?? {};
ck('1420 code=0 且 guildMoTaBroadcast 是数组', Number(last(A, 1420)?.code ?? -1) === 0 && Array.isArray(bc.guildMoTaBroadcast));
ck('1420 每条广播都有 type', (bc.guildMoTaBroadcast ?? []).every((x) => Number.isFinite(Number(x.type))));

// 8) 1422 队伍查看 / 1424 公会榜
clearAll();
await A.send(1422, { str: 'fzmt001' });
const team = last(A, 1422)?.d ?? {};
ck('1422 code=0 且 players 是数组', Number(last(A, 1422)?.code ?? -1) === 0 && Array.isArray(team.players));
ck('1422 leaderId 是自己', String(team.leaderId ?? '') === String(p1.id));
clearAll();
await A.send(1424, null);
const settle = last(A, 1424)?.d ?? {};
ck('1424 code=0 且 guildHramRank>=2', Number(last(A, 1424)?.code ?? -1) === 0 && (settle.guildHramRank ?? []).length >= 2);
ck('1424 名次连续且分数降序', (settle.guildHramRank ?? []).map((r) => Number(r.rank)).join(',') === (settle.guildHramRank ?? []).map((r, i) => i + 1).join(',') && Number((settle.guildHramRank ?? [])[0]?.score ?? 0) >= Number((settle.guildHramRank ?? [])[1]?.score ?? 0));
ck('1424 curCeng 与 1418 moTaCeng 一致', Number(settle.curCeng ?? 0) === Number(boss.moTaCeng ?? -1));

// 9) 1426 我的坐标 / 1427 目标追踪（A 追 B）
clearAll();
await A.send(1426, null);
const posA = last(A, 1426)?.d ?? {};
ck('1426 回 strValue/strValue2 坐标字符串', /^-?\d+$/.test(String(posA.strValue ?? '')) && /^-?\d+$/.test(String(posA.strValue2 ?? '')));
clearAll();
await B.send(1426, null);
const posB = last(B, 1426)?.d ?? {};
clearAll();
await A.send(1427, { intValue: 1, strValue: p2.id });
const tgt = last(A, 1427)?.d ?? {};
ck('1427 code=0 且 intValue/intValue2 是数字', Number(last(A, 1427)?.code ?? -1) === 0 && Number.isFinite(Number(tgt.intValue)) && Number.isFinite(Number(tgt.intValue2)));
ck('1427 目标坐标 = B 的 1426 坐标', String(tgt.intValue) === String(posB.strValue) && String(tgt.intValue2) === String(posB.strValue2));
ck('1427 回显 strValue 为追踪目标 id', String(tgt.strValue ?? '') === String(p2.id));

// 10) 1164 击杀榜
clearAll();
await A.send(1164, null);
const kr = last(A, 1164)?.d ?? {};
ck('1164 code=0 且 rankInfo 覆盖 A/B', Number(last(A, 1164)?.code ?? -1) === 0 && (kr.rankInfo ?? []).length >= 2 && (kr.rankInfo ?? []).every((r) => typeof r.killCount === 'number'));

// 11) 未登录连接：不能崩，必须回结构合法载荷
clearAll();
await C.send(1401, { str: 'nope' });
ck('C（未登录）1401 code=0 且 guildRank 合法', Number(last(C, 1401)?.code ?? -1) === 0 && /^[1-8]$/.test(String(last(C, 1401)?.d?.guildRank ?? '')));
clearAll();
await C.send(1418, null);
ck('C（未登录）1418 code=0 且 bossInfo 仍是数组', Number(last(C, 1418)?.code ?? -1) === 0 && Array.isArray(last(C, 1418)?.d?.bossInfo));
clearAll();
await C.send(1420, null);
// 空 repeated 字段在 props 里不落键（客户端生成代码默认 []），这里只要求帧可解码且 code=0
ck('C（未登录）1420 code=0 且帧可解码', Number(last(C, 1420)?.code ?? -1) === 0 && last(C, 1420)?.d !== null);
ck('C 全程未收到 1401 推送', C.pushes(1401).length === 0);

// 12) 收尾：拉回「无公会」基线（会长直接 248 不会解散公会，先 243 踢 B）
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
console.log(pass === checks.length ? 'PASS mota' : 'FAIL mota');
A.ws.close(); B.ws.close(); C.ws.close();
process.exit(pass === checks.length ? 0 : 1);
