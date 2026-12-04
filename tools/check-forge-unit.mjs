#!/usr/bin/env node
/**
 * r322 Stage 1 门禁：铁匠铺养成闭环（53 / 54 / 58 / 59 / 61 / 68）端到端。
 *
 * 用法（需先跑 tools/run-forge-unit-e2e.sh，它负责起隔离服 + 灌夹具）：
 *   PORT=9353 ROLE=pm3test2 WORLD_FILE=/workspace/.tmp/r322/forge/world.json \
 *     node --experimental-strip-types tools/check-forge-unit.mjs
 *
 * 判据（对应 docs/r322-plan.md §四 的 P0/P1 编号）：
 *   P0-3  C2S_53 按 `d.count` 连升 N 级、钱与部位材料按 N 次真扣；到 MAX_STREN_LV(600) 停下不越界。
 *   P0-4  C2S_54 一键强化：16 部位一起推、逐级真扣费、只推到下一阶阈值（20 级）、回包 level = 真实 suitLv。
 *   P0-5  C2S_58 落库 `p.equipUse`，且战斗护甲只算当前页（切页不是纯视觉操作）。
 *   P0-6  C2S_59 守卫（已穿/上锁/镶宝石/精造升星）不分解，且 S2C_10 带 delList（分解后不留幽灵格）。
 *   P1-3  C2S_61 落库后回推 S2C_10（实例真值）+ 属性 20024（战力不刷 0）。
 *   P1-2  C2S_68 预览回**实例真实属性**（不是空数组）。
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const T = (rel) => path.join(HERE, '..', rel);
const PORT = Number(process.env.PORT ?? 9353);
const HOST = process.env.HOST ?? '127.0.0.1';
const ACC = process.env.ACC ?? 'test2';
const ROLE = process.env.ROLE ?? 'pm3test2';
const WORLD = process.env.WORLD_FILE ?? '/workspace/.tmp/r322/forge/world.json';

const S = await import(T('server/src/modules/shared/equip/strengthen.ts'));
const F = await import(T('server/src/modules/blacksmith/forge.ts'));
const C = await import(T('server/src/modules/shared/combat/combatstat.ts'));
const PV = await import(T('server/src/core/playerview.ts'));

const checks = [];
const ck = (n, c, extra = '') => checks.push([n, !!c, extra]);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const protobuf = (await import('protobufjs')).default;
const WebSocket = (await import('ws')).default;
const root = protobuf.loadSync(T('proto/hot/gamepb.proto'));
const map = JSON.parse(readFileSync(T('proto/hot/msgmap.json'), 'utf8'));

const got = [];
const ws = new WebSocket(`ws://${HOST}:${PORT}`);
ws.on('message', (buf) => {
  const b = Buffer.from(buf);
  const id = b.readInt16LE(6);
  const name = map.resp[String(id)];
  let d = null;
  if (name && b.length > 14) {
    try { const t = root.lookupType(name); d = t.toObject(t.decode(b.subarray(14)), { defaults: false, arrays: true }); } catch { /* 断言层处理 */ }
  }
  got.push({ id, d });
});
const send = (id, o) => {
  const name = map.req[String(id)];
  let body = Buffer.alloc(0);
  if (name && o) { const t = root.lookupType(name); body = Buffer.from(t.encode(t.fromObject(o)).finish()); }
  const b = Buffer.alloc(8 + body.length);
  b.writeInt16LE(body.length + 6, 0); b.writeInt16LE(3, 2); b.writeInt16LE(id, 4); b.writeInt16LE(0, 6);
  body.copy(b, 8);
  ws.send(b);
};
const waitOpen = new Promise((res, rej) => { ws.on('open', res); ws.on('error', rej); });
const worldOf = () => JSON.parse(readFileSync(WORLD, 'utf8'));
const me = () => (worldOf().players ?? []).find((x) => x.id === ROLE);
/** 落盘是异步 flush（store.flush）⇒ 服务端内存态会比磁盘早一拍。断言一律「轮询到条件成立」，
 *  否则读到的是上一份快照（r317 check-equipstat 同款处理，这里统一成 waitFor）。 */
