// tools/check-returnactivity2.mjs — 第 130 轮 回归活动 ReturnActivity 剩余 13 号验证（只读、可复跑）
// 覆盖 1332 / 1333 / 1335（第209轮起由 hgact.ts 真模型接管）/ 1337 / 1338 / 1339（含 S2C_44 推送）/ 1341 / 1343 / 1345 / 1346 / 1347 / 1348 / 1350
// 用法：
//   node --experimental-strip-types tools/check-returnactivity2.mjs --unit
//   TABLE=hot PORT=9106 node tools/check-returnactivity2.mjs
// 1332/1333/1335 会写回归签到/领取台账；其余号只读。重复跑时签到与领取状态会保留。
// WORLD_FILE 只用来取 test1 的 id 做登录，不读材料数。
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
const DAY = 86400000;

if (UNIT) {
  const m = await import('../server/src/modules/shared/activity/returnactivity.ts');
  const pb = protobuf.loadSync('proto/hot/gamepb.proto');
  const checks = [];
  const ck = (n, c) => checks.push([n, !!c]);
  // 取活动窗口内的时间（HuiGuiActCLData: 1759075200 ~ 1760198399 秒），windowMs 不做「未来钳制」，与第 107 轮同口径
  const now = 1759500000000;

  const HG = await import('../server/src/modules/shared/activity/hgact.ts');
  const hp = { id: 'ra-unit', lv: 60 };
  const qd = HG.hgSignPanel(hp, now);
  ck('1332 awards 7 条（HuiGuiActQDData 行数）', qd.awards.length === 7 && qd.loginDays === 1);
  ck('1332 qdIndex 用配置 day 列 1..7', qd.awards.map((a) => a.qdIndex).join(',') === '1,2,3,4,5,6,7');
  ck('1332 首日 state=2、其余 state=0', qd.awards[0].state === 2 && qd.awards.slice(1).every((a) => a.state === 0));
  ck('1332 hdEndTime 是毫秒串且在未来', typeof qd.hdEndTime === 'string' && Number(qd.hdEndTime) > now);
  ck('1332 leiJiAwards 非空（客户端可能遍历）', Array.isArray(qd.leiJiAwards) && qd.leiJiAwards.length >= 1);

  const sg = HG.hgSign(hp, '1', 0, now);
  ck('1333 普通领取成功且 state=6', sg.ok && sg.state === 6);
  ck('1333 重复领取被拒', HG.hgSign(hp, '1', 0, now).reason === 'signed');
  ck('1333 领取后 1332 首日 state=6', HG.hgSignPanel(hp, now).awards[0].state === 6);

  const dr = m.hgDrawPayload();
  ck('1343 四字段全 number 且为 0', dr.drawCount === 0 && dr.todayCountDraw === 0 && dr.curLuckly === 0 && dr.bigRecard === 0);

  const cjRows = m.hgCJDrawPayload(1).strs;
  ck('1339 十连 10 条', cjRows.length === 10);
  ck('1339 单抽 1 条 / 预览 1 条', m.hgCJDrawPayload(0).strs.length === 1 && m.hgCJDrawPayload(2).strs.length === 1);
  ck('1339 strs 全部命中 HuiGuiActCJData（1001..1037）', cjRows.every((s) => /^10(3[0-7]|[0-2][0-9])$/.test(s)));
  ck('1339 id 字段是空串（客户端不用）', m.hgCJDrawPayload(0).id === '');

  const items = m.hgCJRewardItemsPayload();
  ck('S2C_44 items 1 条且 tempId 取 exChangeItemId', items.items.length === 1 && items.items[0].tempId === 'I0120020');
  ck('S2C_44 weidu=0', items.weidu === 0);

  const win = m.hgCJExchangeWindow(now);
  ck('1345 strValue 活动结束毫秒 > now', Number(win.strValue) > now);
  ck('1345 strValue2 = 结束 + exChangeDay 天', Number(win.strValue2) - Number(win.strValue) === 8 * DAY);

  const sev = m.hgSeverListPayload();
  ck('1346 oldPlayerInfo 3 条', sev.oldPlayerInfo.length === 3);
  ck('1346 serId 是 x_y 形式且含两个服', sev.oldPlayerInfo.filter((r) => r.serId === '1_1').length === 2 && sev.oldPlayerInfo.some((r) => r.serId === '1_2'));
  ck('1346 组内战力递减', sev.oldPlayerInfo.filter((r) => r.serId === '1_1').every((r, i, a) => i === 0 || a[i - 1].zhanli > r.zhanli));
  ck('1346 字段类型（count/lv/zhanli/qian 都是 number）', sev.oldPlayerInfo.every((r) => typeof r.count === 'number' && typeof r.lv === 'number' && typeof r.zhanli === 'number' && typeof r.qian === 'number'));

  // r314 Stage 5：hgGiftPayload 改成双态（活动开/关由配置窗口 + 显式开关决定）。
  // 单测里显式传 forceOpen=true 才能稳定拿到「开启态」的 gift 行；关闭态见 check-returnactivity.mjs。
  ck('1337 走 HuiGuiActRYData（type=2）', m.hgGiftPayload(2, Date.now(), true).type === 2 && m.hgGiftPayload(2, Date.now(), true).gift.length > 0);
  ck('1338 走 HuiGuiActCQData（type=1）', m.hgGiftPayload(1, Date.now(), true).type === 1 && m.hgGiftPayload(1, Date.now(), true).gift.length > 0);

  // Str2Msg 序号倒置：strValue2 是 1 号字段、strValue 是 2 号字段，编解码后不许串味
  const t2 = pb.lookupType('Str2Msg');
  const buf2 = Buffer.from(t2.encode(t2.fromObject({ strValue: '111', strValue2: '222' })).finish());
  const back = t2.toObject(t2.decode(buf2), { longs: Number, defaults: false });
  ck('Str2Msg 编解码后 strValue=111 / strValue2=222', back.strValue === '111' && back.strValue2 === '222');
  const tq = pb.lookupType('QDInfo');
  const bufq = Buffer.from(tq.encode(tq.fromObject(qd)).finish());
  const qdBack = tq.toObject(tq.decode(bufq), { longs: Number, defaults: false });
  ck('QDInfo 整包编解码不丢 awards', (qdBack.awards || []).length === 7);

  const pass = checks.filter((x) => x[1]).length;
  for (const [n, ok] of checks) if (!ok) console.log('FAIL ' + n);
  console.log('unit ' + pass + '/' + checks.length);
  console.log(pass === checks.length ? 'PASS returnactivity2-unit' : 'FAIL returnactivity2-unit');
  process.exit(pass === checks.length ? 0 : 1);
}

