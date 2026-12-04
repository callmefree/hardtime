// tools/check-partnerslot.mjs - 第 171 轮：伙伴技能方案 199 / 魔核方案 1300 上场
// 用法：
//   node tools/check-partnerslot.mjs --unit
//   PROTO_DIR=hot PORT=9100 node tools/check-partnerslot.mjs
//   TABLE=old PORT=9107 PROTO_DIR=proto node tools/check-partnerslot.mjs   （旧表空 ack 冒烟）
// 断言依据（client-hot 实测）：
//   SkillPartnerOptionsView.onSkillSetUsed(code, body)：只有 code==0 且 body.intValue2==scene 且
//   body.strValue==roleId(伙伴 id) 时把 _usedIdx = body.intValue 并刷新；MagicPartnerOptionsView 同构。
//   队友消费者（FubenHuobanView.onHuobanSkillUse 等）用 strValue 反查 HuoBanSetInfoMap 写 skillIdx，
//   因此服务端必须把同一条回显扇出给同场景的其他连接。
import WebSocket from 'ws';
import protobuf from 'protobufjs';
import { readFileSync } from 'node:fs';

const UNIT = process.argv.includes('--unit');

if (UNIT) {
  const S = await import('../server/src/modules/shared/partner/partnerslot.ts');
  const F = await import('../server/src/modules/fuben_room/fubenroom.ts');
  const checks = [];
  const ck = (n, c) => checks.push([n, !!c]);

  const ids = S.psPartnerIds();
  ck('psPartnerIds() 与 partnerCatalog 一致（3 个佣兵）', ids.length === 3);
  ck('psPartnerIds() 含 rb-tf-1', ids.includes('rb-tf-1'));
  ck('psIsPartnerId 认目录里的 id', S.psIsPartnerId('rb-tf-2') === true);
  ck('psIsPartnerId 拒未知 id', S.psIsPartnerId('rb-zz-9') === false);
  ck('psIsPartnerId 拒空串', S.psIsPartnerId('') === false);

  ck('psValidIdx 0 / 9 合法', S.psValidIdx(0) === true && S.psValidIdx(9) === true);
  ck('psValidIdx 10 / -1 / 1.5 非法', S.psValidIdx(10) === false && S.psValidIdx(-1) === false && S.psValidIdx(1.5) === false);

  const pay = S.psPayload(2, 1, 'rb-tf-1');
  ck('psPayload 字段是 intValue/intValue2/strValue', pay.intValue === 2 && pay.intValue2 === 1 && pay.strValue === 'rb-tf-1');

  const p = { id: 'owner-1', partnerSlot: {} };
  ck('空台账 psGet 返回 -1', S.psGet(p, 'skill', 1, 'rb-tf-1') === -1);
  ck('psSet 合法写入返回 true', S.psSet(p, 'skill', 1, 'rb-tf-1', 2) === true);
  ck('psGet 读回写入值', S.psGet(p, 'skill', 1, 'rb-tf-1') === 2);
  ck('skill 方案写穿 fubenroom.programIndexOf', F.programIndexOf('owner-1', 'rb-tf-1') === 2);
  ck('scene 相互隔离（scene 4 仍为 -1）', S.psGet(p, 'skill', 4, 'rb-tf-1') === -1);
  ck('kind 相互隔离（moneng 仍为 -1）', S.psGet(p, 'moneng', 1, 'rb-tf-1') === -1);
  ck('同一伙伴不同 scene 可分别记录', S.psSet(p, 'skill', 4, 'rb-tf-1', 1) === true
    && S.psGet(p, 'skill', 4, 'rb-tf-1') === 1 && S.psGet(p, 'skill', 1, 'rb-tf-1') === 2);
  ck('psSet 拒未知伙伴', S.psSet(p, 'skill', 1, 'rb-zz-9', 1) === false);
  ck('psSet 拒越界序号', S.psSet(p, 'skill', 1, 'rb-tf-1', 99) === false);
  ck('psSet 拒空 player', S.psSet(null, 'skill', 1, 'rb-tf-1', 1) === false);

  // 技能方案写穿到 fubenroom 的 programIndex（S2C_200 读它）
  ck('最近一次 skill 写入覆盖 programIndexOf（scene4 idx1）', F.programIndexOf('owner-1', 'rb-tf-1') === 1);
  const before = F.programIndexOf('owner-1', 'rb-tf-2');
  S.psSet(p, 'moneng', 1, 'rb-tf-2', 3);
  ck('moneng 方案不改技能台账', F.programIndexOf('owner-1', 'rb-tf-2') === before);

  const list = S.psListOf(p, 'skill');
  ck('psListOf(skill) 只列技能台账', list.length === 2 && list.every((r) => Number.isFinite(r.scene) && r.partnerId.startsWith('rb-tf-')));
  ck('psListOf(skill) 带 scene 与 idx', list.some((r) => r.scene === 1 && r.partnerId === 'rb-tf-1' && r.idx === 2));
  ck('psListOf(moneng) 只列魔核台账', S.psListOf(p, 'moneng').length === 1);

  let pass = 0;
  for (const [n, c] of checks) { if (c) pass++; else console.log('FAIL ' + n); }
  console.log((pass === checks.length ? 'PASS' : 'FAIL') + ' partnerslot-unit ' + pass + '/' + checks.length);
  process.exit(pass === checks.length ? 0 : 1);
}

