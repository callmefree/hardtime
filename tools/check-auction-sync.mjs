// tools/check-auction-sync.mjs - M4 长尾：拍卖行（交易）跨连接实时同步验证（只读、可复跑、不被 regress.sh 收录）
// 用法：
//   node tools/check-auction-sync.mjs --unit               纯逻辑单测 auctionPeers（无需服务）
//   TABLE=old PORT=9100 node tools/check-auction-sync.mjs
//   TABLE=hot PORT=19101 WORLD_FILE=/path node tools/check-auction-sync.mjs
// 客户端消费者：client-hot/AuctionManager.ts initEvent() 监听 S2C_163 调 buyInfoListUpdate（读 pmUnionList）；
//   NetClient.ts dispatch 对无 netFun 注册的消息以 msgId 为事件名 emit，uuid=0 的主动推送同样触发。
// GAP：旧实现 164 上架 / 161 下架 / 162 购买 只回触发动作的单连接，其他在线连接市场页不刷新。
import WebSocket from 'ws';
import protobuf from 'protobufjs';
import { readFileSync } from 'node:fs';

const UNIT = process.argv.includes('--unit');

// ---- 纯逻辑单测：不连服务，直接验证收件人筛选矩阵 ----
if (UNIT) {
  const { auctionPeers } = await import('../server/src/modules/shop/auctionsync.ts');
  const mk = (connId, player) => ({ connId, player, send() {}, log() {} });
  const P = { id: 'p' };
  const A = mk(1, P), B = mk(2, P), C = mk(3, null), D = mk(4, P);
  const ids = (r) => r.map((x) => x.connId).sort().join(',');
  const checks = []; const ck = (n, c) => checks.push([n, !!c]);
  ck('exclude trigger by connId', ids(auctionPeers(A, [A, B, D])) === '2,4');
  ck('exclude player=null (not logged in)', ids(auctionPeers(A, [A, B, C, D])) === '2,4');
  ck('dedup by connId', ids(auctionPeers(A, [A, B, B, D, D])) === '2,4');
  ck('empty all -> empty', auctionPeers(A, []).length === 0);
  ck('all peers selected when distinct', ids(auctionPeers(A, [B, D])) === '2,4');
  ck('trigger repeated in all still excluded', ids(auctionPeers(A, [A, A, B])) === '2');
  ck('player object (even empty) counts as logged in', ids(auctionPeers(A, [mk(5, {}), B])) === '2,5');
  ck('keeps input order', auctionPeers(A, [D, B]).map((x) => x.connId).join(',') === '4,2');
  ck('only null-player others -> empty', auctionPeers(A, [C, mk(6, null)]).length === 0);
  const pass = checks.filter(([, v]) => v).length;
  for (const [n, v] of checks) console.log((v ? '  ok ' : 'FAIL ') + n);
  console.log('unit ' + pass + '/' + checks.length);
  console.log(pass === checks.length ? 'PASS auction-sync-unit' : 'FAIL auction-sync-unit');
  process.exit(pass === checks.length ? 0 : 1);
}

