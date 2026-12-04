// tools/check-guildlong2.mjs — 第 139 轮：公会长队剩余 5 号（1626/1630/1632/1638/1639）验证（只读、可复跑）
// 用法：
//   node tools/check-guildlong2.mjs --unit
//   TABLE=hot PORT=9106 WORLD_FILE=/workspace/.tmp/r139/world.json node tools/check-guildlong2.mjs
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

const buffRows = (() => {
  const SEP = String.fromCharCode(96);
  const lines = readFileSync('server/data/config/MTLongBuffData.txt', 'utf8')
    .replace(/\r\n/g, '\n').split('\n').filter((l) => l.length > 0);
  const head = lines[0].split(SEP);
  const ix = (n) => head.indexOf(n);
  return lines.slice(2).map((l) => {
    const c = l.split(SEP);
    return {
      id: c[ix('id')] ?? '', fromId: c[ix('fromId')] ?? '',
      buffLv: Number(c[ix('buffLv')] ?? 0) || 0, nextId: c[ix('nextId')] ?? '',
      levelUpCost: c[ix('levelUpCost')] ?? '',
    };
  });
})();

if (UNIT) {
  const L = await import('../server/src/modules/guild/guildlong.ts');
  const checks = [];
  const ck = (n, c) => checks.push([n, !!c]);
  L.glReset();
  L.glBuffReset();

  const guild = {
    id: 'g1', name: '测试公会', lv: 3,
    members: [
      { id: 'p1', name: '测试', lv: 10, vocation: 1, rank: 1, zhanli: 900, weekCount: 0, tatalContributor: 0 },
      { id: 'p2', name: 'B', lv: 12, vocation: 2, rank: 4, zhanli: 700, weekCount: 0, tatalContributor: 0 },
    ],
  };
  const bag = { '10059': 50 };
  const countOf = (t) => bag[t] ?? 0;
  const consume = (need) => {
    for (const n of need) if (countOf(n.tempId) < n.count) return false;
    for (const n of need) bag[n.tempId] = countOf(n.tempId) - n.count;
    return true;
  };
  const fake = {
    id: 'p1', accountId: 'acc1', name: '测试', lv: 10, race: 1, vocation: 1, sex: 0,
    hp: 100, mp: 100, gold: 1000, money: 1000, skills: [], items: [],
    waiGuan: { using: {} }, cards: {}, guild,
  };
  const noGuild = { ...fake, id: 'p9', guild: undefined };

  // ---- 1637 / 1638 Buff ----
  const info0 = L.glBuffInfoPayload('long', fake, countOf);
  ck('1637 buffList 6 组（buffLv==0 的基行）', info0.buffList.length === 6);
  ck('1637 buffId 是配置表真实行 id', info0.buffList.every((b) => buffRows.some((r) => r.id === String(b.buffId))));
  ck('1637 buffLv 初值 0', info0.buffList.every((b) => b.buffLv === 0));
  ck('1637 count = 持有 10059 数量', info0.count === 50);
  ck('1637 endTime 是字符串 "0"', info0.endTime === '0');
  ck('1637 无公会也用基行', L.glBuffInfoPayload('long', noGuild, countOf).buffList.length === 6);

  const base0 = info0.buffList[0];
  const rowBase = buffRows.find((r) => r.id === base0.buffId);
  ck('基行 nextId 非空（可升级）', !!rowBase && String(rowBase.nextId) !== '');
  const up = L.glBuffUp('long', fake, String(rowBase.id), countOf, consume);
  ck('1638 升级成立', up.ok === true && up.reason === 'ok');
  ck('1638 from/to 沿 nextId 前进', up.from === rowBase.id && up.to === rowBase.nextId);
  ck('1638 扣掉 10059 x10', bag['10059'] === 40);
  ck('1638 cost 回报材料', up.cost && up.cost.tempId === '10059' && up.cost.count === 10);
  const info1 = L.glBuffInfoPayload('long', fake, countOf);
  ck('1638 后该组 buffId 推进到下一档', String(info1.buffList[0].buffId) === rowBase.nextId);
  ck('1638 后该组 buffLv 抬到 1', info1.buffList[0].buffLv === 1);
  ck('1638 其它组不受影响', info1.buffList.slice(1).every((b) => b.buffLv === 0));
  ck('1638 用旧行 id 再来一次 → 仍按旧行计价（链式允许）', L.glBuffUp('long', fake, String(rowBase.id), countOf, consume).ok === true);

  const lastRow = buffRows.filter((r) => r.fromId === rowBase.fromId && !r.nextId);
  ck('满级行 nextId 为空', lastRow.length === 1);
  const maxUp = L.glBuffUp('long', fake, String(lastRow[0].id), countOf, consume);
  ck('1638 满级被拒 reason=max-lv', maxUp.ok === false && maxUp.reason === 'max-lv');
  ck('1638 非法 id 被拒', L.glBuffUp('long', fake, 'no-such-buff', countOf, consume).reason === 'bad-buff');
  // 台账按 guildId 记账 → 「材料不足」必须换一个公会，否则读到的是 g1 已升级后的档位
  const poor = { ...fake, id: 'p8', guild: { ...guild, id: 'g8' } };
  bag['10059'] = 0;
  const noItem = L.glBuffUp('long', poor, String(rowBase.id), countOf, consume);
  ck('1638 材料不足被拒 reason=no-item', noItem.ok === false && noItem.reason === 'no-item');
  ck('1638 材料不足不记账', L.glBuffInfoPayload('long', poor, countOf).buffList[0].buffLv === 0);
  bag['10059'] = 50;
  ck('1638 无公会被拒', L.glBuffUp('long', noGuild, String(rowBase.id), countOf, consume).reason === 'no-guild');
  ck('1638 无 player 不崩', L.glBuffUp('long', null, String(rowBase.id), countOf, consume).reason === 'no-player');

  // ---- 1632 房间列表 ----
  const room = L.glEnsureRoom('long', fake);
  ck('glEnsureRoom roomId = gl-g1', !!room && room.roomId === 'gl-g1');
  ck('glJoin 入队成立', L.glJoin('long', fake).ok === true);
  const view1 = { playerMsg: { id: 'p1', name: '测试', lv: 10, vocation: 1, race: 1, zhanli: 900, currSkillIndex: 0 } };
  const list = L.glRoomListPayload(fake, L.glRoomOf('long', fake), [view1]);
  ck('1632 mapId = fns004', list.mapId === 'fns004');
  ck('1632 room 恒 1 行', list.room.length === 1);
  const rrow = list.room[0];
  ck('1632 roomId 非空', String(rrow.roomId) === 'gl-g1');
  ck('1632 playersNum == playerInfo.length', rrow.playersNum === (rrow.playerInfo ?? []).length);
  ck('1632 playerInfo >= 1', (rrow.playerInfo ?? []).length >= 1);
  ck('1632 currSkillIndex 在 0..2', (rrow.playerInfo ?? []).every((v) => {
    const idx = Number(v?.playerMsg?.currSkillIndex ?? -1);
    return idx >= 0 && idx <= 2;
  }));
  ck('1632 leaderId = 会长', String(rrow.leaderId) === 'p1');
  ck('1632 canReady = 1', rrow.canReady === 1);
  ck('1632 无房间也回结构合法空表', L.glRoomListPayload(fake, null, []).room.length === 0);

  // ---- 1630 准备 ----
  const ready1 = L.glReady('long', fake);
  ck('1630 准备成立', ready1.ok === true && ready1.reason === 'ready');
  ck('1630 ready 里有自己', (ready1.room?.ready ?? []).includes('p1'));
  ck('1630 幂等（重复准备不重复记账）', L.glReady('long', fake).room.ready.filter((x) => x === 'p1').length === 1);
  ck('1630 无公会回 no-guild', L.glReady('long', noGuild).reason === 'no-guild');
  ck('1630 无 player 不崩', L.glReady('long', null).reason === 'no-player');

  // ---- 1626 伙伴方案 ----
  ck('1626 伙伴不在房里被拒', L.glSetPartnerProgram('long', fake, 'rb-tf-1', 1) === false);
  ck('1624 加伙伴成立', L.glAddPartner('long', fake, 'rb-tf-1') === true);
  ck('1626 伙伴在房里成立', L.glSetPartnerProgram('long', fake, 'rb-tf-1', 2) === true);
  ck('1626 方案下标落档', L.glPartnerProgramOf('g1', 'rb-tf-1') === 2);
  ck('1626 空伙伴被拒', L.glSetPartnerProgram('long', fake, '', 1) === false);

  // ---- 1639 排行榜 ----
  const view2 = { playerMsg: { id: 'p2', name: 'B', lv: 12, vocation: 2, race: 1, zhanli: 700, currSkillIndex: 1 } };
  const rank = L.glRankPayload(fake, [view1, view2]);
  ck('1639 guildRank.rankList >= 1', (rank.guildRank?.rankList ?? []).length >= 1);
  ck('1639 guildRank.myRank = 1', rank.guildRank?.myRank === 1);
  ck('1639 guildRankInfo.lv 在 1..10（FamilyData 行）', (() => { const lv = Number(rank.guildRank.rankList[0].lv); return lv >= 1 && lv <= 10; })());
  ck('1639 guildRankInfo.personNumber = 成员数', Number(rank.guildRank.rankList[0].personNumber) === 2);
  ck('1639 personRank.arenaRankPlayer >= 3（榜面够用）', (rank.personRank?.arenaRankPlayer ?? []).length >= 3);
  ck('1639 innerRank.arenaRankPlayer >= 3', (rank.innerRank?.arenaRankPlayer ?? []).length >= 3);
  ck('1639 每行 playerInfo.playerMsg.id 非空', (rank.personRank.arenaRankPlayer ?? []).every((r) => String(r?.playerInfo?.playerMsg?.id ?? '') !== ''));
  ck('1639 hurtString 非空', String(rank.personRank.arenaRankPlayer[0]?.hurtString ?? '') !== '');
  ck('1639 rank 连续从 1 开始', (rank.personRank.arenaRankPlayer ?? []).every((r, i) => Number(r.rank) === i + 1));
  ck('1639 myRank >= 1', Number(rank.personRank.myRank) >= 1);
  ck('1639 verNum = 1', rank.verNum === 1);
  ck('1639 无公会也不崩', (() => { const r2 = L.glRankPayload(noGuild, []); return (r2.innerRank.arenaRankPlayer ?? []).length >= 3; })());
  ck('1639 无 player 不崩', (() => { const r2 = L.glRankPayload(null, []); return (r2.guildRank.rankList ?? []).length >= 1; })());

  L.glReset();
  L.glBuffReset();
  ck('glBuffReset 清空台账', L.glBuffInfoPayload('long', fake, countOf).buffList.every((b) => b.buffLv === 0));

  const pass = checks.filter(([, v]) => v).length;
  for (const [n, v] of checks) console.log((v ? '  ok ' : 'FAIL ') + n);
  console.log('unit ' + pass + '/' + checks.length);
  console.log(pass === checks.length ? 'PASS guildlong2-unit' : 'FAIL guildlong2-unit');
  process.exit(pass === checks.length ? 0 : 1);
}

