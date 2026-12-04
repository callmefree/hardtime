// tools/check-arena-rank.mjs - M4 长尾 631 竞技场排行榜跨连接实时榜单验证（只读、可复跑）
// 用法：
//   node tools/check-arena-rank.mjs --unit              纯逻辑单测（无需服务）
//   TABLE=old PORT=9100 node tools/check-arena-rank.mjs
//   TABLE=hot PORT=19101 node tools/check-arena-rank.mjs
//   HOST=192.168.1.36 TABLE=hot PORT=9100 ...           经宿主 relay 同入口
//   WORLD_FILE=/path/world.json 覆盖角色存档路径
// 客户端消费者：client-hot/ArenaManager.ts initData(e) 读 arenaRankPlayer/myRank/myScore/maxRank；
//   ArenaSignUpDlg 要求 arenaRankPlayer.length>=3（机器人陪跑保证不崩）。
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

// ---- 纯逻辑单测：不连服务，直接验证聚合/排序/去重/机器人补齐/双表 maxRank/收件人 ----
if (UNIT) {
  const { arenaRankRows, arenaRankBody, arenaRankPeers, fitScore } = await import('../server/src/modules/arena/arenarank.ts');
  const mk = (connId, id, lv, opts = {}) => ({ connId, player: opts.noPlayer ? null : { id, name: 'n' + id, lv, vocation: 1 }, send() {}, log() {} });
  const checks = [];
  const ck = (n, c) => checks.push([n, !!c]);
  const A = mk(1, 'pA', 50), B = mk(2, 'pB', 30), C = mk(3, 'pC', 10);
  const G = mk(4, 'pG', 99, { noPlayer: true });
  const Dup = mk(5, 'pA', 50);
  ck('fitScore lv50 = 2000', fitScore(A.player) === 2000);
  let rows = arenaRankRows([A, B, C]);
  ck('3 real -> 3 rows no robot', rows.length === 3 && rows.every((r) => r.isRobot === 0));
  ck('rows sorted score desc', rows[0].id === 'pA' && rows[1].id === 'pB' && rows[2].id === 'pC');
  ck('rows rank 1,2,3', rows.map((r) => r.rank).join(',') === '1,2,3');
  rows = arenaRankRows([A, Dup, B, C]);
  ck('dedup by player.id (same id multi-conn)', rows.filter((r) => r.isRobot === 0).length === 3);
  rows = arenaRankRows([A, B]);
  ck('2 real -> >=3 rows padded with robots', rows.length === 3 && rows.some((r) => r.isRobot === 1));
  ck('1 real -> >=3 rows', arenaRankRows([A]).length === 3);
  rows = arenaRankRows([]);
  ck('0 real -> 3 robots', rows.length === 3 && rows.every((r) => r.isRobot === 1));
  const bodyA = arenaRankBody(A, [A, B, C], false);
  ck('bodyA myRank=1 myScore=2000', bodyA.myRank === 1 && bodyA.myScore === 2000);
  const bodyC = arenaRankBody(C, [A, B, C], false);
  ck('bodyC myRank=3 myScore=1200', bodyC.myRank === 3 && bodyC.myScore === 1200);
  ck('no player -> myRank=0 myScore=0', arenaRankBody(G, [A, B, C, G], false).myRank === 0 && arenaRankBody(G, [A, B, C, G], false).myScore === 0);
  ck('old body has no maxRank', !('maxRank' in arenaRankBody(A, [A, B, C], false)));
  ck('hot body has maxRank=rows', arenaRankBody(A, [A, B, C], true).maxRank === 3);
  const peers = arenaRankPeers([A, B, C, G, { connId: 2, player: B.player, send() {}, log() {} }]);
  ck('peers exclude no-player conn', !peers.some((p) => p.connId === 4));
  ck('peers dedup by connId', peers.filter((p) => p.connId === 2).length === 1);
  ck('peers count = 3 logged-in', peers.length === 3);
  const pass = checks.filter(([, v]) => v).length;
  for (const [n, v] of checks) console.log((v ? '  ok ' : 'FAIL ') + n);
  console.log('unit ' + pass + '/' + checks.length);
  console.log(pass === checks.length ? 'PASS arena-rank-unit' : 'FAIL arena-rank-unit');
  process.exit(pass === checks.length ? 0 : 1);
}

// ---- 端到端多连接验证 ----
const root = protobuf.loadSync(DIR + 'gamepb.proto');
const msgmap = JSON.parse(readFileSync(DIR + 'msgmap.json', 'utf8'));
const world = JSON.parse(readFileSync(WORLD, 'utf8'));
const p1 = world.players.find((p) => p.accountId === 'test1');
const p2 = world.players.find((p) => p.accountId === 'test2');
if (!p1 || !p2) { console.log('FAIL arena-rank (missing test1/test2 in ' + WORLD + ')'); process.exit(1); }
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
    if (id !== 631) return;
    let d = null; try { d = len > 0 ? dec(631, b.subarray(14)) : null; } catch (e) { d = null; }
    got.push({ uuid: b.readUInt16LE(8), d });
  });
  const send = async (id, o) => { ws.send(frame(id, seq++, enc(id, o))); await sleep(320); };
  const clear = () => { got.length = 0; };
  return { ws, send, clear, got, opened, netError: () => netError };
}
const login = async (c, accId, roleId) => { await c.send(1, { accId }); await c.send(3, { str: roleId }); };
const has = (frames, pid) => frames.some((f) => f.d && (f.d.arenaRankPlayer ?? []).some((r) => r.id === pid));
// 只看最后一条推送：多连接场景下旧推送可能延迟到达，聚合断言必须针对最新榜单快照。
const pushes = (c) => { const f = c.got.filter((x) => x.uuid === 0 && x.d); return f.length ? [f[f.length - 1]] : []; };
const resps = (c) => c.got.filter((f) => f.uuid !== 0 && f.d);
const rankOf = (d, pid) => (d.arenaRankPlayer ?? []).find((r) => r.id === pid)?.rank;

