// 第 169 轮探针：战团 ZhanTuan 族 1561 / 1562 / 1563 / 1564 / 1565。
// unit: node --experimental-strip-types tools/check-zhantuan.mjs --unit
// e2e:  TABLE=hot PORT=9106 WORLD_FILE=<fixture> node tools/check-zhantuan.mjs
import WebSocket from 'ws';
import protobuf from 'protobufjs';
import { readFileSync } from 'node:fs';
const UNIT = process.argv.includes('--unit');
const sleep0 = (ms) => new Promise((r) => setTimeout(r, ms));
if (UNIT) {
  const zt = await import('../server/src/modules/guild/zhantuan.ts');
  const checks = [];
  const ck = (n, c) => checks.push([n, !!c]);
  const fake = (o) => ({ id: 'p1', accountId: 'test1', lv: 51, name: 'n', vocation: 2, zhanli: 1234, items: [], skills: [], cards: {}, mounts: [], ...o });
  const NOW = 1760000000000;

  const rows = zt.ztRows();
  ck('ZhanTuanData 解析出 69 行', rows.length === 69);
  ck('首行地图 m1001 森林小教堂', rows[0].mapId === 'm1001' && rows[0].name === '森林小教堂');
  ck('首行怪物字段非空', rows[0].monster.length > 0 && rows[0].tem.length > 0);
  ck('verNum 是数字', typeof rows[0].verNum === 'number');

  ck('职业 1 挂机图 m1001', zt.ztMapFor(1) === 'm1001');
  ck('职业 4 挂机图取自配置第四行', zt.ztMapFor(4) === rows[3].mapId && zt.ztMapFor(4) !== rows[0].mapId);
  ck('越界职业回落到首图', zt.ztMapFor(99) === rows[0].mapId);

  const pA = fake({});
  ck('空台账时 elapsed=0', zt.ztElapsed(zt.ztStateOf(pA, NOW), NOW) === 0);
  ck('新台账状态是 1 挂机中', zt.ztStatus(zt.ztStateOf(pA, NOW), NOW) === 1);
  ck('新台账卡片 3 张', zt.ztStateOf(pA, NOW).cards.length === 3);
  ck('卡片只有首张可领', zt.ztStateOf(pA, NOW).cards.filter((c) => c.status === 1).length === 1);

  const pB = fake({ zhantuan: { mapId: 'm1003', startMs: NOW - 20 * 3600 * 1000 } });
  ck('超窗 elapsed 钳到 12 小时', zt.ztElapsed(zt.ztStateOf(pB, NOW), NOW) === zt.ZT_GUAJI_MS);
  ck('超窗状态是 2 已结束', zt.ztStatus(zt.ztStateOf(pB, NOW), NOW) === 2);
  ck('12 小时是 43200000', zt.ZT_GUAJI_MS === 43200000);
  ck('台账地图不被覆盖', zt.ztStateOf(pB, NOW).mapId === 'm1003');

  const rl = zt.ztRoleListPayload(pB, NOW);
  ck('1561 roleInfos 只有 1 行', rl.roleInfos.length === 1);
  ck('1561 mapId 回显台账地图', rl.roleInfos[0].mapId === 'm1003');
  ck('1561 elapsedTime 是毫秒数字串', /^[0-9]+$/.test(rl.roleInfos[0].elapsedTime) && Number(rl.roleInfos[0].elapsedTime) === 43200000);
  ck('1561 totalTime 是窗口毫秒串', rl.roleInfos[0].totalTime === '43200000');
  ck('1561 status=2 已结束', rl.roleInfos[0].status === 2);
  const stat = rl.roleInfos[0].guaJiStatistics;
  ck('寂静统计 money>0（客户端 hasGuajiReward 判真）', stat.money > 0 && stat.exp > 0 && stat.monsterNum > 0);
  ck('寂静统计 key 非空（客户端 Object.keys 无守卫）', Object.keys(stat).length >= 4);
  ck('寂静统计 expString 是字符串', typeof stat.expString === 'string' && stat.expString.length > 0);
  ck('1561 playerInfo 带 playerMsg.name', !!rl.roleInfos[0].playerInfo && !!rl.roleInfos[0].playerInfo.playerMsg.name);
  ck('1561 skillPrograms >= 1 行', rl.roleInfos[0].skillPrograms.length >= 1 && rl.roleInfos[0].skillPrograms[0].str === '1');
  ck('1561 skillDefPrograms 是 {it}', typeof rl.roleInfos[0].skillDefPrograms.it === 'number');
  ck('1561 monengPrograms >= 1 行', rl.roleInfos[0].monengPrograms.length >= 1);

  const pC = fake({});
  const jc = zt.ztJiachengPayload(pC, NOW);
  ck('1562 jiachengPlayer 只有 1 行', jc.jiachengPlayer.length === 1);
  ck('1562 vocation 取玩家职业', jc.jiachengPlayer[0].vocation === 2);
  ck('1562 jiacheng 3 张卡', jc.jiachengPlayer[0].jiacheng.length === 3);
  ck('1562 卡片状态合法', jc.jiachengPlayer[0].jiacheng.every((c) => [0, 1, 2].includes(c.status)));
  ck('1562 ids 初始为空', Array.isArray(jc.ids) && jc.ids.length === 0);

  ck('1563 未知卡片领不了', zt.ztClaimCard(pC, 'nope') === false);
  ck('1563 首张卡可领', zt.ztClaimCard(pC, zt.ZT_CARD_IDS[0]) === true);
  ck('1563 领后 status=2', zt.ztStateOf(pC, NOW).cards[0].status === 2);
  ck('1563 不可重复领', zt.ztClaimCard(pC, zt.ZT_CARD_IDS[0]) === false);
  ck('1563 未解锁卡领不了', zt.ztClaimCard(pC, zt.ZT_CARD_IDS[1]) === false);
  ck('1562 领取后 ids 带出已领卡', zt.ztJiachengPayload(pC, NOW).ids.includes(zt.ZT_CARD_IDS[0]));

  const pD = fake({ lv: 60, zhantuan: { mapId: 'm1001', startMs: NOW - 20 * 3600 * 1000 } });
  const rw = zt.ztRewardPayload(pD, NOW);
  ck('1564 rewardPlayers 只有 1 行', rw.rewardPlayers.length === 1);
  ck('1564 robotTask 6 行（ZhanTuanRewardData）', rw.rewardPlayers[0].robotTask.length === 6);
  ck('1564 每行 list >= 1（客户端读 e.list[0]）', rw.rewardPlayers[0].robotTask.every((t) => Array.isArray(t.list) && t.list.length >= 1 && t.list[0].it2 > 0));
  ck('1564 满级进度已到目标', rw.rewardPlayers[0].robotTask.every((t) => t.list[0].it1 === t.list[0].it2));
  ck('1564 满级任务可领', rw.rewardPlayers[0].robotTask.every((t) => t.status === 1));
  const rw0 = zt.ztRewardPayload(fake({ lv: 1, zhantuan: { mapId: 'm1001', startMs: NOW } }), NOW);
  ck('1564 1级任务不可领', rw0.rewardPlayers[0].robotTask.every((t) => t.status === 0));
  ck('1564 1级进度为 1', rw0.rewardPlayers[0].robotTask.every((t) => t.list[0].it2 === 1));

  const firstId = rw.rewardPlayers[0].robotTask[0].id;
  ck('1565 未知任务领不了', zt.ztClaimTask(pD, 'nope', NOW) === false);
  ck('1565 未达条件领不了', zt.ztClaimTask(fake({ lv: 1, zhantuan: { mapId: 'm1001', startMs: NOW } }), firstId, NOW) === false);
  ck('1565 达标可领', zt.ztClaimTask(pD, firstId, NOW) === true);
  ck('1565 台账记 2', zt.ztStateOf(pD, NOW).tasks[firstId] === 2);
  ck('1565 不可重复领', zt.ztClaimTask(pD, firstId, NOW) === false);
  ck('1564 领取后该任务 status=2', zt.ztRewardPayload(pD, NOW).rewardPlayers[0].robotTask[0].status === 2);

  const sum = zt.ztSummary(pC, NOW);
  ck('summary 字段齐全', sum.mapId === 'm1001' && sum.cardClaimed >= 1 && sum.taskClaimed === 0);

  let n = 0;
  for (const [k, v] of checks) { n += v ? 1 : 0; console.log((v ? '  ok ' : 'FAIL ') + k); }
  console.log('unit ' + n + '/' + checks.length);
  console.log(n === checks.length ? 'PASS zhantuan-unit' : 'FAIL zhantuan-unit');
  process.exit(n === checks.length ? 0 : 1);
}

