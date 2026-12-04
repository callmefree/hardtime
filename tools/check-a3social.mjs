// tools/check-a3social.mjs - 第 189 轮 Batch-A3：13 个「客户端有消费者但服务端不发」的 S2C 缺口
// 覆盖：156 邮件列表 / 236 成员职位 / 242 公会岗位信号 / 252 入会结果 / 255 邀请列表 / 272 公会 BOSS 刷新 /
//       353 电视广播 / 354 聊天删除 / 372 好友申请通知 / 379 好友聊天历史 / 405 稀有精英刷新 /
//       406 挂机日志 / 407 挂机统计
// 未接（本轮明确不做，见 docs）：197 天赋点变更、225 声望等级 —— 服务端没有天赋点/声望台账，
// 没有真实事件源，硬造会伪造玩家进度。
// 用法：
//   node --experimental-strip-types tools/check-a3social.mjs --unit
//   TABLE=hot PORT=9106 WORLD_FILE=/workspace/.tmp/r189/world.json node tools/check-a3social.mjs
//   TABLE=old PORT=9107 WORLD_FILE=/workspace/.tmp/r189/world-old.json node tools/check-a3social.mjs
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
const ROOT_DIR = new URL('../', import.meta.url).pathname;
const cfg = (n) => readFileSync(ROOT_DIR + 'server/data/config/' + n, 'utf8');
const tableRows = (n) => {
  const txt = cfg(n).replace(/\r/g, '').split('\n').filter((l) => l.length);
  const BT = String.fromCharCode(96);
  const head = txt[0].split(BT);
  return txt.slice(2).map((l) => { const c = l.split(BT); const o = {}; head.forEach((h, i) => { o[h] = c[i]; }); return o; });
};

