import { readServerSource } from './lib/server-src.mjs';
// tools/check-tantan.mjs - 第 262 轮：弹珠小游戏 1852 / 1853 真账本（TanTanView 抽奖 + 累计档）
// 用法：
//   node tools/check-tantan.mjs --unit        纯逻辑单测 server/src/modules/shared/activity/tantan.ts（不起服务）
//   PORT=9100 node tools/check-tantan.mjs     端到端（HOT 9100，world 默认 server/data/world.json）
//
// 协议（proto/hot/msgmap.json，两号都只在热更表有类型）：
//   1852 req=IntMsg{it:0 免费 / 1 单抽 / 10 十连} → resp=IntStrList（逐抽一条 IntStrMsg）
//   1853 req=IdMsg{str:AprilFoolsDanZhuLJData.id}  → resp=XunBaoInfo（整面板，与 1851 同构）
//   1851 (bodyless) → XunBaoInfo；发奖弹窗走 S2C_44 ItemsResp（客户端 5*n+t 与 list 逐条配对）
//
// 口径（R5）：抽取权重/chanceTxt/档位门槛/消耗道具全部来自仓库内配置表；
//   产出份数（awardCount）、双倍（doubleProbability）、201 抽保底、免费日切、九宫格内容为「本地设计值·非官方还原」，
//   客户端从不读这些字段（只读 Type / intValue），官方 RNG 分布与保底序列属 deferred-external。
import WebSocket from 'ws';
import protobuf from 'protobufjs';
import { readFileSync } from 'node:fs';

const UNIT = process.argv.includes('--unit');
const M = UNIT ? await import('../server/src/modules/shared/activity/tantan.ts') : null;
const BT = String.fromCharCode(96);
const TBL = (name) =>
  readFileSync('server/data/config/' + name, 'utf8')
    .replace(/\r\n/g, '\n').split('\n').filter((l) => l.trim() !== '')
    .slice(2).map((l) => l.split(BT));

