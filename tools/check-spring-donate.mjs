#!/usr/bin/env node
import { readServerSource, stripComments, sourceBySuffix, findHandlerBody } from './lib/server-src.mjs';
// 第 228 轮：748 年兽捐献真实化探针。
// 背景：748 原来只把请求 {it} 原样回传（点一次显示 N%，实际没扣料也没发奖）；746 的 donate 硬编码 0。
// 现在走 SpringConstData 真值：juanXianCost=I0120051,1 扣料 / juanXianReward=I0090165,1 发奖 /
// 进度落 p.spring.nianDonate（0..100 百分比，每捐 1 单位 +1%，本地设计值·非官方还原）。
// 纪律：e2e 全部有界轮询（F13①）；依赖状态在 runner 的存档副本上 seed（F13②）。
import WebSocket from 'ws';
import { readFileSync } from 'node:fs';
import protobuf from 'protobufjs';
import { sfDayKey, sfDonateApply, sfDonateQuote } from '../server/src/modules/shared/activity/springfest.ts';

let pass = 0; let fail = 0;
function ok(name, cond, extra) {
  if (cond) { pass++; return true; }
  fail++; console.log('FAIL ' + name + (extra ? '  ' + extra : '')); return false;
}
const eq = (n, got, want) => ok(n, JSON.stringify(got) === JSON.stringify(want), 'got=' + JSON.stringify(got) + ' want=' + JSON.stringify(want));
const SRC = readServerSource();
const SPF_ENTRY = sourceBySuffix('modules/shared/activity/springfest.ts');
const SPF = SPF_ENTRY ? SPF_ENTRY.src : '';

// ── A. 纯函数：报价与结算 ───────────────────────────────────────────────
const mkP = (n, extra) => ({ items: [{ uuid: 'u1', tempId: 'I0120051', count: n, bag: 0, slot: 1 }], spring: extra ?? {} });
const pA = mkP(50);
const qA = sfDonateQuote(pA, 20);
eq('报价：单次最多 juanXianCostMax=20 单位', [qA.ok, qA.want, qA.costTempId, qA.costCount], [true, 20, 'I0120051', 20]);
eq('报价：奖励取 juanXianReward × want', qA.grants, [{ tempId: 'I0090165', count: 20 }]);
eq('报价：进度 +want（0 基）', qA.percent, 20);
eq('报价：want 夹到下限 1', sfDonateQuote(pA, 0).want, 1);
eq('报价：want 夹到上限 20', sfDonateQuote(pA, 999).want, 20);
eq('报价：非法入参按 1 处理', sfDonateQuote(pA, 'abc').want, 1);
const qIns = sfDonateQuote(mkP(5), 20);
eq('报价：背包不足 → ok=false reason=insufficient', [qIns.ok, qIns.reason], [false, 'insufficient']);
const qFull = sfDonateQuote(mkP(50, { nianDonate: 100 }), 1);
eq('报价：进度满 → ok=false reason=full', [qFull.ok, qFull.reason], [false, 'full']);
const p1 = mkP(50);
const a1 = sfDonateApply(p1, 20);
eq('结算：真扣料', p1.items[0].count, 30);
eq('结算：进度落 p.spring.nianDonate', p1.spring.nianDonate, 20);
eq('结算：返回值带 grants', a1.grants, [{ tempId: 'I0090165', count: 20 }]);
const a2 = sfDonateApply(p1, 5);
eq('结算：第二次累加进度', [a2.percent, p1.spring.nianDonate, p1.items[0].count], [25, 25, 25]);
const p2 = mkP(5);
const a3 = sfDonateApply(p2, 20);
eq('结算：不足时零副作用', [a3.ok, p2.items[0].count, p2.spring.nianDonate ?? 0], [false, 5, 0]);
// 台账白名单：sfStateSave 重建 p.spring，其它 spring handler 结算不能抹掉 nianDonate
const p3 = mkP(20, { day: sfDayKey(), nianDonate: 42, dayCount: 3, exchange: { '1': 2 } });
sfDonateApply(p3, 1);
eq('台账：已有 nianDonate 继续累加', p3.spring.nianDonate, 43);
eq('台账：其它 spring 字段不丢', [p3.spring.dayCount, p3.spring.exchange], [3, { '1': 2 }]);
// Batch 7C / r340：硬路径 + 整行字面量 → 按 rel 定位 + 表项体内正则断言。
//   1) springfest.ts 用 sourceBySuffix（找不到即红，extra 写 file missing）；
//   2) 748/746 的接线一律锁在「该 handler 的整段函数体」里：旧版全树 includes + 400 字符窗口，
//      handler 一变长（或帧被搬进 helper）负向断言就恒真。
ok('springfest.ts 定位成功', !!SPF_ENTRY, SPF_ENTRY ? 'rel=' + SPF_ENTRY.rel : 'file missing: modules/shared/activity/springfest.ts');
ok('源码守卫：sfStateSave 白名单含 nianDonate', /if\s*\(\s*st\.nianDonate\s*!==\s*undefined\s*\)\s*out\.nianDonate\s*=\s*st\.nianDonate\s*;/.test(SPF));
ok('源码守卫：sfStateOf 读回 nianDonate', /st\.nianDonate\s*=\s*Math\.max\(\s*0\s*,\s*Math\.min\(\s*100\s*,\s*cur\.nianDonate\s*\)\s*\)\s*;/.test(SPF));

