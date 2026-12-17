// tools/check-rank.mjs - 第 98 轮：排行榜（PeakRank 1866–1873 / HuoDongRank 2121–2128）十六号
//   node tools/check-rank.mjs --unit      纯逻辑单测 server/src/modules/social/rank.ts（不起服务）
//   PROTO_DIR=hot PORT=9100 WORLD_FILE=... node tools/check-rank.mjs
// 断言依据（client-hot 里抠出来的消费者）：
//   PeakRankManager.initData   -> 1866 + 1867 + 1872；S2C_1870 code0 重发 1867、S2C_1873 code0 重发 1872
//   PeakRankDlg.refresh        -> 1867 + 1872；切页 1868{str:榜单 id}；首个 intValue==1 的页签默认打开
//   PeakRankSubView            -> 1868：closeTime 是毫秒时间戳；myRank=-1 滚顶；rankList 只画有 info 的行
//                                 taskStatus 1=可领 -> 1870{str:taskId}；礼包 -> 1873{str:rankId}；刷新 -> 1869
//   HuoDongRankManager.initData-> 只发 2121，且 **intValue 0 才是开启**；开启后再发 2122 + 2127 + 2123
//   HuoDongRankSubView         -> 2122 的 list[0].strValue2 是**剩余秒数**；2123 详情；2124 刷新；2125 领任务；2128 领礼包
import WebSocket from 'ws';
import protobuf from 'protobufjs';
import { readFileSync } from 'node:fs';

const UNIT = process.argv.includes('--unit');
const DAY = 86400000;

