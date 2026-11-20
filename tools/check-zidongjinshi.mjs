// tools/check-zidongjinshi.mjs — 第 220 轮 461 自动进食道具选择持久化探针。
// 用法：TABLE=hot PORT=9131 WORLD_FILE=/workspace/.tmp/r220/w.json node tools/check-zidongjinshi.mjs
// 覆盖：ShopData type=4 合法候选落库回 0 + 新连接重登 S2C_4 回显新选择（不丢）+ 非法/等级不足/未知 id 回 -1 零值非空帧。
import WebSocket from 'ws';
import protobuf from 'protobufjs';
import { readFileSync } from 'node:fs';

const TABLE = process.env.TABLE === 'hot' ? 'hot' : 'old';
const DIR = TABLE === 'hot' ? 'proto/hot/' : 'proto/';
const PORT = Number(process.env.PORT ?? 9100);
const HOST = process.env.HOST ?? '127.0.0.1';
const WORLD = process.env.WORLD_FILE ?? 'server/data/world.json';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const root = protobuf.loadSync(DIR + 'gamepb.proto');
const msgmap = JSON.parse(readFileSync(DIR + 'msgmap.json', 'utf8'));
if (msgmap.req['461'] !== 'IdMsg' || msgmap.resp['461'] !== 'IdMsg') {
  console.log('ZIDONGJINSHI_E2E SKIP table=' + TABLE + ' reason=msgmap 461 非 IdMsg'); process.exit(0);
}
const base = JSON.parse(readFileSync(WORLD, 'utf8'));
const ME = base.players.find((p) => p.accountId === 'test1');
if (!ME) { console.log('FAIL zidongjinshi-e2e (missing test1 in ' + WORLD + ')'); process.exit(1); }

const frame = (id, uuid, body) => {
  const b = Buffer.alloc(8 + body.length);
  b.writeInt16LE(body.length + 6, 0); b.writeInt16LE(3, 2); b.writeInt16LE(id, 4); b.writeInt16LE(uuid, 6);
  Buffer.from(body).copy(b, 8); return b;
};
const enc = (id, o) => {
  const n = msgmap.req[String(id)]; if (!n || o === null) return Buffer.alloc(0);
  const ty = root.lookupType(n); try { return Buffer.from(ty.encode(ty.fromObject(o)).finish()); } catch { return Buffer.alloc(0); }
};
const dec = (id, buf) => {
  const n = msgmap.resp[String(id)]; if (!n) return null;
  const ty = root.lookupType(n); try { return ty.toObject(ty.decode(buf), { longs: Number, defaults: false }); } catch { return null; }
};

let seqBase = 9500;
function connect() {
  const ws = new WebSocket('ws://' + HOST + ':' + PORT);
  const WATCH = new Set([4, 461]);
  const got = []; let seq = seqBase++;
  const opened = new Promise((res) => { ws.on('open', () => res(true)); ws.on('error', () => res(false)); });
  ws.on('message', (raw) => {
    const b = Buffer.from(raw); const id = b.readUInt16LE(6);
    if (!WATCH.has(id)) return;
    let d = null; try { d = b.length > 14 ? dec(id, b.subarray(14)) : null; } catch { d = null; }
    got.push({ id, uuid: b.readUInt16LE(8), code: b.readInt32LE(10), bytes: b.length, d });
  });
  return {
    ws, opened, frames: (id) => got.filter((x) => x.id === id),
    clear: () => { got.length = 0; },
    send: async (id, o, wait = 0) => { ws.send(frame(id, seq++, enc(id, o))); if (wait) await sleep(wait); },
    waitFor: async (id, ms = 3000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { const f = got.filter((x) => x.id === id); if (f.length) return f[f.length - 1]; await sleep(40); } return null; },
  };
}

let pass = 0, fail = 0;
const t = (name, cond, extra) => { if (cond) pass++; else { fail++; console.log('FAIL ' + name + (extra ? ' :: ' + extra : '')); } };
const saved = () => JSON.parse(readFileSync(WORLD, 'utf8')).players.find((p) => p.id === ME.id);

const doLogin = async (c) => {
  c.clear(); await c.send(1, { accId: 'test1' }, 50); await c.send(3, { str: ME.id }, 0);
  for (let b = 1; b <= 8; b++) await c.send(8, { it: b }, 0);
  const f = await c.waitFor(4, 4000); await sleep(150); return f;
};
const set461 = async (c, id) => { c.clear(); await c.send(461, { str: id }, 0); const f = await c.waitFor(461, 3000); await sleep(220); return f; };

/* ---------- ① 基线登录：缺省 I0050001（如存档已有选择则跳过缺省断言） ---------- */
let c = connect();
if (!await c.opened) { console.log('FAIL zidongjinshi-e2e (cannot connect)'); process.exit(1); }
const f0 = await doLogin(c);
t('首次登录 S2C_4 code=0', !!f0 && f0.code === 0, 'code=' + (f0 && f0.code));
const savedInit = String(saved()?.zidongjinshiId ?? '');
if (savedInit === '' || savedInit === 'I0050001') {
  t('S2C_4 zidongjinshiId 缺省 I0050001', String(f0?.d?.zidongjinshiId ?? '') === 'I0050001', 'got=' + String(f0?.d?.zidongjinshiId));
} else {
  t('S2C_4 zidongjinshiId 回显存档 ' + savedInit, String(f0?.d?.zidongjinshiId ?? '') === savedInit, 'got=' + String(f0?.d?.zidongjinshiId));
}

/* ---------- ② 合法选择 I0050003（buylv=0,20）落库并回 0 ---------- */
const ok = await set461(c, 'I0050003');
t('461 I0050003 回 code=0', !!ok && ok.code === 0, 'code=' + (ok && ok.code));
t('461 回显 str=I0050003', String(ok?.d?.str ?? '') === 'I0050003', JSON.stringify(ok?.d));
await sleep(300);
t('落盘 zidongjinshiId=I0050003', String(saved()?.zidongjinshiId ?? '') === 'I0050003', 'got=' + String(saved()?.zidongjinshiId));
c.ws.close();

/* ---------- ③ 全新连接重登不丢 ---------- */
c = connect();
if (!await c.opened) { console.log('FAIL zidongjinshi-e2e (reconnect failed)'); process.exit(1); }
const f2 = await doLogin(c);
t('新连接 S2C_4 zidongjinshiId=I0050003', String(f2?.d?.zidongjinshiId ?? '') === 'I0050003', 'got=' + String(f2?.d?.zidongjinshiId));

/* ---------- ④ 非法/未知/等级不足回 -1 零值非空帧 ---------- */
for (const [label, id] of [['未知 id','I9999999'], ['非 type4','I0030035'], ['等级不足','I0050007']]) {
  const r = await set461(c, id);
  t('461 ' + label + ' code=-1', !!r && r.code === -1, 'code=' + (r && r.code));
  t('461 ' + label + ' 零值非空帧 str=""', !!r && String(r.d?.str ?? '') === '', 'd=' + JSON.stringify(r?.d));
}
await sleep(300);
t('非法请求不改变落盘选择', String(saved()?.zidongjinshiId ?? '') === 'I0050003', 'got=' + String(saved()?.zidongjinshiId));

c.ws.close();
console.log('ZIDONGJINSHI_E2E ' + (fail ? 'FAIL' : 'OK') + ' table=' + TABLE + ' pass=' + pass + ' fail=' + fail);
process.exit(fail ? 1 : 0);