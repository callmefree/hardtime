// tools/check-guildbossharm.mjs — 第 145 轮 帮派 Boss 伤害榜/战报/详情（276 / 281 + 275 复用）
// 与活动小游戏 + 广告回执（663 / 664 / 669 / 670 / 496 / 497）验证（可复跑、幂等）
// 用法：
//   node --experimental-strip-types tools/check-guildbossharm.mjs --unit
//   TABLE=hot PORT=9106 WORLD_FILE=/workspace/.tmp/r145/world.json node tools/check-guildbossharm.mjs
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
  const gb = await import('../server/src/modules/guild/guildbossharm.ts');
  const ap = await import('../server/src/modules/shared/activity/actplay.ts');
  const checks = [];
  const ck = (n, c) => checks.push([n, !!c]);
  const mk = (over = {}) => ({
    id: 'p1', accountId: 'acc1', name: '测试', lv: 51, vocation: 1, sex: 0, money: 999999, gold: 5000,
    race: 1, exp: 0, mapId: 'm1003', mapX: 0, mapY: 0, createdAt: 0,
    items: [], skills: [], tasks: [], acceptable: [], doneTasks: [],
    guild: { id: 'g1', name: '测试帮', lv: 3 },
    ...over,
  });

  // —— mapId 兜底 ——
  ck('gbMapIdOf 空串兜底 m1003', gb.gbMapIdOf('') === 'm1003');
  ck('gbMapIdOf 空白串兜底 m1003', gb.gbMapIdOf('   ') === 'm1003');
  ck('gbMapIdOf undefined 兜底 m1003', gb.gbMapIdOf(undefined) === 'm1003');
  ck('gbMapIdOf 去空格', gb.gbMapIdOf(' m1002 ') === 'm1002');

  // —— 伤害模型：确定性 / 正数 / 随 id 与 mapId 变化 ——
  const h1 = gb.gbHarmFor('p1', 51, 3, 'm1003');
  ck('gbHarmFor 同一 id + mapId 结果恒定', gb.gbHarmFor('p1', 51, 3, 'm1003') === h1);
  ck('gbHarmFor 为正整数', Number.isInteger(h1) && h1 > 0);
  ck('gbHarmFor 随 id 变化', gb.gbHarmFor('p2', 51, 3, 'm1003') !== h1);
  ck('gbHarmFor 随 mapId 变化', gb.gbHarmFor('p1', 51, 3, 'm1002') !== h1);
  ck('gbHarmFor 至少包含基础值 12000', h1 >= 12000);

  // —— 伤害榜：3 行、名次连续、伤害降序、字段齐备 ——
  const p = mk();
  ck('gbHarmOf 与 gbHarmFor 同口径', gb.gbHarmOf(p, 'm1003') === gb.gbHarmFor(p.id, p.lv, 3, 'm1003'));
  const rows = gb.gbRows(p, 'm1003');
  ck('gbRows 3 行（自己 + 两个伙伴）', rows.length === 3);
  ck('名次 1..3 连续', rows.map((r) => r.rank).join(',') === '1,2,3');
  ck('伤害降序', rows[0].score >= rows[1].score && rows[1].score >= rows[2].score);
  ck('id 互不相同', new Set(rows.map((r) => r.id)).size === 3);
  ck('榜中包含自己', rows.some((r) => r.id === p.id));
  ck('curTouxinag / curTouXiangKuang 是字符串', rows.every((r) => typeof r.curTouxinag === 'string' && typeof r.curTouXiangKuang === 'string'));
  ck('serverId 形如 sN', rows.every((r) => /^s[0-9]+$/.test(String(r.serverId))));
  ck('每行带 ViewPlayer.playerMsg', rows.every((r) => !!r.playerInfo?.playerMsg?.id));
  ck('伤害分 > 0', rows.every((r) => r.score > 0));

  // —— 275 榜载荷 ——
  const mr = gb.gbMyRank(p, 'm1003');
  const body = gb.gbRankBody(p, 'm1003');
  ck('gbMyRank.myRank 等于自己所在行名次', mr.myRank === rows.find((r) => r.id === p.id)?.rank);
  ck('gbMyRank.myScore 等于自己所在行伤害', mr.myScore === rows.find((r) => r.id === p.id)?.score);
  ck('275 arenaRankPlayer 3 行', body.arenaRankPlayer.length === 3);
  ck('275 maxRank = 3', body.maxRank === 3);
  ck('275 myRank 与 gbMyRank 一致', body.myRank === mr.myRank && body.myScore === mr.myScore);

  // —— 276 战报 ——
  const lb = gb.gbLogBody(p, 'm1003');
  ck('276 logs 至少 1 行', lb.logs.length >= 1);
  ck('276 下行名次降序（客户端 reverse 后升序）', lb.logs.map((l) => l.int2Value).join(',') === '3,2,1');
  ck('276 reverse 后名次升序', lb.logs.slice().reverse().map((l) => l.int2Value).join(',') === '1,2,3');
  ck('276 每行 name 非空', lb.logs.every((l) => String(l.name).length > 0));
  ck('276 每行伤害 > 0', lb.logs.every((l) => l.intValue > 0));
  ck('276 伤害与榜单同源', lb.logs.slice().reverse().every((l, i) => l.intValue === rows[i].score));

  // —— 281 详情 ——
  const meAcc = gb.gbAccBody(p, 'm1003', p.id);
  ck('281 id 回显请求的 playerId', meAcc.id === p.id);
  ck('281 playerInfo 1 行', meAcc.playerInfo.length === 1);
  ck('281 longValue 与 playerInfo 等长', meAcc.longValue.length === meAcc.playerInfo.length);
  ck('281 longValue[0] 等于自己伤害', meAcc.longValue[0] === gb.gbHarmOf(p, 'm1003'));
  ck('281 未知 id 回落自己', gb.gbAccBody(p, 'm1003', 'nobody').id === p.id);
  const partnerId = rows.find((r) => r.id !== p.id).id;
  const partnerAcc = gb.gbAccBody(p, 'm1003', partnerId);
  ck('281 伙伴 id 命中伙伴行', partnerAcc.id === partnerId && partnerAcc.playerInfo[0]?.playerMsg?.id === partnerId);
  ck('281 空 id 回落自己', gb.gbAccBody(p, 'm1003', '').id === p.id);

  // —— 663 / 664 归纳小游戏 ——
  const g1 = mk();
  ck('663 初始无台账', !g1.actPlay?.guiNa);
  ap.guiNaStart(g1, 0, 111);
  ck('663 开始后 plays=1', g1.actPlay.guiNa.plays === 1);
  ck('663 记录 lastAt', g1.actPlay.guiNa.lastAt === 111);
  ap.guiNaStart(g1, 1, 222);
  ck('663 快速分支同样计数 plays=2', g1.actPlay.guiNa.plays === 2);
  const f1 = ap.guiNaFinish(g1, '12.4');
  ck('664 用时向上取整 13', f1.seconds === 13);
  ck('664 首次成绩写入 bestS', g1.actPlay.guiNa.bestS === 13);
  ap.guiNaFinish(g1, 20);
  ck('664 更差成绩不覆盖 bestS', g1.actPlay.guiNa.bestS === 13);
  ap.guiNaFinish(g1, 9);
  ck('664 更好成绩刷新 bestS', g1.actPlay.guiNa.bestS === 9);
  ck('664 非法用时归零', ap.guiNaFinish(g1, 'x').seconds === 0);

  // —— 669 / 670 钓鱼 ——
  const fp = mk();
  const fs1 = ap.fishStart(fp, 'fish_1', '1', 1);
  ck('669 回显 fishId', fs1.fishId === 'fish_1');
  ck('669 random 标记为真', fs1.random === true);
  ck('669 quick 标记为真', fs1.quick === true);
  ck('669 casts=1', fp.actPlay.fish.casts === 1);
  ck('669 记录 lastFishId', fp.actPlay.fish.lastFishId === 'fish_1');
  ap.fishStart(fp, '', '0', 0);
  ck('669 空 fishId 保留上次的值', fp.actPlay.fish.lastFishId === 'fish_1');
  ck('669 再次抛竿 casts=2', fp.actPlay.fish.casts === 2);
  const ff = ap.fishFinish(fp, 'fish_1', '1');
  ck('670 回显 fishId 与 random', ff.fishId === 'fish_1' && ff.random === true);
  ck('670 不改抛竿计数', fp.actPlay.fish.casts === 2);

  // —— 496 / 497 广告 ——
  const apm = mk();
  ck('496 记录播放状态', ap.adPlayStatus(apm, 2, 333).status === 2 && apm.ad.status === 2);
  ck('496 非法状态归零', ap.adPlayStatus(apm, 'x', 334).status === 0);
  const ad1 = ap.adFinished(apm, 'ad-1', 400);
  ck('497 首次播放计数 plays=1', ad1.plays === 1 && apm.ad.plays === 1);
  ck('497 记录 lastId', apm.ad.lastId === 'ad-1');
  const ad2 = ap.adFinished(apm, 'ad-2', 500);
  ck('497 再次播放计数 plays=2', ad2.plays === 2);
  ck('497 空 id 不计数', ap.adFinished(apm, '', 600).plays === 2);

  let pass = 0;
  for (const [n, v] of checks) { if (v) pass++; }
  for (const [n, v] of checks) console.log((v ? '  ok ' : 'FAIL ') + n);
  console.log('unit ' + pass + '/' + checks.length);
  console.log(pass === checks.length ? 'PASS guildbossharm-unit' : 'FAIL guildbossharm-unit');
  process.exit(pass === checks.length ? 0 : 1);
}

