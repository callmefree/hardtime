// tools/check-hexpush.mjs — 第 135 轮 Hex 进场与推送族验证（1988/1991/1992/1998/1999/2003/2004/2008/2011/2022/2023/2024）
// 用法：
//   node tools/check-hexpush.mjs --unit
//   TABLE=hot PORT=9106 WORLD_FILE=/workspace/.tmp/.../world.json node tools/check-hexpush.mjs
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

if (UNIT) {
  const H = await import('../server/src/modules/hex/hexpush.ts');
  const checks = [];
  const ck = (n, c) => checks.push([n, !!c]);
  const fake = { id: 'p1', accountId: 'acc1', name: '测试', lv: 50, vocation: 1, sex: 0, skills: [], items: [], cards: {}, mounts: [], guild: { id: 'g1', name: '测试公会' }, hexfield: {} };

  const cat = H.hexBuildingCatalog();
  ck('建筑目录 4 栋', cat.length === 4);
  ck('建筑 id 形如 hex-building-N', cat.every((b) => /^hex-building-[0-9]+$/.test(b.id)));
  ck('建筑坐标都在 0..15', cat.every((b) => b.x >= 0 && b.x <= 15 && b.y >= 0 && b.y <= 15));
  ck('建筑坐标两两不同', new Set(cat.map((b) => b.x + ',' + b.y)).size === 4);
  ck('hexBuildingOf 命中', String(H.hexBuildingOf('hex-building-2')?.id ?? '') === 'hex-building-2');
  ck('hexBuildingOf 未命中回 undefined', H.hexBuildingOf('nope') === undefined);
  ck('建筑目录是副本（改不坏常量）', (cat[0].x = 99) === 99 && H.hexBuildingCatalog()[0].x !== 99);

  const b1988 = H.hexBuildingPayload(fake);
  ck('1988 buildingMsg = 4 行', b1988.buildingMsg.length === 4);
  ck('1988 curHp/maxHp 是字符串', b1988.buildingMsg.every((r) => typeof r.curHp === 'string' && typeof r.maxHp === 'string'));
  ck('1988 血量都是正数', b1988.buildingMsg.every((r) => Number(r.curHp) > 0 && Number(r.maxHp) > 0));
  ck('1988 serverId 是 sN', b1988.buildingMsg.every((r) => /^s[0-9]+$/.test(String(r.serverId))));
  ck('1988 guildFlagId 空串（写 0 会被 verify 拒）', b1988.buildingMsg.every((r) => String(r.guildFlagId) === ''));
  ck('1988 自家楼 guildId = 玩家公会', String(b1988.buildingMsg[0].guildId) === 'g1' && String(b1988.buildingMsg[0].belongTo) === 'g1');
  ck('1988 自家楼 guildName 回填', String(b1988.buildingMsg[0].guildName) === '测试公会');
  const one = H.hexBuildingPayload(fake, ['hex-building-3']);
  ck('1988 可按 id 过滤', one.buildingMsg.length === 1 && String(one.buildingMsg[0].id) === 'hex-building-3');

  const p1991 = H.hexPlayersPayload([fake]);
  ck('1991 playerInfo 1 行', p1991.playerInfo.length === 1);
  ck('1991 playerId = 玩家 id', String(p1991.playerInfo[0].playerId) === 'p1');
  ck('1991 team.moveSpeed > 0（客户端无条件读）', Number(p1991.playerInfo[0].team?.moveSpeed ?? 0) > 0);
  ck('1991 team.id 非空', String(p1991.playerInfo[0].team?.id ?? '') !== '');
  ck('1991 minePlayerMsg.playerId 对齐', String(p1991.playerInfo[0].minePlayerMsg?.playerId ?? '') === 'p1');
  ck('1991 minePlayerMsg.guildFlagId 空串', String(p1991.playerInfo[0].minePlayerMsg?.guildFlagId ?? '') === '');
  ck('1991 空输入回 0 行', H.hexPlayersPayload([]).playerInfo.length === 0);
  ck('1991 过滤 null 玩家', H.hexPlayersPayload([null, fake]).playerInfo.length === 1);

  ck('1998 无 player 回 null', H.hexArrivalPayload(null) === null);
  const arr = H.hexArrivalPayload(fake);
  ck('1998 team.id 与 1991 一致', String(arr?.id ?? '') === String(p1991.playerInfo[0].team?.id ?? ''));
  ck('1998 points >= 1', (arr?.points ?? []).length >= 1);
  ck('2011 无 player 回 null', H.hexPlayerInfoPayload(null) === null);
  ck('2011 playerId = 玩家 id', String(H.hexPlayerInfoPayload(fake)?.playerId ?? '') === 'p1');

  ck('2008 回玩家 id', String(H.hexLeavePayload('p7').str) === 'p7');
  ck('2008 空输入回空串', String(H.hexLeavePayload(null).str) === '');

  const mq = H.hexMarqueePayload(fake);
  ck('1999 id = 0（立即播放的占楼横幅）', mq.id === 0);
  ck('1999 strs 4 段', mq.strs.length === 4);
  ck('1999 strs[2] = 角色名', mq.strs[2] === '测试');
  ck('1999 strs[3] = 建筑 uuid 且可在 1988 中查到', mq.strs[3] === 'hex-building-1' && b1988.buildingMsg.some((r) => r.id === mq.strs[3]));
  ck('1999 可指定建筑', H.hexMarqueePayload(fake, 'hex-building-4').strs[3] === 'hex-building-4');

  const NOW = 1_800_000_000_000;
  ck('2004 无 player 回空通知', H.hexNoticePayload(null, NOW).notice.length === 0);
  const nt = H.hexNoticePayload(fake, NOW).notice[0];
  ck('2004 gongji = 自己', String(nt?.gongji?.playerId ?? '') === 'p1');
  ck('2004 fangyu 非空', String(nt?.fangyu?.playerId ?? '') !== '');
  ck('2004 battleTime 是整数毫秒', Number.isInteger(Number(nt?.battleTime)) && Number(nt?.battleTime) <= NOW);
  ck('2004 buildingId 落在建筑目录', cat.some((b) => b.id === nt?.buildingId));
  ck('2004 type = 1', Number(nt?.type) === 1);

  ck('2022 过滤空串', H.hexLogPayload(['a', '', 'b']).strs.join(',') === 'a,b');
  ck('2022 空输入回空数组', H.hexLogPayload([]).strs.length === 0);
  ck('2023 默认 it = 1', H.hexBombPayload().it === 1);
  ck('2023 可指定 it', H.hexBombPayload(2).it === 2);
  ck('2024 str 是数字串', /^[0-9]+$/.test(String(H.hexSkillCountPayload(fake).str)));

  const frames = H.hexEnterFrames(fake);
  const ids = frames.map((f) => f.id);
  ck('1992 帧序列以 1988/1991/1994/2010 开头', ids.slice(0, 4).join(',') === '1988,1991,1994,2010');
  ck('1992 帧序列含 2024/1999/2004', ids.includes(2024) && ids.includes(1999) && ids.includes(2004));
  ck('1992 帧顺序 1988 在 1999 之前', ids.indexOf(1988) < ids.indexOf(1999));
  ck('1992 无 player 回空序列', H.hexEnterFrames(null).length === 0);
  ck('1992 帧载荷都不为 undefined', frames.every((f) => f.body !== undefined));

  const maxHp0 = Number(b1988.buildingMsg[1].maxHp);
  const cur0 = Number(b1988.buildingMsg[1].curHp);
  const dmg = maxHp0 - cur0;
  ck('2003 初始非满血（对手楼被打过）', dmg > 0);
  const hit = H.hexDamagedBuildingPayload(fake, 'hex-building-2').buildingMsg[0];
  ck('2003 单次攻楼扣血', Number(hit.curHp) === cur0 - dmg);
  ck('2003 单行回包', H.hexDamagedBuildingPayload(fake, 'hex-building-1').buildingMsg.length === 1);
  let broke = null;
  for (let i = 0; i < 300; i += 1) {
    const row = H.hexDamagedBuildingPayload(fake, 'hex-building-2').buildingMsg[0];
    if (String(row.belongTo) === 'g1') { broke = row; break; }
  }
  ck('2003 破防后归属改成本方公会', !!broke && String(broke.guildId) === 'g1');
  ck('2003 破防后血量回满', !!broke && Number(broke.curHp) === maxHp0);
  ck('2003 血量落档 hexfield.buildHp', Number(fake.hexfield.buildHp?.['hex-building-2'] ?? -1) >= 0);

  const pass = checks.filter(([, v]) => v).length;
  for (const [n, v] of checks) console.log((v ? '  ok ' : 'FAIL ') + n);
  console.log('unit ' + pass + '/' + checks.length);
  console.log(pass === checks.length ? 'PASS hexpush-unit' : 'FAIL hexpush-unit');
  process.exit(pass === checks.length ? 0 : 1);
}

