// tools/check-r186.mjs - 第 186 轮：帮派升级 238 / 符文福利红点 996 / 三人竞技伙伴方案 975 / 副本 NPC 2051·2052
// 用法：
//   node --experimental-strip-types tools/check-r186.mjs --unit
//   TABLE=hot PORT=9106 WORLD_FILE=/workspace/.tmp/r186/world.json node tools/check-r186.mjs
//   TABLE=old PORT=9107 WORLD_FILE=/workspace/.tmp/r186/world-old.json node tools/check-r186.mjs
// 客户端契约：
//   238（无包体）-> IntStrMsg{intValue:1 升级成功, strValue:新帮派资金}；GuildInfoView / GuildUpLvUI 的 refreshLv 只认 code=0 且 intValue==1。
//   996（无包体）-> IntMsg{it} 符文福利红点，RedPointManager.deal996 只读 it。
//   975 Int2StrMsg{strValue:伙伴 playerMsg.id, intValue2:方案序号} 无 resp，客户端只判 code 回调。
//   2051 IdMsg{str:npcId} -> IntStrMsg{strValue:npcId, intValue:功能组}；2052 IdMsg 无 resp。
import WebSocket from 'ws';
import protobuf from 'protobufjs';
import { readFileSync } from 'node:fs';

const UNIT = process.argv.includes('--unit');
const TABLE = process.env.TABLE === 'hot' ? 'hot' : 'old';
const DIR = TABLE === 'hot' ? 'proto/hot/' : 'proto/';
const PORT = Number(process.env.PORT ?? 9100);
const HOST = process.env.HOST ?? '127.0.0.1';
const WORLD = process.env.WORLD_FILE ?? 'server/data/world.json';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

if (UNIT) {
  const G = await import('../server/src/modules/guild/guild.ts');
  const S = await import('../server/src/modules/shop/smshopinfo.ts');
  const N = await import('../server/src/modules/fuben_room/fubennpc.ts');
  const checks = [];
  const ck = (n, c) => checks.push([n, !!c]);
  const rows = G.familyUpRows();
  ck('FamilyUpLv 解析 10 行', rows.length === 10);
  ck('首行 lv1 cost=40000', rows[0].lv === 1 && rows[0].cost === 40000);
  ck('次行 lv2 cost=80000', rows[1].lv === 2 && rows[1].cost === 80000);
  ck('最高等级 10', G.familyUpMaxLv() === 10);
  ck('前 9 档 cost 递增且第 10 档 cost=0（满级）', rows.slice(0, 9).every((r, i) => i === 0 || r.cost >= rows[i - 1].cost) && rows[9].cost === 0);
  ck('无帮派 -> no-guild', G.guildUpLv({}).reason === 'no-guild');
  const g1 = { id: 'gx', name: 'x', lv: 1, money: 39999, notice: '', members: [] };
  ck('资金不足 -> no-money', G.guildUpLv({ guild: g1 }).reason === 'no-money');
  ck('资金不足不改等级', g1.lv === 1 && g1.money === 39999);
  const g2 = { id: 'gy', name: 'y', lv: 1, money: 40000, notice: '', members: [] };
  const up = G.guildUpLv({ guild: g2 });
  ck('资金足够 -> 升到 lv2 且扣 40000', up.ok && up.lv === 2 && up.money === 0);
  ck('升级后写帮派日志', (g2.log ?? []).length >= 1);
  const g3 = { id: 'gz', name: 'z', lv: 10, money: 999999, notice: '', members: [] };
  ck('满级 -> max-lv', G.guildUpLv({ guild: g3 }).reason === 'max-lv');
  ck('无道具时符文红点=0', S.fuwenRedPayload({ items: [] }).it === 0);
  ck('符文兑换券充足红点=1', S.fuwenRedPayload({ items: [{ tempId: 'I0120014', count: 999 }] }).it === 1);
  ck('券不足最低价(60)红点=0', S.fuwenRedPayload({ items: [{ tempId: 'I0120014', count: 30 }] }).it === 0);
  ck('npc 空 id -> intValue 0', N.npcStatusPayload('').intValue === 0 && N.npcStatusPayload('').strValue === '');
  ck('npc 有效 id -> 回显且 intValue 1', N.npcStatusPayload('N1003002').strValue === 'N1003002' && N.npcStatusPayload('N1003002').intValue === 1);
  const pass = checks.filter(([, v]) => v).length;
  for (const [n, v] of checks) console.log((v ? '  ok ' : 'FAIL ') + n);
  console.log('unit ' + pass + '/' + checks.length);
  console.log(pass === checks.length ? 'PASS r186-unit' : 'FAIL r186-unit');
  process.exit(pass === checks.length ? 0 : 1);
}

