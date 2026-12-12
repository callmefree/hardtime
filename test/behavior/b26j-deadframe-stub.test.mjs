// test/behavior/b26j-deadframe-stub.test.mjs — Batch 26J: TC-024(1149/1906/201/2079)+TC-025(1120/1121/941)
// 取证：client-hot-486 全量扫描——C2S_1149/S2C_1149 无发送/无监听点（仅 MessageProto 枚举+resp 登记）；
//   C2S_1906 只由 KaoRouBattleView.onFinish 发送取结算（S2C_1906 才开 KaoRouResultDlg）；
//   2079 由 ShenQiManager.dealMsg_2079 消费（整表替换 _shenqiCoreData），2082 只 append 新行；
//   1120 由 GuildBattleItem.onShowDate 消费（currentPhase 未被读，进度条 (e+1)/4，上限 4 段）；
//   1121 由 GuildPKServerDlg 读 serverInfo 逐行 match(/s(\d+)/) 显示服名；
//   941 由 HuanjingManager.updateHuanJingModel(type, floor) 消费：floor=t.one/three/five，
//   先 getHuanjingFirstClearReward(type,floor+1) 兜底 (type,floor)；RedPointManager 死红点判 boxTime-svrCurTime<=0。
//   官服抓包（captures/official/*/frames-decoded.jsonl 解码 DreamPanelInfo）：未通关 one/three/five=0、boxTime=-1、offlineTime=0。
import './_env.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { HAS_DATA, makeCtx, makeDeps, makePlayer, makeWorld } from './_harness.mjs';
if (!HAS_DATA) { test('b26j skip', { skip: 'need data' }, () => {}); } else {
  const { resolveHandler, hasHandler, registerHandler } = await import('../../server/src/core/router.ts');
  const { registerCombatScene } = await import('../../server/src/modules/combat_scene/index.ts');
  const { registerMisc } = await import('../../server/src/modules/misc/index.ts');
  const { registerBagEquip } = await import('../../server/src/modules/bag_equip/index.ts');
  const { registerGuildHandlers } = await import('../../server/src/modules/guild/index.ts');
  const { registerGm } = await import('../../server/src/modules/gm/index.ts');
  const { gwDatePayload, gwServerPayload, GW_SIGN, GW_BATTLE, GW_TRUCE } = await import('../../server/src/modules/guild/guildwar.ts');
  const { dreamPanelPayload } = await import('../../server/src/modules/gm/mainmanager.ts');
  const kaorou = await import('../../server/src/modules/misc/kaorou.ts');
  let saves = 0;
  const world = makeWorld({ save: () => { saves += 1; } });
  const { deps } = makeDeps({ world, isHot: () => true,
    countItem: (p, t) => (p?.items ?? []).filter((i) => i.tempId === t).reduce((s, i) => s + (i.count ?? 1), 0),
    consumeItems: (p, reqs) => { for (const r of reqs) { const have = (p.items ?? []).filter((i) => i.tempId === r.tempId).reduce((s, i) => s + (i.count ?? 1), 0); if (have < r.count) return false; } for (const r of reqs) { let need = r.count; for (let i = (p.items ?? []).length - 1; i >= 0 && need > 0; i--) { const it = p.items[i]; if (it.tempId !== r.tempId) continue; const take = Math.min(need, it.count ?? 1); it.count = (it.count ?? 1) - take; need -= take; if (it.count <= 0) p.items.splice(i, 1); } } return true; },
  });
  registerCombatScene(deps); registerMisc(deps); registerBagEquip(deps); registerGuildHandlers(deps); registerGm(deps);
  const SRC = (p) => readFileSync(new URL('../../' + p, import.meta.url), 'utf8');

  test('TC-024 1149 dead frame: no handler registered', () => {
    assert.equal(hasHandler(1149), false, '1149 客户端从不发送（MessageProto 仅枚举+resp登记），handler 是死帧');
    assert.equal(resolveHandler(1149), undefined);
  });
  test('TC-024 1906 query has no write side-effect on logs', () => {
    const att = makePlayer({ id: 'p-b26j-kr', lv: 20 });
    att.kaorou = { logs: [] };
    const r = kaorou.krChallenge(att, { team: [], id: '', yingdiId: '', type: 0 }, [att], false);
    assert.equal(r.ok, true);
    const viewer = makePlayer({ id: 'p-b26j-kr2', lv: 20 });
    viewer.kaorou = { logs: ['krlg-keep'] };
    const got = kaorou.krFightPayload(viewer, r.logId);
    assert.ok(got && got.id === r.logId, '回放载荷可取（1910/1918 逻辑记录可达）');
    assert.deepEqual(viewer.kaorou.logs, ['krlg-keep'], '1906/1918 只读查询不得写当前玩家 s.logs（挑战落账只发生在 krChallenge）');
    const got2 = kaorou.krFightPayload(viewer, 'krlg-nope');
    assert.equal(got2, null);
    assert.deepEqual(viewer.kaorou.logs, ['krlg-keep']);
    // handler 层：1906 也不得借存档掩盖写副作用
    const { ctx, frames } = makeCtx(viewer);
    resolveHandler(1906)({ str: r.logId }, ctx, 602);
    assert.ok(frames.some((f) => f.id === 1906 && f.code === 0));
    assert.deepEqual(viewer.kaorou.logs, ['krlg-keep']);
  });
  test('TC-024 201 coord 0/-1/NaN semantics in enterMapAt source', () => {
    const src = SRC('server/src/index.ts');
    assert.ok(src.includes('Number.isFinite(x) && x >= 0'), '0 坐标必须合法（旧 x>0 把 0 误判默认图点）');
    assert.ok(src.includes('Number.isFinite(y) && y >= 0'), '0 坐标必须合法');
    assert.ok(!src.includes('Number.isFinite(x) && x > 0'), '不得残留 x>0 误判');
  });
  test('TC-024 2079 single-frame per handler (2074/2075/2081/2087/2073)', () => {
    const p = makePlayer({ id: 'p-b26j-sq', lv: 51, vocation: 1, money: 500000, gold: 500000 });
    p.shenqiCore = { 'core-a': 1, 'core-b': 1 }; p.shenqiCoreTemp = { 'core-a': '1000121', 'core-b': '1000221' }; p.shenqiCoreLock = {}; p.shenqiCoreEquip = {};
    p.items = [{ tempId: 'I0030118', count: 100 }];
    const { ctx, frames } = makeCtx(p);
    const h2074 = resolveHandler(2074);
    assert.ok(h2074, '2074 handler 存在');
    h2074({ intValue: 1, strValue: '1001' }, ctx, 701);
    assert.ok(frames.some((f) => f.id === 2074 && f.code === 0), '2074 合成须成功（材料 I0030118×100 按 ShenqiHeChengData 1001 行）');
    assert.ok(frames.some((f) => f.id === 2082 && f.code === 0), '2082 新核心展示帧须存在');
    const n79 = frames.filter((f) => f.id === 2079).length;
    assert.equal(n79, 1, '合成后核心表至多推一帧 2079（2082 单行追加不算重复）');
  });
  test('TC-025 1120 spans sign/battle/truce with 4 segments', () => {
    const b = gwDatePayload();
    assert.equal(b.guildWarDateInfo.length, 4, 'GuildBattleItem 进度条分母 4，onGetDate 按数组长度出文案');
    const phases = b.guildWarDateInfo.map((x) => x.activityPhase);
    assert.deepEqual(phases, [GW_SIGN, GW_BATTLE, GW_TRUCE, GW_SIGN], '一轮周期三段 + 下一轮报名段');
    const dates = b.guildWarDateInfo.map((x) => Number(x.activityDate));
    assert.ok(dates.every((d, i) => i === 0 || d > dates[i - 1]), '日期严格递增');
    assert.ok(b.currentDate >= dates[0] && b.currentDate < dates[3], 'currentDate 落在当前周期内（过去窗已由周期锚点吸收）');
    assert.ok([GW_SIGN, GW_BATTLE, GW_TRUCE].includes(b.currentPhase), 'currentPhase 必须是真实相位而非恒报名');
  });
  test('TC-025 1120 boundary continuity across cycle', () => {
    const b = gwDatePayload();
    const cur = b.guildWarDateInfo.findIndex((x, i, a) => Number(b.currentDate) >= Number(x.activityDate) && (i === a.length - 1 || Number(b.currentDate) < Number(a[i + 1].activityDate)));
    assert.ok(cur >= 0, 'findPhaseIndex 必须命中一段（客户端返回 t.length 时 o.active 全灭但不崩，仍须落在窗内）');
    void cur;
  });
  test('TC-025 1121 local server only', () => {
    const b = gwServerPayload();
    assert.deepEqual(b.serverInfo.map((s) => s.serverId), ['s1'], '本服口径只报本服（与 1122 serverId 恒空一致），假跨服 s2/s3 不再误导选服面板');
  });
  test('TC-025 941 fresh player matches official zero-progress frame', () => {
    const p = makePlayer({ id: 'p-b26j-hj', lv: 10 });
    const d = dreamPanelPayload(p);
    assert.equal(d.one, 0); assert.equal(d.three, 0); assert.equal(d.five, 0);
    assert.equal(d.boxTime, -1, '官服未解锁宝箱 boxTime=-1（红点 boxTime-svrCurTime<=0 恒亮? 否：-1<=0 点亮可领才对，旧未来毫秒使红点恒灭）');
    assert.equal(Number(d.offlineTime), 0);
    assert.equal(d.boxStatus, 0);
    assert.ok(d.items.length >= 1 && d.profitPreview.length >= 1);
  });
  test('TC-025 941 handler passes ctx.player', () => {
    const src = SRC('server/src/modules/gm/index.ts');
    assert.ok(src.includes('dreamPanelPayload(ctx.player)'), '941 handler 必须按玩家下发真实通关层');
    const p = makePlayer({ id: 'p-b26j-hj2', lv: 10 });
    const { ctx, frames } = makeCtx(p);
    resolveHandler(941)(null, ctx, 801);
    const f = frames.find((x) => x.id === 941);
    assert.ok(f && f.code === 0);
    assert.equal(f.body.one, 0);
  });
}
