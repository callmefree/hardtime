// tools/check-liaotian.mjs - 第 132 轮 私聊 Liaotian 族验证（C2S_359 / C2S_360 / C2S_363 + S2C_361 推送）
// 用法：
//   node tools/check-liaotian.mjs --unit                    纯逻辑单测（无需服务）
//   TABLE=hot PORT=9106 WORLD_FILE=/workspace/.tmp/.../world.json node tools/check-liaotian.mjs
// 客户端消费者：client-hot/ChatManager.ts（_storePrivateMsg / _handlePrivateChatData）、ChatDlg.ts
// 关键契约：
//   - S2C_359 LiaotianPlayerListRes.LiaotianPlayerList[] = {playerInfo:ViewPlayer, read, onLine, gmFlag}
//     read=0 才亮红点（getAllPrivateChatIsRead），onLine=0 只是画灰
//   - S2C_360/361 PlayerLiaotianRes：liaotianInfoList 逐条 Int3Str3Msg{strValue=发件人 id,
//     strValue2=正文, intValue=**秒级**时间}；361 是单条推送且 playerInfo 必须是发件人
//   - C2S_363 无 resp 类型 → 服务端回空 ack，客户端只判 code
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

if (UNIT) {
  const w = await import('../server/src/modules/social/liaotian.ts');
  const checks = [];
  const ck = (n, c) => checks.push([n, !!c]);
  const mk = (id, name, lv) => ({ id, accountId: id, name, lv: lv ?? 50, race: 1, vocation: 1, sex: 1, items: [], skills: [], tasks: [], acceptable: [], doneTasks: [] });

  const me = mk('p-me', '我', 51);
  const peer = mk('p-peer', '对手', 50);
  const other = mk('p-other', '路人', 40);

  // ---- 359 列表 ----
  const l0 = w.ltListPayload(me, [me, peer, other], new Set(['p-me', 'p-peer']));
  ck('359 列表排除自己', l0.LiaotianPlayerList.every((x) => x.playerInfo.playerMsg.id !== 'p-me'));
  ck('359 列表含其他两人', l0.LiaotianPlayerList.length === 2);
  ck('359 在线标记 1/0', l0.LiaotianPlayerList.find((x) => x.playerInfo.playerMsg.id === 'p-peer')?.onLine === 1
    && l0.LiaotianPlayerList.find((x) => x.playerInfo.playerMsg.id === 'p-other')?.onLine === 0);
  ck('359 初始 read=1 无红点', l0.LiaotianPlayerList.every((x) => x.read === 1));
  ck('359 playerInfo 带头像字段', typeof l0.LiaotianPlayerList[0].playerInfo.playerMsg.touxiangId === 'string');

  // ---- 双向台账 ----
  const t = w.ltNowSec();
  ck('秒级时间戳量级', t > 1.7e9 && t < 2.1e9);
  const m = { from: 'p-me', msg: '你好', time: t, status: 0 };
  w.ltAppend(me, peer, m, false);
  w.ltAppend(peer, me, m, true);
  ck('发件人台账 1 条', w.ltThreadOf(me, 'p-peer')?.msgs.length === 1);
  ck('收件人台账 1 条', w.ltThreadOf(peer, 'p-me')?.msgs.length === 1);
  ck('发件人不计未读', w.ltThreadOf(me, 'p-peer')?.unread === 0);
  ck('收件人未读 +1', w.ltThreadOf(peer, 'p-me')?.unread === 1);
  const l1 = w.ltListPayload(me, [me, peer], new Set(['p-me']));
  ck('无未读时 read=1', l1.LiaotianPlayerList[0].read === 1);
  const l2 = w.ltListPayload(peer, [peer, me], new Set(['p-me']));
  ck('有未读时 read=0', l2.LiaotianPlayerList[0].read === 0);

  // ---- 360 历史 ----
  const r0 = w.ltResPayload(me, peer, 'p-peer');
  ck('360 历史 1 条', r0.liaotianInfoList.length === 1);
  ck('360 playerInfo 是对方', r0.playerInfo.playerMsg.id === 'p-peer');
  ck('360 行 strValue=发件人', r0.liaotianInfoList[0].strValue === 'p-me');
  ck('360 行 strValue2=正文', r0.liaotianInfoList[0].strValue2 === '你好');
  ck('360 行 intValue=秒', r0.liaotianInfoList[0].intValue === t);
  ck('360 liaotianInfo=最后一条', r0.liaotianInfo.intValue === t);
  ck('360 行有 status 字段', r0.liaotianInfoList[0].intValue2 === 0);

  // ---- 未读清零 / 删除 ----
  w.ltMarkRead(peer, 'p-me');
  ck('已读后 unread=0', w.ltThreadOf(peer, 'p-me')?.unread === 0);
  ck('363 删除已存在会话', w.ltDelete(me, 'p-peer') === true);
  ck('363 删完查不到', w.ltThreadOf(me, 'p-peer') === undefined);
  ck('363 再删返回 false', w.ltDelete(me, 'p-peer') === false);
  ck('363 空 id 返回 false', w.ltDelete(me, '') === false);
  ck('363 只删自己那份', w.ltThreadOf(peer, 'p-me') !== undefined);

  // ---- 361 推送体 ----
  const push = w.ltPushPayload(r0.playerInfo, m);
  ck('361 只带单条', push.liaotianInfoList.length === 0 && push.liaotianInfo.strValue2 === '你好');
  ck('361 playerInfo 是发件人', push.playerInfo.playerMsg.id === 'p-peer');

  // ---- 上限与边界 ----
  const bulk = mk('p-bulk', '刷屏', 30);
  const peer2 = mk('p-peer2', '对象', 30);
  for (let i = 0; i < w.LT_MAX_MSGS + 10; i++) w.ltAppend(bulk, peer2, { from: 'p-bulk', msg: 'm' + i, time: t + i, status: 0 }, false);
  ck('消息条数封顶', w.ltThreadOf(bulk, 'p-peer2')?.msgs.length === w.LT_MAX_MSGS);
  ck('封顶保留最新一条', w.ltThreadOf(bulk, 'p-peer2')?.msgs.slice(-1)[0].msg === 'm' + (w.LT_MAX_MSGS + 9));
  ck('空台账不崩', w.ltListPayload({ id: 'x' }, [{ id: 'y', name: 'y', lv: 1 }], new Set()).LiaotianPlayerList.length === 1);
  const ghost = w.ltResPayload(me, undefined, 'p-ghost');
  ck('对方无存档时占位不崩', ghost.playerInfo.playerMsg.id === 'p-ghost' && ghost.liaotianInfoList.length === 0);

  const pass = checks.filter(([, v]) => v).length;
  for (const [n, v] of checks) console.log((v ? '  ok ' : 'FAIL ') + n);
  console.log('unit ' + pass + '/' + checks.length);
  console.log(pass === checks.length ? 'PASS liaotian-unit' : 'FAIL liaotian-unit');
  process.exit(pass === checks.length ? 0 : 1);
}