if (UNIT) {
  const M = await import('../server/src/modules/social/rank.ts');
  const checks = [];
  const ck = (n, c) => checks.push([n, !!c]);
  const mk = (id, lv = 80, gold = 0, money = 0, items = [], extra = {}) => ({
    id, accountId: id, name: id, lv, race: 1, vocation: 1, sex: 1, exp: 0,
    mapId: 'm1001', mapX: 0, mapY: 0, money, gold, createdAt: 0,
    items: items.map((pair, i) => ({ uuid: pair[0] + '-' + i, tempId: pair[0], count: pair[1], bag: 0, slot: i })),
    tasks: [], acceptable: [], doneTasks: [], skills: [], ...extra,
  });

  // 1) 配置表与周期
  const rows = M.rkRows();
  ck('newServerHuodongData 8 行', rows.length === 8);
  ck('榜单 id = nshd_01..nshd_08', rows.map((r) => r.id).join(',') === 'nshd_01,nshd_02,nshd_03,nshd_04,nshd_05,nshd_06,nshd_07,nshd_08');
  ck('nshd_01 type=1（充值）', M.rkRowOf('nshd_01').type === 1);
  ck('nshd_03 type=2（消费）', M.rkRowOf('nshd_03').type === 2);
  ck('nshd_05 type=3（玩法）', M.rkRowOf('nshd_05').type === 3);
  ck('nshd_01 dailyGift = 10003,10', M.rkRowOf('nshd_01').dailyGift.map((x) => x.join(':')).join(';') === '10003:10');
  ck('OPEN_AT = newServerHuodongConstData.openTime', M.rkOpenAt() === 1769788800000);
  ck('duration = 12 天', M.rkCycleDays() === 12 && M.rkConstNum('duration', 0) === 12);
  ck('rkConstNum 缺键回退', M.rkConstNum('no-such-key', 7) === 7);
  const OPEN = M.rkOpenAt();
  ck('rkCycleDay(openAt) = 1', M.rkCycleDay(OPEN) === 1);
  ck('rkCycleDay(openAt+6d) = 7', M.rkCycleDay(OPEN + 6 * DAY) === 7);
  ck('rkCycleDay(openAt+12d) 回卷到 1', M.rkCycleDay(OPEN + 12 * DAY) === 1);
  ck('第 1 天开启 nshd_01/03/05', M.rkOpenIds(OPEN).join(',') === 'nshd_01,nshd_03,nshd_05');
  ck('第 7 天开启 nshd_02/04/07', M.rkOpenIds(OPEN + 6 * DAY).join(',') === 'nshd_02,nshd_04,nshd_07');
  ck('第 10 天开启 nshd_02/04/08', M.rkOpenIds(OPEN + 9 * DAY).join(',') === 'nshd_02,nshd_04,nshd_08');
  ck('rkCurrentId = 首个开启榜', M.rkCurrentId(OPEN) === 'nshd_01');
  const SETTLE = 22 * 3600000;
  ck('rkEndMs(nshd_01) = 第 6 天 22:00 结算', M.rkEndMs('nshd_01', OPEN) === OPEN + 5 * DAY + SETTLE);
  ck('rkEndMs 跨周期（openAt+12d）仍指本期末', M.rkEndMs('nshd_01', OPEN + 12 * DAY) === OPEN + 17 * DAY + SETTLE);

  // 2) 名次段与任务
  const bands = M.rkBands('nshd_01');
  ck('nshd_01 名次段 13 条', bands.length === 13);
  ck('首段 rank=1..1 num=1500', bands[0].rank[0] === 1 && bands[0].rank[1] === 1 && bands[0].num === 1500);
  ck('首段奖励首项 I0090159,3', bands[0].rewards[0][0] === 'I0090159' && bands[0].rewards[0][1] === 3);
  ck('名次段按 rank 升序', bands.every((b, i) => i === 0 || bands[i - 1].rank[0] <= b.rank[0]));
  ck('rkBandOf(nshd_01, 1) 命中首段', M.rkBandOf('nshd_01', 1)?.num === 1500);
  ck('rkBandOf 越界 = null', M.rkBandOf('nshd_01', 99999) === null);
  const tasks = M.rkTasks('nshd_01');
  ck('nshd_01 任务 10 条', tasks.length === 10);
  ck('首任务 id = kaifu_task_10001', tasks[0].id === 'kaifu_task_10001');
  ck('首任务 finishCondition = F_ChongQian', tasks[0].finish === 'F_ChongQian');
  ck('首任务 pars = [10]', tasks[0].pars.join(',') === '10');
  ck('首任务奖励 10003,20 / 10002,500', tasks[0].awards.map((x) => x.join(':')).join(';') === '10003:20;10002:500');

  // 3) 积分
  const pa = mk('u1', 80, 0, 300000, [], { recharge: { total: 300 } });
  const s1 = M.rkScoreOf(pa, 'nshd_01');
  ck('积分确定性（两次一致）', s1 === M.rkScoreOf(pa, 'nshd_01'));
  ck('积分非负', s1 >= 0);
  ck('不同榜单按各自真实台账计分', M.rkScoreOf(mk('u9', 80, 0, 0, [], { diamondSpent: 2000 }), 'nshd_03') === 2000);
  ck('鎏金排行按累计充值元数', M.rkScoreOf(pa, 'nshd_01') === 300);
  ck('消费排行按累计消费钻石', M.rkScoreOf(mk('u9', 80, 0, 0, [], { diamondSpent: 2000 }), 'nshd_03') === 2000);
  ck('符文排行按符文抽数×10', M.rkScoreOf(mk('u9', 80, 0, 0, [], { fuwen: { total: 5 } }), 'nshd_04') === 50);
  ck('衬衫排行按薰香丝获得×2', M.rkScoreOf(mk('u9', 80, 0, 0, [], { itemGainTotal: { I0030011: 10 } }), 'nshd_05') === 20);
  ck('强化排行按黑铁残片消耗×1', M.rkScoreOf(mk('u9', 80, 0, 0, [], { hyTask: { costAll: { I0020004: 10 } } }), 'nshd_06') === 10);
  ck('等级排行直接显示角色等级', M.rkScoreOf(mk('u8', 60), 'nshd_07') === 60 && M.rkScoreOf(mk('u8', 1), 'nshd_07') === 1);
  ck('战力排行按战力值', M.rkScoreOf(mk('u8', 60), 'nshd_08') > M.rkScoreOf(mk('u8', 1), 'nshd_08'));
  ck('神器排行按核心材料积分', M.rkScoreOf(mk('u9', 80, 0, 0, [], { itemGainTotal: { I0030118: 1, I0030117: 1, I0030116: 1 } }), 'hdph_01') === 34);
  ck('宝石排行按插槽重塑器积分', M.rkScoreOf(mk('u9', 80, 0, 0, [], { itemGainTotal: { I0030108: 3 } }), 'hdph_02') === 3);

  // 4) 详情载荷
  const me = mk('u1', 80, 0, 5000, [], { recharge: { total: 200 } });
  const info = M.rkInfoPayload(me, 'nshd_01', [me], OPEN);
  ck('rankId 回显', info.rankId === 'nshd_01');
  ck('closeTime 是毫秒时间戳字符串（22:00 结算）', /^\d+$/.test(info.closeTime) && Number(info.closeTime) === OPEN + 5 * DAY + SETTLE);
  ck('rankList 长度 = 名次段数', info.rankList.length === 13);
  ck('rankList 首行带 name/score/id', String(info.rankList[0].name).length > 0 && String(info.rankList[0].score).length > 0 && String(info.rankList[0].id).length > 0);
  ck('rankList 行 rank 单调递增', info.rankList.every((x, i) => i === 0 || info.rankList[i - 1].rank < x.rank));
  ck('topData 只含真实玩家（1 人=1 条）且带 playerMsg.name', info.topData.length === 1 && info.topData.every((t) => String(t.playerMsg?.name ?? '').length > 0));
  ck('topData rank 从 1 连续', info.topData.map((t) => t.rank).join(',') === '1');
  ck('无占位假名（不含烽火·甲等合成对手）', info.topData.every((t) => !/^烽火·/.test(String(t.playerMsg?.name ?? ''))) && info.rankList.every((x) => !/^烽火·/.test(String(x.name ?? ''))));
  ck('myScore 是数字字符串', /^\d+$/.test(info.myScore));
  ck('myRank >= 1（榜内有名次）', info.myRank >= 1);
  ck('myUpRankName 是裸名字（不含点）', String(info.myUpRankName).indexOf('.') < 0);
  ck('taskId 指向本榜首个任务', info.taskId === 'kaifu_task_10001');
  const pRich = mk('u2', 80, 0, 30000, [], { diamondSpent: 30000 });
  ck('taskStatus 达阈值 = 1（可领）', M.rkInfoPayload(pRich, 'nshd_03', [pRich], OPEN).taskStatus === 1);
  const th03 = M.rkTasks('nshd_03')[0].pars[0];
  ck('taskScore 不超过阈值', Number(M.rkInfoPayload(pRich, 'nshd_03', [pRich], OPEN).taskScore) <= th03);
  const empty = M.rkInfoPayload(null, 'nshd_01', [], OPEN);
  ck('未登录也能出载荷（myRank=-1 或 0 且 rankList 非空）', empty.rankList.length === 13 && (empty.myRank === -1 || empty.myRank === 0));

  // 5) 页签 / 状态 / 期次 / 公告 / 礼包
  const tabs = M.rkTabList(me, [me], OPEN);
  ck('rkTabList 条数 = 开启榜数 3', tabs.list.length === 3);
  ck('rkTabList strValue 是榜单 id', tabs.list.map((t) => t.strValue).join(',') === 'nshd_01,nshd_03,nshd_05');
  ck('rkTabList intValue 只 0/1', tabs.list.every((t) => t.intValue === 0 || t.intValue === 1));
  const peak = M.rkPeakState(OPEN);
  ck('1866 intValue 1 = 开启', peak.intValue === 1);
  ck('1866 strValue = 当前榜', peak.strValue === 'nshd_01');
  ck('1866 strValue2 = 本期结束毫秒（22:00 结算）', peak.strValue2 === String(OPEN + 5 * DAY + SETTLE));
  const hd = M.rkHdState(OPEN);
  ck('2121 intValue 0 = 开启（与 1866 相反）', hd.intValue === 0);
  ck('2121 strValue = 神器排行 hdph_01（周期第 1-6 天）', hd.strValue === 'hdph_01');
  ck('周期第 7 天切到宝石排行 hdph_02', M.rkHdState(OPEN + 6 * DAY).strValue === 'hdph_02');
  ck('2121 载荷只有 intValue/strValue 两个键（IntStrMsg）', Object.keys(hd).sort().join(',') === 'intValue,strValue');
  const close = M.rkHdClosePayload(OPEN);
  ck('2122 list[0].strValue2 = 剩余秒数（第 6 天 22:00 结算）', Number(close.list[0].strValue2) === 5 * 86400 + 22 * 3600);
  ck('2122 strValue2 不带毫秒量级', Number(close.list[0].strValue2) < 1e7);
  const notice = M.rkNoticePayload(me, [me], OPEN);
  ck('公告 rankData 条数 = 开启榜数', notice.rankData.length === 3);
  ck('公告只含真实玩家（1 人=1 条）', notice.rankData.every((r) => r.rankInfo.length === 1));
  ck('公告 closeTime 是毫秒字符串', notice.rankData.every((r) => /^\d{13}$/.test(r.closeTime)));
  const gift = M.rkGiftPayload(me, OPEN);
  ck('1872 list 条数 = 开启榜数', gift.list.length === 3);
  ck('1872 初始 intValue 全 0（可领）', gift.list.every((g) => g.intValue === 0));

  // 6) 领奖
  const pc = mk('u3', 80, 0, 30000, [], { recharge: { total: 200 } });
  const c1 = M.rkTaskClaim(pc, 'kaifu_task_10001', OPEN);
  ck('领任务成功', c1.ok === true && c1.awards.length === 2);
  ck('重复领被拒（reason=claimed）', M.rkTaskClaim(pc, 'kaifu_task_10001', OPEN).ok === false);
  ck('未知任务被拒（reason=unknown）', M.rkTaskClaim(pc, 'nope', OPEN).reason === 'unknown');
  ck('领完 taskStatus 变 2（已领）', M.rkInfoPayload(pc, 'nshd_01', [pc], OPEN).taskStatus === 2);
  ck('未达阈值任务被拒（reason=unfinished）', M.rkTaskClaim(mk('u4', 1, 0, 0), 'kaifu_task_10009', OPEN).ok === false);
  const g1 = M.rkGiftClaim(pc, 'nshd_01');
  ck('领礼包成功且发 dailyGift', g1.ok === true && g1.awards[0][0] === '10003');
  ck('重复领礼包被拒', M.rkGiftClaim(pc, 'nshd_01').reason === 'claimed');
  ck('未知榜单礼包被拒', M.rkGiftClaim(pc, 'zzz').reason === 'unknown');
  ck('领完 1872 该项 intValue 变 1', M.rkGiftPayload(pc, OPEN).list.find((g) => g.strValue === 'nshd_01').intValue === 1);

  // 7) 同榜多人排序
  const qa = mk('qa', 80, 0, 40000);
  const qb = mk('qb', 80, 0, 10000);
  const multi = M.rkInfoPayload(qa, 'nshd_03', [qa, qb], OPEN);
  ck('高分玩家排位更低（名次更小）', multi.myRank < M.rkInfoPayload(qb, 'nshd_03', [qa, qb], OPEN).myRank);
  ck('同一张榜两位玩家的 rankList 完全一致', JSON.stringify(multi.rankList.map((x) => x.id)) === JSON.stringify(M.rkInfoPayload(qb, 'nshd_03', [qa, qb], OPEN).rankList.map((x) => x.id)));

  const bad = checks.filter(([, ok]) => !ok);
  for (const [n, ok] of checks) console.log((ok ? 'ok   ' : 'FAIL ') + n);
  console.log('unit ' + (checks.length - bad.length) + '/' + checks.length);
  if (bad.length) { console.log('FAIL rank-unit'); process.exit(1); }
  console.log('PASS rank-unit');
  process.exit(0);
}

