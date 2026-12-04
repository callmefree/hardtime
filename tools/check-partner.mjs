// tools/check-partner.mjs - 第 105 轮：伙伴（助战）名单 —— 幻境 944/945/946/947/948 + 世界 Boss 战灵 1839/1840/1841
//   node tools/check-partner.mjs --unit      纯逻辑单测 server/src/partner.ts（不起服务）
//   PORT=9100 WORLD_FILE=... node tools/check-partner.mjs
// 断言依据（client-hot 抠出来的消费者）：
//   HuanjingHuobanView.refresh -> players 与 skillPrograms 同长同序（renderListItem 用 skillPrograms[i]）
//   HuanJingHuobanItem  -> 946/947/948（幻境）与 1840/1841/1839（战灵）走同一套 UI，只按 isWorldBoss 换号
//   HuanJingTiaoZhanDlg -> 944 取当前队伍；945 取候选名单（code=0 才弹面板）
//   WorldBossSubView    -> 1838 取候选；1837 取参战队伍（本轮起读真实战灵队伍）
//   199 Int2StrMsg{intValue=方案序号, intValue2=PARTNER_SCENE(3 幻境 / 4 试炼), strValue=伙伴 id}
import WebSocket from 'ws';
import protobuf from 'protobufjs';
import { readFileSync } from 'node:fs';

const UNIT = process.argv.includes('--unit');
const checks = [];
const ck = (name, cond) => checks.push([name, !!cond]);
const mk = (id) => ({
  id, accountId: id, name: 'name-' + id, lv: 80, race: 1, vocation: 1, sex: 1, exp: 0,
  mapId: 'm1001', mapX: 0, mapY: 0, money: 0, gold: 0, createdAt: 0,
  items: [], tasks: [], acceptable: [], doneTasks: [], skills: [], partnerTeams: undefined,
});

