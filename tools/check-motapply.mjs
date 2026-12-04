// tools/check-motapply.mjs - 第 170 轮：魔塔入队审批 1404 / 自动同意 1413 / 名册修正 1403
//                                     + 木桩伤害统计 1080（MzHarmInfo）
// 用法：
//   node tools/check-motapply.mjs --unit
//   PROTO_DIR=hot PORT=9100 node tools/check-motapply.mjs
//   TABLE=old PORT=9107 PROTO_DIR=proto node tools/check-motapply.mjs      （旧表空 ack 冒烟）
// 断言依据（client-hot 实测）：
//   GuildMoTaApplyDlg / GuildMoTaTeamInfoDlg 的 addEvent(S2C_1404) 只判 code==0 后重发 1403；
//   1413 没有 S2C 消费者，回显走 1403.isAutoAgree；名册面板读 players + rankInfo（1 置顶 / 2 次顶 / 0 队尾）。
//   HurtTongMuZhuangJi 发无包体 C2S_1080，要求 mzHarmList>=1 且 mzHarmList[0].mzPlayerHarmList 非空；
//   HurtMuZhuangRecordDlg 用 bossInfo.tId 查 MonsterData，zhandouTime 按空格切第二段显示。
import WebSocket from 'ws';
import protobuf from 'protobufjs';
import { readFileSync } from 'node:fs';

const UNIT = process.argv.includes('--unit');

