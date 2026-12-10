import fs from 'node:fs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { grantKindOf } from '../../server/src/core/grant.ts';
import { sfGrantKind } from '../../server/src/modules/shared/activity/springfest.ts';

const HAS_DATA = fs.existsSync('server/data/config/ItemData.txt') && fs.existsSync('server/data/config/ShengWangData.txt');

test('25B unit :: grantKindOf 统一分流口径', { skip: !HAS_DATA && 'no server/data' }, () => {
  assert.equal(grantKindOf('10001'), 'money');
  assert.equal(grantKindOf('10002'), 'money');
  assert.equal(grantKindOf('10003'), 'gold');
  assert.equal(grantKindOf('10004'), 'gold');
  assert.equal(grantKindOf('10010'), 'exp');
  assert.equal(grantKindOf('10011'), 'rep');
  assert.equal(grantKindOf('10012'), 'rep');
  assert.equal(grantKindOf('10057'), 'rep');
  assert.equal(grantKindOf('10023'), 'huan');
  assert.equal(grantKindOf('11002'), 'contrib');
  assert.equal(grantKindOf('10201'), 'wallet');
  assert.equal(grantKindOf('10202'), 'wallet');
  assert.equal(grantKindOf('11006'), 'item');
  assert.equal(grantKindOf('11007'), 'item');
  assert.equal(grantKindOf('11009'), 'item');
  assert.equal(grantKindOf('10063'), 'item');
  assert.equal(grantKindOf('I0050001'), 'item');
  assert.equal(grantKindOf('SC0000069'), 'item');
  assert.equal(grantKindOf('99999999'), 'drop');
});

test('25B unit :: sfGrantKind 复用 grantKindOf，10011 为 rep 且不丢弃 11006/11007/11009/10063', { skip: !HAS_DATA && 'no server/data' }, () => {
  assert.equal(sfGrantKind('10010'), 'exp');
  assert.equal(sfGrantKind('10001'), 'money');
  assert.equal(sfGrantKind('10002'), 'money');
  assert.equal(sfGrantKind('10003'), 'gold');
  assert.equal(sfGrantKind('10004'), 'gold');
  assert.equal(sfGrantKind('10011'), 'rep');
  assert.equal(sfGrantKind('10023'), 'huan');
  assert.equal(sfGrantKind('11006'), 'item');
  assert.equal(sfGrantKind('11007'), 'item');
  assert.equal(sfGrantKind('11009'), 'item');
  assert.equal(sfGrantKind('10063'), 'item');
  assert.equal(sfGrantKind('I0140187'), 'item');
  assert.equal(sfGrantKind('E0001'), 'item');
  assert.equal(sfGrantKind('SC77'), 'item');
  assert.equal(sfGrantKind('99999'), 'item');
  assert.equal(sfGrantKind('99999999'), 'skip');
  assert.equal(sfGrantKind(''), 'skip');
});
