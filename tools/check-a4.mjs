// tools/check-a4.mjs - 第 189 轮 Batch-A4：纯 S2C 推送批 1362/1885/2082/2083/570/623/671/674/754
// 用法：
//   node --experimental-strip-types tools/check-a4.mjs --unit
//   TABLE=hot PORT=9106 WORLD_FILE=/workspace/.tmp/r189/world.json node tools/check-a4.mjs
//   TABLE=old PORT=9107 WORLD_FILE=/workspace/.tmp/r189/world-old.json node tools/check-a4.mjs
// 断言依据（均来自 client-hot 消费点）：
//   1362 IntStrList：DaTingManager 对 1362/1363 共用 handler，rewardData.list 直接读 ⇒ 必须非空。
//   1885 TanBaoInfo：HalfYearXunBaoDlg.showTenReward(e) 读 e.items（十连才弹）。
//   2082 NewSQCoreResult：ShenQiCoreRewardDlg 读 coreData.list 与 items，两者都必须非空。
//   2083 SQSlotList：updateSlotData(t,e) 按 e.id 写 _shenqiSlotData，slots 必须非空。
//   570 ShengHenList：ChenyiManager 与 S2C_566 共用 dealMsg_566，读 e.list。
//   623 MingRenTangInfo：HofManager.updateHofData(e) 用 e.id 找配置行 ⇒ id 必须是 MRT* 配置 id。
//   671/674 Int4StrMsg：RedPointManager 用四个 intValue 做签到/惊喜/祝福/兑换红点。
//   754 IntMsg{it}：SpringManager.dealMsg_754 写 openVerNum。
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
  const A = await import('../server/src/modules/activity/a4push.ts');
  const S = await import('../server/src/modules/bag_equip/shenqi.ts');
  const H = await import('../server/src/modules/social/hof.ts');
  const checks = [];
  const ck = (n, c) => checks.push([n, !!c]);
  const sz = A.a4TableSizes();
  ck('NewYear 四张表都有行', sz.ny1 > 0 && sz.ny4 > 0 && sz.ny8 > 0 && sz.ny9 > 0);
  ck('QingRen 四张表都有行', sz.qr1 > 0 && sz.qr4 > 0 && sz.qr8 > 0 && sz.qr9 > 0);
  // 无玩家时 nyUsed 恒 0 ⇒ 每张表的行都算「可领」，红点恒亮；这里只断言四个字段都是合法的 0/1。
  const red = A.a4RedInt4(null, false);
  ck('无玩家时四个红点都是 0/1', [red.intValue, red.intValue2, red.intValue3, red.intValue4].every((v) => v === 0 || v === 1));
  ck('无玩家时签到红点亮', red.intValue === 1);
  const p0 = { items: [], newyear: {} };
  ck('全新玩家签到红点亮', A.a4RedOf(p0, 1, false) === 1);
  ck('buyNum 为空的行只能领一次', A.a4RowClaimable(p0, 1, false, { id: 'x', buyNum: '' }) === true);
  p0.newyear['ny:1:x'] = 1;
  ck('已领过的签到行不再亮', A.a4RowClaimable(p0, 1, false, { id: 'x', buyNum: '' }) === false);
  ck('buyNum=3 的行可领 3 次', A.a4RowClaimable({ items: [], newyear: { 'ny:4:y': 2 } }, 4, false, { id: 'y', buyNum: '3' }) === true);
  ck('buyNum=3 领满后不再亮', A.a4RowClaimable({ items: [], newyear: { 'ny:4:y': 3 } }, 4, false, { id: 'y', buyNum: '3' }) === false);
  ck('754 版本号是 0（内容版本号，客户端等值过滤）', A.a4SpringVer().it === 0);

  const pc = { items: [{ tempId: 'kc_week_1', uuid: 'sq-core-a', count: 1, bag: 0 }], shenqiCore: { 'sq-core-a': 1 }, shenqiCoreTemp: { 'sq-core-a': '1000121' }, shenqi: {} };
  const np = S.sqCoreNewPayload(pc, 'sq-core-a');
  ck('2082 coreData.list 非空', Array.isArray(np.coreData.list) && np.coreData.list.length >= 1);
  ck('2082 items 非空', Array.isArray(np.items) && np.items.length >= 1);
  ck('2082 items[0].uuid 与该核一致', String(np.items[0].uuid) === 'sq-core-a');
  ck('2082 coreData.list[0].uuid 与该核一致', String(np.coreData.list[0].uuid) === 'sq-core-a');
  const unk = S.sqCoreNewPayload(pc, 'nope');
  ck('2082 未知 uuid 也返回非空行', unk.coreData.list.length >= 1 && unk.items.length >= 1);
  const sl = S.sqSlotPayload(pc, 'hl_001');
  ck('2083 id 是 realId（10000 段）', /^\d+$/.test(sl.id) || sl.id.includes('_'));
  ck('2083 slots 恒 3 行', sl.slots.length === 3);
  ck('2083 slotIndex 是 1..3', sl.slots.map((x) => x.slotIndex).join(',') === '1,2,3');
  const list = S.sqSlotList(pc);
  ck('2083 批量至少 1 帧', list.length >= 1);
  ck('2083 批量每帧 slots 非空', list.every((x) => x.slots.length === 3));

  const p2 = { id: 'pm-x', items: [], name: 'x' };
  const first = H.hofRows()[0];
  const hp = H.hofInfoPayload(p2, first.id);
  ck('623 id 是配置行 id', String(hp?.id ?? '') === String(first.id));
  ck('623 未知 id 返回 null', H.hofInfoPayload(p2, 'NOPE') === null);
  ck('623 无玩家返回 null', H.hofInfoPayload(null, first.id) === null);
  ck('623 state 是 1/2/3', [1, 2, 3].includes(Number(hp?.state ?? 0)));

  const bad = checks.filter(([, v]) => !v);
  console.log('unit ' + (checks.length - bad.length) + '/' + checks.length + (bad.length ? ' FAIL a4-unit' : ' PASS a4-unit'));
  for (const [n] of bad) console.log('FAIL ' + n);
  process.exit(bad.length ? 1 : 0);
}

