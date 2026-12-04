import { readServerSource } from './lib/server-src.mjs';
// tools/check-yuanjing.mjs - 第 264 轮：源晶累充礼包 1446/1447/1448（十一活动）+ 1864/1865/1856（愚人节）
// 用法：
//   node tools/check-yuanjing.mjs --unit      纯逻辑单测 server/src/modules/shared/recharge/yuanjing.ts（不起服务）
//   PORT=9100 node tools/check-yuanjing.mjs   端到端（HOT 9100，world 默认 server/data/world.json）
//
// 协议（proto/hot/msgmap.json，六个号都只在热更表有类型）：
//   1448 / 1856 (bodyless) 开面板 -> RobotAccepttask{robotTask: Accepttask[]}（客户端直接替换 yuanJingInfo）
//   1447 / 1865 (IntStrMsg{intValue: whetherCirculate?1:0, strValue: 配置 id}) -> IntStrMsg 回执；无回调 => 靠 1446/1864 推送刷新
//   1446 / 1864 (S2C only) 单行更新 Accepttask{id,status,list[0].it2}
//
// 口径（R5）：条件与门槛全部来自 ElevenGift3Data.txt / AprilFoolsYuanJingData.txt（四种 finishCondition），
//   进度显示值（min(total,need) 与循环档 total%step）、循环档已领计数、AprilFools 用全局累计、推 1446/1864 的时机
//   均为「本地设计值·非官方还原」；奖励串/描述文案是官方配置逐字。
import WebSocket from 'ws';
import protobuf from 'protobufjs';
import { readFileSync } from 'node:fs';

const UNIT = process.argv.includes('--unit');
const M = UNIT ? await import('../server/src/modules/shared/recharge/yuanjing.ts') : null;
const BT = String.fromCharCode(96);
const TBL = (name) =>
  readFileSync('server/data/config/' + name, 'utf8')
    .replace(/\r\n/g, '\n').split('\n').filter((l) => l.trim() !== '')
    .slice(2).map((l) => l.split(BT));

