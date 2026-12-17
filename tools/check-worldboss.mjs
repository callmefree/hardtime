// tools/check-worldboss.mjs - 第 99 轮：世界 Boss 双族（试炼 WorldBoss 1831–1844 / TBC 世界 Boss 1782–1794）
//   node tools/check-worldboss.mjs --unit      纯逻辑单测 server/src/modules/shared/combat/worldboss.ts（不起服务）
//   PROTO_DIR=hot PORT=9100 WORLD_FILE=... node tools/check-worldboss.mjs
// 断言依据（client-hot 抠出来的消费者）：
//   worldBossDlg.refresh        -> 1834；worldBossData.bossId[0].indexOf(strValue) 反查行；按 intValue==1 优先、strValue3 升序排
//   WorldBossSubView.onShowBossInfo -> 1835：bossId 必须是 MonsterData 里的怪（查 spine）、time 是剩余毫秒（客户端 startTimer 直接用 ms 并与 18e5 比较）、
//                                   nandu 决定 worldBossRoleNum 队伍人数、awardStatus 按 it2==行下标+1 匹配、rank>rankPer 时用 range
//   WorldBossSubView            -> 进详情发 1837{str:bossId}；挑战发 1836；助战发 1838（回调 code=0 才刷新）
//   WorldBossManager            -> S2C_1836 code=0 关界面；S2C_1844 弹 GuildLongPopDlg（只读 strValue 做 formatNum）
//   WorldBossDayRankView        -> 1831{str:怪 id}；DreamRankPlayer / myRank / sllyRank
//   WorldBossRiZhiDlg           -> 1832：timestamp 是毫秒字符串
//   RedPointManager             -> S2C_1833 是 Int3Msg 红点三元组
//   TBCWorldBossDlg             -> 1782：intValue=HP 百分比、intValue4=状态、intValue3=今日剩余次数；参加 1787{it:3} -> MzTeam
//   TBCWorldBossRankDlg         -> 1784 ArenaRankInfo（hurtString 显示伤害）
//   TBCWorldBossShopDlg         -> 1793 列表（strValue=giftId、intValue=剩余可买）；买 1794{str:giftId}
import WebSocket from 'ws';
import protobuf from 'protobufjs';
import { readFileSync } from 'node:fs';

const UNIT = process.argv.includes('--unit');
const checks = [];
const ck = (name, cond) => checks.push([name, !!cond]);
const mk = (id, lv = 80, gold = 0, items = []) => ({
  id, accountId: id, name: id, lv, race: 1, vocation: 1, sex: 1, exp: 0,
  mapId: 'm1001', mapX: 0, mapY: 0, money: 0, gold, createdAt: 0,
  items: items.map((pair, i) => ({ uuid: pair[0] + '-' + i, tempId: pair[0], count: pair[1], bag: 0, slot: i })),
  tasks: [], acceptable: [], doneTasks: [], skills: [],
});