// ---- 端到端：A=test1、B=test2、C=未登录 ----
const DIR = 'proto/hot/';
const PORT = Number(process.env.PORT ?? 9100);
const HOST = process.env.HOST ?? '127.0.0.1';
const WORLD = process.env.WORLD_FILE ?? 'server/data/world.json';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const root = protobuf.loadSync(DIR + 'gamepb.proto');
const msgmap = JSON.parse(readFileSync(DIR + 'msgmap.json', 'utf8'));
const worldFile = JSON.parse(readFileSync(WORLD, 'utf8'));
const p1 = worldFile.players.find((x) => x.accountId === 'test1');
const p2 = worldFile.players.find((x) => x.accountId === 'test2');
if (!p1 || !p2) { console.log('FAIL rank (missing test1/test2 in ' + WORLD + ')'); process.exit(1); }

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
  return t.toObject(t.decode(buf), { longs: Number, defaults: false });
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
    const id = b.readUInt16LE(6); const uuid = b.readUInt16LE(8); const code = b.readInt32LE(10);
    let d = null;
    if (b.length >= 14 && (msgmap.resp[String(id)] || msgmap.req[String(id)])) { try { d = dec(id, b.subarray(14)); } catch (err) { d = null; } }
    got.push({ id, uuid, code, d });
  });
  // 第236轮 r270 全量验收假红：旧版固定 sleep(300) 等回包，实际 1867 在负载高时 351ms 才到，
  // 断言提前读到上一帧导致 rank 42/44。改成按本连接 uuid 有界等回帧（F13① 同口径），
  // 无 resp 类型（ack 空帧如 1869）也能命中：只看帧 id+uuid，不要求 d 已解码。
  const send = async (id, o) => {
    const myUuid = seq++;
    const beforeSeq = got.length;
    ws.send(frame(id, myUuid, enc(id, o)));
    for (let i = 0; i < 75; i++) {
      if (got.slice(beforeSeq).some((x) => x.id === id && x.uuid === myUuid)) return;
      await sleep(40);
    }
  };
  const clear = () => { got.length = 0; };
  const hits = (mid) => got.filter((x) => x.id === mid);
  const resps = (mid) => hits(mid).filter((x) => x.d !== null);
  return { tag, ws, send, clear, hits, resps, got, opened, netError: () => netError };
}
const login = async (c, accId, roleId) => { await c.send(1, { accId }); await c.send(3, { str: roleId }); };

