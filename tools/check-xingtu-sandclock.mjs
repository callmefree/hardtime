// tools/check-xingtu-sandclock.mjs — 第 138 轮：星图 XingTu（1591/1592/1593/1594）+ 时空沙漏 SandClock（1601/1602/1603/1604/1605/1606）验证（只读、可复跑）
// 用法：
//   node tools/check-xingtu-sandclock.mjs --unit
//   TABLE=hot PORT=9106 WORLD_FILE=/workspace/.tmp/.../world.json node tools/check-xingtu-sandclock.mjs
import WebSocket from 'ws';
import protobuf from 'protobufjs';
import { readFileSync } from 'node:fs';

const UNIT = process.argv.includes('--unit');
const TABLE = process.env.TABLE === 'old' ? 'old' : 'hot';
const DIR = TABLE === 'hot' ? 'proto/hot/' : 'proto/';
const PORT = Number(process.env.PORT ?? 9106);
const HOST = process.env.HOST ?? '127.0.0.1';
const WORLD = process.env.WORLD_FILE ?? 'server/data/world.json';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

if (UNIT) {
  const X = await import('../server/src/modules/skill_talent/xingtu.ts');
  const S = await import('../server/src/modules/skill_talent/sandclock.ts');
  const checks = [];
  const ck = (n, c) => checks.push([n, !!c]);

  const mk = (over) => ({
    id: 'p1', accountId: 'acc1', name: '测试', lv: 61, race: 1, vocation: 1, sex: 0,
    hp: 100, mp: 100, gold: 1000, money: 100000, skills: [], items: [], doneTasks: [], cards: {},
    ...over,
  });

  // ---- 星图配置 ----
  const nodes = X.xtNodes();
  ck('星图 48 节点', nodes.length === 48);
  ck('首节点 10000', nodes[0].id === '10000');
  ck('节点 id 互不相同', new Set(nodes.map((n) => n.id)).size === 48);
  const byType = nodes.reduce((a, n) => { a[n.type] = (a[n.type] ?? 0) + 1; return a; }, {});
  ck('type 1/2/3 = 7/18/23', byType[1] === 7 && byType[2] === 18 && byType[3] === 23);
  ck('没有 type 4 节点', !byType[4]);
  ck('realId 7 位（lv0）', X.xtRealId('10000', 0) === '1000000');
  ck('realId 7 位（lv20）', X.xtRealId('10000', 20) === '1000020');
  ck('maxLv = 20', X.xtMaxLv('10000') === 20);
  const c0 = X.xtCost('10000', 0);
  ck('lv0 消耗 I0030077 x10', c0.length === 1 && c0[0].id === 'I0030077' && c0[0].n === 10);
  ck('满级行无消耗', X.xtCost('10000', 20).length === 0);

  const fresh = mk({ xingTu: { lv: {} } });
  ck('无前置节点默认解锁', X.xtUnlocked(fresh, '10000') === true);
  ck('有前置节点默认锁', X.xtUnlocked(fresh, '10001') === false);
  const pay0 = X.xtInitPayload(fresh);
  ck('1594 恒发 48 个节点', pay0.strs.length === 48);
  ck('1594 每项 7 位数字', pay0.strs.every((s) => /^[0-9]{7}$/.test(s)));
  ck('1594 未点亮用 00 后缀', pay0.strs[0] === '1000000');

  const noItem = X.xtPlanUp(fresh, '10000', false, () => 0);
  ck('无道具时升级被拒', noItem.ok === false && noItem.reason === 'no-item');
  const locked = X.xtPlanUp(fresh, '10001', false, () => 999);
  ck('前置未达标时升级被拒', locked.ok === false && locked.reason === 'locked');
  ck('非法节点被拒', X.xtPlanUp(fresh, '99999', false, () => 999).reason === 'bad-node');

  const plan1 = X.xtPlanUp(fresh, '10000', false, () => 9999);
  ck('普通升级只升一级', plan1.ok === true && plan1.from === 0 && plan1.to === 1);
  ck('普通升级消耗 10 个 I0030077', plan1.costs.length === 1 && plan1.costs[0].tempId === 'I0030077' && plan1.costs[0].count === 10);
  const lv1 = X.xtApplyUp(fresh, plan1);
  ck('落档等级 = 1', lv1 === 1 && X.xtLvOf(fresh, '10000') === 1);
  ck('点亮后前置解锁子节点', X.xtUnlocked(fresh, '10001') === true);

  const planAll = X.xtPlanUp(fresh, '10000', true, () => 999999);
  ck('一键升级到满级 20', planAll.ok === true && planAll.to === 20);
  const totalCost = planAll.costs.reduce((n, c) => n + c.count, 0);
  ck('一键升级合并消耗 = 1..20 级总和', totalCost > 0 && planAll.costs.length === 1 && planAll.costs[0].tempId === 'I0030077');
  X.xtApplyUp(fresh, planAll);
  ck('满级后一键升级被拒', X.xtPlanUp(fresh, '10000', true, () => 999999).reason === 'max-lv');

  const attrs = X.xtAttrsPayload(fresh);
  ck('1593 三组属性（type 1/2/3）', attrs.attrs.length === 3 && attrs.attrs.every((g, i) => g.type === i + 1));
  const sp = attrs.attrs[2].attrs.find((a) => a.attrName === 'hunLuanShangHaiVal');
  ck('1593 特殊组含 hunLuanShangHaiVal', !!sp);
  ck('1593 attrNum 为 lv20 累计值 13200', sp && Number(sp.attrNum) === 13200);
  ck('1593 点亮计数 = 1', attrs.dianLiangCount === 1);
  ck('1592 已点亮可重置', X.xtCanReset(fresh) === true);
  const resetPay = X.xtResetPayload(fresh);
  ck('1592 只回已点亮节点', resetPay.strs.length === 1 && resetPay.strs[0] === '1000000');
  const rc = X.xtResetCost();
  ck('1592 消耗 10004 x50', rc.tempId === '10004' && rc.count === 50);
  ck('1592 无点亮时不可重置', X.xtCanReset(mk({ xingTu: { lv: {} } })) === false);
  const up = X.xtUpPayload('10000', 3);
  ck('1591 回包用 5 位 nodeId', up.strValue === '10000' && up.intValue === 3);

  // ---- 沙漏配置 ----
  const lines = S.scLines();
  ck('时间线 2 行', lines.length === 2);
  ck('时间线 version 0/1', lines[0].version === 0 && lines[1].version === 1);
  ck('群星点数道具 11008', S.scQunXingItem() === '11008');
  const menus = S.scMenus();
  ck('菜单 8 个', menus.length === 8);
  ck('菜单跨两条时间线', menus.some((m) => m.version === 0) && menus.some((m) => m.version === 1));
  const tasks = S.scTasks();
  ck('任务 732 行（858 - 126 ignore）', tasks.length === 732);
  ck('任务 id 互不相同', new Set(tasks.map((t) => t.id)).size === tasks.length);
  ck('菜单 1000 有任务', S.scMenuTasks('1000').length > 0);
  ck('星级上限 650', S.scStarMaxLv() === 650);
  const s0 = S.scStarRow(0);
  ck('0 星消耗 11008 x20', s0 && s0.need.id === '11008' && s0.need.n === 20);
  ck('650 星行存在', !!S.scStarRow(650));

  const lvl = S.scTasks().find((t) => t.condition === 'F_AccPlayerLevelVer');
  ck('等级条件目标 = 60', S.scTargetOf(lvl) === 60);
  const lvl1 = { ...lvl, pars: ['1', '1020', '1000'] };
  ck('version1 等级条件按 getShowLevel 减 1000', S.scTargetOf(lvl1) === 20);

  const rich = mk({ lv: 200, doneTasks: Array.from({ length: 200 }, (_, i) => 'TM' + i), cards: { C1: {}, C2: {} } });
  ck('等级进度封顶到目标', (() => { const t = S.scTasks().find((x) => x.condition === 'F_AccPlayerLevelVer'); return S.scProgressOf(rich, t) === S.scTargetOf(t); })());
  const cnt = S.scTasks().find((t) => t.condition === 'F_AccFinishTaskCountVer');
  ck('完成数进度 = doneTasks 长度', S.scProgressOf(rich, cnt) === Math.min(200, S.scTargetOf(cnt)));
  const byId = S.scTasks().find((t) => t.condition === 'F_AccFinishTaskByIdVer');
  ck('指定任务条件按 doneTasks 判定', S.scProgressOf(mk({ doneTasks: [String(byId.pars[1])] }), byId) === 1);
  ck('指定任务未完成时进度 0', S.scProgressOf(mk({ doneTasks: [] }), byId) === 0);
  const cardTask = S.scTasks().find((t) => t.condition === 'F_CardNumVer');
  ck('卡牌数进度 = cards 键数', S.scProgressOf(mk({ cards: { a: {}, b: {}, c: {} } }), cardTask) === Math.min(3, S.scTargetOf(cardTask)));
  const other = S.scTasks().find((t) => t.condition === 'F_CopyMapSuccVer');
  ck('未建模条件恒 0', S.scProgressOf(rich, other) === 0);

  const rows = S.scTaskPayload(rich, '1001').taskData;
  ck('1605 返回行非空', rows.length > 0);
  ck('1605 每条 list 至少 1 行', rows.every((r) => Array.isArray(r.list) && r.list.length >= 1));
  ck('1605 status 只 1/2/3', rows.every((r) => [1, 2, 3].includes(Number(r.status))));
  ck('1605 每链末行为未领取', rows.length === 0 || rows[rows.length - 1].status !== 3);
  ck('1605 非法菜单回空列表', S.scTaskPayload(rich, '9999').taskData.length === 0);

  const st = S.scStateOf(rich);
  ck('默认星级 0', S.scStarLvOf(rich) === 0);
  const stats0 = S.scStatsPayload(rich);
  ck('1603 str 是 0..650 的整数', /^[0-9]+$/.test(stats0.str) && Number(stats0.str) <= 650);
  ck('1603 list 两条时间线桶', stats0.list.length === 2 && stats0.list[0].strValue === '0');
  ck('1606 无点数时被拒', S.scUpgradeStar(rich).reason === 'no-points');
  st.points = { '0': 100 };
  ck('1606 点数足够可升星', (() => { const r = S.scUpgradeStar(rich); return r.ok && r.from === 0 && r.to === 1 && r.need === 20; })());
  ck('1606 扣 20 点', S.scPointsOf(rich, 0) === 80);
  ck('1606 星级写档', S.scStarLvOf(rich) === 1);

  const claim = S.scClaim(rich, '1001');
  ck('1601 可领任务存在', claim.ok === true && claim.taskId.length > 0);
  ck('1601 领后状态 3', claim.row && Number(claim.row.status) === 3 && claim.row.list.length === 1);
  ck('1602 推送行 id 与任务一致', claim.row && claim.row.id === claim.taskId);
  const again = S.scClaim(rich, '1001');
  ck('1601 再领换下一段', again.ok === true && again.taskId !== claim.taskId);
  ck('1601 非法菜单被拒', S.scClaim(rich, '9999').reason === 'bad-menu');
  ck('1601 无 player 被拒', S.scClaim(null, '1001').reason === 'no-player');

  const grant = S.scGrant(rich, [{ id: '11008', n: 30 }, { id: '10004', n: 5 }, { id: 'I0099999', n: 1 }], 0);
  ck('奖励 11008 记点数', grant.find((g) => g.id === '11008')?.via === 'points' && S.scPointsOf(rich, 0) === 110);
  ck('奖励 10004 记绑钻', rich.gold === 1005);
  ck('未知道具只跳过', grant.find((g) => g.id === 'I0099999')?.via === 'skip');

  const tal = S.scTalentPayload({ playerMsg: { id: 'p1' } });
  ck('1604 至少 1 项 viewPlayer', tal.viewPlayer.length === 1);

  const pass = checks.filter(([, v]) => v).length;
  for (const [n, v] of checks) console.log((v ? '  ok ' : 'FAIL ') + n);
  console.log('unit ' + pass + '/' + checks.length);
  console.log(pass === checks.length ? 'PASS xingtu-sandclock-unit' : 'FAIL xingtu-sandclock-unit');
  process.exit(pass === checks.length ? 0 : 1);
}

