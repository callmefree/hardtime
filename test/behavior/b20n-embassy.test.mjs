// test/behavior/b20n-embassy.test.mjs —— 20N 大使馆名望（星辉城大使）「可以无限点」回归钉。
//
// 现场（v01，2026-12-08 09:28 UTC+8）：玩家「白菜」连点 C2S_481 ×116，服务端日志 116 行全 ok=1；
// 存档 dashiguan['0'] = {lv:116, domate:2047860}（116 次＝116 级），客户端「下一级: 2047860 / 62916」仍然可点。
// 旧实现三处根因：① dgDomate 用玩家等级×100 凭空造名望；② 481 不看 type/ItemId，捐献不扣道具；
// ③ 升级成功把 need **加上去**（domate + need）⇒ 每升一级又刚好够下一级，自给自足无限升。
// 口径（证据见 server/src/modules/activity/dashiguan.ts 头注释）：
//   · type=0 捐献：扣 1 个 DaShiGuanItemData 贡献道具，+contribution，不动等级；
//   · type=1 升级：domate >= 当前 lv 行 need(MaoXianShengWangData) 才升，并**扣掉**该 need；lv 上限 300；
//   · 冒险团声望同服共享（world.embassy）；英雄名望角色级（p.dashiguanHero）。
//
// 坏样本（退回 r384 旧代码，本文件必红）：用例 1/2/3/4 分别命中「白升一级 / 捐献不扣道具 / 加分 / 无共享台账」。
// 干净树（CI 无 server/data）：整组 skip。
import './_env.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { HAS_DATA, makeCtx, makeDeps, makePlayer, makeWorld } from './_harness.mjs';