const A = client('A'), B = client('B'), C = client('C');
await Promise.all([A.opened, B.opened, C.opened]);
if (A.netError() || B.netError() || C.netError()) { console.log('FAIL rank (ws connect error ' + HOST + ':' + PORT + ')'); process.exit(1); }

const checks = []; const ck = (n, c) => checks.push([n, !!c]);
const last = (c, mid) => { const h = c.resps(mid); return h.length ? h[h.length - 1] : null; };
const lastF = (c, mid) => { const h = c.hits(mid); return h.length ? h[h.length - 1] : null; };
const nowMs = Date.now();

// 0) 未登录分支：结构合法、不许崩
await C.send(1866, null);
ck('C 未登录 1866 code=0 且 intValue 是数字', Number(lastF(C, 1866)?.code ?? -1) === 0 && typeof last(C, 1866)?.d?.intValue === 'number');
await C.send(1867, null);
ck('C 未登录 1867 code=0 且 list 是数组', Number(lastF(C, 1867)?.code ?? -1) === 0 && Array.isArray(last(C, 1867)?.d?.list ?? []));
await C.send(1868, { str: 'nshd_01' });
ck('C 未登录 1868 code=0 且 rankList 非空', Number(lastF(C, 1868)?.code ?? -1) === 0 && (last(C, 1868)?.d?.rankList ?? []).length >= 10);
await C.send(2121, null);
ck('C 未登录 2121 code=0 且 intValue = 0（开启口径）', Number(lastF(C, 2121)?.code ?? -1) === 0 && Number(last(C, 2121)?.d?.intValue ?? -1) === 0);

