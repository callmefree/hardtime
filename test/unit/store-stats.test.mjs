// test/unit/store-stats.test.mjs —— P5-3 / §22.3 写盘统计（计数/字节/耗时/排队深度）
//
// 口径：默认只累计在内存里，不打印；STORE_STATS=1 才由 World 构造器挂定时器 + exit 钩子。
// 本测试直接驱动 World 的 save()/flush()/flushSync()，断言统计值而不是日志文本；
// 另有一条子进程用例证明 STORE_STATS=1 时确实输出且默认不输出。
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { spawnSync } from 'node:child_process';
import test from 'node:test';
import assert from 'node:assert/strict';

const ROOT = new URL('../../', import.meta.url);
// 本地仓库把临时件放 /workspace/.tmp（全局磁盘纪律 C）；GitHub Actions 干净 runner 没有该目录，退回系统 tmp。
const BASE = process.env.STORE_STATS_TMP || (existsSync('/workspace/.tmp') ? '/workspace/.tmp' : tmpdir());
const { World, formatStoreStats } = await import('../../server/src/core/store.ts');

function makeWorld(tag) {
  const dir = mkdtempSync(join(BASE, `store-stats-${tag}-`));
  const file = join(dir, 'world.json');
  writeFileSync(file, JSON.stringify({ version: 1, players: [] }), 'utf8');
  return { dir, file, world: new World(file) };
}

test('store-stats :: S1 save() 只累计计数与排队深度，不落盘', () => {
  const { dir, file, world } = makeWorld('count');
  try {
    const before = readFileSync(file, 'utf8');
    world.save();
    world.save();
    world.save();
    const s = world.storeStats();
    assert.equal(s.saveCount, 3, 'saveCount 应累计 3 次');
    assert.equal(s.flushCount, 0, '未 flush 前 flushCount 应为 0');
    assert.equal(s.pendingSaves, 3, '排队深度应等于未消化的 save 次数');
    assert.equal(s.maxQueueDepth, 3, 'maxQueueDepth 应记录峰值');
    assert.equal(readFileSync(file, 'utf8'), before, 'save() 不得同步写盘');
  } finally {
    world.flushSync(); // 清掉 save() 留下的 1s 定时器，避免测试进程悬挂
    rmSync(dir, { recursive: true, force: true });
  }
});

test('store-stats :: S2 flushSync() 记录字节/stringify/write/rename 耗时与 p50/p95', () => {
  const { dir, file, world } = makeWorld('sync');
  try {
    world.save();
    world.save();
    world.flushSync();
    const s = world.storeStats();
    assert.equal(s.flushCount, 1, 'flushSync 应计 1 次成功 flush');
    assert.equal(s.flushSyncCount, 1, 'flushSyncCount 应计 1 次');
    assert.equal(s.pendingSaves, 0, '成功 flush 后排队深度应清零');
    assert.equal(s.lastQueueDepth, 2, 'flush 启动时应看到 2 条排队');
    assert.ok(s.lastBytes > 0, '应记录 UTF-8 字节数');
    assert.equal(s.totalBytes, s.lastBytes, '单次写盘 totalBytes 应等于 lastBytes');
    assert.ok(s.lastStringifyMs >= 0 && s.lastWriteMs >= 0 && s.lastRenameMs >= 0, '三段耗时应非负');
    assert.ok(s.lastFlushMs >= s.lastStringifyMs, '总耗时应不小于 stringify 段');
    assert.ok(s.avgFlushMs > 0, 'avgFlushMs 应 > 0');
    assert.equal(s.p50FlushMs, s.lastFlushMs, '单样本 p50 应等于本次总耗时');
    assert.equal(s.p95FlushMs, s.lastFlushMs, '单样本 p95 应等于本次总耗时');
    assert.equal(s.maxFlushMs, s.lastFlushMs, 'max 应等于本次总耗时');
    assert.deepEqual(JSON.parse(readFileSync(file, 'utf8')), { version: 1, players: [] });
    const line = formatStoreStats(s);
    assert.match(line, /^\[STORE_STATS\] save=2 flush=1 fail=0 sync=1 pending=0 queue=2\/2 bytes=\d+\/\d+ avg=/);
    assert.equal(line.includes('\n'), false, '统计必须是一行');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('store-stats :: S3 异步 flush() 与 debounce 合并比口径', async () => {
  const { dir, file, world } = makeWorld('async');
  try {
    world.save();
    world.save();
    world.save();
    await world.flush();
    world.flushSync(); // 清掉 save() 留下的 1s 定时器，避免测试进程悬挂
    const s = world.storeStats();
    assert.equal(s.saveCount, 3, 'saveCount 应保持 3');
    assert.equal(s.flushCount, 1, '3 次 save 应合并成 1 次 flush');
    assert.equal(s.pendingSaves, 0, '异步 flush 成功后排队深度应清零');
    assert.equal(s.lastQueueDepth, 3, '应记录合并前的排队深度 3');
    assert.ok(s.totalBytes > 0, '异步写盘也应记录字节数');
    assert.ok(JSON.parse(readFileSync(file, 'utf8')).version === 1);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('store-stats :: S4 STORE_STATS=1 输出一行；默认不输出', () => {
  const dir = mkdtempSync(join(BASE, 'store-stats-env-'));
  const file = join(dir, 'world.json');
  writeFileSync(file, JSON.stringify({ version: 1, players: [] }), 'utf8');
  const storeUrl = pathToFileURL(new URL('../../server/src/core/store.ts', import.meta.url).pathname).href;
  const code = `
    const { World } = await import(${JSON.stringify(storeUrl)});
    const w = new World(${JSON.stringify(file)});
    w.save();
    w.flushSync();
    await new Promise((r) => setTimeout(r, 40));
  `;
  try {
    const on = spawnSync(process.execPath, ['--input-type=module', '-e', code], {
      cwd: ROOT.pathname,
      env: { ...process.env, STORE_STATS: '1', STORE_STATS_INTERVAL_MS: '20' },
      encoding: 'utf8',
    });
    assert.equal(on.status, 0, '子进程应正常退出：' + on.stderr);
    assert.match(on.stdout, /\[STORE_STATS\] save=1 flush=1 /, 'STORE_STATS=1 应输出统计行');
    const off = spawnSync(process.execPath, ['--input-type=module', '-e', code], {
      cwd: ROOT.pathname,
      env: { ...process.env, STORE_STATS: '' },
      encoding: 'utf8',
    });
    assert.equal(off.status, 0, '默认子进程应正常退出：' + off.stderr);
    assert.equal(off.stdout.includes('[STORE_STATS]'), false, '默认不得输出统计行');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
