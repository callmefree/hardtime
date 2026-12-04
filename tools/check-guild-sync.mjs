// tools/check-guild-sync.mjs - 第 71 轮 公会全局共享/入会流转/跨连接扇出 多并发验证（只读、可复跑）
// 用法：
//   node tools/check-guild-sync.mjs --unit              纯逻辑单测（无需服务）
//   TABLE=old PORT=9100 node tools/check-guild-sync.mjs
//   TABLE=hot PORT=19101 WORLD_FILE=/workspace/.tmp/... node tools/check-guild-sync.mjs
//   HOST=192.168.1.36 TABLE=hot PORT=9100 ...           经宿主 relay 同入口
// 用例：A=test1 会长（237 建会）、B=test2 申请者（232 申请→251 审批→248 退出）、C=未登录连接。
// 关键：审批真玩家后 world.byId(B).guild 指向 canon，B 的连接立即看到同一份公会状态。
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
  const U = await import('../server/src/modules/guild/guildsync.ts');
  const checks = [];
  const ck = (n, c) => checks.push([n, !!c]);
  const A = { connId: 1, player: { id: 'pA', name: 'A', lv: 50, vocation: 1, guild: undefined }, send() {}, log() {} };
  const B = { connId: 2, player: { id: 'pB', name: 'B', lv: 30, vocation: 2, guild: undefined }, send() {}, log() {} };
  const C = { connId: 3, player: null, send() {}, log() {} };
  const Dup = { connId: 2, player: B.player, send() {}, log() {} };
  U.resetRegistry();
  const g = { id: 'g1', name: '帮', lv: 1, money: 0, notice: 'hi', auto: 1, limitLv: 10,
    members: [{ id: 'pA', name: 'A', lv: 50, vocation: 1, rank: 1, zhanli: 2000, weekCount: 0, tatalContributor: 0 }],
    applies: [], donate: { money: 0, gold: 0 }, log: [] };
  U.registerGuild(g);
  ck('registerGuild / findGuild', U.findGuild('g1') === g);
  ck('allGuilds size 1', U.allGuilds().length === 1);
  ck('applyToGuild B true', U.applyToGuild(g, B.player) === true);
  ck('applyToGuild duplicate false', U.applyToGuild(g, B.player) === false);
  ck('applies contains B.id', g.applies.some((a) => a.id === 'pB'));
  const peers1 = U.guildPeers([A, B, C, Dup], 'g1');
  ck('guildPeers skips no-player and dedups connId', peers1.length === 0);
  A.player.guild = g; B.player.guild = g;
  const peers2 = U.guildPeers([A, B, C, Dup], 'g1');
  ck('guildPeers after link = A+B dedup', peers2.length === 2 && !peers2.some((p) => p.connId === 3));
  ck('approveIntoGuild B true', U.approveIntoGuild(g, B.player) === true);
  ck('B.guild === canon', B.player.guild === g);
  ck('members has pA+pB', g.members.map((m) => m.id).join(',') === 'pA,pB');
  ck('applies emptied', g.applies.length === 0);
  ck('applyToGuild already-member false', U.applyToGuild(g, B.player) === false);
  const shifted = { id: 'g1', name: '帮', lv: 1, money: 0, notice: 'hi', members: [], applies: [], donate: { money: 0, gold: 0 }, log: [] };
  A.player.guild = shifted; B.player.guild = g;
  U.resetRegistry(); U.registerGuild(g);
  const linked = U.rechainGuilds([A.player, B.player]);
  ck('rechainGuilds links copy to canon', linked === 2 && A.player.guild === g && B.player.guild === g);
  const empty = U.quitGuild(g, A.player);
  ck('quitGuild not empty (B remains)', empty === false && A.player.guild === undefined && g.members.length === 1);
  const empty2 = U.quitGuild(g, B.player);
  ck('quitGuild empty when last leaves', empty2 === true && g.members.length === 0);
  U.cancelApply(g, 'pB');
  ck('cancelApply idempotent', g.applies.length === 0);
  const body = U.guildListBody([g], '帮', false);
  ck('guildListBody row bangPaiName matches proto', body.list.length === 1 && body.list[0].bangPaiName === '帮' && body.list[0].id === 'g1');
  ck('guildListBody nameFilter excludes', U.guildListBody([g], '不存在', false).list.length === 0);
  U.dropGuild('g1');
  ck('dropGuild clears registry', U.findGuild('g1') === undefined && U.registrySize() === 0);
  // 第 221 轮：老存档清洗（DEMO_APPLY 的 g-apply-1 可能留在 applies 或已被批成 members）
  const dirty = { id: 'g9', name: '脏帮', lv: 1, money: 0, notice: '', auto: 1, limitLv: 10,
    members: [{ id: 'pA', name: 'A', lv: 50, vocation: 1, rank: 1, zhanli: 1000, weekCount: 0, tatalContributor: 0 },
      { id: 'g-apply-1', name: '想入会的旅人', lv: 8, vocation: 2, rank: 4, zhanli: 1200, weekCount: 0, tatalContributor: 0 }],
    applies: [{ id: 'g-apply-1', name: '想入会的旅人', lv: 8, zhanli: 1200, vocation: 2, touxiang: '' }],
    donate: { money: 0, gold: 0 }, log: [] };
  const dp = [{ id: 'pA', name: 'A', lv: 50, vocation: 1, guild: dirty }];
  const cleaned = U.sanitizeLegacyGuilds(dp);
  ck('sanitizeLegacyGuilds reports 1 guild', cleaned === 1);
  ck('sanitize drops demo apply', dirty.applies.length === 0);
  ck('sanitize drops demo member', dirty.members.map((m) => m.id).join(',') === 'pA');
  ck('sanitize idempotent', U.sanitizeLegacyGuilds(dp) === 0);
  const pass = checks.filter(([, v]) => v).length;
  for (const [n, v] of checks) console.log((v ? '  ok ' : 'FAIL ') + n);
  console.log('unit ' + pass + '/' + checks.length);
  console.log(pass === checks.length ? 'PASS guild-sync-unit' : 'FAIL guild-sync-unit');
  process.exit(pass === checks.length ? 0 : 1);
}

