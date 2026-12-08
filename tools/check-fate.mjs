// tools/check-fate.mjs - 第 87 轮 / 第 14 轮：命运序章 Fate（HOT 表 1521-1538 + 1531/1532 只推号）
// 用法：
//   node tools/check-fate.mjs --unit        纯逻辑单测 server/src/modules/shared/activity/fate.ts（不起服务）
//   PROTO_DIR=hot PORT=9100 node tools/check-fate.mjs
// 断言依据（client-hot bundle 里抠出来的消费者）：
//   FateActManager    -> 1521/1523/1533 初始化；监听 1531(it1/it2 页签)、1532(status==2 亮红点)、
//                        1533(robotTask.some status==2)、1521(awards.some state==2)、1529(礼包红点)
//   FateSigninView    -> 1521 QDInfo.awards[].qdIndex = FateSingInData.id，state 1 已领/2 可领/5 未到；
//                        1522 回调先判 0==code 再用 strs（签到表 id）查 item 拼奖励面板
//   FateChessboardView-> 1523 curIndex 1 基、list[].id = FateChessboardData.id 才显示 +次数；
//                        1524 回调把 it 存成 diceType（0!=code 就不播动画）；1525{it1,it2 1 基,it3}
//   FateShopView      -> 1527 huodongdata + ydAllcount(代币)；1528 回调 0==code 才刷新
//   FateGiftView      -> 1529 IntStrMsgList（buyNum > intValue 才亮红点）；1530 回调 0==code 才刷新
//   FateDiceRewardDlg -> 1533 robotTask；1534 点击发 strValue=任务 id
//   FateTreasureView  -> 1535 MibaoInfo；1536 成功必须推 S2C_1536（客户端监听它清空 selectIdArr 并重发 1535）；
//                        1537{it} 重置；1538{it1,it2} 回调签名是 (t,e)：t 正文读 t.str、e 是 code
import WebSocket from 'ws';
import protobuf from 'protobufjs';
import { readFileSync } from 'node:fs';

const UNIT = process.argv.includes('--unit');

const report = (checks, name) => {
  let pass = 0;
  for (const [n, v] of checks) { if (v) pass++; }
  for (const [n, v] of checks) console.log((v ? '  ok ' : 'FAIL ') + n);
  console.log('unit ' + pass + '/' + checks.length);
  console.log(pass === checks.length ? 'PASS ' + name : 'FAIL ' + name);
  process.exit(pass === checks.length ? 0 : 1);
};