if (UNIT) {
  const M = await import('../server/src/modules/skill_talent/partner.ts');
  const R = await import('../server/src/modules/shared/room/rooms.ts');
  const W = await import('../server/src/modules/shared/combat/worldboss.ts');
  const ids = R.partnerCatalog().map((r) => r.gid);

  // 1) 常量与候选名单
  ck('幻境上限 2', M.PK_MAX_HJ === 2);
  ck('战灵上限 2', M.PK_MAX_WB === 2);
  ck('幻境场景号 3', M.PK_SCENE_HJ === 3);
  ck('试炼场景号 4', M.PK_SCENE_WB === 4);
  ck('战灵存档键 wb:0', M.PK_WB_KEY === 'wb:0');
  ck('幻境存档键 hj:<type>', M.pkHjKey(1) === 'hj:1' && M.pkHjKey('3') === 'hj:3');
  const roster = M.pkRosterPayload();
  ck('945 候选三人', roster.players.length === 3);
  ck('945 skillPrograms 与 players 同长', roster.skillPrograms.length === roster.players.length);
  ck('945 候选 id = partnerCatalog', roster.players.map((v) => v.playerMsg.id).join(',') === ids.join(','));
  ck('945 每项方案表两套', roster.skillPrograms.every((s) => s.list.length === 2));
  ck('945 方案 1 基且带名字', roster.skillPrograms[0].list[0].intValue === 1 && roster.skillPrograms[0].list[0].strValue === '方案一');
  ck('945 方案二 strValue', roster.skillPrograms[0].list[1].strValue === '方案二');

  // 2) 入队 / 上限 / 幂等
  const p = mk('pa');
  ck('初始空队', M.pkTeam(p, 'hj:1').length === 0);
  ck('初始队伍载荷 players 为空', M.pkTeamPayload(p, 'hj:1').players.length === 0);
  const noId = M.pkJoin(p, 'hj:1', 'rb-nope', 1, M.PK_MAX_HJ);
  ck('非法伙伴 id 被拒', noId.ok === false && noId.full === false);
  const j1 = M.pkJoin(p, 'hj:1', ids[0], 1, M.PK_MAX_HJ);
  ck('入队第一个成功', j1.ok === true);
  ck('队伍记录到存档', JSON.stringify(p.partnerTeams['hj:1']) === JSON.stringify([ids[0]]));
  const j2 = M.pkJoin(p, 'hj:1', ids[1], 2, M.PK_MAX_HJ);
  ck('入队第二个成功', j2.ok === true);
  const j3 = M.pkJoin(p, 'hj:1', ids[2], 1, M.PK_MAX_HJ);
  ck('第三人超上限 full', j3.ok === false && j3.full === true);
  const j1b = M.pkJoin(p, 'hj:1', ids[0], 2, M.PK_MAX_HJ);
  ck('重复加入幂等', j1b.ok === true);
  ck('重复加入不撑大队伍', M.pkTeam(p, 'hj:1').length === 2);
  ck('重复加入更新方案序号', M.pkProgramOf(p, ids[0]) === 2);
  ck('按类型分键互不影响', M.pkTeam(p, 'hj:2').length === 0);
  const tp = M.pkTeamPayload(p, 'hj:1');
  ck('队伍载荷两人', tp.players.length === 2);
  ck('队伍载荷顺序 = 入队顺序', tp.players.map((v) => v.playerMsg.id).join(',') === ids.slice(0, 2).join(','));
  ck('队伍载荷 skillPrograms 同长', tp.skillPrograms.length === 2);
  ck('队伍载荷 skillDef/moNeng 为空数组', Array.isArray(tp.skillDefPrograms) && tool0(tp.skillDefPrograms) && tool0(tp.moNengDefPrograms));
  ck('队伍 ViewPlayer 有战力', Number(tp.players[0].playerMsg.zhanli ?? 0) > 0);

  // 3) 移出 / 方案
  ck('移出不在队的伙伴返回 false', M.pkRemove(p, 'hj:1', ids[2]) === false);
  ck('移出在队的伙伴返回 true', M.pkRemove(p, 'hj:1', ids[1]) === true);
  ck('移出后只剩一个', M.pkTeam(p, 'hj:1').length === 1);
  ck('移出后仍能再入队', M.pkJoin(p, 'hj:1', ids[1], 1, M.PK_MAX_HJ).ok === true);
  ck('方案 0 越界被拒', M.pkUseProgram(p, ids[0], 0) === false);
  ck('方案 10 越界被拒', M.pkUseProgram(p, ids[0], 10) === false);
  ck('方案非法伙伴被拒', M.pkUseProgram(p, 'rb-nope', 1) === false);
  ck('方案 1 合法', M.pkUseProgram(p, ids[0], 1) === true && M.pkProgramOf(p, ids[0]) === 1);
  const up = M.pkUsedPayload(ids[0], 2, M.PK_SCENE_HJ);
  ck('199 载荷三字段', up.intValue === 2 && up.intValue2 === 3 && up.strValue === ids[0]);

  // 4) 世界 Boss：1837 用真实战灵队伍，1838 仍是全量候选
  const q = mk('pb');
  ck('战灵键独立', M.pkTeam(q, M.PK_WB_KEY).length === 0);
  M.pkJoin(q, M.PK_WB_KEY, ids[2], 1, M.PK_MAX_WB);
  const t37 = W.wbTeamPayload(q, '', false);
  ck('1837 队伍 = 自己 + 战灵', t37.players.length === 2);
  ck('1837 第二位是入队的战灵', t37.players[1].playerMsg.id === ids[2]);
  ck('1837 skillPrograms 同长', t37.skillPrograms.length === t37.players.length);
  const t38 = W.wbTeamPayload(q, '', true);
  ck('1838 候选不受队伍影响（全量佣兵）', t38.players.length === 1 + R.partnerCatalog().length);
  const q2 = mk('pc');
  const t37b = W.wbTeamPayload(q2, '', false);
  ck('未配队伍时 1837 退回自动配人', t37b.players.length >= 1);

  const bad = checks.filter(([, ok]) => !ok);
  for (const [n, ok] of checks) if (!ok) console.log('  FAIL ' + n);
  console.log('unit ' + (checks.length - bad.length) + '/' + checks.length);
  if (bad.length) { console.log('FAIL partner-unit'); process.exit(1); }
  console.log('PASS partner-unit');
  process.exit(0);
}
function tool0(a) { return Array.isArray(a) && a.length === 0; }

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
if (!p1 || !p2) { console.log('FAIL partner (missing test1/test2 in ' + WORLD + ')'); process.exit(1); }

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
  // F13①：固定 sleep 会在登录推送积压时漏读回帧（第 229 轮 acc16 的 945 假红）。
  // 有 resp/req 类型的号按 uuid（或服务端 uuid=0 广播）做有界轮询；无类型号仍保留短 sleep。
  const send = async (id, o) => {
    const u = seq++;
    const hitCount = () => got.filter((x) => x.id === id && (x.uuid === u || x.uuid === 0)).length;
    const before = hitCount();
    ws.send(frame(id, u, enc(id, o)));
    if (!msgmap.resp[String(id)] && !msgmap.req[String(id)]) { await sleep(160); return u; }
    const t0 = Date.now();
    while (Date.now() - t0 < 3000 && !netError && hitCount() <= before) await sleep(30);
    return u;
  };
  const clear = () => { got.length = 0; };
  const hits = (mid) => got.filter((x) => x.id === mid);
  const resps = (mid) => hits(mid).filter((x) => x.d !== null);
  const last = (mid) => { const h = resps(mid); return h.length ? h[h.length - 1].d : null; };
  const lastF = (mid) => { const h = hits(mid); return h.length ? h[h.length - 1] : null; };
  const pushes = (mid) => hits(mid).filter((x) => x.uuid === 0);
  const pushD = (mid) => { const h = pushes(mid).filter((x) => x.d !== null); return h.length ? h[h.length - 1].d : null; };
  return { tag, ws, send, clear, hits, resps, last, lastF, pushes, pushD, got, opened, netError: () => netError };
}
const login = async (c, accId, roleId) => { await c.send(1, { accId }); await c.send(3, { str: roleId }); };
const idsOf = (d) => (d?.players ?? []).map((v) => String(v?.playerMsg?.id ?? ''));
// 有界等待：服务端回包偶发拖到 800ms，固定 sleep 会假红
const waitF = async (c, mid, ms = 2500) => {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) { const h = c.hits(mid); if (h.length) return h[h.length - 1]; await sleep(40); }
  return null;
};
const waitP = async (c, mid, ms = 1800) => {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) { const h = c.pushes(mid).filter((x) => x.d !== null); if (h.length) return h[h.length - 1].d; await sleep(40); }
  return null;
};

