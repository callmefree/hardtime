// tools/check-zhanlu.mjs — 第 137 轮：ZhanLu「圣主」整族（1261/1262/1263/1264/1265/1267/1268/1269/1271/1272）验证（只读、可复跑）
// 用法：
//   node tools/check-zhanlu.mjs --unit
//   TABLE=hot PORT=9106 WORLD_FILE=/workspace/.tmp/.../world.json node tools/check-zhanlu.mjs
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
  const U = await import('../server/src/modules/skill_talent/zhanlu.ts');
  const checks = [];
  const ck = (n, c) => checks.push([n, !!c]);

  const fake = {
    id: 'p1', accountId: 'acc1', name: '测试', lv: 61, race: 1, vocation: 1, sex: 0,
    hp: 100, mp: 100, gold: 1000, money: 100000, skills: [], items: [],
  };
  const low = { ...fake, id: 'p2', lv: 50, gold: 10, money: 10 };

  const ids = U.zlHunIds();
  ck('8 系战魂', ids.length === 8);
  ck('首系 hl_001', ids[0] === 'hl_001');
  ck('末系 hl_008', ids[7] === 'hl_008');
  ck('8 系互不相同', new Set(ids).size === 8);
  const tids = U.zlSkillTids();
  ck('17 个圣技 tid', tids.length === 17);
  ck('首 tid 12001', tids[0] === '12001');
  const jn = U.zlJiNianRows();
  ck('纪念 34 行', jn.length === 34);
  ck('纪念桶 0/0 = 20 行', jn.filter((r) => r.mainType === 0 && r.subType === 0).length === 20);
  ck('纪念桶 0/1 = 6 行', jn.filter((r) => r.mainType === 0 && r.subType === 1).length === 6);
  ck('纪念桶 1/0 = 8 行', jn.filter((r) => r.mainType === 1 && r.subType === 0).length === 8);

  const st = U.zlStateOf(fake);
  ck('默认 8 系台账', Object.keys(st.huns).length === 8);
  ck('默认圣器 0 级', st.wuHun.lv === 0);
  ck('默认圣技全 1 级', tids.every((t) => st.skills[t] === 1));
  ck('默认技能栏 3 槽', st.slots.length === 3);

  const pay = U.zlPayload(fake);
  ck('zhanHunList 恰好 8 项', pay.zhanHunList.length === 8);
  ck('zhanHunList 顺序对齐表序', pay.zhanHunList.every((r, i) => r.zhanHunId === ids[i]));
  ck('wuHunId = sq_001', pay.wuHun.wuHunId === 'sq_001');
  ck('wuHunLv 在 0..100', pay.wuHun.wuHunLv >= 0 && pay.wuHun.wuHunLv <= 100);
  ck('zhSkillList 3 行且 index 0..2', pay.zhSkillList.length === 3 && pay.zhSkillList.every((r, i) => r.index === i));
  ck('skillId 是 tid 字符串', pay.zhSkillList.every((r) => typeof r.skillId === 'string' && tids.includes(r.skillId)));

  const info = U.zlInfoPayload(fake);
  ck('1261 两组属性', info.attrs.length === 2 && info.attrs[0].type === 1 && info.attrs[1].type === 2);
  ck('1261 基础属性 >= 3 行', info.attrs[0].attrs.length >= 3);
  ck('1261 高级属性 >= 1 行', info.attrs[1].attrs.length >= 1);
  ck('1261 attrNum 全是数字串', info.attrs.every((g) => g.attrs.every((a) => Number.isFinite(Number(a.attrNum)))));
  ck('1261 白名单里没有坏名字', info.attrs[0].attrs.every((a) => ['naiLiVal', 'hpVal', 'defenseVal', 'attackStrenVal', 'magicStrenVal'].includes(a.attrName)));

  const sj = U.zlSjListPayload(fake);
  ck('1265 list 34 行', sj.list.length === 34);
  ck('1265 id 是数字字符串', sj.list.every((r) => /^[0-9]+$/.test(r.id)));
  ck('1265 status 只 0/1/2', sj.list.every((r) => [0, 1, 2].includes(r.status)));
  const cardsj = U.zlLoginCardsj(fake);
  ck('登录 sjList uuid 与 1265 id 同源', cardsj.length === 34 && cardsj[0].uuid === sj.list[0].id);

  const si = U.zlSkillInfoPayload(fake);
  ck('1269 17 行且等级 1', si.skillList.length === 17 && si.skillList.every((r) => r.intValue === 1 && typeof r.strValue === 'string'));
  const slots = U.zlSkillSlotsPayload(fake);
  ck('1268 回包 3 行按 index 升序', slots.zhSkillList.length === 3 && slots.zhSkillList[0].index === 0 && slots.zhSkillList[2].index === 2);

  fake.items = [
    { tempId: 'I0030044', count: 500 },
    { tempId: 'I0030046', count: 500 },
    { tempId: 'I0030047', count: 500 },
    { tempId: 'I0030048', count: 500 },
  ];
  const itemN = (id) => (fake.items.find((x) => x.tempId === id)?.count ?? 0);
  const wh1 = U.zlWuHunUp(fake);
  ck('1262 扣材料 I0030047 x5', itemN('I0030047') === 495);
  ck('1262 圣器升级成立', wh1.ok === true && wh1.it === 1);
  ck('1262 扣绑金 1000', fake.money === 100000 - 1000);
  ck('1262 低等级被拒', U.zlWuHunUp({ ...low, zhanlu: {} }).reason === 'level');

  const h1 = U.zlHunUp(fake, 'hl_001');
  ck('1263 扣材料 I0030044 x10', itemN('I0030044') === 490);
  ck('1263 战魂升级成立', h1.ok === true && h1.lv === 1 && h1.star === 0);
  ck('1263 扣绑金 200', fake.money === 100000 - 1000 - 200);
  ck('1263 星级不变', h1.star === 0);
  ck('1263 非法 id 被拒', U.zlHunUp(fake, 'hl_999').reason === 'bad-id');
  const s1 = U.zlHunStarUp(fake, 'hl_001');
  ck('1264 扣材料 I0030046 x20', itemN('I0030046') === 480);
  ck('1264 升星成立', s1.ok === true && s1.star === 1 && s1.lv === 1);
  ck('1264 扣绑金 1000', fake.money === 100000 - 1000 - 200 - 1000);
  ck('1264 低等级升星被拒', U.zlHunStarUp({ ...low, zhanlu: {} }, 'hl_001').reason === 'level');

  const su = U.zlSkillUp(fake, '12001');
  ck('1267 扣材料 I0030048 x20', itemN('I0030048') === 480);
  ck('1267 圣技升级 1→2', su.ok === true && su.it === 2);
  U.zlSkillUp(fake, '12001'); U.zlSkillUp(fake, '12001'); U.zlSkillUp(fake, '12001');
  const capped = U.zlSkillUp(fake, '12001');
  ck('1267 顶 5 级后回失败', capped.ok === false && capped.reason === 'max');
  ck('1267 失败时 it 不是 6', capped.it === 5);
  ck('1267 非法 tid 被拒', U.zlSkillUp(fake, '99999').reason === 'bad-tid');

  ck('1268 装配生效', U.zlSkillWear(fake, '12005', 2).ok === true && U.zlStateOf(fake).slots[2] === '12005');
  ck('1268 越界槽位被拒', U.zlSkillWear(fake, '12005', 3).ok === false);
  ck('1268 非法 tid 被拒', U.zlSkillWear(fake, 'zzz', 0).ok === false);

  // 纪念领取：先把 8 系各推 5 级（合计 40）点亮首行
  for (const id of ids) for (let i = 0; i < 5; i++) U.zlHunUp(fake, id);
  const pr = U.zlProgress(fake);
  const sumLv = ids.reduce((n, id) => n + (U.zlStateOf(fake).huns?.[id]?.lv ?? 0), 0);
  ck('累计铸灵等级 == 8 系等级之和', pr.hunLv === sumLv && pr.hunLv >= 40);
  const claim = U.zlClaim(fake, 0, 0);
  ck('1271 首行可领', claim.ok === true && claim.rowId === '1');
  ck('1271 奖励可解析', U.zlRewards('1').length === 1 && U.zlRewards('1')[0].id === '10004');
  const again = U.zlClaim(fake, 0, 0);
  ck('1271 再领 40 档被拒', again.ok === false && again.reason === 'none-claimable');
  const sj2 = U.zlSjListPayload(fake);
  ck('1271 领取后 status=2', sj2.list.find((r) => r.id === '1').status === 2);
  ck('1271 非法桶被拒', U.zlClaim(fake, 9, 9).ok === false);

  ck('1272 圣器等级不足被拒', U.zlShengHua({ ...low, zhanlu: {} }).reason === 'need-wuhun-lv');
  // 升华门槛 = 圣器 10 级：先把圣器推到 10 级
  while ((U.zlStateOf(fake).wuHun?.lv ?? 0) < 10) U.zlWuHunUp(fake);
  const sh = U.zlShengHua(fake);
  ck('1272 升华成立', sh.ok === true && sh.it === 1);
  ck('1272 上限 10', U.ZL_MAX_SHENGHUA === 10);

  const pass = checks.filter(([, v]) => v).length;
  for (const [n, v] of checks) console.log((v ? '  ok ' : 'FAIL ') + n);
  console.log('unit ' + pass + '/' + checks.length);
  console.log(pass === checks.length ? 'PASS zhanlu-unit' : 'FAIL zhanlu-unit');
  process.exit(pass === checks.length ? 0 : 1);
}

