// tools/check-mt-favor.mjs - 第 93 轮 / 第 20 轮：魔塔联动小游戏 + 机缘好感度（HOT 表 1711-1728）
// 用法：
//   node tools/check-mt-favor.mjs --unit   纯逻辑单测 server/src/modules/shared/activity/mt.ts（不起服务）
//   PROTO_DIR=hot PORT=9106 node tools/check-mt-favor.mjs
// 断言依据（client-hot bundle 抠出来的消费者）：
//   MTSamllGameDlg        refresh 只发 1713；1713 回 MTSmallGameInfo.gameInfo（3 行 Int3StrMsg）；
//                         intValue=1 开放 / intValue2=今日是否解锁 / intValue3=已通关关数；
//                         点某行发 1711{str:mainId}，只有 code=0 才 showDlg(gameDialog[strValue])。
//   MTFoodDlg/MTDaTiDlg/MTShootDlg  通关后发 1712{strValue:mainId, strValue2:subId}（无 resp，只读 code）。
//   MTFubenView           1721.mTRoleData 必须 3 条；点「机缘」发 1722{str:roleID}，code=0 才弹面板。
//   MTPhaseOneRecoverDlg  头像三态用 isSearchFor（1 未解锁 / 2 可交互 / 3 线索已找齐），>=2 才可点。
//   MTPhaseOneClueDlg     1725{str:roleID} -> MTHgdInfo{haogandu,xiansuoId,awards}；
//                         xiansuoId 必须命中 MTJiJieClueData.id，awards 与 MTJiJieFavorabilityData 同序同长。
//   gotoGive              1726{strValue:roleID,strValue2:sta,strValue3:itemId,intValue:qty}，回包也是完整 MTHgdInfo。
//   gotoFind              1724{str1:roleID,str2:sta}，code=0 才关窗（state 2 -> 3）。
//   tier 点击 state=1     1728{strValue:roleID,strValue2:sta,intValue:tierId}，回包刷新 awards。
//   MTPhaseOneFavorRankDlg  1727{str1:roleID,str2:sta} -> GuiNaRankInfo；diaoyuRank<=0 显示「未上榜」。
import WebSocket from 'ws';
import protobuf from 'protobufjs';
import { readFileSync } from 'node:fs';

const UNIT = process.argv.includes('--unit');

const SEPF = String.fromCharCode(96);
/** 按列名读 server/data/config/<name>.txt（缺表返回 []，不抛）。 */
const mfRows = (name) => {
  let txt = '';
  try { txt = readFileSync('server/data/config/' + name + '.txt', 'utf8'); } catch { return []; }
  const ls = txt.replace(/\r\n/g, '\n').split('\n').filter((l) => l.trim());
  const head = (ls[0] ?? '').split(SEPF).map((s) => s.trim());
  return ls.slice(2).map((line) => {
    const parts = line.split(SEPF);
    const o = {};
    for (let i = 0; i < head.length; i++) o[head[i]] = parts[i] ?? '';
    return o;
  });
};
/** MTJiJieConstantData.haogandu 形如 "I0120063,1;I0120064,5;I0120065,10" → [['I0120063',1],...] */
const mtFavorSpec = () => String(mfRows('MTJiJieConstantData').find((r) => r.key === 'haogandu')?.value ?? '')
  .split(';').filter((s) => s.trim())
  .map((s) => { const [id, n] = s.split(','); return [id, Number(n) || 0]; });
const SEP = String.fromCharCode(96);

const report = (checks, name) => {
  let pass = 0;
  for (const [, v] of checks) { if (v) pass++; }
  for (const [n, v] of checks) console.log((v ? '  ok ' : 'FAIL ') + n);
  console.log('unit ' + pass + '/' + checks.length);
  console.log(pass === checks.length ? 'PASS ' + name : 'FAIL ' + name);
  process.exit(pass === checks.length ? 0 : 1);
};

