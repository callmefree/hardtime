// tools/check-springprize.mjs - 第 113 轮 春节转盘 SpringPrizeDrawDlg 族 738/740/741/742 验证（只读、可复跑）
// 用法：
//   node tools/check-springprize.mjs --unit                              纯逻辑单测（无需服务）
//   TABLE=hot PORT=9106 WORLD_FILE=/workspace/.tmp/.../world.json node tools/check-springprize.mjs
// 客户端消费者：client-hot/SpringPrizeDrawDlg.ts（738/741 S2C addEvent；740/742 sendMsgCallBack 回包回调）
//   738 prize.list 必须 >=1 行、bigRewardId="" 走加奖项态；742 必须回 IdMsg.str。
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

// ---- 纯逻辑单测 ----
if (UNIT) {
  const { zhuanPanPayload, prizeIdPayload, zhuanPanResetPayload } = await import('../server/src/modules/activity/springprize.ts');
  const checks = [];
  const ck = (n, c) => checks.push([n, !!c]);
  const p = zhuanPanPayload();
  ck('prize 结构存在', !!p.prize && Array.isArray(p.prize.list));
  ck('prize.list 非空', p.prize.list.length >= 1);
  ck('prize.list pos 为整数', p.prize.list.every((x) => Number.isInteger(x.intValue)));
  ck('prize.list strValue 空（未开奖）', p.prize.list.every((x) => String(x.strValue ?? '') === ''));
  ck('bigRewardId 空串', p.bigRewardId === '');
  ck('curLun 正整数', Number.isInteger(p.curLun) && p.curLun >= 1);
  ck('hdEndTime 字符串', typeof p.hdEndTime === 'string' && p.hdEndTime !== '');
  ck('prize.hdEndTime 同值', p.prize.hdEndTime === p.hdEndTime);
  ck('740 IdMsg.str 字段', typeof prizeIdPayload({ str: 'x' }).str === 'string');
  ck('742 IdMsg.str 回空串', prizeIdPayload({ it: 1 }).str === '');
  ck('741 IntMsg.it=0', zhuanPanResetPayload().it === 0);
  ck('prize.list 行数=盘面配置', p.prize.list.length >= 1 && p.prize.list.length <= 81);
  const pass = checks.filter(([, v]) => v).length;
  for (const [n, v] of checks) console.log((v ? '  ok ' : 'FAIL ') + n);
  console.log('unit ' + pass + '/' + checks.length);
  console.log(pass === checks.length ? 'PASS springprize-unit' : 'FAIL springprize-unit');
  process.exit(pass === checks.length ? 0 : 1);
}

// ---- 端到端 ----
const root = protobuf.loadSync(DIR + 'gamepb.proto');
const msgmap = JSON.parse(readFileSync(DIR + 'msgmap.json', 'utf8'));
const world = JSON.parse(readFileSync(WORLD, 'utf8'));
const hero = world.players.find((p) => p.accountId === 'test1');
if (!hero) { console.log('FAIL springprize (missing test1 in ' + WORLD + ')'); process.exit(1); }

const frame = (id, uuid, body) => {
  const b = Buffer.alloc(8 + body.length);
  b.writeInt16LE(body.length + 6, 0); b.writeInt16LE(3, 2); b.writeInt16LE(id, 4); b.writeInt16LE(uuid, 6);
  Buffer.from(body).copy(b, 8); return b;
};
const enc = (id, o) => { const n = msgmap.req[String(id)]; if (!n || o === null) return Buffer.alloc(0); const t = root.lookupType(n); return Buffer.from(t.encode(t.fromObject(o)).finish()); };
const dec = (id, buf) => { const n = msgmap.resp[String(id)]; if (!n) return null; const t = root.lookupType(n); return t.toObject(t.decode(buf), { longs: Number, defaults: false }); };
const WATCH = new Set([738, 740, 741, 742]);
function client() {
  const ws = new WebSocket('ws://' + HOST + ':' + PORT);
  let seq = 930; let netError = false;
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
  const send = async (id, o) => { ws.send(frame(id, seq++, enc(id, o))); };
  const clear = () => { got.length = 0; };
  return { ws, send, clear, got, opened, netError: () => netError };
}
const waitF = async (fn, ms = 3000) => {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) { const r = fn(); if (r) return r; await sleep(40); }
  return null;
};
const resps = (c, id) => c.got.filter((f) => f.id === id && f.uuid !== 0 && f.code === 0);

const a = client();
await a.opened;
if (a.netError()) { console.log('FAIL springprize (ws connect error ' + HOST + ':' + PORT + ')'); process.exit(1); }
const checks = [];
const ck = (n, v) => checks.push([n, !!v]);

await a.send(1, { accId: 'test1' });
await a.send(3, { str: hero.id });
await waitF(() => a.got.length > 0);
await sleep(150);

// 738 面板刷新（bodyless）-> ZhuanPanInfo
a.clear(); await a.send(738, null);
const d738 = await waitF(() => resps(a, 738)[0]?.d);
ck('738 resp ZhuanPanInfo', !!d738 && Number.isInteger(d738.curLun));
ck('738 prize.list 非空', (d738?.prize?.list ?? []).length >= 1);
ck('738 prize.list strValue 空', (d738?.prize?.list ?? []).every((x) => String(x.strValue ?? '') === ''));
ck('738 bigRewardId 空串', d738?.bigRewardId === '');
ck('738 hdEndTime 非空', typeof d738?.hdEndTime === 'string' && d738.hdEndTime !== '');

// 740 换大奖 IdMsg{str} -> IdMsg
a.clear(); await a.send(740, { str: '1' });
const d740 = await waitF(() => resps(a, 740)[0]?.d);
ck('740 resp IdMsg', !!d740 && typeof d740.str === 'string');

// 741 重置（bodyless）-> IntMsg{it}
a.clear(); await a.send(741, null);
const d741 = await waitF(() => resps(a, 741)[0]?.d);
ck('741 resp IntMsg.it=0', !!d741 && d741.it === 0);

// 742 抽奖 IntMsg{it} -> IdMsg{str}
a.clear(); await a.send(742, { it: 1 });
const d742 = await waitF(() => resps(a, 742)[0]?.d);
ck('742 resp IdMsg.str 存在', !!d742 && typeof d742.str === 'string');
ck('742 str 空（getData 守卫）', d742?.str === '');

const pass = checks.filter(([, v]) => v).length;
for (const [n, v] of checks) console.log((v ? '  ok ' : 'FAIL ') + n);
console.log('TABLE=' + TABLE + ' HOST=' + HOST + ':' + PORT + ' checks ' + pass + '/' + checks.length);
const ok = pass === checks.length && !a.netError();
console.log(ok ? 'PASS springprize' : 'FAIL springprize');
a.ws.close();
process.exit(ok ? 0 : 1);
