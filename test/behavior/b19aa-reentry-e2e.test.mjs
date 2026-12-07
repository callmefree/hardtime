// 第 19AA 轮（P0）：隔离服端到端验证 —— 同图重进 + 跨图来回 3 次后，
// 站到督察卡德斯 docmd (137,49) 屏内能收到 Xy1003101 的 S2C_17，
// 且托管面板客户端 getNearEnemy 用 client-hot 真实 JS 喂帧后非 null。
import './_env.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { HAS_DATA } from './_harness.mjs';
import { loadCodec, startServer, MpClient, sleep } from '../../tools/loops/lib.mjs';

const ROOT = resolve(import.meta.dirname, '..', '..');
const HAS_CLIENT_HOT = existsSync(join(ROOT, 'client-hot/MapManager.ts'))
  && existsSync(join(ROOT, 'client-hot/ThingManager.ts'));

function extractMethod(src, name) {
  const idx = src.indexOf(name + '(');
  if (idx < 0) throw new Error('method not found: ' + name);
  const braceStart = src.indexOf('{', idx);
  let depth = 0;
  for (let i = braceStart; i < src.length; i++) {
    if (src[i] === '{') depth++;
    else if (src[i] === '}') {
      depth--;
      if (depth === 0) return src.slice(idx, i + 1);
    }
  }
  throw new Error('unclosed method: ' + name);
}

function buildClientHotHarness() {
  const mmSrc = readFileSync(join(ROOT, 'client-hot/MapManager.ts'), 'utf8');
  const tmSrc = readFileSync(join(ROOT, 'client-hot/ThingManager.ts'), 'utf8');
  const getNearEnemyCode = extractMethod(mmSrc, 'getNearEnemy');
  const getAroundThingsCode = extractMethod(tmSrc, 'getAroundThings');
  const removeAllThingCode = extractMethod(tmSrc, 'removeAllThing');

  const sandbox = {
    C: { THING_MONSTER: 102, THING_NPC: 100, THING_NONE: -1 },
    N: { THING_MONSTER: 102, THING_NPC: 100, THING_NONE: -1 },
    S: { THING_NPC: 100 },
    h: { net_pk_relation: 'pk_relation' },
    c: { ENEMY: 1, net_type: 'type', net_id: 'id' },
    d: { selfId: 'self-1' },
    A: { player: { logicX: 137, logicY: 49 }, playerData: { targetId: null } },
    T: {
      logicPos2PixesPosX: (x) => x * 60 + 30,
      logicPos2PixesPosY: (y) => y * 60 + 30,
    },
    U: { checkPass: () => true },
    n: (x, y) => ({ x, y }),
    M: { instance: null },
  };

  vm.createContext(sandbox);
  const tm = vm.runInContext(`({
    mThingArr: [],
    mThingDataMap: new Map(),
    removeThing(id) {
      this.mThingDataMap.delete(id);
      this.mThingArr = this.mThingArr.filter((x) => x.id !== id);
    },
    removeAllEffects() {},
    removeSkills() {},
    ${removeAllThingCode},
    ${getAroundThingsCode}
  })`, sandbox);
  sandbox.M.instance = tm;

  const mm = vm.runInContext(`({
    SelectEnemyDis: 400,
    ${getNearEnemyCode}
  })`, sandbox);

  const feed17 = (msgs) => {
    for (const m of msgs) {
      const id = String(m.id);
      tm.removeThing(id);
      const ent = {
        id,
        tId: String(m.tId ?? ''),
        type: 102,
        logicX: Number(m.x),
        logicY: Number(m.y),
        node: { position: { x: Number(m.x) * 60 + 30, y: Number(m.y) * 60 + 30 } },
        isDead: () => Number(m.curHp ?? 1) <= 0,
        getAttValue: (k) => (k === 'pk_relation' ? 1 : 0),
      };
      tm.mThingArr.push(ent);
      tm.mThingDataMap.set(id, {
        getNumber: (k) => (k === 'type' ? 102 : 0),
        getString: (k) => (k === 'id' ? id : ''),
      });
    }
  };

  return { tm, mm, feed17 };
}