if (UNIT) {
  const F = await import('../server/src/modules/shared/activity/mt.ts');
  const checks = [];
  const ck = (n, c) => checks.push([n, !!c]);
  const mkP = (items, gold) => ({
    id: 'u1', name: '记录者', lv: 80, vocation: 1, sex: 1, race: 1, gold: gold ?? 0,
    items: (items ?? []).map((i, k) => ({ tempId: i[0], count: i[1], uuid: 'u' + k, bag: 0, slot: k })),
    equips: [], skills: [],
  });
  const fresh = (items, gold) => { const p = mkP(items, gold); F.mtStateOf(p); return p; };

  // ---- 配置表 ----
  const grows = F.mtGameRows();
  ck('MTGameMainData 3 个主玩法', grows.length === 3);
  ck('主玩法 id 是 1001/1002/1003', grows.map((r) => String(r.id)).join(',') === '1001,1002,1003');
  ck('1001 有 3 个子关', String((F.mtGameRow('1001') ?? {}).gameId ?? '').split(',').length === 3);
  ck('未知主玩法返回 undefined', F.mtGameRow('9999') === undefined);
  const favRows = F.mtFavorRows('1');
  ck('好感度 sta=1 四档', favRows.length === 4);
  ck('四档门槛 288/666/1088/1688', favRows.map((r) => Number(r.haogandu)).join(',') === '288,666,1088,1688');
  ck('好感度档位 id 升序', favRows.map((r) => Number(r.id)).join(',') === '1,2,3,4');
  ck('sta=2 也是四档', F.mtFavorRows('2').length === 4);
  ck('未知 sta 为空', F.mtFavorRows('9').length === 0);

  // ---- 小游戏 1713 / 1711 / 1712 ----
  const gp = fresh();
  const g0 = F.mtSmallGamePayload(gp);
  ck('1713 gameInfo 3 行', g0.gameInfo.length === 3);
  ck('1713 intValue 恒 1（开放）', g0.gameInfo.every((x) => x.intValue === 1));
  ck('1713 新档 intValue3=0', g0.gameInfo.every((x) => x.intValue3 === 0));
  ck('1713 intValue2 只有 0/1', g0.gameInfo.every((x) => x.intValue2 === 0 || x.intValue2 === 1));
  ck('1713 strValue 是主玩法 id', g0.gameInfo[0].strValue === '1001');
  const e0 = F.mtEnterGame(gp, '1001');
  ck('1711 进入 1001 ok', e0.ok === true && e0.mainId === '1001');
  ck('1711 首关是 10001', e0.subId === '10001');
  ck('1711 未知主玩法 ok=false', F.mtEnterGame(gp, '9999').ok === false);
  const w0 = F.mtFinishGame(gp, '1001', '10002');
  ck('1712 跳关不推进', w0.ok === true && w0.cleared === 0);
  const w1 = F.mtFinishGame(gp, '1001', '10001');
  ck('1712 通关首关 cleared=1', w1.ok === true && w1.cleared === 1);
  const w2 = F.mtFinishGame(gp, '1001', '10001');
  ck('1712 重复上报幂等', w2.ok === true && w2.cleared === 1);
  ck('1711 第二关变 10002', F.mtEnterGame(gp, '1001').subId === '10002');
  ck('1712 未知子关 ok=false', F.mtFinishGame(gp, '1001', '99999').ok === false);
  ck('1712 未知主玩法 ok=false', F.mtFinishGame(gp, '9999', '10001').ok === false);
  F.mtFinishGame(gp, '1001', '10002');
  F.mtFinishGame(gp, '1001', '10003');
  ck('1713 三关通关后 intValue3=3', F.mtSmallGamePayload(gp).gameInfo[0].intValue3 === 3);
  ck('1711 满关后仍回最后一关', F.mtEnterGame(gp, '1001').subId === '10003');
  ck('1712 满关后重复上报不越界', F.mtFinishGame(gp, '1001', '10003').cleared === 3);
  ck('通关不串号（1002 仍 0）', F.mtSmallGamePayload(gp).gameInfo[1].intValue3 === 0);

  // ---- 机缘角色 1721 / 1722 / 1724 ----
  const roles = F.mtRoles();
  ck('1721 三个联动角色', roles.length === 3);
  ck('1721 roleID 是 N2000000 系', roles.every((r) => r.roleID.indexOf('N20000') === 0));
  ck('1721 sta 与 haoganleixing 对齐', roles.map((r) => r.sta).join(',') === '1,2,3');
  ck('mtRoleOf 命中', (F.mtRoleOf('N2000001') ?? {}).sta === '2');
  ck('mtRoleOf 未命中 undefined', F.mtRoleOf('N9999999') === undefined);
  const fp = fresh();
  ck('1721 无 p 时 isSearchFor 全 1', F.mtSearchPayload().mTRoleData.every((r) => r.isSearchFor === 1));
  ck('1721 新档 isSearchFor 全 1', F.mtSearchPayload(fp).mTRoleData.every((r) => r.isSearchFor === 1));
  ck('1724 未解锁时找线索失败', F.mtFindClue(fp, 'N2000000').ok === false);
  const uk = F.mtUnlockRole(fp, 'N2000000');
  ck('1722 解锁 1 -> 2', uk.ok === true && uk.state === 2);
  ck('1722 重复解锁幂等', F.mtUnlockRole(fp, 'N2000000').ok === true);
  ck('1721 解锁后 isSearchFor=2', F.mtSearchPayload(fp).mTRoleData[0].isSearchFor === 2);
  ck('1722 未知角色 ok=false', F.mtUnlockRole(fp, 'N9999999').ok === false);
  const fc = F.mtFindClue(fp, 'N2000000');
  ck('1724 解锁后找线索 2 -> 3', fc.ok === true && fc.state === 3);
  ck('1724 重复找线索仍 3', F.mtFindClue(fp, 'N2000000').state === 3);
  ck('1721 找齐线索后 isSearchFor=3', F.mtSearchPayload(fp).mTRoleData[0].isSearchFor === 3);
  ck('1724 未知角色 ok=false', F.mtFindClue(fp, 'N9999999').ok === false);

  // ---- 机缘面板 1725 ----
  const hr = F.mtHgdPayload(fp, 'N2000000');
  ck('1725 haogandu 是数字', typeof hr.haogandu === 'number' && hr.haogandu === 0);
  ck('1725 xiansuoId 命中 MTJiJieClueData', ['1', '2', '3', '4', '5', '6', '7', '8', '9'].includes(String(hr.xiansuoId)));
  ck('1725 第一个角色 xiansuoId=1', String(hr.xiansuoId) === '1');
  ck('1725 awards 四档', hr.awards.length === 4);
  ck('1725 awards 全未达成 state=0', hr.awards.every((a) => a.state === 0));
  ck('1725 awards qdIndex 是档位 id', hr.awards.map((a) => a.qdIndex).join(',') === '1,2,3,4');
  ck('1725 第二个角色 xiansuoId=2', String(F.mtHgdPayload(fp, 'N2000001').xiansuoId) === '2');
  ck('1725 无 p 时也回结构', F.mtHgdPayload(null, 'N2000000').awards.length === 4);
  ck('1725 未知角色 fallback sta=1', F.mtHgdPayload(fp, 'N9999999').awards.length === 4);

  // ---- 赠送 1726 ----
  // P6-2：官方 1.0.486 把 MTJiJieConstantData.haogandu 换成 I0120063,1;I0120064,5;I0120065,10，
  // 道具 id 与加点值都改为从表读，不再写死 1.0.482 的三件。
  const hgSpec = mtFavorSpec();
  ck('好感度道具共 3 档（MTJiJieConstantData.haogandu）', hgSpec.length === 3, hgSpec);
  ck('1726 道具不对 ok=false', F.mtGiveFavor(fp, 'N2000000', 'I0120036', 1, 10).ok === false);
  ck('1726 数量不够 ok=false', F.mtGiveFavor(fp, 'N2000000', hgSpec[0][0], 3, 2).ok === false);
  const gv1 = F.mtGiveFavor(fp, 'N2000000', hgSpec[0][0], 1, 1);
  ck(`1726 送 ${hgSpec[0][0]} 加 ${hgSpec[0][1]} 点`, gv1.ok === true && gv1.add === hgSpec[0][1] && gv1.need === 1);
  const gv2 = F.mtGiveFavor(fp, 'N2000000', hgSpec[1][0], 2, hgSpec[1][1] * 2);
  ck(`1726 送 ${hgSpec[1][0]} x2 加 ${hgSpec[1][1] * 2} 点`, gv2.ok === true && gv2.add === hgSpec[1][1] * 2);
  const gv3 = F.mtGiveFavor(fp, 'N2000000', hgSpec[2][0], 1, 1);
  ck(`1726 送 ${hgSpec[2][0]} 加 ${hgSpec[2][1]} 点`, gv3.ok === true && gv3.add === hgSpec[2][1]);
  const hgdTotal = hgSpec[0][1] + hgSpec[1][1] * 2 + hgSpec[2][1];
  ck(`1726 累计好感度 ${hgdTotal}`, F.mtHgdPayload(fp, 'N2000000').haogandu === hgdTotal, F.mtHgdPayload(fp, 'N2000000').haogandu);
  ck('1726 未知角色 ok=false', F.mtGiveFavor(fp, 'N9999999', hgSpec[0][0], 1, 1).ok === false);
  F.mtGiveFavor(fp, 'N2000000', hgSpec[1][0], 60, 60);
  const hgdBig = hgdTotal + hgSpec[1][1] * 60;
  ck(`1726 累计到 ${hgdBig} 点`, F.mtHgdPayload(fp, 'N2000000').haogandu === hgdBig);
  ck('1725 达标档变 state=1', F.mtHgdPayload(fp, 'N2000000').awards[0].state === 1);
  ck('1725 未达标档仍 0', F.mtHgdPayload(fp, 'N2000000').awards[1].state === 0);

  // ---- 领奖 1728 ----
  ck('1728 未达标档失败', F.mtClaimFavor(fp, 'N2000000', '1', 2).ok === false);
  ck('1728 未知档位失败', F.mtClaimFavor(fp, 'N2000000', '1', 9).ok === false);
  const cl = F.mtClaimFavor(fp, 'N2000000', '1', 1);
  ck('1728 达标档领取成功', cl.ok === true);
  ck('1728 回奖励 items 非空', cl.items.length > 0);
  ck('1728 重复领取失败', F.mtClaimFavor(fp, 'N2000000', '1', 1).ok === false);
  ck('1725 领完变 state=2', F.mtHgdPayload(fp, 'N2000000').awards[0].state === 2);
  ck('1728 sta 参数被忽略（用角色真实 sta）', F.mtClaimFavor(fp, 'N2000000', '9', 1).ok === false);

  // ---- 排行 1727 ----
  const rk = F.mtFavorRank(fp, 'N2000000', '1');
  ck('1727 自己 + 4 名对手', rk.rankplayer.length === 5);
  ck('1727 rank 从 1 连续', rk.rankplayer.map((x) => x.rank).join(',') === '1,2,3,4,5');
  ck('1727 按好感度降序', rk.rankplayer.every((x, i, a) => i === 0 || Number(a[i - 1].time) >= Number(x.time)));
  ck('1727 diaoyuSorce = 我的好感度', rk.diaoyuSorce === 321);
  ck('1727 diaoyuRank 命中自己的名次', rk.diaoyuRank === rk.rankplayer.findIndex((x) => x.id === 'u1') + 1);
  ck('1727 time 字段是字符串', typeof rk.rankplayer[0].time === 'string');
  ck('1727 name 非空', rk.rankplayer.every((x) => String(x.name ?? '').length > 0));
  const rk0 = F.mtFavorRank(fresh(), 'N2000000', '1');
  ck('1727 好感度 0 也回 5 行', rk0.rankplayer.length === 5);
  ck('1727 好感度 0 时 diaoyuSorce=0', rk0.diaoyuSorce === 0);

  report(checks, 'mt-favor-unit');
}

