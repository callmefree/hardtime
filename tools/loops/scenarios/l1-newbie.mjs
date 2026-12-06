// L1 新号创建→新手引导→主线任务→升级（端到端，只断言客户端可见回包与存档）。
//
// 客户端依据：
//  - LoadingUI/MainManager 判 S2C_3.lookPlot != 1 才进 PlotMainUI（新号 lookPlot=1 走引导；本服 NEW_ROLE_SKIP_PLOT 未开，
//    所以这里断言 lookPlot 字段存在且为 1，引导链路本身由 check-plot1395 覆盖，不在主循环里重复）。
//  - 新手开场首环 TM1001002 **不**自动接取（r368 Batch 18Q，对齐官服 001）：登录后停在 acceptable，
//    玩家点 NPC → 详情 → 接取任务 ⇒ C2S_421；本循环由探针代发 C2S_421（与客户端 TaskInfoDlg.btnjiequ 同形）。
//  - 首环提交之后的主线链仍由服务端自动续接（S2C_421 由 loginbatch / acceptTaskCore 推）。
//  - 完成任务 S2C_423.status=2（TASK_COMPLETE）后客户端才允许提交 C2S_422。
import { MpClient, item, sleep, fmtFrame } from '../../mp5/lib.mjs';
import { tracker, waitNewFrame, waitWorld, byAcc } from '../lib.mjs';

export const meta = {
  id: 'L1',
  title: '新号创建→新手引导→主线任务→升级',
  // 夹具（非被测动作）：world 副本 + seedFive（run.mjs）；本循环自建空号 loops_l1 走创角。
  // 被测动作：C2S_1/2/3 登录创角进角、S2C_4 扩展包、S2C_421 自动接取、C2S_111 击杀、S2C_423 进度、
  //           C2S_422 提交、S2C_11 属性、下一条主线。
  fixtures: ['world 副本 + seedFive（run.mjs）'],
};

const ACC = 'loops_l1';
const MAP = 'm1001';

