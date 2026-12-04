// tools/check-bfscene.mjs - 第 103 轮：前线战场「场景内」（fmxzc10001 AOI / 强据点 / 击杀播报 / 结算 SA）
//   node tools/check-bfscene.mjs --unit      纯逻辑单测 server/src/bfscene.ts（不起服务）
//   PORT=9100 WORLD_FILE=... node tools/check-bfscene.mjs
// 断言依据（client-hot 抠出来的消费者）：
//   BattlefrontView / MapShowDlg -> 1156：leftime 是"剩余秒数"字符串；五个据点值只能 0/1/2
//   BattlefrontView             -> 1164：rankInfo 全 0 击杀时客户端直接清空（必须有保底击杀）
//   BattlefrontRiZhiInfoDlg     -> 1155：battlefieldInfoList 每项 teamData[0].killCount 参与排序
//   MapShowDlg._onAddPlayer     -> 1159：type 只 1/2；playerMsg.x/y 决定立绘坐标
//   NetClient.netFun S2C_1163   -> 1163：id == selfId 直接 return，所以同场景广播用 uuid=0
//   BattlefrontView.onUpdateTargetPos -> 1427：Int2StrMsg.intValue=x、intValue2=y
import WebSocket from 'ws';
import protobuf from 'protobufjs';
import { readFileSync } from 'node:fs';

const UNIT = process.argv.includes('--unit');
const checks = [];
const ck = (name, cond) => checks.push([name, !!cond]);
const mk = (id, mapId = 'm1001', x = 0, y = 0) => ({
  id, accountId: id, name: 'name-' + id, lv: 80, race: 1, vocation: 1, sex: 1, exp: 0,
  mapId, mapX: x, mapY: y, money: 0, gold: 0, createdAt: 0,
  items: [], tasks: [], acceptable: [], doneTasks: [], skills: [],
});