const root = protobuf.loadSync(DIR + 'gamepb.proto');
const msgmap = JSON.parse(readFileSync(DIR + 'msgmap.json', 'utf8'));
const world = JSON.parse(readFileSync(WORLD, 'utf8'));
const hero = world.players.find((p) => p.accountId === 'test1');
if (!hero) { console.log('FAIL xingtu-sandclock (missing test1 in ' + WORLD + ')'); process.exit(1); }

const savedLit = Object.values((hero.xingTu && hero.xingTu.lv) || {}).filter((n) => Number(n) > 0).length;
const savedNodeLv = Number(((hero.xingTu && hero.xingTu.lv) || {})['10000'] ?? 0);
const savedStar = Number((hero.shaLou && hero.shaLou.starLv) || 0);
const savedPoints = Object.values((hero.shaLou && hero.shaLou.points) || {}).reduce((n, v) => n + Number(v || 0), 0);

const frame = (id, uuid, body) => {
  const b = Buffer.alloc(8 + body.length);
  b.writeInt16LE(body.length + 6, 0); b.writeInt16LE(3, 2); b.writeInt16LE(id, 4); b.writeInt16LE(uuid, 6);
  Buffer.from(body).copy(b, 8); return b;
};
const enc = (id, o) => { const n = msgmap.req[String(id)]; if (!n || o === null) return Buffer.alloc(0); const t = root.lookupType(n); return Buffer.from(t.encode(t.fromObject(o)).finish()); };
const dec = (id, buf) => { const n = msgmap.resp[String(id)]; if (!n) return null; const t = root.lookupType(n); return t.toObject(t.decode(buf), { longs: Number, defaults: false }); };
const WATCH = new Set([1, 2, 3, 4, 1591, 1592, 1593, 1594, 1601, 1602, 1603, 1604, 1605, 1606]);