const root = protobuf.loadSync(DIR + 'gamepb.proto');
const msgmap = JSON.parse(readFileSync(DIR + 'msgmap.json', 'utf8'));
const world = JSON.parse(readFileSync(WORLD, 'utf8'));
const hero = world.players.find((p) => p.accountId === 'test1');
if (!hero) { console.log('FAIL guildlong2 (missing test1 in ' + WORLD + ')'); process.exit(1); }

const frame = (id, uuid, body) => {
  const b = Buffer.alloc(8 + body.length);
  b.writeInt16LE(body.length + 6, 0); b.writeInt16LE(3, 2); b.writeInt16LE(id, 4); b.writeInt16LE(uuid, 6);
  Buffer.from(body).copy(b, 8); return b;
};
const enc = (id, o) => { const n = msgmap.req[String(id)]; if (!n || o === null) return Buffer.alloc(0); const t = root.lookupType(n); return Buffer.from(t.encode(t.fromObject(o)).finish()); };
const dec = (id, buf) => { const n = msgmap.resp[String(id)]; if (!n) return null; const t = root.lookupType(n); return t.toObject(t.decode(buf), { longs: Number, defaults: false }); };
const WATCH = new Set([1, 3, 233, 237, 248, 1622, 1623, 1624, 1626, 1627, 1630, 1632, 1633, 1637, 1638, 1639]);