if (UNIT) {
  const S = await import('../server/src/modules/shared/social/socialstate.ts');
  const checks = [];
  const ck = (n, c) => checks.push([n, !!c]);
  const bad = (fn, tag) => { try { fn(); return false; } catch { return true; } };
  // 156 邮件列表
  const ml = S.ssMailList(1, [{ id: "m1", type: 0, status: 0, title: "T", msg: "B", items: [], createdAt: 1 }]);
  ck('156 邮件列表 1 行且带 id/title', ml.list.length === 1 && ml.list[0].id === 'm1' && !!ml.list[0].title);
  // 236 职位
  ck('236 rank 4 合法', S.ssMemberRankChange('p1', 4).rank === 4);
  ck('236 rank 0 被拒', bad(() => S.ssMemberRankChange('p1', 0)));
  ck('236 空 id 被拒', bad(() => S.ssMemberRankChange('', 1)));
  // 242 / 252
  ck('242 缺省 it=1', S.ssGuildPostSignal().it === 1);
  ck('252 成功 intValue=0（客户端 0 才弹窗）', S.ssGuildJoinResult(true).intValue === 0);
  ck('252 失败 intValue=1 且带理由', S.ssGuildJoinResult(false, '拒绝').intValue === 1 && S.ssGuildJoinResult(false, '拒绝').strValue === '拒绝');
  // 255 邀请列表
  const inv = S.ssGuildInvitesOf('me', [
    { id: 'g1', name: '甲团', lv: 3, members: [{ id: 'lead', name: '会长', rank: 1 }], invites: [{ id: 'me', name: 'me' }] },
    { id: 'g2', name: '乙团', lv: 1, members: [{ id: 'x', name: 'X', rank: 1 }], invites: [{ id: 'other', name: 'o' }] },
  ]);
  ck('255 只回邀请我的团', inv.list.length === 1 && inv.list[0].id === 'g1' && inv.list[0].bangPaiName === '甲团');
  ck('255 会长名兜底到领导人', inv.list[0].name === '会长');
  ck('255 空邀请列表不抛而是空数组', S.ssGuildInvitesOf('me', [{ id: 'g', name: 'n', members: [], invites: [] }]).list.length === 0);
  ck('255 无 guildName 的行被跳过', S.ssGuildInvitesOf('me', [{ id: 'g', name: '', members: [], invites: [{ id: 'me', name: 'me' }] }]).list.length === 0);
  // 272 公会 BOSS 刷新
  const pt = tableRows('MonsterPointData.txt')[0];
  ck('272 合法 mapId 原样回显', S.ssGuildBossRefresh(pt.mapId).str === pt.mapId);
  ck('272 未知 mapId 被拒', bad(() => S.ssGuildBossRefresh('no-such-map')));
  // 353 电视广播
  ck('353 MsgData 29 要两个参数', S.ssTvBroadcast(29, ['甲', '乙']).strs.length === 2);
  ck('353 回填 MsgData id（客户端按 id 查模板）', S.ssTvBroadcast(29, ['甲', '乙']).id === 29);
  ck('353 参数不足被拒', bad(() => S.ssTvBroadcast(29, ['甲'])));
  ck('353 未知模板被拒', bad(() => S.ssTvBroadcast(999999, [])));
  // 354 聊天删除
  ck('354 按 senderId 回显', S.ssChatDelete('p2').str === 'p2');
  ck('354 空 id 被拒', bad(() => S.ssChatDelete('')));
  // 372 好友申请
  const ap = S.ssFriendApplyOf({ id: 'p9', name: '九号', sex: 1, lv: 30, vocation: 2, items: [], skills: [], equips: {} });
  ck('372 申请人资料含 id/name/lv', ap.id === 'p9' && ap.name === '九号' && ap.lv === 30);
  ck('372 空 id 被拒', bad(() => S.ssFriendApply({ id: '', name: 'x' })));
  // 379 好友聊天历史
  const hist = S.ssFriendChatHistory('p2', [
    { from: 'p2', msg: '晚', time: 200, status: 0 },
    { from: 'p1', msg: '早', time: 100, status: 0 },
  ]);
  ck('379 按时间升序且 id=发送者', hist.list.length === 2 && hist.list[0].msg === '早' && hist.list[0].id === 'p1');
  ck('379 毫秒时间戳被拒', bad(() => S.ssFriendChatHistory('p2', [{ from: 'p2', msg: 'x', time: Date.now(), status: 0 }])));
  ck('379 空 playerId 被拒', bad(() => S.ssFriendChatHistory('', [])));
  // 405 稀有精英刷新
  ck('405 存活 intValue=0 且秒级 intValue2', S.ssBossRefresh(pt.id, true, 0).intValue === 0 && S.ssBossRefresh(pt.id, false, 30).intValue === 1);
  ck('405 未知点位被拒', bad(() => S.ssBossRefresh('nope', true, 0)));
  // 406 / 407
  ck('406 type=1 不需要额外参数（log 只有时间本身）', S.ssGuaJiLog(1, []).type === 1 && /^\d\d:\d\d:\d\d$/.test(String(S.ssGuaJiLog(1, []).log)));
  ck('406 type=1 多给参数被拒', bad(() => S.ssGuaJiLog(1, ['x'])));
  ck('406 未知 type 被拒', bad(() => S.ssGuaJiLog(999999, [])));
  const st = S.ssGuaJiStatistics({});
  ck('407 默认全 0 且 expString 可转数字', st.money === 0 && st.expString === '0' && st.expRateString === '0' && Number.isFinite(Number(st.expString)));
  const pass = checks.filter(([, v]) => v).length;
  for (const [n, v] of checks) console.log((v ? '  ok ' : 'FAIL ') + n);
  console.log('unit ' + pass + '/' + checks.length);
  console.log(pass === checks.length ? 'PASS a3social-unit' : 'FAIL a3social-unit');
  process.exit(pass === checks.length ? 0 : 1);
}

