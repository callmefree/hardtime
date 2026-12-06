// Batch 16A：账号登记表（注册/登录/锁定/老号迁移）的纯单测。
//
// 只测 server/src/core/accounts.ts 的纯逻辑：不启服、不连 WS、不写真实存档。
// 用内存假 store 代替 World（同样的 accounts()/save()/listByAccount() 三个方法）。
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ACC_LOCK_MS, ACC_MAX_FAILS, ACC_PW_MAX, ACC_PW_MIN,
  hashPassword, isLoginAccId, isNewAccId, isPassword, listLegacyUnclaimed, listRegistered,
  loginAccount, lockLeftMs, registerAccount, verifyPassword,
} from '../../server/src/core/accounts.ts';

/** 内存假存档：accounts 表 + 已有角色（老账号迁移用）。 */
function fakeStore(players = []) {
  const state = { accounts: {}, players, saves: 0 };
  return {
    state,
    accounts() { return state.accounts; },
    save() { state.saves += 1; },
    listByAccount(acc) { return state.players.filter((p) => p.accountId === acc); },
  };
}

const legacyPlayers = [
  { id: 'p-v01', accountId: 'v01' },
  { id: 'p-v09', accountId: 'v09' },
  { id: 'p-p1', accountId: 'p1' },
  { id: 'p-p1b', accountId: 'p1' },
  { id: 'p-p5', accountId: 'p5' },
];

// ── 格式校验 ──────────────────────────────────────────────────────────────
test('账号格式：新号必须 3-16 位字母数字', () => {
  assert.equal(isNewAccId('abc'), true);
  assert.equal(isNewAccId('A1b2C3'), true);
  assert.equal(isNewAccId('a'.repeat(16)), true);
  assert.equal(isNewAccId('ab'), false, '2 位太短');
  assert.equal(isNewAccId('a'.repeat(17)), false, '17 位太长');
  assert.equal(isNewAccId('ab-c'), false, '连字符不允许');
  assert.equal(isNewAccId('中文名字'), false, '中文不允许');
  assert.equal(isNewAccId(''), false);
});

test('密码格式：6-32 位、不含空白', () => {
  assert.equal(ACC_PW_MIN, 6);
  assert.equal(ACC_PW_MAX, 32);
  assert.equal(isPassword('123456'), true);
  assert.equal(isPassword('12345'), false);
  assert.equal(isPassword('a'.repeat(32)), true);
  assert.equal(isPassword('a'.repeat(33)), false);
  assert.equal(isPassword('123 456'), false, '空格不允许');
  assert.equal(isPassword('123\t456'), false, '制表符不允许');
});

test('登录用账号放宽：老账号（p1/v01）也能登录', () => {
  assert.equal(isLoginAccId('p1'), true, '2 位老号必须能登录');
  assert.equal(isLoginAccId('v01'), true);
  assert.equal(isLoginAccId(''), false);
  assert.equal(isLoginAccId('a'.repeat(33)), false);
  assert.equal(isLoginAccId('a&b'), false, '& 是客户端账号&角色的分隔符');
});

// ── 哈希 ──────────────────────────────────────────────────────────────────
test('密码哈希：加盐 scrypt，同一密码两次盐不同、都能验过', () => {
  const a1 = hashPassword('secret123');
  const a2 = hashPassword('secret123');
  assert.notEqual(a1.salt, a2.salt, '每次注册必须新盐');
  assert.notEqual(a1.hash, a2.hash, '盐不同则哈希不同');
  assert.equal(a1.hash.length, 64, '32 字节 → 64 位十六进制');
  assert.equal(a1.salt.length, 32, '16 字节盐 → 32 位十六进制');
  const rec = { accId: 'x', algo: 'scrypt', salt: a1.salt, hash: a1.hash, keylen: 32, N: 16384, r: 8, p: 1, createdAt: 0, updatedAt: 0 };
  assert.equal(verifyPassword('secret123', rec), true);
  assert.equal(verifyPassword('secret124', rec), false);
  assert.equal(verifyPassword('', rec), false);
});

