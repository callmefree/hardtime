// L12 新号圣骑士主线走查（m1001 剿灭鼠人 → 米瑞娅 → 卡雷厄 → 去金砂乡报到，沿途到 lv10 左右）。
//
// 依据：
//  - 官服新号录屏 /workspace/.tmp/b15a-ref/official-paladin-00{1,2,3}.mp4（1.0.489 圣骑士，逐级技能栏/名牌血量）；
//  - TaskData.txt 主线链 TM1001002→TM1001012（name/finishCondition/finishResultPars 全按表读，不写死数值）；
//  - 成长曲线 server/src/core/progress.ts statsOf：maxHp = 62*lv + 114 + lv1–5 名牌残差（18D）、maxMp 平台 1000；
//  - 技能解锁 SkillData.roleLv（客户端无「学技能」C2S，学会集合只认 S2C_193）；
//  - 任务接取/提交：C2S_421 接、C2S_422 提交、S2C_423 状态机（TaskInfoDlg.ts @3116/@2618）。
//
// 断言口径：只认客户端可见帧 + 存档；喷点（等级/血量/技能/装备）逐级对表，坏样本必须转红。
import { MpClient, sleep, fmtFrame } from '../../mp5/lib.mjs';
import { tracker, waitNewFrame, waitWorld, byAcc, countOf } from '../lib.mjs';
import { getTask, goalOf } from '../../../server/src/modules/shared/task/tasks.ts';
import { statsOf } from '../../../server/src/core/progress.ts';

export const meta = {
  id: 'L12',
  title: '新号圣骑士主线走查（剿灭鼠人→卡雷厄→去金砂乡，lv10 左右）',
  fixtures: ['world 副本 + seedFive（run.mjs）；本循环自建空号 loops_l12 走创角'],
};

const ACC = 'loops_l12';
const MAP = 'm1001';
const CHAIN = [
  'TM1001002', // 剿灭鼠人（Mb1001003 ×3）
  'TM1001003', // 伊索尔（对话）
  'TM1001004', // 林中的群狼（Mb1001001/2 ×3）
  'TM1001005', // 鼠人调查行动（Mb1001004 ×3）
  'TM1001006', // 鼠人清剿行动（Mb1001005 ×3）
  'TM1001007', // 盗贼兄弟会（Mb1001006 ×3）
  'TM1001008', // 米瑞娅（Mb1001001/2 ×3）
  'TM1001009', // 米瑞娅的葡萄（Mb1001006 ×3）
  'TM1001010', // 暖心的外衣（对话）
  'TM1001011', // 卡雷厄的赏金（Mb1001007 ×1）
  'TM1001012', // 去金砂乡报到（对话，next=TZ003）
];

