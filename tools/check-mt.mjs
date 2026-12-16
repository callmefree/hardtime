// tools/check-mt.mjs - 第 92 轮 / 第 19 轮：魔塔联动 MT（HOT 表 1681-1725）
// 用法：
//   node tools/check-mt.mjs --unit          纯逻辑单测 server/src/modules/shared/activity/mt.ts（不起服务）
//   PROTO_DIR=hot PORT=9106 node tools/check-mt.mjs
// 断言依据（client-hot bundle 抠出来的消费者）：
//   MTManager.dealMsg_1702 只有 it==1 才批量拉 1681/1683/1687/1692/1721/1695{str:'1'}/1685{it:0}/1685{it:1}。
//   MTManager.dealMsg_1700 记 openVerNum，决定 MTSignedData/MTPassData/MTAwardData 的 verNum 过滤。
//   MTSignedDlg  1681.awards[].qdIndex=MTSignedData.day（1/2/3 state：未开启/可领/已领）；
//                1682{intValue:0 每日/1 累计, strValue:id} 回 IntStrs.strs，客户端拿 strs 反查 item。
//   MTPassDlg    1683.list[].it1=MTPassData.id(int) / it2 免费档 / it3 超级档；1684{it1:-1,it2:0|1} 不传档位 id。
//   MTGiftDlg    1685.list[]={strValue:id,intValue:已购}；1686 只结算 currPrice==0 的免费档。
//   MTShopDlg    1687.ydAllcount=背包兑换币实时数量；1688{intValue:数量,strValue:id} 无 resp 类型 -> 只读 code。
//   MTTaskDlg    1692.robotTask[].id=MTTaskData.id（字符串）、status 2 可领；1694 领奖只读 code。
//   MTChouJiangDlg 1695.zhongJiangCount 必须覆盖该池每一行（客户端 filter()[0].intValue 无判空）。
//   MTFubenView  1721.mTRoleData 必须 3 条（e[0..2].isSearchFor 不判空）。
import WebSocket from 'ws';
import protobuf from 'protobufjs';
import { readFileSync } from 'node:fs';

const UNIT = process.argv.includes('--unit');
const SEP = String.fromCharCode(96);

const report = (checks, name) => {
  let pass = 0;
  for (const [, v] of checks) { if (v) pass++; }
  for (const [n, v] of checks) console.log((v ? '  ok ' : 'FAIL ') + n);
  console.log('unit ' + pass + '/' + checks.length);
  console.log(pass === checks.length ? 'PASS ' + name : 'FAIL ' + name);
  process.exit(pass === checks.length ? 0 : 1);
};

const SEPM = String.fromCharCode(96);
/** 按列名读 server/data/config/<name>.txt（缺表返回 []，不抛）。 */
const mtRows = (name) => {
  let txt = '';
  try { txt = readFileSync('server/data/config/' + name + '.txt', 'utf8'); } catch { return []; }
  const ls = txt.replace(/\r\n/g, '\n').split('\n').filter((l) => l.trim());
  const head = (ls[0] ?? '').split(SEPM).map((s) => s.trim());
  return ls.slice(2).map((line) => {
    const parts = line.split(SEPM);
    const o = {};
    for (let i = 0; i < head.length; i++) o[head[i]] = parts[i] ?? '';
    return o;
  });
};
const mtRowsVer0 = (name) => mtRows(name).filter((r) => String(r.verNum ?? '0') === '0');
const mtConstRaw = (name, key) => String(mtRows(name).find((r) => r.key === key)?.value ?? '');
const mtPairsOf = (name, key) => mtConstRaw(name, key).split(';').filter((s) => s.trim())
  .map((s) => { const [id, n] = s.split(','); return [id, Number(n) || 0]; });

