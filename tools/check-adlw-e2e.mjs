// tools/check-adlw-e2e.mjs — 广告福利白送 + GM 发钱的端到端探针（真服、真帧、真解码）。
// 用法：TABLE=hot PORT=9106 WORLD_FILE=/workspace/.tmp/r190/w-ad-hot.json node tools/check-adlw-e2e.mjs
// 口径：
//   ① C2S_495 → S2C_495{list[{strValue,intValue}]}，剩余次数可读；
//   ② C2S_497{str:广告位} → code 0 + 货币进账（S2C_15），重复领到上限后回 code -1；
//   ③ C2S_9{str:'addItem,10002,N'} / 'addDiamond,N' → 钻石（money，attrs key 10002）按 N 递增；
//   ④ C2S_9{str:'adReset'} → 台账清空，495 的剩余次数回到上限。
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
if (!ME) { console.log('FAIL adlw (missing test1 in ' + WORLD + ')'); process.exit(1); }

const WATCH = new Set([4, 9, 15, 495, 497]);
// 货币键：money(钻石) 走 attrs key 10001，gold(绑钻) 走 attrs key 10004（见 index.ts 的 grantFwItem）。
const KEY_MONEY = 10001;
const KEY_GOLD = 10004;
const frame = (id, uuid, body) => {
  const b = Buffer.alloc(8 + body.length);
  b.writeInt16LE(body.length + 6, 0); b.writeInt16LE(3, 2); b.writeInt16LE(id, 4); b.writeInt16LE(uuid, 6);
  Buffer.from(body).copy(b, 8); return b;
};
const enc = (id, o) => {
  const n = msgmap.req[String(id)];
  if (!n || o === null) return Buffer.alloc(0);
  const t = root.lookupType(n);
  try { return Buffer.from(t.encode(t.fromObject(o)).finish()); } catch { return Buffer.alloc(0); }
};
const dec = (id, buf) => {
  const n = msgmap.resp[String(id)];
  if (!n) return null;
  const t = root.lookupType(n);
  try { return t.toObject(t.decode(buf), { longs: Number, defaults: false }); } catch { return null; }
};

const ws = new WebSocket('ws://' + HOST + ':' + PORT);
let seq = 6100;
const got = [];
let resolveOpen; const opened = new Promise((r) => { resolveOpen = r; });
ws.on('open', () => resolveOpen());
ws.on('error', () => resolveOpen());
ws.on('message', (raw) => {
  const b = Buffer.from(raw); const id = b.readUInt16LE(6);
  if (!WATCH.has(id)) return;
  let d = null; try { d = b.length > 14 ? dec(id, b.subarray(14)) : null; } catch { d = null; }
  got.push({ id, code: b.readInt32LE(10), d });
});
await opened;
const send = async (id, o, wait = 200) => { ws.send(frame(id, seq++, enc(id, o))); await sleep(wait); };
const clear = () => { got.length = 0; };
const frames = (id) => got.filter((x) => x.id === id);
const waitFor = async (id, ms = 3000) => {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) { const f = frames(id); if (f.length) return f[f.length - 1]; await sleep(40); }
  return null;
};

let pass = 0, fail = 0;
const t = (name, cond, extra) => { if (cond) pass++; else { fail++; console.log('FAIL ' + name + (extra ? ' :: ' + extra : '')); } };

await send(1, { accId: 'test1' });
await send(3, { str: ME.id });
await sleep(300);

// ① 495 广告数据
clear();
await send(495, null);
const f495 = await waitFor(495);
t('495 有回包', !!f495, 'no S2C_495');
t('495 code=0', f495 && f495.code === 0);
const list = (f495 && f495.d && f495.d.list) || [];
t('495 list 非空', list.length > 0, 'len=' + list.length);
t('495 行含 GGFL 前缀', list.every((x) => /^GGFL\d+$/.test(String(x.strValue))));
t('495 行含剩余次数', list.every((x) => Number.isFinite(Number(x.intValue)) && Number(x.intValue) >= 0));
const leftOf = (id) => {
  const row = list.find((x) => String(x.strValue) === id);
  return row ? Number(row.intValue) : -1;
};
const firstId = 'GGFL10001';
const left0 = leftOf(firstId);
t('495 首档可读', left0 >= 0, 'left=' + left0);