if (UNIT) {
  const M = await import('../server/src/modules/shared/combat/worldboss.ts');
  const R = await import('../server/src/modules/shared/room/rooms.ts');
  // batch62：伙伴池 = 同一账号其他真实角色；单测注入 3 个角色夹具。
  R.setPartnerPoolProvider(() => [mk('alt-1'), mk('alt-2'), mk('alt-3')]);

  // 1) 配置表
  const rows = M.wbRows();
  ck('worldBossData 5 行', rows.length === 5);
  ck('五首领名次固定', rows.map((r) => r.name).join(',') === '深渊领主,怨毒骸骨,焰足幽灵蛛,烬翼邪龙,凝视之眼');
  ck('每行 11 个怪', rows.every((r) => r.bossIds.length === 11));
  ck('行 1 首尾怪 = SL_BS1000001 / SL_BS1000999', rows[0].bossIds[0] === 'SL_BS1000001' && rows[0].bossIds[10] === 'SL_BS1000999');
  ck('previousId 成环（1<-5）', rows[0].previousId === '5' && rows[4].previousId === '4');
  ck('wbRowByKey(首怪 id) -> 行 1', M.wbRowByKey('SL_BS1000001').id === '1');
  ck('wbRowByKey(任意怪 id) -> 行 2', M.wbRowByKey('SL_BS2000007').id === '2');
  ck('wbRowByKey(行 id) -> 行 2', M.wbRowByKey('2').id === '2');
  ck('wbRowByKey(空串) 退回行 1', M.wbRowByKey('').id === '1');
  ck('wbRowByKey(未知) = null', M.wbRowByKey('nope') === null);
  ck('numberOfChallenges = 3', M.wbConstInt('numberOfChallenges', 0) === 3);
  ck('buyNumber = 5', M.wbConstInt('buyNumber', 0) === 5);
  ck('wbConstInt 缺键回退', M.wbConstInt('no-such-key', 7) === 7);
  ck('challengeItem = I0020136', M.wbTicketId() === 'I0020136');
  ck('costItem = 10004', M.wbCostItem() === '10004');
  const prices = M.wbPrices();
  ck('price 阶梯 5 档', prices.length === 5);
  ck('price 首档 1/10', prices[0].n === 1 && prices[0].cost === 10);
  ck('price 末档 5/30', prices[4].n === 5 && prices[4].cost === 30);
  ck('roleNum 1 -> 1', M.wbRoleNum(1) === 1);
  ck('roleNum 5 -> 4', M.wbRoleNum(5) === 4);
  ck('roleNum 10 -> 5', M.wbRoleNum(10) === 5);
  ck('roleNum 999 -> 5', M.wbRoleNum(999) === 5);
  ck('MonsterData 血量 = 202000', M.wbMonsterHp('SL_BS1000001') === 202000);
  ck('未知怪血量回退 2e6', M.wbMonsterHp('nope') === 2000000);
  const awards = M.wbAwardsOf('SL_BS1000001', 1);
  ck('SL_BS1000001 难度 1 有奖励行', awards.length >= 3);
  ck('首档 range = 0.1', awards[0].range === 0.1);
  ck('首档首奖 I0020004,150', awards[0].rewards[0][0] === 'I0020004' && awards[0].rewards[0][1] === 150);
  ck('奖励档数量 300+', M.wbAwards().length >= 300);

  // 2) 时间窗
  ck('epoch = opentime', M.wbEpoch() === 1767715200000);
  const openFlags = rows.filter((r) => M.wbWindowOf(r).isOpen);
  ck('同一时刻只有 1 个首领开放', openFlags.length === 1);
  ck('wbOpenRow 命中开放行', M.wbOpenRow().id === openFlags[0].id);
  ck('未开放行的 remain > 0', rows.filter((r) => !M.wbWindowOf(r).isOpen).every((r) => M.wbWindowOf(r).remain > 0));
  ck('开放行 remain 在 7 天内', M.wbWindowOf(openFlags[0]).remain <= 7 * 86400);
  ck('日键 YYYY-MM-DD', /^\d{4}-\d{2}-\d{2}$/.test(M.wbDayKey()));

  // 3) 存档与难度
  const pa = mk('ua');
  const s0 = M.wbSaveOf(pa);
  ck('新存档 tries = 3', s0.tries === 3);
  ck('新存档 bought = 0', s0.bought === 0);
  ck('新存档 dmg 空', Object.keys(s0.dmg).length === 0);
  ck('迟到一天 -> 按日重置（通关进度保留）', (() => { pa.worldBoss.day = '2000-01-01'; pa.worldBoss.tries = 0; pa.worldBoss.clear = { 1: 2 }; const s = M.wbSaveOf(pa); return s.tries === 3 && s.clear[1] === 2; })());
  delete pa.worldBoss.clear[rows[0].id];
  ck('难度：未通关 = 1', M.wbStageOf(pa, rows[0]) === 1);
  pa.worldBoss.clear[rows[0].id] = 3;
  ck('难度：通关 3 关 -> 4', M.wbStageOf(pa, rows[0]) === 4);
  pa.worldBoss.clear[rows[0].id] = 10;
  ck('难度：10 关全清 -> 999 无尽', M.wbStageOf(pa, rows[0]) === 999);
  delete pa.worldBoss.clear[rows[0].id];
  ck('wbMonsterOf(1)/(10)/(999)', M.wbMonsterOf(rows[0], 1) === 'SL_BS1000001' && M.wbMonsterOf(rows[0], 10) === 'SL_BS1000010' && M.wbMonsterOf(rows[0], 999) === 'SL_BS1000999');

  // 4) 载荷
  const list = M.wbListPayload();
  ck('1834 bosslist 5 条', list.bosslist.length === 5);
  ck('1834 strValue = 行首怪 id', list.bosslist[0].strValue === 'SL_BS1000001');
  ck('1834 strValue2 = 行名', list.bosslist[0].strValue2 === '深渊领主');
  ck('1834 恰好 1 条 intValue=1', list.bosslist.filter((b) => b.intValue === 1).length === 1);
  ck('1834 strValue3 是毫秒数字符串', list.bosslist.every((b) => /^\d+$/.test(b.strValue3) && Number(b.strValue3) >= 1000 && Number(b.strValue3) % 1000 === 0));
  const pb = mk('ub');
  const info = M.wbInfoPayload(pb, rows[0].bossIds[0], [pb, pa]);
  ck('1835 bossId 是该行的怪', rows[0].bossIds.includes(info.bossId));
  ck('1835 nandu 从 1 起', info.nandu === 1);
  ck('1835 challengeNum = 3', info.challengeNum === 3);
  ck('1835 buyNum = 0', info.buyNum === 0);
  ck('1835 time 是毫秒数字符串', /^\d+$/.test(info.time) && (Number(info.time) === 0 || Number(info.time) >= 1000));
  ck('1835 range 是百分比串', info.range.endsWith('%'));
  ck('1835 listValue = 11 个怪', info.listValue.length === 11);
  ck('1835 awardStatus it2 从 1 递增', info.awardStatus.every((a, i) => a.it2 === i + 1));
  ck('1835 awardStatus it1 只 0/2', info.awardStatus.every((a) => a.it1 === 0 || a.it1 === 2));
  ck('1835 未打时 maxHurt=0 / rank=0', info.maxHurt === 0 && info.rank === 0);
  const team = M.wbTeamPayload(pb, info.bossId, false);
  ck('1837 队伍人数 = roleNum[1] = 1', team.players.length === 1);
  ck('1837 首位是自己', String(team.players[0].playerMsg.id) === pb.id);
  ck('1837 每项一份技能方案位', team.skillPrograms.length === team.players.length);
  const cand = M.wbTeamPayload(pb, info.bossId, true);
  ck('1838 候选人数 >= 队伍人数', cand.players.length >= team.players.length);

  // 5) 挑战
  const row0 = M.wbOpenRow();
  const pc = mk('uc');
  const f1 = M.wbChallenge(pc, row0.id, 0);
  ck('1836 开放期挑战成功', f1.ok && !f1.useTicket);
  ck('1836 伤害 > 0', f1.hurt > 0);
  ck('1836 扣掉 1 次免费', M.wbSaveOf(pc).tries === 2);
  ck('1836 伤害累计进 dmg', M.wbSaveOf(pc).dmg[f1.monsterId] === f1.hurt);
  ck('1836 写战报', M.wbSaveOf(pc).logs.length === 1);
  const f2 = M.wbChallenge(pc, row0.id, 0);
  const f3 = M.wbChallenge(pc, row0.id, 0);
  ck('1836 三次用完免费次数', M.wbSaveOf(pc).tries === 0 && f2.ok && f3.ok);
  const f4 = M.wbChallenge(pc, row0.id, 0);
  ck('1836 无次数无门票 -> no_try', !f4.ok && f4.reason === 'no_try');
  const f5 = M.wbChallenge(pc, row0.id, 1);
  ck('1836 有门票 -> useTicket', f5.ok && f5.useTicket);
  ck('1836 用门票不扣免费次数', M.wbSaveOf(pc).tries === 0);
  const closed = rows.find((r) => r.id !== row0.id);
  const f6 = M.wbChallenge(pc, closed.id, 5);
  ck('1836 未开放行 -> closed', !f6.ok && f6.reason === 'closed');
  const pd = mk('ud');
  const hp0 = M.wbMonsterHp(M.wbMonsterOf(row0, 1));
  M.wbSaveOf(pd).dmg[M.wbMonsterOf(row0, 1)] = hp0 - 1;
  const f7 = M.wbChallenge(pd, row0.id, 0);
  ck('1836 打满血量 -> 通关该关', f7.cleared === true && M.wbSaveOf(pd).clear[row0.id] === 1);
  ck('1836 下一关难度 +1', M.wbStageOf(pd, row0) === 2);
  const pe = mk('ue');
  const mid1 = M.wbMonsterOf(row0, 1);
  M.wbSaveOf(pe).dmg[mid1] = Math.round(hp0 * 0.12);
  const infoPe = M.wbInfoPayload(pe, row0.id, [pe]);
  ck('1835 maxHurt 跟随累计伤害', infoPe.maxHurt > 0 && infoPe.rank === 1);
  const f8 = M.wbChallenge(pe, row0.id, 0);
  ck('1836 伤害达标自动发奖', f8.awards.length > 0);
  ck('1836 已发奖励进 claimed', M.wbSaveOf(pe).claimed.length > 0);
  const info2 = M.wbInfoPayload(pe, row0.id, [pe]);
  ck('1835 达标后 awardStatus 出现 2', info2.awardStatus.some((a) => a.it1 === 2));
  ck('1835 未达标档位仍是 0', info2.awardStatus.some((a) => a.it1 === 0));
  const logs = M.wbLogPayload(pc);
  ck('1832 战报条数 = 成功挑战次数', logs.singleLog.length === 4);
  ck('1832 timestamp 是毫秒字符串', /^\d{13}$/.test(logs.singleLog[0].timestamp));
  ck('1832 vocations/levels 一一对应', logs.singleLog.every((l) => l.vocations.length === l.levels.length && l.vocations.length > 0));
  const red = M.wbRedPayload(pc);
  ck('1833 it1 = 1', red.it1 === 1);
  ck('1833 it2 可挑战 = 1', red.it2 === 1);

  // 6) 买次数
  const pf = mk('uf');
  const q1 = M.wbBuyCost(pf, 1);
  ck('1842 第 1 次 10', q1.ok && q1.cost === 10 && q1.item === '10004');
  M.wbBuyApply(pf, 1);
  ck('1842 买后 tries=4 bought=1', M.wbSaveOf(pf).tries === 4 && M.wbSaveOf(pf).bought === 1);
  const q2 = M.wbBuyCost(pf, 2);
  ck('1842 第 2/3 次 15+20=35', q2.ok && q2.cost === 35);
  const q3 = M.wbBuyCost(pf, 5);
  ck('1842 超过 buyNumber -> limit', !q3.ok && q3.reason === 'limit');

  // 7) 排行
  const pg = mk('ug'), ph = mk('uh');
  M.wbSaveOf(pg).dmg[f8.monsterId] = 5000;
  M.wbSaveOf(ph).dmg[f8.monsterId] = 9000;
  const rank = M.wbRankPayload(pg, [pg, ph], f8.monsterId);
  ck('1831 榜单按伤害降序', rank.DreamRankPlayer[0].hurt === 9000);
  ck('1831 我的名次 = 2', rank.myRank === 2 && rank.sllyRank === '2');
  ck('1831 bossId 回显', rank.bossId === f8.monsterId);
  ck('1831 hurtStr 是伤害字符串', rank.DreamRankPlayer[0].hurtStr === '9000');

  // 8) TBC 世界 Boss
  const sj = M.sjRow();
  ck('shiJieBossData mapId = fns005', sj.mapId === 'fns005');
  ck('世界 Boss 怪 = Hd_tbc00002', sj.mapBossId === 'Hd_tbc00002');
  ck('joinMaxNum = 5', sj.joinMaxNum === 5);
  ck('partnerNum = 2', sj.partnerNum === 2);
  ck('ticket 两档', sj.tickets.length === 2);
  ck('participationAward = I0030082,400', sj.participationAward[0][0] === 'I0030082' && sj.participationAward[0][1] === 400);
  const gifts = M.sjGifts();
  ck('shiJieBossGift 至少 2 档', gifts.length >= 2);
  ck('首档 11301 免费', gifts[0].giftId === '11301' && gifts[0].price === 0);
  ck('次档 11302 售价 30', gifts.find((g) => g.giftId === '11302').price === 30);
  ck('礼包奖励解析', gifts[0].awards[0][0] === 'I0020135' && gifts[0].awards[0][1] === 2);
  ck('shiJieBossAward 至少 3 段', M.sjAwards().length >= 3);
  ck('首段名次 1..1', M.sjAwards()[0].range[0] === 1 && M.sjAwards()[0].range[1] === 1);
  ck('次段名次 2..5', M.sjAwards()[1].range[0] === 2 && M.sjAwards()[1].range[1] === 5);
  const ph0 = M.sjPhase();
  ck('sjPhase state 合法', [0, 1, 2, 3].includes(ph0.state) && ph0.remain >= 0);
  process.env.SJBOSS_FORCE_OPEN = '1';
  ck('SJBOSS_FORCE_OPEN=1 -> state 2', M.sjPhase().state === 2);
  delete process.env.SJBOSS_FORCE_OPEN;
  M.sjReset();
  const st = M.sjState();
  ck('共享态初始满血', st.hp === st.hpMax && st.kills === 0);
  const pi = mk('ui');
  pi.items = [{ tempId: 'I0020135', count: 5 }];
  const i1 = M.sjInfoPayload(pi);
  ck('1782 初始 HP 100%', i1.intValue === 100);
  ck('1782 剩余次数 = joinMaxNum', i1.intValue3 === 5);
  ck('1782 strValue = 地图 Boss id', i1.strValue === 'Hd_tbc00002');
  process.env.SJBOSS_FORCE_OPEN = '1';
  const j1 = M.sjJoin(pi);
  ck('1787 参加成功', j1.ok && j1.hurt > 0);
  ck('1787 队伍 = 1 + partnerNum', j1.players.length === 3);
  ck('1787 参与奖 = I0030082,400', j1.awards[0][0] === 'I0030082');
  ck('1787 共享血量下降', M.sjState().hp < M.sjState().hpMax);
  const i2 = M.sjInfoPayload(pi);
  ck('1782 HP 百分比下降', i2.intValue < 100);
  ck('1782 剩余次数 -1', i2.intValue3 === 4);
  const pj = mk('uj');
  pj.items = [{ tempId: 'I0020135', count: 5 }];
  const j2 = M.sjJoin(pj);
  ck('1787 第二人参加成功', j2.ok);
  const r1 = M.sjRankPayload(pi, [pi, pj]);
  ck('1784 排行含两名玩家', r1.arenaRankPlayer.length === 2);
  ck('1784 首名伤害 = 我', r1.arenaRankPlayer[0].hurtString === String(r1.arenaRankPlayer[0].score));
  ck('1784 myScore = 我的累计伤害', r1.myScore > 0);
  const g1 = M.sjGiftPayload(pi);
  ck('1793 列表条数 = 礼包数', g1.list.length === gifts.length);
  ck('1793 intValue = buyNum - 已买', g1.list[0].intValue === gifts[0].buyNum);
  const b1 = M.sjGiftBuy(pi, gifts[0].giftId);
  ck('1794 首档购买成功', b1.ok && b1.awards.length > 0);
  ck('1794 达限购后失败', !M.sjGiftBuy(pi, gifts[0].giftId).ok);
  ck('1794 未知礼包失败', !M.sjGiftBuy(pi, 'nope').ok);
  ck('1793 买后剩余 0', M.sjGiftPayload(pi).list[0].intValue === 0);
  M.wbSaveOf(pi).tbcKills = 5;
  ck('1787 超过 joinMaxNum -> limit', (() => { const r = M.sjJoin(pi); return !r.ok && r.reason === 'limit'; })());
  delete process.env.SJBOSS_FORCE_OPEN;

  const bad = checks.filter((c) => !c[1]);
  for (const [n, ok] of checks) if (!ok) console.log('  x ' + n);
  console.log('unit ' + (checks.length - bad.length) + '/' + checks.length);
  if (bad.length) { console.log('FAIL worldboss-unit'); process.exit(1); }
  console.log('PASS worldboss-unit');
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
if (!p1 || !p2) { console.log('FAIL worldboss (missing test1/test2 in ' + WORLD + ')'); process.exit(1); }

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
  // 第 211 轮：把固定 sleep(300) 改成「等本号新帧」有界轮询 —— 串行验收负载下 1835/1836 等回包会晚到，
  // 固定窗口会让紧随其后的 last() 读到空（历史上是同类假红的最大来源）。无 resp 类型的号保持原 300ms。
  const send = async (id, o) => {
    const before = got.length;
    ws.send(frame(id, seq++, enc(id, o)));
    if (!msgmap.resp[String(id)]) { await sleep(300); return; }
    for (let i = 0; i < 200; i++) {
      if (got.length > before && got.slice(before).some((x) => x.id === id)) break;
      await sleep(40);
    }
    await sleep(120);
  };
  const clear = () => { got.length = 0; };
  const hits = (mid) => got.filter((x) => x.id === mid);
  const resps = (mid) => hits(mid).filter((x) => x.d !== null);
  const last = (mid) => { const h = resps(mid); return h.length ? h[h.length - 1].d : null; };
  const lastF = (mid) => { const h = hits(mid); return h.length ? h[h.length - 1] : null; };
  const pushes = (mid) => hits(mid).filter((x) => x.uuid === 0 && x.d !== null);
  // 有界轮询等新帧（串行验收负载下固定 sleep(300) 会读到空，第 211 轮统一做法）。
  const waitResp = async (mid, before, ms = 8000) => {
    for (let i = 0; i < ms / 40; i++) {
      const h = resps(mid);
      if (h.length > before) return h[h.length - 1].d;
      await sleep(40);
    }
    return last(mid);
  };
  return { tag, ws, send, clear, hits, resps, last, lastF, pushes, waitResp, got, opened, netError: () => netError };
}
const login = async (c, accId, roleId) => { await c.send(1, { accId }); await c.send(3, { str: roleId }); };

