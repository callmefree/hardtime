// r383 Batch 20B 单测：非普通怪（精英/悬赏/BOSS）不得成簇。
//
// **坏样本**：本文件的断言全部来自线上真值（官服抓包 + 4 份会话并集的 instances 表）：
//   · Xy1003101@m1003(136,49) 在 instances 里 8 条（8 个不同 uid）⇒ 旧实现摆 8 只；
//   · 悬赏点在官方点位表里一行一个点位（TuiJianGuaJiData）⇒ 18A 的「一簇 5 只」若套给悬赏怪就摆 5 只。
// 任何一条回退（去掉去重 / pack 一律 5）都会让本文件变红。
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { monsterClassOf, pointCountFor, dedupeInstanceSpawns, dedupePointSpawns, isNonNormal } from '../../server/src/core/monster-class.ts';
import { expandOfficialPack } from '../../server/src/core/spawn-pack.ts';
import { expandQuestClusters } from '../../server/src/core/quest-spawn.ts';

const ROOT = resolve(import.meta.dirname, '..', '..');
const HAS_DATA = (() => {
  try { readFileSync(ROOT + '/server/data/config/MonsterData.txt'); return true; } catch { return false; }
})();
const rd = (p) => JSON.parse(readFileSync(ROOT + '/server/data/' + p, 'utf8'));

test('b20b :: 官方 mainType 分类与客户端 HeadMonster 同口径', { skip: !HAS_DATA && '需要 server/data' }, () => {
  // 10001 普通 / 10002 精英 / 10003 悬赏（西游头标）/ >=10004 BOSS
  assert.equal(monsterClassOf('Mb1003001'), 'normal');
  assert.equal(monsterClassOf('Mb1003018'), 'elite', '胡狼人头目 mainType=10002');
  assert.equal(monsterClassOf('Xy1003101'), 'bounty', '督察卡德斯 mainType=10003');
  assert.equal(isNonNormal('Xy1003101'), true);
  assert.equal(isNonNormal('Mb1003001'), false);
  assert.equal(pointCountFor('Xy1003101', 5), 1, '悬赏怪每点位恒 1 只');
  assert.equal(pointCountFor('Mb1003018', 5), 1, '精英每点位恒 1 只');
  assert.equal(pointCountFor('Mb1003001', 5), 5, '普通怪仍按 18A 一簇 5 只');
});

test('b20b :: 官方实例表同格 8 条 Xy1003101 必须合并成 1 只', { skip: !HAS_DATA && '需要 server/data' }, () => {
  const inst = rd('spawns-official.json').instances['m1003'];
  const raw = inst.filter((r) => r.tId === 'Xy1003101' && r.x === 136 && r.y === 49);
  assert.equal(raw.length, 8, '官方实例表里 (136,49) 有 8 条跨会话记录（这就是旧实现摆 8 只的来源）');
  const { kept, dropped } = dedupeInstanceSpawns(inst, 'm1003');
  const keptXy = kept.filter((r) => r.tId === 'Xy1003101' && r.x === 136 && r.y === 49);
  assert.equal(keptXy.length, 1, '去重后 (136,49) 只剩 1 只督察卡德斯');
  assert.equal(dropped.length, 86, 'm1003 全图合并掉 86 条重复观测（338 → 252）');
  // 同格不同 tid 的错配按「tid 数字段属于本图」择优
  const cross = kept.filter((r) => r.x === 41 && r.y === 63);
  assert.equal(cross.length, 1, 'm1003 (41,63) 只能站一只');
  assert.equal(cross[0].tId, 'Mb1003017', '同格抓到 Mb1005018（邻图怪）时应保留属于本图的 Mb1003017');
});

test('b20b :: 官方点位重复行必须合并（m1006 7 行）', { skip: !HAS_DATA && '需要 server/data' }, () => {
  const rows = rd('official-points.json').maps['m1006'];
  const { kept, dropped } = dedupePointSpawns(rows);
  assert.ok(dropped.length >= 7, 'm1006 点位表有 7 行同格重复，实际 ' + dropped.length);
  assert.equal(new Set(kept.map((r) => r.x + ',' + r.y)).size, kept.length, '去重后不应再有同格两行');
});

test('b20b :: 悬赏点位展开后每点 1 只，普通怪仍是 5 只', { skip: !HAS_DATA && '需要 server/data' }, () => {
  const points = [
    { tId: 'Xy1006101', x: 25, y: 9 },
    { tId: 'Mb1006004', x: 30, y: 9 },
    { tId: 'Mb1003001', x: 40, y: 9 },
  ];
  const out = expandOfficialPack(points, { pack: 5, countOf: (t) => pointCountFor(t, 5) });
  const by = (t) => out.filter((p) => p.tId === t).length;
  assert.equal(by('Xy1006101'), 1, '悬赏点只摆 1 只（旧实现 5 只 = 一群 boss）');
  assert.equal(by('Mb1006004'), 1, '精英点只摆 1 只');
  assert.equal(by('Mb1003001'), 5, '普通怪一簇 5 只不变');
  assert.equal(out.length, 7);
});

test('b20b :: 18U 任务补簇对悬赏/boss 目标只补 1 只', { skip: !HAS_DATA && '需要 server/data' }, () => {
  const clusters = [{ taskId: 'T1', tids: ['Xy1003101', 'Mb1003001'], x: 137, y: 49 }];
  const out = expandQuestClusters(clusters, { pack: 5, countOf: (t) => pointCountFor(t, 5) });
  assert.equal(out.filter((p) => p.tId === 'Xy1003101').length, 1, '任务目标是悬赏 boss 时也只补 1 只');
  assert.equal(out.filter((p) => p.tId === 'Mb1003001').length, 5);
});