test('b19aa :: 隔离服端到端：同图重进 + 跨图来回 3 次后收到 Xy1003101 的 S2C_17，且 client-hot getNearEnemy 非 null', {
  skip: (!HAS_DATA || !HAS_CLIENT_HOT) && '需要 server/data 与 client-hot',
  timeout: 60000,
}, async () => {
  const workDir = '/workspace/.tmp/19aa/e2e-srv';
  rmSync(workDir, { recursive: true, force: true });
  mkdirSync(workDir, { recursive: true });
  const worldFile = join(workDir, 'world.json');
  writeFileSync(worldFile, JSON.stringify({ players: [], accounts: {} }));

  const port = 19211;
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
    const f1 = await client.sendWait(1, { accId: 'acc19aa' }, () => true, 4000);
    assert.equal(f1?.code, 0, 'C2S_1 登录失败');
    const f2 = await client.sendWait(2, { name: 'test19aa', race: 1, vocation: 6, sex: 1 }, () => true, 4000);
    assert.equal(f2?.code, 0, 'C2S_2 创角失败');
    const pid = f2?.body?.players?.[0]?.id ?? f2?.body?.player?.id ?? f1?.body?.players?.[0]?.id;
    assert.ok(pid, '创角应返回角色 id');
    const f3 = await client.sendWait(3, { str: pid }, () => true, 4000);
    assert.equal(f3?.code, 0, 'C2S_3 选角失败');
    await client.send(7, {});

    const harness = buildClientHotHarness();

    const wait17After = async (startIdx, pred, ms = 5000) => {
      const deadline = Date.now() + ms;
      const collected = [];
      let cursor = startIdx;
      while (Date.now() < deadline) {
        const frames = client.frames.slice(cursor);
        cursor += frames.length;
        for (const f of frames) {
          if (f.id === 17 && f.body?.monsterMsgList?.length) {
            collected.push(...f.body.monsterMsgList);
            harness.feed17(f.body.monsterMsgList);
          }
        }
        if (pred(collected)) return collected;
        await sleep(50);
      }
      return collected;
    };

    // 1) 首次进 m1003 (137, 49)
    let cursor = client.frames.length;
    await client.send(201, { strValue: 'm1003', intValue: 137, intValue2: 49 });
    harness.tm.removeAllThing(100);
    let got = await wait17After(cursor, (arr) => arr.some((m) => m.tId === 'Xy1003101'));
    assert.ok(got.some((m) => m.tId === 'Xy1003101'), '首次进 m1003 应收到 Xy1003101');

    // 2) 同图重进 m1003 -> m1003 (137, 49)（客户端同步 removeAllThing(THING_NPC)，不发 C2S_7）
    cursor = client.frames.length;
    await client.send(201, { strValue: 'm1003', intValue: 137, intValue2: 49 });
    harness.tm.removeAllThing(100);
    assert.equal(harness.mm.getNearEnemy(), null, '清实体后喂帧前 getNearEnemy 应为 null');
    got = await wait17After(cursor, (arr) => arr.some((m) => m.tId === 'Xy1003101'));
    assert.ok(got.some((m) => m.tId === 'Xy1003101'), '同图重进后必须补发 Xy1003101');
    const nearSame = harness.mm.getNearEnemy();
    assert.ok(nearSame !== null, '同图重进喂帧后 client-hot getNearEnemy 必须非 null');

    // 3) 跨图来回 3 次：m1003 <-> m1004（客户端 1s 遮罩后 removeAllThing 并发送 C2S_7）
    for (let round = 1; round <= 3; round++) {
      await client.send(201, { strValue: 'm1004', intValue: 20, intValue2: 20 });
      harness.tm.removeAllThing();
      await client.send(7, {});
      await sleep(100);

      cursor = client.frames.length;
      await client.send(201, { strValue: 'm1003', intValue: 137, intValue2: 49 });
      // 模拟 NetClient.ts:16927 1s 遮罩期间可能已先到的 17，随后 1s 到时 removeAllThing + C2S_7
      await sleep(150);
      harness.tm.removeAllThing();
      cursor = client.frames.length;
      await client.send(7, {});
      got = await wait17After(cursor, (arr) => arr.some((m) => m.tId === 'Xy1003101'));
      assert.ok(got.some((m) => m.tId === 'Xy1003101'), `跨图第 ${round} 次回 m1003 后 C2S_7 必须补发 Xy1003101`);
    }

    const nearFinal = harness.mm.getNearEnemy();
    assert.ok(nearFinal !== null, '跨图来回 3 次后 client-hot getNearEnemy 必须非 null');
    assert.equal(nearFinal.tId, 'Xy1003101', '最近可攻击目标应为督察卡德斯 Xy1003101');
  } finally {
    client.close();
    await srv.stop();
    rmSync(workDir, { recursive: true, force: true });
  }
});
