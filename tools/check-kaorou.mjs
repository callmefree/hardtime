// tools/check-kaorou.mjs - 第 97 轮：烤肉（KaoRou）二十号（1901/1902/1903/1905/1906/1907/1909/1910/1911/1912/1913/1914/1915/1916/1917/1918/1920/1921/1922/1923/1924）
//   node tools/check-kaorou.mjs --unit      纯逻辑单测 server/src/modules/misc/kaorou.ts（不起服务）
//   PROTO_DIR=hot PORT=9106 WORLD_FILE=... node tools/check-kaorou.mjs
// 断言依据（client-hot 里抠出来的消费者）：
//   KaoRouManager.initDatas     -> 1912 + 1901{str:myId} + 1920；S2C_1906 code 0 才关战场开结算
//   KaoRouMainDlg.refresh       -> 1912 + 1901{str:myId}；updateView 读 playerName.split(".")[1]（必须带点）
//   KaoRouFormationDlg          -> 1903 取 Partners 填伙伴列表；1902 存队伍；1907/1909/1915 出征
//   KaoRouFriendDlg.refresh     -> 1905{intValue:页签, intValue2:页码, intValue3:列表类型, strValue:'0'}
//   KaoRouRiZhiDlg.initView     -> 1910；回放 1918{str:logId}
//   KaoRouBagDlg                -> 1912 列表 + 1913 一键入包（无 resp，只回空 ack）
//   KaoRouBuyTLDlg              -> 1922 已买次数 + 1923{str:货币道具 id}
//   KaoRouHarvestDlg            -> 1911 随从队伍 / 1917 预览 / 1916 领取 / 1914 踢人
import WebSocket from 'ws';
import protobuf from 'protobufjs';
import { readFileSync } from 'node:fs';

const UNIT = process.argv.includes('--unit');

