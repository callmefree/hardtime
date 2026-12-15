// batch46E：f1012 四 Boss 技能端到端探针（隔离服）。
// 断言：
//  1) Bs2020001/2/4 分别释放 24001010/24002014/24002016：startSing=1 起手帧（预警）→ startSing=0 伤害帧；
//     startSing=1 actors {hurt:0, attackResult:0, status:0, hatredName:当前目标名}，自/释放/目标像素齐全；
//  2) 读条约 3000ms（AI tick 1s，允许 2.8~4.8s）；玩家在范围内被打 hurt>0；24002016 同时命中两伙伴（复 46D3）；
//  3) 躲避：第二次读条期间把玩家/伙伴移出范围，结算帧不含玩家、无伤害；
//  4) Bs2020003 无 24xxxxx 技能帧（只普攻 23001001）；
//  5) 服务端日志有 BOSS SKILL CAST/HIT 且无 ERROR。
// 用法：PORT=9399 WORLD_FILE=... SERVER_LOG=... node tools/check-b46e-f1012-boss-skills.mjs
import WebSocket from 'ws';
import protobuf from 'protobufjs';
import { readFileSync } from 'node:fs';

const HOST = process.env.HOST ?? '127.0.0.1';
const PORT = Number(process.env.PORT ?? 9399);
const WORLD = process.env.WORLD_FILE ?? 'server/data/world.json';
const SERVER_LOG = process.env.SERVER_LOG ?? '';
const DIR = (process.env.PROTO_DIR ?? 'hot') === 'hot' ? 'proto/hot/' : 'proto/';
const root = protobuf.loadSync(DIR + 'gamepb.proto');
const msgmap = JSON.parse(readFileSync(DIR + 'msgmap.json', 'utf8'));
const world = JSON.parse(readFileSync(WORLD, 'utf8'));
const p1 = world.players.find((x) => x.accountId === 'test1');
if (!p1) { console.log('FAIL b46e missing test1'); process.exit(1); }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const frame = (id, uuid, body) => { const b = Buffer.alloc(8 + body.length); b.writeInt16LE(body.length + 6, 0); b.writeInt16LE(3, 2); b.writeInt16LE(id, 4); b.writeInt16LE(uuid, 6); Buffer.from(body).copy(b, 8); return b; };
const enc = (id, o) => { if (o === null || o === undefined) return Buffer.alloc(0); const n = msgmap.req[String(id)]; if (!n) return Buffer.alloc(0); const t = root.lookupType(n); return Buffer.from(t.encode(t.fromObject(o)).finish()); };
const dec = (id, buf) => { const n = msgmap.resp[String(id)] ?? msgmap.req[String(id)]; if (!n) return null; const t = root.lookupType(n); return t.toObject(t.decode(buf), { longs: Number, defaults: false }); };
const ws = new WebSocket('ws://' + HOST + ':' + PORT);
const got = [];
let seq = 9600;
ws.on('message', (raw) => { const b = Buffer.from(raw); const len = b.readInt32LE(0), id = b.readUInt16LE(6), uuid = b.readUInt16LE(8); let d = null; if (len > 6) { try { d = dec(id, b.subarray(14)); } catch { /* ignore */ } } got.push({ id, uuid, d, at: Date.now() }); });
const send = async (id, o, ms = 150) => { ws.send(frame(id, seq++, enc(id, o))); if (ms) await sleep(ms); };
const waitFor = async (pred, ms) => { const end = Date.now() + ms; while (Date.now() < end) { const hit = got.find(pred); if (hit) return hit; await sleep(60); } return null; };
const checks = [];
const ck = (name, ok, extra = '') => { checks.push([name, !!ok]); console.log((ok ? 'PASS ' : 'FAIL ') + name + (extra ? ' | ' + extra : '')); };

await new Promise((res, rej) => { ws.once('open', res); ws.once('error', rej); });
await send(1, { accId: 'test1' });
await send(3, { str: String(p1.id) });
await sleep(700);
got.length = 0;
await send(201, { strValue: 'f1012', intValue: 94, intValue2: 14 });
await sleep(4600);