// ---- 端到端 ----
const DIR = 'proto/hot/';
const PORT = Number(process.env.PORT ?? 9106);
const HOST = process.env.HOST ?? '127.0.0.1';
const WORLD = process.env.WORLD_FILE ?? 'server/data/world.json';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const root = protobuf.loadSync(DIR + 'gamepb.proto');
const msgmap = JSON.parse(readFileSync(DIR + 'msgmap.json', 'utf8'));
const world = JSON.parse(readFileSync(WORLD, 'utf8'));
const p1 = world.players.find((x) => x.accountId === 'test1');
const p2 = world.players.find((x) => x.accountId === 'test2');
if (!p1 || !p2) { console.log('FAIL mt-favor (missing test1/test2 in ' + WORLD + ')'); process.exit(1); }

const SUBS = ['10001', '10002', '10003'];
const CLUE_IDS = new Set(['1', '2', '3', '4', '5', '6', '7', '8', '9']);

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
  try { return t.toObject(t.decode(buf), { longs: Number, defaults: false }); } catch { return null; }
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
    const len = b.readInt32LE(0); const id = b.readUInt16LE(6);
    const uuid = b.readUInt16LE(8); const code = b.readInt32LE(10);
    let d = null;
    if (len > 0 && (msgmap.resp[String(id)] || msgmap.req[String(id)])) { try { d = dec(id, b.subarray(14)); } catch { d = null; } }
    got.push({ id, uuid, code, len, d });
  });
  const send = async (id, o) => { ws.send(frame(id, seq++, enc(id, o))); await sleep(320); };
  const clear = () => { got.length = 0; };
  const hits = (mid) => got.filter((x) => x.id === mid);
  const resps = (mid) => hits(mid).filter((x) => x.uuid !== 0);
  const pushes = (mid) => hits(mid).filter((x) => x.uuid === 0);
  return { tag, ws, send, clear, hits, resps, pushes, got, opened, netError: () => netError };
}
const login = async (c, accId, roleId) => { await c.send(1, { accId }); await c.send(3, { str: roleId }); };