if (UNIT) {
  const F = await import('../server/src/modules/shared/activity/mt.ts');
  const checks = [];
  const ck = (n, c) => checks.push([n, !!c]);
  const mkP = (items, gold) => ({
    id: 'u1', name: '记录者', lv: 80, vocation: 1, sex: 1, race: 1, gold: gold ?? 0,
    items: (items ?? []).map((i, k) => ({ tempId: i[0], count: i[1], uuid: 'u' + k, bag: 0, slot: k })),
    equips: [], skills: [],
  });
  const fresh = (items, gold) => { const p = mkP(items, gold); F.mtStateOf(p); return p; };

  // ---- 配置表 ----
  // P6-2：官方 1.0.486 把 MTConstData.exChangeItemId 从 I0120036 改成 I0120067（残碎征徽），
  // 断言改为「等于表里的值」，再钉 486 官方值，两边都不许漂。
  ck('兑换币 = MTConstData.exChangeItemId', F.mtCoinId() === mtConstRaw('MTConstData', 'exChangeItemId'));
  ck('兑换币 I0120067（1.0.486 官方）', F.mtCoinId() === 'I0120067', F.mtCoinId());
  ck('版本号固定 0', F.mtVerNum() === 0);
  ck('活动结束时间是秒级时间戳', F.mtEndTime() > 1e9);
  ck('单抽消耗 = MTPoolConstData.singleCall', JSON.stringify(F.mtDrawCost(false)) === JSON.stringify(mtPairsOf('MTPoolConstData', 'singleCall')));
  ck('单抽消耗 I0120066,1（1.0.486 官方）', JSON.stringify(F.mtDrawCost(false)) === JSON.stringify([['I0120066', 1]]));
  ck('十连消耗 = MTPoolConstData.tenCalls', JSON.stringify(F.mtDrawCost(true)) === JSON.stringify(mtPairsOf('MTPoolConstData', 'tenCalls')));
  ck('十连消耗 I0120066,10（1.0.486 官方）', JSON.stringify(F.mtDrawCost(true)) === JSON.stringify([['I0120066', 10]]));
  ck('drawCount = 500', F.mtPoolConstInt('drawCount', 0) === 500);
  ck('luckValue = 2', F.mtPoolConstInt('luckValue', 0) === 2);
  ck('签到表 ver0 21 天', F.mtSignRows().length === 21);
  ck('累签表 ver0 5 档', F.mtSignAwardRows().length === 5);
  ck('战令表 ver0 12 档', F.mtPassRows().length === 12);
  ck('任务表 ver0 6 条', F.mtTaskRows().length === 6);
  ck('兑换表 = MTExchangeData ver0 行数', F.mtExchangeRows().length === mtRowsVer0('MTExchangeData').length);
  ck('兑换表 ver0 29 档（1.0.486 官方）', F.mtExchangeRows().length === 29, `n=${F.mtExchangeRows().length}`);
  ck('礼包1 ver0 10 档', F.mtGiftRows(0).length === 10);
  ck('礼包2 ver0 13 档', F.mtGiftRows(1).length === 13);
  ck('抽奖池 4 个', F.mtPoolRows().length === 4);
  ck('池 1 奖品行 ver0 28 行', F.mtAwardRows('1').length === 28);
  ck('累充礼包表非空', F.mtGift3Rows().length > 0);
  ck('签到第一档 day=1', Number(F.mtSignRows()[0].day) === 1);
  ck('mtItems 解析两段', JSON.stringify(F.mtItems('I0120036,20')) === JSON.stringify([['I0120036', 20]]));
  ck('mtItems 支持分号多段', F.mtItems('I0120036,20;10004,5').length === 2);
  ck('mtItems 乘次数', F.mtItems('I0120036,20', 3)[0][1] === 60);
  ck('mtItems 空串为空', F.mtItems('').length === 0);

  // ---- 存档 ----
  ck('mtStateOf(null) 给空状态', JSON.stringify(F.mtStateOf(null)) === '{}');
  const p0 = fresh();
  ck('新存档 sign 为空数组', (p0.mt.sign ?? []).length === 0);
  F.mtHydAdd(p0, 30);
  ck('mtHydAdd 累加', p0.mt.hyd === 30);
  F.mtHydAdd(p0, -100);
  ck('mtHydAdd 不为负', p0.mt.hyd === 0);
  F.mtReset(p0);
  ck('mtReset 清空存档', p0.mt === undefined);

  // ---- 签到 1681/1682 ----
  const sp = fresh();
  const s1 = F.mtSignPayload(sp);
  ck('1681 awards 21 档', s1.awards.length === 21);
  ck('1681 首档 qdIndex=1 可领', s1.awards[0].qdIndex === 1 && s1.awards[0].state === 2);
  ck('1681 第二档未开启 state=1', s1.awards[1].state === 1);
  ck('1681 累签 5 档', s1.leiJiAwards.length === 5);
  ck('1681 累签首档 state=1', s1.leiJiAwards[0].state === 1);
  ck('1681 hdEndTime 是秒级字符串', typeof s1.hdEndTime === 'string' && Number(s1.hdEndTime) > 1e9);
  ck('1681 loginDays=0', s1.loginDays === 0);
  const sc = F.mtSignClaim(sp, '1', false);
  ck('1682 首日领取成功', sc.ok && sc.strs[0] === '1');
  ck('1682 奖励非空', sc.items.length > 0);
  ck('1682 重复领取失败', F.mtSignClaim(sp, '1', false).ok === false);
  ck('1682 跳天领取失败', F.mtSignClaim(sp, '3', false).ok === false);
  ck('1682 未知档失败', F.mtSignClaim(sp, '999', false).ok === false);
  ck('1681 领完首档 state=3', F.mtSignPayload(sp).awards[0].state === 3);
  ck('1681 领完首档次日可领', F.mtSignPayload(sp).awards[1].state === 2);
  ck('1681 累签 3 天档变可领', F.mtSignPayload(sp).leiJiAwards[0].state === 1);
  ck('1682 累计档天数不足失败', F.mtSignClaim(sp, '1', true).ok === false);
  F.mtSignClaim(sp, '2', false);
  F.mtSignClaim(sp, '3', false);
  const st3 = F.mtSignPayload(sp);
  ck('1681 三天后累签首档可领', st3.leiJiAwards[0].state === 2);
  const stc = F.mtSignClaim(sp, '1', true);
  ck('1682 累计档领取成功', stc.ok === true);
  ck('1683 签到加活跃度', Number(sp.mt.hyd) >= 150);

  // ---- 战令 1683/1684/1690 ----
  const pp = fresh([['10004', 100000]], 100000);
  const pl0 = F.mtPassPayload(pp);
  ck('1683 list 12 档', pl0.list.length === 12);
  ck('1683 未购 status=0', pl0.status === 0);
  ck('1683 活跃度 0 时全不可领', pl0.list.every((x) => x.it2 === 0 && x.it3 === 0));
  ck('1683 it1 是数字主键', typeof pl0.list[0].it1 === 'number' && pl0.list[0].it1 === 1);
  F.mtHydAdd(pp, 100);
  ck('1683 活跃度 100 首档可领', F.mtPassPayload(pp).list[0].it2 === 1);
  ck('1684 未购战令领超级档失败', F.mtPassClaim(pp, 1).ok === false);
  const claimable100 = F.mtPassPayload(pp).list.filter((x) => x.it2 === 1).length;
  const pc = F.mtPassClaim(pp, 0);
  ck('1684 免费档一键领取全部达标档', pc.ok === true && pc.id === 1 && pc.strs.length === claimable100);
  ck('1684 回包 strs 是 id 字符串', pc.strs[0] === '1');
  ck('1684 重复领免费档失败（下一档没到）', F.mtPassClaim(pp, 0).ok === false);
  ck('1683 领完首档 it2=2', F.mtPassPayload(pp).list[0].it2 === 2);
  ck('1690 单价 5（gap=10 -> 50）', F.mtVitalityCost(10).count === 50);
  ck('1690 货币是 10004', F.mtVitalityCost(10).itemId === '10004');
  ck('1690 钱不够失败', F.mtVitalityBuy(pp, 10, 49).ok === false);
  const vb = F.mtVitalityBuy(pp, 10, 50);
  ck('1690 买 10 点成功', vb.ok === true && vb.cost === 50);
  ck('1690 买完活跃度 110', F.mtPassPayload(pp).zlHyd === 110);

  // ---- 礼包 1685/1686 ----
  const gp = fresh();
  const g0 = F.mtGiftPayload(gp, 0);
  ck('1685 礼包1 10 条', g0.list.length === 10);
  ck('1685 未买时 intValue=0', g0.list.every((x) => x.intValue === 0));
  ck('1685 strValue 是 id 字符串', typeof g0.list[0].strValue === 'string');
  const gb = F.mtGiftBuy(gp, 0, '1');
  ck('1686 免费档购买成功', gb.ok === true && gb.it === 1);
  ck('1686 免费档奖励非空', gb.items.length > 0);
  ck('1686 超过限购失败', F.mtGiftBuy(gp, 0, '1').ok === false);
  ck('1686 付费档不走这个号', F.mtGiftBuy(gp, 0, '2').ok === false);
  ck('1686 未知档失败', F.mtGiftBuy(gp, 0, '999').ok === false);
  ck('1685 买完 intValue=1', F.mtGiftPayload(gp, 0).list[0].intValue === 1);
  ck('1685 礼包2 13 条', F.mtGiftPayload(gp, 1).list.length === 13);

  // ---- 兑换 1687/1688 ----
  const xp = fresh([['I0120036', 500]]);
  const x0 = F.mtExchangePayload(xp, 500);
  ck('1687 huodongdata = 兑换表行数', x0.huodongdata.length === F.mtExchangeRows().length);
  ck('1687 ydAllcount = 实时币数', x0.ydAllcount === 500);
  ck('1687 未兑换时 intValue=0', x0.huodongdata.every((z) => z.intValue === 0));
  ck('1687 intValue2 全 0（不被客户端过滤）', x0.huodongdata.every((z) => z.intValue2 === 0));
  ck('1688 币不够失败', F.mtExchangeBuy(xp, '1', 900, 500).ok === false);
  const xb = F.mtExchangeBuy(xp, '1', 2, 500);
  ck('1688 兑换成功', xb.ok === true && xb.items.length > 0);
  ck('1688 消耗 = 单价*数量', F.mtExchangeCost(F.mtExchangeRows()[0], 2) === 2);
  ck('1687 兑换后 intValue=2', F.mtExchangePayload(xp, 498).huodongdata[0].intValue === 2);
  ck('1687 ydcount 汇总已兑换次数', F.mtExchangePayload(xp, 498).ydcount === 2);
  ck('1688 未知档失败', F.mtExchangeBuy(xp, '999', 1, 500).ok === false);

  // ---- 任务 1692/1693/1694 ----
  const tp = fresh();
  F.mtSignClaim(tp, '1', false);
  const t0 = F.mtTaskPayload(tp);
  ck('1692 robotTask 6 条', t0.robotTask.length === 6);
  ck('1692 id 是字符串', typeof t0.robotTask[0].id === 'string' && t0.robotTask[0].id === 'TH0010');
  ck('1692 签到任务已达成 status=2', t0.robotTask[0].status === 2);
  ck('1692 list[0] 有目标/进度', t0.robotTask[0].list[0].it1 >= 1);
  ck('1692 未达成任务 status=1', t0.robotTask.some((x) => x.status === 1));
  const tc = F.mtTaskClaim(tp, 'TH0010');
  ck('1694 领任务奖成功', tc.ok === true && tc.items.length > 0);
  ck('1694 重复领失败', F.mtTaskClaim(tp, 'TH0010').ok === false);
  ck('1694 未达成任务领失败', F.mtTaskClaim(tp, 'TH0020').ok === false);
  ck('1693 单条状态变 3', F.mtTaskOne(tp, 'TH0010').status === 3);
  ck('1693 未知任务回 null', F.mtTaskOne(tp, 'NOPE') === null);

  // ---- 抽奖 1695/1696/1699 ----
  // P6-2：官方 1.0.486 把抽卡币从 I0120042 换成 I0120066，夹具改为按当前配置读币 id。
  const drawCoin = mtPairsOf('MTPoolConstData', 'singleCall')[0]?.[0] || 'I0120066';
  const dp = fresh([[drawCoin, 100]]);
  const d0 = F.mtDrawPayload(dp, '1');
  ck('1695 zhongJiangCount 覆盖全池', d0.zhongJiangCount.length === F.mtAwardRows('1').length);
  ck('1695 drawNum 初始 0', d0.drawNum === 0);
  ck('1695 isGetDrawAward=0', d0.isGetDrawAward === 0);
  ck('1696 无道具失败', F.mtDraw(dp, '1', false, 0).ok === false);
  const dr1 = F.mtDraw(dp, '1', false, 100);
  ck('1696 单抽成功', dr1.ok === true && dr1.prizes.length === 1);
  ck('1696 单抽有奖品 id', dr1.prizeId.length > 0);
  ck('1696 单抽奖励非空', dr1.items.length > 0);
  ck('1695 单抽后 drawNum=1', F.mtDrawPayload(dp, '1').drawNum === 1);
  const dr10 = F.mtDraw(dp, '1', true, 100);
  ck('1696 十连成功出 10 个', dr10.ok === true && dr10.prizes.length === 10);
  ck('1695 十连后 drawNum=11', F.mtDrawPayload(dp, '1').drawNum === 11);
  ck('1695 中奖次数与 drawNum 一致', F.mtDrawPayload(dp, '1').zhongJiangCount.reduce((a, x) => a + x.intValue, 0) === 11);
  ck('1699 未到 500 抽领奖失败', F.mtDrawAwardClaim(dp, '1').ok === false);
  ck('1696 抽奖加活跃度', Number(dp.mt.hyd) === 55);

  // ---- 累充礼包 1703/1704/1705（第 265 轮：改读 MTLeiChongData 真表 + yuanjing 真台账）----
  const g3 = F.mtGift3Payload();
  ck('1705 robotTask 16 条', Array.isArray(g3.robotTask) && g3.robotTask.length === 16);
  ck('1705 id 为纯数字 1..16（客户端据此反查 MTLeiChongData）', g3.robotTask.every((x, i) => x.id === String(i + 1)));
  ck('1705 累计充值 0 时 status 全 1', g3.robotTask.every((x) => x.status === 1));
  ck('1703 单条取已有 id', F.mtGift3One(String(F.mtGift3Rows()[0].id)) !== null);
  ck('1703 未知 id 回 null', F.mtGift3One('nope') === null);
  ck('1704 未达成时领取失败（不冒充充值）', F.mtGift3Claim(fresh(), String(F.mtGift3Rows()[0].id)).ok === false);
  ck('1704 未知档失败', F.mtGift3Claim(fresh(), 'x').ok === false);

  // ---- 开关 / 机缘 ----
  ck('1702 回 it=1', F.mtOpenPayload().it === 1);
  ck('1700 回 it=0', F.mtVerPayload().it === 0);
  const roles = F.mtRoles();
  ck('1721 三个联动角色', roles.length === 3);
  ck('1721 roleID 是 N2000000 系', roles.every((r) => r.roleID.indexOf('N20000') === 0));
  ck('1721 sta 与 haoganleixing 对齐', roles.map((r) => r.sta).join(',') === '1,2,3');
  const sI = F.mtSearchPayload();
  ck('1721 mTRoleData 3 条', sI.mTRoleData.length === 3);
  ck('1721 isSearchFor 全 1', sI.mTRoleData.every((r) => r.isSearchFor === 1));
  // 第 93 轮：机缘段从结构性桩升级为真存档，mtHgdPayload 签名改为 (玩家, roleID)
  const hgp = fresh();
  const hg = F.mtHgdPayload(hgp, roles[0].roleID);
  ck('1725 haogandu 是数字', typeof hg.haogandu === 'number');
  ck('1725 xiansuoId 命中 MTJiJieClueData', ['1', '2', '3', '4', '5', '6', '7', '8', '9'].includes(hg.xiansuoId));
  ck('1725 awards 4 档', hg.awards.length === 4);
  ck('1725 awards state 全 0（未达成）', hg.awards.every((a) => a.state === 0));

  report(checks, 'mt-unit');
}

