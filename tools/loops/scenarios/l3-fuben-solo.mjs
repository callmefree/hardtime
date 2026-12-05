// L3 副本单人：建房 302 → 进本 201 → 战斗 111 → 结算 202 发奖。
//
// 客户端依据：FubenView/FubenRoomDlg 走 302 建房、305 准备、309 开本；进图后 S2C_17 刷怪、
// C2S_111 结算伤害；清完全部场景怪后 maybeFubenClear 发 S2C_202（LootAllocationList.items 非空）+ S2C_11。
// 只断言客户端可见回包与存档（fubenClears/money/exp），不断言内部实现。
import { MpClient, item, sleep, fmtFrame } from '../../mp5/lib.mjs';
import { tracker, waitWorld, byAcc } from '../lib.mjs';

export const meta = {
  id: 'L3',
  title: '副本单人：建房→进本→战斗→结算发奖',
  // 夹具（非被测动作）：world 副本 + seedFive；test1 基线已有 fubenClears.f1001=3、money=319916。
  // 被测动作：C2S_302 建房、309/305 进本、C2S_111 清怪、S2C_202 结算。
  fixtures: ['world 副本 + seedFive（run.mjs）', 'test1 基线 fubenClears.f1001=3'],
};

const MAP = 'f1001';
const ACC = 'test1';

const monstersOf = (c) => {
  const out = new Map();
  for (const f of c.frames) {
    if (f.id !== 17 || !f.body) continue;
    for (const m of f.body.monsterMsgList ?? []) if (m && m.id != null) out.set(String(m.id), m);
  }
  return [...out.values()];
};

export async function run(env) {
  const tr = tracker();
  const c = new MpClient({ port: env.port, codec: env.codec, tag: 'solo' });
  await c.open();
  const role = env.roles.find((r) => r.acc === ACC);
  // 开局基线（落盘真值）：clears/money/exp 都按差值断言，不用「本来就成立」的绝对阈值。
  const wStart = await waitWorld(env.worldPath, (snap) => !!byAcc(snap, ACC), 6000);
  const clears0 = Number(byAcc(wStart, ACC)?.fubenClears?.[MAP] ?? 0);
  const money0 = Number(byAcc(wStart, ACC)?.money ?? 0);
  const exp0 = Number(byAcc(wStart, ACC)?.exp ?? 0);
  const login = await c.login(ACC, role.id);
  tr.step('登录 test1', login.ok, login.ok ? 'ok' : 'step=' + login.step);
  if (!login.ok) { c.close(); return tr; }
  await sleep(400);

  // ① 建房
  const u302 = await c.send(302, { mapId: MAP, zhanli: 5000, pwd: '', allocationType: 0, join: 0 }, { wait: 0 });
  const f302 = await c.waitCode(302, u302, 6000);
  const roomId = String(f302?.body?.roomId ?? '');
  tr.step('C2S_302 建房回 Room（roomId/leaderId）', f302?.code === 0 && !!roomId,
    fmtFrame(f302) + ' roomId=' + roomId + ' leaderId=' + f302?.body?.leaderId);
  if (!roomId) { c.close(); return tr; }

  // ② 开本 + 准备
  await c.send(309, { mapId: MAP, roomId }, { wait: 0 });
  await sleep(400);
  const before201 = c.frames.filter((f) => f.id === 201).length;
  await c.send(305, { mapId: MAP, roomId, type: 0 }, { wait: 0 });
  const f201 = await (async () => {
    for (let i = 0; i < 120; i += 1) {
      const hit = c.frames.filter((f) => f.id === 201).slice(before201).find((f) => String(f.body?.mapId ?? '') === MAP);
      if (hit) return hit;
      await sleep(100);
    }
    return null;
  })();
  tr.step('C2S_309+305 进本 S2C_201（mapId=' + MAP + '）', !!f201, fmtFrame(f201));
  if (!f201) { c.close(); return tr; }

  // ③ 战斗：GM 一刀 + 逐只确认死亡（可能 DODGE/招架，必须按 death 重试）
  await c.send(9, { str: 'setatk,99999999' }, { wait: 200 });
  const kill = async (m) => {
    for (let i = 0; i < 10; i += 1) {
      const before = c.frames.length;
      await c.send(111, { skillId: '10004001', mapId: MAP, targetId: String(m.id), targetList: [String(m.id)], dir: 0, selfX: Number(m.x) || 0, selfY: -(Number(m.y) || 0) }, { wait: 220 });
      const dead = c.frames.slice(before).some((f) => f.id === 111 && (f.body?.actors ?? []).some((a) => String(a.id) === String(m.id) && Number(a.death) === 1));
      if (dead) return true;
    }
    return false;
  };
  let mons = [];
  for (let i = 0; i < 80; i += 1) { mons = monstersOf(c); if (mons.length) break; await sleep(120); }
  tr.step('进本后 S2C_17 刷出场景怪', mons.length >= 1, '怪物=' + mons.map((m) => m.tId).join(','));
  const before202 = c.frames.filter((f) => f.id === 202).length;
  const killed = new Set();
  for (const m of mons) { if (await kill(m)) killed.add(String(m.id)); }
  // 结算要求场景内怪全灭：轮询到 202 出现为止（重生怪会补进来，逐轮清）
  let f202 = null;
  for (let round = 0; round < 12 && !f202; round += 1) {
    f202 = c.frames.filter((f) => f.id === 202).slice(before202).find((f) => (f.body?.items ?? []).length > 0) ?? null;
    if (f202) break;
    for (const m of monstersOf(c)) { if (!killed.has(String(m.id))) { if (await kill(m)) killed.add(String(m.id)); } }
    await sleep(400);
  }
  tr.step('清怪后 S2C_202 结算（items 非空）', !!f202,
    fmtFrame(f202) + ' items=' + JSON.stringify((f202?.body?.items ?? []).map((x) => x.tempId + 'x' + x.count)));

  // ④ 存档：fubenClears 必须**比开局多 1**（基线 3 ⇒ 旧断言 ≥1 恒真 = 假绿），且金钱/经验至少一项增长。
  const w = await waitWorld(env.worldPath, (snap) => Number(byAcc(snap, ACC)?.fubenClears?.[MAP] ?? 0) === clears0 + 1, 12000);
  const p = byAcc(w, ACC);
  const clears1 = Number(p?.fubenClears?.[MAP] ?? 0);
  const money1 = Number(p?.money ?? 0);
  tr.step('存档：fubenClears.' + MAP + ' == 开局+1（' + clears0 + '→' + clears1 + '）且金钱/经验增长',
    clears1 === clears0 + 1 && (money1 > money0 || Number(p?.exp ?? 0) > exp0),
    'clears ' + clears0 + '→' + clears1 + ' money ' + money0 + '→' + money1 + ' exp ' + exp0 + '→' + p?.exp);
  c.close();
  return tr;
}