const root = protobuf.loadSync(DIR + 'gamepb.proto');
const msgmap = JSON.parse(readFileSync(DIR + 'msgmap.json', 'utf8'));
const world = JSON.parse(readFileSync(WORLD, 'utf8'));
const hero = world.players.find((p) => p.accountId === 'test1');
if (!hero) { console.log('FAIL zhanlu (missing test1 in ' + WORLD + ')'); process.exit(1); }

const heroLv = Number(hero.lv ?? 0);
const savedHuns = (hero.zhanlu && hero.zhanlu.huns) || {};
const savedHunLv = Object.values(savedHuns).reduce((n, r) => n + Number(r.lv ?? 0), 0);
const savedSkillLv = Number(((hero.zhanlu && hero.zhanlu.skills) || {})['12001'] ?? 1);
const savedWhLv = Number(((hero.zhanlu && hero.zhanlu.wuHun) || {}).lv ?? 0);

const frame = (id, uuid, body) => {
  const b = Buffer.alloc(8 + body.length);
  b.writeInt16LE(body.length + 6, 0); b.writeInt16LE(3, 2); b.writeInt16LE(id, 4); b.writeInt16LE(uuid, 6);
  Buffer.from(body).copy(b, 8); return b;
};
const enc = (id, o) => { const n = msgmap.req[String(id)]; if (!n || o === null) return Buffer.alloc(0); const t = root.lookupType(n); return Buffer.from(t.encode(t.fromObject(o)).finish()); };
const dec = (id, buf) => { const n = msgmap.resp[String(id)]; if (!n) return null; const t = root.lookupType(n); return t.toObject(t.decode(buf), { longs: Number, defaults: false }); };
const WATCH = new Set([1, 2, 3, 4, 1261, 1262, 1263, 1264, 1265, 1267, 1268, 1269, 1270, 1271, 1272]);