const root = protobuf.loadSync(DIR + 'gamepb.proto');
const msgmap = JSON.parse(readFileSync(DIR + 'msgmap.json', 'utf8'));
const world = JSON.parse(readFileSync(WORLD, 'utf8'));
const hero = world.players.find((p) => p.accountId === 'test1');
const hero2 = world.players.find((p) => p.accountId === 'test2');
if (!hero) { console.log('FAIL liaotian (missing test1 in ' + WORLD + ')'); process.exit(1); }

const frame = (id, uuid, body) => {
  const b = Buffer.alloc(8 + body.length);
  b.writeInt16LE(body.length + 6, 0); b.writeInt16LE(3, 2); b.writeInt16LE(id, 4); b.writeInt16LE(uuid, 6);
  Buffer.from(body).copy(b, 8); return b;
};
const enc = (id, o) => { const n = msgmap.req[String(id)]; if (!n || o === null) return Buffer.alloc(0); const t = root.lookupType(n); return Buffer.from(t.encode(t.fromObject(o)).finish()); };
const dec = (id, buf) => { const n = msgmap.resp[String(id)]; if (!n) return null; const t = root.lookupType(n); return t.toObject(t.decode(buf), { longs: Number, defaults: false }); };
const WATCH = new Set([3, 20, 351, 352, 359, 360, 361, 363]);
function client() {
  const ws = new WebSocket('ws://' + HOST + ':' + PORT);
  let seq = 1300; let netError = false;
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
const waitF = async (fn, ms = 4000) => {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) { const r = fn(); if (r) return r; await sleep(40); }
  return null;
};
const resp = (c, id, uuid) => c.got.find((f) => f.id === id && f.uuid === uuid && f.code === 0);