const A = client('A'), B = client('B'), C = client('C');
await Promise.all([A.opened, B.opened, C.opened]);
if (A.netError()) { console.log('FAIL worldboss (cannot connect ' + HOST + ':' + PORT + ')'); process.exit(1); }
await login(A, 'test1', p1.id);
await login(B, 'test2', p2.id);

// 第 211 轮：1781 TBC 世界 Boss 开闭播报（登录 pushExtend 发）。
// 本探针只跑 HOT 表（DIR 硬编码 proto/hot/）；验收服以 SJBOSS_FORCE_OPEN=1 启动 ⇒ sjPhase.state=2。
for (let i = 0; i < 75 && A.hits(1781).length === 0; i++) await sleep(40);
const w1781 = A.pushes(1781)[0]?.d ?? null;
ck('1781 登录推送存在', !!w1781);
ck('1781 intValue2 是合法状态 0..3', [0, 1, 2, 3].includes(w1781?.intValue2));
ck('1781 intValue 与状态一致', w1781?.intValue === (w1781?.intValue2 === 1 || w1781?.intValue2 === 2 ? 1 : 0));
ck('1781 strValue 是秒串', /^\d+$/.test(String(w1781?.strValue ?? '')));

// 1) 1834 试炼列表
A.clear();
await A.send(1834, null);
const list = A.last(1834);
ck('1834 有回包', !!list);
ck('1834 bosslist 5 条', list && (list.bosslist ?? []).length === 5);
const openRow = (list?.bosslist ?? []).find((b) => b.intValue === 1);
ck('1834 恰好 1 个开放首领', (list?.bosslist ?? []).filter((b) => b.intValue === 1).length === 1);
ck('1834 开放项有行名与倒计时', !!openRow && !!openRow.strValue2 && Number(openRow.strValue3) > 0);
ck('1834 冷门项也带倒计时', (list?.bosslist ?? []).filter((b) => b.intValue === 0).every((b) => Number(b.strValue3) > 0));

