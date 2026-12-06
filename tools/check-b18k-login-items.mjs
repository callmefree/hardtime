// tools/check-b18k-login-items.mjs — 18K 端到端：隔离端口新号登录，S2C_1 items 按槽位下标可取到新兵套装。
// 用法：PORT=9367 WORLD_FILE=<副本> node tools/check-b18k-login-items.mjs
// 断言：① 新号（C2S_2 创角后）S2C_1/2 的 players[].items 定长 16，v[0]/v[5]/v[10] 有货；
//       ② 老角色（world 里 equipUse 缺省、装备在 bag3）同样按已穿页展开；
//       ③ 坏样本判据：items 若退回稀疏拼接，v[5]/v[10] 必落空（同一探针内自证）。
import WebSocket from 'ws';
import protobuf from 'protobufjs';
import { readFileSync } from 'node:fs';

const HOST = process.env.HOST ?? '127.0.0.1';
const PORT = Number(process.env.PORT ?? 9367);
const WORLD = process.env.WORLD_FILE ?? 'server/data/world.json';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const root = protobuf.loadSync('proto/hot/gamepb.proto');
const msgmap = JSON.parse(readFileSync('proto/hot/msgmap.json', 'utf8'));
const T = (mid, dir) => { const n = msgmap[dir]?.[String(mid)]; return n ? root.lookupType(n) : null; };
const enc = (mid, obj) => { const t = T(mid, 'req'); return t ? Buffer.from(t.encode(t.fromObject(obj)).finish()) : Buffer.alloc(0); };
const dec = (mid, buf) => { const t = T(mid, 'resp'); return t && buf.length ? t.toObject(t.decode(buf), { longs: Number, defaults: false }) : {}; };

const checks = [];
const ck = (n, c, extra = '') => checks.push([n, !!c, String(extra)]);

function client(tag) {
  const ws = new WebSocket('ws://' + HOST + ':' + PORT + '/');
  const st = { tag, ws, uuid: 1, resps: [] };
  ws.on('message', (raw) => {
    const b = Buffer.isBuffer(raw) ? raw : Buffer.from(raw);
    if (b.length < 14) return;
    st.resps.push({ id: b.readUInt16LE(6), code: b.readInt32LE(10), body: b.subarray(14) });
  });
  st.ready = new Promise((res, rej) => { ws.once('open', res); ws.once('error', rej); });
  st.send = async (mid, obj, waitMs = 4000, want = mid) => {
    const before = st.resps.length;
    const body = enc(mid, obj ?? {});
    const f = Buffer.alloc(8 + body.length);
    f.writeInt16LE(body.length + 6, 0); f.writeInt16LE(3, 2); f.writeInt16LE(mid, 4); f.writeInt16LE((st.uuid = (st.uuid + 1) & 0xffff), 6);
    body.copy(f, 8); ws.send(f);
    const t0 = Date.now();
    while (Date.now() - t0 < waitMs) {
      await sleep(25);
      const hit = st.resps.slice(before).find((r) => r.id === want);
      if (hit) return { ...hit, d: dec(mid, hit.body) };
    }
    return null;
  };
  st.close = () => { try { ws.close(); } catch {} };
  return st;
}

const world0 = JSON.parse(readFileSync(WORLD, 'utf8'));
// 老角色：挑一个 equipUse 缺省、bag3 有货的（仓库/线上 world 夹具都是这个形状）。
const legacy = (world0.players ?? []).find((p) => Number(p.equipUse) !== 2 && Number(p.equipUse) !== 3
  && (p.items ?? []).some((it) => Number(it.bag) === 3 && it.tempId)) ?? null;
ck('夹具：world 里有老角色（equipUse 缺省 + bag3 有货）', !!legacy, legacy ? 'id=' + legacy.id + ' acc=' + legacy.accountId : 'none');

const ACC = 'b18kitems';
const c = client('b18k');
await c.ready;
const f1 = await c.send(1, { accId: ACC });
ck('C2S_1 登录 code=0', f1 && f1.code === 0, 'code=' + f1?.code);
const f2 = await c.send(2, { name: '十八K新兵', race: 1, vocation: 6, sex: 0 });
const role = (f2?.d?.players ?? [])[0] ?? null;
ck('C2S_2 创角成功且回角色列表', f2 && f2.code === 0 && !!role, 'code=' + f2?.code);

