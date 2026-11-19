// tools/check-mota-notice-e2e.mjs - 第 198 轮：纷争魔塔跑马灯 1416 双表端到端
// 用法：
//   PROTO_DIR=hot PORT=9106 TABLE=hot WORLD_FILE=... node tools/check-mota-notice-e2e.mjs
//   PORT=9107 TABLE=old WORLD_FILE=... node tools/check-mota-notice-e2e.mjs
// 断言依据（client-hot 实测）：
//   GuildMoTaManager.dealMsg_1416 只在 isShowMotaInfo() 时响应：
//     intValue=1 → TOP_BROADCAST「将于 %s 分钟后开启报名」，strValue/1e3/60 取整（必须毫秒串）
//     2 → 报名开启文案；3 → 入队成功；4 → 报名被拒；5 → 被移出（后三类只读 intValue）
//   旧表（proto/msgmap.json）1400–1430 整段没有 resp 类型 ⇒ OLD 侧一帧都不该发。
import WebSocket from 'ws';
import protobuf from 'protobufjs';
import { readFileSync } from 'node:fs';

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
if (!p1 || !p2) { console.log('FAIL mota-notice (missing test1/test2 in ' + WORLD + ')'); process.exit(1); }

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
    const id = b.readUInt16LE(6);
    const uuid = b.readUInt16LE(8); const code = b.readInt32LE(10);
    let d = null;
    if (msgmap.resp[String(id)] && b.length >= 14) { try { d = dec(id, b.subarray(14)); } catch (e) { d = null; } }
    got.push({ id, uuid, code, len: b.readInt32LE(0), bodyLen: Math.max(0, b.length - 14), d });
  });
  const send = async (id, o) => { ws.send(frame(id, seq++, enc(id, o))); await sleep(300); };
  const clear = () => { got.length = 0; };
  const hits = (mid) => got.filter((x) => x.id === mid);
  const resps = (mid) => hits(mid).filter((x) => x.d !== null);
  // 40ms 步进有界轮询（固定 sleep 在负载下会假红）
  const waitF = async (mid, pred = () => true, ms = 2500) => {
    const end = Date.now() + ms;
    for (;;) {
      const h = hits(mid).filter((x) => pred(x));
      if (h.length) return h[0];
      if (Date.now() >= end) return null;
      await sleep(40);
    }
  };
  return { tag, ws, send, clear, hits, resps, got, opened, waitF, netError: () => netError };
}
const login = async (c, accId, roleId) => { await c.send(1, { accId }); await c.send(3, { str: roleId }); };

const A = client('A'), B = client('B');
await Promise.all([A.opened, B.opened]);
if (A.netError() || B.netError()) { console.log('FAIL mota-notice (ws connect error ' + HOST + ':' + PORT + ')'); process.exit(1); }

const checks = []; const ck = (n, c) => checks.push([n, !!c]);
const last = (c, mid) => { const h = c.resps(mid); return h.length ? h[h.length - 1] : null; };
const lastAny = (c, mid) => { const h = c.hits(mid); return h.length ? h[h.length - 1] : null; };
const clearAll = () => { A.clear(); B.clear(); };
const notices = (c) => c.hits(1416).filter((x) => x.d !== null);

await login(A, 'test1', p1.id);
await login(B, 'test2', p2.id);

if (TABLE === 'old') {
  // 旧表：1400–1430 整段无 resp 类型 ⇒ 一律不发；1404 只回空 ack
  clearAll();
  await A.send(1404, { intValue: 1, strValue: p2.id });
  ck('OLD 1404 空 ack code=0', Number(lastAny(A, 1404)?.code ?? -1) === 0);
  ck('OLD 1404 无响应正文', (lastAny(A, 1404)?.bodyLen ?? -1) === 0);
  await A.send(9, { str: 'motaNext' });
  await sleep(600);
  ck('OLD 全程无 S2C_1416', A.hits(1416).length === 0 && B.hits(1416).length === 0);
  ck('OLD 全程无 S2C_1409/1420 泄漏', A.hits(1409).length === 0 && A.hits(1420).length === 0);
  let pass = 0;
  for (const [n, c] of checks) { if (c) pass++; else console.log('FAIL ' + n); }
  console.log((pass === checks.length ? 'PASS' : 'FAIL') + ' mota-notice old ' + pass + '/' + checks.length);
  process.exit(pass === checks.length ? 0 : 1);
}

