// Batch30D (BG-017): fwRowsOfSkill 排序 (quality,id)->(type,quality) + 过滤收口仅 skill==。
//
// 客户端证据（client-hot-486 直读）：
//  - SkillInfoDlgUI.showSkillFuwen(t)：checkSKillIsUnlock(t) && sendMsg(C2S_983,{str:t})，t=skillId(String(model.id)) 纯数字键；
//    FUWEN_STATUS_UPDATE 同样以 this.skillId 重发 983。onUpgradeFuWen()：sendMsg(C2S_985,{intValue:1,strValue:this.skillId}) 一键升级亦传数字键。
//  - FuwenItemInfoDlg 单件升级 sendMsg(C2S_985,{intValue:0,strValue:this.fuwenId})，不走 fwRowsOfSkill。
//  ⇒ 服务端 type== 分支客户端永不触发；收口为仅 r.skill===skillId 对现行客户端零影响，对误传 type 键由「回单组4条」变「空」。排序改 (type,quality) 使 8 条为两组连续块（组序为 type 字符串序，如 shushi10 先于 shushi9）。
import './_env.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { HAS_DATA, makeCtx, makeDeps, makePlayer } from './_harness.mjs';

const SKIP = HAS_DATA ? false : '缺少 server/data（配置表）';
const fuwen = HAS_DATA ? await import('../../server/src/modules/bag_equip/fuwen.ts') : null;

const loadH = HAS_DATA ? await (async () => {
  const { resolveHandler } = await import('../../server/src/core/router.ts');
  const { registerBagEquip } = await import('../../server/src/modules/bag_equip/index.ts');
  const countItem = (p, id) => (p.items ?? []).filter((x) => String(x.tempId) === String(id)).reduce((n, x) => n + (Number(x.count) || 0), 0);
  const consumeItems = (p, list) => {
    for (const c of list) {
      let need = Number(c.count) || 0;
      for (const it of p.items ?? []) {
        if (need <= 0) break;
        if (String(it.tempId) !== String(c.tempId)) continue;
        const take = Math.min(need, Number(it.count) || 0);
        it.count -= take; need -= take;
      }
      if (need > 0) return false;
    }
    p.items = (p.items ?? []).filter((x) => Number(x.count) > 0);
    return true;
  };
  const world = { players: [], auction: [], save: () => {} };
  const { deps } = makeDeps({ world, countItem, consumeItems });
  registerBagEquip(deps);
  return { h983: resolveHandler(983), h985: resolveHandler(985) };
})() : null;

function ctxFor(p) {
  const { ctx, frames } = makeCtx(p);
  ctx.maxHp = 2000; ctx.hp = 2000; ctx.maxMp = 1000; ctx.mp = 1000;
  return { ctx, frames };
}
const TODAY = (() => { const d = new Date(); return d.getFullYear() + '-' + (d.getMonth() + 1) + '-' + d.getDate(); })();
const cntOf = (p, id) => (p.items ?? []).filter((x) => String(x.tempId) === String(id)).reduce((n, x) => n + (Number(x.count) || 0), 0);
function fwPlayer(over = {}) {
  const p = makePlayer({ lv: 60, vocation: 10, items: [], ...over });
  p.fuwen = { runes: {}, free: 1, ad: 2, total: 0, today: 0, day: TODAY };
  return p;
}
// 100013 两组：影怒 shushi9 (011-014, costItem IFW100105015)、咒锁 shushi10 (021-024, costItem IFW100105025)
const EXPECT_100013 = ['IFW100105021','IFW100105022','IFW100105023','IFW100105024','IFW100105011','IFW100105012','IFW100105013','IFW100105014'];