await login(A, 'test1', p1.id);
await login(B, 'test2', p2.id);
await sleep(500);
A.clear(); B.clear();

// 1) 1866 巅峰状态
await A.send(1866, null);
const peak = last(A, 1866)?.d ?? {};
ck('A 1866 code=0', Number(lastF(A, 1866)?.code ?? -1) === 0);
ck('A 1866 intValue = 1（开启）', Number(peak.intValue ?? 0) === 1);
ck('A 1866 strValue 是榜单 id', /^nshd_\d\d$/.test(String(peak.strValue ?? '')));
ck('A 1866 strValue2 是未来毫秒时间戳', Number(peak.strValue2 ?? 0) > nowMs);

// 2) 1867 页签
await A.send(1867, null);
const tabs = last(A, 1867)?.d?.list ?? [];
ck('A 1867 code=0 且 list 非空', Number(lastF(A, 1867)?.code ?? -1) === 0 && tabs.length >= 1);
ck('A 1867 每项 strValue 是榜单 id', tabs.every((t) => /^nshd_\d\d$/.test(String(t.strValue ?? ''))));
ck('A 1867 每项 intValue 只 0/1', tabs.every((t) => Number(t.intValue ?? 0) === 0 || Number(t.intValue ?? 0) === 1));
const board = String(peak.strValue ?? 'nshd_01');