const A = client('A'), B = client('B'), C = client('C');
await Promise.all([A.opened, B.opened, C.opened]);
if (A.netError()) { console.log('FAIL partner (cannot connect ' + HOST + ':' + PORT + ')'); process.exit(1); }
await login(A, 'test1', p1.id);
await login(B, 'test2', p2.id);
const CAT = ['rb-tf-1', 'rb-tf-2', 'rb-tf-3'];
const wipe = async (c) => {
  for (const id of CAT) { await c.send(947, { strValue: id, intValue: 1 }); await c.send(1841, { str: id }); }
};
await wipe(A);
await wipe(B);

// 1) 未登录连接：945 / 944 都只回 code=-1（客户端 code!=0 不弹面板）
C.clear();
await C.send(945, { str: 'fhjzc10001' });
ck('未登录 945 code=-1', C.lastF(945)?.code === -1);
await C.send(944, { it1: 1, it2: 1 });
ck('未登录 944 code=-1', C.lastF(944)?.code === -1);

// 2) 候选名单（945）：三人、同长同序、每项两套方案
A.clear();
await A.send(945, { str: 'fhjzc10001' });
const roster = A.last(945);
ck('945 code=0', A.lastF(945)?.code === 0);
ck('945 三人', idsOf(roster).length === 3);
ck('945 id 与佣兵表一致', idsOf(roster).join(',') === CAT.join(','));
ck('945 skillPrograms 同长', (roster?.skillPrograms ?? []).length === 3);
ck('945 每项两套方案', (roster?.skillPrograms ?? []).every((s) => (s.list ?? []).length === 2));
ck('945 方案 1 基', Number((roster?.skillPrograms ?? [{}])[0]?.list?.[0]?.intValue ?? 0) === 1);
ck('945 ViewPlayer 带职业', (roster?.players ?? []).every((v) => Number(v?.playerMsg?.vocation ?? 0) > 0));

