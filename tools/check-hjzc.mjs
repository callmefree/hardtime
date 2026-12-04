// tools/check-hjzc.mjs - 第 104 轮：幻境战场 HJZC（2091/2094/2096/2098/2099/2100/2101/2102/2104）
// 第 174 轮补：2093 任务领奖、2105 选服列表、2102 的 it3 改为「关闭标记」语义
//   node tools/check-hjzc.mjs --unit      纯逻辑单测 server/src/modules/fuben_room/hjzc.ts（不起服务）
//   PORT=9100 WORLD_FILE=... node tools/check-hjzc.mjs
// 断言依据（client-hot 抠出来的消费者）：
//   HJZCView                 -> 2102：it1 与 HJZCConstData.power 拼成能量；2101：leftime 直接喂 startTimer
//   HJZCMuBiaoDlg            -> 2091：taskData.robotTask[].list[0].it2 是当前进度
//   HuiJinBattleManager      -> 2091：status==2 才亮 taskRed；2100 存 posMsg
//   HJZCRoomDlg              -> 2094：players 以 playerMsg.id 过滤自己；2099：playerInfo 直接 setTeamPlayer
//   MapShowDlg.showHuiJinZCInfo -> 2100：tid 必须在 CollectData 里，own 形如 g1.名字（own.split('.')[1]）
//   HJZCRoomDlg.btnTi        -> 2096：只看 code（无响应类型）；btn7 -> 2098 关房界面后靠 2099/2103 刷新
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
// 与服务端 nodePos 同一公式（240/264/... 与 260/284）
const nodeX = (i) => 240 + (i % 8) * 24;
const nodeY = (i) => 260 + Math.floor(i / 8) * 24;
const TARGET = { HJ0001: 10, HJ0002: 10, HJ0003: 10, HJ0004: 20, HJ0005: 10 };

