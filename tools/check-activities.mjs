// tools/check-activities.mjs - 第 85 轮：活动中心（愚人节 901/903/905/907/1851/1856/1861、
// 半周年 1311/1313/1315/1317/1327/1330/1883/1887、十一活动 1431/1433/1436/1438/1448/1450，共 21 号）
// 用法：
//   node tools/check-activities.mjs --unit            纯逻辑单测 server/src/activities.ts（不起服务）
//   PROTO_DIR=hot PORT=9100 node tools/check-activities.mjs
// 断言依据（client-hot 里抠出来的消费者，三套活动是换皮镜像）：
//   AprilFoolsManager.dealMsg_901  → e.awards.some(x => 2 == x.state)   awards 必须非空
//   AprilFoolsManager.dealMsg_903  → for (i < e.list.length)            list 必须是数组
//   AprilFoolsManager.onSetGift1Red→ for (const s of t.list)            list 必须非空
//   AprilFoolsManager.dealMsg_907  → e.ydAllcount > 0                   数字
//   AprilFoolsManager.Msg_1851     → e.freeCount > 0                    数字
//   AprilFoolsManager(Msg_1856)    → this.yuanJingInfo = e.robotTask    必须非空数组
//   HalfYearManager.dealMsg_1887   → e.robotTask.some(x => 2 == x.status)
//   ElevenActManager.initData      → 1431/1433/1438/1450/1436{it:0|1}/1448
import WebSocket from 'ws';
import protobuf from 'protobufjs';
import { readFileSync } from 'node:fs';

const UNIT = process.argv.includes('--unit');
const SEPA = String.fromCharCode(96);
/** activityOpenTimeData 指定 id 的 endtime（P6-2：1.0.486 把 banzhounian 从 1771084799 改成 1794067199）。 */
/** 从 HalfYearExchangeData 读 verNum=-1 的档数（e2e 侧，1.0.486 为 25）。 */
const cfgHyExchangeCount = () => {
  const SEP = String.fromCharCode(96);
  try {
    const ls = readFileSync('server/data/config/HalfYearExchangeData.txt', 'utf8').replace(/\r\n/g, '\n').split('\n').filter((l) => l.trim());
    const h = ls[0].split(SEP).map((s) => s.trim());
    return ls.slice(2).filter((l) => String(l.split(SEP)[h.indexOf('verNum')] ?? '').trim() === '-1').length;
  } catch { return 0; }
};

const actEnd = (id) => {
  let txt = '';
  try { txt = readFileSync('server/data/config/activityOpenTimeData.txt', 'utf8'); } catch { return ''; }
  const ls = txt.replace(/\r\n/g, '\n').split('\n').filter((l) => l.trim());
  const head = (ls[0] ?? '').split(SEPA).map((s) => s.trim());
  const iId = head.indexOf('id');
  const iEnd = head.indexOf('endtime');
  for (const line of ls.slice(2)) {
    const c = line.split(SEPA);
    if (String(c[iId] ?? '').trim() === id) return String(c[iEnd] ?? '').trim();
  }
  return '';
};

