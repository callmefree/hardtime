// tools/check-shengwang-e2e.mjs — 第 193 轮 225 声望模型的端到端探针（真服、真帧、真解码）。
// 用法：TABLE=hot PORT=9106 WORLD_FILE=/workspace/.tmp/r193/w-sw-hot.json node tools/check-shengwang-e2e.mjs
// 覆盖：登录 S2C_4.shengWangLv 12 行；GM swAdd 加点推 S2C_11 + 升级推 S2C_225；重登持久化；非法 type 不推帧。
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
const world = JSON.parse(readFileSync(WORLD, 'utf8'));
const ME = world.players.find((p) => p.accountId === 'test1');
if (!ME) { console.log('FAIL shengwang (missing test1 in ' + WORLD + ')'); process.exit(1); }

const WATCH = new Set([3, 4, 9, 11, 225]);
const frame = (id, uuid, body) => {
  const b = Buffer.alloc(8 + body.length);
  b.writeInt16LE(body.length + 6, 0); b.writeInt16LE(3, 2); b.writeInt16LE(id, 4); b.writeInt16LE(uuid, 6);
  Buffer.from(body).copy(b, 8); return b;
};
const enc = (id, o) => {
  const n = msgmap.req[String(id)];
  if (!n || o === null) return Buffer.alloc(0);
  const ty = root.lookupType(n);
  try { return Buffer.from(ty.encode(ty.fromObject(o)).finish()); } catch { return Buffer.alloc(0); }
};
const dec = (id, buf) => {
  const n = msgmap.resp[String(id)];
  if (!n) return null;
  const ty = root.lookupType(n);
  try { return ty.toObject(ty.decode(buf), { longs: Number, defaults: false }); } catch { return null; }
};

function newClient() {
  const ws = new WebSocket('ws://' + HOST + ':' + PORT);
  const got = [];
  let seq = 9300;
  let openResolve;
  const opened = new Promise((r) => { openResolve = r; });
  ws.on('open', () => openResolve());
  ws.on('error', () => openResolve());
  ws.on('message', (raw) => {
    const b = Buffer.from(raw); const id = b.readUInt16LE(6);
    if (!WATCH.has(id)) return;
    let d = null; try { d = b.length > 14 ? dec(id, b.subarray(14)) : null; } catch { d = null; }
    got.push({ id, code: b.readInt32LE(10), d });
  });
  const send = async (id, o, wait = 250) => { ws.send(frame(id, seq++, enc(id, o))); await sleep(wait); };
  const clear = () => { got.length = 0; };
  const frames = (id) => got.filter((x) => x.id === id);
  const waitFor = async (id, ms = 3000) => {
    const t0 = Date.now();
    while (Date.now() - t0 < ms) { const f = frames(id); if (f.length) return f[f.length - 1]; await sleep(40); }
    return null;
  };
  return { ws, got, send, clear, frames, waitFor, opened, close: () => ws.close() };
}

async function login(c) {
  await c.send(1, { accId: 'test1' });
  await c.send(3, { str: ME.id }, 800);
}

const swRow = (f, type) => ((f && f.d && f.d.shengWangLv) || []).find((x) => Number(x.it1) === type) || null;
const attrOf = (f, type) => ((f && f.d && f.d.attrs) || []).find((x) => Number(x.key) === type) || null;

let pass = 0, fail = 0;
const t = (name, cond, extra) => { if (cond) pass++; else { fail++; console.log('FAIL ' + name + (extra ? ' :: ' + extra : '')); } };

const c1 = newClient();
await c1.opened;
await login(c1);

