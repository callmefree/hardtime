// tools/check-springdaily.mjs - 第 172 轮：每日 / 每周活跃度奖励 425 + 424 活跃度实化
// 用法：
//   node tools/check-springdaily.mjs --unit
//   PROTO_DIR=hot PORT=9100 node tools/check-springdaily.mjs
// 断言依据（client-hot）：
//   MeiRiRenWuDlg.renderDayListItem: active = (id <= dayIndex) ? 已领 : (id > dayIndex && dayHyd >= hyd)
//   MeiRiRenWuDlg.getPanelReward(code, body) 遍历 body.strs 用 getData(HuoYueDuData, strs[i]) 取 rewards
//   -> 425 的 strs 必须是 HuoYueDuData 第一列原文，且发过的档位不能重复发（否则可无限领）。
import WebSocket from 'ws';
import protobuf from 'protobufjs';
import { readFileSync } from 'node:fs';

const UNIT = process.argv.includes('--unit');
const NOW = Date.UTC(2026, 10, 18, 6, 0, 0);

if (UNIT) {
  const S = await import('../server/src/modules/shared/activity/springdaily.ts');
  const checks = [];
  const ck = (n, c) => checks.push([n, !!c]);

  const rows = S.hyRows();
  ck('HuoYueDuData 解析出行', rows.length >= 10);
  const day = S.hyTiers(1);
  const week = S.hyTiers(2);
  ck('日档 5 档且 hyd 升序 20/40/60/80/100', day.length === 5 && day.map((r) => r.hyd).join(',') === '20,40,60,80,100');
  ck('周档 5 档且 hyd 升序 120/240/360/480/600', week.length === 5 && week.map((r) => r.hyd).join(',') === '120,240,360,480,600');
  ck('日档 id 是 1..5 原文', day.map((r) => r.id).join(',') === '1,2,3,4,5');
  ck('周档 id 是 6..10 原文', week.map((r) => r.id).join(',') === '6,7,8,9,10');
  ck('每档都有 rewards', day.concat(week).every((r) => r.rewards.length >= 1));
  ck('rewards 解析成 [id,count] 且 count>0', day[0].rewards.every((x) => typeof x[0] === 'string' && x[0].length > 0 && x[1] > 0));

  ck('hyDayKey 按 UTC 生成 YYYY-MM-DD', S.hyDayKey(NOW) === '2026-11-18');
  ck('hyWeekKey 形如 YYYY-Www', /^2026-W\d{2}$/.test(S.hyWeekKey(NOW)));

  // 首次访问按 doneTasks 种子化
  const p1 = { doneTasks: ['t1', 't2', 't3'] };
  const st1 = S.hyStateOf(p1, NOW);
  ck('首访 day = doneTasks*20 且封顶 100', st1.day === 60);
  ck('首访 week = doneTasks*20', st1.week === 60);
  ck('首访已领列表为空', st1.claimedDay.length === 0 && st1.claimedWeek.length === 0);
  ck('hyStateOf 回写 player.huoYue', p1.huoYue && p1.huoYue.dayKey === '2026-11-18');

  const p2 = { doneTasks: new Array(20).fill('t') };
  ck('day 封顶 100', S.hyStateOf(p2, NOW).day === 100);
  ck('week 按 doneTasks*20 种子化（20 档 -> 400）', S.hyStateOf(p2, NOW).week === 400);
  const p2b = { doneTasks: new Array(40).fill('t') };
  ck('week 封顶 600', S.hyStateOf(p2b, NOW).week === 600);

  // 加活跃度
  const p3 = { doneTasks: [] };
  const st3 = S.hyAddTask(p3, NOW);
  ck('完成任务 +20 活跃度', st3.day === 20 && st3.week === 20);
  for (let i = 0; i < 10; i++) S.hyAddTask(p3, NOW);
  ck('连续加活跃度 day 封顶 100', S.hyStateOf(p3, NOW).day === 100);
  ck('连续加活跃度 week 封顶 >= 120', S.hyStateOf(p3, NOW).week >= 120);

  // 领取
  const p4 = { doneTasks: ['a', 'b', 'c'] };
  const c1 = S.hyClaim(p4, 1, NOW);
  ck('日档 60 活跃度可领 1/2/3', c1.ok && c1.granted.join(',') === '1,2,3');
  ck('发放奖励条数与档位一致', c1.rewards.length >= 3);
  const c2 = S.hyClaim(p4, 1, NOW);
  ck('重复领取返回空（幂等）', c2.ok && c2.granted.length === 0 && c2.rewards.length === 0);
  const panel1 = S.hyPanel(p4, NOW);
  ck('424 dayIndex = 最大已领档 id（3）', panel1.dayIndex === 3);
  ck('424 dayHyd 与台账一致（60）', panel1.dayHyd === 60);
  ck('424 weekIndex 未领为 0', panel1.weekIndex === 0);
  ck('424 listMeiri 为空数组（本地无配置表）', Array.isArray(panel1.listMeiri) && panel1.listMeiri.length === 0);

  const c3 = S.hyClaim(p4, 2, NOW);
  ck('周档 60 活跃度不可领（未达 120）', c3.ok && c3.granted.length === 0);
  S.hyAddTask(p4, NOW); S.hyAddTask(p4, NOW); S.hyAddTask(p4, NOW);
  const c4 = S.hyClaim(p4, 2, NOW);
  ck('周档 120 达标后只领 6 号', c4.granted.join(',') === '6');
  ck('424 weekIndex = 6', S.hyPanel(p4, NOW).weekIndex === 6);

  // 跨日 / 跨周重置
  const nextDay = NOW + 86400000;
  const stNext = S.hyStateOf(p4, nextDay);
  ck('跨日 day 归零、claimedDay 清空', stNext.day === 0 && stNext.claimedDay.length === 0);
  const nextWeek = NOW + 8 * 86400000;
  const stNextWeek = S.hyStateOf(p4, nextWeek);
  ck('跨周 week 归零、claimedWeek 清空', stNextWeek.week === 0 && stNextWeek.claimedWeek.length === 0);

  // 失败路径
  ck('非法 it 返回 ok=false', S.hyClaim(p4, 9, NOW).ok === false);
  ck('无 player 返回 ok=false', S.hyClaim(null, 1, NOW).ok === false);
  ck('空 player 的 424 载荷全 0', S.hyPanel(null, NOW).dayHyd === 0 && S.hyPanel(null, NOW).dayIndex === 0);

  let pass = 0;
  for (const [n, c] of checks) { if (c) pass++; else console.log('FAIL ' + n); }
  console.log((pass === checks.length ? 'PASS' : 'FAIL') + ' springdaily-unit ' + pass + '/' + checks.length);
  process.exit(pass === checks.length ? 0 : 1);
}

