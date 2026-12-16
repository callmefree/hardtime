// 第 155 轮探针：CareerStation 931/932 + LeiChong 1091/1092/1093。
// unit: node --experimental-strip-types tools/check-careerleichong.mjs --unit
// e2e:  TABLE=hot PORT=9106 WORLD_FILE=<fixture> node tools/check-careerleichong.mjs
import WebSocket from 'ws';
import protobuf from 'protobufjs';
import { readFileSync } from 'node:fs';

const UNIT = process.argv.includes('--unit');
if (UNIT) {
  const cf = await import('../server/src/modules/shared/recharge/careerfund.ts');
  const lc = await import('../server/src/modules/shop/leichong.ts');
  const checks = [];
  const ck = (n, c) => checks.push([n, !!c]);
  const p = { lv: 51, fundClaimed: [], leiChong109: {} };
  ck('cfRows(type=8)>0', cf.cfRows(8).length > 0);
  const info8 = cf.cfInfoPayload(p, 8);
  ck('931 list >=1', info8.list.length >= 1);
  ck('931 status 0/1', info8.status === 0 || info8.status === 1);
  ck('931 list 行字段', info8.list.every((r) => Number.isInteger(r.it1) && [0,1,2].includes(r.it2) && [0,1,2].includes(r.it3)));
  const info17 = cf.cfInfoPayload({ lv: 51 }, 17);
  ck('931 type17 兜底行', info17.list.length >= 1);
  const rp = { lv: 51, fundClaimed: [] };
  const claim = cf.cfClaim(rp, 8, -1, 0);
  ck('932 一键领取 ok', claim.ok && claim.cfgId && claim.items.length > 0);
  ck('932 一次领取全部可领档', claim.cfgIds.length >= 1 && (rp.fundClaimed || []).length === claim.cfgIds.length);
  const claim2 = cf.cfClaim(rp, 8, -1, 0);
  ck('932 再点无新档失败（防重复领取）', !claim2.ok);
  ck('932 已领档按 id 不能再领', !cf.cfClaim(rp, 8, Number(claim.cfgIds[0]), 0).ok);
  ck('932 指定档 id', cf.cfClaim({ lv: 51, fundClaimed: [] }, 8, cf.cfRows(8)[0].id, 0).ok);
  // 第 211 轮：933 职业战令开启通知（客户端 SysOpenManager 只在 zhiyeZhanlingOver 为真时显示系统）
  ck('933 开启态 intValue!=1', cf.cfEndNotice().intValue !== 1);
  ck('933 无赛季窗口不出倒计时', cf.cfEndNotice().strValue === '');
  ck('lcCfgRows>0', lc.lcCfgRows().length > 0);
  ck('lcSumRows>0', lc.lcSumRows().length > 0);
  const lp = { recharge: { total: 6 }, leiChong109: {} };
  const li = lc.lcInfoPayload(lp, 1000000000000);
  ck('1091 statusArray 长5', li.statusArray.length === 5);
  ck('1091 sumStatusArray 长2', li.sumStatusArray.length === 2);
  ck('1091 leftTime 毫秒 number', li.leftTime === 1000000000000 + 7 * 86400 * 1000);
  ck('1091 huodongId', li.huodongId === lc.LC_HUODONG);
  ck('1092 领 day1 ok', lc.lcClaimDay(lp, 1).ok);
  ck('1092 重复失败', !lc.lcClaimDay(lp, 1).ok);
  ck('1092 无效 day 失败', !lc.lcClaimDay(lp, 99).ok);
  ck('1093 领日箱 it=0 ok', lc.lcClaimSum(lp, 0).ok);
  ck('1093 领累计箱 it=1 ok', lc.lcClaimSum(lp, 1).ok);
  ck('1093 重复失败', !lc.lcClaimSum(lp, 1).ok);
  let n = 0;
  for (const [k, v] of checks) { n += v ? 1 : 0; console.log((v ? '  ok ' : 'FAIL ') + k); }
  console.log('unit ' + n + '/' + checks.length);
  console.log(n === checks.length ? 'PASS careerleichong-unit' : 'FAIL careerleichong-unit');
  process.exit(n === checks.length ? 0 : 1);
}

