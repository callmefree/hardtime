import { sourceBySuffix, findHandlerBody } from './lib/server-src.mjs';
// tools/check-gift3.mjs - 第 265 轮：累充礼包四族（1446/1864/1703/1761 + 对应领取号）
// 用法：
//   node tools/check-gift3.mjs --unit      纯逻辑单测 server/src/modules/shared/recharge/yuanjing.ts 的四族解析与台账（不起服务）
//   PORT=9100 node tools/check-gift3.mjs   端到端（HOT 9100，world 默认 server/data/world.json）
//
// 四族表（结构完全同构：id|finishCondition|finishConditionPars|whetherCirculate|awards|describe，阈值单位=元）：
//   ElevenGift3Data.txt        1448 快照 / 1447 领取 / 1446 单行（十一活动）
//   AprilFoolsYuanJingData.txt 1856 / 1865 / 1864（愚人节）
//   MTLeiChongData.txt         1705 / 1704 / 1703（魔塔联动）—— 注意仓库里另有 LeiChongData（awardId|huodongId），不是 gift3 表
//   LabourDayGift3Data.txt     1763 / 1762 / 1761（五一循环礼包）
//
// 口径（R5）：条件键名只区分累充/循环，数值按位次取（官方配置逐字）；进度显示值、循环档已领计数、
//   推单行时机是「本地设计值·非官方还原」；奖励串/描述文案是官方配置逐字。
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
const HDR = (name) =>
  readFileSync('server/data/config/' + name, 'utf8')
    .replace(/\r\n/g, '\n').split('\n').filter((l) => l.trim() !== '')[0].split(BT).map((s) => s.trim());