// ---- 端到端 ----
const root = protobuf.loadSync(DIR + 'gamepb.proto');
const msgmap = JSON.parse(readFileSync(DIR + 'msgmap.json', 'utf8'));
const world = JSON.parse(readFileSync(WORLD, 'utf8'));
const p1 = world.players.find((p) => p.accountId === 'test1');
if (!p1) { console.log('FAIL r186 (missing test1 in ' + WORLD + ')'); process.exit(1); }
const WATCH = new Set([1, 3, 20, 233, 234, 237, 238, 239, 975, 996, 2051, 2052]);

// FamilyUpLv 配置：帮派升级各档所需资金（与 server/src/guild.ts 同源）
const famRows = (() => {
  const raw = readFileSync('server/data/config/FamilyUpLv.txt', 'utf8').split(/\r?\n/).filter((x) => x.length);
  const out = [];
  for (const line of raw.slice(2)) {
    const c = line.split(String.fromCharCode(96));
    const lv = Number(c[0]); const cost = Number(c[1]);
    if (Number.isFinite(lv) && lv > 0) out.push({ lv, cost: Number.isFinite(cost) ? cost : 0 });
  }
  return out;
})();
const famCost = (lv) => (famRows.find((r) => r.lv === lv)?.cost ?? 0);
const frame = (id, uuid, body) => {
  const b = Buffer.alloc(8 + body.length);
  b.writeInt16LE(body.length + 6, 0); b.writeInt16LE(3, 2); b.writeInt16LE(id, 4); b.writeInt16LE(uuid, 6);
  Buffer.from(body).copy(b, 8); return b;
};
const enc = (id, o) => { const n = msgmap.req[String(id)]; if (!n || o === null) return Buffer.alloc(0); const t = root.lookupType(n); return Buffer.from(t.encode(t.fromObject(o)).finish()); };
const dec = (id, buf) => { const n = msgmap.resp[String(id)]; if (!n) return null; const t = root.lookupType(n); return t.toObject(t.decode(buf), { longs: Number, defaults: false }); };
function client() {
  const ws = new WebSocket('ws://' + HOST + ':' + PORT);
  let seq = 700; let netError = false;
  const got = [];
  let resolveOpen; const opened = new Promise((r) => { resolveOpen = r; });
  ws.on('open', () => resolveOpen());
  ws.on('error', () => { netError = true; resolveOpen(); });
  ws.on('message', (raw) => {
    const b = Buffer.from(raw); const id = b.readUInt16LE(6); const len = b.readInt32LE(0);
    if (!WATCH.has(id)) return;
    let d = null; try { d = len > 0 ? dec(id, b.subarray(14)) : null; } catch (e) { d = null; }
    got.push({ id, uuid: b.readUInt16LE(8), code: b.readInt32LE(10), d });
  });
  const send = async (id, o) => { ws.send(frame(id, seq++, enc(id, o))); await sleep(340); };
  const waitLast = async (id, ms = 3000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { const f = got.filter((x) => x.id === id); if (f.length) return f[f.length - 1]; await sleep(40); } return null; };
  const clear = () => { got.length = 0; };
  return { ws, send, clear, got, opened, netError: () => netError, waitLast };
}

const a = client();
await a.opened;
if (a.netError()) { console.log('FAIL r186 (ws connect error ' + HOST + ':' + PORT + ')'); process.exit(1); }
const checks = [];
const ck = (n, v) => checks.push([n, !!v]);

await a.send(1, { accId: 'test1' });
await a.send(3, { str: p1.id });
await sleep(500);
a.clear();

// step1：帮派信息（没有就自建），再把帮派资金捐到 40000 以上
await a.send(233, null);
let info = (await a.waitLast(233))?.d ?? {};
ck('233 带 guildId 字段', typeof info.guildId === 'string');
if (!String(info.guildId ?? '').length) {
  await a.send(237, { strValue: 'R186测试会', strValue2: '第三轮测试' });
  await a.send(233, null);
  info = (await a.waitLast(233))?.d ?? {};
}
ck('创建/加入帮派后有 guildId', String(info.guildId ?? '').length > 0);
let money = Number(info.money ?? 0);
let cost = famCost(Number(info.lv ?? 1));
// r318 Stage 2a：捐献改成 Familydonateitem 驱动（每日 10 次、每次 +100 资金）后，
// 「连捐几百次把资金刷到 4 万」这条探测路径不再成立 —— 官服本身就是 10 次/日，升级资金要跨天攒。
// 这里改成：先用真捐献验一次 239 链路（数值 = 表的 500/100），资金不足的部分用 GM gbFund 补
// （与 check-guildboss.mjs 同一脚手架，正式玩法不经过 GM）。
await a.send(239, { it: 10002 });
const f0 = await a.waitLast(234, 1500);
if (f0?.d) money = Number(f0.d.money ?? money);
ck('239 真捐献一次成功且资金按表 +100', money >= 100);
if (money < cost) {
  await a.send(9, { str: 'gbFund,' + (cost - money) });
  await sleep(400);
  await a.send(233, null);
  const fx = (await a.waitLast(233))?.d ?? {};
  money = Number(fx.money ?? money);
}
await a.send(233, null);
const base = (await a.waitLast(233))?.d ?? {};
money = Number(base.money ?? money);
const lv0 = Number(base.lv ?? 1);
cost = famCost(lv0);
ck('捐献后帮派资金足以支付当前档 (lv' + lv0 + ' 需 ' + cost + ')', money >= cost && cost > 0);