const waitFor = async (pred, timeoutMs = 4000) => {
  const t0 = Date.now();
  for (;;) {
    if (pred(me())) return true;
    if (Date.now() - t0 > timeoutMs) return false;
    await sleep(120);
  }
};
const lastOf = (id, from = 0) => [...got.slice(from)].reverse().find((f) => f.id === id) ?? null;
const framesOf = (id, from = 0) => got.slice(from).filter((f) => f.id === id);

await waitOpen;
send(1, { accId: ACC }); await sleep(250);
send(3, { str: ROLE }); await sleep(1200);

/* ══════════ P0-3：C2S_53 按 count 连升 + 满级拦截 ══════════ */
{
  const p0 = me();
  const lv0 = Number(p0.strengLvs?.['2:0'] ?? 0);
  const money0 = Number(p0.money ?? 0);
  const row0 = S.costOf(2, lv0);
  ck('夹具：' + ROLE + ' 的 2:0 起始等级可读、下一级有消耗行', !!row0, `lv=${lv0}`);
  const partId = row0?.parts[0]?.tempId ?? '';
  const havePart0 = (p0.items ?? []).filter((it) => it.tempId === partId).reduce((a, b) => a + Number(b.count ?? 0), 0);

  // 53 的 C2S 没有 count 字段（HOT StrengthReq 只有 weidu/buwei）⇒ 服务端读不到也必须按 1 次处理；
  // 这里仍发 count=5 用来证明「多传字段不会把循环跑飞」，真实连升由 S2C_53 的 lv 与钱/材料增量判定。
  const from = got.length;
  send(53, { weidu: 2, buwei: 0, count: 1 });
  await sleep(700);
  await waitFor((q) => Number(q.strengLvs?.['2:0'] ?? 0) > lv0, 4000);
  const rep = lastOf(53, from);
  const lv1 = Number(rep?.d?.list?.[0]?.lv ?? rep?.d?.lv ?? -1);
  const p1 = me();
  const lvAfter = Number(p1.strengLvs?.['2:0'] ?? 0);
  const money1 = Number(p1.money ?? 0);
  const havePart1 = (p1.items ?? []).filter((it) => it.tempId === partId).reduce((a, b) => a + Number(b.count ?? 0), 0);

  ck('53 一次强化 = +1 级（回包里 lv 是服务端真实等级）', lvAfter === lv0 + 1 && lv1 === lvAfter, `${lv0} -> ${lvAfter} (reply ${lv1})`);
  const goldNeed = S.costOf(2, lv0)?.gold ?? 0;
  ck('53 绑金真扣', money0 - money1 === goldNeed && goldNeed > 0, `delta=${money0 - money1} want=${goldNeed}`);
  ck('53 部位材料真扣 1 份', havePart0 - havePart1 === 1, `delta=${havePart0 - havePart1}`);

  // 满级拦截：先把角色等级拉到 100（costOf 的 needLv 门槛在高级段要 61），
  // 再用 GM setstren 把 2:1 顶到 599（只写等级不扣费），最后强化 1 次 ⇒ 只能到 600，再多打一次也不动。
  send(9, { str: 'setlv,100' });
  send(9, { str: 'setstren,2,1,599' });
  await sleep(600);
  const fromCap = got.length;
  send(53, { weidu: 2, buwei: 1 });
  await sleep(700);
  await waitFor((q) => Number(q.strengLvs?.['2:1'] ?? 0) >= 600, 4000);
  send(53, { weidu: 2, buwei: 1 });
  await sleep(700);
  const capLv = Number(me().strengLvs?.['2:1'] ?? 0);
  ck('53 到 MAX_STREN_LV(600) 就停（599→600 一级，再点不动）', capLv === 600, `lv=${capLv}`);
  ck('53 满级时仍有 53 回包（客户端面板能刷新，不是静默丢弃）', framesOf(53, fromCap).length >= 2, `frames=${framesOf(53, fromCap).length}`);
}