const TABLE = process.env.TABLE === 'old' ? 'old' : 'hot';
const DIR = TABLE === 'hot' ? 'proto/hot/' : 'proto/';
const PORT = Number(process.env.PORT ?? 9106);
const HOST = process.env.HOST ?? '127.0.0.1';
const WORLD = process.env.WORLD_FILE ?? 'server/data/world.json';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const root = protobuf.loadSync(DIR + 'gamepb.proto');
const msgmap = JSON.parse(readFileSync(DIR + 'msgmap.json', 'utf8'));
const world = JSON.parse(readFileSync(WORLD, 'utf8'));
const hero = world.players.find((p) => p.accountId === 'test1');
const lcSaved = hero.leiChong109 || {};
const alreadyDay1 = !!(lcSaved.claimedDays || []).includes(1);
const alreadySum0 = !!(lcSaved.claimedSum || []).includes(0);
const frame = (id, uuid, body) => {
  const b = Buffer.alloc(8 + body.length);
  b.writeInt16LE(body.length + 6, 0); b.writeInt16LE(3, 2); b.writeInt16LE(id, 4); b.writeInt16LE(uuid, 6);
  Buffer.from(body).copy(b, 8); return b;
};
const enc = (id, o) => { const n = msgmap.req[String(id)]; if (!n || o === null) return Buffer.alloc(0); const t = root.lookupType(n); return Buffer.from(t.encode(t.fromObject(o)).finish()); };
const dec = (id, buf) => { const n = msgmap.resp[String(id)]; if (!n) return null; const t = root.lookupType(n); return t.toObject(t.decode(buf), { longs: Number, defaults: false }); };
const WATCH = new Set([3, 20, 931, 932, 933, 1091, 1092, 1093]);
const c = { ws: new WebSocket('ws://' + HOST + ':' + PORT), seq: 15500, got: [], netError: false };
await new Promise((resolve) => { c.ws.on('open', resolve); c.ws.on('error', () => { c.netError = true; resolve(); }); });
if (c.netError) { console.log('FAIL careerleichong (ws connect ' + HOST + ':' + PORT + ')'); process.exit(1); }
c.ws.on('message', (raw) => {
  const b = Buffer.from(raw); const id = b.readUInt16LE(6);
  if (!WATCH.has(id)) return;
  let d = null; try { d = b.length > 14 ? dec(id, b.subarray(14)) : null; } catch { d = null; }
  c.got.push({ id, uuid: b.readUInt16LE(8), code: b.readInt32LE(10), bodyLen: b.length - 14, d });
});
const send = async (id, o) => { const u = c.seq++; c.ws.send(frame(id, u, enc(id, o))); return u; };
const waitF = async (fn, ms = 5000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { const r = fn(); if (r) return r; await sleep(40); } return null; };
const resp = (id, u) => c.got.find((f) => f.id === id && f.uuid === u);
const checks = [];
const ck = (n, v) => checks.push([n, !!v]);

await send(1, { accId: 'test1' });
const ul = await send(3, { str: hero.id });
await waitF(() => c.got.some((f) => f.id === 3 && f.uuid === ul));
ck('登录成功', !!c.got.find((f) => f.id === 3 && f.uuid === ul && f.code === 0));
// 第 211 轮：登录期间推送 933（pushExtend 在 S2C_4 之后发出，故有界等待）
const p933 = await waitF(() => c.got.find((f) => f.id === 933 && f.uuid === 0), 4000);
if (TABLE === 'hot') {
  ck('933 登录推送存在', !!p933);
  ck('933 intValue!=1（开启态）', !!p933 && p933.d?.intValue !== 1);
  ck('933 strValue 空（无赛季窗口）', !!p933 && (p933.d?.strValue ?? '') === '');
} else {
  ck('933 OLD 不推', !p933);
}
c.got.length = 0;

// 931 面板
const u931 = await send(931, { it: 8 });
const r931 = await waitF(() => resp(931, u931));
ck('931 有回帧', !!r931);
if (r931 && TABLE === 'hot') {
  ck('931 code=0', r931.code === 0);
  ck('931 list >=1', Array.isArray(r931.d?.list) && r931.d.list.length >= 1);
  ck('931 status 0/1', r931.d?.status === 0 || r931.d?.status === 1);
  ck('931 it1 数字', r931.d.list.every((r) => Number.isInteger(r.it1)));
} else if (r931) {
  ck('931 OLD 空 ack', r931.code === 0 && r931.bodyLen === 0);
}

