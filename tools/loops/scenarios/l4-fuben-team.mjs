// L4 组队 310 匹配 / 312 申请 → 进本 → 结算发奖（端到端，2 号）。
//
// 客户端依据：FubenRoomDlg 的「匹配」按钮发 C2S_310（RoomMatch，两表都没有 resp 类型 ⇒ 只能读原始帧 code），
// 房间证据走服务端补推的 S2C_311 与房态 703；312（IntStrMsg）同样无 resp，落库证据看服务端日志与房态。
// 之后走 302 建房 / 304 入房 / 309 开本 / 305 准备 → 两人 S2C_201 同图 → 清怪 → 各自 S2C_202。
import { MpClient, item, sleep, fmtFrame } from '../../mp5/lib.mjs';
import { tracker, waitWorld, byAcc, waitNewFrame } from '../lib.mjs';

export const meta = {
  id: 'L4',
  title: '组队 310/312 匹配→进本→结算发奖',
  // 夹具（非被测动作）：world 副本 + seedFive（2 个号 test1/test2）；基线 fubenClears.f1001=3。
  // 被测动作：C2S_310 匹配、312 申请、302 建房、304 入房、309 开本、305 准备、111 清怪、S2C_202 结算。
  fixtures: ['world 副本 + seedFive（run.mjs）', 'test1/test2 基线 fubenClears.f1001=3'],
};

const MAP = 'f1001';

const monstersOf = (c) => {
  const out = new Map();
  for (const f of c.frames) {
    if (f.id !== 17 || !f.body) continue;
    for (const m of f.body.monsterMsgList ?? []) if (m && m.id != null) out.set(String(m.id), m);
  }
  return [...out.values()];
};
const roomFrames = (c) => c.frames.filter((f) => (f.id === 303 || f.id === 703) && f.body);