// ---- 端到端 ----
const root = protobuf.loadSync(DIR + 'gamepb.proto');
const msgmap = JSON.parse(readFileSync(DIR + 'msgmap.json', 'utf8'));
const world = JSON.parse(readFileSync(WORLD, 'utf8'));
const p1 = world.players.find((p) => p.accountId === 'test1');
const p2 = world.players.find((p) => p.accountId === 'test2');
if (!p1 || !p2) { console.log('FAIL a3social (missing test1/test2 in ' + WORLD + ')'); process.exit(1); }
const freshGuild = !p1.guild && !p2.guild;
const WATCH = new Set([1, 3, 4, 10, 20, 156, 233, 235, 236, 242, 250, 251, 252, 255, 256, 265, 272, 353, 354, 360, 371, 372, 375, 376, 379, 401, 404, 405, 406, 407]);
const frame = (id, uuid, body) => {
  const b = Buffer.alloc(8 + body.length);
  b.writeInt16LE(body.length + 6, 0); b.writeInt16LE(3, 2); b.writeInt16LE(id, 4); b.writeInt16LE(uuid, 6);
  Buffer.from(body).copy(b, 8); return b;
};
const enc = (id, o) => {
  const n = msgmap.req[String(id)]; if (!n || o === null) return Buffer.alloc(0);
  const t = root.lookupType(n); return Buffer.from(t.encode(t.fromObject(o)).finish());
};
const dec = (id, buf) => { const n = msgmap.resp[String(id)]; if (!n) return null; const t = root.lookupType(n); try { return t.toObject(t.decode(buf), { longs: Number, defaults: false }); } catch { return null; } };
function client() {
  const ws = new WebSocket('ws://' + HOST + ':' + PORT);
  let seq = 900; let netError = false;
  const got = [];
  let resolveOpen; const opened = new Promise((r) => { resolveOpen = r; });
  ws.on('open', () => resolveOpen());
  ws.on('error', () => { netError = true; resolveOpen(); });
  ws.on('message', (raw) => {
    const b = Buffer.from(raw); const id = b.readUInt16LE(6); const len = b.readInt32LE(0);
    if (!WATCH.has(id)) return;
    let d = null; try { d = len > 0 ? dec(id, b.subarray(14)) : null; } catch { d = null; }
    got.push({ id, uuid: b.readUInt16LE(8), code: b.readInt32LE(10), d });
  });
  const send = async (id, o) => { ws.send(frame(id, seq++, enc(id, o))); await sleep(320); };
  const waitLast = async (id, ms = 3000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { const f = got.filter((x) => x.id === id); if (f.length) return f[f.length - 1]; await sleep(40); } return null; };
  const waitCount = async (id, n, ms = 3000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (got.filter((x) => x.id === id).length >= n) return true; await sleep(40); } return false; };
  const clear = () => { got.length = 0; };
  const close = () => { try { ws.close(); } catch {} };
  return { ws, send, clear, got, opened, netError: () => netError, waitLast, waitCount, close };
}

const a = client();
const b = client();
await Promise.all([a.opened, b.opened]);
if (a.netError() || b.netError()) { console.log('FAIL a3social (ws connect error ' + HOST + ':' + PORT + ')'); process.exit(1); }
const checks = [];
const ck = (n, v) => checks.push([n, !!v]);
await a.send(1, { accId: 'test1' });
await a.send(3, { str: p1.id });
await b.send(1, { accId: 'test2' });
await b.send(3, { str: p2.id });
await sleep(800);

// 156 登录邮件列表：有信才发（空箱不发，空 repeated 会被解成 undefined）
ck('156 登录推邮件列表（含标题）', a.got.some((x) => x.id === 156 && x.code === 0 && (x.d?.list ?? []).length >= 1 && !!(x.d?.list ?? [])[0]?.title));
a.clear(); b.clear();

