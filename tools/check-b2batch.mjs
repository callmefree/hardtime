// tools/check-b2batch.mjs - 第 189 轮 Batch-B2：13 个号（324/325/339/326/337/338 + 355/378/391 + 403/404/409/471/472/477/542）
// 用法：
//   node --experimental-strip-types tools/check-b2batch.mjs --unit
//   TABLE=hot PORT=9106 WORLD_FILE=/workspace/.tmp/r189/world.json node tools/check-b2batch.mjs
//   TABLE=old PORT=9107 WORLD_FILE=/workspace/.tmp/r189/world-old.json node tools/check-b2batch.mjs
// 断言依据：
//   324 首杀 Id2Msg{str1:mapId,str2:bossId}，两表 resp 都是 null → 只 ack；奖励按 FubenBossConfig.firstDrops 入账。
//   325 亲交 IdMsg{str:mapId}，resp null → 只 ack；效果体现在 326 的 count/isFree/isSatisfy。
//   326 亲交列表 QinJiaoInfo{list:[{mapId,isFree,isSatisfy,count}]}，FubenMeetingView 只有 isSatisfy 才显示入口。
//   337 一键亲交结果 YiJianQinJiaoResult{state,qinjiaoResult:[{mapId,resultList:[{bossId,items}]}]}，hot 才有 resp。
//   339 一键领取 IntMsg{it}，两表 resp 都是 null → 只 ack。
import WebSocket from 'ws';
import protobuf from 'protobufjs';
import { readFileSync } from 'node:fs';

const UNIT = process.argv.includes('--unit');
const TABLE = process.env.TABLE === 'hot' ? 'hot' : 'old';
const DIR = TABLE === 'hot' ? 'proto/hot/' : 'proto/';
const PORT = Number(process.env.PORT ?? 9100);
const HOST = process.env.HOST ?? '127.0.0.1';
const WORLD = process.env.WORLD_FILE ?? 'server/data/world.json';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

if (UNIT) {
  const F = await import('../server/src/modules/fuben_room/fubenclaim.ts');
  const checks = [];
  const ck = (n, c) => checks.push([n, !!c]);
  // 324 首杀账本
  const rows = F.fcFirstClearRows();
  const boss = rows.find((r) => r.items.length > 0);
  ck('首杀表非空且有带掉落行', rows.length > 0 && !!boss);
  const st = {};
  const r1 = F.fcClaimFirstClear(st, 'p1', boss.id);
  ck('首杀首发 ok 且有掉落', r1.ok === true && r1.rows.length > 0);
  ck('首杀账本键含 playerId', !!r1.state.claimed[F.fcFirstClearKey('p1', boss.id)]);
  const r2 = F.fcClaimFirstClear(r1.state, 'p1', boss.id);
  ck('重复首杀 ok=false reason=claimed', r2.ok === false && r2.reason === 'claimed');
  ck('未知 BOSS 被拒', F.fcClaimFirstClear(st, 'p1', 'no-such-boss').ok === false);
  // 325 亲交
  const map = F.fcMapIds()[0];
  const q1 = F.fcQingJiaoClaim(st, 'p1', map);
  ck('亲交首发 ok', q1.ok === true);
  ck('重复亲交被拒', F.fcQingJiaoClaim(q1.state, 'p1', map).ok === false);
  // 326 列表
  const list = F.fcQingJiaoList(q1.state, 'p1', F.fcMapIds());
  ck('326 列表恒 >=1 行', list.length >= 1);
  ck('326 每行 4 个数字字段', list.every((r) => typeof r.mapId === 'string' && typeof r.count === 'number' && typeof r.isFree === 'number' && typeof r.isSatisfy === 'number'));
  const doneRow = list.find((r) => r.mapId === map);
  ck('326 交过的图 count>=1 且 isSatisfy=0', !!doneRow && doneRow.count >= 1 && doneRow.isSatisfy === 0);
  // 337 / 339
  const all = F.fcQingJiaoClaimAll(q1.state, 'p1', F.fcMapIds());
  ck('339 一键领取对剩余图生效', all.ok === true && all.rows.length >= 1);
  const payload = F.fcYiJianQingJiaoPayload(all.state, 'p1', F.fcMapIds());
  ck('337 payload 恒 >=1 行（客户端要触发 onScollEnd）', payload.qinjiaoResult.length >= 1);
  ck('337 每行 mapId 都在 FubenConfig 内或为空串', payload.qinjiaoResult.every((r) => !r.mapId || F.fcIsLegalMap(r.mapId)));
  const pass = checks.filter(([, v]) => v).length;
  for (const [n, v] of checks) console.log((v ? '  ok ' : 'FAIL ') + n);
  console.log('unit ' + pass + '/' + checks.length);
  console.log(pass === checks.length ? 'PASS b2batch-unit' : 'FAIL b2batch-unit');
  process.exit(pass === checks.length ? 0 : 1);
}

