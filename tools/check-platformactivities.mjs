// tools/check-platformactivities.mjs - 第 109 轮 ActManager 平台活动族 773/777/824/828 验证（只读、可复跑）
// 用法：
//   node tools/check-platformactivities.mjs --unit                          纯逻辑单测（无需服务）
//   TABLE=hot PORT=9106 WORLD_FILE=/workspace/.tmp/.../world.json node tools/check-platformactivities.mjs
// 客户端消费者：client-hot/ActManager.ts（addEvent 773/777/824/828 落缓存并派发 UPDATE）
//   773  -> WXActivitiesResp{clubReward[],inviteReward[],invitePlayerLevelReward[]} 状态 0 / 进度 0
//   777  -> Int3Msg{it1,it2,it3} 状态哨兵默认 0
//   824  -> ZFBActivitiesResp{三个 Int2Msg 状态, clubReward[], systemOpen:1}
//   828  -> IntMsg{it=1}（it==0 才点亮 PC 红点，故回 1 灭红点）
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
  const { wxActivitiesPayload, dxActivitiesPayload, alipayActivitiesPayload, alipayPcRewardPayload } = await import('../server/src/modules/activity/platformactivities.ts');
  const checks = [];
  const ck = (n, c) => checks.push([n, !!c]);
  const wx = wxActivitiesPayload();
  const nonempty = (arr) => arr.length > 0 && arr.every((x) => x.id !== undefined && x.status === 0 && Array.isArray(x.list) && x.list.length > 0 && x.list.every((y) => Number.isInteger(y.it1) && Number.isInteger(y.it2)));
  ck('773 clubReward 非空且字段齐', nonempty(wx.clubReward));
  ck('773 inviteReward 非空且字段齐', nonempty(wx.inviteReward));
  ck('773 invitePlayerLevelReward 非空且字段齐', nonempty(wx.invitePlayerLevelReward));
  ck('773 joinClubRewardStatus!=1 红点灭', wx.joinClubRewardStatus !== 1);
  ck('773 wxPublicRewardStatus!=1 红点灭', wx.wxPublicRewardStatus !== 1);
  ck('773 inviteCode 非空', String(wx.inviteCode ?? '') !== '');
  const dx = dxActivitiesPayload();
  ck('777 it1/it2/it3 齐', Number.isInteger(dx.it1) && Number.isInteger(dx.it2) && Number.isInteger(dx.it3));
  const ali = alipayActivitiesPayload();
  ck('824 clubReward 非空且字段齐', nonempty(ali.clubReward));
  ck('824 joinClubRewardStatus.it1!=1 红点灭', ali.joinClubRewardStatus.it1 !== 1);
  ck('824 三个状态 Int2Msg 字段齐', ['sheshouRewardStatus','fufangRewardStatus','joinClubRewardStatus'].every((k) => Number.isInteger(ali[k].it1) && Number.isInteger(ali[k].it2)));
  ck('824 systemOpen=1', ali.systemOpen === 1);
  const pc = alipayPcRewardPayload();
  ck('828 it!=0 红点灭', pc.it !== 0);
  ck('828 it 为整数', Number.isInteger(pc.it));
  const pass = checks.filter(([, v]) => v).length;
  for (const [n, v] of checks) console.log((v ? '  ok ' : 'FAIL ') + n);
  console.log('unit ' + pass + '/' + checks.length);
  console.log(pass === checks.length ? 'PASS platformactivities-unit' : 'FAIL platformactivities-unit');
  process.exit(pass === checks.length ? 0 : 1);
}

// ---- 端到端 ----
const root = protobuf.loadSync(DIR + 'gamepb.proto');
const msgmap = JSON.parse(readFileSync(DIR + 'msgmap.json', 'utf8'));
const world = JSON.parse(readFileSync(WORLD, 'utf8'));
const hero = world.players.find((p) => p.accountId === 'test1');
if (!hero) { console.log('FAIL platformactivities (missing test1 in ' + WORLD + ')'); process.exit(1); }

const frame = (id, uuid, body) => {
  const b = Buffer.alloc(8 + body.length);
  b.writeInt16LE(body.length + 6, 0); b.writeInt16LE(3, 2); b.writeInt16LE(id, 4); b.writeInt16LE(uuid, 6);
  Buffer.from(body).copy(b, 8); return b;
};
const enc = (id, o) => { const n = msgmap.req[String(id)]; if (!n || o === null) return Buffer.alloc(0); const t = root.lookupType(n); return Buffer.from(t.encode(t.fromObject(o)).finish()); };
const dec = (id, buf) => { const n = msgmap.resp[String(id)]; if (!n) return null; const t = root.lookupType(n); return t.toObject(t.decode(buf), { longs: Number, defaults: false }); };
const WATCH = new Set([773, 777, 824, 828]);
function client() {
  const ws = new WebSocket('ws://' + HOST + ':' + PORT);
  let seq = 900; let netError = false;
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
if (a.netError()) { console.log('FAIL platformactivities (ws connect error ' + HOST + ':' + PORT + ')'); process.exit(1); }
const checks = [];
const ck = (n, v) => checks.push([n, !!v]);

await a.send(1, { accId: 'test1' });
await a.send(3, { str: hero.id });
await waitF(() => a.got.length > 0);
await sleep(150);

// 773 微信小游戏活动数据
a.clear(); await a.send(773, null);
const d773 = await waitF(() => resps(a, 773)[0]?.d);
ck('773 resp WXActivitiesResp', !!d773);
ck('773 clubReward 非空', (d773?.clubReward ?? []).length > 0);
ck('773 inviteReward 非空', (d773?.inviteReward ?? []).length > 0);
ck('773 invitePlayerLevelReward 非空', (d773?.invitePlayerLevelReward ?? []).length > 0);
ck('773 clubReward[].list 非空', (d773?.clubReward ?? []).length > 0 && (d773?.clubReward ?? []).every((x) => (x.list ?? []).length > 0));

// 777 安卓快应用活动数据
a.clear(); await a.send(777, null);
const d777 = await waitF(() => resps(a, 777)[0]?.d);
ck('777 resp Int3Msg', !!d777 && Number.isInteger(d777.it1) && Number.isInteger(d777.it2) && Number.isInteger(d777.it3));

// 824 支付宝小游戏活动数据
a.clear(); await a.send(824, null);
const d824 = await waitF(() => resps(a, 824)[0]?.d);
ck('824 resp ZFBActivitiesResp', !!d824);
ck('824 clubReward 非空', (d824?.clubReward ?? []).length > 0);
ck('824 三个状态字段齐', !!d824 && ['sheshouRewardStatus','fufangRewardStatus','joinClubRewardStatus'].every((k) => d824[k] && Number.isInteger(d824[k].it1) && Number.isInteger(d824[k].it2)));
ck('824 systemOpen=1', d824?.systemOpen === 1);

// 828 支付宝 PC 奖励状态
a.clear(); await a.send(828, null);
const d828 = await waitF(() => resps(a, 828)[0]?.d);
ck('828 resp IntMsg', !!d828 && Number.isInteger(d828.it));
ck('828 it!=0 红点灭', d828?.it !== 0);

const pass = checks.filter(([, v]) => v).length;
for (const [n, v] of checks) console.log((v ? '  ok ' : 'FAIL ') + n);
console.log('TABLE=' + TABLE + ' HOST=' + HOST + ':' + PORT + ' checks ' + pass + '/' + checks.length);
const ok = pass === checks.length && !a.netError();
console.log(ok ? 'PASS platformactivities' : 'FAIL platformactivities');
a.ws.close();
process.exit(ok ? 0 : 1);