if (UNIT) {
  const M = await import('../server/src/modules/fuben_room/hjzc.ts');

  // 1) 配置表
  ck('power = 100', M.hjzcConstInt('power', 0) === 100);
  ck('dayEnterCount = 5', M.hjzcConstInt('dayEnterCount', 0) === 5);
  ck('playerMaxNum = 20', M.hjzcConstInt('playerMaxNum', 0) === 20);
  ck('openTime = 9:00~23:00', M.hjzcConst('openTime') === '9:00~23:00');
  ck('unlock_2 = 50', M.hjzcConst('unlock_2') === '50');
  ck('缺键走 fallback', M.hjzcConstInt('no_such_key', 7) === 7);
  const maps = M.hjMapRows();
  ck('HJZCMapData 3 张图', maps.length === 3);
  ck('三张图 id', maps.map((m) => m.mapId).join(',') === 'fhjzc10001,fhjzc10002,fhjzc10003');
  ck('首图名赤红前线', maps[0].name === '赤红前线');
  ck('bossTimeDamage 解析成数字对', JSON.stringify(maps[0].bossTimeDamage[0]) === '[1200,0.01]');
  ck('hjMapName', M.hjMapName('fhjzc10003') === '黑门死斗');
  ck('hjIsSceneMap 只认 fhjzc', M.hjIsSceneMap('fhjzc10002') === true && M.hjIsSceneMap('m1001') === false);
  const tasks = M.hjTasks();
  ck('HJZCTaskData 5 条', tasks.length === 5);
  ck('任务 id 连续', tasks.map((t) => t.id).join(',') === 'HJ0001,HJ0002,HJ0003,HJ0004,HJ0005');
  ck('任务 cond 五类', tasks.map((t) => t.cond).join(',') === 'boss,ore,box,pk,jy');
  ck('目标次数 10/10/10/20/10', tasks.map((t) => t.target).join(',') === '10,10,10,20,10');
  ck('HJ0001 首个奖励 I0030115x20', tasks[0].awards[0][0] === 'I0030115' && tasks[0].awards[0][1] === 20);
  ck('HJ0002 奖励含 50001x200', tasks[1].awards.some((a) => a[0] === '50001' && a[1] === 200));

  // 2) 场景节点
  M.hjResetScenes();
  const sc = M.hjSceneOf('fhjzc10001');
  ck('节点 12 个（4 箱 + 3 矿 + 5 旗）', sc.nodes.length === 12);
  ck('箱/矿/旗计数', sc.nodes.filter((n) => n.kind === 'box').length === 4 && sc.nodes.filter((n) => n.kind === 'ore').length === 3 && sc.nodes.filter((n) => n.kind === 'flag').length === 5);
  ck('所有 tid 都是 Cj 开头', sc.nodes.every((n) => n.tid.startsWith('Cj')));
  ck('据点带归属名（含点号）', sc.nodes.filter((n) => n.kind === 'flag').every((n) => n.own.split('.').length === 2));
  ck('箱/矿无归属', sc.nodes.filter((n) => n.kind !== 'flag').every((n) => n.own === ''));
  ck('节点坐标互不相同', new Set(sc.nodes.map((n) => n.x + ',' + n.y)).size === 12);
  ck('节点都在 240..408 / 260..284', sc.nodes.every((n) => n.x >= 240 && n.x <= 408 && n.y >= 260 && n.y <= 284));
  ck('同一张图返回同一场景对象', M.hjSceneOf('fhjzc10001') === sc);
  ck('另一张图独立场景', M.hjSceneOf('fhjzc10002') !== sc);

  // 3) 任务进度与采集
  const p = mk('pa', 'fhjzc10001', nodeX(0), nodeY(0));
  const t0 = 1700000000000;
  const rp = M.hjTaskPayload(p, t0);
  ck('2091 五条任务', rp.robotTask.length === 5);
  ck('2091 初始 status=0', rp.robotTask.every((r) => r.status === 0));
  ck('2091 初始进度 0', rp.robotTask.every((r) => r.list[0].it2 === 0));
  ck('2091 每条 id 以 HJ 开头', rp.robotTask.every((r) => typeof r.id === 'string' && r.id.startsWith('HJ')));
  ck('2091 list 只有一项', rp.robotTask.every((r) => r.list.length === 1));
  const h1 = M.hjHarvest(p, t0);
  ck('站在箱子节点上采集成功', h1.ok === true);
  ck('采集命中箱子任务 HJ0003', h1.taskId === 'HJ0003');
  ck('cond=box 且 count=1', h1.cond === 'box' && h1.count === 1);
  ck('未达目标 status=0', h1.status === 0);
  ck('冷却内不重复采集', M.hjHarvest(p, t0 + 10).ok === false);
  const h3 = M.hjHarvest(p, t0 + M.HJ_NODE_COOLDOWN_MS + 10);
  ck('冷却后同一节点可再采', h3.ok === true && h3.count === 2);
  p.mapX = nodeX(4);
  p.mapY = nodeY(4);
  const h4 = M.hjHarvest(p, t0 + M.HJ_NODE_COOLDOWN_MS + 20);
  ck('矿石节点归 ore 任务', h4.ok === true && h4.taskId === 'HJ0002' && h4.count === 1);
  p.mapX = nodeX(0) + 9;
  const h5 = M.hjHarvest(p, t0 + 3 * M.HJ_NODE_COOLDOWN_MS);
  ck('离节点超过 2 格不采集', h5.ok === false);
  ck('非战场图不采集', M.hjHarvest(mk('pb', 'm1001', nodeX(0), nodeY(0)), t0).ok === false);
  const one = M.hjTaskOnePayload(p, 'HJ0003', t0);
  ck('2092 单条任务回 HJ0003', !!one && one.id === 'HJ0003');
  ck('2092 进度 = 2', Number(one?.list?.[0]?.it2 ?? -1) === 2);
  ck('2092 未知任务回 null', M.hjTaskOnePayload(p, 'HJ9999', t0) === null);

  // 4) 能量与进场次数
  const pw = M.hjPowerPayload(p, t0);
  ck('2102 it1 = min(100, 总数*10)', pw.it1 === Math.min(100, 3 * 10));
  ck('2102 it2 初始 0', pw.it2 === 0);
  ck('2102 it3 = 关闭标记（0 开放 / 1 已结束）', pw.it3 === 0 || pw.it3 === 1);
  const e1 = M.hjEnter(p, t0);
  ck('首次进场 ok', e1.ok === true && e1.used === 1);
  for (let i = 0; i < 4; i++) M.hjEnter(p, t0);
  const e6 = M.hjEnter(p, t0);
  ck('第 6 次进场被拦（上限 5）', e6.ok === false && e6.max === 5);
  ck('次数不超上限', e6.used === 5);
  const nextDay = t0 + 24 * 3600 * 1000;
  const st2 = M.hjStateOf(p, nextDay);
  ck('跨日 enter 归零', Number(st2.enter ?? -1) === 0);
  ck('跨日任务进度归零', M.hjCountOf(p, 'box', nextDay) === 0);

  // 4b) 2093 任务领奖状态机 + 2105 选服载荷（第 174 轮）
  const pz = mk('pf', 'fhjzc10001', nodeX(0), nodeY(0));
  ck('2093 未达标回 code=-2', M.hjTaskClaim(pz, 'HJ0003', t0).ok === false && M.hjTaskClaim(pz, 'HJ0003', t0).code === -2);
  ck('2093 未知任务回 code=-1', M.hjTaskClaim(pz, 'HJ9999', t0).code === -1);
  ck('未达标 status=0', M.hjTaskStatusOf(pz, M.hjTasks()[2], t0) === 0);
  // 场景节点冷却是对节点（不是对玩家）的，前面 pa 在 t0 之后采过 node0，
  // 所以这里从一个更晚的基准时间开始，避开残留冷却（否则第 1 次必失败）。
  const tz = t0 + 30 * 60 * 1000;
  const pwz = mk('pg', 'fhjzc10001', nodeX(0), nodeY(0));
  let harvestOk = 0;
  for (let round = 0; round < 3; round++) {
    for (let i = 0; i < 4; i++) {
      const tt = tz + (round * 4 + i) * (M.HJ_NODE_COOLDOWN_MS + 1);
      pwz.mapX = nodeX(i); pwz.mapY = nodeY(i);
      if (M.hjHarvest(pwz, tt).ok) harvestOk++;
    }
  }
  ck('轮采 12 次全成功', harvestOk === 12);
  const boxTask = M.hjTasks()[2];
  ck('箱子计数达到 10', M.hjCountOf(pwz, 'box', tz + 200000) >= 10);
  ck('达标 status=2', M.hjTaskStatusOf(pwz, boxTask, tz + 200000) === 2);
  const cl = M.hjTaskClaim(pwz, 'HJ0003', tz + 200000);
  ck('2093 领奖成功 code=0', cl.ok === true && cl.code === 0);
  ck('2093 awards 与配置一致', cl.awards.length === boxTask.awards.length && cl.awards[0][0] === boxTask.awards[0][0]);
  ck('领奖后 status=3', M.hjTaskStatusOf(pwz, boxTask, tz + 200000) === 3);
  ck('重复领奖 code=-3', M.hjTaskClaim(pwz, 'HJ0003', tz + 200000).code === -3);
  ck('跨日 claimed 与进度一起清空', M.hjTaskStatusOf(pwz, boxTask, tz + 200000 + 24 * 3600 * 1000) === 0);
  const xp = M.hjXianPayload('fhjzc10001', 3);
  ck('2105 list 恰 1 行', Array.isArray(xp.list) && xp.list.length === 1);
  ck('2105 intValue = 在线人数', xp.list[0].intValue === 3 && xp.list[0].strValue === '1');
  ck('2105 str = mapId', xp.str === 'fhjzc10001');
  ck('2105 负数人数夹到 0', M.hjXianPayload('m1001', -5).list[0].intValue === 0);
  ck('hjOpenNow 回布尔', typeof M.hjOpenNow() === 'boolean');

  // 5) 2101 / 2100
  M.hjResetScenes();
  const pi = mk('pc', 'fhjzc10001', nodeX(0), nodeY(0));
  const t1 = Date.now();
  M.hjHarvest(pi, t1);
  const info = M.hjInfoPayload(pi, t1 + 1000);
  ck('2101 五个任务进度', (info.targetData ?? []).length === 5);
  ck('2101 targetId 就是 cond', (info.targetData ?? []).map((x) => x.targetId).join(',') === 'boss,ore,box,pk,jy');
  ck('2101 箱子计数 1', Number((info.targetData ?? []).find((x) => x.targetId === 'box')?.currentCount ?? -1) === 1);
  ck('2101 leftime 是秒数', typeof info.leftime === 'number' && info.leftime > 0 && info.leftime <= 5400);
  ck('2101 boxRefTime 是剩余秒数', info.boxRefTime > 0 && info.boxRefTime <= 60);
  ck('2101 oreRefTime = 0（没采过矿）', info.oreRefTime === 0);
  ck('2101 jyRefTime = 0（据点不计冷却）', info.jyRefTime === 0);
  const mp = M.hjPosPayload('fhjzc10001');
  ck('2100 十二个节点', (mp.position ?? []).length === 12);
  ck('2100 tid 全是 Cj', (mp.position ?? []).every((n) => String(n.tid).startsWith('Cj')));
  ck('2100 dir/bossRefTime 都是 0', (mp.position ?? []).every((n) => n.dir === 0 && n.bossRefTime === 0));
  ck('2100 只有五个据点带 own', (mp.position ?? []).filter((n) => n.own).length === 5);

  // 6) 队伍 / 公会属性 / 剩余时间
  const team = mk('pd', 'fhjzc10001');
  ck('首次入队返回 true', M.hjTeamJoin(team) === true);
  ck('重复入队返回 false', M.hjTeamJoin(team) === false);
  ck('队伍含自己', M.hjTeamOf('fhjzc10001').includes('pd'));
  const d1 = M.hjTeamDrop('fhjzc10001', 'pd');
  ck('踢人成功', d1.ok === true);
  ck('踢完队列为空', M.hjTeamOf('fhjzc10001').length === 0);
  ck('踢不在队里的成员失败', M.hjTeamDrop('fhjzc10001', 'pd').ok === false);
  const now2 = Date.now();
  const leftDiff = M.hjSceneLeft('fhjzc10001', now2) - M.hjSceneLeft('fhjzc10001', now2 + 60000);
  ck('hjSceneLeft 一分钟少 60 秒', leftDiff >= 59 && leftDiff <= 61);
  const ga = mk('pe');
  ck('2104 首次切换返回 1', M.hjToggleGuildAtt(ga) === 1);
  ck('2104 再切回 0', M.hjToggleGuildAtt(ga) === 0);

  const bad = checks.filter((c) => !c[1]);
  for (const [n, ok] of checks) if (!ok) console.log('  x ' + n);
  console.log('unit ' + (checks.length - bad.length) + '/' + checks.length);
  if (bad.length) { console.log('FAIL hjzc-unit'); process.exit(1); }
  console.log('PASS hjzc-unit');
  process.exit(0);
}