// 2) 1835 详情
A.clear();
await A.send(1835, { str: openRow.strValue });
const info = A.last(1835);
ck('1835 code=0', A.lastF(1835)?.code === 0);
ck('1835 bossId 存在', !!info && /^SL_BS\d+$/.test(info.bossId));
ck('1835 nandu >= 1', info && info.nandu >= 1);
// 挑战次数 / 已买次数按日重置，但同一份 world 连跑会残留 —— 取基线做相对断言
const tries0 = Number(info?.challengeNum ?? 0);
const bought0 = Number(info?.buyNum ?? 0);
ck('1835 challengeNum 0..3', !!info && tries0 >= 0 && tries0 <= 3);
ck('1835 buyNum 0..5', !!info && bought0 >= 0 && bought0 <= 5);
ck('1835 listValue 11 个怪', info && (info.listValue ?? []).length === 11);
ck('1835 awardStatus 有档位', info && (info.awardStatus ?? []).length > 0);
ck('1835 awardStatus it2 从 1 递增', (info?.awardStatus ?? []).every((a, i) => a.it2 === i + 1));
ck('1835 time 是毫秒数字符串', !!info && /^\d+$/.test(info.time));
ck('1835 rank 与累计伤害一致', !!info && (Number(info.maxHurt ?? 0) === 0 ? info.rank === 0 : info.rank >= 1));

