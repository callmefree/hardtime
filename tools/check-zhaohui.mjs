import WebSocket from 'ws';
import protobuf from 'protobufjs';
import { readFileSync } from 'node:fs';

const UNIT = process.argv.includes('--unit');
if (UNIT) {
  const m = await import('../server/src/modules/shared/activity/zhaohui.ts');
  const checks = [];
  const ck = (n, c) => checks.push([n, !!c]);
  const rows = m.zhRows();
  ck('配置 3 行', rows.length === 3);
  ck('配置 id 10001/10002/10003', rows.map((r) => String(r.id)).join(',') === '10001,10002,10003');
  ck('taskNum 1/2/3', rows.map((r) => Number(r.taskNum)).join(',') === '1,2,3');
  ck('activityTime 秒窗口', m.zhConst('activityTime').split(',').length === 2);
  ck('bindReward=10004,100', m.zhConst('bindReward') === '10004,100');
  ck('accountBind=3', m.zhConst('accountBind') === '3');
  ck('rewardItems 解析', JSON.stringify(m.zhRewardItems('10004,400;I0010007,5')) === JSON.stringify([['10004',400],['I0010007',5]]));
  const fake = { id: 'p1', name: '定心丸千雁', zhaohui: undefined };
  const st = m.zhState(fake);
  ck('state 懒建', st.isBindPlayer === 0 && st.isReward === 0 && st.claimed.length === 0);
  ck('state 同对象', m.zhState(fake) === st);
  const info0 = m.zhInfoPayload(fake);
  ck('1751 rewardData >=1', info0.rewardData.length >= 1);
  ck('1751 首行 it3=1 可领', info0.rewardData[0].it3 === 1);
  ck('1751 it1 为配置 id', info0.rewardData.map((r) => Number(r.it1)).join(',') === '10001,10002,10003');
  ck('1751 recallID 含点号', info0.recallID.indexOf('.') > 0);
  ck('1751 isRecall=1', info0.isRecall === 1);
  st.progress['10001'] = 1;
  const c1 = m.zhClaim(fake, 10001);
  ck('1752 领取成功', c1.ok === true);
  ck('1752 领到配置奖励', c1.items.length > 0 && c1.items.some(([id]) => id === 'I0080085'));
  ck('1752 幂等拒绝', m.zhClaim(fake, '10001').ok === false);
  ck('1752 未知 id 拒绝', m.zhClaim(fake, '99999').ok === false);
  const c2 = m.zhClaim(fake, 10002);
  ck('1752 进度不足拒绝', c2.ok === false);
  const bind0 = m.zhBindPayload(fake);
  ck('1753 未绑定 playerMsg=null', bind0.isBindPlayer === 0 && bind0.playerMsg === null);
  ck('1754 空码拒绝', m.zhBind(fake, '').ok === false);
  ck('1754 绑定成功', m.zhBind(fake, 'code-1').ok === true);
  const bind1 = m.zhBindPayload(fake);
  ck('1753 已绑定 playerMsg 有', bind1.isBindPlayer === 1 && !!bind1.playerMsg);
  ck('1753 name 含点号', bind1.playerMsg.name.indexOf('.') > 0);
  ck('1754 改码拒绝', m.zhBind(fake, 'code-2').ok === false);
  ck('1754 同码幂等', m.zhBind(fake, 'code-1').ok === true);
  const rw = m.zhReward(fake);
  ck('1755 领奖成功', rw.ok === true && rw.items.some(([id]) => id === '10004'));
  ck('1755 幂等拒绝', m.zhReward(fake).ok === false);
  let n = 0;
  for (const [k, v] of checks) { n += v ? 1 : 0; console.log((v ? '  ok ' : 'FAIL ') + k); }
  console.log('unit ' + n + '/' + checks.length);
  console.log(n === checks.length ? 'PASS zhaohui-unit' : 'FAIL zhaohui-unit');
  process.exit(n === checks.length ? 0 : 1);
}