if (UNIT) {
  const checks = [];
  const ck = (n, c) => checks.push([n, !!c]);
  const eveT = TBL('ElevenGift3Data.txt');
  const aprT = TBL('AprilFoolsYuanJingData.txt');
  const sums = M.yjTableSizes();

  // ---- 1. 配置行解析 ----------------------------------------------------------------
  ck('两表各 16 数据行（' + JSON.stringify(sums) + '）', sums.eve === 16 && sums.apr === 16 && eveT.length === 16 && aprT.length === 16);
  ck('yjRows(eve) 的 id 逐条等于表 id（按数值升序）',
    M.yjRows('eve').map((r) => r.id).join(',') === eveT.map((r) => String(r[0]).trim()).sort((a, b) => Number(a) - Number(b)).join(','));
  ck('yjRows(apr) 的 id 逐条等于表 id',
    M.yjRows('apr').map((r) => r.id).join(',') === aprT.map((r) => String(r[0]).trim()).sort((a, b) => Number(a) - Number(b)).join(','));
  ck('yjRows 有缓存（两次同一数组引用）', M.yjRows('eve') === M.yjRows('eve') && M.yjRows('apr') === M.yjRows('apr'));
  ck('累充档门槛逐行等于 finishConditionPars（eve 1-15 直读、apr 1-15 取逗号后一段）',
    M.yjRows('eve').slice(0, 15).every((r, i) => r.need === Number(String(eveT[i][2]).trim())) &&
      M.yjRows('apr').slice(0, 15).every((r, i) => r.need === Number(String(aprT[i][2]).split(',')[1])));
  const ev16 = M.yjRowOf('eve', '16');
  const ap16 = M.yjRowOf('apr', '16');
  ck('eve#16 是循环档 step=500 cap=0（F_YuanjingLoopRecharge）',
    !!ev16 && ev16.loop && ev16.cond === 'F_YuanjingLoopRecharge' && ev16.step === 500 && ev16.cap === 0);
  ck('apr#16 是循环档 step=500 cap=8000（f_NewYuanjingLoopRecharge 四段 pars）',
    !!ap16 && ap16.loop && ap16.cond === 'f_NewYuanjingLoopRecharge' && ap16.step === 500 && ap16.cap === 8000);
  ck('16 行条件全部被识别（known=true，不认识的条件永不可领）',
    M.yjRows('eve').every((r) => r.known) && M.yjRows('apr').every((r) => r.known));
  ck('yjRowOf 命中/未命中/空串', !!M.yjRowOf('eve', '1') && M.yjRowOf('eve', '99') === null && M.yjRowOf('eve', '') === null);

  // ---- 2. 奖励串与描述 --------------------------------------------------------------
  const g1 = M.yjAwardsOf(eveT[0][4]);
  ck('awards 解析：eve#1 => I0030056x1 / I0020102x20 / 10004x10',
    g1.length === 3 && g1[0].tempId === 'I0030056' && g1[0].count === 1 && g1[1].count === 20 && g1[2].tempId === '10004' && g1[2].count === 10);
  ck('awards 解析容错：空串/零数/负数一律丢弃', M.yjAwardsOf('').length === 0 && M.yjAwardsOf('a,0;b,-3;c').length === 0);
  ck('两表 16 行 awards 都可解析成 >=1 条', M.yjRows('eve').every((r) => M.yjAwardsOf(r.awards).length >= 1) && M.yjRows('apr').every((r) => M.yjAwardsOf(r.awards).length >= 1));
  ck('describe 每行含 %s 占位（客户端 formatStr(describe, 颜色, list[0].it2)）',
    M.yjRows('eve').every((r) => r.describe.includes('%s')) && M.yjRows('apr').every((r) => r.describe.includes('%s')));
  ck('apr#2 与 eve#2 奖励不同（I0090187 vs I0090079，证明两表各读各的）',
    JSON.stringify(M.yjAwardsOf(M.yjRowOf('apr', '2').awards)) !== JSON.stringify(M.yjAwardsOf(M.yjRowOf('eve', '2').awards)));

  // ---- 3. 累计充值元数（唯一真源 RcState.total）----------------------------------------
  ck('yjTotalOf: 空/undefined => 0', M.yjTotalOf(undefined) === 0 && M.yjTotalOf({}) === 0);
  ck('yjTotalOf 读 recharge.total（45 => 45）', M.yjTotalOf({ recharge: { total: 45 } }) === 45);
  ck('yjTotalOf 负数/小数夹整（-5 => 0，12.7 => 12）', M.yjTotalOf({ recharge: { total: -5 } }) === 0 && M.yjTotalOf({ recharge: { total: 12.7 } }) === 12);

  // ---- 4. 进度与状态 ----------------------------------------------------------------
  const r1 = M.yjRowOf('eve', '1');
  ck('累充档进度 = min(total, need)（5 => 5、80 => 10）', M.yjProgOf(r1, 5) === 5 && M.yjProgOf(r1, 80) === 10);
  ck('循环档进度 = total % step（520 => 20；恰好 500 => 500）', M.yjProgOf(ev16, 520) === 20 && M.yjProgOf(ev16, 500) === 500);
  ck('累充档状态 1/2/3（total=9 => 1、total=10 => 2、已领 => 3）',
    M.yjStatusOf(r1, 9, 0) === 1 && M.yjStatusOf(r1, 10, 0) === 2 && M.yjStatusOf(r1, 10, 1) === 3);
  ck('循环档状态（total=499 => 1、500 => 2、已领 1 次且未到下一档 => 3、1000 => 2）',
    M.yjStatusOf(ev16, 499, 0) === 1 && M.yjStatusOf(ev16, 500, 0) === 2 && M.yjStatusOf(ev16, 500, 1) === 3 && M.yjStatusOf(ev16, 1000, 1) === 2);
  ck('循环档上限 cap（apr cap=8000：已领 16 次 => 3 领满）', M.yjStatusOf(ap16, 8000, 16) === 3);
  ck('未识别条件状态恒 0（不认识的 finishCondition 永不发可领）',
    M.yjStatusOf({ id: 'x', cond: 'F_Unknown', need: 0, step: 0, cap: 0, loop: false, awards: '', describe: '', known: false }, 9999, 0) === 0);

  // ---- 5. 面板包体 --------------------------------------------------------------
  const snap0 = M.yjSnapshot('eve', { recharge: { total: 0 } });
  ck('yjSnapshot 16 行且 id 逐条是配置 id（客户端 showToggleType 不判空）',
    snap0.robotTask.length === 16 && snap0.robotTask.map((x) => x.id).join(',') === M.yjRows('eve').map((r) => r.id).join(','));
  ck('status 只取 1/2/3（客户端 {2:1,1:2,3:3} 排序并据此点亮红点）',
    snap0.robotTask.every((x) => [1, 2, 3].includes(Number(x.status))));
  ck('list 恒 1 条且 it2 是进度数字（renderItem 只读 list[0].it2）',
    snap0.robotTask.every((x) => x.list.length === 1 && typeof x.list[0].it2 === 'number'));
  ck('total=0 时累充档全 1、循环档 1', snap0.robotTask.slice(0, 15).every((x) => x.status === 1) && snap0.robotTask[15].status === 1);
  ck('total=10 时第 1 档变 2（其余仍 1）',
    M.yjSnapshot('eve', { recharge: { total: 10 } }).robotTask[0].status === 2 &&
      M.yjSnapshot('eve', { recharge: { total: 10 } }).robotTask[1].status === 1);
  ck('yjTaskRowOf 未知 id => null、已知 id 与快照同行一致',
    M.yjTaskRowOf('eve', { recharge: { total: 10 } }, 'zzz') === null &&
      JSON.stringify(M.yjTaskRowOf('eve', { recharge: { total: 10 } }, '1')) === JSON.stringify(M.yjSnapshot('eve', { recharge: { total: 10 } }).robotTask[0]));

  // ---- 6. 领取：判定顺序与落账 ------------------------------------------------------
  ck('空 id => no-id', M.yjClaim('eve', {}, '', 0).reason === 'no-id');
  ck('配置无此行 => no-row', M.yjClaim('eve', {}, '99', 0).reason === 'no-row');
  ck('循环标记与配置不符 => bad-flag（拿 16 号走累充档口径必拒）', M.yjClaim('eve', { recharge: { total: 9999 } }, '16', 0).reason === 'bad-flag');
  ck('未达门槛 => not-ready', M.yjClaim('eve', { recharge: { total: 9 } }, '1', 0).reason === 'not-ready');
  ck('已领 => claimed（幂等）', M.yjClaim('eve', { recharge: { total: 10 }, yj: { eve: { '1': 1 } } }, '1', 0).reason === 'claimed');
  const ok1 = M.yjClaim('eve', { recharge: { total: 10 } }, '1', 0);
  ck('达标可领：code=0 + payload{intValue:0,strValue:1}', ok1.ok && ok1.code === 0 && ok1.payload.intValue === 0 && ok1.payload.strValue === '1');
  ck('可领时 grants 与配置 awards 逐条一致',
    ok1.grants.length === 3 && ok1.grants.map((g) => g.tempId + 'x' + g.count).join('|') === 'I0030056x1|I0020102x20|10004x10');
  ck('ledger 键用协议号前缀（1447|1），已领次数 +1', JSON.stringify(ok1.ledger) === JSON.stringify({ '1447|1': 1 }));
  ck('state.yj 只写本族（eve），不动 apr', !!ok1.state.yj.eve['1'] && !ok1.state.yj.apr);
  const okLoop = M.yjClaim('eve', { recharge: { total: 520 } }, '16', 1);
  ck('循环档可领：intValue=1 回执、ledger 1447|16', okLoop.ok && okLoop.payload.intValue === 1 && JSON.stringify(okLoop.ledger) === JSON.stringify({ '1447|16': 1 }));
  const okApr = M.yjClaim('apr', { recharge: { total: 40 } }, '2', 0);
  ck('apr 族 ledger 用 1865|2', okApr.ok && JSON.stringify(okApr.ledger) === JSON.stringify({ '1865|2': 1 }));

  // ---- 7. 复位 ------------------------------------------------------------------
  const pReset = { yj: { eve: { '1': 1, '2': 1 }, apr: { '3': 1 } } };
  ck('yjReset 清两族并返回条目数', M.yjReset(pReset) === 3 && JSON.stringify(pReset.yj) === '{}');
  ck('yjReset(undefined) => 0', M.yjReset(undefined) === 0);

  // ---- 8. 表能力：六个号只在热更表 ----------------------------------------------
  const mmHot = JSON.parse(readFileSync('proto/hot/msgmap.json', 'utf8'));
  const mmOld = JSON.parse(readFileSync('proto/msgmap.json', 'utf8'));
  ck('热更表 1448/1856 resp=RobotAccepttask、1446/1864 resp=Accepttask、1447/1865 req+resp=IntStrMsg',
    mmHot.resp['1448'] === 'RobotAccepttask' && mmHot.resp['1856'] === 'RobotAccepttask' &&
      mmHot.resp['1446'] === 'Accepttask' && mmHot.resp['1864'] === 'Accepttask' &&
      mmHot.req['1447'] === 'IntStrMsg' && mmHot.resp['1447'] === 'IntStrMsg' &&
      mmHot.req['1865'] === 'IntStrMsg' && mmHot.resp['1865'] === 'IntStrMsg');
  ck('老表完全没有 1446/1447/1448/1856/1864/1865（handler 必须 isHot() 门控）',
    [1446, 1447, 1448, 1856, 1864, 1865].every((id) => !mmOld.req[String(id)] && !mmOld.resp[String(id)]));
  const protoHot = readFileSync('proto/hot/gamepb.proto', 'utf8');
  const at = protoHot.slice(protoHot.indexOf('message Accepttask {'));
  ck('Accepttask 字段 list=1/status=2/id=3（客户端 id 比较与状态图都读它，list 是 Int2Msg）',
    at.slice(0, 300).includes('repeated Int2Msg list = 1') && at.slice(0, 300).includes('int32 status = 2') && at.slice(0, 300).includes('string id = 3'));
  const rt = protoHot.slice(protoHot.indexOf('message RobotAccepttask {'));
  ck('RobotAccepttask 字段 robotTask（客户端 yuanJingInfo = e.robotTask）', rt.slice(0, 200).includes('robotTask = 1'));

  // ---- 9. 服务端接线静态断言 ----------------------------------------------------
  const idxSrc = readServerSource();
  ck('1448/1856 用真台账快照（不再是 actRobotPayload 桩）',
    idxSrc.includes("ctx.send(1448, yjSnapshot('eve', ctx.player), 0, uuid)") &&
      idxSrc.includes("ctx.send(1856, yjSnapshot('apr', ctx.player), 0, uuid)") &&
      !idxSrc.includes("ctx.send(1448, actPayload('eve', 'robot'), 0, uuid)"));
  ck('1447/1865 走 yjClaim 真判定并推单行 1446/1864',
    idxSrc.includes("const r = yjClaim('eve', p, d?.strValue, d?.intValue);") &&
      idxSrc.includes("const r = yjClaim('apr', p, d?.strValue, d?.intValue);") &&
      idxSrc.includes('ctx.push(1446, row, 0, 0);') && idxSrc.includes('ctx.push(1864, row, 0, 0);'));
  ck('476 充值成功后推两族全量快照（进度/红点只由 1448/1856 刷新）',
    idxSrc.includes("ctx.push(1448, yjSnapshot('eve', p), 0, 0);") && idxSrc.includes("ctx.push(1856, yjSnapshot('apr', p), 0, 0);"));

  const pass = checks.filter(([, v]) => v).length;
  for (const [n, v] of checks) console.log((v ? '  ok ' : 'FAIL ') + n);
  console.log('unit ' + pass + '/' + checks.length);
  console.log(pass === checks.length ? 'PASS yuanjing-unit' : 'FAIL yuanjing-unit');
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
const HAS_GIFT3 = !!msgmap.resp?.['1448'] && !!msgmap.resp?.['1447'];
console.log('probe: 表=' + DIR + ' gift3=' + HAS_GIFT3);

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
if (!me) { console.log('FAIL yuanjing-e2e (world 里没有玩家)'); process.exit(1); }
const checks = [];
const ck = (n, c) => checks.push([n, !!c]);
const login = async (c) => { await c.opened; await c.send(1, { accId: me.accountId }); await c.send(3, { str: me.id }); };
const gm = async (c, cmd) => { c.fire(9, { str: cmd }); await sleep(340); };
// 本地模拟充值：via=yuanjing(intValue3=1) 按 RechargeData.rmb 扣 11003（第 226 轮口径），同 rechargeId 3 秒内连发算幂等重复。
const buy = async (c, rechargeId) => {
  c.resps.length = 0;
  const r = await c.send(476, { intValue: rechargeId, intValue2: 0, intValue3: 1 }, 4000);
  return r;
};
const pushOf = (c, mid) => [...c.allOf(mid)].reverse().find((x) => x.uuid === 0 && x.body.length > 0);
// 服务端在 476 回执之后才 push 全量快照/单行推送，回执与推送是两个独立帧，
// 负载高时推送会晚于 await 返回 ⇒ 必须按条件有界轮询（第 265 轮假红根因，与 team_fuben 同型）。
const waitPushOf = async (c, mid, ms = 2000) => {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) { const f = pushOf(c, mid); if (f) return f; await sleep(25); }
  return pushOf(c, mid);
};