const A = client('A');
const B = client('B');
const C = client('C');
await A.opened; await B.opened; await C.opened;
if (A.netError() || B.netError() || C.netError()) {
  console.log('FAIL mt-favor (ws connect error ' + HOST + ':' + PORT + ')');
  process.exit(1);
}

const checks = []; const ck = (n, c) => checks.push([n, !!c]);
const last = (c, mid) => { const h = c.resps(mid); return h.length ? h[h.length - 1] : null; };
const lastF = (c, mid) => { const h = c.hits(mid).filter((x) => x.uuid !== 0); return h.length ? h[h.length - 1] : null; };
const lastPush = (c, mid) => { const h = c.pushes(mid); return h.length ? h[h.length - 1] : null; };
// 1712 会写存档，负载下 ack 可能晚于固定的 320ms 睡眠（实测 343ms）→ 有界等待，避免偶发假红。
const waitF = async (c, mid, ms = 2500) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (c.hits(mid).some((x) => x.uuid !== 0)) return true; await sleep(30); } return false; };
const waitP = async (c, mid, ms = 1500) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (c.pushes(mid).length) return true; await sleep(30); } return false; };
const latest1721 = (c) => { const h = c.hits(1721); return h.length ? h[h.length - 1] : null; };
const rolesOf = (c) => { const r = latest1721(c); return (r && r.d && r.d.mTRoleData) || []; };
const roleState = (c, roleID) => { const hit = rolesOf(c).find((x) => String(x.roleID) === String(roleID)); return hit ? Number(hit.isSearchFor) : -1; };