// 405 稀有精英刷新：随 401 面板逐点同步（it=0 那次才发）
await a.send(401, { it: 0 });
await a.waitCount(405, 1);
const f405 = a.got.filter((x) => x.id === 405);
ck('405 至少同步 1 个点位', f405.length >= 1);
ck('405 每帧 strValue 是点位 id 且 intValue=0 存活', f405.length >= 1 && f405.every((x) => !!x.d?.strValue && Number(x.d?.intValue) === 0));
ck('405 intValue2 是秒（本轮 0）', f405.length >= 1 && f405.every((x) => Number(x.d?.intValue2) === 0));
a.clear();
await a.send(401, { it: 1 });
await sleep(400);
ck('405 it=1 那次不重复推', a.got.filter((x) => x.id === 405).length === 0);
a.clear();

// 406 / 407 挂机日志与统计：r313 起严格由托管开关（C2S_402)门控 —— 官服 20261124-s1 全段
// 没发过 402/403，406/407 恒 0 帧；20261123-1902 开了托管才 406x5935/407x6694 地喷。
// 先验「未开托管不发」，再 402 开托管验「发了」，最后 402 停托管验「停了又不发」。
a.clear();
await a.send(404, null);
await a.waitLast(404);
await sleep(300);
ck('未开托管：404 只回面板，406/407 一帧都不发', a.got.filter((x) => x.id === 406).length === 0 && a.got.filter((x) => x.id === 407).length === 0);
// r315 起 `status` 是三态（0=从未托管 / 1=托管中 / 2=已结算冻结，且 `2` 没有回 `0` 的入口，见
// docs/r315-plan.md §十 Q1）。所以「未开托管」这个断言只能钉「不是 1」——它才是客户端判托管中的唯一值；
// 钉 `===0` 在「这个号托管过一次」的世界上恒假（会随夹具状态假红）。
ck('未开托管：404 的 status 不是 1（客户端只把 1 当托管中）', Number(a.got.filter((x) => x.id === 404).slice(-1)[0]?.d?.status ?? -1) !== 1);
a.clear();
await a.send(402, { it: 0 });
await a.waitLast(402);
a.clear();
await a.send(404, null);
const f406 = await a.waitLast(406);
const f407 = await a.waitLast(407);
const f404on = await a.waitLast(404);
ck('开托管后 404 的 status=1', Number(f404on?.d?.status ?? -1) === 1);
ck('406 挂机日志 type=1 且 log 是时间串', f406?.code === 0 && Number(f406?.d?.type) === 1 && /^\d\d:\d\d:\d\d$/.test(String(f406?.d?.log ?? '')));
// OLD 的 GuJiStatistics 只有 6 个字段（money/moneyRate/exp/expRate/monsterNum/bossNum），
// expString/expRateString 是热更新增的，旧表解不出来 → 按表分支断言。
if (TABLE === 'hot')
  ck('407 挂机统计 8 字段齐全且 expString 可转数字', f407?.code === 0 && Number(f407?.d?.money) === 0 && String(f407?.d?.expString) === '0' && Number.isFinite(Number(f407?.d?.expString)));
else
  ck('407 挂机统计 6 字段全 0（旧表无 expString）', f407?.code === 0 && Number(f407?.d?.money) === 0 && Number(f407?.d?.exp) === 0 && Number(f407?.d?.monsterNum) === 0 && Number(f407?.d?.bossNum) === 0);
a.clear();
await a.send(402, { it: 1 });
await a.waitLast(402);
a.clear();
await a.send(404, null);
await a.waitLast(404);
await sleep(300);
ck('停托管后 406/407 又不下发（开关是唯一门控）', a.got.filter((x) => x.id === 406).length === 0 && a.got.filter((x) => x.id === 407).length === 0);
a.clear(); b.clear();

// 第 223 轮：world.json 里 test1/test2 本来就是好友，先清成已知初值，否则 371 会走 already 分支回 -1
for (const [c, peer] of [[a, p2.id], [b, p1.id]]) {
  await c.send(373, { strValue: String(peer), intValue: 1 });
  await c.send(373, { strValue: String(peer), intValue: 0 });
}
a.clear(); b.clear();