export async function run(env) {
  const tr = tracker();
  const c = new MpClient({ port: env.port, codec: env.codec, tag: 'paladin' });
  await c.open();
  const f1 = await c.sendWait(1, { accId: ACC }, (f) => f.code === 0, 5000);
  tr.step('C2S_1 账号登录 code=0', !!f1 && f1.code === 0, fmtFrame(f1));
  // 圣骑士 = vocation 6（SkillData 60000/60001 神圣打击），race=1 sex=1。
  const f2 = await c.sendWait(2, { name: '走查圣骑士', race: 1, vocation: 6, sex: 1 }, (f) => f.code === 0, 6000);
  const role = (f2?.body?.players ?? [])[0] ?? null;
  tr.step('C2S_2 创建圣骑士', !!role && Number(role.vocation) === 6, 'id=' + role?.id + ' vocation=' + role?.vocation);
  if (!role) { c.close(); return tr; }
  const pid = String(role.id);
  const f3 = await c.sendWait(3, { str: pid }, (f) => f.code === 0, 8000);
  const attr = (f, key) => Number((f?.body?.attrs ?? []).find((a) => Number(a.key) === key)?.value ?? NaN);
  // 官服录屏 lv1 名牌 176/176（progress.ts 注释逐级读数）⇒ 公式 62*1+114 = 176。
  tr.step('C2S_3 进角色 lv1 / m1001 / maxHp=176 / maxMp=1000',
    !!f3 && f3.code === 0 && Number(f3.body?.lv) === 1 && String(f3.body?.mapId) === MAP
      && attr(f3, 18) === 176 && attr(f3, 23) === 1000,
    fmtFrame(f3) + ' maxHp=' + attr(f3, 18) + ' maxMp=' + attr(f3, 23));
  const f4 = await c.waitFor(4, (f) => Array.isArray(f.body?.skills), 6000);
  const skills0 = (f4?.body?.skills ?? []).map((s) => String(s.id));
  const unlocks = (await import('../../../server/src/modules/fuben_room/mzstat.ts')).vocationSkillUnlocks(6);
  const expectAt = (lv) => unlocks.filter((u) => u.roleLv <= lv).map((u) => u.id).filter((id) => id !== '10000');
  const exp0 = expectAt(1).sort().join(',');
  const got0 = skills0.filter((id) => id !== '10000').sort().join(',');
  tr.step('S2C_4 技能按等级解锁：lv1 只学会 roleLv≤1 的 ' + exp0 + '（不得含 2 级神圣祝福）',
    got0 === exp0, 'skills=' + skills0.join(',') + ' 期望=' + exp0);

  await c.send(9, { str: 'setatk,99999999' }, { wait: 200 });

  // 怪物池：按 S2C_17 增量累积；死亡按 S2C_111 death=1 记账。
  const mons = new Map();
  const dead = new Set();
  const collect = () => {
    for (const f of c.frames) {
      if (f.id === 17 && f.body) for (const m of f.body.monsterMsgList ?? []) if (m && m.id != null) mons.set(String(m.id), m);
      if (f.id === 111 && f.body) for (const a of f.body.actors ?? []) if (Number(a.death) === 1) dead.add(String(a.id));
    }
  };
  const aliveOf = (tids) => [...mons.values()].filter((m) => !dead.has(String(m.id)) && (!tids || tids.includes(String(m.tId))));
  const killOne = async (m) => {
    for (let i = 0; i < 4; i += 1) {
      const before = c.frames.length;
      await c.send(111, {
        skillId: '60001000', mapId: MAP, targetId: String(m.id), targetList: [String(m.id)], dir: 0,
        selfX: Number(m.x) || 0, selfY: -(Number(m.y) || 0),
      }, { wait: 200 });
      if (c.frames.slice(before).some((f) => f.id === 111 && (f.body?.actors ?? []).some((a) => String(a.id) === String(m.id) && Number(a.death) === 1))) return true;
    }
    return false;
  };

  // 等级/血量/技能观测：任何一帧 S2C_11/24 的 net_lv 变化都记一笔；net_maxHp 必须 = 62*lv+114（未穿装备）。
  // net_lv(20000) 走 S2C_24、net_maxHp(18) 走 S2C_11 —— 两者不在同一帧里（pushAttrs 按 key>=20000 分通道），
  // 所以按「所有出现过的 maxHp 值集合」核对，而不是逐帧配对。
  const hpSeen = new Set();
  const skillPushes = [];
  const noteLv = () => {
    for (const f of c.frames) {
      if (f.id !== 11 && f.id !== 24) continue;
      const hp = Number((f.body?.attrs ?? []).find((a) => Number(a.key) === 18)?.value ?? NaN);
      if (Number.isFinite(hp)) hpSeen.add(hp);
    }
    for (const f of c.frames) {
      if (f.id !== 193 || !Array.isArray(f.body?.skillList)) continue;
      const sig = f.body.skillList.map((s) => String(s.id)).sort().join(',');
      if (!skillPushes.includes(sig)) skillPushes.push(sig);
    }
  };

  const levels = [];
  const learnNotes = [];
  let equipRewards = 0;
  for (const id of CHAIN) {
    const def = getTask(id);
    if (!def) { tr.step('任务表缺 ' + id, false, 'TaskData.txt 无该 id'); break; }
    const goal = goalOf(def);
    // r368 Batch 18Q：新手开场首环（CHAIN[0]）由玩家点 NPC 接取（官服 001 口径），探针代发 C2S_421；
    // 其余各环仍由服务端在上一条提交后自动续接（acceptTaskCore → S2C_421）。
    let acc = null;
    if (id === CHAIN[0]) {
      const early = await c.waitFor(421, (f) => String(f.body?.strValue ?? '') === id, 2500);
      tr.step('首环 ' + id + ' 登录后不自动接取（停在可接态，与官服 001 一致）', !early, fmtFrame(early));
      await c.send(421, { str: id }, { wait: 200 });
      acc = await c.waitFor(421, (f) => String(f.body?.strValue ?? '') === id, 20000);
      tr.step('C2S_421 接取首环 ' + id + '「' + def.name + '」', !!acc, fmtFrame(acc));
    } else {
      acc = await c.waitFor(421, (f) => String(f.body?.strValue ?? '') === id, 20000);
      tr.step('主线自动接取 S2C_421 ' + id + '「' + def.name + '」', !!acc, fmtFrame(acc));
    }
    if (!acc) break;
    const tids = goal.tids ?? [];
    const need = goal.need || 0;
    if (goal.kind === 'kill') {
      // r369 Batch 18U：**先走到任务 docmd 寻路点再打**。
      //   旧写法直接在出生点原地打「屏内看得到的目标怪」，从没校验过「玩家站在任务点上时能不能看到目标怪」——
      //   于是 TM1001007 盗贼兄弟会（docmd (70,13)，目标 Mb1001006 只在挂机点 (82,33) 有 5 只，距 23.3 格）
      //   一直假绿：测试杀的怪是玩家出生点附近的，用户真机按指引走到 (70,13) 却一只都没有。
      //   现在按客户端寻路终点 C2S_13 MoveReq 挪过去（服务端 px/py 是怪物 AI 的真源），再断言屏内可见数。
      const at = /^killmonster,([^,]+),(-?\d+),(-?\d+)$/.exec(String(def.raw?.docmd ?? '').trim());
      if (at && at[1] === MAP) {
        const qx = Number(at[2]);
        const qy = Number(at[3]);
        await c.send(13, { id: pid, mapId: MAP, points: [{ x: qx, y: qy, px: qx * 60, py: qy * 60 }] }, { wait: 260 });
        // 走到点后等屏内凑够「够这环打的只数」：quest 补刷在 playerTick（2s 节流）里，18A 的簇在进图批已发过；
        // 前一环刚打掉的同种怪要等 OFFICIAL_RESPAWN_SEC(6s) 才回簇，所以窗口给到 12s（够一轮重生）。
        // 早退条件是「够了」而不是「有 1 只就行」——否则死掉几只的瞬间会被判成达标。
        //
        // r383 Batch 20B：阈值从写死的 3 改成「本环需要几只」，并**上限 3**。理由：精英/悬赏/BOSS 按官服
        //   同帧恒 1 只（见 server/src/core/monster-class.ts 与 tools/check-nonnormal-spawn.mjs），写死 3 会
        //   逼服务端把卡雷厄（Mb1001007，mainType=10002 精英）刷成一群——那正是本批要修的 bug。
        //   本环需要 1 只（TaskData.pars=Mb1001007,1），普通怪目标（如 Mb1001006×3）仍是 3。
        const want = Math.max(1, Math.min(Number(need) || 1, 3));
        const tw = Date.now();
        while (Date.now() - tw < 12000) {
          collect();
          const vis = aliveOf(tids).filter((m) => Math.abs(Number(m.x) - qx) <= 5.5 && Math.abs(Number(m.y) - qy) <= 6.5);
          if (vis.length >= want) break;
          await sleep(250);
        }
        const onScreen = aliveOf(tids).filter((m) => Math.abs(Number(m.x) - qx) <= 5.5 && Math.abs(Number(m.y) - qy) <= 6.5);
        tr.step('到达任务寻路点 (' + qx + ',' + qy + ') 后屏内可见目标怪 ≥' + want + '（' + def.name + '）',
          onScreen.length >= want, '屏内=' + onScreen.length + ' ' + onScreen.slice(0, 6).map((m) => m.tId + '@' + m.x + ',' + m.y).join(' '));
      }
      let sawTarget = false;
      let done = false;
      const t0 = Date.now();
      while (Date.now() - t0 < 150000) {
        collect();
        const targets = aliveOf(tids);
        if (targets.length) sawTarget = true;
        if (!sawTarget && aliveOf(null).length === 0) { await sleep(300); continue; }
        const batch = targets.length ? targets : aliveOf(null).slice(0, 2);
        for (const m of batch) {
          if (await killOne(m)) dead.add(String(m.id));
          if (c.frames.some((f) => f.id === 423 && String(f.body?.id) === id && Number(f.body?.status) === 2)) { done = true; break; }
        }
        noteLv();
        if (done || c.frames.some((f) => f.id === 423 && String(f.body?.id) === id && Number(f.body?.status) === 2)) { done = true; break; }
        await sleep(250);
      }
      tr.step('任务怪按任务刷出：' + id + ' 目标 ' + tids.join('/') + ' ×' + need + ' 出现在 S2C_17',
        sawTarget, '已见怪物=' + [...new Set([...mons.values()].map((m) => m.tId))].slice(0, 8).join(',') + ' 命中=' + sawTarget);
      const prog = await c.waitFor(423, (f) => String(f.body?.id) === id && Number(f.body?.status) === 2, 15000);
      tr.step('击杀进度 S2C_423 status=2（' + def.name + '）', !!prog, fmtFrame(prog));
      if (!prog) break;
    } else {
      const prog = await c.waitFor(423, (f) => String(f.body?.id) === id && Number(f.body?.status) === 2, 6000);
      tr.step('对话任务接取即完成 S2C_423 status=2（' + def.name + '）', !!prog, fmtFrame(prog));
      if (!prog) break;
    }
    // 提交：C2S_422 → S2C_422 code=0；被拒（进度未落）则再等一次 423 重试。
    let ok422 = null;
    for (let i = 0; i < 3 && !ok422; i += 1) {
      const before = c.frames.filter((f) => f.id === 422).length;
      await c.send(422, { str: id }, { wait: 0 });
      const f = await waitNewFrame(c, 422, before, 5000, (x) => String(x.body?.id ?? '') === id);
      if (f && f.code === 0) ok422 = f;
      else { await c.waitFor(423, (x) => String(x.body?.id) === id && Number(x.body?.status) === 2, 4000); await sleep(300); }
    }
    tr.step('C2S_422 提交 ' + id + ' 回 S2C_422 code=0', !!ok422, fmtFrame(ok422));
    if (!ok422) break;
    // 奖励证据：S2C_32 奖励面板 / S2C_10 addList 里的装备行（F01* 是装备 id）。
    for (const f of c.frames) {
      if (f.id !== 32 && f.id !== 10) continue;
      const items = f.id === 32 ? (f.body?.items ?? []) : (f.body?.addList ?? []);
      for (const it of items) if (/^F0/.test(String(it?.tempId ?? ''))) equipRewards += 1;
    }
    noteLv();
    // r369 Batch 18U：等**本环**真的落盘再读等级。旧写法谓词是「存档里有这个号」——恒真、立刻返回，
    //   于是读到的是上一环的快照（save 是 1s debounce）：升级恰好发生在这一环时，lvNow 会少 1 级，
    //   而服务端已按新等级推过 S2C_193 ⇒ 「技能集合 = roleLv≤lvNow 的表集合」假红（本批实测两次）。
    //   这里不弱化断言，只把「读哪一份快照」修正为「本环已提交的那一份」。
    const w = await waitWorld(env.worldPath, (s) => {
      const q = byAcc(s, ACC);
      return !!q && (q.doneTasks ?? []).includes(id);
    }, 6000);
    const p = byAcc(w, ACC);
    levels.push({ lv: Number(p?.lv ?? 0), exp: Number(p?.exp ?? 0) });
    // 每完成一环就核对一次「当前等级 → 血量上限」（r363/18D：曲线本身已并入 lv1–5 名牌残差，
    // 新兵套装三件在 EquipsData 里没有 hpVal ⇒ 装备贡献恒 0，期望值直接取 statsOf）。
    const lvNow = Number(p?.lv ?? 0);
    if (lvNow && !learnNotes.some((x) => x.startsWith('lv' + lvNow + ' '))) {
      const want = statsOf(lvNow).maxHp;
      const okHp = hpSeen.has(want);
      learnNotes.push('lv' + lvNow + ' ' + (okHp ? want : '未观测') + '/' + want + (okHp ? '✓' : '✗'));
      tr.step('lv' + lvNow + ' 血量符合 statsOf = ' + want, okHp,
        '已观测 net_maxHp=' + [...hpSeen].join(',') + ' 期望含 ' + want);
    }
    // 技能：本等级应解锁的技能集合必须等于服务端最后下发过的 193 集合（含 10000 普攻）。
    // 升级补学的 S2C_193 由 playerTick 在升级后的下一 tick 推（server/src/index.ts SKILL LEARN 分支），
    // 与「提交任务回包」不同步 ⇒ 这里给一个有界等待（4s），把「帧还没到」与「帧到但集合错」区分开；
    // 期望集合仍是精确表集合，不弱化断言。
    const expSkills = expectAt(lvNow).concat('10000').sort().join(',');
    const expSet = expSkills.split(',').filter((x) => x !== '10000').sort().join(',');
    {
      const t1 = Date.now();
      while (Date.now() - t1 < 4000) {
        noteLv();
        const cur = (skillPushes.filter((s) => s.includes('6000') || s.includes('10000')).slice(-1)[0] ?? got0)
          .split(',').filter((x) => x !== '10000').sort().join(',');
        if (lvNow < 2 || cur === expSet) break;
        await sleep(120);
      }
    }
    const lastPush = skillPushes.filter((s) => s.includes('6000') || s.includes('10000')).slice(-1)[0] ?? got0;
    if (lvNow >= 2) {
      const gotSet = lastPush.split(',').filter((x) => x !== '10000').sort().join(',');
      tr.step('lv' + lvNow + ' 技能集合等于 roleLv≤' + lvNow + ' 的表集合', gotSet === expSkills.split(',').filter((x) => x !== '10000').sort().join(','),
        '服务端下发=' + lastPush + ' 期望=' + expSkills);
    }
  }

  // 存档是 1s debounce，必须等 doneTasks 真落盘（只等 lv 会读到上一环的快照）。
  const w2 = await waitWorld(env.worldPath, (snap) => {
    const p = byAcc(snap, ACC);
    return !!p && (p.doneTasks ?? []).includes('TM1001012');
  }, 12000);
  const p2 = byAcc(w2, ACC);
  const finalLv = Number(p2?.lv ?? 0);
  // 官服三段录像（771s）同段只到 lv7（含支线/开箱/换装），本循环只走主线、沿途击杀更少 ⇒ lv5~6 属同一量级。
  tr.step('走查终态：主线链 TM1001002→TM1001012 全部完成，等级 ≥5',
    finalLv >= 5 && (p2?.doneTasks ?? []).includes('TM1001012'),
    'lv=' + finalLv + ' exp=' + p2?.exp + ' done=' + (p2?.doneTasks ?? []).length + ' items=' + (p2?.items ?? []).length
      + '（官服同段录屏 lv7）');
  // 装备奖励：S2C_10 的装备行必须是「随机实例带词条」而不是空壳（random=1 的新兵装表里 mainAttr 全空）。
  const equipRows = c.frames.filter((x) => x.id === 10).flatMap((x) => x.body?.addList ?? []).filter((it) => /^F0/.test(String(it?.tempId ?? '')));
  const withAttrs = equipRows.filter((it) => (it.mainAttr ?? []).length + (it.specificAttr ?? []).length + (it.appAttr ?? []).length > 0);
  tr.step('任务装备奖励正常入包：' + equipRows.length + ' 行装备、带随机词条 ' + withAttrs.length + ' 行，与存档对得上',
    equipRewards >= 1 && withAttrs.length >= 1 && (p2?.items ?? []).some((it) => /^F0/.test(String(it.tempId))),
    '装备奖励帧数=' + equipRewards + ' 带词条=' + withAttrs.length
      + ' 背包装备=' + (p2?.items ?? []).filter((it) => /^F0/.test(String(it.tempId))).slice(0, 4).map((it) => it.tempId + ':' + ((it.random?.mainAttr ?? []).length + (it.random?.specificAttr ?? []).length) + '词条').join(','));
  const hpOk = Array.from({ length: Math.max(1, finalLv) }, (_, i) => statsOf(i + 1).maxHp).every((v) => hpSeen.has(v));
  tr.step('逐级血量 statsOf（lv1–5 含官服名牌残差）全部命中（lv1..lv' + Math.max(1, finalLv) + '）', hpOk && levels.length >= 8,
    '观测=' + [...hpSeen].join(',') + '；' + learnNotes.slice(-8).join(' | '));
  void countOf;
  c.close();
  return tr;
}