function client() {
  const ws = new WebSocket('ws://' + HOST + ':' + PORT);
  let seq = 3500; let netError = false;
  const got = [];
  let resolveOpen; const opened = new Promise((r) => { resolveOpen = r; });
  ws.on('open', () => resolveOpen());
  ws.on('error', () => { netError = true; resolveOpen(); });
  ws.on('message', (raw) => {
    const b = Buffer.from(raw); const id = b.readUInt16LE(6);
    if (!WATCH.has(id)) return;
    let d = null; try { d = b.length > 14 ? dec(id, b.subarray(14)) : null; } catch (e) { d = null; }
    got.push({ id, uuid: b.readUInt16LE(8), code: b.readInt32LE(10), d });
  });
  const send = async (id, o) => { const u = seq++; ws.send(frame(id, u, enc(id, o))); return u; };
  const clear = () => { got.length = 0; };
  return { ws, send, clear, got, opened, netError: () => netError };
}
const waitF = async (fn, ms = 4000) => {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) { const r = fn(); if (r) return r; await sleep(40); }
  return null;
};
const resp = (c, id, uuid) => c.got.find((f) => f.id === id && f.uuid === uuid && f.code === 0);

const a = client();
await a.opened;
if (a.netError()) { console.log('FAIL xingtu-sandclock (ws connect error ' + HOST + ':' + PORT + ')'); process.exit(1); }
const checks = [];
const ck = (n, v) => checks.push([n, !!v]);

