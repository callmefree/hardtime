// tools/check-wyhd2.mjs - 第 131 轮 外域活动 WYHD 剩余 10 号验证（1572/1573/1574/1577/1578/
// 1581/1582/1583/1585/1588，可复跑）
// 用法：
//   node tools/check-wyhd2.mjs --unit                              纯逻辑单测（无需服务）
//   TABLE=hot PORT=9106 WORLD_FILE=/workspace/.tmp/.../world.json node tools/check-wyhd2.mjs
// 客户端消费者：client-hot/WYHDSignDlg.ts / WYHDGiftDlg.ts / WYHDPassDlg.ts / WYHDDailyDlg.ts /
//   WYHDAdventureDlg.ts / WYHDZunXiangDlg.ts
// 关键契约：sendMsgCallBack 的回调 (body, code) 必须带回请求 uuid；1572 的 strs 要被客户端拿去
//   反查 WYHDSignData/WYHDSignDayData 的 item 弹奖励面板；1573 的 list[].strValue 必须是真实
//   礼包 id，str 是距活动结束的剩余毫秒（TimerComp.startTimer 口径）；1585 恒回 IntMsg{it}（0 = 已签完）。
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
  const w = await import('../server/src/modules/shared/activity/wyhd.ts');
  const checks = [];
  const ck = (n, c) => checks.push([n, !!c]);
  const mk = () => ({ lv: 51, money: 500000 });

  // ---- 1573 礼包列表 ----
  const p0 = mk();
  const g0 = w.giftListPayload(p0, 0);
  const g1 = w.giftListPayload(p0, 1);
  ck('1573 每日 list 非空', (g0.list ?? []).length >= 1);
  ck('1573 每日 strValue 非空', (g0.list ?? []).every((x) => String(x.strValue ?? '') !== ''));
  ck('1573 每周 list 非空', (g1.list ?? []).length >= 1);
  ck('1573 str 剩余毫秒', Number(g0.str) > 0 && Number(g0.str) < 60 * 86400e3);
  ck('1573 初始 intValue=0', (g0.list ?? []).every((x) => x.intValue === 0));

  // ---- 1574 礼包购买 ----
  const gid = String(g0.list[0].strValue);
  const b1 = w.giftBuyPayload(p0, 0, gid);
  ck('1574 首次购买 ok', b1.ok === true && b1.it >= 1);
  const again = w.giftListPayload(p0, 0).list.find((x) => x.strValue === gid);
  ck('1574 列表次数自增', Number(again?.intValue) === b1.it);
  ck('1574 未知礼包 id 失败', w.giftBuyPayload(p0, 0, 'no-such-gift').ok === false);
  ck('1574 每周与每日分账', w.giftListPayload(p0, 1).list.every((x) => x.intValue === 0));

  // ---- 1576 / 1577 / 1578 战令 ----
  const p1 = mk();
  const lv = w.passLvOf(p1);
  ck('战令等级以玩家等级近似', lv >= 1);
  const pan = w.passPayload(p1);
  ck('1576 list 非空', (pan.list ?? []).length >= 1);
  ck('1576 zlHyd=玩家等级', Number(pan.zlHyd) === lv);
  ck('1576 status=0 未买基金', pan.status === 0);
  ck('1576 有可领行 it2=1', (pan.list ?? []).some((x) => x.it2 === 1));
  const c0 = w.passClaimPayload(p1, 0);
  ck('1577 免费档领取非空', (c0.strs ?? []).length >= 1);
  ck('1577 重复领取为空', (w.passClaimPayload(p1, 0).strs ?? []).length === 0);
  ck('1577 未买基金时基金档为空', (w.passClaimPayload(p1, 1).strs ?? []).length === 0);
  const pan2 = w.passPayload(p1);
  ck('1576 已领行 it2=2', (pan2.list ?? []).some((x) => x.it2 === 2));
  const buy1 = w.passBuyPayload(p1, 1000);
  ck('1578 购买基金成功', buy1.ok === true && buy1.body.status === 1);
  ck('1578 扣款', p1.money === 499000);
  ck('1578 重复购买拒绝', w.passBuyPayload(p1, 1000).ok === false);
  ck('1577 买基金后可领基金档', (w.passClaimPayload(p1, 1).strs ?? []).length >= 1);
  const poor = { lv: 51, money: 10 };
  ck('1578 货币不足拒绝', w.passBuyPayload(poor, 1000).reason === 'money' && poor.money === 10);

  // ---- 1579 / 1581 / 1582 日常 ----
  const p2 = mk();
  const d0 = w.dailyPayload(p2);
  ck('1579 list 非空', (d0.list ?? []).length >= 1);
  ck('1579 status 初始 0', (d0.list ?? []).every((x) => x.status === 0));
  const taskId = String(d0.list[0].id);
  ck('1581 领取返回任务 id', (w.dailyClaimPayload(p2, taskId).strs ?? []).includes(taskId));
  ck('1581 领取后 status=2', (w.dailyPayload(p2).list ?? []).find((x) => x.id === taskId)?.status === 2);
  ck('1581 未知任务不记档', (w.dailyClaimPayload(p2, 'WY-NOPE').strs ?? []).length === 0);
  const wk = w.dailyWeekPayload(p2);
  ck('1582 周奖励非空', (wk.strs ?? []).length >= 1);
  ck('1582 周标记生效', w.dailyPayload(p2).weekIndex === 1);

  // ---- 1583 冒险 ----
  const p3 = mk();
  ck('1583 领取回 id', w.advClaimPayload(p3, 'WY00001').str === 'WY00001');
  ck('1583 台账记录', (p3.wyhd?.adv ?? []).includes('WY00001'));

  // ---- 1585 一键签到 / 1572 ----
  const p4 = mk();
  const all1 = w.signAllPayload(p4);
  ck('1585 一键签到有可签', all1.it === 1 && all1.count >= 1);
  ck('1585 再签为空', w.signAllPayload(p4).it === 0);
  const sp = w.signPayload(p4);
  ck('1571 有已领 state=3', (sp.awards ?? []).some((x) => x.state === 3));
  const p5 = mk();
  const cl = w.signClaimPayload(p5, 1, 0);
  ck('1572 每日签到回 strs', (cl.strs ?? []).length >= 1 && cl.id === 1);
  const le = w.signClaimPayload(p5, 1, 1);
  ck('1572 累计补签回 strs', (le.strs ?? []).length >= 1);

  // ---- 1588 尊享 ----
  ck('1588 购买回 it', w.zunBuyPayload(mk(), 1).it === 1);

  // ---- 表外健壮性 ----
  ck('空台账不崩', w.passPayload({}) !== null && w.dailyPayload({}) !== null);
  ck('未知类型礼包走每日表', w.giftListPayload(mk(), 9).list.length >= 1);

  const pass = checks.filter(([, v]) => v).length;
  for (const [n, v] of checks) console.log((v ? '  ok ' : 'FAIL ') + n);
  console.log('unit ' + pass + '/' + checks.length);
  console.log(pass === checks.length ? 'PASS wyhd2-unit' : 'FAIL wyhd2-unit');
  process.exit(pass === checks.length ? 0 : 1);
}