const a = client();
await a.opened;
if (a.netError()) { console.log('FAIL liaotian (ws connect error ' + HOST + ':' + PORT + ')'); process.exit(1); }
const b2 = client();
await b2.opened;
const checks = [];
const ck = (n, v) => checks.push([n, !!v]);

await a.send(1, { accId: 'test1' });
await a.send(3, { str: hero.id });
await waitF(() => a.got.length > 0);
await sleep(200);
let who2 = null;
if (hero2) {
  await b2.send(1, { accId: 'test2' });
  await b2.send(3, { str: hero2.id });
  await waitF(() => b2.got.length > 0);
  await sleep(200);
  who2 = hero2;
}

// ---- 359 列表 ----
a.clear(); let u = await a.send(359, null); let f = await waitF(() => resp(a, 359, u));
const list = f?.d?.LiaotianPlayerList ?? [];
ck('359 code=0 且列表非空', f?.code === 0 && list.length >= 1);
ck('359 不含自己', list.every((x) => x.playerInfo.playerMsg.id !== hero.id));
ck('359 每项有 playerInfo.playerMsg', list.every((x) => (x.playerInfo?.playerMsg?.id ?? '') !== ''));
ck('359 read 是 0/1', list.every((x) => x.read === 0 || x.read === 1));
ck('359 onLine 是 0/1', list.every((x) => x.onLine === 0 || x.onLine === 1));
if (who2) ck('359 含 test2 且在线', list.some((x) => x.playerInfo.playerMsg.id === who2.id && x.onLine === 1));

// ---- 360 历史（无记录也回 code 0）----
const peerId = who2 ? who2.id : (list[0]?.playerInfo?.playerMsg?.id ?? '');
// 探针幂等：先删掉与 peerId 的历史会话（C2S_363），否则上一轮跑剩的消息会让下面的「空历史」断言假红。
a.clear(); u = await a.send(363, { strValue: peerId, strValue2: '1' });
await waitF(() => a.got.find((x) => x.id === 363 && x.uuid === u));
// 空历史：服务端回 code=-1 空包（客户端 _storePrivateMsg 对空 repeated 没有空值保护）
a.clear(); u = await a.send(360, { strValue: peerId, strValue2: '1' }); f = await waitF(() => a.got.find((x) => x.id === 360 && x.uuid === u));
ck('360 空历史回 code=-1 且无包体', f?.code === -1 && f?.d === null);

// ---- 351 私聊 → 对端 S2C_361 推送 ----
const stamp = 'LT' + Date.now().toString(36);
a.clear(); if (b2) b2.clear();
u = await a.send(351, { type: 4, msg: stamp, playerId: peerId, name: who2 ? who2.name : '', idx: 0 });
const echo = await waitF(() => a.got.find((x) => x.id === 352 && x.uuid === u && x.code === 0));
ck('351 发件人拿到 352 回显', !!echo && String(echo.d?.msg ?? '') === stamp);
const push = who2 ? await waitF(() => b2.got.find((x) => x.id === 361 && x.code === 0)) : null;
if (who2) {
  ck('361 推送给收件人', !!push);
  ck('361 playerInfo=发件人', push?.d?.playerInfo?.playerMsg?.id === hero.id);
  ck('361 单条 strValue=发件人 id', push?.d?.liaotianInfo?.strValue === hero.id);
  ck('361 单条 strValue2=正文', push?.d?.liaotianInfo?.strValue2 === stamp);
  ck('361 时间是秒级', Number(push?.d?.liaotianInfo?.intValue) > 1.7e9 && Number(push?.d?.liaotianInfo?.intValue) < 2.1e9);
}

