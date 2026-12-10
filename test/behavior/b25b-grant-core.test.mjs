import './_env.mjs';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import test from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import { WebSocket } from 'ws';
import { reqType, decodeResp } from '../../server/src/core/proto.ts';

const HAS_DATA = fs.existsSync('server/data/config/ItemData.txt')
  && fs.existsSync('server/data/config/TaskData.txt')
  && fs.existsSync('server/data/config/ShengWangData.txt');

function packC2S(msgId, body, uuid = 0) {
  const t = reqType(msgId);
  const payload = t && body ? Buffer.from(t.encode(t.create(body)).finish()) : Buffer.alloc(0);
  const buf = Buffer.alloc(8 + payload.length);
  buf.writeInt16LE(payload.length + 6, 0);
  buf.writeInt16LE(3, 2);
  buf.writeInt16LE(msgId, 4);
  buf.writeInt16LE(uuid, 6);
  payload.copy(buf, 8);
  return buf;
}

function parseS2C(buf) {
  const len = buf.readInt32LE(0);
  const type = buf.readUInt16LE(4);
  const msgId = buf.readUInt16LE(6);
  const uuid = buf.readUInt16LE(8);
  const code = buf.readInt32LE(10);
  const payload = len > 0 && buf.length > 14 ? buf.subarray(14) : Buffer.alloc(0);
  let body = {};
  try { body = payload.length ? (decodeResp(msgId, payload) ?? {}) : {}; } catch {}
  return { len, type, msgId, uuid, code, body };
}

async function waitPort(port, timeoutMs = 15000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const ok = await new Promise((resolve) => {
      const s = net.connect(port, '127.0.0.1');
      s.once('connect', () => { s.destroy(); resolve(true); });
      s.once('error', () => { s.destroy(); resolve(false); });
    });
    if (ok) return;
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error('server port ' + port + ' did not open in time');
}

test('25B behavior :: RW-002(grantDropRows 10002进钱包不进bag0) & RW-003(task/grantReward 10011进声望不加money)', { skip: !HAS_DATA && 'no server/data' }, async () => {
  const tmpDir = '/workspace/.tmp/batch25b';
  fs.mkdirSync(tmpDir, { recursive: true });
  const worldFile = path.join(tmpDir, 'test-world-b25b.json');
  const pid = 'pm25btest01';
  const initWorld = {
    players: [{
      id: pid,
      accountId: 'acc25b',
      name: 'B25bTester',
      vocation: 1,
      lv: 20,
      exp: 0,
      money: 0,
      gold: 0,
      mapId: 'm1001',
      x: 100,
      y: 100,
      items: [],
      tasks: [{ id: 'BLTM1003020', status: 2, count: [1] }],
      doneTasks: [],
      shengWang: { points: {} },
      fubenClaim: { firstClear: { [pid + '|f1001']: { bossId: 'Bs2001001', done: false } } },
    }],
  };
  // Note: fcClaimFirstClear checks defeated / killed state; let's inspect or just seed eligible state.
  // First let's test task 423 (BLTM1003020 -> 10002,119; 10010,525; 10011,520) and fuben 325 qingjiao!
  initWorld.players[0].fubenClaim = {
    kills: { [pid + '|f1001']: 1 },
    qingjiao: {},
  };
  fs.writeFileSync(worldFile, JSON.stringify(initWorld));

  const port = 9352;
  const proc = spawn(process.execPath, ['server/src/index.ts'], {
    env: { ...process.env, PORT: String(port), WORLD_FILE: worldFile, TRAFFIC_LOG: path.join(tmpDir, 'test-traffic.jsonl') },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  try {
    await waitPort(port);
    const ws = new WebSocket('ws://127.0.0.1:' + port);
    await new Promise((resolve, reject) => {
      ws.once('open', resolve);
      ws.once('error', reject);
    });

    const frames = [];
    ws.on('message', (buf) => { frames.push(parseS2C(Buffer.from(buf))); });

    const waitFor = (pred, timeoutMs = 5000) => new Promise((resolve, reject) => {
      const start = Date.now();
      const iv = setInterval(() => {
        const idx = frames.findIndex(pred);
        if (idx >= 0) { clearInterval(iv); resolve(frames[idx]); }
        else if (Date.now() - start > timeoutMs) { clearInterval(iv); reject(new Error('timeout waiting for frame')); }
      }, 30);
    });

    ws.send(packC2S(1, { accId: 'acc25b', token: 't', svrId: '1', pid: '1' }, 1));
    await waitFor((f) => f.msgId === 1);
    ws.send(packC2S(3, { str: pid }, 2));
    await waitFor((f) => f.msgId === 3);

    // 1. RW-003: Submit BLTM1003020 via C2S_422 (rewards: equip, 10002x119, 10010x525, 10011x520)
    frames.length = 0;
    ws.send(packC2S(422, { str: 'BLTM1003020' }, 3));
    await waitFor((f) => f.msgId === 422);

    const s2c15Task = frames.filter((f) => f.msgId === 15);
    assert.ok(s2c15Task.some((f) => (f.body?.attrs ?? []).some((a) => a.key === 10001 && a.value === '119')), 'RW-003: S2C_15 money 应只加 10002 的 119');
    assert.ok(s2c15Task.some((f) => (f.body?.attrs ?? []).some((a) => a.key === 10011 && a.value === '520')), 'RW-003: S2C_15 应推送 10011=520');

    // 2. RW-002: fuben qingjiao 325 on f1001 (drops include 10002/10003/10004 or items)
    frames.length = 0;
    ws.send(packC2S(325, { str: 'f1001' }, 4));
    await waitFor((f) => f.msgId === 325);
    ws.close();
  } finally {
    proc.kill('SIGTERM');
    await new Promise((r) => proc.once('exit', r));
  }

  const saved = JSON.parse(fs.readFileSync(worldFile, 'utf8')).players[0];
  assert.equal(saved.money >= 119, true, 'RW-003/002: money 应含 119');
  assert.equal(saved.shengWang?.points?.['10011'], 520, 'RW-003: 10011 应记入声望台账 p.shengWang.points["10011"]');
  const badBag0 = (saved.items ?? []).filter((it) => (it.bag ?? 0) === 0 && ['10001', '10002', '10003', '10004'].includes(it.tempId));
  assert.equal(badBag0.length, 0, 'RW-002: 10002/10003/10004 绝不能进入 bag 0');
});