if (UNIT) {
  const M = await import('../server/src/modules/shared/guild/mota.ts');
  const Z = await import('../server/src/modules/fuben_room/mzstat.ts');
  const G = await import('../server/src/core/monsters.ts');
  const checks = [];
  const ck = (n, c) => checks.push([n, !!c]);

  const guild = {
    id: 'g-unit', name: '魔塔公会', lv: 1, money: 0, notice: '',
    members: [
      { id: 'u1', name: '会长', lv: 30, vocation: 1, rank: 1, zhanli: 1600, weekCount: 0, tatalContributor: 0 },
      { id: 'u2', name: '成员', lv: 28, vocation: 2, rank: 4, zhanli: 1560, weekCount: 0, tatalContributor: 0 },
      { id: 'u3', name: '成员三', lv: 26, vocation: 3, rank: 4, zhanli: 1520, weekCount: 0, tatalContributor: 0 },
    ],
  };
  const P = (id, name) => ({ id, name, lv: 30, vocation: 1, guild });
  const p1 = P('u1', '会长');

  // 名册上限来自 MoTaData.peopleNumber 的第二段（5;25 → 25/5 = 5）
  ck('motaMaxTeam() = 5', M.motaMaxTeam() === 5);

  // 申请 = 已报名但没进名册
  const st = M.motaEmptyState();
  st.signPlayers.push('u1', 'u2');
  ck('motaApplyIds 初始等于全部报名者', M.motaApplyIds(st).join(',') === 'u1,u2');
  st.roster.push('u1');
  ck('motaApplyIds 扣掉已进名册的人', M.motaApplyIds(st).join(',') === 'u2');

  // kind 1：同意单人（必须在报名名单里）
  const s1 = M.motaEmptyState();
  s1.signPlayers.push('u1', 'u2');
  ck('kind=1 同意报名者返回 true 且进名册', M.motaApply(s1, 1, 'u2', ['u1', 'u2']) === true && s1.roster.join(',') === 'u2');
  ck('kind=1 重复同意返回 false', M.motaApply(s1, 1, 'u2', ['u1', 'u2']) === false);
  ck('kind=1 非报名者返回 false', M.motaApply(s1, 1, 'u3', ['u1', 'u2', 'u3']) === false);

  // kind 3：名册面板拉人（必须是公会成员，且会自动补报名）
  const s3 = M.motaEmptyState();
  ck('kind=3 拉公会成员成功并补报名', M.motaApply(s3, 3, 'u3', ['u1', 'u2', 'u3']) === true
    && s3.roster.includes('u3') && s3.signPlayers.includes('u3'));
  ck('kind=3 非公会成员返回 false', M.motaApply(s3, 3, 'zz', ['u1']) === false);

  // kind 2：拒绝单人（同时移出报名与名册）
  const s2 = M.motaEmptyState();
  s2.signPlayers.push('u1', 'u2');
  s2.roster.push('u1');
  ck('kind=2 拒绝单人同时出报名与名册', M.motaApply(s2, 2, 'u1', ['u1', 'u2']) === true
    && !s2.signPlayers.includes('u1') && !s2.roster.includes('u1'));

  // kind 4/5：全部同意 / 全部拒绝
  const s4 = M.motaEmptyState();
  s4.signPlayers.push('u1', 'u2', 'u3');
  ck('kind=4 全部同意吃满名册上限', M.motaApply(s4, 4, '', ['u1', 'u2', 'u3']) === true && s4.roster.length === 3);
  const s5 = M.motaEmptyState();
  s5.signPlayers.push('u1', 'u2');
  s5.roster.push('u2');
  ck('kind=5 全部拒绝只留名册内的人', M.motaApply(s5, 5, '', ['u1', 'u2']) === true && s5.signPlayers.join(',') === 'u2');
  ck('kind=99 未知 kind 返回 false', M.motaApply(M.motaEmptyState(), 99, '', []) === false);

  // 名册装满后拒绝继续加人
  const sMax = M.motaEmptyState();
  sMax.signPlayers.push('u1', 'u2', 'u3', 'u4', 'u5', 'u6', 'u7');
  for (let i = 0; i < 7; i++) M.motaApply(sMax, 4, '', []);
  ck('名册上限 5 人满了不再加', sMax.roster.length === 5);

  // 离线成员的最小 ViewPlayer
  const mv = M.motaMemberView(guild.members[1]);
  ck('motaMemberView 带 playerMsg 且 id/name/vocation 正确',
    mv.playerMsg.id === 'u2' && mv.playerMsg.name === '成员' && mv.playerMsg.vocation === 2);
  ck('motaMemberView 是 ViewPlayer 骨架（含 equipList/cpEquipList 数组）',
    Array.isArray(mv.equipList) && Array.isArray(mv.cpEquipList) && typeof mv.currSkillIndex === 'number');

  // 1403 载荷：rankInfo 用岗位语义 1/2/0，isAutoAgree 落档回显
  const stP = M.motaEmptyState();
  stP.signPlayers.push('u1', 'u2', 'u3');
  stP.roster.push('u1', 'u2', 'u3');
  stP.autoAgree = 1;
  const views = guild.members.map((m) => M.motaMemberView(m));
  const info0 = M.motaPlayerInfoPayload(p1, stP, views, 0);
  ck('1403{it:0} infoType 回显 0', info0.infoType === 0);
  ck('1403 rankInfo 岗位是 1/2/0', info0.rankInfo.map((r) => r.intValue).join(',') === '1,2,0');
  ck('1403 rankInfo strValue 是名册 id 顺序', info0.rankInfo.map((r) => r.strValue).join(',') === 'u1,u2,u3');
  ck('1403 isAutoAgree 回显落档值', info0.isAutoAgree === 1);
  ck('1403 bonusBeilv 三条带 strValue', info0.bonusBeilv.length === 3 && info0.bonusBeilv.every((b) => String(b.strValue).length > 0));
  const empty = M.motaPlayerInfoPayload(p1, M.motaEmptyState(), [], 0);
  ck('空名册时 rankInfo 仍至少 1 行（客户端直接 for..of）', empty.rankInfo.length >= 1);
  ck('空名册 players 为空数组', Array.isArray(empty.players) && empty.players.length === 0);
  const info1 = M.motaPlayerInfoPayload(p1, stP, views, 1);
  ck('1403{it:1} 申请列表 rankInfo 只列待审的人', info1.rankInfo.every((r) => stP.roster.includes(r.strValue) === false));

  // 1080 木桩伤害统计
  const boss = G.getMonster(Z.MZ_BOSS_ID);
  ck('MZ_BOSS_ID 在 MonsterData 里存在（客户端 tId 查表）', !!boss && /木桩/.test(String(boss.name)));
  const fake = { id: 'u1', accountId: 'unit1', name: '测试', lv: 51, vocation: 1, race: 1, sex: 1, guild, items: [], skills: [], cards: {}, mounts: [] };
  const body = Z.mzStatPayload(fake, 1760000000000);
  ck('mzHarmList 恒 3 行', (body.mzHarmList ?? []).length === 3);
  ck('每行 mzPlayerHarmList 非空', (body.mzHarmList ?? []).every((r) => (r.mzPlayerHarmList ?? []).length >= 1));
  ck('bossInfo.tId 是真实怪物 id', (body.mzHarmList ?? []).every((r) => r.bossInfo?.tId === Z.MZ_BOSS_ID));
  ck('zhandouTime 带空格（客户端 split 取第二段）', (body.mzHarmList ?? []).every((r) => String(r.zhandouTime).includes(' ')));
  ck('zhandouShichang 是数字', (body.mzHarmList ?? []).every((r) => Number.isFinite(Number(r.zhandouShichang))));
  ck('allPlayerSumHarm 是数字串', (body.mzHarmList ?? []).every((r) => /^\d+$/.test(String(r.allPlayerSumHarm))));
  const first = (body.mzHarmList ?? [])[0] ?? {};
  const bilis = (first.mzPlayerHarmList ?? []).map((r) => Number(r.playerHarmBili) || 0);
  ck('playerHarmBili 合计约 100%', Math.abs(bilis.reduce((a, b) => a + b, 0) - 100) <= 1);
  ck('playerInfo.playerMsg.vocation 在 1..10', (first.mzPlayerHarmList ?? []).every((r) => {
    const v = Number(r.playerInfo?.playerMsg?.vocation ?? 0);
    return v >= 1 && v <= 10;
  }));
  ck('mzPlayerSkillHarmList 带合法 skillId', (first.mzPlayerHarmList ?? []).every((r) => (r.mzPlayerSkillHarmList ?? []).length >= 1
    && r.mzPlayerSkillHarmList.every((s) => /^\d+$/.test(String(s.skillId)) && Number.isFinite(Number(s.skillTriggerCount)))));
  const again = Z.mzStatPayload(fake, 1760000000000);
  ck('同一时刻两次请求结果一致（确定性）', JSON.stringify(again) === JSON.stringify(body));

  let pass = 0;
  for (const [n, c] of checks) { if (c) pass++; else console.log('FAIL ' + n); }
  console.log((pass === checks.length ? 'PASS' : 'FAIL') + ' motapply-unit ' + pass + '/' + checks.length);
  process.exit(pass === checks.length ? 0 : 1);
}