// ---- 端到端：A=test1、B=test2、C=未登录 ----
const DIR = 'proto/hot/';
const PORT = Number(process.env.PORT ?? 9100);
const HOST = process.env.HOST ?? '127.0.0.1';
const WORLD = process.env.WORLD_FILE ?? 'server/data/world.json';
const MAP = 'fhjzc10001';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const root = protobuf.loadSync(DIR + 'gamepb.proto');
const msgmap = JSON.parse(readFileSync(DIR + 'msgmap.json', 'utf8'));
const worldFile = JSON.parse(readFileSync(WORLD, 'utf8'));
const p1 = worldFile.players.find((x) => x.accountId === 'test1');
const p2 = worldFile.players.find((x) => x.accountId === 'test2');
if (!p1 || !p2) { console.log('FAIL hjzc (missing test1/test2 in ' + WORLD + ')'); process.exit(1); }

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
  const last = (mid) => { const h = resps(mid); return h.length ? h[h.length - 1].d : null; };
  const lastF = (mid) => { const h = hits(mid); return h.length ? h[h.length - 1] : null; };
  const waitF = async (mid, ms = 2500) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { const h = hits(mid); if (h.length) return h[h.length - 1]; await sleep(40); } return null; };
  const pushes = (mid) => hits(mid).filter((x) => x.uuid === 0);
  const pushD = (mid) => { const h = pushes(mid).filter((x) => x.d !== null); return h.length ? h[h.length - 1].d : null; };
  return { tag, ws, send, clear, hits, resps, last, lastF, waitF, pushes, pushD, got, opened, netError: () => netError };
}
const login = async (c, accId, roleId) => { await c.send(1, { accId }); await c.send(3, { str: roleId }); };
const moveToMap = (c, pid, mapId, x, y) => c.send(13, { id: pid, mapId, points: [{ x, y, px: x, py: y }] });
const moveTo = (c, pid, x, y) => moveToMap(c, pid, MAP, x, y);
// 服务端采集冷却：隔离服常用 HJ_NODE_CD_MS=2000 跑重复采集；acceptance 的 9100 用默认 60000，
// 两种节奏下断言口径不同（见下方 FAST 分支）。
const CD = Number(process.env.HJ_NODE_CD_MS ?? 60 * 1000);
const FAST = CD <= 4000;