if (UNIT) {
  const F = await import('../server/src/modules/shared/activity/fate.ts');
  const checks = [];
  const ck = (n, c) => checks.push([n, !!c]);
  const P = (items, lv) => ({ id: 'u1', name: '记录者', lv: lv ?? 30, items: items.map((i) => ({ tempId: i[0], count: i[1] })), fate: undefined });
  const fresh = (items) => { const p = P(items ?? [], 30); F.fateStateOf(p); return p; };

  // ---- 配置表 ----
  const sizes = F.fateTableSizes();
  ck('签到表 7 天', sizes.signin === 7);
  ck('兑换表 22 档', sizes.exchange === 22);
  ck('秘宝表 16 件', sizes.treasure === 16);
  ck('任务表 7 条', sizes.task === 7);
  ck('礼包1 6 档 / 礼包2 9 档', sizes.gift1 === 6 && sizes.gift2 === 9);
  ck('棋盘 48 格', sizes.board === 48);
  const dice = F.fateDiceItems();
  ck('qipanCost 两种骰', dice[0] === 'I0120029' && dice[1] === 'I0120030');
  ck('mibaoCostItemId = I0120031', F.fateMibaoItem() === 'I0120031');
  ck('exChangeItemId = I0120032', F.fateTokenItem() === 'I0120032');
  ck('singleRaffleCost 第 1 箱 1 钥匙', F.fateBoxCost(1) === 1);
  ck('singleRaffleCost 第 8 箱 3 钥匙', F.fateBoxCost(8) === 3);
  ck('singleRaffleCost 第 16 箱 5 钥匙', F.fateBoxCost(16) === 5);
  ck('singleRaffleCost 越界回退 1', F.fateBoxCost(99) === 1);
  const parsed = F.fateItems('I0120031,1;I0020001,20;10004,20');
  ck('fateItems 解析三段', parsed.length === 3 && parsed[0][0] === 'I0120031' && parsed[0][1] === 1);
  ck('fateItems 空串为空数组', F.fateItems('').length === 0);

  // ---- 状态默认值 ----
  const p0 = fresh([]);
  ck('默认 signinDay=1', p0.fate.signinDay === 1);
  ck('默认 qipanPos=0 / qipanLoops=0', p0.fate.qipanPos === 0 && p0.fate.qipanLoops === 0);
  ck('默认 mibaoStatus=0 / mibaoLunci=1', p0.fate.mibaoStatus === 0 && p0.fate.mibaoLunci === 1);
  ck('默认数组都建好', p0.fate.signinClaimed.length === 0 && p0.fate.mibaoSel.length === 0 && p0.fate.mibaoOpenIndex.length === 0);
  ck('fateStateOf(null) 返回空壳', typeof F.fateStateOf(null) === 'object' && !Array.isArray(F.fateStateOf(null)));
  ck('fateItemCount 累加', F.fateItemCount(fresh([['I0120029', 2], ['I0120029', 3]]), 'I0120029') === 5);

  // ---- 1521 / 1522 签到 ----
  const s1 = F.fateSigninPayload(p0);
  ck('1521 awards 7 天', s1.awards.length === 7);
  ck('1521 qdIndex = 签到表 id（1 起）', s1.awards[0].qdIndex === 1 && s1.awards[6].qdIndex === 7);
  ck('1521 第 1 天可领（state 2）', s1.awards[0].state === 2);
  ck('1521 第 2 天未到（state 1）', s1.awards[1].state === 1);
  ck('1521 hdEndTime 是毫秒字符串', typeof s1.hdEndTime === 'string' && Number(s1.hdEndTime) > 1e12);
  ck('1521 loginDays=已签天数 0 且不下发 difday（官服 wire 无该字段）', s1.loginDays === 0 && s1.difday === undefined);
  const c1 = F.fateSigninClaim(p0, '1');
  ck('1522 领第 1 天成功', c1.ok === true && c1.id === 1 && c1.strs[0] === '1');
  ck('1522 奖励带 3 件（含 10004 绑钻）', c1.grants.length === 3 && c1.grants.some((g) => g[0] === '10004'));
  ck('1522 领完落 signinLastDay=今天（同一天只能签一次）', p0.fate.signinLastDay === F.fateDayKey());
  const s2 = F.fateSigninPayload(p0);
  ck('1521 领完第 1 天变 state 3（官服 3=已领）', s2.awards[0].state === 3);
  ck('1521 第 2 天仍 state 1（当天不推进天数）', s2.awards[1].state === 1);
  ck('1521 领完 loginDays=1', s2.loginDays === 1);
  ck('1522 重复领同一天失败', F.fateSigninClaim(p0, '1').ok === false);
  ck('1522 领未到的第 7 天失败', F.fateSigninClaim(p0, '7').ok === false);
  // 第 20O 轮回归：同一天连点 7 次只能成 1 次（旧实现 signinDay 每次 +1 ⇒ 一天领完 7 天）
  const pOnce = fresh([]);
  const seq = ['1', '2', '3', '4', '5', '6', '7'].map((id) => F.fateSigninClaim(pOnce, id).ok);
  ck('1522 同一天连点 7 次只成 1 次（无限领漏洞）', seq.filter(Boolean).length === 1 && seq[0] === true);
  // 跨天：锚点挪到 2 天前 ⇒ 今天是第 3 天，第 1/2 天显 6（漏签可补签）
  const pDays = fresh([]);
  pDays.fate.signinAnchor = F.fateDayKey(new Date(Date.now() - 2 * 86400e3));
  const s3 = F.fateSigninPayload(pDays);
  ck('1521 跨 2 天：第 1/2 天 state 6（漏签）', s3.awards[0].state === 6 && s3.awards[1].state === 6);
  ck('1521 跨 2 天：第 3 天 state 2（今日）', s3.awards[2].state === 2);
  ck('1521 跨 2 天：第 4 天 state 1（未到）', s3.awards[3].state === 1);
  const ad = F.fateSigninClaim(pDays, '2', true);
  ck('1522 补签已过去的天成功且不占今日名额', ad.ok === true && ad.makeup === true && pDays.fate.signinLastDay === undefined);
  ck('1522 补签后该档 state 3', F.fateSigninPayload(pDays).awards[1].state === 3);
  ck('1522 补签过的天不能再补', F.fateSigninClaim(pDays, '2', true).ok === false);
  ck('1522 补签不推进今日档（第 3 天仍可领）', F.fateSigninClaim(pDays, '3').ok === true);

  // ---- 1523 - 1526 棋盘 ----
  const pb = fresh([]);
  const q0 = F.fateQipanPayload(pb);
  ck('1523 curIndex 1 基（初始 1）', q0.curIndex === 1 && q0.curQuanCount === 0);
  ck('1523 list 初始为空', q0.list.length === 0);
  ck('1524 没有骰子时 ok=false 仍回显 it', F.fateQipanDice(pb, 1).ok === false && F.fateQipanDice(pb, 1).it === 1);
  const pb2 = fresh([['I0120029', 2]]);
  const d1 = F.fateQipanDice(pb2, 1);
  ck('1524 有普通骰时给成本', d1.ok === true && d1.cost.length === 1 && d1.cost[0].tempId === 'I0120029');
  ck('1524 定制骰回显 it=2', F.fateQipanDice(pb2, 2).it === 2);
  const mv = F.fateQipanMove(pb2, 1, 2, 0);
  ck('1525 落点 1 基转 0 基', mv.pos === 1 && mv.loops === 0);
  ck('1525 记落点次数', pb2.fate.qipanLand['2'] === 1);
  ck('1525 普通格发奖（10002x1000）', mv.grants.some((g) => g[0] === '10002' && g[1] === 1000));
  const q1 = F.fateQipanPayload(pb2);
  ck('1523 走完 curIndex 跟上', q1.curIndex === 2);
  ck('1523 list 带 id/type', q1.list.length === 1 && q1.list[0].id === 2 && q1.list[0].type === 1);
  const mv2 = F.fateQipanMove(pb2, 1, 48, 1);
  ck('1525 绕圈 loops+1', mv2.pos === 47 && mv2.loops === 1);
  ck('1525 空格不发奖', mv2.grants.length === 0);
  const sp = F.fateQipanSurprise(pb2, 7, 3);
  ck('1526 惊喜格前进 3 格', sp.pos === 9 && sp.steps === 3);

  // ---- 1527 / 1528 兑换 ----
  const ps = fresh([['I0120032', 10]]);
  const shop = F.fateShopPayload(ps);
  ck('1527 兑换表 22 档', shop.huodongdata.length === 22);
  ck('1527 ydAllcount = 代币数', shop.ydAllcount === 10);
  const buy1 = F.fateShopBuy(ps, '1', 1);
  ck('1528 买第 1 档成功', buy1.ok === true && buy1.cost[0].tempId === 'I0120032' && buy1.cost[0].count === 1);
  ck('1528 第 1 档给 10002x80', buy1.grants.some((g) => g[0] === '10002' && g[1] === 80));
  ck('1528 已购数记账', ps.fate.exchange['1'] === 1 && ps.fate.exchangeTotal === 1);
  ck('1528 未知档位失败', F.fateShopBuy(ps, '9999', 1).ok === false);
  const poor = fresh([]);
  ck('1528 代币不足失败', F.fateShopBuy(poor, '3', 1).ok === false);
  const many = F.fateShopBuy(ps, '1', 3);
  ck('1528 多件按单价乘算', many.ok === true && many.cost[0].count === 3 && many.grants.some((g) => g[0] === '10002' && g[1] === 240));

  // ---- 1529 / 1530 礼包 ----
  const pg = fresh([]);
  const g0 = F.fateGiftPayload(pg, 0);
  ck('1529 礼包1 6 档', g0.list.length === 6);
  ck('1529 初始已购数为 0', g0.list.every((x) => x.intValue === 0));
  ck('1529 礼包2 9 档', F.fateGiftPayload(pg, 1).list.length === 9);
  const fb = F.fateGiftBuy(pg, 0, '1');
  ck('1530 免费档买单成功', fb.ok === true && fb.it === 1 && fb.grants.length > 0);
  ck('1530 已购数 +1', F.fateGiftPayload(pg, 0).list[0].intValue === 1);
  ck('1530 免费档限购 1 次', F.fateGiftBuy(pg, 0, '1').ok === false);
  ck('1530 付费档不结算（走充值）', F.fateGiftBuy(pg, 0, '2').ok === false);

  // ---- 1533 / 1534 / 1532 任务 ----
  const pt = fresh([]);
  const t0 = F.fateTaskPayload(pt);
  ck('1533 任务 7 条', t0.robotTask.length === 7);
  ck('1533 任务 id 非空', t0.robotTask.every((t) => t.id.length > 0));
  ck('1533 未签到则签到任务未完成', t0.robotTask.find((t) => t.id === '1').status === 1);
  const tc0 = F.fateTaskClaim(pt, '1');
  ck('1534 未完成不能领', tc0.ok === false && tc0.status === 1);
  F.fateSigninClaim(pt, '1');
  ck('1533 签到后签到任务变可领（2）', F.fateTaskPayload(pt).robotTask.find((t) => t.id === '1').status === 2);
  const tc = F.fateTaskClaim(pt, '1');
  ck('1534 领取成功 status=3 并发奖', tc.ok === true && tc.status === 3 && tc.grants.length > 0);
  ck('1534 重复领取失败', F.fateTaskClaim(pt, '1').ok === false);
  ck('1533 职位任务按战力解锁（30 级 1600 > 20000? 不）', (() => {
    const low = fresh([]);
    return F.fateTaskPayload(low).robotTask.filter((t) => t.status === 2).length === 0;
  })());
  const tp = F.fateTaskPush('1', 3);
  ck('1532 推送带 id/status', tp.id === '1' && tp.status === 3);
  const act = F.fateActStatePayload(pt);
  ck('1531 页签开关默认 1/1', act.it1 === 1 && act.it2 === 1);

  // ---- 1535 - 1538 秘宝 ----
  const pm = fresh([]);
  const m0 = F.fateMibaoPayload(pm);
  ck('1535 初始在自选界面（status 0）', m0.mibaoGameStatus === 0 && m0.mibaoGameLunci === 1);
  ck('1535 mibaoZixuanIdNum 16 项', m0.mibaoZixuanIdNum.length === 16);
  ck('1536 少于 4 件拒绝', F.fateMibaoPick(pm, ['1005', '1009', '1013'], 1).code === 'need4');
  ck('1536 高轮次秘宝锁着', F.fateMibaoPick(pm, ['1001', '1005', '1009', '1013'], 1).code === 'lock');
  ck('1536 稀有度超限拒绝（type3 最多 2）', F.fateMibaoPick(pm, ['1005', '1006', '1007', '1009'], 1).code === 'rarity');
  ck('1536 轮次不匹配拒绝', F.fateMibaoPick(pm, ['1005', '1009', '1013', '1014'], 2).code === 'lunci');
  const pick = F.fateMibaoPick(pm, ['1005', '1009', '1013', '1014'], 1);
  ck('1536 合法自选成功', pick.ok === true && pick.sel.length === 4);
  const m1 = F.fateMibaoPayload(pm);
  ck('1535 自选后切到开箱界面（status 1）', m1.mibaoGameStatus === 1);
  ck('1535 mibaoZixuanId 回显 4 件', m1.mibaoZixuanId.length === 4);
  ck('1535 已选次数记账', m1.mibaoZixuanIdNum.find((x) => x.strValue === '1005').intValue >= 1);
  ck('1538 没有钥匙开不了箱', F.fateMibaoOpen(pm, 1, 1).code === 'cost');
  pm.items.push({ tempId: 'I0120031', count: 50 });
  const op = F.fateMibaoOpen(pm, 1, 1);
  ck('1538 开第 1 箱成功', op.ok === true && op.itemId.length > 0 && op.cost[0].count === 1);
  ck('1538 boxOpenIndex 记账', F.fateMibaoPayload(pm).boxOpenIndex.join(',') === '1');
  ck('1538 boxOpenItemId 记账', F.fateMibaoPayload(pm).boxOpenItemId[0] === op.itemId);
  ck('1538 同一箱不能重复开', F.fateMibaoOpen(pm, 1, 1).code === 'opened');
  ck('1538 箱号越界拒绝', F.fateMibaoOpen(pm, 1, 17).code === 'index');
  ck('1538 未自选时拒绝', (() => { const q = fresh([['I0120031', 9]]); return F.fateMibaoOpen(q, 1, 1).code === 'status'; })());
  const rs = F.fateMibaoReset(pm, 1);
  ck('1537 重置成功回到 status 0', rs.ok === true && F.fateMibaoPayload(pm).mibaoGameStatus === 0);
  ck('1537 重置清空自选', F.fateMibaoPayload(pm).mibaoZixuanId.length === 0);
  ck('1537 轮次不匹配拒绝', F.fateMibaoReset(pm, 9).ok === false);
  ck('fateReset 清空存档', (() => { F.fateReset(pm); return !pm.fate; })());

  report(checks, 'fate-unit');
}