// ── B. 源码守卫：748 不许回显、746 不许硬编码 donate ────────────────────
const H748 = findHandlerBody(748);
const H746 = findHandlerBody(746);
ok('748 表项定位成功', !!H748 && /^\s*748:/.test(H748.body), H748 ? 'rel=' + H748.rel : 'handler 748 missing');
ok('746 表项定位成功', !!H746 && /^\s*746:/.test(H746.body), H746 ? 'rel=' + H746.rel : 'handler 746 missing');
const b748 = H748 ? H748.body : '';
const b746 = H746 ? H746.body : '';
ok('748 走 sfDonateApply', /const q = sfDonateApply\(\s*p\s*,\s*d \? d\.it : undefined\s*\)/.test(b748));
ok('748 不再把请求值原样回传', b748.length > 0 && !/ctx\.send\(\s*748\s*,\s*\{\s*it:\s*v\s*\}/.test(b748));
ok('748 成功才扣料推送 + 发奖 + 落盘', /springPushBag0Spend\(\s*ctx\s*,\s*q\.costTempId\s*,\s*snap\s*\)/.test(b748) && /springGrantAwards\(\s*ctx\s*,\s*q\.grants\s*\)/.test(b748) && /world\.save\(\)/.test(b748));
ok('748 失败回真实进度而不是假百分比', /SPRING 748 reject reason=/.test(b748));
ok('746 donate 读 nianDonate', /Number\(\s*p\?\.spring\?\.nianDonate\s*\?\?\s*0\s*\)/.test(b746));
ok('746 不再硬编码 donate: 0', b746.length > 0 && !/donate:\s*0\s*,/.test(b746));

// ── C. e2e（需独立服 + 存档副本）─────────────────────────────────────────
if (process.env.SPRING_DONATE_E2E !== '1') {
  console.log('SPRING_DONATE OK pass=' + pass + ' fail=' + fail);
  process.exit(fail ? 1 : 0);
}
const PORT = Number(process.env.PORT ?? 9116);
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
const readWorld = () => JSON.parse(readFileSync(WORLD, 'utf8'));
const seed = readWorld();
const pl = (seed.players ?? []).filter((p) => p.accountId === 'test1').sort((a, b) => (b.items?.length ?? 0) - (a.items?.length ?? 0))[0];
if (!pl) { console.log('SPRING_DONATE FAIL 存档里没有 test1'); process.exit(1); }
const frames = [];
let seq = 800;
const ws = new WebSocket('ws://127.0.0.1:' + PORT);
ws.on('message', (raw) => {
  const b = Buffer.from(raw);
  const len = b.readInt32LE(0);
  frames.push({ id: b.readUInt16LE(6), uuid: b.readUInt16LE(8), code: b.readInt32LE(10), body: len > 0 ? Buffer.from(b.subarray(14)) : null });
});
ws.on('error', () => {});
const connected = await new Promise((res) => { const t = setTimeout(() => res(false), 3000); ws.on('open', () => { clearTimeout(t); res(true); }); });
if (!connected) { console.log('SPRING_DONATE SKIP 连不上 127.0.0.1:' + PORT); process.exit(0); }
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
const countOf = (w, tempId) => (w.players ?? []).flatMap((p) => p.items ?? []).filter((i) => i.tempId === tempId).reduce((n, i) => n + Number(i.count ?? 0), 0);
const donateOf = (w) => {
  const p = (w.players ?? []).find((x) => x.id === pl.id);
  return Math.max(0, Math.min(100, Number(p?.spring?.nianDonate ?? 0) || 0));
};

const m0 = mark();
send(1, { accId: 'test1' });
await sleep(120);
send(3, { str: pl.id });
const login = await waitId(m0, 3, 8000, (x) => x.code === 0);
ok('e2e 登录成功', !!login);
await sleep(200);

// 捐献材料由 runner 在起服前 seed 进存档副本（tools/seed-spring-donate-e2e.mjs）。
let m = mark();

// GM 补给是内存改动 + 落盘，磁盘读取可能滞后（第一版直接读 archive 得到 cost0=0 的假红）⇒ 有界等落盘。
const waitDisk = async (fn, ms = 4000) => {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    try { const w = readWorld(); const v = fn(w); if (v) return w; } catch (e) { /* 写盘瞬间可能读到半个文件 */ }
    await sleep(50);
  }
  return readWorld();
};
const w0 = await waitDisk((w) => countOf(w, 'I0120051') >= 130);
const donate0 = donateOf(w0);
const cost0 = countOf(w0, 'I0120051');
const reward0 = countOf(w0, 'I0090165');
ok('e2e 补给后材料足够', cost0 >= 100 - donate0, 'cost0=' + cost0 + ' donate0=' + donate0);