const root = protobuf.loadSync(DIR + 'gamepb.proto');
const msgmap = JSON.parse(readFileSync(DIR + 'msgmap.json', 'utf8'));
const world = JSON.parse(readFileSync(WORLD, 'utf8'));
const hero = world.players.find((p) => p.accountId === 'test1');
if (!hero) { console.log('FAIL returnactivity2 (missing test1 in ' + WORLD + ')'); process.exit(1); }
const cjIds = new Set(Array.from({ length: 37 }, (_, i) => String(1001 + i)));

const frame = (id, uuid, body) => {
  const b = Buffer.alloc(8 + body.length);
  b.writeInt16LE(body.length + 6, 0); b.writeInt16LE(3, 2); b.writeInt16LE(id, 4); b.writeInt16LE(uuid, 6);
  Buffer.from(body).copy(b, 8); return b;
};
const enc = (id, o) => { const n = msgmap.req[String(id)]; if (!n || o === null) return Buffer.alloc(0); const t = root.lookupType(n); return Buffer.from(t.encode(t.fromObject(o)).finish()); };
const dec = (id, buf) => { const n = msgmap.resp[String(id)]; if (!n) return null; const t = root.lookupType(n); return t.toObject(t.decode(buf), { longs: Number, defaults: false }); };
const WATCH = new Set([3, 4, 44, 1332, 1333, 1335, 1336, 1337, 1338, 1339, 1341, 1343, 1345, 1346, 1347, 1348, 1350]);