// 371 只产生待处理申请；B 收到 372（第 223 轮：371 type=1 不再直接建好友）
await a.send(371, { strs: [String(p2.id)], id: 1 });
const f371 = await a.waitLast(371);
const f372 = await b.waitLast(372);
ck('371 加好友只回 type=1 申请已发送', f371?.code === 0 && Number(f371?.d?.type) === 1);
ck('372 被加的一方收到申请人资料', f372?.code === 0 && String(f372?.d?.id) === String(p1.id) && !!f372?.d?.name);
b.clear();

// B 同意：375 type=1 + A 376 type=1（不补这步，后续 360/379 会因双方不是好友而红）
await b.send(375, { strs: [String(p1.id)], id: 1 });
const f375 = await b.waitLast(375);
const f376 = await a.waitLast(376);
ck('375 同意回真实好友资料', f375?.code === 0 && Number(f375?.d?.type) === 1 && String(f375?.d?.id) === String(p1.id) && Number(f375?.d?.lv) === Number(p1.lv) && Number(f375?.d?.zhanli) > 0);
ck('376 通知申请人已成为好友', f376?.code === 0 && Number(f376?.d?.type) === 1 && String(f376?.d?.id) === String(p2.id));
a.clear(); b.clear();

// 354 删好友：A 删 B，A 收到按 senderId 的聊天删除；B 侧也清掉单向关系
await a.send(373, { strValue: String(p2.id), intValue: 1 });
const f354 = await a.waitLast(354);
ck('354 回显被删好友的 senderId', f354?.code === 0 && String(f354?.d?.str) === String(p2.id));
await b.send(373, { strValue: String(p1.id), intValue: 1 });
await b.waitLast(373);
a.clear(); b.clear();

// 379 好友聊天历史：重新加好友 → B 同意 → 发私聊 → 拉 360，应同时收到 379
await a.send(371, { strs: [String(p2.id)], id: 1 });
await b.waitLast(372);
await b.send(375, { strs: [String(p1.id)], id: 1 });
await a.waitLast(376);
await a.send(351, { type: 4, idx: 0, msg: 'a3 hello', playerId: String(p2.id), name: String(p2.name ?? '') });
await sleep(200);
// 旧表 msgmap.req 没有 360（旧客户端也不发），服务端连请求都解不出来 → OLD 侧不发送、只跳过断言
if (TABLE === 'hot') await a.send(360, { strValue: String(p2.id), strValue2: '1' });
const f360 = TABLE === 'hot' ? await a.waitLast(360) : null;
const f379 = TABLE === 'hot' ? await a.waitLast(379) : null;
if (TABLE === 'hot') {
  ck('360 私聊历史非空', f360?.code === 0 && (f360?.d?.liaotianInfoList ?? []).length >= 1);
  ck('379 好友聊天历史同源非空', f379?.code === 0 && String(f379?.d?.playerId) === String(p2.id) && (f379?.d?.list ?? []).length >= 1);
  ck('379 每行 id=发送者且 time 是秒', (f379?.d?.list ?? []).length >= 1 && (f379?.d?.list ?? []).every((r) => !!r.id && Number(r.time) > 0 && Number(r.time) < 1e11));
} else {
  // 旧表无 C2S_360 req 类型，服务端 decodeReq 恒 null（R132 私聊同款限制），旧表该链路不可达
  ck('OLD 表缺 C2S_360 请求类型，360/379 链路仅在热更表可达（如实跳过）', true);
}
a.clear(); b.clear();

// 272 公会 BOSS 刷新：回显地图 id
const pt = tableRows('MonsterPointData.txt')[0];
await a.send(272, { str: String(pt.mapId) });
const f272 = await a.waitLast(272);
ck('272 回显刷新地图', f272?.code === 0 && String(f272?.d?.str) === String(pt.mapId));
a.clear();

