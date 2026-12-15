// tools/check-dashiguan.mjs —— 第 150 轮探针；第 20N 轮按「真实捐献 + 扣减升级 + 同服共享」重写。
//
// 现场：v01 玩家「白菜」连点 C2S_481 ×116 全部 ok=1（服务端每帧都升一级、贡献度还被加上去）⇒ 可以无限点。
// 口径（证据链见 server/src/modules/activity/dashiguan.ts 头注释）：
//   · 481 type=0 = 点贡献道具：扣 1 个 DaShiGuanItemData 道具，+contribution；
//   · 481 type=1 = 快捷升级：domate >= MaoXianShengWangData 当前 lv 行 need 才升，升级**扣掉** need，上限 300；
//   · 482 type2 行（冒险团声望）= 同服共享（world.embassy），官服样本形状 playerId 空 / vocation 0；
//   · 482 type3 行（英雄名望）= 角色级 p.dashiguanHero。
//
// 用法：node tools/check-dashiguan.mjs --unit                  # 纯函数口径（不需要起服）
//       PORT=9106 WORLD_FILE=/workspace/.tmp/20n/world.json node tools/check-dashiguan.mjs   # 端到端
import WebSocket from 'ws';
import protobuf from 'protobufjs';
import { readFileSync } from 'node:fs';

const UNIT = process.argv.includes('--unit');
const m = await import('../server/src/modules/activity/dashiguan.ts');

if (UNIT) {
  const checks = [];
  const ck = (n, c) => checks.push([n, !!c]);
  // 门槛表 = 客户端 getShengWangData 同源：tab0 MaoXian / tab1 Hero（不是 DaShiGuanUpLvData）
  const rows0 = m.dgLvRows(2, '1');
  ck('冒险 lv0..300 共 301 行', rows0.length === 301 && rows0[0].lv === 0 && rows0[300].lv === 300);
  ck('冒险 lv0/lv1 need = 2/20', rows0[0].need === 2 && rows0[1].need === 20);
  ck('冒险 lv116 need = 62916（截图值）', m.dgNeedAt(2, '1', 116) === 62916);
  ck('lv116 ≠ DaShiGuanUpLvData 的 44940', m.dgNeedAt(2, '1', 116) !== 44940);
  ck('英雄 lv0 need = 16000（HeroShengWangData）', m.dgNeedAt(3, '1', 0) === 16000);
  ck('上限 300', m.dgMaxLv(2, '1') === 300 && m.dgMaxLv(3, '1') === 300);
  ck('贡献道具 I0100001=1 / I0100003=5', m.dgItemContribution('I0100001', 0) === 1 && m.dgItemContribution('I0100003', 0) === 5);
  ck('非贡献道具 = 0', m.dgItemContribution('MISS', 0) === 0 && m.dgItemContribution('I0050001', 0) === 0);
  // 同服共享台账懒建
  const shared = {};
  ck('共享台账懒建 0/0', m.dgState(shared, 0).lv === 0 && m.dgState(shared, 0).domate === 0);
  ck('共享台账同对象', m.dgState(shared, 0) === m.dgState(shared, 0));
  // 捐献：只加贡献度
  const st = m.dgState(shared, 0);
  ck('捐献 I0100001 +1', m.dgDonate(st, 0, 'I0100001') === 1 && st.domate === 1 && st.lv === 0);
  ck('非法道具不加分', m.dgDonate(st, 0, 'MISS') === 0 && st.domate === 1);
  // 升级门槛/扣减：不再自给自足
  ck('贡献 1 < need 2 拒绝（need）', m.dgUpgrade(st, 0, '1', 2).reason === 'need' && st.lv === 0);
  ck('捐献 I0100001 到 2', m.dgDonate(st, 0, 'I0100001') === 1 && st.domate === 2);
  ck('达线升级 ok', m.dgUpgrade(st, 0, '1', 2).ok === true && st.lv === 1);
  ck('升级扣掉 need（domate=0，不是 +need）', st.domate === 0);
  ck('升级后立刻再升被拒（旧码可无限点）', m.dgUpgrade(st, 0, '1', 2).reason === 'need' && st.lv === 1);
  ck('满级 300 拒绝 max', m.dgUpgrade({ lv: 300, domate: 1e9 }, 0, '1', 2).reason === 'max');
  ck('非法 id 拒绝 bad', m.dgUpgrade({ lv: 0, domate: 1e9 }, 0, '9', 2).reason === 'bad');
  // 482 形状：type2 官服形状 + 共享值；type3 角色级
  const fake = { id: 'p1', vocation: 1, dashiguanHero: { '0': { lv: 5, domate: 7 } } };
  const list = m.dgMingWangList(fake, { '0': { lv: 2, domate: 3 } }).mingwang;
  const self1 = list.find((r) => r.type === 2 && r.id === '1');
  const hero1 = list.find((r) => r.type === 3 && r.id === '1');
  ck('482 行数 4（type3 x2 + type2 x2）', list.length === 4 && list[0].type === 3);
  ck('482 type2 官服形状（playerId 空/vocation 0）', self1.playerId === '' && self1.vocation === 0);
  ck('482 type2 用同服共享值', self1.lv === 2 && self1.domate === 3);
  ck('482 type3 用角色级英雄名望', hero1.playerId === 'p1' && hero1.vocation === 1 && hero1.lv === 5 && hero1.domate === 7);
  let n = 0;
  for (const [k, v] of checks) { n += v ? 1 : 0; console.log((v ? '  ok ' : 'FAIL ') + k); }
  console.log('unit ' + n + '/' + checks.length);
  console.log(n === checks.length ? 'PASS dashiguan-unit' : 'FAIL dashiguan-unit');
  process.exit(n === checks.length ? 0 : 1);
}

