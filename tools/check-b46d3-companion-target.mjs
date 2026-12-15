// batch46D3：f1012 怪物/Boss 目标纳入伙伴 端到端探针（隔离服）。
// 断言（网络帧）：
//  1) f1012 刷出洛瑞安/塞勒纳斯；
//  2) 怪物 S2C_111（23001001）命中伙伴：actor id=伙伴、hurt>0、attackResult=1、death=0；
//  3) 伙伴掉血后 S2C_11 key24=actor.curHp、key24+key25 同帧（对齐 f1012 伙伴 11 形状）；
//  4) 伙伴 60012001 嘲讽后 actor.hatredName=洛瑞安，并在 5s 窗口内该怪改打洛瑞安；
//  5) 伙伴全程不死亡（death=0、不被 21 清理、HP>=1）。
// 用法：PORT=9399 WORLD_FILE=... SERVER_LOG=... node tools/check-b46d3-companion-target.mjs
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
if (!p1) { console.log('FAIL b46d3 missing test1'); process.exit(1); }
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
let seq = 9500;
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
const LR_NAME = '洛瑞安';
const SL_NAME = '塞勒纳斯';

await new Promise((res, rej) => { ws.once('open', res); ws.once('error', rej); });
await send(1, { accId: 'test1' });
await send(3, { str: String(p1.id) });
await sleep(600);
got.length = 0;
await send(201, { strValue: 'f1012', intValue: 94, intValue2: 14 });
await sleep(4200);
const rows = [];
for (const f of got.filter((x) => x.id === 16)) {
  for (const row of f.d?.players ?? []) {
    const pm = row?.playerMsg;
    if (pm && (pm.name === LR_NAME || pm.name === SL_NAME)) rows.push(row);
  }
}
const lrRow = rows.find((r) => r.playerMsg.name === LR_NAME);
const slRow = rows.find((r) => r.playerMsg.name === SL_NAME);
const lrId = String(lrRow?.playerMsg?.id ?? '');
const slId = String(slRow?.playerMsg?.id ?? '');
ck('f1012 刷出两名援助伙伴', !!lrId && !!slId, 'lr=' + lrId + ' sl=' + slId);
const compIds = new Set([lrId, slId]);
const compMaxHp = { [lrId]: Number(lrRow?.playerMsg?.maxHp ?? 0), [slId]: Number(slRow?.playerMsg?.maxHp ?? 0) };

// 靠近首领/小怪，等伙伴开打。
const tTp = Date.now();
await send(9, { str: 'tp,44,43' }, 300);
await sleep(22000);
const combatFrames = got.filter((f) => f.at >= tTp);

const isCompAttack = (f) => f.id === 111 && /^M/.test(String(f.d?.id ?? '')) && (f.d.actors ?? []).some((a) => compIds.has(String(a.id)));
const compHits = combatFrames.filter((f) => isCompAttack(f) && (f.d.actors ?? []).some((a) => compIds.has(String(a.id)) && Number(a.attackResult) === 1 && Number(a.hurt) > 0));
ck('怪物普攻伙伴（S2C_111 23001001 actor=伙伴、hurt>0）', compHits.length >= 1,
  'hits=' + compHits.length + ' sample=' + (compHits[0] ? String(compHits[0].d.id) + '->' + (compHits[0].d.actors ?? []).map((a) => String(a.id).slice(0, 12) + ':' + a.hurt + '/' + a.curHp).join(',') : '-'));