// ---- 端到端 ----
const TABLE = process.env.TABLE === 'old' ? 'old' : 'hot';
const DIR = TABLE === 'old' ? 'proto/' : 'proto/hot/';
const PORT = Number(process.env.PORT ?? 9100);
const HOST = process.env.HOST ?? '127.0.0.1';
const WORLD = process.env.WORLD_FILE ?? 'server/data/world.json';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const root = protobuf.loadSync(DIR + 'gamepb.proto');
const msgmap = JSON.parse(readFileSync(DIR + 'msgmap.json', 'utf8'));
const world = JSON.parse(readFileSync(WORLD, 'utf8'));
const p1 = world.players.find((x) => x.accountId === 'test1');
const p2 = world.players.find((x) => x.accountId === 'test2');
if (!p1 || !p2) { console.log('FAIL partnerslot (missing test1/test2 in ' + WORLD + ')'); process.exit(1); }

const frame = (id, uuid, body) => {
  const b = Buffer.alloc(8 + body.length);
  b.writeInt16LE(body.length + 6, 0); b.writeInt16LE(3, 2); b.writeInt16LE(id, 4); b.writeInt16LE(uuid, 6);
  Buffer.from(body).copy(b, 8); return b;
};
const enc = (id, o) => {
  if (o === null || o === undefined) return Buffer.alloc(0);
  const n = msgmap.req[String(id)];
  if (!n) return Buffer.alloc(0);
  const t = root.lookupType(n);
  return Buffer.from(t.encode(t.fromObject(o)).finish());
};
const dec = (id, buf) => { const n = msgmap.resp[String(id)]; if (!n) return null; const t = root.lookupType(n); return t.toObject(t.decode(buf), { longs: Number, defaults: false }); };

function client(tag) {
  const ws = new WebSocket('ws://' + HOST + ':' + PORT);
  let seq = 900; let netError = false;
  const got = [];
  let resolveOpen; const opened = new Promise((r) => { resolveOpen = r; });
  ws.on('open', () => resolveOpen());
  ws.on('error', () => { netError = true; resolveOpen(); });
  ws.on('message', (raw) => {
    const b = Buffer.from(raw);
    const len = b.readInt32LE(0); const id = b.readUInt16LE(6);
    const uuid = b.readUInt16LE(8); const code = b.readInt32LE(10);
    let d = null;
    if (msgmap.resp[String(id)] && b.length >= 14) { try { d = dec(id, b.subarray(14)); } catch (e) { d = null; } }
    got.push({ id, uuid, code, len, d });
  });
  const send = async (id, o) => { ws.send(frame(id, seq++, enc(id, o))); await sleep(300); };
  const clear = () => { got.length = 0; };
  const hits = (mid) => got.filter((x) => x.id === mid);
  return { tag, ws, send, clear, hits, got, opened, netError: () => netError };
}
const login = async (c, accId, roleId) => { await c.send(1, { accId }); await c.send(3, { str: roleId }); };

const A = client('A'), B = client('B');
await Promise.all([A.opened, B.opened]);
if (A.netError() || B.netError()) { console.log('FAIL partnerslot (ws connect error ' + HOST + ':' + PORT + ')'); process.exit(1); }

const checks = []; const ck = (n, c) => checks.push([n, !!c]);
const lastAny = (c, mid) => { const h = c.hits(mid); return h.length ? h[h.length - 1] : null; };
const clearAll = () => { A.clear(); B.clear(); };

await login(A, 'test1', p1.id);
await login(B, 'test2', p2.id);