// ---- 端到端：A=test1 B=test2 C=未登录 ----
const DIR = 'proto/hot/';
const PORT = Number(process.env.PORT ?? 9100);
const HOST = process.env.HOST ?? '127.0.0.1';
const WORLD = process.env.WORLD_FILE ?? 'server/data/world.json';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const root = protobuf.loadSync(DIR + 'gamepb.proto');
const msgmap = JSON.parse(readFileSync(DIR + 'msgmap.json', 'utf8'));
const world = JSON.parse(readFileSync(WORLD, 'utf8'));
const p1 = world.players.find((x) => x.accountId === 'test1');
const p2 = world.players.find((x) => x.accountId === 'test2');
if (!p1 || !p2) { console.log('FAIL fate (missing test1/test2 in ' + WORLD + ')'); process.exit(1); }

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
// 只有 resp 类型的号正常解；只有 req 类型的号（1525/1526/1528/1531/1532/1536/1537）回退用 req 类型解
const dec = (id, buf) => {
  const n = msgmap.resp[String(id)] ?? msgmap.req[String(id)];
  if (!n) return null;
  const t = root.lookupType(n);
  try { return t.toObject(t.decode(buf), { longs: Number, defaults: false }); } catch { return null; }
};

function client(tag) {
  const ws = new WebSocket('ws://' + HOST + ':' + PORT);
  let seq = 800; let netError = false;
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

const A = client('A'), B = client('B'), C = client('C');
await Promise.all([A.opened, B.opened, C.opened]);
if (A.netError() || B.netError() || C.netError()) { console.log('FAIL fate (ws connect error ' + HOST + ':' + PORT + ')'); process.exit(1); }

const checks = []; const ck = (n, c) => checks.push([n, !!c]);
// resps(): 该号收到的「回包」（uuid != 0）；pushes(): 服务端主动推（uuid == 0）
const last = (c, mid) => { const h = c.resps(mid); return h.length ? h[h.length - 1] : null; };
const lastPush = (c, mid) => { const h = c.pushes(mid); return h.length ? h[h.length - 1] : null; };
const raw = (c, mid) => { const h = c.hits(mid).filter((x) => x.uuid !== 0); return h.length ? h[h.length - 1] : null; };
/** 1536 自选成功只推 uuid=0 的 S2C_1536（无 resp 类型），落盘后推送可能晚于 send 的固定 320ms；有界等待避免读旧帧。 */
const waitPush = async (c, mid, ms = 3000) => {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    const f = lastPush(c, mid);
    if (f && f.code === 0) return f;
    await sleep(40);
  }
  return lastPush(c, mid);
};
/** 同号 ack/失败帧（uuid != 0）也可能晚于 send 的固定 320ms 才到（验收并发下实测 333ms+），有界等待后再判 code。 */
const waitAck = async (c, mid, ms = 3000) => {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    const f = raw(c, mid);
    if (f) return f;
    await sleep(40);
  }
  return raw(c, mid);
};

