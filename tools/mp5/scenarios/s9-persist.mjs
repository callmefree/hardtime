// s9：5 人各自进度落盘 + 服务端重启后全部还在 + 同时操作无串号/覆盖。
import { readFileSync } from 'node:fs';
import { MpClient, item, sleep, fmtFrame } from '../lib.mjs';

export const meta = { id: 's9', title: '存档：5 人各自进度/重启保留/并发不串号' };

const loadWorld = (p) => JSON.parse(readFileSync(p, 'utf8'));
const byAcc = (w, acc) => (w.players ?? []).find((x) => String(x.accountId) === acc);

export async function run(env) {
  const { codec, port, roles, worldPath, restart } = env;
  const items = [];
  const mk = () => roles.map((_, i) => new MpClient({ port, codec, tag: 'p' + (i + 1) }));
  let cs = mk();
  await Promise.all(cs.map((c) => c.open()));
  let logins = await Promise.all(cs.map((c, i) => c.login(roles[i].acc, roles[i].id)));
  items.push(item('5 人登录', logins.every((l) => l.ok) ? 'ok' : 'broken', logins.map((l) => l.ok).join(',')));
  if (!logins.every((l) => l.ok)) { cs.forEach((c) => c.close()); return items; }

  // 社交进度：p1-p2 好友；p1 建会 + p3 入会
  cs[0].clear(); cs[1].clear();
  await cs[0].send(371, { strs: [roles[1].id], id: 1 }, { wait: 300 });
  await cs[1].send(375, { strs: [roles[0].id], id: 1 }, { wait: 400 });
  cs[0].clear();
  await cs[0].send(237, { strValue: '五人团', strValue2: '存档' }, { wait: 0 });
  const f233 = await cs[0].waitFor(233, (f) => f.code === 0, 4000);
  const gid = String(f233?.body?.guildId ?? '');
  if (gid) {
    await cs[2].send(232, { strValue: gid, intValue: 1 }, { wait: 300 });
    await cs[0].send(251, { id: 0, strs: [roles[2].id] }, { wait: 500 });
  }

  // 各自进度：5 人并发移动 5 轮，终点互不相同
  const finalPos = roles.map((_, i) => ({ x: 200 + i * 7 + 4, y: 100 + i * 3 + 4 }));
  for (let round = 0; round < 5; round += 1) {
    await Promise.all(cs.map((c, i) => c.send(13, {
      id: roles[i].id, mapId: roles[i].mapId,
      points: [{ x: 200 + i * 7 + round, y: 100 + i * 3 + round, px: 200 + i * 7 + round, py: 100 + i * 3 + round }],
    }, { wait: 0 })));
    await sleep(150);
  }
  await Promise.all(cs.map((c, i) => c.send(13, {
    id: roles[i].id, mapId: roles[i].mapId,
    points: [{ x: finalPos[i].x, y: finalPos[i].y, px: finalPos[i].x, py: finalPos[i].y }],
  }, { wait: 0 })));
  await sleep(400);

  // 5 人同时断线（触发各自落档），再读盘
  await Promise.all(cs.map((c) => { c.close(); return Promise.resolve(); }));
  await sleep(1500);
  const w1 = loadWorld(worldPath);
  const persisted = roles.map((r, i) => {
    const p = byAcc(w1, r.acc);
    return { acc: r.acc, ok: !!p, x: Number(p?.mapX), y: Number(p?.mapY), name: String(p?.name ?? ''), id: String(p?.id ?? '') };
  });
  const posOk = persisted.every((p, i) => p.ok && p.x === finalPos[i].x && p.y === finalPos[i].y);
  const nameOk = persisted.every((p, i) => p.name === roles[i].name && p.id === roles[i].id);
  items.push(item('5 人并发移动后落盘：各人坐标/身份不串号', posOk && nameOk ? 'ok' : 'broken',
    persisted.map((p, i) => `p${i + 1}:${p.x},${p.y}${p.x === finalPos[i].x && p.y === finalPos[i].y ? '' : '(期望' + finalPos[i].x + ',' + finalPos[i].y + ')'}`).join(' ') + ` 身份=${nameOk}`));
  const p1 = byAcc(w1, 'test1');
  const friendOk = (p1?.friends ?? []).map(String).includes(String(roles[1].id));
  const guildOk = !!p1?.guild && String(p1.guild.id ?? '') === gid;
  items.push(item('社交进度落盘：好友关系 + 公会成员', friendOk && guildOk ? 'ok' : 'partial',
    `好友含p2=${friendOk} 公会=${p1?.guild?.id ?? 'none'} 期望=${gid || 'none'} 成员=${(p1?.guild?.members ?? []).length}`));

  // 重启服务端（同一 world 文件）→ 5 人重登，全部还在
  await restart();
  cs = mk();
  await Promise.all(cs.map((c) => c.open()));
  logins = await Promise.all(cs.map((c, i) => c.login(roles[i].acc, roles[i].id)));
  items.push(item('服务端重启后 5 人全部可登录', logins.every((l) => l.ok) ? 'ok' : 'broken',
    logins.map((l) => (l.ok ? 'ok' : l.step)).join(',')));
  const rosters = [];
  for (let i = 0; i < 5; i += 1) {
    cs[i].clear();
    await cs[i].send(27, { str: '' }, { wait: 0 });
    const f = await cs[i].waitFor(27, () => true, 3000);
    rosters.push((f?.body?.players ?? []).length);
  }
  items.push(item('重启后 5 人仍在同一场景互见（C2S_27）', rosters.every((n) => n === 4) ? 'ok' : 'partial',
    '各端可见人数=' + rosters.join(',')));
  cs[0].clear();
  await cs[0].send(377, null, { wait: 0 });
  const f377 = await cs[0].waitFor(377, () => true, 3000);
  const stillFriend = (f377?.body?.friendlist ?? []).some((x) => String(x.id) === String(roles[1].id));
  cs[0].clear();
  await cs[0].send(233, null, { wait: 0 });
  const f233b = await cs[0].waitFor(233, () => true, 3000);
  items.push(item('重启后好友/公会仍在', stillFriend && String(f233b?.body?.guildId ?? '') === gid ? 'ok' : 'partial',
    `好友含p2=${stillFriend} 公会=${f233b?.body?.guildId ?? 'none'}`));

  const w2 = loadWorld(worldPath);
  const five = roles.map((r) => byAcc(w2, r.acc)).filter(Boolean).length;
  items.push(item('重启后 world 里 5 个角色齐全', five === 5 ? 'ok' : 'broken', `players 命中=${five}/5 ${fmtFrame(f233b)}`));

  cs.forEach((c) => c.close());
  return items;
}