// 3) 1837 / 1838 助战
// 第 220 轮修：先取 1838 候选名单，再用 1841 把 test1 可能残留的战灵队伍逐个移出，
// 保证 1837 落到「按难度自动配人」分支。否则上一轮验收（check-partner 会 1840 入队且不清理）
// 留下的队伍会让本条断言受共享存档影响而假红。
A.clear();
const n1838 = A.resps(1838).length;
await A.send(1838, null);
const cand = await A.waitResp(1838, n1838);
ck('1838 有候选列表', !!cand && (cand.players ?? []).length >= 1);
for (const pl of cand?.players ?? []) { await A.send(1841, { str: String(pl?.playerMsg?.id ?? '') }); }
const wantTeam = { 1: 1, 2: 2, 3: 3, 4: 3, 5: 4, 6: 4, 7: 5, 8: 5, 9: 5, 10: 5, 999: 5 }[info.nandu] ?? 1;
// 有界重试：清理 1841 与随后的 1837 之间允许短暂不一致，最多 3 次、每次 150ms，
// 避免共享存档/负载下取到清理前的旧帧造成假红。
let team = null;
for (let attempt = 0; attempt < 3; attempt++) {
  A.clear();
  const n1837 = A.resps(1837).length;
  await A.send(1837, { str: info.bossId });
  team = await A.waitResp(1837, n1837);
  if (team && (team.players ?? []).length === wantTeam) break;
  await new Promise((r) => setTimeout(r, 150));
}
ck('1837 有助战队伍', !!team && (team.players ?? []).length >= 1);
ck('1837 队伍首位是自己', !!team && String(team.players[0].playerMsg.id) === p1.id);
ck('1837 队伍人数 = worldBossRoleNum[nandu]', !!team && team.players.length === wantTeam);