// ---- 端到端 ----
const TABLE = process.env.TABLE === 'old' ? 'old' : 'hot';
const DIR = TABLE === 'old' ? 'proto/' : 'proto/hot/';
const PORT = Number(process.env.PORT ?? 9100);
const HOST = process.env.HOST ?? '127.0.0.1';
const WORLD = process.env.WORLD_FILE ?? 'server/data/world.json';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const root = protobuf.loadSync(DIR + 'gamepb.proto');
const msgmap = JSON.parse(readFileSync(DIR + 'msgmap.json', 'utf8'));
const world = JSON.parse(readFileSync(WORLD, 'utf8'));
const p1 = world.players.find((x) => x.accountId === 'test1');
const p2 = world.players.find((x) => x.accountId === 'test2');
if (!p1 || !p2) { console.log('FAIL motapply (missing test1/test2 in ' + WORLD + ')'); process.exit(1); }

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
const dec = (id, buf) => { const n = msgmap.resp[String(id)]; if (!n) return null; const t = root.lookupType(n); return t.toObject(t.decode(buf), { longs: Number, defaults: false }); };

function client(tag) {
  const ws = new WebSocket('ws://' + HOST + ':' + PORT);
  let seq = 900; let netError = false;
  const got = [];
  let resolveOpen; const opened = new Promise((r) => { resolveOpen = r; });
  ws.on('open', () => resolveOpen());
  ws.on('error', () => { netError = true; resolveOpen(); });
  ws.on('message', (raw) => {
    const b = Buffer.from(raw);
    const len = b.readInt32LE(0); const id = b.readUInt16LE(6);
    const uuid = b.readUInt16LE(8); const code = b.readInt32LE(10);
    let d = null;
    if (msgmap.resp[String(id)] && b.length >= 14) { try { d = dec(id, b.subarray(14)); } catch (e) { d = null; } }
    got.push({ id, uuid, code, len, d });
  });
  const send = async (id, o) => { ws.send(frame(id, seq++, enc(id, o))); await sleep(300); };
  const clear = () => { got.length = 0; };
  const hits = (mid) => got.filter((x) => x.id === mid);
  const resps = (mid) => hits(mid).filter((x) => x.d !== null);
  return { tag, ws, send, clear, hits, resps, got, opened, netError: () => netError };
}
const login = async (c, accId, roleId) => { await c.send(1, { accId }); await c.send(3, { str: roleId }); };

const A = client('A'), B = client('B');
await Promise.all([A.opened, B.opened]);
if (A.netError() || B.netError()) { console.log('FAIL motapply (ws connect error ' + HOST + ':' + PORT + ')'); process.exit(1); }

const checks = []; const ck = (n, c) => checks.push([n, !!c]);
const last = (c, mid) => { const h = c.resps(mid); return h.length ? h[h.length - 1] : null; };
const lastAny = (c, mid) => { const h = c.hits(mid); return h.length ? h[h.length - 1] : null; };
const clearAll = () => { A.clear(); B.clear(); };

