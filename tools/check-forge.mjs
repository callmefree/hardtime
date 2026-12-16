// 第 165 轮探针：铁匠铺 精造 61 / 重铸 67 / 突魄 68 / 精造重置 69 + S2C_65 推送。
// unit: node --experimental-strip-types tools/check-forge.mjs --unit
// e2e:  TABLE=hot PORT=9106 WORLD_FILE=<fixture> node tools/check-forge.mjs
// 幂等：61 type=0 只写 pendingForge 不改永久属性；67 type=0 只写 pendingAppAttr；68 真突魄会累积 leapEquipLv，
//       探针按当前存档等级相对断言，重跑仍通过。
import WebSocket from 'ws';
import protobuf from 'protobufjs';
import { readFileSync } from 'node:fs';
const UNIT = process.argv.includes('--unit');
if (UNIT) {
  const f = await import('../server/src/modules/blacksmith/forge.ts');
  const e = await import('../server/src/modules/shared/equip/equips.ts');
  const checks = [];
  const ck = (n, c) => checks.push([n, !!c]);
  const cfg = e.getEquip('E03030001');
  ck('E03030001 配置存在', !!cfg);
  ck('精造槽位 4', f.FG_SLOTS === 4);
  const stage = f.fgStageOf(42);
  ck('42 级落在 stage4', stage.stage === 4 && stage.lvMin <= 42 && stage.lvMax >= 42);
  ck('cost 解析两段', f.fgParseCost('10002,500;I0030024,2').length === 2);
  ck('cost 忽略非法段', f.fgParseCost('bad;I0030024,0').length === 0);
  ck('其他位倍率 2', f.fgPlan(cfg, { itemLv: 42 }, 0, 4).ratio === 2);
  ck('精造花费 42级 q3 other=2', f.fgPlan(cfg, { itemLv: 42 }, 0, 4).moneyNeed === 30 * 5 * 3 * 2);
  ck('精造石头按品质计算', f.fgPlan(cfg, { itemLv: 42 }, 0, 4).stoneNeed === stage.stoneCost * 2 * 2);
  ck('锁定 1 条石头翻倍', f.fgPlan(cfg, { itemLv: 42 }, 1, 4).stoneNeed === f.fgPlan(cfg, { itemLv: 42 }, 0, 4).stoneNeed * 2);
  // batch53：未精造装备默认无精造属性（官服 42412 件装备样本 0 条 forgeAttr）
  const attrs = f.fgDefaultForge('E03030001', 'unit-uuid-1');
  ck('未精造装备默认 0 条', attrs.length === 0);
  const first = f.fgRoll({ lucky: 0, itemLv: 42 }, cfg, [], []);
  ck('首次精造按品质给 4 条（E03030001 q3）', first.attrs.length === 4);
  ck('精造属性 quality 1..5', first.attrs.every((a) => a.quality >= 1 && a.quality <= 5));
  ck('精造 attrParam 是字符串', first.attrs.every((a) => typeof a.attrParam === 'string'));
  ck('精良装备(q2)最多 3 条', f.fgSlotsOf(e.getEquip('E02010007')) === 3);
  ck('史诗装备(q3)最多 4 条', f.fgSlotsOf(cfg) === 4);
  const rateVal = f.fgValueOf(0.009, 4, 1, 'attackStrenRate');
  ck('百分比属性保留小数（0.009*4/4=0.009）', rateVal === '0.009');
  const score = f.fgScoreOf(first.attrs, 'E03030001', 42);
  ck('score 10 项（10 职业）', score.length === 10 && score.every((x) => Number.isFinite(x)));
  const roll = f.fgRoll({ lucky: stage.luckyMax - 1, itemLv: 42 }, cfg, [0], first.attrs);
  ck('重掷 4 条', roll.attrs.length === 4);
  ck('锁定槽 0 保留', JSON.stringify(roll.attrs[0]) === JSON.stringify(first.attrs[0]));
  ck('满幸运必出 5 且归零', roll.hitLucky && roll.lucky === 0 && roll.attrs.slice(1).every((a) => a.quality === 5));
  ck('非满幸运累计', f.fgRoll({ lucky: 0, itemLv: 42 }, cfg, [], first.attrs).lucky === 1);
  const cz = f.fgChongZhuCost(3, 0);
  ck('重铸花费 q3', cz && cz.money === 500 && cz.item.tempId === 'I0030024' && cz.item.count === 2);
  const cz99 = f.fgChongZhuCost(3, 99);
  ck('重铸次数超上限用最后一行', cz99 && cz.money >= cz.money);
  const reap = f.fgReforgeRoll(cfg.appAttr);
  ck('重铸属性键不变', reap.every((a, i) => a.strValue === cfg.appAttr[i].strValue));
  ck('重铸数值是数字字符串', reap.every((a) => /^[0-9]+$/.test(a.strValue2)));
  const lc = f.fgLeapCost(60);
  ck('突魄花费按等级', lc && lc.money === 500 && lc.item.tempId === 'I0030027');
  ck('突魄上限读配置', f.fgLeapMax(e.getEquip('E02060001')) === 69);
  ck('重置花费按品质3', f.fgResetCost(3, 42).tempId === 'I0030028');
  ck('重置品质2无花费', f.fgResetCost(2, 42) === null);
  ck('零分 10 项', f.fgZeroScore().length === 10 && f.fgZeroScore().every((x) => x === 0));
  const pa = f.fgParseCost('10002,500');
  ck('cost 单段', pa.length === 1 && pa[0].tempId === '10002' && pa[0].count === 500);
  ck('hash 稳定', f.fgHash32('abc') === f.fgHash32('abc') && f.fgHash32('abc') !== f.fgHash32('abd'));
  // 第 218 轮：62 精造继承 = 互换 stone/lucky/forgeAttr/forgeScore，并清空 pendingForge
  const sa = { forgeAttr: [{ attrName: 'a', attrParam: '1', quality: 3 }], forgeScore: [1], lucky: 5, stone: 7, pendingForge: [{ attrName: 'p', attrParam: '9', quality: 1 }] };
  const sb = { forgeAttr: [], forgeScore: [2], lucky: 0, stone: 1 };
  ck('继承互换返回 true', f.fgSwapForge(sa, sb) === true);
  ck('继承 stone 互换', sa.stone === 1 && sb.stone === 7);
  ck('继承 lucky 互换', sa.lucky === 0 && sb.lucky === 5);
  ck('继承 forgeAttr 互换', sa.forgeAttr.length === 0 && sb.forgeAttr.length === 1 && sb.forgeAttr[0].attrName === 'a');
  ck('继承 forgeScore 互换', sa.forgeScore[0] === 2 && sb.forgeScore[0] === 1);
  ck('继承清空 pendingForge', sa.pendingForge === undefined && sb.pendingForge === undefined);
  ck('继承拒绝同一对象', f.fgSwapForge(sa, sa) === false);
  ck('继承拒绝空参数', f.fgSwapForge(sa, null) === false && f.fgSwapForge(null, sb) === false);
  ck('继承二次互换还原', f.fgSwapForge(sa, sb) && sa.stone === 7 && sb.stone === 1 && sa.forgeScore[0] === 1);
  // 花费来自 ConstantData.InheritanceCostBM（实测 500），不是硬编码
  ck('继承花费读表 500', f.fgInheritCost() === 500);
  let n = 0;
  for (const [k, v] of checks) { n += v ? 1 : 0; console.log((v ? '  ok ' : 'FAIL ') + k); }
  console.log('unit ' + n + '/' + checks.length);
  console.log(n === checks.length ? 'PASS forge-unit' : 'FAIL forge-unit');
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
// 第 218 轮：62 继承的落盘校验要读「当前」存档，不能用启动时快照
const diskItem = (uuid) => {
  try {
    const w = JSON.parse(readFileSync(WORLD, 'utf8'));
    const pl = w.players.find((x) => x.id === hero.id) ?? w.players.find((x) => x.accountId === 'test1');
    return (pl?.items ?? []).find((x) => x.uuid === uuid) ?? null;
  } catch { return null; }
};
const diskMoney = () => {
  try {
    const w = JSON.parse(readFileSync(WORLD, 'utf8'));
    const pl = w.players.find((x) => x.id === hero.id) ?? w.players.find((x) => x.accountId === 'test1');
    return Number(pl?.money ?? 0);
  } catch { return -1; }
};
const jc62 = async (u1, u2, label) => {
  const u = await send(62, { str1: u1, str2: u2 });
  const r = await waitF(() => resp(62, u));
  return { r, label };
};
const frame = (id, uuid, body) => {
  const b = Buffer.alloc(8 + body.length);
  b.writeInt16LE(body.length + 6, 0); b.writeInt16LE(3, 2); b.writeInt16LE(id, 4); b.writeInt16LE(uuid, 6);
  Buffer.from(body).copy(b, 8); return b;
};
const enc = (id, o) => { const n = msgmap.req[String(id)]; if (!n || o === null) return Buffer.alloc(0); const t = root.lookupType(n); return Buffer.from(t.encode(t.fromObject(o)).finish()); };
const dec = (id, buf) => { const n = msgmap.resp[String(id)]; if (!n) return null; const t = root.lookupType(n); return t.toObject(t.decode(buf), { longs: Number, defaults: false }); };
const WATCH = new Set([3, 10, 20, 60, 61, 62, 65, 67, 68, 69]);
const c = { ws: new WebSocket('ws://' + HOST + ':' + PORT), seq: 16500, got: [], netError: false };
await new Promise((resolve) => { c.ws.on('open', resolve); c.ws.on('error', () => { c.netError = true; resolve(); }); });
if (c.netError) { console.log('FAIL forge (ws connect ' + HOST + ':' + PORT + ')'); process.exit(1); }
c.ws.on('message', (raw) => {
  const b = Buffer.from(raw); const id = b.readUInt16LE(6);
  if (!WATCH.has(id)) return;
  let d = null; try { d = b.length > 14 ? dec(id, b.subarray(14)) : null; } catch { d = null; }
  c.got.push({ id, uuid: b.readUInt16LE(8), code: b.readInt32LE(10), bodyLen: b.length - 14, d });
});
const send = async (id, o) => { const u = c.seq++; c.ws.send(frame(id, u, enc(id, o))); return u; };
const waitF = async (fn, ms = 6000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { const r = fn(); if (r) return r; await sleep(40); } return null; };
const resp = (id, u) => c.got.find((f) => f.id === id && f.uuid === u);
const checks = [];
const ck = (n, v) => checks.push([n, !!v]);
await send(1, { accId: 'test1' });
const ul = await send(3, { str: hero.id });
await waitF(() => c.got.some((f) => f.id === 3 && f.uuid === ul));
ck('登录成功', !!c.got.find((f) => f.id === 3 && f.uuid === ul && f.code === 0));
const eq = (hero.items || []).find((x) => x.tempId === 'E03030007');
const eqUuid = eq ? eq.uuid : '';
ck('fixture 有 E03030007 可精造装备', !!eq);
const leapEq = (hero.items || []).find((x) => x.uuid === 'seed-r165-leap' || x.tempId === 'E02060001');
const leapUuid = leapEq ? leapEq.uuid : '';
ck('fixture 有 E02060001 可突魄装备', !!leapEq);
if (TABLE === 'hot') {
  // 60 -> S2C_65（qualityInfo 4 行，hot 带 isMonengEquip）
  const u60 = await send(60, { qualityInfo: [{ it1: 1, it2: 1, it3: 1 }, { it1: 0, it2: 2, it3: 2 }], isHigtScore: 1, isBind: 0, isUnlockedHuanhuaEquip: 1, isMonengEquip: 0 });
  const r60 = await waitF(() => resp(60, u60));
  ck('60 code=0', !!r60 && r60.code === 0);
  const f65 = await waitF(() => c.got.filter((x) => x.id === 65).slice(-1)[0]);
  ck('60 推 S2C_65', !!f65 && f65.code === 0);
  ck('65 qualityInfo 恰好 4 行', (f65?.d?.qualityInfo ?? []).length === 4);
  ck('65 isMonengEquip 字段存在(hot)', f65?.d && typeof f65.d.isMonengEquip === 'number');
  if (eq) {
    // 61 预览 type=0（不落库）；score 8 行、forgeAttr >=1、attrParam 字符串
    const u61 = await send(61, { type: 0, equipUUID: eqUuid, lockIndex: [0] });
    const r61 = await waitF(() => resp(61, u61));
    ck('61 预览 code=0', !!r61 && r61.code === 0);
    ck('61 forgeAttr >=1', (r61?.d?.forgeAttr ?? []).length >= 1);
    ck('61 forgeAttr attrParam 是字符串', (r61?.d?.forgeAttr ?? []).every((a) => typeof a.attrParam === 'string'));
    ck('61 score 10 行', (r61?.d?.score ?? []).length === 10);
    ck('61 equipUUID 回显', r61?.d?.equipUUID === eqUuid);
    // 61 落库 type=1
    const u61s = await send(61, { type: 1, equipUUID: eqUuid, lockIndex: [] });
    const r61s = await waitF(() => resp(61, u61s));
    ck('61 落库 code=0', !!r61s && r61s.code === 0);
    ck('61 落库 forgeAttr 4 行', (r61s?.d?.forgeAttr ?? []).length === 4);
    // 67 重铸预览 type=0（按当前 reForgeCount 分支：未到上限走成功路径，到上限走 -1 路径）
    const rc = Number(eq.reForgeCount ?? 0);
    const u67 = await send(67, { type: 0, equipUUID: eqUuid });
    const r67 = await waitF(() => resp(67, u67));
    if (rc < 6) {
      ck('67 重铸 code=0', !!r67 && r67.code === 0);
      ck('67 appAttr 行数 >=1', (r67?.d?.appAttr ?? []).length >= 1);
      ck('67 appAttr strValue 字符串', (r67?.d?.appAttr ?? []).every((a) => typeof a.strValue === 'string' && typeof a.strValue2 === 'string'));
      ck('67 count >=1', Number(r67?.d?.count ?? 0) >= 1);
      ck('67 equipUUID 回显', r67?.d?.equipUUID === eqUuid);
      // 67 落库 type=1
      const u67s = await send(67, { type: 1, equipUUID: eqUuid });
      const r67s = await waitF(() => resp(67, u67s));
      ck('67 落库 code=0', !!r67s && r67s.code === 0);
    } else {
      ck('67 次数达上限回 -1（reForgeCount=' + rc + '）', !!r67 && r67.code === -1);
    }
    // 68 预览：r322 Stage 1（P1-2）起回**实例真值**（改前一律空数组，面板显示「突魄后无变化」）。
    // 判据改成「与服务端同一取值链算出来的期望值逐字段相等」，比「空数组」强得多：
    // 实例 random → ItemRecord.mainAttr → EquipsData.mainAttr_*。
    const u68p = await send(68, { strValue: eqUuid, intValue: 0, intValue2: 0 });
    const r68p = await waitF(() => resp(68, u68p));
    const eqNow = diskItem(eqUuid) ?? {};
    const EQCFG = (await import('../server/src/modules/shared/equip/equips.ts')).getEquip(String(eqNow.tempId ?? 'E03030007'));
    const wantMain = eqNow.random?.mainAttr?.length ? eqNow.random.mainAttr : (eqNow.mainAttr?.length ? eqNow.mainAttr : (EQCFG?.mainAttr ?? []));
    ck('68 预览 code=0', !!r68p && r68p.code === 0);
    ck('68 预览 mainAttr = 实例真值（不再是空数组）',
      JSON.stringify((r68p?.d?.mainAttr ?? []).map((a) => [a.strValue, a.strValue2])) === JSON.stringify((wantMain ?? []).map((a) => [a.strValue, a.strValue2])),
      `resp=${JSON.stringify((r68p?.d?.mainAttr ?? []).length)} want=${(wantMain ?? []).length}`);
    ck('68 不可突魄装备回 isMaxLv=1', Number(r68p?.d?.isMaxLv ?? -1) === 1);
    ck('68 预览 specificAttr/appAttr 与实例一致（不丢字段）',
      (r68p?.d?.specificAttr ?? []).length === ((eqNow.random?.specificAttr?.length ? eqNow.random.specificAttr : (EQCFG?.specificAttr ?? [])) ?? []).length);
    // 68 真突魄与满级（用专门的 maxTzUpgrade>0 装备）
    if (leapUuid) {
      const beforeLeap = Number(leapEq.leapEquipLv ?? 0);
      const u68u = await send(68, { strValue: leapUuid, intValue: 1, intValue2: 0 });
      const r68u = await waitF(() => resp(68, u68u), 10000);
      ck('68 真突魄 code=0（或满级帧）', !!r68u && r68u.code === 0);
      ck('68 真突魄 leapEquipLv+1', Number(r68u?.d?.leapEquipLv ?? -1) === beforeLeap + 1 || Number(r68u?.d?.isMaxLv ?? -1) === 1);
    }
    // 69 精造重置（stone>0 q3，扣重置锤）
    const u69 = await send(69, { str: eqUuid });
    const r69 = await waitF(() => resp(69, u69));
    ck('69 重置 code=0', !!r69 && r69.code === 0);
    ck('69 forgeAttr 4 行', (r69?.d?.forgeAttr ?? []).length === 4);
    ck('69 score 10 行', (r69?.d?.score ?? []).length === 10);
    ck('69 lucky/stone 归零', Number(r69?.d?.lucky ?? -1) === 0 && Number(r69?.d?.stone ?? -1) === 0);
    // 62 精造继承（第 218 轮）：两件装备互换精造石与精造属性，并真落盘
    if (leapUuid) {
      // 读基线前先等磁盘追上 69 的重置结果（异步 flush；不然后面的「互换」比对是拿旧快照当基线）
      await waitF(() => JSON.stringify(diskItem(eqUuid)?.forgeAttr ?? null) === JSON.stringify(r69?.d?.forgeAttr ?? null), 4000);
      const a0 = diskItem(eqUuid) ?? {};
      const b0 = diskItem(leapUuid) ?? {};
      // 钱基线必须取「与服务端一致」的那一刻：68 突魄/69 重置的扣费可能还在异步 flush，
      // 直接读盘会把基线读成扣费前的旧值（本轮实测差 3900 = 68 的突魄花费）。
      // 判据：磁盘钱 == 服务端最后一次推给客户端的 10002（S2C_15/11 的 money 键）。
      const moneyPushed = () => {
        const vals = c.got.filter((f) => f.id === 15 || f.id === 11)
          .flatMap((f) => f.d?.attrs ?? [])
          .filter((a) => Number(a.key) === 10002).map((a) => Number(a.value));
        return vals.length ? vals[vals.length - 1] : null;
      };
      await waitF(() => moneyPushed() !== null && diskMoney() === moneyPushed(), 6000);
      const m0 = diskMoney();
      const { r: r62 } = await jc62(eqUuid, leapUuid, 'hot');
      ck('62 继承 code=0', !!r62 && r62.code === 0);
      // 落盘是异步 flush（store.flush），回包会比磁盘早一拍 ⇒ 轮询到一致再断言（r317 check-equipstat 同口径）
      const okMoney = await waitF(() => diskMoney() === m0 - 500, 4000);
      ck('62 扣 500 金钱落盘', okMoney, `disk=${diskMoney()} want=${m0 - 500}`);
      ck('62 回显两 uuid', r62?.d?.str1 === eqUuid && r62?.d?.str2 === leapUuid);
      await waitF(() => {
        const x = diskItem(eqUuid) ?? {};
        const y = diskItem(leapUuid) ?? {};
        return JSON.stringify(x.forgeAttr ?? null) === JSON.stringify(b0.forgeAttr ?? null)
          && JSON.stringify(y.forgeAttr ?? null) === JSON.stringify(a0.forgeAttr ?? null);
      }, 4000);
      const a1 = diskItem(eqUuid) ?? {};
      const b1 = diskItem(leapUuid) ?? {};
      ck('62 落盘 stone 互换', Number(a1.stone ?? 0) === Number(b0.stone ?? 0) && Number(b1.stone ?? 0) === Number(a0.stone ?? 0));
      ck('62 落盘 forgeAttr 互换', JSON.stringify(a1.forgeAttr ?? null) === JSON.stringify(b0.forgeAttr ?? null) && JSON.stringify(b1.forgeAttr ?? null) === JSON.stringify(a0.forgeAttr ?? null));
      ck('62 落盘 lucky 互换', Number(a1.lucky ?? 0) === Number(b0.lucky ?? 0) && Number(b1.lucky ?? 0) === Number(a0.lucky ?? 0));
      const rSame = await jc62(eqUuid, eqUuid, 'same');
      ck('62 同一件装备回 -1', !!rSame.r && rSame.r.code === -1);
      const rMiss = await jc62(eqUuid, 'no-such-uuid', 'miss');
      ck('62 未知 uuid 回 -1', !!rMiss.r && rMiss.r.code === -1);
    }
  }
} else {
  for (const id of [67, 68, 69]) {
    const u = await send(id, id === 67 ? { type: 0, equipUUID: eqUuid } : id === 68 ? { strValue: eqUuid, intValue: 0 } : { str: eqUuid });
    const r = await waitF(() => resp(id, u));
    ck('OLD ' + id + ' 空 ack', !!r && r.code === 0 && r.bodyLen === 0);
  }
  const u61 = await send(61, { type: 0, equipUUID: eqUuid, lockIndex: [] });
  const r61 = await waitF(() => resp(61, u61));
  ck('OLD 61 有 resp', !!r61 && r61.code === 0);
  const u60 = await send(60, { qualityInfo: [] });
  const r60 = await waitF(() => resp(60, u60));
  ck('OLD 60 code=0', !!r60 && r60.code === 0);
  const f65 = await waitF(() => c.got.filter((x) => x.id === 65).slice(-1)[0]);
  ck('OLD 65 qualityInfo 4 行且无 isMonengEquip', (f65?.d?.qualityInfo ?? []).length === 4 && f65?.d && f65.d.isMonengEquip === undefined);
  // 第 218 轮：旧表同样有 62（Id2Msg 双表一致），继承互换不依赖热更字段
  if (eq && leapUuid) {
    const a0 = diskItem(eqUuid) ?? {};
    const b0 = diskItem(leapUuid) ?? {};
    const m0 = diskMoney();
    const u = await send(62, { str1: eqUuid, str2: leapUuid });
    const r = await waitF(() => resp(62, u));
    ck('OLD 62 继承 code=0', !!r && r.code === 0);
    ck('OLD 62 扣 500 金钱落盘', m0 >= 0 && diskMoney() === m0 - 500);
    const a1 = diskItem(eqUuid) ?? {};
    const b1 = diskItem(leapUuid) ?? {};
    ck('OLD 62 stone 互换落盘', Number(a1.stone ?? 0) === Number(b0.stone ?? 0) && Number(b1.stone ?? 0) === Number(a0.stone ?? 0));
  }
}
c.ws.close();
let n = 0;
for (const [k, v] of checks) { n += v ? 1 : 0; console.log((v ? '  ok ' : 'FAIL ') + k); }
console.log('e2e ' + n + '/' + checks.length + ' ' + TABLE);
console.log(n === checks.length ? 'PASS forge ' + TABLE : 'FAIL forge ' + TABLE);
process.exit(n === checks.length ? 0 : 1);