// 4) 1833 红点 + 1832 战报
A.clear();
await A.send(1833, null);
// 1833 是请求/响应号（MainUI.start 主动 sendMsg），服务端按请求 uuid 直接回帧，不额外推 uuid=0；两种形态都接受。
const red = (A.pushes(1833)[0] ?? A.lastF(1833))?.d;
// 三元组只能是 0/1；it2「可挑战」在当天还有次数时必须为 1。it1「首次开放」只对全新号成立，
// 老号（clear 非空）按服务端口径就是 0，因此这里只断言取值范围，避免 fixture 依赖。
ck('1833 推送红点三元组是 0/1', !!red && [red.it1, red.it2, red.it3].every((v) => v === 0 || v === 1));
A.clear();
await A.send(1832, null);
const log0 = A.last(1832);
ck('1832 有战报结构', !!log0 && Array.isArray(log0.singleLog ?? []));

// 5) 1836 挑战
A.clear();
await A.send(1836, null);
const fight = A.lastF(1836);
ck('1836 回 ack', !!fight);
if (fight?.code === 0) {
  const pop = A.pushes(1844)[0]?.d;
  ck('1844 推送战果数字', !!pop && /^\d+$/.test(String(pop.strValue)) && Number(pop.strValue) > 0);
  ck('1836 后补推 1833 红点', A.pushes(1833).length >= 1);
  A.clear();
  await A.send(1835, { str: openRow.strValue });
  const info2 = A.last(1835);
  ck('1836 后 maxHurt > 0', !!info2 && info2.maxHurt > 0);
  ck('1836 后剩余次数 = 基线 - 1', !!info2 && info2.challengeNum === tries0 - 1);
  ck('1836 后 rank 上榜', !!info2 && info2.rank >= 1);
  // 6) 1842 买次数（buyNumber 上限 5，连跑时可能已买满 → 走失败分支断言）
  if (bought0 < 5) {
    A.clear();
    await A.send(1842, { it: 1 });
    ck('1842 购买 code=0', A.lastF(1842)?.code === 0);
    A.clear();
    await A.send(1835, { str: openRow.strValue });
    const info3 = A.last(1835);
    ck('1842 后次数 +1（封顶 numberOfChallenges）', !!info3 && info3.challengeNum === Math.min(3, tries0 - 1 + 1));
    ck('1842 后 buyNum = 基线 + 1', !!info3 && info3.buyNum === bought0 + 1);
    A.clear();
    await A.send(1842, { it: 5 });
    ck('1842 超买 -> code=-1', A.lastF(1842)?.code === -1);
  } else {
    A.clear();
    await A.send(1842, { it: 1 });
    ck('1842 买满后再买 -> code=-1', A.lastF(1842)?.code === -1);
  }
  // 7) 1831 排行
  A.clear();
  await A.send(1831, { str: info2?.bossId ?? info.bossId });
  const rank = A.last(1831);
  ck('1831 有排行结构', !!rank && Array.isArray(rank.DreamRankPlayer ?? []));
  ck('1831 我在榜上', !!rank && rank.myRank >= 1);
  ck('1831 sllyRank 是数字串', !!rank && /^\d+$/.test(String(rank.sllyRank)));
  ck('1831 榜首位有玩家名', !!rank && (rank.DreamRankPlayer ?? []).length > 0 && !!rank.DreamRankPlayer[0].playerInfo?.[0]?.name);
} else {
  ck('1836 未开放期返回失败（若 9100 不在 12:00~14:30 属正常）', fight?.code === -1);
}