const lrId = String((got.filter((f) => f.id === 16).flatMap((f) => f.d?.players ?? []).find((r) => r?.playerMsg?.name === '洛瑞安')?.playerMsg?.id) ?? '');
const slId = String((got.filter((f) => f.id === 16).flatMap((f) => f.d?.players ?? []).find((r) => r?.playerMsg?.name === '塞勒纳斯')?.playerMsg?.id) ?? '');
ck('f1012 刷出两名援助伙伴', !!lrId && !!slId, 'lr=' + lrId + ' sl=' + slId);
const compIds = new Set([lrId, slId]);
const playerId = String(p1.id);
const bosses = new Map();
for (const f of got) {
  if (f.id === 321 && f.d?.bossInfo) for (const b of f.d.bossInfo) if (b?.tId) bosses.set(String(b.tId), b);
  if (f.id === 17 && f.d?.monsterMsgList) for (const b of f.d.monsterMsgList) if (/^Bs/.test(String(b?.tId ?? '')) && !bosses.has(String(b.tId))) bosses.set(String(b.tId), b);
}
const bossOf = (tId) => bosses.get(tId);
ck('f1012 四 Boss 已下发', ['Bs2020001', 'Bs2020002', 'Bs2020003', 'Bs2020004'].every((t) => bossOf(t)), [...bosses.keys()].join(','));

const SKILLS = { Bs2020001: '24001010', Bs2020002: '24002014', Bs2020004: '24002016' };
const startActorsOk = (f) => (f.d.actors ?? []).length > 0 && (f.d.actors ?? []).every((a) => Number(a.hurt) === 0 && Number(a.attackResult) === 0 && Number(a.status) === 0 && !!String(a.hatredName ?? ''));

for (const [tId, skillId] of Object.entries(SKILLS)) {
  const b = bossOf(tId);
  if (!b) { ck(tId + ' 存在', false); continue; }
  const bx = Number(b.x), by = Number(b.y);
  const t0 = Date.now();
  await send(9, { str: 'tp,' + bx + ',' + by }, 250);
  const start1 = await waitFor((f) => f.at >= t0 && f.id === 111 && String(f.d?.id) === String(b.id) && String(f.d?.skillId) === skillId && Number(f.d?.startSing) === 1, 16000);
  ck(tId + ' ' + skillId + ' 起手帧 startSing=1', !!start1, start1 ? 'actors=' + (start1.d.actors ?? []).length + ' dt0=' + (start1.at - t0) + 'ms' : '');
  if (!start1) continue;
  const sActors = start1.d.actors ?? [];
  const shapeOk = startActorsOk(start1) && start1.d.targetId === '' && Number(start1.d.selfX) === Math.round((bx + 0.5) * 60) && Number(start1.d.selfY) === Math.round((by + 0.5) * 60) && (sActors.some((a) => String(a.id) === playerId) || compIds.has(String(sActors[0]?.id) ?? ''));
  ck(tId + ' 起手预警帧形（hurt0/ar0/status0/hatredName/像素）', shapeOk, 'actors=' + JSON.stringify(sActors).slice(0, 240));
  const hit1 = await waitFor((f) => f.at >= start1.at && f.id === 111 && String(f.d?.id) === String(b.id) && String(f.d?.skillId) === skillId && Number(f.d?.startSing) === 0, 6500);
  const hitActors = hit1?.d?.actors ?? [];
  const pAct = hitActors.find((a) => String(a.id) === playerId);
  const dt1 = hit1 ? hit1.at - start1.at : -1;
  ck(tId + ' ' + skillId + ' 伤害帧 startSing=0 且玩家受击 hurt>0', !!hit1 && !!pAct && Number(pAct.hurt) > 0 && Number(pAct.attackResult) === 1,
    hit1 ? 'dt=' + dt1 + 'ms actors=' + hitActors.map((a) => String(a.id).slice(0, 10) + ':' + a.hurt).join(',') : 'no hit');
  ck(tId + ' ' + skillId + ' 读条时长约 3000ms', dt1 >= 2800 && dt1 <= 4800, 'dt=' + dt1 + 'ms');
  if (tId === 'Bs2020004') {
    const compHits = hitActors.filter((a) => compIds.has(String(a.id)) && Number(a.hurt) > 0);
    ck('24002016 同时命中两名伙伴（复 46D3 命中名单）', compHits.length >= 2, 'compHits=' + compHits.map((a) => String(a.id).slice(0, 10) + ':' + a.hurt).join(','));
  }
  const start2 = await waitFor((f) => f.at > start1.at && f.id === 111 && String(f.d?.id) === String(b.id) && String(f.d?.skillId) === skillId && Number(f.d?.startSing) === 1, 16000);
  ck(tId + ' ' + skillId + ' 第二次起手（CD 再触发）', !!start2, start2 ? 'gap=' + (start2.at - start1.at) + 'ms' : '');
  if (!start2) continue;
  await send(9, { str: 'tp,' + (bx + 6) + ',' + by }, 180);
  const hit2 = await waitFor((f) => f.at >= start2.at && f.id === 111 && String(f.d?.id) === String(b.id) && String(f.d?.skillId) === skillId && Number(f.d?.startSing) === 0, 6500);
  const dodged = hit2 && !(hit2.d.actors ?? []).some((a) => String(a.id) === playerId);
  ck(tId + ' ' + skillId + ' 离开范围后结算不命中玩家（躲避）', !!dodged, hit2 ? 'actors=' + (hit2.d.actors ?? []).length + ' dt=' + (hit2.at - start2.at) + 'ms' : 'no end frame');
}

