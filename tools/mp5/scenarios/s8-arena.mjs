// tools/mp5/scenarios/s8-arena.mjs — s8 竞技场/排行：5 人互见互打（只诊断，不改 server/src）。
// 协议：631 榜单 / 633 报名 / 635 挑战 / 636 战报 / 637 战斗帧 / 638 结算(兼回放) / 640 状态 / 642 回放 / 643 生涯。
// 客户端消费者：client-hot/ArenaManager.ts(ArenaThisSeverView/ArenaSignUpDlg) / ArenaFightDlg / ArenaBattleView / ArenaRiZhiDlg。
import { readFileSync } from 'node:fs';
import { MpClient, sleep, item } from '../lib.mjs';

export const meta = { id: 's8', title: '竞技场/排行 5 人互见互打' };

const pushOf = (c, id) => c.frames.filter((f) => f.id === id && f.uuid === 0);
async function waitPush(c, id, ms = 3000) {
  const end = Date.now() + ms;
  while (Date.now() < end) { const a = pushOf(c, id); if (a.length) return a; await sleep(40); }
  return [];
}
const rowsOf = (f) => (f?.body?.arenaRankPlayer ?? []);
const rowOf = (f, pid) => rowsOf(f).find((r) => r.id === pid) ?? null;
const logHit = (env, re, n = 200) => {
  const ls = String(env.serverLog()).split('\n').filter((l) => re.test(l));
  return (ls.length ? ls[ls.length - 1] : '(server.log 无匹配行)').slice(0, n);
};
/** 只列变化的字段路径（不打印值，避免证据串爆长）。 */
function diffPaths(a, b, path = 'p', out = []) {
  if (JSON.stringify(a) === JSON.stringify(b)) return out;
  if (a && b && typeof a === 'object' && typeof b === 'object' && !Array.isArray(a)) {
    for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) diffPaths(a[k], b[k], path + '.' + k, out);
    return out;
  }
  out.push(path);
  return out;
}

