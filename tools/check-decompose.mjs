// 第 164 轮探针：装备分解 Decompose 族 59 / 60 / 66。
// unit: node --experimental-strip-types tools/check-decompose.mjs --unit
// e2e:  TABLE=hot PORT=9106 WORLD_FILE=<fixture> node tools/check-decompose.mjs
// 说明：59 会真的删掉一件装备（分解产出 I0100001），因此 e2e 每次消耗 1 件 E/F 装备，断言全部写成
// 「相对增量」口径（材料条数只增不减、被删 uuid 再查回 -1），可在同一 fixture 上反复运行。
import WebSocket from 'ws';
import protobuf from 'protobufjs';
import { readFileSync } from 'node:fs';
const UNIT = process.argv.includes('--unit');
if (UNIT) {
  const m = await import('../server/src/modules/blacksmith/decompose.ts');
  const checks = [];
  const ck = (n, c) => checks.push([n, !!c]);
  const row = m.decOf('E00000001');
  ck('E00000001 可分解', !!row);
  ck('E00000001 产出 I0100001', !!row && row.materials.length === 1 && row.materials[0][0] === 'I0100001');
  ck('E00000001 数量 >=1', !!row && row.materials[0][1] >= 1);
  ck('不可分解 tempId 返回 null', m.decOf('I0000001') === null);
  ck('未知 tempId 返回 null', m.decOf('EZZZZZZZZ') === null);
  const agg = m.decAggregate(['E00000001', 'E00000002']);
  ck('多件聚合成 1 条', agg.length === 1 && agg[0].strValue === 'I0100001');
  ck('多件数量累加', agg[0].intValue === row.materials[0][1] * 2);
  const pv = m.decPreviewPayload(['E00000001']);
  ck('预览载荷 list>=1', Array.isArray(pv.list) && pv.list.length >= 1);
  ck('预览字段是 IntStrMsg', typeof pv.list[0].strValue === 'string' && typeof pv.list[0].intValue === 'number');
  ck('预览 hdEndTime 是字符串', typeof pv.hdEndTime === 'string');
  const items = [{ uuid: 'u1', tempId: 'E00000001' }, { uuid: 'u2', tempId: 'I0000001' }];
  const c1 = m.decCommit(items, ['u1']);
  ck('提交本人可分解装备成功', c1.ok && c1.removed.length === 1 && c1.removed[0] === 'u1');
  ck('提交产出材料与表一致', c1.materials.length === 1 && c1.materials[0].strValue === 'I0100001');
  ck('非装备 uuid 被忽略', m.decCommit(items, ['u2']).ok === false);
  ck('未知 uuid 被忽略', m.decCommit(items, ['zzz']).ok === false);
  ck('重复 uuid 只算一次', m.decCommit(items, ['u1', 'u1']).removed.length === 1);
  ck('空列表不通过', m.decCommit(items, []).ok === false);
  ck('失败结果带 reason', m.decCommit(items, []).reason === 'no-item');

  // r322 Stage 1（P0-6）：分解守卫（分解不可恢复，服务端必须自己挡，不能只信客户端的自动分解筛选）
  const g = m.decGuardReason;
  ck('守卫：bag2（冒险页已穿）→ worn', g({ uuid: 'a', bag: 2 }) === 'worn');
  ck('守卫：bag3（挑战页已穿）→ worn', g({ uuid: 'a', bag: 3 }) === 'worn');
  ck('守卫：上锁 → locked', g({ uuid: 'a', bag: 4, lock: 1 }) === 'locked');
  ck('守卫：宝石台账含该 uuid → gem', g({ uuid: 'gem-1', bag: 4 }, JSON.stringify({ slots: [{ uuid: 'gem-1' }] })) === 'gem');
  ck('守卫：精造过（stone>0）→ forge', g({ uuid: 'a', bag: 4, stone: 3 }) === 'forge');
  ck('守卫：升过星（star>0）→ forge', g({ uuid: 'a', bag: 4, star: 2 }) === 'forge');
  ck('守卫：普通背包件（bag4 / 无锁 / 无宝石 / 无精造）→ 放行', g({ uuid: 'ok-1', bag: 4 }, JSON.stringify({ slots: [{ uuid: 'other' }] })) === null);
  ck('守卫：缺 bag 字段的老档按 0 处理并放行', g({ uuid: 'ok-2' }) === null);
  let n = 0;
  for (const [k, v] of checks) { n += v ? 1 : 0; console.log((v ? '  ok ' : 'FAIL ') + k); }
  console.log('unit ' + n + '/' + checks.length);
  console.log(n === checks.length ? 'PASS decompose-unit' : 'FAIL decompose-unit');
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
const WATCH = new Set([3, 10, 20, 59, 60, 66]);
const c = { ws: new WebSocket('ws://' + HOST + ':' + PORT), seq: 16400, got: [], netError: false };
await new Promise((resolve) => { c.ws.on('open', resolve); c.ws.on('error', () => { c.netError = true; resolve(); }); });
if (c.netError) { console.log('FAIL decompose (ws connect ' + HOST + ':' + PORT + ')'); process.exit(1); }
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
// 60 自动分解设置：两次保存都应回 0（落档幂等）
const set1 = { qualityInfo: [{ it1: 1, it2: 1, it3: 1 }, { it1: 0, it2: 2, it3: 2 }], isHigtScore: 1, isBind: 0, isUnlockedHuanhuaEquip: 1, isMonengEquip: 0 };
const u60a = await send(60, set1);
const r60a = await waitF(() => resp(60, u60a));
ck('60 保存设置 code=0', !!r60a && r60a.code === 0);
const u60b = await send(60, set1);
const r60b = await waitF(() => resp(60, u60b));
ck('60 重复保存 code=0（幂等）', !!r60b && r60b.code === 0);
if (TABLE === 'hot') {
  const u66e = await send(66, { items: [] });
  const r66e = await waitF(() => resp(66, u66e));
  ck('66 空 items 回 -1（客户端 0==code 守卫）', !!r66e && r66e.code === -1);
  const u66x = await send(66, { items: ['no-such-uuid'] });
  const r66x = await waitF(() => resp(66, u66x));
  ck('66 未知 uuid 回 -1', !!r66x && r66x.code === -1);
  // 从 fixture 里挑一件 E/F 装备（背包 4 = 装备包优先，避免拆掉身上装备）
  const bag4 = (hero.items || []).filter((it) => String(it.tempId).startsWith('E') || String(it.tempId).startsWith('F'));
  const pick = bag4.find((it) => (it.bag ?? 0) === 4) || bag4[0];
  if (!pick) {
    console.log('  skip 无 E/F 装备可分解（fixture 缺装备）');
  } else {
    const u66p = await send(66, { items: [pick.uuid] });
    const r66p = await waitF(() => resp(66, u66p));
    ck('66 预览 code=0', !!r66p && r66p.code === 0);
    ck('66 预览 list>=1', (r66p?.d?.list ?? []).length >= 1);
    ck('66 预览材料是 I 前缀 id', String(r66p?.d?.list?.[0]?.strValue ?? '').startsWith('I'));
    ck('66 预览数量>=1', Number(r66p?.d?.list?.[0]?.intValue ?? 0) >= 1);
    const matId = String(r66p?.d?.list?.[0]?.strValue ?? '');
    const matNum = Number(r66p?.d?.list?.[0]?.intValue ?? 0);
    const before10 = c.got.filter((f) => f.id === 10).length;
    const u59 = await send(59, { items: [pick.uuid] });
    const r59 = await waitF(() => resp(59, u59));
    ck('59 分解 code=0', !!r59 && r59.code === 0);
    const frames = await waitF(() => (c.got.filter((f) => f.id === 10).length > before10 ? c.got.filter((f) => f.id === 10).slice(before10) : null));
    ck('59 触发 S2C_10 背包回执', Array.isArray(frames) && frames.length >= 1);
    const hit = (frames ?? []).some((f) => {
      const up = (f.d?.uptList ?? []).some((x) => x.tempId === matId);
      const add = (f.d?.addList ?? []).some((x) => x.tempId === matId);
      return up || add;
    });
    ck('59 材料入包（' + matId + ' x' + matNum + '）', hit);
    const u66after = await send(66, { items: [pick.uuid] });
    const r66after = await waitF(() => resp(66, u66after));
    ck('59 后同一 uuid 再预览回 -1（装备已删）', !!r66after && r66after.code === -1);
  }
  const u59x = await send(59, { items: ['no-such-uuid'] });
  const r59x = await waitF(() => resp(59, u59x));
  ck('59 未知 uuid 回 -1', !!r59x && r59x.code === -1);
} else {
  const u66 = await send(66, null);
  const r66 = await waitF(() => resp(66, u66));
  ck('OLD 66 空 ack code=0（旧表无 resp 类型）', !!r66 && r66.code === 0 && r66.bodyLen === 0);
  const u59x = await send(59, { items: ['no-such-uuid'] });
  const r59x = await waitF(() => resp(59, u59x));
  ck('OLD 59 未知 uuid 回 -1', !!r59x && r59x.code === -1);
}
let n = 0;
for (const [k, v] of checks) { n += v ? 1 : 0; console.log((v ? '  ok ' : 'FAIL ') + k); }
console.log('e2e ' + n + '/' + checks.length);
console.log(n === checks.length ? 'PASS decompose ' + TABLE : 'FAIL decompose ' + TABLE);
c.ws.close();
process.exit(n === checks.length ? 0 : 1);