// ---- 前置：A 建会当会长，B 入会（沿用 check-motapply 的成功流程） ----
// 退会要循环到真的没有帮派为止：run2 会继承 run1 的存档，可能还留着上一轮的公会与成员
const leaveAny = async (c) => {
  for (let i = 0; i < 4; i++) {
    await c.send(233, null);
    const info = await c.waitF(233, (x) => x.d !== null, 2000);
    if (!String(info?.d?.guildId ?? '')) return;
    await c.send(248, null);
  }
};
await leaveAny(A);
await leaveAny(B);
await sleep(250);
clearAll();
await A.send(237, { strValue: '魔塔跑马灯会', strValue2: '第198轮' });
// 建会回包是 233（index.ts:1572），落盘慢时可能 >300ms，必须轮询而不是固定等待
const gCreate = await A.waitF(233, (x) => !!String(x.d?.guildId ?? ''), 3000);
const gid = String(gCreate?.d?.guildId ?? '');
ck('前置：A 建会成功（gid 非空）', !!gid);
await B.send(232, { strValue: gid, intValue: 1 });
await A.send(251, { id: 0, strs: [p2.id] });
await B.send(233, null);
const bJoin = await B.waitF(233, (x) => Number(x.d?.count ?? 0) >= 2, 2500);
ck('前置：B 已入会（count>=2）', Number(bJoin?.d?.count ?? 0) >= 2);

// ---- ① 阶段事件：SIGN→PRE→READY→MATCH→REST（type1）→SIGN（type2） ----
// 魔塔压缩周期里只有「进 REST」「进 SIGN」两个跃迁会发 1416；新会的初始阶段是 SIGN。
clearAll();
for (let i = 0; i < 4; i++) { await A.send(9, { str: 'motaNext' }); await sleep(120); }
const restNotice = await A.waitF(1416, (x) => Number(x.d?.intValue ?? 0) === 1, 2500);
ck('④ 打到 REST 后收到 type=1 跑马灯', !!restNotice);
const restLeft = Number(restNotice?.d?.strValue ?? NaN);
ck('type=1 的 strValue 是毫秒串（客户端 /1e3/60）', Number.isFinite(restLeft) && restLeft > 0);
ck('type=1 的剩余毫秒 ≈ 5 分钟（MOTA_REST_MS）', Math.round(restLeft / 60000) === 5);
ck('type=1 的剩余毫秒 < 30 分钟（面板进度条不变负）', restLeft < 30 * 60000);
ck('B（同会在线）也收到 type=1', !!B.waitF(1416, (x) => Number(x.d?.intValue ?? 0) === 1, 500));

// 第 199 轮：1421 晋级弹窗与 1416 同一跃迁（一场打完、层数 1→2），文案 guild_mota_txt1 = SCRIPTFANYI000540
const promote1 = await A.waitF(1421, (x) => String(x.d?.strValue ?? '') === '2', 2500);
ck('④b 一场结束且层数递增 → 收 1421 晋级弹窗', !!promote1);
ck('1421 的 intValue 是名次（>=1）', Number(promote1?.d?.intValue ?? 0) >= 1);
ck('1421 的 strValue 是层数 2', String(promote1?.d?.strValue ?? '') === '2');
ck('B（同会在线）也收到 1421', !!B.waitF(1421, (x) => String(x.d?.strValue ?? '') === '2', 800));

await A.send(9, { str: 'motaNext' });
const signNotice = await A.waitF(1416, (x) => Number(x.d?.intValue ?? 0) === 2, 2500);
ck('⑤ 进 SIGN 后收到 type=2 报名开启', !!signNotice);
ck('type=2 的 strValue 是空串（客户端只读 intValue）', String(signNotice?.d?.strValue ?? 'x') === '');
ck('B 也收到 type=2', !!B.waitF(1416, (x) => Number(x.d?.intValue ?? 0) === 2, 500));

// ---- ② 审批事件：三种结果只推当事人 ----
clearAll();
await A.send(1402, { it: 0 });
const aSign = last(A, 1402)?.d ?? {};
ck('前置：A 公会报名成功', Number(aSign.isGuildSignUp ?? -1) === 1);
await B.send(1402, { it: 1 });
ck('前置：B 玩家报名成功', Number(last(B, 1402)?.d?.signUpCount ?? 0) >= 1);