// ---- 端到端 ----
const DIR = 'proto/hot/';
const PORT = Number(process.env.PORT ?? 9106);
const HOST = process.env.HOST ?? '127.0.0.1';
const WORLD = process.env.WORLD_FILE ?? 'server/data/world.json';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const root = protobuf.loadSync(DIR + 'gamepb.proto');
const msgmap = JSON.parse(readFileSync(DIR + 'msgmap.json', 'utf8'));
const world = JSON.parse(readFileSync(WORLD, 'utf8'));
const p1 = world.players.find((x) => x.accountId === 'test1');
if (!p1) { console.log('FAIL mt (missing test1 in ' + WORLD + ')'); process.exit(1); }

// 探针自己读配置表（不依赖服务端实现），用来挑「可领的那一档」
const tbl = (name) => {
  let txt = '';
  try { txt = readFileSync('server/data/config/' + name + '.txt', 'utf8'); } catch { return []; }
  const ls = txt.replace(/\r\n/g, '\n').split('\n').filter((l) => l.length > 0);
  const head = (ls[0] ?? '').split(SEP);
  return ls.slice(2).map((line) => {
    const parts = line.split(SEP);
    const o = {};
    for (let i = 0; i < head.length; i++) o[head[i]] = parts[i] ?? '';
    return o;
  });
};
const giftFree = new Map(tbl('MTGift1Data')
  .filter((r) => Number(r.verNum) === 0 && Number(r.currPrice) === 0)
  .map((r) => [String(r.id), Number(r.buyNum) || 1]));