// ---- 纯逻辑单测 ----
if (UNIT) {
  const M = await import('../server/src/modules/shared/activity/activities.ts');
  const checks = [];
  const ck = (n, c) => checks.push([n, !!c]);

  // 活动结束时间（activityOpenTimeData）
  ck('actEndTime(apr) = 表内 aprilFools_huodong.endtime', M.actEndTime('apr') === actEnd('aprilFools_huodong'));
  ck('actEndTime(hy) = 表内 banzhounian_huodong.endtime', M.actEndTime('hy') === actEnd('banzhounian_huodong'));
  ck('actEndTime(hy) = 1794067199（1.0.486 官方）', M.actEndTime('hy') === '1794067199', M.actEndTime('hy'));
  ck('actEndTime(eve) = 表内 guoqing_huodong.endtime', M.actEndTime('eve') === actEnd('guoqing_huodong'));

  // QDInfo
  for (const camp of ['apr', 'hy', 'eve']) {
    const q = M.actQdPayload(camp);
    ck('QDInfo(' + camp + ') awards 非空', Array.isArray(q.awards) && q.awards.length > 0);
    ck('QDInfo(' + camp + ') 每行 state=1（未领取）', q.awards.every((a) => a.state === 1));
    ck('QDInfo(' + camp + ') qdIndex 升序且从 1 起', q.awards[0].qdIndex === 1 && q.awards.every((a, i) => i === 0 || a.qdIndex > q.awards[i - 1].qdIndex));
    ck('QDInfo(' + camp + ') loginDays = 签到行数', q.loginDays === q.awards.length);
    ck('QDInfo(' + camp + ') hdEndTime 非 0', q.hdEndTime !== '0');
  }
  ck('QDInfo(apr) 无累计奖励表 → leiJiAwards 空数组', Array.isArray(M.actQdPayload('apr').leiJiAwards) && M.actQdPayload('apr').leiJiAwards.length === 0);
  ck('QDInfo(hy) 有累计奖励（SignedAwardData）', M.actQdPayload('hy').leiJiAwards.length > 0);
  ck('QDInfo(eve) 有累计奖励（SignedAwardData）', M.actQdPayload('eve').leiJiAwards.length > 0);

  // FundInfo
  for (const camp of ['apr', 'hy', 'eve']) {
    const f = M.actFundPayload(camp);
    ck('FundInfo(' + camp + ') list 非空', Array.isArray(f.list) && f.list.length > 0);
    ck('FundInfo(' + camp + ') it2 恒 0（不亮通行证红点）', f.list.every((r) => r.it2 === 0));
    ck('FundInfo(' + camp + ') count 为非负数字', typeof f.count === 'number' && f.count >= 0);
  }

  // IntStrMsgList（礼包）
  for (const camp of ['apr', 'hy', 'eve']) {
    const g0 = M.actGiftPayload(camp, 0);
    const g1 = M.actGiftPayload(camp, 1);
    ck('礼包(' + camp + ') idx0 list 非空', Array.isArray(g0.list) && g0.list.length > 0);
    ck('礼包(' + camp + ') idx1 list 非空', Array.isArray(g1.list) && g1.list.length > 0);
    ck('礼包(' + camp + ') strValue 是礼包 id、intValue=0', g0.list.every((r) => String(r.strValue).length > 0 && r.intValue === 0));
    ck('礼包(' + camp + ') 带 hdEndTime', g0.hdEndTime !== '0');
  }
  ck('礼包(apr) idx0 与 idx1 取自不同表', M.actGiftPayload('apr', 0).list.length !== M.actGiftPayload('apr', 1).list.length);

  // NewYearInfo / RobotAccepttask / IntMsg
  const ny = M.actNewYearPayload('apr');
  ck('NewYearInfo ydAllcount=0 且 huodongdata 空数组', ny.ydAllcount === 0 && Array.isArray(ny.huodongdata) && ny.huodongdata.length === 0);
  const rb = M.actRobotPayload('hy');
  ck('RobotAccepttask robotTask 3 条', rb.robotTask.length === 3);
  ck('RobotAccepttask 每条 id/status/list', rb.robotTask.every((t) => String(t.id).length > 0 && t.status === 0 && Array.isArray(t.list)));
  ck('IntMsg it=0（内容版本号；客户端按 verNum 等值过滤）', M.actIntPayload().it === 0 && M.actOpenVerNum() === 0);

  // 版本号必须能在各族主表命中行：客户端是 `verNum == openVerNum` **等值**过滤（不是 <=），
  // 回「足够大的版本号」会把签到/寻宝/通行证/礼包全部过滤成空，寻宝与转盘还会对空数组取
  // `[length - 1].count` 直接 TypeError（面板打不开）。这里直接拿配置文件核对。
  const cfgDir = new URL('../server/data/config/', import.meta.url);
  const verRowsOf = (name, ver) => {
    const lines = readFileSync(new URL(name + '.txt', cfgDir), 'utf8').split(/\r?\n/).filter((s) => s.length > 0);
    const head = lines[0].split('\u0060');
    const vi = head.indexOf('verNum');
    if (vi < 0) return -1;
    return lines.slice(2).filter((ln) => ln.split('\u0060')[vi] === String(ver)).length;
  };
  for (const n of ['AprilFoolsSignedData', 'AprilFoolsXunBaoData', 'AprilFoolsXingYaoData', 'AprilFoolsPassData',
    'HalfYearSignedData', 'HalfYearXunBaoData', 'HalfYearPassData',
    'SpringSignedData', 'SpringPassData', 'SpringZhuanPanData']) {
    ck('verNum=0 在 ' + n + ' 有真实行', verRowsOf(n, 0) > 0);
  }

  // 寻宝 / 探宝
  ck('XunBaoInfo freeCount=3', M.actXunBaoPayload().freeCount === 3);
  ck('XunBaoInfo 三个 repeated 都是数组', ['leijiReward', 'xunBaoNineGridInfo', 'items'].every((k) => Array.isArray(M.actXunBaoPayload()[k])));
  ck('TanBaoInfo tanBaoLunCi=1 且 repeated 是数组', M.actTanBaoPayload().tanBaoLunCi === 1 && Array.isArray(M.actTanBaoPayload().items));

  // 统一入口分派
  ck('actPayload(qd) 等价 actQdPayload', JSON.stringify(M.actPayload('apr', 'qd')) === JSON.stringify(M.actQdPayload('apr')));
  ck('actPayload(gift,{it:1}) 走 Gift2Data', JSON.stringify(M.actPayload('hy', 'gift', { it: 1 })) === JSON.stringify(M.actGiftPayload('hy', 1)));
  ck('actPayload(gift,{it:0}) 走 Gift1Data', JSON.stringify(M.actPayload('eve', 'gift', { it: 0 })) === JSON.stringify(M.actGiftPayload('eve', 0)));
  ck('actPayload 未知 kind 回空对象', Object.keys(M.actPayload('apr', 'nope')).length === 0);

  // 落地清单
  ck('ACT_MSGS 共 21 号', M.ACT_MSGS.length === 21);
  ck('ACT_MSGS 号唯一', new Set(M.ACT_MSGS.map((x) => x.id)).size === 21);
  ck('apr 7 号 / hy 8 号 / eve 6 号', M.ACT_MSGS.filter((x) => x.camp === 'apr').length === 7 && M.ACT_MSGS.filter((x) => x.camp === 'hy').length === 8 && M.ACT_MSGS.filter((x) => x.camp === 'eve').length === 6);

  let pass = 0;
  for (const [n, c] of checks) { if (!c) console.log('  FAIL ' + n); else pass++; }
  console.log('unit ' + pass + '/' + checks.length);
  console.log(pass === checks.length ? 'PASS activities-unit' : 'FAIL activities-unit');
  process.exit(pass === checks.length ? 0 : 1);
}

