// tools/mp5/scenarios/s6-guild.mjs — 5 人可玩性体检 · 公会场景（只诊断，不修 bug）。
// 覆盖：建会 / 申请审批 / 成员一致性 / 权限 / 公会频道 / 捐献 / 公会活动 / 公会 BOSS。
// 证据只写真实帧号+code、回包字段、server.log 原文片段；GM 联调命令（gbFund/gbDamage/gbJx/setatk）
// 是仓库内既有脚手架（guildboss.ts 头部「诚实边界」第 4 条），用它只是把数值推到可测区间，不替代真实协议路径。
import { MpClient, item, sleep, fmtFrame } from '../lib.mjs';

export const meta = { id: 's6', title: '公会 5 人：建会/审批/权限/频道/捐献/活动/BOSS' };

const ATTR_MONEY = 10001;
const GID = 'fbp001';

export async function run(env) {
  const { port, codec, roles } = env;
  const items = [];
  const add = (name, status, evidence) => items.push(item(name, status, evidence));
  const C = roles.map((r, i) => new MpClient({ port, codec, tag: 'c' + (i + 1) }));
  const logText = () => { try { return String(env.serverLog?.() ?? ''); } catch { return ''; } };
  const logHit = (re) => { const m = logText().match(re); return m ? m[0].trim().slice(0, 190) : ''; };
  const logLast = (re) => { const all = logText().match(new RegExp(re.source, 'g')); return all && all.length ? all[all.length - 1].trim().slice(0, 190) : ''; };
  const body = (f) => f?.body ?? null;
  const ids = roles.map((r) => r.id);
  const gm = async (c, cmd) => { c.clear(); await c.send(9, { str: cmd }, { wait: 0 }); await sleep(260); };

  try {
    await Promise.all(C.map((c) => c.open()));
    const lr = [];
    for (let i = 0; i < 5; i += 1) lr.push(await C[i].login(roles[i].acc, roles[i].id));
    add('0 登录 5 人（test1..test5 同图 m1001）', lr.every((x) => x.ok) ? 'ok' : 'broken',
      'login ok=' + lr.filter((x) => x.ok).length + '/5; acc=' + roles.map((r) => r.acc).join(',') + '; roleId=' + ids.join(','));
    if (!lr.every((x) => x.ok)) return items;

    // ── ① 建会 ────────────────────────────────────────────────────────────
    const pre = [];
    for (const c of C) { c.clear(); const f = await c.sendWait(233, null, () => true, 5000); pre.push(body(f)?.guildId ?? 'NOFRAME'); }
    add('① 建会前 5 人 233 均无帮派', pre.every((v) => v === '') ? 'ok' : 'broken', 'S2C_233 guildId=[' + pre.map((v) => JSON.stringify(v)).join(',') + '] count=0');

    C[0].clear();
    const u237 = await C[0].send(237, { strValue: '体检公会', strValue2: '五人体检' }, { wait: 0 });
    const f237 = await C[0].waitFor(233, (f) => f.uuid === u237, 9000);
    const gid = String(body(f237)?.guildId ?? '');
    add('① 会长 237 建会 → S2C_233', gid && body(f237)?.count === 1 && body(f237)?.rank === 1 ? 'ok' : 'broken',
      fmtFrame(f237) + ' guildId=' + gid + ' name=' + String(body(f237)?.bangpaiName) + ' count=' + String(body(f237)?.count) + ' rank=' + String(body(f237)?.rank) + ' lv=' + String(body(f237)?.lv));
    if (!gid) return items;
    const f234 = await C[0].waitFor(234, (f) => f.uuid === 0 && !!body(f), 3000);
    const f11 = await C[0].waitFor(11, (f) => (body(f)?.attrs ?? []).some((a) => a.key === 20002 && a.value === gid), 3000);
    add('① 建会后 234/11 属性推送', f234 && f11 ? 'ok' : 'partial',
      'S2C_234=' + (f234 ? 'uuid=0 code=' + f234.code + ' info=' + String(body(f234)?.info) : 'none') + '; S2C_11 20002=' + (f11 ? 'guildId ' + gid : 'none'));

    // ── ② 申请 / 审批 ─────────────────────────────────────────────────────
    const acks = [];
    for (let i = 1; i < 5; i += 1) { C[i].clear(); const f = await C[i].sendWait(232, { strValue: gid, intValue: 1 }, () => true, 5000); acks.push(f ? f.code : 'NO'); }
    C[0].clear();
    const f250 = await C[0].sendWait(250, null, () => true, 5000);
    const applyIds = (body(f250)?.list ?? []).map((a) => a.id);
    add('② 4 人 232 申请 → 会长 250 收到 4 条', acks.every((x) => x === 0) && ids.slice(1).every((id) => applyIds.includes(id)) ? 'ok' : 'broken',
      'S2C_232 ack code=[' + acks.join(',') + ']; S2C_250 uuid=' + String(f250?.uuid) + ' code=' + String(f250?.code) + ' list=' + applyIds.join(','));

    C[0].clear(); C[1].clear(); C[2].clear();
    const f251 = await C[0].sendWait(251, { id: 0, strs: [ids[1], ids[2]] }, () => true, 6000);
    const p233b = await C[1].waitFor(233, (f) => f.uuid === 0 && body(f)?.guildId === gid, 5000);
    const p240b = await C[1].waitFor(240, (f) => f.uuid === 0 && (body(f)?.list ?? []).length >= 2, 5000);
    add('② 会长 251 审批 → 申请人收到 233+240', p233b && p240b ? 'ok' : 'broken',
      'S2C_251 ack code=' + String(f251?.code) + '; 被批者 S2C_233 uuid=0 guildId=' + String(body(p233b)?.guildId) + ' rank=' + String(body(p233b)?.rank) + '; S2C_240 uuid=0 n=' + String((body(p240b)?.list ?? []).length));

    const p242 = C[0].of(242).find((f) => f.uuid === 0);
    const p252 = C[0].of(252).find((f) => f.uuid === 0);
    const p353 = C[0].of(353).find((f) => f.uuid === 0);
    add('② 审批回执三帧 242/252/353（岗位信号/入会结果/电视广播）', p242 && p252 && p353 ? 'ok' : 'partial',
      'S2C_242 uuid=0 code=' + String(p242?.code) + ' it=' + String(body(p242)?.it) + '; S2C_252 uuid=0 code=' + String(p252?.code) + ' intValue=' + String(body(p252)?.intValue) + ' strValue=' + JSON.stringify(body(p252)?.strValue ?? null) + '; S2C_353 uuid=0 code=' + String(p353?.code) + ' strs=' + JSON.stringify(body(p353)?.strs ?? null).slice(0, 80));

    // 非会长审批（权限）：rank4 成员对第 4 人发 251
    C[1].clear(); C[3].clear();
    const f251x = await C[1].sendWait(251, { id: 0, strs: [ids[3]] }, () => true, 5000);
    const c4in = await C[3].waitFor(233, (f) => f.uuid === 0 && body(f)?.guildId === gid, 3000);
    add('③ 权限：非会长(rank4) 251 审批他人', c4in ? 'broken' : 'ok',
      'S2C_251 by ' + roles[1].acc + ' rank4 ack code=' + String(f251x?.code) + '; 申请人 S2C_233 push=' + (c4in ? 'guildId=' + String(body(c4in)?.guildId) + '（已被拉入）' : 'none（被拒）') + '; log=' + (logHit(/GUILD APPLY (agree|refuse) n=1 members=\d+/) || '-'));

    // 收口：会长把剩下的（含 c4 若未进）全批进来，保证 5 人满员
    C[0].clear();
    const pending = ids.slice(1).filter((id) => id !== ids[1] && id !== ids[2] && !(c4in && id === ids[3]));
    if (pending.length) await C[0].sendWait(251, { id: 0, strs: pending }, () => true, 6000);
    await sleep(500);

    const m240 = []; const m233 = [];
    for (const c of C) {
      c.clear(); const f240 = await c.sendWait(240, { intValue: 0 }, () => true, 5000); m240.push((body(f240)?.list ?? []).map((m) => m.id));
      c.clear(); const f233 = await c.sendWait(233, null, () => true, 5000); m233.push({ n: Number(body(f233)?.count ?? -1), gid: String(body(f233)?.guildId ?? ''), rank: Number(body(f233)?.rank ?? -1) });
    }
    const allFive = m240.every((l) => l.length === 5 && ids.every((id) => l.includes(id)));
    add('② 5 人 233/240 成员数=5 且 id 集合一致', allFive && m233.every((x) => x.n === 5 && x.gid === gid) ? 'ok' : 'broken',
      'S2C_240 n=[' + m240.map((l) => l.length).join(',') + ']; S2C_233 count=[' + m233.map((x) => x.n).join(',') + '] guildId=[' + m233.map((x) => x.gid === gid ? 'same' : x.gid).join(',') + '] rank=[' + m233.map((x) => x.rank).join(',') + ']');

    // ── ③ 权限：踢人 / 改职位 / 改入会设置 ─────────────────────────────────
    C[1].clear(); C[0].clear();
    const f243x = await C[1].sendWait(243, { strValue: ids[4], strValue2: gid }, () => true, 5000);
    const after243 = await C[0].sendWait(240, { intValue: 0 }, () => true, 5000);
    const kicked = !(body(after243)?.list ?? []).some((m) => m.id === ids[4]);
    add('③ 权限：非会长 243 踢人', kicked ? 'broken' : 'ok',
      'S2C_243 by ' + roles[1].acc + ' code=' + String(f243x?.code) + '; 之后会长 S2C_240 n=' + String((body(after243)?.list ?? []).length) + ' 含目标=' + String(!kicked) + '; log=' + (logHit(/GUILD KICK reject .* by .* rank=\d+/) || '-'));

    C[1].clear();
    await C[1].sendWait(241, { intValue: 1, strValue: ids[4], strValue2: gid }, () => true, 4000);
    const after241 = await C[0].sendWait(240, { intValue: 0 }, () => true, 5000);
    const ranks = (body(after241)?.list ?? []).map((m) => m.id + ':' + m.rank).join(' ');
    add('③ 权限：非会长 241 改职位/转让会长', ranks.includes(ids[4] + ':1') ? 'broken' : 'ok',
      'S2C_240 rank=' + ranks + '; log=' + (logHit(/GUILD RANK 241 reject not-leader .*/) || '-'));

    C[1].clear();
    const f249 = await C[1].sendWait(249, { it1: 0, it2: 50 }, () => true, 4000);
    add('③ 权限：非会长 249 改入会设置(自动/等级门槛)', f249 && f249.code === 0 ? 'broken' : 'ok',
      'S2C_249 by ' + roles[1].acc + ' rank4 code=' + String(f249?.code) + ' auto=' + String(body(f249)?.it1) + ' limitLv=' + String(body(f249)?.it2));

    // ── ④ 公会频道（type=3） ──────────────────────────────────────────────
    for (const c of C) c.clear();
    for (let i = 0; i < 5; i += 1) await C[i].send(351, { type: 3, msg: '公会喊话' + (i + 1) + '号' }, { wait: 0 });
    await sleep(1200);
    const recv = C.map((c) => c.of(352).filter((f) => body(f)?.type === 3));
    const senders = recv.map((l) => Array.from(new Set(l.map((f) => String(body(f)?.senderId ?? '')))).sort());
    const fiveWay = recv.every((l) => l.length === 5) && senders.every((s) => s.length === 5 && ids.every((id) => s.includes(id)));
    add('④ 公会频道 5 人互通（C2S_351 type=3 → S2C_352）', fiveWay ? 'ok' : 'broken',
      '每人收 352 n=[' + recv.map((l) => l.length).join(',') + ']; 发送者集合=' + senders.map((s) => s.length).join(',') + ' 人; 例: ' + (recv[0][0] ? 'S2C_352 uuid=' + recv[0][0].uuid + ' code=' + recv[0][0].code + ' sender=' + String(body(recv[0][0])?.senderName) + ' msg=' + String(body(recv[0][0])?.msg) : 'none'));

    const hist = [];
    for (const c of C) { c.clear(); const f = await c.sendWait(264, null, () => true, 4000); hist.push((body(f)?.pushMessage ?? []).length); }
    add('④ 公会频道历史 264 5 人可见', hist.every((n) => n >= 5) ? 'ok' : 'partial', 'S2C_264 pushMessage n=[' + hist.join(',') + ']');

    // ── ⑤ 捐献（共享资金 / 个人次数） ─────────────────────────────────────
    const don = [];
    for (const c of C) {
      c.clear();
      const f = await c.sendWait(239, { it: 10002 }, () => true, 5000);
      const m11 = c.of(11).find((x) => (body(x)?.attrs ?? []).some((a) => a.key === ATTR_MONEY));
      const moneyAttr = (body(m11)?.attrs ?? []).find((a) => a.key === ATTR_MONEY);
      don.push({ code: f?.code, money: moneyAttr ? Number(moneyAttr.value) : null, gong: (body(m11)?.attrs ?? []).find((a) => a.key === 20001)?.value });
    }
    C[0].clear();
    const f258 = await C[0].sendWait(258, null, () => true, 5000);
    C[1].clear();
    const f258b = await C[1].sendWait(258, null, () => true, 5000);
    C[0].clear();
    const f233d = await C[0].sendWait(233, null, () => true, 5000);
    const leftA = (body(f258)?.count ?? []).find((x) => x.it1 === 10002)?.it2;
    const leftB = (body(f258b)?.count ?? []).find((x) => x.it1 === 10002)?.it2;
    add('⑤ 捐献：资金/每日次数按公会共享、个人余额独立（5 人合计 10 次/日）',
      don.every((x) => x.code === 0) && Number(body(f258)?.money) === 500 && leftA === 5 && leftB === 5 ? 'ok' : 'broken',
      'S2C_239 code=[' + don.map((x) => x.code).join(',') + '] 各自余额=[' + don.map((x) => x.money).join(',') + ']; S2C_258 会长 money=' + String(body(f258)?.money) + ' left=' + String(leftA) + '; 成员 money=' + String(body(f258b)?.money) + ' left=' + String(leftB) + '（每人各捐 1 次后剩 5，Familydonateitem.everyCount=10 被 5 人共享）; S2C_233 weekJXNum=' + String(body(f233d)?.weekJXNum));

    // ── ⑤ 公会活动（公会战 1101/1102 共享进度） ────────────────────────────
    C[0].clear();
    const f1102g = await C[0].sendWait(1102, { it: 0 }, () => true, 6000);
    const signCodes = [];
    for (let i = 1; i <= 3; i += 1) { C[i].clear(); const f = await C[i].sendWait(1102, { it: 1 }, () => true, 5000); signCodes.push(f?.code); }
    await sleep(400);
    const act = [];
    for (const c of C) { c.clear(); const f = await c.sendWait(1101, { str: gid }, () => true, 5000); act.push({ phase: body(f)?.activityPhase, n: body(f)?.guildJoinCount, star: body(f)?.guildStar, score: body(f)?.guildRankScore }); }
    add('⑤ 公会活动：报名进度 5 人一致（共享）',
      f1102g && f1102g.code === 0 && signCodes.every((x) => x === 0) && act.every((a) => a.n === 4) ? 'ok' : 'broken',
      'S2C_1102 会长(it=0) code=' + String(f1102g?.code) + ' 3 人(it=1) code=[' + signCodes.join(',') + ']; 5 人 S2C_1101 phase=[' + act.map((a) => a.phase).join(',') + '] guildJoinCount=[' + act.map((a) => a.n).join(',') + '] star=[' + act.map((a) => a.star).join(',') + ']');

    C[4].clear();
    const f1102e = await C[4].sendWait(1102, { it: 1 }, () => true, 5000);
    await sleep(400);
    const act2 = [];
    for (const c of C) { c.clear(); const f = await c.sendWait(1101, { str: gid }, () => true, 5000); act2.push({ phase: body(f)?.activityPhase, n: body(f)?.guildJoinCount }); }
    add('⑤ 公会活动：第 5 人报名后全员进战斗期',
      f1102e && f1102e.code === 0 && act2.every((a) => a.n === 5 && a.phase > 0) ? 'ok' : 'partial',
      'S2C_1102 第 5 人 code=' + String(f1102e?.code) + '; 5 人 S2C_1101 phase=[' + act2.map((a) => a.phase).join(',') + '] n=[' + act2.map((a) => a.n).join(',') + ']');

    // ── ⑥ 公会 BOSS ───────────────────────────────────────────────────────
    // 6.1 未召唤进图必须被拦
    C[0].clear();
    await C[0].send(209, { str: GID }, { wait: 0 });
    await sleep(900);
    const err209 = C[0].of(20).find((f) => f.code !== 0);
    const spawn17a = C[0].of(17).length;
    add('⑥ 未召唤进 fbp001 被拦（r290 §5「进图不校验」是否仍在）', err209 && spawn17a === 0 ? 'ok' : 'broken',
      'S2C_20 code=' + String(err209?.code) + ' param=' + JSON.stringify(body(err209)?.param ?? null) + '; S2C_17 n=' + spawn17a + '; log=' + (logHit(/GUILD BOSS 209 reject reason=not-summoned.*/) || '-'));

    // 6.2 等级门槛：guild lv1 < GuildBossData.level 2
    C[0].clear();
    const f271a = await C[0].sendWait(271, { intValue: 1, strValue: GID }, () => true, 5000);
    add('⑥ 召唤等级门槛（GuildBossData.level=2 / 公会 lv=1）', f271a && f271a.code !== 0 ? 'ok' : 'broken',
      'S2C_271 code=' + String(f271a?.code) + '; log=' + (logHit(/GUILD BOSS 271 reject guild-lv.*/) || '-'));

    // 6.3 升级到 lv2：GM 补资金（真捐献 5 人×10 次/日=5000 资金，升级要 40000）
    await gm(C[0], 'gbFund,40000');
    C[1].clear();
    const f238x = await C[1].sendWait(238, null, () => true, 5000);
    C[0].clear();
    const f233lv = await C[0].sendWait(233, null, () => true, 5000);
    let lvNow = Number(body(f233lv)?.lv ?? 1);
    let upBy = 'non-leader(' + roles[1].acc + ') code=' + String(f238x?.code);
    if (lvNow < 2) { C[0].clear(); const f238b = await C[0].sendWait(238, null, () => true, 5000); upBy += '; leader code=' + String(f238b?.code); C[0].clear(); const f2 = await C[0].sendWait(233, null, () => true, 5000); lvNow = Number(body(f2)?.lv ?? 1); }
    // r349 Batch 11C P3：非会长 238 已被拒（code<0），会长合法升级成功 ⇒ 权限校验生效。
    const deny238 = f238x && Number(f238x.code) < 0;
    add('③ 权限：非会长 238 花公会资金升级被拒（rank 校验生效）', deny238 && lvNow >= 2 ? 'ok' : 'broken',
      'S2C_233 lv=' + lvNow + ' money=' + String(body(f233lv)?.money) + '; ' + upBy + '; FamilyUpLv lv1.cost=40000; log=' + (logHit(/GUILD 238 up-lv (lv=\d+|DENY).* /) || logHit(/GUILD 238 up-lv lv=\d+ money=\d+/) || '-'));

    await gm(C[0], 'gbFund,20000');
    C[0].clear();
    const f271b = await C[0].sendWait(271, { intValue: 1, strValue: GID }, () => true, 6000);
    const f274a = await C[0].waitFor(274, (f) => f.uuid === 0 && (body(f)?.bossInfo ?? []).length > 0, 5000);
    add('⑥ 会长 271 召唤 fbp001（扣公会资金 cost1=10000）', f271b && f271b.code === 0 ? 'ok' : 'broken',
      'S2C_271 code=' + String(f271b?.code) + ' echo=' + String(body(f271b)?.strValue) + '; S2C_274 uuid=0 bossInfo n=' + String((body(f274a)?.bossInfo ?? []).length) + '; log=' + (logHit(/GUILD BOSS 271 summon fbp001.*/) || '-'));

    // 6.4 5 人 274 看到同一只 boss（共享进度）
    const seen = [];
    for (const c of C) { c.clear(); const f = await c.sendWait(274, null, () => true, 5000); const row = (body(f)?.bossInfo ?? []).find((b) => b.mapId === GID); seen.push(row ? { en: row.enable, sum: Number(row.sumDamage), box: row.lefttimeBox, st: row.myAwardStatus } : null); }
    add('⑥ 5 人 274 看到同一只 BOSS（enable/sumDamage/宝箱数）', seen.every((s) => s && s.en === 1 && s.sum === 0) ? 'ok' : 'broken',
      'S2C_274 bossInfo[fbp001] enable=[' + seen.map((s) => s?.en).join(',') + '] sumDamage=[' + seen.map((s) => s?.sum).join(',') + '] lefttimeBox=[' + seen.map((s) => s?.box).join(',') + '] myAwardStatus=[' + seen.map((s) => s?.st).join(',') + ']');

    // 6.5 进图刷 boss：血量取 GuildBossData.bossHp（1,050,000）而不是 MonsterData.maxHP（2,000,000,000）
    const mon = (c) => { const f = c.of(17).find((x) => (body(x)?.monsterMsgList ?? []).some((m) => String(m.tId) === 'G_bp001001')); return f ? (body(f).monsterMsgList ?? []).find((m) => String(m.tId) === 'G_bp001001') : null; };
    C[0].clear(); await C[0].send(209, { str: GID }, { wait: 0 });
    await C[0].waitFor(17, (f) => (body(f)?.monsterMsgList ?? []).some((m) => String(m.tId) === 'G_bp001001'), 8000);
    const boss1 = mon(C[0]);
    add('⑥ BOSS 血量口径（bossHp vs MonsterData.maxHP）', boss1 && Number(boss1.maxHp) === 1050000 ? 'ok' : 'broken',
      'S2C_17 monster id=' + String(boss1?.id) + ' tId=' + String(boss1?.tId) + ' curHp=' + String(boss1?.curHp) + ' maxHp=' + String(boss1?.maxHp) + '; GuildBossData.bossHp=1050000 needDamage=4200000(=4x) MonsterData.maxHP=2000000000; log=' + (logHit(/GUILD BOSS SPAWN fbp001 .*/) || '-'));

    // 6.6 真实扣血（C2S_111）→ 公会台账共享
    const hit = async (c, n) => { const out = []; for (let i = 0; i < n; i += 1) { c.clear(); const f = await c.sendWait(111, { skillId: '20015001', targetId: String(boss1?.id ?? 'M300000'), mapId: GID, startSing: -1 }, () => true, 4000); const a = (body(f)?.actors ?? []).find((x) => String(x.id) === String(boss1?.id)); out.push(a ? Number(a.hurt) : -1); await sleep(120); } return out; };
    const h1 = await hit(C[0], 3);
    const dmg1 = h1.filter((x) => x > 0).reduce((a, b) => a + b, 0);
    C[1].clear(); await C[1].send(209, { str: GID }, { wait: 0 });
    await C[1].waitFor(17, (f) => (body(f)?.monsterMsgList ?? []).some((m) => String(m.tId) === 'G_bp001001'), 8000);
    const boss2 = mon(C[1]);
    add('⑥ 队友进图看到同一只 BOSS 的共享血条', boss2 && Number(boss2.curHp) === 1050000 - dmg1 ? 'ok' : 'broken',
      'c1 S2C_111 hurt=[' + h1.join(',') + '] 合计=' + dmg1 + '; c2 S2C_17 id=' + String(boss2?.id) + ' curHp=' + String(boss2?.curHp) + ' maxHp=' + String(boss2?.maxHp) + '（= 1050000 - ' + dmg1 + '）');

    const h2 = await hit(C[1], 2);
    const dmg2 = h2.filter((x) => x > 0).reduce((a, b) => a + b, 0);
    C[2].clear();
    const f274c = await C[2].sendWait(274, null, () => true, 5000);
    const sumC = Number((body(f274c)?.bossInfo ?? []).find((b) => b.mapId === GID)?.sumDamage ?? -1);
    add('⑥ 伤害累加到同一台账（第三人 274 可见）', sumC === dmg1 + dmg2 ? 'ok' : 'broken',
      'c2 S2C_111 hurt=[' + h2.join(',') + '] 合计=' + dmg2 + '; c3(未进图) S2C_274 sumDamage=' + sumC + '（期望 ' + (dmg1 + dmg2) + '）');

    // 6.7 击杀 → 宝箱 → 奖励归属
    await gm(C[0], 'setatk,3000000');
    const hk = await hit(C[0], 2);
    const f274k = await C[3].waitFor(274, (f) => f.uuid === 0 && (body(f)?.bossInfo ?? []).some((b) => b.mapId === GID && b.myFreeCount === 0), 4000);
    const rowK = (body(f274k)?.bossInfo ?? []).find((b) => b.mapId === GID);
    add('⑥ 击杀同步：全公会 274 收到 killed 状态', rowK ? 'ok' : 'broken',
      'c1 S2C_111 hurt=[' + hk.join(',') + ']（setatk 3000000 脚手架）; c4 S2C_274 uuid=0 myFreeCount=' + String(rowK?.myFreeCount) + ' sumDamage=' + String(rowK?.sumDamage) + '; log=' + (logHit(/GUILD BOSS KILLED fbp001 .*/) || '-'));

    C[0].clear();
    await C[0].send(209, { str: GID }, { wait: 0 });
    await sleep(900);
    const err209b = C[0].of(20).find((f) => f.code !== 0);
    add('⑥ 击杀后再进 fbp001 被拒（already-killed）', err209b ? 'ok' : 'broken',
      'S2C_20 code=' + String(err209b?.code) + ' param=' + JSON.stringify(body(err209b)?.param ?? null) + '; log=' + (logHit(/GUILD BOSS 209 reject reason=already-killed.*/) || '-'));

    C[0].clear();
    const f272a = await C[0].sendWait(272, { str: GID }, () => true, 5000);
    await sleep(500);
    C[1].clear();
    const f274box = await C[1].sendWait(274, null, () => true, 5000);
    const box1 = Number((body(f274box)?.bossInfo ?? []).find((b) => b.mapId === GID)?.lefttimeBox ?? -1);
    C[1].clear();
    const f272b = await C[1].sendWait(272, { str: GID }, () => true, 5000);
    await sleep(400);
    C[2].clear();
    const f274box2 = await C[2].sendWait(274, null, () => true, 5000);
    const box2 = Number((body(f274box2)?.bossInfo ?? []).find((b) => b.mapId === GID)?.lefttimeBox ?? -1);
    add('⑥ 宝箱进度共享（272 开箱计数全公会同一份）', f272a?.code === 0 && f272b?.code === 0 && box1 === 59 && box2 === 58 ? 'ok' : 'broken',
      'c1 S2C_272 code=' + String(f272a?.code) + ' → c2 见 lefttimeBox=' + box1 + '; c2 S2C_272 code=' + String(f272b?.code) + ' → c3 见 lefttimeBox=' + box2 + '（maxChest=60）; log=' + (logHit(/GUILD BOSS 272 box .*/) || '-'));

    // 273 领奖：先把伤害推到 needDamage，但不动 weekJXNum → 暴露「次数 vs 7500」口径
    await gm(C[0], 'gbDamage,fbp001,4200000');
    C[0].clear();
    const f273a = await C[0].sendWait(273, { str: GID }, () => true, 5000);
    const jx = Number(body(f233d)?.weekJXNum ?? -1);
    // r349 Batch 11C P4：门槛口径 = 本周捐献次数（awardsCondition=10），5 人各捐 1 次 = 5 < 10 应被拒；
    // 修复前 weekJXNum 读历史累计（永不重置）⇒ 第二周起门槛恒真，这里是「周界缺失」而非单位错。
    add('⑥ 273 奖励门槛：本周捐献次数 5 < awardsCondition=10（周界口径）', f273a && f273a.code !== 0 ? 'ok' : 'broken',
      'S2C_273 code=' + String(f273a?.code) + '; 233 weekJXNum=' + jx + '（本周 5 次）vs GuildBossData.awardsCondition=10; log=' + (logHit(/GUILD BOSS 273 reject week-jx .*/) || '-'));

    await gm(C[0], 'gbJx,10');
    C[0].clear();
    const f273b = await C[0].sendWait(273, { str: GID }, () => true, 6000);
    await sleep(400);
    C[1].clear();
    const f273c = await C[1].sendWait(273, { str: GID }, () => true, 5000);
    await sleep(400);
    C[1].clear();
    const f274r = await C[1].sendWait(274, null, () => true, 5000);
    const rowR = (body(f274r)?.bossInfo ?? []).find((b) => b.mapId === GID);
    add('⑥ 奖励归属：每周每公会只能领 1 次（他人被拒）', f273b?.code === 0 && f273c && f273c.code !== 0 ? 'ok' : 'broken',
      'c1 S2C_273 code=' + String(f273b?.code) + '（领奖成功，奖励进 c1 背包）; c2 S2C_273 code=' + String(f273c?.code) + '; c2 见 myAwardStatus=' + String(rowR?.myAwardStatus) + '（2=已领，公会共享）; log=' + (logLast(/GUILD BOSS 273 (award|reject).*/) || '-'));

    // 收尾：把服务端日志里的关键行作为独立证据项
    const keys = [
      [/GUILD CREATE .*/, '建会'],
      [/GUILD APPLY (agree|refuse) .*/, '审批'],
      [/GUILD DONATE 10002 .*/, '捐献'],
      [/GUILD WAR SIGN .*/, '活动报名'],
      [/GUILD BOSS 209 reject .*/, '进图拦截'],
      [/GUILD BOSS SPAWN fbp001 .*/, 'BOSS 刷出'],
      [/GUILD BOSS KILLED .*/, '击杀'],
    ];
    const got = keys.map(([re, name]) => name + '=' + (logHit(re) ? 'Y' : 'N')).join(' ');
    add('⑦ server.log 关键行齐全（可反查）', keys.every(([re]) => logHit(re)) ? 'ok' : 'partial', got);
  } catch (e) {
    add('s6 运行异常', 'broken', 'runner error: ' + String(e?.message ?? e).slice(0, 300));
  } finally {
    for (const c of C) c.close();
  }
  return items;
}