// 932 领奖（it2=-1 自动领取）→ 客户端回调只判 code，随后重拉 931。
// 第 232 轮（F13② 夹具纪律）：历轮验收会把 type=8 的 30 档全部领空，此后 932 只能回 S2C_20，
// 「真扣真发」这条断言就永久没有被测对象。所以先走 GM cfReset 清台账，再验真实领取，
// 并且断言「领取后 931 那一档从可领(1/0)变已领(2)且 count-1」——只回 code 不落档的实现会红。
const uGm = await send(9, { str: 'cfReset' });
await waitF(() => c.got.find((f) => f.id === 9 && f.uuid === uGm), 3000);
const u931a = await send(931, { it: 8 });
const r931a = await waitF(() => resp(931, u931a));
const rows0 = (r931a?.d?.list ?? []).filter((r) => Number(r.it1) > 0);
const openRow = rows0.find((r) => Number(r.it2) === 1) ?? rows0.find((r) => Number(r.it2) === 0);
const count0 = Number(r931a?.d?.count ?? -1);
const claimId = Number(openRow?.it1 ?? 0);
const u932 = await send(932, { it1: 8, it2: -1, it3: 0 });
const r932 = await waitF(() => resp(932, u932));
ck('932 有回帧', !!r932);
if (r932 && TABLE === 'hot') {
  ck('932 code=0', r932.code === 0);
  ck('932 strs >=1', Array.isArray(r932.d?.strs) && r932.d.strs.length >= 1);
  // batch57：点一下领完该层全部可领档；回帧 strs = 本次全部新领档位 id（fundData 行 id）。
  const claimedIds = Array.isArray(r932.d?.strs) ? r932.d.strs.map(String) : [];
  ck('932 strs 含刚领取的首档 id', claimId > 0 && claimedIds.includes(String(claimId)));
  const u931b = await send(931, { it: 8 });
  const r931b = await waitF(() => resp(931, u931b));
  ck('931 重拉 code=0', !!r931b && r931b.code === 0);
  const rowAfter = (r931b?.d?.list ?? []).find((r) => Number(r.it1) === claimId);
  // 真落档：该档 it2 必须变 2（已领）；只回帧不写 fundClaimed 的实现在此红。
  ck('932 真写台账（931 该档变已领 it2=2）', !!rowAfter && Number(rowAfter.it2) === 2);
  // 一键全收后可领计数清零（cfInfoPayload count = 等级够且未领的行数）。
  ck('932 一键后全部落档（可领数 0）', count0 > 0 && claimedIds.length >= 1 && Number(r931b?.d?.count) === 0);
  // 重复领取同一档必须被拒（S2C_20 errorNum=-1），防止「每次都送」的假实现。
  c.got.length = 0;
  const uDup = await send(932, { it1: 8, it2: claimId, it3: 0 });
  const dupErr = await waitF(() => c.got.find((f) => f.id === 20 && f.code === -1) ?? resp(932, uDup));
  ck('932 重复领取同一档被拒', !!dupErr && (dupErr.id === 20 ? dupErr.code === -1 : dupErr.code !== 0));
} else if (r932) {
  ck('932 OLD 空 ack', r932.code === 0 && r932.bodyLen === 0);
}

// 1091 累充面板
const u1091 = await send(1091, null);
const r1091 = await waitF(() => resp(1091, u1091));
ck('1091 有回帧', !!r1091);
if (r1091 && TABLE === 'hot') {
  ck('1091 code=0', r1091.code === 0);
  ck('1091 statusArray 长5', Array.isArray(r1091.d?.statusArray) && r1091.d.statusArray.length === 5);
  ck('1091 sumStatusArray 长2', Array.isArray(r1091.d?.sumStatusArray) && r1091.d.sumStatusArray.length === 2);
  ck('1091 leftTime 毫秒', Number(r1091.d?.leftTime) > 1700000000000);
  ck('1091 huodongId', r1091.d?.huodongId === 'leichong1');
} else if (r1091) {
  ck('1091 OLD 空 ack', r1091.code === 0 && r1091.bodyLen === 0);
}

// 1092/1093 领奖：按 fixture 已领状态挑一个未领档，保证跨次运行幂等
const daysClaimed = lcSaved.claimedDays || [];
const sumClaimed = lcSaved.claimedSum || [];
const freeDay = [1, 2, 3, 4, 5].find((d) => !daysClaimed.includes(d));
const freeSum = [0, 1].find((x) => !sumClaimed.includes(x));
for (const [id, it] of [[1092, freeDay], [1093, freeSum]]) {
  if (TABLE === 'old') {
    const u = await send(id, { it: it ?? 0 });
    const r = await waitF(() => resp(id, u));
    ck(id + ' 有回帧', !!r);
    ck(id + ' OLD 空 ack', !!r && r.code === 0 && r.bodyLen === 0);
    continue;
  }
  if (it !== undefined) {
    const u = await send(id, { it });
    const r = await waitF(() => resp(id, u));
    ck(id + ' 有回帧', !!r);
    ck(id + ' code=0', !!r && r.code === 0);
    ck(id + ' it 回显', !!r && Number(r.d?.it) === it);
    // 重复领取同一档应失败（S2C_20 code=-1）
    c.got.length = 0;
    await send(id, { it });
    const errFrame = await waitF(() => c.got.find((f) => f.id === 20 && f.code === -1));
    ck(id + ' 重复领取失败', !!errFrame);
  } else {
    // 该族所有档都已领过：断言再领仍失败（幂等分支）
    const u = await send(id, { it: 1 });
    await waitF(() => resp(id, u) || c.got.some((f) => f.id === 20));
    const errFrame = c.got.find((f) => f.id === 20 && f.code === -1);
    ck(id + ' 全领完再领失败(幂等)', !!errFrame);
  }
}

c.ws.close();
let n = 0;
for (const [k, v] of checks) { n += v ? 1 : 0; console.log((v ? '  ok ' : 'FAIL ') + k); }
console.log('checks ' + n + '/' + checks.length);
console.log(n === checks.length ? 'PASS careerleichong-' + TABLE : 'FAIL careerleichong-' + TABLE);
process.exit(n === checks.length ? 0 : 1);