// 8) TBC 世界 Boss（1782 / 1784 / 1793 / 1794 / 1787）
B.clear();
await B.send(1782, null);
const sj0 = B.last(1782);
ck('1782 有面板', !!sj0);
ck('1782 strValue = Hd_tbc00002', sj0?.strValue === 'Hd_tbc00002');
ck('1782 HP 百分比 0..100', !!sj0 && sj0.intValue >= 0 && sj0.intValue <= 100);
ck('1782 状态 0..3', !!sj0 && [0, 1, 2, 3].includes(sj0.intValue4));
ck('1782 剩余次数 <= joinMaxNum', !!sj0 && sj0.intValue3 <= 5);
B.clear();
await B.send(1793, null);
const shop = B.last(1793);
ck('1793 商店列表非空', !!shop && (shop.list ?? []).length >= 2);
ck('1793 strValue 是 giftId', !!shop && /^\d+$/.test(String(shop.list[0].strValue)));
const gift0 = shop?.list[0];
if (gift0) {
  B.clear();
  await B.send(1794, { str: gift0.strValue });
  const buy = B.lastF(1794);
  ck('1794 回 ack', !!buy);
  B.clear();
  await B.send(1793, null);
  const shop2 = B.last(1793);
  const remain = (shop2?.list ?? []).find((x) => String(x.strValue) === String(gift0.strValue));
  ck('1794 购买后剩余次数 -1 或已 0', !!remain && remain.intValue <= gift0.intValue);
}
B.clear();
await B.send(1784, null);
const rankSj = B.last(1784);
ck('1784 有排行结构', !!rankSj && Array.isArray(rankSj.arenaRankPlayer ?? []));

