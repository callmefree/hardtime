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
import { existsSync, readFileSync } from 'node:fs';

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
// 红线：票据不得进日志/报告；响应体里的 ticket 值先打码再当证据。
const redactTicketText = (s) => String(s ?? '').replace(/"ticket"\s*:\s*"[0-9a-f]{64}"/g, '"ticket":"<redacted>"');
// Batch 16B：本探针发出的票据只用于「不进日志 / 不进存档」断言，不打印内容。
const tickets = [];
const SERVER_LOG = process.env.SERVER_LOG ?? WORLD.replace(/world\.json$/, 'server.log');
const TRAFFIC_LOG = process.env.TRAFFIC_LOG ?? WORLD.replace(/world\.json$/, 'traffic.jsonl');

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
  const st = { tag, ws, opened: null, uuid: 1, resps: [], closed: false };
  st.opened = new Promise((res, rej) => { ws.once('open', res); ws.once('error', rej); });
  ws.on('close', () => { st.closed = true; });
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
// C2S_1 的票据字段（LoginAuthReq field 2，客户端 Patch L 写回隐藏 txtPar 后由官方 onEnterGame 填进
// PlatformManager，NetClient.loginCheckReq 原样带上）。这里用变量避免满屏重复。
const TOK = 'token';
const ticketBody = (accId, ticket) => ({ accId, [TOK]: ticket });