// ---- 端到端：A=test1 主线，C=未登录（验证无玩家也能回结构合法载荷）----
const DIR = 'proto/hot/';
const PORT = Number(process.env.PORT ?? 9100);
const HOST = process.env.HOST ?? '127.0.0.1';
const WORLD = process.env.WORLD_FILE ?? 'server/data/world.json';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const root = protobuf.loadSync(DIR + 'gamepb.proto');
const msgmap = JSON.parse(readFileSync(DIR + 'msgmap.json', 'utf8'));
const world = JSON.parse(readFileSync(WORLD, 'utf8'));
const p1 = world.players.find((x) => x.accountId === 'test1');
if (!p1) { console.log('FAIL activities (missing test1 in ' + WORLD + ')'); process.exit(1); }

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

// 全程见过的消息号（clear() 会清空 got，用独立集合兜底做「21 号全回包」的判定）
const everIds = new Set();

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
    everIds.add(id);
    got.push({ id, uuid, code, d });
  });
  const send = async (id, o) => { ws.send(frame(id, seq++, enc(id, o))); await sleep(240); };
  const clear = () => { got.length = 0; };
  const hits = (mid) => got.filter((x) => x.id === mid);
  const resps = (mid) => hits(mid).filter((x) => x.d !== null);
  return { tag, ws, send, clear, hits, resps, got, opened, netError: () => netError };
}

const A = client('A'), C = client('C');
await Promise.all([A.opened, C.opened]);
if (A.netError() || C.netError()) { console.log('FAIL activities (ws connect error ' + HOST + ':' + PORT + ')'); process.exit(1); }