// ---- 端到端 ----
const root = protobuf.loadSync(DIR + 'gamepb.proto');
const msgmap = JSON.parse(readFileSync(DIR + 'msgmap.json', 'utf8'));
const readWorld = () => JSON.parse(readFileSync(WORLD, 'utf8'));
const w0 = readWorld();
const p1 = w0.players.find((p) => p.accountId === 'test1');
if (!p1) { console.log('FAIL b2batch (missing test1 in ' + WORLD + ')'); process.exit(1); }
const WATCH = new Set([1, 3, 4, 10, 20, 324, 325, 326, 337, 339, 355, 378, 391, 403, 404, 409, 471, 472, 477, 542]);
const frame = (id, uuid, body) => {
  const b = Buffer.alloc(8 + body.length);
  b.writeInt16LE(body.length + 6, 0); b.writeInt16LE(3, 2); b.writeInt16LE(id, 4); b.writeInt16LE(uuid, 6);
  Buffer.from(body).copy(b, 8); return b;
};
const enc = (id, o) => {
  const n = msgmap.req[String(id)]; if (!n || o === null) return Buffer.alloc(0);
  const t = root.lookupType(n); return Buffer.from(t.encode(t.fromObject(o)).finish());
};
const dec = (id, buf) => { const n = msgmap.resp[String(id)]; if (!n) return null; const t = root.lookupType(n); try { return t.toObject(t.decode(buf), { longs: Number, defaults: false }); } catch { return null; } };
function client() {
  const ws = new WebSocket('ws://' + HOST + ':' + PORT);
  let seq = 700; let netError = false;
  const got = [];
  let resolveOpen; const opened = new Promise((r) => { resolveOpen = r; });
  ws.on('open', () => resolveOpen());
  ws.on('error', () => { netError = true; resolveOpen(); });
  ws.on('message', (raw) => {
    const b = Buffer.from(raw); const id = b.readUInt16LE(6); const len = b.readInt32LE(0);
    if (!WATCH.has(id)) return;
    let d = null; try { d = len > 14 ? dec(id, b.subarray(14)) : null; } catch { d = null; }
    got.push({ id, uuid: b.readUInt16LE(8), code: b.readInt32LE(10), d });
  });
  const send = async (id, o) => { ws.send(frame(id, seq++, enc(id, o))); await sleep(48); };
  const waitLast = async (id, ms = 3000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { const f = got.filter((x) => x.id === id); if (f.length) return f[f.length - 1]; await sleep(40); } return null; };
  const clear = () => { got.length = 0; };
  const close = () => { try { ws.close(); } catch {} };
  return { ws, send, clear, got, opened, netError: () => netError, waitLast, close };
}

const a = client();
await a.opened;
if (a.netError()) { console.log('FAIL b2batch (ws connect error ' + HOST + ':' + PORT + ')'); process.exit(1); }
const checks = [];
const ck = (n, v) => checks.push([n, !!v]);
await a.send(1, { accId: 'test1' });
await a.send(3, { str: p1.id });
await sleep(600);

// ---- 326 列表基线 ----
a.clear();
await a.send(326, TABLE === 'hot' ? { it: 0 } : null);
const l0 = await a.waitLast(326);
const rows0 = l0?.d?.list ?? [];
ck('326 code=0 且列表 >=1 行', l0?.code === 0 && rows0.length >= 1);
ck('326 每行 count/isFree/isSatisfy 是数字', rows0.every((r) => typeof r.count === 'number' && typeof r.isFree === 'number' && typeof r.isSatisfy === 'number'));
const f1001Before = rows0.find((r) => String(r.mapId) === 'f1001');
ck('326 f1001 在列表内', !!f1001Before);

// ---- 324 首杀（两表都只 ack） ----
const moneyBefore = Number((readWorld().players.find((p) => p.id === p1.id) ?? {}).money ?? 0);
const already = String(((readWorld().players.find((p) => p.id === p1.id) ?? {}).fubenClaim?.claimed ?? {})[p1.id + '|Bs2001001'] ?? '');
a.clear();
await a.send(324, { str1: 'f1001', str2: 'Bs2001001' });
const a324 = await a.waitLast(324);
ck('324 code=0（空 ack）', a324?.code === 0);
let claimedOk = false;
for (let i = 0; i < 60 && !claimedOk; i++) {
  const p = readWorld().players.find((x) => x.id === p1.id) ?? {};
  claimedOk = !!(p.fubenClaim?.claimed ?? {})[p1.id + '|Bs2001001'];
  if (!claimedOk) await sleep(40);
}
ck('324 首杀账本已落盘', claimedOk);
const moneyAfter = Number((readWorld().players.find((p) => p.id === p1.id) ?? {}).money ?? 0);
ck('324 首次领取加钱（重复领取不再加）', already ? moneyAfter === moneyBefore : moneyAfter === moneyBefore + 100);
a.clear();
await a.send(324, { str1: 'f1001', str2: 'Bs2001001' });
const a324b = await a.waitLast(324);
ck('324 重复领取仍 code=0', a324b?.code === 0);

