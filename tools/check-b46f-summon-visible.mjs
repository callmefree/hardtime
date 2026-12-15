// batch46F：召唤物可见问题端到端探针（隔离服）。
// 断言：
//  1) 术士召唤 100007001 先回 S2C_46 再回 S2C_111；46 出生帧字段齐全（tId/id/x/y/moveSpeed/lv/curHp/maxHp/belongTo/death=0）；
//  2) 召唤物打怪后回血：S2C_11{id=召唤物, attrs:[{key:24,currHp}]} 到达，日志有 SUMMON REGEN；
//  3) 掉队 >7 格只发 S2C_19 纠位（不再追加 13 旧格→新格）；正常归队发多点 13 且 px/py=格心×60；
//  4) 换图后 1600ms 点重推 46 恢复实体、无 21 清场；重召同类先 21 旧再 46 新。
// 用法：PORT=9399 WORLD_FILE=... SERVER_LOG=... node tools/check-b46f-summon-visible.mjs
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
if (!p1) { console.log('FAIL b46f missing test1'); process.exit(1); }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const frame = (id, uuid, body) => { const b = Buffer.alloc(8 + body.length); b.writeInt16LE(body.length + 6, 0); b.writeInt16LE(3, 2); b.writeInt16LE(id, 4); b.writeInt16LE(uuid, 6); Buffer.from(body).copy(b, 8); return b; };
const enc = (id, o) => { if (o === null || o === undefined) return Buffer.alloc(0); const n = msgmap.req[String(id)]; if (!n) return Buffer.alloc(0); const t = root.lookupType(n); return Buffer.from(t.encode(t.fromObject(o)).finish()); };
const dec = (id, buf) => { const n = msgmap.resp[String(id)] ?? msgmap.req[String(id)]; if (!n) return null; const t = root.lookupType(n); return t.toObject(t.decode(buf), { longs: Number, defaults: false }); };
const ws = new WebSocket('ws://' + HOST + ':' + PORT);
const got = [];
let seq = 9700;
ws.on('message', (raw) => { const b = Buffer.from(raw); const len = b.readInt32LE(0), id = b.readUInt16LE(6), uuid = b.readUInt16LE(8); let d = null; if (len > 6) { try { d = dec(id, b.subarray(14)); } catch { /* ignore */ } } got.push({ id, uuid, d, at: Date.now() }); });
const send = async (id, o, ms = 150) => { ws.send(frame(id, seq++, enc(id, o))); if (ms) await sleep(ms); };
const waitFor = async (pred, ms) => { const end = Date.now() + ms; while (Date.now() < end) { const hit = got.find(pred); if (hit) return hit; await sleep(60); } return null; };
const checks = [];
const ck = (name, ok, extra = '') => { checks.push([name, !!ok]); console.log((ok ? 'PASS ' : 'FAIL ') + name + (extra ? ' | ' + extra : '')); };

await new Promise((res, rej) => { ws.once('open', res); ws.once('error', rej); });
await send(1, { accId: 'test1' });
await send(3, { str: String(p1.id) });
await sleep(2600);
got.length = 0;
const playerId = String(p1.id);
// m1001 官方刷怪点在 (17,26) 一带（S2C_17 实测 5 只 Mb1001001）；把主人挪到旁边让召唤物能打到怪。
await send(9, { str: 'tp,17,27' }, 150);
const spawn46 = waitFor((f) => f.id === 46 && (f.d?.monsterMsgList ?? []).some((r) => String(r.tId ?? '').startsWith('ss_emws')), 3000);
await send(111, { skillId: '100007001', startSing: -1, targetId: playerId, targetList: [playerId], selfX: 1050, selfY: 1650 }, 200);
const f46 = await spawn46;
const row = f46?.d?.monsterMsgList?.[0] ?? null;
ck('100007001 刷出 S2C_46（tId=ss_emws1）', !!row && row.tId === 'ss_emws1', row ? 'tId=' + row.tId + ' id=' + row.id : 'no 46');
const petId = String(row?.id ?? '');
ck('46 出生帧字段齐全（id/x/y/moveSpeed/lv/curHp/maxHp/belongTo）', !!row
  && row.x === 18 && row.y === 27 && Number(row.moveSpeed) === 50 && Number(row.lv) === 1
  && Number(row.curHp) === Number(row.maxHp) && Number(row.maxHp) > 110 && String(row.belongTo) === playerId
  && (row.death === undefined || Number(row.death) === 0), row ? JSON.stringify(row) : 'no row');
const i46 = f46 ? got.indexOf(f46) : -1;
const iCast = got.findIndex((f) => f.id === 111 && String(f.d?.skillId) === '100007001');
ck('46 先于召唤技能 111 到达（客户端 playPetsAction 找已存在 follower）', i46 >= 0 && iCast > i46, 'i46=' + i46 + ' i111=' + iCast);

