// test/behavior/anyin.test.mjs —— 1.0.486 暗阴 NPC（2178/2179）与表内保留号（1217/1218）。
//
// 证据见 server/src/modules/misc/anyin.ts 文件头（client-486 字符 offset）。
// 本文件只驱动已注册的 handler，不起服、不写存档。
import './_env.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { HAS_DATA, makeCtx, makeDeps, makePlayer } from './_harness.mjs';

const { resolveHandler } = HAS_DATA ? await import('../../server/src/core/router.ts') : { resolveHandler: () => null };
const { registerAnyin } = HAS_DATA
  ? await import('../../server/src/modules/misc/anyin.ts')
  : { registerAnyin: () => {} };

const WORLD = { players: [], saveCalls: 0, save() { this.saveCalls++; }, byId: () => null, allPlayers: () => [] };
const { deps } = makeDeps({ world: WORLD });
if (HAS_DATA) registerAnyin(deps);

const h = (id) => resolveHandler(id);

test('2178 查询 NPC 状态：回 IntStrMsg{strValue==npcId,intValue=0}（本地无暗阴功能表，inferred）', { skip: !HAS_DATA && 'no server/data' }, () => {
  const p = makePlayer({ id: 'p-anyin-2178' });
  const { ctx, frames } = makeCtx(p);
  h(2178)({ str: 'N1009999' }, ctx, 11);
  const f = frames.find((x) => x.id === 2178);
  assert.ok(f && f.code === 0);
  assert.equal(f.body.strValue, 'N1009999');
  assert.equal(f.body.intValue, 0, '0=无功能列表（AnYinNpcDlg @2735 清空列表）');
});

test('2179 请求 BOSS：只 ack、台账 boss+1，不生成 BOSS', { skip: !HAS_DATA && 'no server/data' }, () => {
  const p = makePlayer({ id: 'p-anyin-2179' });
  const { ctx, frames } = makeCtx(p);
  h(2179)({ str: 'N1009999' }, ctx, 21);
  const f = frames.find((x) => x.id === 2179);
  assert.ok(f, '应回 2179');
  assert.equal(f.code, 0);
  assert.equal(f.body, null, '客户端 sendMsg 无回调，只 ack 空体');
  assert.equal(f.via, 'ack');
  assert.equal(p.anyin.N1009999.boss, 1);
  assert.equal(WORLD.saveCalls, 1, '记账后落盘');

  frames.length = 0;
  h(2179)({ str: 'N1009999' }, ctx, 22);
  assert.equal(p.anyin.N1009999.boss, 2);
  assert.equal(frames.find((x) => x.id === 2179).code, 0);
});

test('1217/1218 表内保留号：只 ack 0，不造业务', { skip: !HAS_DATA && 'no server/data' }, () => {
  const p = makePlayer({ id: 'p-anyin-reserved' });
  const { ctx, frames } = makeCtx(p);
  h(1217)({ str: 'x' }, ctx, 31);
  h(1218)({ str: 'x' }, ctx, 32);
  for (const id of [1217, 1218]) {
    const f = frames.find((x) => x.id === id);
    assert.ok(f, '应回 ' + id);
    assert.equal(f.code, 0);
    assert.equal(f.body, null);
    assert.equal(f.via, 'ack');
  }
});