// ---- 端到端 ----
const TABLE = process.env.TABLE === 'old' ? 'old' : 'hot';
const DIR = TABLE === 'old' ? 'proto/' : 'proto/hot/';
const PORT = Number(process.env.PORT ?? 9100);
const HOST = process.env.HOST ?? '127.0.0.1';
const WORLD = process.env.WORLD_FILE ?? 'server/data/world.json';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const root = protobuf.loadSync(DIR + 'gamepb.proto');
const msgmap = JSON.parse(readFileSync(DIR + 'msgmap.json', 'utf8'));
const world = JSON.parse(readFileSync(WORLD, 'utf8'));
const p1 = world.players.find((x) => x.accountId === 'test1');
if (!p1) { console.log('FAIL springdaily (missing test1 in ' + WORLD + ')'); process.exit(1); }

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
  if (msgmap.resp[String(id)] && b.length >= 14) { try { d = dec(id, b.subarray(14)); } catch { d = null; } }
  got.push({ id, uuid, code, len: b.length, d });
});
const send = async (id, o) => { ws.send(frame(id, seq++, enc(id, o))); await sleep(350); };
const hits = (mid) => got.filter((x) => x.id === mid);
const lastOf = (mid) => { const h = hits(mid); return h.length ? h[h.length - 1] : null; };
const clear = () => { got.length = 0; };