// S2C_11 与 111 actor.curHp 同步
let syncOk = false; let syncDetail = '';
for (const f of compHits) {
  for (const a of f.d.actors ?? []) {
    if (!compIds.has(String(a.id))) continue;
    const i0 = got.indexOf(f);
    const after = got.slice(i0 + 1).find((g) => g.id === 11 && String(g.d?.id) === String(a.id) && g.at - f.at <= 1000);
    if (!after) continue;
    const attrs = after.d.attrs ?? [];
    const hpAttr = attrs.find((x) => Number(x.key) === 24);
    const mpAttr = attrs.find((x) => Number(x.key) === 25);
    if (hpAttr && String(hpAttr.value) === String(a.curHp) && mpAttr) {
      syncOk = true; syncDetail = String(a.id).slice(0, 12) + ' curHp=' + a.curHp + ' 11@+' + (after.at - f.at) + 'ms';
      break;
    }
  }
  if (syncOk) break;
}
ck('伙伴掉血 S2C_11 key24=actor.curHp 且与 key25 同帧', syncOk, syncDetail);
const comp11 = got.filter((f) => f.id === 11 && compIds.has(String(f.d?.id)));
// 注：46D2 既有 MP 扣减/回复帧为仅 key25（见 46D2 报告）；本批掉血帧按 46D1 推 key24+key25。
// 官服 f1012 伙伴 S2C_11 213 帧均同时带 key24/key25 —— 本断言保证所有含 HP(key24) 的帧同时带 key25。
const comp11HpFrames = comp11.filter((f) => (f.d.attrs ?? []).some((a) => Number(a.key) === 24));
const comp11Shape = comp11HpFrames.length > 0 && comp11HpFrames.every((f) => {
  const ks = (f.d.attrs ?? []).map((a) => Number(a.key));
  return ks.includes(24) && ks.includes(25);
});
ck('伙伴掉血 S2C_11 含 key24 的帧均同时带 key25（对齐 f1012 形状）', comp11Shape, 'hpFrames=' + comp11HpFrames.length + ' all=' + comp11.length);
const hpDropSeen = comp11.some((f) => (f.d.attrs ?? []).some((a) => Number(a.key) === 24 && Number(a.value) > 0 && Number(a.value) < (compMaxHp[String(f.d.id)] || Infinity)));
ck('伙伴 HP 低于满血（掉血状态已下发）', hpDropSeen);

// 嘲讽：伙伴 60012001 施放 -> actors.hatredName=洛瑞安 -> 5s 内该怪改打洛瑞安
const taunts = combatFrames.filter((f) => f.id === 111 && String(f.d?.id) === lrId && String(f.d?.skillId) === '60012001');
const tauntHatredActors = [];
for (const f of taunts) for (const a of f.d.actors ?? []) if (a.hatredName === LR_NAME && /^M/.test(String(a.id))) tauntHatredActors.push({ m: String(a.id), at: f.at });
ck('伙伴 60012001 嘲讽：怪物 actor.hatredName=洛瑞安', taunts.length >= 1 && tauntHatredActors.length >= 1,
  'taunts=' + taunts.length + ' hatred=' + tauntHatredActors.map((x) => x.m).join(','));
let tauntTransfer = '';
for (const ta of tauntHatredActors) {
  const hit = combatFrames.find((f) => f.id === 111 && String(f.d?.id) === ta.m && f.at > ta.at && f.at - ta.at <= 5200
    && (f.d.actors ?? []).some((a) => String(a.id) === lrId && Number(a.attackResult) === 1));
  if (hit) { tauntTransfer = ta.m + ' +' + (hit.at - ta.at) + 'ms -> 洛瑞安 hurt=' + (hit.d.actors ?? []).find((a) => String(a.id) === lrId)?.hurt; break; }
}
ck('嘲讽后 5s 内被嘲讽怪改打洛瑞安', !!tauntTransfer, tauntTransfer);

// 死亡口径：无死亡样本 -> 1 血保底不死亡
const compDeath = combatFrames.some((f) => f.id === 111 && (f.d.actors ?? []).some((a) => compIds.has(String(a.id)) && Number(a.death) === 1));
const compRemoved = combatFrames.some((f) => f.id === 21 && (f.d?.strs ?? []).some((s) => compIds.has(String(s))));
const minHp = comp11.reduce((mn, f) => Math.min(mn, ...(f.d.attrs ?? []).filter((a) => Number(a.key) === 24).map((a) => Number(a.value))), Infinity);
ck('伙伴全程不死亡/不被清理/HP>=1（1 血保底口径）', !compDeath && !compRemoved && (minHp >= 1 || minHp === Infinity), 'death=' + compDeath + ' removed=' + compRemoved + ' minHp=' + minHp);

if (SERVER_LOG) {
  try {
    const logTxt = readFileSync(SERVER_LOG, 'utf8');
    const hitLogs = logTxt.split('\n').filter((l) => l.includes('MOB HIT COMPANION'));
    console.log('LOG_MOB_HIT_COMPANION ' + hitLogs.length);
    for (const l of hitLogs.slice(-8)) console.log('LOG ' + l);
    const errs = logTxt.split('\n').filter((l) => /COMPANION ERROR|\bERROR\b/.test(l) && !l.includes('ERRORLOG'));
    ck('服务端日志无 COMPANION ERROR/ERROR', errs.length === 0, errs.slice(0, 3).join(' | '));
  } catch { /* ignore */ }
}
const pass = checks.filter((c) => c[1]).length;
console.log('B46D3_COMPANION_TARGET ' + (pass === checks.length ? 'GREEN' : 'RED') + ' ' + pass + '/' + checks.length);
process.exit(pass === checks.length ? 0 : 1);
