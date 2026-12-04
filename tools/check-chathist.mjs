#!/usr/bin/env node
import { readServerSource, stripComments, findHandlerBody } from './lib/server-src.mjs';
// 第 228 轮：聊天历史去伪造探针（264 帮派频道历史 / 356 世界频道历史）。
// 背景：两个 handler 原来硬编码一条 senderId:'sys' 的「欢迎回来，…频道已开启。」，
// 客户端 ChatManager 会把它当真消息写进玩家聊天历史（R5：不为覆盖率编造数据）。
// 现在只回本进程真实发生过的聊天；没有历史就回 code=-1（客户端 code!=0 整段跳过）。
// 纪律：e2e 全部有界轮询（禁止 sleep 后立即断言，F13①）；不在共享存档上跑（runner 复制副本）。
import WebSocket from 'ws';
import { readFileSync } from 'node:fs';
import protobuf from 'protobufjs';
import { chatHistClear, chatHistKeyOf, chatHistPush, chatHistRows, CHATHIST_MAX } from '../server/src/modules/social/chathist.ts';

let pass = 0; let fail = 0;
function ok(name, cond, extra) {
  if (cond) { pass++; return true; }
  fail++; console.log('FAIL ' + name + (extra ? '  ' + extra : '')); return false;
}
const eq = (name, got, want) => ok(name, JSON.stringify(got) === JSON.stringify(want), 'got=' + JSON.stringify(got) + ' want=' + JSON.stringify(want));
const SRC = readServerSource();

// ── A. 纯函数语义 ──────────────────────────────────────────────────────────
chatHistClear();
eq('频道键：帮派按 guildId 分桶', chatHistKeyOf(3, 'g1'), 'guild:g1');
eq('频道键：世界频道单桶', chatHistKeyOf(1, 'g1'), 'world');
eq('频道键：无帮派不记', chatHistKeyOf(3, ''), null);
eq('频道键：私聊/队伍/当前不记', [chatHistKeyOf(4, 'g'), chatHistKeyOf(2, 'g'), chatHistKeyOf(0, 'g')], [null, null, null]);
for (let i = 1; i <= CHATHIST_MAX + 10; i++) chatHistPush('world', { n: i });
const rowsA = chatHistRows('world');
ok('环形缓冲上限 ' + CHATHIST_MAX, rowsA.length === CHATHIST_MAX, 'got=' + rowsA.length);
eq('超上限丢最旧（尾=最新）', [rowsA[0].n, rowsA[rowsA.length - 1].n], [11, CHATHIST_MAX + 10]);
rowsA.push({ n: 0 });
ok('rows() 返回浅拷贝（外部改动不影响缓冲）', chatHistRows('world').length === CHATHIST_MAX);
chatHistPush('guild:g1', { n: 7 });
eq('分桶互不串（帮派桶只 1 条）', chatHistRows('guild:g1').length, 1);
chatHistClear();
eq('clear 清空', [chatHistRows('world').length, chatHistRows('guild:g1').length], [0, 0]);

