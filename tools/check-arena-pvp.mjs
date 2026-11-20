// tools/check-arena-pvp.mjs - 第 72 轮 竞技场实时 PvP 跨连接双端结算 + 632-643 长尾清零验证（只读、可复跑）
// 用法：
//   node tools/check-arena-pvp.mjs --unit                 纯逻辑单测（无需服务）
//   TABLE=old PORT=19101 node tools/check-arena-pvp.mjs
//   TABLE=hot PORT=19102 WORLD_FILE=/workspace/.tmp/... node tools/check-arena-pvp.mjs
// 用例：A=test1 挑战方（635 记录关系 → 638 结算）、B=test2 被挑战方（在线，收双视角 638）、C=未登录连接。
// 核心：一次 638 结算，A 收 isattack=1 的 FightResult，B 收 isattack=0 的同 id FightResult，
//   双方各收 640/643 主动推送 + 631 榜单刷新，636 共享战报，637 非空 CombatLogList。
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

// ---- 纯逻辑单测：不连服务，直接验证 arenapvp.ts ----
if (UNIT) {
  const U = await import('../server/src/arenapvp.ts');
  const checks = [];
  const ck = (n, c) => checks.push([n, !!c]);
  const A = { id: 'pA', name: '阿尔法', lv: 50, vocation: 1 };
  const B = { id: 'pB', name: '布拉沃', lv: 30, vocation: 3 };
  U.resetPvp();
  const empty = U.challengeLogFor('pA');
  ck('no duel -> ChallengeLog non-empty placeholder', (empty.singleLog ?? []).length === 1 && empty.singleLog[0].id === 'pvp-empty');
  ck('setChallenge/takeChallenge one-shot', U.takeChallenge('pA') === null && (U.setChallenge('pA', 'pB'), U.takeChallenge('pA') === 'pB') && U.takeChallenge('pA') === null);
  const r = U.resolveDuel(A, B, false);
  ck('duel id non-empty', typeof r.attackerBody.id === 'string' && r.attackerBody.id.length > 0);
  ck('attacker isattack=1 / defender isattack=0', r.attackerBody.isattack === 1 && r.defenderBody.isattack === 0);
  ck('both views share same duel id', r.attackerBody.id === r.defenderBody.id);
  ck('res complementary', r.attackerBody.res !== r.defenderBody.res);
  ck('attacker nametarget = B / defender nametarget = A', r.attackerBody.nametarget === '布拉沃' && r.defenderBody.nametarget === '阿尔法');
  ck('scoreChange complementary (+10 / -5)', r.attackerBody.scoreChange === 10 && r.defenderBody.scoreChange === -5);
  ck('winnerId = higher fitScore (A lv50)', r.winnerId === 'pA' && r.defenderId === 'pB');
  ck('OLD view has no HOT-only fields', !('tbcLv' in r.attackerBody) && !('curTouXiangKuang' in r.defenderBody));
  const rh = U.resolveDuel(B, A, true);
  ck('HOT view has tbcLv/curTouXiangKuang', 'tbcLv' in rh.attackerBody && 'curTouXiangKuangTarget' in rh.defenderBody);
  const logA = U.challengeLogFor('pA');
  ck('after duel pA log contains duel id', (logA.singleLog ?? []).some((x) => x.id === r.attackerBody.id));
  const logB = U.challengeLogFor('pB');
  ck('after duel pB log contains same duel id', (logB.singleLog ?? []).some((x) => x.id === r.defenderBody.id));
  const st = U.arenaStatusFor('pA', false);
  ck('arenaStatusFor tiaozhanCount decreases / winCount>0', st.tiaozhanCount === 3 && st.winCount === 2);
  ck('arenaStatusFor OLD has no type', !('type' in st));
  ck('arenaStatusFor HOT has type', 'type' in U.arenaStatusFor('pA', true));
  const sy = U.shengyaFor('pA');
  ck('shengyaFor non-empty shengyaList/historyScore', (sy.shengyaList ?? []).length >= 1 && typeof sy.historyScore === 'number');
  U.resetPvp();
  ck('resetPvp clears logs back to placeholder', U.challengeLogFor('pA').singleLog[0].id === 'pvp-empty');
  const pass = checks.filter(([, v]) => v).length;
  for (const [n, v] of checks) console.log((v ? '  ok ' : 'FAIL ') + n);
  console.log('unit ' + pass + '/' + checks.length);
  console.log(pass === checks.length ? 'PASS arena-pvp-unit' : 'FAIL arena-pvp-unit');
  process.exit(pass === checks.length ? 0 : 1);
}