function client() {
  const ws = new WebSocket('ws://' + HOST + ':' + PORT);
  let seq = 1001; let netError = false;
  const got = [];
  let resolveOpen; const opened = new Promise((r) => { resolveOpen = r; });
  ws.on('open', () => resolveOpen());
  ws.on('error', () => { netError = true; resolveOpen(); });
  ws.on('message', (raw) => {
    const b = Buffer.from(raw);
    const id = b.readUInt16LE(6); const uuid = b.readUInt16LE(8);
    const code = b.length >= 14 ? b.readInt32LE(10) : 0;
    const body = b.length > 14 ? b.subarray(14) : Buffer.alloc(0);
    let obj = null;
    if (WATCH.has(id) && body.length) { try { obj = dec(id, body); } catch (e) { obj = { __decodeError: String(e) }; } }
    got.push({ id, uuid, code, obj, len: b.length });
  });
  return {
    ws, got,
    open: opened,
    get error() { return netError; },
    send(id, o) { const u = seq++; ws.send(frame(id, u, enc(id, o))); return u; },
    close() { try { ws.close(); } catch (e) {} },
  };
}

const waitF = async (c, id, uuid, ms) => {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    const f = c.got.find((x) => x.id === id && (uuid === undefined || x.uuid === uuid));
    if (f) return f;
    if (c.error) return null;
    await sleep(40);
  }
  return null;
};

const waitFrom = async (c, id, from, ms) => {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    const f = c.got.slice(from).find((x) => x.id === id);
    if (f) return f;
    if (c.error) return null;
    await sleep(40);
  }
  return null;
};

const checks = [];
const ck = (n, c) => checks.push([n, !!c]);
const c = client();
await c.open;
if (c.error) { console.log('FAIL returnactivity2 (connect ' + HOST + ':' + PORT + ')'); process.exit(1); }
c.send(1, { accId: 'test1' });
const auth = await waitF(c, 1, undefined, 8000);
ck('登录鉴权 S2C_1 code=0', auth && auth.code === 0);
c.send(3, { str: hero.id });
const login = await waitF(c, 3, undefined, 8000);
ck('进入角色 S2C_3 code=0', login && login.code === 0);
await waitF(c, 4, undefined, 8000);

const now = Date.now();

// 1) 1332 签到面板
const u1332 = c.send(1332, null);
const r1332 = await waitF(c, 1332, u1332, 8000);
ck('1332 code=0', r1332 && r1332.code === 0);
const qd = (r1332 && r1332.obj) || {};
ck('1332 awards 7 条且 state ∈ {0,2,3,6}', (qd.awards || []).length === 7 && qd.awards.every((a) => [0, 2, 3, 6].includes(a.state)));
ck('1332 首日已解锁（state 2/3/6）', qd.awards && qd.awards[0] && [2, 3, 6].includes(qd.awards[0].state));
ck('1332 hdEndTime 毫秒 > now', Number(qd.hdEndTime) > now);
ck('1332 leiJiAwards 非空', (qd.leiJiAwards || []).length >= 1);

// 2) 1333 领取确认
const u1333 = c.send(1333, { intValue: 0, strValue: '99' });
const r1333 = await waitF(c, 1333, u1333, 8000);
ck('1333 未知签到档 code=-1', r1333 && r1333.code === -1);

// 3) 1335 任务领奖（IdMsg 字段名是 str）
const u1335 = c.send(1335, { str: '9999' });
const r1335 = await waitF(c, 1335, u1335, 8000);
ck('1335 未知任务 code=-1', r1335 && r1335.code === -1);