// 3) 1868 榜单详情
await A.send(1868, { str: board });
const info = last(A, 1868)?.d ?? {};
ck('A 1868 code=0 且 rankId 回显', Number(lastF(A, 1868)?.code ?? -1) === 0 && String(info.rankId ?? '') === board);
ck('A 1868 closeTime 是未来毫秒时间戳', Number(info.closeTime ?? 0) > nowMs);
ck('A 1868 rankList 非空且行带 rank', (info.rankList ?? []).length >= 10 && (info.rankList ?? []).every((x) => typeof x.rank === 'number'));
ck('A 1868 topData 只含真实玩家且带 playerMsg.name', (info.topData ?? []).length >= 1 && (info.topData ?? []).length <= 3 && (info.topData ?? []).every((t) => String(t.playerMsg?.name ?? '').length > 0));
ck('A 1868 myScore 是数字字符串', /^\d+$/.test(String(info.myScore ?? '')));
ck('A 1868 myRank >= 1', Number(info.myRank ?? 0) >= 1);
ck('A 1868 taskId 非空', String(info.taskId ?? '').length > 0);
ck('A 1868 taskStatus 在 0..2', [0, 1, 2].includes(Number(info.taskStatus ?? -1)));
ck('A 1868 myUpRankName 不含点（客户端 split 不会崩）', String(info.myUpRankName ?? '').indexOf('.') < 0);

// 4) 跨连接：B 看到的是同一张榜
await B.send(1868, { str: board });
const infoB = last(B, 1868)?.d ?? {};
ck('B 1868 code=0 且 rankId 回显', Number(lastF(B, 1868)?.code ?? -1) === 0 && String(infoB.rankId ?? '') === board);
ck('A/B 的 rankList 完全一致（同一张服务端榜）', JSON.stringify((info.rankList ?? []).map((x) => String(x.id ?? ''))) === JSON.stringify((infoB.rankList ?? []).map((x) => String(x.id ?? ''))));
ck('A/B 的 topData 名单一致', JSON.stringify((info.topData ?? []).map((x) => String(x.playerMsg?.name ?? ''))) === JSON.stringify((infoB.topData ?? []).map((x) => String(x.playerMsg?.name ?? ''))));

