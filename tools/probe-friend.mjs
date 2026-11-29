// 真实双端好友链路：377 空列表 code=-1 -> 371 申请 -> 372 -> 375 同意 -> 376 -> 377 双向 -> 黑名单 -> 374/373 -> 354
// 第 223 轮：假好友（f-npc-/f-demo-）已删除，本探针只用 test1/test2 两个真实账号。
import WebSocket from 'ws';
import { readFileSync } from 'node:fs';
import protobuf from 'protobufjs';

const HOST = process.env.HOST ?? '127.0.0.1';
const PORT = Number(process.env.PORT ?? 9100);
const WORLD = (process.env.WORLD ?? process.env.WORLD_FILE) ?? 'server/data/world.json';
const TABLE = process.env.TABLE === 'hot' ? 'hot' : 'old';
const DIR = TABLE === 'hot' ? 'proto/hot/' : 'proto/';
const root = protobuf.loadSync(DIR + 'gamepb.proto');
const msgmap = JSON.parse(readFileSync(DIR + 'msgmap.json', 'utf8'));
const world = JSON.parse(readFileSync(WORLD, 'utf8'));
const p1 = world.players.find((p) => p.accountId === 'test1');
const p2 = world.players.find((p) => p.accountId === 'test2');
if (!p1 || !p2) { console.log('FAIL friend (missing test1/test2 in ' + WORLD + ')'); process.exit(1); }

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const frame = (id, uuid, body) => {
  const b = Buffer.alloc(8 + body.length);
  b.writeInt16LE(body.length + 6, 0); b.writeInt16LE(3, 2); b.writeInt16LE(id, 4); b.writeInt16LE(uuid, 6);
  Buffer.from(body).copy(b, 8); return b;
};
const enc = (id, o) => {
  const n = msgmap.req[String(id)];
  if (!n || o === null) return Buffer.alloc(0);
  const t = root.lookupType(n);
  return Buffer.from(t.encode(t.fromObject(o ?? {})).finish());
};
const dec = (id, buf) => {
  const n = msgmap.resp[String(id)];
  if (!n) return null;
  const t = root.lookupType(n);
  return t.toObject(t.decode(buf), { longs: Number, defaults: false });
};

function client(accId, roleId) {
  const ws = new WebSocket('ws://' + HOST + ':' + PORT);
  const inbox = [];
  let seq = 800;
  ws.on('message', (raw) => {
    const b = Buffer.from(raw);
    const id = b.readUInt16LE(6);
    const len = b.readInt32LE(0);
    const code = b.readInt32LE(10);
    if (!msgmap.resp[String(id)]) return;
    inbox.push({ id, code, body: len > 0 ? Buffer.from(b.subarray(14)) : null });
  });
  const opened = new Promise((res, rej) => { ws.on('open', res); ws.on('error', rej); });
  const send = async (id, o) => { ws.send(frame(id, seq++, enc(id, o))); await sleep(120); };
  const wait = async (id, ms = 3000) => {
    const t0 = Date.now();
    while (Date.now() - t0 < ms) {
      const i = inbox.findIndex((x) => x.id === id);
      if (i >= 0) return inbox.splice(i, 1)[0];
      await sleep(40);
    }
    return null;
  };
  const login = async () => { await send(1, { accId }); await send(3, { str: roleId }); await sleep(800); };
  return { ws, opened, send, wait, login, close: () => ws.close() };
}

const fails = [];
const ok = (name, cond, extra = '') => {
  console.log((cond ? 'OK  ' : 'FAIL ') + name + (extra ? ' ' + extra : ''));
  if (!cond) fails.push(name);
};
const data = (r) => (r && r.body && r.body.length ? dec(r.id, r.body) : null);
const fake = (id) => /^(?:f-npc-|f-demo-)/.test(String(id));

const a = client('test1', p1.id);
const b = client('test2', p2.id);
await Promise.all([a.opened, b.opened]);
await a.login();
await b.login();

// 清成已知初值：双向好友 + 双向黑名单
for (const [c, peer] of [[a, p2.id], [b, p1.id]]) {
  await c.send(373, { strValue: peer, intValue: 1 });
  await c.send(373, { strValue: peer, intValue: 0 });
}
// 清理阶段每个账号各产生 2 个 373 响应，必须取走，否则后面读到旧帧（第 223 轮实测踩过）
for (const c of [a, b]) { await c.wait(373); await c.wait(373); }
await sleep(200);