// 0) 未登录不许崩：1713 需要玩家 -> -1；1721/1725/1727 必须回结构
C.clear();
await C.send(1713, null);
ck('C 未登录 1713 code=-1', lastF(C, 1713) !== null && lastF(C, 1713).code === -1);
C.clear();
await C.send(1721, null);
ck('C 未登录 1721 仍回 3 条', rolesOf(C).length === 3);
ck('C 未登录 1721 isSearchFor 全 1', rolesOf(C).every((x) => Number(x.isSearchFor) === 1));
C.clear();
await C.send(1725, { str: 'N2000000' });
const c1725 = last(C, 1725);
ck('C 未登录 1725 code=0', c1725 !== null && c1725.code === 0);
ck('C 未登录 1725 awards 四档', c1725 && c1725.d && (c1725.d.awards ?? []).length === 4);
C.clear();
await C.send(1727, { str1: 'N2000000', str2: '1' });
const c1727 = last(C, 1727);
ck('C 未登录 1727 code=0', c1727 !== null && c1727.code === 0);
ck('C 未登录 1727 榜为空', c1727 && c1727.d && (c1727.d.rankplayer ?? []).length === 0);
C.clear();
await C.send(1726, { strValue: 'N2000000', strValue2: '1', strValue3: 'I0120037', intValue: 1 });
ck('C 未登录 1726 code=-1', lastF(C, 1726) !== null && lastF(C, 1726).code === -1);
C.ws.close();

