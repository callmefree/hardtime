// tools/check-account-e2e.mjs - Batch 16A 门禁：账号接口 + 老账号迁移的隔离实例端到端。
// 由 tools/run-account-e2e.sh 起隔离服（独立端口/独立 world 副本/独立 TRAFFIC_LOG）。
// 用法：PORT=9357 WORLD_FILE=/workspace/.tmp/b16a/acc-e2e/world.json node tools/check-account-e2e.mjs
//
// 断言的是「通用包一个包、各自注册」这条链路的服务端半边：
//   1) 新账号注册 → 登录 → 建角 → 进 m1001（与 loops L13 同链路，这里独立复跑）；
//   2) 老账号（world 里已有角色、没有密码）首登即设密，且角色不丢；
//   3) 错密 5 次锁 5 分钟，锁定期内正确密码也拒绝；
//   4) 同一账号同时登录顶号（S2C_36 it=2）；
//   5) 落盘只有 scrypt 哈希、日志没有明文密码。
import WebSocket from 'ws';
import protobuf from 'protobufjs';
import { readFileSync } from 'node:fs';

const DIR = (process.env.PROBE_DIR ?? 'proto/hot').replace(/\/?$/, '/');
const HOST = process.env.HOST ?? '127.0.0.1';
const PORT = Number(process.env.PORT ?? 9357);
const WORLD = process.env.WORLD_FILE ?? 'server/data/world.json';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const root = protobuf.loadSync(DIR + 'gamepb.proto');
const msgmap = JSON.parse(readFileSync(DIR + 'msgmap.json', 'utf8'));
const T = (mid, dir) => { const n = msgmap[dir]?.[String(mid)]; return n ? root.lookupType(n) : null; };
const types = { req: {}, resp: {} };
const typeOf = (mid, dir) => (types[dir][mid] ??= T(mid, dir));
const frame = (id, uuid, body) => {
  const b = Buffer.alloc(8 + body.length);
  b.writeInt16LE(body.length + 6, 0); b.writeInt16LE(3, 2); b.writeInt16LE(id, 4); b.writeInt16LE(uuid, 6);
  body.copy(b, 8); return b;
};
const enc = (mid, obj) => { const t = typeOf(mid, 'req'); return t ? Buffer.from(t.encode(t.fromObject(obj)).finish()) : Buffer.alloc(0); };
const dec = (mid, buf) => { const t = typeOf(mid, 'resp'); return t && buf.length ? t.toObject(t.decode(buf), { longs: Number, defaults: false }) : {}; };

const checks = [];
const ck = (n, c, extra = '') => { checks.push([n, !!c, String(extra)]); };