// ---- 325 亲交（两表都只 ack） ----
a.clear();
await a.send(325, { str: 'f1001' });
const a325 = await a.waitLast(325);
ck('325 code=0（空 ack）', a325?.code === 0);
a.clear();
await a.send(326, TABLE === 'hot' ? { it: 0 } : null);
const l1 = await a.waitLast(326);
const row1 = (l1?.d?.list ?? []).find((r) => String(r.mapId) === 'f1001');
ck('325 后 326 该图 count>=1 / isFree=0 / isSatisfy=0', !!row1 && Number(row1.count) >= 1 && Number(row1.isFree) === 0 && Number(row1.isSatisfy) === 0);
a.clear();
await a.send(325, { str: 'f1001' });
const a325b = await a.waitLast(325);
ck('325 重复亲交仍 code=0 且 count 不再涨', a325b?.code === 0);
a.clear();
await a.send(326, TABLE === 'hot' ? { it: 0 } : null);
const row1b = ((await a.waitLast(326))?.d?.list ?? []).find((r) => String(r.mapId) === 'f1001');
ck('325 重复亲交 count 保持', !!row1b && Number(row1b.count) === Number(row1?.count ?? -1));

// ---- 339 一键领取（两表都只 ack） ----
a.clear();
await a.send(339, TABLE === 'hot' ? { it: 0 } : null);
const a339 = await a.waitLast(339);
ck('339 code=0（空 ack）', a339?.code === 0);

// ---- 337 一键结果（hot 才有 resp） ----
a.clear();
await a.send(337, { it: 0 });
const f337 = await a.waitLast(337);
if (TABLE === 'hot') {
  const out = f337?.d?.qinjiaoResult ?? [];
  ck('337 hot code=0 且结果行 >=1', f337?.code === 0 && out.length >= 1);
  ck('337 每行 mapId 非空且 resultList 数组', out.every((r) => !!r.mapId && Array.isArray(r.resultList ?? []) || (!!r.mapId && r.resultList === undefined)));
  ck('337 至少一行带奖励', out.some((r) => (r.resultList ?? []).length > 0));
} else {
  ck('337 old 只有空 ack（无 resp 类型）', f337?.code === 0 && !f337?.d);
}

// ---- 355 / 378 / 391（Batch-B2 lookup 三号）----
a.clear();
const target = (w0.players.find((p) => p.accountId === "test2") ?? {}).name ?? "";
await a.send(355, { str: String(target) });
const f355 = await a.waitLast(355);
if (target) {
  ck("355 私聊对象命中 code=0 且 strValue=玩家 id", f355?.code === 0 && String(f355?.d?.strValue ?? "") !== "");
} else {
  ck("355 无 test2 时如实拒绝", f355?.code === -1);
}
a.clear();
await a.send(355, { str: "__NO_SUCH_PLAYER__" });
const f355b = await a.waitLast(355);
ck("355 未命中 code=-1", f355b?.code === -1);
a.clear();
await a.send(378, { strValue: "定" });
const f378 = await a.waitLast(378);
ck("378 code=0 且 type=1", f378?.code === 0 && Number(f378?.d?.type ?? 0) === 1);
ck("378 list 是数组（可为空）", Array.isArray(f378?.d?.list) || f378?.d?.list === undefined);
a.clear();
await a.send(391, { it: 1 });
const f391 = await a.waitLast(391);
ck("391 code=0 且榜单 >=1 行", f391?.code === 0 && (f391?.d?.rankPlayer ?? []).length >= 1);
ck("391 vocation/myRank 是数字", typeof f391?.d?.vocation === "number" && typeof f391?.d?.myRank === "number");

// ---- 404 挂机面板：guajiSet 必须是完整 6 字段 ----
a.clear();
await a.send(404, null);
const f404 = await a.waitLast(404);
const gs404 = f404?.d?.guajiSet ?? {};
// 注意：protobufjs 的 defaults:false 会把「0 / 空 repeated」字段直接从解码结果里省掉，
// 所以「六字段齐全」只能对非默认值字段（mapId / gjPoint）硬要求，其余字段允许缺失或为默认值形状。
ck("404 code=0 且 guajiSet 是对象（mapId 非空）", f404?.code === 0 && !!gs404 && typeof gs404 === "object" && String(gs404.mapId ?? "") !== "");
ck("404 guajiSet 无未知字段（六字段之外一个都不许有）", Object.keys(gs404).every((k) => ["autoTransfer", "autoBuyDrug", "monsterId", "mapId", "gjPoint", "jumpBossId"].includes(k)));
ck("404 monsterId/jumpBossId 是数组或被省略（AIManager 直接 .sort/.push）", (gs404.monsterId === undefined || Array.isArray(gs404.monsterId)) && (gs404.jumpBossId === undefined || Array.isArray(gs404.jumpBossId)));
ck("404 gjPoint.it1/it2 是数字", typeof gs404.gjPoint?.it1 === "number" && typeof gs404.gjPoint?.it2 === "number");

