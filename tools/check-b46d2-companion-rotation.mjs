// batch46D2：f1012 援助伙伴技能轮转端到端探针（隔离服）。
// 断言（网络帧，不依赖日志）：
//  1) 进图后两名伙伴按 skillQuick 顺序自动放技能（洛瑞安 60003→60002→60009，塞勒纳斯 20007→20005）；
//  2) 靠近首领后按 quick 顺序放进攻技能（洛瑞安 60004 起、塞勒纳斯 20004 起）；
//  3) 每次施法先收到 S2C_11 key25 扣蓝（扣量=SkillData.expend），随后 S2C_111 同技能；
//  4) 同技能再次施放间隔 >= 表内 CD（20016 用实测 2800ms）；
//  5) 首领死亡后不再出现对该怪的 actor；传送脱战后不再出现进攻技能施放。
// 用法：PORT=9399 WORLD_FILE=... SERVER_LOG=... node tools/check-b46d2-companion-rotation.mjs
import WebSocket from 'ws';
import protobuf from 'protobufjs';
import { readFileSync } from 'node:fs';

const HOST = process.env.HOST ?? '127.0.0.1';
const PORT = Number(process.env.PORT ?? 9399);
const WORLD = process.env.WORLD_FILE ?? 'server/data/world.json';
const SERVER_LOG = process.env.SERVER_LOG ?? '';
const DIR = 'proto/hot/';
const root = protobuf.loadSync(DIR + 'gamepb.proto');
const msgmap = JSON.parse(readFileSync(DIR + 'msgmap.json', 'utf8'));
const world = JSON.parse(readFileSync(WORLD, 'utf8'));
const p1 = world.players.find((x) => x.accountId === 'test1');
if (!p1) { console.log('FAIL b46d2 missing test1'); process.exit(1); }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const frame = (id, uuid, body) => {
  const b = Buffer.alloc(8 + body.length);
  b.writeInt16LE(body.length + 6, 0); b.writeInt16LE(3, 2); b.writeInt16LE(id, 4); b.writeInt16LE(uuid, 6);
  Buffer.from(body).copy(b, 8); return b;
};
const enc = (id, o) => {
  if (o === null || o === undefined) return Buffer.alloc(0);
  const n = msgmap.req[String(id)];
  if (!n) return Buffer.alloc(0);
  const t = root.lookupType(n);
  return Buffer.from(t.encode(t.fromObject(o)).finish());
};
const dec = (id, buf) => {
  const n = msgmap.resp[String(id)] ?? msgmap.req[String(id)];
  if (!n) return null;
  const t = root.lookupType(n);
  return t.toObject(t.decode(buf), { longs: Number, defaults: false });
};
const ws = new WebSocket('ws://' + HOST + ':' + PORT);
const got = [];
let seq = 9400;
ws.on('message', (raw) => {
  const b = Buffer.from(raw);
  const len = b.readInt32LE(0), id = b.readUInt16LE(6), uuid = b.readUInt16LE(8);
  let d = null;
  if (len > 6) { try { d = dec(id, b.subarray(14)); } catch { /* ignore */ } }
  got.push({ id, uuid, d, at: Date.now() });
});
const send = async (id, o, ms = 150) => { ws.send(frame(id, seq++, enc(id, o))); if (ms) await sleep(ms); };
const checks = [];
const ck = (name, ok, extra = '') => { checks.push([name, !!ok]); console.log((ok ? 'PASS ' : 'FAIL ') + name + (extra ? ' | ' + extra : '')); };
const LR_QUICK = ['60003001', '60004001', '60005001', '60002001', '60008001', '60009001', '60011001', '60012001', '60001001', '60017001'];
const SL_QUICK = ['20007001', '20005001', '20004001', '20022001', '20018001', '20016001'];
const COST = { 60003001: 100, 60004001: 100, 60005001: 300, 60002001: 100, 60008001: 100, 60009001: 100, 60011001: 100, 60012001: 100, 60001001: 200, 60017001: 100, 20007001: 50, 20005001: 50, 20004001: 150, 20022001: 200, 20018001: 150, 20016001: 50 };
const CD = { 60003001: 120000, 60004001: 5000, 60005001: 5000, 60002001: 120000, 60008001: 45000, 60009001: Infinity, 60011001: 10000, 60012001: 30000, 60001001: 1000, 60017001: 4500, 20007001: 120000, 20005001: 120000, 20004001: 5000, 20022001: 9000, 20018001: 6000, 20016001: 2800 };
const OFFENSIVE = new Set(['60004001', '60008001', '60011001', '60012001', '60001001', '60017001', '20004001', '20022001', '20018001', '20016001']);