const A = client('A'), B = client('B'), C = client('C');
await Promise.all([A.opened, B.opened, C.opened]);
if (A.netError()) { console.log('FAIL hjzc (cannot connect ' + HOST + ':' + PORT + ')'); process.exit(1); }
await login(A, 'test1', p1.id);
await login(B, 'test2', p2.id);

// 1) A / B 进战场（2098 无响应类型 → 只读 code；成功后补推 2102）
A.clear();
await A.send(2098, { intValue: 0, strValue: MAP });
ck('2098 A code=0', A.lastF(2098)?.code === 0);
const pwJ = A.pushD(2102);
ck('2098 后补推 2102', !!pwJ);
ck('2102 it3 = 关闭标记（0/1）', pwJ?.it3 === 0 || pwJ?.it3 === 1);
B.clear();
await B.send(2098, { intValue: 0, strValue: MAP });
ck('2098 B code=0', B.lastF(2098)?.code === 0);

// 2) 2101 / 2102 / 2100 基础载荷
A.clear();
await A.send(2101, null);
const infoA = A.last(2101);
ck('2101 有回包', !!infoA);
ck('2101 五个任务进度', (infoA?.targetData ?? []).length === 5);
ck('2101 targetId = boss,ore,box,pk,jy', (infoA?.targetData ?? []).map((x) => x.targetId).join(',') === 'boss,ore,box,pk,jy');
ck('2101 leftime 是秒数', typeof infoA?.leftime === 'number' && infoA.leftime > 0 && infoA.leftime <= 5400);
const boxBase = Number((infoA?.targetData ?? []).find((x) => x.targetId === 'box')?.currentCount ?? 0);
const oreBase = Number((infoA?.targetData ?? []).find((x) => x.targetId === 'ore')?.currentCount ?? 0);
ck('2101 箱子计数是数字', Number.isFinite(boxBase));
A.clear();
await A.send(2102, null);
const pwA = A.last(2102);
ck('2102 it1 是数字', typeof pwA?.it1 === 'number');
ck('2102 it2 = 今日进场次数 >= 1', Number(pwA?.it2 ?? 0) >= 1);
A.clear();
await A.send(2100, null);
const posA = A.last(2100);
ck('2100 十二个节点', (posA?.position ?? []).length === 12);
ck('2100 tid 全是 Cj', (posA?.position ?? []).every((n) => String(n.tid).startsWith('Cj')));
ck('2100 五个据点带 own', (posA?.position ?? []).filter((n) => n.own).length === 5);
ck('2100 own 形如 g?.名字', (posA?.position ?? []).filter((n) => n.own).every((n) => String(n.own).split('.').length === 2));
ck('2100 坐标是数字', (posA?.position ?? []).every((n) => typeof n.x === 'number' && typeof n.y === 'number'));

