// L6 公会：创建 237 → 申请 232 → 审批 251 → 捐献 239 → 公会 boss 271/209/111/272/273。
//
// 客户端依据：GuildCreateDlg 发 237（无门槛建会）；GuildApply 发 232{strValue:gid,intValue:1}；
// 会长审批 251{id:0同意,strs:[申请人]}；捐献 239{it:10002 绑金}；召唤 271{intValue:1,strValue:地图 id}；
// 进图 209{str:mapId}；输出 111；开箱 272；领奖 273。均以客户端可见回包为准。
import { MpClient, item, sleep, fmtFrame } from '../../mp5/lib.mjs';
import { tracker, waitNewFrame, waitWorld, byAcc } from '../lib.mjs';

export const meta = {
  id: 'L6',
  title: '公会：创建→加入→捐献→公会 boss',
  // 夹具（非被测动作）：world 副本 + seedFive（3 个号）+ GM 补公会资金（gbFund）与攻击（setatk），
  //   否则 271 召唤 / 111 击杀的资金与伤害条件在隔离副本里不可达。
  // 被测动作：C2S_237 建会、232 申请、251 审批、239 捐献、238 升级、271 召唤、209 进图、111 击杀、272 开箱。
  fixtures: ['GM gbFund 40000/20000', 'GM setatk 3000000', 'world 副本 + seedFive 3 号'],
};

const GID = 'fbp001';

