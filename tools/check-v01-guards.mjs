// tools/check-v01-guards.mjs - v0.1 S2 门禁：ALLOW_ACC / enterRole 归属 / NEW_ROLE_SKIP_PLOT / 离线 CDN。
// 只跑 e2e（隔离服 + 隔离存档），由 tools/run-v01-guards-e2e.sh 起服。
// 用法：PORT=9355 WORLD_FILE=/workspace/.tmp/v01-guards/world.json node tools/check-v01-guards.mjs
import WebSocket from 'ws';
import protobuf from 'protobufjs';
import { readFileSync, existsSync } from 'node:fs';
import http from 'node:http';

const DIR = (process.env.PROBE_DIR ?? 'proto/hot').replace(/\/?$/, '/');
const HOST = process.env.HOST ?? '127.0.0.1';
const PORT = Number(process.env.PORT ?? 9355);
const WORLD = process.env.WORLD_FILE ?? 'server/data/world.json';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const root = protobuf.loadSync(DIR + 'gamepb.proto');
const msgmap = JSON.parse(readFileSync(DIR + 'msgmap.json', 'utf8'));
const T = (mid, dir) => {
  const name = msgmap[dir]?.[String(mid)];
  return name ? root.lookupType(name) : null;
};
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
const ck = (n, c) => checks.push([n, !!c]);

function client(tag) {
  const ws = new WebSocket('ws://' + HOST + ':' + PORT + '/');
  const st = { tag, ws, opened: null, uuid: 1, resps: [] };
  st.opened = new Promise((res, rej) => { ws.once('open', res); ws.once('error', rej); });
  ws.on('message', (raw) => {
    const b = Buffer.isBuffer(raw) ? raw : Buffer.from(raw);
    if (b.length < 14) return;
    st.resps.push({ id: b.readUInt16LE(6), uuid: b.readUInt16LE(8), code: b.readInt32LE(10), body: b.subarray(14), at: Date.now() });
  });
  st.send = async (mid, obj, waitMs = 2000, want = mid) => {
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
  st.close = () => ws.close();
  return st;
}

const world = JSON.parse(readFileSync(WORLD, 'utf8'));
const roles1 = world.players.filter((p) => p.accountId === 'test1');
const roles2 = world.players.filter((p) => p.accountId === 'test2');
if (!roles1.length || !roles2.length) {
  console.log('FAIL v01-guards: world 里缺 test1/test2 角色');
  process.exit(1);
}
const own = roles1[0];
const other = roles2[0];

// 1) ALLOW_ACC：非白名单 accId 在 C2S_1 就被拒，且后续 enterRole 也进不去。
{
  const c = client('intruder');
  await c.opened;
  const r1 = await c.send(1, { accId: 'v01-intruder' });
  ck('ALLOW_ACC 拒绝非白名单 accId（S2C_1 code=-4）', r1 && r1.code === -4);
  const r3 = await c.send(3, { str: own.id });
  ck('被拒连接不能再 enterRole（S2C_3 code=-4）', r3 && r3.code === -4);
  c.close();
}

// 2) 归属校验 + 新号跳剧情
{
  const a = client('test1');
  await a.opened;
  const l1 = await a.send(1, { accId: 'test1' });
  ck('白名单 test1 正常登录（S2C_1 code=0）', l1 && l1.code === 0);
  const e1 = await a.send(3, { str: own.id });
  ck('test1 进自己的角色成功', e1 && e1.code === 0);
  const e2 = await a.send(3, { str: other.id });
  ck('test1 跨号进 test2 角色被拒（S2C_3 code=-4）', e2 && e2.code === -4);

  const name = 'v01g' + Date.now().toString(36);
  const cr = await a.send(2, { name, race: 1, vocation: 1, sex: 1 });
  ck('test1 建号成功（S2C_2 code=0）', cr && cr.code === 0);
  const fresh = cr?.d?.players?.find((p) => p.name === name);
  ck('S2C_2 返回新角色', !!fresh);
  if (fresh) {
    const e3 = await a.send(3, { str: fresh.id });
    ck('新角色可进入', e3 && e3.code === 0);
    ck('NEW_ROLE_SKIP_PLOT=1：S2C_3.lookPlot=2（直接跳过剧情）', Number(e3?.d?.lookPlot) === 2);
  }
  a.close();
}

// 3) 重连握手不能洗白 accountId：C2S_35 带别人 accId + 角色，C2S_38 仍必须拒。
{
  const b = client('test1-relogin');
  await b.opened;
  await b.send(1, { accId: 'test1' });
  const r37 = await b.send(35, { reconnetUseId: other.id, accId: 'test2' }, 2500, 37);
  ck('C2S_35 携带与存档不符的 accId 被拒（S2C_37 code=-4）', r37 && r37.code === -4);
  const r38 = await b.send(38, { str: other.id });
  ck('C2S_38 跨号重连被拒（S2C_38 code=-4）', r38 && r38.code === -4);
  ck('跨号重连没有下发任何成功的 S2C_3', !b.allOf(3).some((x) => x.code === 0));
  b.close();
}

// 3b) 未 C2S_1 的连接不能靠 C2S_35 认领别人角色；ALLOW_ACC 也覆盖重连。
{
  const c = client('relogin-claim');
  await c.opened;
  const r37 = await c.send(35, { reconnetUseId: other.id, accId: other.accountId }, 2500, 37);
  ck('未登录连接直接 35 认领角色被 ALLOW_ACC 拒（S2C_37 code=-4）', r37 && r37.code === -4);
  const r38 = await c.send(38, { str: other.id });
  ck('35 被拒后 38 也进不去（S2C_38 code=-4）', r38 && r38.code === -4);
  c.close();
}

// 4) 离线 CDN：命中返回内容，未命中 404（禁止回源）。
const get = (path, timeout = 5000) => new Promise((resolve) => {
  const req = http.get({ host: HOST, port: PORT, path, timeout }, (res) => {
    let body = '';
    res.on('data', (d) => { body += d; });
    res.on('end', () => resolve({ status: res.statusCode, body }));
  });
  req.on('timeout', () => { req.destroy(); resolve({ status: 0, body: '' }); });
  req.on('error', () => resolve({ status: 0, body: '' }));
});
{
  const v = await get('/remote_data/config.ver');
  ck('config.ver 本地直出 94730', v.status === 200 && v.body.trim() === '94730');
  const miss = await get('/remote_data/config/v01-missing-' + Date.now() + '.bin');
  ck('缺失资源在 RES_PROXY_NO_UPSTREAM=1 下 404（不回源）', miss.status === 404);
  ck('TRAFFIC_LOG=off 不产生名为 off 的抓包文件', !existsSync('off'));
}

for (const [n, ok] of checks) console.log((ok ? '  ok  ' : 'FAIL  ') + n);
const pass = checks.filter(([, ok]) => ok).length;
console.log('PASS v01-guards ' + pass + '/' + checks.length);
process.exit(pass === checks.length ? 0 : 1);
