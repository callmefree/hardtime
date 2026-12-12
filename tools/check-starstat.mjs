// tools/check-starstat.mjs - 第 178 轮 装备升星 71 / 符文属性统计 990 / 集结远征开放态 1461 验证（只读、可复跑）
// 用法：
//   node tools/check-starstat.mjs --unit
//   TABLE=hot PORT=9106 WORLD_FILE=/workspace/.tmp/.../world.json node tools/check-starstat.mjs
//   TABLE=old PORT=9107 WORLD_FILE=/workspace/.tmp/.../world-old.json node tools/check-starstat.mjs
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
const SEP = String.fromCharCode(96);

function fakePlayer(id, extra) {
  return Object.assign({ id, name: id, lv: 52, vocation: 1, money: 0, gold: 0, items: [], skills: [] }, extra ?? {});
}

function readRows(name) {
  const txt = readFileSync(new URL('../server/data/config/' + name + '.txt', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
  const lines = txt.split('\n').filter((l) => l.length > 0);
  const head = lines[0].split(SEP).map((h) => h.trim());
  return lines.slice(2).map((line) => {
    const cells = line.split(SEP);
    const row = {};
    head.forEach((k, i) => { row[k] = (cells[i] ?? '').trim(); });
    return row;
  });
}

if (UNIT) {
  const { STAR_MAX, PROGRESS_MAX, STAR_ITEM, starRow, starRowCount, starCostOf, starNext } = await import('../server/src/modules/gm/starup.ts');
  const { jhzWindow, jhzPayload } = await import('../server/src/modules/activity/jiheyuanzheng.ts');
  const { attrStatOfRune, attrStatPayload } = await import('../server/src/modules/gm/attrstat.ts');
  const checks = [];
  const ck = (n, c) => checks.push([n, !!c]);

  // ---- 71 装备升星 ----
  ck('升星表 51 行（0..4 星各 10 档 + 5 星终局哨兵）', starRowCount() === 51);
  ck('上限常量 5 / 9', STAR_MAX === 5 && PROGRESS_MAX === 9);
  ck('道具 id 取 tbcStarUpgrade 第二段', STAR_ITEM === 'I0030082');
  const r00 = starRow(0, 0);
  ck('(0,0) 行存在且成本 3000/50', !!r00 && r00.money === 3000 && r00.itemCount === 50);
  const r19 = starRow(1, 9);
  ck('(1,9) 行存在', !!r19 && r19.money > 0);
  const r50 = starRow(5, 0);
  ck('(5,0) 是 0 成本终局行', !!r50 && r50.money === 0 && r50.itemCount === 0);
  ck('越界行不存在', starRow(6, 0) === undefined && starRow(0, 10) === undefined && starRow(1, 10) === undefined);
  const c0 = starCostOf(0, 0, false);
  ck('普通部位成本不变', !!c0 && c0.money === 3000 && c0.count === 50 && c0.item === STAR_ITEM);
  const cw = starCostOf(0, 0, true);
  ck('武器 mainType=1 双倍', !!cw && cw.money === 6000 && cw.count === 100);
  ck('越界成本为 null', starCostOf(9, 9, false) === null && starCostOf(0, 10, false) === null);
  ck('终局行成本为 null（不可再升星）', starCostOf(5, 0, false) === null);
  const n1 = starNext(0, 0);
  ck('(0,0) -> (0,1)', n1.star === 0 && n1.progress === 1);
  const n9 = starNext(0, 9);
  ck('(0,9) -> (1,0)', n9.star === 1 && n9.progress === 0);
  const n4 = starNext(4, 9);
  ck('(4,9) -> (5,0) 达上限', n4.star === 5 && n4.progress === 0);

  // ---- 1461 集结远征 ----
  const inWindow = new Date(2026, 10, 18, 13, 5, 0);
  const w1 = jhzWindow(inWindow.getTime());
  ck('13:05 在开启时段内', w1.open === true);
  ck('13:05 结束时间 = 当日晚 14:00', w1.endSec === Math.floor(new Date(2026, 10, 18, 14, 0, 0).getTime() / 1000));
  const w2 = jhzWindow(new Date(2026, 10, 18, 21, 0, 0).getTime());
  ck('21:00 在开启时段内', w2.open === true && w2.endSec === Math.floor(new Date(2026, 10, 18, 22, 0, 0).getTime() / 1000));
  const w3 = jhzWindow(new Date(2026, 10, 18, 9, 0, 0).getTime());
  ck('09:00 未开启且指向当日 14:00', w3.open === false && w3.endSec === Math.floor(new Date(2026, 10, 18, 14, 0, 0).getTime() / 1000));
  const w4 = jhzWindow(new Date(2026, 10, 18, 23, 30, 0).getTime());
  ck('23:30 未开启且指向次日 14:00', w4.open === false && w4.endSec === Math.floor(new Date(2026, 10, 19, 14, 0, 0).getTime() / 1000));
  const w5 = jhzWindow(new Date(2026, 10, 18, 14, 0, 0).getTime());
  ck('14:00 已关闭（左闭右开）', w5.open === false);
  const body = jhzPayload(inWindow.getTime());
  ck('载荷 intValue=1 且 strValue 为秒级字符串', body.intValue === 1 && /^[0-9]+$/.test(body.strValue) && Number(body.strValue) === w1.endSec);

  // ---- 990 符文属性统计 ----
  const one = attrStatOfRune('IFW010101011', 1);
  ck('单件符文 1 级三键', one.length === 3 && one[0].key === 'liLiangRate');
  ck('单件符文数值 0.005', Math.abs(one[0].value - 0.005) < 1e-9);
  ck('等级 0 无加成', attrStatOfRune('IFW010101011', 0).length === 0);
  ck('未知符文无加成', attrStatOfRune('no-such-rune', 5).length === 0);
  const lv2 = attrStatOfRune('IFW010101011', 2);
  ck('2 级数值更大', lv2.length === 3 && lv2[0].value > one[0].value);
  const p = fakePlayer('p-attr', { fuwen: { runes: { IFW010101011: { lv: 1, jieji: 0, qi: 1 } } } });
  const st = attrStatPayload(p);
  ck('载荷三行', st.attrs.length === 3);
  ck('attrName 与配置键一致', st.attrs.map((a) => a.attrName).join(';') === 'liLiangRate;defenseRate;hpRate');
  ck('attrNum 是数值字符串', st.attrs.every((a) => /^-?[0-9]+(\.[0-9]+)?$/.test(a.attrNum)));
  ck('attrNum 0.005 不出现科学计数', st.attrs[0].attrNum === '0.005');
  const empty = attrStatPayload(fakePlayer('p-empty'));
  ck('无符文时仍给 1 行', empty.attrs.length === 1 && empty.attrs[0].attrNum === '0');
  ck('verNum 恒 0', st.verNum === 0 && empty.verNum === 0);
  // Batch27E BG-010：990 只算已启用（qi==1）符文，两件都须启用才归并
  const p2 = fakePlayer('p-attr2', { fuwen: { runes: { IFW010101011: { lv: 1, qi: 1 }, IFW010101012: { lv: 1, qi: 1 } } } });
  const st2 = attrStatPayload(p2);
  ck('两件符文按 key 归并', st2.attrs.length === 3 && Number(st2.attrs[0].attrNum) > Number(st.attrs[0].attrNum));

  const pass = checks.filter(([, v]) => v).length;
  for (const [n, v] of checks) console.log((v ? '  ok ' : 'FAIL ') + n);
  console.log('unit ' + pass + '/' + checks.length);
  console.log((pass === checks.length ? 'PASS' : 'FAIL') + ' starstat-unit');
  process.exit(pass === checks.length ? 0 : 1);
}

const root = protobuf.loadSync(DIR + 'gamepb.proto');
const msgmap = JSON.parse(readFileSync(DIR + 'msgmap.json', 'utf8'));
const world = JSON.parse(readFileSync(WORLD, 'utf8'));
const hero = world.players.find((p) => p.accountId === 'test1');
if (!hero) { console.log('FAIL starstat (missing test1 in ' + WORLD + ')'); process.exit(1); }

const frame = (id, uuid, body) => {
  const b = Buffer.alloc(8 + body.length);
  b.writeInt16LE(body.length + 6, 0); b.writeInt16LE(3, 2); b.writeInt16LE(id, 4); b.writeInt16LE(uuid, 6);
  Buffer.from(body).copy(b, 8); return b;
};
const enc = (id, o) => { const n = msgmap.req[String(id)]; if (!n || o === null) return Buffer.alloc(0); const t = root.lookupType(n); return Buffer.from(t.encode(t.fromObject(o)).finish()); };
const dec = (id, buf) => { const n = msgmap.resp[String(id)]; if (!n) return null; const t = root.lookupType(n); return t.toObject(t.decode(buf), { longs: Number, defaults: false }); };
const WATCH = new Set([1, 3, 4, 71, 990, 1461, 20]);
function client() {
  const ws = new WebSocket('ws://' + HOST + ':' + PORT);
  let seq = 2600; let netError = false;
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

const a = client();
await a.opened;
if (a.netError()) { console.log('FAIL starstat (ws connect error ' + HOST + ':' + PORT + ')'); process.exit(1); }
const checks = [];
const ck = (n, v) => checks.push([n, !!v]);
const uLogin = await a.send(1, { accId: 'test1' });
const auth = await waitF(() => a.got.find((f) => f.id === 1 && f.uuid === uLogin));
ck('登录 test1', auth?.code === 0);
if (auth?.code !== 0) { console.log('FAIL starstat login'); process.exit(1); }
await a.send(3, { str: hero.id });
ck('进入角色', !!(await waitF(() => a.got.find((f) => f.id === 3))));

// ---- 1461：登录补推 + 请求回包 ----
const push1461 = await waitF(() => a.got.find((f) => f.id === 1461 && f.uuid === 0 && f.d), 5000);
if (TABLE === 'hot') {
  ck('登录补推 S2C_1461', !!push1461);
  ck('1461 intValue 0/1', !!push1461 && (Number(push1461.d?.intValue) === 0 || Number(push1461.d?.intValue) === 1));
  ck('1461 strValue 秒级数字串', !!push1461 && /^[0-9]{9,}$/.test(String(push1461.d?.strValue)));
  const end = Number(push1461?.d?.strValue ?? 0);
  const nowSec = Math.floor(Date.now() / 1000);
  ck('1461 结束时间在未来 24h 内', end > nowSec - 60 && end < nowSec + 86400 * 2);
  a.clear();
  const u1461 = await a.send(1461, null);
  const ack1461 = await waitF(() => a.got.find((f) => f.id === 1461 && f.uuid === u1461 && f.d));
  ck('1461 请求 code=0', ack1461?.code === 0);
  ck('1461 intValue 与补推一致', Number(ack1461?.d?.intValue) === Number(push1461?.d?.intValue));
} else {
  ck('旧表无 1461 登录补推', !a.got.some((f) => f.id === 1461 && f.uuid === 0));
  const u1461 = await a.send(1461, null);
  const ack1461 = await waitF(() => a.got.find((f) => f.id === 1461 && f.uuid === u1461));
  ck('旧表 1461 空 ack code=0 无 body', ack1461?.code === 0 && !ack1461?.d);
}

// ---- 990：属性统计 ----
a.clear();
const u990 = await a.send(990, null);
if (TABLE === 'hot') {
  const ack990 = await waitF(() => a.got.find((f) => f.id === 990 && f.uuid === u990 && f.d));
  ck('990 code=0', ack990?.code === 0);
  const attrs = ack990?.d?.attrs ?? [];
  ck('990 attrs >=1 行', attrs.length >= 1);
  ck('990 attrName/attrNum 均为字符串', attrs.every((x) => typeof x.attrName === 'string' && typeof x.attrNum === 'string'));
  ck('990 attrNum 可 parseFloat', attrs.every((x) => Number.isFinite(parseFloat(x.attrNum))));
  ck('990 verNum 是数字', Number.isFinite(Number(ack990?.d?.verNum)));
} else {
  const ack990 = await waitF(() => a.got.find((f) => f.id === 990 && f.uuid === u990));
  ck('990 旧表空 ack code=0 无 body', ack990?.code === 0 && !ack990?.d);
}

// ---- 71：装备升星（找一件背包/身上的装备；幂等：先按当前星级分支） ----
const equipIds = new Set(readRows('EquipsData').filter((r) => r.tempId).map((r) => String(r.tempId)));
const equips = (hero.items ?? []).filter((it) => equipIds.has(String(it.tempId)));
const pick = equips.find((it) => (it.star ?? 0) < 5) ?? equips[0];
if (TABLE === 'hot') {
  ck('fixture 里有可用装备', !!pick);
  if (pick) {
    a.clear();
    const u71 = await a.send(71, { strValue: String(pick.uuid), intValue: 0 });
    const ack71 = await waitF(() => a.got.find((f) => f.id === 71 && f.uuid === u71 && f.d));
    ck('71 有回包', !!ack71);
    const star = Number(ack71?.d?.it1 ?? -1);
    const prog = Number(ack71?.d?.it2 ?? -1);
    ck('71 it1 在 0..5', star >= 0 && star <= 5);
    ck('71 it2 在 0..9', prog >= 0 && prog <= 9);
    if (ack71?.code === 0) {
      const expect = Number(pick.starProgress ?? 0) >= 9 ? 0 : Number(pick.starProgress ?? 0) + 1;
      const expectStar = Number(pick.starProgress ?? 0) >= 9 ? Number(pick.star ?? 0) + 1 : Number(pick.star ?? 0);
      ck('71 成功后星级/进度按表推进', star === expectStar && prog === expect);
    } else {
      ck('71 失败码 -1', ack71?.code === -1);
    }
    a.clear();
    const uBad = await a.send(71, { strValue: 'no-such-equip', intValue: 0 });
    const ackBad = await waitF(() => a.got.find((f) => f.id === 71 && f.uuid === uBad));
    ck('71 未知 uuid code=-1', ackBad?.code === -1);
  }
} else {
  const u71 = await a.send(71, { strValue: 'x', intValue: 0 });
  const ack71 = await waitF(() => a.got.find((f) => f.id === 71 && f.uuid === u71));
  ck('71 旧表空 ack code=0 无 body', ack71?.code === 0 && !ack71?.d);
}

const pass = checks.filter(([, v]) => v).length;
for (const [n, v] of checks) console.log((v ? 'ok   ' : 'FAIL ') + n);
console.log('e2e ' + pass + '/' + checks.length);
console.log((pass === checks.length ? 'PASS' : 'FAIL') + ' starstat ' + TABLE);
a.ws.close();
await sleep(50);
process.exit(pass === checks.length ? 0 : 1);