// ---- 端到端多连接验证 ----
const root = protobuf.loadSync(DIR + 'gamepb.proto');
const msgmap = JSON.parse(readFileSync(DIR + 'msgmap.json', 'utf8'));
const world = JSON.parse(readFileSync(WORLD, 'utf8'));
const p1 = world.players.find((p) => p.accountId === 'test1');
const p2 = world.players.find((p) => p.accountId === 'test2');
if (!p1 || !p2) { console.log('FAIL guild-sync (missing test1/test2 in ' + WORLD + ')'); process.exit(1); }
// r318 Stage 2a：加 258（捐献日志/剩余次数）与 423（日常进度）—— 探针只收集白名单内的号，
// 不在名单里的回包会被静默丢弃，看起来像「服务端没发」。
const WATCH = new Set([233, 234, 240, 250, 253, 11, 20, 232, 251, 248, 267, 258, 423, 424]);
const frame = (id, uuid, body) => {
  const b = Buffer.alloc(8 + body.length);
  b.writeInt16LE(body.length + 6, 0); b.writeInt16LE(3, 2); b.writeInt16LE(id, 4); b.writeInt16LE(uuid, 6);
  Buffer.from(body).copy(b, 8); return b;
};
const enc = (id, o) => { const n = msgmap.req[String(id)]; if (!n || o === null) return Buffer.alloc(0); const t = root.lookupType(n); return Buffer.from(t.encode(t.fromObject(o)).finish()); };
const dec = (id, buf) => { const n = msgmap.resp[String(id)]; if (!n) return null; const t = root.lookupType(n); return t.toObject(t.decode(buf), { longs: Number, defaults: false }); };
function client(tag) {
  const ws = new WebSocket('ws://' + HOST + ':' + PORT);
  let seq = 900; let netError = false;
  const got = [];
  let resolveOpen; const opened = new Promise((r) => { resolveOpen = r; });
  ws.on('open', () => resolveOpen());
  ws.on('error', () => { netError = true; resolveOpen(); });
  ws.on('message', (raw) => {
    const b = Buffer.from(raw); const id = b.readUInt16LE(6); const len = b.readInt32LE(0);
    if (!WATCH.has(id)) return;
    let d = null; try { d = len > 0 ? dec(id, b.subarray(14)) : null; } catch (e) { d = null; }
    got.push({ id, uuid: b.readUInt16LE(8), code: b.readInt32LE(10), d });
  });
  const send = async (id, o) => { ws.send(frame(id, seq++, enc(id, o))); await sleep(340); };
  const clear = () => { got.length = 0; };
  return { ws, send, clear, got, opened, netError: () => netError };
}
const login = async (c, accId, roleId) => { await c.send(1, { accId }); await c.send(3, { str: roleId }); };
const of = (c, id) => c.got.filter((f) => f.id === id);
const pushes = (c, id) => of(c, id).filter((f) => f.uuid === 0 && f.d);
const resps = (c, id) => of(c, id).filter((f) => f.uuid !== 0 && f.d);
const memberIds = (d) => (d?.list ?? []).map((m) => m.id);
const applyIds = (d) => (d?.list ?? []).map((a) => a.id);

