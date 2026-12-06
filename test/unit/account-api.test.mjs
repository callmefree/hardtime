// Batch 16A：账号接口（POST /api/account/*）的端到端单测。
//
// 起一个真服务进程（独立端口 + 独立 world 副本 + 独立 TRAFFIC_LOG），
// 用 HTTP 打真接口，验证：注册/登录/错密/锁定/重复注册/老号首登设密/顶号前置条件。
// 同时验证资源代理没被接口挂载点打断（/remote_data/config.ver 仍 200）。
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync, readFileSync, rmSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { startServer, sleep } from '../../tools/mp5/lib.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
// 临时目录必须与运行环境无关：CI runner 上没有 /workspace，写死会让 mkdirSync 抛 ENOENT，
// 表现为「整步 unit tests 失败」而看不出是哪条。用 os.tmpdir() 落到 runner 自己的临时盘。
const TMP = join(tmpdir(), 'hardtime-b16a-e2e-account');
const PORT = Number(process.env.ACC_TEST_PORT ?? 9451);

const api = (port, path) => `http://127.0.0.1:${port}/api/account/${path}`;

// Batch 16B：成功响应里的登录票据（只在这里收集用于「不进日志/不进存档」断言，不打印内容）。
const issuedTickets = [];

async function post(port, path, body) {
  const r = await fetch(api(port, path), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const text = await r.text();
  let json = null;
  try { json = JSON.parse(text); } catch { json = null; }
  return { status: r.status, json, text };
}

/** 读 world.json 的 accounts 表（save 是 1s debounce，必须轮询）。 */
async function waitAccounts(worldPath, pred, ms = 8000) {
  const end = Date.now() + ms;
  let last = null;
  while (Date.now() < end) {
    try { last = JSON.parse(readFileSync(worldPath, 'utf8')); } catch { last = null; }
    if (last && pred(last)) return last;
    await sleep(120);
  }
  return last;
}

// CI 的 "Unit tests (node:test, no game data)" 步骤**故意不提供游戏数据**（server/data/config 不在 git 里），
// 而这条用例要起真服务、真服务启动即读配置表 ⇒ 缺数据必然 ENOENT。所以缺数据时整组 skip，
// 而不是让它红：这不是「测试挂了」，是「这个环境没装游戏数据」。
// 本地/隔离实例跑法见 docs/login-account.md §6（bash tools/run-account-e2e.sh 覆盖同样的断言）。
const HAS_GAME_DATA = existsSync(join(ROOT, 'server/data/config/moxiZhanChangConstData.txt'));
const SKIP = HAS_GAME_DATA ? false : '缺少 server/data/config（CI 的 no-game-data 步骤）';

let server = null;
let worldPath = '';

test.before(async () => {
  if (SKIP) return;
  mkdirSync(TMP, { recursive: true });
  worldPath = join(TMP, 'world.json');
  if (existsSync(worldPath)) rmSync(worldPath);
  // 老账号夹具：v01/v09/p1/p5 各一个角色，且**没有**密码记录（模拟线上存档）
  const seed = {
    version: 1,
    players: [
      { id: 'p-v01', accountId: 'v01', name: 'v01hero', race: 1, vocation: 1, sex: 1, lv: 2, exp: 0, mapId: 'm1001', mapX: 50, mapY: 29, money: 0, gold: 0, createdAt: 1, items: [], tasks: [], acceptable: [], doneTasks: [] },
      { id: 'p-v09', accountId: 'v09', name: 'v09hero', race: 1, vocation: 1, sex: 1, lv: 1, exp: 0, mapId: 'm1001', mapX: 50, mapY: 29, money: 0, gold: 0, createdAt: 1, items: [], tasks: [], acceptable: [], doneTasks: [] },
      { id: 'p-p1', accountId: 'p1', name: 'p1hero', race: 1, vocation: 1, sex: 1, lv: 1, exp: 0, mapId: 'm1001', mapX: 50, mapY: 29, money: 0, gold: 0, createdAt: 1, items: [], tasks: [], acceptable: [], doneTasks: [] },
    ],
    auction: [],
  };
  writeFileSync(worldPath, JSON.stringify(seed));
  server = await startServer({
    port: PORT, worldFile: worldPath,
    trafficLog: join(TMP, 'traffic.jsonl'), logFile: join(TMP, 'server.log'),
    env: { RES_PROXY_ROOT: join(TMP, 'cdn'), RES_PROXY_NO_UPSTREAM: '1', RES_CONFIG_VER: '94730' },
  });
});

test.after(async () => { if (server) await server.stop(); });

test('接口：注册新账号成功，world.json 里只有哈希没有明文', { skip: SKIP }, async () => {
  const r = await post(PORT, 'register', { accId: 'alice', pw: 'secret123', pw2: 'secret123' });
  assert.equal(r.status, 200);
  assert.equal(r.json.ok, true, r.text);
  assert.equal(r.json.code, 'OK');
  assert.equal(r.json.accId, 'alice');
  assert.match(String(r.json.ticket ?? ''), /^[0-9a-f]{64}$/, '注册成功应返回 32 字节 hex 票据');
  issuedTickets.push(String(r.json.ticket));
  const w = await waitAccounts(worldPath, (d) => d.accounts?.alice);
  assert.ok(w.accounts.alice, 'accounts.alice 没有落盘');
  assert.equal(w.accounts.alice.algo, 'scrypt');
  const raw = readFileSync(worldPath, 'utf8');
  assert.ok(!raw.includes('secret123'), 'world.json 里出现了明文密码');
});

test('接口：重复注册返回账号已存在', { skip: SKIP }, async () => {
  const r = await post(PORT, 'register', { accId: 'alice', pw: 'secret456' });
  assert.equal(r.json.ok, false);
  assert.equal(r.json.code, 'ACC_EXISTS');
  assert.match(r.json.msg, /已存在/);
});

test('接口：两次密码不一致被拒', { skip: SKIP }, async () => {
  const r = await post(PORT, 'register', { accId: 'bobby', pw: 'secret123', pw2: 'secret999' });
  assert.equal(r.json.ok, false);
  assert.equal(r.json.code, 'BAD_PW');
  assert.match(r.json.msg, /不一致/);
  // 被拒之后该账号仍未注册（不一致的注册不能落半条记录）
  const login = await post(PORT, 'login', { accId: 'bobby', pw: 'secret123' });
  assert.equal(login.json.code, 'NO_ACCOUNT', '不一致的注册不应落库');
  // 正常注册，供后面「锁定不连坐」用
  const ok = await post(PORT, 'register', { accId: 'bobby', pw: 'secret123', pw2: 'secret123' });
  assert.equal(ok.json.ok, true, ok.text);
});

test('接口：格式不对给出中文提示', { skip: SKIP }, async () => {
  const bad1 = await post(PORT, 'register', { accId: 'ab', pw: 'secret123' });
  assert.equal(bad1.json.code, 'BAD_ACC');
  assert.match(bad1.json.msg, /3-16/);
  const bad2 = await post(PORT, 'register', { accId: 'carol', pw: '123' });
  assert.equal(bad2.json.code, 'BAD_PW');
  assert.match(bad2.json.msg, /6-32/);
});

test('接口：登录密码正确通过、错误被拒', { skip: SKIP }, async () => {
  const ok = await post(PORT, 'login', { accId: 'alice', pw: 'secret123' });
  assert.equal(ok.json.ok, true);
  assert.match(String(ok.json.ticket ?? ''), /^[0-9a-f]{64}$/, '登录成功应返回票据');
  issuedTickets.push(String(ok.json.ticket));
  const bad = await post(PORT, 'login', { accId: 'alice', pw: 'wrongpw1' });
  assert.equal(bad.json.ok, false);
  assert.equal(bad.json.code, 'WRONG_PW');
  assert.equal(bad.json.triesLeft, 4);
});

test('接口：账号不存在', { skip: SKIP }, async () => {
  const r = await post(PORT, 'login', { accId: 'nobody', pw: 'secret123' });
  assert.equal(r.json.code, 'NO_ACCOUNT');
  assert.match(r.json.msg, /不存在/);
});

test('接口：老账号 v09 首次登录即设密（legacyAdopted=true），之后必须用该密码', { skip: SKIP }, async () => {
  const first = await post(PORT, 'login', { accId: 'v09', pw: 'secret777' });
  assert.equal(first.json.ok, true, first.text);
  assert.equal(first.json.legacyAdopted, true);
  const w = await waitAccounts(worldPath, (d) => d.accounts?.v09);
  assert.equal(w.accounts.v09.migratedFrom, 'legacy');
  const again = await post(PORT, 'login', { accId: 'v09', pw: 'secret777' });
  assert.equal(again.json.ok, true);
  const wrong = await post(PORT, 'login', { accId: 'v09', pw: 'secret778' });
  assert.equal(wrong.json.code, 'WRONG_PW');
});

test('接口：连续 5 次错密锁定 5 分钟，锁定期内正确密码也拒绝', { skip: SKIP }, async () => {
  // 专用号：前面的用例已经让 alice 攒过 1 次错误，这里换干净号才能数准「第 5 次锁」。
  const reg = await post(PORT, 'register', { accId: 'locky', pw: 'secret123', pw2: 'secret123' });
  assert.equal(reg.json.ok, true, reg.text);
  for (let i = 1; i <= 4; i += 1) {
    const r = await post(PORT, 'login', { accId: 'locky', pw: 'badpass' + i });
    assert.equal(r.json.code, 'WRONG_PW', '第 ' + i + ' 次: ' + r.text);
    assert.equal(r.json.triesLeft, 5 - i);
  }
  const lock = await post(PORT, 'login', { accId: 'locky', pw: 'badpass5' });
  assert.equal(lock.json.code, 'LOCKED', lock.text);
  assert.equal(lock.json.lockLeftSec, 300);
  const during = await post(PORT, 'login', { accId: 'locky', pw: 'secret123' });
  assert.equal(during.json.code, 'LOCKED', '锁定期内正确密码也必须拒绝');
  assert.match(during.json.msg, /锁定/);
});

test('接口：锁定不影响别的账号', { skip: SKIP }, async () => {
  const r = await post(PORT, 'login', { accId: 'bobby', pw: 'secret123' });
  assert.equal(r.json.ok, true, r.text);
});

test('接口：未知路径 404、非 POST 405、坏 JSON 给 BAD_BODY', { skip: SKIP }, async () => {
  const unknown = await post(PORT, 'nosuch', {});
  assert.equal(unknown.status, 404);
  const get = await fetch(api(PORT, 'login'));
  assert.equal(get.status, 405);
  const badJson = await fetch(api(PORT, 'login'), { method: 'POST', body: 'not json' });
  const j = JSON.parse(await badJson.text());
  assert.equal(j.code, 'BAD_BODY');
});

test('接口：挂载后资源代理仍然工作（config.ver 200）', { skip: SKIP }, async () => {
  const r = await fetch(`http://127.0.0.1:${PORT}/remote_data/config.ver`);
  assert.equal(r.status, 200);
  assert.equal((await r.text()).trim(), '94730');
});

test('接口：服务端日志里不出现明文密码', { skip: SKIP }, () => {
  // 双保险：skip 之外再判一次文件在不在，避免「日志不存在」被误读成一条真实失败。
  if (!existsSync(join(TMP, 'server.log'))) return;
  const log = readFileSync(join(TMP, 'server.log'), 'utf8');
  assert.ok(issuedTickets.length > 0, '没有收集到任何票据，前面的成功用例没跑');
  for (const t of issuedTickets) assert.ok(!log.includes(t), '日志里出现了登录票据');
  for (const pw of ['secret123', 'secret456', 'secret777', 'wrongpw1', 'badpass1']) {
    assert.ok(!log.includes(pw), '日志里出现了明文密码: ' + pw);
  }
  assert.ok(log.includes('[ACC] register acc=alice'), '缺少注册日志');
  // 票据只在内存：world.json 里也不该出现（票据不落存档）。
  const worldRaw = readFileSync(worldPath, 'utf8');
  for (const t of issuedTickets) assert.ok(!worldRaw.includes(t), 'world.json 里出现了登录票据');
});
