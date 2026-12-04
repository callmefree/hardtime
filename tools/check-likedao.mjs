// tools/check-likedao.mjs - 第 153 轮：LikeDaoYing 世界 Boss / 年兽伙伴钩子
// 用法：
//   node tools/check-likedao.mjs --unit      纯逻辑单测 fubenroom helper（不起服务）
//   PROTO_DIR=hot PORT=9106 node tools/check-likedao.mjs   隔离服 e2e（HOT）
//   PORT=9107 node tools/check-likedao.mjs                  旧表冒烟（OLD，四号全 -1 空帧）
import WebSocket from 'ws';
import protobuf from 'protobufjs';
import { readFileSync } from 'node:fs';

const UNIT = process.argv.includes('--unit');
const NL = String.fromCharCode(10);
const HOT = process.env.TABLE === 'old' ? false : true;
const DIR = HOT ? 'proto/hot/' : 'proto/';
const PORT = Number(process.env.PORT ?? (HOT ? 9106 : 9107));
const HOST = process.env.HOST ?? '127.0.0.1';
const WORLD = process.env.WORLD_FILE ?? (HOT ? 'server/data/world.json' : 'server/data/world.json');
const checks = []; const ck = (n, c) => checks.push([n, !!c]);
const report = (tag) => {
  const pass = checks.filter(([, v]) => v).length;
  for (const [n, v] of checks) console.log((v ? '  ok ' : 'FAIL ') + n);
  console.log('checks ' + pass + '/' + checks.length);
  console.log(pass === checks.length ? 'PASS ' + tag : 'FAIL ' + tag);
  process.exit(pass === checks.length ? 0 : 1);
};

