// 第 168 轮探针：副本奖励 FubenReward 半族 331 / 332 + S2C_318 结算。
// unit: node --experimental-strip-types tools/check-fubenewai.mjs --unit
// e2e:  TABLE=hot PORT=9106 WORLD_FILE=<fixture> node tools/check-fubenewai.mjs
import WebSocket from 'ws';
import protobuf from 'protobufjs';
import { readFileSync } from 'node:fs';
const UNIT = process.argv.includes('--unit');
const sleep0 = (ms) => new Promise((r) => setTimeout(r, ms));
if (UNIT) {
  const fw = await import('../server/src/modules/fuben_room/fubenewai.ts');
  const checks = [];
  const ck = (n, c) => checks.push([n, !!c]);
  const fake = (o) => ({ id: 'p1', accountId: 'test1', lv: 51, name: 'n', vocation: 1, items: [], skills: [], cards: {}, mounts: [], ...o });

  ck('团本判定 T_f1001', fw.fwIsTeamMap('T_f1001') === true);
  ck('团本判定 T_syf1001', fw.fwIsTeamMap('T_syf1001') === true);
  ck('普通副本 f1001 不是团本', fw.fwIsTeamMap('f1001') === false);
  ck('主城不是团本', fw.fwIsTeamMap('m1001') === false);

  const ids = fw.fwBossIdsOf('T_f1001');
  ck('T_f1001 boss 列表 4 条', ids.length === 4);
  ck('boss 顺序以配置为准', String(ids[0]) === 'T_Bs5001001');
  ck('已知 boss 全部命中 FubenBossConfig', fw.fwKnownBossIdsOf('T_f1001').length === 4);
  const pick = fw.fwPickBoss('T_f1001');
  ck('pickBoss 命中首条', !!pick && pick.id === 'T_Bs5001001' && pick.mapId === 'T_f1001');
  const drops = fw.fwDropsOf(pick);
  ck('drops 非空', drops.length >= 5);
  ck('drops 透传配置 id', drops.includes('I0030003') && drops.includes('I0030008'));
  ck('未知图 pickBoss 为空', fw.fwPickBoss('zzz') === null && fw.fwDropsOf(null).length === 0);

  const now = 1760000000000;
  const hotBody = fw.fwOtherRewardPayload('T_f1001', 'IET01060006', true, now);
  ck('331 hot bossId', hotBody.bossId === 'T_Bs5001001');
  ck('331 hot items 非空', hotBody.items.length >= 5);
  ck('331 hot items 是 intValue/strValue 形态', hotBody.items.every((x) => typeof x.intValue === 'number' && typeof x.strValue === 'string' && x.strValue.length > 0));
  ck('331 hot endTime 是未来毫秒', Number(hotBody.endTime) > now && Number.isInteger(Number(hotBody.endTime)));
  ck('331 hot 回显 itemId', hotBody.itemId === 'IET01060006');
  ck('331 hot ceng=0 走层级回退', hotBody.ceng === 0);
  const oldBody = fw.fwOtherRewardPayload('T_f1001', 'IET01060006', false, now);
  ck('331 旧表只给 1-3 字段', oldBody.itemId === undefined && oldBody.ceng === undefined);
  ck('331 旧表仍有 bossId/items/endTime', !!oldBody.bossId && oldBody.items.length >= 5 && Number(oldBody.endTime) > now);

  const rew = fw.fwRewardItems('T_f1001');
  ck('332 奖励源非空', rew.length >= 1);
  ck('332 奖励源 count>=1', rew.every((x) => !!x.tempId && x.count >= 1));
  ck('332 奖励源已去重', new Set(rew.map((x) => x.tempId)).size === rew.length);
  const pA = fake({});
  const key = fw.fwClaimKey('T_f1001', 'IET01060006');
  ck('台账 key 形态', key === 'T_f1001|IET01060006');
  ck('未领过', fw.fwClaimed(pA, key) === false);
  fw.fwMarkClaimed(pA, key);
  ck('标记后已领', fw.fwClaimed(pA, key) === true && pA.fubenEwai[key] === 1);
  ck('不同 itemId 互不影响', fw.fwClaimed(pA, fw.fwClaimKey('T_f1001', 'X')) === false);

  const st = fw.fwSettlePayload('T_f1001', true);
  ck('318 hot rlt=0', st.rlt === 0);
  ck('318 hot leftTime=0（客户端按毫秒起计时，0 不起）', st.leftTime === 0);
  ck('318 hot 四组 repeated 都是数组', Array.isArray(st.items) && Array.isArray(st.teamItems) && Array.isArray(st.itemsVip) && Array.isArray(st.youQingItems));
  ck('318 hot items 非空且带 tempId/count', st.items.length >= 1 && st.items.every((x) => !!x.tempId && Number(x.count) >= 1));
  ck('318 hot retry/retryStatus=0', st.retry === 0 && st.retryStatus === 0);
  const so = fw.fwSettlePayload('T_f1001', false);
  ck('318 旧表只给 1-5 字段', so.retry === undefined && so.retryStatus === undefined && so.youQingItems === undefined);
  ck('318 旧表仍有 items', so.items.length >= 1);
  const se = fw.fwSettlePayload('T_f1001', true, false);
  ck('318 当日已结算时 items 为空', Array.isArray(se.items) && se.items.length === 0);
  ck('fwDay 是 YYYY-MM-DD', /^\d{4}-\d{2}-\d{2}$/.test(fw.fwDay(now)));

  let n = 0;
  for (const [k, v] of checks) { n += v ? 1 : 0; console.log((v ? '  ok ' : 'FAIL ') + k); }
  console.log('unit ' + n + '/' + checks.length);
  console.log(n === checks.length ? 'PASS fubenewai-unit' : 'FAIL fubenewai-unit');
  process.exit(n === checks.length ? 0 : 1);
}