const a = client('A'), b = client('B'), c = client('C');
await Promise.all([a.opened, b.opened, c.opened]);
if (a.netError() || b.netError() || c.netError()) { console.log('FAIL guild-sync (ws connect error ' + HOST + ':' + PORT + ')'); process.exit(1); }
const checks = [];
const ck = (n, v) => checks.push([n, !!v]);

// 前置：清掉旧帮派状态（若 world 里已有 guild，先 248 退出，保证从无帮派起步）
a.clear(); b.clear(); c.clear();
await login(a, 'test1', p1.id);
await a.send(233, null);
const pre = resps(a, 233);
if (pre.length && pre[0].d?.guildId) { await a.send(248, null); await sleep(300); }
await login(b, 'test2', p2.id);
await sleep(300);
a.clear(); b.clear(); c.clear();

// step1：A 建会（237）→ 233/234 响应 + 11 attrs 带 guildId；B/C 无帧
await a.send(237, { strValue: '晨曦公会', strValue2: '欢迎加入' });
// 建会要走 world.save() + 竞技场榜同步，实测 421ms 才回 233；固定 340ms 会读到空帧。
for (let i = 0; i < 75 && resps(a, 233).length < 1; i++) await sleep(40);
const aInfo = resps(a, 233);
const gid = aInfo.length && aInfo[0].d ? aInfo[0].d.guildId : '';
ck('237 -> A gets 233 with non-empty guildId', !!gid);
// 234 通知与 11 属性推送在 233 之后才发（world.save + 竞技场榜同步），实测可能晚于 233 上百毫秒；
// 固定等待会让「本应收到」变成假红（第 235 轮 r246 实测：233 到了、234/11 还没到）。
const got234 = () => of(a, 234).some((f) => f.d && f.d.info === '欢迎加入');
const got11 = () => of(a, 11).some((f) => (f.d?.attrs ?? []).some((x) => String(x.value) === gid));
for (let i = 0; i < 75 && gid && !(got234() && got11()); i++) await sleep(40);
ck('237 -> A gets 234 notice change (uuid=0 push)', got234());
ck('237 -> A gets 11 attrs guildId', got11());
ck('237 -> B (not in guild) gets no 233/234/240 push', pushes(b, 233).length === 0 && pushes(b, 234).length === 0 && pushes(b, 240).length === 0);
ck('237 -> C (no player) gets no frames', c.got.length === 0);
if (!gid) { for (const [n, v] of checks) console.log((v ? '  ok ' : 'FAIL ') + n); console.log('FAIL guild-sync (no gid)'); a.ws.close(); b.ws.close(); c.ws.close(); process.exit(1); }

