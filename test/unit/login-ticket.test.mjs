// Batch 16B：登录票据（C2S_1 验票）的纯单测。
//
// 只测 server/src/core/accounts.ts 的内存票根逻辑，不启服、不连 WS：
//   · 无票 / 错票 / 过期 / 复用 / 他人票据 五种拒绝；
//   · 32 字节随机、绑定账号、5 分钟票期、C2S_35 的 24h 重连窗口；
//   · 票根只在内存（不写 world.json 的路径由 account-api 单测断言）。
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  TICKET_BYTES, TICKET_TTL_MS, TICKET_RECONNECT_MS,
  issueLoginTicket, consumeLoginTicket, consumeReconnectTicket,
  resetLoginTickets, loginTicketCount, accountHasPassword, ticketlessLoginAllowed,
} from '../../server/src/core/accounts.ts';

const T0 = 1_800_000_000_000;
const HEX64 = /^[0-9a-f]{64}$/;

function fakeStore(accounts = {}) {
  return { accounts: () => accounts };
}

test.beforeEach(() => resetLoginTickets());

test('发票：32 字节随机 → 64 位 hex，每次不同，只在内存', () => {
  const a = issueLoginTicket('alice', T0);
  const b = issueLoginTicket('alice', T0);
  assert.equal(TICKET_BYTES, 32);
  assert.match(a, HEX64, '票据不是 32 字节 hex');
  assert.match(b, HEX64);
  assert.notEqual(a, b, '两次发票必须不同（crypto 随机）');
  assert.equal(loginTicketCount(), 2);
});

test('无票：C2S_1 不带票 → NO_TICKET', () => {
  issueLoginTicket('alice', T0);
  for (const v of ['', undefined, null, 123]) {
    const r = consumeLoginTicket(v, 'alice', T0 + 1);
    assert.equal(r.ok, false);
    assert.equal(r.code, 'NO_TICKET');
  }
});

test('错票：不存在的票据 → BAD_TICKET', () => {
  issueLoginTicket('alice', T0);
  const r = consumeLoginTicket('f'.repeat(64), 'alice', T0 + 1);
  assert.equal(r.ok, false);
  assert.equal(r.code, 'BAD_TICKET');
});

test('过期：5 分钟票期，到点后拒绝且票根被清掉', () => {
  const t = issueLoginTicket('alice', T0);
  assert.equal(consumeLoginTicket(t, 'alice', T0 + TICKET_TTL_MS - 1).ok, true, '票期内应通过');
  const t2 = issueLoginTicket('bob', T0);
  const r = consumeLoginTicket(t2, 'bob', T0 + TICKET_TTL_MS);
  assert.equal(r.ok, false);
  assert.equal(r.code, 'EXPIRED');
  assert.equal(loginTicketCount(), 1, '过期票应被 prune/delete 掉');
});

test('复用：同一张票第二次 C2S_1 → USED（一次性）', () => {
  const t = issueLoginTicket('alice', T0);
  assert.equal(consumeLoginTicket(t, 'alice', T0 + 1).ok, true);
  const again = consumeLoginTicket(t, 'alice', T0 + 2);
  assert.equal(again.ok, false);
  assert.equal(again.code, 'USED');
});

test('他人票据：alice 的票拿 bob 的账号用 → WRONG_ACC，且不消费 alice 的票', () => {
  const t = issueLoginTicket('alice', T0);
  const bad = consumeLoginTicket(t, 'bob', T0 + 1);
  assert.equal(bad.ok, false);
  assert.equal(bad.code, 'WRONG_ACC');
  assert.equal(consumeLoginTicket(t, 'alice', T0 + 2).ok, true, '错账号尝试不应把票作废');
});

test('C2S_35 重连：登录成功后 24h 内可续用，滑动续期，超窗才过期', () => {
  const t = issueLoginTicket('alice', T0);
  assert.equal(consumeLoginTicket(t, 'alice', T0 + 1000).ok, true);
  // 5 分钟票期已过，但重连窗口还在
  const r1 = consumeReconnectTicket(t, 'alice', T0 + TICKET_TTL_MS + 1000);
  assert.equal(r1.ok, true);
  // 滑动续期：从上次重连起再给 24h
  const r2 = consumeReconnectTicket(t, 'alice', T0 + TICKET_TTL_MS + TICKET_RECONNECT_MS);
  assert.equal(r2.ok, true);
  const r3 = consumeReconnectTicket(t, 'alice', T0 + TICKET_TTL_MS + TICKET_RECONNECT_MS * 2 + 1);
  assert.equal(r3.ok, false);
  assert.equal(r3.code, 'EXPIRED');
});

test('C2S_35 重连：未登录过的票只按 5 分钟票期（不能拿旧票跳过 C2S_1）', () => {
  const t = issueLoginTicket('alice', T0);
  const r = consumeReconnectTicket(t, 'alice', T0 + TICKET_TTL_MS);
  assert.equal(r.ok, false);
  assert.equal(r.code, 'EXPIRED');
});

test('已设密判定：只有 accounts 表里有的账号才强制验票', () => {
  const store = fakeStore({ alice: { accId: 'alice' } });
  assert.equal(accountHasPassword(store, 'alice'), true);
  assert.equal(accountHasPassword(store, 'p1'), false, '老账号未设密时不应拦');
  assert.equal(accountHasPassword(store, ''), false);
});

test('测试开关：ALLOW_TICKETLESS_LOGIN 只认字面量 1，默认关', () => {
  const old = process.env.ALLOW_TICKETLESS_LOGIN;
  try {
    delete process.env.ALLOW_TICKETLESS_LOGIN;
    assert.equal(ticketlessLoginAllowed(), false, '默认必须是关（线上安全）');
    process.env.ALLOW_TICKETLESS_LOGIN = '0';
    assert.equal(ticketlessLoginAllowed(), false);
    process.env.ALLOW_TICKETLESS_LOGIN = '1';
    assert.equal(ticketlessLoginAllowed(), true, '仅隔离实例显式 1 才开');
  } finally {
    if (old === undefined) delete process.env.ALLOW_TICKETLESS_LOGIN;
    else process.env.ALLOW_TICKETLESS_LOGIN = old;
  }
});