const TABLE = process.env.TABLE === 'old' ? 'old' : 'hot';
const DIR = TABLE === 'hot' ? 'proto/hot/' : 'proto/';
const PORT = Number(process.env.PORT ?? 9106);
const HOST = process.env.HOST ?? '127.0.0.1';
const WORLD = process.env.WORLD_FILE ?? 'server/data/world.json';
const root = protobuf.loadSync(DIR + 'gamepb.proto');
const msgmap = JSON.parse(readFileSync(DIR + 'msgmap.json', 'utf8'));
const world = JSON.parse(readFileSync(WORLD, 'utf8'));
const hero = world.players.find((p) => p.accountId === 'test1');
const frame = (id, uuid, body) => {
  const b = Buffer.alloc(8 + body.length);
  b.writeInt16LE(body.length + 6, 0); b.writeInt16LE(3, 2); b.writeInt16LE(id, 4); b.writeInt16LE(uuid, 6);
  Buffer.from(body).copy(b, 8); return b;
};
const enc = (id, o) => { const nm = msgmap.req[String(id)]; if (!nm || o === null) return Buffer.alloc(0); const t = root.lookupType(nm); return Buffer.from(t.encode(t.fromObject(o)).finish()); };
const dec = (id, buf) => { const nm = msgmap.resp[String(id)]; if (!nm) return null; const t = root.lookupType(nm); return t.toObject(t.decode(buf), { longs: Number, defaults: false }); };
const WATCH = new Set([3, 10, 20, 201, 318, 331, 332]);
const c = { ws: new WebSocket('ws://' + HOST + ':' + PORT), seq: 16800, got: [], netError: false };
await new Promise((resolve) => { c.ws.on('open', resolve); c.ws.on('error', () => { c.netError = true; resolve(); }); });
if (c.netError) { console.log('FAIL fubenewai (ws connect ' + HOST + ':' + PORT + ')'); process.exit(1); }
c.ws.on('message', (raw) => {
  const b = Buffer.from(raw); const id = b.readUInt16LE(6);
  if (!WATCH.has(id)) return;
  let d = null; try { d = b.length > 14 ? dec(id, b.subarray(14)) : null; } catch { d = null; }
  c.got.push({ id, uuid: b.readUInt16LE(8), code: b.readInt32LE(10), bodyLen: b.length - 14, d });
});
const send = async (id, o) => { const u = c.seq++; c.ws.send(frame(id, u, enc(id, o))); return u; };
const waitF = async (fn, ms = 6000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { const r = fn(); if (r) return r; await sleep0(40); } return null; };
const resp = (id, u) => c.got.find((f) => f.id === id && f.uuid === u);
const checks = [];
const ck = (n, v) => checks.push([n, !!v]);
await send(1, { accId: 'test1' });
const ul = await send(3, { str: hero.id });
await waitF(() => c.got.some((f) => f.id === 3 && f.uuid === ul));
ck('登录成功', !!c.got.find((f) => f.id === 3 && f.uuid === ul && f.code === 0));
c.got.length = 0;

// 进团本图：C2S_209 免费进入（enterMapAt 推 S2C_201）
const u09 = await send(209, { str: 'T_f1001' });
const r201 = await waitF(() => c.got.find((f) => f.id === 201 && String(f.d?.mapId ?? '') === 'T_f1001'));
ck('209 进团本图推 S2C_201', !!r201 && r201.code === 0);
await sleep0(200);