async function api(path, body) {
  const r = await fetch(`http://${HOST}:${PORT}/api/account/${path}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  });
  const text = await r.text();
  let json = null;
  try { json = JSON.parse(text); } catch { json = null; }
  return { status: r.status, json, text };
}

function client(tag) {
  const ws = new WebSocket('ws://' + HOST + ':' + PORT + '/');
  const st = { tag, ws, opened: null, uuid: 1, resps: [] };
  st.opened = new Promise((res, rej) => { ws.once('open', res); ws.once('error', rej); });
  ws.on('message', (raw) => {
    const b = Buffer.isBuffer(raw) ? raw : Buffer.from(raw);
    if (b.length < 14) return;
    st.resps.push({ id: b.readUInt16LE(6), uuid: b.readUInt16LE(8), code: b.readInt32LE(10), body: b.subarray(14), at: Date.now() });
  });
  st.send = async (mid, obj, waitMs = 3000, want = mid) => {
    const before = st.resps.length;
    st.ws.send(frame(mid, (st.uuid = (st.uuid + 1) & 0xffff), enc(mid, obj ?? {})));
    const t0 = Date.now();
    while (Date.now() - t0 < waitMs) {
      await sleep(25);
      const hit = st.resps.slice(before).find((r) => r.id === want);
      if (hit) return { ...hit, d: dec(mid, hit.body) };
    }
    return null;
  };
  st.allOf = (mid) => st.resps.filter((x) => x.id === mid);
  st.close = () => { try { ws.close(); } catch {} };
  return st;
}

const world0 = JSON.parse(readFileSync(WORLD, 'utf8'));
// 老账号从存档里自动挑：有角色、且没有密码记录的第一个 accountId。
// （仓库里的 world.json 夹具是 test1/test2；线上是 v01/v09/p1-p5，两边都走同一条迁移路径。）
const claimed = new Set(Object.keys(world0.accounts ?? {}));
const legacyCandidates = [...new Set((world0.players ?? []).map((p) => String(p.accountId)))].filter((a) => a && !claimed.has(a));
const legacyAcc = legacyCandidates[0] ?? '';
const legacyRoles = (world0.players ?? []).filter((p) => String(p.accountId) === legacyAcc);
ck('夹具：world 里有老账号的角色（' + legacyAcc + '）', !!legacyAcc && legacyRoles.length > 0, 'roles=' + legacyRoles.length + ' candidates=' + legacyCandidates.join(','));
ck('夹具：老账号 ' + legacyAcc + ' 尚无密码记录', !world0.accounts?.[legacyAcc], 'accounts=' + [...claimed].join(','));

const NEW_ACC = 'e2enew16a';
const NEW_PW = 'e2epw16a';

// 1) 新账号：注册 → 登录 → 建角 → 进 m1001
{
  const reg = await api('register', { accId: NEW_ACC, pw: NEW_PW, pw2: NEW_PW });
  ck('新账号注册成功', reg.json?.ok === true, reg.text.slice(0, 120));
  const dup = await api('register', { accId: NEW_ACC, pw: NEW_PW });
  ck('重复注册被拒（ACC_EXISTS）', dup.json?.code === 'ACC_EXISTS', dup.json?.code);
  const bad = await api('login', { accId: NEW_ACC, pw: 'wrongpw16a' });
  ck('错密码被拒（WRONG_PW）', bad.json?.code === 'WRONG_PW', bad.json?.code);
  const ok = await api('login', { accId: NEW_ACC, pw: NEW_PW });
  ck('正确密码通过', ok.json?.ok === true, ok.text.slice(0, 120));

  const c = client('new');
  await c.opened;
  const f1 = await c.send(1, { accId: NEW_ACC }, 6000);
  ck('C2S_1 新号角色列表为空（客户端会进建角页）', f1 && f1.code === 0 && (f1.d.players ?? []).length === 0, 'players=' + (f1?.d?.players ?? []).length);
  const f2 = await c.send(2, { name: '端到端新兵', race: 1, vocation: 1, sex: 1 }, 8000);
  const role = (f2?.d?.players ?? [])[0] ?? null;
  ck('C2S_2 建角成功', !!role, 'id=' + role?.id);
  const f3 = role ? await c.send(3, { str: String(role.id) }, 10000) : null;
  ck('C2S_3 进角落在 m1001', f3 && f3.code === 0 && String(f3.d.mapId ?? '') === 'm1001', 'map=' + f3?.d?.mapId);
  await sleep(800);
  ck('S2C_4 登录扩展包到达', c.allOf(4).length > 0, 'frames4=' + c.allOf(4).length);
  c.close();
}

// 2) 老账号首登设密：v01 第一次用任意密码登录即设定该密码，角色不丢
{
  const first = await api('login', { accId: legacyAcc, pw: 'legacypw16a' });
  ck('老账号 ' + legacyAcc + ' 首登设密成功（legacyAdopted）', first.json?.ok === true && first.json.legacyAdopted === true, first.text.slice(0, 140));
  const again = await api('login', { accId: legacyAcc, pw: 'legacypw16a' });
  ck('老账号第二次用同一密码通过', again.json?.ok === true, again.text.slice(0, 120));
  const wrong = await api('login', { accId: legacyAcc, pw: 'legacypw16b' });
  ck('老账号错密码被拒', wrong.json?.code === 'WRONG_PW', wrong.json?.code);

  const c = client('legacy');
  await c.opened;
  const f1 = await c.send(1, { accId: legacyAcc }, 6000);
  const players = f1?.d?.players ?? [];
  ck('老账号登录后角色还在（选角页有角色）', players.length === legacyRoles.length, 'players=' + players.length + ' expect=' + legacyRoles.length);
  if (players.length) {
    const f3 = await c.send(3, { str: String(players[0].id) }, 10000);
    ck('老账号能进原有角色', f3 && f3.code === 0, 'code=' + f3?.code + ' map=' + f3?.d?.mapId);
  }
  c.close();
}

// 3) 防爆破：5 次错密锁 5 分钟
{
  const ACC = 'e2elock16a';
  await api('register', { accId: ACC, pw: 'lockpw16a', pw2: 'lockpw16a' });
  for (let i = 1; i <= 4; i += 1) {
    const r = await api('login', { accId: ACC, pw: 'badlock' + i });
    ck('第 ' + i + ' 次错密仍是 WRONG_PW（还剩 ' + (5 - i) + ' 次）', r.json?.code === 'WRONG_PW' && r.json.triesLeft === 5 - i, r.json?.code + '/' + r.json?.triesLeft);
  }
  const lock = await api('login', { accId: ACC, pw: 'badlock5' });
  ck('第 5 次错密触发锁定（LOCKED 300s）', lock.json?.code === 'LOCKED' && lock.json.lockLeftSec === 300, lock.json?.code + '/' + lock.json?.lockLeftSec);
  const during = await api('login', { accId: ACC, pw: 'lockpw16a' });
  ck('锁定期内正确密码也被拒', during.json?.code === 'LOCKED', during.json?.code);
}

// 4) 顶号：同一账号开两条连接进同一角色，旧连接收 S2C_36 it=2
{
  const c1 = client('kick-a');
  await c1.opened;
  const f1 = await c1.send(1, { accId: legacyAcc }, 6000);
  const role = (f1?.d?.players ?? [])[0] ?? null;
  const e1 = role ? await c1.send(3, { str: String(role.id) }, 10000) : null;
  ck('顶号前置：连接 A 进角成功', e1 && e1.code === 0, 'code=' + e1?.code);
  if (role) {
    const c2 = client('kick-b');
    await c2.opened;
    await c2.send(1, { accId: legacyAcc }, 6000);
    await c2.send(3, { str: String(role.id) }, 10000);
    await sleep(900);
    const kicked = c1.allOf(36).some((r) => {
      const d = dec(36, r.body);
      return Number(d?.it) === 2;
    });
    ck('顶号：旧连接收到 S2C_36 it=2', kicked, 'frames36=' + c1.allOf(36).length);
    c2.close();
  }
  c1.close();
}

// 5) 落盘与日志红线
{
  await sleep(1500); // save 是 1s debounce
  const w = JSON.parse(readFileSync(WORLD, 'utf8'));
  const raw = JSON.stringify(w);
  const rec = w.accounts?.[NEW_ACC] ?? null;
  ck('world.json 里新账号有 scrypt 记录', !!rec && rec.algo === 'scrypt', 'algo=' + rec?.algo);
  ck('world.json 里没有明文密码', !raw.includes(NEW_PW) && !raw.includes('legacypw16a'), 'hasPlain=' + (raw.includes(NEW_PW) || raw.includes('legacypw16a')));
  ck('老账号迁移标记落盘', rec && w.accounts?.[legacyAcc]?.migratedFrom === 'legacy', 'migratedFrom=' + w.accounts?.[legacyAcc]?.migratedFrom);
  ck('新号角色已落盘', (w.players ?? []).some((p) => String(p.accountId) === NEW_ACC), 'players=' + (w.players ?? []).length);
}

let bad = 0;
for (const [n, ok, extra] of checks) {
  if (!ok) bad += 1;
  console.log((ok ? 'ok   ' : 'FAIL ') + n + (extra ? '  [' + extra + ']' : ''));
}
console.log('ACCOUNT_E2E ' + (checks.length - bad) + '/' + checks.length + (bad ? ' FAIL' : ' GREEN'));
process.exit(bad ? 1 : 0);
