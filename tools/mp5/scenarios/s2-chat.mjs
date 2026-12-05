// s2：聊天四频道（世界/私聊/公会/队伍）5 人可达性。
import { MpClient, item, sleep, fmtFrame } from '../lib.mjs';

export const meta = { id: 's2', title: '聊天：世界/私聊/公会/队伍' };

const msgOf = (c, text) => c.of(352).filter((f) => String(f.body?.msg ?? '') === text);

export async function run(env) {
  const { codec, port, roles } = env;
  const items = [];
  const cs = await Promise.all(roles.map((_, i) => new MpClient({ port, codec, tag: 'p' + (i + 1) }).open()));
  const logins = await Promise.all(cs.map((c, i) => c.login(roles[i].acc, roles[i].id)));
  items.push(item('5 人登录', logins.every((l) => l.ok) ? 'ok' : 'broken', logins.map((l) => l.ok).join(',')));
  for (const c of cs) c.clear();

  // 1) 世界频道 type=1：5 人全收（发送者自己也收，uuid 回显）
  await cs[0].send(351, { idx: 0, type: 1, msg: 'w5-hello', name: '', svrId: '1' }, { wait: 0 });
  await sleep(500);
  const worldHits = cs.map((c) => msgOf(c, 'w5-hello').length);
  items.push(item('世界频道（type=1）：5 人全收 S2C_352', worldHits.every((n) => n >= 1) ? 'ok' : 'broken',
    '各端收帧数=' + worldHits.join(',') + ' | ' + fmtFrame(msgOf(cs[0], 'w5-hello')[0])));

  // 2) 私聊 type=4：只投 target + sender
  for (const c of cs) c.clear();
  await cs[0].send(351, { idx: 0, type: 4, msg: 'p5-dm', playerId: roles[1].id, name: roles[1].name, svrId: '1' }, { wait: 0 });
  await sleep(500);
  const privHits = cs.map((c) => msgOf(c, 'p5-dm').length);
  items.push(item('私聊（type=4）：仅 sender + 目标收 S2C_352', privHits[0] >= 1 && privHits[1] >= 1 && privHits.slice(2).every((n) => n === 0) ? 'ok' : 'broken',
    '各端收帧数=' + privHits.join(',')));

  // 3) 建公会 + 4 人入会 → 公会频道 type=3
  cs[0].clear();
  await cs[0].send(237, { strValue: '五人团', strValue2: '体检' }, { wait: 0 });
  const f233 = await cs[0].waitFor(233, (f) => f.code === 0, 4000);
  const gid = String(f233?.body?.guildId ?? '');
  let joined = 0;
  if (gid) {
    for (let i = 1; i < 5; i += 1) {
      cs[i].clear();
      await cs[i].send(232, { strValue: gid, intValue: 1 }, { wait: 0 });
      await sleep(250);
      cs[0].clear();
      await cs[0].send(251, { id: 0, strs: [roles[i].id] }, { wait: 0 });
      await sleep(350);
      cs[i].clear();
      await cs[i].send(233, null, { wait: 0 });
      const f = await cs[i].waitFor(233, (x) => x.code === 0, 2500);
      if (String(f?.body?.guildId ?? '') === gid) joined += 1;
    }
  }
  for (const c of cs) c.clear();
  await cs[0].send(351, { idx: 0, type: 3, msg: 'g5-hello', name: '', svrId: '1' }, { wait: 0 });
  await sleep(500);
  const guildHits = cs.map((c) => msgOf(c, 'g5-hello').length);
  items.push(item('公会频道（type=3）：5 人同会互通', gid && joined === 4 && guildHits.every((n) => n >= 1) ? 'ok' : (gid ? 'partial' : 'broken'),
    `gid=${gid || 'none'} 入会成功=${joined}/4 收帧数=${guildHits.join(',')}`));

  // 4) 队伍频道 type=2：同 roomId 才收
  cs[0].clear();
  await cs[0].send(302, { mapId: 'f1001', zhanli: 5000, pwd: '', allocationType: 0, join: 0 }, { wait: 0 });
  const f302 = await cs[0].waitFor(302, (f) => f.code === 0, 4000);
  const roomId = String(f302?.body?.roomId ?? '');
  if (roomId) { await cs[1].send(304, { mapId: 'f1001', roomId, pwd: '', type: 0 }, { wait: 250 }); }
  for (const c of cs) c.clear();
  await cs[0].send(351, { idx: 0, type: 2, msg: 't5-hello', name: '', svrId: '1' }, { wait: 0 });
  await sleep(500);
  const teamHits = cs.map((c) => msgOf(c, 't5-hello').length);
  items.push(item('队伍频道（type=2）：同房 2 人收、房外 3 人不收', roomId && teamHits[0] >= 1 && teamHits[1] >= 1 && teamHits.slice(2).every((n) => n === 0) ? 'ok' : 'broken',
    `roomId=${roomId || 'none'} 收帧数=${teamHits.join(',')}`));

  // 5) 私聊历史 360（HOT 表）：有历史才回 code=0
  cs[0].clear();
  await cs[0].send(360, { strValue: roles[1].id, strValue2: '1' }, { wait: 0 });
  const f360 = await cs[0].waitFor(360, () => true, 3000);
  const histN = (f360?.body?.liaotianInfoList ?? []).length;
  items.push(item('私聊历史回放（C2S_360）', f360?.code === 0 && histN >= 1 ? 'ok' : 'partial',
    `code=${f360?.code} 条数=${histN} ${fmtFrame(f360)}`));

  cs.forEach((c) => c.close());
  return items;
}