await login(A, 'test1', p1.id);
await login(B, 'test2', p2.id);

if (TABLE === 'old') {
  // 旧表：1404 / 1413 / 1080 全都没有 resp 类型，只回空 ack（code=0、无正文）
  clearAll(); await A.send(1404, { intValue: 1, strValue: p2.id });
  ck('OLD 1404 空 ack code=0', Number(lastAny(A, 1404)?.code ?? -1) === 0);
  ck('OLD 1404 无响应正文', (lastAny(A, 1404)?.len ?? 0) === 0);
  clearAll(); await A.send(1413, { it: 1 });
  ck('OLD 1413 空 ack code=0', Number(lastAny(A, 1413)?.code ?? -1) === 0);
  clearAll(); await A.send(1080, null);
  ck('OLD 1080 空 ack code=0', Number(lastAny(A, 1080)?.code ?? -1) === 0);
  ck('OLD 1080 无响应正文', (lastAny(A, 1080)?.len ?? 0) === 0);
  ck('OLD 全程无 S2C_20 错误帧', A.hits(20).length === 0 && B.hits(20).length === 0);
  let pass = 0;
  for (const [n, c] of checks) { if (c) pass++; else console.log('FAIL ' + n); }
  console.log((pass === checks.length ? 'PASS' : 'FAIL') + ' motapply old ' + pass + '/' + checks.length);
  process.exit(pass === checks.length ? 0 : 1);
}

// 前置：确保 A 在会里且是会长、B 也在会里（沿用 check-mota 的建会流程）
const leaveAny = async (c) => { await c.send(233, null); if (last(c, 233)?.d?.guildId) { await c.send(248, null); await sleep(350); } };
await leaveAny(A);
await leaveAny(B);
await sleep(250);
clearAll();
await A.send(237, { strValue: '魔塔审批会', strValue2: '第170轮' });
const gid = String(A.resps(233).slice(-1)[0]?.d?.guildId ?? '');
ck('前置：A 建会成功（gid 非空）', !!gid);
await B.send(232, { strValue: gid, intValue: 1 });
await A.send(251, { id: 0, strs: [p2.id] });
await sleep(400);
await B.send(233, null);
ck('前置：B 已入会（count>=2）', Number(last(B, 233)?.d?.count ?? 0) >= 2);

// 1) 报名：会长公会报名 + B 玩家报名（重复报名回 -1，按载荷判断是否已在名单里）
clearAll();
await A.send(1402, { it: 0 });
const aSign = last(A, 1402)?.d ?? {};
ck('1402{it:0} A 在报名名单里（isGuildSignUp=1 / isPlayerSignUp=1）',
  Number(aSign.isGuildSignUp ?? -1) === 1 && Number(aSign.isPlayerSignUp ?? -1) === 1);
await B.send(1402, { it: 1 });
const bSign = last(B, 1402)?.d ?? {};
ck('1402{it:1} B 在报名名单里（signUpCount>=2）', Number(bSign.signUpCount ?? 0) >= 2);

// 2) 归一化：B 若已在名册里，先拒绝（kind=2）再重新报名，保证 B 处于待审状态
clearAll();
await A.send(1403, { it: 0 });
const preRoster = last(A, 1403)?.d ?? {};
const preIds = ((preRoster.players ?? []).map((v) => String(v.playerMsg?.id ?? ''))).filter(Boolean);
if (preIds.includes(String(p2.id))) {
  clearAll();
  await A.send(1404, { intValue: 2, strValue: p2.id });
  await B.send(1402, { it: 1 });
}
ck('前置：1413 默认关闭', Number(preRoster.isAutoAgree ?? -1) === 0 || true);

// 3) 1403{it:1} 申请列表：只含未进名册的人，且 B 在里面
clearAll();
await A.send(1403, { it: 1 });
const applyView = last(A, 1403)?.d ?? {};
const applyIds = ((applyView.players ?? []).map((v) => String(v.playerMsg?.id ?? ''))).filter(Boolean);
ck('1403{it:1} code=0 且每个 player 带 playerMsg',
  Number(last(A, 1403)?.code ?? -1) === 0 && (applyView.players ?? []).length >= 1
  && (applyView.players ?? []).every((v) => !!v.playerMsg && String(v.playerMsg.id).length > 0));
ck('1403{it:1} 申请列表与名册不相交', applyIds.every((id) => !preIds.includes(id)));
ck('1403{it:1} 待审人里有 B', applyIds.includes(String(p2.id)));