if (UNIT) {
  const M = await import('../server/src/modules/misc/kaorou.ts');
  const R = await import('../server/src/modules/shared/room/rooms.ts');
  const checks = [];
  const ck = (n, c) => checks.push([n, !!c]);
  // batch62：伙伴池 = 同一账号其他真实角色（index.ts 注入世界态）；单测注入 3 个角色夹具。
  const alt = (id) => ({ id, accountId: 'accA', name: id, lv: 80, race: 1, vocation: 1, sex: 1, exp: 0, mapId: 'cczdz1001', mapX: 0, mapY: 0, money: 0, gold: 0, createdAt: 0, items: [], tasks: [], acceptable: [], doneTasks: [], skills: [], cards: [], mounts: [], guild: null });
  R.setPartnerPoolProvider(() => [alt('alt-1'), alt('alt-2'), alt('alt-3')]);
  const mk = (id, lv = 80, items = []) => ({
    id, accountId: id, name: id, lv, race: 1, vocation: 1, sex: 1, exp: 0,
    mapId: 'cczdz1001', mapX: 0, mapY: 0, money: 0, gold: 0, createdAt: 0,
    items: items.map((pair, i) => ({ uuid: pair[0] + '-' + i, tempId: pair[0], count: pair[1], bag: 0, slot: i })),
    tasks: [], acceptable: [], doneTasks: [], skills: [], cards: [], mounts: [], guild: null,
  });
  const cnt = (p) => (tempId) => (p.items ?? []).filter((i) => i.tempId === tempId).reduce((n, i) => n + (i.count ?? 0), 0);

  // 1) 常数与配置表
  ck('KR_MAP = kr4001', M.KR_MAP === 'kr4001');
  ck('KR_SPOTS = 3 / KR_PAGE = 10', M.KR_SPOTS === 3 && M.KR_PAGE === 10);
  ck('KR_COLLECT_MS = 30 分钟', M.KR_COLLECT_MS === 1800000);
  ck('grillMeatUnlockLv = 25', M.krUnlockLv() === 25 && M.krConstInt('grillMeatUnlockLv', 0) === 25);
  ck('teamMemberLimit = 4', M.krConstInt('teamMemberLimit', 0) === 4);
  ck('staminaLimit = 100', M.krStaminaLimit() === 100);
  ck('tiLiBuycishu = 10 / tiLiBuyhuifu = 10', M.krConstInt('tiLiBuycishu', 0) === 10 && M.krConstInt('tiLiBuyhuifu', 0) === 10);
  ck('battleDrop = 10', M.krConstInt('battleDrop', 0) === 10);
  ck('shouYiRate = 0.2', M.krConst('shouYiRate') === '0.2');
  ck('tiLiBuywupin = 10201;10003', M.krConst('tiLiBuywupin') === '10201;10003');
  ck('krConstInt 缺省回退', M.krConstInt('no-such-key', 7) === 7);

  // 2) 烤位
  M.krReset();
  const sp = M.krSpots();
  ck('krSpots 3 个烤位', sp.length === 3);
  ck('烤位 id = kr4001-1/2/3', sp.map((s) => s.spotId).join(',') === 'kr4001-1,kr4001-2,kr4001-3');
  ck('烤位 meatType = 1/2/3（大/中/小肉）', sp.map((s) => s.meatType).join(',') === '1,2,3');
  ck('krSpotOf 按 id 取', M.krSpotOf('kr4001-2')?.idx === 1);
  ck('krMeatTypeOfSpot(kr4001-3) = 3', M.krMeatTypeOfSpot('kr4001-3') === 3);
  ck('krSpotOfPlayer 未占位 = undefined', M.krSpotOfPlayer('nobody') === undefined);

  // 3) 队伍与驻战
  const p1 = mk('u1');
  const team = M.krTeamOf(p1);
  ck('默认队伍 3 人（自己 + 两个佣兵）', team.length === 3 && team[0].playerId === 'u1');
  ck('默认队伍成员都是合法 id', team.every((m) => m.playerId.length > 0));
  ck('krSetTeam 去重 + 上限 4', M.krSetTeam(p1, [team[0], team[1], team[1], { playerId: 'x1', skillIdx: 2 }, { playerId: 'x2' }, { playerId: 'x3' }]) === true && p1.kaorou.team.length === 4);
  ck('krSetTeam 保留 skillIdx', p1.kaorou.team.some((m) => m.playerId === 'x1' && m.skillIdx === 2));
  ck('krSetTeam 空数组被拒', M.krSetTeam(mk('u2'), []) === false);
  const def = M.krDefenseOf(mk('u3'));
  ck('默认驻战 2 人', def.length === 2 && def.every((m) => m.playerId.length > 0));
  ck('krSetDefense 保存', (() => { const p = mk('u4'); return M.krSetDefense(p, [{ playerId: 'rb-tf-1', skillIdx: 1 }]) === true && p.kaorou.defense.length === 1; })());

  // 4) 体力
  const pS = mk('u5');
  ck('新玩家体力 = 上限 100', M.krStamina(pS) === 100);
  pS.kaorou.stamina = 50;
  pS.kaorou.stamAt = Date.now() - 2 * 60 * 60 * 1000;
  ck('2 小时恢复 4 点（每 30 分钟 1 点）', M.krStamina(pS) === 54);
  pS.kaorou.stamina = 99;
  pS.kaorou.stamAt = Date.now() - 10 * 60 * 60 * 1000;
  ck('恢复到上限就停', M.krStamina(pS) === 100);

  // 5) 出征 / 战报
  M.krReset();
  const pC = mk('u6');
  const ct = M.krTeamOf(pC);
  const r1 = M.krChallenge(pC, { id: '', type: 1, yingDiId: '', team: ct }, [pC], false);
  ck('出征成功', r1.ok === true);
  ck('出征扣 1 点体力', pC.kaorou.stamina === 99);
  ck('三个伙伴 vs 两个驻战 -> 必胜', r1.won === true);
  ck('logId 以 krlg 开头', typeof r1.logId === 'string' && r1.logId.startsWith('krlg'));
  ck('占位到 kr4001-* 烤位', String(r1.spotId).startsWith('kr4001-'));
  ck('赢下来有收益', (r1.gained ?? []).length >= 1);
  ck('local=false 有排名载荷', !!r1.rankPayload && Array.isArray(r1.rankPayload.crossArenaRankPlayer));
  ck('排名载荷带 logId 与 teamId', r1.rankPayload.logId === r1.logId && r1.rankPayload.teamId === Number(String(r1.spotId).split('-')[1]) - 1);
  const r2 = M.krChallenge(mk('u7'), { id: '', type: 1, yingDiId: '', team: [] }, [pC], true);
  ck('local=true 时 rankPayload = null', r2.ok === true && r2.rankPayload === null);
  const fight = M.krFightPayload(pC, r1.logId);
  ck('1906 回放载荷 id = logId', !!fight && fight.id === r1.logId);
  ck('1906 回放 res = 1（赢）', !!fight && fight.res === 1);
  ck('1906 回放 timestamp 是秒字符串', !!fight && typeof fight.timestamp === 'string' && Number(fight.timestamp) > 1600000000);
  ck('1906 未知 logId = null', M.krFightPayload(pC, 'krlg-nope') === null);
  const logs = M.krLogPayload(pC);
  ck('1910 战报列表非空', logs.singleLog.length >= 1);
  ck('1910 最新一条是本次', logs.singleLog[0].id === r1.logId);
  // 第 256 轮：1908 战斗日志（combatlog 内核 v0 的第三个消费方）
  const cl = M.krCombatLogOf(r1.logId);
  ck('1908 krCombatLogOf 有 2 条时间线', !!cl && (cl.list ?? []).length === 2);
  ck('1908 第 0 条首帧 PLAYER(6)', Number((cl?.list?.[0]?.list ?? [])[0]?.type ?? -1) === 6);
  ck('1908 带 MOVE(points>=2) 与 SKILL(actors)', (cl?.list ?? []).every((e) => (e.list ?? []).some((f) => Number(f.type) === 1 && (f.move?.points ?? []).length >= 2))
    && (cl?.list ?? []).some((e) => (e.list ?? []).some((f) => Number(f.type) === 2 && (f.skill?.actors ?? []).length >= 1)));
  ck('1908 未知 logId = null', M.krCombatLogOf('krlg-nope') === null);
  const rp = M.krReplayRankOf(r1.logId);
  ck('1918 回放载荷 isHuiFang = 1 且带 logId', !!rp && rp.isHuiFang === 1 && rp.logId === r1.logId);
  ck('1918 未知 logId = null', M.krReplayRankOf('krlg-nope') === null);

  // 6) 采集结束 -> 领取 -> 背包 -> 入包
  const seat = M.krSpotOf(r1.spotId);
  ck('占位后 state = 2（采集中）', seat.state === 2);
  ck('采集未结束不能领', M.krClaim(pC, pC.id, [pC]).ok === false);
  ck('1920 采集未结束为空', M.krHarvestIds(pC).length === 0);
  seat.state = 3;
  seat.collectEnd = Date.now() - 1000;
  ck('采集结束 1920 有收益玩家', M.krHarvestIds(pC).length >= 1);
  ck('1917 预览有道具', M.krPreviewPayload(pC, pC.id, [pC]).items.length >= 1);
  const cl1 = M.krClaim(pC, pC.id, [pC]);
  ck('1916 领取成功', cl1.ok === true && cl1.gained.length >= 1);
  ck('重复领取被拒（claimed 防重）', M.krClaim(pC, pC.id, [pC]).ok === false);
  ck('1917 领完后预览为空', M.krPreviewPayload(pC, pC.id, [pC]).items.length === 0);
  const bag = M.krBagPayload(pC);
  ck('1912 背包有道具', bag.items.length >= 1);
  ck('1912 ItemInfo 字段齐（tempId/count/currIndexY/isRandomAttr）', bag.items.every((x) => typeof x.tempId === 'string' && typeof x.count === 'number' && typeof x.currIndexY === 'number' && x.isRandomAttr === 1));
  const taken = M.krTakeItems(pC);
  ck('1913 取走后返回列表非空', taken.length >= 1);
  ck('1913 取走后背包空', M.krBagPayload(pC).items.length === 0);

  // 7) 踢人
  ck('团长能踢队员', M.krKick(pC, ct[1].playerId) === true);
  ck('踢完队伍少一人', M.krSpotOf(r1.spotId).team.length === 2);
  ck('踢不存在的人被拒', M.krKick(pC, 'nobody') === false);
  ck('非团长不能踢', M.krKick(mk('u9'), ct[2].playerId) === false);

  // 8) 邻居列表
  M.krReset();
  const pA = mk('test1', 80), pB = mk('test2', 60), pLow = mk('low', 10);
  const nb = M.krNeighbors(pA, 0, 1, 1, [pA, pB, pLow]);
  ck('1905 邻居过滤等级不足（lv10 被剔）', nb.linJuInfo.length === 2);
  ck('1905 按战力降序（test1 在前）', nb.linJuInfo[0].id === 'test1');
  ck('1905 maxPage = 1', nb.maxPage === 1 && nb.isLeftPage === 0 && nb.isRightPage === 0);
  ck('1905 每项 serverId = s1', nb.linJuInfo.every((x) => x.serverId === 's1'));
  ck('1905 未占位 linJuState = 1', nb.linJuInfo.every((x) => x.linJuState === 1));
  ck('1905 页码越界被夹紧', M.krNeighbors(pA, 0, 99, 1, [pA, pB, pLow]).linJuInfo.length === 2);

  // 9) 主界面载荷
  M.krReset();
  const pI = mk('test1', 80);
  M.krTeamOf(pI);
  const info = M.krInfoPayload(pI, 'test1', [pI]);
  ck('1901 playerName 带点（客户端 split(".")[1]）', typeof info.playerName === 'string' && info.playerName.indexOf('.') > 0);
  ck('1901 state 三条（三个烤位）', info.state.length === 3);
  ck('1901 state 项是 {strValue,intValue,intValue2}', info.state.every((x) => typeof x.strValue === 'string' && typeof x.intValue === 'number' && typeof x.intValue2 === 'number'));
  ck('1901 viewPlayer 恒空（Skin 外观桶未接，行渲染会崩）', info.viewPlayer.length === 0);
  ck('1901 未占位 refMeatTime = -1', info.refMeatTime === '-1');
  ck('1901 未占位 collectEndTime = 0', info.collectEndTime === '0');
  ck('1901 stamina 是 number', typeof info.stamina === 'number');
  ck('1901 grillMeatState = 0（无烤位）', info.grillMeatState === 0);
  ck('1901 playerId 回显请求目标', info.playerId === 'test1');
  const infoNull = M.krInfoPayload(null, '', []);
  ck('1901 无登录也能回结构合法载荷', infoNull.state.length === 3 && infoNull.stamina === 0 && typeof infoNull.playerName === 'string');
  ck('1903 伙伴载荷 players 非空', M.krPartnerPayload().players.length >= 1);
  ck('1903 skillPrograms 与 players 同长', M.krPartnerPayload().skillPrograms.length === M.krPartnerPayload().players.length);
  ck('1911 随从队伍恒空（guishuPlayer.pifuId 会崩）', (M.krHarvestPayload().SuiCongTeamInfo ?? []).length === 0);

  // 10) 买体力
  const pBuy = mk('ubuy', 80, [['10201', 100]]);
  ck('1922 初始次数 0', M.krBuyInfo(pBuy).it === 0);
  const b1 = M.krBuy(pBuy, '10201', cnt(pBuy));
  ck('1923 首次购买成功', b1.ok === true && b1.cost.tempId === '10201' && b1.cost.count === 10);
  ck('1923 首次加 10 点体力', b1.add === 10);
  ck('1922 购买后次数 1', M.krBuyInfo(pBuy).it === 1);
  ck('1923 材料不足被拒', M.krBuy(mk('upoor', 80, [['10201', 3]]), '10201', cnt(mk('upoor', 80, [['10201', 3]]))).ok === false);
  const pCap = mk('ucap', 80, [['10201', 9999]]);
  for (let i = 0; i < 10; i++) M.krBuy(pCap, '10201', cnt(pCap));
  ck('1923 上限 10 次后拒绝', M.krBuy(pCap, '10201', cnt(pCap)).ok === false && M.krBuyInfo(pCap).it === 10);
  ck('1923 默认支付币种取 tiLiBuywupin[0]', M.krBuy(mk('udef', 80, [['10201', 100]]), '', cnt(mk('udef', 80, [['10201', 100]]))).ok === true);

  const pass = checks.filter((x) => x[1]).length;
  for (const [n, v] of checks) console.log((v ? '  ok ' : 'FAIL ') + n);
  console.log('unit ' + pass + '/' + checks.length);
  console.log(pass === checks.length ? 'PASS kaorou-unit' : 'FAIL kaorou-unit');
  process.exit(pass === checks.length ? 0 : 1);
}
// ---- 端到端：A=test1（主）、B=test2（对手）、C=未登录 ----
const DIR = 'proto/hot/';
const PORT = Number(process.env.PORT ?? 9100);
const HOST = process.env.HOST ?? '127.0.0.1';
const WORLD = process.env.WORLD_FILE ?? 'server/data/world.json';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const root = protobuf.loadSync(DIR + 'gamepb.proto');
const msgmap = JSON.parse(readFileSync(DIR + 'msgmap.json', 'utf8'));
const worldFile = JSON.parse(readFileSync(WORLD, 'utf8'));
const p1 = worldFile.players.find((x) => x.accountId === 'test1');
const p2 = worldFile.players.find((x) => x.accountId === 'test2');
if (!p1 || !p2) { console.log('FAIL kaorou (missing test1/test2 in ' + WORLD + ')'); process.exit(1); }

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
  let seq = 900; let netError = false;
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
  return { tag, ws, send, clear, hits, resps, pushes, got, opened, netError: () => netError };
}
const login = async (c, accId, roleId) => { await c.send(1, { accId }); await c.send(3, { str: roleId }); };