test('密码哈希：存档里不出现明文', () => {
  const s = fakeStore();
  registerAccount(s, 'alice', 'secret123');
  const raw = JSON.stringify(s.state.accounts);
  assert.ok(!raw.includes('secret123'), '存档里出现了明文密码');
  assert.ok(raw.includes('scrypt'), '缺少算法标记');
});

// ── 注册 ──────────────────────────────────────────────────────────────────
test('注册：新账号成功并落库，重复注册被拒', () => {
  const s = fakeStore();
  const r1 = registerAccount(s, 'alice', 'secret123');
  assert.equal(r1.ok, true);
  assert.equal(r1.code, 'OK');
  assert.equal(r1.legacyAdopted, false);
  assert.ok(s.state.accounts.alice, '没有落库');
  assert.ok(s.state.saves >= 1, '没有触发 save()');
  const r2 = registerAccount(s, 'alice', 'secret456');
  assert.equal(r2.ok, false);
  assert.equal(r2.code, 'ACC_EXISTS');
  assert.match(r2.msg, /已存在/);
});

test('注册：非法账号/短密码被拒，且不落库', () => {
  const s = fakeStore();
  assert.equal(registerAccount(s, 'ab', 'secret123').code, 'BAD_ACC');
  assert.equal(registerAccount(s, 'a b', 'secret123').code, 'BAD_ACC');
  assert.equal(registerAccount(s, 'alice', '123').code, 'BAD_PW');
  assert.equal(Object.keys(s.state.accounts).length, 0);
  assert.equal(s.state.saves, 0, '被拒的注册不应写盘');
});

// ── 登录 ──────────────────────────────────────────────────────────────────
test('登录：密码正确通过，密码错误被拒并计数', () => {
  const s = fakeStore();
  registerAccount(s, 'alice', 'secret123');
  const ok = loginAccount(s, 'alice', 'secret123');
  assert.equal(ok.ok, true);
  assert.equal(s.state.accounts.alice.failCount, 0, '成功登录应清零错误计数');
  const bad = loginAccount(s, 'alice', 'wrongpw1');
  assert.equal(bad.ok, false);
  assert.equal(bad.code, 'WRONG_PW');
  assert.equal(bad.triesLeft, ACC_MAX_FAILS - 1);
  assert.equal(s.state.accounts.alice.failCount, 1);
});

test('登录：账号不存在给出 NO_ACCOUNT（不是密码错误）', () => {
  const s = fakeStore();
  const r = loginAccount(s, 'nobody', 'secret123');
  assert.equal(r.code, 'NO_ACCOUNT');
  assert.match(r.msg, /不存在/);
});

test('防爆破：连续 5 次密码错误锁 5 分钟，锁定期内正确密码也进不去', () => {
  const s = fakeStore();
  registerAccount(s, 'alice', 'secret123');
  const t0 = 1_800_000_000_000;
  for (let i = 1; i < ACC_MAX_FAILS; i += 1) {
    const r = loginAccount(s, 'alice', 'wrongpw' + i, t0);
    assert.equal(r.code, 'WRONG_PW', `第 ${i} 次应是密码错误`);
    assert.equal(r.triesLeft, ACC_MAX_FAILS - i);
  }
  const lock = loginAccount(s, 'alice', 'wrongpw5', t0);
  assert.equal(lock.code, 'LOCKED', '第 5 次错误应触发锁定');
  assert.equal(lock.lockLeftSec, ACC_LOCK_MS / 1000);
  assert.ok(lockLeftMs(s.state.accounts.alice, t0) > 0);
  const during = loginAccount(s, 'alice', 'secret123', t0 + 1000);
  assert.equal(during.code, 'LOCKED', '锁定期内正确密码也必须拒绝');
  // 锁定到期后恢复
  const after = loginAccount(s, 'alice', 'secret123', t0 + ACC_LOCK_MS + 1);
  assert.equal(after.ok, true, '锁定到期后应能登录');
  assert.equal(s.state.accounts.alice.failCount, 0);
  assert.equal(s.state.accounts.alice.lockUntil, 0);
});