function client() {
  const ws = new WebSocket('ws://' + HOST + ':' + PORT);
  let seq = 3300; let netError = false;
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
const waitF = async (fn, ms = 3000) => {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) { const r = fn(); if (r) return r; await sleep(40); }
  return null;
};
const resp = (c, id, uuid) => c.got.find((f) => f.id === id && f.uuid === uuid && f.code === 0);
const anyOf = (c, id) => c.got.find((f) => f.id === id);

const a = client();
await a.opened;
if (a.netError()) { console.log('FAIL zhanlu (ws connect error ' + HOST + ':' + PORT + ')'); process.exit(1); }
const checks = [];
const ck = (n, v) => checks.push([n, !!v]);

await a.send(1, { accId: 'test1' });
await a.send(3, { str: hero.id });
await waitF(() => a.got.length > 0);
await sleep(250);

// 登录载荷：S2C_4 里必须带 zhanluData(tag56) 与 sjList(tag57)
const ext = await waitF(() => a.got.find((f) => f.id === 4), 4000);
const zd = ext?.d?.zhanluData ?? null;
ck('登录 S2C_4 带 zhanluData', !!zd);
ck('登录 zhanHunList 恰好 8 项', (zd?.zhanHunList ?? []).length === 8);
ck('登录 wuHunId = sq_001', String(zd?.wuHun?.wuHunId ?? '') === 'sq_001');
ck('登录 zhSkillList 非空', (zd?.zhSkillList ?? []).length === 3);
ck('登录 sjList 34 行', (ext?.d?.sjList ?? []).length === 34);

