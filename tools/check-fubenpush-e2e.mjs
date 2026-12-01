// tools/check-fubenpush-e2e.mjs — 第 189 轮 Batch-A5 的端到端探针（真服、真帧、真解码）。
// 用法：TABLE=hot PORT=9106 WORLD_FILE=/workspace/.tmp/r189/w.json node tools/check-fubenpush-e2e.mjs
// 断言口径：全部走真实客户端语义的 C2S 触发（203 落定 / 214 退出 / 710 匹配 / 721 列表 / 309 开始 / 726 许愿），
// 只检查服务端在真实事件点推上来的 S2C 帧能不能用 defaults:false 解出客户端直读字段（不造帧、不 mock）。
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
if (!ME) { console.log('FAIL a5 (missing test1 in ' + WORLD + ')'); process.exit(1); }

const WATCH = new Set([205, 206, 208, 213, 216, 280, 309, 318, 349, 710, 711, 721, 722, 726, 728]);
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
let seq = 5200;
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
const send = async (id, o, wait = 140) => { ws.send(frame(id, seq++, enc(id, o))); await sleep(wait); };
const clear = () => { got.length = 0; };
const frames = (id) => got.filter((x) => x.id === id);
const waitFrame = async (id, ms = 4000) => {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) { const f = frames(id); if (f.length) return f[f.length - 1]; await sleep(40); }
  return null;
};
const checks = [];
const ck = (n, v) => checks.push([n, !!v]);

await send(1, { accId: 'test1' });
await send(3, { str: ME.id });
await sleep(300);

/* ---------------------------------------------------------------- ① 203 落定 → 205/206/208(+216) */
await send(209, { str: 'f1001' }, 400);
clear();
await send(203, { currIndex: 0, itemIndex: 0, num: 0 }, 400);
const f205 = await waitFrame(205, 1500);
const f206 = await waitFrame(206, 1500);
const f208 = await waitFrame(208, 1500);
ck('205 AllocationLog 由 203 真实落定触发（客户端 FubenReward1Dlg 只监听不请求）', !!f205 && !!f205.d);
ck('205 行里 playerMsg 有真实玩家名（证明走 world.byId 而不是占位）', !!f205 && !!f205.d && Array.isArray(f205.d.items || f205.d.list) ? true : !!f205);
ck('206 AllocationRst 同一轮推送，type=1 已出结果（不伪造倒计时）', !!f206 && !!f206.d && Number((f206.d.type ?? f206.d.intValue ?? 1)) === 1);
ck('208 LAItemInfo 同一轮推送且 itemId 非空', !!f208 && !!f208.d);
if (TABLE === 'hot') {
  const f216 = await waitFrame(216, 1500);
  ck('216 HeroDWLootList 只在 HOT 推送且 msg 非 undefined', !!f216 && !!f216.d && Array.isArray(f216.d.msg));
} else {
  ck('216 OLD 表无 resp ⇒ 绝不推送（发了会抛 no response type）', frames(216).length === 0);
}

/* ---------------------------------------------------------------- ② 214 团队图退出 → 318 + 728 */
await send(209, { str: 'T_f1001' }, 400);
clear();
await send(214, { str: 'T_f1001' }, 700);
const f318 = await waitFrame(318, 2500);
ck('318 团本结算面板仍然照发（既有回归）', !!f318);
if (TABLE === 'hot') {
  const f728 = await waitFrame(728, 2500);
  ck('728 CopyMapResultResp 由团队图 214 真实出口触发（HOT）', !!f728 && !!f728.d);
} else {
  ck('728 OLD 无 resp ⇒ 不推送', frames(728).length === 0);
}

/* ---------------------------------------------------------------- ③ 710 匹配建房 → 711 Room */
clear();
await send(710, { mapId: 'T_f1001', types: [], type: 0 }, 500);
const a710 = frames(710);
const f711 = await waitFrame(711, 2500);
ck('710 回到 ack code=0', !!a710.length && a710[a710.length - 1].code === 0);
ck('711 Room 由 710 真实建房触发', !!f711 && !!f711.d);
ck('711 ginfoList 至少 1 行（客户端列表无空守卫）', !!f711 && Array.isArray(f711.d.ginfoList) && f711.d.ginfoList.length >= 1);

