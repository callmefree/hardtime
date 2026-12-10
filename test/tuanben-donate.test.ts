import assert from 'node:assert/strict';
import test from 'node:test';
import {
  tbDonate,
  tbDonateType,
  tbEnsureAccountShared,
  tbPanelPayload,
  tbSyncAccountShared,
  tbWindow,
} from '../server/src/modules/fuben_room/tuanben.ts';

test('tbDonate routes 11006 to type 1 and 11007 to type 2', () => {
  assert.equal(tbDonateType('11006'), 1);
  assert.equal(tbDonateType('11007'), 2);

  const p: any = { id: 'p1', name: 'test', level: 60 };
  const r1 = tbDonate(p, '11006', 10);
  assert.equal(r1.ok, true);
  assert.equal(r1.type, 1);
  assert.equal(r1.it2, 10);

  const r2 = tbDonate(p, '11007', 20);
  assert.equal(r2.ok, true);
  assert.equal(r2.type, 2);
  assert.equal(r2.it2, 100);

  const p1 = tbPanelPayload(p, 1);
  const p2 = tbPanelPayload(p, 2);
  assert.equal(p1.jinduValue, 10);
  assert.equal(p2.jinduValue, 100);
});

test('account sharing: B donating first does not overwrite A progress, and sign/tasks stay per-character', () => {
  const anchor = tbWindow().start;
  const roleA: any = {
    id: 'roleA',
    accountId: 'acc1',
    name: '奈何桥',
    tuanben: {
      anchor,
      sign: ['s1'],
      signAward: ['sa1'],
      jindu: { '1': 0, '2': 16000 },
      received: { '1': 26, '2': 1 },
      tasks: { '101': 1 },
      cost: { '11007': 3200 },
    },
  };
  const roleB: any = {
    id: 'roleB',
    accountId: 'acc1',
    name: '夜雨飘雪',
    tuanben: {
      anchor,
      sign: [],
      signAward: [],
      jindu: { '1': 0, '2': 0 },
      received: { '1': 0, '2': 0 },
      tasks: {},
      cost: {},
    },
  };
  const peers = [roleA, roleB];

  // B 先捐 10 个 11007（+50）
  tbEnsureAccountShared(roleB, peers);
  const res = tbDonate(roleB, '11007', 10);
  assert.equal(res.ok, true);
  assert.equal(res.it2, 16050);
  tbSyncAccountShared(roleB, peers);

  // A 的进度合并后为 16050，未被 B 冲掉
  assert.equal(roleA.tuanben.jindu['2'], 16050);
  assert.equal(roleA.tuanben.received['1'], 26);
  assert.equal(roleA.tuanben.cost['11007'], 3210);

  // 签到与任务仍按角色独立
  assert.deepEqual(roleA.tuanben.sign, ['s1']);
  assert.deepEqual(roleA.tuanben.tasks, { '101': 1 });
  assert.deepEqual(roleB.tuanben.sign, []);
  assert.deepEqual(roleB.tuanben.tasks, {});
});