const PORT = Number(process.env.PORT ?? 9106);
const HOST = process.env.HOST ?? '127.0.0.1';
const WORLD = process.env.WORLD_FILE ?? 'server/data/world.json';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const root = protobuf.loadSync('proto/hot/gamepb.proto');
const msgmap = JSON.parse(readFileSync('proto/hot/msgmap.json', 'utf8'));
const world0 = JSON.parse(readFileSync(WORLD, 'utf8'));
const hero = world0.players.find((p) => p.accountId === 'test1');
const frame = (id, uuid, body) => {
  const b = Buffer.alloc(8 + body.length);
  b.writeInt16LE(body.length + 6, 0); b.writeInt16LE(3, 2); b.writeInt16LE(id, 4); b.writeInt16LE(uuid, 6);
  Buffer.from(body).copy(b, 8); return b;
};
const enc = (id, o) => { const n = msgmap.req[String(id)]; if (!n || o === null) return Buffer.alloc(0); const t = root.lookupType(n); return Buffer.from(t.encode(t.fromObject(o)).finish()); };
const dec = (id, buf) => { const n = msgmap.resp[String(id)]; if (!n) return null; const t = root.lookupType(n); return t.toObject(t.decode(buf), { longs: Number, defaults: false }); };
const WATCH = new Set([3, 11, 20, 33, 481, 482, 483]);

const c = { ws: new WebSocket('ws://' + HOST + ':' + PORT), seq: 15000, got: [], netError: false };
await new Promise((resolve) => { c.ws.on('open', resolve); c.ws.on('error', () => { c.netError = true; resolve(); }); });
if (c.netError) { console.log('FAIL dashiguan (ws connect ' + HOST + ':' + PORT + ')'); process.exit(1); }
c.ws.on('message', (raw) => {
  const b = Buffer.from(raw); const id = b.readUInt16LE(6);
  if (!WATCH.has(id)) return;
  let d = null; try { d = b.length > 14 ? dec(id, b.subarray(14)) : null; } catch { d = null; }
  c.got.push({ id, uuid: b.readUInt16LE(8), code: b.readInt32LE(10), bodyLen: b.length - 14, d, hex: b.toString('hex') });
});
const send = async (id, o) => { const u = c.seq++; c.ws.send(frame(id, u, enc(id, o))); return u; };
const waitF = async (fn, ms = 5000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { const r = fn(); if (r) return r; await sleep(40); } return null; };
const resp = async (id, u) => waitF(() => c.got.find((f) => f.id === id && f.uuid === u));
const checks = [];
const ck = (n, v) => checks.push([n, !!v]);
const readWorld = () => JSON.parse(readFileSync(WORLD, 'utf8'));
const sharedOf = (w) => (w.embassy && w.embassy['0']) || { lv: 0, domate: 0 };
const countOf = (w, tempId) => (w.players.find((p) => p.id === hero.id)?.items || []).filter((i) => i.tempId === tempId).reduce((s, i) => s + i.count, 0);

await send(1, { accId: 'test1' });
const ul = await send(3, { str: hero.id });
const rLogin = await resp(3, ul);
ck('登录成功', !!rLogin && rLogin.code === 0);
// 20T：登录 S2C_3 的 net_maxHp(18) 是升级前基线（含旧名望加成），升级后拿它算增量。
const loginAttrs = new Map((rLogin?.d?.attrs || []).map((a) => [Number(a.key), String(a.value)]));
const beforeHp = Number(loginAttrs.get(18));
c.got.length = 0;