// 1) 新账号：注册 → 登录 → 建角 → 进 m1001
{
  const reg = await api('register', { accId: NEW_ACC, pw: NEW_PW, pw2: NEW_PW });
  ck('新账号注册成功', reg.json?.ok === true, redactTicketText(reg.text).slice(0, 120));
  const dup = await api('register', { accId: NEW_ACC, pw: NEW_PW });
  ck('重复注册被拒（ACC_EXISTS）', dup.json?.code === 'ACC_EXISTS', dup.json?.code);
  const bad = await api('login', { accId: NEW_ACC, pw: 'wrongpw16a' });
  ck('错密码被拒（WRONG_PW）', bad.json?.code === 'WRONG_PW', bad.json?.code);
  const ok = await api('login', { accId: NEW_ACC, pw: NEW_PW });
  ck('正确密码通过', ok.json?.ok === true, redactTicketText(ok.text).slice(0, 120));
  const ticket = String(ok.json?.ticket ?? '');
  ck('登录成功返回登录票据（32 字节 hex）', /^[0-9a-f]{64}$/.test(ticket), 'len=' + ticket.length);
  if (ticket) tickets.push(ticket);

  // 1a) 无票：已设密账号的 C2S_1 必须回 -4 并关连接
  const noT = client('no-ticket');
  await noT.opened;
  const fn = await noT.send(1, { accId: NEW_ACC }, 6000);
  await sleep(250);
  ck('C2S_1 无票被拒（code=-4）', fn && fn.code === -4, 'code=' + fn?.code);
  ck('C2S_1 无票后连接被服务端关闭', noT.closed, 'closed=' + noT.closed);
  noT.close();

  // 1b) 错票
  const badT = client('bad-ticket');
  await badT.opened;
  const fw = await badT.send(1, ticketBody(NEW_ACC, 'f'.repeat(64)), 6000);
  ck('C2S_1 错票被拒（code=-4）', fw && fw.code === -4, 'code=' + fw?.code);
  badT.close();

  // 1c) 他人票据：另注册一个号，拿它的票登 NEW_ACC
  const other = await api('register', { accId: 'e2eother16a', pw: 'otherpw16a', pw2: 'otherpw16a' });
  const otherTicket = String(other.json?.ticket ?? '');
  ck('他人账号注册返回票据', /^[0-9a-f]{64}$/.test(otherTicket), 'len=' + otherTicket.length);
  if (otherTicket) tickets.push(otherTicket);
  const oth = client('other-ticket');
  await oth.opened;
  const fo = await oth.send(1, ticketBody(NEW_ACC, otherTicket), 6000);
  ck('C2S_1 用他人票据被拒（code=-4）', fo && fo.code === -4, 'code=' + fo?.code);
  oth.close();

  const c = client('new');
  await c.opened;
  const f1 = await c.send(1, ticketBody(NEW_ACC, ticket), 6000);
  ck('C2S_1 带有效票据通过（新号角色列表为空）', f1 && f1.code === 0 && (f1.d.players ?? []).length === 0, 'code=' + f1?.code + ' players=' + (f1?.d?.players ?? []).length);

  // 1d) 复用：同一张票再开一条连接
  const reuse = client('reuse-ticket');
  await reuse.opened;
  const fr = await reuse.send(1, ticketBody(NEW_ACC, ticket), 6000);
  ck('C2S_1 复用同一票据被拒（code=-4）', fr && fr.code === -4, 'code=' + fr?.code);
  reuse.close();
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
  ck('老账号 ' + legacyAcc + ' 首登设密成功（legacyAdopted）', first.json?.ok === true && first.json.legacyAdopted === true, redactTicketText(first.text).slice(0, 140));
  const again = await api('login', { accId: legacyAcc, pw: 'legacypw16a' });
  ck('老账号第二次用同一密码通过', again.json?.ok === true, redactTicketText(again.text).slice(0, 120));
  const wrong = await api('login', { accId: legacyAcc, pw: 'legacypw16b' });
  ck('老账号错密码被拒', wrong.json?.code === 'WRONG_PW', wrong.json?.code);

  // 老号首登设密后，C2S_1 也必须验票（此时 accounts 表里已经有它）。
  const legacyTicket = String(again.json?.ticket ?? '');
  ck('老账号登录返回票据', /^[0-9a-f]{64}$/.test(legacyTicket), 'len=' + legacyTicket.length);
  if (legacyTicket) tickets.push(legacyTicket);
  const noLegacy = client('legacy-no-ticket');
  await noLegacy.opened;
  const fl = await noLegacy.send(1, { accId: legacyAcc }, 6000);
  ck('老账号设密后无票也被拒（code=-4）', fl && fl.code === -4, 'code=' + fl?.code);
  noLegacy.close();

  const c = client('legacy');
  await c.opened;
  const f1 = await c.send(1, ticketBody(legacyAcc, legacyTicket), 6000);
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
  // 两条连接各用一张新票（票据一次性，不能同一张登两次）。
  const ka = await api('login', { accId: legacyAcc, pw: 'legacypw16a' });
  const kickTicketA = String(ka.json?.ticket ?? '');
  if (kickTicketA) tickets.push(kickTicketA);
  const c1 = client('kick-a');
  await c1.opened;
  const f1 = await c1.send(1, ticketBody(legacyAcc, kickTicketA), 6000);
  const role = (f1?.d?.players ?? [])[0] ?? null;
  const e1 = role ? await c1.send(3, { str: String(role.id) }, 10000) : null;
  ck('顶号前置：连接 A 进角成功', e1 && e1.code === 0, 'code=' + e1?.code);
  if (role) {
    const kb = await api('login', { accId: legacyAcc, pw: 'legacypw16a' });
    const kickTicketB = String(kb.json?.ticket ?? '');
    if (kickTicketB) tickets.push(kickTicketB);
    const c2 = client('kick-b');
    await c2.opened;
    await c2.send(1, ticketBody(legacyAcc, kickTicketB), 6000);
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
  ck('world.json 里没有票据（票据只在内存）', !tickets.some((t) => raw.includes(t)), 'tickets=' + tickets.length);
  if (existsSync(SERVER_LOG)) {
    const log = readFileSync(SERVER_LOG, 'utf8');
    ck('server.log 里没有票据', !tickets.some((t) => log.includes(t)), 'log=' + SERVER_LOG);
  } else {
    ck('server.log 存在（票据不落日志断言前置）', false, 'missing ' + SERVER_LOG);
  }
  if (existsSync(TRAFFIC_LOG)) {
    const traf = readFileSync(TRAFFIC_LOG, 'utf8');
    ck('traffic.jsonl 里没有票据（抓包 payload 已脱敏）', !tickets.some((t) => traf.includes(t)), 'traffic=' + TRAFFIC_LOG);
  }
}

let bad = 0;
for (const [n, ok, extra] of checks) {
  if (!ok) bad += 1;
  console.log((ok ? 'ok   ' : 'FAIL ') + n + (extra ? '  [' + extra + ']' : ''));
}
console.log('ACCOUNT_E2E ' + (checks.length - bad) + '/' + checks.length + (bad ? ' FAIL' : ' GREEN'));
process.exit(bad ? 1 : 0);