test('防爆破：中途成功登录会把错误计数清零（不会攒到锁定）', () => {
  const s = fakeStore();
  registerAccount(s, 'alice', 'secret123');
  const t0 = 1_800_000_000_000;
  for (let i = 0; i < ACC_MAX_FAILS - 1; i += 1) loginAccount(s, 'alice', 'badpw' + i, t0);
  assert.equal(s.state.accounts.alice.failCount, ACC_MAX_FAILS - 1);
  assert.equal(loginAccount(s, 'alice', 'secret123', t0).ok, true);
  assert.equal(s.state.accounts.alice.failCount, 0);
  // 再错 4 次仍然只是密码错误，不锁
  for (let i = 0; i < ACC_MAX_FAILS - 1; i += 1) {
    assert.equal(loginAccount(s, 'alice', 'badpw' + i, t0).code, 'WRONG_PW');
  }
});

test('防爆破：锁定按账号隔离（锁了 alice 不影响 bob）', () => {
  const s = fakeStore();
  registerAccount(s, 'alice', 'secret123');
  registerAccount(s, 'bob', 'secret123');
  const t0 = 1_800_000_000_000;
  for (let i = 0; i < ACC_MAX_FAILS; i += 1) loginAccount(s, 'alice', 'badpw' + i, t0);
  assert.equal(loginAccount(s, 'alice', 'secret123', t0).code, 'LOCKED');
  assert.equal(loginAccount(s, 'bob', 'secret123', t0).ok, true, 'bob 不该被连坐');
});

// ── 老账号迁移 ──────────────────────────────────────────────────────
test('老账号：首次登录时输入的密码成为它的密码（legacyAdopted）', () => {
  const s = fakeStore(legacyPlayers);
  assert.deepEqual(listLegacyUnclaimed(s, s.state.players), ['p1', 'p5', 'v01', 'v09']);
  const r = loginAccount(s, 'v01', 'secret123');
  assert.equal(r.ok, true);
  assert.equal(r.legacyAdopted, true, '应标记为老账号首登设密');
  assert.ok(s.state.accounts.v01, '没有把密码写进登记表');
  assert.equal(s.state.accounts.v01.migratedFrom, 'legacy');
  // 第二次就必须用同一密码
  assert.equal(loginAccount(s, 'v01', 'secret123').ok, true);
  assert.equal(loginAccount(s, 'v01', 'secret999').code, 'WRONG_PW');
  assert.deepEqual(listLegacyUnclaimed(s, s.state.players), ['p1', 'p5', 'v09'], '已设密的账号不应再算未认领');
});

test('老账号：注册通道也能给老账号设密（2 位账号放行）', () => {
  const s = fakeStore(legacyPlayers);
  const r = registerAccount(s, 'p1', 'secret123');
  assert.equal(r.ok, true, '老账号 p1 长度不足 3 位，注册要放行');
  assert.equal(r.legacyAdopted, true);
  assert.equal(s.state.accounts.p1.migratedFrom, 'legacy');
});

test('老账号：不存在的账号既不能注册成短名，也不会被当成老号', () => {
  const s = fakeStore(legacyPlayers);
  assert.equal(registerAccount(s, 'zz', 'secret123').code, 'BAD_ACC', '全新短名必须被拒');
  assert.equal(loginAccount(s, 'zz', 'secret123').code, 'NO_ACCOUNT', '不该把陌生账号当老号认领');
});

test('登记表枚举：listRegistered 按名字排序', () => {
  const s = fakeStore();
  registerAccount(s, 'zed', 'secret123');
  registerAccount(s, 'alice', 'secret123');
  assert.deepEqual(listRegistered(s), ['alice', 'zed']);
});

test('账号名归一：首尾空白被裁掉', () => {
  const s = fakeStore();
  registerAccount(s, '  alice  ', 'secret123');
  assert.ok(s.state.accounts.alice);
  assert.equal(loginAccount(s, ' alice ', 'secret123').ok, true);
});