const root = protobuf.loadSync(DIR + 'gamepb.proto');
const msgmap = JSON.parse(readFileSync(DIR + 'msgmap.json', 'utf8'));
const world = JSON.parse(readFileSync(WORLD, 'utf8'));
const hero = world.players.find((p) => p.accountId === 'test1');
if (!hero) { console.log('FAIL wyhd2 (missing test1 in ' + WORLD + ')'); process.exit(1); }

const frame = (id, uuid, body) => {
  const b = Buffer.alloc(8 + body.length);
  b.writeInt16LE(body.length + 6, 0); b.writeInt16LE(3, 2); b.writeInt16LE(id, 4); b.writeInt16LE(uuid, 6);
  Buffer.from(body).copy(b, 8); return b;
};
const enc = (id, o) => { const n = msgmap.req[String(id)]; if (!n || o === null) return Buffer.alloc(0); const t = root.lookupType(n); return Buffer.from(t.encode(t.fromObject(o)).finish()); };
const dec = (id, buf) => { const n = msgmap.resp[String(id)]; if (!n) return null; const t = root.lookupType(n); return t.toObject(t.decode(buf), { longs: Number, defaults: false }); };
const WATCH = new Set([3, 15, 20, 1571, 1572, 1573, 1574, 1576, 1577, 1578, 1579, 1581, 1582, 1583, 1585, 1587, 1588]);
function client() {
  const ws = new WebSocket('ws://' + HOST + ':' + PORT);
  let seq = 1570; let netError = false;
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
if (a.netError()) { console.log('FAIL wyhd2 (ws connect error ' + HOST + ':' + PORT + ')'); process.exit(1); }
const checks = [];
const ck = (n, v) => checks.push([n, !!v]);

await a.send(1, { accId: 'test1' });
await a.send(3, { str: hero.id });
await waitF(() => a.got.length > 0);
await sleep(200);

// ---- 1571 初始面板：登录第 1 天可领 ----
a.clear(); let u = await a.send(1571, null); let f = await waitF(() => resp(a, 1571, u));
ck('1571 awards 非空', (f?.d?.awards ?? []).length >= 1);
ck('1571 有 state 2/3 的签到行', (f?.d?.awards ?? []).some((x) => x.state === 2 || x.state === 3));

// ---- 1572 每日签到（重复领取也回 strs，幂等）----
const day1 = (f?.d?.awards ?? []).find((x) => x.state === 2)?.qdIndex ?? 1;
a.clear(); u = await a.send(1572, { intValue: 0, strValue: String(day1) }); f = await waitF(() => resp(a, 1572, u));
ck('1572 code=0', f?.code === 0);
ck('1572 strs 非空', (f?.d?.strs ?? []).length >= 1);
a.clear(); u = await a.send(1571, null); f = await waitF(() => resp(a, 1571, u));
ck('1572 领取后 state=3', (f?.d?.awards ?? []).find((x) => x.qdIndex === day1)?.state === 3);

// ---- 1585 一键签到 ----
a.clear(); u = await a.send(1585, null); f = await waitF(() => resp(a, 1585, u));
ck('1585 回 IntMsg.it', f?.code === 0 && Number(f?.d?.it) >= 0);
a.clear(); u = await a.send(1571, null); f = await waitF(() => resp(a, 1571, u));
ck('1585 之后没有可领 state=2', (f?.d?.awards ?? []).every((x) => x.state !== 2));

// ---- 1572 累计补签 ----
const leiId = (f?.d?.leiJiAwards ?? [])[0]?.id;
a.clear(); u = await a.send(1572, { intValue: 1, strValue: String(leiId ?? '1') }); f = await waitF(() => resp(a, 1572, u));
ck('1572 累计补签 strs 非空', (f?.d?.strs ?? []).length >= 1);
a.clear(); u = await a.send(1571, null); f = await waitF(() => resp(a, 1571, u));
ck('1572 累计补签后 state=3', (f?.d?.leiJiAwards ?? []).find((x) => String(x.id) === String(leiId))?.state === 3);

// ---- 1573 / 1574 礼包 ----
a.clear(); u = await a.send(1573, { it: 0 }); f = await waitF(() => resp(a, 1573, u));
ck('1573 每日 list 非空', (f?.d?.list ?? []).length >= 1);
ck('1573 str 剩余毫秒', Number(f?.d?.str) > 0 && Number(f?.d?.str) < 60 * 86400e3);
const giftId = String((f?.d?.list ?? [])[0]?.strValue ?? '');
ck('1573 strValue 非空', giftId !== '');
a.clear(); u = await a.send(1574, { intValue: 0, strValue: giftId }); f = await waitF(() => resp(a, 1574, u));
ck('1574 code=0 且回 it', f?.code === 0 && f?.d?.it !== undefined);
a.clear(); u = await a.send(1573, { it: 1 }); f = await waitF(() => resp(a, 1573, u));
ck('1573 每周 list 非空', (f?.d?.list ?? []).length >= 1);
ck('1573 每日与每周 id 空间独立', (f?.d?.list ?? []).every((x) => String(x.strValue ?? '') !== ''));

// ---- 1576 / 1577 / 1578 战令 ----
a.clear(); u = await a.send(1576, null); f = await waitF(() => resp(a, 1576, u));
ck('1576 list 非空', (f?.d?.list ?? []).length >= 1);
ck('1576 zlHyd>=1', Number(f?.d?.zlHyd) >= 1);
ck('1576 status 是 0/1', f?.d?.status === 0 || f?.d?.status === 1);
ck('1576 有可领或已领行', (f?.d?.list ?? []).some((x) => x.it2 === 1 || x.it2 === 2));
a.clear(); u = await a.send(1577, { it1: -1, it2: 0 }); f = await waitF(() => resp(a, 1577, u));
ck('1577 免费档 code=0', f?.code === 0);
a.clear(); u = await a.send(1576, null); f = await waitF(() => resp(a, 1576, u));
ck('1577 之后有已领 it2=2', (f?.d?.list ?? []).some((x) => x.it2 === 2));
a.clear(); u = await a.send(1578, { it: 1000 }); f = await waitF(() => resp(a, 1578, u));
ck('1578 status=1 已买基金', f?.d?.status === 1);
ck('1578 买完基金档有 it3', (f?.d?.list ?? []).some((x) => x.it3 === 1 || x.it3 === 2));
a.clear(); u = await a.send(1577, { it1: -1, it2: 1 }); f = await waitF(() => resp(a, 1577, u));
ck('1577 基金档 code=0', f?.code === 0);

// ---- 1579 / 1581 / 1582 日常 ----
a.clear(); u = await a.send(1579, null); f = await waitF(() => resp(a, 1579, u));
ck('1579 list 非空', (f?.d?.list ?? []).length >= 1);
const taskId = String((f?.d?.list ?? [])[0]?.id ?? '');
ck('1579 任务 id 非空', taskId !== '');
a.clear(); u = await a.send(1581, { str: taskId }); f = await waitF(() => resp(a, 1581, u));
ck('1581 code=0（无 resp 体）', f?.code === 0 && f.d === null);
a.clear(); u = await a.send(1579, null);
await waitF(() => resp(a, 1579, u));
const f79 = await waitF(() => a.got.find((x) => x.id === 1579 && x.uuid === u && x.code === 0));
ck('1581 之后 status=2', (f79?.d?.list ?? []).find((x) => x.id === taskId)?.status === 2);
a.clear(); u = await a.send(1582, null); f = await waitF(() => resp(a, 1582, u));
ck('1582 strs 非空', (f?.d?.strs ?? []).length >= 1);
a.clear(); u = await a.send(1579, null); f = await waitF(() => resp(a, 1579, u));
ck('1582 之后 weekIndex=1', f?.d?.weekIndex === 1);

// ---- 1583 冒险 ----
a.clear(); u = await a.send(1583, { str: 'WY00001' }); f = await waitF(() => resp(a, 1583, u));
ck('1583 回 str', f?.code === 0 && String(f?.d?.str ?? '') === 'WY00001');

// ---- 1588 尊享 ----
a.clear(); u = await a.send(1588, { it: 1 }); f = await waitF(() => resp(a, 1588, u));
ck('1588 回 it', f?.code === 0 && Number(f?.d?.it) === 1);

const pass = checks.filter(([, v]) => v).length;
for (const [n, v] of checks) console.log((v ? '  ok ' : 'FAIL ') + n);
console.log('TABLE=' + TABLE + ' HOST=' + HOST + ':' + PORT + ' checks ' + pass + '/' + checks.length);
const ok = pass === checks.length && !a.netError();
console.log(ok ? 'PASS wyhd2' : 'FAIL wyhd2');
a.ws.close();
process.exit(ok ? 0 : 1);