const frame = (id, uuid, body) => {
  const b = Buffer.alloc(8 + body.length);
  b.writeInt16LE(body.length + 6, 0); b.writeInt16LE(3, 2); b.writeInt16LE(id, 4); b.writeInt16LE(uuid, 6);
  Buffer.from(body).copy(b, 8); return b;
};
const enc = (id, o) => {
  if (o === null || o === undefined) return Buffer.alloc(0);
  const n = msgmap.req[String(id)];
  if (!n) return Buffer.alloc(0);
  const t = root.lookupType(n);
  return Buffer.from(t.encode(t.fromObject(o)).finish());
};
const dec = (id, buf) => {
  const n = msgmap.resp[String(id)] ?? msgmap.req[String(id)];
  if (!n) return null;
  const t = root.lookupType(n);
  try { return t.toObject(t.decode(buf), { longs: Number, defaults: false }); } catch { return null; }
};

function client(tag) {
  const ws = new WebSocket('ws://' + HOST + ':' + PORT);
  let seq = 900; let netError = false;
  const got = [];
  let resolveOpen; const opened = new Promise((r) => { resolveOpen = r; });
  ws.on('open', () => resolveOpen());
  ws.on('error', () => { netError = true; resolveOpen(); });
  ws.on('message', (raw) => {
    const b = Buffer.from(raw);
    const len = b.readInt32LE(0); const id = b.readUInt16LE(6);
    const uuid = b.readUInt16LE(8); const code = b.readInt32LE(10);
    let d = null;
    if (len > 0 && (msgmap.resp[String(id)] || msgmap.req[String(id)])) { try { d = dec(id, b.subarray(14)); } catch { d = null; } }
    got.push({ id, uuid, code, len, d });
  });
  const send = async (id, o) => { ws.send(frame(id, seq++, enc(id, o))); await sleep(320); };
  const clear = () => { got.length = 0; };
  const hits = (mid) => got.filter((x) => x.id === mid);
  const resps = (mid) => hits(mid).filter((x) => x.uuid !== 0);
  const pushes = (mid) => hits(mid).filter((x) => x.uuid === 0);
  return { tag, ws, send, clear, hits, resps, pushes, got, opened, netError: () => netError };
}
const login = async (c, accId, roleId) => { await c.send(1, { accId }); await c.send(3, { str: roleId }); };