// ---- 端到端多连接验证 ----
const root = protobuf.loadSync(DIR + 'gamepb.proto');
const msgmap = JSON.parse(readFileSync(DIR + 'msgmap.json', 'utf8'));
const world = JSON.parse(readFileSync(WORLD, 'utf8'));
const p1 = world.players.find((p) => p.accountId === 'test1');
const p2 = world.players.find((p) => p.accountId === 'test2');
if (!p1 || !p2) { console.log('FAIL arena-pvp (missing test1/test2 in ' + WORLD + ')'); process.exit(1); }
const WATCH = new Set([631, 632, 634, 635, 636, 637, 638, 640, 643]);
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
  // 第 229 轮：固定 sleep(360) 后立即取帧是 F13① 反模式——登录/大帧积压时回帧会晚到
  // （acc14 实测 637 服务端已回 uuid=905/1725 bytes，探针却漏读）。改为有界轮询新帧。
  const waitResp = async (id, u, ms = 3000) => {
    const t0 = Date.now();
    while (Date.now() - t0 < ms) {
      const hit = got.find((f) => f.id === id && f.uuid === u && f.d);
      if (hit) return hit;
      if (netError) return null;
      await sleep(30);
    }
    return null;
  };
  const send = async (id, o) => {
    const u = seq++;
    const mark = got.length;
    ws.send(frame(id, u, enc(id, o)));
    // 有 resp 类型的号等回帧；无 resp 号保持短 sleep，避免等不到还拖慢整轮。
    if (msgmap.resp[String(id)]) await waitResp(id, u, 3000);
    else await sleep(120);
    return u;
  };
  const clear = () => { got.length = 0; };
  return { ws, send, clear, got, opened, netError: () => netError };
}
const login = async (c, accId, roleId) => { await c.send(1, { accId }); await c.send(3, { str: roleId }); };
const of = (c, id) => c.got.filter((f) => f.id === id);
const pushes = (c, id) => of(c, id).filter((f) => f.uuid === 0 && f.d);
const resps = (c, id) => of(c, id).filter((f) => f.uuid !== 0 && f.d);

const a = client('A'), b = client('B'), c = client('C');
await Promise.all([a.opened, b.opened, c.opened]);
if (a.netError() || b.netError() || c.netError()) { console.log('FAIL arena-pvp (ws connect error ' + HOST + ':' + PORT + ')'); process.exit(1); }
const checks = [];
const ck = (n, v) => checks.push([n, !!v]);

// 前置：A、B 登录（C 不登录）；enterRole 会扇出 631，清掉再开始
await login(a, 'test1', p1.id);
await login(b, 'test2', p2.id);
await sleep(400);
a.clear(); b.clear(); c.clear();

// step1：A 发 635 挑战 B（记录关系），回合法 ArenaRankInfo 非空帧
await a.send(635, { str1: p2.id });
const a635 = resps(a, 635);
ck('635 -> A uuid-echo ArenaRankInfo response', a635.length >= 1);
ck('635 response has >=3 arenaRankPlayer rows', (a635[0]?.d?.arenaRankPlayer ?? []).length >= 3);
ck('635 challenge did not push to B (no 638 yet)', of(b, 638).length === 0);

