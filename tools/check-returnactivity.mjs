// tools/check-returnactivity.mjs - 第 107 轮 ReturnActivity/HuiGui 族 1331/1336/1340/1344/1349 验证（只读、可复跑）
// 用法：
//   node tools/check-returnactivity.mjs --unit                        纯逻辑单测（无需服务）
//   TABLE=hot PORT=9106 WORLD_FILE=/workspace/.tmp/.../world.json node tools/check-returnactivity.mjs
// 客户端消费者：client-hot/ReturnActivityManager.ts / ReturnActivityDlg / LBView / DHView / YJView
//   1331 -> IntStr2Msg{intValue:形态,strValue/strValue2:绝对毫秒}
//   1336 {it:1|2} -> TuanBenGiftResp{gift:[{it1:配置id,it2:状态,it3:已购}]}（gift 非空）
//   1340 -> NewYearInfo{huodongdata:[{strValue:配置id,intValue:已购}],ydAllcount>0}
//   1344 -> IntMsg{it:0}（0=活动已开启；GuideManager 靠它移除引导）
//   1349 -> Int3Msg{it1:进度,it2:目标,it3:可领}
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

// ---- 纯逻辑单测 ----
if (UNIT) {
  const { hgStatePayload, hgGiftPayload, hgGiftClaim, hgNewYearPayload, hgStartType, hgInvitePayload, hgActOpen } = await import('../server/src/modules/shared/activity/returnactivity.ts');
  const checks = [];
  const ck = (n, c) => checks.push([n, !!c]);
  const NOW = 1760000000000;
  const st = hgStatePayload(NOW);
  // r314 真机热修：NOW 落在配置窗口内 => 活动开启态（三条开启路径统一），1331 必须下发 2，
  // 否则客户端 ReturnActivityDlg.refresh(1) 只渲染引荐单页，与 1336 开启态自相矛盾。
  ck('1331 开启态 intValue=2（5 页签）', st.intValue === 2);
  ck('1331 开启态 strValue=huiguiEndDate*1000 且>now（ACT_endTimer 判据）', /^\d{13}$/.test(st.strValue) && Number(st.strValue) === 1760198399000 && Number(st.strValue) > NOW);
  ck('1331 开启态 strValue2 晚于 strValue 且按整天顺延', Number(st.strValue2) > Number(st.strValue) && (Number(st.strValue2) - Number(st.strValue)) % 86400000 === 0);
  // r314 Stage 5：1336 双态。NOW 在配置窗口内 => 开启态（带 gift + endTime 毫秒）
  ck('1336 NOW 判为活动开启', hgActOpen(NOW) === true);
  const g1 = hgGiftPayload(1, NOW), g2 = hgGiftPayload(2, NOW);
  ck('1336 type 跟随 it', g1.type === 1 && g2.type === 2);
  ck('1336 开启态 gift 非空', g1.gift.length > 0 && g2.gift.length > 0);
  // r314 Stage 5：it2 语义修正为 1=免费可领（点亮红点）/ 2=免费已领满 / 0=付费可买 / 3=付费已满。
  // 无玩家台账时免费档必须是 1（客户端 onSetGift1Red/2Red 判据是 currPrice==0 && it2==1）。
  ck('1336 免费档 it2=1（可领，点亮红点）', g1.gift[0].it2 === 1);
  ck('1336 付费行 it2=0（走充值）', g1.gift.filter((x, i) => i > 0).every((x) => x.it2 === 0 || x.it2 === 3));
  // 领满后转 2 并带真台账 it3（用假玩家台账驱动）
  const fakeP = { hgAct: { gift1: { 1: 1 } } };
  const gMax = hgGiftPayload(1, NOW, false, fakeP);
  ck('1336 免费行领满后 it2=2 且 it3=1', gMax.gift[0].it2 === 2 && gMax.gift[0].it3 === 1);
  // 真实领取结算：免费档可领、领后台账 +1、重复领被拒
  const claim1 = hgGiftClaim({ hgAct: {} }, 1, 1);
  ck('1337/1338 免费档领取成功并给奖励', claim1.ok === true && claim1.grants.length > 0);
  const claimP = { hgAct: {} };
  hgGiftClaim(claimP, 1, 1);
  const claim2 = hgGiftClaim(claimP, 1, 1);
  ck('1337/1338 重复领取被拒（buyNum=1 已满）', claim2.ok === false && claim2.reason === 'maxed');
  ck('1337/1338 付费档不走免费领取', hgGiftClaim({ hgAct: {} }, 1, 2).ok === false);
  ck('1336 gift it1/it2/it3 字段齐', g1.gift.every((x) => Number.isInteger(x.it1) && Number.isInteger(x.it2) && Number.isInteger(x.it3)));
  ck('1336 开启态 endTime 毫秒', Number(g1.endTime) > 1e12);
  // 关闭态（配置窗口已过期，NOW2 远在未来）：官服口径 {type, endTime:0} 且不带 gift
  const NOW2 = 1800000000000;
  ck('1336 窗口外判为活动关闭', hgActOpen(NOW2) === false);
  // 1331 关闭态：沿用既有基线（intValue=1 + 毫秒值），有意不照抄官服全 0（见 returnactivity.ts 函数头）
  const st2 = hgStatePayload(NOW2);
  ck('1331 关闭态 intValue=1（基线）', st2.intValue === 1);
  ck('1331 关闭态 strValue 仍 13 位毫秒', /^\d{13}$/.test(st2.strValue));
  ck('1331 关闭态 strValue2 > strValue', Number(st2.strValue2) > Number(st2.strValue));
  const c1 = hgGiftPayload(1, NOW2), c2 = hgGiftPayload(2, NOW2);
  ck('1336 关闭态 type 仍跟随 it', c1.type === 1 && c2.type === 2);
  ck('1336 关闭态 endTime=0', c1.endTime === 0 && c2.endTime === 0);
  ck('1336 关闭态不带 gift 字段', c1.gift === undefined && c2.gift === undefined);
  ck('1336 关闭态字段集 = {type,endTime}', Object.keys(c1).sort().join(',') === 'endTime,type');
  // 显式开启钩子（探针/运营复现开启态）：forceOpen 与 HG_ACT_OPEN 都要生效
  const f1 = hgGiftPayload(1, NOW2, true);
  ck('1336 forceOpen 在窗口外仍给 gift', (f1.gift ?? []).length > 0 && Number(f1.endTime) > 1e12);
  process.env.HG_ACT_OPEN = '1';
  const f2 = hgGiftPayload(2, NOW2);
  ck('1336 HG_ACT_OPEN=1 环境开关生效', (f2.gift ?? []).length > 0 && f2.type === 2);
  delete process.env.HG_ACT_OPEN;
  const ny = hgNewYearPayload({ items: [{ tempId: 'I0120020', count: 12 }], hgAct: {} }, NOW);
  ck('1340 huodongdata 非空且 strValue=配置id', ny.huodongdata.length > 0 && ny.huodongdata.every((x) => x.strValue && Number.isInteger(x.intValue)));
  ck('1340 ydAllcount = 背包里真实货币数（I0120020）', ny.ydAllcount === 12);
  ck('1340 已购数来自 p.hgAct.dh（无记录=0）', ny.huodongdata.every((x) => x.intValue === 0) && ny.ydcount === 0);
  ck('1340 hdEndTime 毫秒', Number(ny.hdEndTime) > 1e12);
  ck('1344 it=0 已开启', hgStartType() === 0);
  const iv = hgInvitePayload();
  ck('1349 it2>0 目标', iv.it2 > 0);
  ck('1349 it1/it3=0 只读', iv.it1 === 0 && iv.it3 === 0);
  const pass = checks.filter(([, v]) => v).length;
  for (const [n, v] of checks) console.log((v ? '  ok ' : 'FAIL ') + n);
  console.log('unit ' + pass + '/' + checks.length);
  console.log(pass === checks.length ? 'PASS returnactivity-unit' : 'FAIL returnactivity-unit');
  process.exit(pass === checks.length ? 0 : 1);
}