// 1261 属性总览
a.clear(); let u = await a.send(1261, null); let f = await waitF(() => resp(a, 1261, u));
const groups = f?.d?.attrs ?? [];
ck('1261 code=0', !!f);
ck('1261 两组属性', groups.length === 2);
ck('1261 基础属性 >= 3 行', (groups[0]?.attrs ?? []).length >= 3);
ck('1261 高级属性 >= 1 行', (groups[1]?.attrs ?? []).length >= 1);
ck('1261 attrNum 数字串', groups.every((g) => (g.attrs ?? []).every((x) => Number.isFinite(Number(x.attrNum)))));

// 1269 圣技列表
a.clear(); u = await a.send(1269, null); f = await waitF(() => resp(a, 1269, u));
const skillRows = f?.d?.skillList ?? [];
ck('1269 code=0', !!f);
ck('1269 17 行', skillRows.length === 17);
ck('1269 等级在 1..5', skillRows.every((r) => Number(r.intValue) >= 1 && Number(r.intValue) <= 5));
ck('1269 strValue 是 tid', skillRows.every((r) => /^120[0-9]{2}$/.test(String(r.strValue))));

// 1268 装配到第 3 槽
a.clear(); u = await a.send(1268, { intValue: 2, strValue: '12005' }); f = await waitF(() => resp(a, 1268, u));
const bar = f?.d?.zhSkillList ?? [];
ck('1268 code=0', !!f);
ck('1268 回包 3 槽', bar.length === 3);
ck('1268 槽位 index 升序', bar.length === 3 && bar[0].index === 0 && bar[1].index === 1 && bar[2].index === 2);
ck('1268 第 3 槽 = 12005', String(bar[2]?.skillId ?? '') === '12005');
a.clear(); u = await a.send(1268, { intValue: 5, strValue: '12005' });
const badSlot = await waitF(() => a.got.find((x) => x.id === 1268 && x.uuid === u));
ck('1268 越界槽位 code!=0', !!badSlot && badSlot.code !== 0);

// 1265 纪念列表（handler 在 req 表里，客户端不主动发，这里显式打一发）
a.clear(); u = await a.send(1265, { str: '' }); f = await waitF(() => resp(a, 1265, u));
ck('1265 code=0', !!f);
ck('1265 34 行', (f?.d?.list ?? []).length === 34);
ck('1265 status 只 0/1/2', (f?.d?.list ?? []).every((r) => [0, 1, 2].includes(Number(r.status))));

// 20U：圣珠材料真扣 → 探针先通过 GM 补齐材料（不删原断言）
for (const tid of ['I0030044', 'I0030046', 'I0030047', 'I0030048']) {
  await a.send(9, { str: `additem,${tid},200` });
}
await sleep(100);

// 1262 圣器升级（门槛 p.lv > 55）
a.clear(); u = await a.send(1262, null);
const whAck = await waitF(() => a.got.find((x) => x.id === 1262 && x.uuid === u));
if (heroLv > 55) {
  ck('1262 code=0', !!whAck && whAck.code === 0);
  ck('1262 it = 圣器等级 +1', Number(whAck?.d?.it ?? -1) === savedWhLv + 1);
  ck('1262 成功后推 1270', !!anyOf(a, 1270));
} else {
  ck('1262 低等级按门槛拒绝', !!whAck && whAck.code !== 0);
}