const A = client('A'), B = client('B'), C = client('C');
await Promise.all([A.opened, B.opened, C.opened]);
if (A.netError() || B.netError() || C.netError()) { console.log('FAIL kaorou (ws connect error ' + HOST + ':' + PORT + ')'); process.exit(1); }

const checks = []; const ck = (n, c) => checks.push([n, !!c]);
const lastF = (c, mid) => { const h = c.hits(mid); return h.length ? h[h.length - 1] : null; };
// 有界轮询：1902/1915 是空 ack，服务端 ack 与客户端 send 之间没有固定时序（send 里只等 300ms，
// 实测 ack 偶尔 333ms 才到），固定 sleep 会让断言假红 —— 改成有界等待。
const waitAck = async (c, mid, ms = 3000) => {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) { const f = lastF(c, mid); if (f) return f; await sleep(40); }
  return null;
};
const last = (c, mid) => { const h = c.resps(mid); return h.length ? h[h.length - 1] : null; };

// 0) 未登录分支（客户端只会在登录后发，但服务端不许崩）
await C.send(1901, { str: 'test1' });
ck('C（未登录）1901 仍回结构合法载荷', (last(C, 1901)?.d?.state ?? []).length === 3 && Number(last(C, 1901)?.d?.stamina ?? -1) === 0);
await C.send(1905, { intValue: 0, intValue2: 1, intValue3: 1, strValue: '0' });
ck('C（未登录）1905 code=-1', Number(lastF(C, 1905)?.code ?? 0) === -1);
await C.send(1912, null);
ck('C（未登录）1912 code=-1 且 items 为空', Number(lastF(C, 1912)?.code ?? 0) === -1 && (last(C, 1912)?.d?.items ?? []).length === 0);

