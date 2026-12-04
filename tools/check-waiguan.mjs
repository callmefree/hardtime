// tools/check-waiguan.mjs — 第 129 轮 外观 WaiGuan 族 521/523/525/526 + S2C_524 验证（只读、可复跑）
// 用法：
//   node --experimental-strip-types tools/check-waiguan.mjs --unit
//   TABLE=hot PORT=9106 WORLD_FILE=/workspace/.tmp/r129/world.json node tools/check-waiguan.mjs
// 本探针会写库（解锁/升级会扣材料并改外观状态），重跑前先跑 /workspace/.tmp/r129/reset.sh 重建 fixture。
// 注意：WORLD_FILE 必须与测试服 WORLD_FILE 指向同一份存档，材料数断言取自这份存档。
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

const player = (extra) => Object.assign({ id: 'p1', name: '甲', lv: 51, vocation: 1, race: 1, items: [], skills: [] }, extra || {});
const sumTemp = (p, tid) => (p.items || []).filter((i) => i.tempId === tid).reduce((n, i) => n + i.count, 0);
const usingOf = (payload, id) => (payload.waiGuan || []).find((r) => r.id === id);

if (UNIT) {
  const m = await import('../server/src/modules/bag_equip/waiguan.ts');
  const checks = [];
  const ck = (n, c) => checks.push([n, !!c]);

  ck('六表行数 104/157/99/11/10/18', [0, 1, 2, 3, 4, 5].map((t) => m.wgRows(t).length).join(',') === '104,157,99,11,10,18');
  ck('WG_TYPES 0..5', m.WG_TYPES.join(',') === '0,1,2,3,4,5');
  const tx3 = m.wgRow(0, 'TXID0003');
  ck('TXID0003 消耗 I0070001x1 maxLv10', tx3.cost.tempId === 'I0070001' && tx3.cost.count === 1 && tx3.maxLv === 10);
  ck('CHID0026 是默认称号(job0/race0)', m.wgRow(1, 'CHID0026').def === true && m.wgRow(1, 'CHID0026').job === 0);
  const skin = m.wgRow(2, 'PFID0001');
  ck('皮肤 PFID0001 maxStar5 且解锁消耗 I0110001', skin.maxLv === 5 && skin.cost.tempId === 'I0110001');
  ck('皮肤 lv0 升星消耗走 PiFuAdvenData(I0030017)', m.wgUpgradeCost(2, 'PFID0001', 0).tempId === 'I0030017' && m.wgUpgradeCost(2, 'PFID0001', 0).count === 1);
  ck('皮肤 lv5 无升级行 -> null', m.wgUpgradeCost(2, 'PFID0001', 5) === null);
  ck('TXID0003 满级(10) -> null', m.wgUpgradeCost(0, 'TXID0003', 10) === null);
  ck('maxLv=0 的称号不可升级', m.wgUpgradeCost(1, 'CHID0026', 1) === null);

  const p1 = player();
  const s1 = m.wgSummary(p1);
  ck('种子：头像 TXID0022 已穿', s1[0].using === 'TXID0022' && s1[0].owned === 1);
  ck('种子：称号 CHID0026 已穿', s1[1].using === 'CHID0026');
  ck('种子：皮肤无拥有(职业不匹配)', s1[2].owned === 0 && s1[2].using === '');
  ck('种子：头像框 TXKID0001 已穿', s1[3].using === 'TXKID0001');
  ck('种子：气泡 QPKID0001 已穿', s1[4].using === 'QPKID0001');
  ck('种子：技能特效无拥有', s1[5].owned === 0);
  const pay0 = m.wgPayload(p1, 0);
  ck('S2C_524 头像全量 104 行', pay0.type === 0 && pay0.waiGuan.length === 104);
  ck('未拥有发 Locked(0)、已穿发 Using(3)', usingOf(pay0, 'TXID0003').status === 0 && usingOf(pay0, 'TXID0022').status === 3);
  ck('每个 type 只有一个 status=3', m.WG_TYPES.every((t) => m.wgPayload(p1, t).waiGuan.filter((r) => r.status === 3).length <= 1));
  ck('已拥有未穿的 lv 从 1 起', usingOf(pay0, 'TXID0022').lv === 1);
  ck('wgAllPayloads 六桶', m.wgAllPayloads(p1).length === 6 && m.wgAllPayloads(p1).map((x) => x.type).join(',') === '0,1,2,3,4,5');

  ck('解锁计划 ok 且带消耗', m.wgUnlockPlan(p1, 0, 'TXID0003').ok === true && m.wgUnlockPlan(p1, 0, 'TXID0003').cost.tempId === 'I0070001');
  ck('已拥有 -> already-owned', m.wgUnlockPlan(p1, 0, 'TXID0022').reason === 'already-owned');
  ck('未知 id -> unknown-waiguan', m.wgUnlockPlan(p1, 0, 'TXID9999').reason === 'unknown-waiguan');
  const otherJob = m.wgRows(2).find((r) => r.job > 0 && r.job !== 1);
  ck('皮肤跨职业 -> job-mismatch', !!otherJob && m.wgUnlockPlan(p1, 2, otherJob.id).reason === 'job-mismatch');
  ck('未拥有不可穿 -> not-owned', m.wgWear(p1, 0, 'TXID0003').reason === 'not-owned');
  ck('未拥有不可升 -> not-owned', m.wgUpgradePlan(p1, 0, 'TXID0003').reason === 'not-owned');

  const p2 = player();
  m.wgEnsure(p2);
  m.wgUnlockApply(p2, 0, 'TXID0003');
  ck('解锁后 ownership=2 且 lv1', m.wgOwnedCount(p2, 0) === 2 && m.wgStateOf(p2).items.TXID0003.lv === 1);
  const wear1 = m.wgWear(p2, 0, 'TXID0003');
  ck('穿戴成功且旧头像转 1', wear1.ok === true && m.wgStateOf(p2).items.TXID0022.status === 1 && m.wgUsingId(p2, 0) === 'TXID0003');
  ck('重复穿戴 -> already-using', m.wgWear(p2, 0, 'TXID0003').reason === 'already-using');
  m.wgUpgradeApply(p2, 0, 'TXID0003');
  ck('升级后 lv=2 且下一级消耗来自 lv2 行', m.wgStateOf(p2).items.TXID0003.lv === 2 && m.wgUpgradeCost(0, 'TXID0003', 2) !== null);
  ck('头像不允许卸下 -> avatar-required', m.wgUnequip(p2, 'TXID0003').reason === 'avatar-required');
  const unTk = m.wgUnequip(p2, 'TXKID0001');
  ck('头像框可卸下且 using 清空', unTk.ok === true && m.wgUsingId(p2, 3) === '' && m.wgStateOf(p2).items.TXKID0001.status === 1);
  ck('再卸一次 -> not-using', m.wgUnequip(p2, 'TXKID0001').reason === 'not-using');
  ck('重穿头像框成功', m.wgWear(p2, 3, 'TXKID0001').ok === true);

  // r319 方案 2：v115 补齐行与 ItemData 外键自包含离线校验（不依赖 .tmp）
  ck('v115 补齐样本行齐全',
    !!m.wgRow(0, 'TXID0113') && !!m.wgRow(1, 'CHID0156') && !!m.wgRow(2, 'PFID9999')
    && !!m.wgRow(3, 'TXKID0011') && !!m.wgRow(4, 'QPKID0010') && !!m.wgRow(5, 'JNTX10018')
    && !!m.wgUpgradeCost(1, 'CHID0145', 3) && !!m.wgUpgradeCost(2, 'PFID9999', 4));
  const itemIds = new Set(readFileSync(new URL('../server/data/config/ItemData.txt', import.meta.url), 'utf8')
    .split(/\r?\n/).slice(2).filter((l) => l.trim()).map((l) => l.split('\u0060')[0]));
  const missingItemCosts = m.WG_TYPES.flatMap((t) => m.wgRows(t))
    .filter((r) => r.cost && r.cost.tempId !== 'I9999999' && !itemIds.has(r.cost.tempId));
  ck('外观解锁道具均在 ItemData 内', missingItemCosts.length === 0);

  const pass = checks.filter((x) => x[1]).length;
  for (const [n, ok] of checks) if (!ok) console.log('FAIL ' + n);
  console.log('unit ' + pass + '/' + checks.length);
  console.log(pass === checks.length ? 'PASS waiguan-unit' : 'FAIL waiguan-unit');
  process.exit(pass === checks.length ? 0 : 1);
}

