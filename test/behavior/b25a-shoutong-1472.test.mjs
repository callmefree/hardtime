import './_env.mjs';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import test from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import { WebSocket } from 'ws';
import { reqType, decodeResp } from '../../server/src/core/proto.ts';

const HAS_DATA = fs.existsSync('server/data/config/ShouTongJingZhu.txt') && fs.existsSync('server/data/config/ItemData.txt');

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

test('25A/61 :: C2S_1472 未通关不可领（真实台账），1471 不显示假击杀', { skip: !HAS_DATA && 'no server/data' }, async () => {
  const tmpDir = '/workspace/.tmp/batch25a';
  fs.mkdirSync(tmpDir, { recursive: true });
  const worldFile = path.join(tmpDir, 'test-world-1472.json');
  fs.writeFileSync(worldFile, JSON.stringify({ players: [] }));

  const port = 9351;
  const proc = spawn(process.execPath, ['server/src/index.ts'], {
    env: { ...process.env, PORT: String(port), WORLD_FILE: worldFile },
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
    ws.on('message', (buf) => {
      frames.push(parseS2C(Buffer.from(buf)));
    });

    const sendReq = (msgId, body, uuid) => {
      ws.send(packC2S(msgId, body, uuid));
    };

    const waitFor = (pred, timeoutMs = 5000) => new Promise((resolve, reject) => {
      const start = Date.now();
      const iv = setInterval(() => {
        const idx = frames.findIndex(pred);
        if (idx >= 0) {
          clearInterval(iv);
          resolve(frames[idx]);
        } else if (Date.now() - start > timeoutMs) {
          clearInterval(iv);
          reject(new Error('timeout waiting for frame'));
        }
      }, 30);
    });

    // 1. 登录、创角并进入角色
    sendReq(1, { accId: 'test_25a', token: 't', svrId: '1', pid: '1' }, 1);
    const f1 = await waitFor((f) => f.msgId === 1);
    assert.equal(f1.code, 0, 'login code');
    sendReq(2, { race: 1, vocation: 1, name: '测试首通', sex: 1 }, 2);
    const f2 = await waitFor((f) => f.msgId === 2);
    assert.equal(f2.code, 0, 'create code');
    const pid = f2.body?.players?.[0]?.id;
    sendReq(3, { str: String(pid) }, 3);
    const f3 = await waitFor((f) => f.msgId === 3);
    assert.equal(f3.code, 0, 'enter code');

    // 2. batch61：新角色没有任何首通/首杀记录 ⇒ 1471 全为未达成（state/playerState=1），无队伍占位
    frames.length = 0;
    sendReq(1471, null, 9);
    await waitFor((f) => f.msgId === 1471 && f.uuid === 9);
    const list = frames.find((f) => f.msgId === 1471 && f.uuid === 9)?.body?.list ?? [];
    assert.ok(list.length >= 25, '1471 应返回配置行');
    assert.ok(list.every((r) => r.state === 1 && r.playerState === 1), '未打过不能显示已击杀');
    assert.ok(list.every((r) => (r.playerInfos ?? []).length === 0), '未达成行不塞队伍占位');

    // 3. 未达成领取应被拒且不假发奖
    frames.length = 0;
    sendReq(1472, { str: '10001' }, 10);
    const ack1 = await waitFor((f) => f.msgId === 1472 && f.uuid === 10);
    assert.notEqual(ack1.code, 0, '未通关不能领取首通奖励');
    await new Promise((r) => setTimeout(r, 300));
    assert.equal(frames.some((f) => f.msgId === 10), false, '不应发 S2C_10');
    assert.equal(frames.some((f) => f.msgId === 32), false, '不应弹 S2C_32');

    await new Promise((r) => setTimeout(r, 1200));
    const saved1 = JSON.parse(fs.readFileSync(worldFile, 'utf8'));
    const p1 = Array.isArray(saved1.players) ? saved1.players[0] : Object.values(saved1.players ?? {})[0];
    assert.equal(p1.haiWaiActive?.claimed?.['10001'], undefined, '未达成不落 claimed');
    assert.equal(p1.items.find((i) => i.tempId === 'I0020001' && Number(i.bag ?? 0) === 0), undefined, '未达成不发道具');

    ws.close();
  } finally {
    proc.kill('SIGTERM');
  }
});
