// r369 Batch 19E（P0）：进食链路回归钉（19D 两个根因）。
//
// 背景（/workspace/.tmp/19d/report.md）：v01 4 分 27 秒里 C2S_6 1167 次、实际扣物品 1163 次，
//   且 1163/1163 全是 `hp=313/313`（服务端 ctx.maxHp 从头到尾是登录时的 lv3 上限），
//   官服同场景 272 请求 / 272 回执（136 code=0 + 136 code=10000）。两个根因：
//   ① 任务奖励升级只 pushAttrs(net_maxHp=460/486)，服务端 ctx.maxHp 仍 313 ⇒ 客户端血量百分比
//      恒 68%/64% < ConstantData.jinshiBloodPercent(0.8) ⇒ 自动进食条件永久为真；
//   ② C2S_6 从不回 S2C_6 ⇒ 客户端 ItemManager.sendUseItem 的 `0==e && setCd(...)` 永不执行
//      ⇒ useCDPars(5500ms) 冷却从不武装 ⇒ 可以每秒吃 19 个。
//
// 本文件钉四件事：
//   ① 任务奖励升级后 ctx.maxHp/hp 与存档 p.hp 三处同源（坏样本：退回「只 pushAttrs」⇒ 必红）；
//   ② C2S_6 必回 S2C_6（成功 code=0 且帧 uuid 原样回显）；
//   ③ useCDPars 冷却内重复使用回 code=10000 且**不扣物品**，冷却过后恢复可用；
//   ④ 纯函数 itemUseCdLeftMs 的口径（只有 useCDPars>0 的道具才有 CD，与客户端同一判据）。
import './_env.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { HAS_DATA, makeCtx, makeDeps, makePlayer } from './_harness.mjs';
import { itemUseCdLeftMs, itemUseCdMs, ITEM_USE_CD_CODE } from '../../server/src/core/itemcd.ts';
import { statsOf, maxHpOf } from '../../server/src/core/progress.ts';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (p) => readFileSync(path.join(ROOT, p), 'utf8');

const { resolveHandler } = HAS_DATA ? await import('../../server/src/core/router.ts') : { resolveHandler: () => null };
const { registerTask } = HAS_DATA ? await import('../../server/src/modules/task/index.ts') : { registerTask: () => {} };
const { registerBagEquip } = HAS_DATA ? await import('../../server/src/modules/bag_equip/index.ts') : { registerBagEquip: () => {} };
const { getTask } = HAS_DATA ? await import('../../server/src/modules/shared/task/tasks.ts') : { getTask: () => undefined };

const sink = { saves: 0 };
const world = { players: [], save: () => { sink.saves += 1; } };
const { deps } = makeDeps({ world });
if (HAS_DATA) { registerTask(deps); registerBagEquip(deps); }
const handler422 = HAS_DATA ? resolveHandler(422) : null;
const handler6 = HAS_DATA ? resolveHandler(6) : null;

test('b19d :: 纯函数口径 —— 只有 useCDPars>0 才有 CD（与客户端 sendUseItem 同判据）', () => {
  assert.equal(itemUseCdMs({ useCDPars: 5500 }), 5500, '硬肉干 = 5500ms');
  assert.equal(itemUseCdMs({ useCDPars: 0 }), 0, 'useCDPars=0 ⇒ 无 CD（客户端也不登记）');
  assert.equal(itemUseCdMs(null), 0, '无定义 ⇒ 无 CD');
  const now = 1_700_000_000_000;
  assert.equal(itemUseCdLeftMs({ useCDPars: 5500 }, now - 1000, now), 4500, '用过后 1s ⇒ 还剩 4.5s');
  assert.equal(itemUseCdLeftMs({ useCDPars: 5500 }, now - 5500, now), 0, '整好到点 ⇒ 可用');
  assert.equal(itemUseCdLeftMs({ useCDPars: 5500 }, undefined, now), 0, '从没用过 ⇒ 可用');
  assert.equal(ITEM_USE_CD_CODE, 10000, '官服拒绝码 = 10000');
});