// 3) 944 初始空队
A.clear();
await A.send(944, { it1: 1, it2: 1 });
ck('944 初始空队', idsOf(A.last(944)).length === 0);

// 4) 946 入队两人，第三人超上限
A.clear();
await A.send(946, { strValue: CAT[0], intValue: 1, intValue2: 1, strValue2: 'fhjzc10001' });
const j1 = A.last(946);
ck('946 第一人 code=0', A.lastF(946)?.code === 0);
ck('946 回队伍一人', idsOf(j1).join(',') === CAT[0]);
ck('946 回包 skillPrograms 同长', (j1?.skillPrograms ?? []).length === 1);
A.clear();
await A.send(946, { strValue: CAT[1], intValue: 2, intValue2: 1, strValue2: 'fhjzc10001' });
ck('946 第二人 code=0', A.lastF(946)?.code === 0);
ck('946 回队伍两人', idsOf(A.last(946)).join(',') === CAT.slice(0, 2).join(','));
A.clear();
await A.send(946, { strValue: CAT[2], intValue: 1, intValue2: 1, strValue2: 'fhjzc10001' });
ck('946 第三人超上限 code=-1', A.lastF(946)?.code === -1);
ck('946 超上限后队伍仍是两人', idsOf(A.last(946)).length === 2);
A.clear();
await A.send(946, { strValue: 'rb-nope', intValue: 1, intValue2: 1, strValue2: 'fhjzc10001' });
ck('946 非法伙伴 code=-1', A.lastF(946)?.code === -1);

// 5) 944 读回队伍；按类型分键（type=2 仍是空队）
A.clear();
await A.send(944, { it1: 1, it2: 2 });
ck('944 读回两人', idsOf(A.last(944)).join(',') === CAT.slice(0, 2).join(','));
A.clear();
await A.send(944, { it1: 2, it2: 1 });
ck('944 类型 2 独立空队', idsOf(A.last(944)).length === 0);

// 6) 947 移出
A.clear();
await A.send(947, { strValue: CAT[1], intValue: 1 });
ck('947 移出 code=0', A.lastF(947)?.code === 0);
ck('947 移出后剩一人', idsOf(A.last(947)).join(',') === CAT[0]);
A.clear();
await A.send(947, { strValue: CAT[1], intValue: 1 });
ck('947 重复移出 code=-1', A.lastF(947)?.code === -1);

// 7) 948 方案：成功推 199（幻境场景 3），越界 -1
B.clear();
A.clear();
await A.send(948, { strValue: CAT[0], intValue2: 2, intValue: 1 });
// 948 的 code=0 是空载荷 ack 帧（ctx.ack 不写 traffic log），登录后的推送积压会让它晚于
// send() 里那个固定 320ms 才到——必须用有界轮询，不能用固定 sleep（第 225 轮实测）。
ck('948 code=0', (await waitF(A, 948))?.code === 0);
const p199 = await waitP(A, 199, 1800);
ck('948 后推 199', !!p199);
ck('199 方案序号 = 2', Number(p199?.intValue ?? 0) === 2);
ck('199 场景号 = 3（幻境）', Number(p199?.intValue2 ?? 0) === 3);
ck('199 伙伴 id = rb-tf-1', String(p199?.strValue ?? '') === CAT[0]);
A.clear();
await A.send(948, { strValue: CAT[0], intValue2: 0, intValue: 1 });
ck('948 方案 0 越界 code=-1', (await waitF(A, 948))?.code === -1);
ck('B 不收到 A 的 199 推送', B.pushes(199).length === 0);