// ---- 端到端 ----
const root = protobuf.loadSync(DIR + 'gamepb.proto');
const msgmap = JSON.parse(readFileSync(DIR + 'msgmap.json', 'utf8'));
const world = JSON.parse(readFileSync(WORLD, 'utf8'));
const hero = world.players.find((p) => p.accountId === 'test1');
if (!hero) { console.log('FAIL returnactivity (missing test1 in ' + WORLD + ')'); process.exit(1); }

const frame = (id, uuid, body) => {
  const b = Buffer.alloc(8 + body.length);
  b.writeInt16LE(body.length + 6, 0); b.writeInt16LE(3, 2); b.writeInt16LE(id, 4); b.writeInt16LE(uuid, 6);
  Buffer.from(body).copy(b, 8); return b;
};
const enc = (id, o) => { const n = msgmap.req[String(id)]; if (!n || o === null) return Buffer.alloc(0); const t = root.lookupType(n); return Buffer.from(t.encode(t.fromObject(o)).finish()); };
const dec = (id, buf) => { const n = msgmap.resp[String(id)]; if (!n) return null; const t = root.lookupType(n); return t.toObject(t.decode(buf), { longs: Number, defaults: false }); };
const WATCH = new Set([1331, 1336, 1340, 1344, 1349]);
function client(tag) {
  const ws = new WebSocket('ws://' + HOST + ':' + PORT);
  let seq = 900; let netError = false;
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
  const send = async (id, o) => { ws.send(frame(id, seq++, enc(id, o))); };
  const clear = () => { got.length = 0; };
  return { ws, send, clear, got, opened, netError: () => netError };
}
const waitF = async (fn, ms = 3000) => {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) { const r = fn(); if (r) return r; await sleep(40); }
  return null;
};
const resps = (c, id) => c.got.filter((f) => f.id === id && f.uuid !== 0 && f.code === 0);