const root = protobuf.loadSync(DIR + 'gamepb.proto');
const msgmap = JSON.parse(readFileSync(DIR + 'msgmap.json', 'utf8'));
const world = JSON.parse(readFileSync(WORLD, 'utf8'));
const hero = world.players.find((p) => p.accountId === 'test1');
if (!hero) { console.log('FAIL waiguan (missing test1 in ' + WORLD + ')'); process.exit(1); }
const beforeI0070001 = (hero.items || []).filter((i) => i.tempId === 'I0070001').reduce((n, i) => n + i.count, 0);

const frame = (id, uuid, body) => {
  const b = Buffer.alloc(8 + body.length);
  b.writeInt16LE(body.length + 6, 0); b.writeInt16LE(3, 2); b.writeInt16LE(id, 4); b.writeInt16LE(uuid, 6);
  Buffer.from(body).copy(b, 8); return b;
};
const enc = (id, o) => { const n = msgmap.req[String(id)]; if (!n || o === null) return Buffer.alloc(0); const t = root.lookupType(n); return Buffer.from(t.encode(t.fromObject(o)).finish()); };
const dec = (id, buf) => { const n = msgmap.resp[String(id)]; if (!n) return null; const t = root.lookupType(n); return t.toObject(t.decode(buf), { longs: Number, defaults: false }); };
const WATCH = new Set([3, 4, 20, 524]);