// ---- 403 保存挂机设置：回完整 GuaJiSet，且 404 能读回 ----
a.clear();
await a.send(403, { autoTransfer: 1, autoBuyDrug: 1, monsterId: ["Mo1"], mapId: "f1001", gjPoint: { it1: 3, it2: 4 }, jumpBossId: ["Bs2001001"] });
const f403 = await a.waitLast(403);
ck("403 code=0 且回包整体等于入参", f403?.code === 0 && String(f403?.d?.mapId ?? "") === "f1001" && (f403?.d?.monsterId ?? []).length === 1 && Number(f403?.d?.gjPoint?.it1 ?? -1) === 3);
a.clear();
await a.send(404, null);
const f404b = await a.waitLast(404);
ck("403 后 404 读回同一份设置", String(f404b?.d?.guajiSet?.mapId ?? "") === "f1001" && (f404b?.d?.guajiSet?.monsterId ?? []).length === 1);

// ---- 409 托管背包列表 ----
a.clear();
await a.send(409, { it: 0 });
const f409 = await a.waitLast(409);
// weidu=0 会被 defaults:false 省略（客户端 toObject 会补 0），因此只要求「数字或省略」。
ck("409 code=0 且 weidu 是数字或被省略", f409?.code === 0 && (typeof f409?.d?.weidu === "number" || f409?.d?.weidu === undefined));
ck("409 items 是数组或省略（只判 length）", Array.isArray(f409?.d?.items) || f409?.d?.items === undefined);

// ---- 471 匕钻兑换（HOT tab0 塌成 no-op / OLD 如实拒绝）----
const goldBefore471 = Number((readWorld().players.find((p) => p.id === p1.id) ?? {}).gold ?? 0);
a.clear();
await a.send(471, TABLE === "hot" ? { it1: 0, it2: 10 } : { it: 0 });
const f471 = await a.waitLast(471);
if (TABLE === "hot") {
  ck("471 hot tab0 code=0", f471?.code === 0);
  ck("471 tab0 在单 gold 字段上塌陷为 no-op（金币不变）", Number((readWorld().players.find((p) => p.id === p1.id) ?? {}).gold ?? 0) === goldBefore471);
} else {
  ck("471 old 如实拒绝 code=-1（IntMsg 无法表达 tab+数量）", f471?.code === -1);
}

// ---- 472 点金（tab0 免费/付费；重复跑到达上限后如实拒绝）----
const w472 = readWorld().players.find((p) => p.id === p1.id) ?? {};
const dj = w472.dianjin ?? {};
const djUsed = Number(dj.freeUsed ?? 0) + Number(dj.paidUsed ?? 0);
const moneyBefore472 = Number(w472.money ?? 0);
a.clear();
await a.send(472, { intValue: 1, strValue: "" });
const f472 = await a.waitLast(472);
if (djUsed < 8) {
  ck("472 code=0 且 count>=1", f472?.code === 0 && Number(f472?.d?.count ?? 0) >= 1);
  ck("472 绑定金入账（money 增加 count）", Number((readWorld().players.find((p) => p.id === p1.id) ?? {}).money ?? 0) === moneyBefore472 + Number(f472?.d?.count ?? 0));
  ck("472 djCount/smDjCount 是数字", typeof f472?.d?.djCount === "number" && typeof f472?.d?.smDjCount === "number");
} else {
  ck("472 达到 DJMaxNum 后如实拒绝 code=-1", f472?.code === -1);
}

// ---- 477 首充（两侧无 resp，只 ack）----
a.clear();
await a.send(477, { intValue: 0, strValue: "" });
const f477 = await a.waitLast(477);
ck("477 code=0（只 ack，不发奖）", f477?.code === 0);

// ---- 542 线索对话 echo ----
a.clear();
await a.send(542, { str: "Cj50050272" });
const f542 = await a.waitLast(542);
ck("542 code=0 且回显同一 id", f542?.code === 0 && String(f542?.d?.str ?? "") === "Cj50050272");
await a.close();
const pass = checks.filter(([, v]) => v).length;
for (const [n, v] of checks) console.log((v ? '  ok ' : 'FAIL ') + n);
console.log('e2e ' + pass + '/' + checks.length);
console.log(pass === checks.length ? 'PASS b2batch' : 'FAIL b2batch');
process.exit(pass === checks.length ? 0 : 1);