// step2：B 253 列表发现 → BangPaiListResp 含 A 的公会（共享 registry 可见）
a.clear(); b.clear(); c.clear();
await b.send(253, { intValue: 0, strValue: '' });
const listResp = resps(b, 253);
ck('253 -> B gets list response', listResp.length >= 1);
ck('253 -> list contains A guild id', listResp.some((f) => (f.d?.list ?? []).some((r) => r.id === gid)));
ck('253 -> list row has bangPaiName + count', listResp.some((f) => (f.d?.list ?? []).some((r) => r.bangPaiName === '晨曦公会' && r.count >= 1)));

// step3：B 232 申请 → A 收 250 扇出含 B.id（B 自己不收、C 不收）
a.clear(); b.clear(); c.clear();
await b.send(232, { strValue: gid, intValue: 1 });
await sleep(400);
const a250 = pushes(a, 250);
ck('232 -> A gets 250 push with B.id', a250.some((f) => applyIds(f.d).includes(p2.id)));
ck('232 -> B (applicant) gets no 250 push', pushes(b, 250).length === 0);
ck('232 -> C gets no frames', c.got.length === 0);

// step4：A 251 审批同意 → B 收 233(guildId=gid)+240(双成员)，A 收 240 双成员；C 无帧
a.clear(); b.clear(); c.clear();
await a.send(251, { id: 0, strs: [p2.id] });
await sleep(500);
const b233 = pushes(b, 233), b240 = pushes(b, 240), a240 = pushes(a, 240);
ck('251 -> B gets 233 push with guildId (shared canon)', b233.some((f) => f.d?.guildId === gid));
ck('251 -> B gets 240 push with p1+p2 members', b240.some((f) => memberIds(f.d).includes(p1.id) && memberIds(f.d).includes(p2.id)));
ck('251 -> A gets 240 push with p1+p2 members', a240.some((f) => memberIds(f.d).includes(p1.id) && memberIds(f.d).includes(p2.id)));
ck('251 -> C gets no frames', c.got.length === 0);
ck('251 -> A also gets uuid-echo ack (251 resp=None)', of(a, 251).some((f) => f.uuid !== 0 && f.code === 0));

// step5：B 直接 233 查询 → 用自己连接看到同一 guildId（共享引用，不是各自副本）
b.clear();
await b.send(233, null);
ck('B direct 233 sees same guildId', resps(b, 233).some((f) => f.d?.guildId === gid && Number(f.d?.count) >= 2));