await new Promise((res, rej) => { ws.once('open', res); ws.once('error', rej); });
await send(1, { accId: 'test1' });
await send(3, { str: String(p1.id) });
await sleep(600);
got.length = 0;
await send(201, { strValue: 'f1012', intValue: 94, intValue2: 14 });
await sleep(4600);
const rows = [];
for (const f of got.filter((x) => x.id === 16)) {
  for (const row of f.d?.players ?? []) {
    const pm = row?.playerMsg;
    if (pm && (pm.name === '洛瑞安' || pm.name === '塞勒纳斯')) rows.push(row);
  }
}
const lrRow = rows.find((r) => r.playerMsg.name === '洛瑞安');
const slRow = rows.find((r) => r.playerMsg.name === '塞勒纳斯');
const lrId = String(lrRow?.playerMsg?.id ?? '');
const slId = String(slRow?.playerMsg?.id ?? '');
ck('f1012 刷出两名援助伙伴', !!lrId && !!slId, 'lr=' + lrId + ' sl=' + slId);

// 解析网络帧：伙伴 S2C_11 key25 下降 = 一次施法扣蓝；随后 300ms 内的 S2C_111 即该次施法。
const casts = [];
function extractCasts(fromIdx = 0, toIdx = got.length) {
  const mp = { [lrId]: 1000, [slId]: 1000 };
  const out = [];
  for (let i = 0; i < got.length; i++) {
    const f = got[i];
    if (f.id === 11 && (String(f.d?.id) === lrId || String(f.d?.id) === slId)) {
      const id = String(f.d.id);
      for (const a of f.d.attrs ?? []) {
        if (a.key !== 25) continue;
        const v = Number(a.value);
        if (Number.isFinite(v) && v < mp[id]) {
          const drop = mp[id] - v;
          const cast = got.slice(i + 1).find((g) => g.id === 111 && String(g.d?.id) === id && g.at - f.at <= 300);
          if (cast && i >= fromIdx && i < toIdx) out.push({ id, at: f.at, mpAfter: v, drop, skillId: String(cast.d.skillId), castIdx: got.indexOf(cast) });
        }
        if (Number.isFinite(v)) mp[id] = v;
      }
    }
  }
  return out;
}
let allCasts = extractCasts(0, got.length);
let lrCasts = allCasts.filter((c) => c.id === lrId);
let slCasts = allCasts.filter((c) => c.id === slId);
ck('伙伴首个技能按 skillQuick 第 0 格：洛瑞安 60003001 / 塞勒纳斯 20007001',
  lrCasts[0]?.skillId === '60003001' && slCasts[0]?.skillId === '20007001',
  'lr=' + (lrCasts[0]?.skillId ?? '-') + ' sl=' + (slCasts[0]?.skillId ?? '-'));
const orderOk = (list, quick) => list.every((c) => quick.includes(c.skillId));
ck('伙伴技能均来自官方 skillQuick', orderOk(lrCasts, LR_QUICK) && orderOk(slCasts, SL_QUICK), 'lr=' + lrCasts.map((c) => c.skillId).join(',') + ' sl=' + slCasts.map((c) => c.skillId).join(','));
ck('每次施法扣蓝=SkillData.expend', allCasts.every((c) => c.drop === COST[c.skillId]), allCasts.map((c) => c.skillId + ':-' + c.drop).join(' '));

// 靠近首领（44,44），等伙伴归位并交战。
const tBeforeTp = Date.now();
await send(9, { str: 'tp,44,43' }, 300);
await sleep(9000);
const postTp = extractCasts(0, got.length).filter((c) => c.at >= tBeforeTp);
const lrOff = postTp.filter((c) => c.id === lrId && OFFENSIVE.has(c.skillId));
const slOff = postTp.filter((c) => c.id === slId && OFFENSIVE.has(c.skillId));
ck('靠近首领后洛瑞安按 quick 顺序放进攻技能（60004 起）', lrOff.length > 0 && lrOff[0].skillId === '60004001', lrOff.slice(0, 6).map((c) => c.skillId).join(','));
ck('靠近首领后塞勒纳斯按 quick 顺序放进攻技能（20004 起）', slOff.length > 0 && slOff[0].skillId === '20004001', slOff.slice(0, 6).map((c) => c.skillId).join(','));
ck('战斗中出现多技能轮转（两名伙伴均 >=2 种进攻技能）',
  new Set(lrOff.map((c) => c.skillId)).size >= 2 && new Set(slOff.map((c) => c.skillId)).size >= 2,
  'lr=' + [...new Set(lrOff.map((c) => c.skillId))].join(',') + ' sl=' + [...new Set(slOff.map((c) => c.skillId))].join(','));
// 首次出现顺序应严格按 skillQuick 升序（后续循环由 CD/蓝量/条件决定重新选择）。
const firstAppearanceAscending = (list, quick) => {
  const seen = [];
  // 60011001 愤怒之剑有目标生命值 <20% 条件（表内 desc1），首次出现时机由目标血量决定，不参与顺序断言。
  for (const c of list) if (c.skillId !== '60011001' && !seen.includes(c.skillId)) seen.push(c.skillId);
  const idx = seen.map((s) => quick.indexOf(s));
  return idx.every((v, i) => i === 0 || idx[i - 1] < v);
};
ck('进攻技能首次出现顺序按 skillQuick 升序', firstAppearanceAscending(lrOff, LR_QUICK) && firstAppearanceAscending(slOff, SL_QUICK),
  'lr=' + [...new Set(lrOff.map((c) => c.skillId))].join(',') + ' sl=' + [...new Set(slOff.map((c) => c.skillId))].join(','));