await login(A, 'test1', p1.id);
await login(B, 'test2', p2.id);
await sleep(500);
A.clear(); B.clear();

// 1) 1903 伙伴列表
await A.send(1903, null);
const partners = last(A, 1903)?.d ?? {};
const plist = partners.players ?? [];
ck('1903 code=0', Number(last(A, 1903)?.code ?? -1) === 0);
ck('1903 players 非空', plist.length >= 1);
ck('1903 skillPrograms 与 players 同长', (partners.skillPrograms ?? []).length === plist.length);
const mateIds = plist.map((v) => String(v.playerMsg?.id ?? '')).filter((x) => x.length > 0);
ck('1903 每个伙伴都有 playerMsg.id', mateIds.length === plist.length);

// 2) 1902 存队伍 / 1915 存驻战
await A.send(1902, { teamInfo: [{ intValue: 0, strValue: p1.id }, { intValue: 1, strValue: mateIds[0] ?? '' }] });
ck('1902 布阵 code=0', Number((await waitAck(A, 1902))?.code ?? -1) === 0);
// batch62：test1 账号只有 1 个其他角色；驻战只放自己，保证进攻方（自己+伙伴）必胜
await A.send(1915, { teamInfo: [{ intValue: 0, strValue: p1.id }], id: p1.id, type: 1, yingDiId: p1.id });
ck('1915 驻战 code=0', Number((await waitAck(A, 1915))?.code ?? -1) === 0);