// 3) 采集：A 走到箱子 → 推 2092 / 2102 / 2100（同场 B 也收到 2100 刷新）
A.clear(); B.clear();
await moveTo(A, p1.id, nodeX(0), nodeY(0));
const h1 = A.pushD(2092);
ck('走到箱子推 2092', !!h1);
ck('2092 是箱子任务 HJ0003', h1?.id === 'HJ0003');
ck('2092 进度 = 基线 + 1', Number(h1?.list?.[0]?.it2 ?? -1) === boxBase + 1);
ck('走到箱子推 2102', !!A.pushD(2102));
ck('同场 B 收到 2100 节点刷新', !!B.pushD(2100));
A.clear(); B.clear();
await moveTo(A, p1.id, nodeX(1), nodeY(1));
const h2 = A.pushD(2092);
ck('第二个箱子进度 = 基线 + 2', Number(h2?.list?.[0]?.it2 ?? -1) === boxBase + 2);
A.clear();
await moveTo(A, p1.id, nodeX(1), nodeY(1));
ck('冷却内同格不推 2092', !A.pushD(2092));
let h3 = null;
if (FAST) {
  await sleep(2300);
  A.clear();
  await moveTo(A, p1.id, nodeX(1), nodeY(1));
  h3 = A.pushD(2092);
} else {
  // 默认 60 秒冷却：换一个没采过的箱子验证进度继续累加（同格冷却由单测覆盖）
  A.clear();
  await moveTo(A, p1.id, nodeX(3), nodeY(3));
  h3 = A.pushD(2092);
}
ck('第三个箱子进度 = 基线 + 3', Number(h3?.list?.[0]?.it2 ?? -1) === boxBase + 3);
A.clear();
await moveTo(A, p1.id, nodeX(4), nodeY(4));
const h4 = A.pushD(2092);
ck('走矿石推 HJ0002', h4?.id === 'HJ0002');
ck('矿石进度 = 基线 + 1', Number(h4?.list?.[0]?.it2 ?? -1) === oreBase + 1);