function client() {
  const ws = new WebSocket('ws://' + HOST + ':' + PORT);
  let seq = 1001; let netError = false;
  const got = [];
  let resolveOpen; const opened = new Promise((r) => { resolveOpen = r; });
  ws.on('open', () => resolveOpen());
  ws.on('error', () => { netError = true; resolveOpen(); });
  ws.on('message', (raw) => {
    const b = Buffer.from(raw);
    const id = b.readUInt16LE(6); const uuid = b.readUInt16LE(8);
    const code = b.length >= 14 ? b.readInt32LE(10) : 0;
    const body = b.length > 14 ? b.subarray(14) : Buffer.alloc(0);
    let obj = null;
    if (WATCH.has(id) && body.length) { try { obj = dec(id, body); } catch (e) { obj = { __decodeError: String(e) }; } }
    got.push({ id, uuid, code, obj, len: b.length });
  });
  return {
    ws, got,
    open: opened,
    get error() { return netError; },
    send(id, o) { const u = seq++; ws.send(frame(id, u, enc(id, o))); return u; },
    close() { try { ws.close(); } catch (e) {} },
  };
}

const waitF = async (c, id, uuid, ms) => {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    const f = c.got.find((x) => x.id === id && (uuid === undefined || x.uuid === uuid));
    if (f) return f;
    if (c.error) return null;
    await sleep(40);
  }
  return null;
};

const waitFrom = async (c, id, from, ms) => {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    const f = c.got.slice(from).find((x) => x.id === id);
    if (f) return f;
    if (c.error) return null;
    await sleep(40);
  }
  return null;
};

const checks = [];
const ck = (n, c) => checks.push([n, !!c]);
const c = client();
await c.open;
if (c.error) { console.log('FAIL waiguan (connect ' + HOST + ':' + PORT + ')'); process.exit(1); }
c.send(1, { accId: 'test1' });
const auth = await waitF(c, 1, undefined, 8000);
ck('登录鉴权 S2C_1 code=0', auth && auth.code === 0);
c.send(3, { str: hero.id });
const login = await waitF(c, 3, undefined, 8000);
ck('进入角色 S2C_3 code=0', login && login.code === 0);
// 外观桶挂在 S2C_4（EnterGameRes.waiGuans=28）上，不在 S2C_3（LoginPlayerRes 没有这个字段）
const scene = await waitF(c, 4, undefined, 8000);
ck('登录下发 S2C_4', !!scene && scene.code === 0);
const buckets = (scene && scene.obj && scene.obj.waiGuans) || [];
ck('登录下发六个外观桶', buckets.length === 6 && buckets.map((b) => b.type).join(',') === '0,1,2,3,4,5');
ck('登录头像桶 104 行 / 称号桶 157 行', buckets[0] && buckets[0].waiGuan.length === 104 && buckets[1] && buckets[1].waiGuan.length === 157);

// 1) 521 解锁 TXID0003（消耗 I0070001x1）
let from = c.got.length;
const u521 = c.send(521, { intValue: 0, strValue: 'TXID0003' });
const r521 = await waitF(c, 521, u521, 8000);
ck('521 解锁 code=0', r521 && r521.code === 0);
const p524a = await waitFrom(c, 524, from, 8000);
ck('解锁后推 S2C_524(code=0)', p524a && p524a.code === 0 && p524a.obj && p524a.obj.type === 0);
ck('524 里 TXID0003 变 Unlocked(1)', p524a && usingOf(p524a.obj, 'TXID0003').status === 1);