const root = protobuf.loadSync(DIR + 'gamepb.proto');
const msgmap = JSON.parse(readFileSync(DIR + 'msgmap.json', 'utf8'));
const world = JSON.parse(readFileSync(WORLD, 'utf8'));
const hero = world.players.find((p) => p.accountId === 'test1');
if (!hero) { console.log('FAIL hexpush (missing test1 in ' + WORLD + ')'); process.exit(1); }

const frame = (id, uuid, body) => {
  const b = Buffer.alloc(8 + body.length);
  b.writeInt16LE(body.length + 6, 0); b.writeInt16LE(3, 2); b.writeInt16LE(id, 4); b.writeInt16LE(uuid, 6);
  Buffer.from(body).copy(b, 8); return b;
};
const enc = (id, o) => { const n = msgmap.req[String(id)]; if (!n || o === null) return Buffer.alloc(0); const t = root.lookupType(n); return Buffer.from(t.encode(t.fromObject(o)).finish()); };
const dec = (id, buf) => { const n = msgmap.resp[String(id)]; if (!n) return null; const t = root.lookupType(n); return t.toObject(t.decode(buf), { longs: Number, defaults: false }); };
const WATCH = new Set([1988, 1991, 1992, 1994, 1998, 1999, 2003, 2004, 2008, 2011, 2010, 2022, 2023, 2024, 2025, 2026, 2000, 2009, 1993]);
function client() {
  const ws = new WebSocket('ws://' + HOST + ':' + PORT);
  let seq = 2300; let netError = false;
  const got = [];
  let resolveOpen; const opened = new Promise((r) => { resolveOpen = r; });
  ws.on('open', () => resolveOpen());
  ws.on('error', () => { netError = true; resolveOpen(); });
  ws.on('message', (raw) => {
    const b = Buffer.from(raw); const id = b.readUInt16LE(6);
    if (!WATCH.has(id)) return;
    let d = null; try { d = b.length > 14 ? dec(id, b.subarray(14)) : null; } catch (e) { d = null; }
    got.push({ id, uuid: b.readUInt16LE(8), code: b.readInt32LE(10), d });
  });
  const send = async (id, o) => { const u = seq++; ws.send(frame(id, u, enc(id, o))); return u; };
  const clear = () => { got.length = 0; };
  return { ws, send, clear, got, opened, netError: () => netError };
}
const waitF = async (fn, ms = 3000) => {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) { const r = fn(); if (r) return r; await sleep(40); }
  return null;
};
const resp = (c, id, uuid) => c.got.find((f) => f.id === id && f.uuid === uuid && f.code === 0);
const anyOf = (c, id) => c.got.find((f) => f.id === id);

