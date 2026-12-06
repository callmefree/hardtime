// L14 创角外观与血上限（r363 Batch 18D 端到端）。
//
// 断言只认客户端可见帧 + 存档：
//  ① S2C_1/S2C_2 的 players[0].piFuId = 官服 PiFuAdvenData.trueId（圣骑士 PFID00094）；
//  ② S2C_8 weidu=3 是已穿页，含 0 主手 / 5 衣服 / 10 裤子三件新兵锁甲，weidu=4 装备包为空；
//  ③ S2C_24 net_usingEquipIndex(20029)=3 与 S2C_3 currEquipUse=3 同源；
//  ④ S2C_3/S2C_11 net_maxHp：lv1=176，GM setlv 2 后 =243（官服名牌）。
// 坏样本：把 bag 改成 4 或把 piFuId 发成 PiFuData.id（PFID0033）都必须转红。
import { MpClient, sleep, fmtFrame } from '../../mp5/lib.mjs';
import { tracker, waitNewFrame, waitWorld, byAcc } from '../lib.mjs';

export const meta = {
  id: 'L14',
  title: '创角：新兵套装已穿 + 官方皮肤 + lv1/lv2 血上限 176/243',
  fixtures: ['world 副本 + seedFive（run.mjs）；本循环自建空号 loops_l14 走创角'],
};

const ACC = 'loops_l14';
const WORN = 3;
const VOC = 6;
const SKIN_RES = 'PFID00094';
const SKIN_CFG = 'PFID0033';

const attrOf = (f, key) => Number((f?.body?.attrs ?? []).find((a) => Number(a.key) === key)?.value ?? NaN);