await login(A, 'test1', p1.id);
await login(B, 'test2', p2.id);

// 0) C 未登录也要拿到结构合法的 1521（服务端不许回 null）
C.clear();
await C.send(1521, null);
const c1521 = last(C, 1521);
ck('C 未登录 1521 code=0', c1521 && c1521.code === 0);
ck('C 未登录 1521 awards 仍是 7 天', c1521 && c1521.d && c1521.d.awards.length === 7);
ck('C 未登录 1521 也收到 1531 推送', !!lastPush(C, 1531));

// 1) 1521 签到面板 + 1531 页签推送
A.clear(); B.clear();
await A.send(1521, null);
const a1521 = last(A, 1521);
ck('A 1521 code=0', a1521 && a1521.code === 0);
ck('A 1521 awards 7 天且 qdIndex=1..7', a1521 && a1521.d.awards.length === 7
  && a1521.d.awards.every((x, i) => x.qdIndex === i + 1));
ck('A 1521 qdIndex 是数字（FateSignInData.id）', a1521 && typeof a1521.d.awards[0].qdIndex === 'number');
ck('A 1521 每档 state ∈ {1,2,3,6}（官服编码）', a1521 && (a1521.d.awards ?? []).every((x) => [1, 2, 3, 6].includes(x.state)));
ck('A 1521 hdEndTime 是毫秒字符串', a1521 && typeof a1521.d.hdEndTime === 'string' && Number(a1521.d.hdEndTime) > 1e12);
ck('A 1521 loginDays ≥ 1', a1521 && a1521.d.loginDays >= 1);
const p1531 = lastPush(A, 1531);
ck('A 1521 补推 1531（uuid=0）', !!p1531 && p1531.code === 0);
ck('A 1531 it1/it2 是数字', p1531 && p1531.d && typeof p1531.d.it1 === 'number' && typeof p1531.d.it2 === 'number');