const a = client();
await a.opened;
if (a.netError()) { console.log('FAIL hexpush (ws connect error ' + HOST + ':' + PORT + ')'); process.exit(1); }
const checks = [];
const ck = (n, v) => checks.push([n, !!v]);

await a.send(1, { accId: 'test1' });
await a.send(3, { str: hero.id });
await waitF(() => a.got.length > 0);
await sleep(200);

// 清场：先删掉上一轮残留的标记，保证 2026 新增一定成功（幂等）
a.clear();
let u = await a.send(2025, null);
await waitF(() => a.got.find((f) => f.id === 2025 && f.uuid === u), 2000);
const oldMarks = a.got.find((f) => f.id === 2025 && f.uuid === u)?.d?.marks ?? [];
for (const m of oldMarks) { a.clear(); const du = await a.send(2026, { intValue: 2, strValue: String(m.markId ?? '') }); await waitF(() => a.got.find((f) => f.id === 2026 && f.uuid === du), 2000); }
await sleep(100);

// ---- C2S_1992 进场：回空帧 + 一整套战场状态 ----
a.clear();
const u1992 = await a.send(1992, null);
const ack1992 = await waitF(() => resp(a, 1992, u1992), 3000);
ck('1992 进场 code=0（无包体空帧）', !!ack1992);
const f1988 = await waitF(() => anyOf(a, 1988), 3000);
ck('1992 后推 1988 建筑', !!f1988 && (f1988.d?.buildingMsg ?? []).length === 4);
ck('1988 建筑 serverId 是 sN', (f1988?.d?.buildingMsg ?? []).every((r) => /^s[0-9]+$/.test(String(r.serverId))));
ck('1988 建筑 curHp 是字符串', (f1988?.d?.buildingMsg ?? []).every((r) => typeof r.curHp === 'string' && Number(r.curHp) > 0));
const f1991 = await waitF(() => anyOf(a, 1991), 3000);
ck('1992 后推 1991 队伍', !!f1991 && (f1991.d?.playerInfo ?? []).length >= 1);
ck('1991 自己那行 playerId = hero.id', (f1991?.d?.playerInfo ?? []).some((r) => String(r?.playerId ?? '') === hero.id));
ck('1991 每行都有 team.moveSpeed', (f1991?.d?.playerInfo ?? []).every((r) => Number(r?.team?.moveSpeed ?? 0) > 0));
const f1994 = await waitF(() => anyOf(a, 1994), 3000);
ck('1992 后推 1994 个人通用信息', !!f1994 && Number.isFinite(Number(f1994.d?.curTili)));
const f2010 = await waitF(() => anyOf(a, 2010), 3000);
ck('1992 后推 2010 地图阶段', !!f2010 && Number(f2010.d?.stage ?? 0) >= 1 && Number(f2010.d?.stage ?? 0) <= 4);
const f2024 = await waitF(() => anyOf(a, 2024), 3000);
ck('1992 后推 2024 技能次数', !!f2024 && /^[0-9]+$/.test(String(f2024.d?.str ?? '')));
const f1999 = await waitF(() => anyOf(a, 1999), 3000);
ck('1992 后推 1999 横幅 id=0', !!f1999 && Number(f1999.d?.id) === 0);
ck('1999 strs[3] 落在 1988 建筑里', (f1988?.d?.buildingMsg ?? []).some((r) => String(r.id) === String(f1999?.d?.strs?.[3] ?? '')));
const f2004 = await waitF(() => anyOf(a, 2004), 3000);
ck('1992 后推 2004 战报通知', !!f2004 && (f2004.d?.notice ?? []).length >= 1);
ck('2004 gongji 是自己', String((f2004?.d?.notice ?? [])[0]?.gongji?.playerId ?? '') === hero.id);
const order = a.got.map((f) => f.id);
ck('帧顺序 1988 先于 1999', order.indexOf(1988) >= 0 && order.indexOf(1988) < order.indexOf(1999));