// ① 登录载荷：12 行，类型与 ShengWangData 一致，等级 1..5
const f4a = c1.frames(4).slice(-1)[0];
const lvRows = (f4a && f4a.d && f4a.d.shengWangLv) || [];
t('登录回 S2C_4', !!f4a, 'frames=' + c1.frames(4).length);
t('shengWangLv 恰好 12 行', lvRows.length === 12, 'n=' + lvRows.length + ' rows=' + JSON.stringify(lvRows));
const at4a = attrOf(c1.frames(3).slice(-1)[0], 10011);
t('登录 S2C_3 attrs 带 10011 数值', !!at4a && Number.isFinite(Number(at4a.value)) && Number(at4a.value) >= 0, 'attr=' + JSON.stringify(at4a));
t('每行 it1 是真实 type', [10011, 10012, 10013, 10014, 10015, 10018, 10019, 10020, 10054, 10055, 10056, 10057].every((x) => !!swRow(f4a, x)));
t('每行 it2 在 1..5', lvRows.every((r) => Number(r.it2) >= 1 && Number(r.it2) <= 5), 'rows=' + JSON.stringify(lvRows));

// ② 重置 → 加点 100：S2C_11 带 100，S2C_225 升 lv2
c1.clear();
await c1.send(9, { str: 'swReset' }, 300);
c1.clear();
await c1.send(9, { str: 'swAdd,10011,100' }, 500);
const ack1 = c1.frames(9).slice(-1)[0];
const at1 = attrOf(c1.frames(11).slice(-1)[0], 10011);
const lv1 = c1.frames(225).slice(-1)[0];
t('GM swAdd ack code=0', !!ack1 && ack1.code === 0, 'code=' + (ack1 && ack1.code));
t('swAdd 后 S2C_11 带 10011=100', !!at1 && String(at1.value) === '100', 'attr=' + JSON.stringify(at1));
t('swAdd 后 S2C_225 升 lv2', !!lv1 && Number(lv1.d && lv1.d.it1) === 10011 && Number(lv1.d && lv1.d.it2) === 2, 'frame=' + JSON.stringify(lv1 && lv1.d));

// ③ 再加 20000 点（另一类型）：S2C_225 升 lv5
c1.clear();
await c1.send(9, { str: 'swAdd,10012,20000' }, 500);
const at2 = attrOf(c1.frames(11).slice(-1)[0], 10012);
const lv2 = c1.frames(225).slice(-1)[0];
t('第二类型 S2C_11 带 20000', !!at2 && String(at2.value) === '20000', 'attr=' + JSON.stringify(at2));
t('第二类型 S2C_225 升 lv5', !!lv2 && Number(lv2.d && lv2.d.it1) === 10012 && Number(lv2.d && lv2.d.it2) === 5, 'frame=' + JSON.stringify(lv2 && lv2.d));

// ④ 非法 type：ack 仍 0，但不推 11/225
c1.clear();
await c1.send(9, { str: 'swAdd,99999,100' }, 500);
t('非法 type 不推 S2C_11', c1.frames(11).length === 0, 'n=' + c1.frames(11).length);
t('非法 type 不推 S2C_225', c1.frames(225).length === 0, 'n=' + c1.frames(225).length);
c1.close();
await sleep(200);

// ⑤ 重登：登录载荷仍带 10011=2 / 10012=5（证明 store 持久化）
const c2 = newClient();
await c2.opened;
await login(c2);
const f4b = c2.frames(4).slice(-1)[0];
const r11 = swRow(f4b, 10011);
const r12 = swRow(f4b, 10012);
const b11 = attrOf(c2.frames(3).slice(-1)[0], 10011);
const b12 = attrOf(c2.frames(3).slice(-1)[0], 10012);
t('重登 S2C_3 attrs 10011=100', !!b11 && String(b11.value) === '100', 'attr=' + JSON.stringify(b11));
t('重登 S2C_3 attrs 10012=20000', !!b12 && String(b12.value) === '20000', 'attr=' + JSON.stringify(b12));
t('重登 10011 仍 lv2', !!r11 && Number(r11.it2) === 2, 'row=' + JSON.stringify(r11));
t('重登 10012 仍 lv5', !!r12 && Number(r12.it2) === 5, 'row=' + JSON.stringify(r12));
c2.close();

console.log((fail ? 'FAIL' : 'PASS') + ' ' + pass + '/' + (pass + fail) + ' shengwang-e2e[' + TABLE + ']');
process.exit(fail ? 1 : 0);
