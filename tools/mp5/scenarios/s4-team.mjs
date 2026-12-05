// s4：组队（本作没有独立 party 系统，组队 = 副本房间）——建房/加入/申请审批/准备/开本/队长转移/离队。
import { MpClient, item, sleep, fmtFrame } from '../lib.mjs';

export const meta = { id: 's4', title: '组队：建房/邀请入队/队长转移/离队' };

const roomPush = (c) => c.of(703).concat(c.of(303));
const lastRoom = (c) => { const a = roomPush(c); return a.length ? a[a.length - 1] : null; };

export async function run(env) {
  const { codec, port, roles } = env;
  const items = [];
  const cs = await Promise.all(roles.map((_, i) => new MpClient({ port, codec, tag: 'p' + (i + 1) }).open()));
  const logins = await Promise.all(cs.map((c, i) => c.login(roles[i].acc, roles[i].id)));
  items.push(item('5 人登录', logins.every((l) => l.ok) ? 'ok' : 'broken', logins.map((l) => l.ok).join(',')));
  for (const c of cs) c.clear();

  // 1) 建房 302
  await cs[0].send(302, { mapId: 'f1001', zhanli: 5000, pwd: '', allocationType: 0, join: 0 }, { wait: 0 });
  const f302 = await cs[0].waitFor(302, (f) => f.code === 0, 4000);
  const roomId = String(f302?.body?.roomId ?? '');
  items.push(item('建房（C2S_302）', roomId ? 'ok' : 'broken', `${fmtFrame(f302)} leaderId=${f302?.body?.leaderId} playersNum=${f302?.body?.playersNum}`));
  if (!roomId) { cs.forEach((c) => c.close()); return items; }

  // 2) 入队：304 按房号加入（无邀请推送，只能靠房间号/列表）
  for (let i = 1; i < 5; i += 1) {
    cs[i].clear();
    await cs[i].send(304, { mapId: 'f1001', roomId, pwd: '', type: 0 }, { wait: 300 });
  }
  await sleep(600);
  const roomPushes = cs.map((c) => roomPush(c).length);
  const p1last = lastRoom(cs[0]);
  const five = Number(p1last?.body?.playersNum ?? 0);
  const fiveIds = (p1last?.body?.playerInfo ?? []).map((v) => String(v?.playerMsg?.id ?? '')).filter(Boolean);
  items.push(item('入队（C2S_304）：5 人进同一房、房态 playersNum=5 并推给全员', five === 5 && roomPushes.every((n) => n >= 1) ? 'ok' : 'partial',
    `playersNum=${five} 成员=${fiveIds.length} 各端房态帧=${roomPushes.join(',')}`));

  // 3) 队长转移：没有协议号，leaderId 恒为建房者
  const leaderStill = String(lastRoom(cs[0])?.body?.leaderId ?? '');
  items.push(item('队长转移', leaderStill === String(roles[0].id) ? 'broken' : 'partial',
    `无「转让队长」C2S 号（msgmap.req 无 leader/transfer 类）；5 人入房后 leaderId 仍=${leaderStill}`));

  // 4) 申请列表 313
  cs[0].clear();
  await cs[0].send(313, { str: roomId }, { wait: 0 });
  const f313 = await cs[0].waitFor(313, () => true, 2500);
  items.push(item('房主看申请列表（C2S_313）', f313?.code === 0 ? 'ok' : 'partial',
    `${fmtFrame(f313)} 申请数=${(f313?.body?.playerInfo ?? []).length}`));

  // 5) 离队（先踢再拉回，验证 5 人满编）：306 踢 p5 → 4 人；304 拉回 → 5 人
  cs[0].clear();
  await cs[0].send(306, { roomId, playerId: roles[4].id }, { wait: 0 });
  await sleep(500);
  const afterKick = Number(lastRoom(cs[0])?.body?.playersNum ?? -1);
  cs[4].clear();
  await cs[4].send(304, { mapId: 'f1001', roomId, pwd: '', type: 0 }, { wait: 300 });
  await sleep(500);
  const afterRejoin = Number(lastRoom(cs[0])?.body?.playersNum ?? -1);
  items.push(item('离队（C2S_306 踢人）后重新入队', afterKick === 4 && afterRejoin === 5 ? 'ok' : 'partial',
    `踢出后 playersNum=${afterKick}，重新加入后=${afterRejoin}`));

  // 6) 准备 305 → 房态 ready 列表
  for (let i = 0; i < 5; i += 1) { cs[i].clear(); await cs[i].send(305, { mapId: 'f1001', roomId, type: 0 }, { wait: 200 }); }
  await sleep(500);
  const readyList = lastRoom(cs[0])?.body?.ready ?? [];
  items.push(item('准备（C2S_305）：5 人准备态进房态', readyList.length >= 5 ? 'ok' : 'partial',
    `ready=${JSON.stringify(readyList)}`));

  // 7) 开本 309 → 全员收 309；再各发 305 确认 → 5 人同时 201 进同一副本
  for (const c of cs) c.clear();
  await cs[0].send(309, { mapId: 'f1001', roomId }, { wait: 0 });
  const s309 = [];
  for (let i = 0; i < 5; i += 1) s309.push(await cs[i].waitFor(309, () => true, 4000));
  for (let i = 0; i < 5; i += 1) await cs[i].send(305, { mapId: 'f1001', roomId, type: 0 }, { wait: 120 });
  const enters = [];
  for (let i = 0; i < 5; i += 1) enters.push(await cs[i].waitFor(201, () => true, 6000));
  items.push(item('开本（C2S_309 + 305 确认）：5 人同时进副本（S2C_201）', enters.every(Boolean) ? 'ok' : 'broken',
    `309 收到 ${s309.filter(Boolean).length}/5；201 ${enters.map((f) => (f ? String(f.body?.mapId ?? f.body?.res ?? 'ok') : 'none')).join(',')}`));

  cs.forEach((c) => c.close());
  return items;
}