const checks = []; const ck = (n, c) => checks.push([n, !!c]);
const last = (c, mid) => { const h = c.resps(mid); return h.length ? h[h.length - 1] : null; };

await A.send(1, { accId: 'test1' });
await A.send(3, { str: p1.id });
await sleep(200);

// 1) 愚人节 901/903/905/907/1851/1856/1861
A.clear();
await A.send(901, null);
const q901 = last(A, 901)?.d ?? {};
ck('901 code=0', Number(last(A, 901)?.code ?? -1) === 0);
ck('901 awards 非空（客户端 .some 不判空）', Array.isArray(q901.awards) && q901.awards.length > 0);
ck('901 每行 state=1 且 qdIndex 从 1 起', q901.awards.every((a) => a.state === 1) && q901.awards[0].qdIndex === 1);
ck('901 loginDays>0', Number(q901.loginDays ?? 0) > 0);
await A.send(903, null);
const f903 = last(A, 903)?.d ?? {};
ck('903 list 非空数组', Array.isArray(f903.list) && f903.list.length > 0);
ck('903 it2 全 0', f903.list.every((r) => r.it2 === 0));
await A.send(905, { it: 0 });
const g905a = last(A, 905)?.d ?? {};
await A.send(905, { it: 1 });
const g905b = last(A, 905)?.d ?? {};
ck('905{it:0} list 非空', Array.isArray(g905a.list) && g905a.list.length > 0);
ck('905{it:1} list 非空且与 it:0 不同表', Array.isArray(g905b.list) && g905b.list.length > 0 && g905b.list.length !== g905a.list.length);
ck('905 list 项 strValue 非空、intValue=0', g905a.list.every((r) => String(r.strValue).length > 0 && r.intValue === 0));
await A.send(907, null);
const n907 = last(A, 907)?.d ?? {};
ck('907 ydAllcount 是数字且 =0', Number(n907.ydAllcount ?? -1) === 0);
await A.send(1851, null);
const x1851 = last(A, 1851)?.d ?? {};
ck('1851 freeCount>0', Number(x1851.freeCount ?? 0) > 0);
await A.send(1856, { it: 3 });
const r1856 = last(A, 1856)?.d ?? {};
ck('1856 robotTask 非空（客户端直接 sort）', Array.isArray(r1856.robotTask) && r1856.robotTask.length > 0);
// 第 264 轮：1856/1448 从静态桩换成源晶累充礼包真台账（server/src/modules/shared/recharge/yuanjing.ts）
// ⇒ id 必须是配置里的纯数字 id（客户端 Number 排序 + ElevenGift3Data 反查，不判空），
// status 只有 1=未完成 / 2=可领 / 3=已领 三种真实态（不再是恒 0 的假桩）。
ck('1856 robotTask 项 id 为纯数字配置 id 且 status∈{1,2,3}', r1856.robotTask.every((t) => /^[0-9]+$/.test(String(t.id)) && [1, 2, 3].includes(Number(t.status))));
await A.send(1861, null);
ck('1861 it=0（内容版本号）', Number(last(A, 1861)?.d?.it ?? -1) === 0);

