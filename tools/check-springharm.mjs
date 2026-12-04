// tools/check-springharm.mjs - 第 173 轮 春节伤害榜 749 + 巅峰榜礼包态 2046 验证（只读、可复跑）
// 用法：
//   node tools/check-springharm.mjs --unit
//   TABLE=hot PORT=9106 WORLD_FILE=/workspace/.tmp/.../world.json node tools/check-springharm.mjs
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

function fakePlayer(id, lv, extra) {
  return Object.assign({
    id, name: id, lv, vocation: 1, race: 1, sex: 1, hp: 100, mp: 100,
    items: [], skills: [], cards: {}, mounts: [], doneTasks: [],
  }, extra ?? {});
}

if (UNIT) {
  const { springHarmRows, springHarmBody, springPeakGiftPayload, springPeakGiftClaim, SPRING_RANK_IDS } = await import('../server/src/modules/activity/springharm.ts');
  const checks = [];
  const ck = (n, c) => checks.push([n, !!c]);
  const peers = [
    { player: fakePlayer('p-A', 51) },
    { player: fakePlayer('p-B', 40) },
    { player: fakePlayer('p-A', 51) },
    { player: null },
  ];
  const rows = springHarmRows(peers);
  ck('rows 非空', rows.length >= 3);
  ck('按 id 去重', rows.filter((r) => r.id === 'p-A').length === 1);
  ck('rank 从 1 起递增', rows[0].rank === 1 && rows[1].rank === 2);
  ck('rank 不超过 100', rows.every((r) => r.rank >= 1 && r.rank <= 100));
  ck('hurtString 数字串', rows.every((r) => typeof r.hurtString === 'string' && Number.isFinite(Number(r.hurtString))));
  ck('真人行 playerInfo 完整', rows.filter((r) => r.isRobot === 0).every((r) => !!r.playerInfo?.playerMsg && typeof r.playerInfo.playerMsg.name === 'string'));
  ck('机器人行无 playerInfo 键', rows.filter((r) => r.isRobot === 1).every((r) => !Object.hasOwn(r, 'playerInfo')));
  ck('serverId sN 形', rows.every((r) => /^s[0-9]+$/.test(r.serverId)));
  ck('外观字段字符串', rows.every((r) => typeof r.curTouxinag === 'string' && typeof r.curChenghao === 'string' && typeof r.curTouXiangKuang === 'string'));
  const body = springHarmBody(peers[0], peers, true);
  ck('body arenaRankPlayer 真数组', Array.isArray(body.arenaRankPlayer));
  ck('body myRank 正数', Number(body.myRank) >= 1);
  ck('body myScore 数字', Number.isFinite(Number(body.myScore)));
  ck('body HOT maxRank', Number(body.maxRank) === rows.length);
  ck('body OLD 无 maxRank', !Object.hasOwn(springHarmBody(peers[0], peers, false), 'maxRank'));
  ck('空在线也补 3 行', springHarmRows([{ player: null }]).length === 3);
  const payload = springPeakGiftPayload(null);
  ck('2046 list 两行', payload.list.length === 2);
  ck('2046 rankId 原样', payload.list.map((x) => x.strValue).join(',') === SPRING_RANK_IDS.join(','));
  ck('2046 初始 0', payload.list.every((x) => x.intValue === 0));
  const p = fakePlayer('p-gift', 51);
  ck('2047 首次领取成功', springPeakGiftClaim(p, 'hd_chongqian') === true);
  ck('2047 重复领取拒绝', springPeakGiftClaim(p, 'hd_chongqian') === false);
  ck('2047 未知榜拒绝', springPeakGiftClaim(p, 'bogus') === false);
  ck('2046 领取后回显 1', springPeakGiftPayload(p).list[0].intValue === 1);
  ck('2046 另一榜仍 0', springPeakGiftPayload(p).list[1].intValue === 0);
  const pass = checks.filter(([, v]) => v).length;
  for (const [n, v] of checks) console.log((v ? '  ok ' : 'FAIL ') + n);
  console.log('unit ' + pass + '/' + checks.length);
  console.log(pass === checks.length ? 'PASS springharm-unit' : 'FAIL springharm-unit');
  process.exit(pass === checks.length ? 0 : 1);
}