const base = sharedOf(readWorld());
const need0 = m.dgNeedAt(2, '1', base.lv);

// 482：type2 官服形状 + 当前共享值
const u482a = await send(482, null);
const r482a = await resp(482, u482a);
ck('482 有回帧 code=0', !!r482a && r482a.code === 0);
const list = r482a?.d?.mingwang || [];
ck('482 四行 type3x2 + type2x2', list.length === 4 && list.filter((x) => x.type === 3).length === 2 && list.filter((x) => x.type === 2).length === 2);
const self1 = list.find((x) => x.type === 2 && x.id === '1');
ck('482 type2 官服形状（playerId 空 / vocation 0）', !!self1 && String(self1.playerId || '') === '' && Number(self1.vocation || 0) === 0);
ck('482 type2 lv/domate = 同服共享台账', !!self1 && Number(self1.lv) === Number(base.lv) && Number(self1.domate) === Number(base.domate));

// 481 type=1：贡献度不足必须拒绝
if (Number(base.domate) < need0) {
  const u1 = await send(481, { id: '1', type: 1, ItemId: null, verNum: 0 });
  const r1 = await resp(481, u1);
  ck('贡献度不足升级被拒（code!=0，不再白升）', !!r1 && r1.code !== 0 && Number(r1.d?.lv) === Number(base.lv));
}

// 481 type=0：捐 I0100001（贡献 1）→ domate +1、道具 -1
const cnt1a = countOf(readWorld(), 'I0100001');
const uD1 = await send(481, { id: '1', type: 0, ItemId: 'I0100001', verNum: 0 });
const rD1 = await resp(481, uD1);
ck('捐献 I0100001 成功且 +1', !!rD1 && rD1.code === 0 && Number(rD1.d?.domate) === Number(base.domate) + 1 && Number(rD1.d?.lv) === Number(base.lv));

// 捐 I0100003（贡献 5）到够升级门槛
let curDomate = Number(rD1?.d?.domate ?? base.domate);
let donates = 0;
while (curDomate < need0 && donates < 40) {
  const u = await send(481, { id: '1', type: 0, ItemId: 'I0100003', verNum: 0 });
  const r = await resp(481, u);
  if (!r || r.code !== 0) break;
  curDomate = Number(r.d?.domate);
  donates++;
}
ck('捐献到 ≥ need(' + need0 + ')', curDomate >= need0);

// 升级：lv+1、domate = 捐入 - need（不是 +need）
// 20T：先记下帧游标——登录批的 S2C_11 可能在 rLogin 之后才到，不能当成升级补推。
const markUp = c.got.length;
const uUp = await send(481, { id: '1', type: 1, ItemId: null, verNum: 0 });
const rUp = await resp(481, uUp);
ck('达线升级 code=0', !!rUp && rUp.code === 0);
ck('升级 lv=' + (Number(base.lv) + 1), !!rUp && Number(rUp.d?.lv) === Number(base.lv) + 1);
ck('升级扣掉 need（domate=' + (curDomate - need0) + '）', !!rUp && Number(rUp.d?.domate) === curDomate - need0);