const A = client('A');
await A.opened;
if (A.netError()) { console.log('FAIL mt (ws connect error ' + HOST + ':' + PORT + ')'); process.exit(1); }

const checks = []; const ck = (n, c) => checks.push([n, !!c]);
const last = (c, mid) => { const h = c.resps(mid); return h.length ? h[h.length - 1] : null; };
const lastF = (c, mid) => { const h = c.hits(mid).filter((x) => x.uuid !== 0); return h.length ? h[h.length - 1] : null; };
// 第 176 轮：1688 的回包要等 grantSignItems 的多帧发完才到，固定 sleep 在并发下会读到 null。
const waitLastF = async (c, mid, ms = 3000) => {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) { const r = lastF(c, mid); if (r) return r; await sleep(40); }
  return null;
};
const lastPush = (c, mid) => { const h = c.pushes(mid); return h.length ? h[h.length - 1] : null; };

// 0) 未登录不许崩
const C = client('C');
await C.opened;
C.clear();
await C.send(1702, null);
ck('C 未登录 1702 仍有回包', lastF(C, 1702) !== null);
C.ws.close();

await login(A, 'test1', p1.id);

// 1) 1702 开启 + 1700 版本推送
A.clear();
await A.send(1702, null);
const a1702 = last(A, 1702);
ck('A 1702 code=0', a1702 !== null && a1702.code === 0);
ck('A 1702 it=1（活动开启）', a1702 && a1702.d && Number(a1702.d.it) === 1);
const p1700 = lastPush(A, 1700);
ck('A 1702 之后推 1700', p1700 !== null);
ck('A 1700 it=0（版本号）', p1700 && p1700.d && Number(p1700.d.it) === 0);