if (UNIT) {
  const M = await import('../server/src/modules/shared/activity/bfscene.ts');

  // 1) 配置与场景键
  const cfg = M.bfSceneCfg();
  ck('场景图 = fmxzc10001', cfg.mapId === 'fmxzc10001');
  ck('duration = 600', cfg.duration === 600);
  ck('winningValue = 2000', cfg.winningValue === 2000);
  ck('红方出生点 23,51', cfg.redBirth.x === 23 && cfg.redBirth.y === 51);
  ck('蓝方出生点 230,50', cfg.blueBirth.x === 230 && cfg.blueBirth.y === 50);
  ck('bfIsBattleMap(fmxzc10001)', M.bfIsBattleMap('fmxzc10001') === true);
  ck('bfIsBattleMap(m1001) = false', M.bfIsBattleMap('m1001') === false);
  ck('非战场图玩家落到配置战场图', M.bfSceneKeyOf(mk('u1')) === 'fmxzc10001');
  ck('战场图玩家用自己的图', M.bfSceneKeyOf(mk('u2', 'fmxzc10002')) === 'fmxzc10002');

  // 2) 场景初始化
  M.bfSceneReset();
  const t0 = 1700000000000;
  const sc = M.bfSceneOf('fmxzc10001', t0);
  ck('场景初始 4 个合成佣兵', sc.actors.size === 4);
  const bots = M.bfSceneActors(sc).filter((a) => a.bot);
  ck('佣兵红蓝各 2', bots.filter((a) => a.type === 1).length === 2 && bots.filter((a) => a.type === 2).length === 2);
  ck('佣兵 type 只 1/2', bots.every((a) => a.type === 1 || a.type === 2));
  ck('佣兵有保底击杀', bots.some((a) => a.kills > 0));
  ck('初始据点全中立', sc.holds.join(',') === '0,0,0,0,0');
  ck('初始双方资源 0', sc.scoreRed === 0 && sc.scoreBlue === 0);
  ck('leftime 初始 600 秒', M.bfSceneLeftSec(sc, t0) === 600);

  // 3) 据点漂移与资源（每 20 秒一个节拍）
  const sc2 = M.bfSceneOf('fmxzc10001', t0 + 40 * 1000);
  ck('40 秒后 tick = 2', sc2.tick === 2);
  ck('据点漂移后仍在 0/1/2', sc2.holds.every((v) => v === 0 || v === 1 || v === 2));
  ck('资源随据点增长 > 0', sc2.scoreRed + sc2.scoreBlue > 0);
  const holdsA = sc2.holds.join(',');
  M.bfSceneOf('fmxzc10001', t0 + 40 * 1000);
  ck('同一时刻确定性（重算不漂）', M.bfSceneOf('fmxzc10001', t0 + 40 * 1000).holds.join(',') === holdsA);
  const scClamp = M.bfSceneOf('fmxzc10001', t0 + 590 * 1000);
  ck('资源封顶 winsingValue 2000', scClamp.scoreRed <= 2000 && scClamp.scoreBlue <= 2000);
  const scRound = M.bfSceneOf('fmxzc10001', t0 + 601 * 1000);
  ck('超过 duration 自动开新一轮', scRound.round === 2);
  ck('新一轮资源清零', scRound.scoreRed === 0 && scRound.scoreBlue === 0);
  ck('新一轮 leftime 回满 600', M.bfSceneLeftSec(scRound, t0 + 601 * 1000) === 600);

  // 4) 进场 / 位置 / 移动 / 跟随
  M.bfSceneReset();
  const pA = mk('pa', 'm1001', 111, 66);
  const scE = M.bfEnterScene(pA, t0);
  ck('进场后 actors = 5', scE.actors.size === 5);
  const aA = scE.actors.get('pa');
  ck('进场坐标取存档 mapX/mapY', aA.x === 111 && aA.y === 66);
  ck('真实玩家 type 只 1/2', aA.type === 1 || aA.type === 2);
  ck('重复进场幂等', M.bfEnterScene(pA, t0 + 1000).actors.size === 5);
  const pos = M.bfPosPayload(scE, pA).battlefieldPosInfoList;
  ck('1159 位置条数 = 场景单位数', pos.length === 5);
  ck('1159 每条带 type', pos.every((e) => e.type === 1 || e.type === 2));
  ck('1159 每条带 playerMsg.id', pos.every((e) => typeof e.playerInfo?.playerMsg?.id === 'string'));
  ck('1159 isKillMost 只 0/1', pos.every((e) => e.isKillMost === 0 || e.isKillMost === 1));
  ck('1159 恰好一个击杀最多标记', pos.filter((e) => e.isKillMost === 1).length === 1);
  const mv = M.bfSceneMove(pA, { points: [{ x: 100, y: 60, px: 100, py: 60 }] }, t0 + 2000);
  ck('1163 回包 id = 玩家 id', mv.body.id === 'pa');
  ck('1163 回包 mapId 是战场图', mv.body.mapId === 'fmxzc10001');
  ck('1163 记录坐标到单位', scE.actors.get('pa').x === 100 && scE.actors.get('pa').y === 60);
  ck('1163 同步写存档坐标', pA.mapX === 100 && pA.mapY === 60);
  const top = M.bfSceneTopKiller(scE);
  ck('击杀最多的是佣兵', !!top && top.bot === true);
  const hit = M.bfSceneActorOf(pA, top.id, t0 + 2000);
  ck('1427 目标 = 场景单位', !!hit && hit.id === top.id);
  const fp = M.bfFollowPos(pA, top.id, t0 + 2000);
  ck('1427 回目标坐标', fp.intValue === top.x && fp.intValue2 === top.y && fp.strValue === top.id);
  const fp2 = M.bfFollowPos(pA, 'no-such-id', t0 + 2000);
  ck('1427 未知目标回 0,0', fp2.intValue === 0 && fp2.intValue2 === 0);

  // 5) 强据点 / 击杀榜 / 战场数据 / 结算
  const sh = M.bfStrongholdPayload(scE, t0 + 2000);
  ck('1156 五个据点字段齐全', M.BF_HOLD_KEYS.every((k) => typeof sh[k] === 'number'));
  ck('1156 据点值只 0/1/2', M.BF_HOLD_KEYS.every((k) => sh[k] === 0 || sh[k] === 1 || sh[k] === 2));
  ck('1156 score.it1/it2 是数字', typeof sh.score?.it1 === 'number' && typeof sh.score?.it2 === 'number');
  ck('1156 leftime 是数字字符串', typeof sh.leftime === 'string' && /^\d+$/.test(sh.leftime));
  const kr = M.bfKillPayload(scE).rankInfo;
  ck('1164 击杀榜非空', kr.length === 5);
  ck('1164 按击杀降序', kr.every((r, i) => i === 0 || kr[i - 1].killCount >= r.killCount));
  ck('1164 每条三字段', kr.every((r) => typeof r.playerId === 'string' && typeof r.name === 'string' && typeof r.killCount === 'number'));
  const bd = M.bfBattleDataPayload(scE, pA).battlefieldInfoList;
  ck('1155 两个阵营', bd.length === 2 && bd[0].type === 1 && bd[1].type === 2);
  ck('1155 每阵营有队员', bd.every((t) => t.teamData.length > 0));
  ck('1155 队员四类计数都是数字', bd.every((t) => t.teamData.every((r) => typeof r.killCount === 'number' && typeof r.deathCount === 'number' && typeof r.cureCount === 'number' && typeof r.hurtCount === 'number')));
  ck('1155 队员带 playerInfo', bd.every((t) => t.teamData.every((r) => typeof r.playerInfo?.playerMsg?.id === 'string')));
  const sa = M.bfSceneSa(pA, true, t0 + 3000);
  ck('1157 type=1（胜）', sa.type === 1);
  ck('1157 pvpStartTime 是数字（int64 不能发字符串）', typeof sa.pvpStartTime === 'number');
  ck('1157 points/honor 是数字', typeof sa.points === 'number' && typeof sa.honor === 'number');
  ck('1157 带 battlefieldData', (sa.battlefieldData?.battlefieldInfoList ?? []).length === 2);
  const sa2 = M.bfSceneSa(pA, false, t0 + 3000);
  ck('1157 负方 type=2', sa2.type === 2);
  ck('1157 负方 points 为负', sa2.points < 0);

  // 6) 离场 / 重置
  M.bfLeaveScene('fmxzc10001', 'pa');
  ck('离场后 actors 回 4', M.bfSceneOf('fmxzc10001', t0 + 3000).actors.size === 4);
  M.bfSceneReset();
  ck('bfSceneReset 重建只剩佣兵', M.bfSceneOf('fmxzc10001', t0 + 3000).actors.size === 4);

  const bad = checks.filter((c) => !c[1]);
  for (const [n, ok] of checks) if (!ok) console.log('  x ' + n);
  console.log('unit ' + (checks.length - bad.length) + '/' + checks.length);
  if (bad.length) { console.log('FAIL bfscene-unit'); process.exit(1); }
  console.log('PASS bfscene-unit');
  process.exit(0);
}