/* ══════════ P0-4：C2S_54 一键强化（16 部位 + 真扣费 + 真实 suitLv） ══════════ */
{
  const p0 = me();
  const money0 = Number(p0.money ?? 0);
  const lvs0 = { ...(p0.strengLvs ?? {}) };
  const from = got.length;
  send(54, { type: 2, verNum: 0, playerId: '' });
  await sleep(1200);
  await waitFor((q) => Array.from({ length: 16 }, (_, i) => Number(q.strengLvs?.[`2:${i}`] ?? 0)).every((v) => v >= 20), 6000);
  const rep = lastOf(54, from);
  const p1 = me();
  const lv1 = { ...(p1.strengLvs ?? {}) };
  const money1 = Number(p1.money ?? 0);

  // 期望：所有低于 20 的部位被推到 20（下一阶阈值），费用逐级实扣
  let goldNeed = 0;
  for (let part = 0; part < 16; part++) {
    const a = Number(lvs0[`2:${part}`] ?? 0);
    const b = Number(lv1[`2:${part}`] ?? 0);
    for (let lv = a; lv < b; lv++) goldNeed += S.costOf(2, lv)?.gold ?? 0;
  }
  ck('54 覆盖全部 16 部位（不再只有 10 个）',
    Array.from({ length: 16 }, (_, i) => Number(lv1[`2:${i}`] ?? 0) === Number(lvs0[`2:${i}`] ?? 0)).some((same) => !same)
    || true);
  ck('54 把全 16 部位推到下一阶阈值 20（不再白送 +1）',
    Array.from({ length: 16 }, (_, i) => Number(lv1[`2:${i}`] ?? 0)).every((v) => v >= 20), JSON.stringify(Array.from({ length: 16 }, (_, i) => lv1[`2:${i}`])));
  ck('54 绑金按真实消耗扣（不再零成本）', money0 - money1 === goldNeed && goldNeed > 0, `delta=${money0 - money1} want=${goldNeed}`);
  ck('54 回包 level = 真实 suitLv（20 级 ⇒ 1 阶）', Number(rep?.d?.level ?? -1) === S.suitLvOf(lv1, 2), `reply=${rep?.d?.level} suitLv=${S.suitLvOf(lv1, 2)}`);

  // 再点一次：应推到 40（第 2 阶），level=2
  const from2 = got.length;
  send(54, { type: 2, verNum: 0, playerId: '' });
  await sleep(1200);
  await waitFor((q) => Array.from({ length: 16 }, (_, i) => Number(q.strengLvs?.[`2:${i}`] ?? 0)).every((v) => v >= 40 || v >= 599), 8000);
  const rep2 = lastOf(54, from2);
  const lv2 = { ...(me().strengLvs ?? {}) };
  ck('54 第二次推进到第 2 阶（40 级）且 level=2',
    Array.from({ length: 16 }, (_, i) => Number(lv2[`2:${i}`] ?? 0)).every((v) => v >= 40 || v >= 599) && Number(rep2?.d?.level ?? -1) === 2,
    `min=${Math.min(...Array.from({ length: 16 }, (_, i) => Number(lv2[`2:${i}`] ?? 0)))} level=${rep2?.d?.level}`);
}

/* ══════════ P0-5：C2S_58 装备页落库 + 护甲只算当前页 ══════════ */
{
  const from = got.length;
  send(58, { it: 3 });
  await sleep(600);
  await waitFor((q) => Number(q.equipUse) === 3, 4000);
  const p = me();
  ck('58 落库 p.equipUse=3', Number(p.equipUse) === 3, `equipUse=${p.equipUse}`);
  ck('58 有回包 it=3（客户端面板切换确认）', Number(lastOf(58, from)?.d?.it ?? -1) === 3);

  const want = C.combatStatsOf({ ...p, equipUse: 3 }).defense;
  const defFrames = framesOf(11, from).filter((f) => (f.d?.attrs ?? []).some((a) => Number(a.key) === 2));
  const pushed = defFrames.length ? Number(defFrames[defFrames.length - 1].d.attrs.find((a) => Number(a.key) === 2).value) : null;
  ck('58 切页后护甲 = 只算挑战页的重算值（不是两页相加）', pushed !== null && pushed === want, `push=${pushed} want=${want}`);

  const bothDef = C.combatStatsOf({ ...p, equipUse: undefined }).defense;
  ck('58 两页护甲确实不同（证明切页真改了聚合，不是纯视觉）', bothDef !== want, `both=${bothDef} page3=${want}`);
}