// step2：A 发 638 结算 -> A/B 双视角 + 640/643 + 631 刷新；C 无
a.clear(); b.clear(); c.clear();
await a.send(638, { str: 'huifang' });
const a638 = resps(a, 638), b638 = pushes(b, 638);
ck('638 -> A FightResult isattack=1 (uuid echo)', a638.length >= 1 && Number(a638[0].d.isattack ?? 0) === 1);
ck('638 -> B FightResult isattack=0 (uuid=0 push)', b638.length >= 1 && Number(b638[0].d.isattack ?? 0) === 0);
const duelId = a638[0]?.d?.id ?? '';
ck('638 dual-view share same duel id', duelId.length > 0 && duelId === (b638[0]?.d?.id ?? ''));
ck('638 A/B name cross-reference', a638[0].d.nametarget === p2.name && b638[0].d.nametarget === p1.name);
ck('638 -> A gets 640 push', pushes(a, 640).length >= 1);
ck('638 -> A gets 643 push', pushes(a, 643).length >= 1);
ck('638 -> B gets 640 push', pushes(b, 640).length >= 1);
ck('638 -> B gets 643 push', pushes(b, 643).length >= 1);
ck('638 -> broadcastArenaRank pushes 631 to A', pushes(a, 631).length >= 1);
ck('638 -> broadcastArenaRank pushes 631 to B', pushes(b, 631).length >= 1);
ck('638 -> C (no player) gets no 638/640/643', of(c, 638).length === 0 && of(c, 640).length === 0 && of(c, 643).length === 0);

// step3：A 发 636 取共享战报，含本场 duelId
a.clear();
await a.send(636, null);
const a636 = resps(a, 636);
ck('636 -> A ChallengeLog response', a636.length >= 1);
ck('636 A singleLog contains duel id', (a636[0]?.d?.singleLog ?? []).some((x) => x.id === duelId));

// step4：B 发 636 取共享战报，含同一 duelId（跨连接共享）
b.clear();
await b.send(636, null);
const b636 = resps(b, 636);
ck('636 -> B ChallengeLog response', b636.length >= 1);
ck('636 B singleLog shares duel id with A', (b636[0]?.d?.singleLog ?? []).some((x) => x.id === duelId));

// step5：A 发 637 取非空 CombatLogList（netFun initCombatLit 读 e.list）
a.clear();
await a.send(637, null);
const a637 = resps(a, 637);
ck('637 -> A CombatLogList response', a637.length >= 1);
ck('637 CombatLogList.list non-empty', (a637[0]?.d?.list ?? []).length >= 1);

// step6：632 / 634 回 ArenaRankInfo（报名刷新 / 刷新对手）
a.clear();
await a.send(632, null);
await a.send(634, { it1: 0, it2: 0 });
ck('632 -> A ArenaRankInfo response', resps(a, 632).length >= 1);
ck('634 -> A ArenaRankInfo response', resps(a, 634).length >= 1);

// step7：640 / 643 主动请求也回显（不只 push）
a.clear();
await a.send(640, null);
await a.send(643, null);
const a640 = resps(a, 640), a643 = resps(a, 643);
ck('640 request -> A ArenaRankStatus response', a640.length >= 1 && 'tiaozhanCount' in a640[0].d);
ck('643 request -> A ArenaShengYaStatus response', a643.length >= 1 && (a643[0]?.d?.shengyaList ?? []).length >= 1);
if (TABLE === 'hot') {
  ck('HOT 640 has type field', 'type' in (a640[0]?.d ?? {}));
  ck('HOT 638 has tbcLv field', 'tbcLv' in (a638[0]?.d ?? {}));
} else {
  ck('OLD 640 has no type field', !('type' in (a640[0]?.d ?? {})));
  ck('OLD 638 has no tbcLv field', !('tbcLv' in (a638[0]?.d ?? {})));
}

const pass = checks.filter(([, v]) => v).length;
for (const [n, v] of checks) console.log((v ? '  ok ' : 'FAIL ') + n);
console.log('TABLE=' + TABLE + ' HOST=' + HOST + ':' + PORT + ' checks ' + pass + '/' + checks.length);
const ok = pass === checks.length && !a.netError() && !b.netError() && !c.netError();
console.log(ok ? 'PASS arena-pvp' : 'FAIL arena-pvp');
a.ws.close(); b.ws.close(); c.ws.close();
process.exit(ok ? 0 : 1);