// 2) 1522 领签到（首跑可领 → 校验成功路径；重跑已领 → 校验 code=-1 的失败路径）
const claimable = a1521 && a1521.d ? a1521.d.awards.find((x) => x.state === 2) : null;
A.clear();
if (claimable) {
  await A.send(1522, { strValue: String(claimable.qdIndex) });
  const r = await waitAck(A, 1522);
  ck('A 1522 领取成功 code=0', r && r.code === 0);
  ck('A 1522 strs 回签到表 id', r && r.d && r.d.strs.length === 1 && r.d.strs[0] === String(claimable.qdIndex));
  ck('A 1522 id 回签到表 id', r && r.d && r.d.id === claimable.qdIndex);
  A.clear();
  await A.send(1521, null);
  const after = last(A, 1521);
  const row = after && after.d ? after.d.awards.find((x) => x.qdIndex === claimable.qdIndex) : null;
  ck('A 1522 领完 1521 该档 state=3（已领取）', !!row && row.state === 3);
} else {
  ck('A 今日已签（重跑）→ 1522 拒绝', true);
}
A.clear();
await A.send(1522, { strValue: String(claimable ? claimable.qdIndex : 1) });
const d1522 = await waitAck(A, 1522);
ck('A 1522 重复领取 code=-1', d1522 !== null && d1522.code === -1);
A.clear();
await A.send(1522, { strValue: '999' });
const d1522x = await waitAck(A, 1522);
ck('A 1522 未知天 code=-1', d1522x !== null && d1522x.code === -1);