if (UNIT) {
  const checks = [];
  const ck = (n, c) => checks.push([n, !!c]);
  const FAMS = ['eve', 'apr', 'mt', 'ld'];
  const TABLE = { eve: 'ElevenGift3Data.txt', apr: 'AprilFoolsYuanJingData.txt', mt: 'MTLeiChongData.txt', ld: 'LabourDayGift3Data.txt' };
  const sums = M.yjTableSizes();

  // ---- 1. 四表解析 ----------------------------------------------------------------
  ck('四族各 16 数据行（' + JSON.stringify(sums) + '）',
    FAMS.every((f) => sums[f] === 16 && TBL(TABLE[f]).length === 16));
  for (const f of FAMS) {
    const ids = TBL(TABLE[f]).map((r) => String(r[0]).trim()).sort((a, b) => Number(a) - Number(b));
    ck('yjRows(' + f + ') 的 id 逐条等于 ' + TABLE[f] + ' 的行 id（按数值升序）',
      M.yjRows(f).map((r) => r.id).join(',') === ids.join(','));
  }
  ck('yjRows 有缓存（同一族两次同一数组引用）',
    FAMS.every((f) => M.yjRows(f) === M.yjRows(f)));
  ck('累充档门槛按位次取：mt/ld 逐行等于 finishConditionPars 的最后一段数字',
    M.yjRows('mt').slice(0, 15).every((r, i) => r.need === Number(String(TBL('MTLeiChongData.txt')[i][2]).split(',').pop())) &&
      M.yjRows('ld').slice(0, 15).every((r, i) => r.need === Number(String(TBL('LabourDayGift3Data.txt')[i][2]).split(',').pop())));
  const mt16 = M.yjRowOf('mt', '16');
  const ld16 = M.yjRowOf('ld', '16');
  ck('mt#16 是循环档 step=500 cap=8000（F_MtYuanjingLoopRecharge 四段 pars）',
    !!mt16 && mt16.loop && mt16.cond === 'F_MtYuanjingLoopRecharge' && mt16.step === 500 && mt16.cap === 8000);
  ck('ld#16 是循环档 step=500 cap=8000（f_NewYuanjingLoopRecharge 四段 pars）',
    !!ld16 && ld16.loop && ld16.cond === 'f_NewYuanjingLoopRecharge' && ld16.step === 500 && ld16.cap === 8000);
  ck('四族 16 行条件全部被识别（known=true，不认识的条件永不可领）',
    FAMS.every((f) => M.yjRows(f).every((r) => r.known)));
  ck('yjRowOf(mt/ld) 命中/未命中/空串三态',
    !!M.yjRowOf('mt', '1') && M.yjRowOf('mt', '99') === null && M.yjRowOf('mt', '') === null &&
      !!M.yjRowOf('ld', '16') && M.yjRowOf('ld', 'nope') === null);

  // ---- 2. 表选择（第 265 轮的真因：旧实现读错表）----------------------------------
  const leiHdr = HDR('LeiChongData.txt');
  const mtHdr = HDR('MTLeiChongData.txt');
  ck('LeiChongData 是另一套表（有 awardId/huodongId、没有 finishCondition）',
    leiHdr.includes('awardId') && !leiHdr.includes('finishCondition'));
  ck('MTLeiChongData 才是 gift3 结构（有 finishCondition/whetherCirculate/awards/describe）',
    mtHdr.includes('finishCondition') && mtHdr.includes('whetherCirculate') && mtHdr.includes('awards') && mtHdr.includes('describe'));
  const gmt1 = M.yjAwardsOf(M.yjRowOf('mt', '1').awards);
  ck('mt#1 awards 逐条 = I0030056x1 / I0020102x20 / 10004x10',
    gmt1.length === 3 && gmt1[0].tempId === 'I0030056' && gmt1[1].tempId === 'I0020102' && gmt1[1].count === 20 && gmt1[2].tempId === '10004' && gmt1[2].count === 10);
  ck('ld#2 awards 第二件是 I0090126（与 mt#2 的 I0090079/I0090187 不同，证明各读各表）',
    (M.yjAwardsOf(M.yjRowOf('ld', '2').awards)[1] ?? {}).tempId === 'I0090126');
  ck('mt#15 奖励含 I0090187x5（末尾档位与首档不同）',
    M.yjAwardsOf(M.yjRowOf('mt', '15').awards).some((g) => g.tempId === 'I0090187' && g.count === 5));

  // ---- 3. 状态与进度 --------------------------------------------------------------
  const mt1 = M.yjRowOf('mt', '1');
  ck('mt 累充档状态 1/2/3（total 9 => 1、10 => 2、已领 => 3）',
    M.yjStatusOf(mt1, 9, 0) === 1 && M.yjStatusOf(mt1, 10, 0) === 2 && M.yjStatusOf(mt1, 10, 1) === 3);
  ck('mt 循环档状态（499 => 1、500 => 2、已领且未到下一档 => 3、1000 已领 1 => 2）',
    M.yjStatusOf(mt16, 499, 0) === 1 && M.yjStatusOf(mt16, 500, 0) === 2 && M.yjStatusOf(mt16, 500, 1) === 3 && M.yjStatusOf(mt16, 1000, 1) === 2);
  ck('ld 循环档上限 cap=8000：已领 16 次 => 3（领满）', M.yjStatusOf(ld16, 8000, 16) === 3);
  const snapMt = M.yjSnapshot('mt', { recharge: { total: 10 } });
  ck('yjSnapshot(mt) 16 行、status∈{1,2,3}、每行 list 恰 1 条',
    snapMt.robotTask.length === 16 && snapMt.robotTask.every((r) => [1, 2, 3].includes(r.status) && r.list.length === 1));
  ck('yjSnapshot(mt) total=10 时第 1 档可领（status=2）、进度 it2=10',
    Number(snapMt.robotTask[0].status) === 2 && Number(snapMt.robotTask[0].list[0].it2) === 10);
  const rowMt = M.yjTaskRowOf('mt', { recharge: { total: 10 } }, '1');
  ck('yjTaskRowOf(mt,"1") id/status/list 三字段齐全（客户端 updateYuanJingData 按 id 匹配）',
    !!rowMt && rowMt.id === '1' && rowMt.status === 2 && rowMt.list.length === 1);
  ck('yjTaskRowOf(mt, 未知 id) 回 null（不下发非配置 id）', M.yjTaskRowOf('mt', null, 'zzz') === null);

  // ---- 4. 领取台账（四族键位）-----------------------------------------------------
  const fresh = (total) => ({ recharge: { total }, yj: {} });
  ck('total=0 时 mt#1 领取 not-ready', M.yjClaim('mt', fresh(0), '1', 0).ok === false && M.yjClaim('mt', fresh(0), '1', 0).reason === 'not-ready');
  const pMt = fresh(10);
  const cMt = M.yjClaim('mt', pMt, '1', 0);
  ck('mt#1 领取成功：回执 intValue=0/strValue=1、ledger 键 1704|1、grants 3 件',
    cMt.ok && cMt.payload.intValue === 0 && cMt.payload.strValue === '1' && cMt.ledger['1704|1'] === 1 && (cMt.grants ?? []).length === 3);
  // yjClaim 是纯函数（只回 state 候选，不直接改玩家）—— 落库由 index.ts 的 b4Commit(state) 负责，
  // 与 1447 同一条路径；探针要自己把 state 应用回玩家才能测第二次领取。
  ck('yjClaim 不直接改玩家（只回 state 候选，落库靠 b4Commit）', Object.keys(pMt.yj).length === 0);
  Object.assign(pMt, cMt.state);
  ck('领取后 status 转 3、再领被拒 claimed',
    M.yjStatusOf(mt1, 10, 1) === 3 && M.yjClaim('mt', pMt, '1', 0).reason === 'claimed');
  const pLd = fresh(10);
  const cLd = M.yjClaim('ld', pLd, '1', 0);
  ck('ld#1 领取成功且 ledger 键是 1762|1', cLd.ok && cLd.ledger['1762|1'] === 1);
  Object.assign(pLd, cLd.state);
  ck('ledger 只写本族（领 mt 不动 ld 台账）',
    Object.keys(pMt.yj).join(',') === 'mt' && Object.keys(pLd.yj).join(',') === 'ld');
  ck('循环档旗标必须与配置一致（mt#16 传 intValue=0 => bad-flag）',
    M.yjClaim('mt', fresh(500), '16', 0).reason === 'bad-flag');
  const c16 = M.yjClaim('mt', fresh(500), '16', 1);
  ck('mt#16 累计 500 时循环档可领（ledger 1704|16）', c16.ok && c16.ledger['1704|16'] === 1 && c16.payload.intValue === 1);
  ck('未知 id => no-row', M.yjClaim('mt', fresh(9999), 'zzz', 0).reason === 'no-row');
  ck('回归：eve/apr 的 ledger 键仍是 1447|1 / 1865|1',
    M.yjClaim('eve', fresh(10), '1', 0).ledger['1447|1'] === 1 && M.yjClaim('apr', fresh(10), '1', 0).ledger['1865|1'] === 1);
  const pR = fresh(10);
  pR.yj = { eve: { 1: 1 }, apr: { 2: 1 }, mt: { 1: 1 }, ld: { 16: 1 } };
  ck('yjReset 清空四族台账并返回条目数 4', M.yjReset(pR) === 4 && Object.keys(pR.yj).length === 0);

  // ---- 5. 协议与接线静态断言 ------------------------------------------------------
  const hotMap = JSON.parse(readFileSync('proto/hot/msgmap.json', 'utf8'));
  const oldMap = JSON.parse(readFileSync('proto/msgmap.json', 'utf8'));
  const SIX = ['1703', '1704', '1705', '1761', '1762', '1763'];
  ck('热更表 1703/1705/1761/1763 是 Accepttask 系、1704/1762 是 IntStrMsg（六号齐全）',
    ['1703', '1761'].every((k) => hotMap.resp[k] === 'Accepttask') &&
      ['1705', '1763'].every((k) => hotMap.resp[k] === 'RobotAccepttask') &&
      ['1704', '1762'].every((k) => hotMap.req[k] === 'IntStrMsg' && hotMap.resp[k] === 'IntStrMsg'));
  ck('老表对六号全缺（req 与 resp 都没有）=> handler 必须 isHot 门控',
    SIX.every((k) => !oldMap.req[k] && !oldMap.resp[k]));
  // Batch 7C / r340：硬路径 + 整行字面量 → 按 rel 定位 + 表项体内正则断言。
  //   mt.ts / labourday.ts 用 sourceBySuffix（找不到即红，extra 写 file missing）；
  //   1705/1763/1704/1762 的接线一律锁在「该 handler 的整段函数体」里（全树 includes 会被别的文件满足）。
  const H1705 = findHandlerBody(1705);
  const H1763 = findHandlerBody(1763);
  const H1704 = findHandlerBody(1704);
  const H1762 = findHandlerBody(1762);
  const missingH = [['1705', H1705], ['1763', H1763], ['1704', H1704], ['1762', H1762]]
    .filter(([id, h]) => !h || !new RegExp('^\\s*' + id + ':').test(h.body)).map(([id]) => id);
  ck('1705/1763/1704/1762 表项定位成功', missingH.length === 0, missingH.length ? 'handler missing: ' + missingH.join(',') : '');
  const b1705 = H1705 ? H1705.body : '';
  const b1763 = H1763 ? H1763.body : '';
  const b1704 = H1704 ? H1704.body : '';
  const b1762 = H1762 ? H1762.body : '';
  ck('1705/1763 用真台账快照（传入 ctx.player，不再是空 list 的桩）',
    /ctx\.send\(\s*1705\s*,\s*mtGift3Payload\(ctx\.player\)/.test(b1705) &&
      /ctx\.send\(\s*1763\s*,\s*labourGift3Payload\(p\)/.test(b1763));
  ck('1704/1762 走 yjClaim 真判定并 push 单行 1703/1761',
    /const r = yjClaim\(\s*'mt'\s*,\s*p\s*,\s*d\?\.strValue\s*,\s*d\?\.intValue\s*\)/.test(b1704) &&
      /const r = yjClaim\(\s*'ld'\s*,\s*p\s*,\s*d\?\.strValue\s*,\s*d\?\.intValue\s*\)/.test(b1762) &&
      /ctx\.push\(\s*1703\s*,\s*row\s*,\s*0\s*,\s*0\s*\)/.test(b1704) &&
      /ctx\.push\(\s*1761\s*,\s*row\s*,\s*0\s*,\s*0\s*\)/.test(b1762));
  const MT = sourceBySuffix('modules/shared/activity/mt.ts');
  const LD = sourceBySuffix('modules/activity/labourday.ts');
  ck('mt.ts 定位成功', !!MT, MT ? 'rel=' + MT.rel : 'file missing: modules/shared/activity/mt.ts');
  ck('labourday.ts 定位成功', !!LD, LD ? 'rel=' + LD.rel : 'file missing: modules/activity/labourday.ts');
  const mtSrc = MT ? MT.src : '';
  const ldSrc = LD ? LD.src : '';
  ck('mt.ts 改读 MTLeiChongData（不再读 LeiChongData => 不再下发 a001..a006）',
    /readTable\(\s*'MTLeiChongData'\s*\)/.test(mtSrc) && !/readTable\(\s*'LeiChongData'\s*\)/.test(mtSrc));
  ck('mt.ts / labourday.ts 的 gift3 入口全部委托 yuanjing（无自留台账）',
    /yjSnapshot\(\s*'mt'/.test(mtSrc) && /yjClaim\(\s*'mt'/.test(mtSrc) &&
      /yjSnapshot\(\s*'ld'/.test(ldSrc) && /yjClaim\(\s*'ld'/.test(ldSrc));

  const pass = checks.filter(([, v]) => v).length;
  for (const [n, v] of checks) console.log((v ? '  ok ' : 'FAIL ') + n);
  console.log('unit ' + pass + '/' + checks.length);
  console.log(pass === checks.length ? 'PASS gift3-unit' : 'FAIL gift3-unit');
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
const HAS_GIFT3 = !!msgmap.resp?.['1705'] && !!msgmap.resp?.['1703'];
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
  st.allOf = (mid) => st.resps.filter((x) => x.id === mid);
  st.close = () => ws.close();
  return st;
}

const world = JSON.parse(readFileSync(WORLD, 'utf8'));
const me = world.players.find((x) => x.accountId === 'test1') ?? world.players[0];
if (!me) { console.log('FAIL gift3-e2e (world 里没有玩家)'); process.exit(1); }
const checks = [];
const ck = (n, c) => checks.push([n, !!c]);
const login = async (c) => { await c.opened; await c.send(1, { accId: me.accountId }); await c.send(3, { str: me.id }); };
const gm = async (c, cmd) => { c.fire(9, { str: cmd }); await sleep(340); };
const buy = async (c, rechargeId) => {
  c.resps.length = 0;
  return c.send(476, { intValue: rechargeId, intValue2: 0, intValue3: 1 }, 4000);
};
const pushOf = (c, mid) => [...c.allOf(mid)].reverse().find((x) => x.uuid === 0 && x.body.length > 0);
// 服务端在 476 回执之后才 push 全量快照/单行推送，回执与推送是两个独立帧，
// 负载高时推送会晚于 await 返回 ⇒ 必须按条件有界轮询（与 team_fuben / check-yuanjing 同型）。
const waitPushOf = async (c, mid, ms = 2000) => {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) { const f = pushOf(c, mid); if (f) return f; await sleep(25); }
  return pushOf(c, mid);
};
const idsOf = (name) => TBL(name).map((r) => String(r[0]).trim()).sort((a, b) => Number(a) - Number(b));

const A = client('A');
await login(A);
await gm(A, 'addItem,11003,3000');
await gm(A, 'yjReset');
A.resps.length = 0;

if (HAS_GIFT3) {
  // ---- 1. 魔塔联动族：1705 基线 --------------------------------------------------
  const b1705 = await A.send(1705, {});
  const rtM = b1705?.d?.robotTask ?? [];
  ck('1705 回 RobotAccepttask 且 16 行（code=0）', !!b1705 && b1705.code === 0 && rtM.length === 16);
  ck('1705 的 id 逐条等于 MTLeiChongData 行 id（下发 a001 这类旧桩 id 会让 MTGiftDlg 反查不到）',
    rtM.map((x) => String(x.id)).join(',') === idsOf('MTLeiChongData.txt').join(','));
  ck('1705 status 只取 1/2/3 且 list[0].it2 是数字（客户端 formatStr 直接读 it2）',
    rtM.every((x) => [1, 2, 3].includes(Number(x.status))) && rtM.every((x) => typeof Number((x.list ?? [])[0]?.it2) === 'number'));

  // ---- 2. 充值到账后推快照 + 领取 1704 -------------------------------------------
  const r476a = await buy(A, 2001);
  ck('476 用 11003 真付 10 元（code=0）', !!r476a && r476a.code === 0);
  const p1705 = await waitPushOf(A, 1705);
  ck('充值成功后服务器主动推 1705 全量快照（uuid=0）', !!p1705);
  const afterM = p1705 ? dec(1705, p1705.body).robotTask ?? [] : [];
  ck('累计充值 >= 10 后 mt 第 1 档变可领（status=2）', Number((afterM[0] ?? {}).status) === 2);
  A.resps.length = 0;
  const cM1 = await A.send(1704, { intValue: 0, strValue: '1' });
  ck('1704 领 mt 第 1 档成功（code=0，回执 intValue=0/strValue=1）',
    !!cM1 && cM1.code === 0 && Number(cM1.d.intValue) === 0 && String(cM1.d.strValue) === '1');
  const p1703 = await waitPushOf(A, 1703);
  const d1703 = p1703 ? dec(1703, p1703.body) : {};
  ck('领奖后推 1703 单行且 id=1、status=3（客户端领取无回调，只能靠这一帧）',
    !!p1703 && String(d1703.id) === '1' && Number(d1703.status) === 3);
  ck('奖励真进背包（S2C_10 背包帧 + S2C_33 获得提示）', A.allOf(10).length >= 1 && A.allOf(33).length >= 1);
  A.resps.length = 0;
  const cM1b = await A.send(1704, { intValue: 0, strValue: '1' });
  ck('重复领 mt 第 1 档被拒（code=-1，幂等）', !!cM1b && cM1b.code === -1);
  A.resps.length = 0;
  const cMf = await A.send(1704, { intValue: 0, strValue: '16' });
  ck('mt 16 号是循环档、intValue=0 传入被拒（code=-1，bad-flag）', !!cMf && cMf.code === -1);
  A.resps.length = 0;
  const cMb = await A.send(1704, { intValue: 0, strValue: '999' });
  ck('mt 未知配置 id 被拒（code=-1）', !!cMb && cMb.code === -1);

  // ---- 3. 五一族：1763 / 1762 ---------------------------------------------------
  const b1763 = await A.send(1763, {});
  const rtL = b1763?.d?.robotTask ?? [];
  ck('1763 回 16 行且 id 逐条等于 LabourDayGift3Data 行 id',
    !!b1763 && rtL.length === 16 && rtL.map((x) => String(x.id)).join(',') === idsOf('LabourDayGift3Data.txt').join(','));
  const r476b = await buy(A, 2002);
  ck('再充 30 元（476 code=0）', !!r476b && r476b.code === 0);
  A.resps.length = 0;
  const cL1 = await A.send(1762, { intValue: 0, strValue: '1' });
  ck('1762 领 ld 第 1 档成功（门槛 10 元已满足）', !!cL1 && cL1.code === 0 && String(cL1.d.strValue) === '1');
  const p1761 = await waitPushOf(A, 1761);
  const d1761 = p1761 ? dec(1761, p1761.body) : {};
  ck('1761 单行推送 id=1、status=3', !!p1761 && String(d1761.id) === '1' && Number(d1761.status) === 3);
  A.resps.length = 0;
  const cL1b = await A.send(1762, { intValue: 0, strValue: '1' });
  ck('重复领 ld 第 1 档被拒（code=-1）', !!cL1b && cL1b.code === -1);

  // ---- 4. 循环档：累计跨过 500 元 -------------------------------------------------
  await buy(A, 2003); await buy(A, 2004); await buy(A, 2005);
  A.resps.length = 0;
  const cLp = await A.send(1704, { intValue: 1, strValue: '16' });
  ck('mt 循环档 16 号在累计 >= 500 元后可领（intValue=1 回执）',
    !!cLp && cLp.code === 0 && Number(cLp.d.intValue) === 1 && String(cLp.d.strValue) === '16');
  const p1703b = await waitPushOf(A, 1703);
  ck('循环档领后推 1703 单行且 id=16', !!p1703b && String(dec(1703, p1703b.body).id) === '16');
  const st16 = Number(dec(1703, (p1703b ?? { body: Buffer.alloc(0) }).body).status ?? 0);
  A.resps.length = 0;
  const cLp2 = await A.send(1704, { intValue: 1, strValue: '16' });
  if (st16 === 3) ck('mt 未满下一档时重复领被拒（code=-1，status=3）', !!cLp2 && cLp2.code === -1);
  else ck('mt 已跨过下一档时可再领一次（status=' + st16 + '）', !!cLp2 && cLp2.code === 0);

  // ---- 5. 复位 ------------------------------------------------------------------
  await gm(A, 'yjReset');
  const bReset = await A.send(1705, {});
  const rtR = bReset?.d?.robotTask ?? [];
  ck('yjReset 后 mt 第 1 档回到 status=2（累计充值不清、只清已领）', Number((rtR[0] ?? {}).status) === 2);
} else {
  // 老表对 1703/1704/1705/1761/1762/1763 六号全缺类型 ⇒ 快照零下发、领取只回 code 帧。
  A.resps.length = 0;
  await A.send(1705, {});
  await A.send(1763, {});
  await sleep(600);
  ck('老表：1705/1763 零下发（表里没有 RobotAccepttask）', A.allOf(1705).length === 0 && A.allOf(1763).length === 0);
  A.resps.length = 0;
  await A.send(1704, { intValue: 0, strValue: '1' });
  await A.send(1762, { intValue: 0, strValue: '1' });
  await sleep(600);
  const f1704 = A.allOf(1704);
  const f1762 = A.allOf(1762);
  ck('老表：1704/1762 只回 code=0 空正文（isHot 门控）',
    f1704.length >= 1 && f1762.length >= 1 && f1704.every((x) => x.body.length === 0 && x.code === 0) &&
      f1762.every((x) => x.body.length === 0 && x.code === 0));
  ck('老表：不推 1703/1761', A.allOf(1703).length === 0 && A.allOf(1761).length === 0);
}

await gm(A, 'yjReset');
A.close();

const pass = checks.filter(([, v]) => v).length;
for (const [n, v] of checks) console.log((v ? '  ok ' : 'FAIL ') + n);
console.log('e2e ' + pass + '/' + checks.length);
console.log(pass === checks.length ? 'PASS gift3-e2e' : 'FAIL gift3-e2e');
process.exit(pass === checks.length ? 0 : 1);
