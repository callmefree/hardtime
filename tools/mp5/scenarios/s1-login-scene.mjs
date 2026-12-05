// s1：5 人同时建号/登录/断线重连 + 同场景互见（进出视野、移动同步）。
import { MpClient, item, sleep, fmtFrame } from '../lib.mjs';

export const meta = { id: 's1', title: '5 人登录/同场景互见/移动同步/断线重连' };

export async function run(env) {
  const { codec, port, roles } = env;
  const items = [];
  const cs = await Promise.all(roles.map((_, i) => new MpClient({ port, codec, tag: 'p' + (i + 1) }).open()));
  const openErr = cs.map((c) => c.openError).filter(Boolean);
  items.push(item('5 条 WebSocket 同时连接', openErr.length ? 'broken' : 'ok', openErr.length ? openErr[0] : '5/5 open'));
  const logins = await Promise.all(cs.map((c, i) => c.login(roles[i].acc, roles[i].id)));
  const badLogin = logins.map((l, i) => [i, l]).filter(([, l]) => !l.ok);
  items.push(item('5 人同时登录（C2S_1/C2S_3）', badLogin.length ? 'broken' : 'ok',
    badLogin.length ? `账号 ${roles[badLogin[0][0]].acc} 失败 step=${badLogin[0][1].step} ${fmtFrame(badLogin[0][1].frame)}`
      : '5/5 S2C_1 + S2C_3 code=0'));
  if (badLogin.length) { cs.forEach((c) => c.close()); return items; }

  // 摆位到同一 AOI 内（100,60 附近），避免初值差异干扰扇出断言。
  for (let i = 0; i < 5; i += 1) {
    await cs[i].send(13, { id: roles[i].id, mapId: roles[i].mapId, points: [{ x: 100 + i, y: 60 + i, px: 100 + i, py: 60 + i }] }, { wait: 120 });
  }
  await sleep(500);
  const othersOf = (i) => {
    const seen = new Set();
    for (const f of cs[i].of(16)) for (const v of f.body?.players ?? []) if (v?.playerMsg?.id) seen.add(String(v.playerMsg.id));
    for (const f of cs[i].of(27)) for (const v of f.body?.players ?? []) if (v?.id) seen.add(String(v.id));
    return seen;
  };
  // 名册 27：每人都应看到其余 4 人
  const rosters = [];
  for (let i = 0; i < 5; i += 1) {
    cs[i].clear();
    await cs[i].send(27, { str: '' }, { wait: 0 });
    const f = await cs[i].waitFor(27, () => true, 2500);
    rosters.push(f ? (f.body?.players ?? []).map((v) => String(v.id)) : []);
  }
  const rosterOk = rosters.every((list, i) => roles.filter((_, j) => j !== i).every((r) => list.includes(String(r.id))));
  items.push(item('同场景名册：5 人各看到其余 4 人（C2S_27）', rosterOk ? 'ok' : 'partial',
    rosters.map((l, i) => `p${i + 1}:${l.length}`).join(' ') + ' | ' + fmtFrame(cs[0].last(27))));

  // 登录时 16 双向互见
  const seen16 = roles.map((_, i) => othersOf(i).size);
  items.push(item('登录即互见（S2C_16 AroundPlayer 双向扇出）', seen16.every((n) => n >= 4) ? 'ok' : 'partial',
    '各端 16/27 去重后可见人数=' + seen16.join(',')));

  // 移动同步：p1 移动 → p2..p5 收 19
  for (const c of cs) c.clear();
  await cs[0].send(13, { id: roles[0].id, mapId: roles[0].mapId, points: [{ x: 110, y: 66, px: 110, py: 66 }] }, { wait: 0 });
  const moveHits = [];
  for (let i = 1; i < 5; i += 1) moveHits.push(await cs[i].waitFor(19, (f) => String(f.body?.id) === String(roles[0].id), 2500));
  items.push(item('移动同步：p1 移动 → 其余 4 人收 S2C_19', moveHits.every(Boolean) ? 'ok' : 'broken',
    moveHits.map((f, i) => `p${i + 2}:${f ? 'code=' + f.code + ' x=' + f.body?.x : 'none'}`).join(' ')));

  // 出视野：p1 跳到 900,900（AOI 400）→ 其他人不应再收到 p1 的 19
  const beforeFar = cs.slice(1).map((c) => c.of(19).filter((f) => String(f.body?.id) === String(roles[0].id)).length);
  await cs[0].send(13, { id: roles[0].id, mapId: roles[0].mapId, points: [{ x: 900, y: 900, px: 900, py: 900 }] }, { wait: 0 });
  await sleep(700);
  const afterFar = cs.slice(1).map((c) => c.of(19).filter((f) => String(f.body?.id) === String(roles[0].id)).length);
  const farOk = afterFar.every((n, i) => n === beforeFar[i]);
  // 回视野：再回到 112,68 → 应恢复扇出
  await cs[0].send(13, { id: roles[0].id, mapId: roles[0].mapId, points: [{ x: 112, y: 68, px: 112, py: 68 }] }, { wait: 0 });
  const backHits = [];
  for (let i = 1; i < 5; i += 1) backHits.push(await cs[i].waitFor(19, (f) => String(f.body?.id) === String(roles[0].id) && Number(f.body?.x) === 112, 2500));
  items.push(item('进出视野（AOI 400）：远处不扇出、回视野恢复', farOk && backHits.every(Boolean) ? 'ok' : 'partial',
    `远处前后计数 ${beforeFar.join(',')} → ${afterFar.join(',')}；回视野 ${backHits.filter(Boolean).length}/4`));

  // 离场：p5 断线 → 其余 4 人收 21
  for (const c of cs) c.clear();
  cs[4].close();
  const leaveHits = [];
  for (let i = 0; i < 4; i += 1) leaveHits.push(await cs[i].waitFor(21, (f) => (f.body?.strs ?? []).map(String).includes(String(roles[4].id)), 3000));
  items.push(item('离场移除：p5 断线 → 其余 4 人收 S2C_21', leaveHits.every(Boolean) ? 'ok' : 'broken',
    leaveHits.filter(Boolean).length + '/4 ' + fmtFrame(leaveHits[0])));

  // 重连：p5 重新登录 → 互见
  const p5b = await new MpClient({ port, codec, tag: 'p5b' }).open();
  const relog = await p5b.login(roles[4].acc, roles[4].id);
  const p1sees = await cs[0].waitFor(16, (f) => (f.body?.players ?? []).some((v) => String(v?.playerMsg?.id) === String(roles[4].id)), 3500);
  const p5sees = await p5b.waitFor(16, (f) => (f.body?.players ?? []).some((v) => String(v?.playerMsg?.id) === String(roles[0].id)), 3500);
  items.push(item('断线重连：p5 重登后与其余 4 人互见', relog.ok && p1sees && p5sees ? 'ok' : 'partial',
    `relogin=${relog.ok} p1见p5=${!!p1sees} p5见p1=${!!p5sees}`));
  p5b.close();
  cs.slice(0, 4).forEach((c) => c.close());
  return items;
}