// Bs2020003：官服无技能帧 ⇒ 只普攻
{
  const b3 = bossOf('Bs2020003');
  if (b3) {
    const t0 = Date.now();
    await send(9, { str: 'tp,' + Number(b3.x) + ',' + Number(b3.y) }, 250);
    await sleep(13000);
    const b3f = got.filter((f) => f.at >= t0 && f.id === 111 && String(f.d?.id) === String(b3.id));
    const skills = [...new Set(b3f.map((f) => String(f.d?.skillId)))].filter((s) => /^24/.test(s));
    ck('Bs2020003 只普攻 23001001、无 24xxxxx 技能', b3f.length > 0 && b3f.every((f) => String(f.d?.skillId) === '23001001') && skills.length === 0,
      'frames=' + b3f.length + ' skills=' + [...new Set(b3f.map((f) => String(f.d?.skillId)))].join(',') + ' bad=' + skills.join(','));
  }
}

if (SERVER_LOG) {
  try {
    const logTxt = readFileSync(SERVER_LOG, 'utf8');
    const casts = logTxt.split('\n').filter((l) => l.includes('BOSS SKILL CAST'));
    const hits = logTxt.split('\n').filter((l) => l.includes('BOSS SKILL HIT'));
    for (const sid of ['24001010', '24002014', '24002016']) {
      ck('日志有 ' + sid + ' BOSS SKILL CAST', casts.some((l) => l.includes(' ' + sid + ' ')), '');
      ck('日志有 ' + sid + ' BOSS SKILL HIT', hits.some((l) => l.includes(' ' + sid + ' ')), '');
    }
    console.log('LOG_BOSS_CAST ' + casts.length + ' LOG_BOSS_HIT ' + hits.length);
    for (const l of casts.slice(-6)) console.log('LOG ' + l);
    for (const l of hits.slice(-6)) console.log('LOG ' + l);
    const errs = logTxt.split('\n').filter((l) => /\bERROR\b/.test(l) && !l.includes('ERRORLOG'));
    ck('服务端日志无 ERROR', errs.length === 0, errs.slice(0, 3).join(' | '));
  } catch { /* ignore */ }
}
const pass = checks.filter((c) => c[1]).length;
console.log('B46E_F1012_BOSS_SKILLS ' + (pass === checks.length ? 'GREEN' : 'RED') + ' ' + pass + '/' + checks.length);
process.exit(pass === checks.length ? 0 : 1);