// ── B. 源码守卫：不许再伪造系统消息 ───────────────────────────────────────
// Batch 7C / r340：整句字面量 + 跨文件 indexOf 顺序 → 解析后断言。
//   1) 264/356/351 一律按「表项锚点 + 括号配平」取整段函数体再断言（缩进/形参名/搬家都不再假红）；
//   2) 顺序断言锁在 351 表项体内（全树 indexOf 会被路径排序带偏：字面量在别的文件出现即算命中）；
//   3) 负向断言前必须先「定位成功」——锚点未命中 ⇒ body 为空 ⇒ 直接红，不许恒真。
const CODE = stripComments(SRC);
ok('源码口径非空（自检：拼接文本至少 5 万字）', CODE.length > 50000, 'len=' + CODE.length);
ok('代码里不再出现 senderId: \'sys\'', !CODE.includes("'sys'"));
ok('代码里不再出现伪造欢迎语', !CODE.includes('欢迎回来'));
const H264 = findHandlerBody(264);
const H356 = findHandlerBody(356);
const H351 = findHandlerBody(351);
ok('264 表项定位成功', !!H264 && /^\s*264:/.test(H264.body), H264 ? 'rel=' + H264.rel : 'handler 264 missing');
ok('356 表项定位成功', !!H356 && /^\s*356:/.test(H356.body), H356 ? 'rel=' + H356.rel : 'handler 356 missing');
ok('351 表项定位成功', !!H351 && /^\s*351:/.test(H351.body), H351 ? 'rel=' + H351.rel : 'handler 351 missing');
const b264 = H264 ? H264.body : '';
const b356 = H356 ? H356.body : '';
const b351 = H351 ? H351.body : '';
ok('264 读真实帮派历史', /chatHistRows\(\s*'guild:'\s*\+\s*gid\s*\)/.test(b264));
ok('356 读真实世界历史', /chatHistRows\(\s*'world'\s*\)/.test(b356));
ok('264 无历史回 code=-1', /ackCode\(ctx,\s*264,\s*-1,\s*uuid\)/.test(b264));
ok('356 无历史回 code=-1', /ackCode\(ctx,\s*356,\s*-1,\s*uuid\)/.test(b356));
ok('351 广播前记历史', (() => {
  const rec = b351.search(/\b[A-Za-z_$][\w$.]*\(\s*hk\s*,\s*body\s*\)/);
  const loop = b351.search(/for \(const c of chatRecipients\(/);
  return b351.length > 0 && rec >= 0 && loop > rec;
})());
ok('历史里不掺系统行（仅记 351 的真实 body）', /if \(hk\) [A-Za-z_$][\w$.]*\(hk, body\);/.test(b351));

// ── C. e2e（需独立服）─────────────────────────────────────────────────────
if (process.env.CHATHIST_E2E !== '1') {
  console.log('CHATHIST OK pass=' + pass + ' fail=' + fail);
  process.exit(fail ? 1 : 0);
}
const PORT = Number(process.env.PORT ?? 9115);
const WORLD = (process.env.WORLD ?? process.env.WORLD_FILE) ?? 'server/data/world.json';
const DIR = (process.env.PROTO_DIR === 'old') ? 'proto/' : 'proto/hot/';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const root = protobuf.loadSync(DIR + 'gamepb.proto');
const msgmap = JSON.parse(readFileSync(DIR + 'msgmap.json', 'utf8'));
const enc = (id, o) => {
  const n = msgmap.req[String(id)];
  if (!n || o === null) return Buffer.alloc(0);
  const t = root.lookupType(n);
  return Buffer.from(t.encode(t.fromObject(o ?? {})).finish());
};
const dec = (id, buf) => {
  const n = msgmap.resp[String(id)];
  if (!n || !buf || !buf.length) return null;
  const t = root.lookupType(n);
  return t.toObject(t.decode(buf), { longs: Number, defaults: false });
};
const frame = (id, uuid, body) => {
  const b = Buffer.alloc(8 + body.length);
  b.writeInt16LE(body.length + 6, 0); b.writeInt16LE(3, 2); b.writeInt16LE(id, 4); b.writeInt16LE(uuid, 6);
  body.copy(b, 8);
  return b;
};
const seed = JSON.parse(readFileSync(WORLD, 'utf8'));
const p1 = (seed.players ?? []).filter((p) => p.accountId === 'test1').sort((a, b) => (b.items?.length ?? 0) - (a.items?.length ?? 0))[0];
if (!p1) { console.log('CHATHIST FAIL 存档里没有 test1'); process.exit(1); }
const frames = [];
let seq = 700;
const ws = new WebSocket('ws://127.0.0.1:' + PORT);
ws.on('message', (raw) => {
  const b = Buffer.from(raw);
  const len = b.readInt32LE(0);
  frames.push({ id: b.readUInt16LE(6), uuid: b.readUInt16LE(8), code: b.readInt32LE(10), body: len > 0 ? Buffer.from(b.subarray(14)) : null });
});
ws.on('error', () => {});
const connected = await new Promise((res) => { const t = setTimeout(() => res(false), 3000); ws.on('open', () => { clearTimeout(t); res(true); }); });
if (!connected) { console.log('CHATHIST SKIP 连不上 127.0.0.1:' + PORT); process.exit(0); }
const mark = () => frames.length;
const waitId = async (m, id, ms = 4000, pred) => {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    const hit = frames.slice(m).filter((x) => x.id === id).find((x) => (pred ? pred(x) : true));
    if (hit) return hit;
    await sleep(40);
  }
  return null;
};
const send = (id, o) => { ws.send(frame(id, seq++, enc(id, o))); };
const histRowsOf = (fr) => { try { const d = dec(fr.id, fr.body); return d && Array.isArray(d.pushMessage) ? d.pushMessage : null; } catch (e) { return null; } };

// 登录（C2S_1 accId → C2S_3 roleId）
const m0 = mark();
send(1, { accId: 'test1' });
await sleep(120);
send(3, { str: p1.id });
const login = await waitId(m0, 3, 8000, (x) => x.code === 0);
ok('e2e 登录成功', !!login);
await sleep(200);

// 1) 新进程无历史：356 必须回 code=-1，绝不能回伪造行
let m = mark();
send(356, null);
const f1 = await waitId(m, 356, 4000);
ok('e2e 356 无历史回 code=-1', !!f1 && f1.code === -1, f1 ? 'code=' + f1.code + ' len=' + (f1.body ? f1.body.length : 0) : 'no-frame');
ok('e2e 356 无历史时不带伪造消息', !f1 || !f1.body);

// 2) 真发一条世界频道消息，历史里才会有它
const text = 'e2e-hist-' + Date.now();
m = mark();
send(351, { type: 1, msg: text, idx: 0 });
const echo = await waitId(m, 352, 4000, (x) => x.code === 0);
ok('e2e 世界频道消息已广播（S2C_352）', !!echo);

// 3) 再取 356：必须原样回这条真实消息，且 senderId 是玩家自己（不是 sys）
m = mark();
send(356, null);
const f2 = await waitId(m, 356, 4000);
const rows2 = f2 ? histRowsOf(f2) : null;
ok('e2e 356 回 code=0', !!f2 && f2.code === 0, f2 ? 'code=' + f2.code : 'no-frame');
ok('e2e 356 载荷非空（不是 0 字节帧）', !!(f2 && f2.body && f2.body.length > 0));
ok('e2e 356 恰好回一条真实消息', !!rows2 && rows2.length === 1, 'got=' + (rows2 ? rows2.length : 'null'));
const row2 = rows2 && rows2[0] ? rows2[0] : {};
eq('e2e 356 回的就是刚发的那条', row2.msg, text);
eq('e2e 356 senderId 是玩家自己', row2.senderId, p1.id);
ok('e2e 356 没有系统伪造行', row2.senderId !== 'sys' && row2.senderName !== '系统');

// 4) 264：有帮派就真取帮派历史；没帮派回 -1（不再伪造）
const gid = String(p1.guild?.id ?? '');
m = mark();
send(264, null);
const f3 = await waitId(m, 264, 4000);
if (gid) {
  m = mark();
  send(351, { type: 3, msg: text + '-g', idx: 0 });
  await waitId(m, 352, 4000, (x) => x.code === 0);
  m = mark();
  send(264, null);
  const f4 = await waitId(m, 264, 4000);
  const rows4 = f4 ? histRowsOf(f4) : null;
  ok('e2e 264 有帮派时回真实历史', !!rows4 && rows4.length >= 1, 'got=' + (rows4 ? rows4.length : 'null'));
  ok('e2e 264 无系统伪造行', !!rows4 && rows4.every((r) => r.senderId !== 'sys'));
} else {
  ok('e2e 264 无帮派回 code=-1', !!f3 && f3.code === -1, f3 ? 'code=' + f3.code : 'no-frame');
  ok('e2e 264 无帮派不带载荷', !f3 || !f3.body);
}

try { ws.close(); } catch (e) { /* ignore */ }
console.log('CHATHIST OK pass=' + pass + ' fail=' + fail);
process.exit(fail ? 1 : 0);