// 2) 半周年 1311/1313/1315/1317/1327/1330/1883/1887
A.clear();
await A.send(1311, null);
const q1311 = last(A, 1311)?.d ?? {};
ck('1311 awards 非空', Array.isArray(q1311.awards) && q1311.awards.length > 0);
ck('1311 leiJiAwards 非空（HalfYearSignedAwardData）', Array.isArray(q1311.leiJiAwards) && q1311.leiJiAwards.length > 0);
await A.send(1313, null);
ck('1313 list 非空', (last(A, 1313)?.d?.list ?? []).length > 0);
await A.send(1315, { it: 0 });
const g1315a = last(A, 1315)?.d ?? {};
await A.send(1315, { it: 1 });
const g1315b = last(A, 1315)?.d ?? {};
ck('1315 两档礼包都非空', (g1315a.list ?? []).length > 0 && (g1315b.list ?? []).length > 0);
await A.send(1317, null);
const y1317 = last(A, 1317)?.d ?? {};
// 第 101 轮起 1317 是真实兑换面板：ydAllcount = 背包庆典币（I0120047）实时数量，不再是恒 0 的只读桩
ck('1317 ydAllcount 是数字（真实庆典币）', typeof y1317.ydAllcount === 'number' && y1317.ydAllcount >= 0);
ck('1317 huodongdata = 兑换表行数（1.0.486 为 25）', (y1317.huodongdata ?? []).length === cfgHyExchangeCount());
await A.send(1327, null);
ck('1327 robotTask 非空', (last(A, 1327)?.d?.robotTask ?? []).length > 0);
await A.send(1330, null);
ck('1330 it=0（内容版本号）', Number(last(A, 1330)?.d?.it ?? -1) === 0);
await A.send(1883, null);
ck('1883 TanBaoInfo 结构合法（tanBaoLunCi>=1）', Number(last(A, 1883)?.d?.tanBaoLunCi ?? 0) >= 1);
await A.send(1887, null);
ck('1887 robotTask 非空（客户端 .some 不判空）', (last(A, 1887)?.d?.robotTask ?? []).length > 0);

// 3) 十一活动 1431/1433/1436/1438/1448/1450
A.clear();
await A.send(1431, null);
ck('1431 awards 非空', (last(A, 1431)?.d?.awards ?? []).length > 0);
await A.send(1433, null);
ck('1433 list 非空', (last(A, 1433)?.d?.list ?? []).length > 0);
await A.send(1436, { it: 0 });
const g1436a = last(A, 1436)?.d ?? {};
await A.send(1436, { it: 1 });
const g1436b = last(A, 1436)?.d ?? {};
ck('1436 两档礼包都非空', (g1436a.list ?? []).length > 0 && (g1436b.list ?? []).length > 0);
await A.send(1438, null);
ck('1438 ydAllcount=0', Number(last(A, 1438)?.d?.ydAllcount ?? -1) === 0);
await A.send(1448, null);
ck('1448 robotTask 非空', (last(A, 1448)?.d?.robotTask ?? []).length > 0);
await A.send(1450, null);
ck('1450 it=0（内容版本号）', Number(last(A, 1450)?.d?.it ?? -1) === 0);

// 4) 幂等：同一号连发两次，载荷长度一致
A.clear();
await A.send(901, null);
await A.send(901, null);
const twice = A.resps(901);
ck('901 连发两次载荷一致', twice.length === 2 && JSON.stringify(twice[0].d) === JSON.stringify(twice[1].d));

// 5) 未登录连接 C：无玩家也要回结构合法载荷（不能空包/不能 -1）
C.clear();
await C.send(901, null);
ck('C 未登录 901 code=0 且 awards 非空', Number(last(C, 901)?.code ?? -1) === 0 && (last(C, 901)?.d?.awards ?? []).length > 0);
await C.send(1856, { it: 3 });
ck('C 未登录 1856 robotTask 非空', (last(C, 1856)?.d?.robotTask ?? []).length > 0);
await C.send(1436, { it: 1 });
ck('C 未登录 1436 list 非空', (last(C, 1436)?.d?.list ?? []).length > 0);

// 6) 全部 21 号都应有 code=0 的回包（每号至少 1 帧）
const ALL = [901, 903, 905, 907, 1851, 1856, 1861, 1311, 1313, 1315, 1317, 1327, 1330, 1883, 1887, 1431, 1433, 1436, 1438, 1448, 1450];
const missing = ALL.filter((id) => !everIds.has(id));
if (missing.length) console.log('  MISSING ' + missing.join(','));
ck('21 号全部有回包', missing.length === 0);
const badCode = ALL.filter((id) => { const h = A.hits(id); return h.length && Number(h[h.length - 1].code) !== 0; });
ck('21 号回包 code 全 0', badCode.length === 0);

let pass = 0;
for (const [n, c] of checks) { if (!c) console.log('  FAIL ' + n); else pass++; }
console.log('e2e ' + pass + '/' + checks.length);
console.log(pass === checks.length ? 'PASS activities' : 'FAIL activities');
A.ws.close(); C.ws.close();
process.exit(pass === checks.length ? 0 : 1);