export async function run(env) {
  const tr = tracker();
  const c = new MpClient({ port: env.port, codec: env.codec, tag: 'newbie' });
  await c.open();

  // ① 登录（空号）→ ② 创角 → ③ 进角色
  const f1 = await c.sendWait(1, { accId: ACC }, (f) => f.code === 0, 5000);
  tr.step('C2S_1 账号登录 code=0', f1 && f1.code === 0, fmtFrame(f1));
  const f2 = await c.sendWait(2, { name: '主循环新兵', race: 1, vocation: 1, sex: 1 }, (f) => f.code === 0, 6000);
  const newRole = (f2?.body?.players ?? [])[0] ?? null;
  tr.step('C2S_2 创建角色并回 S2C_2 角色列表', !!newRole, 'players=' + (f2?.body?.players ?? []).length + ' id=' + newRole?.id);
  if (!newRole) { c.close(); return tr; }
  const pid = String(newRole.id);
  const f3 = await c.sendWait(3, { str: pid }, (f) => f.code === 0, 8000);
  tr.step('C2S_3 进入角色 code=0（lv/mapId/lookPlot 齐全）',
    f3 && f3.code === 0 && Number(f3.body?.lv) === 1 && String(f3.body?.mapId ?? '') === MAP && f3.body?.lookPlot !== undefined,
    fmtFrame(f3) + ' lv=' + f3?.body?.lv + ' map=' + f3?.body?.mapId + ' lookPlot=' + f3?.body?.lookPlot);

  // ④ 登录扩展包 S2C_4：可接任务里必须有第一条主线 TM1001002
  // 旧版谓词 `length >= 0` 恒真（只用于等帧到达），真断言在下一行的 can.includes —— 保留谓词但改成类型判据。
  const f4 = await c.waitFor(4, (f) => Array.isArray(f.body?.canAcceptTasks), 6000);
  const can = (f4?.body?.canAcceptTasks ?? []).map(String);
  tr.step('S2C_4 登录扩展包到达且可接任务含 TM1001002', !!f4 && can.includes('TM1001002'), 'canAcceptTasks=' + JSON.stringify(can.slice(0, 6)));

  // ④b r362/18B：新号首登必须空快捷栏 + 零付费礼包（setskill 引导的唯一入口是 skillQuickMap.size==0，
  //     client-hot/PlayerControl.ts onFrame；旧 S2C_196 兜底 10004 会在 0.8s 后把 size 填成 1，引导永不触发）。
  const quick = f4?.body?.skillQuick ?? [];
  const ng = (f4?.body?.normalGiftInfo?.gift ?? []).map((g) => String(g?.id ?? ''));
  const sg = (f4?.body?.specialGiftInfo?.gift ?? []).map((g) => String(g?.id ?? ''));
  tr.step('18B 首登 skillQuick 为空（setskill 引导可触发）', quick.length === 0, 'skillQuick=' + JSON.stringify(quick));
  tr.step('18B 首登无 timeGift1004/1006 且无任何礼包', !ng.includes('timeGift1004') && !ng.includes('timeGift1006') && ng.length + sg.length === 0, 'normal=' + JSON.stringify(ng) + ' special=' + JSON.stringify(sg));
  const f196 = c.of(196)[0];
  tr.step('18B 空栏不发 S2C_196 兜底', !f196 || (f196.body?.skillQuick ?? []).length === 0, '196=' + fmtFrame(f196));
  // ⑤ 首环保持可接（不自动接），由玩家 C2S_421 接取 —— 与官服 001 t=17~19 一致
  //    旧口径是「登录 1.2s 后服务端自动接」，那会让 TaskNpcDlg 的任务行恒空、welcome 引导断链（18N/18O）。
  const autoEarly = await c.waitFor(421, (f) => String(f.body?.strValue ?? '') === 'TM1001002', 2500);
  tr.step('首环登录后不自动接取（无 S2C_421，停在可接态）', !autoEarly, fmtFrame(autoEarly));
  await c.send(421, { str: 'TM1001002' }, { wait: 200 });
  const auto = await c.waitFor(421, (f) => String(f.body?.strValue ?? '') === 'TM1001002', 6000);
  tr.step('C2S_421 接取首环回 S2C_421（TM1001002，intValue=1）',
    !!auto && Number(auto.body?.intValue) === 1, fmtFrame(auto));

  // ⑥ 打 3 只 Mb1001003（任务条件 F_KillMonsterByTid）→ S2C_423.status=2
  await c.send(9, { str: 'setatk,99999999' }, { wait: 200 });
  const mons = new Map();
  const collect = () => {
    for (const f of c.frames) {
      if (f.id !== 17 || !f.body) continue;
      for (const m of f.body.monsterMsgList ?? []) if (m && m.id != null) mons.set(String(m.id), m);
    }
  };
  for (let i = 0; i < 60; i += 1) { collect(); if ([...mons.values()].length) break; await sleep(120); }
  const targets = [...mons.values()].filter((m) => String(m.tId) === 'Mb1001003');
  tr.step('进图后 S2C_17 刷出任务怪 Mb1001003', targets.length >= 1, '怪物=' + [...mons.values()].map((m) => m.tId).join(',') + ' 命中=' + targets.length);
  const kill = async (m) => {
    for (let i = 0; i < 10; i += 1) {
      const before = c.frames.length;
      await c.send(111, { skillId: '10004001', mapId: MAP, targetId: String(m.id), targetList: [String(m.id)], dir: 0, selfX: Number(m.x) || 0, selfY: -(Number(m.y) || 0) }, { wait: 200 });
      const dead = c.frames.slice(before).some((f) => f.id === 111 && (f.body?.actors ?? []).some((a) => String(a.id) === String(m.id) && Number(a.death) === 1));
      if (dead) return true;
    }
    return false;
  };
  // m1001 的 spawns.json 只有 2 只 Mb1001003（respawnSec 12/15），任务要 3 只 ⇒ 必须等重生。
  // 判定只用客户端可见的两条：S2C_111 death=1（怪死）+ S2C_423 进度（服务端计数）。
  let killed = 0;
  const dead = new Set();
  const deadline = Date.now() + 60000;
  while (killed < 3 && Date.now() < deadline) {
    collect();
    const alive = [...mons.values()].filter((m) => String(m.tId) === 'Mb1001003' && !dead.has(String(m.id)));
    if (!alive.length) { await sleep(400); continue; }
    for (const m of alive) {
      if (killed >= 3) break;
      if (await kill(m)) { killed += 1; dead.add(String(m.id)); }
    }
    if (c.frames.some((f) => f.id === 423 && String(f.body?.id) === 'TM1001002' && Number(f.body?.status) === 2)) break;
    await sleep(300);
  }
  tr.step('击杀 3 只任务怪（S2C_111 death=1，含重生）', killed >= 3, '击杀确认=' + killed + ' 怪物池=' + [...mons.values()].map((m) => m.tId + '#' + m.id).join(','));
  const prog = await c.waitFor(423, (f) => String(f.body?.id ?? '') === 'TM1001002' && Number(f.body?.status) === 2, 6000);
  tr.step('任务进度 S2C_423 到 status=2（可提交）', !!prog, fmtFrame(prog));

  // ⑦ 提交 C2S_422 → S2C_10/11（奖励与经验）+ 下一条主线自动接取
  const before11 = c.frames.filter((f) => f.id === 11).length;
  const before24 = c.frames.filter((f) => f.id === 24).length;
  const before422 = c.frames.filter((f) => f.id === 422).length;
  // 提交前的经验真值（新号杀 3 只怪后 = 9），用来证明「这一帧是本次提交带来的增量」。
  const wPre = await waitWorld(env.worldPath, (snap) => !!byAcc(snap, ACC), 6000);
  const expPre = Number(byAcc(wPre, ACC)?.exp ?? 0);
  await c.send(422, { str: 'TM1001002' }, { wait: 0 });
  // 422 的回包是 uuid=0（客户端 btnLingQu/submitTask 用 sendMsg，不带回调）⇒ 只能按帧数增量等。
  const f422 = await waitNewFrame(c, 422, before422, 8000, (f) => String(f.body?.id ?? '') === 'TM1001002');
  tr.step('C2S_422 提交任务回 S2C_422', f422 && f422.code === 0, fmtFrame(f422));
  // 断言口径（Batch 13E）：S2C_11 的 attrs 必须真的带经验增量（20006 变大），
  //   旧版只判「收到一帧 11」= 弱断言（登录/其它动作也会推 11）。
  // 经验走参数通道 S2C_24（server/src/index.ts pushAttrs：key>=20000 归 24、<20000 归 11，r301 官服通道分流），
  // 所以「经验增量」只能在 24 上验；旧版只判「收到一帧 11」= 弱断言（登录/其它动作也推 11）。
  const f24 = await waitNewFrame(c, 24, before24, 8000, (f) => (f.body?.attrs ?? []).some((a) => Number(a.key) === 20006 && Number(a.value) > expPre));
  const expAttr = (f24?.body?.attrs ?? []).find((a) => Number(a.key) === 20006);
  tr.step('提交后 S2C_24 带经验增量（20006 ' + expPre + '→' + expAttr?.value + '）',
    !!f24 && Number(expAttr?.value ?? 0) > expPre, fmtFrame(f24));
  const f11 = await waitNewFrame(c, 11, before11, 8000);
  tr.step('提交后属性推送 S2C_11（战斗属性通道照常）', !!f11, fmtFrame(f11));
  const next = await c.waitFor(421, (f) => String(f.body?.strValue ?? '') === 'TM1001003', 6000);
  tr.step('下一条主线 TM1001003 自动接取', !!next, fmtFrame(next));

  // ⑧ 存档：任务进 doneTasks、经验/等级已写盘
  const w = await waitWorld(env.worldPath, (snap) => {
    const p = byAcc(snap, ACC);
    return !!p && (p.doneTasks ?? []).includes('TM1001002');
  }, 8000);
  const p = byAcc(w, ACC);
  // 新号 exp 起点是 0 ⇒ 「exp>0」是真增量；`|| lv>1` 是弱兜底（lv1 时恒假、lv>1 时才真），去掉以免掩盖 exp 没落盘。
  tr.step('存档：doneTasks 含 TM1001002 且经验 > 0',
    !!p && (p.doneTasks ?? []).includes('TM1001002') && Number(p.exp) > 0,
    'lv=' + p?.lv + ' exp=' + p?.exp + ' done=' + JSON.stringify((p?.doneTasks ?? []).slice(0, 4)));
  c.close();
  return tr;
}