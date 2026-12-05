// L8 邮件：列表 151 → 详情 155 → 领取 152（+ 一键 154）。
//
// 客户端依据：MailView 发 151{it:1}；点开读 155{intValue:1,strValue:id}；领取 152 回 S2C_10 增量 + ItemsResp；
// 一键领取 154{it:1}。仓库没有寄信 C2S（1.0.486 客户端无入口·冻结），所以附件邮件在隔离副本里预置。
import { readFileSync, writeFileSync } from 'node:fs';
import { MpClient, item, sleep, fmtFrame } from '../../mp5/lib.mjs';
import { tracker, waitWorld, byAcc, countOf, waitNewFrame } from '../lib.mjs';

export const meta = {
  id: 'L8',
  title: '邮件：列表→详情→领取',
  // 夹具（非被测动作）：world 副本里预置两封带附件邮件（M1: I0050001×7 / M2: I0020133×2）——
  //   1.0.486 客户端没有寄信 C2S（P7 已登记冻结），附件邮件只能靠夹具造。
  // 被测动作：C2S_151 列表、155 详情、152 领取、154 一键领取。
  fixtures: ['预置邮件 loop-l8-mail-1 / loop-l8-mail-2'],
};

const M1 = 'loop-l8-mail-1';
const M2 = 'loop-l8-mail-2';
const T1 = 'I0050001';
const T2 = 'I0020133';

export async function run(env) {
  const tr = tracker();
  const role = env.roles.find((r) => r.acc === 'test1');
  // 预置两封带附件邮件（隔离副本；非协议造信，与 s7 同口径）。
  await env.stop();
  {
    const w = JSON.parse(readFileSync(env.worldPath, 'utf8'));
    const p = byAcc(w, 'test1');
    p.mails = [
      { id: M1, type: 1, status: 0, title: '主循环邮件 1', msg: '隔离副本预置', items: [{ tempId: T1, count: 7 }], createdAt: Date.now(), claimed: false },
      { id: M2, type: 1, status: 0, title: '主循环邮件 2', msg: '隔离副本预置', items: [{ tempId: T2, count: 2 }], createdAt: Date.now() + 1, claimed: false },
    ];
    writeFileSync(env.worldPath, JSON.stringify(w, null, 2));
  }
  await env.start();

  const c = new MpClient({ port: env.port, codec: env.codec, tag: 'mail' });
  await c.open();
  const login = await c.login('test1', role.id);
  tr.step('登录 test1', login.ok, login.ok ? 'ok' : 'step=' + login.step);
  if (!login.ok) { c.close(); return tr; }
  await sleep(500);

  // ① 列表
  c.clear();
  const u151 = await c.send(151, { it: 1 }, { wait: 0 });
  const f151 = await c.waitCode(151, u151, 8000);
  const list = f151?.body?.list ?? [];
  const m1 = list.find((x) => String(x.id) === M1);
  tr.step('C2S_151 邮件列表含两封带附件邮件',
    f151?.code === 0 && list.length >= 2 && Number(m1?.isHaveAttach) === 1,
    'list=' + list.length + ' isHaveAttach=' + m1?.isHaveAttach + ' unread=' + f151?.body?.unreadCount);

  // ② 详情（同时把 status 置已读）
  c.clear();
  const u155 = await c.send(155, { intValue: 1, strValue: M1 }, { wait: 0 });
  const f155 = await c.waitCode(155, u155, 8000);
  const items155 = f155?.body?.itemList ?? [];
  tr.step('C2S_155 邮件详情回附件列表',
    f155?.code === 0 && items155.some((x) => String(x.tempId) === T1),
    fmtFrame(f155) + ' items=' + JSON.stringify(items155.map((x) => x.tempId + 'x' + x.count)));

  // ③ 领取
  const before = countOf(byAcc(JSON.parse(readFileSync(env.worldPath, 'utf8')), 'test1'), T1);
  c.clear();
  const before10 = c.frames.filter((f) => f.id === 10).length;
  const u152 = await c.send(152, { intValue: 1, strValue: M1 }, { wait: 0 });
  const f152 = await c.waitCode(152, u152, 10000);
  const f10 = await waitNewFrame(c, 10, before10, 10000, (fr) => [...(fr.body?.addList ?? []), ...(fr.body?.uptList ?? [])].some((x) => String(x.tempId) === T1));
  tr.step('C2S_152 领取附件回 ItemsResp 且 S2C_10 有增量',
    f152?.code === 0 && (f152.body?.items ?? []).length >= 1 && !!f10,
    fmtFrame(f152) + ' 10=' + (f10 ? 'yes' : 'no'));
  const w1 = await waitWorld(env.worldPath, (snap) => countOf(byAcc(snap, 'test1'), T1) >= before + 7, 10000);
  tr.step('存档：附件入包（' + T1 + ' +7）且邮件置已领',
    countOf(byAcc(w1, 'test1'), T1) >= before + 7 && byAcc(w1, 'test1')?.mails?.find((m) => m.id === M1)?.claimed === true,
    T1 + '=' + countOf(byAcc(w1, 'test1'), T1) + ' claimed=' + byAcc(w1, 'test1')?.mails?.find((m) => m.id === M1)?.claimed);

  // ④ 一键领取剩下的那封（先读 T2 基线，断言按差值）
  const beforeT2 = countOf(byAcc(JSON.parse(readFileSync(env.worldPath, 'utf8')), 'test1'), T2);
  c.clear();
  const u154 = await c.send(154, { it: 1 }, { wait: 0 });
  const f154 = await c.waitCode(154, u154, 10000);
  // 旧版只判 claimed=true（弱）：一键领取的附件必须真的入包 ⇒ 再要求 T2 数量 == 领取前+2。
  const w2 = await waitWorld(env.worldPath, (snap) => byAcc(snap, 'test1')?.mails?.find((m) => m.id === M2)?.claimed === true
    && countOf(byAcc(snap, 'test1'), T2) === beforeT2 + 2, 10000);
  const t2After = countOf(byAcc(w2, 'test1'), T2);
  tr.step('C2S_154 一键领取回 ItemsResp 且第二封置已领、附件入包（' + T2 + ' ' + beforeT2 + '→' + t2After + '）',
    f154?.code === 0 && byAcc(w2, 'test1')?.mails?.find((m) => m.id === M2)?.claimed === true && t2After === beforeT2 + 2,
    fmtFrame(f154) + ' claimed=' + byAcc(w2, 'test1')?.mails?.find((m) => m.id === M2)?.claimed + ' ' + T2 + '=' + t2After);
  c.close();
  return tr;
}