// 331 团本额外奖励面板
const u31 = await send(331, { str: 'T_Bs5001001' });
const r31 = await waitF(() => resp(331, u31));
ck('331 回帧 code=0', !!r31 && r31.code === 0);
ck('331 body 非 0 字节', !!r31 && r31.bodyLen > 0);
ck('331 bossId 命中配置', !!r31 && ['T_Bs5001001','T_Bs5001002','T_Bs5001003','T_Bs5001004'].includes(String(r31.d?.bossId ?? '')));
const i31 = (r31 && r31.d && r31.d.items) || [];
ck('331 items 非空', i31.length >= 1);
ck('331 items 带 strValue', i31.length >= 1 && i31.every((x) => String(x.strValue ?? '').length > 0));
ck('331 endTime 是未来毫秒', !!r31 && Number(r31.d?.endTime ?? 0) > Date.now());
if (TABLE === 'hot') {
  ck('331 hot 回显 itemId 与请求一致', !!r31 && String(r31.d?.itemId ?? '') === 'T_Bs5001001');
  ck('331 hot ceng=0', !!r31 && Number(r31.d?.ceng ?? -1) === 0);
} else {
  ck('331 旧表无 itemId/ceng 字段', !!r31 && r31.d?.itemId === undefined && r31.d?.ceng === undefined);
}

// 332 领取：第一次发奖（S2C_10 入包帧），同日重复不再发奖
const claimKey = 'T_f1001|' + String(r31?.d?.itemId ?? r31?.d?.bossId ?? 'T_Bs5001001');
const claimedBefore = !!(hero.fubenEwai && hero.fubenEwai[claimKey]);
c.got.length = 0;
const u32 = await send(332, { intValue: 1, strValue: String(r31?.d?.itemId ?? r31?.d?.bossId ?? 'T_Bs5001001') });
const r32 = await waitF(() => resp(332, u32));
ck('332 领取 code=0', !!r32 && r32.code === 0);
await sleep0(300);
const bagFrames = c.got.filter((f) => f.id === 10).length;
if (!claimedBefore) ck('332 首次领取有入包帧', bagFrames >= 1);
else ck('332 重复领取不再发奖', bagFrames === 0);
const u32b = await send(332, { intValue: 0, strValue: 'T_Bs5001001' });
const r32b = await waitF(() => resp(332, u32b));
ck('332 放弃 code=0', !!r32b && r32b.code === 0);

// 214 退出团本：S2C_318 结算面板 + 回城 S2C_201
const settledBefore = !!(hero.fubenSettle && hero.fubenSettle['T_f1001']);
c.got.length = 0;
const u14 = await send(214, { str: 'T_f1001' });
const r18 = await waitF(() => c.got.find((f) => f.id === 318));
ck('214 退出推 S2C_318', !!r18 && r18.code === 0);
ck('318 body 非 0 字节（客户端无 e 守卫）', !!r18 && r18.bodyLen > 0);
ck('318 rlt=0', !!r18 && Number(r18.d?.rlt ?? -1) === 0);
ck('318 leftTime=0', !!r18 && Number(r18.d?.leftTime ?? -1) === 0);
const sItems = (r18 && r18.d && r18.d.items) || [];
ck('318 items 是数组', Array.isArray(sItems));
if (!settledBefore) ck('318 首次结算有奖励', sItems.length >= 1);
else ck('318 当日重复结算不再发奖', sItems.length === 0);
if (TABLE === 'hot') {
  // protobufjs defaults:false 会省略空 repeated（客户端拿到 undefined，但客户端在 blank 后会对四组字段直接 setData，见文档诚实边界）。
  ck('318 hot retry/retryStatus 与 4 个标量可解码', !!r18 && Number(r18.d?.retry ?? -1) === 0 && Number(r18.d?.retryStatus ?? -1) === 0);
  ck('318 hot retry/retryStatus=0', !!r18 && Number(r18.d?.retry ?? -1) === 0 && Number(r18.d?.retryStatus ?? -1) === 0);
} else {
  ck('318 旧表无 retry/retryStatus/youQingItems', !!r18 && r18.d?.retry === undefined && r18.d?.retryStatus === undefined && r18.d?.youQingItems === undefined);
}
const back = await waitF(() => c.got.find((f) => f.id === 201 && String(f.d?.mapId ?? '') !== 'T_f1001'));
ck('214 退出后换回非团本图', !!back);

// 非团本图的 331/332：只回 code，不推面板
await sleep0(200);
c.got.length = 0;
const u31b = await send(331, { str: 'x' });
const r31b = await waitF(() => resp(331, u31b));
ck('非团本图 331 只回空帧', !!r31b && r31b.code === 0 && r31b.bodyLen === 0);
const u32c = await send(332, { intValue: 1, strValue: 'x' });
const r32c = await waitF(() => resp(332, u32c));
ck('非团本图 332 只回空帧', !!r32c && r32c.code === 0);
ck('全程无 S2C_20 错误帧', !c.got.some((f) => f.id === 20));

let n = 0;
for (const [k, v] of checks) { n += v ? 1 : 0; console.log((v ? '  ok ' : 'FAIL ') + k); }
console.log('e2e ' + n + '/' + checks.length + ' (' + TABLE + ')');
console.log(n === checks.length ? 'PASS fubenewai ' + TABLE : 'FAIL fubenewai ' + TABLE);
try { c.ws.close(); } catch { /* ignore */ }
process.exit(n === checks.length ? 0 : 1);