// 1263 / 1264 战魂升级升星（门槛 p.lv > 60）
a.clear(); u = await a.send(1263, { str: 'hl_001' });
const upAck = await waitF(() => a.got.find((x) => x.id === 1263 && x.uuid === u));
a.clear(); u = await a.send(1264, { str: 'hl_001' });
const starAck = await waitF(() => a.got.find((x) => x.id === 1264 && x.uuid === u));
if (heroLv > 60) {
  ck('1263 code=0', !!upAck && upAck.code === 0);
  ck('1263 两轴都给了（intValue/intValue2）', upAck?.d?.intValue !== undefined && upAck?.d?.intValue2 !== undefined);
  ck('1263 intValue = 等级 +1', Number(upAck?.d?.intValue ?? -1) === Number(savedHuns.hl_001?.lv ?? 0) + 1);
  ck('1264 code=0', !!starAck && starAck.code === 0);
  ck('1264 星级 +1', Number(starAck?.d?.intValue2 ?? -1) === Number(savedHuns.hl_001?.star ?? 0) + 1);
} else {
  ck('1263 低等级按门槛拒绝', !!upAck && upAck.code !== 0);
  ck('1264 低等级按门槛拒绝', !!starAck && starAck.code !== 0);
}
a.clear(); u = await a.send(1263, { str: 'hl_999' });
const badHun = await waitF(() => a.got.find((x) => x.id === 1263 && x.uuid === u));
ck('1263 非法战魂 id code!=0', !!badHun && badHun.code !== 0);

// 1267 圣技升级（顶 5 级必须回非 0，且绝不给 it>5）
a.clear(); u = await a.send(1267, { str: '12001' });
const skAck = await waitF(() => a.got.find((x) => x.id === 1267 && x.uuid === u));
if (savedSkillLv >= 5) {
  ck('1267 满级回 code!=0', !!skAck && skAck.code !== 0);
} else {
  ck('1267 code=0', !!skAck && skAck.code === 0);
  ck('1267 it = 等级 +1', Number(skAck?.d?.it ?? -1) === savedSkillLv + 1);
}
ck('1267 it 永远 <= 5', !skAck?.d?.it || Number(skAck.d.it) <= 5);

// 1271 纪念领取：只有累计铸灵等级 >= 40 才可能成功
a.clear(); u = await a.send(1271, { it1: 0, it2: 0 });
const claimAck = await waitF(() => a.got.find((x) => x.id === 1271 && x.uuid === u));
ck('1271 有回包', !!claimAck);
ck('1271 回包带 34 行', (claimAck?.d?.list ?? []).length === 34);
if (savedHunLv >= 40) {
  ck('1271 累计 40 级可领（或已领过）', claimAck?.code === 0 || (claimAck?.d?.list ?? []).find((r) => r.id === '1')?.status === 2);
} else {
  ck('1271 未达成时拒绝', claimAck?.code !== 0);
}

// 1272 升华（协议级模拟：本地缺 shengZhuShengHuaData，面板 UI 不可达）
a.clear(); u = await a.send(1272, null);
const shAck = await waitF(() => a.got.find((x) => x.id === 1272 && x.uuid === u));
ck('1272 有回包', !!shAck);
if (savedWhLv >= 10) {
  ck('1272 it <= 10', Number(shAck?.d?.it ?? 0) <= 10);
}

const pass = checks.filter(([, v]) => v).length;
for (const [n, v] of checks) console.log((v ? '  ok ' : 'FAIL ') + n);
console.log('e2e ' + pass + '/' + checks.length);
console.log(pass === checks.length ? 'PASS zhanlu' : 'FAIL zhanlu');
try { a.ws.close(); } catch (e) { /* ignore */ }
process.exit(pass === checks.length ? 0 : 1);
