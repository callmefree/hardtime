// tools/check-hexmove.mjs — 第 134 轮 Hex 行军 / 布阵 / 战报族 1993/1995/1996/1997/2006 验证（只读、可复跑）
// 用法：
//   node tools/check-hexmove.mjs --unit
//   TABLE=hot PORT=9106 WORLD_FILE=/workspace/.tmp/.../world.json node tools/check-hexmove.mjs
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
  const mv = await import('../server/src/modules/hex/hexmove.ts');
  const checks = [];
  const ck = (n, c) => checks.push([n, !!c]);
  const fake = { id: 'p1', accountId: 'acc1', name: '测试', lv: 10, vocation: 1, sex: 0, skills: [], items: [], cards: {}, mounts: [], hexfield: {} };

  const team = mv.hexTeamOf(fake);
  ck('hexTeamOf id 带 hex-team- 前缀', String(team.id).startsWith('hex-team-'));
  ck('初始队伍只有 1 个点', team.points.length === 1);
  ck('初始速度 = defaultTeamSpeed', mv.hexTeamSpeed() === 30 && team.moveSpeed === 30);
  ck('加速 CD 常量 60 秒', mv.hexSpeedUpCdMs() === 60000);
  ck('加速倍数 2 倍', mv.hexSpeedUpGain() === 2);

  const m1 = mv.hexMoveStart(fake, '', 5, 6);
  ck('1993 空 teamId 走自己的队伍成立', m1.ok === true);
  ck('1993 回包 points >= 2', (m1.payload?.points ?? []).length >= 2);
  const last1 = (m1.payload?.points ?? [])[(m1.payload?.points ?? []).length - 1];
  ck('1993 末点 = (5,6)', last1?.x === 5 && last1?.y === 6);
  ck('1993 回包 id 非空', String(m1.payload?.id ?? '') !== '');
  ck('1993 回包 speed > 0', Number(m1.payload?.speed ?? 0) > 0);

  const bad = mv.hexMoveStart(fake, 'other-team', 1, 1);
  ck('1993 非法 teamId 被拒', bad.ok === false && bad.reason === 'team');

  const m2 = mv.hexMoveStart(fake, '', 9, 9);
  const last2 = (m2.payload?.points ?? [])[(m2.payload?.points ?? []).length - 1];
  ck('1993 第二次行军末点 = (9,9)', last2?.x === 9 && last2?.y === 9);
  ck('1993 路径上限 8 点', (m2.payload?.points ?? []).length <= 8);
  ck('1993 路径保留历史点', (m2.payload?.points ?? []).length >= 2);

  const m3 = mv.hexMoveStart(fake, '', 99, -5);
  const pts3 = m3.payload?.points ?? [];
  const last3 = pts3[pts3.length - 1];
  ck('1993 坐标 clamp 到 0..15', last3?.x === 15 && last3?.y === 0);

  const T = 1_800_000_000_000;
  const s1 = mv.hexSpeedUp(fake, '', T);
  ck('1997 加速成立', s1.ok === true);
  ck('1997 speedUpCD = now + 60s', Number(s1.payload?.speedUpCD ?? 0) === T + 60000);
  ck('1997 速度抬到 2 倍', Number(s1.payload?.moveSpeed ?? 0) === 60);
  ck('1997 points 保留 + totalZhanLi > 0', (s1.payload?.points ?? []).length >= 2 && Number(s1.payload?.totalZhanLi ?? 0) > 0);
  const s2 = mv.hexSpeedUp(fake, '', T + 1);
  ck('1997 CD 内再加速被拒', s2.ok === false && s2.reason === 'cd');
  const s3 = mv.hexSpeedUp(fake, '', T + 61000);
  ck('1997 CD 到期后可再加速', s3.ok === true && Number(s3.payload?.speedUpCD ?? 0) === T + 121000);
  ck('1997 currentTili 为数值', Number.isFinite(Number(s3.payload?.currentTili)));

  const partners = mv.hexPartnersPayload();
  const ids = mv.hexPartnerIds();
  ck('1995 players >= 1', (partners.players ?? []).length >= 1);
  ck('1995 playerMsg.id 非空（客户端 buzhenMap 键）', (partners.players ?? []).every((x) => String(x?.playerMsg?.id ?? '') !== ''));
  ck('1995 playerMsg.id 落在 partnerCatalog', (partners.players ?? []).every((x) => ids.includes(String(x?.playerMsg?.id ?? ''))));
  ck('1995 playerMsg.zhanli > 0', (partners.players ?? []).every((x) => Number(x?.playerMsg?.zhanli ?? 0) > 0));
  ck('1995 skillPrograms 与 players 等长', (partners.skillPrograms ?? []).length === (partners.players ?? []).length);
  ck('1995 skillPrograms.list >= 1', (partners.skillPrograms ?? []).every((x) => (x?.list ?? []).length >= 1));

  ck('1996 空数组被拒', mv.hexBuzhenSave(fake, []).reason === 'empty');
  ck('1996 未知伙伴被拒', mv.hexBuzhenSave(fake, [{ playerId: 'nope', skillIdx: 1, nomengIdx: 1 }]).reason === 'unknown');
  ck('1996 缺 id 被拒', mv.hexBuzhenSave(fake, [{ playerId: '', skillIdx: 1, nomengIdx: 1 }]).reason === 'no-partner');
  const save = mv.hexBuzhenSave(fake, [{ playerId: ids[0], skillIdx: 2, nomengIdx: 1 }]);
  ck('1996 保存成立', save.ok === true && save.count === 1);
  const bz = fake.hexfield.buzhen?.[0];
  ck('1996 同步 1994.buzhenList（strValue 伙伴 id）', bz?.strValue === ids[0] && bz?.intValue === 2 && bz?.intValue2 === 1);
  ck('1996 同步 buzhenTeam 台账', fake.hexfield.buzhenTeam?.[0]?.playerId === ids[0]);
  const dedup = mv.hexBuzhenSave(fake, [{ playerId: ids[0], skillIdx: 1, nomengIdx: 1 }, { playerId: ids[0], skillIdx: 3, nomengIdx: 2 }]);
  ck('1996 同一伙伴去重', dedup.ok === true && dedup.count === 1);
  const many = mv.hexBuzhenSave(fake, ids.concat(ids).map((g) => ({ playerId: g, skillIdx: 1, nomengIdx: 1 })));
  ck('1996 不超过 5 个槽位', many.count <= 5);

  ck('2006 无 player 回 null', mv.hexBattleLogPayload(null, 'x') === null);
  ck('2006 空 logId 回 null', mv.hexBattleLogPayload(fake, '') === null);
  const log = mv.hexBattleLogPayload(fake, 'hex-battle-unit');
  ck('2006 battleLogs.id 回灌', String(log?.battleLogs?.id ?? '') === 'hex-battle-unit');
  ck('2006 teamData = 2', (log?.battleLogs?.teamData ?? []).length === 2);
  const selfRow = (log?.battleLogs?.teamData ?? [])[0];
  ck('2006 自己行 accountId 对齐', String(selfRow?.roleInfo?.accountId ?? '') === 'acc1');
  ck('2006 自己行 serverId 空（preName 口径）', String(selfRow?.roleInfo?.serverId ?? '') === '');
  ck('2006 自己行 birthSerId sN', /^s[0-9]+$/.test(String(selfRow?.birthSerId ?? '')));
  ck('2006 battleTime 是整数', Number.isInteger(Number(log?.battleLogs?.battleTime)) && Number(log?.battleLogs?.battleTime ?? 0) > 1e12);
  ck('2006 roleData 非空', (selfRow?.roleData ?? []).length >= 1 && String(selfRow?.roleData?.[0]?.playerId ?? '') === 'p1');
  ck('2006 combatLogs.list >= 1', (log?.combatLogs?.list ?? []).length >= 1);
  ck('2006 buildingId 非空', String(log?.battleLogs?.buildingId ?? '') !== '');

  const pass = checks.filter(([, v]) => v).length;
  for (const [n, v] of checks) console.log((v ? '  ok ' : 'FAIL ') + n);
  console.log('unit ' + pass + '/' + checks.length);
  console.log(pass === checks.length ? 'PASS hexmove-unit' : 'FAIL hexmove-unit');
  process.exit(pass === checks.length ? 0 : 1);
}

