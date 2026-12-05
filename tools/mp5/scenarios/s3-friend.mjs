// s3：好友——加好友、审批、在线状态、删除。
import { MpClient, item, sleep, fmtFrame } from '../lib.mjs';

export const meta = { id: 's3', title: '好友：加好友/在线状态' };

const friendsOf = (f) => (f?.body?.friendlist ?? []).map((x) => ({ id: String(x.id), name: x.name, online: Number(x.isOnLine ?? 0) }));

export async function run(env) {
  const { codec, port, roles } = env;
  const items = [];
  const cs = await Promise.all(roles.map((_, i) => new MpClient({ port, codec, tag: 'p' + (i + 1) }).open()));
  const logins = await Promise.all(cs.map((c, i) => c.login(roles[i].acc, roles[i].id)));
  items.push(item('5 人登录', logins.every((l) => l.ok) ? 'ok' : 'broken', logins.map((l) => l.ok).join(',')));
  for (const c of cs) c.clear();

  // 1) 加好友：371 → 申请已发送；被加方收 372
  await cs[0].send(371, { strs: [roles[1].id], id: 1 }, { wait: 0 });
  const f371 = await cs[0].waitFor(371, (f) => f.code === 0, 3000);
  const f372 = await cs[1].waitFor(372, (f) => String(f.body?.id) === String(roles[0].id), 3000);
  items.push(item('加好友（C2S_371）：申请发出 + 对方收 S2C_372', f371 && Number(f371.body?.type) === 1 && f372 ? 'ok' : 'broken',
    `${fmtFrame(f371)} | 372 id=${f372?.body?.id} name=${f372?.body?.name}`));

  // 2) 对方同意：375 → 申请人收 376
  cs[1].clear(); cs[0].clear();
  await cs[1].send(375, { strs: [roles[0].id], id: 1 }, { wait: 0 });
  const f375 = await cs[1].waitFor(375, (f) => f.code === 0, 3000);
  const f376 = await cs[0].waitFor(376, (f) => String(f.body?.id) === String(roles[1].id), 3000);
  items.push(item('同意好友（C2S_375）：双方建立关系并收 S2C_376', f375 && f376 ? 'ok' : 'broken',
    `${fmtFrame(f375)} | 376 ${fmtFrame(f376)}`));

  // 3) 在线状态：双方 377 里 isOnLine=1；非好友 p3 不出现
  cs[0].clear(); cs[2].clear();
  await cs[0].send(377, null, { wait: 0 });
  const f377a = await cs[0].waitFor(377, (f) => f.code === 0, 3000);
  await cs[2].send(377, null, { wait: 0 });
  const f377c = await cs[2].waitFor(377, () => true, 2000);
  const aFriends = friendsOf(f377a);
  const p2 = aFriends.find((x) => x.id === String(roles[1].id));
  const cFriends = friendsOf(f377c);
  items.push(item('在线状态：好友列表 isOnLine=1，非好友不在列表', p2 && p2.online === 1 && !cFriends.some((x) => x.id === String(roles[0].id)) ? 'ok' : 'partial',
    `p1 好友=${JSON.stringify(aFriends)} p3 好友数=${cFriends.length}`));

  // 4) 对方下线 → isOnLine 变 0（好友仍在）
  cs[1].close();
  await sleep(600);
  cs[0].clear();
  await cs[0].send(377, null, { wait: 0 });
  const f377b = await cs[0].waitFor(377, (f) => f.code === 0, 3000);
  const p2b = friendsOf(f377b).find((x) => x.id === String(roles[1].id));
  items.push(item('离线状态：对方断线后 isOnLine=0 且好友仍在', p2b && p2b.online === 0 ? 'ok' : 'broken',
    `isOnLine=${p2b?.online} 好友数=${friendsOf(f377b).length}`));

  // 5) 删好友 373 → 354 回显
  cs[0].clear();
  await cs[0].send(373, { strValue: roles[1].id, intValue: 1 }, { wait: 0 });
  const f354 = await cs[0].waitFor(354, (f) => String(f.body?.str) === String(roles[1].id), 3000);
  await cs[0].send(377, null, { wait: 0 });
  const f377d = await cs[0].waitFor(377, () => true, 2500);
  const still = friendsOf(f377d).some((x) => x.id === String(roles[1].id));
  items.push(item('删好友（C2S_373）：S2C_354 回显且列表移除', f354 && !still ? 'ok' : 'partial',
    `354=${fmtFrame(f354)} 仍在列表=${still}`));

  cs.forEach((c) => c.close());
  return items;
}