// 4) 1337 充值档礼包 / 1338 货币档礼包（整包 TuanBenGiftResp）
// r314 Stage 5：与 1336 同口径双态 —— 关闭态 {type,endTime:0} 无 gift；开启态带 gift + endTime 毫秒。
// 注意 1337/1338 **本身就是领取**（不是只读查询），所以「领取前」的红点态必须先用只读的 1336 观察。
const ACT_OPEN = process.env.HG_ACT_OPEN === '1';
if (ACT_OPEN) {
  const uPanel0 = c.send(1336, { it: 1 });
  const rPanel0 = await waitF(c, 1336, uPanel0, 8000);
  const gPre = (rPanel0?.obj?.gift || []).find((x) => Number(x.it1) === 1);
  ck('1336 只读面板免费档 it2=1（点亮红点）', !!gPre && Number(gPre.it2) === 1);
  ck('1336 只读面板免费档 it3 起始 0', !!gPre && Number(gPre.it3) === 0);
}
const u1337 = c.send(1337, { str: '1' });
const r1337 = await waitF(c, 1337, u1337, 8000);
ck('1337 code=0 type=2', r1337 && r1337.code === 0 && r1337.obj?.type === 2);
if (ACT_OPEN) {
  ck('1337 开启态 gift 非空且 endTime 毫秒 > now', (r1337?.obj?.gift || []).length > 0 && Number(r1337?.obj?.endTime) > now);
  const g1 = (r1337?.obj?.gift || []).find((x) => Number(x.it1) === 1);
  ck('1337 领取后台账 it3=1 且转 it2=2（红点熄灭）', !!g1 && Number(g1.it3) === 1 && Number(g1.it2) === 2);
  const uAgain = c.send(1337, { str: '1' });
  const rAgain = await waitF(c, 1337, uAgain, 8000);
  ck('1337 重复领取被拒（code!=0）', !!rAgain && rAgain.code !== 0);
} else {
  ck('1337 关闭态 endTime=0 且无 gift', Number(r1337?.obj?.endTime) === 0 && !('gift' in (r1337?.obj ?? {})));
}
const u1338 = c.send(1338, { str: '1' });
const r1338 = await waitF(c, 1338, u1338, 8000);
ck('1338 code=0 type=1', r1338 && r1338.code === 0 && r1338.obj?.type === 1);
if (ACT_OPEN) {
  const gAfter = (r1338?.obj?.gift || []).find((x) => Number(x.it1) === 1);
  ck('1338 领取后台账 it3=1 且转 it2=2（红点熄灭）', !!gAfter && Number(gAfter.it3) === 1 && Number(gAfter.it2) === 2);
  const uAgain2 = c.send(1338, { str: '1' });
  const rAgain2 = await waitF(c, 1338, uAgain2, 8000);
  ck('1338 重复领取被拒（code!=0）', !!rAgain2 && rAgain2.code !== 0);
  const uPanel2 = c.send(1336, { it: 1 });
  const rPanel2 = await waitF(c, 1336, uPanel2, 8000);
  const g2 = (rPanel2?.obj?.gift || []).find((x) => Number(x.it1) === 1);
  ck('1336 重复领取后台账仍为 1（未重复发）', !!g2 && Number(g2.it3) === 1);
} else {
  ck('1338 关闭态 endTime=0 且无 gift', Number(r1338?.obj?.endTime) === 0 && !('gift' in (r1338?.obj ?? {})));
}