if (UNIT) {
  const checks = [];
  const ck = (n, c) => checks.push([n, !!c]);
  const rows = TBL('AprilFoolsDanZhuData.txt');
  const zero = rows.filter((r) => String(r[7] ?? '').trim() === '0');
  const lj = TBL('AprilFoolsDanZhuLJData.txt').filter((r) => String(r[3] ?? '').trim() === '0');
  const consts = new Map(TBL('AprilFoolsConstData.txt').map((r) => [String(r[0] ?? '').trim(), String(r[1] ?? '').trim()]));

  // ---- 1. 抽奖池：AprilFoolsDanZhuData verNum=0 -------------------------------------------
  ck('tanRows() 取 verNum=0 的 ' + zero.length + ' 行', M.tanRows().length === zero.length && zero.length === 30);
  ck('tanRows() 与表逐条同 id（顺序按 id 数值升序）',
    M.tanRows().map((r) => r.id).join(',') === zero.map((r) => String(r[0]).trim()).sort((a, b) => Number(a) - Number(b)).join(','));
  ck('tanRows() 有缓存（两次同一数组引用）', M.tanRows() === M.tanRows());
  const types = {};
  for (const r of M.tanRows()) types[r.type] = (types[r.type] || 0) + 1;
  ck('Type 分布 1/2/3 各 10 行（' + JSON.stringify(types) + '）', types[1] === 10 && types[2] === 10 && types[3] === 10);
  ck('每行 reward 都能解析成 [tempId,count]', M.tanRows().every((r) => !!r.reward && r.reward[0] !== '' && r.reward[1] > 0));
  // chanceTxt 是官方给的千分/万分比：实测恒等于 weight/10000 ⇒ 用它交叉验证解析没串列。
  const chanceOk = zero.every((r) => {
    const w = Number(M.tanRowOf(String(r[0]).trim())?.weight);
    const c = Number(r[4]);
    return Number.isFinite(c) && Math.abs(c - w / 10000) < 1e-9;
  });
  ck('chanceTxt == weight/10000（逐行交叉校验，防字段串列）', chanceOk);
  ck('tanRowOf 命中/未命中/空串', !!M.tanRowOf('1') && M.tanRowOf('9999') === null && M.tanRowOf('') === null);

  // ---- 2. 累计档：AprilFoolsDanZhuLJData verNum=0 ----------------------------------------
  ck('tanLJRows() 五档 60/120/180/240/300', M.tanLJRows().map((r) => r.count).join(',') === '60,120,180,240,300');
  ck('tanLJRows() 与表逐条同 id/item',
    M.tanLJRows().map((r) => r.id + '=' + (r.item ? r.item.join(',') : '-')).join('|') ===
    lj.map((r) => String(r[0]).trim() + '=' + String(r[2]).trim()).join('|'));
  ck('tanLJRowOf 命中/未命中', M.tanLJRowOf('3')?.count === 180 && M.tanLJRowOf('zzz') === null);

  // ---- 3. 消耗与免费次数：AprilFoolsConstData --------------------------------------------
  ck('const 表已有 tanXianCost/tanXianCost10/tanXianFreeCount/doubleProbability/fenLieProbability（第 262 轮追加；缺失就跑 node tools/seed-tantan-const.mjs）',
    ['tanXianCost', 'tanXianCost10', 'tanXianFreeCount', 'doubleProbability', 'fenLieProbability'].every((k) => consts.has(k)));
  ck('tanCost(1) == 表里 tanXianCost', JSON.stringify(M.tanCost(1)) === JSON.stringify(['I0120061', 1]) && consts.get('tanXianCost') === 'I0120061,1');
  ck('tanCost(10) == 表里 tanXianCost10', JSON.stringify(M.tanCost(10)) === JSON.stringify(['I0120061', 10]) && consts.get('tanXianCost10') === 'I0120061,10');
  ck('tanFreeMax() == 表里 tanXianFreeCount', M.tanFreeMax() === Number(consts.get('tanXianFreeCount')) && M.tanFreeMax() === 1);
  ck('tanDoubleRate() == 表里 doubleProbability', M.tanDoubleRate() === Number(consts.get('doubleProbability')) && Math.abs(M.tanDoubleRate() - 0.1) < 1e-9);
  ck('xunBaoCost 未被改动（仍是 I0120055，check-aprilfools 的断言依赖它）', consts.get('xunBaoCost') === 'I0120055,1');

  // ---- 4. 抽取前置：it 取值与免费日切 -----------------------------------------------------
  const p0 = {};
  const planFree = M.tanDrawPlan(p0, 0);
  ck('it=0 免费单抽 ok 且不扣券', planFree.ok && planFree.free === true && planFree.pay === null && planFree.count === 1);
  const plan1 = M.tanDrawPlan(p0, 1);
  ck('it=1 单抽消耗 I0120061x1', plan1.ok && JSON.stringify(plan1.pay) === JSON.stringify(['I0120061', 1]));
  const plan10 = M.tanDrawPlan(p0, 10);
  ck('it=10 十连消耗 I0120061x10', plan10.ok && JSON.stringify(plan10.pay) === JSON.stringify(['I0120061', 10]));
  ck('it=2 / 11 / -1 / 非数字 一律 bad-it',
    [2, 11, -1, 'x', undefined].every((v) => { const r = M.tanDrawPlan(p0, v); return !r.ok && r.reason === 'bad-it'; }));
  const pFree = {};
  M.tanDrawApply(pFree, 0);
  ck('免费抽一次后当日免费额度用尽（再抽 it=0 → no-free）',
    M.tanDrawPlan(pFree, 0).reason === 'no-free' && pFree.aft.free === 0);
  const pDay = { aft: { sum: 5, free: 0, freeDay: '2000-01-01', leiji: [], grid: [] } };
  ck('跨日按 tanXianFreeCount 重置免费次数', M.tanStateOf(pDay).free === M.tanFreeMax() && M.tanStateOf(pDay).free >= 1);

  // ---- 5. 面板包体：XunBaoInfo 不变量 ------------------------------------------------------
  const b0 = M.tanBody(null);
  ck('tanBody() 11 个字段齐全（客户端 Msg_1851 直接读）',
    ['xunBaoSumCount', 'leijiReward', 'xunBaoState', 'baoXiangCount', 'baoXiangQuality', 'xunBaoDouble',
      'xunBaoNineGridInfo', 'items', 'starLv', 'starNum', 'freeCount'].every((k) => k in b0));
  ck('leijiReward 恒 5 行且 strValue == LJ.id（renderItem 按 id 反查配置）',
    b0.leijiReward.length === 5 && b0.leijiReward.map((x) => x.strValue).join(',') === M.tanLJRows().map((r) => r.id).join(','));
  ck('xunBaoNineGridInfo 恒 9 行（TantanAwardPreView.gridArr.some 不判空）',
    Array.isArray(b0.xunBaoNineGridInfo) && b0.xunBaoNineGridInfo.length === 9);
  ck('空台账九宫格全 intValue=0 占位、strValue 空串（不指向不存在的池 id）',
    b0.xunBaoNineGridInfo.every((x) => Number(x.intValue) === 0 && String(x.strValue) === ''));
  ck('freeDay 按 UTC+8 日切（UTC 16:30 ⇒ 次日日键）',
    M.tanStateOf({ aft: { freeDay: 'x', free: 0 } }, Date.UTC(2026, 10, 22, 16, 30)).freeDay === '2026-11-23');
  ck('freeDay 按 UTC+8 日切（UTC 15:30 ⇒ 当日日键）',
    M.tanStateOf({ aft: { freeDay: 'x', free: 0 } }, Date.UTC(2026, 10, 22, 15, 30)).freeDay === '2026-11-22');
  ck('items 恒为数组（S2C_44 才是发奖正文）', Array.isArray(b0.items) && b0.items.length === 0);
  ck('freeCount 是数字且等于当日剩余免费次数', typeof b0.freeCount === 'number' && b0.freeCount === M.tanFreeMax());
  ck('初始 xunBaoState=0（无待领档）', b0.xunBaoState === 0 && b0.leijiReward.every((x) => x.intValue === 0));

  // ---- 6. 抽取落账：list/items 逐条对齐、sum 累加、九宫格环 ---------------------------------
  const p1 = {};
  const d10 = M.tanDrawApply(p1, 10, () => 0.5);
  ck('十连 list 10 条、items 10 条（5*n+t 配对要求等长）', d10.ok && d10.list.length === 10 && d10.items.length === 10);
  ck('十连 sum += 10', p1.aft.sum === 10);
  ck('list[].strValue 都是现存 AprilFoolsDanZhuData.id（客户端 .Type 直读不判空）',
    d10.list.every((x) => !!M.tanRowOf(x.strValue)));
  ck('list[].intValue 只取 1/2（1=普通、>1=双倍）', d10.list.every((x) => x.intValue === 1 || x.intValue === 2));
  ck('items[].tempId 非空且 count >= 1', d10.items.every((x) => x.tempId !== '' && x.count >= 1));
  ck('九宫格最多 9 个 id', p1.aft.grid.length === 9);
  const d1 = M.tanDrawApply(p1, 1, () => 0.5);
  ck('单抽再 +1（sum=11）且 list/items 各 1 条', d1.ok && p1.aft.sum === 11 && d1.list.length === 1 && d1.items.length === 1);
  const pDbl = {};
  const dd = M.tanDrawApply(pDbl, 1, () => 0);
  ck('doubleProbability 命中时 intValue=2（rand 全 0）', dd.list[0].intValue === 2);
  ck('双倍同时把产出翻倍', dd.items[0].count === M.tanRowOf(dd.list[0].strValue).reward[1] * Math.max(1, M.tanRowOf(dd.list[0].strValue).awardCount) * 2);

  // ---- 7. 201 抽保底（minCount + bigReward=1 行）------------------------------------------
  const bigRow = M.tanRows().find((r) => r.bigReward === 1 && r.minCount > 0);
  ck('当前期存在保底行（id=' + (bigRow ? bigRow.id : '-') + ' minCount=' + (bigRow ? bigRow.minCount : '-') + '）', !!bigRow);
  const pG = { aft: { sum: bigRow.minCount - 1, free: 0, freeDay: new Date().toISOString().slice(0, 10), leiji: [], grid: [] } };
  const dG = M.tanDrawApply(pG, 1, () => 0.5);
  ck('第 minCount 抽强制命中保底行', dG.list[0].strValue === bigRow.id);
  const pG2 = { aft: { sum: bigRow.minCount, free: 0, freeDay: new Date().toISOString().slice(0, 10), leiji: [], grid: [] } };
  const dG2 = M.tanDrawApply(pG2, 1, () => 0.5);
  ck('保底只发生一次（第 minCount+1 抽回到权池，不再强制）', dG2.list[0].strValue !== bigRow.id);

  // ---- 8. 累计档领取：门槛 / 幂等 ---------------------------------------------------------
  const p2 = { aft: { sum: 59, free: 0, freeDay: new Date().toISOString().slice(0, 10), leiji: [], grid: [] } };
  ck('sum=59 < 60 → not-ready', M.tanLJClaim(p2, '1').reason === 'not-ready');
  p2.aft.sum = 60;
  const c1 = M.tanLJClaim(p2, '1');
  ck('sum=60 可领第 1 档（row.item 一并返回）', c1.ok && c1.row.id === '1' && JSON.stringify(c1.row.item) === JSON.stringify(['I0120062', 1000]));
  ck('重复领取 → already（幂等）', M.tanLJClaim(p2, '1').reason === 'already');
  ck('未达第 5 档（300）→ not-ready', M.tanLJClaim(p2, '5').reason === 'not-ready');
  ck('未知档位 id → no-row；空串同', M.tanLJClaim(p2, 'zzz').reason === 'no-row' && M.tanLJClaim(p2, '').reason === 'no-row');
  const bAfter = M.tanBody(p2);
  ck('已领档 leijiReward.intValue=2（客户端据此置灰）', bAfter.leijiReward.find((x) => x.strValue === '1').intValue === 2);
  p2.aft.sum = 120;
  const bAfter2 = M.tanBody(p2);
  ck('还有可领档时 xunBaoState=1（红点，sum=120 第 2 档可领）', bAfter2.xunBaoState === 1 && bAfter2.leijiReward.find((x) => x.strValue === '2').intValue === 1);

  // ---- 9. GM 台账工具 ----------------------------------------------------------------------
  const p3 = {};
  M.tanDrawApply(p3, 0);
  const freeBefore = p3.aft.free;
  M.tanSetSum(p3, 123);
  ck('tanSetSum 只改 sum，保留免费次数/九宫格', p3.aft.sum === 123 && p3.aft.free === freeBefore && p3.aft.grid.length > 0);
  M.tanReset(p3);
  ck('tanReset 清空台账（回默认值）', p3.aft === undefined && M.tanBody(p3).xunBaoSumCount === 0);

  // ---- 10. 表能力：1851/1852/1853 只在热更表 -------------------------------------------------
  const mmHot = JSON.parse(readFileSync('proto/hot/msgmap.json', 'utf8'));
  const mmOld = JSON.parse(readFileSync('proto/msgmap.json', 'utf8'));
  ck('热更表 1852 req=IntMsg / resp=IntStrList', mmHot.req['1852'] === 'IntMsg' && mmHot.resp['1852'] === 'IntStrList');
  ck('热更表 1853 req=IdMsg / resp=XunBaoInfo', mmHot.req['1853'] === 'IdMsg' && mmHot.resp['1853'] === 'XunBaoInfo');
  ck('热更表 1851 resp=XunBaoInfo（与 1853 同构）', mmHot.resp['1851'] === 'XunBaoInfo');
  ck('老表完全没有 1851/1852/1853（handler 必须 isHot() 门控）',
    [1851, 1852, 1853].every((id) => !mmOld.req[String(id)] && !mmOld.resp[String(id)]));
  ck('热更表 S2C_44 resp=ItemsResp（发奖弹窗）', mmHot.resp['44'] === 'ItemsResp');
  const protoHot = readFileSync('proto/hot/gamepb.proto', 'utf8');
  const xi = protoHot.slice(protoHot.indexOf('message XunBaoInfo {'));
  ck('XunBaoInfo 字段名与客户端读取一致（xunBaoSumCount/leijiReward/xunBaoNineGridInfo/freeCount）',
    ['xunBaoSumCount = 1', 'leijiReward = 2', 'xunBaoNineGridInfo = 7', 'freeCount = 11'].every((k) => xi.slice(0, 900).includes(k)));
  ck('IntStrMsg 字段 intValue/strValue（list 里 strValue=池 id、intValue=双倍标记）',
    /message IntStrMsg {\s*int32 intValue = 1;\s*string strValue = 2;/.test(protoHot));

  // ---- 11. 发奖通道不依赖 ItemData ---------------------------------------------------------
  // r313 修夹具：旧实现按「pushBag0 起点 + 定长 1400 字符」切片，r313 在 pushBag0 后面紧接了
  //   pushCardItemCount（注释里带 ItemData.mainType===13），切片溢出到注释就假红。
  //   改为按函数边界切（下一个顶层 \nfunction 之前）并剥掉注释，只检查 pushBag0 自己的代码体。
  const idxSrc = readServerSource();
  const bag0At = idxSrc.indexOf('function pushBag0(');
  const bag0End = bag0At < 0 ? -1 : idxSrc.indexOf('\nfunction ', bag0At + 10);
  const push0 = (bag0At < 0 ? '' : idxSrc.slice(bag0At, bag0End < 0 ? idxSrc.length : bag0End))
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\/\/[^\n]*/g, '');
  ck('pushBag0 不查 ItemData（服务端表缺 I0120061 不阻断发货）', push0.length > 100 && !push0.includes('ItemData'));

  const pass = checks.filter(([, v]) => v).length;
  for (const [n, v] of checks) console.log((v ? '  ok ' : 'FAIL ') + n);
  console.log('unit ' + pass + '/' + checks.length);
  console.log(pass === checks.length ? 'PASS tantan-unit' : 'FAIL tantan-unit');
  process.exit(pass === checks.length ? 0 : 1);
}
// ============================ 端到端 ============================
const DIR = (process.env.PROBE_DIR ?? 'proto/hot').replace(/\/?$/, '/');
const HOST = process.env.HOST ?? '127.0.0.1';
const PORT = Number(process.env.PORT ?? 9100);
const WORLD = process.env.WORLD_FILE ?? 'server/data/world.json';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const root = protobuf.loadSync(DIR + 'gamepb.proto');
const msgmap = JSON.parse(readFileSync(DIR + 'msgmap.json', 'utf8'));
const T = (mid, dir) => { const name = msgmap[dir]?.[String(mid)]; return name ? root.lookupType(name) : null; };
const types = { req: {}, resp: {} };
const typeOf = (mid, dir) => (types[dir][mid] ??= T(mid, dir));
const frame = (id, uuid, body) => {
  const b = Buffer.alloc(8 + body.length);
  b.writeInt16LE(body.length + 6, 0); b.writeInt16LE(3, 2); b.writeInt16LE(id, 4); b.writeInt16LE(uuid, 6);
  body.copy(b, 8); return b;
};
const enc = (mid, obj) => { const t = typeOf(mid, 'req'); return t ? Buffer.from(t.encode(t.fromObject(obj)).finish()) : Buffer.alloc(0); };
const dec = (mid, buf) => { const t = typeOf(mid, 'resp'); return t && buf.length ? t.toObject(t.decode(buf), { longs: Number, defaults: false }) : {}; };
const HAS_TANTAN = !!msgmap.resp?.['1852'] && !!msgmap.resp?.['1853'];
console.log('probe: 表=' + DIR + ' tantan=' + HAS_TANTAN);