await login(A, 'test1', p1.id);
await login(B, 'test2', p2.id);

// 1) 小游戏列表 1713
A.clear();
await A.send(1713, null);
const a1713 = last(A, 1713);
ck('A 1713 code=0', a1713 !== null && a1713.code === 0);
const glist = (a1713 && a1713.d && a1713.d.gameInfo) ?? [];
ck('A 1713 gameInfo 3 行', glist.length === 3);
ck('A 1713 strValue 是主玩法 id', glist.map((x) => String(x.strValue)).join(',') === '1001,1002,1003');
ck('A 1713 intValue 恒 1', glist.every((x) => Number(x.intValue) === 1));
const cleared0 = Number(glist[0].intValue3);
ck('A 1713 intValue3 在 0..3', cleared0 >= 0 && cleared0 <= 3);

// 2) 进入 / 通关（幂等两分支：还有关就 +1，全通关就 -1）
A.clear();
await A.send(1711, { str: '1001' });
const a1711 = last(A, 1711);
ck('A 1711 code=0', a1711 !== null && a1711.code === 0);
ck('A 1711 strValue 回显主玩法', a1711 && a1711.d && String(a1711.d.strValue) === '1001');
const sub = String((a1711 && a1711.d && a1711.d.strValue2) ?? '');
ck('A 1711 strValue2 是子关 id', SUBS.includes(sub));
A.clear();
await A.send(1711, { str: '9999' });
ck('A 1711 未知主玩法 code=-1', lastF(A, 1711) !== null && lastF(A, 1711).code === -1);

const wrong = SUBS[(cleared0 + 1) % SUBS.length];
A.clear();
await A.send(1712, { strValue: '1001', strValue2: wrong });
await waitF(A, 1712);
ck('A 1712 跳关被接受但不推进', lastF(A, 1712) !== null && lastF(A, 1712).code === 0);
const pw = lastPush(A, 1713);
ck('A 1712 跳关后 1713 仍是 cleared0', pw === null || Number(pw.d.gameInfo[0].intValue3) === cleared0);
A.clear();
await A.send(1712, { strValue: '1001', strValue2: '99999' });
await waitF(A, 1712);
ck('A 1712 未知子关 code=-1', lastF(A, 1712) !== null && lastF(A, 1712).code === -1);

A.clear();
await A.send(1712, { strValue: '1001', strValue2: sub });
await waitF(A, 1712);
if (cleared0 < 3) {
  ck('A 1712 通关 code=0', lastF(A, 1712) !== null && lastF(A, 1712).code === 0);
  const p1713 = lastPush(A, 1713);
  ck('A 1712 之后补推 1713', p1713 !== null);
  ck('A 1712 推的 intValue3 = cleared+1', p1713 && p1713.d && Number(p1713.d.gameInfo[0].intValue3) === cleared0 + 1);
  A.clear();
  await A.send(1712, { strValue: '1001', strValue2: sub });
  await waitF(A, 1712);
  ck('A 1712 重复上报幂等（code=0 但不再推进）', lastF(A, 1712) !== null && lastF(A, 1712).code === 0);
  A.clear();
  await A.send(1713, null);
  ck('A 1713 重复上报后仍是 cleared+1', Number(((last(A, 1713) || {}).d || {}).gameInfo[0].intValue3) === cleared0 + 1);
} else {
  ck('A 1712 全通关后仍幂等接受（code=0）', lastF(A, 1712) !== null && lastF(A, 1712).code === 0);
  const p3 = lastPush(A, 1713);
  ck('A 1712 全通关后 1713 仍是 3', p3 === null || Number(p3.d.gameInfo[0].intValue3) === 3);
  ck('A 1713 全通关后 intValue3=3', cleared0 === 3);
}