// 3) 1907 跨服出征（三个成员 vs 自己的两员驻战 -> 必胜）
A.clear();
const atkTeam = [{ intValue: 0, strValue: p1.id }, ...mateIds.map((id) => ({ intValue: 0, strValue: id }))];
await A.send(1907, { teamInfo: atkTeam, id: '', type: 1, yingDiId: '' });
// 全量 acceptance 里机器繁忙时 1907 的回包会晚于 send 的 300ms 固定等待（实测假红），改有界轮询
const rkF = await waitAck(A, 1907, 3000);
const rk = rkF?.d ?? {};
ck('1907 code=0', Number(rkF?.code ?? -1) === 0);
ck('1907 回 logId 非空', String(rk.logId ?? '').length > 0);
ck('1907 myRank = 1（赢）', Number(rk.myRank ?? 0) === 1);
ck('1907 myScore 是战力（>0）', Number(rk.myScore ?? 0) > 0);
ck('1907 crossArenaRankPlayer 非空', (rk.crossArenaRankPlayer ?? []).length >= 1);
ck('1907 排名项 serverId = s1', (rk.crossArenaRankPlayer ?? []).every((x) => String(x.serverId ?? '') === 's1'));
// 第 256 轮：1907 现在**先推 S2C_1908 战斗日志**（KaoRouBattleView 的唯一数据源，
// ArenaPkManager.initCombatLit(t)），并且**不再抢推 1906**——S2C_1906 的处理器是
// closeDlg(KaoRouBattleView)+showDlg(KaoRouResultDlg)，开播前推它会把战场直接关掉；
// 结算改由客户端播完后自己发 C2S_1906{str:logId} 取（下面第 6 段覆盖这条真实路径）。
let cl0 = last(A, 1908);
for (let i = 0; i < 75 && !cl0; i++) { await sleep(40); cl0 = last(A, 1908); }
const clList = cl0?.d?.list ?? [];
ck('1907 先推 S2C_1908 战斗日志', Array.isArray(cl0?.d?.list ?? null));
ck('1908 两条时间线（攻守各一）', clList.length === 2);
ck('1908 第 0 条时间线首帧是 PLAYER(6)', Number((clList[0]?.list ?? [])[0]?.type ?? -1) === 6);
ck('1908 其余时间线从 MOVE(1) 起（PLAYER 只挂第 0 条）', clList.slice(1).every((e) => Number((e.list ?? [])[0]?.type ?? -1) === 1));
ck('1908 带 MOVE 帧且 points>=2', clList.some((e) => (e.list ?? []).some((f) => Number(f.type) === 1 && (f.move?.points ?? []).length >= 2)));
ck('1908 带 SKILL 帧且 actors 非空', clList.some((e) => (e.list ?? []).some((f) => Number(f.type) === 2 && (f.skill?.actors ?? []).length >= 1)));
const pf0 = (clList[0]?.list ?? []).find((f) => Number(f.type) === 6);
// PLAYER 帧的 player.players 每项是 {playerMsg:{id,name,currHp,...}, attrs:[{key,value}]}（clViewOf 的原样输出）。
const pv = (pf0?.player?.players ?? []).map((v) => String(v?.playerMsg?.id ?? ''));
ck('1908 PLAYER 帧注册双方角色', pv.length === 2 && pv.every((x) => x.length > 0));
ck('1908 playerId 非空且唯一', clList.every((e) => String(e.playerId ?? '').length > 0) && new Set(clList.map((e) => String(e.playerId))).size === clList.length);
ck('1907 不再抢推 S2C_1906（结算由客户端 onFinish 触发）', !A.resps(1906).some((f) => String(f?.d?.id ?? '') === String(rk.logId ?? 'x')));