const a = client('A'), b = client('B'), c = client('C');
await Promise.all([a.opened, b.opened, c.opened]);
if (a.netError() || b.netError() || c.netError()) { console.log('FAIL arena-rank (ws connect error ' + HOST + ':' + PORT + ')'); process.exit(1); }
const checks = [];
const ck = (n, v) => checks.push([n, !!v]);

// step1：仅 A 登录 -> A 收到 uuid=0 推送（含 p1、机器人补齐 >=3）；C 未登录不该收到
a.clear(); b.clear(); c.clear();
await login(a, 'test1', p1.id);
await sleep(500);
ck('login A -> A gets 631 push with p1', has(pushes(a), p1.id));
// 官服口径：榜源是世界观（world.json）而不是在线 roster ⇒ 离线角色照样在榜。
ck('login A -> A 631 含 p2（世界观榜，p2 离线也在榜）', has(pushes(a), p2.id));
ck('login A -> C (no player) gets no 631', c.got.length === 0);
ck('single-player 631 rows == 200 (官服实测，机器人补满)', ((pushes(a)[0] || {}).d?.arenaRankPlayer ?? []).length === 200);

// step2：B 登录 -> roster 变化扇出 631 给 A/B，两端都含 p1+p2；C 仍无
a.clear(); b.clear(); c.clear();
await login(b, 'test2', p2.id);
await sleep(500);
ck('login B -> A 631 push with both p1+p2', has(pushes(a), p1.id) && has(pushes(a), p2.id));
ck('login B -> B 631 push with both p1+p2', has(pushes(b), p1.id) && has(pushes(b), p2.id));
ck('login B -> C still no 631', c.got.length === 0);

// step3：A/B 各自请求 631（uuid 回显响应），验证逐连接 myRank/myScore 与双表 maxRank
a.clear(); b.clear(); c.clear();
await a.send(631, null);
await b.send(631, null);
await sleep(300);
const aResp = resps(a), bResp = resps(b);
const aD = (aResp[0] || {}).d ?? {}, bD = (bResp[0] || {}).d ?? {};
ck('A 631 request -> uuid-echo response', aResp.length >= 1);
ck('B 631 request -> uuid-echo response', bResp.length >= 1);
ck('A response contains both p1+p2', has(aResp, p1.id) && has(aResp, p2.id));
ck('B response contains both p1+p2', has(bResp, p1.id) && has(bResp, p2.id));
// 第 277 轮（对齐官服）：官服三帧实测（captures/official/*/*.jsonl，1.29MB / 1.28MB ×2）
// myRank=-1 / myScore=-1 / maxRank=-1 三哨兵恒成立，且榜是跨服世界观（离线玩家仍在榜），
// 所以「逐连接 myRank 不同」在官服口径下不再成立 —— 断言改为观测官服实测值。
ck('A myScore == -1 (官服哨兵)', Number(aD.myScore) === -1);
ck('B myScore == -1 (官服哨兵)', Number(bD.myScore) === -1);
ck('A myRank == -1 (官服哨兵)', Number(aD.myRank) === -1);
ck('B myRank == -1 (官服哨兵)', Number(bD.myRank) === -1);
ck('官服口径下 A/B body 相同（哨兵与视角无关）', JSON.stringify(aD) === JSON.stringify(bD));
ck('631 行数 == 官服实测 200', (aD.arenaRankPlayer ?? []).length === 200);
ck('rank 严格 1..200 连续', (aD.arenaRankPlayer ?? []).every((r, i) => Number(r.rank) === i + 1));
ck('每行 playerInfo 非空且带 playerMsg.race（否则 showPlayer 崩）',
  (aD.arenaRankPlayer ?? []).every((r) => r.playerInfo && r.playerInfo.playerMsg && typeof r.playerInfo.playerMsg.race === 'number'));
if (TABLE === 'hot') {
  ck('HOT 631 has maxRank == -1 (官服哨兵)', Number(aD.maxRank) === -1);
} else {
  ck('OLD 631 has no maxRank', !('maxRank' in aD));
}

// step4：A 离场 -> B 收到刷新，榜单不再含 p1
b.clear();
a.ws.close();
await sleep(600);
// 官服口径：榜源是世界观（world.json），离线玩家不摘榜 ⇒ A 离场后 p1 仍在，p2 也在，且确实重新扇出了一帧。
ck('A leaves -> B 631 re-pushed, p1 仍留榜（世界观榜）, keeps p2', pushes(b).length >= 1 && has(pushes(b), p2.id) && has(pushes(b), p1.id));

const pass = checks.filter(([, v]) => v).length;
for (const [n, v] of checks) console.log((v ? '  ok ' : 'FAIL ') + n);
console.log('TABLE=' + TABLE + ' HOST=' + HOST + ':' + PORT + ' checks ' + pass + '/' + checks.length);
const ok = pass === checks.length && !a.netError() && !b.netError() && !c.netError();
console.log(ok ? 'PASS arena-rank' : 'FAIL arena-rank');
b.ws.close(); c.ws.close();
process.exit(ok ? 0 : 1);