// ---- 端到端：A=test1、B=test2、C=未登录 ----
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
if (!p1 || !p2) { console.log('FAIL bfscene (missing test1/test2 in ' + WORLD + ')'); process.exit(1); }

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
  const last = (mid) => { const h = resps(mid); return h.length ? h[h.length - 1].d : null; };
  const lastF = (mid) => { const h = hits(mid); return h.length ? h[h.length - 1] : null; };
  const pushes = (mid) => hits(mid).filter((x) => x.uuid === 0);
  const pushD = (mid) => { const h = pushes(mid).filter((x) => x.d !== null); return h.length ? h[h.length - 1].d : null; };
  // F13①：1150/1157 是服务端 push（uuid=0），登录/战斗推送积压时会晚于 send() 固定 sleep(300)。
  // 对 push 做有界轮询，避免共享服上偶发假红；只等待，不改变发送顺序。
  const waitPushD = async (mid, ms = 3000) => {
    const t0 = Date.now();
    while (Date.now() - t0 < ms && !netError) { const v = pushD(mid); if (v !== null) return v; await sleep(40); }
    return null;
  };
  return { tag, ws, send, clear, hits, resps, last, lastF, pushes, pushD, waitPushD, got, opened, netError: () => netError };
}
const login = async (c, accId, roleId) => { await c.send(1, { accId }); await c.send(3, { str: roleId }); };

const A = client('A'), B = client('B'), C = client('C');
await Promise.all([A.opened, B.opened, C.opened]);
if (A.netError()) { console.log('FAIL bfscene (cannot connect ' + HOST + ':' + PORT + ')'); process.exit(1); }
await login(A, 'test1', p1.id);
await login(B, 'test2', p2.id);
// 幂等前置：清掉上一轮残留的报名
A.clear(); await A.send(1154, null);
B.clear(); await B.send(1154, null);