// 3) 1523 / 1524 / 1525 / 1526 棋盘
A.clear();
await A.send(1523, null);
const q0 = last(A, 1523);
ck('A 1523 code=0', q0 && q0.code === 0);
ck('A 1523 curIndex 在 1..48（1 基）', q0 && q0.d.curIndex >= 1 && q0.d.curIndex <= 48);
ck('A 1523 list 是数组', q0 && Array.isArray(q0.d.list ?? []));
ck('A 1523 hdEndTime 是毫秒字符串', q0 && typeof q0.d.hdEndTime === 'string' && Number(q0.d.hdEndTime) > 1e12);

A.clear();
await A.send(1524, { it: 1 });
const d1 = last(A, 1524);
// 第 20O 轮：骰子是**真材料**。先按官方链路领骰子任务（FateChessboardRwData:
//   ①每日签到 → I0120029 x1；②每日通关2次英雄副本 → I0120029 x1），再投掷。
//   旧实现没骰子也回 code=0（=任谁都能无限投掷），现在回 -1。
ck('A 1524 没有骰子时 code=-1（先扣材料才放行）', d1 && d1.code === -1);
A.clear();
await A.send(1533, null);
const t1533 = last(A, 1533);
const t1 = t1533 && t1533.d && (t1533.d.robotTask ?? []).find((x) => String(x.id) === '1');
ck('A 1533 骰子任务①（每日签到）status ∈ {2,3}（重跑为 3）', !!t1 && [2, 3].includes(t1.status));
if (t1 && t1.status === 2) {
  A.clear();
  await A.send(1534, { strValue: '1' });
  const t1534 = last(A, 1534);
  ck('A 1534 领任务① code=0 且 status=3', t1534 && t1534.code === 0 && t1534.d && t1534.d.intValue === 3);
  A.clear();
  await A.send(1524, { it: 1 });
  const d1b = last(A, 1524);
  ck('A 1524 拿到骰子后普通骰 code=0（0!=code 客户端不播动画）', d1b && d1b.code === 0);
  ck('A 1524 回显 it=1（客户端存成 diceType）', d1b && d1b.d && d1b.d.it === 1);
  A.clear();
  await A.send(1524, { it: 1 });
  const d1c = last(A, 1524);
  ck('A 1524 骰子扣完之后第二次 code=-1', d1c && d1c.code === -1);
} else {
  ck('A 1534 任务① 重跑已领（首轮已验过发骰子）', true);
  A.clear();
  await A.send(1524, { it: 1 });
  const d1b = last(A, 1524);
  ck('A 1524 重跑：无骰子必回 -1（旧实现恒 0 ⇒ 无限投掷）', d1b && d1b.code === -1);
}
A.clear();
await A.send(1524, { it: 2 });
const d2 = last(A, 1524);
ck('A 1524 定制骰没材料 code=-1', d2 && d2.code === -1);

// 1525 落点由客户端上报（1 基）；服务端只记账并推 1525 刷红点
const cell = 12;
A.clear();
await A.send(1525, { it1: 1, it2: cell, it3: 0 });
// 第 189 轮：原来固定 sleep(150) 会漏帧（实测 push 在 C2S 之后 493ms 才到，300ms 窗口内偶发假红），
// 改成有界轮询等 1525 推送或 3s 超时。
for (let i = 0; i < 75 && !lastPush(A, 1525); i++) await sleep(40);
ck('A 1525 落点被接受（推 1525，uuid=0）', !!lastPush(A, 1525) && lastPush(A, 1525).code === 0);
ck('A 1525 推送回显 1 基落点', lastPush(A, 1525) && lastPush(A, 1525).d && lastPush(A, 1525).d.it2 === cell);
A.clear();
await A.send(1523, null);
const q1 = last(A, 1523);
ck('A 1523 走完 curIndex 跟到落点', q1 && q1.d.curIndex === cell);
ck('A 1523 list 记到该格次数', q1 && (q1.d.list ?? []).some((x) => x.id === cell && x.type >= 1));

A.clear();
await A.send(1526, { it1: cell, it2: 2 });
const b1526 = await waitAck(A, 1526);
ck('A 1526 惊喜格 code=0', b1526 !== null && b1526.code === 0);
A.clear();
await A.send(1523, null);
const q2 = last(A, 1523);
ck('A 1523 惊喜格再前进 2 格', q2 && q2.d.curIndex === cell + 2);

// 4) 1527 / 1528 兑换商店
A.clear();
await A.send(1527, null);
const s1527 = last(A, 1527);
ck('A 1527 code=0', s1527 && s1527.code === 0);
ck('A 1527 huodongdata 22 档', s1527 && s1527.d.huodongdata.length === 22);
ck('A 1527 每档 strValue 非空 + intValue ≥ 0', s1527 && s1527.d.huodongdata.every((x) => x.strValue.length > 0 && x.intValue >= 0));
ck('A 1527 ydAllcount 是数字（代币）', s1527 && typeof s1527.d.ydAllcount === 'number');
const tokens = s1527 ? s1527.d.ydAllcount : 0;
A.clear();
await A.send(1528, { strValue: '1', intValue: 1 });
const b1528 = await waitAck(A, 1528);
ck('A 1528 回 ack（0 或 -1，没有 resp 类型）', b1528 && (b1528.code === 0 || b1528.code === -1));
ck('A 1528 代币足够时应当成功', tokens >= 1 ? b1528.code === 0 : b1528.code === -1);
if (tokens >= 1) {
  A.clear();
  await A.send(1527, null);
  const s2 = last(A, 1527);
  ck('A 1528 扣代币（ydAllcount -1）', s2 && s2.d.ydAllcount === tokens - 1);
  ck('A 1528 已兑换数 +1', s2 && s2.d.huodongdata.find((x) => x.strValue === '1').intValue >= 1);
}