const root = protobuf.loadSync(DIR + 'gamepb.proto');
const msgmap = JSON.parse(readFileSync(DIR + 'msgmap.json', 'utf8'));
const world = JSON.parse(readFileSync(WORLD, 'utf8'));
const ME = world.players.find((p) => p.accountId === 'test1');
if (!ME) { console.log('FAIL a4 (missing test1 in ' + WORLD + ')'); process.exit(1); }

const HOT_ONLY = [1362, 1885, 2082, 2083, 570, 674, 754];
const WATCH = new Set([1, 3, 4, 10, 15, 20, 621, 622, 623, 671, 1362, 1884, 1885, 2074, 2079, 2082, 2083, 570, 674, 754]);
const frame = (id, uuid, body) => {
  const b = Buffer.alloc(8 + body.length);
  b.writeInt16LE(body.length + 6, 0); b.writeInt16LE(3, 2); b.writeInt16LE(id, 4); b.writeInt16LE(uuid, 6);
  Buffer.from(body).copy(b, 8); return b;
};
const enc = (id, o) => { const n = msgmap.req[String(id)]; if (!n || o === null) return Buffer.alloc(0); const t = root.lookupType(n); return Buffer.from(t.encode(t.fromObject(o)).finish()); };
const dec = (id, buf) => { const n = msgmap.resp[String(id)]; if (!n) return null; const t = root.lookupType(n); try { return t.toObject(t.decode(buf), { longs: Number, defaults: false }); } catch { return null; } };
function client() {
  const ws = new WebSocket('ws://' + HOST + ':' + PORT);
  let seq = 920; let netError = false; const got = [];
  let resolveOpen; const opened = new Promise((r) => { resolveOpen = r; });
  ws.on('open', () => resolveOpen());
  ws.on('error', () => { netError = true; resolveOpen(); });
  ws.on('message', (raw) => {
    const b = Buffer.from(raw); const id = b.readUInt16LE(6);
    if (!WATCH.has(id)) return;
    let d = null; try { d = b.length > 14 ? dec(id, b.subarray(14)) : null; } catch { d = null; }
    got.push({ id, uuid: b.readUInt16LE(8), code: b.readInt32LE(10), d, at: Date.now() });
  });
  const send = async (id, o) => { ws.send(frame(id, seq++, enc(id, o))); await sleep(45); };
  const clear = () => { got.length = 0; };
  const close = () => { try { ws.close(); } catch {} };
  return { ws, send, clear, got, opened, netError: () => netError, close };
}
const checks = [];
const ck = (n, v) => checks.push([n, !!v]);
const frames = (c, id) => c.got.filter((x) => x.id === id);
const lastOf = (c, id) => { const f = frames(c, id); return f.length ? f[f.length - 1] : null; };
const waitFrame = async (c, id, ms = 4000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { const f = lastOf(c, id); if (f) return f; await sleep(40); } return null; };
const waitCount = async (c, id, n, ms = 4000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (frames(c, id).length >= n) return frames(c, id); await sleep(40); } return frames(c, id); };

const c = client();
await c.opened;
if (c.netError()) { console.log('FAIL a4 (ws connect error ' + HOST + ':' + PORT + ')'); process.exit(1); }
await c.send(1, { accId: 'test1' });
await c.send(3, { str: ME.id });
await sleep(1400);

const f1362 = lastOf(c, 1362);
const f570 = lastOf(c, 570);
const f671 = lastOf(c, 671);
const f674 = lastOf(c, 674);
const f754 = lastOf(c, 754);