if (UNIT) {
  const F = await import('../server/src/modules/fuben_room/fubenroom.ts');
  const R = await import('../server/src/modules/shared/room/rooms.ts');
  const p = { id: 'test1', name: 'test1', accountId: 'test1', lv: 51, vocation: 1, sex: 1, items: [], money: 0, gold: 0, skills: [] };
  const cat = R.partnerCatalog();
  ck('partnerCatalog 3 个佣兵', cat.length === 3 && cat[0].gid === 'rb-tf-1');
  const t0 = F.mzTeamPayload(p);
  ck('mzTeamPayload 首元素是自己', t0.playerInfo.length === 1 && String(t0.playerInfo[0].playerMsg.id) === p.id);
  ck('mzTeamPayload time 是秒数字符串', String(t0.time) === '300');
  ck('mzAdd 合法伙伴成功', F.mzAdd(p, 'rb-tf-1') === true);
  ck('mzAdd 重复入队幂等', F.mzAdd(p, 'rb-tf-1') === true && F.mzTeamPayload(p).playerInfo.length === 2);
  ck('mzAdd 未知 gid 失败', F.mzAdd(p, 'nope') === false);
  ck('setProgramIndex 写入方案', F.setProgramIndex(p.id, 'rb-tf-1', 2) === 2);
  ck('programIndexOf 读回方案', F.programIndexOf(p.id, 'rb-tf-1') === 2);
  const withPartner = F.mzTeamPayload(p);
  ck('入队后 playerInfo 含伙伴视图', withPartner.playerInfo.length === 2 && String(withPartner.playerInfo[1].playerMsg.id) === 'rb-tf-1');
  ck('mzRemove 合法伙伴成功', F.mzRemove(p, 'rb-tf-1') === true);
  ck('mzRemove 后回单人', F.mzTeamPayload(p).playerInfo.length === 1);
  ck('mzRemove 再次移除失败', F.mzRemove(p, 'rb-tf-1') === false);
  F.mjReset();
  report('likedao-unit');
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const root = protobuf.loadSync(DIR + 'gamepb.proto');
const msgmap = JSON.parse(readFileSync(DIR + 'msgmap.json', 'utf8'));
const world = JSON.parse(readFileSync(WORLD, 'utf8'));
const me = world.players.find((x) => x.accountId === 'test1');
if (!me) { console.log('FAIL likedao (no test1 in ' + WORLD + ')'); process.exit(1); }

const frame = (id, uuid, body) => {
  const b = Buffer.alloc(8 + body.length);
  b.writeInt16LE(body.length + 6, 0); b.writeInt16LE(3, 2); b.writeInt16LE(id, 4); b.writeInt16LE(uuid, 6);
  Buffer.from(body).copy(b, 8); return b;
};
const enc = (id, o) => {
  if (!o) return Buffer.alloc(0);
  const n = msgmap.req[String(id)]; if (!n) return Buffer.alloc(0);
  const t = root.lookupType(n); return Buffer.from(t.encode(t.fromObject(o)).finish());
};
const dec = (id, buf) => {
  const n = msgmap.resp[String(id)]; if (!n) return null;
  const t = root.lookupType(n); return t.toObject(t.decode(buf), { longs: Number, defaults: false });
};
function client(tag) {
  const ws = new WebSocket('ws://' + HOST + ':' + PORT);
  let seq = 700; let netError = false; const got = [];
  let resolveOpen; const opened = new Promise((r) => { resolveOpen = r; });
  ws.on('open', () => resolveOpen());
  ws.on('error', () => { netError = true; resolveOpen(); });
  ws.on('message', (raw) => {
    const b = Buffer.from(raw);
    const id = b.readUInt16LE(6), uuid = b.readUInt16LE(8), code = b.readInt32LE(10), len = b.readInt32LE(0);
    let d = null;
    if (len > 0 && msgmap.resp[String(id)]) { try { d = dec(id, b.subarray(14)); } catch (e) { d = null; } }
    got.push({ id, uuid, code, len, d });
  });
  const send = async (id, o) => { ws.send(frame(id, seq++, enc(id, o))); await sleep(240); };
  const clear = () => { got.length = 0; };
  const last = (id) => { const h = got.filter((x) => x.id === id); return h.length ? h[h.length - 1] : null; };
  return { tag, ws, opened, netError: () => netError, send, clear, last, got };
}
const c = client('A');
await c.opened;
if (c.netError()) { console.log('FAIL likedao ws connect ' + HOST + ':' + PORT); process.exit(1); }
await c.send(1, { accId: 'test1' });
await c.send(3, { str: me.id });
await sleep(200);
const gid = 'rb-tf-1';
if (HOT) {
  // 1788 加伙伴
  c.clear(); await c.send(1788, { strValue: gid, intValue: 3, intValue2: 2 });
  const a = c.last(1788);
  ck('1788 code=0', !!a && a.code === 0);
  ck('1788 MzTeam 非空 playerInfo', Array.isArray(a?.d?.playerInfo) && a.d.playerInfo.length >= 2);
  ck('1788 首元素是自己', String(a?.d?.playerInfo?.[0]?.playerMsg?.id ?? '') === me.id);
  ck('1788 含伙伴 playerMsg.id', a?.d?.playerInfo?.some((v) => String(v?.playerMsg?.id ?? '') === gid) === true);
  ck('1788 time 秒数字符串', Number(a?.d?.time ?? -1) > 0);
  ck('1788 leaderId 自己', String(a?.d?.leaderId ?? '') === me.id);
  // 1790 切方案（ack-only）
  c.clear(); await c.send(1790, { strValue: gid, intValue: 3 });
  const b = c.last(1790);
  ck('1790 code=0', !!b && b.code === 0);
  ck('1790 无 resp 正文', (b?.len ?? -1) <= 0);
  // 1500 年兽切方案（ack-only）
  c.clear(); await c.send(1500, { strValue: gid, intValue: 2 });
  const d = c.last(1500);
  ck('1500 code=0', !!d && d.code === 0);
  ck('1500 无 resp 正文', (d?.len ?? -1) <= 0);
  // 1789 移除伙伴
  c.clear(); await c.send(1789, { strValue: gid, intValue: 5 });
  const e = c.last(1789);
  ck('1789 code=0', !!e && e.code === 0);
  ck('1789 MzTeam 移除伙伴后单人', Array.isArray(e?.d?.playerInfo) && e.d.playerInfo.length === 1);
  // 失败路径：未知 gid
  c.clear(); await c.send(1788, { strValue: 'nope', intValue: 3 });
  const f = c.last(1788);
  ck('1788 未知 gid -> code=-1', !!f && f.code === -1);
  ck('1788 失败回包仍是完整 MzTeam（客户端解引用安全）', Array.isArray(f?.d?.playerInfo) && f.d.playerInfo.length >= 1);
  c.clear(); await c.send(1790, { intValue: 1 });
  ck('1790 空 gid -> code=-1', Number(c.last(1790)?.code ?? 0) === -1);
  c.clear(); await c.send(1500, { intValue: 1 });
  ck('1500 空 gid -> code=-1', Number(c.last(1500)?.code ?? 0) === -1);
  c.clear(); await c.send(1789, { strValue: 'nope', intValue: 5 });
  ck('1789 未知 gid -> code=-1', Number(c.last(1789)?.code ?? 0) === -1);
  // 幂等二次：再次 1788 同伙伴成功
  c.clear(); await c.send(1788, { strValue: gid, intValue: 3 });
  ck('1788 二次加伙伴仍 code=0（幂等）', Number(c.last(1788)?.code ?? -1) === 0);
  ck('1788 二次后 playerInfo 含伙伴', c.last(1788)?.d?.playerInfo?.some((v) => String(v?.playerMsg?.id ?? '') === gid) === true);
} else {
  // OLD 表：四号均无 resp，回 -1 空帧
  for (const id of [1788, 1789, 1790, 1500]) {
    c.clear(); await c.send(id, { strValue: gid, intValue: 3, intValue2: 1 });
    const h = c.last(id);
    ck(id + ' OLD code=-1', !!h && h.code === -1);
    ck(id + ' OLD 空正文', (h?.len ?? -1) <= 0);
  }
}
c.ws.close();
report(HOT ? 'likedao-hot' : 'likedao-old');