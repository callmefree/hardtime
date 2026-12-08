// L10 装备：强化 53 → 穿戴 52 → 脱下 51（端到端，只断言客户端可见回包与存档）。
//
// 客户端依据：RoleQiangHuaView.onClickQianghua 发 C2S_53{weidu:2,buwei,verNum,playerId,type,count}，
// 回 S2C_53{list:[{lv}]} + S2C_11；装备 tips 穿戴发 C2S_52{uuid,currIndexX/Y,tarIndexX/Y}，
// 52/51 都没有 resp 类型 ⇒ 证据只能看 S2C_10 的位移条目与 world 落盘坐标。
// r390 Batch 20I：穿/脱装备改发官服同形的 uptList（curr=出发、tar=到达；addList/delList 空），
// 所以这里按「upt 优先、add 兜底」取位移条目，判据（命中该 uuid + 存档坐标一致）不变。
import { readFileSync, writeFileSync } from 'node:fs';
import { MpClient, item, sleep, fmtFrame } from '../../mp5/lib.mjs';
import { tracker, waitWorld, byAcc, waitNewFrame } from '../lib.mjs';

export const meta = {
  id: 'L10',
  title: '装备：强化→穿戴',
  // 夹具（非被测动作）：world 副本里预置一件 EquipsData 真实装备（uuid=loop10-equip，bag=4 slot=490），
  //   基线 strengLvs['2:0']=199 也来自夹具（server/data/world.json）。
  // 被测动作：C2S_53 强化（部位 0，count=1）、C2S_52 穿戴、C2S_51 脱下。
  fixtures: ['预置装备 loop10-equip（bag=4 slot=490）', "基线强化等级 strengLvs['2:0']=199"],
};

const EQUIP = 'EF00200001';