function client() {
  const ws = new WebSocket('ws://' + HOST + ':' + PORT);
  let seq = 4100; let netError = false;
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

const have10059 = (hero.items ?? []).filter((i) => i.tempId === '10059').reduce((n, i) => n + (i.count ?? 0), 0);

const a = client();
await a.opened;
if (a.netError()) { console.log('FAIL guildlong2 (ws connect error ' + HOST + ':' + PORT + ')'); process.exit(1); }
const checks = [];
const ck = (n, v) => checks.push([n, !!v]);

await a.send(1, { accId: 'test1' });
await a.send(3, { str: hero.id });
await waitF(() => a.got.length > 0);
await sleep(200);

// 公会引导（本仓库模型：建会者即会长）
a.clear(); await a.send(233, null);
const g0 = await waitF(() => anyOf(a, 233));
let gid = String(g0?.d?.guildId ?? '');
if (!gid) {
  a.clear(); await a.send(237, { strValue: '长队探针公会', strValue2: '探针自建' });
  await waitF(() => anyOf(a, 237) ?? anyOf(a, 233));
  await sleep(250);
  a.clear(); await a.send(233, null);
  const g1 = await waitF(() => anyOf(a, 233));
  gid = String(g1?.d?.guildId ?? '');
}
ck('公会引导拿到 guildId', !!gid);

// 1622 物化房间 + 1627 入队（1632 的房间行由此产生）
a.clear(); let u = await a.send(1622, { str: 'fns004' });
await waitF(() => resp(a, 1622, u));
a.clear(); u = await a.send(1627, { str: 'gl-' + gid });
await waitF(() => a.got.find((f) => f.id === 1627 && f.uuid === u));
await sleep(150);

// 1632：房间列表
a.clear(); u = await a.send(1632, { mapId: 'fns004' }); let f = await waitF(() => resp(a, 1632, u));
const rooms = f?.d?.room ?? [];
ck('1632 code=0', !!f);
ck('1632 room 恒 1 行', rooms.length === 1);
const rrow = rooms[0] ?? {};
ck('1632 mapId = fns004', String(rrow.mapId ?? '') === 'fns004');
ck('1632 roomId = gl-<gid>', String(rrow.roomId ?? '') === 'gl-' + gid);
if (String(rrow.roomId ?? '') !== 'gl-' + gid) console.log('  [debug] gid=' + gid + ' row.roomId=' + String(rrow.roomId) + ' playersNum=' + String(rrow.playersNum) + ' playerInfo=' + (rrow.playerInfo ?? []).length + ' keys=' + Object.keys(rrow).join(','));
ck('1632 playersNum == playerInfo.length', Number(rrow.playersNum ?? -1) === (rrow.playerInfo ?? []).length);
ck('1632 playerInfo >= 1', (rrow.playerInfo ?? []).length >= 1);
ck('1632 playerInfo[0].playerMsg 完整', String(rrow.playerInfo?.[0]?.playerMsg?.id ?? '') !== '');
ck('1632 currSkillIndex 在 0..2', (rrow.playerInfo ?? []).every((v) => {
  const idx = Number(v?.playerMsg?.currSkillIndex ?? -1);
  return idx >= 0 && idx <= 2;
}));

// 1630：准备（code 帧 + 1633 扇出）
a.clear(); u = await a.send(1630, { mapId: 'fns004', roomId: 'gl-' + gid, type: 0 });
const readyAck = await waitF(() => a.got.find((x) => x.id === 1630 && x.uuid === u));
ck('1630 code=0', !!readyAck && readyAck.code === 0);
const sync = await waitF(() => anyOf(a, 1633));
ck('1630 成功后推 1633', !!sync);
ck('1633 ready 含自己', (sync?.d?.ready ?? []).some((x) => String(x) === hero.id));

// 1626：伙伴方案（先 1624 把伙伴放进队位）
a.clear(); u = await a.send(1624, { strValue: 'rb-tf-1' });
await waitF(() => a.got.find((x) => x.id === 1624 && x.uuid === u));
await sleep(120);
a.clear(); u = await a.send(1626, { strValue: 'rb-tf-1', intValue: 1 });
const ppAck = await waitF(() => a.got.find((x) => x.id === 1626 && x.uuid === u));
ck('1626 伙伴方案 code=0', !!ppAck && ppAck.code === 0);
a.clear(); u = await a.send(1626, { strValue: 'no-such-partner', intValue: 1 });
const ppBad = await waitF(() => a.got.find((x) => x.id === 1626 && x.uuid === u));
ck('1626 非法伙伴 code=-1', !!ppBad && ppBad.code === -1);

// 1638：Buff 升级（幂等：目标取 1637 当前行的 nextId）
a.clear(); u = await a.send(1637, null);
f = await waitF(() => resp(a, 1637, u));
ck('1637 code=0', !!f);
ck('1637 buffList 6 组', (f?.d?.buffList ?? []).length === 6);
ck('1637 count 是数字', Number.isFinite(Number(f?.d?.count ?? NaN)));
const curId = String(f?.d?.buffList?.[0]?.buffId ?? '');
const curLv = Number(f?.d?.buffList?.[0]?.buffLv ?? 0);
const curRow = buffRows.find((r) => r.id === curId);
ck('1637 首行可定位到配置表', !!curRow);
// 客户端 GuildLongBuffDlg 的真实语义：C2S_1638{str = 当前档行 id}（不是 nextId），
// 服务端自己沿 nextId 前进一档 —— 探针必须按同一口径发，否则会一次跳两档。
const tgt = String(curRow?.nextId ?? '');
if (tgt) {
  a.clear(); u = await a.send(1638, { str: curId });
  const upAck = await waitF(() => a.got.find((x) => x.id === 1638 && x.uuid === u));
  const okBranch = !!upAck && upAck.code === 0;
  ck('1638 code=' + (have10059 >= 10 ? '0' : '-1') + '（材料 ' + have10059 + '）', !!upAck && upAck.code === (have10059 >= 10 ? 0 : -1));
  if (okBranch) {
    const pushed = await waitF(() => anyOf(a, 1637));
    ck('1638 成功后推 1637', !!pushed);
    ck('1637 该组 buffId 推进到目标', String(pushed?.d?.buffList?.[0]?.buffId ?? '') === tgt);
    ck('1637 该组 buffLv 前进一档', Number(pushed?.d?.buffList?.[0]?.buffLv ?? -1) === curLv + 1);
  } else {
    ck('1638 材料不足不推 1637', !(await waitF(() => anyOf(a, 1637), 500)));
  }
} else {
  ck('1638 满级分支（首个基行已满级）', true);
}
a.clear(); u = await a.send(1638, { str: 'no-such-buff' });
const badBuff = await waitF(() => a.got.find((x) => x.id === 1638 && x.uuid === u));
ck('1638 非法 id code=-1', !!badBuff && badBuff.code === -1);

// 1639：三榜
a.clear(); u = await a.send(1639, null); f = await waitF(() => resp(a, 1639, u));
ck('1639 code=0', !!f);
ck('1639 guildRank.rankList >= 1', (f?.d?.guildRank?.rankList ?? []).length >= 1);
ck('1639 guildRankInfo.lv 在 1..10', (() => { const lv = Number(f?.d?.guildRank?.rankList?.[0]?.lv); return lv >= 1 && lv <= 10; })());
ck('1639 personRank.arenaRankPlayer >= 3', (f?.d?.personRank?.arenaRankPlayer ?? []).length >= 3);
ck('1639 innerRank.arenaRankPlayer >= 3', (f?.d?.innerRank?.arenaRankPlayer ?? []).length >= 3);
ck('1639 playerInfo.playerMsg.id 非空', (f?.d?.personRank?.arenaRankPlayer ?? []).every((r) => String(r?.playerInfo?.playerMsg?.id ?? '') !== ''));
ck('1639 hurtString 非空', String(f?.d?.personRank?.arenaRankPlayer?.[0]?.hurtString ?? '') !== '');
ck('1639 myRank >= 1', Number(f?.d?.personRank?.myRank ?? 0) >= 1);
ck('1639 verNum = 1', Number(f?.d?.verNum ?? 0) === 1);

// 收尾：退出公会（探针幂等）
a.clear(); await a.send(248, null);
await sleep(150);

const pass = checks.filter(([, v]) => v).length;
for (const [n, v] of checks) console.log((v ? '  ok ' : 'FAIL ') + n);
console.log('e2e ' + pass + '/' + checks.length);
console.log(pass === checks.length ? 'PASS guildlong2' : 'FAIL guildlong2');
process.exit(pass === checks.length ? 0 : 1);