// 4) 2091 汇总与 status 口径
A.clear();
await A.send(2091, null);
const tasksA = A.last(2091)?.robotTask ?? [];
ck('2091 五条任务', tasksA.length === 5);
ck('2091 箱子进度已同步（基线 + 3）', Number(tasksA.find((r) => r.id === 'HJ0003')?.list?.[0]?.it2 ?? -1) === boxBase + 3);
ck('2091 status ∈ 0/2/3（3 = 今日已领）', tasksA.every((r) => r.status === 0 || r.status === 2 || r.status === 3));
ck('2091 status 与进度一致', tasksA.every((r) => {
  const c = Number(r.list?.[0]?.it2 ?? 0);
  if (r.status === 3) return c >= TARGET[r.id];
  return c >= TARGET[r.id] ? r.status === 2 : r.status === 0;
}));
// 隔离服的 HJ_NODE_CD_MS=2000：先就近再踩一个箱子 + 一个矿石，随后立刻查 2101，
// 否则 2 秒冷却会在断言前过期，boxRefTime/oreRefTime 退化成 0（不是服务端缺陷）。
A.clear();
await moveTo(A, p1.id, nodeX(2), nodeY(2));
await moveTo(A, p1.id, nodeX(5), nodeY(5));
A.clear();
await A.send(2101, null);
const info2 = A.last(2101);
ck('2101 刚采过的箱子冷却 > 0', Number(info2?.boxRefTime ?? 0) > 0);
ck('2101 刚采过的矿石冷却 > 0', Number(info2?.oreRefTime ?? 0) > 0);

// 5) 同场玩家与队伍（跨连接）
A.clear();
await A.send(2094, { str: MAP });
const pl = A.last(2094);
ck('2094 有回包', !!pl);
ck('2094 不含自己', !(pl?.players ?? []).some((v) => v.playerMsg?.id === p1.id));
ck('2094 看到 B', (pl?.players ?? []).some((v) => v.playerMsg?.id === p2.id));
ck('2094 skillPrograms 与 players 同长', (pl?.skillPrograms ?? []).length === (pl?.players ?? []).length);
ck('2094 玩家 serverId 是 sN', (pl?.players ?? []).every((v) => String(v.playerMsg?.serverId ?? '').startsWith('s')));
A.clear();
await A.send(2099, { str: MAP });
const tm = A.last(2099);
ck('2099 有回包', !!tm);
ck('2099 leaderId = A', tm?.leaderId === p1.id);
ck('2099 含 A 与 B', (tm?.playerInfo ?? []).some((v) => v.playerMsg?.id === p1.id) && (tm?.playerInfo ?? []).some((v) => v.playerMsg?.id === p2.id));
ck('2099 mzId = mapId', tm?.mzId === MAP);
ck('2099 time 是数字字符串', String(tm?.time ?? '').length > 0 && Number(tm?.time) > 0);
A.clear(); B.clear();
await A.send(2096, { str1: MAP, str2: p2.id });
ck('2096 队主踢人 code=0', A.lastF(2096)?.code === 0);
const tmB = B.pushD(2099);
ck('被踢的 B 收到 2099 推送', !!tmB);
ck('被踢后队伍里没有 B', !(tmB?.playerInfo ?? []).some((v) => v.playerMsg?.id === p2.id));
B.clear();
await B.send(2096, { str1: MAP, str2: p1.id });
ck('非队主踢人 code=-1', B.lastF(2096)?.code === -1);

// 6) 公会属性开关（无响应类型 → 只看 code）
A.clear();
await A.send(2104, { it: 0 });
ck('2104 首次 code=0', A.lastF(2104)?.code === 0);
A.clear();
await A.send(2104, { it: 1 });
ck('2104 再切换 code=0', A.lastF(2104)?.code === 0);