// ---- BG-017 排序：983 下发两组连续块（协议 983）----
test('BG-017 :: 983{str:100013} 按 (type,quality) 两组连续块下发（协议 983）', { skip: SKIP }, () => {
  const p = fwPlayer();
  const { ctx, frames } = ctxFor(p);
  loadH.h983({ str: '100013' }, ctx, 983);
  const f = frames.find((x) => x.id === 983);
  assert.ok(f && f.code === 0, '983 应回成功帧，实得 ' + JSON.stringify(frames.map((x) => [x.id, x.code])));
  const ids = (f.body.list ?? []).map((x) => x.id);
  assert.equal(ids.length, 8, '100013 应下发 8 条，实得 ' + ids.length);
  assert.deepEqual(ids, EXPECT_100013, '应为两组连续块 (type 字符串序: shushi10 组在前)、组内 quality 升序，实得 ' + JSON.stringify(ids));
  assert.equal(new Set(ids).size, 8, '8 条 id 不得重复');
  assert.ok((f.body.list ?? []).every((x) => x.skillId === '100013'), '每条 skillId 应为 100013');
});

test('BG-017 :: fwRowsOfSkill(100013) 两组连续块且组内品质 1..4（纯函数）', { skip: SKIP }, () => {
  const rows = fuwen.fwRowsOfSkill('100013');
  assert.equal(rows.length, 8, '应 8 行，实得 ' + rows.length);
  assert.deepEqual(rows.map((r) => r.id), EXPECT_100013, '纯函数序与 983 同口径');
  const types = rows.map((r) => r.type);
  const runs = types.filter((t, i) => i === 0 || t !== types[i - 1]).length;
  assert.equal(runs, 2, 'type 应恰两段连续块，实得 types=' + JSON.stringify(types));
  for (const tp of new Set(types)) {
    const qs = rows.filter((r) => r.type === tp).map((r) => Number(r.quality));
    assert.deepEqual(qs, [1, 2, 3, 4], tp + ' 组内品质应升序 1..4，实得 ' + JSON.stringify(qs));
  }
});

test('BG-017 :: 另一技能 10008 同为两组连续块（排序全域口径）', { skip: SKIP }, () => {
  const rows = fuwen.fwRowsOfSkill('10008');
  assert.equal(rows.length, 8, '10008 应 8 行，实得 ' + rows.length);
  const types = rows.map((r) => r.type);
  const runs = types.filter((t, i) => i === 0 || t !== types[i - 1]).length;
  assert.equal(runs, 2, '10008 type 应两段连续，实得 ' + JSON.stringify(types));
});

// ---- BG-017 过滤收口：type 键不再命中（协议 983）----
test('BG-017 :: 983{str:shushi9} 收口后回空（code=-1、空 list）（协议 983）', { skip: SKIP }, () => {
  const p = fwPlayer();
  const { ctx, frames } = ctxFor(p);
  loadH.h983({ str: 'shushi9' }, ctx, 983);
  const f = frames.find((x) => x.id === 983);
  assert.ok(f, '983 应有回帧');
  assert.equal(f.code, -1, 'type 键收口后应回 code=-1 隐藏整块，实得 code=' + f.code + ' list=' + JSON.stringify(f.body?.list));
  assert.equal((f.body?.list ?? []).length, 0, 'type 键应空 list');
  assert.deepEqual(fuwen.fwRowsOfSkill('shushi9'), [], '纯函数对 type 键应空');
  assert.deepEqual(fuwen.fwRowsOfSkill('no-such-skill'), [], '未知键仍空（护栏）');
});