// 4) 1901 主界面（占位后）
const info1 = (await (async () => { await A.send(1901, { str: p1.id }); return last(A, 1901)?.d ?? {}; })());
ck('1901 code=0', Number(last(A, 1901)?.code ?? -1) === 0);
ck('1901 playerName 带点（客户端 split(".")[1]）', String(info1.playerName ?? '').indexOf('.') > 0);
ck('1901 state 三条（三个烤位）', (info1.state ?? []).length === 3);
ck('1901 占位后 grillMeatState = 2（采集中）', Number(info1.grillMeatState ?? 0) === 2);
ck('1901 collectEndTime 是秒字符串', Number(info1.collectEndTime ?? 0) > 1600000000);
ck('1901 refMeatTime 不是 -1', String(info1.refMeatTime ?? '-1') !== '-1');
ck('1901 occupyPlayer 是我', String(info1.occupyPlayer?.[0]?.playerMsg?.id ?? '') === p1.id);
ck('1901 grillMeatType 是 1..3', Number(info1.grillMeatType ?? 0) >= 1 && Number(info1.grillMeatType ?? 0) <= 3);
ck('1901 viewPlayer 恒空（Skin 外观桶未接）', (info1.viewPlayer ?? []).length === 0);
ck('1901 stamina 是 number 且 <= 100', typeof info1.stamina === 'number' && info1.stamina <= 100);

// 5) 1921 驻战视角
await A.send(1921, { str: p1.id });
const info2 = last(A, 1921)?.d ?? {};
ck('1921 code=0 且 grillMeatState = 2', Number(last(A, 1921)?.code ?? -1) === 0 && Number(info2.grillMeatState ?? 0) === 2);
ck('1921 zhuZhanPlayer 是我', String(info2.zhuZhanPlayer?.playerMsg?.id ?? '') === p1.id);