// ---- 360 拉历史：发件人侧 ----
a.clear(); u = await a.send(360, { strValue: peerId, strValue2: '1' }); f = await waitF(() => resp(a, 360, u));
const rows = f?.d?.liaotianInfoList ?? [];
ck('360 发件人历史 >=1 条', rows.length >= 1);
const last = rows[rows.length - 1] ?? {};
ck('360 最后一条是刚发的', String(last.strValue2 ?? '') === stamp);
ck('360 行 strValue=自己 id', String(last.strValue ?? '') === hero.id);
ck('360 行时间是秒级', Number(last.intValue) > 1.7e9 && Number(last.intValue) < 2.1e9);

// ---- 未读：收件人侧 359 read=0 ----
if (who2) {
  b2.clear(); u = await b2.send(359, null); f = await waitF(() => resp(b2, 359, u));
  const mine = (f?.d?.LiaotianPlayerList ?? []).find((x) => x.playerInfo.playerMsg.id === hero.id);
  ck('359 收件人看到发件人', !!mine);
  ck('359 有未读时 read=0', mine?.read === 0);
  b2.clear(); u = await b2.send(360, { strValue: hero.id, strValue2: '1' }); f = await waitF(() => resp(b2, 360, u));
  ck('360 收件人历史 >=1 条', (f?.d?.liaotianInfoList ?? []).length >= 1);
  ck('360 收件人行 strValue=发件人', String((f?.d?.liaotianInfoList ?? []).slice(-1)[0]?.strValue ?? '') === hero.id);
  b2.clear(); u = await b2.send(359, null); f = await waitF(() => resp(b2, 359, u));
  const mine2 = (f?.d?.LiaotianPlayerList ?? []).find((x) => x.playerInfo.playerMsg.id === hero.id);
  ck('360 拉过历史后已读 read=1', mine2?.read === 1);
}

// ---- 363 删除会话 ----
a.clear(); u = await a.send(363, { strValue: peerId, strValue2: '1' }); f = await waitF(() => a.got.find((x) => x.id === 363 && x.uuid === u));
ck('363 code=0 且无包体', f?.code === 0 && f?.d === null);
a.clear(); u = await a.send(360, { strValue: peerId, strValue2: '1' }); f = await waitF(() => a.got.find((x) => x.id === 360 && x.uuid === u));
ck('363 之后历史清空回 code=-1', f?.code === -1 && f?.d === null);
a.clear(); u = await a.send(359, null); f = await waitF(() => resp(a, 359, u));
ck('363 之后 359 列表仍在', (f?.d?.LiaotianPlayerList ?? []).length >= 1);

// ---- 错误分支 ----
a.clear(); u = await a.send(360, { strValue: '', strValue2: '1' });
const bad = await waitF(() => a.got.find((x) => x.id === 20 && x.uuid === u));
ck('360 空 id 回 S2C_20', !!bad && Number(bad.d?.errorNum ?? 0) === -1);
a.clear(); u = await a.send(360, { strValue: 'no-such-player', strValue2: '1' });
const bad2 = await waitF(() => a.got.find((x) => x.id === 20 && x.uuid === u));
ck('360 未知 id 回 S2C_20', !!bad2 && Number(bad2.d?.errorNum ?? 0) === -1);

const pass = checks.filter(([, v]) => v).length;
for (const [n, v] of checks) console.log((v ? '  ok ' : 'FAIL ') + n);
console.log('TABLE=' + TABLE + ' HOST=' + HOST + ':' + PORT + ' checks ' + pass + '/' + checks.length);
const ok = pass === checks.length && !a.netError();
console.log(ok ? 'PASS liaotian' : 'FAIL liaotian');
a.ws.close(); b2.ws.close();
process.exit(ok ? 0 : 1);