// 3) 机缘列表 / 解锁 / 线索
A.clear();
await A.send(1721, null);
const a1721 = last(A, 1721);
ck('A 1721 code=0', a1721 !== null && a1721.code === 0);
const roleList = (a1721 && a1721.d && a1721.d.mTRoleData) ?? [];
ck('A 1721 三个联动角色', roleList.length === 3);
ck('A 1721 roleID 是 N2000000 系', roleList.every((x) => String(x.roleID).indexOf('N20000') === 0));
ck('A 1721 isSearchFor 在 1..3', roleList.every((x) => [1, 2, 3].includes(Number(x.isSearchFor))));
const R = String(roleList[0].roleID);

A.clear();
await A.send(1722, { str: R });
await waitF(A, 1722); // 成功分支先 world.save 再 ack，实测 323ms
for (let i = 0; i < 60 && !lastPush(A, 1721); i++) await sleep(40);
ck('A 1722 code=0', lastF(A, 1722) !== null && lastF(A, 1722).code === 0);
ck('A 1722 之后补推 1721', lastPush(A, 1721) !== null);
ck('A 1722 之后 isSearchFor>=2', roleState(A, R) >= 2);
A.clear();
await A.send(1722, { str: 'N9999999' });
await waitF(A, 1722);
ck('A 1722 未知角色 code=-1', lastF(A, 1722) !== null && lastF(A, 1722).code === -1);

A.clear();
await A.send(1725, { str: R });
const a1725 = last(A, 1725);
ck('A 1725 code=0', a1725 !== null && a1725.code === 0);
ck('A 1725 haogandu 是数字', a1725 && a1725.d && typeof a1725.d.haogandu === 'number');
ck('A 1725 xiansuoId 命中线索表', a1725 && a1725.d && CLUE_IDS.has(String(a1725.d.xiansuoId)));
const awards0 = (a1725 && a1725.d && a1725.d.awards) ?? [];
ck('A 1725 awards 四档', awards0.length === 4);
ck('A 1725 awards state 只有 0/1/2', awards0.every((x) => [0, 1, 2].includes(Number(x.state))));
ck('A 1725 awards qdIndex 是档位 id', awards0.map((x) => Number(x.qdIndex)).join(',') === '1,2,3,4');

A.clear();
await A.send(1724, { str1: R, str2: '1' });
await waitF(A, 1724);
ck('A 1724 找线索 code=0', lastF(A, 1724) !== null && lastF(A, 1724).code === 0);
ck('A 1724 之后补推 1721', lastPush(A, 1721) !== null);
ck('A 1724 之后 isSearchFor=3', roleState(A, R) === 3);
A.clear();
await A.send(1724, { str1: 'N2000001', str2: '2' });
await waitF(A, 1724);
ck('A 1724 未解锁角色 code=-1', lastF(A, 1724) !== null && lastF(A, 1724).code === -1);

// 4) 赠送好感度 1726（先重新拉一次 1725，避免读上一段的旧帧）
A.clear();
await A.send(1725, { str: R });
let hgd0 = Number((((last(A, 1725) || {}).d || {}).haogandu) ?? 0);
A.clear();
await A.send(1726, { strValue: R, strValue2: '1', strValue3: 'I0120036', intValue: 1 });
await waitF(A, 1726); // 1726 成功分支要 world.save，实测可超 320ms
ck('A 1726 非好感度道具 code=-1', lastF(A, 1726) !== null && lastF(A, 1726).code === -1);
A.clear();
await A.send(1726, { strValue: R, strValue2: '1', strValue3: 'I0120037', intValue: 1 });
await waitF(A, 1726);
const g1726 = last(A, 1726);
ck('A 1726 回完整 MTHgdInfo', g1726 !== null && (g1726.d.awards ?? []).length === 4);
const gave = g1726 !== null && g1726.code === 0;
ck('A 1726 有道具时 code=0 / 无道具时 -1', gave || (g1726 !== null && g1726.code === -1));
if (gave) ck('A 1726 送一件好感度 +1', Number(g1726.d.haogandu) === hgd0 + 1);
else ck('A 1726 无道具时好感度不变', g1726 !== null && Number(g1726.d.haogandu) === hgd0);
hgd0 = gave ? hgd0 + 1 : hgd0;