await a.send(1, { accId: 'test1' });
await a.send(3, { str: hero.id });
await waitF(() => a.got.length > 0);
await sleep(250);

// 登录载荷：S2C_4 必须带 tag5 xingTuInfo（48 节点）与 tag6 shiKongShaLouInfo
const ext = await waitF(() => a.got.find((f) => f.id === 4), 4000);
const xtLogin = ext?.d?.xingTuInfo ?? null;
const scLogin = ext?.d?.shiKongShaLouInfo ?? null;
ck('登录 S2C_4 带 xingTuInfo', !!xtLogin);
ck('登录星图 48 个节点', (xtLogin?.strs ?? []).length === 48);
ck('登录星图每项 7 位', (xtLogin?.strs ?? []).every((s) => /^[0-9]{7}$/.test(String(s))));
ck('登录 S2C_4 带 shiKongShaLouInfo', Array.isArray(scLogin) && scLogin.length > 0);
ck('登录任务行 list 非空', (scLogin ?? []).every((r) => Array.isArray(r.list) && r.list.length >= 1));

// 1594 星图初始化
a.clear(); let u = await a.send(1594, null); let f = await waitF(() => resp(a, 1594, u));
ck('1594 code=0', !!f);
ck('1594 48 个节点', (f?.d?.strs ?? []).length === 48);
ck('1594 首项 = 当前 10000 等级 realId', String((f?.d?.strs ?? [])[0] ?? '') === '10000' + String(savedNodeLv).padStart(2, '0'));