// ④ 先清台账，保证本探针从满次数开始（与夹具旧数据无关）
await send(9, { str: 'adReset' });
clear();
await send(495, null);
const f495b = await waitFor(495);
const listB = (f495b && f495b.d && f495b.d.list) || [];
const times0 = Number((listB.find((x) => String(x.strValue) === firstId) || {}).intValue);
t('重置后首档=上限', times0 >= 1, 'left=' + times0);

// ② 领一次广告奖励，货币必须进账
clear();
await send(497, { str: firstId });
const ack497 = frames(497).slice(-1)[0];
t('497 有回包', !!ack497);
t('497 code=0', ack497 && ack497.code === 0, 'code=' + (ack497 && ack497.code));
await sleep(150);
const goldFrame = frames(15).filter((f) => (f.d && f.d.attrs || []).some((a) => Number(a.key) === KEY_GOLD)).slice(-1)[0];
t('497 发绑钻(S2C_15 key=10004)', !!goldFrame, 'frames15=' + frames(15).length);
const goldVal = goldFrame ? Number((goldFrame.d.attrs.find((a) => Number(a.key) === KEY_GOLD) || {}).value) : NaN;
t('绑钻数值可解析', Number.isFinite(goldVal), 'v=' + goldVal);

// 495 剩余次数必须减 1
clear();
await send(495, null);
const f495c = await waitFor(495);
const left1 = Number((((f495c && f495c.d && f495c.d.list) || []).find((x) => String(x.strValue) === firstId) || {}).intValue);
t('领取后剩余 -1', left1 === Math.max(0, times0 - 1), 'before=' + times0 + ' after=' + left1);

// 再领一次：首档 times=1，应回 code -1
clear();
await send(497, { str: firstId });
const ack497b = frames(497).slice(-1)[0];
t('超上限回 code -1', ack497b && ack497b.code === -1, 'code=' + (ack497b && ack497b.code));

// ③ GM 发钱：addItem,10002,N 与 addDiamond,N 递增
clear();
await send(9, { str: 'addItem,10002,500' });
const gm1 = frames(15).filter((f) => (f.d && f.d.attrs || []).some((a) => Number(a.key) === KEY_MONEY)).slice(-1)[0];
const m1 = gm1 ? Number((gm1.d.attrs.find((a) => Number(a.key) === KEY_MONEY) || {}).value) : NaN;
t('GM addItem 生效', Number.isFinite(m1), 'money=' + m1);
clear();
await send(9, { str: 'addDiamond,300' });
const gm2 = frames(15).filter((f) => (f.d && f.d.attrs || []).some((a) => Number(a.key) === KEY_MONEY)).slice(-1)[0];
const m2 = gm2 ? Number((gm2.d.attrs.find((a) => Number(a.key) === KEY_MONEY) || {}).value) : NaN;
t('GM addDiamond +300', Number.isFinite(m2) && m2 === m1 + 300, m1 + ' -> ' + m2);
const ack9 = frames(9).slice(-1)[0];
t('GM 指令有 ack', !!ack9 && ack9.code === 0);

// ④ adReset 后剩余次数回到上限
clear();
await send(9, { str: 'adReset' });
clear();
await send(495, null);
const f495d = await waitFor(495);
const leftR = Number((((f495d && f495d.d && f495d.d.list) || []).find((x) => String(x.strValue) === firstId) || {}).intValue);
t('adReset 后回到上限', leftR === times0, 'reset=' + leftR + ' expect=' + times0);

const total = pass + fail;
console.log((fail === 0 ? 'PASS' : 'FAIL') + ' adlw-e2e[' + TABLE + '] ' + pass + '/' + total);
ws.close();
process.exit(fail === 0 ? 0 : 1);