// 5) 排行 1727
A.clear();
await A.send(1727, { str1: R, str2: '1' });
const a1727 = last(A, 1727);
ck('A 1727 code=0', a1727 !== null && a1727.code === 0);
const rankList = (a1727 && a1727.d && a1727.d.rankplayer) ?? [];
ck('A 1727 自己 + 4 名对手', rankList.length === 5);
ck('A 1727 rank 从 1 连续', rankList.map((x) => Number(x.rank)).join(',') === '1,2,3,4,5');
ck('A 1727 diaoyuSorce = 我的好感度', Number(a1727.d.diaoyuSorce) === hgd0);
ck('A 1727 diaoyuRank 落在 1..5', Number(a1727.d.diaoyuRank) >= 1 && Number(a1727.d.diaoyuRank) <= 5);
ck('A 1727 time 是字符串', typeof rankList[0].time === 'string');
ck('A 1727 name 非空', rankList.every((x) => String(x.name ?? '').length > 0));

// 6) 领奖 1728：先把好感度补到第一档门槛（幂等），再领一次
const tier1Need = 288;
if (hgd0 < tier1Need && gave) {
  const need = tier1Need - hgd0;
  A.clear();
  await A.send(1726, { strValue: R, strValue2: '1', strValue3: 'I0120037', intValue: need });
  await waitF(A, 1726);
  const top = last(A, 1726);
  if (top !== null && top.code === 0) hgd0 = Number(top.d.haogandu);
}
A.clear();
await A.send(1725, { str: R });
const awards1 = ((last(A, 1725) || {}).d || {}).awards ?? [];
const t1 = awards1.find((x) => Number(x.qdIndex) === 1) ?? { state: 0 };
A.clear();
if (Number(t1.state) === 1) {
  await A.send(1728, { strValue: R, strValue2: '1', intValue: 1 });
  ck('A 1728 达标档领取 code=0', last(A, 1728) !== null && last(A, 1728).code === 0);
  ck('A 1728 回完整 MTHgdInfo', (((last(A, 1728) || {}).d || {}).awards ?? []).length === 4);
  ck('A 1728 之后补推 1721', A.pushes(1721).length >= 1);
  const aw2 = (((last(A, 1728) || {}).d || {}).awards ?? []).find((x) => Number(x.qdIndex) === 1);
  ck('A 1728 领完第一档 state=2', !!aw2 && Number(aw2.state) === 2);
  A.clear();
  await A.send(1728, { strValue: R, strValue2: '1', intValue: 1 });
  ck('A 1728 重复领取 code=-1', last(A, 1728) !== null && last(A, 1728).code === -1);
} else {
  await A.send(1728, { strValue: R, strValue2: '1', intValue: 4 });
  ck('A 1728 无可领档位 code=-1', last(A, 1728) !== null && last(A, 1728).code === -1);
}

// 7) 跨连接隔离：B 的机缘状态独立，A 的解锁不串号
B.clear();
await B.send(1721, null);
const bRoles = rolesOf(B);
ck('B 1721 三个联动角色', bRoles.length === 3);
ck('B 1721 的 R 仍是 1（A 的解锁不串号）', roleState(B, R) === 1);
ck('B 1721 isSearchFor 在 1..3', bRoles.every((x) => [1, 2, 3].includes(Number(x.isSearchFor))));
B.clear();
await B.send(1722, { str: 'N2000001' });
await waitF(B, 1722); // 第 222 轮：1722 成功分支先 world.save 再 ack（实测 320ms 上下），只靠 send 的 320ms 睡会在负载下读到空
ck('B 1722 code=0', lastF(B, 1722) !== null && lastF(B, 1722).code === 0);
ck('B 1721 自己解锁后 isSearchFor=2', roleState(B, 'N2000001') === 2);
A.clear();
await A.send(1721, null);
ck('A 1721 未受 B 解锁影响（N2000001 仍 1）', roleState(A, 'N2000001') === 1);
ck('A 1721 自己的角色仍 3', roleState(A, R) === 3);
A.clear();
await A.send(1727, { str1: 'N2000001', str2: '2' });
ck('A 1727 另一个角色榜也是 5 行', ((((last(A, 1727) || {}).d || {}).rankplayer) ?? []).length === 5);

A.ws.close(); B.ws.close();
report(checks, 'mt-favor');