// 20T：名望等级属性必须真进属性面板（S2C_11 net 1/3/18/5/14/16）——旧码升级后一帧属性补推都没有。
const stMod = await import('../server/src/modules/shared/equip/strengthen.ts');
const progMod = await import('../server/src/core/progress.ts');
const heroNow = (readWorld().players || []).find((p) => p.id === hero.id) || hero;
// batch40：本地进程未注入名望钩子，fourDimOf 不含名望；服务器下发的 key5 需再加 fUp.naiLi。
const expNaiLi = progMod.fourDimOf(heroNow).naiLi + fUp.naiLi;
const fOld = m.dgFameAttrOf({ verNum: 0, dashiguanHero: heroNow.dashiguanHero }, { '0': { lv: Number(base.lv), domate: Number(base.domate) } });
const fUp = m.dgFameAttrOf({ verNum: 0, dashiguanHero: heroNow.dashiguanHero }, { '0': { lv: Number(base.lv) + 1, domate: curDomate - need0 } });
const strenAtk = stMod.strenBonus(heroNow.strengLvs).atk;
const p11 = await waitF(() => c.got.slice(markUp).find((x) => x.id === 11 && (x.d?.attrs || []).some((a) => Number(a.key) === 14)), 4000);
const am = new Map((p11?.d?.attrs || []).map((a) => [Number(a.key), String(a.value)]));
console.log('RAW S2C_11 attrs=' + JSON.stringify([...am]) + ' fOld=' + JSON.stringify(fOld) + ' fUp=' + JSON.stringify(fUp) + ' strenAtk=' + strenAtk + ' beforeHp=' + beforeHp);
console.log('RAW S2C_11 hex=' + String(p11?.hex ?? ''));
ck('升级后补推 S2C_11（名望属性帧）', !!p11);
ck('S2C_11 net_naiLi = 四维总耐力(' + expNaiLi + ')', am.get(5) === String(expNaiLi));
ck('S2C_11 net_shanDuo = ' + (fUp.shanDuo / 100), am.get(14) === String(fUp.shanDuo / 100));
ck('S2C_11 net_attackStren = ' + (strenAtk + fUp.attackStren), am.get(16) === String(strenAtk + fUp.attackStren));
ck('S2C_11 net_magicStren = ' + (fUp.magicStren + stMod.strenBonus(heroNow.strengLvs).mag), am.get(17) === String(stMod.strenBonus(heroNow.strengLvs).mag + fUp.magicStren));
ck('S2C_11 net_minAttack 增量 = 名望攻击强度差', Number(am.get(1)) === Number(loginAttrs.get(1)) + (fUp.attackStren - fOld.attackStren));
const expHp = fOld.hpRate === 0 && fUp.hpRate === 0 ? beforeHp + (fUp.naiLi - fOld.naiLi) * 2 : null;
ck('S2C_11 net_maxHp 增量 = 耐力差×2' + (expHp == null ? '（hpRate≠0 只断言上升）' : '') , expHp == null ? Number(am.get(18)) > beforeHp : Number(am.get(18)) === expHp);

// 立刻再点一次：必须拒绝（回归「无限点」）
const uAgain = await send(481, { id: '1', type: 1, ItemId: null, verNum: 0 });
const rAgain = await resp(481, uAgain);
ck('升级后立刻再点被拒（不再自给自足）', !!rAgain && rAgain.code !== 0 && Number(rAgain.d?.lv) === Number(base.lv) + 1);

// 非法道具 / 非法目标
const uBad = await send(481, { id: '1', type: 0, ItemId: 'MISS', verNum: 0 });
const rBad = await resp(481, uBad);
ck('非贡献道具被拒（code!=0）', !!rBad && rBad.code !== 0);
const u483 = await send(483, { id: '2', type: 1, ItemId: null, verNum: 1, playerId: 'no-such-player' });
const r483 = await resp(483, u483);
ck('483 目标不存在被拒（code!=0）', !!r483 && r483.code !== 0);

// 落盘：同服共享（world.embassy）变了，角色级 dashiguan 没被动过
let w1 = readWorld();
const t0 = Date.now();
while (JSON.stringify(sharedOf(w1)) === JSON.stringify(base) && Date.now() - t0 < 6000) { await sleep(200); w1 = readWorld(); }
const after = sharedOf(w1);
ck('world.embassy 落盘 lv=' + after.lv + ' domate=' + after.domate, after.lv === Number(base.lv) + 1 && after.domate === curDomate - need0);
const heroAfter = w1.players.find((p) => p.id === hero.id);
ck('角色存档 dashiguan 未被 481 改动', JSON.stringify(heroAfter?.dashiguan) === JSON.stringify(hero.dashiguan));
ck('捐献扣道具 I0100001 1→' + countOf(w1, 'I0100001'), countOf(w1, 'I0100001') === cnt1a - 1);

// 482 再拉一次：type2 行跟着共享台账走
const u482b = await send(482, null);
const r482b = await resp(482, u482b);
const self1b = (r482b?.d?.mingwang || []).find((x) => x.type === 2 && x.id === '1');
ck('482 type2 跟随同服共享（lv=' + after.lv + '）', !!self1b && Number(self1b.lv) === after.lv && Number(self1b.domate) === after.domate);

ck('无错误帧（S2C_20 code!=0）', !c.got.some((f) => f.id === 20 && f.code !== 0));
let n = 0;
for (const [k, v] of checks) { n += v ? 1 : 0; console.log((v ? '  ok ' : 'FAIL ') + k); }
console.log('e2e ' + n + '/' + checks.length);
console.log('RAW 481 pay frames:');
for (const f of c.got.filter((x) => x.id === 481 || x.id === 482)) console.log('  ' + f.id + ' code=' + f.code + ' hex=' + f.hex);
console.log(n === checks.length ? 'PASS dashiguan-e2e' : 'FAIL dashiguan-e2e');
c.ws.close();
process.exit(n === checks.length ? 0 : 1);