export async function run(env) {
  const tr = tracker();
  const roles = env.roles.slice(0, 3);
  const C = roles.map((_, i) => new MpClient({ port: env.port, codec: env.codec, tag: 'g' + (i + 1) }));
  await Promise.all(C.map((c) => c.open()));
  const logins = [];
  for (let i = 0; i < C.length; i += 1) logins.push(await C[i].login(roles[i].acc, roles[i].id));
  tr.step('三人登录', logins.every((l) => l.ok), logins.map((l) => (l.ok ? 'ok' : l.step)).join(','));
  if (!logins.every((l) => l.ok)) { C.forEach((c) => c.close()); return tr; }
  await sleep(400);

  // ① 建会（237 无门槛；231 要 200 绑钻，seed5 克隆号 gold=0 会失败）
  C[0].clear();
  const u237 = await C[0].send(237, { strValue: '主循环公会', strValue2: '主循环验收' }, { wait: 0 });
  const f237 = await C[0].waitFor(233, (f) => f.uuid === u237, 9000);
  const gid = String(f237?.body?.guildId ?? '');
  tr.step('C2S_237 建会回 S2C_233（guildId/rank=1）', !!gid && Number(f237?.body?.rank) === 1,
    fmtFrame(f237) + ' guildId=' + gid + ' rank=' + f237?.body?.rank + ' count=' + f237?.body?.count);
  if (!gid) { C.forEach((c) => c.close()); return tr; }

  // ② 两人申请 → 会长审批
  const acks = [];
  for (let i = 1; i < C.length; i += 1) { C[i].clear(); const f = await C[i].sendWait(232, { strValue: gid, intValue: 1 }, () => true, 6000); acks.push(f ? f.code : 'NO'); }
  C[0].clear();
  const f250 = await C[0].sendWait(250, null, () => true, 6000);
  const applyIds = (f250?.body?.list ?? []).map((a) => String(a.id));
  tr.step('C2S_232 申请两人 → 会长 250 看到申请列表', acks.every((x) => x === 0) && roles.slice(1).every((r) => applyIds.includes(String(r.id))),
    '232 code=' + JSON.stringify(acks) + ' 申请=' + JSON.stringify(applyIds));
  C[0].clear(); C[1].clear(); C[2].clear();
  const f251 = await C[0].sendWait(251, { id: 0, strs: [roles[1].id, roles[2].id] }, () => true, 8000);
  const in1 = await C[1].waitFor(233, (f) => f.uuid === 0 && String(f.body?.guildId ?? '') === gid, 6000);
  const in2 = await C[2].waitFor(233, (f) => f.uuid === 0 && String(f.body?.guildId ?? '') === gid, 6000);
  tr.step('C2S_251 审批后两名申请人收到 S2C_233（guildId 一致）', !!f251 && !!in1 && !!in2,
    '251 code=' + f251?.code + ' 入会=' + [!!in1, !!in2].join(','));

  // ③ 捐献（239，绑金 10002）→ 公会资金必须**比捐之前多**（旧版只判 money>0，新建公会本来就是 0 ⇒ 弱）
  C[1].clear();
  const f258pre = await C[1].sendWait(258, null, () => true, 6000);
  const gMoney0 = Number(f258pre?.body?.money ?? 0);
  const f239 = await C[1].sendWait(239, { it: 10002 }, () => true, 8000);
  C[1].clear();
  const f258 = await C[1].sendWait(258, null, () => true, 6000);
  const gMoney1 = Number(f258?.body?.money ?? 0);
  tr.step('C2S_239 捐献回 code=0 且 258 公会资金增加（' + gMoney0 + '→' + gMoney1 + '）',
    f239?.code === 0 && gMoney1 > gMoney0,
    '239 code=' + f239?.code + ' 258 money=' + gMoney0 + '→' + gMoney1 + ' left=' + JSON.stringify((f258?.body?.count ?? []).find((x) => x.it1 === 10002)));

  // ④ 公会 boss：GM 补资金/等级 → 召唤 271 → 274 → 进图 209 → 打 111 → 开箱 272
  const gm = async (c, cmd) => { c.clear(); await c.send(9, { str: cmd }, { wait: 0 }); await sleep(300); };
  await gm(C[0], 'gbFund,40000');
  C[0].clear();
  await C[0].sendWait(238, null, () => true, 6000);
  C[0].clear();
  const f233lv = await C[0].sendWait(233, null, () => true, 6000);
  const lv = Number(f233lv?.body?.lv ?? 1);
  tr.step('公会升级到 lv2（GuildBossData.level 门槛）', lv === 2, 'lv=' + lv + '（新建公会 lv=1，一次 238 必须恰好到 2）');
  await gm(C[0], 'gbFund,20000');
  C[0].clear();
  const f271 = await C[0].sendWait(271, { intValue: 1, strValue: GID }, () => true, 8000);
  const f274 = await C[0].waitFor(274, (f) => f.uuid === 0 && (f.body?.bossInfo ?? []).length > 0, 6000);
  const bossRow = (f274?.body?.bossInfo ?? []).find((b) => String(b.mapId) === GID);
  tr.step('C2S_271 召唤公会 boss → 274 bossInfo.enable=1',
    f271?.code === 0 && !!bossRow && Number(bossRow.enable) === 1,
    '271 code=' + f271?.code + ' enable=' + bossRow?.enable + ' sumDamage=' + bossRow?.sumDamage);

  C[0].clear();
  await C[0].send(209, { str: GID }, { wait: 0 });
  const f17 = await C[0].waitFor(17, (f) => (f.body?.monsterMsgList ?? []).some((m) => String(m.tId) === 'G_bp001001'), 10000);
  const bossMon = (f17?.body?.monsterMsgList ?? []).find((m) => String(m.tId) === 'G_bp001001');
  tr.step('C2S_209 进公会 boss 图 → S2C_17 刷出 G_bp001001', !!bossMon,
    'monster id=' + bossMon?.id + ' maxHp=' + bossMon?.maxHp);
  await gm(C[0], 'setatk,3000000');
  let killed = false;
  for (let i = 0; i < 8 && !killed; i += 1) {
    C[0].clear();
    const f111 = await C[0].sendWait(111, { skillId: '20015001', targetId: String(bossMon?.id ?? ''), mapId: GID, startSing: -1, targetList: [String(bossMon?.id ?? '')] }, () => true, 6000);
    const act = (f111?.body?.actors ?? []).find((x) => String(x.id) === String(bossMon?.id));
    if (act && Number(act.death) === 1) killed = true;
    else await sleep(200);
  }
  tr.step('C2S_111 击杀公会 boss（death=1）', killed, '击杀确认=' + killed);
  // 开箱证据（Batch 13E）：只看 code=0 是弱断言（失败分支也回帧）⇒ 必须看到 274 的 lefttimeBox 递减。
  C[0].clear();
  const box0 = await C[0].sendWait(274, null, () => true, 6000);
  const boxBefore = Number((box0?.body?.bossInfo ?? []).find((b) => String(b.mapId) === GID)?.lefttimeBox ?? -1);
  C[0].clear();
  const f272 = await C[0].sendWait(272, { str: GID }, () => true, 8000);
  const f274b = await C[0].waitFor(274, (f) => f.uuid === 0
    && Number((f.body?.bossInfo ?? []).find((b) => String(b.mapId) === GID)?.lefttimeBox ?? -1) === boxBefore - 1, 6000);
  const boxAfter = Number((f274b?.body?.bossInfo ?? []).find((b) => String(b.mapId) === GID)?.lefttimeBox ?? -1);
  tr.step('C2S_272 开宝箱回 code=0 且 274 lefttimeBox 减 1（' + boxBefore + '→' + boxAfter + '）',
    f272?.code === 0 && !!f274b && boxAfter === boxBefore - 1,
    fmtFrame(f272) + ' box ' + boxBefore + '→' + boxAfter);

  // ⑤ 存档：公会成员 3 人、资金/伤害台账已落盘
  // 注意：谓词必须是**真条件**。旧版用 members>=3（登录后立刻成立）⇒ 读到 debounce 前的旧快照，
  // 于是 boss 台账永远是 {on:1,dmg:0,box:0}，等于没验（本次审计的典型假绿）。
  const w = await waitWorld(env.worldPath, (snap) => {
    const p = byAcc(snap, 'test1');
    const s = p?.guild?.boss?.[GID];
    return (p?.guild?.members ?? []).length === 3 && !!s && Number(s.on) === 1
      && Number(s.dmg ?? 0) > 0 && Number(s.weekDmg?.dmg ?? 0) > 0 && Number(s.box ?? 0) >= 1;
  }, 12000);
  const p1 = byAcc(w, 'test1');
  // 旧版用 "Number(... ?? 0) >= 0" 做判据 = 恒真式（任何数都 ≥0，等于没断言）⇒ 改成钉死 guild.boss[GID] 真台账：
  //   on=1（已召唤）、dmg>0（本轮伤害）、weekDmg.dmg>0（本周累计）、box≥1（开过箱）。
  const slot = p1?.guild?.boss?.[GID] ?? null;
  tr.step('存档：公会成员 3 人且 boss 台账（on=1/dmg>0/weekDmg>0/box≥1）',
    (p1?.guild?.members ?? []).length === 3 && !!slot && Number(slot.on) === 1
      && Number(slot.dmg ?? 0) > 0 && Number(slot.weekDmg?.dmg ?? 0) > 0 && Number(slot.box ?? 0) >= 1,
    'members=' + (p1?.guild?.members ?? []).length + ' slot=' + JSON.stringify(slot ?? null).slice(0, 160) + ' money=' + p1?.guild?.money);
  C.forEach((c) => c.close());
  return tr;
}