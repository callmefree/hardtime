// test/unit/login-batch.test.mjs —— 登录批 72/482/1336/1867 的帧序列/发送时机回归。
//
// 基线 test/fixtures/login-batch-baseline.json 是在 P5-5 服务化之前，从 index.ts 的
// scheduleLoginBatch 原文抽出、用同一组假 payload 录制的；服务化后必须逐帧一致
// （msgId / body / code / uuid / delay）。
import fs, { existsSync } from 'node:fs';
import test from 'node:test';
import assert from 'node:assert/strict';

// CI 干净树没有 server/data（gitignored）；loginbatch 的依赖模块在 import 期会读配置表。
// 与 test/behavior 的口径一致：无数据时整组 skip，本地/验收树照常跑。
const HAS_DATA = existsSync(new URL('../../server/data/config', import.meta.url));
const { registerLoginBatch, loginBatch } = HAS_DATA
  ? await import('../../server/src/modules/shared/auth/loginbatch.ts')
  : { registerLoginBatch: () => {}, loginBatch: null };

const baseline = JSON.parse(fs.readFileSync(new URL('../fixtures/login-batch-baseline.json', import.meta.url), 'utf8'));

function makeApi(overrides = {}) {
  return {
    // 20N：登录批的 482 要读同服共享台账（world.embassy()），这里给空档（0 级 0 贡献）。
    world: { allPlayers: () => [{ id: 'p1' }, { id: 'p2' }], embassy: () => ({}) },
    STREN_WEIDUS: [1, 2, 3, 4, 5, 6, 7],
    countItem: () => 0,
    rcLoginLedger: () => ({ slots: {}, tbcSlots: {} }),
    ensureVocationSkills: () => {},
    pushProgressTasks: () => {},
    pushSkills: () => {},
    pushMaoXian: () => {},
    pushTimeGift: () => {},
    pushXbTrain: () => {},
    scheduleVersionInfo: () => {},
    scheduleGuaJiInfo: () => {},
    armGuaJiStop: () => {},
    joinScene: () => null,
    spawnForMap: () => {},
    startPlayerTick: () => {},
    autoAcceptMainlineTasks: () => {},
    strengthVerPayload: (p) => ({ marker: '72', id: p.id }),
    dgMingWangList: (p) => ({ marker: '482', id: p.id }),
    hgGiftPayload: (ty, now, force, p) => ({ marker: '1336', ty, now, force, id: p.id }),
    rkTabList: (p, players) => ({ marker: '1867', id: p.id, n: players.length }),
    ...overrides,
  };
}

function makeCtx() {
  const frames = [];
  const ctx = {
    player: { id: 'p1', lv: 10, vocation: 1, strengLvs: {}, items: [] },
    loginBatchDone: new Set(),
    loginBatchGiftType: new Set(),
    pendingBatch: [],
    send: (id, body, code, uuid) => frames.push({ id, body, code, uuid }),
    log: () => {},
  };
  return { ctx, frames };
}

function runWithFakeTimers(fn) {
  const realSetTimeout = globalThis.setTimeout;
  const realClearTimeout = globalThis.clearTimeout;
  const realNow = Date.now;
  const timers = [];
  let seq = 0;
  globalThis.setTimeout = (cb, ms) => {
    const id = ++seq;
    timers.push({ id, cb, ms });
    return id;
  };
  globalThis.clearTimeout = (id) => {
    const i = timers.findIndex((t) => t.id === id);
    if (i >= 0) timers.splice(i, 1);
  };
  Date.now = () => baseline.fixedNow;
  try {
    return fn(timers);
  } finally {
    globalThis.setTimeout = realSetTimeout;
    globalThis.clearTimeout = realClearTimeout;
    Date.now = realNow;
  }
}

function fireAll(timers, frames) {
  const order = [...timers].sort((a, b) => a.ms - b.ms || a.id - b.id);
  for (const t of order) {
    const before = frames.length;
    t.cb();
    for (let i = before; i < frames.length; i++) frames[i].delay = t.ms;
  }
  return frames;
}

if (HAS_DATA) registerLoginBatch(makeApi());

test('login-batch :: 基线帧序列逐字节一致（72/482/1336x2/1867 + 1200/1400/1800/1800ms）', { skip: !HAS_DATA && 'no server/data' }, () => {
  const { ctx, frames } = makeCtx();
  runWithFakeTimers((timers) => {
    loginBatch.scheduleLoginBatch(ctx);
    assert.equal(timers.length, 4, '应排定 4 个定时器');
    assert.deepEqual(timers.map((t) => t.ms), [1200, 1400, 1800, 1800], '发送时机不得变化');
    fireAll(timers, frames);
  });
  assert.deepEqual(frames, baseline.frames, '登录批帧序列与改前基线必须一致');
});

test('login-batch :: 请求已覆盖的号/type 在批内跳过（72/1336 type1/1867）', { skip: !HAS_DATA && 'no server/data' }, () => {
  const { ctx, frames } = makeCtx();
  runWithFakeTimers((timers) => {
    loginBatch.scheduleLoginBatch(ctx);
    ctx.loginBatchDone.add(72);
    ctx.loginBatchDone.add(1867);
    ctx.loginBatchGiftType.add(1);
    fireAll(timers, frames);
  });
  assert.deepEqual(frames.map((f) => f.id), [482, 1336], '只补推未覆盖的 482 与 1336 type2');
  assert.equal(frames[1].body.ty, 2, '1336 只发未请求过的 type=2');
});

test('login-batch :: 无 player 时不排任何定时器', { skip: !HAS_DATA && 'no server/data' }, () => {
  const { ctx } = makeCtx();
  ctx.player = null;
  runWithFakeTimers((timers) => {
    loginBatch.scheduleLoginBatch(ctx);
    assert.equal(timers.length, 0);
  });
});

test('login-batch :: 重新排批会先清掉上一轮 pendingBatch', { skip: !HAS_DATA && 'no server/data' }, () => {
  const { ctx } = makeCtx();
  runWithFakeTimers((timers) => {
    loginBatch.scheduleLoginBatch(ctx);
    assert.equal(ctx.pendingBatch.length, 4);
    const first = [...ctx.pendingBatch];
    loginBatch.scheduleLoginBatch(ctx);
    assert.equal(timers.length, 4, '旧 4 个定时器应被 clearTimeout 清掉');
    assert.ok(first.every((id) => !timers.some((t) => t.id === id)), 'pendingBatch 必须是新一轮的 4 个');
  });
});