// 等召唤物打怪 + 怪物反击掉血 + 回血：最多 8s
const regen11 = await waitFor((f) => f.id === 11 && String(f.d?.id) === petId && (f.d?.attrs ?? []).some((a) => a.key === 24), 8000);
const hpAttr = regen11 ? (regen11.d.attrs ?? []).find((a) => a.key === 24) : null;
ck('回血推 S2C_11{id=召唤物, key24=currHp}', !!regen11 && hpAttr && Number(hpAttr.value) > 0 && Number(hpAttr.value) <= Number(row?.maxHp ?? 0),
  hpAttr ? 'value=' + hpAttr.value : 'no 11');
if (SERVER_LOG) {
  const logTxt = readFileSync(SERVER_LOG, 'utf8');
  ck('日志有 SUMMON HIT 与 SUMMON REGEN', /SUMMON HIT /.test(logTxt) && /SUMMON REGEN /.test(logTxt),
    'hit=' + (logTxt.match(/SUMMON HIT /g) ?? []).length + ' regen=' + (logTxt.match(/SUMMON REGEN /g) ?? []).length);
}

// 掉队 >7 格：只 19 纠位
got.length = 0;
await send(9, { str: 'tp,55,26' }, 150);
const warp19 = await waitFor((f) => f.id === 19 && String(f.d?.id) === petId, 2500);
await sleep(700);
const bad13 = got.filter((f) => f.id === 13 && String(f.d?.id) === petId && (f.d?.points ?? []).length > 0);
ck('掉队 >7 格发 S2C_19 到主人身边（x=56,y=26）且不再发 13 回走', !!warp19 && Number(warp19.d?.x) === 56 && Number(warp19.d?.y) === 26 && bad13.length === 0,
  warp19 ? 'x=' + warp19.d.x + ' y=' + warp19.d.y + ' 13s=' + bad13.length : 'no 19');

// 正常归队：多点 13 格心像素（一个 tick 可多步，取最后一条到位的 13 帧）
got.length = 0;
await send(9, { str: 'tp,59,26' }, 150);
await waitFor((f) => f.id === 13 && String(f.d?.id) === petId && (f.d?.points ?? []).length >= 2, 2500);
await sleep(500);
const followFrames = got.filter((f) => f.id === 13 && String(f.d?.id) === petId && (f.d?.points ?? []).length >= 2);
const follow13 = followFrames[followFrames.length - 1];
const pts = follow13?.d?.points ?? [];
const ptsOk = pts.length >= 2 && pts.every((p) => Number(p.px) === Math.round((Number(p.x) + 0.5) * 60) && Number(p.py) === Math.round((Number(p.y) + 0.5) * 60) && Number(p.px) > 0 && Number(p.py) > 0);
ck('正常归队发多点 13 且 px/py=格心×60', !!follow13 && ptsOk && Number(pts[pts.length - 1].x) === 59 && Number(pts[pts.length - 1].y) === 26,
  follow13 ? 'frames=' + followFrames.length + ' pts=' + JSON.stringify(pts) : 'no 13');

// 换图保留并 1600ms 后重推 46，无 21 清场
got.length = 0;
await send(201, { strValue: 'f1003', intValue: 26, intValue2: 46 }, 150);
await sleep(3600);
const rep46 = got.find((f) => f.id === 46 && (f.d?.monsterMsgList ?? []).some((r) => String(r.id) === petId));
const repRow = rep46?.d?.monsterMsgList?.find((r) => String(r.id) === petId) ?? null;
const clear21 = got.filter((f) => f.id === 21 && (f.d?.strs ?? []).map(String).includes(petId));
ck('换图后重推 46 到玩家落点 (27,46) 且无 21 清召唤物', !!repRow && Number(repRow.x) === 27 && Number(repRow.y) === 46 && clear21.length === 0,
  repRow ? 'x=' + repRow.x + ' y=' + repRow.y + ' 21s=' + clear21.length : 'no repush46');

// 同类替换：先 21 旧再 46 新
got.length = 0;
const i0 = got.length;
await send(111, { skillId: '100005001', startSing: -1, targetId: playerId, targetList: [playerId] }, 400);
const new46 = got.find((f) => f.id === 46 && (f.d?.monsterMsgList ?? []).some((r) => String(r.tId) === 'ss_xg1'));
const newRow = new46?.d?.monsterMsgList?.find((r) => String(r.tId) === 'ss_xg1') ?? null;
const old21 = got.find((f) => f.id === 21 && (f.d?.strs ?? []).map(String).includes(petId));
ck('重召小鬼：先 21 删旧实体再 46 刷 ss_xg1 新实体', !!new46 && !!newRow && !!old21 && got.indexOf(old21) < got.indexOf(new46) && String(newRow.id) !== petId,
  'old21=' + !!old21 + ' newId=' + (newRow?.id ?? '-'));

if (SERVER_LOG) {
  const logTxt = readFileSync(SERVER_LOG, 'utf8');
  const errs = logTxt.split('\n').filter((l) => /\bERROR\b/.test(l) && !l.includes('ERRORLOG'));
  ck('服务端日志无 ERROR', errs.length === 0, errs.slice(0, 3).join(' | '));
}
const pass = checks.filter((c) => c[1]).length;
console.log('B46F_SUMMON_VISIBLE ' + (pass === checks.length ? 'GREEN' : 'RED') + ' ' + pass + '/' + checks.length);
ws.close();
process.exit(pass === checks.length ? 0 : 1);