// 255 + 236 + 242 + 252 + 353 公会链路
let gid = '';
if (freshGuild) {
  await b.send(237, { strValue: 'A3校验团', strValue2: '第189轮' });
  const f233 = await b.waitLast(233);
  // ShowBangPaiInfoResp 没有 id 字段（lv/bangpaiName/name/count/rank/auto），只能校验名字
  ck('前置：B 建会成功（233 回显帮派名）', f233?.code === 0 && String(f233?.d?.bangpaiName) === 'A3校验团');
  await b.send(256, { str: String(p1.id) });
  await a.waitLast(235, 1500);
  await a.send(265, null);
  const f255 = await a.waitLast(255);
  const inv = (f255?.d?.list ?? []).find((r) => String(r.bangPaiName) === 'A3校验团');
  gid = String(inv?.id ?? '');
  ck('255 邀请列表含 B 的帮派（id 即帮派 id）', f255?.code === 0 && !!gid && String(inv?.name) === String(p2.name ?? ''));
  await a.send(232, { intValue: 1, strValue: gid });
  await sleep(200);
  await b.send(251, { id: 0, strs: [String(p1.id)] });
  const f242 = await b.waitLast(242);
  const f252 = await b.waitLast(252);
  const f236 = await b.waitLast(236);
  const f353 = await b.waitLast(353);
  ck('242 公会岗位信号 code=0 且 it=1', f242?.code === 0 && Number(f242?.d?.it) === 1);
  ck('252 审批结果 intValue=0（通过）', f252?.code === 0 && Number(f252?.d?.intValue) === 0);
  ck('236 被通过者职位=4', f236?.code === 0 && String(f236?.d?.id) === String(p1.id) && Number(f236?.d?.rank) === 4);
  // 审批后 251 会 broadcastGuildState → 每个成员各收一帧 233；rank 必须按成员表取真实值，
  // 否则新成员被刷回会长视图（guild.ts 原硬编码 rank:1 的缺陷）。
  const f233b = await a.waitLast(233);
  ck('233 广播按真实成员 rank 回显（新成员 rank=4）', f233b?.code === 0 && Number(f233b?.d?.rank) === 4 && Number(f233b?.d?.count) >= 2);
  ck('353 电视广播带 MsgData id=29 且两个参数（审批人+申请人）', f353?.code === 0 && Number(f353?.d?.id) === 29 && (f353?.d?.strs ?? []).length === 2 && String((f353?.d?.strs ?? [])[0]) === String(p2.name) && String((f353?.d?.strs ?? [])[1]) === String(p1.name));
} else {
  // 非首次运行：帮派已存在（guilds 落在 fixture 里），只校验无条件下发的 242/252 与 255 形状
  await b.send(251, { id: 0, strs: [] });
  const f242 = await b.waitLast(242);
  const f252 = await b.waitLast(252);
  ck('242 公会岗位信号 code=0 且 it=1', f242?.code === 0 && Number(f242?.d?.it) === 1);
  ck('252 审批结果（空名单也回包）', f252?.code === 0 && Number(f252?.d?.intValue) === 0);
  await a.send(265, null);
  const f255 = await a.waitLast(255, 1500);
  ck('255 已在帮派/无邀请时不炸（可不发）', f255 === null || Array.isArray(f255?.d?.list));
  ck('236/353 跳过（fixture 已有帮派，无真实审批事件）', true);
}
a.close(); b.close();
await sleep(200);

const pass = checks.filter(([, v]) => v).length;
for (const [n, v] of checks) console.log((v ? '  ok ' : 'FAIL ') + n);
console.log(pass + '/' + checks.length);
console.log(pass === checks.length ? 'PASS a3social-' + TABLE : 'FAIL a3social-' + TABLE);
process.exit(pass === checks.length ? 0 : 1);

