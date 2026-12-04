// test/behavior/wallet-attrs.test.mjs —— check-wallet-attrs 的「键与取值来源不得错配」行为版（Batch 7C / r340）
//
// 为什么是行为版：原探针用整帧字面量（`key: 10004, value: String(extra.gold)`）断言口径 —— 改排版/改别名就假红，
// 而「10003 的取值被换成 extra.money」这种真错配反而看不见（旧断言只查 10002←money、10004←gold 两条，
// 主键 10001/10003 的取值来源从来没人看）。这里直接 import server/src/core/progress.ts 的 attrsOf（已导出，零改动），
// 用真实 ExpResult 驱动，断言四键齐全、镜像等值、取值来源不串袋 —— 改坏 attrsOf 的任何一条键/取值都会红。
//
// pushMoneyAll / pushGoldAll / pushWalletAll 住在 server/src/index.ts（模块求值即 new WebSocketServer ⇒ 不可 import），
// 它们的键集/取值来源由 tools/check-wallet-attrs.mjs 的「按函数名取体 + 解析后断言」守护（锚点缺失即红）。
import test from 'node:test';
import assert from 'node:assert/strict';
import { attrsOf } from '../../server/src/core/progress.ts';

const R = (over = {}) => ({ leveled: false, lv: 10, exp: 5, maxExp: 100, maxHp: 280, maxMp: 140, ...over });
const WALLET = [10001, 10002, 10003, 10004];
const walletOf = (list) => {
  const m = new Map();
  for (const a of list) if (WALLET.includes(a.key)) m.set(a.key, a.value);
  return m;
};

test('wallet-attrs :: attrsOf 四键齐全（money+gold 同传）', () => {
  const w = walletOf(attrsOf(R(), { money: 1234, gold: 5678 }));
  assert.deepEqual([...w.keys()].sort((a, b) => a - b), WALLET, '四个货币键必须都在：' + JSON.stringify([...w]));
});

test('wallet-attrs :: 10002 == 10001（绑钻镜像同一袋 money）', () => {
  const w = walletOf(attrsOf(R(), { money: 1234, gold: 5678 }));
  assert.equal(w.get(10002), w.get(10001), '10002 必须等于 10001：' + JSON.stringify([...w]));
});

test('wallet-attrs :: 10004 == 10003（绑金镜像同一袋 gold）', () => {
  const w = walletOf(attrsOf(R(), { money: 1234, gold: 5678 }));
  assert.equal(w.get(10004), w.get(10003), '10004 必须等于 10003：' + JSON.stringify([...w]));
});

test('wallet-attrs :: 10001/10002 的取值来自 money', () => {
  const w = walletOf(attrsOf(R(), { money: 1234, gold: 5678 }));
  assert.equal(w.get(10001), '1234', '10001 必须取 money');
  assert.equal(w.get(10002), '1234', '10002 必须取 money');
});

test('wallet-attrs :: 10003/10004 的取值来自 gold', () => {
  const w = walletOf(attrsOf(R(), { money: 1234, gold: 5678 }));
  assert.equal(w.get(10003), '5678', '10003 必须取 gold');
  assert.equal(w.get(10004), '5678', '10004 必须取 gold');
});

test('wallet-attrs :: 两袋不同值时四键不得串袋', () => {
  const w = walletOf(attrsOf(R(), { money: 111, gold: 222 }));
  assert.notEqual(w.get(10001), w.get(10003), '10001 与 10003 串袋了：' + JSON.stringify([...w]));
  assert.deepEqual([w.get(10001), w.get(10002), w.get(10003), w.get(10004)], ['111', '111', '222', '222']);
});

test('wallet-attrs :: 只传 money 时不补 10003/10004（不刷成 0）', () => {
  const w = walletOf(attrsOf(R(), { money: 1234 }));
  assert.deepEqual([...w.keys()].sort((a, b) => a - b), [10001, 10002], '只该有 10001/10002：' + JSON.stringify([...w]));
});

test('wallet-attrs :: 只传 gold 时不补 10001/10002（不刷成 0）', () => {
  const w = walletOf(attrsOf(R(), { gold: 5678 }));
  assert.deepEqual([...w.keys()].sort((a, b) => a - b), [10003, 10004], '只该有 10003/10004：' + JSON.stringify([...w]));
});

test('wallet-attrs :: 两袋都不传时四键都不出现', () => {
  const w = walletOf(attrsOf(R()));
  assert.equal(w.size, 0, '不该出现货币键：' + JSON.stringify([...w]));
});

test('wallet-attrs :: money=0 仍要推 10001/10002（0 != null，不许被真值判断吞掉）', () => {
  const w = walletOf(attrsOf(R(), { money: 0, gold: 0 }));
  assert.equal(w.get(10001), '0');
  assert.equal(w.get(10002), '0');
  assert.equal(w.get(10003), '0');
  assert.equal(w.get(10004), '0');
});

test('wallet-attrs :: 每个货币键只出现一次（无重复键）', () => {
  const list = attrsOf(R(), { money: 1234, gold: 5678 });
  for (const k of WALLET) assert.equal(list.filter((a) => a.key === k).length, 1, 'key ' + k + ' 出现次数不为 1');
});

test('wallet-attrs :: 升级帧（leveled）里四键仍齐全且镜像', () => {
  const w = walletOf(attrsOf(R({ leveled: true }), { money: 1234, gold: 5678 }));
  assert.deepEqual([...w.keys()].sort((a, b) => a - b), WALLET);
  assert.equal(w.get(10002), w.get(10001));
  assert.equal(w.get(10004), w.get(10003));
});

test('wallet-attrs :: 值一律是字符串（客户端 getNetValue 直接格式化，数字会 NaN）', () => {
  for (const a of attrsOf(R(), { money: 1234, gold: 5678 })) {
    assert.equal(typeof a.value, 'string', 'key ' + a.key + ' 的 value 不是字符串：' + typeof a.value);
  }
});