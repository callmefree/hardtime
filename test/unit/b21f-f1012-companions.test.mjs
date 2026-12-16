// 21F：监狱副本（f1012）援助小伙伴 洛瑞安 / 塞勒纳斯 的回归钉。
//
// 坏样本（本批根因）：19T/19X 依据「FubenRobotData 无 S_f1012 + 监狱隐藏队友栏」判定「无参战队友」，
//   只补了小吉/绯红两张立绘；用户 20:43 提供官服录像，实证进监狱后有两名**玩家形态**友军跟随参战
//   （洛瑞安 1492/1492、塞勒纳斯 1471/1471，各带出手读条并打 boss）。本批补服务端刷出/跟随/参战/清理。
//
// 这组单测钉三件事：
//   ① 表驱动（FubenCompanionData）——名字/血量/出手间隔来自表，别的图 0 行不刷；
//   ② 决策纯函数的四条分支（归队/瞬移/出手/CD）；
//   ③ 源码接线形态（S2C_16 刷出、S2C_13 多点跟随 + S2C_19 掉队兜底、S2C_111 参战、S2C_21 清理），
//      防止后续重构把它删掉（batch46B：伙伴移动由 14 单点改 13 多点路径）。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const HAS_TABLE = existsSync(path.join(ROOT, 'server', 'data', 'config', 'FubenCompanionData.txt'));
const INDEX = path.join(ROOT, 'server', 'src', 'index.ts');