const root = protobuf.loadSync(DIR + 'gamepb.proto');
const msgmap = JSON.parse(readFileSync(DIR + 'msgmap.json', 'utf8'));
const world = JSON.parse(readFileSync(WORLD, 'utf8'));
const hero = world.players.find((p) => p.accountId === 'test1');
if (!hero) { console.log('FAIL hexmove (missing test1 in ' + WORLD + ')'); process.exit(1); }

const frame = (id, uuid, body) => {
  const b = Buffer.alloc(8 + body.length);
  b.writeInt16LE(body.length + 6, 0); b.writeInt16LE(3, 2); b.writeInt16LE(id, 4); b.writeInt16LE(uuid, 6);
  Buffer.from(body).copy(b, 8); return b;
};
const enc = (id, o) => { const n = msgmap.req[String(id)]; if (!n || o === null) return Buffer.alloc(0); const t = root.lookupType(n); return Buffer.from(t.encode(t.fromObject(o)).finish()); };
const dec = (id, buf) => { const n = msgmap.resp[String(id)]; if (!n) return null; const t = root.lookupType(n); return t.toObject(t.decode(buf), { longs: Number, defaults: false }); };
const WATCH = new Set([1994, 1993, 1995, 1996, 1997, 2006]);
function client() {
  const ws = new WebSocket('ws://' + HOST + ':' + PORT);
  let seq = 2100; let netError = false;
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
if (a.netError()) { console.log('FAIL hexmove (ws connect error ' + HOST + ':' + PORT + ')'); process.exit(1); }
const checks = [];
const ck = (n, v) => checks.push([n, !!v]);

await a.send(1, { accId: 'test1' });
await a.send(3, { str: hero.id });
await waitF(() => a.got.length > 0);
await sleep(150);

// 1995：布阵面板伙伴列表
a.clear(); let u = await a.send(1995, null); let f = await waitF(() => resp(a, 1995, u));
ck('1995 code=0', !!f);
ck('1995 players >= 1', (f?.d?.players ?? []).length >= 1);
ck('1995 playerMsg.id 非空', (f?.d?.players ?? []).every((x) => String(x?.playerMsg?.id ?? '') !== ''));
ck('1995 skillPrograms 等长', (f?.d?.skillPrograms ?? []).length === (f?.d?.players ?? []).length);
const partnerId = String(f?.d?.players?.[0]?.playerMsg?.id ?? '');

// 1996：保存布阵（热更表无 resp → 只回 code），随后推 1994 回读
a.clear(); u = await a.send(1996, { partnerIds: [{ strValue: partnerId, intValue: 2, intValue2: 1 }] });
const ack = await waitF(() => a.got.find((x) => x.id === 1996 && x.uuid === u));
ck('1996 code=0', !!ack && ack.code === 0);
const pushed = await waitF(() => anyOf(a, 1994));
ck('1996 成功后推 S2C_1994', !!pushed);
ck('1994 buzhenList >= 1', (pushed?.d?.buzhenList ?? []).length >= 1);
ck('1994 buzhenList 命中保存的伙伴', (pushed?.d?.buzhenList ?? []).some((x) => String(x?.strValue ?? '') === partnerId));

// 1993：行军
a.clear(); u = await a.send(1993, { intValue: 5, intValue2: 6, strValue: '' }); f = await waitF(() => resp(a, 1993, u));
ck('1993 code=0', !!f);
ck('1993 id 非空', String(f?.d?.id ?? '') !== '');
ck('1993 points >= 2', (f?.d?.points ?? []).length >= 2);
const lp = (f?.d?.points ?? [])[(f?.d?.points ?? []).length - 1];
ck('1993 末点 = (5,6)', lp?.x === 5 && lp?.y === 6);
ck('1993 speed > 0', Number(f?.d?.speed ?? 0) > 0);

a.clear(); u = await a.send(1993, { intValue: 9, intValue2: 9, strValue: '' }); f = await waitF(() => resp(a, 1993, u));
const lp2 = (f?.d?.points ?? [])[(f?.d?.points ?? []).length - 1];
ck('1993 第二次末点 = (9,9)', lp2?.x === 9 && lp2?.y === 9);
ck('1993 路径不超过 8 点', (f?.d?.points ?? []).length <= 8);

// 1997：加速。speedUpCD 是落档状态（真实客户端语义：60 秒 CD 跨登录保留），
// 所以探针必须幂等——上一轮运行留下的 CD 还没走完时走「CD 保持」分支，不硬断言成功。
const priorCd = Number(hero?.hexfield?.team?.speedUpCD ?? 0);
a.clear(); const t0 = Date.now(); u = await a.send(1997, { strValue: '' });
const f1997 = await waitF(() => a.got.find((x) => x.id === 1997 && x.uuid === u));
const upOk = !!f1997 && f1997.code === 0;
ck('1997 首帧可判定（code 0 或 -1）', !!f1997 && (f1997.code === 0 || f1997.code === -1));
if (upOk) {
  ck('1997 speedUpCD 是毫秒时间戳', Number(f1997.d?.speedUpCD ?? 0) > t0);
  ck('1997 points 保留', (f1997.d?.points ?? []).length >= 2);
  ck('1997 totalZhanLi > 0', Number(f1997.d?.totalZhanLi ?? 0) > 0);
  ck('1997 moveSpeed 抬升', Number(f1997.d?.moveSpeed ?? 0) >= 60);
} else {
  ck('1997 CD 未到期回 code=-1', f1997.code === -1);
  ck('1997 CD 分支与落档 speedUpCD 一致', priorCd > t0);
}
a.clear(); u = await a.send(1997, { strValue: '' });
const cd = await waitF(() => a.got.find((x) => x.id === 1997 && x.uuid === u));
ck('1997 CD 内再加速被拒 code=-1', !!cd && cd.code === -1);

// 2006：战报（自身 roleInfo.serverId 必须空串，客户端 find 才命中）
a.clear(); u = await a.send(2006, { str: 'hex-battle-e2e-1' }); f = await waitF(() => resp(a, 2006, u));
ck('2006 code=0', !!f);
ck('2006 battleLogs.id 回灌', String(f?.d?.battleLogs?.id ?? '') === 'hex-battle-e2e-1');
ck('2006 teamData = 2', (f?.d?.battleLogs?.teamData ?? []).length === 2);
const selfRow = (f?.d?.battleLogs?.teamData ?? [])[0];
ck('2006 自己行 accountId = test1', String(selfRow?.roleInfo?.accountId ?? '') === 'test1');
ck('2006 自己行 serverId 空', String(selfRow?.roleInfo?.serverId ?? '') === '');
ck('2006 自己行 birthSerId sN', /^s[0-9]+$/.test(String(selfRow?.birthSerId ?? '')));
ck('2006 battleTime 整数', Number.isInteger(Number(f?.d?.battleLogs?.battleTime)) && Number(f?.d?.battleLogs?.battleTime ?? 0) > 1e12);
ck('2006 roleData 非空', (selfRow?.roleData ?? []).length >= 1);
ck('2006 combatLogs.list >= 1', (f?.d?.combatLogs?.list ?? []).length >= 1);
a.clear(); u = await a.send(2006, { str: '' });
const nolog = await waitF(() => a.got.find((x) => x.id === 2006 && x.uuid === u));
ck('2006 空 logId 回 code=-1', !!nolog && nolog.code === -1);

a.ws.close();
const pass = checks.filter(([, v]) => v).length;
for (const [n, v] of checks) console.log((v ? '  ok ' : 'FAIL ') + n);
console.log('e2e ' + pass + '/' + checks.length);
console.log(pass === checks.length ? 'PASS hexmove-' + TABLE : 'FAIL hexmove-' + TABLE);
process.exit(pass === checks.length ? 0 : 1);