const TABLE = process.env.TABLE === 'old' ? 'old' : 'hot';
const DIR = TABLE === 'hot' ? 'proto/hot/' : 'proto/';
const PORT = Number(process.env.PORT ?? 9106);
const HOST = process.env.HOST ?? '127.0.0.1';
const WORLD = process.env.WORLD_FILE ?? 'server/data/world.json';
const root = protobuf.loadSync(DIR + 'gamepb.proto');
const msgmap = JSON.parse(readFileSync(DIR + 'msgmap.json', 'utf8'));
const world = JSON.parse(readFileSync(WORLD, 'utf8'));
const hero = world.players.find((p) => p.accountId === 'test1');
const frame = (id, uuid, body) => {
  const b = Buffer.alloc(8 + body.length);
  b.writeInt16LE(body.length + 6, 0); b.writeInt16LE(3, 2); b.writeInt16LE(id, 4); b.writeInt16LE(uuid, 6);
  Buffer.from(body).copy(b, 8); return b;
};
const enc = (id, o) => { const nm = msgmap.req[String(id)]; if (!nm || o === null) return Buffer.alloc(0); const t = root.lookupType(nm); return Buffer.from(t.encode(t.fromObject(o)).finish()); };
const dec = (id, buf) => { const nm = msgmap.resp[String(id)]; if (!nm) return null; const t = root.lookupType(nm); return t.toObject(t.decode(buf), { longs: Number, defaults: false }); };
const WATCH = new Set([3, 20, 1561, 1562, 1563, 1564, 1565]);
const c = { ws: new WebSocket('ws://' + HOST + ':' + PORT), seq: 16900, got: [], netError: false };
await new Promise((resolve) => { c.ws.on('open', resolve); c.ws.on('error', () => { c.netError = true; resolve(); }); });
if (c.netError) { console.log('FAIL zhantuan (ws connect ' + HOST + ':' + PORT + ')'); process.exit(1); }
c.ws.on('message', (raw) => {
  const b = Buffer.from(raw); const id = b.readUInt16LE(6);
  if (!WATCH.has(id)) return;
  let d = null; try { d = b.length > 14 ? dec(id, b.subarray(14)) : null; } catch { d = null; }
  c.got.push({ id, uuid: b.readUInt16LE(8), code: b.readInt32LE(10), bodyLen: b.length - 14, d });
});
const send = (id, o) => { const u = c.seq++; c.ws.send(frame(id, u, enc(id, o))); return u; };
const waitF = async (fn, ms = 6000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { const r = fn(); if (r) return r; await sleep0(40); } return null; };
const resp = (id, u) => c.got.find((f) => f.id === id && f.uuid === u);
const checks = [];
const ck = (n, v) => checks.push([n, !!v]);
const CARD0 = 'zt-card-1';
const TASK0 = 'zt-task-1';