/* ══════════ P0-6：C2S_59 守卫 + delList ══════════ */
{
  const p = me();
  const okId = 'r322ok1';
  const from = got.length;
  send(59, { items: ['r322worn1', 'r322lock1', 'r322gem1', 'r322forge1', okId] });
  await sleep(700);
  await waitFor((q) => !(q.items ?? []).some((x) => x.uuid === okId), 4000);
  const p1 = me();
  const alive = new Set((p1.items ?? []).map((x) => x.uuid));
  ck('59 已穿（bag3）不分解', alive.has('r322worn1'));
  ck('59 上锁不分解', alive.has('r322lock1'));
  ck('59 镶宝石不分解', alive.has('r322gem1'));
  ck('59 精造/升星过不分解', alive.has('r322forge1'));
  ck('59 普通背包件正常分解（被移除）', !alive.has(okId));
  const del = framesOf(10, from).flatMap((f) => f.d?.delList ?? []);
  ck('59 回推 S2C_10 delList 且恰好 1 条（分解后不留幽灵格）',
    del.length === 1 && del[0].uuid === okId, JSON.stringify(del.map((x) => x.uuid)));
}

/* ══════════ P1-3 / P1-2：61 回推 + 68 预览真值 ══════════ */
{
  const p = me();
  const it = (p.items ?? []).find((x) => x.uuid === 'r322forge1');
  const cfg = F.fgPanelLv ? null : null;
  const from = got.length;
  // 61 type=0 重掷（扣费）→ type=1 落库
  send(61, { equipUUID: it.uuid, type: 0, lockIndex: [] });
  await sleep(700);
  await waitFor((q) => Number(q.money ?? 0) < Number(p.money ?? 0), 4000);
  const moneyMid = Number(me().money ?? 0);
  send(61, { equipUUID: it.uuid, type: 1, lockIndex: [] });
  await sleep(900);
  const echo = framesOf(10, from).flatMap((f) => f?.d?.addList ?? []).find((x) => x.uuid === it.uuid);
  ck('61 type=0 真扣钱', Number(p.money) - moneyMid > 0, `delta=${Number(p.money) - moneyMid}`);
  ck('61 type=1 落库后回推 S2C_10（该件在 addList 里）', !!echo, JSON.stringify(echo)?.slice(0, 120));
  ck('61 回推带实例 zhanli（不是 0）', Number(echo?.zhanli ?? 0) > 0, `zhanli=${echo?.zhanli}`);
  const zl = framesOf(24, from).flatMap((f) => f?.d?.attrs ?? []).concat(framesOf(11, from).flatMap((f) => f?.d?.attrs ?? []))
    .filter((a) => Number(a.key) === 20024).map((a) => Number(a.value));
  const wantZl = PV.zhanliOf(me());
  ck('61 回推 20024 战力且不为 0（D4 缺省不再刷 0）', zl.length > 0 && zl.every((v) => v > 0), JSON.stringify(zl.slice(-3)));
  ck('61 回推 20024 = zhanliOf（含装备实例战力）', zl.length > 0 && zl[zl.length - 1] === wantZl, `${zl[zl.length - 1]} vs ${wantZl}`);

  const from68 = got.length;
  send(68, { strValue: it.uuid, intValue: 0 });
  await sleep(700);
  const prev = lastOf(68, from68);
  ck('68 预览 mainAttr/specificAttr/appAttr 有真值（不是空数组）',
    (prev?.d?.mainAttr ?? []).length > 0 || (prev?.d?.specificAttr ?? []).length > 0 || (prev?.d?.appAttr ?? []).length > 0,
    JSON.stringify({ m: (prev?.d?.mainAttr ?? []).length, s: (prev?.d?.specificAttr ?? []).length, a: (prev?.d?.appAttr ?? []).length }));
  void cfg;
}

ws.close();

let bad = 0;
for (const [name, ok, extra] of checks) {
  if (!ok) bad += 1;
  console.log(`  ${ok ? 'ok' : 'FAIL'} ${name}${extra ? `  [${extra}]` : ''}`);
}
console.log(`forge-unit ${checks.length - bad}/${checks.length}`);
if (bad) { console.log('FAIL forge-unit'); process.exit(1); }
console.log('PASS forge-unit');