// ---- 端到端：A/B 双 ws 登录 + C 仅 open 不登录（player=null） ----
const TABLE = process.env.TABLE === 'hot' ? 'hot' : 'old';
const DIR = TABLE === 'hot' ? 'proto/hot/' : 'proto/';
const PORT = Number(process.env.PORT ?? 9100);
const HOST = process.env.HOST ?? '127.0.0.1';
const WORLD = process.env.WORLD_FILE ?? 'server/data/world.json';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const root = protobuf.loadSync(DIR + 'gamepb.proto');
const msgmap = JSON.parse(readFileSync(DIR + 'msgmap.json', 'utf8'));
const world = () => JSON.parse(readFileSync(WORLD, 'utf8'));
const w0 = world();
const p1 = w0.players.find((x) => x.accountId === 'test1');
const p2 = w0.players.find((x) => x.accountId === 'test2');
if (!p1 || !p2) { console.log('FAIL auction-sync (missing test1/test2 in ' + WORLD + ')'); process.exit(1); }
// 第 76 轮：原来硬编码 it-1 / it-3 两个 uuid，跑一次拍卖就把它们消耗掉，第二次跑必红
// （world.json 是可变的测试数据，第 76 轮复跑验收时实测 FAIL "missing it-1/it-3 items"）。
// 改成「各取双方第一件可售物品」，并确保两条 tempId 不同（断言里按 tempId 区分归属）。
const pickItem = (p) => (p.items || []).find((x) => x && x.uuid && x.tempId) || null;
const itemX = pickItem(p1);
if (!itemX) { console.log('FAIL auction-sync (test1 背包里没有可售物品)'); process.exit(1); }
const itemY = (p2.items || []).find((x) => x && x.uuid && x.tempId && x.tempId !== itemX.tempId) || null;
if (!itemY) { console.log('FAIL auction-sync (test2 背包里没有与 test1 不同 tempId 的可售物品)'); process.exit(1); }
const UUID_X = itemX.uuid, UUID_Y = itemY.uuid;
const X_TID = itemX.tempId, Y_TID = itemY.tempId;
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
    const b = Buffer.from(raw);
    const id = b.readUInt16LE(6); const len = b.readInt32LE(0);
    const uuid = b.readUInt16LE(8); const code = b.readInt32LE(10);
    let d = null;
    if (len > 0 && msgmap.resp[String(id)]) { try { d = dec(id, b.subarray(14)); } catch (e) { d = null; } }
    got.push({ id, uuid, code, len, d });
  });
  const send = async (id, o) => { ws.send(frame(id, seq++, enc(id, o))); await sleep(320); };
  const clear = () => { got.length = 0; };
  const hits = (mid) => got.filter((x) => x.id === mid);
  // 下架/购买会触发 world.save()，负载下回包可能晚于固定的 320ms 睡眠（实测 161 曾 458ms 才回）
  // → 给每个关键步骤一个「等到该号出现」的有界等待，避免整项偶发假红。
  const waitHit = async (mid, ms = 2500) => {
    const t0 = Date.now();
    while (Date.now() - t0 < ms) { if (got.some((x) => x.id === mid)) return true; await sleep(40); }
    return false;
  };
  return { tag, ws, send, clear, hits, got, opened, waitHit, netError: () => netError };
}
const login = async (c, accId, roleId) => { await c.send(1, { accId }); await c.send(3, { str: roleId }); };

const A = client('A'), B = client('B'), C = client('C');
await Promise.all([A.opened, B.opened, C.opened]);
if (A.netError() || B.netError() || C.netError()) { console.log('FAIL auction-sync (ws connect error ' + HOST + ':' + PORT + ')'); process.exit(1); }
await login(A, 'test1', p1.id);
await login(B, 'test2', p2.id);
// C 只 open 不进游戏：player=null，用于验证广播不误发给未登录连接
await sleep(700);

const checks = []; const ck = (n, c) => checks.push([n, !!c]);
const clearAll = () => { A.clear(); B.clear(); C.clear(); };
let allPush = [];
const collect = () => { allPush = allPush.concat(A.hits(163), B.hits(163), C.hits(163)); };
const unionIds = (frame) => (frame && frame.d && Array.isArray(frame.d.pmUnionList)) ? frame.d.pmUnionList.map((g) => String(g.id)) : [];

// Step1 A 上架 X（164）：A 拿 164 回显，B 收 163 扇出且列表含 A 新挂牌，C 静默
clearAll();
await A.send(164, { id: UUID_X, count: 1, type: 0, ykPrice: 100, itemName: X_TID, itemX: 0, itemY: 0, sellType: 0 });
await A.waitHit(164); await B.waitHit(163);
const a164 = A.hits(164);
const xId = a164.length && a164[0].d && a164[0].d.pmList && a164[0].d.pmList.length ? String(a164[0].d.pmList[0].id) : '';
const b163a = B.hits(163);
ck('164 shelf -> A gets 164 with uuid echo', a164.length >= 1 && a164[0].uuid !== 0);
ck('164 shelf -> B gets 163 fanout', b163a.length >= 1);
ck('164 shelf -> B 163 union contains A new listing tempId', b163a.some((f) => unionIds(f).includes(X_TID)));
ck('164 shelf -> C (not logged in) silent', C.hits(163).length === 0);
collect();