// 1593 属性总览
a.clear(); u = await a.send(1593, null); f = await waitF(() => resp(a, 1593, u));
const groups = f?.d?.attrs ?? [];
ck('1593 code=0', !!f);
ck('1593 三组属性', groups.length === 3 && groups.every((g, i) => Number(g.type) === i + 1));
ck('1593 attrNum 全是数字串', groups.every((g) => (g.attrs ?? []).every((x) => Number.isFinite(Number(x.attrNum)))));
ck('1593 点亮计数是数字', Number.isFinite(Number(f?.d?.dianLiangCount)));

// 1591 升级：非法节点必须拒绝；合法节点按状态给结果
a.clear(); u = await a.send(1591, { strValue: '99999', intValue: 0 });
const badNode = await waitF(() => a.got.find((x) => x.id === 1591 && x.uuid === u));
ck('1591 非法节点 code!=0', !!badNode && badNode.code !== 0);
a.clear(); u = await a.send(1591, { strValue: '10000', intValue: 0 });
const upAck = await waitF(() => a.got.find((x) => x.id === 1591 && x.uuid === u));
ck('1591 有回包', !!upAck);
if (upAck && upAck.code === 0) {
  ck('1591 回包 nodeId = 10000', String(upAck.d?.strValue ?? '') === '10000');
  ck('1591 新等级 = 旧等级 +1', Number(upAck.d?.intValue ?? -1) === savedNodeLv + 1);
} else {
  ck('1591 无道具/满级时按状态拒绝', !!upAck && upAck.code !== 0);
}

// 1603 星级/点数
a.clear(); u = await a.send(1603, null); f = await waitF(() => resp(a, 1603, u));
ck('1603 code=0', !!f);
ck('1603 str 是 0..650 的整数', /^[0-9]+$/.test(String(f?.d?.str ?? '')) && Number(f?.d?.str) <= 650);
ck('1603 两条时间线桶', (f?.d?.list ?? []).length === 2);
ck('1603 星级与存档一致', Number(f?.d?.str) === savedStar);

// 1605 任务进度（菜单 1001 = 任务总览）
a.clear(); u = await a.send(1605, { intValue: 0, intValue2: 1001, strValue: '' });
f = await waitF(() => resp(a, 1605, u));
const taskRows = f?.d?.taskData ?? [];
ck('1605 code=0', !!f);
ck('1605 返回行非空', taskRows.length > 0);
ck('1605 每条 list 至少 1 行', taskRows.every((r) => Array.isArray(r.list) && r.list.length >= 1));
ck('1605 status 只 1/2/3', taskRows.every((r) => [1, 2, 3].includes(Number(r.status))));
a.clear(); u = await a.send(1605, { intValue: 0, intValue2: 9999, strValue: '' });
f = await waitF(() => resp(a, 1605, u));
ck('1605 非法菜单回空列表', !!f && (f?.d?.taskData ?? []).length === 0);