export async function run(env) {
  const tr = tracker();
  const roles = env.roles.slice(0, 2);
  const cs = roles.map((_, i) => new MpClient({ port: env.port, codec: env.codec, tag: 'p' + (i + 1) }));
  await Promise.all(cs.map((c) => c.open()));
  const wStart = await waitWorld(env.worldPath, (snap) => roles.every((r) => !!byAcc(snap, r.acc)), 6000);
  const clears0 = roles.map((r) => Number(byAcc(wStart, r.acc)?.fubenClears?.[MAP] ?? 0));
  const logins = [];
  for (let i = 0; i < cs.length; i += 1) logins.push(await cs[i].login(roles[i].acc, roles[i].id));
  tr.step('两人登录', logins.every((l) => l.ok), logins.map((l) => (l.ok ? 'ok' : l.step)).join(','));
  if (!logins.every((l) => l.ok)) { cs.forEach((c) => c.close()); return tr; }
  await sleep(400);

  // ① 310 匹配（无 resp 类型 ⇒ 只判 code；房间证据看 311）
  const before310 = cs[0].frames.filter((f) => f.id === 310).length;
  await cs[0].send(310, { mapId: MAP, type: 0 }, { wait: 0 });
  const f310 = await waitNewFrame(cs[0], 310, before310, 6000);
  const u311 = await cs[0].send(311, {}, { wait: 0 });
  const f311 = await cs[0].waitCode(311, u311, 6000);
  const matchRoom = String(f311?.body?.roomId ?? '');
  tr.step('C2S_310 匹配回帧 code=0（无 resp 类型）且 311 能查到房间',
    !!f310 && f310.code === 0 && !!matchRoom,
    '310 code=' + f310?.code + ' 311 roomId=' + matchRoom + ' playersNum=' + f311?.body?.playersNum);

  // ② 312 申请（同一房间）→ 只判 code；落库证据看服务端日志 ROOM APPLY
  const before312 = cs[0].frames.filter((f) => f.id === 312).length;
  const logBefore = env.serverLog().length;
  await cs[0].send(312, { intValue: 0, strValue: roles[0].id }, { wait: 0 });
  const f312 = await waitNewFrame(cs[0], 312, before312, 6000);
  await sleep(400);
  const applyLine = (env.serverLog().slice(logBefore).match(/ROOM APPLY [^\n]*/) ?? [''])[0].trim();
  tr.step('C2S_312 申请回帧 code=0 且服务端落库（ROOM APPLY）',
    !!f312 && f312.code === 0 && /ROOM APPLY /.test(applyLine),
    '312 code=' + f312?.code + ' log=' + applyLine.slice(0, 120));

  // 清掉 310 建出的房，避免干扰 302
  if (matchRoom) { await cs[0].send(306, { roomId: matchRoom }, { wait: 250 }); await sleep(200); }

  // ③ 302 建房 → 304 入房 → 309 开本 → 305 准备
  cs[0].clear();
  const u302 = await cs[0].send(302, { mapId: MAP, zhanli: 5000, pwd: '', allocationType: 0, join: 0 }, { wait: 0 });
  const f302 = await cs[0].waitCode(302, u302, 6000);
  const roomId = String(f302?.body?.roomId ?? '');
  tr.step('C2S_302 建房', f302?.code === 0 && !!roomId, fmtFrame(f302) + ' roomId=' + roomId);
  if (!roomId) { cs.forEach((c) => c.close()); return tr; }

  cs.forEach((c) => c.clear());
  await cs[1].send(304, { mapId: MAP, roomId, pwd: '', type: 0 }, { wait: 200 });
  await sleep(600);
  const lastRoom = roomFrames(cs[0]).pop();
  tr.step('C2S_304 入房后房态 playersNum=2 且两端都收到推送',
    Number(lastRoom?.body?.playersNum ?? 0) === 2 && roomFrames(cs[1]).length >= 1,
    'playersNum=' + lastRoom?.body?.playersNum + ' p2 房态帧=' + roomFrames(cs[1]).length);

  cs.forEach((c) => c.clear());
  await cs[0].send(309, { mapId: MAP, roomId }, { wait: 0 });
  await sleep(500);
  const got309 = cs.filter((c) => c.frames.some((f) => f.id === 309 && f.code === 0)).length;
  tr.step('C2S_309 开本两端都收到 S2C_309', got309 === 2, '收到 309 的连接=' + got309 + '/2');

  const before201 = cs.map((c) => c.frames.filter((f) => f.id === 201).length);
  for (const c of cs) await c.send(305, { mapId: MAP, roomId, type: 0 }, { wait: 150 });
  const f201 = [];
  for (let i = 0; i < cs.length; i += 1) {
    let hit = null;
    for (let k = 0; k < 120 && !hit; k += 1) {
      hit = cs[i].frames.filter((f) => f.id === 201).slice(before201[i]).find((f) => String(f.body?.mapId ?? '') === MAP) ?? null;
      if (!hit) await sleep(100);
    }
    f201.push(hit);
  }
  tr.step('C2S_305 准备后两人 S2C_201 进同一副本',
    f201.every(Boolean), f201.map((f) => (f ? f.body?.mapId : 'none')).join(','));
  if (!f201.every(Boolean)) { cs.forEach((c) => c.close()); return tr; }

  // ④ 战斗 + 结算（各自 202）
  for (const c of cs) await c.send(9, { str: 'setatk,99999999' }, { wait: 150 });
  const kill = async (c, m) => {
    for (let i = 0; i < 10; i += 1) {
      const before = c.frames.length;
      await c.send(111, { skillId: '10004001', mapId: MAP, targetId: String(m.id), targetList: [String(m.id)], dir: 0, selfX: Number(m.x) || 0, selfY: -(Number(m.y) || 0) }, { wait: 220 });
      const dead = c.frames.slice(before).some((f) => f.id === 111 && (f.body?.actors ?? []).some((a) => String(a.id) === String(m.id) && Number(a.death) === 1));
      if (dead) return true;
    }
    return false;
  };
  let mons = [];
  for (let i = 0; i < 80; i += 1) { mons = monstersOf(cs[0]); if (mons.length) break; await sleep(120); }
  tr.step('进本后 S2C_17 刷出场景怪', mons.length >= 1, '怪物=' + mons.map((m) => m.tId).join(','));
  const before202 = cs.map((c) => c.frames.filter((f) => f.id === 202).length);
  const killed = new Set();
  for (const m of mons) { if (await kill(cs[0], m)) killed.add(String(m.id)); }
  const got202 = [null, null];
  for (let round = 0; round < 12 && got202.some((x) => !x); round += 1) {
    for (let i = 0; i < cs.length; i += 1) {
      if (got202[i]) continue;
      got202[i] = cs[i].frames.filter((f) => f.id === 202).slice(before202[i]).find((f) => (f.body?.items ?? []).length > 0) ?? null;
    }
    if (got202.every(Boolean)) break;
    for (const m of monstersOf(cs[0])) { if (!killed.has(String(m.id))) { if (await kill(cs[0], m)) killed.add(String(m.id)); } }
    await sleep(400);
  }
  tr.step('结算：两人各自收到 S2C_202（items 非空）',
    got202.every(Boolean),
    got202.map((f) => (f ? (f.body?.items ?? []).length + ' 件' : 'none')).join(' / '));

  // ⑤ 存档：两人 fubenClears **各比开局多 1**（基线 3 ⇒ 旧断言 ≥1 恒真 = 假绿）
  const w = await waitWorld(env.worldPath, (snap) => roles.every((r, i) => Number(byAcc(snap, r.acc)?.fubenClears?.[MAP] ?? 0) === clears0[i] + 1), 15000);
  const clears = roles.map((r) => Number(byAcc(w, r.acc)?.fubenClears?.[MAP] ?? 0));
  tr.step('存档：两人 fubenClears.' + MAP + ' 各 == 开局+1（' + clears0.join(',') + '→' + clears.join(',') + '）',
    clears.every((n, i) => n === clears0[i] + 1), 'clears=' + JSON.stringify(clears) + ' 基线=' + JSON.stringify(clears0));
  cs.forEach((c) => c.close());
  return tr;
}