const a = client('A');
await a.opened;
if (a.netError()) { console.log('FAIL returnactivity (ws connect error ' + HOST + ':' + PORT + ')'); process.exit(1); }
const checks = [];
const ck = (n, v) => checks.push([n, !!v]);

await a.send(1, { accId: 'test1' });
await a.send(3, { str: hero.id });
await waitF(() => a.got.length > 0);
await sleep(150);

// 1331 活动总状态（绝对毫秒）
a.clear(); await a.send(1331, null);
const d1331 = await waitF(() => resps(a, 1331)[0]?.d);
const ACT_OPEN = process.env.HG_ACT_OPEN === '1';
ck('1331 resp IntStr2Msg', !!d1331);
// r314 真机热修：1331 与 1336 同口径双态 —— 2 = 开启态（客户端出 5 页签，strValue 必须 > 现在），
// 1 = 关闭态基线（单页）。这里按响应自洽判定，避免「未来按真实时间窗口开启」时断言写死 env。
const i1331 = Number(d1331?.intValue);
ck('1331 intValue ∈ {1,2}（' + i1331 + '）', i1331 === 1 || i1331 === 2);
if (ACT_OPEN) ck('1331 强开时 intValue=2', i1331 === 2);
if (i1331 === 2) ck('1331 开启态 strValue 是未来的毫秒（ACT_endTimer>now）', Number(d1331?.strValue) > Date.now());
ck('1331 strValue ms', Number(d1331?.strValue) > 1e12);
ck('1331 strValue2 > strValue', Number(d1331?.strValue2) > Number(d1331?.strValue));

// 1336 礼包面板（it=1 货币档 / it=2 充值档）—— r314 Stage 5 双态断言：
//   关闭态（默认，配置窗口已过期）= 官服口径 {type, endTime:0} 且无 gift；
//   开启态（HG_ACT_OPEN=1 起服时）        = 带 gift + endTime 毫秒。
a.clear(); await a.send(1336, { it: 1 });
const d1336a = await waitF(() => resps(a, 1336)[0]?.d);
ck('1336 it=1 resp TuanBenGiftResp', !!d1336a && d1336a.type === 1);
if (ACT_OPEN) {
  ck('1336 开启态 gift 非空', (d1336a?.gift ?? []).length > 0);
  ck('1336 开启态 gift 字段齐 it1/it2/it3', (d1336a?.gift ?? []).every((x) => Number.isInteger(x.it1) && Number.isInteger(x.it2) && Number.isInteger(x.it3)));
  ck('1336 开启态 endTime 毫秒', Number(d1336a?.endTime) > 1e12);
} else {
  ck('1336 关闭态 endTime=0', Number(d1336a?.endTime) === 0);
  ck('1336 关闭态无 gift 字段（官服口径）', !('gift' in (d1336a ?? {})));
}
a.clear(); await a.send(1336, { it: 2 });
const d1336b = await waitF(() => resps(a, 1336)[0]?.d);
ck('1336 it=2 type=2', d1336b?.type === 2);
ck('1336 it=2 endTime 与 it=1 同口径', ACT_OPEN ? Number(d1336b?.endTime) > 1e12 : Number(d1336b?.endTime) === 0);

// 1340 兑换面板
a.clear(); await a.send(1340, null);
const d1340 = await waitF(() => resps(a, 1340)[0]?.d);
ck('1340 resp NewYearInfo', !!d1340);
ck('1340 huodongdata 非空', (d1340?.huodongdata ?? []).length > 0);
ck('1340 ydAllcount 是数字（真读背包货币）', typeof d1340?.ydAllcount === 'number');

// 1344 活动开关 it=0
a.clear(); await a.send(1344, null);
const d1344 = await waitF(() => resps(a, 1344)[0]?.d);
ck('1344 resp IntMsg', !!d1344);
ck('1344 it=0 已开启', d1344?.it === 0);

// 1349 引流进度
a.clear(); await a.send(1349, null);
const d1349 = await waitF(() => resps(a, 1349)[0]?.d);
ck('1349 resp Int3Msg', !!d1349);
ck('1349 it2>0 目标', (d1349?.it2 ?? 0) > 0);
ck('1349 it3=0 只读', d1349?.it3 === 0);

const pass = checks.filter(([, v]) => v).length;
for (const [n, v] of checks) console.log((v ? '  ok ' : 'FAIL ') + n);
console.log('TABLE=' + TABLE + ' HOST=' + HOST + ':' + PORT + ' checks ' + pass + '/' + checks.length);
const ok = pass === checks.length && !a.netError();
console.log(ok ? 'PASS returnactivity' : 'FAIL returnactivity');
a.ws.close();
process.exit(ok ? 0 : 1);