// ---- 1993 行军 → 定时推 1998 到达 + 2011 单人刷新 ----
a.clear();
const u1993 = await a.send(1993, { intValue: 7, intValue2: 7, strValue: '' });
const f1993 = await waitF(() => resp(a, 1993, u1993), 3000);
ck('1993 行军 code=0', !!f1993);
const teamId = String(f1993?.d?.id ?? '');
const f1998 = await waitF(() => anyOf(a, 1998), 10000);
ck('1993 后定时推 1998 到达', !!f1998);
ck('1998 team.id = 1993 回包 id', String(f1998?.d?.id ?? '') === teamId);
const f2011 = await waitF(() => anyOf(a, 2011), 3000);
ck('1993 后推 2011 单人队伍刷新', !!f2011 && String(f2011.d?.playerId ?? '') === hero.id);

// ---- 2000 攻城 → 2003 建筑掉血 + 2023 炸弹特效 ----
a.clear();
const u2000 = await a.send(2000, { intValue: 0, strValue: 'hex-building-1' });
const f2000 = await waitF(() => a.got.find((f) => f.id === 2000 && f.uuid === u2000), 3000);
ck('2000 攻城 code=0', !!f2000 && f2000.code === 0);
const f2003 = await waitF(() => anyOf(a, 2003), 3000);
ck('2000 后推 2003 建筑变化', !!f2003 && (f2003.d?.buildingMsg ?? []).length === 1);
ck('2003 建筑 id = 2000 目标', String((f2003?.d?.buildingMsg ?? [])[0]?.id ?? '') === 'hex-building-1');
ck('2003 curHp 是数字串', /^[0-9]+$/.test(String((f2003?.d?.buildingMsg ?? [])[0]?.curHp ?? '')));
const f2023 = await waitF(() => anyOf(a, 2023), 3000);
ck('2000 后推 2023 炸弹特效', !!f2023 && Number(f2023.d?.it) === 1);