function client(tag) {
  const ws = new WebSocket('ws://' + HOST + ':' + PORT + '/');
  const st = { tag, ws, opened: null, uuid: 1, resps: [] };
  st.opened = new Promise((res, rej) => { ws.once('open', res); ws.once('error', rej); });
  ws.on('message', (raw) => {
    const b = Buffer.isBuffer(raw) ? raw : Buffer.from(raw);
    if (b.length < 14) return;
    st.resps.push({ id: b.readUInt16LE(6), uuid: b.readUInt16LE(8), code: b.readInt32LE(10), body: b.subarray(14), at: Date.now() });
  });
  st.send = async (mid, obj, waitMs = 1500) => {
    const before = st.resps.length; const want = typeOf(mid, 'resp') ? mid : -1;
    st.ws.send(frame(mid, (st.uuid = (st.uuid + 1) & 0xffff), enc(mid, obj ?? {})));
    const t0 = Date.now();
    while (Date.now() - t0 < waitMs) {
      await sleep(25);
      const fresh = st.resps.slice(before);
      if (!fresh.length) continue;
      if (want < 0) return null;
      const hit = fresh.find((r) => r.id === want);
      if (hit) return { ...hit, d: dec(want, hit.body) };
    }
    return null;
  };
  st.fire = (mid, obj) => { st.ws.send(frame(mid, (st.uuid = (st.uuid + 1) & 0xffff), enc(mid, obj ?? {}))); };
  st.lastOf = (mid) => { const r = [...st.resps].reverse().find((x) => x.id === mid); return r ? { ...r, d: dec(mid, r.body) } : null; };
  st.allOf = (mid) => st.resps.filter((x) => x.id === mid);
  st.close = () => ws.close();
  return st;
}

