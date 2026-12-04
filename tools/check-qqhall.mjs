// tools/check-qqhall.mjs - 第 111 轮 QQ 大厅·坐骑/宠物状态查询族 1363/1371/1372/1373 验证（只读、可复跑）
// 用法：
//   node tools/check-qqhall.mjs --unit                              纯逻辑单测（无需服务）
//   TABLE=hot PORT=9106 WORLD_FILE=/workspace/.tmp/.../world.json node tools/check-qqhall.mjs
// 客户端消费者：client-hot/DaTingManager.ts(1363) + CorraDlg.ts(1371/1372/1373) + CorraInfoDlg.ts(1372/1373)
//   1363 -> IntStrList{list:[{intValue,strValue}],str}  list[].intValue=0 红点恒灭
//   1371 (bodyless) -> CorraInfoList{corraInfoList:[{petId,carry}]}  carry 0 未获得
//   1372 -> 激活坐骑 carry=1；1373 -> 骑乘 carry=2
import WebSocket from 'ws';
import protobuf from 'protobufjs';
import { readFileSync } from 'node:fs';

const UNIT = process.argv.includes('--unit');
const TABLE = process.env.TABLE === 'old' ? 'old' : 'hot';
const DIR = TABLE === 'hot' ? 'proto/hot/' : 'proto/';
const PORT = Number(process.env.PORT ?? 9106);
const HOST = process.env.HOST ?? '127.0.0.1';
const WORLD = process.env.WORLD_FILE ?? 'server/data/world.json';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---- 纯逻辑单测 ----
if (UNIT) {
  const { daTingRolePayload, corraListPayload, corraActivatePayload, corraCarryPayload } = await import('../server/src/modules/activity/qqhall.ts');
  const checks = [];
  const ck = (n, c) => checks.push([n, !!c]);
  const r1363 = daTingRolePayload();
  ck('1363 list 非空', Array.isArray(r1363.list) && r1363.list.length > 0);
  ck('1363 list[].strValue 非空', r1363.list.every((x) => String(x.strValue ?? '') !== ''));
  ck('1363 intValue=0 红点恒灭', r1363.list.every((x) => x.intValue === 0));
  ck('1363 str 占位', typeof r1363.str === 'string');
  const r1371 = corraListPayload();
  ck('1371 corraInfoList 非空', Array.isArray(r1371.corraInfoList) && r1371.corraInfoList.length > 0);
  ck('1371 petId 非空', r1371.corraInfoList.every((x) => String(x.petId ?? '') !== ''));
  ck('1371 carry 全 0 未获得', r1371.corraInfoList.every((x) => x.carry === 0));
  ck('1371 petId 来自 CorralData 配置', r1371.corraInfoList.some((x) => x.petId === '1000001'));
  const firstPet = r1371.corraInfoList[0].petId;
  const r1372 = corraActivatePayload(firstPet);
  ck('1372 目标 carry=1', r1372.corraInfoList.find((x) => x.petId === firstPet)?.carry === 1);
  ck('1372 其余 carry 保持 0', r1372.corraInfoList.filter((x) => x.petId !== firstPet).every((x) => x.carry === 0));
  const r1373 = corraCarryPayload(firstPet);
  ck('1373 目标 carry=2', r1373.corraInfoList.find((x) => x.petId === firstPet)?.carry === 2);
  ck('1373 其余 carry 保持 0', r1373.corraInfoList.filter((x) => x.petId !== firstPet).every((x) => x.carry === 0));
  ck('1372 未知 petId 补行 carry=1', corraActivatePayload('9999999').corraInfoList.find((x) => x.petId === '9999999')?.carry === 1);
  ck('1373 未知 petId 补行 carry=2', corraCarryPayload('9999999').corraInfoList.find((x) => x.petId === '9999999')?.carry === 2);
  const pass = checks.filter(([, v]) => v).length;
  for (const [n, v] of checks) console.log((v ? '  ok ' : 'FAIL ') + n);
  console.log('unit ' + pass + '/' + checks.length);
  console.log(pass === checks.length ? 'PASS qqhall-unit' : 'FAIL qqhall-unit');
  process.exit(pass === checks.length ? 0 : 1);
}

// ---- 端到端 ----
const root = protobuf.loadSync(DIR + 'gamepb.proto');
const msgmap = JSON.parse(readFileSync(DIR + 'msgmap.json', 'utf8'));
const world = JSON.parse(readFileSync(WORLD, 'utf8'));
const hero = world.players.find((p) => p.accountId === 'test1');
if (!hero) { console.log('FAIL qqhall (missing test1 in ' + WORLD + ')'); process.exit(1); }

