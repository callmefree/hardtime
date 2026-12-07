// r383 Batch 20B 端到端（隔离服）：督察卡德斯 Xy1003101 在 m1003 只能有 1 只；
// 悬赏面板「前往」的空 transferId C2S_210 必须真的把玩家送到 boss 点。
//
// 真机现场（v01 日志 /tmp/v01-0112.log，CST 01:00 段）：
//   `OFFICIAL SPAWNS m1003 n=338` → instances 表里 Xy1003101@136,49 有 8 条跨会话记录 ⇒ 一格 8 只；
//   `TRANSFER 210 skip empty transferId map=m1003 boss=Xy1003101` ×15 ⇒ 悬赏「前往」点了没反应。
// 回退旧代码时：① Xy1003101 会收到 8 个不同 id ② 210 之后没有任何 S2C_201 ⇒ 本文件两条断言都红。
import './_env.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { HAS_DATA } from './_harness.mjs';
import { monsterClassOf } from '../../server/src/core/monster-class.ts';
import { loadCodec, startServer, MpClient, sleep } from '../../tools/loops/lib.mjs';
import net from 'node:net';

/** 从 start 起找一个没人监听的端口（并行跑测时避免 EADDRINUSE 假红）。 */
async function freePort(start) {
  for (let p = start; p < start + 40; p++) {
    const busy = await new Promise((res) => {
      const s = net.connect(p, '127.0.0.1');
      s.once('connect', () => { s.destroy(); res(true); });
      s.once('error', () => res(false));
    });
    if (!busy) return p;
  }
  throw new Error('no free port from ' + start);
}

test('b20b :: 隔离服端到端：Xy1003101 同格只 1 只 + 悬赏「前往」(210 空 transferId) 真的传送', {
  skip: !HAS_DATA && '需要 server/data',
  timeout: 90000,
}, async () => {
  const workDir = '/workspace/.tmp/20b/e2e-srv';
  rmSync(workDir, { recursive: true, force: true });
  mkdirSync(workDir, { recursive: true });
  const worldFile = join(workDir, 'world.json');
  writeFileSync(worldFile, JSON.stringify({ players: [], accounts: {} }));

  // 端口不能写死：并行会话/worktree 同时跑 npm test 时会撞 EADDRINUSE（本批实测 19220 被占）。
  const port = await freePort(19220);
  const codec = loadCodec();
  const srv = await startServer({
    port,
    worldFile,
    trafficLog: join(workDir, 'traffic.jsonl'),
    logFile: join(workDir, 'server.log'),
  });
  const client = new MpClient({ port, codec });

  try {
    await client.open();
    assert.equal(client.openError, null, 'WS 连接失败: ' + client.openError);
    const f1 = await client.sendWait(1, { accId: 'acc20b' }, () => true, 4000);
    assert.equal(f1?.code, 0, 'C2S_1 登录失败');
    const f2 = await client.sendWait(2, { name: 'test20b', race: 1, vocation: 6, sex: 1 }, () => true, 4000);
    assert.equal(f2?.code, 0, 'C2S_2 创角失败');
    const pid = f2?.body?.players?.[0]?.id ?? f2?.body?.player?.id ?? f1?.body?.players?.[0]?.id;
    assert.ok(pid, '创角应返回角色 id');
    const f3 = await client.sendWait(3, { str: pid }, () => true, 4000);
    assert.equal(f3?.code, 0, 'C2S_3 选角失败');
    await client.send(7, {});
    await sleep(200);

    // ——— ① 进 m1003 督察卡德斯旁边，收全 S2C_17 ———
    const cursor = client.frames.length;
    await client.send(201, { strValue: 'm1003', intValue: 137, intValue2: 49 });
    const seen = new Map();      // id -> {tId,x,y}
    const deadline = Date.now() + 6000;
    while (Date.now() < deadline) {
      for (const f of client.frames.slice(cursor)) {
        if (f.id !== 17) continue;
        for (const m of f.body?.monsterMsgList ?? []) {
          if (!seen.has(String(m.id))) seen.set(String(m.id), { tId: String(m.tId), x: Number(m.x), y: Number(m.y) });
        }
      }
      if ([...seen.values()].some((v) => v.tId === 'Xy1003101')) break;
      await sleep(100);
    }
    const xy = [...seen.entries()].filter(([, v]) => v.tId === 'Xy1003101');
    assert.equal(xy.length, 1, 'Xy1003101 必须只推 1 个实体（旧实现 8 个：' + JSON.stringify(xy.map(([id, v]) => id + '@' + v.x + ',' + v.y)) + '）');
    assert.equal(xy[0][1].x, 136, '督察卡德斯官方点位 x');
    assert.equal(xy[0][1].y, 49, '督察卡德斯官方点位 y');

    // 所有非普通怪：同一格不得出现 2 个实体
    const cell = new Map();
    for (const [id, v] of seen) {
      const k = v.tId + '@' + v.x + ',' + v.y;
      if (!cell.has(k)) cell.set(k, []);
      cell.get(k).push(id);
    }
    const dup = [...cell.entries()]
      .filter(([, ids]) => ids.length > 1)
      .filter(([k]) => monsterClassOf(k.split('@')[0]) !== 'normal');
    assert.equal(dup.length, 0, '非普通怪不得同格多只: ' + JSON.stringify(dup.slice(0, 5)));

    // ——— ② 悬赏面板「前往」：C2S_210 {transferId:'', bossId:'Xy1003101'} ———
    const before = client.frames.length;
    await client.send(210, { currMapId: 'm1003', transferId: '', bossId: 'Xy1003101' });
    let moved = null;
    const dl2 = Date.now() + 4000;
    while (Date.now() < dl2) {
      moved = client.frames.slice(before).find((f) => f.id === 201);
      if (moved) break;
      await sleep(60);
    }
    assert.ok(moved, 'C2S_210 空 transferId + bossId 必须回 S2C_201（旧实现只 ack、什么都不发）');
    assert.equal(String(moved.body?.mapId ?? ''), 'm1003', 'boss 所在图');
    assert.equal(Number(moved.body?.x), 136, 'S2C_201 应落在 MonsterData.referPoints 的 x');
    assert.equal(Number(moved.body?.y), 49, 'S2C_201 应落在 MonsterData.referPoints 的 y');
  } finally {
    client.close();
    await srv.stop();
    rmSync(workDir, { recursive: true, force: true });
  }
});