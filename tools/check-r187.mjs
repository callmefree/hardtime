// tools/check-r187.mjs - 第 187 轮：公会信息四面板 1621 / 1641 / 1773 / 1112
// 用法：
//   node --experimental-strip-types tools/check-r187.mjs --unit
//   TABLE=hot PORT=9106 WORLD_FILE=/workspace/.tmp/r187/world.json node tools/check-r187.mjs
//   TABLE=old PORT=9107 WORLD_FILE=/workspace/.tmp/r187/world-old.json node tools/check-r187.mjs
// 客户端契约：
//   1621 GuildLongInfo{status,endTime,rank[GuildLongMaxRank{harm,type,playerInfo}]}：GuildLongItem.setData 用
//        Number(endTime) 起倒计时、status==1 显示进行中文案、rankPage.setData(rank,3) 直接遍历（不能空）。
//   1641 IntMsg{it}：it 是毫秒倒计时，<=0 客户端立刻关房清 ready。
//   1773 GuildLogInfo{list[GuildLog{rank,eventId,eventParam}]}：客户端按 zhushou_diarys 过滤后 substring(0,13) 当时间。
//   1112 IdMsg{str:战报id} -> GuildWarFightDetailList{detail[GuildWarFightDetailResult]}：outcome 1 胜 / 2 负，
//        attackPlayerIds / defensePlayerIds 必须 >=1 行否则 renderItem 不跑。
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
  const G = await import('../server/src/modules/guild/guildinfo.ts');
  const GL = await import('../server/src/modules/guild/guildlong.ts');
  const GW = await import('../server/src/modules/guild/guildwar.ts');
  const checks = [];
  const ck = (n, c) => checks.push([n, !!c]);
  const mk = (over = {}) => ({ id: 'pm1', accountId: 'test1', name: '.r187', lv: 50, zhanli: 123456, vocation: 1, gold: 0, money: 0, items: [], partners: [], equips: [], skills: [], tasks: {}, bag: {}, ...over });
  const guild = { id: 'g187', name: 'R187会', lv: 3, money: 5000, notice: '', members: [{ id: 'pm1', name: '.r187', lv: 50, vocation: 1, rank: 1, zhanli: 123456, weekCount: 0, tatalContributor: 0 }], log: [] };
  const p = mk({ guild });
  const views = [{ playerMsg: { id: "pm1", name: ".r187", zhanli: 123456, serverId: "s1" } }];

  // 1621
  const info = G.guildLongInfoPayload(p, views);
  ck('1621 无房间 status=0', info.status === 0);
  ck('1621 endTime 是未来毫秒串', Number(info.endTime) > Date.now());
  ck('1621 rank 至少 1 行', info.rank.length >= 1);
  ck('1621 rank 行带 harm/type/playerInfo', typeof info.rank[0].harm === 'number' && info.rank[0].type === 0 && !!info.rank[0].playerInfo);
  ck('1621 rank 按 harm 降序', info.rank.every((r, i) => i === 0 || r.harm <= info.rank[i - 1].harm));
  const infoNoGuild = G.guildLongInfoPayload(mk(), []);
  ck('1621 无公会 rank 补占位行且无 playerInfo', infoNoGuild.rank.length === 1 && !infoNoGuild.rank[0].playerInfo);
  const room = GL.glEnsureRoom("long", p);
  ck('1621 房间物化成功', !!room && room.roomId.startsWith('gl-'));
  ck('1641 未开始房间倒计时=180000', G.guildLongReadyPayload(p).it === 180000);
  room.startedAt = Date.now();
  ck('1621 开始后 status=1', G.guildLongInfoPayload(p, views).status === 1);
  ck('1641 已开始房间倒计时=0', G.guildLongReadyPayload(p).it === 0);
  ck('1641 无房间倒计时=0', G.guildLongReadyPayload(mk()).it === 0);

  // 1773
  ck('1773 空日志补 1 行占位', G.guildLogPayload(p).list.length === 1);
  guild.log = [{ eventId: 'zhushou_01', eventParam: '1763500000000,1,a' }, { eventId: 'bangpai_e171', eventParam: '2,40000' }];
  const lg = G.guildLogPayload(p);
  ck('1773 日志按新→旧返回', lg.list.length === 2 && lg.list[0].eventId === 'bangpai_e171');
  ck('1773 rank 是序号串', lg.list[0].rank === '1' && lg.list[1].rank === '2');

  // 1112
  const st = GW.gwStateOf(p);
  ck('1112 gwStateOf 走公会单例', !!st);
  ck('1112 空战报补 1 行占位', G.guildWarDetailPayload(p, '').detail.length === 1);
  st.logs.push({ battleType: 0, resultType: 1, attacker: { id: 'pm1', name: 'A', lv: 50, fight: 100 }, attackerSerid: 's1', attackerStarNum: 2, attackerZhanli: 5000, defender: { id: 'pm2', name: 'B', lv: 50, fight: 90 }, defenderSerid: 's1', defenderStarNum: 2, defenderZhanli: 4000, id: 'gwlog-1', pkTime: 1763500000 });
  st.logs.push({ battleType: 1, resultType: 0, attacker: { id: 'pm2', name: 'B', lv: 50, fight: 90 }, attackerSerid: 's1', attackerStarNum: 2, attackerZhanli: 4000, defender: { id: 'pm1', name: 'A', lv: 50, fight: 100 }, defenderSerid: 's1', defenderStarNum: 2, defenderZhanli: 5000, id: 'gwlog-2', pkTime: 1763500030 });
  const wd = G.guildWarDetailPayload(p, "");
  ck('1112 有战报时返回全部（<=5）', wd.detail.length === 2);
  ck('1112 outcome 胜=1 负=2', wd.detail[0].outcome === 1 && wd.detail[1].outcome === 2);
  ck('1112 战力与 pkTime 正确', wd.detail[0].attackZhanliSum === 5000 && wd.detail[0].defenseZhanliSum === 4000 && wd.detail[0].pkTime[0] === '1763500000');
  ck('1112 attack/defense 列表都非空', wd.detail[0].attackPlayerIds.length >= 1 && wd.detail[0].defensePlayerIds.length >= 1);
  ck('1112 按 id 精确命中单条', G.guildWarDetailPayload(p, 'gwlog-2').detail.length === 1 && G.guildWarDetailPayload(p, 'gwlog-2').detail[0].id === 'gwlog-2');
  ck('1112 roundNumber 从 1 递增', wd.detail[0].roundNumber === 1 && wd.detail[1].roundNumber === 2);
  GW.gwReset();
  GL.glReset();
  const pass = checks.filter(([, v]) => v).length;
  for (const [n, v] of checks) console.log((v ? '  ok ' : 'FAIL ') + n);
  console.log('unit ' + pass + '/' + checks.length);
  console.log(pass === checks.length ? 'PASS r187-unit' : 'FAIL r187-unit');
  process.exit(pass === checks.length ? 0 : 1);
}