await send(1, { accId: 'test1' });
const ul = send(3, { str: hero.id });
await waitF(() => c.got.some((f) => f.id === 3 && f.uuid === ul));
const loginOk = !!c.got.find((f) => f.id === 3 && f.uuid === ul && f.code === 0);
ck('登录成功', loginOk);
if (!loginOk) {
  console.log('FAIL zhantuan (' + TABLE + ') 登录失败');
  c.ws.close();
  process.exit(1);
}
c.got.length = 0;

if (TABLE === 'old') {
  // 旧表 proto/msgmap.json 里 1561–1565 完全没有 req/resp 类型：服务端必须空 ack，不能发帧
  for (const id of [1561, 1562, 1563, 1564, 1565]) {
    const u = send(id, id === 1563 ? { str: CARD0 } : id === 1565 ? { str: TASK0 } : id === 1564 ? { it: 1 } : null);
    const f = await waitF(() => resp(id, u));
    ck('旧表 ' + id + ' 回 code=0 空帧', !!f && f.code === 0 && f.bodyLen === 0);
  }
  ck('旧表无 S2C_20 错误帧', !c.got.some((f) => f.id === 20));
  let n = 0;
  for (const [k, v] of checks) { n += v ? 1 : 0; console.log((v ? '  ok ' : 'FAIL ') + k); }
  console.log('e2e ' + n + '/' + checks.length);
  console.log(n === checks.length ? 'PASS zhantuan old' : 'FAIL zhantuan old');
  c.ws.close();
  process.exit(n === checks.length ? 0 : 1);
}