// 1) 单次捐 20：真扣真发 + 进度 +20（上限 100）
const want1 = Math.min(20, 100 - donate0);
m = mark();
send(748, { it: want1 });
const f1 = await waitId(m, 748, 4000);
const d1 = f1 ? dec(748, f1.body) : null;
ok('e2e 748 回 code=0', !!f1 && f1.code === 0, f1 ? 'code=' + f1.code : 'no-frame');
eq('e2e 748 回的是新进度百分比', d1 ? d1.it : null, donate0 + want1);
const w1 = await waitDisk((w) => donateOf(w) === donate0 + want1);
eq('e2e 真扣捐献材料', countOf(w1, 'I0120051'), cost0 - want1);
eq('e2e 真发捐献奖励', countOf(w1, 'I0090165'), reward0 + want1);
eq('e2e 进度落盘', donateOf(w1), donate0 + want1);

// 2) 746 与 748 同口径
m = mark();
send(746, null);
const f2 = await waitId(m, 746, 4000);
const d2 = f2 ? dec(746, f2.body) : null;
eq('e2e 746 donate 与 748 进度一致', d2 ? d2.donate : null, donate0 + want1);

// 3) 一路捐到 100，再捐必须被拒且零副作用
let expect = donate0 + want1;
let guard = 0;
while (expect < 100 && guard < 8) {
  guard++;
  const step = Math.min(20, 100 - expect);
  m = mark();
  send(748, { it: step });
  await waitId(m, 748, 4000);
  expect += step;
  await waitDisk((w) => donateOf(w) === expect);
}
const wFull = await waitDisk((w) => donateOf(w) === 100);
eq('e2e 累计捐到满进度 100', donateOf(wFull), 100);
const costFull = countOf(wFull, 'I0120051');
const rewardFull = countOf(wFull, 'I0090165');
ok('e2e 满进度前确实发了奖励', rewardFull >= reward0 + want1, 'reward=' + rewardFull);
m = mark();
send(748, { it: 20 });
const f3 = await waitId(m, 748, 4000);
const d3 = f3 ? dec(748, f3.body) : null;
eq('e2e 满进度后再捐仍回 100', d3 ? d3.it : null, 100);
await sleep(150);
const wAfter = readWorld();
eq('e2e 满进度后再捐不扣料', countOf(wAfter, 'I0120051'), costFull);
eq('e2e 满进度后再捐不发奖', countOf(wAfter, 'I0090165'), rewardFull);
eq('e2e 满进度后再捐进度不变', donateOf(wAfter), 100);

try { ws.close(); } catch (e) { /* ignore */ }
console.log('SPRING_DONATE OK pass=' + pass + ' fail=' + fail);
process.exit(fail ? 1 : 0);