// 8) 世界 Boss 战灵：1838 候选 / 1840 入队 / 1837 读队伍 / 1841 移出 / 1839 方案
A.clear();
await A.send(1838, null);
const wbRoster = A.last(1838);
ck('1838 code=0', A.lastF(1838)?.code === 0);
ck('1838 候选 = 自己 + 三人', idsOf(wbRoster).length === 4);
ck('1838 候选含三名佣兵', CAT.every((id) => idsOf(wbRoster).includes(id)));
ck('1838 skillPrograms 同长', (wbRoster?.skillPrograms ?? []).length === idsOf(wbRoster).length);
A.clear();
await A.send(1840, { strValue: CAT[2], intValue: 1 });
ck('1840 入队 code=0', A.lastF(1840)?.code === 0);
A.clear();
await A.send(1837, { str: '' });
const t37 = A.last(1837);
ck('1837 code=0', A.lastF(1837)?.code === 0);
ck('1837 队伍 = 自己 + 战灵', idsOf(t37).length === 2);
ck('1837 第二位是刚入队的战灵', idsOf(t37)[1] === CAT[2]);
ck('1837 skillPrograms 同长', (t37?.skillPrograms ?? []).length === idsOf(t37).length);
A.clear();
await A.send(1840, { strValue: CAT[0], intValue: 1 });
ck('1840 第二人 code=0', A.lastF(1840)?.code === 0);
A.clear();
await A.send(1840, { strValue: CAT[1], intValue: 1 });
ck('1840 第三人超上限 code=-1', A.lastF(1840)?.code === -1);
A.clear();
await A.send(1841, { str: CAT[2] });
ck('1841 移出 code=0', A.lastF(1841)?.code === 0);
A.clear();
await A.send(1837, { str: '' });
ck('1837 移出后只剩一个战灵', idsOf(A.last(1837)).length === 2 && idsOf(A.last(1837))[1] === CAT[0]);
B.clear();
A.clear();
await A.send(1839, { strValue: CAT[0], intValue: 2 });
ck('1839 code=0', A.lastF(1839)?.code === 0);
const p199b = await waitP(A, 199, 1800);
ck('1839 后推 199 场景号 = 4（试炼）', Number(p199b?.intValue2 ?? 0) === 4);
ck('1839 后推 199 方案序号 = 2', Number(p199b?.intValue ?? 0) === 2);
A.clear();
await A.send(1839, { strValue: CAT[0], intValue: -1 });
ck('1839 方案 -1 越界 code=-1', A.lastF(1839)?.code === -1);

// 9) 跨连接隔离：B 的幻境队伍与 A 互不影响
B.clear();
await B.send(944, { it1: 1, it2: 1 });
ck('B 幻境队伍独立为空', idsOf(B.last(944)).length === 0);
await B.send(946, { strValue: CAT[2], intValue: 1, intValue2: 1, strValue2: 'fhjzc10001' });
ck('B 入队 code=0', B.lastF(946)?.code === 0);
A.clear();
await A.send(944, { it1: 1, it2: 1 });
ck('A 队伍不受 B 影响', idsOf(A.last(944)).join(',') === CAT[0]);

// 10) 收尾：清空两人队伍，保证幂等
await wipe(A);
await wipe(B);
A.clear();
await A.send(944, { it1: 1, it2: 1 });
ck('收尾 A 幻境清空', idsOf(A.last(944)).length === 0);

for (const c of [A, B, C]) c.ws.close();
const bad = checks.filter(([, ok]) => !ok);
for (const [n, ok] of checks) if (!ok) console.log('  FAIL ' + n);
console.log('e2e ' + (checks.length - bad.length) + '/' + checks.length);
if (bad.length) { console.log('FAIL partner'); process.exit(1); }
console.log('PASS partner');
process.exit(0);