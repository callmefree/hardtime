import { readServerSource } from './lib/server-src.mjs';
import { guarded, handlerBody } from './lib/probe-anchor.mjs';
// tools/check-quickbar.mjs — 第228轮 C2S_188 快捷技能栏真实化探针（单元 + 隔离 e2e）。
// 单元：node tools/check-quickbar.mjs --unit
// e2e ：QUICKBAR_E2E=1 PORT=9120 PROTO_DIR=hot WORLD_FILE=<副本> node tools/check-quickbar.mjs
import { readFileSync } from 'node:fs';
import WebSocket from 'ws';
import protobuf from 'protobufjs';

const UNIT = process.argv.includes('--unit');
const DIR = (process.env.PROTO_DIR === 'hot' ? 'proto/hot/' : 'proto/');
const PORT = Number(process.env.PORT ?? 9100);
const HOST = process.env.HOST ?? '127.0.0.1';
const WORLD = process.env.WORLD_FILE ?? 'server/data/world.json';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let pass = 0, fail = 0;
const t = (name, cond, extra) => { if (cond) pass++; else { fail++; console.log('FAIL ' + name + (extra ? ' :: ' + extra : '')); } };

// r340（§21.14.3 第 5 行）：切片统一走 tools/lib/probe-anchor.mjs 的「锚点必中」。
// 旧写法 at/end 任一为 -1 ⇒ body='' ⇒ U2（!includes '10004'）等负向断言恒真（假绿）。
// 现在：锚点/终点失配或切片过短 ⇒ 每条依赖该体的断言判 fail（extra=anchor missing）。
// 行为化的 188 断言见 test/behavior/quickbar188.test.mjs（驱动 resolveHandler(188) 真跑）。
const SRC = readServerSource();
const a188 = handlerBody(SRC, '  188: (d, ctx, uuid) => {', { minLines: 6 });
const body = a188.body;
const codeOnly = body.split('\n').filter((l) => !l.trim().startsWith('//')).join('\n');
const tb = guarded(t);
t('U1 188 handler 锚点必中且不是单行回显', a188.ok, a188.reason || ('lines=' + body.split('\n').length));
tb(a188, 'U2 不再硬编码 skillId 10004', !codeOnly.includes("'10004'") && !codeOnly.includes('\"10004\"'));
tb(a188, 'U3 写入真存档 p.skillQuick', codeOnly.includes('p.skillQuick = rows'));
tb(a188, 'U4 上传值参与过滤（不再只用 _d）', codeOnly.includes('d?.skillQuick') && !body.includes('(_d,'));
tb(a188, 'U5 落盘 world.save', codeOnly.includes('world.save()'));
tb(a188, 'U6 空列表只回 code=-1（不发 0 字节 code=0 帧）', codeOnly.includes('ackCode(ctx, 188, -1, uuid)'));
const store = readFileSync('server/src/core/store.ts', 'utf8');
t('U7 store 有 skillQuick 字段', store.includes('skillQuick?:'));
t('U8 登录载荷带 skillQuick', SRC.includes('skillQuick: p.skillQuick ?? []'));
// 第 228 轮复核 P1：196 的 skillQuick 会被客户端 SkillManager.skillOrderUseResp 拿去 initSkillQuickData
// （先 clear 整张快捷栏再按 196 重建），硬编码单格会把 188 保存的栏位整体顶掉。
t('U8b 196 下发 p.skillQuick 真台账（不再硬编码单格）', SRC.includes('p.skillQuick') && !/skillQuick:\s*\[\{\s*index:\s*0,\s*skillId:\s*'10004'\s*\}\s*\]\s*,?\s*\n\s*\}\s*,\s*0,\s*0\);/.test(SRC));
// r362 Batch 18B（P0）：旧 U8c 钉的是「空栏时 196 兜底一格 10004」——那正是 setskill 引导不触发的真根因：
// 196 走 QuickBarManager.initSkillQuickData（先 clear 再灌入）⇒ 首登 0.8s 后 skillQuickMap.size 从 0 变 1，
// 而引导入口条件是 `0==skillQuickMap.size`（client-hot/PlayerControl.ts onFrame）。改成钉「空栏不发 196」。
const b196 = handlerBody(SRC, '  {\n    const quick = Array.isArray(p?.skillQuick)', { minLines: 6 });
t('U8c 196 锚点必中', b196.ok, b196.reason || ('lines=' + b196.body.split('\n').length));
t('U8c 空栏不发 196（不再用单格 10004 兜底）',
  !SRC.includes(": [{ index: 0, skillId: '10004' }]") && b196.body.includes('skip-empty'));