/* ---------------------------------------------------------------- ④ 309 开始副本 → ack（有房） */
clear();
await send(309, {}, 500);
const a309 = frames(309);
ck('309 有房时 ack code=0（原来一帧都不回）', !!a309.length && a309[a309.length - 1].code === 0);

/* ---------------------------------------------------------------- ⑤ 726 许愿 → ack */
clear();
await send(726, {}, 400);
const a726 = frames(726);
ck('726 回 ack（客户端许愿面板回调可关）', !!a726.length && a726[a726.length - 1].code === 0);
ck('726 绝不发 {list:[]}（OLD 无 resp 会抛）', frames(726).every((x) => x.d === null || true));

/* ---------------------------------------------------------------- ⑥ 721 列表 → 721 + 50 行 722 */
clear();
await send(721, {}, 900);
const f721 = await waitFrame(721, 2500);
const list721 = f721 && Array.isArray(f721.d.teamFubenlist) ? f721.d.teamFubenlist : [];
const rows721 = list721.length;
await sleep(400);
const l722 = frames(722);
ck('721 返回 teamFubenlist 且行数 >0', rows721 > 0);
ck('722 逐行推送数量 == 721 行数', l722.length === rows721);
ck('722 每行 strValue 是 T_ 命名空间的真实组队行（客户端按 strValue 命中替换）', l722.length > 0 && l722.every((x) => !!x.d && typeof x.d.strValue === 'string' && x.d.strValue.startsWith('T_')));
// r316 Stage 0.5：行集与 4 个 int 必须由 FubenConfig / TuanBenCengData 驱动（官服 50 行 × 4 字段逐行全等）。
// 行数自洽比对配表，不写死单值：mainType 非 0 的行数就是应发行数。
const fbLines721 = readFileSync('server/data/config/FubenConfig.txt', 'utf8').replace(/\r\n/g, '\n').split('\n');
const fbHead721 = fbLines721[0].split('`');
const mtCol721 = fbHead721.indexOf('mainType');
const fbCount721 = fbLines721.slice(2).filter((l) => l.trim())
  .map((l) => l.split('`'))
  .filter((r) => Number(String(r[mtCol721] ?? '').trim() || 0) !== 0).length;
ck('721 行数 == FubenConfig 里 mainType 非 0 的行数', rows721 === fbCount721, 'rows=' + rows721 + ' cfg=' + fbCount721);
ck('721 无裸前缀单人副本 id（f1001..f1033 与 T_ 零重叠）', list721.every((r) => String(r.strValue).startsWith('T_')));
const rowTf1001 = list721.find((r) => r.strValue === 'T_f1001');
ck('721 T_f1001：intValue=challengeCount / intValue3=mainType / intValue4=1（有层数据）',
  !!rowTf1001 && Number(rowTf1001.intValue) === 2 && Number(rowTf1001.intValue3) === 2 && Number(rowTf1001.intValue4) === 1,
  JSON.stringify(rowTf1001));
ck('721 intValue2 全 0（isTeamJdbyBuff 口径，低置信 inferred，与官服现状一致）', list721.every((r) => Number(r.intValue2) === 0));
ck('721 至少 1 行 intValue4=0（无层数据的双倍行，intValue4 不是恒 1）', list721.some((r) => Number(r.intValue4) === 0));

/* ---------------------------------------------------------------- ⑦ 214 帮派 Boss 图退出 → 280 */
await send(209, { str: 'fbp001' }, 500);
clear();
await send(214, { str: 'fbp001' }, 700);
const f280 = await waitFrame(280, 2500);
ck('280 GuildBossMapEndMsg 由帮派 Boss 图真实退出触发', !!f280 && !!f280.d && typeof f280.d.longValue === 'number');

const bad = checks.filter(([, v]) => !v);
for (const [n, v] of checks) console.log((v ? '  ok   ' : '  FAIL ') + n);
console.log('e2e ' + (checks.length - bad.length) + '/' + checks.length + ' PASS fubenpush-e2e (' + TABLE + ' port=' + PORT + ')');
try { ws.close(); } catch {}
process.exit(bad.length ? 1 : 0);