// 1) 空列表必须是 code=-1 的 0 字节帧（客户端 code=0 时会读 t.LianxiRen 崩）
await b.send(377, null);
const e377 = await b.wait(377);
ok('377 空列表回 code=-1 且无 body', e377?.code === -1 && !e377.body);

// 2) A 加 B：只产生申请，B 在线收到 372
await a.send(371, { strs: [p2.id], id: 1 });
const r371 = await a.wait(371);
ok('371 加好友只回 type=1 申请已发送', r371?.code === 0 && Number(data(r371)?.type) === 1 && String(data(r371)?.id) === p2.id);
const n372 = await b.wait(372);
ok('372 被申请人收到真实资料', n372?.code === 0 && String(data(n372)?.id) === p1.id && Number(data(n372)?.lv) === p1.lv);

// 3) B 同意：375 type=1 + A 收到 376
await b.send(375, { strs: [p1.id], id: 1 });
const r375 = await b.wait(375);
ok('375 同意回真实好友资料 type=1', r375?.code === 0 && Number(data(r375)?.type) === 1 && String(data(r375)?.id) === p1.id && Number(data(r375)?.lv) === p1.lv && Number(data(r375)?.zhanli) > 0);
const n376 = await a.wait(376);
ok('376 通知申请人已成为好友', n376?.code === 0 && Number(data(n376)?.type) === 1 && String(data(n376)?.id) === p2.id);

// 4) 双向 377 都能看到对方，且没有假 id
await a.send(377, null);
const a377 = await a.wait(377);
const aList = (data(a377)?.friendlist ?? []).map((f) => String(f.id));
ok('377 A 侧好友含 B 且无假 id', a377?.code === 0 && aList.includes(p2.id) && !aList.some(fake));
await b.send(377, null);
const b377 = await b.wait(377);
const bList = (data(b377)?.friendlist ?? []).map((f) => String(f.id));
ok('377 B 侧好友含 A 且无假 id', b377?.code === 0 && bList.includes(p1.id) && !bList.some(fake));

// 5) 黑名单：371 id=0 进黑名单，377 blacklist 可见；374 移出黑名单
await a.send(371, { strs: [p2.id], id: 0 });
const rBlack = await a.wait(371);
ok('371 id=0 回 type=0 黑名单', rBlack?.code === 0 && Number(data(rBlack)?.type) === 0);
await a.send(377, null);
const a377b = await a.wait(377);
const black = (data(a377b)?.blacklist ?? []).map((f) => String(f.id));
ok('377 blacklist 含 B', black.includes(p2.id));
// 客户端移除黑名单实际发 C2S_373 intValue=0（374 只有 S2C 枚举、没有请求类型，服务端回 -1）
await a.send(373, { strValue: p2.id, intValue: 0 });
const r373b = await a.wait(373);
ok('373 intValue=0 移除黑名单', r373b?.code === 0 && Number(data(r373b)?.intValue) === 0 && String(data(r373b)?.strValue) === p2.id);
await a.send(377, null);
const a377c = await a.wait(377);
ok('377 黑名单已移除', !(data(a377c)?.blacklist ?? []).some((f) => String(f.id) === p2.id));

// 6) 删好友：373 intValue=1 + 354 清聊天行
await a.send(373, { strValue: p2.id, intValue: 1 });
const r373f = await a.wait(373);
const c354 = await a.wait(354);
ok('373 intValue=1 删好友', r373f?.code === 0 && Number(data(r373f)?.intValue) === 1);
ok('354 清掉该好友聊天行', c354?.code === 0 && String(data(c354)?.str) === p2.id);
await a.send(377, null);
const a377d = await a.wait(377);
const afterDel = (data(a377d)?.friendlist ?? []).map((f) => String(f.id));
ok('377 删后 A 侧不含 B', a377d?.code === -1 || !afterDel.includes(p2.id));

// 7) 未知 id 不造假好友
await a.send(371, { strs: ['f-npc-1'], id: 1 });
const rFake = await a.wait(371);
ok('371 不存在 id 回 code=-1，不造假好友', rFake?.code === -1);

// 清理 B 侧单向关系
await b.send(373, { strValue: p1.id, intValue: 1 });
await b.wait(373);

a.close(); b.close();
console.log(fails.length ? 'FAIL friend ' + fails.join(' | ') : 'PASS friend');
process.exit(fails.length ? 1 : 0);