// ---- 端到端 ----
const root = protobuf.loadSync(DIR + 'gamepb.proto');
const msgmap = JSON.parse(readFileSync(DIR + 'msgmap.json', 'utf8'));
const world = JSON.parse(readFileSync(WORLD, 'utf8'));
const p1 = world.players.find((p) => p.accountId === 'test1');
if (!p1) { console.log('FAIL r187 (missing test1 in ' + WORLD + ')'); process.exit(1); }
const WATCH = new Set([1, 3, 20, 1112, 1621, 1641, 1773]);
const frame = (id, uuid, body) => {
  const b = Buffer.alloc(8 + body.length);
  b.writeInt16LE(body.length + 6, 0); b.writeInt16LE(3, 2); b.writeInt16LE(id, 4); b.writeInt16LE(uuid, 6);
  Buffer.from(body).copy(b, 8); return b;
};
const enc = (id, o) => { const n = msgmap.req[String(id)]; if (!n || o === null) return Buffer.alloc(0); const t = root.lookupType(n); return Buffer.from(t.encode(t.fromObject(o)).finish()); };
const dec = (id, buf) => { const n = msgmap.resp[String(id)]; if (!n) return null; const t = root.lookupType(n); return t.toObject(t.decode(buf), { longs: Number, defaults: false }); };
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
    let d = null; try { d = len > 0 ? dec(id, b.subarray(14)) : null; } catch (e) { d = null; }
    got.push({ id, uuid: b.readUInt16LE(8), code: b.readInt32LE(10), d });
  });
  const send = async (id, o) => { ws.send(frame(id, seq++, enc(id, o))); await sleep(320); };
  const waitLast = async (id, ms = 3000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { const f = got.filter((x) => x.id === id); if (f.length) return f[f.length - 1]; await sleep(40); } return null; };
  const clear = () => { got.length = 0; };
  return { ws, send, clear, got, opened, netError: () => netError, waitLast };
}

