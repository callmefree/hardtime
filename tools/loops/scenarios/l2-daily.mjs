// L2 日常任务：面板 424 → 领取 422 → 活跃度档位 425（端到端，只断言客户端可见回包）。
//
// 客户端依据：MeiRiRenWuDlg.btnLingQu 发 C2S_422{str:id}；面板读 S2C_424 的 listMeiri/dayHyd；
// 档位按钮发 C2S_425{it:1 日档 / 2 周档}，回 IdsMsg{strs}，无「可领」时必须回 S2C_20（空 strs 会让客户端崩）。
// 起点：日常台账需有一条 status=2（可领）——用 tools/seed-daily-task.mjs 同口径在隔离副本里种。
import { readFileSync, writeFileSync } from 'node:fs';
import { MpClient, item, sleep, fmtFrame } from '../../mp5/lib.mjs';
import { tracker, waitNewFrame, waitWorld, byAcc } from '../lib.mjs';
import { dailyDayKey, dailyDefs } from '../../../server/src/modules/shared/task/dailytask.ts';
import { TASK_ACCEPTED, TASK_COMPLETE } from '../../../server/src/modules/shared/task/tasks.ts';

export const meta = { id: 'L2', title: '日常任务：面板→领取→活跃度档位' };

const ACC = 'test1';
const CLAIM = 'TH001';
// 1.0.486 把 TH009 标成隐藏日常（lv=99999999）⇒ 不再上线；第二条从当前表里现挑（与 run-daily-task-e2e.sh 同口径）。
const CLAIM2 = (() => {
  const ids = dailyDefs().map((d) => String(d.id)).filter((id) => id !== CLAIM);
  return ids[0] ?? '';
})();

export async function run(env) {
  const tr = tracker();
  // 预置：全部日常置「已接 + 0 进度」，TH001/TH009 置「可领」，活跃度清空（断言 hyd 是本次领出来的）。
  await env.stop();
  {
    const w = JSON.parse(readFileSync(env.worldPath, 'utf8'));
    const p = byAcc(w, ACC);
    const defs = dailyDefs();
    const rows = {};
    for (const d of defs) rows[d.id] = { status: TASK_ACCEPTED, count: 0 };
    if (rows[CLAIM]) rows[CLAIM] = { status: TASK_COMPLETE, count: 1 };
    if (CLAIM2 && rows[CLAIM2]) rows[CLAIM2] = { status: TASK_COMPLETE, count: 1 };
    p.daily = { dayKey: dailyDayKey(Date.now()), rows };
    delete p.huoYue;
    writeFileSync(env.worldPath, JSON.stringify(w));
  }
  await env.start();

  const c = new MpClient({ port: env.port, codec: env.codec, tag: 'daily' });
  await c.open();
  const role = env.roles.find((r) => r.acc === ACC);
  const login = await c.login(ACC, role.id);
  tr.step('登录 test1', login.ok, login.ok ? 'ok' : 'step=' + login.step);
  if (!login.ok) { c.close(); return tr; }

  // ① 424 面板：12 行日常 + 可领行 status=2
  const u424 = await c.send(424, {}, { wait: 0 });
  const f424 = await c.waitCode(424, u424, 6000);
  const list = f424?.body?.listMeiri ?? [];
  const claimable = list.filter((x) => Number(x.status) === 2).map((x) => String(x.id));
  tr.step('S2C_424 日常面板 12 行且含可领行',
    f424?.code === 0 && list.length === 12 && claimable.includes(CLAIM),
    'rows=' + list.length + ' claimable=' + JSON.stringify(claimable));

  // ② 领取 TH001 → S2C_422 + 服务端主动补推 424（已领形态）
  const before422 = c.frames.filter((f) => f.id === 422).length;
  const before424 = c.frames.filter((f) => f.id === 424).length;
  await c.send(422, { str: CLAIM }, { wait: 0 });
  const f422 = await waitNewFrame(c, 422, before422, 8000, (f) => String(f.body?.id ?? '') === CLAIM);
  tr.step('C2S_422 领取日常 TH001 回 S2C_422 code=0', !!f422 && f422.code === 0, fmtFrame(f422));
  const f424b = await waitNewFrame(c, 424, before424, 8000);
  const rowAfter = (f424b?.body?.listMeiri ?? []).find((x) => String(x.id) === CLAIM);
  tr.step('领取后服务端补推 S2C_424，该行 status=3（已领）且 dayHyd>0',
    !!f424b && Number(rowAfter?.status) === 3 && Number(f424b.body?.dayHyd ?? 0) > 0,
    'status=' + rowAfter?.status + ' dayHyd=' + f424b?.body?.dayHyd);

  // ③ 再领一条（TH009）把活跃度顶到第一档，然后 425{it:1} 领档位
  if (CLAIM2) {
    const before422b = c.frames.filter((f) => f.id === 422).length;
    await c.send(422, { str: CLAIM2 }, { wait: 0 });
    await waitNewFrame(c, 422, before422b, 8000, (f) => String(f.body?.id ?? '') === CLAIM2);
  }
  const u424c = await c.send(424, {}, { wait: 0 });
  const f424c = await c.waitCode(424, u424c, 6000);
  const hyd = Number(f424c?.body?.dayHyd ?? 0);
  tr.step('两条日常领完后 dayHyd ≥ 20（够第一档）', hyd >= 20, 'dayHyd=' + hyd);
  const u425 = await c.send(425, { it: 1 }, { wait: 0 });
  const f425 = await c.waitCode(425, u425, 8000);
  const strs = (f425?.body?.strs ?? []).map(String);
  tr.step('C2S_425 领日档回 IdsMsg{strs} 非空', f425?.code === 0 && strs.length >= 1, fmtFrame(f425) + ' strs=' + JSON.stringify(strs));

  // ④ 无档位可领时必须回 S2C_20（空 strs 会让客户端 getPanelReward 崩）
  const before20 = c.frames.filter((f) => f.id === 20).length;
  const u425b = await c.send(425, { it: 2 }, { wait: 0 });
  const f425b = await c.waitCode(425, u425b, 6000);
  const f20 = await waitNewFrame(c, 20, before20, 6000);
  tr.step('无可领周档时回 S2C_20（不回空 strs）',
    (f425b && f425b.code !== 0) || !!f20,
    '425 code=' + f425b?.code + ' strs=' + JSON.stringify((f425b?.body?.strs ?? [])) + ' 20=' + (f20 ? 'yes' : 'no'));

  // ⑤ 存档：daily 台账里 TH001 status=3（已领），huoYue 已落盘
  const w = await waitWorld(env.worldPath, (snap) => {
    const p = byAcc(snap, ACC);
    return !!p && Number(p.daily?.rows?.[CLAIM]?.status ?? 0) === 3;
  }, 8000);
  const p = byAcc(w, ACC);
  tr.step('存档：TH001 status=3 且活跃度台账存在',
    Number(p?.daily?.rows?.[CLAIM]?.status ?? 0) === 3 && !!p?.huoYue,
    'status=' + p?.daily?.rows?.[CLAIM]?.status + ' huoYue=' + JSON.stringify(p?.huoYue ?? null).slice(0, 80));
  c.close();
  return tr;
}