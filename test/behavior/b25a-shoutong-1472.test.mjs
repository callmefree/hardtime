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

test('25A :: C2S_1472 首通/精英首杀领取真正发奖 + S2C_10/S2C_32 + 防重领 + 落盘', { skip: !HAS_DATA && 'no server/data' }, async () => {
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

    // 2. 领取 10001（10004,10;I0020001,5;I0020005,20）
    frames.length = 0;
    sendReq(1472, { str: '10001' }, 10);
    const ack1 = await waitFor((f) => f.msgId === 1472 && f.uuid === 10);
    assert.equal(ack1.code, 0, '首次领取应成功');

    // 断言收到 S2C_10 和 S2C_32
    const s2c10 = await waitFor((f) => f.msgId === 10).catch(() => null);
    assert.ok(s2c10, '应收到 S2C_10 道具变化');
    const s2c32 = await waitFor((f) => f.msgId === 32).catch(() => null);
    assert.ok(s2c32, '应收到 S2C_32 领奖弹窗');
    const popupItems = s2c32.body?.items ?? [];
    assert.ok(popupItems.some((i) => i.tempId === '10004' && Number(i.count) === 10), 'S2C_32 应含 10004 x10');
    assert.ok(popupItems.some((i) => i.tempId === 'I0020001' && Number(i.count) === 5), 'S2C_32 应含 I0020001 x5');
    assert.ok(popupItems.some((i) => i.tempId === 'I0020005' && Number(i.count) === 20), 'S2C_32 应含 I0020005 x20');

    // 3. 断言落盘：claimed['10001'] === 1，且背包与货币增加
    await new Promise((r) => setTimeout(r, 1200));
    const saved1 = JSON.parse(fs.readFileSync(worldFile, 'utf8'));
    const p1 = Array.isArray(saved1.players) ? saved1.players[0] : Object.values(saved1.players ?? {})[0];
    assert.equal(p1.haiWaiActive?.claimed?.['10001'], 1, 'claimed 应落盘');
    assert.ok(p1.gold >= 10, 'gold 应增加至少 10');
    const it1 = p1.items.find((i) => i.tempId === 'I0020001' && Number(i.bag ?? 0) === 0);
    const it2 = p1.items.find((i) => i.tempId === 'I0020005' && Number(i.bag ?? 0) === 0);
    assert.equal(it1?.count, 5, 'I0020001 应入包 5 个');
    assert.equal(it2?.count, 20, 'I0020005 应入包 20 个');

    // 4. 重复领取被拒且不重复发奖
    const goldBefore = p1.gold;
    frames.length = 0;
    sendReq(1472, { str: '10001' }, 11);
    const ack2 = await waitFor((f) => f.msgId === 1472 && f.uuid === 11);
    assert.notEqual(ack2.code, 0, '重复领取应被拒绝');

    const saved2 = JSON.parse(fs.readFileSync(worldFile, 'utf8'));
    const p2 = Array.isArray(saved2.players) ? saved2.players[0] : Object.values(saved2.players ?? {})[0];
    assert.equal(p2.gold, goldBefore, '重复领取不应增加 gold');
    assert.equal(p2.items.find((i) => i.tempId === 'I0020001' && Number(i.bag ?? 0) === 0)?.count, 5);

    ws.close();
  } finally {
    proc.kill('SIGTERM');
  }
});
