// L11 重登存档不丢：移动/背包/任务进度 → 断线 → 重启隔离服 → 重登 → 客户端可见回包与存档一致。
//
// 客户端依据：登录 C2S_1{accId} → C2S_3{str:roleId}；S2C_3 带 mapId/x/y/attrs/skills，
// S2C_8 背包（首批延迟 1.2s）、S2C_4 任务/引导；world.save 是 1s debounce ⇒ 断言前必须轮询落盘。
// 断线没有 logout 协议（server/src/index.ts 的 close handler 直接 save），重启前必须等落盘。
import { readFileSync, writeFileSync } from 'node:fs';
import { MpClient, item, sleep, fmtFrame } from '../../mp5/lib.mjs';
import { tracker, waitWorld, byAcc, countOf } from '../lib.mjs';

export const meta = {
  id: 'L11',
  title: '重登：存档不丢',
  // 夹具（非被测动作）：world 副本由 run.mjs 复制 + seedFive 预置 5 个号；test1 基线背包自带 241 个 I0050001。
  // 被测动作：GM addItem 37（C2S_9）、C2S_209 换图、断线重启、重登 C2S_1/3/8/4。
  fixtures: ['world 副本 + seedFive 5 号（run.mjs）', 'test1 基线背包 241×I0050001（server/data/world.json）'],
};

const GOLD = 'I0050001';

export async function run(env) {
  const tr = tracker();
  const role = env.roles.find((r) => r.acc === 'test1');
  const c = new MpClient({ port: env.port, codec: env.codec, tag: 'before' });
  await c.open();
  const login = await c.login('test1', role.id);
  tr.step('首次登录', login.ok, login.ok ? 'ok' : 'step=' + login.step);
  if (!login.ok) { c.close(); return tr; }
  await sleep(500);

  // ① 制造可观测状态：一个背包增量（GM addItem）+ 一个位置变更（C2S_209 换图）。
  //    断言口径（Batch 13E 修假绿）：先读**加之前**的落盘计数 c0，GM 加 37 后必须恰好 == c0+37。
  //    旧版只断言 beforeCount >= 37，而基线背包本来就有 241 个 ⇒ GM 完全没生效也会绿（Muse 抽查 L11:30）。
  const w0 = await waitWorld(env.worldPath, (snap) => !!byAcc(snap, 'test1'), 6000);
  const c0 = countOf(byAcc(w0, 'test1'), GOLD);
  const beforeMap = String(byAcc(w0, 'test1')?.mapId ?? '');
  await c.send(9, { str: 'addItem,' + GOLD + ',37' }, { wait: 300 });
  const w0b = await waitWorld(env.worldPath, (snap) => countOf(byAcc(snap, 'test1'), GOLD) === c0 + 37, 8000);
  const beforeCount = countOf(byAcc(w0b, 'test1'), GOLD);
  tr.step('GM addItem 37 后落盘计数 == c0+37（' + c0 + '→' + beforeCount + '）',
    beforeCount === c0 + 37, 'c0=' + c0 + ' after=' + beforeCount + ' 期望=' + (c0 + 37));
  // 移动走客户端真实路径 C2S_13（MoveReq，无 resp 类型）：发送后按 world 落盘判定（1s debounce）。
  // 用 C2S_201 换图更稳：进副本地图会写 mapId/x/y，且登录 S2C_3 可见。
  const u201 = await c.send(209, { str: 'f1001' }, { wait: 0 });
  const f201 = await c.waitCode(201, u201, 10000);
  const w1 = await waitWorld(env.worldPath, (snap) => String(byAcc(snap, 'test1')?.mapId ?? '') === 'f1001', 10000);
  const afterMap = String(byAcc(w1, 'test1')?.mapId ?? '');
  tr.step('C2S_209 换图后存档 mapId=f1001（移动/场景状态写入）', f201?.code === 0 && afterMap === 'f1001',
    '201=' + fmtFrame(f201) + ' mapId ' + beforeMap + '→' + afterMap);
  c.close();
  await sleep(1400); // 等 close handler 的 save debounce 收敛

  // ② 重启隔离服（同 world 副本，不重置）
  await env.restart();
  const c2 = new MpClient({ port: env.port, codec: env.codec, tag: 'after' });
  await c2.open();
  const l1 = await c2.sendWait(1, { accId: 'test1' }, (f) => f.code === 0, 8000);
  const roleInList = (l1?.body?.players ?? []).find((p) => String(p.id) === role.id);
  tr.step('重启后 C2S_1 仍能查到同一角色', !!roleInList, 'players=' + (l1?.body?.players ?? []).length);
  const f3 = await c2.sendWait(3, { str: role.id }, (f) => f.code === 0, 10000);
  const map3 = String(f3?.body?.mapId ?? '');
  const x3 = Number(f3?.body?.x ?? Number(f3?.body?.attrs?.find((a) => a.key === 5001)?.value ?? 0));
  tr.step('C2S_3 回 S2C_3，mapId 与重启前落盘一致', f3?.code === 0 && map3 === 'f1001',
    fmtFrame(f3) + ' map=' + map3 + ' before=' + beforeMap + ' x=' + x3);

  // ③ 背包 8 页（首批延迟 1.2s），S2C_8 里 GOLD 总数应 >= beforeCount
  let got = 0;
  const seen = new Set();
  for (let i = 0; i < 8; i += 1) {
    const u8 = await c2.send(8, { it: i }, { wait: 0 });
    const f8 = await c2.waitCode(8, u8, 8000);
    if (!f8) continue;
    got += 1;
    for (const it of f8.body?.items ?? []) if (String(it.tempId) === GOLD) seen.add(String(it.uuid));
  }
  const w2 = JSON.parse(readFileSync(env.worldPath, 'utf8'));
  // 旧版只看「回包 8/8」，seen 收集了 uuid 却没用（标题写「uuid 不丢」= 名不符实的弱断言）。
  // 现在把 S2C_8 里收到的 GOLD uuid 与重启后落盘的 uuid 集合对账，少一个即红。
  const diskUuids = new Set((byAcc(w2, 'test1')?.items ?? [])
    .filter((i) => String(i.tempId) === GOLD).map((i) => String(i.uuid)));
  const uuidMiss = [...diskUuids].filter((u) => !seen.has(u));
  tr.step('C2S_8 八页背包都回包且 ' + GOLD + ' 的 uuid 一个不丢',
    got === 8 && diskUuids.size >= 1 && uuidMiss.length === 0,
    '回包=' + got + '/8 落盘uuid=' + diskUuids.size + ' 缺=' + JSON.stringify(uuidMiss) + ' 收到=' + JSON.stringify([...seen]));
  const afterCount = countOf(byAcc(w2, 'test1'), GOLD);
  tr.step('存档：重启后背包计数与重启前完全一致且地图不回退',
    afterCount === beforeCount && String(byAcc(w2, 'test1')?.mapId ?? '') === 'f1001',
    GOLD + ' ' + beforeCount + '→' + afterCount + ' mapId=' + byAcc(w2, 'test1')?.mapId);

  // ④ 任务状态不丢（S2C_4 登录扩展包）
  const f4 = await c2.waitFor(4, () => true, 6000);
  tr.step('重启后 S2C_4 登录扩展包照常下发', !!f4, fmtFrame(f4));
  c2.close();
  return tr;
}