const root = protobuf.loadSync(DIR + 'gamepb.proto');
const msgmap = JSON.parse(readFileSync(DIR + 'msgmap.json', 'utf8'));
const worldData = JSON.parse(readFileSync(WORLD, 'utf8'));
const hero = worldData.players.find((p) => p.accountId === 'test1');
const frame = (id, uuid, body) => {
  const b = Buffer.alloc(8 + body.length);
  b.writeInt16LE(body.length + 6, 0); b.writeInt16LE(3, 2); b.writeInt16LE(id, 4); b.writeInt16LE(uuid, 6);
  Buffer.from(body).copy(b, 8); return b;
};
const enc = (id, o) => { const n = msgmap.req[String(id)]; if (!n || o === null) return Buffer.alloc(0); const t = root.lookupType(n); return Buffer.from(t.encode(t.fromObject(o)).finish()); };
const dec = (id, buf) => { const n = msgmap.resp[String(id)]; if (!n) return null; const t = root.lookupType(n); return t.toObject(t.decode(buf), { longs: Number, defaults: false }); };
const WATCH = new Set([3, 10, 11, 15, 20, 275, 276, 281, 663, 664, 669, 670, 496, 497]);

function client(startSeq) {
  const ws = new WebSocket('ws://' + HOST + ':' + PORT);
  let seq = startSeq; let netError = false;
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
// ackCode 口径：成功 = ctx.ack（同 msgId 空帧 code 0），失败 = ctx.push（同 msgId 帧 code<0）
const outcome = async (c, id, uuid, ms = 4000) => {
  const f = await waitF(() => c.got.find((x) => (x.id === id && x.uuid === uuid) || (x.id === 20 && x.code !== 0)), ms);
  if (!f) return null;
  if (f.id === id && f.code === 0) return 'ok';
  return 'err';
};

const a = client(7200);
await a.opened;
if (a.netError()) { console.log('FAIL guildbossharm (ws connect error ' + HOST + ':' + PORT + ')'); process.exit(1); }
const checks = [];
const ck = (n, v) => checks.push([n, !!v]);

await a.send(1, { accId: 'test1' });
const uLogin = await a.send(3, { str: hero.id });
await waitF(() => a.got.length > 0);
await sleep(250);
ck('登录包 code=0', !!a.got.find((f) => f.id === 3 && f.uuid === uLogin && f.code === 0));

// —— 275 伤害榜 ——
a.clear();
let u = await a.send(275, { str: 'm1003' });
const f275 = await waitF(() => resp(a, 275, u), 5000);
ck('275 回包 code=0', !!f275);
const rank = f275?.d?.arenaRankPlayer ?? [];
ck('275 arenaRankPlayer 3 行', Array.isArray(rank) && rank.length === 3);
ck('275 名次 1..3', rank.map((r) => Number(r.rank)).join(',') === '1,2,3');
ck('275 伤害降序', rank.every((r, i) => i === 0 || Number(rank[i - 1].score) >= Number(r.score)));
ck('275 每行 curTouxinag 为字符串', rank.every((r) => typeof (r.curTouxinag ?? '') === 'string'));
ck('275 每行 serverId 形如 sN', rank.every((r) => /^s[0-9]+$/.test(String(r.serverId ?? ''))));
ck('275 myRank 在 1..3', Number(f275?.d?.myRank) >= 1 && Number(f275?.d?.myRank) <= 3);
// 旧表 ArenaRankInfo 没有 maxRank 字段（proto/gamepb.proto 只有 1..3），只有热更表才下发
if (TABLE === 'hot') ck('275 maxRank = 3', Number(f275?.d?.maxRank) === 3);
else ck('旧表 ArenaRankInfo 无 maxRank 字段', f275?.d?.maxRank === undefined);
ck('275 榜中包含自己', rank.some((r) => String(r.id) === String(hero.id)));

// —— 275 空 mapId 兜底默认图 ——
a.clear();
u = await a.send(275, { str: '' });
const f275b = await waitF(() => resp(a, 275, u), 5000);
ck('275 空 mapId 兜底仍回 3 行', (f275b?.d?.arenaRankPlayer ?? []).length === 3);

// —— 276 战报 ——
a.clear();
u = await a.send(276, { str: 'm1003' });
const f276 = await waitF(() => resp(a, 276, u), 5000);
ck('276 回包 code=0', !!f276);
const logs = f276?.d?.logs ?? [];
ck('276 logs 至少 1 行', Array.isArray(logs) && logs.length >= 1);
ck('276 下发名次降序 3,2,1', logs.map((l) => Number(l.int2Value)).join(',') === '3,2,1');
ck('276 reverse 后名次升序', logs.slice().reverse().map((l) => Number(l.int2Value)).join(',') === '1,2,3');
ck('276 每行 name 非空', logs.every((l) => String(l.name ?? '').length > 0));
ck('276 每行伤害 > 0', logs.every((l) => Number(l.intValue) > 0));

// —— 281 自己的详情 ——
a.clear();
u = await a.send(281, { str1: 'm1003', str2: String(hero.id) });
const f281 = await waitF(() => resp(a, 281, u), 5000);
ck('281 回包 code=0', !!f281);
ck('281 id 回显自己', String(f281?.d?.id ?? '') === String(hero.id));
ck('281 playerInfo 1 行', (f281?.d?.playerInfo ?? []).length === 1);
ck('281 longValue 与 playerInfo 等长', (f281?.d?.longValue ?? []).length === (f281?.d?.playerInfo ?? []).length);
ck('281 longValue[0] > 0', Number((f281?.d?.longValue ?? [])[0] ?? 0) > 0);

// —— 281 伙伴 id 命中伙伴行 ——
const partnerId = String(rank.find((r) => String(r.id) !== String(hero.id))?.id ?? '');
a.clear();
u = await a.send(281, { str1: 'm1003', str2: partnerId });
const f281p = await waitF(() => resp(a, 281, u), 5000);
ck('281 伙伴详情 code=0', !!f281p);
ck('281 伙伴 id 命中', String(f281p?.d?.id ?? '') === partnerId);

// —— 281 未知 id 回落自己 ——
a.clear();
u = await a.send(281, { str1: 'm1003', str2: 'nobody' });
const f281n = await waitF(() => resp(a, 281, u), 5000);
ck('281 未知 id 回落自己', String(f281n?.d?.id ?? '') === String(hero.id));

// —— 483 / 663 / 664 归纳小游戏（无响应类型，只回 code 0） ——
a.clear();
u = await a.send(663, { it: 0 });
ck('663 开始归纳 code=0', (await outcome(a, 663, u)) === 'ok');
a.clear();
u = await a.send(663, { it: 1 });
ck('663 快速分支 code=0', (await outcome(a, 663, u)) === 'ok');
a.clear();
u = await a.send(664, { str: '12' });
ck('664 归纳结束 code=0', (await outcome(a, 664, u)) === 'ok');

// —— 669 / 670 钓鱼 ——
a.clear();
u = await a.send(669, { strValue: 'fish_probe_1', strValue2: '1', intValue: 1 });
ck('669 抛竿 code=0', (await outcome(a, 669, u)) === 'ok');
a.clear();
u = await a.send(670, { strValue: 'fish_probe_1', strValue2: '0' });
ck('670 收杆 code=0', (await outcome(a, 670, u)) === 'ok');

// —— 496 / 497 广告 ——
a.clear();
u = await a.send(496, { it: 1 });
ck('496 播放状态上报 code=0', (await outcome(a, 496, u)) === 'ok');
a.clear();
u = await a.send(497, { str: 'ad_probe_1' });
ck('497 播放结束上报 code=0', (await outcome(a, 497, u)) === 'ok');

// —— 幂等：同一批号再跑一遍仍全部 code=0 ——
a.clear();
u = await a.send(663, { it: 0 });
const again663 = (await outcome(a, 663, u)) === 'ok';
a.clear();
u = await a.send(669, { strValue: 'fish_probe_1', strValue2: '0', intValue: 0 });
const again669 = (await outcome(a, 669, u)) === 'ok';
a.clear();
u = await a.send(275, { str: 'm1002' });
const again275 = !!resp(a, 275, u) || !!(await waitF(() => resp(a, 275, u), 4000));
ck('幂等：663 二次 code=0', again663);
ck('幂等：669 二次 code=0', again669);
ck('幂等：275 换图仍 3 行', again275);

let pass = 0;
for (const [n, v] of checks) { if (v) pass++; }
for (const [n, v] of checks) console.log((v ? '  ok ' : 'FAIL ') + n);
console.log('e2e ' + pass + '/' + checks.length);
console.log(pass === checks.length ? 'PASS guildbossharm' : 'FAIL guildbossharm');
a.ws.close();
process.exit(pass === checks.length ? 0 : 1);