// ---- 1561 战团角色列表
const u1 = send(1561, null);
const f1 = await waitF(() => resp(1561, u1));
ck('1561 回包 code=0', !!f1 && f1.code === 0);
const rl = f1?.d;
ck('1561 roleInfos >= 1 行（客户端 spread 无守卫）', !!rl && Array.isArray(rl.roleInfos) && rl.roleInfos.length >= 1);
const role = rl?.roleInfos?.[0];
ck('1561 mapId 非空', !!role && typeof role.mapId === 'string' && role.mapId.length > 0);
ck('1561 elapsedTime 可转数字', !!role && Number.isFinite(Number(role.elapsedTime)));
ck('1561 totalTime = 12 小时毫秒', !!role && Number(role.totalTime) === 43200000);
ck('1561 status ∈ {1,2}', !!role && [1, 2].includes(role.status));
ck('1561 寂静统计 money>0', !!role && !!role.guaJiStatistics && Number(role.guaJiStatistics.money) > 0);
ck('1561 寂静统计 expString 非空', !!role && typeof role.guaJiStatistics?.expString === 'string' && role.guaJiStatistics.expString.length > 0);
ck('1561 playerInfo 带 playerMsg.name', !!role?.playerInfo?.playerMsg?.name);
ck('1561 skillPrograms >= 1 行', Array.isArray(role?.skillPrograms) && role.skillPrograms.length >= 1);
ck('1561 无 S2C_20 错误帧', !c.got.some((f) => f.id === 20));

// ---- 1562 卡片加成
const u2 = send(1562, null);
const f2 = await waitF(() => resp(1562, u2));
ck('1562 回包 code=0', !!f2 && f2.code === 0);
const jc = f2?.d;
ck('1562 jiachengPlayer >= 1 行', !!jc && Array.isArray(jc.jiachengPlayer) && jc.jiachengPlayer.length >= 1);
ck('1562 jiacheng 卡 >= 1 行', Array.isArray(jc?.jiachengPlayer?.[0]?.jiacheng) && jc.jiachengPlayer[0].jiacheng.length >= 1);
ck('1562 卡片 uuid 全非空', jc.jiachengPlayer[0].jiacheng.every((x) => typeof x.uuid === 'string' && x.uuid.length > 0));
ck('1562 卡片都有 status', jc.jiachengPlayer[0].jiacheng.every((x) => [0, 1, 2].includes(x.status)));