await A.send(9, { str: 'additem,I0020135,5' });
await new Promise((r) => setTimeout(r, 80));
A.clear(); B.clear();
await A.send(1787, { it: 3 });
const joinA = A.lastF(1787);
ck('1787 回包存在', !!joinA);
if (joinA?.code === 0) {
  const room = A.last(1787);
  ck('1787 回 MzTeam 载荷', !!room && (room.playerInfo ?? []).length >= 1);
  ck('1787 队长是自己', !!room && String(room.leaderId) === p1.id);
  await B.send(1782, null);
  const sj1 = B.last(1782);
  ck('1787 后 B 看到 HP 下降（跨连接共享）', !!sj1 && sj1.intValue < sj0.intValue);
  await B.send(1784, null);
  const rankB = B.last(1784);
  const aRow = (rankB?.arenaRankPlayer ?? []).find((x) => String(x.id) === p1.id);
  ck('178 4 B 看到 A 上榜（跨连接排行）', !!aRow && Number(aRow.score) > 0);
} else {
  ck('1787 未开放期返回失败（9100 未带 SJBOSS_FORCE_OPEN 时属正常）', joinA?.code === -1);
}

// 9) C 未登录：一律结构合法、不崩
C.clear();
await C.send(1834, null);
ck('C 未登录 1834 仍回列表', (C.last(1834)?.bosslist ?? []).length === 5);
await C.send(1835, { str: 'SL_BS1000001' });
ck('C 未登录 1835 结构合法', !!C.last(1835)?.bossId);
await C.send(1836, null);
ck('C 未登录 1836 返回失败', C.lastF(1836)?.code === -1);
await C.send(1782, null);
ck('C 未登录 1782 结构合法', C.last(1782)?.strValue === 'Hd_tbc00002');
await C.send(1787, { it: 3 });
ck('C 未登录 1787 返回失败', C.lastF(1787)?.code === -1);
ck('C 未收到任何 1844 推送', C.pushes(1844).length === 0);

const bad = checks.filter((c) => !c[1]);
for (const [n, ok] of checks) if (!ok) console.log('  x ' + n);
console.log('e2e ' + (checks.length - bad.length) + '/' + checks.length);
A.ws.close(); B.ws.close(); C.ws.close();
if (bad.length) { console.log('FAIL worldboss'); process.exit(1); }
console.log('PASS worldboss');
process.exit(0);