const world = JSON.parse(readFileSync(WORLD, 'utf8'));
const me = world.players.find((x) => x.accountId === 'test1') ?? world.players[0];
if (!me) { console.log('FAIL tantan-e2e (world 里没有玩家)'); process.exit(1); }
const checks = [];
const ck = (n, c) => checks.push([n, !!c]);
const login = async (c) => { await c.opened; await c.send(1, { accId: me.accountId }); await c.send(3, { str: me.id }); };
const gm = async (c, cmd) => { c.fire(9, { str: cmd }); await sleep(340); };

const A = client('A');
await login(A);
await gm(A, 'tanReset');
A.resps.length = 0;

if (HAS_TANTAN) {
  // ---- 1. 面板基线：1851 --------------------------------------------------------------
  const b1851 = await A.send(1851, {});
  const lj0 = b1851?.d?.leijiReward ?? [];
  ck('1851 回 XunBaoInfo（sum=0）', b1851 && Number(b1851.d.xunBaoSumCount) === 0);
  ck('1851 leijiReward 5 行且全部未达', lj0.length === 5 && lj0.every((x) => Number(x.intValue) === 0));
  ck('1851 xunBaoNineGridInfo >=1 行', (b1851?.d?.xunBaoNineGridInfo ?? []).length >= 1);
  ck('1851 freeCount = 当日免费次数（1）', Number(b1851?.d?.freeCount) === 1);

  // ---- 2. 免费单抽：it=0 ----------------------------------------------------------------
  A.resps.length = 0;
  const r0 = await A.send(1852, { it: 0 });
  const list0 = r0?.d?.list ?? [];
  ck('it=0 免费单抽 code=0 且 list 1 条', r0 && r0.code === 0 && list0.length === 1);
  const poolIds = new Set(TBL('AprilFoolsDanZhuData.txt').filter((r) => String(r[7] ?? '').trim() === '0').map((r) => String(r[0]).trim()));
  ck('list 里每个 strValue 都是 verNum=0 的现存池 id（客户端 .Type 直读不判空）', list0.every((x) => poolIds.has(String(x.strValue))));
  const it0 = list0[0] ?? {};
  ck('list[0].strValue 非空且 intValue 取 1/2', String(it0.strValue) !== '' && [1, 2].includes(Number(it0.intValue)));
  // 1852 应答 → S2C_44 → S2C_10 是三次独立下发：探针在 1852 落地后立即读 44 会踩空（r285 全量验收
  // 曾因此假红 tantan，单跑通过）。有界等待，不放松任何断言。
  {
    const w44 = Date.now();
    while (Date.now() - w44 < 2000 && A.allOf(44).length === 0) await sleep(50);
  }
  const i44 = A.allOf(44)[0];
  const d44 = i44 ? dec(44, i44.body) : {};
  ck('发奖走 S2C_44 ItemsResp（items 与 list 逐条等长）', (d44.items ?? []).length === list0.length);
  ck('S2C_44 items[0].tempId 非空、count>=1',
    (d44.items ?? []).length > 0 && String((d44.items ?? [])[0].tempId) !== '' && Number((d44.items ?? [])[0].count) >= 1);
  const afterFree = await A.send(1851, {});
  ck('免费抽后 sum=1、freeCount=0', Number(afterFree?.d?.xunBaoSumCount) === 1 && Number(afterFree?.d?.freeCount) === 0);
  {
    const w51 = Date.now();
    while (Date.now() - w51 < 2000 && !A.allOf(1851).some((x) => x.uuid === 0 && x.body.length > 0)) await sleep(50);
  }
  const push51 = [...A.allOf(1851)].reverse().find((x) => x.uuid === 0 && x.body.length > 0);
  ck('抽完服务器主动补推 1851 整面板（freeCount 只由 Msg_1851 更新，否则免费按钮长亮）',
    !!push51 && Number(dec(1851, push51.body).freeCount) === 0);
  A.resps.length = 0;
  const r0b = await A.send(1852, { it: 0 });
  ck('免费额度用尽后 it=0 被拒（code=-1）', !!r0b && r0b.code === -1);

  // ---- 3. 扣券：抽干后必拒（幂等，不依赖包里剩几张券）-----------------------------------
  await gm(A, 'addItem,I0120061,20');
  const sumBefore = Number((await A.send(1851, {})).d.xunBaoSumCount);
  let drawn = 0;
  let lastCode = null;
  for (let i = 0; i < 80; i++) {
    A.resps.length = 0;
    const rr = await A.send(1852, { it: 1 });
    lastCode = rr ? rr.code : null;
    if (!rr || rr.code !== 0) break;
    drawn++;
  }
  ck('补券后 it=1 单抽成功（实测连续 ' + drawn + ' 次）', drawn >= 1);
  ck('券抽干后 it=1 被拒（code=-1，扣券真生效）', lastCode === -1);
  const afterDrain = Number((await A.send(1851, {})).d.xunBaoSumCount);
  ck('每次单抽 sum+1（' + sumBefore + '→' + afterDrain + '）', afterDrain === sumBefore + drawn);
  await gm(A, 'addItem,I0120061,20');
  A.resps.length = 0;
  const r10 = await A.send(1852, { it: 10 });
  ck('it=10 十连成功（list 10 条）', r10 && r10.code === 0 && (r10.d.list ?? []).length === 10);
  const i44b = A.allOf(44)[0];
  const d44b = i44b ? dec(44, i44b.body) : {};
  ck('十连 S2C_44 items 也是 10 条（5*n+t 配对）', (d44b.items ?? []).length === 10);
  const after10 = Number((await A.send(1851, {})).d.xunBaoSumCount);
  ck('十连 sum+10（' + afterDrain + '→' + after10 + '）', after10 === afterDrain + 10);

  // ---- 4. 累计档领取：门槛 / 幂等 --------------------------------------------------------
  await gm(A, 'tanSum,0');
  A.resps.length = 0;
  const c60 = await A.send(1853, { str: '1' });
  ck('sum=0 < 60 → 第 1 档被拒（code=-1）', !!c60 && c60.code === -1);
  await gm(A, 'tanSum,60');
  A.resps.length = 0;
  const c61 = await A.send(1853, { str: '1' });
  const lj1 = c61?.d?.leijiReward ?? [];
  ck('sum=60 领第 1 档成功（回整面板 XunBaoInfo）', c61 && c61.code === 0 && Number(c61.d.xunBaoSumCount) === 60);
  ck('领取后第 1 档 intValue=2', Number((lj1.find((x) => String(x.strValue) === '1') ?? {}).intValue) === 2);
  A.resps.length = 0;
  const c61b = await A.send(1853, { str: '1' });
  ck('重复领第 1 档被拒（code=-1，幂等）', !!c61b && c61b.code === -1);
  A.resps.length = 0;
  const c65 = await A.send(1853, { str: '5' });
  ck('sum=60 < 300 → 第 5 档被拒（code=-1）', !!c65 && c65.code === -1);
  A.resps.length = 0;
  const cBad = await A.send(1853, { str: 'zzz' });
  ck('未知档位 id 被拒（code=-1）', !!cBad && cBad.code === -1);
} else {
  // 老表连 XunBaoInfo 都没有（1851/1853 无 resp 类型）⇒ 三个号都应零下发。
  ck('老表：1851 不下发（表里没有 XunBaoInfo）', A.allOf(1851).length === 0);
  A.resps.length = 0;
  await A.send(1852, { it: 1 });
  await A.send(1853, { str: '1' });
  await sleep(600);
  const f52 = A.allOf(1852);
  const f53 = A.allOf(1853);
  ck('老表：1852/1853 只回 code 帧、不带正文（isHot() 门控 0 正文）', f52.length >= 1 && f53.length >= 1 && f52.every((x) => x.body.length === 0) && f53.every((x) => x.body.length === 0));
}

await gm(A, 'tanReset');
if (HAS_TANTAN) {
  A.resps.length = 0;
  const reset = await A.send(1851, {});
  ck('tanReset 后面板回到 sum=0（探针自愈，不污染后续）', Number(reset?.d?.xunBaoSumCount) === 0);
}
A.close();

const pass = checks.filter(([, v]) => v).length;
for (const [n, v] of checks) console.log((v ? '  ok ' : 'FAIL ') + n);
console.log('e2e ' + pass + '/' + checks.length);
console.log(pass === checks.length ? 'PASS tantan-e2e' : 'FAIL tantan-e2e');
process.exit(pass === checks.length ? 0 : 1);