// ---- 1563 领卡（幂等：首跑成功、二跑 code=-1，最终状态必须是 status=2）
const u3 = send(1563, { str: CARD0 });
const f3 = await waitF(() => resp(1563, u3));
ck('1563 回包到达', !!f3);
ck('1563 code ∈ {0,-1}（幂等）', !!f3 && [0, -1].includes(f3.code));
if (f3 && f3.code === 0) {
  const push = await waitF(() => c.got.filter((x) => x.id === 1562 && x.uuid === 0 && x.d).slice(-1)[0]);
  ck('1563 成功后推 S2C_1562 刷新红点', !!push);
  const row = push?.d?.jiachengPlayer?.[0]?.jiacheng?.find((x) => x.uuid === CARD0);
  ck('1563 推送里该卡已是 status=2', !!row && row.status === 2);
}
const u2b = send(1562, null);
const f2b = await waitF(() => resp(1562, u2b));
const row2 = f2b?.d?.jiachengPlayer?.[0]?.jiacheng?.find((x) => x.uuid === CARD0);
ck('1563 最终该卡 status=2', !!row2 && row2.status === 2);
ck('1562 ids 带出已领卡', Array.isArray(f2b?.d?.ids) && f2b.d.ids.includes(CARD0));
const u3b = send(1563, { str: 'no-such-card' });
const f3b = await waitF(() => resp(1563, u3b));
ck('1563 未知卡片 code=-1', !!f3b && f3b.code === -1);

// ---- 1564 机器人任务
const u4 = send(1564, { it: 1 });
const f4 = await waitF(() => resp(1564, u4));
ck('1564 回包 code=0', !!f4 && f4.code === 0);
const rw = f4?.d;
ck('1564 rewardPlayers >= 1 行', !!rw && Array.isArray(rw.rewardPlayers) && rw.rewardPlayers.length >= 1);
const tasks4 = rw?.rewardPlayers?.[0]?.robotTask;
ck('1564 robotTask >= 1 行', Array.isArray(tasks4) && tasks4.length >= 1);
ck('1564 每个任务 list >= 1 行（客户端读 e.list[0]）', tasks4.every((t) => Array.isArray(t.list) && t.list.length >= 1));
ck('1564 任务 id 全非空', tasks4.every((t) => typeof t.id === 'string' && t.id.length > 0));
ck('1564 任务 status ∈ {0,1,2}', tasks4.every((t) => [0, 1, 2].includes(t.status)));
const task0 = tasks4.find((t) => t.id === TASK0);
ck('1564 含 zt-task-1 行', !!task0);

// ---- 1565 领任务（幂等：可领则 code=0 回发任务 id，否则 code=-1）
const u5 = send(1565, { str: TASK0 });
const f5 = await waitF(() => resp(1565, u5));
ck('1565 回包到达', !!f5);
ck('1565 code ∈ {0,-1}（幂等）', !!f5 && [0, -1].includes(f5.code));
if (f5 && f5.code === 0) ck('1565 成功时回发任务 id', f5.d?.str === TASK0);
const u5b = send(1565, { str: 'no-such-task' });
const f5b = await waitF(() => resp(1565, u5b));
ck('1565 未知任务 code=-1', !!f5b && f5b.code === -1);
const u4b = send(1564, { it: 1 });
const f4b = await waitF(() => resp(1564, u4b));
const t0b = f4b?.d?.rewardPlayers?.[0]?.robotTask?.find((t) => t.id === TASK0);
ck('1565 之后 zt-task-1 状态与首次结果一致（0/1 -> 2）', !!f5 && (f5.code === 0 ? t0b?.status === 2 : [0, 1, 2].includes(t0b?.status)));
ck('全程无 S2C_20 错误帧', !c.got.some((f) => f.id === 20));

let n = 0;
for (const [k, v] of checks) { n += v ? 1 : 0; console.log((v ? '  ok ' : 'FAIL ') + k); }
console.log('e2e ' + n + '/' + checks.length);
console.log(n === checks.length ? 'PASS zhantuan hot' : 'FAIL zhantuan hot');
c.ws.close();
process.exit(n === checks.length ? 0 : 1);