// 6b) 2105 选服列表（第 174 轮）：list 必须恒 >=1 行，否则客户端 getXianData 直接崩
A.clear();
await A.send(2105, { str: MAP });
const xA = A.last(2105);
ck('2105 有回包', !!xA);
ck('2105 list >= 1 行', (xA?.list ?? []).length >= 1);
ck('2105 str = mapId', xA?.str === MAP);
ck('2105 intValue = 该场在线人数 >= 1', Number(xA?.list?.[0]?.intValue ?? 0) >= 1);
ck('2105 strValue 是分线号 1', String(xA?.list?.[0]?.strValue ?? '') === '1');
A.clear();
await A.send(2105, { str: 'm1001' });
const xB = A.last(2105);
ck('2105 非战场图仍回 1 行 0 人', (xB?.list ?? []).length === 1 && Number(xB?.list?.[0]?.intValue ?? -1) === 0);

// 6c) 2093 任务领奖：pk 任务没人打，稳定走「未达标」；未知任务走 -1
A.clear();
await A.send(2093, { str: 'HJ0004' });
await A.waitF(2093, 2500);
ck('2093 未达标 code=-2', A.lastF(2093)?.code === -2);
ck('2093 失败也回带 taskId 的 IdMsg', A.last(2093)?.str === 'HJ0004');
A.clear();
await A.send(2093, { str: 'HJ9999' });
await A.waitF(2093, 2500);
ck('2093 未知任务 code=-1', A.lastF(2093)?.code === -1);

// 6d) 隔离服 2 秒冷却时才跑「踩满 → 领奖成功」分支（acceptance 的 9100 是 60 秒冷却，不适合刷 10 次）
if (FAST) {
  for (let i = 0; i < 12; i++) {
    await moveTo(A, p1.id, nodeX(i % 4), nodeY(i % 4));
    await sleep(2200);
  }
  A.clear();
  await A.send(2091, null);
  const tFast = (A.last(2091)?.robotTask ?? []).find((r) => r.id === 'HJ0003');
  const stFast = Number(tFast?.status ?? 0);
  ck('FAST 箱子任务已达标或已领', stFast === 2 || stFast === 3);
  A.clear();
  await A.send(2093, { str: 'HJ0003' });
  await A.waitF(2093, 2500);
  ck('FAST 2093 领奖（新领 0 / 已领 -3）', stFast === 3 ? A.lastF(2093)?.code === -3 : A.lastF(2093)?.code === 0);
  A.clear();
  await A.send(2093, { str: 'HJ0003' });
  await A.waitF(2093, 2500);
  ck('FAST 2093 重复领奖 code=-3', A.lastF(2093)?.code === -3);
}

// 7) 未登录连接的兜底
C.clear();
await C.send(2091, null);
ck('C 未登录 2091 code=0', C.lastF(2091)?.code === 0);
ck('C 未登录 2091 空任务表', (C.last(2091)?.robotTask ?? []).length === 0);
C.clear();
await C.send(2101, null);
ck('C 未登录 2101 leftime=0', C.last(2101)?.leftime === 0);
ck('C 未登录 2101 空 targetData', (C.last(2101)?.targetData ?? []).length === 0);
C.clear();
await C.send(2102, null);
ck('C 未登录 2102 it3 是关闭标记', C.last(2102)?.it3 === 0 || C.last(2102)?.it3 === 1);
C.clear();
await C.send(2098, { intValue: 0, strValue: 'm1001' });
ck('C 未登录 2098 code=-1', C.lastF(2098)?.code === -1);
C.clear();
await C.send(2096, { str1: MAP, str2: p1.id });
ck('C 未登录 2096 code=-1', C.lastF(2096)?.code === -1);

// 8) 收尾：把 A / B 挪回各自出生图，避免残留场景 actor 影响后续探针（历史坑：mota 1427）
A.clear(); B.clear();
await moveToMap(A, p1.id, p1.mapId ?? 'f1001', p1.mapX ?? 104, p1.mapY ?? 17);
await moveToMap(B, p2.id, p2.mapId ?? 'f1001', p2.mapX ?? 104, p2.mapY ?? 62);

const bad = checks.filter((c) => !c[1]);
for (const [n, ok] of checks) if (!ok) console.log('  x ' + n);
console.log('e2e ' + (checks.length - bad.length) + '/' + checks.length);
if (bad.length) {
  console.log('FAIL hjzc');
  console.log('server log: ' + (process.env.SERVER_LOG ?? '(not set)'));
  process.exit(1);
}
console.log('PASS hjzc');
for (const c of [A, B, C]) c.ws.close();
process.exit(0);