export async function run(env) {
  const items = [];
  const { port, codec, roles, worldPath } = env;
  const R = roles;
  const ids = R.map((r) => r.id);
  const mk = (tag) => new MpClient({ port, codec, tag });
  const readWorld = () => JSON.parse(readFileSync(worldPath, 'utf8'));
  const recOf = (acc) => readWorld().players.find((p) => p.accountId === acc);

  // ── 登录 5 人 ────────────────────────────────────────────────────────────
  const cs = [];
  for (let i = 0; i < 5; i += 1) {
    const c = mk('c' + (i + 1));
    await c.open();
    const lg = await c.login(R[i].acc, R[i].id);
    cs.push({ c, lg });
  }
  const bad = cs.map((x, i) => (x.lg.ok ? null : R[i].acc + ':' + x.lg.step + ':' + (x.lg.frame?.code ?? 'none'))).filter(Boolean);
  items.push(item('5 人登录（隔离服 test1..test5）', bad.length ? 'broken' : 'ok',
    bad.length ? '登录失败 ' + bad.join(',') : '5 连接全部 code=0：' + cs.map((x) => x.c.roleId).join(',')));
  await sleep(1200);
  cs.forEach((x) => x.c.clear());

  // ── ① 631 榜单：5 人互相可见 ─────────────────────────────────────────────
  const f631 = await cs[0].c.sendWait(631, null, () => true, 5000);
  const seen = ids.map((id) => {
    const r = rowOf(f631, id);
    return r ? id + '/' + r.name + '/rank=' + r.rank + '/score=' + r.score + '/fight=' + r.fight + '/isRobot=' + r.isRobot : id + '=缺失';
  });
  const allSeen = ids.every((id) => !!rowOf(f631, id)?.name);
  const sig631mini = JSON.stringify(rowsOf(f631).slice(0, 5).map((r) => [r.id, r.rank, r.score]));
  items.push(item('①5 人登录后 631 排行里互相可见（id/名字/排名/战力）', allSeen ? 'ok' : 'broken',
    'S2C_631 uuid=' + f631?.uuid + ' code=' + f631?.code + ' rows=' + rowsOf(f631).length + '；' + seen.join('；')));
  const ranks = ids.map((id) => Number(rowOf(f631, id)?.rank ?? 0));
  const scores = ids.map((id) => Number(rowOf(f631, id)?.score ?? 0));
  const lvs = ids.map((id) => Number(rowOf(f631, id)?.lv ?? 0));
  // r358 Batch 15C：631 的 score 改由 PvP 积分台账驱动（RuleData.txt:24「初始 1V1 竞技场积分为 0 点」），
  //   新号未打过对局 = 0 分，名次按 score 降序、同分按 id 升序 ⇒ 5 人名次连续但不再等于 1..5。
  const sortedRanks = ranks.slice().sort((a, b) => a - b);
  const consec = sortedRanks.every((r, i) => r === sortedRanks[0] + i) && new Set(ranks).size === 5;
  items.push(item('②5 人同分（PvP 积分 0）且名次连续，同分按 id 字序定序', consec && scores.every((s) => s === 0) ? 'ok' : 'partial',
    'ranks=' + ranks.join(',') + '（按登录顺序）；score=' + scores.join(',') + '；lv=' + lvs.join(',') + '；log=' + logHit(env, /ARENA RANK SYNC/)));

  // ── ③ 5 个视角拿同一张榜 ─────────────────────────────────────────────────
  const sigs = [];
  for (let i = 0; i < 5; i += 1) {
    const f = await cs[i].c.sendWait(631, null, () => true, 5000);
    sigs.push({ uuid: f?.uuid, rows: rowsOf(f).length, sig: JSON.stringify(rowsOf(f).slice(0, 5).map((r) => [r.id, r.rank, r.score, r.fight, r.name])) });
  }
  const sameBoard = sigs.every((s) => s.sig === sigs[0].sig && s.rows === sigs[0].rows);
  items.push(item('③5 人各自请求 631 拿到同一张榜（行数与 1..5 名明细逐字节相同）', sameBoard ? 'ok' : 'broken',
    'rows=' + sigs.map((s) => s.rows).join('/') + '；uuid=' + sigs.map((s) => s.uuid).join(',') + '；前 5 行=' + sigs[0].sig.slice(0, 190)));

  // ── ④ 633 报名 ──────────────────────────────────────────────────────────
  cs.forEach((x) => x.c.clear());
  const u633 = await cs[0].c.send(633, null, { wait: 0 });
  const f633 = await cs[0].c.waitCode(633, u633, 3000);
  const p640 = await waitPush(cs[0].c, 640, 3000);
  items.push(item('④A 发 633 报名 → ack code=0 且补推 640 isBaoMing=1/baomingCount=1',
    f633 && f633.code === 0 && Number(p640[0]?.body?.isBaoMing) === 1 ? 'ok' : 'broken',
    'S2C_633 uuid=' + u633 + ' code=' + f633?.code + '；640 push isBaoMing=' + p640[0]?.body?.isBaoMing
    + ' baomingCount=' + p640[0]?.body?.baomingCount + ' tiaozhanCount=' + p640[0]?.body?.tiaozhanCount
    + '；log=' + logHit(env, /ARENA 633/)));

  const b640 = await cs[1].c.sendWait(640, null, () => true, 3000);
  items.push(item('⑤报名态按角色隔离（B 未报名仍 isBaoMing=-1）', Number(b640?.body?.isBaoMing) === -1 ? 'ok' : 'broken',
    'S2C_640 uuid=' + b640?.uuid + ' code=' + b640?.code + ' isBaoMing=' + b640?.body?.isBaoMing + ' baomingCount=' + b640?.body?.baomingCount));

  // ── ⑥ 635 挑战（B 在线）─────────────────────────────────────────────────
  cs.forEach((x) => x.c.clear());
  const u635 = await cs[0].c.send(635, { str1: R[1].id }, { wait: 0 });
  const a635 = await cs[0].c.waitCode(635, u635, 4000);
  const a637p = await waitPush(cs[0].c, 637, 2500);
  await sleep(700);
  const bFramesAt635 = cs[1].c.frames.map((f) => f.id + ':' + f.uuid);
  items.push(item('⑥A 635 挑战 B → A 收 635(200 行)+637 逐帧预览（客户端 playBattle 靠这两帧）',
    a635 && rowsOf(a635).length >= 3 && a637p.length >= 1 ? 'ok' : 'broken',
    'S2C_635 uuid=' + u635 + ' code=' + a635?.code + ' rows=' + rowsOf(a635).length
    + '；637 push list=' + (a637p[0]?.body?.list ?? []).length + ' 段；log=' + logHit(env, /ARENA 635/)));
  items.push(item('⑦635 阶段 B 完全没被触达（收帧数 0）——挑战单方面发起，B 到结算才知情',
    bFramesAt635.length === 0 ? 'partial' : 'broken',
    'B(' + R[1].id + ') 在 635 后收到帧=' + (bFramesAt635.length ? bFramesAt635.join(',') : '0 帧') + '；635 handler 只 setChallenge + 给 A 推 637'));

  // 存档快照（B）：638 之前
  const snapB = JSON.stringify(recOf('test2'));

  // ── ⑧ 638 结算：双视角 ──────────────────────────────────────────────────
  cs.forEach((x) => x.c.clear());
  const u638 = await cs[0].c.send(638, { str: '' }, { wait: 0 });
  const a638 = await cs[0].c.waitCode(638, u638, 4000);
  const b638 = await waitPush(cs[1].c, 638, 3000);
  await sleep(300);
  const duelId = String(a638?.body?.id ?? '');
  items.push(item('⑧A 638 结算 → A 收合法 FightResult（isattack=1 + res/score/scoreChange/id/nametarget 齐全）',
    a638 && Number(a638.body.isattack) === 1 && duelId.startsWith('duel-') ? 'ok' : 'broken',
    'S2C_638 uuid=' + u638 + ' code=' + a638?.code + ' isattack=' + a638?.body?.isattack + ' res=' + a638?.body?.res
    + ' score=' + a638?.body?.score + ' scoreChange=' + a638?.body?.scoreChange + ' nametarget=' + a638?.body?.nametarget
    + ' id=' + duelId + '；log=' + logHit(env, /ARENA PVP duel/)));
  items.push(item('⑨B 同时收到 638 推送 isattack=0 同一 duelId（双端互见这一战）',
    b638.length >= 1 && Number(b638[0].body.isattack) === 0 && String(b638[0].body.id) === duelId ? 'ok' : 'broken',
    'S2C_638 push uuid=' + b638[0]?.uuid + ' isattack=' + b638[0]?.body?.isattack + ' res=' + b638[0]?.body?.res
    + ' scoreChange=' + b638[0]?.body?.scoreChange + ' score=' + b638[0]?.body?.score + ' nametarget=' + b638[0]?.body?.nametarget
    + ' id=' + b638[0]?.body?.id));
  const b640p = await waitPush(cs[1].c, 640, 2000);
  const b643p = await waitPush(cs[1].c, 643, 2000);
  items.push(item('⑩B 收 640/643 主动推送：historyScore 与战报 score 一致、winCount 随之变动',
    b640p.length >= 1 && b643p.length >= 1 && Number(b643p[0].body.historyScore) === Number(b638[0]?.body?.score) ? 'ok' : 'broken',
    '640 push tiaozhanCount=' + b640p[0]?.body?.tiaozhanCount + ' winCount=' + b640p[0]?.body?.winCount
    + ' isBaoMing=' + b640p[0]?.body?.isBaoMing + '；643 push historyScore=' + b643p[0]?.body?.historyScore
    + ' shengyaList=' + (b643p[0]?.body?.shengyaList ?? []).length));
  // r349 Batch 11C P9：防守不再扣次数（tiaoZhanMax 是主动挑战资源）⇒ 期望 B 仍 5 次。
  items.push(item('⑪被挑战方不消耗挑战次数（B 没发过 635/638，tiaozhanCount 保持 5）',
    Number(b640p[0]?.body?.tiaozhanCount) === 5 ? 'ok' : 'broken',
    'B 640 tiaozhanCount=' + b640p[0]?.body?.tiaozhanCount + ' winCount=' + b640p[0]?.body?.winCount
    + '（arenapvp.resolveDuel 只对 attacker challengeCount+=1；防守仍计分/战报）'));

  // ── ⑫ r354 Batch 13E（P7 ③）：战报 rank 用 631 真实榜位 ────────────────────
  items.push(item('⑫638 战报的 rank/ranktarget 与 631 真实榜位一致（r354 修复：不再写死 1/2）',
    Number(a638?.body?.rank) === Number(rowOf(f631, ids[0])?.rank)
      && Number(a638?.body?.ranktarget) === Number(rowOf(f631, ids[1])?.rank) ? 'ok' : 'broken',
    'A 638 rank=' + a638?.body?.rank + ' rankChange=' + a638?.body?.rankChange + ' ranktarget=' + a638?.body?.ranktarget
    + '；631 里 A 真实 rank=' + rowOf(f631, ids[0])?.rank + '，B 真实 rank=' + rowOf(f631, ids[1])?.rank));

  // ── ⑬ 排行榜刷新 ────────────────────────────────────────────────────────
  await sleep(1200);
  const got631All = cs.map((x) => pushOf(x.c, 631).length);
  items.push(item('⑬638 后广播 631 给全部 5 个在线连接（榜单确实刷新）', got631All.every((n) => n >= 1) ? 'ok' : 'partial',
    '5 端 631 push 计数=' + got631All.join('/') + '；log=' + logHit(env, /ARENA RANK SYNC/)));
  const b631push = pushOf(cs[1].c, 631);
  const bRowAfter = rowOf(b631push[b631push.length - 1], ids[1]);
  const bRowBefore = rowOf(f631, ids[1]);
  // r358 Batch 15C：631 榜分 = PvP 积分（与 643 historyScore 同一台账），对局结束必须联动。
  const scoreMoved = !!bRowAfter && Number(bRowAfter.score) !== Number(bRowBefore?.score);
  items.push(item('⑭631 榜分与 PvP 积分联动（对局后 B 的 score 变化，且与 643 historyScore 同源）',
    scoreMoved && Number(bRowAfter?.score) === Number(b643p[0]?.body?.historyScore) ? 'ok' : 'broken',
    'B 631 before score=' + bRowBefore?.score + ' rank=' + bRowBefore?.rank + ' ⇒ after score=' + bRowAfter?.score
    + ' rank=' + bRowAfter?.rank + '；643 historyScore=' + b643p[0]?.body?.historyScore + '（同一台账）'));

  cs[0].c.clear();
  const u632 = await cs[0].c.send(632, null, { wait: 0 });
  const f632 = await cs[0].c.waitCode(632, u632, 4000);
  const u634 = await cs[0].c.send(634, { it1: 0, it2: 0 }, { wait: 0 });
  const f634 = await cs[0].c.waitCode(634, u634, 4000);
  const sig632 = JSON.stringify(rowsOf(f632).slice(0, 5).map((r) => [r.id, r.rank, r.score]));
  items.push(item('⑭b 手动刷新 632/634 回同一张 200 行榜（与 631 前 5 行一致）',
    f632 && f634 && rowsOf(f632).length === 200 && rowsOf(f634).length === 200 && sig632 === sig631mini ? 'ok' : 'partial',
    'S2C_632 uuid=' + u632 + ' code=' + f632?.code + ' rows=' + rowsOf(f632).length
    + '；S2C_634 uuid=' + u634 + ' code=' + f634?.code + ' rows=' + rowsOf(f634).length
    + '；632 前 5 行=' + sig632.slice(0, 110)));

  // ── ⑮ world.json 是否记竞技场状态 ───────────────────────────────────────
  await sleep(1800);
  const w = readWorld();
  const recB2 = JSON.stringify(recOf('test2'));
  const dpaths = diffPaths(JSON.parse(snapB), JSON.parse(recB2));
  const arenaKeys = Object.keys(w).filter((k) => /arena|pvp|duel|rank/i.test(k));
  items.push(item('⑮r354 Batch 13E（P7 ⑨）：对局台账落 world.json 顶层无竞技场键、写在玩家 pvp 字段',
    Array.isArray(recOf('test2').pvp?.logs) && arenaKeys.length === 0 ? 'ok' : 'broken',
    'pm5t2 diff=' + dpaths.length + ' 项：' + dpaths.slice(0, 6).join(',') + '；world 顶层键=' + Object.keys(w).join(',')
    + '；B hp ' + JSON.parse(snapB).hp + '→' + JSON.parse(recB2).hp + '（仅回复，无战斗扣血）'
    + '；p.rank=' + JSON.stringify(recOf('test2').rank) + '；唯一落盘的竞技场痕迹 test1 daily.rows.TH016.count='
    + (recOf('test1').daily?.rows?.TH016?.count ?? '-')));

  // ── ⑯ 636 共享战报 / 637 逐帧 ───────────────────────────────────────────
  cs[0].c.clear(); cs[1].c.clear();
  const a636 = await cs[0].c.sendWait(636, null, () => true, 3000);
  const b636 = await cs[1].c.sendWait(636, null, () => true, 3000);
  const hasId = (f) => (f?.body?.singleLog ?? []).some((x) => String(x.id) === duelId);
  items.push(item('⑯636 战报双端共享同一 duelId（A/B 各自 singleLog 都能查到这一场）', hasId(a636) && hasId(b636) ? 'ok' : 'broken',
    'A 636 uuid=' + a636?.uuid + ' code=' + a636?.code + ' logs=' + (a636?.body?.singleLog ?? []).length + ' 含本场=' + hasId(a636)
    + '；B 636 uuid=' + b636?.uuid + ' code=' + b636?.code + ' logs=' + (b636?.body?.singleLog ?? []).length + ' 含本场=' + hasId(b636)));
  cs[0].c.clear();
  const a637 = await cs[0].c.sendWait(637, null, () => true, 3000);
  const frames637 = (a637?.body?.list ?? []).flatMap((e) => e.list ?? []);
  items.push(item('⑰637 战斗帧非空且带 MOVE/SKILL（客户端 initCombatLit 读 e.list）',
    (a637?.body?.list ?? []).length >= 1 && frames637.length >= 2 ? 'ok' : 'broken',
    'S2C_637 uuid=' + a637?.uuid + ' code=' + a637?.code + ' 段=' + (a637?.body?.list ?? []).length
    + ' 帧=' + frames637.length + ' type=' + JSON.stringify([...new Set(frames637.map((f) => f.type))])));

  // ── ⑱ 642 回放 ──────────────────────────────────────────────────────────
  cs[0].c.clear(); cs[1].c.clear();
  const scoreBefore642 = Number((await cs[0].c.sendWait(643, null, () => true, 3000))?.body?.historyScore ?? -99);
  cs[0].c.clear(); cs[1].c.clear();
  const u642 = await cs[0].c.send(642, { str: duelId }, { wait: 0 });
  const a642 = await cs[0].c.waitCode(642, u642, 3000);
  const rep637 = await waitPush(cs[0].c, 637, 2500);
  const rep635 = await waitPush(cs[0].c, 635, 2500);
  await sleep(500);
  items.push(item('⑱642 回放 duelId → 642 code=0 + 推 637 逐帧 + 推 635 开战名单（客户端三帧链路）',
    a642 && a642.code === 0 && rep637.length >= 1 && rep635.length >= 1 ? 'ok' : 'broken',
    'S2C_642 uuid=' + u642 + ' code=' + a642?.code + ' str=' + a642?.body?.str + '；637 push 段=' + (rep637[0]?.body?.list ?? []).length
    + '；635 push rows=' + rowsOf(rep635[0]).length + '；log=' + logHit(env, /ARENA 642/)));
  const bArenaFrames = cs[1].c.frames.filter((f) => [635, 636, 637, 638, 640, 642, 643].includes(f.id)).map((f) => f.id);
  items.push(item('⑲回放只给请求方（B 收 0 帧 635/637/642）',
    bArenaFrames.length === 0 ? 'ok' : 'partial',
    'B 收竞技场帧=' + (bArenaFrames.length ? bArenaFrames.join(',') : '0 帧') + '（同期 11/17 是环境推送，非回放）'));
  cs[0].c.clear();
  const u638r = await cs[0].c.send(638, { str: duelId }, { wait: 0 });
  const r638 = await cs[0].c.waitCode(638, u638r, 3000);
  const a643after = await cs[0].c.sendWait(643, null, () => true, 3000);
  items.push(item('⑳638{str:duelId} 回放原结果不再结算（同 id/同胜负，生涯分不涨）',
    r638 && String(r638.body.id) === duelId && Number(a643after?.body?.historyScore) === scoreBefore642 ? 'ok' : 'broken',
    'S2C_638 uuid=' + u638r + ' code=' + r638?.code + ' id=' + r638?.body?.id + ' res=' + r638?.body?.res
    + '；643 historyScore ' + scoreBefore642 + ' ⇒ ' + a643after?.body?.historyScore + '；log=' + logHit(env, /ARENA 638 replay/)));

  // ── ㉑ 反向挑战：B 打 A ──────────────────────────────────────────────────
  cs.forEach((x) => x.c.clear());
  const u635b = await cs[1].c.send(635, { str1: ids[0] }, { wait: 0 });
  const b635 = await cs[1].c.waitCode(635, u635b, 3000);
  const u638b = await cs[1].c.send(638, { str: '' }, { wait: 0 });
  const b638b = await cs[1].c.waitCode(638, u638b, 4000);
  const a638b = await waitPush(cs[0].c, 638, 3000);
  items.push(item('㉑反向挑战可打：B 635 A + 638 → A 收到 isattack=0 推送（互打双向成立）',
    b635 && b638b && a638b.length >= 1 && Number(a638b[0].body.isattack) === 0 ? 'ok' : 'broken',
    'B 635 uuid=' + u635b + ' code=' + b635?.code + '；B 638 res=' + b638b?.body?.res + ' scoreChange=' + b638b?.body?.scoreChange
    + '；A 收 638 push isattack=' + a638b[0]?.body?.isattack + ' res=' + a638b[0]?.body?.res + ' nametarget=' + a638b[0]?.body?.nametarget));
  items.push(item('㉒同分对局胜负由 id 字序决定：克隆号恒胜 test1 主号（主号先手也判负）',
    Number(a638?.body?.res) === 2 && Number(b638b?.body?.res) === 1 ? 'partial' : 'broken',
    'A(pmwf...) 攻击 B(pm5t2)：res=2 scoreChange=' + a638?.body?.scoreChange + '；B 攻击 A：res=' + b638b?.body?.res
    + ' scoreChange=' + b638b?.body?.scoreChange + '；规则见 resolveDuel：fa>fb 才胜，同分时 a.id<=b.id 才胜'));

  // ── ㉓ 任意 targetId / 离线目标 ──────────────────────────────────────────
  cs.forEach((x) => x.c.clear());
  const u635x = await cs[0].c.send(635, { str1: 'no-such-player-xyz' }, { wait: 0 });
  const a635x = await cs[0].c.waitCode(635, u635x, 3000);
  await sleep(300);
  const u638x = await cs[0].c.send(638, { str: '' }, { wait: 0 });
  const a638x = await cs[0].c.waitCode(638, u638x, 3000);
  await sleep(500);
  items.push(item('㉓r354 Batch 13E（P7 ⑦）：假 targetId 被拒（635 code=-1 + S2C_20 10365），不再刷陪练分',
    Number(a635x?.code) === -1 && cs[0].c.frames.some((f) => f.id === 20 && f.body?.errorNum === 10365) ? 'ok' : 'broken',
    '635 target=no-such-player-xyz → code=' + a635x?.code + '；20 errorNum=10365 命中='
    + cs[0].c.frames.some((f) => f.id === 20 && f.body?.errorNum === 10365)));

  // 离线目标：关掉 D(pm5t4)，A 挑战它 → D 被结算但当场收不到任何通知
  cs[3].c.close();
  await sleep(600);
  cs.forEach((x) => x.c.clear());
  await cs[0].c.send(635, { str1: ids[3] }, { wait: 0 });
  await sleep(300);
  const u638o = await cs[0].c.send(638, { str: '' }, { wait: 0 });
  const a638o = await cs[0].c.waitCode(638, u638o, 3000);
  const offDuel = String(a638o?.body?.id ?? '');
  const d = mk('c4b');
  await d.open();
  const dlg = await d.login(R[3].acc, R[3].id);
  await sleep(800);
  const d643 = await d.sendWait(643, null, () => true, 3000);
  const d640 = await d.sendWait(640, null, () => true, 3000);
  const d636 = await d.sendWait(636, null, () => true, 3000);
  const dHasOff = (d636?.body?.singleLog ?? []).some((x) => String(x.id) === offDuel);
  cs[3].c = d;
  items.push(item('㉔r354 Batch 13E（P7 ⑧）：离线目标被拒（638 code=-1 + 20/10195），离线方分数不被偷改',
    Number(a638o?.code) === -1 && dlg.ok && Number(d643?.body?.historyScore) === 0 ? 'ok' : 'broken',
    '638 nametarget=' + a638o?.body?.nametarget + ' res=' + a638o?.body?.res + ' scoretarget=' + a638o?.body?.scoretarget
    + '；D 重登 643 historyScore=' + d643?.body?.historyScore + ' 640 tiaozhanCount=' + d640?.body?.tiaozhanCount
    + ' winCount=' + d640?.body?.winCount + '；D 636 含本场=' + dHasOff));

  // ── ㉕ 重启后 PvP 状态归零 / 回放失效 ───────────────────────────────────
  const beforeRestart643 = Number((await cs[0].c.sendWait(643, null, () => true, 3000))?.body?.historyScore ?? -99);
  const logBefore = String(env.serverLog());
  await env.restart();
  await sleep(600);
  const a2 = mk('c1r'); await a2.open();
  const a2lg = await a2.login(R[0].acc, R[0].id);
  await sleep(800);
  const a2_643 = await a2.sendWait(643, null, () => true, 4000);
  const a2_640 = await a2.sendWait(640, null, () => true, 4000);
  a2.clear();
  const u642r = await a2.send(642, { str: duelId }, { wait: 0 });
  const a2_642 = await a2.waitCode(642, u642r, 3000);
  const a2_636 = await a2.sendWait(636, null, () => true, 3000);
  items.push(item('㉕r354 Batch 13E（P7 ⑤⑨）：重启后 PvP 积分/胜场/战报保留（642 回放仍诚实拒绝）',
    a2lg.ok && Number(a2_643?.body?.historyScore) === beforeRestart643 && Number(a2_640?.body?.winCount) >= 1
      && (a2_636?.body?.singleLog ?? []).length >= 1 ? 'ok' : 'broken',
    '重登后 643 historyScore=' + a2_643?.body?.historyScore + ' 640 winCount=' + a2_640?.body?.winCount
    + ' tiaozhanCount=' + a2_640?.body?.tiaozhanCount + '；旧 duelId 642 → code=' + a2_642?.code
    + '；636 首条 id=' + ((a2_636?.body?.singleLog ?? [])[0]?.id)));
  items.push(item('㉖重启后 642 旧战报诚实拒绝（code=-1，不伪造回放）', Number(a2_642?.code) === -1 ? 'ok' : 'broken',
    'S2C_642 uuid=' + u642r + ' code=' + a2_642?.code + ' body=' + JSON.stringify(a2_642?.body ?? null)
    + '；重启前 log=' + (logBefore.split('\n').filter((l) => /ARENA 642/.test(l)).slice(-1)[0] ?? '-')));

  cs.forEach((x) => { try { x.c.close(); } catch {} });
  a2.close();
  return items;
}