// 2) 签到：挑一个当前可领的档（21 天全领完则走 -1 分支，保证可重复跑）
A.clear();
await A.send(1681, null);
const a1681 = last(A, 1681);
ck('A 1681 code=0', a1681 !== null && a1681.code === 0);
ck('A 1681 awards 21 档', a1681 && a1681.d && (a1681.d.awards ?? []).length === 21);
ck('A 1681 累签 5 档', a1681 && a1681.d && (a1681.d.leiJiAwards ?? []).length === 5);
const openSign = ((a1681 && a1681.d && a1681.d.awards) ?? []).filter((x) => Number(x.state) === 2);
ck('A 1681 有可领档或已全领', openSign.length >= 1 || ((a1681 && a1681.d && a1681.d.awards) ?? []).length === 21);
if (openSign.length) {
  const signId = String(openSign[0].qdIndex);
  A.clear();
  await A.send(1682, { intValue: 0, strValue: signId });
  const a1682 = last(A, 1682);
  ck('A 1682 code=0', a1682 !== null && a1682.code === 0);
  ck('A 1682 strs 回该档 id', a1682 && a1682.d && (a1682.d.strs ?? []).join(',') === signId);
  ck('A 1682 之后服务端补推 1681', A.pushes(1681).length >= 1);
  A.clear();
  await A.send(1682, { intValue: 0, strValue: signId });
  ck('A 1682 重复领取 code=-1', lastF(A, 1682).code === -1);
} else {
  A.clear();
  await A.send(1682, { intValue: 0, strValue: '1' });
  ck('A 1682 全部领完时回 code=-1', lastF(A, 1682).code === -1);
}