test('b19d :: 任务奖励升级后 ctx.maxHp/hp 与存档 p.hp 同源（旧实现只推 net_maxHp ⇒ 必红）', { skip: !HAS_DATA && 'no server/data' }, () => {
  assert.equal(typeof handler422, 'function', 'C2S_422 未注册');
  const def = getTask('TM1001009');
  assert.ok(def, 'TaskData 缺 TM1001009（19D 现场 02:38:03 那次升级用的就是它，exp+150）');
  // 19D 现场：lv3（maxHp 313）交 TM1001009，+150 exp 升到 lv4（maxHp 386）。
  const p = makePlayer({
    lv: 3, exp: 100, hp: 313, mp: 1000,
    tasks: [{ id: 'TM1001009', status: 2, count: [3] }], doneTasks: [],
  });
  const { ctx } = makeCtx(p);
  // batch40：无 vocation 夹具按占位职业基数走 maxHpOf（不再用纯等级 statsOf 当玩家上限）
  ctx.maxHp = maxHpOf(p);
  ctx.hp = ctx.maxHp;
  ctx.maxMp = statsOf(3).maxMp;
  ctx.mp = ctx.maxMp;
  const oldMax = ctx.maxHp;
  handler422({ str: 'TM1001009' }, ctx, 11);
  assert.ok(p.lv >= 4, 'exp 100+150 必须跨过 lv3 的 maxExp(220)，实际 lv=' + p.lv);
  const expect = maxHpOf(p);
  assert.notEqual(expect, oldMax, 'lv4 上限必须与 lv3 不同（否则这条断言失去意义）');
  assert.equal(ctx.maxHp, expect, 'ctx.maxHp 必须跟着等级走（19D 根因：停在 313）');
  assert.equal(ctx.hp, expect, '升级回满血');
  assert.equal(p.hp, expect, '存档 hp 必须与上限同源（否则重登又落回 <80% 触发连吃）');
  assert.equal(ctx.maxMp, statsOf(p.lv).maxMp, 'ctx.maxMp 同步');
  assert.equal(p.mp, ctx.mp, '存档 mp 同步');
});

test('b19d :: C2S_6 必回 S2C_6 code=0；5.5s 内重复使用回 10000 且不扣物品', { skip: !HAS_DATA && 'no server/data' }, () => {
  assert.equal(typeof handler6, 'function', 'C2S_6 未注册');
  const p = makePlayer({ lv: 60, items: [{ uuid: 'u-food', tempId: 'I0050001', count: 3, bag: 5, slot: 0 }] });
  const { ctx, frames } = makeCtx(p);
  ctx.maxHp = 486; ctx.hp = 100; ctx.maxMp = 1000; ctx.mp = 1000;
  handler6({ tid: 'I0050001', count: 1, uuid: 'u-food' }, ctx, 21);
  const first = frames.filter((f) => f.id === 6);
  assert.equal(first.length, 1, '成功使用必须回一帧 S2C_6（旧实现 0 帧 ⇒ 客户端冷却永不武装）');
  assert.equal(first[0].code, 0, '成功码 = 0');
  assert.equal(first[0].uuid, 21, '帧 uuid 原样回显（客户端 sendMsgCallBack 靠它配对）');
  assert.equal(first[0].body, null, 'S2C_6 是空载荷帧（官服抓包 len=0）');
  assert.equal(p.items[0].count, 2, '成功使用扣 1 个');
  assert.ok(ctx.hp > 100, '食物回血生效（hp 100 -> ' + ctx.hp + '）');

  // 同一毫秒再吃一次：冷却内 ⇒ code=10000，物品数量不变（19D 的 1163 连吃就死在这一条）。
  handler6({ tid: 'I0050001', count: 1, uuid: 'u-food' }, ctx, 22);
  const second = frames.filter((f) => f.id === 6);
  assert.equal(second.length, 2, '拒绝也要回一帧 S2C_6');
  assert.equal(second[1].code, ITEM_USE_CD_CODE, '冷却内 code=10000（官服 136 次拒绝同码）');
  assert.equal(second[1].uuid, 22, '拒绝帧同样回显本次 uuid');
  assert.equal(p.items[0].count, 2, '冷却内**不扣物品**');

  // 把上次使用时刻往前推 6s（> 5500ms）⇒ 恢复可用。
  ctx.itemUseAt.set('I0050001', Date.now() - 6000);
  handler6({ tid: 'I0050001', count: 1, uuid: 'u-food' }, ctx, 23);
  const third = frames.filter((f) => f.id === 6);
  assert.equal(third.length, 3);
  assert.equal(third[2].code, 0, '冷却过后恢复 code=0');
  assert.equal(p.items[0].count, 1, '再次扣物品');
});

test('b19d :: 源码守卫 —— 升级路径必须走 applyLevelCaps（五处同源）', () => {
  const progress = read('server/src/core/progress.ts');
  assert.ok(progress.includes('export function applyLevelCaps'), 'progress.ts 必须导出 applyLevelCaps');
  const taskSrc = read('server/src/modules/task/index.ts');
  assert.ok(taskSrc.includes('applyLevelCaps(ctx, p, r)'), '任务奖励升级必须同步 ctx 血蓝上限（19D 根因）');
  const combat = read('server/src/modules/combat_scene/index.ts');
  assert.ok(combat.includes('applyLevelCaps(qc, qp, qr)'), '击杀升级路径同源');
  assert.ok(combat.includes('applyLevelCaps(qc, qp, r)'), '副本结算升级路径同源');
  assert.ok(read('server/src/modules/fuben_room/index.ts').includes('applyLevelCaps(ctx, p, r)'), '扫荡升级路径同源');
  const bag = read('server/src/modules/bag_equip/index.ts');
  assert.ok(bag.includes('ackCode(ctx, 6, 0, msgUuid)'), '成功使用必须回 S2C_6 code=0');
  assert.ok(bag.includes('ackCode(ctx, 6, ITEM_USE_CD_CODE, msgUuid)'), '冷却拒绝必须回 S2C_6 code=10000');
});