const frame = (id, uuid, body) => {
  const b = Buffer.alloc(8 + body.length);
  b.writeInt16LE(body.length + 6, 0); b.writeInt16LE(3, 2); b.writeInt16LE(id, 4); b.writeInt16LE(uuid, 6);
  Buffer.from(body).copy(b, 8); return b;
};
const enc = (id, o) => { const n = msgmap.req[String(id)]; if (!n || o === null) return Buffer.alloc(0); const t = root.lookupType(n); return Buffer.from(t.encode(t.fromObject(o)).finish()); };
const dec = (id, buf) => { const n = msgmap.resp[String(id)]; if (!n) return null; const t = root.lookupType(n); return t.toObject(t.decode(buf), { longs: Number, defaults: false }); };
const WATCH = new Set([1363, 1371, 1372, 1373]);
function client() {
  const ws = new WebSocket('ws://' + HOST + ':' + PORT);
  let seq = 910; let netError = false;
  const got = [];
  let resolveOpen; const opened = new Promise((r) => { resolveOpen = r; });
  ws.on('open', () => resolveOpen());
  ws.on('error', () => { netError = true; resolveOpen(); });
  ws.on('message', (raw) => {
    const b = Buffer.from(raw); const id = b.readUInt16LE(6);
    if (!WATCH.has(id)) return;
    let d = null; try { d = b.length > 14 ? dec(id, b.subarray(14)) : null; } catch (e) { d = null; }
    got.push({ id, uuid: b.readUInt16LE(8), code: b.readInt32LE(10), d });
  });
  const send = async (id, o) => { ws.send(frame(id, seq++, enc(id, o))); };
  const clear = () => { got.length = 0; };
  return { ws, send, clear, got, opened, netError: () => netError };
}
const waitF = async (fn, ms = 3000) => {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) { const r = fn(); if (r) return r; await sleep(40); }
  return null;
};
const resps = (c, id) => c.got.filter((f) => f.id === id && f.uuid !== 0 && f.code === 0);

const a = client();
await a.opened;
if (a.netError()) { console.log('FAIL qqhall (ws connect error ' + HOST + ':' + PORT + ')'); process.exit(1); }
const checks = [];
const ck = (n, v) => checks.push([n, !!v]);

await a.send(1, { accId: 'test1' });
await a.send(3, { str: hero.id });
await waitF(() => a.got.length > 0);
await sleep(150);

// 1363 大厅角色奖励面板态
a.clear(); await a.send(1363, null);
const d1363 = await waitF(() => resps(a, 1363)[0]?.d);
ck('1363 resp IntStrList', !!d1363 && Array.isArray(d1363.list));
ck('1363 list 非空', (d1363?.list ?? []).length > 0);
ck('1363 intValue=0 红点恒灭', (d1363?.list ?? []).every((x) => x.intValue === 0));

// 1371 坐骑列表（bodyless）
a.clear(); await a.send(1371, null);
const d1371 = await waitF(() => resps(a, 1371)[0]?.d);
ck('1371 resp CorraInfoList', !!d1371 && Array.isArray(d1371.corraInfoList));
ck('1371 corraInfoList 非空', (d1371?.corraInfoList ?? []).length > 0);
ck('1371 petId 来自配置', (d1371?.corraInfoList ?? []).some((x) => x.petId === '1000001'));
ck('1371 carry 全 0 未获得', (d1371?.corraInfoList ?? []).every((x) => x.carry === 0));

// 1372 激活坐骑
const pet = (d1371?.corraInfoList ?? [])[0]?.petId ?? '1000001';
a.clear(); await a.send(1372, { str: pet });
const d1372 = await waitF(() => resps(a, 1372)[0]?.d);
ck('1372 resp CorraInfoList', !!d1372 && Array.isArray(d1372.corraInfoList));
ck('1372 目标 carry=1', (d1372?.corraInfoList ?? []).find((x) => x.petId === pet)?.carry === 1);

// 1373 骑乘坐骑
a.clear(); await a.send(1373, { str: pet });
const d1373 = await waitF(() => resps(a, 1373)[0]?.d);
ck('1373 resp CorraInfoList', !!d1373 && Array.isArray(d1373.corraInfoList));
ck('1373 目标 carry=2', (d1373?.corraInfoList ?? []).find((x) => x.petId === pet)?.carry === 2);

const pass = checks.filter(([, v]) => v).length;
for (const [n, v] of checks) console.log((v ? '  ok ' : 'FAIL ') + n);
console.log('TABLE=' + TABLE + ' HOST=' + HOST + ':' + PORT + ' checks ' + pass + '/' + checks.length);
const ok = pass === checks.length && !a.netError();
console.log(ok ? 'PASS qqhall' : 'FAIL qqhall');
a.ws.close();
process.exit(ok ? 0 : 1);