// 3) 战令
A.clear();
await A.send(1683, null);
const a1683 = last(A, 1683);
ck('A 1683 code=0', a1683 !== null && a1683.code === 0);
ck('A 1683 list 12 档', a1683 && a1683.d && (a1683.d.list ?? []).length === 12);
ck('A 1683 zlHyd 是数字', a1683 && a1683.d && typeof a1683.d.zlHyd === 'number');
const passOpen = ((a1683 && a1683.d && a1683.d.list) ?? []).some((x) => Number(x.it2) === 1);
const passOpenCount = ((a1683 && a1683.d && a1683.d.list) ?? []).filter((x) => Number(x.it2) === 1).length;
A.clear();
await A.send(1684, { it1: -1, it2: 0 });
const a1684 = lastF(A, 1684);
ck('A 1684 与面板状态一致', a1684 !== null && a1684.code === (passOpen ? 0 : -1));
if (passOpen) ck('A 1684 一次领完回包 strs=全部可领档', last(A, 1684) && (last(A, 1684).d.strs ?? []).length === passOpenCount);
A.clear();
await A.send(1690, { it: 5 });
const a1690 = await waitLastF(A, 1690);
ck('A 1690 code=0（绑钻够）', a1690 !== null && a1690.code === 0);
ck('A 1690 回的是战令面板', a1690 && a1690.d && (a1690.d.list ?? []).length === 12);

// 4) 礼包：挑一个还没买满的免费档
A.clear();
await A.send(1685, { it: 0 });
const a1685 = last(A, 1685);
ck('A 1685 code=0', a1685 !== null && a1685.code === 0);
ck('A 1685 list 10 条', a1685 && a1685.d && (a1685.d.list ?? []).length === 10);
const giftList = (a1685 && a1685.d && a1685.d.list) ?? [];
const giftPick = giftList.find((x) => giftFree.has(String(x.strValue)) && Number(x.intValue) < Number(giftFree.get(String(x.strValue))));
A.clear();
if (giftPick) {
  await A.send(1686, { intValue: 0, strValue: String(giftPick.strValue) });
  ck('A 1686 免费礼包 code=0', lastF(A, 1686).code === 0);
  ck('A 1686 之后补推 1685', A.pushes(1685).length >= 1);
} else {
  const anyFree = giftList.find((x) => giftFree.has(String(x.strValue)));
  ck('A 1685 有免费礼包配置', !!anyFree);
  await A.send(1686, { intValue: 0, strValue: String((anyFree || {}).strValue ?? '1') });
  ck('A 1686 买满后 code=-1', lastF(A, 1686).code === -1);
}

// 5) 兑换
A.clear();
await A.send(1687, null);
const a1687 = last(A, 1687);
ck('A 1687 code=0', a1687 !== null && a1687.code === 0);
ck('A 1687 huodongdata = 兑换表行数（1.0.486 为 29）', a1687 && a1687.d && (a1687.d.huodongdata ?? []).length === mtRowsVer0('MTExchangeData').length);
ck('A 1687 ydAllcount 是数字', a1687 && a1687.d && typeof a1687.d.ydAllcount === 'number');
const hasCoin = ((a1687 && a1687.d && a1687.d.ydAllcount) ?? 0) > 0;
A.clear();
await A.send(1688, { intValue: 1, strValue: '1' });
const a1688 = await waitLastF(A, 1688);
ck('A 1688 结果与币量一致', a1688 !== null && a1688.code === (hasCoin ? 0 : -1));
if (hasCoin) {
  const t0 = Date.now();
  while (Date.now() - t0 < 2000 && A.pushes(1687).length < 1) await sleep(40);
  ck('A 1688 之后补推 1687', A.pushes(1687).length >= 1);
}