const A = client('A');
await login(A);
await gm(A, 'yjReset');
A.resps.length = 0;

if (HAS_GIFT3) {
  // ---- 1. 面板基线：1448 ---------------------------------------------------------
  const b1448 = await A.send(1448, {});
  const rt0 = b1448?.d?.robotTask ?? [];
  ck('1448 回 RobotAccepttask 且 16 行（code=0）', !!b1448 && b1448.code === 0 && rt0.length === 16);
  const cfgIds = TBL('ElevenGift3Data.txt').map((r) => String(r[0]).trim()).sort((a, b) => Number(a) - Number(b));
  ck('1448 的 id 逐条等于 ElevenGift3Data 行 id（下发非配置 id 会让 showToggleType 崩）',
    rt0.map((x) => String(x.id)).join(',') === cfgIds.join(','));
  ck('1448 status 只取 1/2/3 且 list[0].it2 是数字',
    rt0.every((x) => [1, 2, 3].includes(Number(x.status))) && rt0.every((x) => typeof Number((x.list ?? [])[0]?.it2) === 'number'));

  // ---- 2. 充值前置 + 476 到账后推全量快照 ----------------------------------------
  await gm(A, 'addItem,11003,3000');
  const r476 = await buy(A, 2001);
  ck('476 via=yuanjing 用 11003 真付 10 元（code=0）', !!r476 && r476.code === 0);
  const p1448 = await waitPushOf(A, 1448);
  ck('476 成功后服务器主动推 1448 全量快照（uuid=0）', !!p1448);
  const afterBuy = p1448 ? dec(1448, p1448.body).robotTask ?? [] : [];
  ck('累计充值 >= 10 后第 1 档变可领（status=2）', Number((afterBuy[0] ?? {}).status) === 2);

  // ---- 3. 领取 1447：成功 / 幂等 / 两类别错配 ------------------------------------
  A.resps.length = 0;
  const c1 = await A.send(1447, { intValue: 0, strValue: '1' });
  ck('1447 领第 1 档成功（code=0，回执 intValue=0/strValue=1）',
    !!c1 && c1.code === 0 && Number(c1.d.intValue) === 0 && String(c1.d.strValue) === '1');
  const p1446 = await waitPushOf(A, 1446);
  const d1446 = p1446 ? dec(1446, p1446.body) : {};
  ck('领奖后推 1446 单行且 id=1、status=3（客户端无回调，只能靠这一帧刷新）',
    !!p1446 && String(d1446.id) === '1' && Number(d1446.status) === 3);
  ck('奖励真进背包（S2C_10 背包帧 + S2C_33 获得提示）', A.allOf(10).length >= 1 && A.allOf(33).length >= 1);
  A.resps.length = 0;
  const c1b = await A.send(1447, { intValue: 0, strValue: '1' });
  ck('重复领第 1 档被拒（code=-1，幂等）', !!c1b && c1b.code === -1);
  A.resps.length = 0;
  const cFlag = await A.send(1447, { intValue: 0, strValue: '16' });
  ck('16 号是循环档、intValue=0 传入被拒（code=-1，bad-flag）', !!cFlag && cFlag.code === -1);
  A.resps.length = 0;
  const cBad = await A.send(1447, { intValue: 0, strValue: '999' });
  ck('未知配置 id 被拒（code=-1）', !!cBad && cBad.code === -1);

  // ---- 4. 愚人节族：1856 / 1865 ------------------------------------------------
  const b1856 = await A.send(1856, {});
  ck('1856 回 16 行且 id 逐条等于 AprilFoolsYuanJingData 行 id',
    !!b1856 && (b1856.d.robotTask ?? []).length === 16 &&
      (b1856.d.robotTask ?? []).map((x) => String(x.id)).join(',') ===
        TBL('AprilFoolsYuanJingData.txt').map((r) => String(r[0]).trim()).sort((a, b) => Number(a) - Number(b)).join(','));
  const r476b = await buy(A, 2002);
  ck('再充 30 元（476 code=0）', !!r476b && r476b.code === 0);
  A.resps.length = 0;
  const c2 = await A.send(1865, { intValue: 0, strValue: '2' });
  ck('1865 领第 2 档成功（门槛 40 元已满足）', !!c2 && c2.code === 0 && String(c2.d.strValue) === '2');
  const p1864 = await waitPushOf(A, 1864);
  const d1864 = p1864 ? dec(1864, p1864.body) : {};
  ck('1864 单行推送 id=2、status=3', !!p1864 && String(d1864.id) === '2' && Number(d1864.status) === 3);
  A.resps.length = 0;
  const c2b = await A.send(1865, { intValue: 0, strValue: '2' });
  ck('重复领第 2 档被拒（code=-1）', !!c2b && c2b.code === -1);

  // ---- 5. 循环档：累计充值跨过 500 元后可领一次 --------------------------------
  await buy(A, 2003); await buy(A, 2004); await buy(A, 2005);
  A.resps.length = 0;
  const cl = await A.send(1865, { intValue: 1, strValue: '16' });
  ck('循环档 16 号在累计 >= 500 元后可领（intValue=1 回执）',
    !!cl && cl.code === 0 && Number(cl.d.intValue) === 1 && String(cl.d.strValue) === '16');
  // 循环档「重复领」的判据是「下一档是否已达成」：同档位内再领必拒；若累计又跨过下一个 500 元，则允许再领一次。
  // 探针不假设 world 里的历史累计（多次复跑会累加），按服务端刚推的 status 分支断言。
  const st16 = Number(dec(1864, ((await waitPushOf(A, 1864)) ?? { body: Buffer.alloc(0) }).body).status ?? 0);
  A.resps.length = 0;
  const clb = await A.send(1865, { intValue: 1, strValue: '16' });
  if (st16 === 3) ck('未满下一档时重复领被拒（code=-1，status=3）', !!clb && clb.code === -1);
  else ck('已跨过下一档时可再领一次（status=' + st16 + '），领后立刻转 3', !!clb && clb.code === 0);

  // ---- 6. 复位：yjReset 后第 1 档回到可领 --------------------------------------
  await gm(A, 'yjReset');
  const bReset = await A.send(1448, {});
  const rtR = bReset?.d?.robotTask ?? [];
  ck('yjReset 后第 1 档回到 status=2（累计充值不清、只清已领）', Number((rtR[0] ?? {}).status) === 2);
} else {
  // 老表连 RobotAccepttask / Accepttask 都没有 ⇒ 1448/1856 零下发，1447/1865 只回 code 帧。
  ck('老表：1448/1856 不下发（表里没有 RobotAccepttask）', A.allOf(1448).length === 0 && A.allOf(1856).length === 0);
  A.resps.length = 0;
  await A.send(1447, { intValue: 0, strValue: '1' });
  await A.send(1865, { intValue: 0, strValue: '2' });
  await sleep(600);
  const f1447 = A.allOf(1447);
  const f1865 = A.allOf(1865);
  ck('老表：1447/1865 只回 code=0 空正文（isHot() 门控）',
    f1447.length >= 1 && f1865.length >= 1 && f1447.every((x) => x.body.length === 0 && x.code === 0) &&
      f1865.every((x) => x.body.length === 0 && x.code === 0));
  ck('老表：不推 1446/1864', A.allOf(1446).length === 0 && A.allOf(1864).length === 0);
}

await gm(A, 'yjReset');
A.close();

const pass = checks.filter(([, v]) => v).length;
for (const [n, v] of checks) console.log((v ? '  ok ' : 'FAIL ') + n);
console.log('e2e ' + pass + '/' + checks.length);
console.log(pass === checks.length ? 'PASS yuanjing-e2e' : 'FAIL yuanjing-e2e');
process.exit(pass === checks.length ? 0 : 1);