const root = protobuf.loadSync(DIR + 'gamepb.proto');
const msgmap = JSON.parse(readFileSync(DIR + 'msgmap.json', 'utf8'));
const world = JSON.parse(readFileSync(WORLD, 'utf8'));
const hero = world.players.find((p) => p.accountId === 'test1');
if (!hero) { console.log('FAIL springharm (missing test1 in ' + WORLD + ')'); process.exit(1); }

const frame = (id, uuid, body) => {
  const b = Buffer.alloc(8 + body.length);
  b.writeInt16LE(body.length + 6, 0); b.writeInt16LE(3, 2); b.writeInt16LE(id, 4); b.writeInt16LE(uuid, 6);
  Buffer.from(body).copy(b, 8); return b;
};
const enc = (id, o) => { const n = msgmap.req[String(id)]; if (!n || o === null) return Buffer.alloc(0); const t = root.lookupType(n); return Buffer.from(t.encode(t.fromObject(o)).finish()); };
const dec = (id, buf) => { const n = msgmap.resp[String(id)]; if (!n) return null; const t = root.lookupType(n); return t.toObject(t.decode(buf), { longs: Number, defaults: false }); };
const WATCH = new Set([3, 20, 749, 2046]);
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
const resps = (c, id, uuid0) => c.got.filter((f) => f.id === id && f.uuid === uuid0 && f.code === 0);

const a = client();
await a.opened;
if (a.netError()) { console.log('FAIL springharm (ws connect error ' + HOST + ':' + PORT + ')'); process.exit(1); }
const checks = [];
const ck = (n, v) => checks.push([n, !!v]);

await a.send(1, { accId: 'test1' });
await a.send(3, { str: hero.id });
await waitF(() => a.got.length > 0);
await sleep(150);

a.clear();
const u749 = await a.send(749, null);
const r749 = await waitF(() => resps(a, 749, u749)[0]?.d);
ck('749 code=0', resps(a, 749, u749).length > 0);
ck('749 非空榜单', (r749?.arenaRankPlayer ?? []).length >= 3);
ck('749 rank 夹紧', (r749?.arenaRankPlayer ?? []).every((r) => Number(r.rank) >= 1 && Number(r.rank) <= 100));
if (TABLE === 'hot') {
  // HOT 表 ArenaRankPlayer 有 hurtString=18（client-hot/SpringHarmDlg.renderHarmItem 用它显示伤害）；
  // OLD 表只到 serverId=12，hurtString 被 proto.ts coerce 静默丢弃，旧客户端改读 score。
  ck('749 hurtString 数字串', (r749?.arenaRankPlayer ?? []).every((r) => typeof r.hurtString === 'string' && Number.isFinite(Number(r.hurtString))));
} else {
  ck('749 OLD score 数字', (r749?.arenaRankPlayer ?? []).every((r) => Number.isFinite(Number(r.score))));
}
ck('749 serverId sN', (r749?.arenaRankPlayer ?? []).every((r) => /^s[0-9]+$/.test(String(r.serverId))));
ck('749 myRank 正数', Number(r749?.myRank) >= 1);
if (TABLE === 'hot') {
  ck('749 HOT maxRank', Number(r749?.maxRank) >= 3);
} else {
  ck('749 OLD 无 maxRank 字段', !Object.hasOwn(r749 ?? {}, 'maxRank'));
}
if (TABLE === 'hot') {
  a.clear();
  const u2046 = await a.send(2046, null);
  const r2046 = await waitF(() => resps(a, 2046, u2046)[0]?.d);
  ck('2046 code=0', resps(a, 2046, u2046).length > 0);
  ck('2046 list 两行', (r2046?.list ?? []).length === 2);
  ck('2046 strValue 榜单 id', (r2046?.list ?? []).map((x) => x.strValue).join(',') === 'hd_chongqian,hd_costgold');
  ck('2046 intValue 0/1', (r2046?.list ?? []).every((x) => x.intValue === 0 || x.intValue === 1));
} else {
  a.clear();
  const u2046 = await a.send(2046, null);
  await sleep(250);
  ck('2046 OLD 无帧', a.got.filter((f) => f.id === 2046).length === 0);
}
const pass = checks.filter(([, v]) => v).length;
for (const [n, v] of checks) console.log((v ? '  ok ' : 'FAIL ') + n);
console.log('TABLE=' + TABLE + ' HOST=' + HOST + ':' + PORT + ' checks ' + pass + '/' + checks.length);
const ok = pass === checks.length && !a.netError();
console.log(ok ? 'PASS springharm' : 'FAIL springharm');
a.ws.close();
process.exit(ok ? 0 : 1);