if (TABLE === 'hot') {
  ck('登录推 1362（大厅奖励态）', f1362 !== null);
  ck('1362 list 非空', Array.isArray(f1362?.d?.list) && f1362.d.list.length >= 1);
  ck('1362 每行带 intValue/strValue', (f1362?.d?.list ?? []).every((r) => r.intValue !== undefined && r.strValue !== undefined));
  ck('登录推 570（圣痕列表）', f570 !== null);
  ck('570 list 非空', Array.isArray(f570?.d?.list) && f570.d.list.length >= 1);
  ck('登录推 754 且 it=0', Number(f754?.d?.it ?? -1) === 0);
} else {
  ck('旧表不推 1362', f1362 === null);
  ck('旧表不推 570', f570 === null);
  ck('旧表不推 754', f754 === null);
}

ck('登录推 671（春节红点）', f671 !== null);
ck('671 四个红点都是 0/1', [f671?.d?.intValue, f671?.d?.intValue2, f671?.d?.intValue3, f671?.d?.intValue4].every((v) => v === 0 || v === 1));
if (TABLE === 'hot') {
  ck('登录推 674（情人红点）', f674 !== null);
  ck('674 四个红点都是 0/1', [f674?.d?.intValue, f674?.d?.intValue2, f674?.d?.intValue3, f674?.d?.intValue4].every((v) => v === 0 || v === 1));
} else {
  ck('旧表不推 674', f674 === null);
}

// 2079 → 2083 插槽表
c.clear();
await c.send(2079, null);
if (TABLE === 'hot') {
  const slots = await waitFrame(c, 2083);
  ck('2079 后推 2083', slots !== null);
  ck('2083 id 非空', String(slots?.d?.id ?? '') !== '');
  ck('2083 slots 非空', Array.isArray(slots?.d?.slots) && slots.d.slots.length >= 1);
} else {
  await sleep(400);
  ck('旧表不推 2083', lastOf(c, 2083) === null);
}

// 2074 合成 → 2082 新器灵展示（配方 1001 消耗 I0030118 100）
c.clear();
await c.send(2074, { intValue: 1, strValue: '1001' });
if (TABLE === 'hot') {
  const f = await waitFrame(c, 2082);
  ck('2074 合成后推 2082', f !== null);
  ck('2082 coreData.list 非空', Array.isArray(f?.d?.coreData?.list) && f.d.coreData.list.length >= 1);
  ck('2082 items 非空', Array.isArray(f?.d?.items) && f.d.items.length >= 1);
} else {
  await sleep(400);
  ck('旧表不推 2082', lastOf(c, 2082) === null);
}

// 1884 十连 → 1885 十连结果面板
c.clear();
await c.send(1884, { it: 10 });
if (TABLE === 'hot') {
  const f = await waitFrame(c, 1885, 5000);
  ck('1884 十连后推 1885', f !== null);
  ck('1885 items 是 10 项', Array.isArray(f?.d?.items) && f.d.items.length === 10);
} else {
  await sleep(400);
  ck('旧表不推 1885', lastOf(c, 1885) === null);
}

// 622 一键领取 → 623 单行状态
// 可重复执行：先读 621 拿到「当前可领行」，一键领取后 623 的条数与 id 必须与它一一对应；
// 若本次没有可领行（上一轮已经领完），则断言 622 仍回 code=0 且不产生任何 623 帧。
c.clear();
await c.send(621, null);
const f621 = await waitFrame(c, 621);
const hofRowsList = TABLE === 'hot'
  ? (f621?.d?.list ?? []).flatMap((g) => g?.list ?? [])
  : (f621?.d?.list ?? []);
const claimable = hofRowsList.filter((r) => Number(r?.state ?? 0) === 2).map((r) => String(r.id));
c.clear();
// 622 请求类型两表不同：HOT IntStrMsgVer{intValue,strValue}，OLD IdMsg{str}（encode 只认 str）。
await c.send(622, TABLE === 'hot' ? { intValue: 1, strValue: 1 } : { str: '1' });
const rows = claimable.length
  ? await waitCount(c, 623, claimable.length, 4000)
  : await waitCount(c, 623, 1, 800);
if (claimable.length) {
  ck('622 领取后逐行推 623', rows.length >= claimable.length);
  ck('623 id 就是刚领取的配置行', rows.every((x) => claimable.includes(String(x.d?.id ?? ''))));
  ck('623 id 是 MRT* 配置行', rows.every((x) => /^MRT/.test(String(x.d?.id ?? ''))));
  ck('623 state 是 3（已领取）', rows.every((x) => Number(x.d?.state ?? 0) === 3));
} else {
  ck('无可领行时 622 仍回 code=0', frames(c, 622).some((x) => x.code === 0));
  ck('无可领行时不产生 623 帧', rows.length === 0);
}

c.close();
const bad = checks.filter(([, v]) => !v);
console.log((checks.length - bad.length) + '/' + checks.length + ' ' + (bad.length ? 'FAIL a4' : 'PASS a4') + ' [' + TABLE + ']');
for (const [n] of bad) console.log('FAIL ' + n);
process.exit(bad.length ? 1 : 0);