await opened;
if (netError) { console.log('FAIL springdaily (ws connect error ' + HOST + ':' + PORT + ')'); process.exit(1); }
await send(1, { accId: 'test1' });
await send(3, { str: p1.id });

const checks = []; const ck = (n, c) => checks.push([n, !!c]);

// 424：活跃度与已领档位自洽
clear(); await send(424, null);
const r424 = lastOf(424);
ck('424 回包 code=0', Number(r424?.code ?? -1) === 0);
ck('424 dayHyd 在 0..100', Number(r424?.d?.dayHyd ?? -1) >= 0 && Number(r424?.d?.dayHyd ?? 999) <= 100);
ck('424 weekHyd 在 0..600', Number(r424?.d?.weekHyd ?? -1) >= 0 && Number(r424?.d?.weekHyd ?? 9999) <= 600);
const dayHyd = Number(r424?.d?.dayHyd ?? 0);

// 425：日档领取（幂等口径：按存档现状判分支）
// 第 222 轮改口径：{strs: []} 在 proto3 编码 0 字节 ⇒ frame len=0 ⇒ 客户端 body=null ⇒
// MeiRiRenWuDlg.getPanelReward 读 e.strs 抛 TypeError。故「无可领」不再发 S2C_425 空帧，改发 S2C_20 code=-1。
const dayIdx0 = Number(r424?.d?.dayIndex ?? 0);
const expectFirst = dayHyd >= 20 && dayIdx0 < 5;
clear(); await send(425, { it: 1 });
const r425a = lastOf(425);
const strsA = r425a?.d?.strs ?? [];
if (expectFirst) {
  ck('425 首次领取回包 code=0', Number(r425a?.code ?? -1) === 0);
  ck('425 首次领取返回达标未领档位（strs 非空）', strsA.length >= 1);
  ck('425 成功帧带 body（payload > 0）', (r425a?.len ?? 0) > 14);
} else {
  ck('425 无可领档位时不发 425 帧', hits(425).length === 0);
  ck('425 无可领档位回 S2C_20 code=-1', hits(20).some((f) => f.code === -1));
}
ck('425 strs 是 HuoYueDuData 的 id 原文', strsA.every((s) => /^[0-9]+$/.test(s)));
clear(); await send(425, { it: 1 });
ck('425 重复领取不再发 code=0 且 0 字节的 425', !hits(425).some((f) => f.code === 0 && (f.len ?? 0) <= 14));
ck('425 重复领取回拒绝帧（或带档位的成功帧）', hits(20).some((f) => f.code === -1) || ((lastOf(425)?.d?.strs ?? []).length >= 1));

// 424 的 dayIndex 必须反映刚领的档位
clear(); await send(424, null);
const r424b = lastOf(424);
ck('424 dayIndex 随领取推进（>= max(领前, 领到最大档)）', Number(r424b?.d?.dayIndex ?? 0) >= Math.max(dayIdx0, strsA.length ? Math.max(...strsA.map(Number)) : 0));
ck('424 dayHyd 未被领取改变', Number(r424b?.d?.dayHyd ?? -1) === dayHyd);

// 425 周档：有可领才发 425，否则同样回 S2C_20 code=-1（第 222 轮口径）
clear(); await send(425, { it: 2 });
const r425w = lastOf(425);
if (r425w) {
  ck('425 周档 code=0 时带 body', (r425w?.len ?? 0) > 14);
  ck('425 周档 strs 均为 type=2 的 id（6..10）', (r425w?.d?.strs ?? []).every((s) => Number(s) >= 6 && Number(s) <= 10));
} else {
  ck('425 周档不足回 S2C_20 code=-1', hits(20).some((f) => f.code === -1));
}

ck('425 从不发 code=0 且 0 字节的帧', !hits(425).some((f) => f.code === 0 && (f.len ?? 0) <= 14));

let pass = 0;
for (const [n, c] of checks) { if (c) pass++; else console.log('FAIL ' + n); }
console.log((pass === checks.length ? 'PASS' : 'FAIL') + ' springdaily ' + TABLE + ' ' + pass + '/' + checks.length);
ws.close();
process.exit(pass === checks.length ? 0 : 1);