// 6) 任务：挑一个已达成的（status=2）
A.clear();
await A.send(1692, null);
const a1692 = last(A, 1692);
ck('A 1692 code=0', a1692 !== null && a1692.code === 0);
ck('A 1692 robotTask 6 条', a1692 && a1692.d && (a1692.d.robotTask ?? []).length === 6);
ck('A 1692 id 是字符串 TH0010', a1692 && a1692.d && a1692.d.robotTask[0].id === 'TH0010');
const taskList = (a1692 && a1692.d && a1692.d.robotTask) ?? [];
const taskPick = taskList.find((x) => Number(x.status) === 2);
ck('A 1692 任务状态只有 1/2/3', taskList.every((x) => [1, 2, 3].includes(Number(x.status))));
A.clear();
if (taskPick) {
  await A.send(1694, { str: String(taskPick.id) });
  ck('A 1694 领奖 code=0', lastF(A, 1694).code === 0);
  ck('A 1694 之后补推 1693', A.pushes(1693).length >= 1);
  A.clear();
  await A.send(1694, { str: String(taskPick.id) });
  ck('A 1694 重复领 code=-1', lastF(A, 1694).code === -1);
} else {
  const done = taskList.find((x) => Number(x.status) === 3);
  ck('A 1692 有已领任务', !!done);
  await A.send(1694, { str: String((done || {}).id ?? 'TH0010') });
  ck('A 1694 已领任务 code=-1', lastF(A, 1694).code === -1);
}

// 7) 抽奖
// P6-2：官方 1.0.486 把抽卡币从 I0120042 换成 I0120066，共享存档里只有旧币，
// 单抽会扣不到币而失败。按当前配置读币 id，用 GM 指令种 100 枚再抽。
{
  const coin = mtPairsOf('MTPoolConstData', 'singleCall')[0]?.[0] || 'I0120066';
  await A.send(9, { str: 'addItem,' + coin + ',100' });
  await sleep(250);
}
A.clear();
await A.send(1695, { str: '1' });
const a1695 = last(A, 1695);
ck('A 1695 code=0', a1695 !== null && a1695.code === 0);
ck('A 1695 zhongJiangCount 覆盖全池', a1695 && a1695.d && (a1695.d.zhongJiangCount ?? []).length === 28);
ck('A 1695 drawNum 是数字', a1695 && a1695.d && typeof a1695.d.drawNum === 'number');
A.clear();
await A.send(1696, { strValue: '1', intValue: 0, intValue2: 1 });
// 成功分支要扣道具 + 发奖 + world.save()，实测 330ms 才回包；固定 320ms 会读到 null。
const a1696 = await waitLastF(A, 1696);
for (let i = 0; i < 40 && A.pushes(1695).length < 1; i++) await sleep(40);
ck('A 1696 单抽 code=0', a1696 !== null && a1696.code === 0);
ck('A 1696 prizeId 非空', a1696 && a1696.d && String(a1696.d.prizeId ?? '').length > 0);
ck('A 1696 itemList 非空', a1696 && a1696.d && (a1696.d.itemList ?? []).length > 0);
ck('A 1696 之后补推 1695', A.pushes(1695).length >= 1);
const drawsNow = Number((last(A, 1695) && last(A, 1695).d && last(A, 1695).d.drawNum) ?? 0);
A.clear();
await A.send(1699, null);
const a1699 = await waitLastF(A, 1699);
ck('A 1699 与 drawCount 门槛一致', a1699 !== null && a1699.code === (drawsNow >= 500 ? 0 : -1));

// 8) 累充礼包 / 开关 / 机缘
A.clear();
await A.send(1705, null);
const a1705 = last(A, 1705);
ck('A 1705 code=0', a1705 !== null && a1705.code === 0);
ck('A 1705 robotTask 非空', a1705 && a1705.d && (a1705.d.robotTask ?? []).length > 0);
A.clear();
await A.send(1704, { intValue: 0, strValue: 'a001' });
ck('A 1704 无充值支撑 code=-1', lastF(A, 1704).code === -1);
A.clear();
await A.send(1700, null);
const a1700 = last(A, 1700);
ck('A 1700 直接请求也有回包 it=0', a1700 && a1700.d && Number(a1700.d.it) === 0);
A.clear();
await A.send(1689, null);
ck('A 1689 code=0', last(A, 1689) !== null);
A.clear();
await A.send(1721, null);
const a1721 = last(A, 1721);
ck('A 1721 mTRoleData 3 条', a1721 && a1721.d && (a1721.d.mTRoleData ?? []).length === 3);
ck('A 1721 roleID 是 N2000000', a1721 && a1721.d && a1721.d.mTRoleData[0].roleID === 'N2000000');
A.clear();
await A.send(1725, { str: 'N2000000' });
const a1725 = last(A, 1725);
ck('A 1725 code=0', a1725 !== null && a1725.code === 0);
ck('A 1725 xiansuoId 命中线索表', a1725 && a1725.d && ['1', '2', '3'].includes(String(a1725.d.xiansuoId)));
ck('A 1725 awards 4 档', a1725 && a1725.d && (a1725.d.awards ?? []).length === 4);

report(checks, 'mt');