if (!HAS_DATA) {
  test('b20n :: 行为测试（干净树跳过）', { skip: '需要 server/data/config/*.txt' }, () => {});
} else {
  const { resolveHandler } = await import('../../server/src/core/router.ts');
  const { registerActivity } = await import('../../server/src/modules/activity/index.ts');
  const dg = await import('../../server/src/modules/activity/dashiguan.ts');

  /** 世界夹具：world.embassy() 是**同服共享**台账的活引用；byId 走真实玩家数组。 */
  function makeEmbassyWorld(players = []) {
    const embassy = {};
    const world = makeWorld({ embassy: () => embassy, byId: (id) => players.find((p) => String(p.id) === String(id)) ?? null });
    return { world, embassy, players };
  }

  /** 真实扣道具（与 index.ts consumeItems 同口径：按 tempId 跨背包维度扣，任一项不足整体失败）。 */
  function consumeItems(p, need) {
    for (const n of need) {
      const have = p.items.filter((i) => i.tempId === n.tempId).reduce((s, i) => s + (i.count || 0), 0);
      if (have < n.count) return false;
    }
    for (const n of need) {
      let left = n.count;
      for (const it of p.items) {
        if (it.tempId !== n.tempId || left <= 0) continue;
        const take = Math.min(it.count, left);
        it.count -= take;
        left -= take;
      }
      p.items = p.items.filter((i) => i.count > 0);
    }
    return true;
  }

  const { deps } = makeDeps({ consumeItems, pushItemStock: () => {}, dailyPush: () => 0 });
  registerActivity(deps);
  const h481 = resolveHandler(481);
  const h482 = resolveHandler(482);
  assert.equal(typeof h481, 'function', '481 必须已注册');
  assert.equal(typeof h482, 'function', '482 必须已注册');

  /** 把模块侧 world（register 时按引用注入 deps.world）重新绑定到用例自己的共享台账/玩家表。 */
  function bindWorld(embassy, players) {
    Object.assign(deps.world, {
      embassy: () => embassy,
      byId: (id) => players.find((x) => String(x.id) === String(id)) ?? null,
    });
  }

  /** 跑一次 481，返回最后一帧 481。 */
  function run481(p, body, uuid) {
    const { ctx, frames } = makeCtx(p);
    h481(body, ctx, uuid);
    return { frame: frames.filter((f) => f.id === 481).pop(), frames };
  }

  // ── 1. 空贡献度点升级：必须拒绝，且不涨等级（旧码：dgDomate 造 600，直接升到 lv1） ──────────────
  test('b20n :: 481 空贡献度不能升级（旧码白升一级）', () => {
    const { embassy, players } = makeEmbassyWorld();
    const p = makePlayer({ id: 'pmb20n1', vocation: 2, lv: 60, dashiguan: { '0': { lv: 116, domate: 2047860 } } });
    players.push(p);
    embassy['0'] = { lv: 0, domate: 0 };
    bindWorld(embassy, players);
    const { frame } = run481(p, { id: '1', type: 1, ItemId: null, verNum: 0 }, 1);
    assert.ok(frame, '必须有 481 回帧');
    assert.notEqual(frame.code, 0, '贡献度 0 < need(2)：必须 code!=0');
    assert.equal(embassy['0'].lv, 0, '等级不能涨（旧码：domate 由玩家等级伪造 ⇒ 直接 lv1）');
    assert.equal(embassy['0'].domate, 0, '贡献度不能被伪造成 lv*100');
    assert.equal(p.dashiguan['0'].lv, 116, '旧的角色级 dashiguan 不再被 481 读写（存档保持原值，未清理）');
  });

  // ── 2. 捐献：扣 1 个道具、只加贡献度、不升级 ────────────────────────────────────────────────
  test('b20n :: 481 type=0 捐献扣道具 +contribution 且不升级（旧码当升级处理）', () => {
    const { embassy, players } = makeEmbassyWorld();
    const p = makePlayer({ id: 'pmb20n2', vocation: 2, lv: 60, items: [{ uuid: 'u1', tempId: 'I0100001', count: 1 }] });
    players.push(p);
    bindWorld(embassy, players);
    const { frame } = run481(p, { id: '1', type: 0, ItemId: 'I0100001', verNum: 0 }, 2);
    assert.ok(frame, '必须有 481 回帧');
    assert.equal(frame.code, 0, '合法贡献道具必须受理');
    assert.equal(embassy['0'].domate, 1, 'I0100001 贡献度 1（DaShiGuanItemData）');
    assert.equal(embassy['0'].lv, 0, '捐献不升级');
    assert.equal(p.items.filter((i) => i.tempId === 'I0100001').length, 0, '道具必须被扣掉 1 个');
    assert.equal(frame.body.domate, 1, '回包 domate = 共享台账新值');
  });

  // ── 3. 经验口径：门槛取 MaoXianShengWangData 当前行 need（lv116=62916），且升级是扣不是加 ─────────
  test('b20n :: 481 门槛用 MaoXian 表（lv116=62916 而非 DaShiGuan 44940）且升级扣减', () => {
    assert.equal(dg.dgNeedAt(2, '1', 16), 1400, 'lv16 need=1400（截图 62916 是 lv116）');
    assert.equal(dg.dgNeedAt(2, '1', 116), 62916, 'lv116 need=62916 = 用户截图「下一级 /62916」');
    assert.equal(dg.dgNeedAt(3, '1', 0), 16000, '英雄名望 tab1 用 HeroShengWangData（lv0=16000）');

    const { embassy, players } = makeEmbassyWorld();
    const p = makePlayer({ id: 'pmb20n3', lv: 60, vocation: 2 });
    players.push(p);
    bindWorld(embassy, players);
    embassy['0'] = { lv: 116, domate: 62915 };
    let { frame } = run481(p, { id: '1', type: 1, ItemId: null, verNum: 0 }, 3);
    assert.notEqual(frame.code, 0, '62915 < 62916 必须拒绝（旧码用 44940 会放行）');
    assert.equal(embassy['0'].lv, 116, '被拒绝时等级不变');
    embassy['0'] = { lv: 116, domate: 62916 };
    ({ frame } = run481(p, { id: '1', type: 1, ItemId: null, verNum: 0 }, 4));
    assert.equal(frame.code, 0, '刚好 62916 必须升级');
    assert.equal(embassy['0'].lv, 117, '升到 117');
    assert.equal(embassy['0'].domate, 0, '升级**扣掉** 62916（旧码 domate+need = 125832）');
    assert.equal(frame.body.domate, 0, '回包 domate=0');
  });

  // ── 4. 同服共享：A 捐献、B 升级（B 自己没有台账也能升） ──────────────────────────────────────
  test('b20n :: 冒险团声望同服共享（A 捐 2、B 升级成功，且不写各自 p.dashiguan）', () => {
    const { embassy, players } = makeEmbassyWorld();
    const a = makePlayer({ id: 'pmb20n4a', vocation: 2, lv: 60, items: [{ uuid: 'ua', tempId: 'I0100002', count: 1 }] });
    const b = makePlayer({ id: 'pmb20n4b', vocation: 3, lv: 60 });
    players.push(a, b);
    bindWorld(embassy, players);
    const { ctx: cta, frames: fa } = makeCtx(a);
    h481({ id: '1', type: 0, ItemId: 'I0100002', verNum: 0 }, cta, 5);
    assert.equal(fa.filter((f) => f.id === 481).pop().code, 0, 'A 捐献成功');
    assert.equal(embassy['0'].domate, 2, 'I0100002 contribution=2');
    const { ctx: ctb, frames: fb } = makeCtx(b);
    h481({ id: '1', type: 1, ItemId: null, verNum: 0 }, ctb, 6);
    assert.equal(fb.filter((f) => f.id === 481).pop().code, 0, 'B 用同一份共享贡献度升级成功（旧码按角色各算）');
    assert.equal(embassy['0'].lv, 1, '共享等级 +1');
    assert.equal(embassy['0'].domate, 0, '扣掉 need(2)');
    assert.equal(a.dashiguan, undefined, '不再往角色存档写 481 台账');
    assert.equal(b.dashiguan, undefined, '同上');
  });

  // ── 5. 482 形状对齐官服样本 + 英雄名望角色级 ───────────────────────────────────────────────
  test('b20n :: 482 type2 行对齐官服（playerId 空/vocation 0），type3 用角色级 dashiguanHero', () => {
    // 官服 captures/official/20261123-1902：{id:'1',lv:2,domate:0,playerId:'',vocation:0,type:2,typeLv:2}
    const p = makePlayer({ id: 'pmb20n5', vocation: 4, lv: 60, dashiguanHero: { '0': { lv: 5, domate: 7 } } });
    const shared = { '0': { lv: 2, domate: 0 }, '1': { lv: 0, domate: 0 } };
    const list = dg.dgMingWangList(p, shared).mingwang;
    assert.equal(list.length, 4, '两份 id × (type3/type2)');
    const self1 = list.find((r) => r.type === 2 && r.id === '1');
    const hero1 = list.find((r) => r.type === 3 && r.id === '1');
    assert.deepEqual([self1.playerId, self1.vocation, self1.lv, self1.domate], ['', 0, 2, 0], 'type2 = 官服形状 + 共享值');
    assert.deepEqual([hero1.playerId, hero1.vocation, hero1.lv, hero1.domate], ['pmb20n5', 4, 5, 7], 'type3 = 本人角色级英雄名望');
    assert.equal(list[0].type, 3, '顺序：type3 两行在前（官服一致）');
  });

  // ── 6. 边界：满级 300 / 非法使馆 id ────────────────────────────────────────────────────────
  test('b20n :: 满级与非法档位拒绝', () => {
    assert.equal(dg.dgUpgrade({ lv: 300, domate: 1e9 }, 0, '1', 2).reason, 'max', 'lv300 满级');
    assert.equal(dg.dgUpgrade({ lv: 0, domate: 1e9 }, 0, '9', 2).reason, 'bad', '表里没有 id9');
    assert.equal(dg.dgUpgrade({ lv: 0, domate: 1 }, 0, '1', 2).reason, 'need', '贡献度不足');
    assert.equal(dg.dgMaxLv(2, '1'), 300, '上限 300（MaoXian 表 0..300）');
  });
}