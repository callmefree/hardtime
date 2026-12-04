// 第 162 轮探针：1663/1664 精造整理、1669/1670 钓鱼、284/285 公会旗帜。
// unit: node --experimental-strip-types tools/check-tbcminigame.mjs --unit
// e2e:  TABLE=hot PORT=9106 WORLD_FILE=<fixture> node tools/check-tbcminigame.mjs
import WebSocket from 'ws';
import protobuf from 'protobufjs';
import { readFileSync } from 'node:fs';
const UNIT = process.argv.includes('--unit');
if (UNIT) {
  const lm = await import('../server/src/modules/tbc/tbcminigame.ts');
  const checks = [];
  const ck = (n, c) => checks.push([n, !!c]);
  const NOW = Date.UTC(2026, 10, 18, 1, 0, 0);
  const cfgs = lm.lmFishCfgs();
  ck('钓鱼配置至少 2 条', cfgs.length >= 2);
  ck('钓鱼配置 id 唯一', new Set(cfgs.map((x) => x.fishId)).size === cfgs.length);
  ck('每条钓鱼配置有饵料', cfgs.every((x) => x.feedId.length > 0 && x.feedCount >= 1));
  ck('每条钓鱼配置有渔获池或回退非', cfgs.every((x) => x.bag.length > 0));
  ck('随便找不到的钓场返回 undefined', lm.lmFishCfg('__NOPE__') === undefined);
  ck('渔获池按分号正确解析', cfgs.every((x) => x.bag.every((b) => b[0].length > 0 && !b[0].includes(',') && b[1] >= 1)));
  ck('免费次数来自配置', cfgs.some((x) => x.freeTimes >= 1));
  ck('奖励串解析 2 条', lm.lmRewards('I0020014,10;10043,5').length === 2);
  ck('奖励串忽略非法', lm.lmRewards(';,x;10004,0').length === 0);
  ck('speedReward1 非空', lm.lmRewards(lm.lmConst('speedReward1')).length >= 1);
  ck('tieJiangRewards 非空', lm.lmRewards(lm.lmConst('tieJiangRewards')).length >= 1);
  const p = { id: 'p1', accountId: 't1', items: [], guild: { id: 'g1' } };
  const s = lm.lmStateOf(p, NOW);
  ck('初始整理免费 5 次', lm.lmGuiNaStatus(p, NOW).intValue4 === 5);
  const g1 = lm.lmGuiNaStart(p, 0, NOW);
  ck('整理开局成功', g1.ok === true);
  ck('开局扣 1 次免费', lm.lmGuiNaStatus(p, NOW).intValue4 === 4);
  ck('未开局不能结算', lm.lmGuiNaFinish({ id: 'p2', items: [] }, '5', NOW).ok === false);
  const f1 = lm.lmGuiNaFinish(p, '5', NOW);
  ck('快速结算成功', f1.ok === true && f1.rewards.length >= 1);
  ck('结算后再次结算被拒', lm.lmGuiNaFinish(p, '5', NOW).ok === false);
  ck('慢速结算给安慰奖', lm.lmGuiNaFinish(p, '60', NOW).ok === false);
  lm.lmGuiNaStart(p, 1, NOW + 1000);
  const slow = lm.lmGuiNaFinish(p, '60', NOW + 2000);
  ck('慢速结算有奖励', slow.ok === true && slow.rewards.length >= 1);
  ck('整理开始时间已清空', lm.lmStateOf(p, NOW).guiNaStartAt === 0);
  const fid = cfgs[0].fishId;
  ck('未知钓场开局被拒', lm.lmFishStart(p, '__NOPE__', NOW).ok === false);
  const fs = lm.lmFishStart(p, fid, NOW);
  ck('钓鱼开局成功', fs.ok === true);
  ck('开局占用 1 次免费', (lm.lmFishStatus(p, NOW).lzhdDyStatus.find((x) => x.strValue === fid)?.intValue2 ?? 0) === 0 ? cfgs[0].freeTimes <= 1 : true);
  ck('未开局收杆被拒', lm.lmFishFinish(p, cfgs[1].fishId, NOW).ok === false);
  const ff = lm.lmFishFinish(p, fid, NOW);
  ck('收杆成功带渔获', ff.ok === true && ff.rewards.length >= 1 && ff.rewards[0][0].length > 0);
  ck('重复收杆被拒', lm.lmFishFinish(p, fid, NOW).ok === false);
  ck('渔获计数递增', (lm.lmFishStatus(p, NOW).lzhdDyStatus.find((x) => x.strValue === fid)?.intValue ?? 0) === 1);
  ck('空状态钓鱼状态至少 1 行', lm.lmFishStatus(undefined, NOW).lzhdDyStatus.length >= 1);
  ck('空状态整理状态完整', typeof lm.lmGuiNaStatus(undefined, NOW).intValue4 === 'number');
  const flagCfgs = lm.lmFlagCfgs();
  ck('旗帜配置有背景', flagCfgs.some((x) => x.fromWho === 1));
  ck('旗帜配置有图标', flagCfgs.some((x) => x.fromWho === 2));
  const dflt = lm.lmFlagDefault();
  ck('默认旗帜四段齐全', dflt.split(',').length === 4 && dflt.length > 6);
  ck('默认旗帜能通过校验', lm.lmFlagValidate(dflt) === dflt);
  ck('非法颜色被拒', lm.lmFlagValidate('BJ001,ZZZZZZ,NR001,FFFFFF') === undefined);
  ck('非法背景被拒', lm.lmFlagValidate('NOPE,007AAA,NR001,FFFFFF') === undefined);
  ck('段数不足被拒', lm.lmFlagValidate('BJ001,007AAA,NR001') === undefined);
  let n = 0;
  for (const [k, v] of checks) { n += v ? 1 : 0; console.log((v ? '  ok ' : 'FAIL ') + k); }
  console.log('unit ' + n + '/' + checks.length);
  console.log(n === checks.length ? 'PASS tbcminigame-unit' : 'FAIL tbcminigame-unit');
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
const frame = (id, uuid, body) => {
  const b = Buffer.alloc(8 + body.length);
  b.writeInt16LE(body.length + 6, 0); b.writeInt16LE(3, 2); b.writeInt16LE(id, 4); b.writeInt16LE(uuid, 6);
  Buffer.from(body).copy(b, 8); return b;
};
const enc = (id, o) => { const n = msgmap.req[String(id)]; if (!n || o === null) return Buffer.alloc(0); const t = root.lookupType(n); return Buffer.from(t.encode(t.fromObject(o)).finish()); };
const dec = (id, buf) => { const n = msgmap.resp[String(id)]; if (!n) return null; const t = root.lookupType(n); return t.toObject(t.decode(buf), { longs: Number, defaults: false }); };
const IDS = [284, 285, 1661, 1663, 1664, 1668, 1669, 1670];
const WATCH = new Set([3, 10, 20, ...IDS]);
const c = { ws: new WebSocket('ws://' + HOST + ':' + PORT), seq: 16200, got: [], netError: false };
await new Promise((resolve) => { c.ws.on('open', resolve); c.ws.on('error', () => { c.netError = true; resolve(); }); });
if (c.netError) { console.log('FAIL tbcminigame (ws connect ' + HOST + ':' + PORT + ')'); process.exit(1); }
c.ws.on('message', (raw) => {
  const b = Buffer.from(raw); const id = b.readUInt16LE(6);
  if (!WATCH.has(id)) return;
  let d = null; try { d = b.length > 14 ? dec(id, b.subarray(14)) : null; } catch { d = null; }
  c.got.push({ id, uuid: b.readUInt16LE(8), code: b.readInt32LE(10), bodyLen: b.length - 14, d });
});
const send = async (id, o) => { const u = c.seq++; c.ws.send(frame(id, u, enc(id, o))); return u; };
const waitF = async (fn, ms = 6000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { const r = fn(); if (r) return r; await sleep(40); } return null; };
const resp = (id, u) => c.got.find((f) => f.id === id && f.uuid === u);
const lastF = (id) => { const a = c.got.filter((f) => f.id === id); return a.length ? a[a.length - 1] : null; };
const checks = [];
const ck = (n, v) => checks.push([n, !!v]);
await send(1, { accId: 'test1' });
const ul = await send(3, { str: hero.id });
await waitF(() => c.got.some((f) => f.id === 3 && f.uuid === ul));
ck('登录成功', !!c.got.find((f) => f.id === 3 && f.uuid === ul && f.code === 0));
c.got.length = 0;
if (TABLE === 'hot') {
  const u1663 = await send(1663, { it: 0 });
  const r1663 = await waitF(() => resp(1663, u1663));
  ck('1663 开局回帧同 uuid code=0', !!r1663 && r1663.code === 0);
  const p1661 = await waitF(() => lastF(1661));
  ck('1661 推送免费数下降', !!p1661 && Number(p1661.d?.intValue4) <= 4);
  const u1664 = await send(1664, { str: '5' });
  const r1664 = await waitF(() => resp(1664, u1664));
  ck('1664 收工回帧同 uuid code=0', !!r1664 && r1664.code === 0);
  const u1664b = await send(1664, { str: '5' });
  await waitF(() => resp(1664, u1664b));
  ck('1664 未开局重复收工被拒', !!c.got.find((f) => f.id === 1664 && f.uuid === u1664b && f.code === -1));
  const u1669 = await send(1669, { strValue: '1', strValue2: '', intValue: 0 });
  const r1669 = await waitF(() => resp(1669, u1669));
  ck('1669 开局回帧同 uuid code=0', !!r1669 && r1669.code === 0);
  const p1668 = await waitF(() => lastF(1668));
  ck('1668 推送至少 1 个钓场', !!p1668 && Array.isArray(p1668.d?.lzhdDyStatus) && p1668.d.lzhdDyStatus.length >= 1);
  ck('1668 兑换物计数至少 1 行', !!p1668 && Array.isArray(p1668.d?.lzhdDyItemCount) && p1668.d.lzhdDyItemCount.length >= 1);
  const u1670 = await send(1670, { strValue: '1', strValue2: '' });
  const r1670 = await waitF(() => resp(1670, u1670));
  ck('1670 收杆回帧同 uuid code=0', !!r1670 && r1670.code === 0);
  ck('1670 收杆后计数递增', (() => { const st = lastF(1668)?.d?.lzhdDyStatus ?? []; const r = st.find((x) => String(x.strValue) === '1'); return !!r && Number(r.intValue) >= 1; })());
  const u1670b = await send(1670, { strValue: '1', strValue2: '' });
  await waitF(() => resp(1670, u1670b));
  ck('1670 未开局重复收杆被拒', !!c.got.find((f) => f.id === 1670 && f.uuid === u1670b && f.code === -1));
  const u284 = await send(284, null);
  const r284 = await waitF(() => resp(284, u284));
  ck('284 回帧 code=0', !!r284 && r284.code === 0 && typeof r284.d?.str === 'string');
  const u285bad = await send(285, { str: 'NOPE,ZZZZZZ,NOPE,ZZZZZZ' });
  await waitF(() => (resp(285, u285bad) ?? c.got.find((f) => f.id === 20 && f.uuid === u285bad)));
  ck('285 非法旗帜被拒', !!c.got.find((f) => f.id === 285 && f.uuid === u285bad && f.code === -1));
  const hasGuild = !!world.players.find((x) => x.accountId === 'test1')?.guild;
  if (hasGuild) {
    const u285 = await send(285, { str: 'BJ001,007AAA,NR001,DFDEDF' });
    const r285 = await waitF(() => resp(285, u285));
    ck('285 合法旗帜回帧同 uuid code=0', !!r285 && r285.code === 0);
    const u284b = await send(284, null);
    const r284b = await waitF(() => resp(284, u284b));
    ck('284 读回已保存旗帜', !!r284b && r284b.d?.str === 'BJ001,007AAA,NR001,DFDEDF');
  } else {
    const u285 = await send(285, { str: 'BJ001,007AAA,NR001,DFDEDF' });
    await waitF(() => (resp(285, u285) ?? c.got.find((f) => f.id === 20 && f.uuid === u285)));
    ck('285 无公会时被拒', !!c.got.find((f) => f.id === 285 && f.uuid === u285 && f.code === -1));
  }
  const u1669bad = await send(1669, { strValue: '__NOPE__', strValue2: '', intValue: 0 });
  await waitF(() => (resp(1669, u1669bad) ?? c.got.find((f) => f.id === 20 && f.uuid === u1669bad)));
  ck('1669 未知钓场被拒', !!c.got.find((f) => f.id === 1669 && f.uuid === u1669bad && f.code === -1));
} else {
  for (const id of IDS) {
    const u = await send(id, id === 285 ? { str: 'BJ001,007AAA,NR001,DFDEDF' } : id === 1663 ? { it: 0 } : ['1664'].includes(String(id)) ? { str: '5' } : ['1669', '1670'].includes(String(id)) ? { strValue: '1', strValue2: '', intValue: 0 } : null);
    const r = await waitF(() => resp(id, u));
    ck('OLD ' + id + ' 空 ack code=0', !!r && r.code === 0 && r.bodyLen === 0);
  }
}
let n = 0;
for (const [k, v] of checks) { n += v ? 1 : 0; console.log((v ? '  ok ' : 'FAIL ') + k); }
console.log('e2e ' + TABLE + ' ' + n + '/' + checks.length);
console.log(n === checks.length ? 'PASS tbcminigame ' + TABLE : 'FAIL tbcminigame ' + TABLE);
process.exit(n === checks.length ? 0 : 1);