// 5) 1339 单抽 / 十连 / 预览（并推 S2C_44）
let from = c.got.length;
const u1339a = c.send(1339, { it: 0 });
const r1339a = await waitF(c, 1339, u1339a, 8000);
ck('1339 单抽 code=0 且 strs 1 条命中 CJData', r1339a && r1339a.code === 0 && (r1339a.obj?.strs || []).length === 1 && cjIds.has(r1339a.obj.strs[0]));
const p44 = await waitFrom(c, 44, from, 8000);
ck('1339 后推送 S2C_44 且 items 非空', p44 && p44.code === 0 && (p44.obj?.items || []).length >= 1);
const u1339b = c.send(1339, { it: 1 });
const r1339b = await waitF(c, 1339, u1339b, 8000);
ck('1339 十连 code=0 且 strs 10 条全命中 CJData', r1339b && r1339b.code === 0 && (r1339b.obj?.strs || []).length === 10 && r1339b.obj.strs.every((s) => cjIds.has(s)));
const u1339c = c.send(1339, { it: 2 });
const r1339c = await waitF(c, 1339, u1339c, 8000);
ck('1339 预览 code=0', r1339c && r1339c.code === 0);

// 6) 1341 购买（msgmap 无 resp ⇒ 必须走 ack 空帧）
const u1341 = c.send(1341, { intValue: 1, strValue: '1' });
const r1341 = await waitF(c, 1341, u1341, 8000);
ck('1341 code=0 且是空帧（len<=14）', r1341 && r1341.code === 0 && r1341.len <= 14);

// 7) 1343 抽奖面板
const u1343 = c.send(1343, null);
const r1343 = await waitF(c, 1343, u1343, 8000);
ck('1343 code=0 四字段 number', r1343 && r1343.code === 0 && typeof r1343.obj?.drawCount === 'number' && typeof r1343.obj?.todayCountDraw === 'number' && typeof r1343.obj?.curLuckly === 'number' && typeof r1343.obj?.bigRecard === 'number');

// 8) 1345 回归形态时间窗（Str2Msg 倒置字段）
const u1345 = c.send(1345, null);
const r1345 = await waitF(c, 1345, u1345, 8000);
ck('1345 code=0 且 strValue 毫秒 > now', r1345 && r1345.code === 0 && Number(r1345.obj?.strValue) > now);
ck('1345 strValue2 > strValue（兑换期更晚）', Number(r1345?.obj?.strValue2) > Number(r1345?.obj?.strValue));

// 9) 1346 旧服角色列表
const u1346 = c.send(1346, null);
const r1346 = await waitF(c, 1346, u1346, 8000);
const sevs = (r1346?.obj?.oldPlayerInfo) || [];
ck('1346 code=0 且 oldPlayerInfo >= 1 条', r1346 && r1346.code === 0 && sevs.length >= 1);
ck('1346 每条都有 serId 与 zhanli', sevs.every((r) => typeof r.serId === 'string' && r.serId.includes('_') && typeof r.zhanli === 'number'));

// 10) 1347 / 1348 都是无 resp 的 ack
const u1347 = c.send(1347, { str: 'x' });
const r1347 = await waitF(c, 1347, u1347, 8000);
ck('1347 code=0 且空帧', r1347 && r1347.code === 0 && r1347.len <= 14);
const u1348 = c.send(1348, null);
const r1348 = await waitF(c, 1348, u1348, 8000);
ck('1348（表外号）code=0 且空帧', r1348 && r1348.code === 0 && r1348.len <= 14);

// 11) 1350 引流进度
const u1350 = c.send(1350, null);
const r1350 = await waitF(c, 1350, u1350, 8000);
ck('1350 code=0 且 it1/it2/it3 都是 number', r1350 && r1350.code === 0 && typeof r1350.obj?.it1 === 'number' && typeof r1350.obj?.it2 === 'number' && typeof r1350.obj?.it3 === 'number');
ck('1350 it2 目标 >= 1', Number(r1350?.obj?.it2) >= 1);

// 12) 连接未断（全部帧都可解码）
ck('全程无解码错误', !c.got.some((x) => x.obj && x.obj.__decodeError));
c.close();
await sleep(200);

const pass = checks.filter((x) => x[1]).length;
for (const [n, ok] of checks) if (!ok) console.log('FAIL ' + n);
console.log('e2e ' + pass + '/' + checks.length);
console.log(pass === checks.length ? 'PASS returnactivity2' : 'FAIL returnactivity2');
process.exit(pass === checks.length ? 0 : 1);