// 5) 1869 刷新（无 resp，只回空 ack 帧）
await A.send(1869, { str: board });
ck('1869 刷新 code=0', Number(lastF(A, 1869)?.code ?? -1) === 0);

// 6) 1872 礼包状态 + 1873 领礼包（按当前状态自适应，保证幂等）
await A.send(1872, null);
const gifts = last(A, 1872)?.d?.list ?? [];
ck('1872 code=0 且 list 条数 = 页签数', Number(lastF(A, 1872)?.code ?? -1) === 0 && gifts.length === tabs.length);
ck('1872 每项 intValue 只 0/1', gifts.every((g) => Number(g.intValue ?? 0) === 0 || Number(g.intValue ?? 0) === 1));
const giftTarget = gifts.find((g) => Number(g.intValue ?? 1) === 0) ?? null;
if (giftTarget) {
  await A.send(1873, { str: String(giftTarget.strValue) });
  ck('1873 可领 -> code=0', Number(lastF(A, 1873)?.code ?? -1) === 0);
  await A.send(1872, null);
  const after = (last(A, 1872)?.d?.list ?? []).find((g) => String(g.strValue) === String(giftTarget.strValue));
  ck('1873 领完该项 intValue 变 1', Number(after?.intValue ?? 0) === 1);
  await A.send(1873, { str: String(giftTarget.strValue) });
  ck('1873 重复领 -> code=-1', Number(lastF(A, 1873)?.code ?? -1) === -1);
} else {
  await A.send(1873, { str: String(gifts[0]?.strValue ?? board) });
  ck('1873 全部已领 -> code=-1', Number(lastF(A, 1873)?.code ?? -1) === -1);
}

// 7) 1870 领任务（同样自适应）
if (Number(info.taskStatus ?? 0) === 1) {
  await A.send(1870, { str: String(info.taskId) });
  ck('1870 可领 -> code=0', Number(lastF(A, 1870)?.code ?? -1) === 0);
  await A.send(1868, { str: board });
  ck('1870 领完 taskStatus 变 2', Number(last(A, 1868)?.d?.taskStatus ?? -1) === 2);
  await A.send(1870, { str: String(info.taskId) });
  ck('1870 重复领 -> code=-1', Number(lastF(A, 1870)?.code ?? -1) === -1);
} else {
  await A.send(1870, { str: String(info.taskId) });
  ck('1870 不可领（已领/未达）-> code=-1', Number(lastF(A, 1870)?.code ?? -1) === -1);
  await A.send(1870, { str: 'no-such-task' });
  ck('1870 未知任务 -> code=-1', Number(lastF(A, 1870)?.code ?? -1) === -1);
}

// 8) 1871 公告
await A.send(1871, null);
const notice = last(A, 1871)?.d?.rankData ?? [];
ck('1871 code=0 且 rankData 非空', Number(lastF(A, 1871)?.code ?? -1) === 0 && notice.length >= 1);
ck('1871 每榜最多前三（真实玩家）且 closeTime 是毫秒字符串', notice.every((r) => (r.rankInfo ?? []).length >= 1 && (r.rankInfo ?? []).length <= 3 && /^\d{13}$/.test(String(r.closeTime ?? ''))));