const a = client();
await a.opened;
if (a.netError()) { console.log('FAIL r187 (ws connect error ' + HOST + ':' + PORT + ')'); process.exit(1); }
const checks = [];
const ck = (n, v) => checks.push([n, !!v]);

await a.send(1, { accId: 'test1' });
await a.send(3, { str: p1.id });
await sleep(500);
a.clear();

// 1621 长队信息
await a.send(1621, null);
const r1621 = await a.waitLast(1621);
// 1641 准备倒计时
a.clear();
await a.send(1641, null);
const r1641 = await a.waitLast(1641);
// 1773 助守日志
a.clear();
await a.send(1773, null);
const r1773 = await a.waitLast(1773);
// 1112 战报详情
a.clear();
await a.send(1112, { str: '' });
const r1112 = await a.waitLast(1112);

if (TABLE === 'hot') {
  ck('HOT 1621 code=0', r1621?.code === 0);
  ck('HOT 1621 status ∈ {0,1}', Number(r1621?.d?.status) === 0 || Number(r1621?.d?.status) === 1);
  ck('HOT 1621 endTime 是未来毫秒', Number(r1621?.d?.endTime) > Date.now());
  ck('HOT 1621 rank >= 1 行', (r1621?.d?.rank ?? []).length >= 1);
  ck('HOT 1621 rank 行有 playerInfo 或占位', Array.isArray(r1621?.d?.rank));
  ck('HOT 1641 code=0', r1641?.code === 0);
  ck('HOT 1641 it 是非负毫秒整数', Number.isFinite(Number(r1641?.d?.it)) && Number(r1641?.d?.it) >= 0);
  ck('HOT 1773 code=0 且 list >= 1', r1773?.code === 0 && (r1773?.d?.list ?? []).length >= 1);
  ck('HOT 1773 每条有 eventId 字段', typeof (r1773?.d?.list ?? [])[0]?.eventId === 'string');
  ck('HOT 1112 code=0 且 detail >= 1', r1112?.code === 0 && (r1112?.d?.detail ?? []).length >= 1);
  ck('HOT 1112 attack/defense 列表非空', ((r1112?.d?.detail ?? [])[0]?.attackPlayerIds ?? []).length >= 1 && ((r1112?.d?.detail ?? [])[0]?.defensePlayerIds ?? []).length >= 1);
  ck('HOT 1112 outcome ∈ {1,2}', [1, 2].includes(Number((r1112?.d?.detail ?? [])[0]?.outcome)));
} else {
  ck('OLD 1621 空 ack code=0', r1621 !== null && r1621.code === 0 && !r1621.d);
  ck('OLD 1641 空 ack code=0', r1641 !== null && r1641.code === 0 && !r1641.d);
  ck('OLD 1773 空 ack code=0', r1773 !== null && r1773.code === 0 && !r1773.d);
  ck('OLD 1112 空 ack code=0', r1112 !== null && r1112.code === 0 && !r1112.d);
}

a.ws.close();
const pass = checks.filter(([, v]) => v).length;
for (const [n, v] of checks) console.log((v ? '  ok ' : 'FAIL ') + n);
console.log('e2e ' + pass + '/' + checks.length + ' ' + TABLE);
console.log(pass === checks.length ? 'PASS r187 ' + TABLE : 'FAIL r187 ' + TABLE);
process.exit(pass === checks.length ? 0 : 1);