allCasts = extractCasts(0, got.length);
lrCasts = allCasts.filter((c) => c.id === lrId);
slCasts = allCasts.filter((c) => c.id === slId);
ck('每次施法扣蓝=SkillData.expend（含战斗段）', allCasts.every((c) => c.drop === COST[c.skillId]), allCasts.length + ' casts');
const firstOrder = (list, ids) => {
  const seq = [];
  for (const c of list) if (ids.includes(c.skillId) && !seq.includes(c.skillId)) seq.push(c.skillId);
  return seq.join(',');
};
ck('增益技能首次出现顺序按 skillQuick：洛瑞安 60003→60002→60009 / 塞勒纳斯 20007→20005',
  firstOrder(lrCasts, ['60003001', '60002001', '60009001']) === '60003001,60002001,60009001'
  && firstOrder(slCasts, ['20007001', '20005001']) === '20007001,20005001',
  'lr=' + firstOrder(lrCasts, ['60003001', '60002001', '60009001']) + ' sl=' + firstOrder(slCasts, ['20007001', '20005001']));
// CD：同伙伴同技能相邻施法间隔 >= 表内 cd（-300ms 网络/日志抖动）。
let cdOk = true; let cdDetail = '';
for (const [id, list] of [[lrId, allCasts.filter((c) => c.id === lrId)], [slId, allCasts.filter((c) => c.id === slId)]]) {
  for (const sid of new Set(list.map((c) => c.skillId))) {
    const times = list.filter((c) => c.skillId === sid).map((c) => c.at);
    for (let i = 1; i < times.length; i++) {
      const gap = times[i] - times[i - 1];
      if (Number.isFinite(CD[sid]) && gap < CD[sid] - 300) { cdOk = false; cdDetail += sid + ':gap' + gap + '<' + CD[sid] + ' '; }
    }
  }
}
ck('同技能 CD 间隔 >= 表内 CD（20016 实测兜底 2800）', cdOk, cdDetail || 'ok');
const mpRegen = got.some((f) => f.id === 11 && String(f.d?.id) === lrId && (f.d.attrs ?? []).some((a) => a.key === 25 && Number(a.value) > 0) && f.d.attrs.some((a) => a.key === 25));
ck('伙伴蓝量有 S2C_11 推送（扣蓝/回蓝）', mpRegen, 'frames=' + got.filter((f) => f.id === 11).length);
// 目标死亡：至少有一只怪被伙伴技能打死；死亡后不得再次出现在伙伴 111 actor 中。
const comp111 = got.filter((f) => f.id === 111 && (String(f.d?.id) === lrId || String(f.d?.id) === slId));
const deadIds = {};
for (const f of comp111) for (const a of f.d.actors ?? []) if (Number(a.death) === 1) deadIds[String(a.id)] = f.at;
ck('伙伴技能击杀目标（出现 actor.death=1）', Object.keys(deadIds).length > 0, Object.keys(deadIds).join(','));
let deadRetarget = '';
for (const f of comp111) for (const a of f.d.actors ?? []) {
  const t = deadIds[String(a.id)];
  if (t !== undefined && f.at > t + 50) deadRetarget += String(a.id) + '@' + f.at + ' ';
}
ck('目标死亡后不再成为伙伴技能 actor（目标死亡停止）', Object.keys(deadIds).length > 0 && deadRetarget === '', deadRetarget || 'ok');

// 脱战：传送回入口，伙伴归位后不再放进攻技能。
await send(9, { str: 'tp,94,14' }, 300);
const tBack = Date.now();
await sleep(4500);
const afterBack = extractCasts(0, got.length).filter((c) => c.at > tBack + 1800);
const offAfter = afterBack.filter((c) => OFFENSIVE.has(c.skillId));
ck('脱战后不再放进攻技能', offAfter.length === 0, offAfter.map((c) => c.skillId).join(','));

if (SERVER_LOG) {
  try {
    const logTxt = readFileSync(SERVER_LOG, 'utf8');
    const lines = logTxt.split('\n').filter((l) => l.includes('FUBEN COMPANION SKILL'));
    console.log('LOG_SKILLS ' + lines.length);
    for (const l of lines.slice(-20)) console.log('LOG ' + l);
  } catch { /* ignore */ }
}
const pass = checks.filter((c) => c[1]).length;
console.log('B46D2_COMPANION_ROTATION ' + (pass === checks.length ? 'GREEN' : 'RED') + ' ' + pass + '/' + checks.length);
process.exit(pass === checks.length ? 0 : 1);