if (TABLE === 'old') {
  clearAll(); await A.send(199, { intValue: 2, intValue2: 1, strValue: 'rb-tf-1' });
  ck('OLD 199 空 ack code=0', Number(lastAny(A, 199)?.code ?? -1) === 0);
  ck('OLD 199 无响应正文', (lastAny(A, 199)?.len ?? 0) === 0);
  clearAll(); await A.send(1300, { intValue: 1, intValue2: 8, strValue: 'rb-tf-2' });
  ck('OLD 1300 空 ack code=0', Number(lastAny(A, 1300)?.code ?? -1) === 0);
  ck('OLD 1300 无响应正文', (lastAny(A, 1300)?.len ?? 0) === 0);
  ck('OLD 全程无 S2C_20 错误帧', A.hits(20).length === 0 && B.hits(20).length === 0);
  let pass = 0;
  for (const [n, c] of checks) { if (c) pass++; else console.log('FAIL ' + n); }
  console.log((pass === checks.length ? 'PASS' : 'FAIL') + ' partnerslot old ' + pass + '/' + checks.length);
  process.exit(pass === checks.length ? 0 : 1);
}

// 1) 技能方案 199：A 给 rb-tf-1 选方案 2（副本 scene=1）
clearAll(); await A.send(199, { intValue: 2, intValue2: 1, strValue: 'rb-tf-1' });
const a199 = lastAny(A, 199);
ck('199 回包 code=0', Number(a199?.code ?? -1) === 0);
ck('199 回显 intValue=2', Number(a199?.d?.intValue ?? -1) === 2);
ck('199 回显 intValue2=1（scene）', Number(a199?.d?.intValue2 ?? -1) === 1);
ck('199 回显 strValue=rb-tf-1', String(a199?.d?.strValue ?? '') === 'rb-tf-1');
const b199 = lastAny(B, 199);
ck('199 扇出给同场景队友（uuid=0）', Number(b199?.uuid ?? -1) === 0);
ck('199 扇出载荷与回显一致', Number(b199?.d?.intValue ?? -1) === 2 && String(b199?.d?.strValue ?? '') === 'rb-tf-1');

// 2) 魔核方案 1300：A 给 rb-tf-2 选方案 1（暗影战场 scene=8）
clearAll(); await A.send(1300, { intValue: 1, intValue2: 8, strValue: 'rb-tf-2' });
const a1300 = lastAny(A, 1300);
ck('1300 回包 code=0', Number(a1300?.code ?? -1) === 0);
ck('1300 回显 intValue=1 / scene=8 / rb-tf-2', Number(a1300?.d?.intValue ?? -1) === 1
  && Number(a1300?.d?.intValue2 ?? -1) === 8 && String(a1300?.d?.strValue ?? '') === 'rb-tf-2');
ck('1300 扇出给同场景队友', (lastAny(B, 1300)?.len ?? 0) > 0);

// 3) 失败路径：未知伙伴 / 越界序号
clearAll(); await A.send(199, { intValue: 1, intValue2: 1, strValue: 'rb-zz-9' });
ck('未知伙伴 id 回 code=-1', Number(lastAny(A, 199)?.code ?? 0) === -1);
clearAll(); await A.send(199, { intValue: 99, intValue2: 1, strValue: 'rb-tf-1' });
ck('越界序号回 code=-1', Number(lastAny(A, 199)?.code ?? 0) === -1);

// 4) 写穿校验：200 查询里 rb-tf-1 的 skillIdx 应为 2
clearAll(); await A.send(200, { it: 1 });
const ysl = lastAny(A, 200)?.d ?? {};
const row = (ysl.skillSetInfo ?? []).find((r) => r.id === 'rb-tf-1');
ck('200 SkillYuSheList 里 rb-tf-1 的 skillIdx=2（199 写穿）', Number(row?.skillIdx ?? -1) === 2);
ck('200 每个伙伴都带 skillPrograms（客户端按下标取）', (ysl.skillSetInfo ?? []).every((r) => (r.skillPrograms ?? []).length >= 1));

// 5) 幂等：同参数重复提交仍 code=0 且状态不变
clearAll(); await A.send(199, { intValue: 2, intValue2: 1, strValue: 'rb-tf-1' });
ck('重复提交同一方案仍 code=0', Number(lastAny(A, 199)?.code ?? -1) === 0);
clearAll(); await A.send(200, { it: 1 });
const ysl2 = lastAny(A, 200)?.d ?? {};
ck('重复提交后 skillIdx 仍为 2', Number((ysl2.skillSetInfo ?? []).find((r) => r.id === 'rb-tf-1')?.skillIdx ?? -1) === 2);

ck('全程无 S2C_20 错误帧', A.hits(20).length === 0 && B.hits(20).length === 0);

let pass = 0;
for (const [n, c] of checks) { if (c) pass++; else console.log('FAIL ' + n); }
console.log((pass === checks.length ? 'PASS' : 'FAIL') + ' partnerslot ' + TABLE + ' ' + pass + '/' + checks.length);
process.exit(pass === checks.length ? 0 : 1);