const TABLE = process.env.TABLE === 'old' ? 'old' : 'hot';
const DIR = TABLE === 'hot' ? 'proto/hot/' : 'proto/';
const PORT = Number(process.env.PORT ?? 9106);
const HOST = process.env.HOST ?? '127.0.0.1';
const WORLD = process.env.WORLD_FILE ?? 'server/data/world.json';
const NL = String.fromCharCode(10);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const root = protobuf.loadSync(DIR + 'gamepb.proto');
const msgmap = JSON.parse(readFileSync(DIR + 'msgmap.json', 'utf8'));
const hero = JSON.parse(readFileSync(WORLD, 'utf8')).players.find((p) => p.accountId === 'test1');
const frame = (id, uuid, body) => {
  const b = Buffer.alloc(8 + body.length);
  b.writeInt16LE(body.length + 6, 0); b.writeInt16LE(3, 2); b.writeInt16LE(id, 4); b.writeInt16LE(uuid, 6);
  Buffer.from(body).copy(b, 8); return b;
};
const enc = (id, o) => { const n = msgmap.req[String(id)]; if (!n || o === null) return Buffer.alloc(0); const t = root.lookupType(n); return Buffer.from(t.encode(t.fromObject(o)).finish()); };
const dec = (id, buf) => { const n = msgmap.resp[String(id)]; if (!n) return null; const t = root.lookupType(n); return t.toObject(t.decode(buf), { longs: Number, defaults: false }); };
const WATCH = new Set([3, 20, 1751, 1752, 1753, 1754, 1755]);
const c = { got: [], on(ev, fn) { this['_' + ev] = fn; } };
const ws = new WebSocket('ws://' + HOST + ':' + PORT);
await new Promise((res, rej) => { ws.once('open', res); ws.once('error', rej); });
ws.on('message', (raw) => {
  const b = Buffer.from(raw); const id = b.readUInt16LE(6);
  if (!WATCH.has(id)) return;
  let d = null; try { d = b.length > 14 ? dec(id, b.subarray(14)) : null; } catch { d = null; }
  c.got.push({ id, uuid: b.readUInt16LE(8), code: b.readInt32LE(10), bodyLen: b.length - 14, d });
});
await new Promise((r) => setTimeout(r, 100));
let seq = 0;
const send = async (id, o) => { const u = ++seq; ws.send(frame(id, u, enc(id, o))); await sleep(12); return u; };
const waitF = async (fn, ms = 5000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { const r = fn(); if (r) return r; await sleep(40); } return null; };
const resp = (id, u) => c.got.find((f) => f.id === id && f.uuid === u);
const checks = [];
const ck = (n, v) => checks.push([n, !!v]);

await send(1, { accId: 'test1' });
const ul = await send(3, { str: hero.id });
await waitF(() => c.got.some((f) => f.id === 3 && f.uuid === ul));
ck('登录成功', !!c.got.find((f) => f.id === 3 && f.uuid === ul && f.code === 0));
c.got.length = 0;

if (TABLE === 'hot') {
  const u51 = await send(1751, null);
  const r51 = await waitF(() => resp(1751, u51));
  ck('1751 有回帧', !!r51);
  if (r51) {
    ck('1751 code=0', r51.code === 0);
    ck('1751 rewardData>=1', Array.isArray(r51.d?.rewardData) && r51.d.rewardData.length >= 1);
    ck('1751 it3 三态合法', r51.d?.rewardData?.every((x) => [0,1,2].includes(x.it3)));
  }
  const u53 = await send(1753, null);
  const r53 = await waitF(() => resp(1753, u53));
  ck('1753 有回帧', !!r53);
  if (r53) ck('1753 code=0', r53.code === 0);
  // 幂等：读取落档现状，按状态分支断言（探针可重复跑）
  const disk = JSON.parse(readFileSync(WORLD, 'utf8')).players.find((p) => p.accountId === 'test1');
  const claimed10001 = !!disk?.zhaohui?.claimed?.includes('10001');
  const rewarded = disk?.zhaohui?.isReward === 1;
  const boundCode = String(disk?.zhaohui?.bindCode ?? '') || 'recall-code-test1';
  const u52 = await send(1752, { it: 10001 });
  const r52 = await waitF(() => resp(1752, u52));
  ck('1752 回帧（按已领状态）', !!r52 && (claimed10001 ? r52.code === -1 : r52.code === 0));
  // 固定召回码：同码重复绑定仍 ok，保证幂等
  const u54 = await send(1754, { str: boundCode });
  const r54 = await waitF(() => resp(1754, u54));
  ck('1754 绑定回帧', !!r54 && r54.code === 0);
  const u53b = await send(1753, null);
  const r53b = await waitF(() => resp(1753, u53b));
  ck('1753 绑定后 isBindPlayer=1', r53b?.d?.isBindPlayer === 1);
  ck('1753 playerMsg name 含点号', typeof r53b?.d?.playerMsg?.name === 'string' && r53b.d.playerMsg.name.indexOf('.') > 0);
  const u55 = await send(1755, null);
  const r55 = await waitF(() => resp(1755, u55));
  ck('1755 领奖回帧（按已领状态）', !!r55 && (rewarded ? r55.code === -1 : r55.code === 0));
  const u55b = await send(1755, null);
  const r55b = await waitF(() => resp(1755, u55b));
  ck('1755 幂等拒绝', r55b?.code === -1);
} else {
  for (const [id, body] of [[1751,null],[1752,{it:10001}],[1753,null],[1754,{str:'x'}],[1755,null]]) {
    const u = await send(id, body);
    const r = await waitF(() => resp(id, u));
    ck('OLD ' + id + ' 空 ack', !!r && r.code === 0 && r.bodyLen === 0);
  }
}
ck('无错误帧', !c.got.some((f) => f.id === 20 && f.code !== 0));
let n = 0;
for (const [k, v] of checks) { n += v ? 1 : 0; console.log((v ? '  ok ' : 'FAIL ') + k); }
console.log('e2e ' + n + '/' + checks.length + ' (' + TABLE + ')');
console.log(n === checks.length ? 'PASS zhaohui-' + TABLE : 'FAIL zhaohui-' + TABLE);
ws.close();
process.exit(n === checks.length ? 0 : 1);