export async function run(env) {
  const tr = tracker();
  const c = new MpClient({ port: env.port, codec: env.codec, tag: 'newbie-look' });
  await c.open();

  const f1 = await c.sendWait(1, { accId: ACC }, (f) => f.code === 0, 5000);
  tr.step('C2S_1 登录 code=0', f1 && f1.code === 0, fmtFrame(f1));
  const f2 = await c.sendWait(2, { name: '十八D新兵', race: 1, vocation: VOC, sex: 0 }, (f) => f.code === 0, 6000);
  const role = (f2?.body?.players ?? [])[0] ?? null;
  tr.step('C2S_2 创建圣骑士并回角色列表', !!role && Number(role.vocation) === VOC, 'id=' + role?.id + ' vocation=' + role?.vocation);
  if (!role) { c.close(); return tr; }

  // ① 官方皮肤：piFuId 必须是 PiFuAdvenData.trueId，不能是 PiFuData.id
  tr.step('S2C_2 piFuId = ' + SKIN_RES + '（官服 PiFuAdvenData.trueId）',
    String(role.piFuId) === SKIN_RES, 'piFuId=' + JSON.stringify(role.piFuId));
  tr.step('坏样本判据：piFuId 不是 PiFuData.id ' + SKIN_CFG, String(role.piFuId) !== SKIN_CFG, 'piFuId=' + JSON.stringify(role.piFuId));
  // r364 Batch 18K：官服 S2C_1/2 AuthPlayer.items = 已穿页按槽位展开的定长 16 数组
  // （captures/official/20261206-0015-newbie-pal：16 项，第 i 项 = 槽位 i，空槽空 ItemInfo）。
  // 客户端 HomeEnterDlg 硬编码 currEquipUse:2 后按 v[5]/v[10] 裸下标取模型 ⇒ 稀疏数组会裸上身。
  const slots = role.items ?? [];
  const slotOf = (i) => String(slots[i]?.tempId ?? '');
  tr.step('S2C_2 AuthPlayer.items = 定长 16（官服按槽位展开，不是稀疏拼接）',
    slots.length === 16, 'len=' + slots.length);
  tr.step('槽位 5/10/0 依次是 F01000022/F01000027/F01000001（与官服同形，客户端 v[5]/v[10] 取得到）',
    slotOf(5) === 'F01000022' && slotOf(10) === 'F01000027' && slotOf(0) === 'F01000001',
    'v5=' + slotOf(5) + ' v10=' + slotOf(10) + ' v0=' + slotOf(0));
  tr.step('实槽 currIndexX=3/currIndexY=槽位（客户端建 NetData 装备表用）',
    slots.filter((i) => i.tempId).every((i) => Number(i.currIndexX) === WORN && Number(i.currIndexY) === slots.indexOf(i)),
    'worn=' + slots.map((i, k) => (i.tempId ? k + ':' + i.tempId : '')).filter(Boolean).join(' '));
  tr.step('空槽是空 ItemInfo（无 tempId），不把别的装备塞进空位',
    slots.filter((i) => !i.tempId).length === 13 && slots[1] && !slots[1].tempId, 'empty=' + slots.filter((i) => !i.tempId).length);

  const pid = String(role.id);
  const f3 = await c.sendWait(3, { str: pid }, (f) => f.code === 0, 8000);
  tr.step('C2S_3 进角色 code=0', f3 && f3.code === 0, fmtFrame(f3));
  // ④ lv1 血上限 = 176（官服名牌）
  tr.step('lv1 net_maxHp(18) = 176（官服名牌）', attrOf(f3, 18) === 176, 'maxHp=' + attrOf(f3, 18));
  // LoginPlayerRes(S2C_3) 的 proto 里没有 currEquipUse（只有 AuthPlayer 与 PlayerMsg 有），
  // 所以「当前装备页」的登录侧证据只认 S2C_2 的 AuthPlayer.currEquipUse。
  tr.step('S2C_2 AuthPlayer.currEquipUse = 3（已穿页，旧实现硬编码 2）',
    Number(role.currEquipUse) === WORN, 'currEquipUse=' + role.currEquipUse);

  // ③ S2C_24 20029=3，且必须在 S2C_4 之后（r368 Batch 18Q / 18P 报告 §2：官服帧序 S2C_3 → S2C_4 → S2C_8 → S2C_11 → S2C_24）
  const f24 = await c.waitFor(24, (f) => (f.body?.attrs ?? []).some((a) => Number(a.key) === 20029), 6000);
  const ue = (f24?.body?.attrs ?? []).find((a) => Number(a.key) === 20029);
  tr.step('S2C_24 net_usingEquipIndex(20029) = 3', Number(ue?.value) === WORN, '20029=' + ue?.value);
  // 帧序：客户端 PlayerAttrChangeManager.setPlayerAttr 在 GlobalData.player（只在 S2C_4 里建）为空时整帧 return，
  // 所以 11/24 早于 4 就等价于「20029 没送达」⇒ 首次开角色面板读空页 bag2、紫短裤裸模（18P 真机 02:10）。
  // 判据锚点：11 用 100026（只有 fullCombatAttrsOf 的 34 键全量快照才带），
  // 不能用 20054 —— 坐骑那帧是 enterRole 里**故意**排在 S2C_4 之前的单帧（客户端进图前 setMount 要读它）。
  const afterLogin = (frames) => {
    const i4 = frames.findIndex((f) => f.id === 4);
    const i11 = frames.findIndex((f) => f.id === 11 && (f.body?.attrs ?? []).some((a) => Number(a.key) === 100026));
    const i24 = frames.findIndex((f) => f.id === 24 && (f.body?.attrs ?? []).some((a) => Number(a.key) === 20029));
    return { i4, i11, i24, ok: i4 >= 0 && i11 > i4 && i24 > i4 };
  };
  const seq = afterLogin(c.frames);
  tr.step('帧序：S2C_4 早于全量 S2C_11(含 100026) 与 S2C_24(含 20029)（官服口径，否则客户端整帧丢弃）',
    seq.ok, 'idx4=' + seq.i4 + ' idx11=' + seq.i11 + ' idx24=' + seq.i24);
  // 坏样本自证：把 11/24 排到 4 前面，同一条判据必须红（否则这条断言是假绿）。
  const bad = afterLogin([
    { id: 3, body: {} },
    { id: 11, body: { attrs: [{ key: 100026, value: '0.0' }] } },
    { id: 24, body: { attrs: [{ key: 20029, value: '3' }] } },
    { id: 4, body: {} },
  ]);
  tr.step('坏样本：11/24 排在 S2C_4 之前 ⇒ 帧序判据必红', bad.ok === false,
    'bad.idx4=' + bad.i4 + ' bad.idx11=' + bad.i11 + ' bad.idx24=' + bad.i24);

  // ② S2C_8 已穿页三件 + 装备包空（S2C_8 只在客户端发 C2S_8 后回，与真机 ItemManager 一致）
  const f8w = await c.sendWait(8, { it: WORN }, (f) => Number(f.body?.weidu) === WORN, 8000);
  const worn = (f8w?.body?.items ?? []).map((it) => String(it.tempId) + '@' + Number(it.currIndexY));
  tr.step('S2C_8 weidu=3 已穿页 = F01000001@0 / F01000022@5 / F01000027@10',
    worn.length === 3 && worn.includes('F01000001@0') && worn.includes('F01000022@5') && worn.includes('F01000027@10'),
    'worn=' + JSON.stringify(worn));
  const f8b = await c.sendWait(8, { it: 4 }, (f) => Number(f.body?.weidu) === 4, 8000);
  const bag4 = (f8b?.body?.items ?? []).map((it) => String(it.tempId));
  tr.step('S2C_8 weidu=4 装备包里没有 E01000001/E00000004（旧 starter kit 已删）',
    !bag4.includes('E01000001') && !bag4.includes('E00000004'), 'bag4=' + JSON.stringify(bag4));

  // ④ 升到 2 级：net_maxHp = 243（官服名牌）
  const before = c.frames.filter((f) => f.id === 11).length;
  await c.send(9, { str: 'setlv,2' }, { wait: 400 });
  const f11 = await waitNewFrame(c, 11, before, 8000, (f) => (f.body?.attrs ?? []).some((a) => Number(a.key) === 18));
  const hp2 = attrOf(f11, 18);
  tr.step('lv2 net_maxHp(18) = 243（官服名牌，旧口径是 238）', hp2 === 243, 'maxHp=' + hp2 + ' ' + fmtFrame(f11));
  tr.step('坏样本判据：lv2 不是旧口径 238', hp2 !== 238, 'maxHp=' + hp2);

  // 存档侧：装备真在 bag=3（不是只在帧里好看）
  const w = await waitWorld(env.worldPath, (snap) => (byAcc(snap, ACC)?.items ?? []).length >= 3, 6000);
  const p = byAcc(w, ACC);
  const wornSave = (p?.items ?? []).filter((it) => Number(it.bag) === WORN).map((it) => String(it.tempId));
  tr.step('存档：3 件新兵装备在 bag=3（已穿页），equipUse=3',
    wornSave.length === 3 && Number(p?.equipUse) === WORN,
    'bag3=' + JSON.stringify(wornSave) + ' equipUse=' + p?.equipUse);
  tr.step('存档：waiGuan.using[2] = ' + SKIN_CFG, String(p?.waiGuan?.using?.['2'] ?? '') === SKIN_CFG,
    'using=' + JSON.stringify(p?.waiGuan?.using ?? null));

  await sleep(200);
  c.close();
  return tr;
}