// step6：A 239 捐献 → 共享资金 + B 收 233/250/240 扇出（状态隔离：B 自己的 11 帧不发）
// r318 Stage 2a：先读一次 424 拿 TH008 的当前状态 —— 日常进度只对「已接(1)」的行推进，
// 复跑时 TH008 已变可领(2)，此时本步**不应**再推 423；用状态分支断言，避免复跑假红。
a.clear(); b.clear(); c.clear();
await a.send(424, {});
for (let i = 0; i < 25 && resps(a, 424).length < 1; i++) await sleep(40);
const th8Before = Number(((resps(a, 424)[0]?.d?.listMeiri) ?? []).find((r) => r.id === 'TH008')?.status ?? -1);
a.clear(); b.clear(); c.clear();
await a.send(239, { it: 10002 });
await sleep(400);
ck('239 -> B gets 233 push (guild state broadcast)', pushes(b, 233).length >= 1);
// r318 Stage 2a（P0-3）：资金增量必须严格等于 Familydonateitem.money(100)，不再是写死的 1000/100
ck('239 -> B 233 shows shared guild money (fresh guild: 0 -> 100)', pushes(b, 233).some((f) => Number(f.d?.money) === 100), 'money=' + pushes(b, 233).map((f) => f.d?.money).join(','));
// r318 Stage 2a：P0-3 每日次数 + TH008 联动
if (th8Before === 1) {
  ck('239 -> TH008 日常进度推进（S2C_423 it2>=1）', of(a, 423).some((f) => f.d?.id === 'TH008' && Number(f.d?.list?.[0]?.it2) >= 1), 'got=' + of(a, 423).map((f) => f.d?.id + ':' + f.d?.list?.[0]?.it2).join(','));
} else {
  ck('239 -> TH008 已非「已接」状态时不重复推进（th8Before=' + th8Before + '）', of(a, 423).filter((f) => f.d?.id === 'TH008').length === 0);
}
a.clear();
await a.send(258, null);
// 258 与 239 的回包/扇出是两个独立帧，负载高时可能晚到上百毫秒 —— 有界轮询，不放宽断言。
for (let i = 0; i < 50 && resps(a, 258).length < 1; i++) await sleep(40);
const leftCnt = resps(a, 258)[0]?.d?.count ?? [];
const leftMoney = Number((leftCnt.find((x) => x.it1 === 10002) ?? {}).it2);
const leftGold = Number((leftCnt.find((x) => x.it1 === 10004) ?? {}).it2);
ck('258 剩余次数按 Familydonateitem.everyCount（10002 剩 9 / 10004 剩 8；实测 ' + leftMoney + '/' + leftGold + '，raw=' + JSON.stringify(leftCnt).slice(0, 120) + '）', leftMoney === 9 && leftGold === 8);
ck('239 -> B gets 240 sync push', pushes(b, 240).length >= 1);
ck('239 -> B gets no 11 attrs (A money isolated)', of(b, 11).length === 0);
ck('239 -> C gets no frames', c.got.length === 0);

// step7：A 248 退出（非末位，B 仍在）→ B 收 233/240/250 同步；A 收 233 清空；C 无帧
a.clear(); b.clear(); c.clear();
await a.send(248, null);
await sleep(500);
ck('248 -> A gets 233 with empty guildId', of(a, 233).some((f) => f.d && f.d.guildId === ''));
ck('248 -> B still sees guildId (not dropped)', pushes(b, 233).some((f) => f.d?.guildId === gid));
ck('248 -> B 240 push no longer contains A', pushes(b, 240).some((f) => !memberIds(f.d).includes(p1.id) && memberIds(f.d).includes(p2.id)));
// 第 221 轮：申请列表为空时服务端整帧不发 250（空 repeated ⇒ 客户端 body=null 崩），故此处不再期望 250
ck('248 -> B gets no bogus 250 when applies empty', pushes(b, 250).every((f) => (f.d?.list?.length ?? 0) > 0));
ck('248 -> C gets no frames', c.got.length === 0);

// step8：B 248 退出（末位）→ 公会 drop，253 列表不再含 gid
b.clear();
await b.send(248, null);
await sleep(400);
await b.send(253, { intValue: 0, strValue: '' });
const after = resps(b, 253);
ck('248 last -> B 233 guildId empty', of(b, 233).some((f) => f.d && f.d.guildId === ''));
ck('248 last -> 253 list no longer contains gid', !after.some((f) => (f.d?.list ?? []).some((r) => r.id === gid)));

const pass = checks.filter(([, v]) => v).length;
for (const [n, v] of checks) console.log((v ? '  ok ' : 'FAIL ') + n);
console.log('TABLE=' + TABLE + ' HOST=' + HOST + ':' + PORT + ' checks ' + pass + '/' + checks.length);
const ok = pass === checks.length && !a.netError() && !b.netError() && !c.netError();
console.log(ok ? 'PASS guild-sync' : 'FAIL guild-sync');
a.ws.close(); b.ws.close(); c.ws.close();
process.exit(ok ? 0 : 1);