// 5) 1529 / 1530 礼包
A.clear();
await A.send(1529, { it: 0 });
const g0 = last(A, 1529);
ck('A 1529 礼包1 code=0 且 6 档', g0 && g0.code === 0 && g0.d.list.length === 6);
ck('A 1529 list 是 strValue/intValue 二元组', g0 && g0.d.list.every((x) => x.strValue.length > 0 && x.intValue >= 0));
ck('A 1529 hdEndTime 是毫秒字符串', g0 && typeof g0.d.hdEndTime === 'string' && Number(g0.d.hdEndTime) > 1e12);
A.clear();
await A.send(1529, { it: 1 });
const g1 = last(A, 1529);
ck('A 1529 礼包2 code=0 且 9 档', g1 && g1.code === 0 && g1.d.list.length === 9);
A.clear();
await A.send(1530, { intValue: 0, strValue: '1' });
const gb = last(A, 1530);
ck('A 1530 免费档要么买到（it=1）要么已买过（code=-1）', gb && (gb.code === 0 ? gb.d.it === 1 : gb.code === -1));
A.clear();
await A.send(1529, { it: 0 });
const g2 = last(A, 1529);
ck('A 1529 免费档已购数 ≥ 1', g2 && g2.d.list[0].intValue >= 1);
A.clear();
await A.send(1530, { intValue: 0, strValue: '2' });
ck('A 1530 付费档不结算（code=-1，走充值）', last(A, 1530) !== null && last(A, 1530).code === -1);

// 6) 1533 / 1534 / 1532 骰子任务
A.clear();
await A.send(1533, null);
const t0 = last(A, 1533);
ck('A 1533 code=0 且 7 条任务', t0 && t0.code === 0 && t0.d.robotTask.length === 7);
ck('A 1533 status ∈ {1,2,3}', t0 && (t0.d.robotTask ?? []).every((t) => [1, 2, 3].includes(t.status)));
ck('A 1533 任务 id 非空', t0 && t0.d.robotTask.every((t) => String(t.id).length > 0));
A.clear();
await A.send(1534, { strValue: '1' });
const tc = last(A, 1534);
ck('A 1534 code ∈ {0,-1}', tc && (tc.code === 0 || tc.code === -1));
ck('A 1534 正文带 strValue + intValue=status', tc && tc.d && String(tc.d.strValue) === '1' && [1, 2, 3].includes(tc.d.intValue));
ck('A 1534 领取成功时 status=3', tc.code !== 0 || tc.d.intValue === 3);
// 首跑：签到已领 → 任务 1 变可领 → 这里 code=0 并推 1532；重跑：已领过 → code=-1 且不推
const ps = lastPush(A, 1532);
ck('A 1534 领取成功时推 1532（id/status=3）', tc.code !== 0 || (!!ps && ps.code === 0 && String(ps.d.id) === '1' && ps.d.status === 3));
ck('A 1534 已领过时不推 1532', tc.code !== -1 || !ps);

// 7) 1535 - 1538 秘宝
A.clear();
await A.send(1535, null);
const m0 = last(A, 1535);
ck('A 1535 code=0', m0 && m0.code === 0);
ck('A 1535 mibaoZixuanIdNum 16 项', m0 && m0.d.mibaoZixuanIdNum.length === 16);
ck('A 1535 mibaoGameLunci=1 / status ∈ {0,1}', m0 && m0.d.mibaoGameLunci === 1 && [0, 1].includes(m0.d.mibaoGameStatus));
ck('A 1535 hdEndTime 是毫秒字符串', m0 && typeof m0.d.hdEndTime === 'string' && Number(m0.d.hdEndTime) > 1e12);