clearAll();
await A.send(1404, { intValue: 1, strValue: p2.id });
const okNotice = await B.waitF(1416, (x) => Number(x.d?.intValue ?? 0) === 3, 2500);
ck('③ kind=1 同意入队 → 当事人收 type=3', !!okNotice);
ck('type=3 的 strValue 空串', String(okNotice?.d?.strValue ?? 'x') === '');
ck('③ 审批人 A 不收 type=3（只推当事人）', A.hits(1416).filter((x) => Number(x.d?.intValue ?? 0) === 3).length === 0);
await sleep(200);
await A.send(1403, { it: 0 });
const rosterIds = ((last(A, 1403)?.d?.players ?? []).map((v) => String(v.playerMsg?.id ?? ''))).filter(Boolean);
ck('③ 同意后 B 真的进了名册（1403 it:0）', rosterIds.includes(String(p2.id)));

clearAll();
await A.send(1404, { intValue: 2, strValue: p2.id });
const rejNotice = await B.waitF(1416, (x) => Number(x.d?.intValue ?? 0) === 4, 2500);
ck('④ kind=2 拒绝 → 当事人收 type=4', !!rejNotice);
ck('type=4 的 strValue 空串', String(rejNotice?.d?.strValue ?? 'x') === '');

// 全部拒绝（kind=5）只通知「本次被剔出报名」的人：
// 需要先让 B 重新报名（kind=2 已从 signPlayers 移除），再 kind=5 剔出。
await B.send(1402, { it: 1 });
const bSignBefore = last(B, 1402)?.d ?? {};
ck('前置：kind=5 前 B 已重新报名（isPlayerSignUp=1）', Number(bSignBefore.isPlayerSignUp ?? -1) === 1);
clearAll();
await A.send(1404, { intValue: 5, strValue: '' });
const killNotice = await B.waitF(1416, (x) => Number(x.d?.intValue ?? 0) === 5, 2500);
ck('⑤ kind=5 全部拒绝 → 被剔者收到 type=5（被移出）', !!killNotice);
ck('type=5 的 strValue 空串', String(killNotice?.d?.strValue ?? 'x') === '');

// 拉队员（kind=3）与全部同意（kind=4）都走 type=3
await B.send(1402, { it: 1 });
clearAll();
await A.send(1404, { intValue: 4, strValue: '' });
const allNotice = await B.waitF(1416, (x) => Number(x.d?.intValue ?? 0) === 3, 2500);
ck('⑥ kind=4 全部同意 → 新进名册的人收 type=3', !!allNotice);

// kind=3 只对「不在名册」的公会成员生效，先把 B 剔出再拉
await A.send(1404, { intValue: 2, strValue: p2.id });
await B.waitF(1416, (x) => Number(x.d?.intValue ?? 0) === 4, 2500);
await B.send(1402, { it: 1 });
clearAll();
await A.send(1404, { intValue: 3, strValue: p2.id });
const pullNotice = await B.waitF(1416, (x) => Number(x.d?.intValue ?? 0) === 3, 2500);
ck('⑦ kind=3 拉队员 → 被拉者收 type=3', !!pullNotice);
ck('⑦ A 全程只收到阶段事件（无 3/4/5 私发）',
  A.hits(1416).every((x) => [1, 2].includes(Number(x.d?.intValue ?? 0))));

// 第 199 轮：第二场（2→3）照推 1421；层数 3→1 是新周期回绕，不算晋级，不弹
clearAll();
for (let i = 0; i < 4; i++) { await A.send(9, { str: 'motaNext' }); await sleep(120); }
const promote2 = await A.waitF(1421, (x) => String(x.d?.strValue ?? '') === '3', 2500);
ck('⑧ 第二场结束层级 2→3 → 1421 层数 3', !!promote2);
clearAll();
for (let i = 0; i < 5; i++) { await A.send(9, { str: 'motaNext' }); await sleep(120); }
await sleep(400);
ck('⑨ 层级 3→1 回绕不算晋级，不推 1421', A.hits(1421).length === 0);

ck('全程无 S2C_20 错误帧', A.hits(20).length === 0 && B.hits(20).length === 0);

let pass = 0;
for (const [n, c] of checks) { if (c) pass++; else console.log('FAIL ' + n); }
console.log((pass === checks.length ? 'PASS' : 'FAIL') + ' mota-notice hot ' + pass + '/' + checks.length);
process.exit(pass === checks.length ? 0 : 1);