// 1) A 进场：1159 回全场位置（含 4 个合成佣兵 + 自己）
A.clear();
await A.send(1159, null);
const posA = A.last(1159);
ck('1159 A 有回包', !!posA);
ck('1159 位置列表非空', (posA?.battlefieldPosInfoList ?? []).length >= 5);
ck('1159 含自己', (posA?.battlefieldPosInfoList ?? []).some((e) => e.playerInfo?.playerMsg?.id === p1.id));
ck('1159 type 只 1/2', (posA?.battlefieldPosInfoList ?? []).every((e) => e.type === 1 || e.type === 2));
ck('1159 恰一个击杀最多', (posA?.battlefieldPosInfoList ?? []).filter((e) => e.isKillMost === 1).length === 1);

// 2) B 进场：B 看到 A，A 收到 B 的进场广播（跨连接 AOI）
A.clear(); B.clear();
await B.send(1159, null);
const posB = B.last(1159);
ck('1159 B 看到 A', (posB?.battlefieldPosInfoList ?? []).some((e) => e.playerInfo?.playerMsg?.id === p1.id));
ck('1159 B 看到自己', (posB?.battlefieldPosInfoList ?? []).some((e) => e.playerInfo?.playerMsg?.id === p2.id));
const bInA = A.pushD(1159);
ck('A 收到 B 进场的推送', !!bInA);
ck('A 收到的推送里是 B', (bInA?.battlefieldPosInfoList ?? []).some((e) => e.playerInfo?.playerMsg?.id === p2.id));

// 3) A 移动：A 回包 + B 收到移动广播（AOI 视野）
A.clear(); B.clear();
await A.send(1163, { id: p1.id, mapId: 'fmxzc10001', points: [{ x: 100, y: 60, px: 100, py: 60 }] });
const mvA = A.last(1163);
ck('1163 A 有回包', !!mvA);
ck('1163 回包 id = A', mvA?.id === p1.id);
ck('1163 回包带坐标', Number(mvA?.points?.[0]?.x ?? -1) === 100);
const mvB = B.pushD(1163);
ck('B 收到 A 的移动广播', !!mvB);
ck('广播 id = A', mvB?.id === p1.id);
ck('广播坐标 = 100', Number(mvB?.points?.[0]?.x ?? -1) === 100);

// 4) A 重新拉位置：自己坐标已更新（1159 读的是场景实时坐标）
A.clear();
await A.send(1159, null);
const posA2 = A.last(1159);
const selfEntry = (posA2?.battlefieldPosInfoList ?? []).find((e) => e.playerInfo?.playerMsg?.id === p1.id);
ck('1159 自己坐标已更新为 100,60', Number(selfEntry?.playerInfo?.playerMsg?.x ?? -1) === 100 && Number(selfEntry?.playerInfo?.playerMsg?.y ?? -1) === 60);

// 5) 1156 强据点
A.clear();
await A.send(1156, null);
const sh = A.last(1156);
ck('1156 有回包', !!sh);
ck('1156 五个据点都是数字', ['redFarm', 'blueFarm', 'logging', 'smithy', 'mine'].every((k) => typeof sh?.[k] === 'number'));
ck('1156 据点值只 0/1/2', ['redFarm', 'blueFarm', 'logging', 'smithy', 'mine'].every((k) => [0, 1, 2].includes(Number(sh?.[k]))));
ck('1156 score.it1/it2 是数字', typeof sh?.score?.it1 === 'number' && typeof sh?.score?.it2 === 'number');
ck('1156 leftime 是数字字符串', typeof sh?.leftime === 'string' && /^\d+$/.test(sh.leftime));
ck('1156 leftime <= 600', Number(sh?.leftime ?? 9999) <= 600);

// 6) 1164 击杀播报
A.clear();
await A.send(1164, null);
const kr = A.last(1164)?.rankInfo ?? [];
ck('1164 击杀榜非空', kr.length > 0);
ck('1164 按击杀降序', kr.every((r, i) => i === 0 || kr[i - 1].killCount >= r.killCount));
ck('1164 每条带 playerId/name/killCount', kr.every((r) => typeof r.playerId === 'string' && typeof r.name === 'string' && typeof r.killCount === 'number'));
ck('1164 含真实玩家 A', kr.some((r) => r.playerId === p1.id));