// ---- BG-017 一键升级不回归：all=true 以 skillId 仍升两组已激活符文（协议 985）----
function fwPlayerUp() {
  const p = fwPlayer({ items: [
    { uuid: 'u-m1', tempId: 'IFW100105015', count: 500, bag: 9, slot: 0 },
    { uuid: 'u-m2', tempId: 'IFW100105025', count: 500, bag: 9, slot: 1 },
  ] });
  p.fuwen.runes = { IFW100105011: { lv: 1, jieji: 0, qi: 0 }, IFW100105021: { lv: 1, jieji: 0, qi: 0 } };
  return p;
}
test('BG-017护栏 :: 985 一键(intValue=1,strValue=100013) 两组已激活符文均升级（协议 985）', { skip: SKIP }, () => {
  const p = fwPlayerUp();
  const before1 = cntOf(p, 'IFW100105015');
  const before2 = cntOf(p, 'IFW100105025');
  const r = fuwen.fwUpgrade(p, '100013', true, (id) => cntOf(p, id));
  assert.ok(r.ok, '一键升级应成功，实得 ' + JSON.stringify(r));
  assert.ok((p.fuwen.runes.IFW100105011.lv ?? 0) > 1, '影怒 q1 应升级，实得 lv=' + p.fuwen.runes.IFW100105011.lv);
  assert.ok((p.fuwen.runes.IFW100105021.lv ?? 0) > 1, '咒锁 q1 应升级，实得 lv=' + p.fuwen.runes.IFW100105021.lv);
  assert.ok(r.costs && r.costs.length >= 2, '两组材料都应扣除（costs>=2 项），实得 ' + JSON.stringify(r.costs));
  // handler 路径：扣包 + 回帧
  const p2 = fwPlayerUp();
  const { ctx, frames } = ctxFor(p2);
  loadH.h985({ intValue: 1, strValue: '100013' }, ctx, 985);
  const f = frames.find((x) => x.id === 985 && x.code === 0);
  assert.ok(f, '985 handler 一键应回成功帧，实得 ' + JSON.stringify(frames.map((x) => [x.id, x.code])));
  assert.ok((p2.fuwen.runes.IFW100105011.lv ?? 0) > 1 && (p2.fuwen.runes.IFW100105021.lv ?? 0) > 1, 'handler 路径两组均应升级');
  assert.ok(cntOf(p2, 'IFW100105015') < 500 && cntOf(p2, 'IFW100105025') < 500, 'handler 应扣两组材料：m1=' + cntOf(p2, 'IFW100105015') + ' m2=' + cntOf(p2, 'IFW100105025') + '（before ' + before1 + '/' + before2 + '）');
});

test('BG-017 :: 985 一键以 type 键收口后失败（协议 985）', { skip: SKIP }, () => {
  const p = fwPlayerUp();
  const r = fuwen.fwUpgrade(p, 'shushi9', true, (id) => cntOf(p, id));
  assert.equal(r.ok, false, 'type 键一键应无目标失败（收口），实得 ok=true lv=' + JSON.stringify(p.fuwen.runes));
  assert.equal(p.fuwen.runes.IFW100105011.lv, 1, '失败不得改等级');
});

test('BG-017护栏 :: 985 单件(intValue=0,strValue=fuwenId) 不回归（协议 985）', { skip: SKIP }, () => {
  const p = fwPlayerUp();
  const { ctx, frames } = ctxFor(p);
  loadH.h985({ intValue: 0, strValue: 'IFW100105011' }, ctx, 985);
  const f = frames.find((x) => x.id === 985 && x.code === 0);
  assert.ok(f, '单件升级应回成功帧，实得 ' + JSON.stringify(frames.map((x) => [x.id, x.code, x.body])));
  assert.equal(f.body.id, 'IFW100105011', '回包应为该符文');
  assert.equal(p.fuwen.runes.IFW100105011.lv, 2, '单件升 1 级 lv=2，实得 ' + p.fuwen.runes.IFW100105011.lv);
  assert.equal(p.fuwen.runes.IFW100105021.lv, 1, '另一组不得被连带升级');
});

test('BG-017护栏 :: 983 已激活行排序变化不改状态字段（协议 983）', { skip: SKIP }, () => {
  const p = fwPlayerUp();
  p.fuwen.runes.IFW100105011.qi = 1;
  const payload = fuwen.fwListPayload(p, '100013', (id) => cntOf(p, id));
  assert.equal(payload.list.length, 8, '应 8 条');
  const byId = Object.fromEntries(payload.list.map((x) => [x.id, x]));
  assert.equal(byId.IFW100105011.lv, 1, '已激活行 lv 保留');
  assert.equal(byId.IFW100105011.qiYong, 1, '启用态保留');
  assert.ok(byId.IFW100105011.status >= 2, '已激活 status>=2，实得 ' + byId.IFW100105011.status);
  assert.equal(byId.IFW100105012.lv, 0, '未激活行 lv0');
  assert.equal(byId.IFW100105012.qiYong, 0, '未激活行 qiYong0');
});