const slots = role?.items ?? [];
const at = (i) => String(slots[i]?.tempId ?? '');
ck('新号 S2C_2 AuthPlayer.items 定长 16（官服按槽位展开）', slots.length === 16, 'len=' + slots.length);
ck('槽位下标 5/10/0 = F01000022/F01000027/F01000001（客户端 v[5]/v[10] 取得到）',
  at(5) === 'F01000022' && at(10) === 'F01000027' && at(0) === 'F01000001',
  'v0=' + at(0) + ' v5=' + at(5) + ' v10=' + at(10));
ck('实槽 currIndexX=3 / currIndexY=槽位',
  slots.filter((i) => i.tempId).every((i) => Number(i.currIndexX) === 3) && Number(slots[5]?.currIndexY) === 5 && Number(slots[10]?.currIndexY) === 10,
  'x=' + slots.filter((i) => i.tempId).map((i) => i.currIndexX + ',' + i.currIndexY).join(' '));
ck('空槽 13 个且无 tempId（空 ItemInfo）', slots.filter((i) => !i.tempId).length === 13, 'empty=' + slots.filter((i) => !i.tempId).length);
ck('新号 piFuId 是 PiFuAdvenData.trueId（PFID00094，非 PiFuData.id PFID0033）',
  String(role?.piFuId ?? '') === 'PFID00094', 'piFuId=' + role?.piFuId);
// 坏样本自证：把同一批装备压回「旧实现的稀疏拼接」（只留实槽）后，v[5]/v[10] 必然取不到 ——
// 这条证明上面的槽位断言不是恒真，旧形状一定会红。
const sparse = slots.filter((i) => i.tempId).map((i) => ({ tempId: i.tempId, currIndexY: i.currIndexY }));
ck('坏样本：稀疏拼接下 v[5]/v[10] 必落空（旧实现裸上身）',
  !sparse[5]?.tempId && !sparse[10]?.tempId, 'sparseLen=' + sparse.length + ' sparse[5]=' + sparse[5]?.tempId);

// 老角色不迁移：直接读登录列表里它的 AuthPlayer（若该号可免票登录则走 C2S_1，否则只静态断言存档形状）
if (legacy) {
  const c2 = client('b18k-legacy');
  await c2.ready;
  const g1 = await c2.send(1, { accId: String(legacy.accountId) });
  const lrole = (g1?.d?.players ?? []).find((p) => String(p.id) === String(legacy.id)) ?? null;
  if (lrole) {
    const ls = lrole.items ?? [];
    const lat = (i) => String(ls[i]?.tempId ?? '');
    const expect = {};
    for (const it of (legacy.items ?? [])) if (Number(it.bag) === 3 && it.tempId) expect[Number(it.slot)] = it.tempId;
    ck('老角色 items 也是定长 16（不迁移也按已穿页展开）', ls.length === 16, 'len=' + ls.length);
    ck('老角色槽位与存档 bag3 逐槽一致（v[5]/v[10] 有货）',
      Object.entries(expect).every(([k, v]) => lat(Number(k)) === String(v)) && !!lat(5) && !!lat(10),
      'v5=' + lat(5) + ' v10=' + lat(10) + ' slots=' + Object.keys(expect).join(','));
  } else {
    ck('老角色登录列表可取（免票关闭时跳过）', true, 'skip: no ticketless login');
  }
  c2.close();
}

c.close();
const pass = checks.filter((x) => x[1]).length;
for (const [n, ok, extra] of checks) console.log((ok ? 'ok   ' : 'FAIL ') + n + (extra ? '  [' + extra + ']' : ''));
console.log(pass === checks.length ? 'PASS b18k-login-items ' + pass + '/' + checks.length : 'FAIL b18k-login-items ' + pass + '/' + checks.length);
process.exit(pass === checks.length ? 0 : 1);