export async function run(env) {
  const tr = tracker();
  const role = env.roles.find((r) => r.acc === 'test1');
  // 预置一件可穿装备（从 EquipsData 取真实 id），落在装备包 bag=4 的空闲格。
  let equipTemp = EQUIP;
  await env.stop();
  {
    const SEP = String.fromCharCode(96);
    const txt = readFileSync(new URL('../../../server/data/config/EquipsData.txt', import.meta.url), 'utf8');
    const rows = txt.replace(/\r\n/g, '\n').split('\n').filter(Boolean);
    const h = rows[0].split(SEP);
    const raw = rows.slice(2).map((l) => { const c = l.split(SEP); const o = {}; h.forEach((k, i) => { o[k] = c[i] ?? ''; }); return o; });
    const pTypeRow = raw.find((r) => String(r.pType ?? '') === '1' || Number(r.place) === 1);
    if (pTypeRow?.id) equipTemp = String(pTypeRow.id);
    const w = JSON.parse(readFileSync(env.worldPath, 'utf8'));
    const p = byAcc(w, 'test1');
    p.items = (p.items ?? []).filter((i) => String(i.uuid) !== 'loop10-equip');
    p.items.push({ uuid: 'loop10-equip', tempId: equipTemp, count: 1, bag: 4, slot: 490 });
    writeFileSync(env.worldPath, JSON.stringify(w, null, 2));
  }
  await env.start();

  const c = new MpClient({ port: env.port, codec: env.codec, tag: 'equip' });
  await c.open();
  const login = await c.login('test1', role.id);
  tr.step('登录 test1', login.ok, login.ok ? 'ok' : 'step=' + login.step);
  if (!login.ok) { c.close(); return tr; }
  await sleep(500);

  // ① 强化：部位 0（weidu=2），seed 号有绑金 + 材料；回 53 带 lv（失败也回 53，必须判 code=0）。
  //    断言口径（Batch 13E 修弱断言）：基线 lv=199，旧版只断言 lv>=1 ⇒ 强化完全没生效也会绿。
  //    现在先读**强化前**的落盘 lv0 与绑金 money0，再要求回包 lv == lv0+1 且落盘绑金下降。
  const w0 = await waitWorld(env.worldPath, (snap) => !!byAcc(snap, 'test1'), 6000);
  const lv0 = Number(byAcc(w0, 'test1')?.strengLvs?.['2:0'] ?? 0);
  const money0 = Number(byAcc(w0, 'test1')?.money ?? 0);
  const b53 = c.frames.filter((f) => f.id === 53).length;
  const u53 = await c.send(53, { weidu: 2, buwei: 0, verNum: 0, playerId: role.id, type: 2, count: 1 }, { wait: 0 });
  const f53 = await c.waitCode(53, u53, 8000) ?? await waitNewFrame(c, 53, b53, 6000);
  const lv = Number(f53?.body?.list?.[0]?.lv ?? 0);
  const wS = await waitWorld(env.worldPath, (snap) => Number(byAcc(snap, 'test1')?.strengLvs?.['2:0'] ?? 0) === lv0 + 1, 8000);
  const moneyS = Number(byAcc(wS, 'test1')?.money ?? 0);
  tr.step('C2S_53 强化回 S2C_53 且部位 lv == 强化前+1（' + lv0 + '→' + lv + '）、绑金下降',
    f53?.code === 0 && lv === lv0 + 1 && moneyS < money0,
    fmtFrame(f53) + ' lv ' + lv0 + '→' + lv + ' money ' + money0 + '→' + moneyS);

  const moveOf = (body, uuid) => ((body?.uptList ?? []).find((x) => String(x.uuid) === uuid)
    ?? (body?.addList ?? []).find((x) => String(x.uuid) === uuid));
  // ② 穿戴：52 → S2C_10 位移条目命中 uuid + 存档 bag=2
  const b10 = c.frames.filter((f) => f.id === 10).length;
  await c.send(52, { uuid: 'loop10-equip', currIndexX: 4, currIndexY: 490, tarIndexX: 2, tarIndexY: 0 }, { wait: 0 });
  const f10 = await waitNewFrame(c, 10, b10, 10000, (fr) => !!moveOf(fr.body, 'loop10-equip'));
  const putOn = moveOf(f10?.body, 'loop10-equip');
  tr.step('C2S_52 穿戴回 S2C_10 位移条目命中装备（20I 起 uptList）', !!putOn,
    fmtFrame(f10) + ' 命中=' + JSON.stringify(putOn ?? null).slice(0, 120));
  const p0 = byAcc(w0, 'test1');
  const wantBag = (Number(p0?.equipUse) === 2 || Number(p0?.equipUse) === 3)
    ? Number(p0.equipUse)
    : ((p0?.items ?? []).some((i) => Number(i.bag) === 3) || !(p0?.items ?? []).some((i) => Number(i.bag) === 2) ? 3 : 2);
  const w1 = await waitWorld(env.worldPath, (snap) => String(byAcc(snap, 'test1')?.items?.find((i) => String(i.uuid) === 'loop10-equip')?.bag ?? '') === String(wantBag), 10000);
  const it1 = byAcc(w1, 'test1')?.items?.find((i) => String(i.uuid) === 'loop10-equip');
  tr.step('存档：装备进身上的装备页 bag=' + wantBag, Number(it1?.bag) === wantBag, 'bag=' + it1?.bag + ' slot=' + it1?.slot);

  // ③ 脱下：51 → S2C_10 位移条目（uptList）+ 存档 bag=4
  const b10b = c.frames.filter((f) => f.id === 10).length;
  await c.send(51, { uuid: 'loop10-equip', currIndexX: Number(it1?.bag ?? 2), currIndexY: Number(it1?.slot ?? 0) }, { wait: 0 });
  const f10b = await waitNewFrame(c, 10, b10b, 10000, (fr) => !!moveOf(fr.body, 'loop10-equip'));
  tr.step('C2S_51 脱下回 S2C_10 位移条目（20I 起 uptList）', !!f10b && !!moveOf(f10b?.body, 'loop10-equip'), fmtFrame(f10b));
  const w2 = await waitWorld(env.worldPath, (snap) => String(byAcc(snap, 'test1')?.items?.find((i) => String(i.uuid) === 'loop10-equip')?.bag ?? '') === '4', 10000);
  const it2 = byAcc(w2, 'test1')?.items?.find((i) => String(i.uuid) === 'loop10-equip');
  // 旧版只断言强化等级 >= 1（基线 199 恒成立 = 假绿）⇒ 现在钉死「仍是强化后那一级」。
  tr.step('存档：装备回到装备包 bag=4 且强化等级仍为 ' + lv,
    Number(it2?.bag) === 4 && Number(byAcc(w2, 'test1')?.strengLvs?.['2:0'] ?? 0) === lv,
    'bag=' + it2?.bag + ' lv=' + byAcc(w2, 'test1')?.strengLvs?.['2:0'] + ' 期望=' + lv
      + ' streng=' + JSON.stringify(byAcc(w2, 'test1')?.strengLvs ?? null).slice(0, 80));
  c.close();
  return tr;
}