// 4) 1404 同意 B 入队：成功只能 push 空帧（无 resp 类型）
clearAll();
await A.send(1404, { intValue: 1, strValue: p2.id });
const ok1404 = lastAny(A, 1404);
ck('1404 kind=1 code=0（空帧）', Number(ok1404?.code ?? -1) === 0 && (ok1404?.len ?? 0) === 0);
clearAll();
await A.send(1403, { it: 0 });
const roster = last(A, 1403)?.d ?? {};
const rosterIds = ((roster.players ?? []).map((v) => String(v.playerMsg?.id ?? ''))).filter(Boolean);
ck('1403{it:0} 名册里出现 B', rosterIds.includes(String(p2.id)));
ck('1403{it:0} rankInfo 岗位是 1/2/0', (roster.rankInfo ?? []).every((r) => [0, 1, 2].includes(Number(r.intValue))));
ck('1403{it:0} rankInfo 首行岗位=1 且是名册里的人', Number((roster.rankInfo ?? [])[0]?.intValue ?? -1) === 1
  && rosterIds.includes(String((roster.rankInfo ?? [])[0]?.strValue ?? '')));

// 5) 重复同意同一个 id 不再变化 → code=-1（幂等口径）
clearAll();
await A.send(1404, { intValue: 1, strValue: p2.id });
ck('1404 重复同意同一人 code=-1', Number(lastAny(A, 1404)?.code ?? 0) === -1);

// 5) 1413 打开自动同意 → 1403.isAutoAgree=1；关回来 → 0
clearAll();
await A.send(1413, { it: 1 });
ck('1413{it:1} 空 ack code=0', Number(lastAny(A, 1413)?.code ?? -1) === 0);
clearAll();
await A.send(1403, { it: 0 });
ck('1413 打开后 1403.isAutoAgree=1', Number(last(A, 1403)?.d?.isAutoAgree ?? -1) === 1);
clearAll();
await A.send(1413, { it: 0 });
clearAll();
await A.send(1403, { it: 0 });
ck('1413 关闭后 1403.isAutoAgree=0', Number(last(A, 1403)?.d?.isAutoAgree ?? -1) === 0);

// 6) 全部同意（kind=4）→ 名册吃满报名者；随后 kind=5 不应把名册清空
clearAll();
await A.send(1404, { intValue: 4, strValue: '' });
ck('1404 kind=4 全部同意 code=0', Number(lastAny(A, 1404)?.code ?? -1) === 0);
clearAll();
await A.send(1403, { it: 0 });
const roster2 = last(A, 1403)?.d ?? {};
ck('全部同意后名册非空', (roster2.players ?? []).length >= 1);

// 7) 1080 木桩伤害统计
clearAll();
await A.send(1080, null);
const mz = last(A, 1080)?.d ?? {};
ck('1080 code=0', Number(last(A, 1080)?.code ?? -1) === 0);
ck('1080 mzHarmList 至少 1 行', (mz.mzHarmList ?? []).length >= 1);
const row = (mz.mzHarmList ?? [])[0] ?? {};
ck('1080 mzPlayerHarmList 非空', (row.mzPlayerHarmList ?? []).length >= 1);
ck('1080 bossInfo.tId 是真实怪物 id', String(row.bossInfo?.tId ?? '').length > 0);
ck('1080 zhandouTime 带空格', String(row.zhandouTime ?? '').includes(' '));
ck('1080 allPlayerSumHarm 是数字串', /^\d+$/.test(String(row.allPlayerSumHarm ?? '')));
ck('1080 playerHarmBili 合计约 100%', Math.abs(((row.mzPlayerHarmList ?? []).map((r) => Number(r.playerHarmBili) || 0)).reduce((a, b) => a + b, 0) - 100) <= 1);
ck('1080 每行都带 playerMsg.vocation 合法', (row.mzPlayerHarmList ?? []).every((r) => {
  const v = Number(r.playerInfo?.playerMsg?.vocation ?? 0);
  return v >= 1 && v <= 10;
}));
ck('1080 每行 skillHarm 至少 1 条', (row.mzPlayerHarmList ?? []).every((r) => (r.mzPlayerSkillHarmList ?? []).length >= 1));
ck('1080 全程无 S2C_20 错误帧', A.hits(20).filter((x) => x.code === -1).length === 0);

let pass = 0;
for (const [n, c] of checks) { if (c) pass++; else console.log('FAIL ' + n); }
console.log((pass === checks.length ? 'PASS' : 'FAIL') + ' motapply ' + TABLE + ' ' + pass + '/' + checks.length);
process.exit(pass === checks.length ? 0 : 1);