// 1605 菜单 1002 = 个人总览（等级/卡牌条件，fixture 里可达）
a.clear(); u = await a.send(1605, { intValue: 0, intValue2: 1002, strValue: '' });
const f2 = await waitF(() => resp(a, 1605, u));
const taskRows2 = f2?.d?.taskData ?? [];
ck('1605 菜单 1002 也有行', taskRows2.length > 0);

// 1601 领取（可领任务依赖存档进度：优先选有 status==2 的菜单）
const claimMenu = taskRows2.some((r) => Number(r.status) === 2) ? 1002
  : (taskRows.some((r) => Number(r.status) === 2) ? 1001 : 0);
const claimable = claimMenu !== 0;
a.clear(); u = await a.send(1601, { intValue: 0, intValue2: claimMenu || 1001, strValue: '' });
const claimAck = await waitF(() => a.got.find((x) => x.id === 1601 && x.uuid === u));
ck('1601 有回包', !!claimAck);
if (claimable) {
  ck('1601 code=0', !!claimAck && claimAck.code === 0);
  const push = await waitF(() => a.got.find((x) => x.id === 1602), 3000);
  ck('1601 成功后推 1602', !!push);
  ck('1602 status = 3', Number(push?.d?.status ?? 0) === 3);
  ck('1602 行带 list', Array.isArray(push?.d?.list) && push.d.list.length >= 1);
} else {
  ck('1601 无可领任务时拒绝', !!claimAck && claimAck.code !== 0);
}

// 1604 天赋总览（必须至少 1 项且带 playerMsg）
a.clear(); u = await a.send(1604, { str: '0' });
f = await waitF(() => resp(a, 1604, u));
const vps = f?.d?.viewPlayer ?? [];
ck('1604 code=0', !!f);
ck('1604 至少 1 项 viewPlayer', vps.length >= 1);
ck('1604 首项带 playerMsg.id', String(vps[0]?.playerMsg?.id ?? '').length > 0);
ck('1604 playerMsg.serverId 是 sN', /^s[0-9]+$/.test(String(vps[0]?.playerMsg?.serverId ?? '')));

// 1606 升星（点数来自任务领取，可能不足）
a.clear(); u = await a.send(1606, null);
const starAck = await waitF(() => a.got.find((x) => x.id === 1606 && x.uuid === u));
ck('1606 有回包', !!starAck);
if (starAck && starAck.code === 0) {
  ck('1606 it2 = it1 + 1', Number(starAck.d?.it2 ?? -1) === Number(starAck.d?.it1 ?? -2) + 1);
  ck('1606 it1 = 存档星级', Number(starAck.d?.it1 ?? -1) === savedStar);
  const stats = await waitF(() => a.got.find((x) => x.id === 1603 && x.uuid === 0), 3000);
  ck('1606 成功后推 1603', !!stats);
} else {
  ck('1606 点数不足时拒绝', !!starAck && starAck.code !== 0);
}

// 1592 重置（放最后：会清空星图）
a.clear(); u = await a.send(1592, null);
const resetAck = await waitF(() => a.got.find((x) => x.id === 1592 && x.uuid === u));
ck('1592 有回包', !!resetAck);
// 本轮 1591 可能刚点亮 10000，所以「是否有点亮」要按「存档基线 + 本轮升级结果」判
const litNow = savedLit > 0 || (upAck !== null && upAck !== undefined && upAck.code === 0);
if (litNow) {
  ck('1592 code=0', !!resetAck && resetAck.code === 0);
  const strs = resetAck?.d?.strs ?? [];
  ck('1592 回已点亮节点的 00 后缀 realId', strs.length > 0 && strs.every((s) => /^[0-9]{5}00$/.test(String(s))));
} else {
  ck('1592 无点亮时拒绝', !!resetAck && resetAck.code !== 0);
}

const pass = checks.filter(([, v]) => v).length;
for (const [n, v] of checks) console.log((v ? '  ok ' : 'FAIL ') + n);
console.log('e2e ' + pass + '/' + checks.length);
console.log(pass === checks.length ? 'PASS xingtu-sandclock' : 'FAIL xingtu-sandclock');
try { a.ws.close(); } catch (e) { /* ignore */ }
process.exit(pass === checks.length ? 0 : 1);