// ---- 2009 撤退 → 1994 刷新 + 2008 离场（键是玩家 id）----
a.clear();
const u2009 = await a.send(2009, { it: 0 });
const f2009 = await waitF(() => a.got.find((f) => f.id === 2009 && f.uuid === u2009), 3000);
ck('2009 撤退 code=0', !!f2009 && f2009.code === 0);
const f1994b = await waitF(() => anyOf(a, 1994), 3000);
ck('2009 后推 1994 刷新', !!f1994b);
const f2008 = await waitF(() => anyOf(a, 2008), 3000);
ck('2009 后推 2008 离场', !!f2008);
ck('2008 str = 玩家 id（removeUnit 的键）', String(f2008?.d?.str ?? '') === hero.id);

// ---- 2026 标记 → 2022 调试日志推送 ----
a.clear();
const u2026 = await a.send(2026, { intValue: 1, strValue: '', strValue2: 'hex push e2e', strValue3: '3', strValue4: 'hex-push-e2e' });
const f2026 = await waitF(() => a.got.find((f) => f.id === 2026 && f.uuid === u2026), 3000);
ck('2026 新增标记 code=0', !!f2026 && f2026.code === 0);
const f2022 = await waitF(() => anyOf(a, 2022), 3000);
ck('2026 后推 2022 调试日志', !!f2022 && (f2022.d?.strs ?? []).length >= 1);
ck('2022 strs[0] 含 mark 关键字', /mark/.test(String((f2022?.d?.strs ?? [])[0] ?? '')));
// 收尾：删掉本轮标记，保持 fixture 干净（可复跑）
a.clear();
const uTail = await a.send(2025, null);
const tail = await waitF(() => a.got.find((f) => f.id === 2025 && f.uuid === uTail), 2000);
for (const m of (tail?.d?.marks ?? [])) { a.clear(); const du = await a.send(2026, { intValue: 2, strValue: String(m.markId ?? '') }); await waitF(() => a.got.find((f) => f.id === 2026 && f.uuid === du), 2000); }

const pass = checks.filter(([, v]) => v).length;
for (const [n, v] of checks) console.log((v ? '  ok ' : 'FAIL ') + n);
console.log('e2e ' + pass + '/' + checks.length);
console.log(pass === checks.length ? 'PASS hexpush' : 'FAIL hexpush');
try { a.ws.close(); } catch (e) { /* ignore */ }
process.exit(pass === checks.length ? 0 : 1);