// 2) 523 穿戴 TXID0003
from = c.got.length;
const u523 = c.send(523, { intValue: 0, strValue: 'TXID0003' });
const r523 = await waitF(c, 523, u523, 8000);
ck('523 穿戴 code=0', r523 && r523.code === 0);
const p524b = await waitFrom(c, 524, from, 8000);
ck('穿戴后 524 唯一 Using 是 TXID0003', p524b && usingOf(p524b.obj, 'TXID0003').status === 3 && usingOf(p524b.obj, 'TXID0022').status === 1);

// 3) 525 升级 TXID0003 lv1 -> lv2
from = c.got.length;
const u525 = c.send(525, { intValue: 0, strValue: 'TXID0003' });
const r525 = await waitF(c, 525, u525, 8000);
ck('525 升级 code=0', r525 && r525.code === 0);
const p524c = await waitFrom(c, 524, from, 8000);
ck('升级后 524 里 lv=2', p524c && usingOf(p524c.obj, 'TXID0003').lv === 2);

// 4) 526 卸下头像必须被拒（ChatManager 对 getUseingCfgByType(0) 无守卫）
from = c.got.length;
const u526b = c.send(526, { str: 'TXID0003' });
const r526b = await waitF(c, 526, u526b, 8000);
ck('526 卸头像 code!=0', r526b && r526b.code !== 0);
const p524d = await waitFrom(c, 524, from, 8000);
ck('拒绝后头像仍是 Using', p524d && usingOf(p524d.obj, 'TXID0003').status === 3);

// 5) 526 卸下未穿戴的条目被拒
const u526c = c.send(526, { str: 'TXID0005' });
const r526c = await waitF(c, 526, u526c, 8000);
ck('526 未穿戴 code!=0', r526c && r526c.code !== 0);

// 6) 521 重复解锁 / 未知条目都被拒
const u521b = c.send(521, { intValue: 0, strValue: 'TXID0003' });
const r521b = await waitF(c, 521, u521b, 8000);
ck('521 重复解锁 code!=0', r521b && r521b.code !== 0);
const u521c = c.send(521, { intValue: 0, strValue: 'TXID9999' });
const r521c = await waitF(c, 521, u521c, 8000);
ck('521 未知外观 code!=0', r521c && r521c.code !== 0);

// 7) 525 未拥有条目被拒
const u525b = c.send(525, { intValue: 0, strValue: 'TXID0004' });
const r525b = await waitF(c, 525, u525b, 8000);
ck('525 未拥有 code!=0', r525b && r525b.code !== 0);

// 8) 头像框可卸可重穿（type=3）
from = c.got.length;
const u526d = c.send(526, { str: 'TXKID0001' });
const r526d = await waitF(c, 526, u526d, 8000);
ck('526 卸头像框 code=0', r526d && r526d.code === 0);
const p524e = await waitFrom(c, 524, from, 8000);
ck('卸下后 524 type=3 无 Using', p524e && p524e.obj.type === 3 && (p524e.obj.waiGuan || []).every((r) => r.status !== 3));
from = c.got.length;
const u523b = c.send(523, { intValue: 3, strValue: 'TXKID0001' });
const r523b = await waitF(c, 523, u523b, 8000);
ck('523 重穿头像框 code=0', r523b && r523b.code === 0);
const p524f = await waitFrom(c, 524, from, 8000);
ck('重穿后 524 type=3 TXKID0001 Using', p524f && usingOf(p524f.obj, 'TXKID0001').status === 3);

// 9) 材料真的扣了（解锁 1 + 升级 1 = 2 个 I0070001）
c.close();
await sleep(1300);
const after = JSON.parse(readFileSync(WORLD, 'utf8')).players.find((p) => p.accountId === 'test1');
const afterI0070001 = (after.items || []).filter((i) => i.tempId === 'I0070001').reduce((n, i) => n + i.count, 0);
ck('I0070001 扣 2（解锁+升级）', beforeI0070001 - afterI0070001 === 2);
ck('外观存档落了 TXID0003', !!(after.waiGuan && after.waiGuan.items && after.waiGuan.items.TXID0003));

const pass = checks.filter((x) => x[1]).length;
for (const [n, ok] of checks) if (!ok) console.log('FAIL ' + n);
console.log('e2e ' + pass + '/' + checks.length);
console.log(pass === checks.length ? 'PASS waiguan' : 'FAIL waiguan');
process.exit(pass === checks.length ? 0 : 1);