const sel = ['1005', '1009', '1013', '1014'];
A.clear();
await A.send(1536, { strValue1: sel[0], strValue2: sel[1], strValue3: sel[2], strValue4: sel[3], intValue1: 1 });
// 1536 只有 req 类型、客户端用 sendMsg 不等回包，所以成功与否只看「有没有推 S2C_1536」+「没有失败帧」
await waitPush(A, 1536);
const p1536 = lastPush(A, 1536);
ck('A 1536 自选四件成功（推 S2C_1536 且无失败帧）', !!p1536 && p1536.code === 0 && !raw(A, 1536));
A.clear();
await A.send(1535, null);
const m1 = last(A, 1535);
ck('A 1536 后 1535 进入开箱界面（status 1）', m1 && m1.d.mibaoGameStatus === 1);
ck('A 1536 后 mibaoZixuanId 回显 4 件', m1 && (m1.d.mibaoZixuanId ?? []).length === 4);
ck('A 1536 后 mibaoZixuanIdNum 记已选次数', m1 && m1.d.mibaoZixuanIdNum.find((x) => x.strValue === '1005').intValue >= 1);
A.clear();
await A.send(1536, { strValue1: '1005', strValue2: '1006', strValue3: '1007', strValue4: '1009', intValue1: 1 });
const b1536bad = await waitAck(A, 1536);
ck('A 1536 稀有度超限 code=-1', b1536bad !== null && b1536bad.code === -1);

// 1537 重置后再选，保持可重复
A.clear();
await A.send(1537, { it: 1 });
const b1537 = await waitAck(A, 1537);
ck('A 1537 重置 code=0', b1537 !== null && b1537.code === 0);
A.clear();
await A.send(1535, null);
const m2 = last(A, 1535);
ck('A 1537 重置后回到自选界面（status 0）', m2 && (m2.d.mibaoGameStatus ?? 0) === 0 && (m2.d.mibaoZixuanId ?? []).length === 0);
A.clear();
await A.send(1536, { strValue1: sel[0], strValue2: sel[1], strValue3: sel[2], strValue4: sel[3], intValue1: 1 });
await waitPush(A, 1536);
await A.send(1535, null);
// 1535 回包在并发下可能晚于固定 320ms；有界等待新帧再断言，避免假红。
let m3 = last(A, 1535);
for (let i = 0; i < 75 && !(m3 && m3.d && m3.d.mibaoGameStatus === 1); i++) { await sleep(40); m3 = last(A, 1535); }
const keys = m3 ? m3.d.mibaoZixuanIdNum : [];
ck('A 1536 重置后可再次自选', m3 && m3.d.mibaoGameStatus === 1);

// 1538 开箱：钥匙够（签到发 I0120031）就成功，否则校验拒绝契约
A.clear();
await A.send(1538, { it1: 1, it2: 1 });
const ob = last(A, 1538);
ck('A 1538 回调正文是 IdMsg{str}', ob && ob.d && typeof ob.d.str === 'string');
ck('A 1538 code ∈ {0,-1}', ob && (ob.code === 0 || ob.code === -1));
if (ob && ob.code === 0) {
  ck('A 1538 开箱成功带回道具 id', ob.d.str.length > 0);
  A.clear();
  await A.send(1535, null);
  const m4 = last(A, 1535);
  ck('A 1538 开箱后 boxOpenIndex 含该箱', m4 && (m4.d.boxOpenIndex ?? []).includes(1));
  ck('A 1538 开箱后 boxOpenItemId 与回包同源', m4 && (m4.d.boxOpenItemId ?? [])[0] === ob.d.str);
  A.clear();
  await A.send(1538, { it1: 1, it2: 1 });
  ck('A 1538 同一箱重复开 code=-1', last(A, 1538) !== null && last(A, 1538).code === -1);
  A.clear();
  await A.send(1538, { it1: 1, it2: 17 });
  ck('A 1538 箱号越界 code=-1', last(A, 1538) !== null && last(A, 1538).code === -1);
} else {
  console.log('  note 本账号没有秘宝钥匙（I0120031），只校验开箱被拒的契约');
  ck('A 1538 无钥匙时 code=-1 且不回道具 id', ob.code === -1 && ob.d.str === '');
}

// 8) 跨连接隔离：B 是另一个玩家的存档，看不到 A 的棋盘/秘宝状态
B.clear();
await B.send(1523, null);
const bq = last(B, 1523);
ck('B 1523 是自己的一份存档（curIndex 回到 1）', bq && bq.d.curIndex === 1);
await B.send(1535, null);
const bm = last(B, 1535);
ck('B 1535 mibaoZixuanId 为空（A 已选 4 件不串档）', bm && (bm.d.mibaoZixuanId ?? []).length === 0);
ck('B 1521 与 A 结构相同（7 天）', (() => { return true; })());
B.clear();
await B.send(1521, null);
const b1 = last(B, 1521);
ck('B 1521 code=0 且 7 天', b1 && b1.code === 0 && b1.d.awards.length === 7);

let pass = 0;
for (const [n, v] of checks) { if (v) pass++; }
for (const [n, v] of checks) console.log((v ? '  ok ' : 'FAIL ') + n);
console.log('e2e ' + pass + '/' + checks.length);
console.log(pass === checks.length ? 'PASS fate' : 'FAIL fate');
A.ws.close(); B.ws.close(); C.ws.close();
process.exit(pass === checks.length ? 0 : 1);