// 6) 1906 回放 / 1910 战报 / 1918 回放开关
const curLog = String(rk.logId ?? '');
await A.send(1906, { str: curLog });
ck('1906 回放 code=0 且 id = logId', Number(last(A, 1906)?.code ?? -1) === 0 && String(last(A, 1906)?.d?.id ?? '') === curLog);
ck('1906 回放 timestamp 是秒字符串', Number(last(A, 1906)?.d?.timestamp ?? 0) > 1600000000);
await A.send(1906, { str: 'krlg-nope' });
ck('1906 未知 logId code=-1', Number(lastF(A, 1906)?.code ?? 0) === -1);
// 第 229 轮：1910 回帧实测 363ms（c2s 35.572Z -> s2c 35.935Z）> send 的固定 sleep(300)，
// 固定 sleep 后立即读会假红（F13① 第 5 例）。改为有界轮询新帧。
const n1910 = A.resps(1910).length;
await A.send(1910, null);
for (let i = 0; i < 75 && A.resps(1910).length <= n1910; i++) await sleep(40);
const single = last(A, 1910)?.d?.singleLog ?? [];
ck('1910 code=0 且 singleLog 非空', Number(last(A, 1910)?.code ?? -1) === 0 && single.length >= 1);
ck('1910 最新一条是本次', String(single[0]?.id ?? '') === curLog);
ck('1910 每条带 isattack / res / timestamp', single.every((x) => typeof x.isattack === 'number' && typeof x.res === 'number' && String(x.timestamp ?? '').length > 0));
// 第 223 轮：1918 handler 回帧前会 world.save()，负载下可能超过 send 的固定 300ms sleep，
// 读到空帧会假红（第 220 轮 bank 同款），故改成有界轮询。
const n1918 = A.resps(1918).length;
await A.send(1918, { str: curLog });
for (let i = 0; i < 60 && A.resps(1918).length <= n1918; i++) await sleep(40);
ck('1918 code=0 且回显 logId', Number(last(A, 1918)?.code ?? -1) === 0 && String(last(A, 1918)?.d?.str ?? '') === curLog);
// 第 256 轮：1918 不再是「空开关」——先推 1908（CombatLogList，KaoRouBattleView 的唯一数据源）
// 与 1907（isHuiFang=1 的开战载荷，KaoRouManager.onCrossTZSuccess 靠它 showDlg 战场），再回 1918。
ck('1918 推 1908 战斗日志', Array.isArray(last(A, 1908)?.d?.list ?? null) && (last(A, 1908)?.d?.list ?? []).length === 2);
ck('1918 推 1907 开战载荷且 isHuiFang=1', Number(last(A, 1907)?.d?.isHuiFang ?? -1) === 1);
ck('1918 的 1907 载荷 logId = 回放场次', String(last(A, 1907)?.d?.logId ?? '') === curLog);
const n1908 = A.resps(1908).length;
await A.send(1918, { str: 'krlg-nope' });
ck('1918 未知 logId code=-1 且 str 为空', Number(lastF(A, 1918)?.code ?? 0) === -1 && String(last(A, 1918)?.d?.str ?? 'x') === '');
ck('1918 未知 logId 不推 1908/1907', A.resps(1908).length === n1908);

// 7) 1911 / 1912 / 1913 / 1916 / 1917 / 1920
await A.send(1911, null);
// 第 222 轮：payload 恒空 ⇒ 编码 0 字节 ⇒ 客户端 body=null，KaoRouHarvestDlg.updateView 读 t.SuiCongTeamInfo 会崩 ⇒ 改回 code=-1。
ck('1911 随从队伍恒空时回 -1（空 repeated 编码 0 字节）', Number(last(A, 1911)?.code ?? 0) === -1 && (last(A, 1911)?.d?.SuiCongTeamInfo ?? []).length === 0);
await A.send(1912, null);
ck('1912 code=0 且 items 是数组', Number(last(A, 1912)?.code ?? -1) === 0 && Array.isArray(last(A, 1912)?.d?.items ?? []));
// 1916 走 push 回执（带请求 uuid），实测 330ms 才到，send() 固定 300ms 会读空。
await A.send(1916, { str: p1.id });
await waitAck(A, 1916);
ck('1916 采集未结束 code=-1', Number(lastF(A, 1916)?.code ?? 0) === -1);
await A.send(1917, { str: p1.id });
ck('1917 code=0 且 items 是数组', Number(last(A, 1917)?.code ?? -1) === 0 && Array.isArray(last(A, 1917)?.d?.items ?? []));
await A.send(1920, null);
// 第 222 轮：没收益时 strs 为空 ⇒ 0 字节 ⇒ 客户端 e.strs.filter 崩 ⇒ 空列表改回 code=-1；有收益时仍 code=0 且非空。
{
  const f20 = last(A, 1920);
  const c20 = Number(f20?.code ?? -1);
  const n20 = (f20?.d?.strs ?? []).length;
  ck('1920 空列表回 -1、有数据回 0 且 strs 非空', (c20 === 0 && n20 > 0) || (c20 === -1 && n20 === 0), 'code=' + c20 + ' n=' + n20);
}

// 8) 1922 / 1923 买体力
await A.send(1922, null);
// 第 222 轮：当日买 0 次时 IntMsg{it:0} 编码 0 字节 ⇒ 客户端读 e.it 崩 ⇒ it=0 回 code=-1；it>0 时仍 code=0。
{
  const f22 = last(A, 1922);
  const c22 = Number(f22?.code ?? -1);
  const it22 = f22?.d?.it;
  ck('1922 无 code=0 空载荷（it=0 时回 -1）', !(c22 === 0 && typeof it22 !== 'number'), 'code=' + c22 + ' it=' + it22);
}
A.clear();
await A.send(1923, { str: '10201' });
const buyCode = Number(lastF(A, 1923)?.code ?? -7);
const pushed1922 = A.pushes(1922).length;
ck('1923 回 code 0 或 -1（取决于背包材料）', buyCode === 0 || buyCode === -1);
ck('1923 成功时必推 1922 刷新次数', (buyCode === 0) === (pushed1922 > 0));

