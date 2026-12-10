import assert from 'node:assert/strict';
import test from 'node:test';
import { tbDonate, tbDonateType, tbPanelPayload } from '../server/src/modules/fuben_room/tuanben.ts';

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