// 7) 1155 战场数据
A.clear();
await A.send(1155, null);
const bd = A.last(1155)?.battlefieldInfoList ?? [];
ck('1155 两个阵营', bd.length === 2);
ck('1155 阵营 type = 1/2', bd.length === 2 && bd[0].type === 1 && bd[1].type === 2);
ck('1155 每阵营有队员', bd.every((t) => (t.teamData ?? []).length > 0));
ck('1155 队员计数都是数字', bd.every((t) => (t.teamData ?? []).every((r) => typeof r.killCount === 'number' && typeof r.deathCount === 'number' && typeof r.cure === 'undefined' && typeof r.hurtCount === 'number')));

// 8) 1427 跟随目标：跟随击杀最多的单位，坐标要对得上
const topId = kr.length > 0 ? kr[0].playerId : '';
A.clear();
await A.send(1427, { intValue: 1, strValue: topId });
const fp = A.last(1427);
ck('1427 有回包', !!fp);
ck('1427 strValue 回目标 id', fp?.strValue === topId);
const topEntry = (posA2?.battlefieldPosInfoList ?? []).find((e) => e.playerInfo?.playerMsg?.id === topId);
ck('1427 坐标与 1159 一致', Number(fp?.intValue ?? -1) === Number(topEntry?.playerInfo?.playerMsg?.x ?? -2) && Number(fp?.intValue2 ?? -1) === Number(topEntry?.playerInfo?.playerMsg?.y ?? -2));

// 9) 未登录连接的兜底（不能让客户端拿到 undefined）
C.clear();
await C.send(1159, null);
ck('C 未登录 1159 code=0', C.lastF(1159)?.code === 0);
ck('C 未登录 1159 列表为空', (C.last(1159)?.battlefieldPosInfoList ?? []).length === 0);
C.clear();
await C.send(1156, null);
ck('C 未登录 1156 leftime = 0', C.last(1156)?.leftime === '0');
ck('C 未登录 1156 据点全 0', Number(C.last(1156)?.redFarm ?? -1) === 0);
C.clear();
await C.send(1164, null);
ck('C 未登录 1164 空榜', (C.last(1164)?.rankInfo ?? []).length === 0);

// 10) 结算推送 1157：A/B 报名 -> 1150 -> 全部准备 -> 双方各收一条 BattlefieldSA
A.clear(); B.clear();
await A.send(1161, null);
await B.send(1161, null);
const m50 = await A.waitPushD(1150);
ck('1161 两人报名后收到 1150 匹配', !!m50);
ck('1150 有 roomId', typeof m50?.roomId === 'string' && m50.roomId.length > 0);
const roomId = String(m50?.roomId ?? '');
A.clear(); B.clear();
await A.send(1151, { mapId: 'fmxzc10001', roomId, type: 0 });
await B.send(1151, { mapId: 'fmxzc10001', roomId, type: 0 });
const saA = await A.waitPushD(1157);
const saB = await B.waitPushD(1157);
ck('A 收到 1157 结算单', !!saA);
ck('B 收到 1157 结算单', !!saB);
ck('1157 pvpStartTime 是数字', typeof saA?.pvpStartTime === 'number');
ck('1157 带两个阵营的战场数据', (saA?.battlefieldData?.battlefieldInfoList ?? []).length === 2);
ck('1157 points/honor 是数字', typeof saA?.points === 'number' && typeof saA?.honor === 'number');
ck('1157 type 只 1/2', saA?.type === 1 || saA?.type === 2);

// 收尾：取消报名，保持幂等
A.clear(); B.clear();
await A.send(1154, null);
await B.send(1154, null);

const bad = checks.filter((c) => !c[1]);
for (const [n, ok] of checks) if (!ok) console.log('  x ' + n);
console.log('e2e ' + (checks.length - bad.length) + '/' + checks.length);
A.ws.close(); B.ws.close(); C.ws.close();
if (bad.length) { console.log('FAIL bfscene'); process.exit(1); }
console.log('PASS bfscene');
process.exit(0);