// 9) 2121–2128 活动排行
await A.send(2121, null);
const hd = last(A, 2121)?.d ?? {};
ck('A 2121 code=0 且 intValue = 0（开启）', Number(lastF(A, 2121)?.code ?? -1) === 0 && Number(hd.intValue ?? -1) === 0);
ck('A 2121 strValue 是活动排行 id hdph_01/02', /^hdph_0[12]$/.test(String(hd.strValue ?? '')));
const hdBoard = String(hd.strValue ?? board);
await A.send(2122, null);
const hdClose = last(A, 2122)?.d?.list ?? [];
ck('A 2122 code=0 且 list 非空', Number(lastF(A, 2122)?.code ?? -1) === 0 && hdClose.length >= 1);
ck('A 2122 strValue2 是剩余秒数（<= 6 天）', Number(hdClose[0]?.strValue2 ?? -1) > 0 && Number(hdClose[0]?.strValue2 ?? -1) <= 6 * 86400);
await A.send(2123, { str: hdBoard });
const hdInfo = last(A, 2123)?.d ?? {};
ck('A 2123 code=0 且 rankId 回显', Number(lastF(A, 2123)?.code ?? -1) === 0 && String(hdInfo.rankId ?? '') === hdBoard);
ck('A 2123 rankList 非空（hdph 名次段 9 条）', (hdInfo.rankList ?? []).length >= 8);
ck('A 2122 剩余秒数与 2123 closeTime 一致（±5s）', Math.abs(Number(hdClose[0]?.strValue2 ?? 0) - Math.floor((Number(hdInfo.closeTime ?? 0) - Date.now()) / 1000)) <= 5);
await A.send(2124, { str: hdBoard });
ck('2124 刷新 code=0', Number(lastF(A, 2124)?.code ?? -1) === 0);
await A.send(2127, null);
const hdGifts = last(A, 2127)?.d?.list ?? [];
ck('2127 code=0 且 list 是数组（hdph 无 dailyGift，按不可领 1 下发避免空 body）', Number(lastF(A, 2127)?.code ?? -1) === 0 && Array.isArray(hdGifts) && hdGifts.length >= 1 && hdGifts.every((g) => Number(g.intValue ?? 0) === 1));
await A.send(2128, { str: hdBoard });
ck('2128 hdph 无礼包 -> code=-1', Number(lastF(A, 2128)?.code ?? -1) === -1);
if (Number(hdInfo.taskStatus ?? 0) === 1) {
  await A.send(2125, { str: String(hdInfo.taskId) });
  ck('2125 可领 -> code=0', Number(lastF(A, 2125)?.code ?? -1) === 0);
  await A.send(2125, { str: String(hdInfo.taskId) });
  ck('2125 重复领 -> code=-1', Number(lastF(A, 2125)?.code ?? -1) === -1);
} else {
  await A.send(2125, { str: 'no-such-task' });
  ck('2125 未知任务 -> code=-1', Number(lastF(A, 2125)?.code ?? -1) === -1);
}
await A.send(2126, null);
ck('2126 code=0 且 rankData 非空', Number(lastF(A, 2126)?.code ?? -1) === 0 && (last(A, 2126)?.d?.rankData ?? []).length >= 1);

// 10) 收尾：B 也能拿到同一张活动榜
await B.send(2123, { str: hdBoard });
const hdInfoB = last(B, 2123)?.d ?? {};
ck('B 2123 code=0 且与 A 的 rankList 一致', Number(lastF(B, 2123)?.code ?? -1) === 0 && JSON.stringify((hdInfo.rankList ?? []).map((x) => String(x.id ?? ''))) === JSON.stringify((hdInfoB.rankList ?? []).map((x) => String(x.id ?? ''))));

const bad = checks.filter(([, ok]) => !ok);
for (const [n, ok] of checks) console.log((ok ? 'ok   ' : 'FAIL ') + n);
console.log('e2e ' + (checks.length - bad.length) + '/' + checks.length);
A.ws.close(); B.ws.close(); C.ws.close();
await sleep(150);
if (bad.length) { console.log('FAIL rank'); process.exit(1); }
console.log('PASS rank');
process.exit(0);