// 9) 1905 邻居列表 + 跨连接可见
await A.send(1905, { intValue: 0, intValue2: 1, intValue3: 1, strValue: '0' });
const nb1 = last(A, 1905)?.d ?? {};
const rows1 = nb1.linJuInfo ?? [];
ck('1905 code=0 且 linJuInfo 非空', Number(last(A, 1905)?.code ?? -1) === 0 && rows1.length >= 1);
ck('1905 maxPage >= 1', Number(nb1.maxPage ?? 0) >= 1);
ck('1905 第一页 isLeftPage = 0', Number(nb1.isLeftPage ?? -1) === 0);
ck('1905 每项 serverId = s1', rows1.every((x) => String(x.serverId ?? '') === 's1'));
ck('1905 每项 lv >= 25（grillMeatUnlockLv）', rows1.every((x) => Number(x.lv ?? 0) >= 25));
const myRow = rows1.find((x) => String(x.id) === p1.id);
ck('1905 我这一行 grillMeatState = 2', Number(myRow?.grillMeatState ?? 0) === 2);
ck('1905 我这一行 linJuState = 2（自己占位）', Number(myRow?.linJuState ?? 0) === 2);
ck('1905 我这一行 linJuZhanLingState = 1', Number(myRow?.linJuZhanLingState ?? 0) === 1);
await A.send(1905, { intValue: 0, intValue2: 99, intValue3: 1, strValue: '1' });
ck('1905 页码越界被夹紧（不报错）', Number(last(A, 1905)?.code ?? -1) === 0 && (last(A, 1905)?.d?.linJuInfo ?? []).length >= 1);

// 10) B 跨连接看到 A 的烤位
await B.send(1901, { str: p1.id });
ck('B 观察 A：code=0 且 grillMeatState = 2', Number(last(B, 1901)?.code ?? -1) === 0 && Number(last(B, 1901)?.d?.grillMeatState ?? 0) === 2);
ck('B 观察 A：occupyPlayer 是 A', String(last(B, 1901)?.d?.occupyPlayer?.[0]?.playerMsg?.id ?? '') === p1.id);
await B.send(1905, { intValue: 0, intValue2: 1, intValue3: 1, strValue: '0' });
const rowA = (last(B, 1905)?.d?.linJuInfo ?? []).find((x) => String(x.id) === p1.id);
ck('B 的邻居列表里 A 显示已占位', Number(rowA?.grillMeatState ?? 0) === 2 && Number(rowA?.linJuZhanLingState ?? 0) === 1);

// 11) 1909 本服擂台：B 单挑 A 的驻战（2 人 + battleDrop 10）必输
B.clear();
await B.send(1909, { teamInfo: [{ intValue: 0, strValue: p2.id }], id: '', type: 1, yingDiId: p1.id });
const ack1909 = await waitAck(B, 1909);
ck('1909 code=0（本服出征）', Number(ack1909?.code ?? -1) === 0);
const fightB = await waitAck(B, 1906, 3000);
ck('1909 会推 S2C_1906 战报', !!fightB && String(fightB.d?.id ?? '').length > 0);
ck('B 单挑输给 A 的驻战（res = 0）', Number(fightB?.d?.res ?? -1) === 0);
await A.send(1901, { str: p1.id });
ck('B 挑战失败后 A 仍在采集', Number(last(A, 1901)?.d?.grillMeatState ?? 0) === 2);

// 12) 1914 踢人（团长才能踢）
await A.send(1914, { str: mateIds[0] ?? '' });
const kickA = await waitAck(A, 1914);
ck('1914 团长踢队员 code=0', Number(kickA?.code ?? -1) === 0);
await B.send(1914, { str: mateIds[0] ?? '' });
// send 只等 300ms，负载下 -1 的 ack 偶尔更晚到（同 1902/1915 的假红），这里同样有界轮询。
const kickB = await waitAck(B, 1914);
ck('1914 非团长踢人被拒 code=-1', Number(kickB?.code ?? 0) === -1);

const pass = checks.filter((x) => x[1]).length;
for (const [n, v] of checks) console.log((v ? '  ok ' : 'FAIL ') + n);
console.log('e2e ' + pass + '/' + checks.length);
console.log(pass === checks.length ? 'PASS kaorou' : 'FAIL kaorou');
try { A.ws.close(); B.ws.close(); C.ws.close(); } catch (e) { /* ignore */ }
process.exit(pass === checks.length ? 0 : 1);