const hotProto = readFileSync('proto/hot/gamepb.proto', 'utf8');
const oldProto = readFileSync('proto/hot/gamepb.proto', 'utf8');
t('U9 两版 proto 的 LoginPlayerExtendRes 都有 tag11 skillQuick', /repeated SkillQuick skillQuick = 11;/.test(hotProto) && /repeated SkillQuick skillQuick = 11;/.test(oldProto));
t('U10 SkillQuick 字段是 index/skillId/auto', /message SkillQuick \{\s*int32 index = 1;\s*string skillId = 2;\s*int32 auto = 3;/.test(hotProto));

if (UNIT) { console.log((fail === 0 ? 'QUICKBAR_UNIT OK' : 'QUICKBAR_UNIT FAIL') + ' pass=' + pass + ' fail=' + fail); process.exit(fail === 0 ? 0 : 1); }
if (process.env.QUICKBAR_E2E !== '1') { console.log('QUICKBAR_UNIT OK pass=' + pass + ' fail=' + fail + ' (e2e SKIP)'); process.exit(fail === 0 ? 0 : 1); }

const root = protobuf.loadSync(DIR + 'gamepb.proto');
const msgmap = JSON.parse(readFileSync(DIR + 'msgmap.json', 'utf8'));
const w0 = JSON.parse(readFileSync(WORLD, 'utf8'));
const pool = w0.players.filter((p) => p.accountId === 'test1');
if (!pool.length) { console.log('FAIL quickbar (missing test1 in ' + WORLD + ')'); process.exit(1); }
const ME = pool.slice().sort((a, b) => ((b.items || []).length - (a.items || []).length))[0];

const WATCH = new Set([4, 188]);
const frame = (id, uuid, body) => {
  const b = Buffer.alloc(8 + body.length);
  b.writeInt16LE(body.length + 6, 0); b.writeInt16LE(3, 2); b.writeInt16LE(id, 4); b.writeInt16LE(uuid, 6);
  Buffer.from(body).copy(b, 8); return b;
};
const enc = (id, o) => {
  const n = msgmap.req[String(id)];
  if (!n || o === null) return Buffer.alloc(0);
  const ty = root.lookupType(n);
  try { return Buffer.from(ty.encode(ty.fromObject(o)).finish()); } catch { return Buffer.alloc(0); }
};
const dec = (id, buf) => {
  const n = msgmap.resp[String(id)];
  if (!n) return null;
  const ty = root.lookupType(n);
  try { return ty.toObject(ty.decode(buf), { longs: Number, defaults: false }); } catch { return null; }
};
function newClient() {
  const ws = new WebSocket('ws://' + HOST + ':' + PORT);
  const got = [];
  let seq = 9600;
  let openResolve;
  const opened = new Promise((r) => { openResolve = r; });
  ws.on('open', () => openResolve());
  ws.on('error', () => openResolve());
  ws.on('message', (raw) => {
    const b = Buffer.from(raw); const id = b.readUInt16LE(6);
    if (!WATCH.has(id)) return;
    let d = null; try { d = b.length > 14 ? dec(id, b.subarray(14)) : null; } catch { d = null; }
    got.push({ id, code: b.readInt32LE(10), len: b.length, d });
  });
  const sendRaw = (id, o) => { const u = seq++; ws.send(frame(id, u, enc(id, o))); return u; };
  const send = async (id, o, wait = 250) => { sendRaw(id, o); await sleep(wait); };
  const clear = () => { got.length = 0; };
  const frames = (id) => got.filter((x) => x.id === id);
  const waitOne = async (id, ms = 4000) => {
    const t0 = Date.now();
    while (Date.now() - t0 < ms) { const f = frames(id); if (f.length) return f[f.length - 1]; await sleep(40); }
    return null;
  };
  const login = async () => { await send(1, { accId: 'test1' }); await send(3, { str: ME.id }, 900); };
  return { ws, got, send, sendRaw, clear, frames, waitOne, login, opened, close: () => ws.close() };
}
const rows = (f) => ((f && f.d && f.d.skillQuick) || []).map((x) => [Number(x.index), String(x.skillId)]).sort((a, b) => a[0] - b[0]);
const norm = (a) => a.slice().sort((x, y) => x[0] - y[0]);

const A = newClient();
await A.opened;
await A.login();
const f4a = A.frames(4).slice(-1)[0];
t('e1 登录回 S2C_4', !!f4a);
const disk0 = (JSON.parse(readFileSync(WORLD, 'utf8')).players.find((p) => p.id === ME.id) || {}).skillQuick;
t('e2 登录载荷 skillQuick == 存档值', JSON.stringify(rows(f4a)) === JSON.stringify(norm((disk0 || []).map((x) => [Number(x.index), String(x.skillId)]))), JSON.stringify(rows(f4a)) + ' disk=' + JSON.stringify(disk0));

const V1 = [{ index: 0, skillId: '100001', auto: 1 }, { index: 3, skillId: '200002', auto: 0 }];
A.clear();
A.sendRaw(188, { skillQuick: V1 });
const r1 = await A.waitOne(188, 4000);
t('e3 上传后回 188 code=0', !!r1 && r1.code === 0, JSON.stringify(r1 && { code: r1.code }));
t('e4 回包就是上传值（排序后）', JSON.stringify(rows(r1)) === JSON.stringify([[0, '100001'], [3, '200002']]), JSON.stringify(rows(r1)));

const V2 = [{ index: 2, skillId: '300003' }, { index: 99, skillId: '400004' }, { index: 4, skillId: 'xyz' }, { index: 5, skillId: '' }];
A.clear();
A.sendRaw(188, { skillQuick: V2 });
const r2 = await A.waitOne(188, 4000);
t('e5 非法项被过滤，只剩 index=2', !!r2 && r2.code === 0 && JSON.stringify(rows(r2)) === JSON.stringify([[2, '300003']]), JSON.stringify(rows(r2)));

const B = newClient();
await B.opened;
await B.login();
const f4b = B.frames(4).slice(-1)[0];
// 客户端每次改动上传的是「整栏快照」（saveSkillQuickData 遍历 skillQuickMap 全量），故服务端是整体替换语义：
// 第二次上传只带 index=2 ⇒ 重登后栏位只剩 index=2，而不是两次的并集。
t('e6 重登后保留最后一次上传（整体替换语义）', JSON.stringify(rows(f4b)) === JSON.stringify([[2, '300003']]), JSON.stringify(rows(f4b)));

B.clear();
B.sendRaw(188, { skillQuick: [] });
const r3 = await B.waitOne(188, 4000);
t('e7 清空上传回 code=-1', !!r3 && r3.code === -1, JSON.stringify(r3 && { code: r3.code }));
t('e8 清空帧不是 code=0 + 0 字节', !(r3 && r3.code === 0 && r3.len === 14), JSON.stringify(r3 && { code: r3.code, len: r3.len }));

const C = newClient();
await C.opened;
await C.login();
const f4c = C.frames(4).slice(-1)[0];
// 第 228 轮复核 P2：空栏必须「先拒绝后写盘」。旧实现先 p.skillQuick = [] + world.save() 再判空，
// 等于被拒的请求把玩家已有栏位清空并落盘（失败分支半写入）。修正后：拒绝请求零副作用，
// 重登拿到的仍是上一次成功上传的 [[2,'300003']]，磁盘同样保持原值。
t('e9 清空请求被拒后重登栏位保持原值（拒绝零副作用）', JSON.stringify(rows(f4c)) === JSON.stringify([[2, '300003']]), JSON.stringify(rows(f4c)));
await sleep(400);
const w1 = JSON.parse(readFileSync(WORLD, 'utf8'));
const disk1 = (w1.players.find((p) => p.id === ME.id) || {}).skillQuick;
t('e10 存档里 skillQuick 未被空请求清空', JSON.stringify((disk1 || []).map((x) => [Number(x.index), String(x.skillId)]).sort((a, b) => a[0] - b[0])) === JSON.stringify([[2, '300003']]), JSON.stringify(disk1));

A.close(); B.close(); C.close();
console.log((fail === 0 ? 'QUICKBAR OK' : 'QUICKBAR FAIL') + ' pass=' + pass + ' fail=' + fail);
process.exit(fail === 0 ? 0 : 1);