// Step2 B 上架 Y（164）：A 收 163 扇出且含 B 挂牌、不含 A 自己挂牌（个性化过滤证据）
clearAll();
await B.send(164, { id: UUID_Y, count: 1, type: 0, ykPrice: 100, itemName: Y_TID, itemX: 0, itemY: 0, sellType: 0 });
await B.waitHit(164); await A.waitHit(163);
const b164 = B.hits(164);
const yId = b164.length && b164[0].d && b164[0].d.pmList && b164[0].d.pmList.length ? String(b164[0].d.pmList[0].id) : '';
const a163b = A.hits(163);
ck('164 shelf -> A gets 163 fanout', a163b.length >= 1);
ck('164 shelf -> A 163 union contains B listing tempId', a163b.some((f) => unionIds(f).includes(Y_TID)));
ck('164 shelf -> A 163 union EXCLUDES A own listing tempId (per-peer payload)', a163b.every((f) => !unionIds(f).includes(X_TID)));
ck('164 shelf -> C silent', C.hits(163).length === 0);
collect();

// Step3 无效下架（ghost id）：状态未变，不应误扇出
clearAll();
await A.send(161, { str: 'ghost-no-such-listing' });
await A.waitHit(161);
ck('161 invalid down -> A still gets 161 response', A.hits(161).length >= 1);
ck('161 invalid down -> NO 163 fanout to B', B.hits(163).length === 0);
ck('161 invalid down -> C silent', C.hits(163).length === 0);
collect();

// Step4 B 购买 A 的挂牌 X（162）：A 收 163 扇出（售出后市场变化）
clearAll();
let buyOk = false;
if (xId) { await B.send(162, { str: xId, price: 100, ly: 0 }); await A.waitHit(163); await B.waitHit(163); buyOk = true; }
ck('162 buy -> request sent with a real listing id', buyOk);
ck('162 buy -> A gets 163 fanout', A.hits(163).length >= 1);
ck('162 buy -> B gets its own 163 refresh', B.hits(163).length >= 1);
ck('162 buy -> C silent', C.hits(163).length === 0);
collect();

// Step5 B 下架自己的挂牌 Y（161）：成功分支扇出给 A
clearAll();
let downOk = false;
if (yId) { await B.send(161, { str: yId }); await B.waitHit(161); await A.waitHit(163); downOk = true; }
ck('161 down -> request sent with a real listing id', downOk);
ck('161 down -> B gets 161 response', B.hits(161).length >= 1);
ck('161 down -> A gets 163 fanout', A.hits(163).length >= 1);
ck('161 down -> C silent', C.hits(163).length === 0);
collect();

// Step6 所有收集到的 163 帧均为主动推送特征：uuid=0 / code=0 / 可解码
ck('all collected 163 frames uuid=0', allPush.length > 0 && allPush.every((x) => x.uuid === 0));
ck('all collected 163 frames code=0', allPush.every((x) => x.code === 0));
ck('all collected 163 frames decodable PaiMaiList', allPush.every((x) => x.d && typeof x.d.totalCount === 'number'));

const pass = checks.filter(([, v]) => v).length;
for (const [n, v] of checks) console.log((v ? '  ok ' : 'FAIL ') + n);
console.log('TABLE=' + TABLE + ' HOST=' + HOST + ':' + PORT + ' xId=' + xId + ' yId=' + yId + ' X=' + X_TID + ' Y=' + Y_TID + ' fanoutFrames=' + allPush.length + ' checks ' + pass + '/' + checks.length);
const ok = pass === checks.length && !A.netError() && !B.netError() && !C.netError();
console.log(ok ? 'PASS auction-sync' : 'FAIL auction-sync');
A.ws.close(); B.ws.close(); C.ws.close();
process.exit(ok ? 0 : 1);
