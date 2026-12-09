import fs from 'node:fs';
import test from 'node:test';
import assert from 'node:assert/strict';
import protobuf from 'protobufjs';

const HAS_DATA = fs.existsSync('proto/hot/gamepb.proto') && fs.existsSync('server/data/config/moxiZhanChangConstData.txt');

test('Batch 22D: login initialization pushes S2C_197 and S2C_1504 with exact official hex', { skip: !HAS_DATA && '需要 proto/hot/gamepb.proto 与 server/data' }, async () => {
  const { loginBatch, registerLoginBatch } = await import('../server/src/modules/shared/auth/loginbatch.ts');
  const root = await protobuf.load('proto/hot/gamepb.proto');
  const IntMsg = root.lookupType('IntMsg');
  const Int3Msg = root.lookupType('Int3Msg');

  const noop = () => {};
  const api = {
    pushPlayerStyle: noop,
    autoAcceptMainlineTasks: noop,
    pushProgressTasks: noop,
    pushSkills: noop,
    pushMaoXian: noop,
    pushTimeGift: noop,
    pushXbTrain: noop,
    jhzPayload: () => ({}),
    loginPushes: () => [],
    zgVisible: () => 0,
    fwStateOf: () => ({ runes: {} }),
    fwRow: () => null,
    fwInfoOf: () => ({}),
    countItem: () => 0,
    zlPayload: () => ({}),
    zlLoginCardsj: () => [],
    xtInitPayload: () => ({}),
    scLoginRows: () => [],
    apShouChongLogin: () => ({ ok: false }),
    wgAllPayloads: () => [],
    spTalentSet: () => [],
    taskCountOf: () => 0,
    mxConfigRows: () => [],
    mxBuLuoConfigRows: () => [],
    mxSnapshotPayload: () => [],
    tgLoginPayloads: () => ({}),
    xbLoginPayloads: () => ({}),
    hgLoginPayload: () => null,
    rcLoginLedger: () => ({}),
    rcPayData: () => [],
    world: { embassy: () => null, allPlayers: () => [] },
  };
  const proxyApi = new Proxy(api, {
    get(target, prop) {
      if (prop in target) return target[prop];
      return () => ({});
    }
  });
  registerLoginBatch(proxyApi);

  const sent = [];
  const player = {
    id: 'test-b22d-1',
    name: 'TestB22D',
    lv: 1,
    exp: 0,
    gold: 0,
    diamond: 0,
    job: 1,
    sex: 1,
    mapId: '1001',
    x: 10,
    y: 10,
    bag: [],
    equips: {},
    tasks: [],
    acceptable: [],
    doneTasks: [],
    boxes: {},
  };
  const ctx = {
    player,
    send(id, body, code = 0, uuid = 0) {
      sent.push({ id, body, code, uuid });
    },
    push(id, body, code = 0, uuid = 0) {
      sent.push({ id, body, code, uuid });
    },
    log() {},
  };

  loginBatch.pushExtend(ctx, player);

  const f1504 = sent.find((m) => m.id === 1504);
  assert.ok(f1504, 'S2C_1504 should be sent during login batch');
  assert.deepEqual(f1504.body, { it: 0 });
  const hex1504 = Buffer.from(IntMsg.encode(IntMsg.create(f1504.body)).finish()).toString('hex');
  assert.equal(hex1504, '0800', 'S2C_1504 hex must match official 0800');

  await new Promise((r) => setTimeout(r, 1600));
  const f197 = sent.find((m) => m.id === 197);
  assert.ok(f197, 'S2C_197 should be sent during login batch');
  assert.deepEqual(f197.body, { it1: 0, it2: 0, it3: 1 });
  const hex197 = Buffer.from(Int3Msg.encode(Int3Msg.create(f197.body)).finish()).toString('hex');
  assert.equal(hex197, '080010001801', 'S2C_197 hex must match official 080010001801');
});