// step2：238 升级
a.clear();
await a.send(238, null);
const r238 = await a.waitLast(238);
ck('238 升级 code=0', r238?.code === 0);
ck('238 intValue=1（客户端据此 +1 级）', Number(r238?.d?.intValue) === 1);
ck('238 strValue 是剩余资金数字串', Number.isFinite(Number(r238?.d?.strValue)) && Number(r238?.d?.strValue) === money - cost);
await a.send(233, null);
const after = (await a.waitLast(233))?.d ?? {};
ck('233 等级 +1 且资金一致', Number(after.lv) === lv0 + 1 && Number(after.money) === money - cost);

// step3：剩余资金不足以支付下一档时，再升一次必须失败
a.clear();
await a.send(238, null);
const r238b = await a.waitLast(238);
const left = money - cost;
const nextCost = famCost(lv0 + 1);
if (nextCost > 0 && left < nextCost) ck('资金不足再次升级 code=-1', r238b !== null && r238b.code === -1);
else ck('下一档资金充足时再升级 code=0', r238b !== null && r238b.code === 0);

// step4：996 符文福利红点
a.clear();
await a.send(996, null);
const r996 = await a.waitLast(996);
if (TABLE === 'hot') ck('HOT 996 code=0 且 it in {0,1}', r996?.code === 0 && (Number(r996?.d?.it) === 0 || Number(r996?.d?.it) === 1));
else ck('OLD 996 空 ack code=0', r996 !== null && r996.code === 0 && !r996.d);

// step5：975 三人竞技伙伴技能方案（HOT-only）
a.clear();
await a.send(975, { strValue: 'pm3test2', intValue2: 2, intValue: 0 });
const r975 = await a.waitLast(975);
if (TABLE === 'hot') {
  ck('HOT 975 方案切换 code=0', r975?.code === 0);
  a.clear();
  await a.send(975, { strValue: '', intValue2: 1, intValue: 0 });
  const r975b = await a.waitLast(975);
  ck('HOT 975 空伙伴 id code=-1', r975b !== null && r975b.code === -1);
} else {
  ck('OLD 975 空 ack code=0', r975 !== null && r975.code === 0);
}

// step6：2051 / 2052 副本 NPC（HOT-only）
a.clear();
await a.send(2051, { str: 'N1003002' });
const r2051 = await a.waitLast(2051);
a.clear();
await a.send(2052, { str: 'N1003002' });
const r2052 = await a.waitLast(2052);
if (TABLE === 'hot') {
  ck('HOT 2051 code=0 且 strValue 回显', r2051?.code === 0 && String(r2051?.d?.strValue) === 'N1003002');
  ck('HOT 2051 intValue=1（npcFun 功能组）', Number(r2051?.d?.intValue) === 1);
  ck('HOT 2052 requestBoss code=0 空包体', r2052 !== null && r2052.code === 0 && !r2052.d);
  a.clear();
  await a.send(2051, { str: '' });
  const r2051b = await a.waitLast(2051);
  ck('HOT 2051 空 npc id intValue=0', Number(r2051b?.d?.intValue) === 0);
} else {
  ck('OLD 2051 空 ack code=0', r2051 !== null && r2051.code === 0);
  ck('OLD 2052 空 ack code=0', r2052 !== null && r2052.code === 0);
}

a.ws.close();
const pass = checks.filter(([, v]) => v).length;
for (const [n, v] of checks) console.log((v ? '  ok ' : 'FAIL ') + n);
console.log('e2e ' + pass + '/' + checks.length + ' ' + TABLE);
console.log(pass === checks.length ? 'PASS r186 ' + TABLE : 'FAIL r186 ' + TABLE);
process.exit(pass === checks.length ? 0 : 1);