{
  const {
    companionDefsOf, spawnCompanions, companionStep, companionDir, companionPlayerPosAt,
    companionHasBasicAttack, COMPANION_ATTACK_RANGE, COMPANION_ATTACK_OBSERVED_MS,
  } = await import('../../server/src/modules/shared/fuben/companions.ts');

  test('b21f :: f1012 两名援助：洛瑞安 1654 / 塞勒纳斯 1609（表或内置兜底）', () => {
    const defs = companionDefsOf('f1012');
    assert.equal(defs.length, 2);
    assert.deepEqual(defs.map((d) => d.name), ['洛瑞安', '塞勒纳斯']);
    assert.deepEqual(defs.map((d) => d.maxHp), [1654, 1609]);
    assert.deepEqual(defs.map((d) => d.vocation), [6, 2]);
    assert.deepEqual(defs.map((d) => d.pifuId), ['PFID0036', 'PFID0003']);
    // 出手间隔取录像读条 1.61s / 1.72s 附近，且必须 > 0（否则每 tick 无限出手）
    for (const d of defs) assert.ok(d.intervalMs >= 1000 && d.intervalMs <= 2000, d.name + ' interval=' + d.intervalMs);
    assert.ok(defs.every((d) => d.attack > 0));
    assert.equal(HAS_TABLE, existsSync(path.join(ROOT, 'server', 'data', 'config', 'FubenCompanionData.txt')), '表存在性探测自洽');
    assert.equal(companionDefsOf('f1001').length, 0, '英雄副本不得刷监狱援助');
    assert.equal(companionDefsOf('m1001').length, 0, '野外图不得刷监狱援助');
  });

  test('batch48 :: 长路径按 200ms/格 插值跟随，不把终点当瞬移', () => {
    const path = { pts: [{ x: 90, y: 15 }, { x: 68, y: 36 }], at: 0 };
    const at = (ms) => companionPlayerPosAt(path, ms, { x: 68, y: 36 });
    assert.deepEqual(at(0), { x: 90, y: 15, done: false }, '起步仍在路径起点');
    const mid = at(1000); // 5 步 / 30 格
    assert.equal(mid.done, false);
    assert.ok(mid.x < 90 && mid.x > 68 && mid.y > 15 && mid.y < 36, '中段在路径上，不是终点');
    assert.deepEqual(at(6000), { x: 68, y: 36, done: true }, '走完 30 格（6s）才落终点');
  });

  test('b21f :: 刷出位置在玩家两侧 y+1（官服 f1012 (94,14) → (93,15)/(95,15)），id 带玩家后缀', () => {
    const st = spawnCompanions('p19x', companionDefsOf('f1012'), 94, 14);
    assert.equal(st.length, 2);
    assert.deepEqual(st.map((c) => [c.x, c.y]), [[93, 15], [95, 15]]);
    assert.ok(st.every((c) => c.id.endsWith('-p19x')));
    assert.deepEqual(st.map((c) => c.hp), [1654, 1609]);
  });

  test('b21f :: 跟随：按步频多步走到站位格（玩家两侧 x±1,y+1）；>24 格瞬移兜底', () => {
    const st = spawnCompanions('p1', companionDefsOf('f1012'), 20, 20);
    // 出生 (19,21)/(21,21)，玩家在 (24,20) ⇒ 站位格 (23,21)/(25,21)
    let acts = companionStep(st, { x: 24, y: 20 }, [], 1000);
    assert.equal(acts.length, 2);
    assert.ok(acts.every((a) => a.kind === 'move'));
    // batch47：不再「走到 followDistance 就停」；跟随帧 200ms 一帧、单帧最多补 2 格（站位格 23,21 / 25,21 下一帧到）
    assert.deepEqual(st.map((c) => [c.x, c.y]), [[21, 21], [23, 21]]);
    // 玩家跑到 80 格外 → warp 直接贴回玩家身侧 y+1
    st[0].x = 5; st[0].y = 5;
    acts = companionStep(st, { x: 80, y: 80 }, [], 2000);
    const warp = acts.find((a) => a.kind === 'warp');
    assert.ok(warp, '超过 COMPANION_WARP_DIST 必须瞬移');
    assert.ok(Math.hypot(warp.x - 80, warp.y - 80) <= 2);
  });

  test('b21f :: 参战：身边有活怪就出手，按 intervalMs 冷却，死怪不再打', () => {
    const st = spawnCompanions('p2', companionDefsOf('f1012'), 10, 10);
    const near = [{ id: 'M1', x: 11, y: 10, hp: 500 }];
    const first = companionStep(st, { x: 10, y: 10 }, near, 1000);
    assert.equal(first.filter((a) => a.kind === 'attack').length, 2);
    assert.deepEqual(first.filter((a) => a.kind === 'attack').map((a) => a.targetId), ['M1', 'M1']);
    // 冷却内不再出手
    const second = companionStep(st, { x: 10, y: 10 }, near, 1100);
    assert.equal(second.filter((a) => a.kind === 'attack').length, 0);
    // 冷却到点再出手
    // batch49：普攻节奏下限取官服实测最小间隔 2.2s（洛瑞安 60000001 相邻 2.2s/3.6s 交替），
    // 表内 1700ms + 1s tick 的固定 2s 比官服密 1.45 倍。
    assert.equal(COMPANION_ATTACK_OBSERVED_MS, 2200);
    assert.equal(companionStep(st, { x: 10, y: 10 }, near, 1000 + 2100).filter((a) => a.kind === 'attack').length, 0);
    const third = companionStep(st, { x: 10, y: 10 }, near, 1000 + COMPANION_ATTACK_OBSERVED_MS);
    assert.equal(third.filter((a) => a.kind === 'attack').length, 2);
    // 死亡/超距的怪不打
    const dead = [{ id: 'M2', x: 11, y: 10, hp: 0, dead: true }];
    assert.equal(companionStep(st, { x: 10, y: 10 }, dead, 9000).filter((a) => a.kind === 'attack').length, 0);
    const far = [{ id: 'M3', x: 11 + COMPANION_ATTACK_RANGE + 1, y: 10, hp: 500 }];
    assert.equal(companionStep(st, { x: 10, y: 10 }, far, 9000).filter((a) => a.kind === 'attack').length, 0);
  });

  test('batch49 :: 只有「普通攻击」主技能的伙伴出普攻（塞勒纳斯官服 400s 0 条普攻帧）', () => {
    const defs = companionDefsOf('f1012');
    const byName = Object.fromEntries(defs.map((d) => [d.name, d]));
    assert.equal(byName['洛瑞安'].skillId, '60000001');
    assert.equal(byName['塞勒纳斯'].skillId, '20004001');
    assert.equal(companionHasBasicAttack(byName['洛瑞安']), true, '洛瑞安主技能是普通攻击');
    assert.equal(companionHasBasicAttack(byName['塞勒纳斯']), false,
      '塞勒纳斯主技能是奥术风暴（官服 400s 只有 20004/20005/20007/20016/20018/20022，无普攻帧）');
  });

  test('b21f :: 朝向公式 0=上 4=下（与怪物 AI 同一口径）', () => {
    assert.equal(companionDir(10, 10, 10, 9), 0);
    assert.equal(companionDir(10, 10, 10, 11), 4);
    assert.equal(companionDir(10, 10, 11, 10), 2);
    assert.equal(companionDir(10, 10, 9, 10), 6);
  });

  test('b21f :: 源码接线：spawnForMap 刷出 16 / playerTick 13 多点跟随+111 / 换图 21 清理', () => {
    const src = readFileSync(INDEX, 'utf8');
    assert.match(src, /ctx\.send\(16, wvAroundPlayer\(views\), 0, 0\)/, 'S2C_16 刷出友军');
    assert.match(src, /ctx\.send\(21, wvIdsMsg\(list\.map/, 'S2C_21 离开副本清理');
    assert.match(src, /FUBEN COMPANION HIT/, 'S2C_111 参战扣血');
    assert.match(src, /spawnFubenCompanions\(ctx\);/, 'spawnForMap 必须补刷');
    assert.match(src, /companionTick\(ctx, now\)/, 'playerTick 必须驱动跟随/参战');
    assert.match(src, /clearFubenCompanions\(ctx, prevMap/, '换图必须清场');
    // batch46B：伙伴移动走 S2C_13 多点路径，复用 summonStepPoints；常规路径不得再发 14 单点
    assert.match(src, /ctx\.send\(13, wvMoveReq\(a\.id, mapId, pts\), 0, 0\)/, '伙伴移动必须发 S2C_13');
    assert.match(src, /const path = summonStepPoints\(a\.fromX, a\.fromY, a\.x, a\.y\)/, '伙伴移动必须复用 summonStepPoints');
    assert.match(src, /const pts = path\.length > 2 \? \[path\[0\], path\[path\.length - 1\]\] : path/, 'THING_USER 的 13 帧只取首尾两点（客户端只读 points[1]）');
    assert.match(src, /ctx\.send\(19, wvPositionResp\(a\.id, a\.x, a\.y, 0\), 0, 0\)/, 'S2C_19 掉队兜底校正');
    assert.ok(!/ctx\.send\(14, wvMoveReq\(a\.id/.test(src), '不得再对伙伴发 S2C_14 单点');
  });

  test('b21f :: 客户端通道选择：友军走 AroundPlayer（名字在 playerMsg），不是 ZhaoHuanWuData 跟随兽', (t) => {
    // client-hot/ 也不进 git：干净 checkout/CI 没有反编译源，跳过（与 20J 的渲染断言同口径）。
    if (!existsSync(path.join(ROOT, 'client-hot', 'MapManager.ts'))) {
      t.skip('需要 client-hot 反编译源');
      return;
    }
    const map = readFileSync(path.join(ROOT, 'client-hot', 'MapManager.ts'), 'utf8');
    // addUsers(S2C_16) 建 THING_USER，名字/血量取 playerMsg
    assert.ok(map.includes('addUsers(e)'), 'MapManager 必须有 addUsers');
    // addEyePets(S2C_46) 的 tId 必须能在 ZhaoHuanWuData 里查到，否则整帧 return
    assert.ok(map.includes('ZhaoHuanWuData,t.tId)'), '跟随兽通道依赖 ZhaoHuanWuData');
    const zh = readFileSync(path.join(ROOT, 'server', 'data', 'config', 'ZhaoHuanWuData.txt'), 'utf8');
    assert.ok(!zh.includes('洛瑞安') && !zh.includes('塞勒纳斯'), '洛瑞安/塞勒纳斯不在召唤物表 ⇒ 不可能走 S2C_46');
    const mon = readFileSync(path.join(ROOT, 'server', 'data', 'config', 'MonsterData.txt'), 'utf8');
    assert.ok(!mon.includes('洛瑞安') && !mon.includes('塞勒纳斯'), '也不在 MonsterData ⇒ 不可能走 S2C_17');
  });
}
